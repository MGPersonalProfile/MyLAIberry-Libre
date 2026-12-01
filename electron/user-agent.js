const PLATAFORMAS = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64'
};

const AGENTE_ROBOTS = 'MyLAIberry/1.0';

const sinMarcaDeElectron = (ua) => String(ua).replace(/\s*(Electron|mylaiberry|MyLAIberry)\/\S+/g, '');

function agente() {
  const chrome = process.versions.chrome;
  return `Mozilla/5.0 (${PLATAFORMAS[process.platform] || PLATAFORMAS.linux}) AppleWebKit/537.36 (KHTML, like Gecko)`
    + `${chrome ? ` Chrome/${chrome}` : ''} Safari/537.36`;
}

const idiomas = new WeakMap();

function configurarSesion(ses, idioma) {
  if (!ses?.setUserAgent) return ses;
  if (idioma) idiomas.set(ses, idioma);
  if (idiomas.has(ses)) ses.setUserAgent(agente(), idiomas.get(ses)); else ses.setUserAgent(agente());
  return ses;
}

function configurarVentana(win) {
  const wc = win?.webContents;
  if (!wc) return win;
  wc.setUserAgent(agente());
  wc.on?.('did-create-window', (hija) => configurarVentana(hija));
  return win;
}

function crearVentana(opciones = {}) {
  const { BrowserWindow, session } = require('electron');
  const wp = opciones.webPreferences || {};
  configurarSesion(wp.session || (wp.partition ? session.fromPartition(wp.partition) : session.defaultSession));
  return configurarVentana(new BrowserWindow(opciones));
}

function iniciar(app = require('electron').app, session = require('electron').session) {
  app.on('session-created', (ses) => configurarSesion(ses));
  if (app.isReady?.()) configurarSesion(session.defaultSession);
  else app.whenReady().then(() => configurarSesion(session.defaultSession));
}

function cabeceras(extra = {}, { clienteApi = false } = {}) {
  const fuera = {};
  for (const [k, v] of (extra instanceof Headers ? extra.entries() : Object.entries(extra))) {
    if (k.toLowerCase() !== 'user-agent') fuera[k] = v;
  }
  const identidad = clienteApi ? `MyLAIberry/${require('../package.json').version}` : agente();
  return { ...fuera, 'User-Agent': identidad };
}

const conAgente = (opciones = {}) => ({ ...opciones, headers: cabeceras(opciones.headers) });

const fetchWeb = (url, opciones) => fetch(url, conAgente(opciones));

const ESTADOS_SIN_CUERPO = new Set([101, 204, 205, 304]);
let sesionPublicaPromesa = null;

async function obtenerSesionPublica() {
  const { session } = require('electron');
  if (!session || !('fromPartition' in session)) throw new Error('Sesión pública de Electron no disponible.');
  const ses = session.fromPartition('mly-publico');
  if (!ses || !('setProxy' in ses)) throw new Error('La sesión pública de Electron no admite aislamiento por proxy.');
  configurarSesion(ses);
  ses.setPermissionRequestHandler?.((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler?.(() => false);
  const proxy = await require('./proxy-publico.js').aplicarProxyPublico(ses, { permitirVedados: false, bypass: '<-loopback>' });
  if (!proxy?.ok) throw new Error('El proxy local protegido para fetchElectron no está activo.');
  return { ses, proxy };
}

function cabecerasDeMapa(mapa) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(mapa || {})) {
    if (Array.isArray(v)) { for (const x of v) headers.append(k, x); }
    else if (v !== undefined) headers.set(k, String(v));
  }
  return headers;
}

function enviarCuerpoRequest(req, body) {
  if (body === undefined || body === null) return req.end();
  if (Buffer.isBuffer(body) || typeof body === 'string') return req.end(body);
  if (body instanceof Uint8Array) return req.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
  if (body instanceof ArrayBuffer) return req.end(Buffer.from(body));
  req.end(String(body));
}

function respuestaDeElectronRequest(net, url, opciones, { ses, proxy }) {
  const { Readable } = require('node:stream');
  const opts = conAgente(opciones);
  const metodo = String(opts.method || 'GET').toUpperCase();
  const signal = opts.signal;
  if (signal?.aborted) return Promise.reject(signal.reason || Object.assign(new Error('Petición cancelada.'), { name: 'AbortError' }));
  return new Promise((resolve, reject) => {
    let resuelto = false;
    const fallar = (e) => { if (!resuelto) { resuelto = true; reject(e); } };
    const req = net.request({
      url: String(url), method: metodo, session: ses, credentials: 'omit',
      redirect: opts.redirect === 'follow' ? 'follow' : (opts.redirect === 'error' ? 'error' : 'manual')
    });
    for (const [k, v] of Object.entries(opts.headers || {})) {
      if (k.toLowerCase() !== 'cookie') req.setHeader(k, String(v));
    }
    req.on('login', (authInfo, cb) => {
      if (authInfo?.isProxy && authInfo.host === '127.0.0.1' && authInfo.port === proxy.port) {
        return cb(proxy.credencial.usuario, proxy.credencial.clave);
      }
      cb();
    });
    const alAbortar = () => {
      const err = signal.reason || Object.assign(new Error('Petición cancelada.'), { name: 'AbortError' });
      try { req.abort(); } catch {}
      fallar(err);
    };
    if (signal) signal.addEventListener('abort', alAbortar, { once: true });
    req.on('redirect', (status, _method, redirectUrl, responseHeaders) => {
      try { req.abort(); } catch {}
      if (opts.redirect === 'error') return fallar(new Error('Redirección no permitida.'));
      const headers = cabecerasDeMapa(responseHeaders);
      if (!headers.has('location') && redirectUrl) headers.set('location', redirectUrl);
      if (!resuelto) { resuelto = true; resolve(new Response(null, { status: status || 302, headers })); }
    });
    req.on('response', (res) => {
      signal?.removeEventListener('abort', alAbortar);
      const status = res.statusCode || 500;
      const sinCuerpo = metodo === 'HEAD' || ESTADOS_SIN_CUERPO.has(status);
      if (sinCuerpo) res.resume?.();
      const resp = new Response(sinCuerpo ? null : Readable.toWeb(res), { status, statusText: res.statusMessage || '', headers: cabecerasDeMapa(res.headers) });
      Object.defineProperty(resp, 'url', { value: String(url) });
      if (!resuelto) { resuelto = true; resolve(resp); }
    });
    req.on('error', (e) => { signal?.removeEventListener('abort', alAbortar); fallar(e); });
    enviarCuerpoRequest(req, opts.body);
  });
}

async function fetchElectron(url, opciones) {
  const electron = require('electron');
  if (process.versions.electron) {
    sesionPublicaPromesa ||= obtenerSesionPublica().catch(e => { sesionPublicaPromesa = null; throw e; });
    const ctx = await sesionPublicaPromesa;
    return respuestaDeElectronRequest(electron.net, url, opciones, ctx);
  }
  const net = electron?.net;
  return net?.fetch ? net.fetch(url, conAgente(opciones)) : fetch(url, conAgente(opciones));
}

module.exports = { agente, sinMarcaDeElectron, configurarSesion, configurarVentana, crearVentana, iniciar,
  cabeceras, conAgente, fetchWeb, fetchElectron, AGENTE_ROBOTS };
