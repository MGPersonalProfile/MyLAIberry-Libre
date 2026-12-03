const DESCRIPCIONES = Object.freeze({
  obra: 'Título o id de la obra',
  workId: 'Título o id de la obra (o «global» si aplica)',
  url: 'Dirección https de la página',
  urls: 'Lista de direcciones https devueltas por buscar_obras',
  consulta: 'Palabras clave de búsqueda',
  consultas: 'De 1 a 3 consultas cortas de búsqueda',
  query: 'Palabras clave de búsqueda',
  texto: 'Texto a usar en la acción',
  text: 'Texto de la nota, gusto o regla',
  titulo: 'Título de la obra',
  ref: 'Referencia del pasaje (campo ref)',
  type: 'Tipo: note, theory o fact',
  kind: 'Tipo de registro',
  condition: 'Condición: chapters (capítulos nuevos) o complete (terminada)',
  encargo: 'Texto del encargo pendiente o «último»',
  key: 'Clave del ajuste del lector',
  value: 'Nuevo valor del ajuste (p. ej. "+2", "dark", "true")',
  name: 'Nombre de la estantería',
  ids: 'Lista de títulos o ids de obras',
  estanteria: 'Nombre de la estantería',
  gusto: 'Texto o parte del gusto',
  confirmar: 'true para confirmar, false para descartar',
  que: 'Título de la obra vigilada o consulta de la investigación',
  termino: 'Término de la regla de traducción',
  investigacion: 'Id o consulta de la investigación',
  pistas: 'Lista de pistas ({ text, certeza })',
  indices: 'Lista de números de capítulo (empezando en 1)',
  dentro: 'true para añadir, false para quitar',
  estado: 'Estado: en pausa, abandonada, leída fuera o ninguno',
  valor: 'Valor elegido',
  genero: 'Nombre del género',
  aceptar: 'true para aceptar, false para rechazar',
  fandom: 'Nombre exacto del fandom',
  accion: 'Acción a aplicar sobre descubrimientos',
  autor: 'Nombre del autor'
});

const MAX_ERROR = 600;
const acotar = (t, max = MAX_ERROR) => (t.length > max ? t.slice(0, max - 1) + '…' : t);

const errorArgumentos = (mensaje) => Object.assign(new Error(acotar(String(mensaje))), { argumentos: true });

function ejemploDe(sc, profundidad = 0) {
  if (!sc || typeof sc !== 'object') return 'texto';
  if (Array.isArray(sc.enum) && sc.enum.length) return sc.enum[0];
  if (sc.type === 'integer' || sc.type === 'number') return Math.max(sc.minimum ?? 1, 1) <= (sc.maximum ?? Infinity) ? Math.max(sc.minimum ?? 1, 1) : (sc.minimum ?? 0);
  if (sc.type === 'boolean') return true;
  if (sc.type === 'array') return profundidad > 2 || !(sc.minItems > 0) ? [] : Array.from({ length: sc.minItems }, () => ejemploDe(sc.items, profundidad + 1));
  if (sc.type === 'object') {
    if (profundidad > 2) return {};
    return Object.fromEntries((sc.required || []).map(k => [k, ejemploDe(sc.properties?.[k], profundidad + 1)]));
  }
  return 'texto';
}
const ejemploJson = (claves, props) => JSON.stringify(Object.fromEntries(claves.map(k => [k, ejemploDe(props?.[k])])));

function conEjemplo(cuerpo, ejemplo, sin) {
  const completo = `${cuerpo} Vuelve a llamar pasando ${ejemplo}.`;
  return completo.length <= MAX_ERROR ? completo : `${cuerpo} ${sin}`;
}

const CAMPOS_DE_OPERACION = ['obra', 'obras', 'workId', 'url', 'urls', 'ids', 'que', 'query', 'consulta', 'consultas', 'titulo', 'estanteria', 'name',
  'key', 'investigacion', 'termino', 'autor', 'fandom', 'encargo', 'gusto', 'ref', 'aviso', 'id'];
function operacionDe(crudo) {
  let v = crudo;
  if (typeof crudo === 'string') { try { v = JSON.parse(crudo); } catch { return null; } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const partes = CAMPOS_DE_OPERACION.filter(k => Object.hasOwn(v, k)).map(k => [k, v[k]]);
  return partes.length ? require('node:crypto').createHash('sha1').update(JSON.stringify(partes)).digest('hex').slice(0, 12) : null;
}

const corrige = (fallo, exito) => fallo.operacion == null || (exito.operacion != null && exito.operacion === fallo.operacion);

function resumenProp(sc) {
  if (!sc) return 'valor';
  const base = sc.enum ? `valores: ${sc.enum.join(', ')}`
    : sc.type === 'integer' ? `entero ${sc.minimum ?? 0}-${sc.maximum ?? '∞'}`
    : sc.type === 'array' ? `lista${sc.minItems ? ` (mín. ${sc.minItems})` : ''}`
    : sc.type || 'valor';
  return sc.description ? `${base}: ${sc.description}` : base;
}

function describirPropiedades(properties = {}, required = []) {
  const req = new Set(required || []);
  const salida = {};
  for (const [k, prop] of Object.entries(properties || {})) {
    if (prop && typeof prop === 'object' && !prop.description && (req.has(k) || Object.hasOwn(DESCRIPCIONES, k))) {
      salida[k] = { ...prop, description: DESCRIPCIONES[k] || `Valor de ${k}` };
    } else {
      salida[k] = prop;
    }
  }
  return salida;
}

function validarObjeto(value, schema, nombre) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw errorArgumentos(`Se esperaba un objeto JSON${nombre ? ` en «${nombre}»` : ''}. Vuelve a llamar con un objeto JSON válido.`);
  }
  const props = schema.properties || {};
  const req = schema.required || [];
  const sobran = Object.keys(value).filter(k => !Object.hasOwn(props, k)).length;
  if (sobran) {
    const admitidos = Object.keys(props).map(p => (req.includes(p) ? `${p} (obligatorio)` : p)).join(', ') || 'ninguno';
    throw errorArgumentos(`Hay ${sobran} argumento(s) no permitido(s)${nombre ? ` en «${nombre}»` : ''}. Argumentos admitidos: ${admitidos}. Vuelve a llamar usando sólo esos nombres.`);
  }
  const faltan = req.filter(k => !Object.hasOwn(value, k) || value[k] === undefined);
  if (faltan.length) {
    const detalle = faltan.map(k => `${k} (${resumenProp(props[k])})`).join('; ');
    const ejemplo = ejemploJson(faltan, props);
    const prefijo = faltan.length === 1 ? `Falta argumento: ${faltan[0]}` : `Faltan argumentos: ${faltan.join(', ')}`;
    throw errorArgumentos(conEjemplo(`${prefijo}. Obligatorio: ${detalle}.`, ejemplo, 'Vuelve a llamar incluyendo esos argumentos.'));
  }
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) validar(v, props[k], k);
  }
}

function validar(value, schema, nombre = '') {
  const donde = nombre ? ` en «${nombre}»` : '';
  if (!schema || typeof schema !== 'object') return;
  if (schema.enum && !schema.enum.some(v => v === value)) {
    throw errorArgumentos(`Opción no válida${donde}. Valores permitidos: ${schema.enum.join(', ')}. Vuelve a llamar eligiendo uno de esos valores.`);
  }
  if (schema.type === 'object') { validarObjeto(value, schema, nombre); return; }
  if (schema.type === 'array') {
    const min = schema.minItems || 0, max = schema.maxItems || 30;
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      throw errorArgumentos(`Lista inválida${donde}: se espera una lista de ${min} a ${max} elementos. Vuelve a llamar con una lista válida.`);
    }
    for (let i = 0; i < value.length; i++) validar(value[i], schema.items, nombre ? `${nombre}[${i}]` : '');
    return;
  }
  if (schema.type === 'integer') {
    const min = schema.minimum ?? -Infinity, max = schema.maximum ?? Infinity;
    if (!Number.isInteger(value) || value < min || value > max) {
      throw errorArgumentos(`Número fuera de rango${donde}: se espera un entero entre ${min} y ${max}. Vuelve a llamar con un número en ese rango.`);
    }
    return;
  }
  if (schema.type === 'string') {
    const min = schema.minLength || 0, max = schema.maxLength || 4000;
    if (typeof value !== 'string' || value.length < min || value.length > max) {
      const vacio = value === '' ? ' (vacío)' : '';
      const desc = schema.description ? ` (${schema.description})` : '';
      throw errorArgumentos(`Texto inválido${donde}${vacio}: se espera un texto de ${min} a ${max} caracteres${desc}. Vuelve a llamar con un valor válido.`);
    }
    return;
  }
  if (typeof value !== schema.type) {
    throw errorArgumentos(`Tipo de argumento inválido${donde}: se esperaba ${schema.type}. Vuelve a llamar con el tipo correcto.`);
  }
}

function parsearArgumentos(crudo, nombre = '', schema = null) {
  if (crudo == null || (typeof crudo === 'string' && crudo.trim() === '')) return {};

  if (typeof crudo === 'object') return crudo;
  try { if (typeof crudo !== 'string') throw new Error('no es texto'); return JSON.parse(crudo); } catch {
    const req = schema?.required || [];
    const cuerpo = `Argumentos JSON mal formados en ${acotar(String(nombre || 'la herramienta'), 60)}.`;
    const sin = 'Vuelve a llamar con un objeto JSON válido que incluya los argumentos obligatorios.';
    throw errorArgumentos(req.length ? conEjemplo(cuerpo, ejemploJson(req, schema?.properties), sin) : `${cuerpo} Vuelve a llamar pasando un objeto JSON válido.`);
  }
}

function contextoSeguro(crudo, schema) {
  if (crudo == null || typeof crudo !== 'string') return typeof crudo === 'object' && crudo ? 'argumentos recibidos como objeto' : 'sin argumentos';
  let v;
  try { v = JSON.parse(crudo); } catch { return `JSON mal formado (${crudo.length} caracteres)`; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'los argumentos no eran un objeto JSON';
  const props = schema?.properties || {};
  const claves = Object.keys(v);
  const conocidas = claves.filter(k => Object.hasOwn(props, k));
  return acotar(`argumentos admitidos recibidos: ${conocidas.join(', ') || 'ninguno'}; no permitidos: ${claves.length - conocidas.length}`, 300);
}

function registrarFallosDeArgumentos(fallosArgs, actions, buzon) {
  if (!fallosArgs.length || !buzon) return;
  const exitos = new Map();
  actions.forEach((a, i) => { if (a.ok) exitos.set(a.name, [...(exitos.get(a.name) || []), i]); });
  for (const f of [...fallosArgs].sort((x, y) => x.orden - y.orden)) {
    const lista = exitos.get(f.name) || [];
    const j = lista.findIndex(i => i > f.orden && corrige(f, actions[i]));
    if (j >= 0) { lista.splice(j, 1); continue; }
    try { buzon().anotar({ tipo: 'fallo', texto: acotar(`${f.name}: ${f.message}`), contexto: f.contexto }); } catch {  }
  }
}

module.exports = { operacionDe, contextoSeguro, validar, errorArgumentos, describirPropiedades, parsearArgumentos, registrarFallosDeArgumentos };
