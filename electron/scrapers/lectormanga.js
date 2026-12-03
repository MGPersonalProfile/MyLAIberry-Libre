const { JSDOM } = require('jsdom');
const { exigirQueNoSeaUnReto } = require('./navegar.js');
const { pedirComic } = require('./comic-red.js');
const { urlHttp, datosComic, tituloCapitulo, descargadorComic } = require('./comic.js');
const { cabeceras } = require('../user-agent.js');

const origen = 'https://lector-mangas.lat';
const fuente = 'lectormanga';
const nombre = 'LectorManga';
const DOMINIO_WEB = /^(?:www\.)?(?:lector-mangas\.lat|lectormangaa\.com)$/i;
const DOMINIO_IMG = /(^|\.)(lector-mangas\.lat|zerocomics\.net)$/i;
const NO_SERIE = new Set(['genre', 'page', 'search', 'popular', 'latest', 'tag']);

function rutaDe(url) {
  const u = urlHttp(url);
  if (!u || !DOMINIO_WEB.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/comics\/([a-z0-9][a-z0-9-]*)(?:\/capitulo-([a-z0-9._-]+))?\/?$/i);
  if (!m || NO_SERIE.has(m[1].toLowerCase())) return null;
  return { slug: m[1].toLowerCase(), cap: m[2] || '' };
}

const esUrlDeLectorManga = url => !!rutaDe(url);
const idDeObra = url => rutaDe(url)?.slug || '';

function imagenSegura(bruta) {
  const u = urlHttp(bruta);
  return u && u.protocol === 'https:' && DOMINIO_IMG.test(u.hostname) ? u.href : '';
}

const numeroLimpio = n => String(n || '').trim().replace(/\.(\d*?)0+$/, (_, d) => d ? `.${d}` : '');

function estadoDe(doc) {
  const intro = doc.querySelector('.serie-seo-intro')?.textContent || '';
  if (/estado\s+finalizado/i.test(intro)) return true;
  if (/estado\s+en\s+emisi[oó]n/i.test(intro)) return false;
  return undefined;
}

function episodiosDe(doc, slug) {
  const vistos = new Map();
  for (const a of doc.querySelectorAll('a[href*="/capitulo-"]')) {
    let href;
    try { href = new URL(a.getAttribute('href'), origen).href; } catch { continue; }
    const ruta = rutaDe(href);
    if (!ruta || ruta.slug !== slug || !ruta.cap || vistos.has(ruta.cap)) continue;
    const numero = numeroLimpio(ruta.cap);
    vistos.set(ruta.cap, {
      title: tituloCapitulo(numero, 'es'),
      url: `${origen}/comics/${slug}/capitulo-${ruta.cap}`,
      episodeNo: ruta.cap,
      numero,
      idioma: 'es'
    });
  }
  return [...vistos.values()].sort((a, b) => Number(a.numero) - Number(b.numero));
}

async function obtenerEpisodios(url, _onProgress, opciones) {
  const ruta = rutaDe(url);
  if (!ruta) throw new Error(nombre);
  const canon = `${origen}/comics/${ruta.slug}`;
  const html = await pedirComic(canon, r => r.text());
  const doc = new JSDOM(html).window.document;
  const episodios = episodiosDe(doc, ruta.slug);
  if (!episodios.length) {
    exigirQueNoSeaUnReto(nombre, { titulo: doc.title, texto: doc.body?.textContent, documento: doc, url: canon });
    throw new Error(`${nombre} · 0 capítulos`);
  }
  const completa = estadoDe(doc);
  const tags = [...doc.querySelectorAll('.genre-chips-wrap a')]
    .map(a => ({ name: a.textContent.replace(/\s+/g, ' ').trim(), category: 'genre' })).filter(t => t.name);
  return datosComic({
    source: nombre, url: canon,
    title: doc.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || nombre,
    author: '', language: 'es',
    synopsis: doc.querySelector('.serie-seo-desc')?.textContent?.trim()
      || doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '',
    coverUrl: imagenSegura(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')),
    tags,
    ...(typeof completa === 'boolean' ? { completa } : {})
  }, episodios, opciones);
}

async function obtenerVinhetas(ch) {
  const ruta = rutaDe(ch.url);
  if (!ruta?.cap) throw new Error(nombre);
  const destino = `${origen}/comics/${ruta.slug}/capitulo-${ruta.cap}`;
  const html = await pedirComic(destino, r => r.text(), { headers: cabeceras({ Referer: `${origen}/` }) });
  const doc = new JSDOM(html).window.document;
  const imgs = [...doc.querySelectorAll('img.reader-page-img, .reader-page-wrap img')];
  if (!imgs.length) {
    exigirQueNoSeaUnReto(nombre, { titulo: doc.title, texto: doc.body?.textContent, documento: doc, url: destino });
    throw new Error(`${nombre} · sin viñetas`);
  }
  return imgs.map(img => {
    const src = imagenSegura(img.getAttribute('data-src') || img.getAttribute('src'));
    if (!src) throw new Error(`${nombre} · imagen fuera del sitio`);
    return { url: src, ancho: Number(img.getAttribute('width')) || 800, alto: Number(img.getAttribute('height')) || 1280 };
  });
}

const downloadChapters = descargadorComic({ fuente, obtenerVinhetas, idDeObra, referer: () => `${origen}/` });
module.exports = { esUrlDeLectorManga, obtenerEpisodios, scrape: obtenerEpisodios, obtenerVinhetas, downloadChapters };
