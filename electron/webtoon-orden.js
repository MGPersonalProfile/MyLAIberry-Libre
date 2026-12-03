const fs = require('node:fs');
const path = require('node:path');
const { limpiarAutor, esUrlDeWebtoon } = require('./scrapers/webtoon.js');
const { claveDeCapitulo } = require('./realinear-capitulos.js');

const esObraWebtoon = (obra) => !!obra && (obra.source === 'Webtoon' || esUrlDeWebtoon(obra.url));

function autorEstaSucio(author) {
  if (typeof author !== 'string' || !author) return false;
  return /[\r\n\t]/.test(author)
    || /\s+,/.test(author)
    || /\b(?:author\s+info|informaci[oó]n\s+del\s+autor|infos?\s+auteur|autoreninfo)\b/i.test(author);
}

function normalizarAutorGuardado(author, source, url) {
  if (typeof author !== 'string') return author;
  if (source === 'Webtoon' || esUrlDeWebtoon(url)) return limpiarAutor(author);
  return author.replace(/[\s\u00a0]+/g, ' ').trim();
}

function episodioDeEntrada(ch) {
  const directo = Number(ch?.episodeNo);
  if (Number.isInteger(directo) && directo > 0) return directo;
  const m = String(ch?.url || '').match(/episode_no=(\d+)/i);
  const n = m ? Number(m[1]) : 0;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function necesitaReordenarWebtoon(obra) {
  if (!esObraWebtoon(obra) || !Array.isArray(obra.chapterList) || obra.chapterList.length < 2) return false;
  let previo = 0;
  for (const ch of obra.chapterList) {
    const ep = episodioDeEntrada(ch);
    if (!ep) return false;
    if (ep < previo) return true;
    previo = ep;
  }
  return false;
}

function indiceTruncadoWebtoon(obra) {
  if (!esObraWebtoon(obra)) return false;
  if (Array.isArray(obra.episodiosElegidos) && obra.episodiosElegidos.length > 0) return false;
  if (!Array.isArray(obra.chapterList) || obra.chapterList.length < 100) return false;
  const primero = episodioDeEntrada(obra.chapterList[0]);
  return primero !== null && primero > 10;
}

const necesitaReleerWebtoon = (obra) => necesitaReordenarWebtoon(obra) || indiceTruncadoWebtoon(obra);

function planDesdeManifiestos(dir, lista) {
  const dirComic = path.join(dir, 'comic');
  if (!fs.existsSync(dirComic) || !Array.isArray(lista) || !lista.length) return null;
  const porClave = new Map();
  const porEp = new Map();
  lista.forEach((ch, idx) => {
    if (ch?.url) porClave.set(claveDeCapitulo(ch.url), idx);
    const ep = episodioDeEntrada(ch);
    if (ep !== null) porEp.set(String(ep), idx);
  });
  let entradas;
  try { entradas = fs.readdirSync(dirComic, { withFileTypes: true }); } catch { return null; }
  const mapa = new Map();
  const destinos = new Set();
  for (const ent of entradas) {
    if (!ent.isDirectory()) continue;
    const m = ent.name.match(/^chapter_(\d+)$/);
    if (!m) continue;
    const de = Number(m[1]);
    let man;
    try { man = JSON.parse(fs.readFileSync(path.join(dirComic, ent.name, 'manifest.json'), 'utf8')); }
    catch { return null; }
    const a = (man?.url ? porClave.get(claveDeCapitulo(man.url)) : undefined)
      ?? (man?.episodio ? porEp.get(String(man.episodio)) : undefined);
    if (a === undefined || destinos.has(a)) return null;
    destinos.add(a);
    mapa.set(de, a);
  }
  const cambia = [...mapa].some(([de, a]) => de !== a);
  return cambia ? { mapa, huerfanos: [], cambia: true } : null;
}

module.exports = {
  esObraWebtoon,
  autorEstaSucio,
  normalizarAutorGuardado,
  episodioDeEntrada,
  necesitaReordenarWebtoon,
  indiceTruncadoWebtoon,
  necesitaReleerWebtoon,
  planDesdeManifiestos
};
