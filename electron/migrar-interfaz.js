const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, session } = require('electron');
const { PARTICION_INTERFAZ } = require('./ventana.js');
const { GUION_LEER, guionEscribir } = require('./migrar-interfaz-guiones.js');

const NOMBRE_PARTICION = PARTICION_INTERFAZ.replace(/^persist:/, '');
const NOMBRE_MARCADOR = '.migrado-desde-default-v1.json';
const NOMBRE_PENDIENTE = '.migracion-pendiente-v1.json';
const PAGINA_LOCAL = path.join(__dirname, 'migrar-interfaz.html');
const SIN_COPIAS = { clavesLocalStorage: 0, registrosSubrayados: 0, apartados: 0 };
let ultimoEstado = null;

const rutaMarcador = userData => path.join(userData, 'Partitions', NOMBRE_PARTICION, NOMBRE_MARCADOR);
const rutaPendiente = userData => path.join(userData, 'Partitions', NOMBRE_PARTICION, NOMBRE_PENDIENTE);
const dormir = ms => new Promise(r => setTimeout(r, ms));

function escribirJson(archivo, info) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const tmp = `${archivo}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, origen: 'file://', fecha: new Date().toISOString(), ...info }, null, 2));
  fs.renameSync(tmp, archivo);
}

function destruirYEsperar(win) {
  if (!win || win.isDestroyed()) return Promise.resolve();
  return new Promise((resolve) => {
    win.once('closed', () => setImmediate(resolve));
    win.destroy();
  });
}

const TOPE_GUION_MS = 60000;

async function ejecutarEnOrigenLocal(particion, guion, { tope = TOPE_GUION_MS } = {}) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      ...(particion ? { partition: particion } : {})
    }
  });
  let reloj;
  try {
    const trabajo = (async () => {
      await win.loadFile(PAGINA_LOCAL);
      const res = await win.webContents.executeJavaScript(guion);
      win.webContents.session.flushStorageData();
      return res;
    })();
    trabajo.catch(() => {});
    const limite = new Promise((_, mal) => {
      reloj = setTimeout(() => mal(new Error(`Tiempo agotado (${Math.round(tope / 1000)} s) en el guion de migración de ${particion || 'defaultSession'}`)), tope);
    });
    return await Promise.race([trabajo, limite]);
  } finally {
    clearTimeout(reloj);
    await destruirYEsperar(win);
  }
}

function hayAlmacenamientoPrevio(userData) {
  return fs.existsSync(path.join(userData, 'Local Storage'))
    || fs.existsSync(path.join(userData, 'IndexedDB'));
}

async function intentar(rutas, { ejecutar, antesDelMarcador }) {
  const viejoGana = fs.existsSync(rutas.pendiente);
  const datos = await ejecutar(null, GUION_LEER);
  const hayDatos = Object.keys(datos.ls || {}).length > 0 || (datos.subrayados || []).length > 0;
  const copiados = hayDatos
    ? { ...SIN_COPIAS, ...(await ejecutar(PARTICION_INTERFAZ, guionEscribir(datos, { viejoGana }))) }
    : { ...SIN_COPIAS };
  session.fromPartition(PARTICION_INTERFAZ).flushStorageData();
  if (antesDelMarcador) await antesDelMarcador();
  escribirJson(rutas.marcador, { ...copiados, ...(viejoGana ? { reconciliado: true } : {}) });
  if (viejoGana) fs.rmSync(rutas.pendiente, { force: true });
  return { ...copiados, reconciliado: viejoGana, subrayadosLeidos: (datos.subrayados || []).length };
}

function describir(c) {
  if (c.clavesLocalStorage === 0 && c.registrosSubrayados === 0) return 'sin datos nuevos que migrar';
  const apartados = c.apartados ? ` (${c.apartados} valores provisionales apartados)` : '';
  return `migradas ${c.clavesLocalStorage} claves de localStorage y ${c.registrosSubrayados} obras de subrayados${apartados}`;
}

let enCurso = null;

function migrarAlmacenamientoInterfaz(opciones) {
  if (!enCurso) enCurso = migrarUnaVez(opciones).finally(() => { enCurso = null; });
  return enCurso;
}

async function migrarUnaVez({ intentos = 3, esperas = [300, 1000], ejecutar = ejecutarEnOrigenLocal, antesDelMarcador } = {}) {
  const userData = app.getPath('userData');
  const rutas = { marcador: rutaMarcador(userData), pendiente: rutaPendiente(userData) };
  if (fs.existsSync(rutas.marcador)) return (ultimoEstado = { migrado: false, motivo: 'ya migrado', ...SIN_COPIAS, marcador: rutas.marcador });
  if (!hayAlmacenamientoPrevio(userData) && !fs.existsSync(rutas.pendiente)) {
    escribirJson(rutas.marcador, { ...SIN_COPIAS, motivo: 'sin almacenamiento previo' });
    return (ultimoEstado = { migrado: false, motivo: 'sin almacenamiento previo', ...SIN_COPIAS, marcador: rutas.marcador });
  }
  let error;
  for (let i = 0; i < intentos; i++) {
    try {
      const c = await intentar(rutas, { ejecutar, antesDelMarcador });
      const migrado = c.clavesLocalStorage > 0 || c.registrosSubrayados > 0;
      return (ultimoEstado = { migrado, motivo: describir(c), ...c, intentos: i + 1, marcador: rutas.marcador });
    } catch (err) {
      error = err;
      if (i < intentos - 1) await dormir(esperas[Math.min(i, esperas.length - 1)] ?? 0);
    }
  }

  ultimoEstado = { migrado: false, fallida: true, motivo: `error al migrar almacenamiento de interfaz tras ${intentos} intentos: ${error?.message || error}`, ...SIN_COPIAS, marcador: rutas.marcador, pendiente: rutas.pendiente };
  try { escribirJson(rutas.pendiente, { intentos, error: String(error?.message || error) }); } catch (e) {
    ultimoEstado.motivo += ` (y no se pudo apuntar como pendiente: ${e.message})`;
  }
  return ultimoEstado;
}

function estadoMigracionInterfaz() {
  if (!ultimoEstado) return { fallida: false };
  return { fallida: Boolean(ultimoEstado.fallida), motivo: ultimoEstado.motivo };
}

module.exports = { migrarAlmacenamientoInterfaz, estadoMigracionInterfaz, ejecutarEnOrigenLocal };
