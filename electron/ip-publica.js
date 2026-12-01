const net = require('node:net');

function parsearIpv4Bytes(texto) {
  if (!net.isIPv4(texto)) return null;
  const partes = texto.split('.');
  if (partes.length !== 4) return null;
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const n = Number(partes[i]);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out[i] = n;
  }
  return out;
}

function expandirGruposIpv6(lado, colaV4) {
  if (!lado) return [];
  const trozos = lado.split(':');
  const palabras = [];
  for (let i = 0; i < trozos.length; i++) {
    const t = trozos[i];
    if (colaV4 && i === trozos.length - 1 && t.includes('.')) {
      const v4 = parsearIpv4Bytes(t);
      if (!v4) return null;
      palabras.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
    } else {
      if (!/^[0-9a-f]{1,4}$/i.test(t)) return null;
      palabras.push(parseInt(t, 16));
    }
  }
  return palabras;
}

function parsearIpv6Bytes(texto) {
  if (texto.includes('%') || !net.isIPv6(texto)) return null;
  const mitades = texto.split('::');
  if (mitades.length > 2) return null;
  const izq = expandirGruposIpv6(mitades[0], mitades.length === 1);
  const der = mitades.length === 2 ? expandirGruposIpv6(mitades[1], true) : [];
  if (!izq || !der) return null;
  const ceros = 8 - izq.length - der.length;
  if (mitades.length === 1 ? ceros !== 0 : ceros < 1) return null;
  const palabras = [...izq, ...new Array(ceros).fill(0), ...der];
  const out = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    out[i * 2] = (palabras[i] >> 8) & 0xff;
    out[i * 2 + 1] = palabras[i] & 0xff;
  }
  return out;
}

function parsearIp(cruda) {
  if (typeof cruda !== 'string') return null;
  const texto = cruda.trim().replace(/^\[|\]$/g, '');
  if (!texto || texto.includes('%')) return null;
  const v4 = parsearIpv4Bytes(texto);
  if (v4) return { family: 4, bytes: v4 };
  const v6 = parsearIpv6Bytes(texto);
  if (v6) return { family: 6, bytes: v6 };
  return null;
}

function esIpv4NoPublica(b) {
  const [a, c, d] = b;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && (c & 0xc0) === 64)
    || (a === 169 && c === 254)
    || (a === 172 && (c & 0xf0) === 16)
    || (a === 192 && c === 168)
    || (a === 192 && c === 0 && (d === 0 || d === 2))
    || (a === 192 && c === 88 && d === 99)
    || (a === 198 && (c & 0xfe) === 18)
    || (a === 198 && c === 51 && d === 100)
    || (a === 203 && c === 0 && d === 113);
}

function esIpv6NoPublica(b) {
  if ((b[0] & 0xe0) !== 0x20) return true;
  if (b[0] === 0x20 && b[1] === 0x02) return true;
  if (b[0] === 0x20 && b[1] === 0x01) {
    if ((b[2] & 0xfe) === 0x00) return true;
    if (b[2] === 0x0d && b[3] === 0xb8) return true;
  }
  if (b[0] === 0x3f && b[1] === 0xff && (b[2] & 0xf0) === 0x00) return true;
  return false;
}

function ipPrivada(ip) {
  const p = parsearIp(ip);
  if (!p) return true;
  return p.family === 4 ? esIpv4NoPublica(p.bytes) : esIpv6NoPublica(p.bytes);
}

function desenvolverIpv4Mapeada(p) {
  if (!p || p.family !== 6) return p;
  for (let i = 0; i < 10; i++) if (p.bytes[i] !== 0) return p;
  if (p.bytes[10] !== 0xff || p.bytes[11] !== 0xff) return p;
  return { family: 4, bytes: p.bytes.subarray(12, 16) };
}

function mismaIp(a, b) {
  const pa = desenvolverIpv4Mapeada(parsearIp(a));
  const pb = desenvolverIpv4Mapeada(parsearIp(b));
  if (!pa || !pb || pa.family !== pb.family) return false;
  for (let i = 0; i < pa.bytes.length; i++) if (pa.bytes[i] !== pb.bytes[i]) return false;
  return true;
}

function ipRemotaPermitida(remota, autorizadas) {
  const p = desenvolverIpv4Mapeada(parsearIp(remota));
  if (!p) return false;
  const esPriv = p.family === 4 ? esIpv4NoPublica(p.bytes) : esIpv6NoPublica(p.bytes);
  if (esPriv) return false;
  return (Array.isArray(autorizadas) ? autorizadas : []).some(r => mismaIp(remota, typeof r === 'string' ? r : r?.address));
}

module.exports = { ipPrivada, mismaIp, ipRemotaPermitida };
