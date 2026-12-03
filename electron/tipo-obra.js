const fs = require('node:fs');
const path = require('node:path');
const { textoPlano } = require('./capitulo-valido.js');

const TIPO_TEXTO = 'texto';
const TIPO_IMAGEN = 'imagen';
const TIPOS_DE_OBRA = Object.freeze([TIPO_TEXTO, TIPO_IMAGEN]);

const DOMINIOS_COMIC_PUROS = Object.freeze([

  'webtoons.com', 'webtoon.com',
  'flamecomics.xyz', 'flamecomics.com', 'flamescans.org',
  'mangadex.org',
  'asurascans.com', 'asuracomic.net', 'asuratoon.com',

  'zonatmo.org', 'zonatmo.com', 'visortmo.com', 'lectortmo.com', 'tumangaonline.com', 'tumangaonline.cl',
  'lectormo.com', 'tmofans.com', 'tmomanga.com', 'tumanga.org',
  'lector-mangas.lat', 'lectormangaa.com', 'lectormanga.com', 'lectormanga.lat', 'lectorjpg.com', 'visorjpg.lat',
  'olympusxyz.com', 'olympusbiblioteca.com', 'leerolympus.com', 'olympusscanlation.com',
  'ikigaimangas.com', 'manhwaweb.com', 'inmanga.com', 'm440.in', 'mangas.in', 'mangaoni.com',
  'leercapitulo.co', 'leercapitulo.re', 'vermanhwa.com', 'mangaesp.co', 'manhwas.net', 'manhwalatino.org',

  'comick.io', 'comick.cc', 'comick.dev', 'comick.fun', 'comicu.com', 'comicu.co',
  'bato.to', 'manganato.com', 'mangakakalot.com', 'mangaplus.shueisha.co.jp', 'mangapark.net',
  'mangasee123.com', 'mangalife.us', 'weebcentral.com', 'reaperscans.com', 'qimanga.com', 'toonkotsu.com',
  'luminousscans.com', 'toonily.com', 'toomics.com', 'lezhin.com', 'lezhinus.com', 'tappytoon.com', 'manta.net',
  'pocketcomics.com'
]);

const DOMINIOS_MIXTOS = Object.freeze(['tapas.io']);

const FUENTES_COMIC = new Set([
  'webtoon', 'flame comics', 'mangadex', 'asura scans', 'zonatmo', 'tumangaonline', 'tmo',
  'lectormanga', 'lector manga', 'olympus', 'olympus scanlation', 'comick', 'comicu', 'tapas',
  'bato', 'batoto', 'reaper scans', 'reaperscans', 'qimanga', 'toonkotsu', 'ikigai mangas',
  'manhwaweb', 'inmanga', 'leercapitulo', 'tumanga', 'm440', 'vermanhwa', 'mangaoni', 'manta',
  'tappytoon', 'lezhin', 'toomics', 'mangaplus'
]);

const normalizarFuente = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

function hostDe(url) {
  if (typeof url !== 'string' || !url.trim()) return '';
  try {
    const u = new URL(url.trim());
    if (!/^https?:$/i.test(u.protocol)) return '';
    return u.hostname.toLowerCase();
  } catch { return ''; }
}

const coincideDominio = (host, lista) => !!host && lista.some(d => host === d || host.endsWith('.' + d));

function esProveedorMixto(obra) {
  const host = hostDe(obra?.url);
  if (coincideDominio(host, DOMINIOS_MIXTOS)) return true;
  return !host && normalizarFuente(obra?.source) === 'tapas';
}

function esProveedorPuroDeComic(obra) {
  const url = obra?.url;
  if (url) {
    const { esUrlDeComic } = require('./scrapers/index.js');
    const { esUrlDeComicSinSoporte } = require('./scrapers/comic-sin-soporte.js');
    if (esUrlDeComic(url) || esUrlDeComicSinSoporte(url)) return true;
  }
  const host = hostDe(url);
  if (coincideDominio(host, DOMINIOS_COMIC_PUROS)) return true;
  const fuente = normalizarFuente(obra?.source);
  return !!fuente && fuente !== 'tapas' && FUENTES_COMIC.has(fuente);
}

function esProveedorDeComic(obra) {
  return esProveedorPuroDeComic(obra) || esProveedorMixto(obra);
}

function tieneCarpetaDeComic(carpeta) {
  const dirComic = path.join(carpeta, 'comic');
  try {
    const entradas = fs.readdirSync(dirComic, { withFileTypes: true });
    return entradas.some(e => e.isDirectory() && /^chapter_\d+$/.test(e.name));
  } catch { return false; }
}

function clasificarHtmlCapitulo(html) {
  if (!html || typeof html !== 'string') return null;
  if (/data-tipo=["']comic["']|class=["'][^"']*comic-(?:chapter|panel)[^"']*["']/i.test(html)) return 'comic';
  const imgs = (html.match(/<img\b/gi) || []).length;
  const largo = textoPlano(html).length;
  if (imgs >= 5 && largo < 1500) return 'vinetas';
  if (largo >= 400) return 'texto';
  return null;
}

function analizarCapitulosEnDisco(carpeta) {
  if (!carpeta || typeof carpeta !== 'string') return null;
  if (tieneCarpetaDeComic(carpeta)) return TIPO_IMAGEN;
  let archivos;
  try {
    archivos = fs.readdirSync(carpeta)
      .filter(f => /^chapter_\d+\.html$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
      .slice(0, 5);
  } catch { return null; }
  if (!archivos.length) return null;
  let vinetas = 0, textos = 0;
  for (const archivo of archivos) {
    let html;
    try { html = fs.readFileSync(path.join(carpeta, archivo), 'utf8'); } catch { continue; }
    const clase = clasificarHtmlCapitulo(html);
    if (clase === 'comic') return TIPO_IMAGEN;
    if (clase === 'vinetas') vinetas++;
    else if (clase === 'texto') textos++;
  }
  if (vinetas > 0 && vinetas >= textos) return TIPO_IMAGEN;
  if (textos > 0) return TIPO_TEXTO;
  return null;
}

function derivarTipoObra(obra, { carpeta } = {}) {
  if (!obra || typeof obra !== 'object') return TIPO_TEXTO;
  if (obra.esComic === true || obra.tipo === 'comic') return TIPO_IMAGEN;
  const enDisco = carpeta ? analizarCapitulosEnDisco(carpeta) : null;
  if (enDisco === TIPO_IMAGEN) return TIPO_IMAGEN;
  if (esProveedorPuroDeComic(obra)) return TIPO_IMAGEN;

  if (esProveedorMixto(obra) && enDisco === TIPO_TEXTO) return TIPO_TEXTO;
  if (obra.tipoObra === TIPO_IMAGEN) return TIPO_IMAGEN;
  return TIPO_TEXTO;
}

function tipoDeObra(obra) {
  if (obra?.tipoObra === TIPO_IMAGEN || obra?.tipoObra === TIPO_TEXTO) return obra.tipoObra;
  return derivarTipoObra(obra);
}

module.exports = {
  TIPOS_DE_OBRA,
  esProveedorDeComic,
  analizarCapitulosEnDisco,
  derivarTipoObra,
  tipoDeObra
};
