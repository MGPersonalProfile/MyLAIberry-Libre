const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dns = require('node:dns');
const { conRitmo, sitioDe } = require('./scrapers/navegar');
const net = require('node:net');
const { TECHO_DEL_FICHERO } = require('./epub');
const { fetchWeb } = require('./user-agent.js');

const MAX_REDIRECCIONES = 5;
const SILENCIO_MS = 60000;

function direccionWeb(valor) {
  const u = new URL(String(valor || '').trim());
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('Pega una dirección web sin credenciales.');
  return u.href;
}

function tipoLibro(buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  if (buffer.subarray(0, 2).toString() === 'PK') return 'epub';
  if (/^\uFEFF?\s*(?:<!doctype\s+html\b|<html\b)/i.test(buffer.toString('utf8', 0, 512))) return 'html';
  throw new Error('Ese fichero no es un EPUB, un PDF ni un HTML de AO3. MOBI y AZW3 no se admiten.');
}

const { ipPrivada } = require('./ip-publica.js');

const resolverDns = async host => (await dns.promises.lookup(host, { all: true })).map(r => r.address);

async function comprobarDestino(url, resolver) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  const crudas = net.isIP(host) ? [host] : await resolver(host).catch(() => { throw new Error('No se encuentra ese servidor. Revisa el enlace.'); });
  const ips = (Array.isArray(crudas) ? crudas : []).map(r => {
    const address = typeof r === 'string' ? r : String(r?.address || '');
    const family = (typeof r === 'object' && (r?.family === 4 || r?.family === 6)) ? r.family : net.isIP(address);
    return { address, family };
  });
  if (!ips.length || ips.some(r => !r.family || ipPrivada(r.address))) {
    throw new Error('Ese enlace apunta a tu red local o a este equipo; sólo se importan libros de webs públicas.');
  }
  return ips;
}

async function pedirConSaltos(direccion, pedir, resolver, signal) {
  const { pedirConIpFijada, esFetchMockeado } = require('./red-publica.js');
  let actual = direccion;
  for (let salto = 0; salto <= MAX_REDIRECCIONES; salto++) {
    const ips = await comprobarDestino(actual, resolver);
    const r = pedir
      ? await pedir(actual, { redirect: 'manual', signal })
      : esFetchMockeado()
        ? await fetchWeb(actual, { redirect: 'manual', signal, credentials: 'omit' })
        : await pedirConIpFijada(actual, { ips, redirect: 'manual', signal, credentials: 'omit' });
    const destino = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (!destino) return r;
    await r.body?.cancel();
    actual = direccionWeb(new URL(destino, actual).href);
  }
  throw new Error('El enlace redirige demasiadas veces.');
}

async function volcarDescarga(respuesta, fichero, ctrl) {
  if (!respuesta.ok) throw new Error(`La descarga respondió ${respuesta.status}. Abre el enlace en el importador web.`);
  if (Number(respuesta.headers.get('content-length')) > TECHO_DEL_FICHERO) {
    await respuesta.body?.cancel(); throw new Error('El libro supera 300 MB.');
  }
  const salida = await fs.promises.open(fichero, 'w');
  let cabeza = Buffer.alloc(0); let total = 0; let silencio = null;
  const vigilar = () => { clearTimeout(silencio); silencio = setTimeout(() => ctrl?.abort(), SILENCIO_MS); };
  try {
    vigilar();
    for await (const parte of respuesta.body) {
      vigilar();
      total += parte.length;
      if (total > TECHO_DEL_FICHERO) throw new Error('El libro supera 300 MB.');
      if (cabeza.length < 512) cabeza = Buffer.concat([cabeza, Buffer.from(parte).subarray(0, 512 - cabeza.length)]);
      await salida.write(parte);
    }
  } catch (e) {
    throw new Error(ctrl?.signal.aborted ? 'La descarga se quedó parada más de un minuto.' : `No se pudo completar la descarga: ${e.message}`);
  } finally { clearTimeout(silencio); await salida.close(); }
  const tipo = tipoLibro(cabeza);
  if (tipo === 'html') {
    try { require('./html-ao3-importar').obraDeHtmlAo3(await fs.promises.readFile(fichero)); }
    catch (e) {
      if (e.message !== require('./html-ao3-importar').ERROR_HTML) throw e;
      throw new Error(`${e.message} Abre el enlace en el importador web para iniciar sesión o elegir el archivo.`);
    }
  }
  return tipo;
}

async function leerDescarga(respuesta) {
  const carpeta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mylaiberry-enlace-'));
  try { return { tipo: await volcarDescarga(respuesta, path.join(carpeta, 'libro'), null) }; }
  finally { await fs.promises.rm(carpeta, { recursive: true, force: true }); }
}

async function importarEnlace(url, progreso, { pedir, importar, resolver, signal } = {}) {
  const direccion = direccionWeb(url);
  const guardar = importar || require('./ipc/descargas').importarLibro;
  progreso?.({ step: 'fetching', message: 'Descargando el libro…' });
  const ctrl = new AbortController();
  const alAbortarExterno = () => ctrl.abort(signal.reason);
  if (signal) {
    if (signal.aborted) ctrl.abort(signal.reason);
    else signal.addEventListener('abort', alAbortarExterno, { once: true });
  }
  const carpeta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mylaiberry-enlace-'));
  try {
    const crudo = path.join(carpeta, 'descarga');
    const descargar = async () => {
      const respuesta = await pedirConSaltos(direccion, pedir || null, resolver || resolverDns, ctrl.signal);
      return volcarDescarga(respuesta, crudo, ctrl);
    };
    const tipo = sitioDe(direccion) === 'archiveofourown.org'
      ? await conRitmo(direccion, descargar) : await descargar();
    const fichero = path.join(carpeta, `libro.${tipo}`);
    await fs.promises.rename(crudo, fichero);
    return await guardar(fichero, progreso || (() => {}), { urlOrigen: direccion });
  } finally {
    signal?.removeEventListener('abort', alAbortarExterno);
    await fs.promises.rm(carpeta, { recursive: true, force: true });
  }
}

const esEnlaceLibro = valor => {
  try {
    const url = new URL(valor);
    if (/\.(epub|pdf)$/i.test(url.pathname)) return true;
    return ['archiveofourown.org', 'www.archiveofourown.org', 'download.archiveofourown.org'].includes(url.hostname.toLowerCase())
      && /^https?:$/.test(url.protocol) && /^\/downloads\/\d+\/[^/]+\.html?$/i.test(url.pathname);
  } catch { return false; }
};

module.exports = { direccionWeb, tipoLibro, ipPrivada, comprobarDestino, leerDescarga, importarEnlace, esEnlaceLibro };
