const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const NOMBRE = '.migracion-webtoon.json';

const { escribirDurable, sincronizarDirectorio } = require('./escritura-durable.js');

function leerDiario(dir) {
  let diario;
  try { diario = JSON.parse(fs.readFileSync(path.join(dir, NOMBRE), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; return null; }
  const cursor = path.join(dir, NOMBRE + '.cursor');
  diario.siguiente = fs.existsSync(cursor) ? Number(fs.readFileSync(cursor, 'utf8')) : 0;
  return diario;
}

function pasosDe(dir, { mapa }, prefijo) {
  const pasos = [];
  const etapas = [];
  for (const sub of ['', 'comic']) {
    const carpeta = path.join(dir, sub);
    if (!fs.existsSync(carpeta)) continue;
    for (const nombre of fs.readdirSync(carpeta)) {
      const match = nombre.match(sub ? /^chapter_(\d+)$/ : /^chapter_(\d+)(\.[a-z]{2,8})?\.html$/);
      if (!match) continue;
      const de = Number(match[1]);
      const a = mapa.get(de);
      if (a === undefined || a === de) continue;
      const origen = path.join(sub, nombre);
      const provisional = path.join(sub, prefijo + nombre);
      const destino = path.join(sub, nombre.replace(`chapter_${de}`, `chapter_${a}`));
      pasos.push({ origen, destino: provisional });
      etapas.push({ origen: provisional, destino, de, a, html: !sub });
    }
  }
  const salidas = new Set(pasos.map(p => p.origen));
  for (const etapa of etapas) {
    if (!salidas.has(etapa.destino) && fs.existsSync(path.join(dir, etapa.destino))) {
      pasos.push({ origen: etapa.destino, destino: path.join('fuera-del-indice', path.dirname(etapa.destino), prefijo + path.basename(etapa.destino)) });
    }
    pasos.push(etapa);
  }
  return pasos;
}

function crearDiario(dir, plan, datos) {
  const diario = { pasos: pasosDe(dir, plan, `realinear_${randomUUID()}_`), siguiente: 0, datos };
  if (diario.pasos.length) {
    quitarDurable(dir, NOMBRE + '.cursor');
    escribirDurable(path.join(dir, NOMBRE), JSON.stringify(diario));
  }
  return diario;
}

function aplicarPaso(dir, paso, actualizarHtml) {
  const origen = path.join(dir, paso.origen);
  const destino = path.join(dir, paso.destino);
  if (fs.existsSync(origen)) {
    if (fs.existsSync(destino)) throw new Error(`Destino de realineado ocupado: ${destino}`);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.renameSync(origen, destino);
  } else if (!fs.existsSync(destino)) {
    throw new Error(`Faltan origen y destino del realineado: ${origen}`);
  }

  const carpetaOrigen = path.dirname(origen);
  for (let carpeta = path.dirname(destino); carpeta !== dir; carpeta = path.dirname(carpeta)) {
    if (carpeta !== carpetaOrigen) sincronizarDirectorio(carpeta);
  }
  sincronizarDirectorio(carpetaOrigen);
  if (carpetaOrigen !== dir) sincronizarDirectorio(dir);
  if (paso.html) actualizarHtml(destino, paso.de, paso.a, escribirDurable);
}

function ejecutarDiario(dir, diario, actualizarHtml) {
  if (diario.pasos.length) sincronizarDirectorio(dir);
  while (diario.siguiente < diario.pasos.length) {
    aplicarPaso(dir, diario.pasos[diario.siguiente], actualizarHtml);
    const siguiente = diario.siguiente + 1;
    escribirDurable(path.join(dir, NOMBRE + '.cursor'), String(siguiente));
    diario.siguiente = siguiente;
  }
}

function quitarDurable(dir, nombre) {
  fs.rmSync(path.join(dir, nombre), { force: true });
  sincronizarDirectorio(dir);
}

function cerrarDiario(dir) {
  quitarDurable(dir, NOMBRE);
  quitarDurable(dir, NOMBRE + '.cursor');
}

module.exports = { leerDiario, crearDiario, ejecutarDiario, cerrarDiario };
