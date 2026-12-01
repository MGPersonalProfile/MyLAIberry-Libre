const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { Readable } = require('node:stream');
const zlib = require('node:zlib');

const MAX_SALTOS_DEFECTO = 5;
const ESTADOS_SIN_CUERPO = new Set([101, 204, 205, 304]);

function urlPublica(cruda, base) {
  if (typeof cruda !== 'string' || !cruda.trim()) return '';
  try {
    const resuelta = base ? new URL(cruda.trim(), base).href : cruda.trim();
    return require('./asistente-web-libre.js').comprobarForma(resuelta).href;
  } catch {
    return '';
  }
}

function esFetchMockeado() {
  return Boolean(globalThis.fetch?.mock) || globalThis.fetch?.name !== 'fetch';
}

function crearLookupFijado(hostEsperado, ips) {
  const { ipPrivada } = require('./ip-publica.js');
  const autorizadas = (Array.isArray(ips) ? ips : []).map(r => {
    const address = typeof r === 'string' ? r : String(r?.address || '');
    const family = (typeof r === 'object' && (r?.family === 4 || r?.family === 6)) ? r.family : net.isIP(address);
    return { address, family };
  });
  const esperado = String(hostEsperado || '').replace(/^\[|\]$/g, '').toLowerCase();
  return (hostname, opciones, callback) => {
    const cb = typeof opciones === 'function' ? opciones : callback;
    const opts = typeof opciones === 'function' ? {} : (opciones || {});
    const pedido = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
    if (pedido !== esperado) return cb(new Error(`DNS fijado: intento de resolver ${pedido} en lugar de ${esperado}.`));
    if (!autorizadas.length || autorizadas.some(r => !r.family || ipPrivada(r.address))) {
      return cb(new Error('Esa dirección apunta a la red de casa: no se abre.'));
    }
    const elegidas = opts.family ? autorizadas.filter(r => r.family === opts.family) : autorizadas;
    if (!elegidas.length) {
      return cb(Object.assign(new Error(`Sin IP autorizada de familia IPv${opts.family} para ${esperado}.`), { code: 'ENOTFOUND' }));
    }
    if (opts.all) return cb(null, elegidas.map(r => ({ address: r.address, family: r.family })));
    return cb(null, elegidas[0].address, elegidas[0].family);
  };
}

function ipAutorizada(remota, ips) {
  return require('./ip-publica.js').ipRemotaPermitida(remota, ips);
}

function uaApiExplicito(extra) {
  if (!extra) return null;
  const pares = extra instanceof Headers ? [...extra.entries()] : Object.entries(extra);
  const hallado = pares.find(([k]) => k.toLowerCase() === 'user-agent');
  return hallado && /^MyLAIberry\//.test(String(hallado[1])) ? String(hallado[1]) : null;
}

function prepararCabecerasFijadas(u, extra, credentials) {
  const ua = require('./user-agent.js');
  const apiUa = uaApiExplicito(extra);
  const base = ua.cabeceras(extra, { clienteApi: Boolean(apiUa) });
  const cab = {};
  let tieneEnc = false;
  for (const [k, v] of Object.entries(base)) {
    const kl = k.toLowerCase();
    if (credentials === 'omit' && kl === 'cookie') continue;
    if (kl === 'host') continue;
    if (kl === 'accept-encoding') tieneEnc = true;
    cab[k] = v;
  }
  cab.Host = u.host;
  if (!tieneEnc) cab['Accept-Encoding'] = 'gzip, deflate, br';
  return cab;
}

function construirRespuestaWeb(res, urlHref, metodo) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) { for (const item of v) headers.append(k, item); }
    else headers.set(k, String(v));
  }
  const status = res.statusCode || 500;
  const sinCuerpo = metodo === 'HEAD' || ESTADOS_SIN_CUERPO.has(status);
  let flujo = res;
  if (!sinCuerpo) {
    const enc = String(res.headers['content-encoding'] || '').toLowerCase().trim();
    if (enc === 'gzip' || enc === 'x-gzip') { flujo = res.pipe(zlib.createGunzip()); headers.delete('content-encoding'); headers.delete('content-length'); }
    else if (enc === 'deflate') { flujo = res.pipe(zlib.createInflate()); headers.delete('content-encoding'); headers.delete('content-length'); }
    else if (enc === 'br') { flujo = res.pipe(zlib.createBrotliDecompress()); headers.delete('content-encoding'); headers.delete('content-length'); }
  } else {
    res.resume();
  }
  const respuesta = new Response(sinCuerpo ? null : Readable.toWeb(flujo), { status, statusText: res.statusMessage || '', headers });
  Object.defineProperty(respuesta, 'url', { value: urlHref });
  return respuesta;
}

async function pedirConIpFijada(url, { ips, method = 'GET', headers, body, signal, credentials = 'omit' } = {}) {
  const u = url instanceof URL ? url : new URL(String(url));
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const { ipPrivada } = require('./asistente-web-libre.js');
  const autorizadas = (Array.isArray(ips) ? ips : []).map(r => {
    const address = typeof r === 'string' ? r : String(r?.address || '');
    const family = (typeof r === 'object' && (r?.family === 4 || r?.family === 6)) ? r.family : net.isIP(address);
    return { address, family };
  });
  if (!autorizadas.length || autorizadas.some(r => !r.family || ipPrivada(r.address))) {
    throw new Error('Esa dirección apunta a la red de casa: no se abre.');
  }
  if (signal?.aborted) throw signal.reason || Object.assign(new Error('Petición cancelada.'), { name: 'AbortError' });

  const esHttps = u.protocol === 'https:';
  const metodo = String(method || 'GET').toUpperCase();
  const cliente = esHttps ? https : http;
  const opcionesReq = {
    method: metodo,
    headers: prepararCabecerasFijadas(u, headers, credentials),
    agent: false,
    lookup: crearLookupFijado(host, autorizadas),
    ...(esHttps && !net.isIP(host) ? { servername: host } : {})
  };

  return new Promise((resolve, reject) => {
    let resuelto = false;
    const fallar = (err) => { if (!resuelto) { resuelto = true; reject(err); } };
    const req = cliente.request(u, opcionesReq, (res) => {
      if (!ipAutorizada(res.socket?.remoteAddress, autorizadas)) {
        res.destroy();
        return fallar(new Error('Conexión a dirección IP no autorizada.'));
      }
      if (!resuelto) { resuelto = true; resolve(construirRespuestaWeb(res, u.href, metodo)); }
    });
    const alAbortar = () => {
      const err = signal.reason || Object.assign(new Error('Petición cancelada.'), { name: 'AbortError' });
      req.destroy(err);
      fallar(err);
    };
    if (signal) signal.addEventListener('abort', alAbortar, { once: true });
    req.on('socket', (sock) => {
      sock.once('connect', () => {
        if (!ipAutorizada(sock.remoteAddress, autorizadas)) {
          req.destroy(new Error('Conexión a dirección IP no autorizada.'));
        }
      });
    });
    req.on('error', (err) => { signal?.removeEventListener('abort', alAbortar); fallar(err); });
    req.on('close', () => signal?.removeEventListener('abort', alAbortar));
    if (body !== undefined && body !== null) {
      if (Buffer.isBuffer(body) || typeof body === 'string') req.end(body);
      else if (body instanceof Uint8Array) req.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
      else if (body instanceof ArrayBuffer) req.end(Buffer.from(body));
      else req.end(String(body));
    } else {
      req.end();
    }
  });
}

async function pedirPublico(url, { pedir, navegador = false, resolver, maxSaltos = MAX_SALTOS_DEFECTO, soloHttps = false, ...opciones } = {}) {
  const libre = require('./asistente-web-libre.js');
  const ua = require('./user-agent.js');
  let actual = String(url);
  for (let salto = 0; salto <= maxSaltos; salto++) {
    const u = await libre.comprobarDestino(actual, resolver);
    if (soloHttps && u.protocol !== 'https:') throw new Error(`${u.hostname} · sólo https`);
    const optsRed = { ...opciones, credentials: 'omit', redirect: maxSaltos > 0 ? 'manual' : 'error' };
    const r = pedir
      ? await pedir(u.href, optsRed)
      : navegador
        ? await ua.fetchElectron(u.href, optsRed)
        : esFetchMockeado()
          ? await globalThis.fetch(u.href, { ...optsRed, headers: ua.cabeceras(optsRed.headers, { clienteApi: Boolean(uaApiExplicito(optsRed.headers)) }) })
          : await pedirConIpFijada(u, { ...optsRed, ips: u.ipsAutorizadas });
    const destino = r.status >= 300 && r.status < 400 && r.headers?.get?.('location');
    if (!destino) return r;
    await r.body?.cancel?.();
    if (salto >= maxSaltos) throw new Error(maxSaltos === 0 ? 'Redirección no permitida.' : 'Demasiadas redirecciones.');
    actual = new URL(destino, u.href).href;
  }
  throw new Error('Demasiadas redirecciones.');
}

module.exports = { urlPublica, pedirPublico, pedirConIpFijada, crearLookupFijado, esFetchMockeado, MAX_SALTOS_DEFECTO };
