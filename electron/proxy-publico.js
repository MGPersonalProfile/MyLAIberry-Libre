const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');

const HOP_BY_HOP_FIJAS = new Set([
  'proxy-connection', 'proxy-authorization', 'proxy-authenticate',
  'connection', 'keep-alive', 'te', 'trailers', 'transfer-encoding', 'upgrade'
]);
const PUERTOS_CONNECT_DEFECTO = new Set([443]);
const MAX_CONEXIONES_DEFECTO = 64;
const MAX_CABECERAS_BYTES = 16 * 1024;
const TIMEOUT_DNS_MS = 10000;
const TIMEOUT_CONEXION_MS = 15000;
const TIMEOUT_INACTIVIDAD_MS = 60000;
const TIMEOUT_VIDA_MAX_MS = 5 * 60 * 1000;
const MAX_BYTES_TUNEL = 200 * 1024 * 1024;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i;

function crearCredencial() {
  const usuario = 'mly';
  const clave = crypto.randomBytes(24).toString('hex');
  const cabecera = 'Basic ' + Buffer.from(`${usuario}:${clave}`).toString('base64');
  return Object.freeze({ usuario, clave, cabecera, buf: Buffer.from(cabecera, 'utf8') });
}

function credencialValida(recibida, cred) {
  if (typeof recibida !== 'string' || !recibida) return false;
  const a = Buffer.from(recibida, 'utf8');
  return a.length === cred.buf.length && crypto.timingSafeEqual(a, cred.buf);
}

function esClientHelloTls(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 11) return false;
  if (buf[0] !== 0x16 || buf[1] !== 0x03 || buf[2] < 0x01 || buf[2] > 0x03) return false;
  const recLen = (buf[3] << 8) | buf[4];
  if (recLen < 42 || recLen > 16384) return false;
  if (buf[5] !== 0x01) return false;
  const hsLen = (buf[6] << 16) | (buf[7] << 8) | buf[8];
  if (hsLen < 38 || hsLen > 65535) return false;
  return buf[9] === 0x03 && buf[10] >= 0x01 && buf[10] <= 0x03;
}

function parsearAutoridadConnect(autoridad) {
  const texto = String(autoridad || '').trim();
  if (!texto || /[\s@/?#\\]/.test(texto)) return null;
  let host, puertoTxt;
  const m6 = texto.match(/^\[([^\]]+)\]:(\d{1,5})$/);
  if (m6) {
    if (!net.isIPv6(m6[1]) || m6[1].includes('%')) return null;
    host = m6[1];
    puertoTxt = m6[2];
  } else {
    const idx = texto.lastIndexOf(':');
    if (idx <= 0 || texto.indexOf(':') !== idx) return null;
    host = texto.slice(0, idx);
    puertoTxt = texto.slice(idx + 1);
    if (!/^\d{1,5}$/.test(puertoTxt)) return null;
    if (!net.isIPv4(host) && (!HOSTNAME_RE.test(host) || host.length > 253)) return null;
  }
  const port = Number(puertoTxt);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

function rechazarConnect(socket, estado = '403 Forbidden', extra = '') {
  try {
    if (!socket.destroyed) socket.end(`HTTP/1.1 ${estado}\r\n${extra}Connection: close\r\n\r\n`);
  } catch {  }
  socket.destroy();
}

function limpiarHopByHop(headers, { hostHeader, conservarUa = true } = {}) {
  const dinamicas = new Set();
  const conn = headers?.connection;
  const listaConn = Array.isArray(conn) ? conn.join(',') : String(conn || '');
  for (const token of listaConn.split(',')) {
    const limpio = token.trim().toLowerCase();
    if (limpio) dinamicas.add(limpio);
  }
  const out = {};
  let tieneUa = false;
  for (const [k, v] of Object.entries(headers || {})) {
    const kl = k.toLowerCase();
    if (HOP_BY_HOP_FIJAS.has(kl) || dinamicas.has(kl)) continue;
    if (kl === 'user-agent') tieneUa = true;
    out[k] = v;
  }
  if (hostHeader) out.host = hostHeader;
  if (conservarUa && !tieneUa) out['User-Agent'] = require('./user-agent.js').agente();
  return out;
}

function resolverConPlazo(promesa, ms) {
  let reloj;
  const plazo = new Promise((_, no) => {
    reloj = setTimeout(() => no(new Error('Tiempo de DNS agotado.')), ms);
    reloj.unref?.();
  });
  return Promise.race([promesa, plazo]).finally(() => clearTimeout(reloj));
}

function conectarAutorizada(ips, port, timeoutTotalMs, sockets) {
  const { ipRemotaPermitida } = require('./ip-publica.js');
  const fechaLimite = Date.now() + timeoutTotalMs;
  return new Promise((resolve, reject) => {
    let i = 0;
    const probar = () => {
      const restante = fechaLimite - Date.now();
      if (restante <= 0) return reject(new Error('Tiempo de conexión agotado.'));
      if (i >= ips.length) return reject(new Error('Sin IP autorizada accesible.'));
      const obj = ips[i++];
      const sock = net.connect({ host: obj.address, port, family: obj.family });
      sockets?.add(sock);
      sock.once('close', () => sockets?.delete(sock));
      sock.unref?.();
      sock.setTimeout(restante);
      let acabado = false;
      const fallar = (err) => {
        if (acabado) return;
        acabado = true;
        sock.destroy();
        if (i < ips.length && Date.now() < fechaLimite) probar();
        else reject(err);
      };
      sock.once('timeout', () => fallar(new Error('Tiempo de conexión agotado.')));
      sock.once('error', fallar);
      sock.once('connect', () => {
        if (acabado) return sock.destroy();
        if (!ipRemotaPermitida(sock.remoteAddress, ips)) {
          acabado = true; sock.destroy(); return reject(new Error('IP remota no autorizada.'));
        }
        acabado = true; sock.ref?.(); sock.removeListener('error', fallar); resolve(sock);
      });
    };
    probar();
  });
}

function escribirConContrapresion(origen, destino, trozo, onOverLimit) {
  if (onOverLimit(trozo.length) || destino.destroyed) return;
  if (!destino.write(trozo)) {
    origen.pause();
    destino.once('drain', () => { if (!origen.destroyed) origen.resume(); });
  }
}

function enlazarTunel(clientSocket, upstream, head, { exigirTls, timeoutInactividadMs, timeoutVidaMaxMs, maxBytesTunel }) {
  let bytes = 0;
  let tlsVerificado = !exigirTls;
  let cabeceraTls = Buffer.alloc(0);
  const limpiar = () => { clearTimeout(relojVida); clientSocket.destroy(); upstream.destroy(); };
  const relojVida = setTimeout(limpiar, timeoutVidaMaxMs);
  relojVida.unref?.();
  clientSocket.setTimeout(timeoutInactividadMs, limpiar);
  upstream.setTimeout(timeoutInactividadMs, limpiar);
  clientSocket.once('close', limpiar); clientSocket.once('error', limpiar);
  upstream.once('close', limpiar); upstream.once('error', limpiar);

  const excede = (n) => { bytes += n; if (bytes > maxBytesTunel) { limpiar(); return true; } return false; };
  const recibirCliente = (trozo) => {
    if (!tlsVerificado) {
      cabeceraTls = Buffer.concat([cabeceraTls, trozo]);
      if (cabeceraTls.length < 11) return;
      if (!esClientHelloTls(cabeceraTls)) return limpiar();
      tlsVerificado = true;
      const envio = cabeceraTls; cabeceraTls = Buffer.alloc(0);
      return escribirConContrapresion(clientSocket, upstream, envio, excede);
    }
    escribirConContrapresion(clientSocket, upstream, trozo, excede);
  };
  clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head?.length) recibirCliente(head);
  clientSocket.on('data', recibirCliente);
  upstream.on('data', (trozo) => escribirConContrapresion(upstream, clientSocket, trozo, excede));
}

function manejarConnect(req, clientSocket, head, ctx) {
  clientSocket.on('error', () => {});
  if (!credencialValida(req.headers['proxy-authorization'], ctx.credencial)) {
    return rechazarConnect(clientSocket, '407 Proxy Authentication Required', 'Proxy-Authenticate: Basic realm="mly-proxy"\r\n');
  }
  const dest = parsearAutoridadConnect(req.url);
  if (!dest) return rechazarConnect(clientSocket, '400 Bad Request');
  if (!ctx.puertosConnect.has(dest.port)) return rechazarConnect(clientSocket, '403 Forbidden');

  const hostUrl = net.isIPv6(dest.host) ? `[${dest.host}]` : dest.host;
  const libre = require('./asistente-web-libre.js');

  const permitirVed = ctx.permitirVedados || (ctx.permitirRutasShare && libre.esHostSharePublico(dest.host));
  resolverConPlazo(libre.resolverDestinoPublico(`https://${hostUrl}:${dest.port}/`, ctx.resolver, { permitirVedados: permitirVed }), ctx.timeoutDnsMs)
    .then(({ ips }) => {
      if (clientSocket.destroyed) return;
      return conectarAutorizada(ips, dest.port, ctx.timeoutConexionMs, ctx.sockets).then((upstream) => {
        if (clientSocket.destroyed) return upstream.destroy();
        enlazarTunel(clientSocket, upstream, head, ctx);
      });
    })
    .catch((err) => {
      const estado = /Tiempo/.test(err?.message) ? '504 Gateway Timeout'
        : /Sin IP|ECONN|ENET|EHOST/.test(err?.message) ? '502 Bad Gateway' : '403 Forbidden';
      rechazarConnect(clientSocket, estado);
    });
}

function reenviarHttp(req, res, u, host, ips, ctx) {
  if (req.destroyed || res.destroyed || res.writableEnded) return;
  const { crearLookupFijado } = require('./red-publica.js');
  const { ipRemotaPermitida } = require('./ip-publica.js');
  let bytes = 0;
  let upstream;
  const cortar = () => { clearTimeout(relojVida); upstream?.destroy(); if (!res.destroyed) res.destroy(); };
  const relojVida = setTimeout(cortar, ctx.timeoutVidaMaxMs);
  relojVida.unref?.();
  const contar = (n) => { bytes += n; if (bytes > ctx.maxBytesTunel) cortar(); };

  upstream = http.request(u, {
    method: req.method,
    headers: limpiarHopByHop(req.headers, { hostHeader: u.host, conservarUa: true }),
    agent: false,
    lookup: crearLookupFijado(host, ips)
  }, (upRes) => {
    if (!ipRemotaPermitida(upRes.socket?.remoteAddress, ips)) {
      upstream.destroy();
      if (!res.headersSent) res.writeHead(403, { connection: 'close' });
      return res.end();
    }
    res.writeHead(upRes.statusCode || 502, limpiarHopByHop(upRes.headers, { conservarUa: false }));
    upRes.on('data', (c) => contar(c.length));
    upRes.pipe(res);
  });
  upstream.setTimeout(ctx.timeoutInactividadMs, () => upstream.destroy(new Error('Tiempo agotado')));
  upstream.on('socket', (sock) => {
    sock.once('connect', () => {
      if (!ipRemotaPermitida(sock.remoteAddress, ips)) upstream.destroy(new Error('IP privada rechazada'));
    });
  });
  upstream.on('error', () => {
    clearTimeout(relojVida);
    if (!res.headersSent) res.writeHead(502, { connection: 'close' });
    if (!res.writableEnded) res.end();
  });
  res.once('close', () => { clearTimeout(relojVida); upstream.destroy(); });
  req.on('aborted', cortar);
  req.on('data', (c) => contar(c.length));
  req.pipe(upstream);
}

function manejarHttp(req, res, ctx) {
  if (!credencialValida(req.headers['proxy-authorization'], ctx.credencial)) {
    res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="mly-proxy"', connection: 'close' });
    return res.end();
  }
  let u;
  try { u = new URL(req.url); } catch { res.writeHead(400, { connection: 'close' }); return res.end(); }
  if (u.protocol !== 'http:') { res.writeHead(403, { connection: 'close' }); return res.end(); }

  resolverConPlazo(require('./asistente-web-libre.js')
    .resolverDestinoPublico(u.href, ctx.resolver, { permitirVedados: ctx.permitirVedados }), ctx.timeoutDnsMs)
    .then(({ host, ips }) => reenviarHttp(req, res, u, host, ips, ctx))
    .catch((err) => {
      if (req.destroyed || res.destroyed || res.writableEnded) return;
      const code = /Tiempo/.test(err?.message) ? 504 : 403;
      if (!res.headersSent) res.writeHead(code, { connection: 'close' });
      res.end();
    });
}

async function crearProxyPublico({
  resolver, permitirVedados = false, permitirRutasShare = true,
  puertosConnect = PUERTOS_CONNECT_DEFECTO, maxConexiones = MAX_CONEXIONES_DEFECTO,
  exigirTls = true, timeoutDnsMs = TIMEOUT_DNS_MS, timeoutConexionMs = TIMEOUT_CONEXION_MS,
  timeoutInactividadMs = TIMEOUT_INACTIVIDAD_MS, timeoutVidaMaxMs = TIMEOUT_VIDA_MAX_MS, maxBytesTunel = MAX_BYTES_TUNEL
} = {}) {
  const credencial = crearCredencial();
  const sockets = new Set();
  const clientes = new Set();
  const ctx = {
    resolver, permitirVedados, permitirRutasShare, credencial, sockets, puertosConnect, maxConexiones,
    exigirTls, timeoutDnsMs, timeoutConexionMs, timeoutInactividadMs, timeoutVidaMaxMs, maxBytesTunel
  };
  const server = http.createServer(
    { maxHeaderSize: MAX_CABECERAS_BYTES, headersTimeout: timeoutConexionMs, requestTimeout: timeoutInactividadMs },
    (req, res) => manejarHttp(req, res, ctx)
  );

  server.on('connection', (s) => {
    if (clientes.size >= maxConexiones) { s.destroy(); return; }
    clientes.add(s); sockets.add(s);
    s.once('close', () => { clientes.delete(s); sockets.delete(s); });
  });
  server.on('connect', (req, sock, head) => manejarConnect(req, sock, head, ctx));
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', () => { server.off('error', no); ok(); });
  });
  server.unref();
  const { port } = server.address();
  return {
    port, credencial, proxyRules: `http=127.0.0.1:${port};https=127.0.0.1:${port}`,
    cerrar: () => new Promise(r => {
      credencialesPorPuerto.delete(port);
      for (const s of sockets) s.destroy();
      sockets.clear(); clientes.clear();
      server.close(() => r());
      server.closeAllConnections?.();
    })
  };
}

const instancias = new Map();
const credencialesPorPuerto = new Map();
const sesionesConProxy = new WeakMap();
const setProxyOriginal = new WeakMap();
const enSetProxyPropio = new WeakSet();
const generacionProxy = new WeakMap();
let hooksAppRegistrados = false;

function resolverLoginProxy(wc, authInfo, callback) {
  if (!authInfo?.isProxy || authInfo.host !== '127.0.0.1') return false;
  const entrada = credencialesPorPuerto.get(authInfo.port);
  const ses = wc?.session;
  if (!entrada || !ses || !entrada.sesiones.has(ses)) return false;
  callback(entrada.credencial.usuario, entrada.credencial.clave);
  return true;
}

function registrarHooksEnApp() {
  if (hooksAppRegistrados) return;
  hooksAppRegistrados = true;
  try {
    const { app } = require('electron');
    if (!app?.on) return;
    app.on('login', (event, wc, _details, authInfo, callback) => {
      if (resolverLoginProxy(wc, authInfo, (u, p) => { event.preventDefault(); callback(u, p); })) return;
    });
    app.once?.('will-quit', () => {
      for (const p of instancias.values()) p.then(inst => inst.cerrar()).catch(() => {});
      instancias.clear(); credencialesPorPuerto.clear();
    });
  } catch {  }
}

function invalidarSesionPorReconfiguracion(ses) {
  generacionProxy.set(ses, (generacionProxy.get(ses) || 0) + 1);
  sesionesConProxy.delete(ses);
  for (const entrada of credencialesPorPuerto.values()) entrada.sesiones.delete(ses);
  require('./asistente-web-libre.js').invalidarEstadoProxy?.(ses);
}

function vigilarReconfiguracionDeProxy(ses) {
  if (setProxyOriginal.has(ses) || typeof ses.setProxy !== 'function') return;
  const orig = ses.setProxy.bind(ses);
  setProxyOriginal.set(ses, orig);
  ses.setProxy = (...args) => {
    if (!enSetProxyPropio.has(ses)) invalidarSesionPorReconfiguracion(ses);
    return orig(...args);
  };
}

function registrarSesionEnProxy(proxy, ses) {
  registrarHooksEnApp();
  let entrada = credencialesPorPuerto.get(proxy.port);
  if (!entrada) { entrada = { credencial: proxy.credencial, sesiones: new WeakSet() }; credencialesPorPuerto.set(proxy.port, entrada); }
  if (ses) entrada.sesiones.add(ses);
}

function obtenerProxyPublico({ permitirVedados = false } = {}) {
  const clave = permitirVedados ? 'con-vedados' : 'estricto';
  if (!instancias.has(clave)) {
    registrarHooksEnApp();
    const promesa = crearProxyPublico({ permitirVedados }).catch((e) => { instancias.delete(clave); throw e; });
    instancias.set(clave, promesa);
  }
  return instancias.get(clave);
}

function aplicarProxyPublico(ses, { permitirVedados = false, bypass = '<-loopback>', respetarProxySistema = false, resolver } = {}) {
  const tieneSetProxy = Boolean(ses && 'setProxy' in ses && typeof ses.setProxy === 'function');
  if (!tieneSetProxy) {
    if (process.versions.electron) return Promise.reject(new Error('La sesión de Chromium no admite aislamiento por proxy.'));
    return Promise.resolve({ ok: true, simulado: true });
  }
  if (!resolver && sesionesConProxy.has(ses)) return sesionesConProxy.get(ses);
  vigilarReconfiguracionDeProxy(ses);
  const genInicial = generacionProxy.get(ses) || 0;
  const tarea = (async () => {
    if (respetarProxySistema && 'resolveProxy' in ses && typeof ses.resolveProxy === 'function') {
      const actual = await ses.resolveProxy('https://example.com');
      if (actual && actual !== 'DIRECT' && !/^PROXY 127\.0\.0\.1:/i.test(actual)) {
        throw new Error(`Proxy del sistema incompatible con el aislamiento DNS (${actual}): navegación vigilada bloqueada.`);
      }
    }
    const proxy = resolver
      ? await crearProxyPublico({ resolver, permitirVedados })
      : await obtenerProxyPublico({ permitirVedados });
    if ((generacionProxy.get(ses) || 0) !== genInicial) {
      throw new Error('La configuración de proxy de la sesión fue invalidada durante su aplicación.');
    }
    registrarSesionEnProxy(proxy, ses);
    let promesaSetProxy;
    enSetProxyPropio.add(ses);
    try { promesaSetProxy = ses.setProxy({ proxyRules: proxy.proxyRules, proxyBypassRules: bypass }); }
    finally { enSetProxyPropio.delete(ses); }
    await promesaSetProxy;
    if ((generacionProxy.get(ses) || 0) !== genInicial) {
      throw new Error('La configuración de proxy de la sesión fue invalidada durante su aplicación.');
    }
    await ses.closeAllConnections?.();
    if ((generacionProxy.get(ses) || 0) !== genInicial) {
      throw new Error('La configuración de proxy de la sesión fue invalidada durante su aplicación.');
    }
    return { ok: true, port: proxy.port, credencial: proxy.credencial };
  })().catch((err) => {
    if (!resolver && sesionesConProxy.get(ses) === tarea) sesionesConProxy.delete(ses);
    throw err;
  });
  if (!resolver) sesionesConProxy.set(ses, tarea);
  return tarea;
}

module.exports = { crearProxyPublico, obtenerProxyPublico, aplicarProxyPublico, limpiarHopByHop, resolverLoginProxy, esClientHelloTls };
