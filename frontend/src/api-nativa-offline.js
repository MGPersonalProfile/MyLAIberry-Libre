const LECTURAS_EXTRA = new Set([
  'asistente-ver', 'repeated-works', 'check-repeated-chapters', 'search-in-work',
  'detect-site', 'estadisticas-lectura', 'recordar-lectura', 'leer-eleccion-idioma',
  'obtener-catalogo-serie', 'comic-estado', 'translate-chapter', 'translate-synopsis'
]);
const EN_VIVO = new Set([
  'asistente-retos-pendientes', 'asistente-reto-resultado', 'asistente-ejecuciones',
  'asistente-reto-remoto-estado', 'queue-status', 'lan-estado', 'estado-voces',
  'avisos-disponibles', 'avisos-via', 'exportar-lectura', 'audio-capitulo', 'audio-obra'
]);
const DE_PROGRESO = new Set(['update-progress', 'save-scroll-position']);
const PROYECTABLES = new Set(['get-library', 'get-work', 'get-fanfic', 'get-scroll-position']);
const CANAL_SESIONES = 'registrar-sesion-lectura';

export const esCanalDeProgreso = (canal) => DE_PROGRESO.has(canal);
export const esCanalDeSesion = (canal) => canal === CANAL_SESIONES;

export function esCanalDeLectura(canal) {
  return /^(get|has|listar)-/.test(canal) || LECTURAS_EXTRA.has(canal);
}

export function esCanalCacheable(canal) {
  return esCanalDeLectura(canal) && !EN_VIVO.has(canal);
}

export function claveCacheNativa(canal, args) {
  return `api:${canal}:${JSON.stringify(args || [])}`;
}

function esContenidoNoVacio(canal, valor) {
  if (!['get-chapter-content', 'translate-chapter'].includes(canal)) return true;
  if (typeof valor !== 'string') return false;
  return valor.includes('<img') || valor.includes('imagen-capitulo/') || Boolean(valor.replace(/<[^>]*>/g, '').trim());
}

export async function guardarLecturaNativa(nativo, canal, args, valor) {
  if (!nativo?.cacheGuardar || !esCanalCacheable(canal)) return;
  if (!esContenidoNoVacio(canal, valor)) return;
  try {
    await nativo.cacheGuardar({ clave: claveCacheNativa(canal, args), valor: JSON.stringify({ valor }) });
  } catch {  }
}

async function leerDeViaje(viaje, canal, args) {
  if (!viaje) return null;
  if (canal === 'get-chapter-content' && args[0] != null && Number.isInteger(args[1])) {
    const r = await viaje.leerCapitulo({ id: String(args[0]), indice: args[1] }).catch(() => null);
    if (r?.encontrado && typeof r.html === 'string') return { valor: r.html };
  }
  if (canal === 'has-translation' && args[0] != null && Number.isInteger(args[1]) && typeof args[2] === 'string') {
    const r = await viaje.tieneTraduccion({ id: String(args[0]), indice: args[1], idioma: args[2] }).catch(() => null);
    if (r?.tiene) return { valor: true };
  }
  if (canal === 'translate-chapter' && args[0] != null && Number.isInteger(args[1]) && typeof args[2] === 'string') {
    const r = await viaje.leerCapitulo({ id: String(args[0]), indice: args[1], idioma: args[2] }).catch(() => null);
    if (r?.encontrado && typeof r.html === 'string') return { valor: r.html };
  }
  return null;
}

async function mezclarConFichasViaje(viaje, canal, args, actual) {
  if (!viaje?.listarObras || !['get-library', 'get-work', 'get-fanfic'].includes(canal)) return actual;
  const r = await viaje.listarObras().catch(() => null);
  const fichas = Array.isArray(r?.fichas) ? r.fichas : [];
  if (!fichas.length) return actual;
  if (canal === 'get-library') {
    const base = Array.isArray(actual?.valor) ? actual.valor : [];
    const ids = new Set(base.map(o => String(o?.id)));
    const faltan = fichas.filter(f => f?.id != null && !ids.has(String(f.id)));
    return faltan.length ? { valor: [...base, ...faltan] } : (actual || { valor: base });
  }
  if (actual?.valor) return actual;
  const ficha = fichas.find(f => String(f?.id) === String(args?.[0]));
  return ficha ? { valor: ficha } : actual;
}

function proyectarUnProgreso(canal, args, valor, p) {
  if (canal === 'get-scroll-position' && String(args[0]) === String(p.obra) && args[1] === p.capitulo) {
    return p.posicion ?? { px: 0, ancla: p.ancla || null };
  }
  const lista = Array.isArray(valor) ? valor : (valor && typeof valor === 'object' ? [valor] : []);
  for (const o of lista) {
    if (!o || typeof o !== 'object' || String(o.id) !== String(p.obra)) continue;
    o.currentChapter = p.capitulo;
    o.lastReadAt = p.en;
    o.progresoEn = p.en;
    if (p.posicion) o.scrollPositions = { ...o.scrollPositions, [p.capitulo]: p.posicion };
  }
  return valor;
}

export async function aplicarProgresoPendiente(nativo, canal, args, valor) {
  if (!nativo?.colaListar || !PROYECTABLES.has(canal)) return valor;
  const r = await nativo.colaListar({ tipo: 'progreso' }).catch(() => null);
  const entradas = Array.isArray(r?.entradas) ? r.entradas : [];
  let salida = valor;
  for (const e of entradas) {
    try { salida = proyectarUnProgreso(canal, args, salida, JSON.parse(e.valor)); } catch {  }
  }
  return salida;
}

export async function leerOfflineNativo({ nativo, viaje }, canal, args) {
  const deViaje = await leerDeViaje(viaje, canal, args);
  let resuelto = deViaje;
  if (!resuelto && nativo?.cacheLeer && esCanalCacheable(canal)) {
    const c = await nativo.cacheLeer({ clave: claveCacheNativa(canal, args) }).catch(() => null);
    if (c?.encontrado && c.valor) {
      try { resuelto = JSON.parse(c.valor); } catch { resuelto = null; }
    }
  }
  resuelto = await mezclarConFichasViaje(viaje, canal, args, resuelto);
  if (!resuelto) return { encontrado: false, valor: null };
  const valor = await aplicarProgresoPendiente(nativo, canal, args, resuelto.valor);
  return { encontrado: true, valor };
}

async function guardarPendiente(nativo, tipo, clave, dato) {
  try {
    const resultado = await nativo.colaGuardar({ tipo, clave, valor: JSON.stringify(dato) });
    if (resultado?.ok !== true) throw new Error('Sin confirmación del almacén.');
  } catch (cause) {
    throw new Error('No se pudo guardar la lectura en este dispositivo.', { cause });
  }
}

export async function encolarProgresoNativo(nativo, canal, args) {
  const [obra, capitulo, posicion] = args;
  if (!obra || !Number.isInteger(capitulo) || capitulo < 0) throw new Error('Progreso no válido.');
  const dato = {
    obra: String(obra),
    capitulo,
    en: Date.now(),
    ancla: canal === 'save-scroll-position' ? (posicion?.ancla || null) : null,
    posicion: canal === 'save-scroll-position' ? posicion : undefined
  };
  await guardarPendiente(nativo, 'progreso', String(obra), dato);
}

export async function encolarSesionNativa(nativo, sesion) {
  if (!sesion?.sessionId) throw new Error('Sesión de lectura no válida.');
  await guardarPendiente(nativo, 'sesiones', String(sesion.sessionId), sesion);
}

const vaciados = new WeakMap();

export function enviarPendientesNativos(nativo, enviar) {
  if (!nativo?.colaListar || !nativo?.colaBorrar) return Promise.resolve();
  const previo = vaciados.get(nativo) || Promise.resolve();
  const actual = previo.catch(() => {}).then(() => vaciarPendientes(nativo, enviar));
  vaciados.set(nativo, actual);
  return actual;
}

async function vaciarPendientes(nativo, enviar) {
  const progs = await nativo.colaListar({ tipo: 'progreso' }).catch(() => ({ entradas: [] }));
  for (const e of progs.entradas || []) {
    try {
      const r = await enviar('/progreso', e.valor);
      if (r.status === 204 || r.status === 409) await nativo.colaBorrar({ tipo: 'progreso', clave: e.clave, valor: e.valor, revision: e.revision });
    } catch { break; }
  }
  const ses = await nativo.colaListar({ tipo: 'sesiones' }).catch(() => ({ entradas: [] }));
  for (const e of ses.entradas || []) {
    try {
      const s = JSON.parse(e.valor);
      const r = await enviar(`/api/${encodeURIComponent(CANAL_SESIONES)}`, JSON.stringify([s]));
      const cuerpo = JSON.parse(r.cuerpo || '{}');
      const ack = cuerpo?.valor;
      if (r.status === 200 && !cuerpo.error && (ack?.aceptada === true || ack?.motivo === 'no-valida')) {
        await nativo.colaBorrar({ tipo: 'sesiones', clave: e.clave, valor: e.valor, revision: e.revision });
      }
    } catch { break; }
  }
}
