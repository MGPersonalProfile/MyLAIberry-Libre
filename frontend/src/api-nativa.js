import { fijarEquipo, textoDelEquipo, textoSinConexion } from './equipo.js';
import { argumentosParaEnviar, nombreDeDescarga, urlDeFichero } from './api-web.js';
import { pluginNativo } from './plataforma.js';
import {
  aplicarProgresoPendiente,
  encolarProgresoNativo,
  encolarSesionNativa,
  enviarPendientesNativos,
  esCanalDeLectura,
  esCanalDeProgreso,
  esCanalDeSesion,
  guardarLecturaNativa,
  leerOfflineNativo
} from './api-nativa-offline.js';

const CLAVE_PUENTE = 'puente:contrato';

export function esHostLocalOPrivado(host) {
  const h = String(host || '').toLowerCase();
  if (['localhost', '127.0.0.1', '::1', '10.0.2.2'].includes(h) || h.endsWith('.local')) return true;
  const p = h.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
}

export function normalizarUrlServidor(cruda) {
  const texto = String(cruda || '').trim();
  if (!texto) throw new Error('Escribe la dirección del servidor.');
  let u;
  try { u = new URL(texto); } catch { throw new Error('La dirección no es válida (ejemplo: https://servidor/codigo).'); }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname) {
    throw new Error('Usa una dirección http:// o https:// válida.');
  }
  if (u.protocol === 'http:' && !esHostLocalOPrivado(u.hostname)) {
    throw new Error('Fuera de la red local el servidor tiene que ir por https://.');
  }
  const ruta = u.pathname.replace(/\/app\/?$/, '').replace(/\/+$/, '');
  return `${u.protocol}//${u.host}${ruta}`;
}

function falloDelPC(mensaje) {
  const e = new Error(mensaje);
  e.delPC = true;
  return e;
}

function sinConexion(sufijo = '') {
  const e = falloDelPC(textoSinConexion({ sufijo }));
  e.sinConexion = true;
  return e;
}

function traducirFicherosNativo(valor) {
  if (typeof valor === 'string') {
    return valor.startsWith('local-file:///')
      ? urlDeFichero(decodeURI(valor.slice('local-file:///'.length).replace(/\?.*$/, '')))
      : valor;
  }
  if (Array.isArray(valor)) return valor.map(traducirFicherosNativo);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, traducirFicherosNativo(v)]));
  }
  return valor;
}

async function postJsonNativo(nativo, ruta, cuerpo, timeoutMs = 45000) {
  return nativo.peticion({
    ruta,
    metodo: 'POST',
    cabeceras: { 'Content-Type': 'application/json' },
    cuerpo,
    timeoutMs
  });
}

const CANALES_LARGOS = new Set([
  'asistente-chat', 'asistente-accion', 'translate-chapter', 'translate-synopsis',
  'redo-translations', 'redo-translations-many', 'repair-work', 'merge-works',
  'scrape-story', 'refresh-chapters', 'resume-download', 'buscar-en-otros-sitios',
  'import-bookmarks', 'adopt-work', 'get-recap', 'asistente-reto-reanudar'
]);

export async function llamarNativo(plugins, canal, args) {
  const { nativo, viaje } = plugins;
  const limpios = argumentosParaEnviar(args);
  if (esCanalDeSesion(canal)) {
    await encolarSesionNativa(nativo, limpios[0]);
    enviarPendientesNativos(nativo, (ruta, c) => postJsonNativo(nativo, ruta, c, 15000)).catch(() => {});
    return { aceptada: true, encolada: true };
  }
  if (canal === 'get-chapter-content' || canal === 'translate-chapter') {
    const local = await leerOfflineNativo(plugins, canal, limpios);
    if (local.encontrado && viaje) {
      const cap = await viaje.leerCapitulo({
        id: String(limpios[0]),
        indice: limpios[1],
        ...(canal === 'translate-chapter' ? { idioma: limpios[2] } : {})
      }).catch(() => null);
      if (cap?.encontrado && typeof cap.html === 'string') return traducirFicherosNativo(cap.html);
    }
  }
  try {
    const timeoutMs = CANALES_LARGOS.has(canal) ? 300000 : 30000;
    const r = await postJsonNativo(nativo, `/api/${encodeURIComponent(canal)}`, JSON.stringify(limpios), timeoutMs);
    const cuerpo = JSON.parse(r.cuerpo || '{}');
    if (cuerpo.error) throw falloDelPC(cuerpo.error);
    if (!r.ok) throw falloDelPC(textoDelEquipo('offline.respondio', { n: r.status }));
    guardarLecturaNativa(nativo, canal, limpios, cuerpo.valor).catch(() => {});
    const proyectado = await aplicarProgresoPendiente(nativo, canal, limpios, cuerpo.valor);
    return traducirFicherosNativo(proyectado);
  } catch (err) {
    if (err?.delPC && !err.sinConexion) throw err;
    if (esCanalDeProgreso(canal)) {
      await encolarProgresoNativo(nativo, canal, limpios);
      return null;
    }
    if (esCanalDeLectura(canal)) {
      const offline = await leerOfflineNativo(plugins, canal, limpios);
      if (offline.encontrado) return traducirFicherosNativo(offline.valor);
      throw sinConexion('offline.no_guardado');
    }
    throw sinConexion('offline.no_hecho');
  }
}

function conectarAvisosNativos(nativo) {
  const oyentes = new Map();
  const avisarConexion = (hay) => {
    window.__MYLAIBERRY_PC_EN_LINEA__ = hay;
    window.dispatchEvent(new CustomEvent('mylaiberry-conexion', { detail: hay }));
    if (hay) enviarPendientesNativos(nativo, (ruta, c) => postJsonNativo(nativo, ruta, c, 15000)).catch(() => {});
  };
  nativo.addListener('conexionCambiada', (e) => avisarConexion(Boolean(e?.conectada)));
  nativo.addListener('eventoServidor', (aviso) => {
    if (!aviso?.canal) return;
    for (const cb of oyentes.get(aviso.canal) || []) cb(traducirFicherosNativo(aviso.datos));
  });
  nativo.conectarEventos().catch(() => {});
  return (evento, unico, cb) => {
    if (!oyentes.has(evento)) oyentes.set(evento, new Set());
    const lista = oyentes.get(evento);
    if (unico) lista.clear();
    lista.add(cb);
    return () => lista.delete(cb);
  };
}

function conCompartidoNativo(nativo, suscribirAviso) {
  return (cb) => {
    const soltar = suscribirAviso(cb);
    nativo.enlaceCompartido().then(r => { if (r?.url) cb({ url: r.url }); }).catch(() => {});
    const promesa = nativo.addListener('enlaceCompartido', (e) => { if (e?.url) cb({ url: e.url }); });
    return () => {
      soltar();
      Promise.resolve(promesa).then(h => h?.remove?.()).catch(() => {});
    };
  };
}

async function descargarEpubNativo(nativo, id, opciones = {}) {
  const t = opciones?.traducido === undefined ? '' : `?traducido=${opciones.traducido ? 1 : 0}`;
  let r;
  try { r = await nativo.peticion({ ruta: `/epub/${encodeURIComponent(id)}${t}`, metodo: 'GET', binario: true, timeoutMs: 120000 }); }
  catch { throw sinConexion(); }
  if (!r.ok) return { status: 'error', message: textoDelEquipo('offline.respondio', { n: r.status }) };
  const nombre = nombreDeDescarga(r.cabeceras?.['content-disposition']) || 'obra.epub';
  const bytes = Uint8Array.from(atob(r.cuerpoBase64 || ''), c => c.charCodeAt(0));
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(new Blob([bytes], { type: 'application/epub+zip' }));
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 60_000);
  return { status: 'ok', capitulos: Number(r.cabeceras?.['x-capitulos']) || 0, total: Number(r.cabeceras?.['x-total']) || 0 };
}

async function pedirFotogramaNativo(nativo, id, token, ultimo = null) {
  let r;
  try {
    const q = ultimo ? `?ultimo=${ultimo}` : '';
    r = await nativo.peticion({
      ruta: `/reto-remoto/${encodeURIComponent(id)}/fotograma${q}`,
      metodo: 'GET',
      cabeceras: { 'X-Reto-Token': token },
      binario: true,
      timeoutMs: 15000
    });
  } catch { throw sinConexion(); }
  const idFotograma = Number(r.cabeceras?.['x-fotograma-id']);
  const cadenciaMs = Number(r.cabeceras?.['x-cadencia-ms']) || 1000;
  if (r.status === 204) return { id: idFotograma, igual: true, cadenciaMs };
  if (!r.ok) throw falloDelPC(textoDelEquipo('offline.respondio', { n: r.status }));
  const [w, h] = String(r.cabeceras?.['x-viewport'] || '').split('x').map(Number);
  const bytes = Uint8Array.from(atob(r.cuerpoBase64 || ''), c => c.charCodeAt(0));
  return { id: idFotograma, blob: new Blob([bytes], { type: 'image/jpeg' }), viewport: { w, h }, cadenciaMs };
}

async function cargarContratoPuente(nativo) {
  try {
    const r = await nativo.peticion({ ruta: '/puente.json', metodo: 'GET', timeoutMs: 8000 });
    if (r.ok && r.cuerpo) {
      const contrato = JSON.parse(r.cuerpo);
      nativo.cacheGuardar({ clave: CLAVE_PUENTE, valor: r.cuerpo }).catch(() => {});
      return contrato;
    }
  } catch {  }
  const guardado = await nativo.cacheLeer({ clave: CLAVE_PUENTE }).catch(() => null);
  if (guardado?.encontrado && guardado.valor) return JSON.parse(guardado.valor);
  throw sinConexion();
}

export async function instalarApiNativa(pluginsInyectados = null) {
  const nativo = pluginsInyectados?.nativo || pluginNativo('MyLAIberryNativo');
  const viaje = pluginsInyectados?.viaje || pluginNativo('ViajeNativo');
  const plugins = { nativo, viaje };
  const conf = await nativo.obtenerServidor().catch(() => ({ url: null }));
  if (!conf?.url) {
    window.__MYLAIBERRY_FALTA_SERVIDOR__ = true;
    return false;
  }
  window.__MYLAIBERRY_FALTA_SERVIDOR__ = false;

  window.__MYLAIBERRY_BASE__ = '/__srv__';
  window.__MYLAIBERRY_SERVIDOR_URL__ = conf.url;

  const { metodos, avisos, equipo } = await cargarContratoPuente(nativo);
  fijarEquipo(equipo);
  const suscribir = conectarAvisosNativos(nativo);
  const api = {};
  for (const [nombre, canal] of Object.entries(metodos || {})) {
    api[nombre] = (...args) => llamarNativo(plugins, canal, args);
  }
  for (const [nombre, { evento, unico }] of Object.entries(avisos || {})) {
    api[nombre] = (cb) => suscribir(evento, unico, cb);
  }
  if (api.alLlegarEnlace) api.alLlegarEnlace = conCompartidoNativo(nativo, api.alLlegarEnlace);
  api.abrirEnNavegador = (url) => nativo.abrirExterno({ url }).then(() => ({ status: 'ok' })).catch(() => ({ status: 'error' }));
  api.exportarEpub = (id, opciones) => descargarEpubNativo(nativo, id, opciones);
  api.fotogramaRetoRemoto = (id, token, ultimo) => pedirFotogramaNativo(nativo, id, token, ultimo);
  api.obtenerServidorNativo = () => nativo.obtenerServidor();
  api.configurarServidorNativo = (url) => nativo.configurarServidor({ url });
  window.api = api;
  return true;
}
