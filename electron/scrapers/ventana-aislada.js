const PARTICION = 'persist:mly-comics';
const PARTICION_AISLADA = 'persist:mly-aislada';
const SITIOS_CON_SESION = Object.freeze({
  ao3: /(^|\.)archiveofourown\.org$/i,
  royalroad: /(^|\.)royalroad\.com$/i,
  reddit: /(^|\.)reddit\.com$/i,
  ffn: /(^|\.)fanfiction\.net$/i,
  wetriedtls: /(^|\.)wetriedtls\.com$/i
});

function sitioDeSesion(url) {
  try {
    const host = new URL(String(url || '')).hostname.toLowerCase();
    return Object.keys(SITIOS_CON_SESION).find(k => SITIOS_CON_SESION[k].test(host)) || null;
  } catch {
    return null;
  }
}

function necesitaSesionDeCuentas(url) {
  return Boolean(sitioDeSesion(url));
}

function verificarUrlDeVentana(destino, dominio) {
  const { comprobarForma } = require('../asistente-web-libre.js');
  const u = comprobarForma(destino);
  if (dominio && !dominio.test(u.hostname.toLowerCase())) throw new Error('fuera del sitio');
  return u;
}

function prepararVentana(win, { dominio, resolver } = {}) {
  const libre = require('../asistente-web-libre.js');
  const vigilar = (e, destino, _enSitio, isMainFrame = true) => {
    try {
      const u = libre.comprobarForma(destino);
      if (dominio && isMainFrame !== false && !dominio.test(u.hostname.toLowerCase())) throw new Error('fuera del sitio');
    } catch { e.preventDefault(); }
  };
  const exigirAntesDeCargar = async (destino) => {
    const u = await libre.comprobarDestino(destino, resolver);
    if (dominio && !dominio.test(u.hostname.toLowerCase())) throw new Error('fuera del sitio');
    await libre.exigirProxyDeVentana?.(win);
    return u.href;
  };
  if (typeof win.webContents?.loadURL === 'function') {
    const cargarWc = win.webContents.loadURL.bind(win.webContents);
    win.webContents.loadURL = async (destino, ...resto) => cargarWc(await exigirAntesDeCargar(destino), ...resto);
  }
  if (typeof win.loadURL === 'function') {
    const cargarWin = win.loadURL.bind(win);
    win.loadURL = async (destino, ...resto) => cargarWin(await exigirAntesDeCargar(destino), ...resto);
  }
  if (typeof win.webContents?.on === 'function') {
    win.webContents.on('will-navigate', (e, destino) => vigilar(e, destino, false, true));
    win.webContents.on('will-redirect', vigilar);
  }
  if (typeof win.webContents?.setWindowOpenHandler === 'function') {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  }
  libre.vigilarRed(win, resolver);
  return win;
}

function crearVentanaDeComic(opciones = {}, { dominio, resolver } = {}) {
  const { crearVentana } = require('../user-agent.js');
  const webPreferences = { ...opciones.webPreferences, sandbox: true, nodeIntegration: false, contextIsolation: true, partition: PARTICION };
  return prepararVentana(crearVentana({ ...opciones, webPreferences }), { dominio, resolver });
}

function normalizarFiltroDominio(filtro) {
  if (filtro === undefined || filtro === null) return null;
  if (!(filtro instanceof RegExp)) {
    throw new Error('La restricción de dominio debe ser una expresión regular.');
  }
  const flags = filtro.flags.replace(/[gy]/g, '');
  return flags === filtro.flags ? filtro : new RegExp(filtro.source, flags);
}

function intersecarDominios(obligatorio, adicional) {
  const extra = normalizarFiltroDominio(adicional);
  if (!extra) return obligatorio;
  return Object.freeze({
    test: (host) => obligatorio.test(host) && extra.test(host)
  });
}

function resolverSitioDeSesion(sitio, url) {
  const tieneSitio = sitio !== undefined && sitio !== null;
  const claveSitio = tieneSitio ? (Object.hasOwn(SITIOS_CON_SESION, sitio) ? sitio : null) : null;
  if (tieneSitio && !claveSitio) {
    throw new Error('Sesión de «Tus cuentas» sólo autorizada para AO3, Royal Road, Reddit, FFN y We Tried TLs.');
  }
  const claveUrl = url ? sitioDeSesion(url) : null;
  if (claveSitio && url && claveUrl !== claveSitio) {
    throw new Error('El sitio autorizado y la URL indicada para la sesión de «Tus cuentas» no coinciden.');
  }
  const clave = claveSitio || claveUrl;
  if (!clave) {
    throw new Error('Sesión de «Tus cuentas» sólo autorizada para AO3, Royal Road, Reddit, FFN y We Tried TLs.');
  }
  return clave;
}

function ventanaVigilada(opciones = {}, { dominio, resolver, conSesion = false, sitio, url, idioma } = {}) {
  const { crearVentana, configurarSesion } = require('../user-agent.js');
  const wpBase = opciones.webPreferences || {};
  if (wpBase.session !== undefined || wpBase.partition !== undefined) {
    throw new Error('ventanaVigilada no permite sustituir session ni partition desde el llamador.');
  }
  let dominioEfectivo = normalizarFiltroDominio(dominio);
  let particion = PARTICION_AISLADA;
  if (conSesion) {
    const clave = resolverSitioDeSesion(sitio, url);
    dominioEfectivo = intersecarDominios(SITIOS_CON_SESION[clave], dominio);
    particion = null;
  } else if (idioma) {
    particion = `mly-aislada-idioma-${String(idioma).replace(/[^a-z0-9,-]/gi, '')}`;
    try { configurarSesion(require('electron').session?.fromPartition(particion), idioma); } catch {  }
  }
  const webPreferences = {
    ...wpBase,
    sandbox: true,
    nodeIntegration: false,
    contextIsolation: true,
    ...(particion ? { partition: particion } : {})
  };
  return prepararVentana(crearVentana({ ...opciones, webPreferences }), { dominio: dominioEfectivo, resolver });
}

module.exports = { prepararVentana, crearVentanaDeComic, ventanaVigilada, verificarUrlDeVentana, necesitaSesionDeCuentas, PARTICION, PARTICION_AISLADA };
