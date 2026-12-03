const { JSDOM } = require('jsdom');
const { exigirQueNoSeaUnReto } = require('./navegar.js');
const { pedirComic } = require('./comic-red.js');
const { urlHttp, datosComic, tituloCapitulo, descargadorComic } = require('./comic.js');
const { cabeceras } = require('../user-agent.js');

const origen = 'https://olympusxyz.com';
const fuente = 'olympus';
const nombre = 'Olympus Scanlation';
const DOMINIO_WEB = /^(?:www\.)?(?:olympusxyz\.com|olympusbiblioteca\.com)$/i;
const DOMINIO_IMG = /(^|\.)(imagesolymp\.xyz|olympusxyz\.com|olympusbiblioteca\.com)$/i;
const MAX_PAGINAS = 60;

function rutaDe(url) {
  const u = urlHttp(url);
  if (!u || !DOMINIO_WEB.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/series\/comic-([a-z0-9][a-z0-9-]*)(?:\/capitulo\/([a-z0-9._-]+))?\/?$/i);
  if (!m) return null;
  return { slug: m[1].toLowerCase(), cap: m[2] || '' };
}

const esUrlDeOlympus = url => !!rutaDe(url);
const idDeObra = url => rutaDe(url)?.slug || '';

function imagenSegura(bruta) {
  const u = urlHttp(bruta);
  return u && u.protocol === 'https:' && DOMINIO_IMG.test(u.hostname) ? u.href : '';
}

const consultarJson = (ruta, minimo = 250) => pedirComic(`${origen}${ruta}`, r => r.json(), {
  minimo, esperaDatos: true, headers: cabeceras({ Accept: 'application/json' })
});

async function listarCapitulos(slug, canon) {
  const vistos = new Map();
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const res = await consultarJson(`/api/series/${encodeURIComponent(slug)}/chapters?page=${pagina}&direction=asc&type=comic`);
    const lista = Array.isArray(res?.data) ? res.data : [];
    for (const c of lista) {
      const numero = String(c?.name ?? '').trim();
      if (!numero || vistos.has(numero)) continue;
      vistos.set(numero, {
        title: tituloCapitulo(numero, 'es'),
        url: `${canon}/capitulo/${encodeURIComponent(numero)}`,
        episodeNo: numero,
        numero,
        idioma: 'es'
      });
    }
    const ultima = Number(res?.meta?.last_page) || pagina;
    if (!lista.length || pagina >= ultima) break;
  }
  return [...vistos.values()].sort((a, b) => Number(a.numero) - Number(b.numero));
}

function estadoDe(data) {
  const texto = String(data?.status?.name || '');
  if (/finalizado|completado/i.test(texto)) return true;
  if (/activo|en emisi[oó]n/i.test(texto)) return false;
  return undefined;
}

async function obtenerEpisodios(url, _onProgress, opciones) {
  const ruta = rutaDe(url);
  if (!ruta) throw new Error(nombre);
  const canon = `${origen}/series/comic-${ruta.slug}`;
  const { data } = await consultarJson(`/api/series/${encodeURIComponent(ruta.slug)}?type=comic`);
  if (!data?.name) throw new Error(`${nombre} · serie no encontrada`);
  const episodios = await listarCapitulos(ruta.slug, canon);
  if (!episodios.length) throw new Error(`${nombre} · 0 capítulos`);
  const completa = estadoDe(data);
  const tags = (data.genres || []).map(g => ({ name: String(g?.name || '').trim(), category: 'genre' })).filter(t => t.name);
  return datosComic({
    source: nombre, url: canon,
    title: String(data.name).trim(),
    author: String(data.team?.name || '').trim(),
    language: 'es',
    synopsis: String(data.summary || '').trim(),
    coverUrl: imagenSegura(data.cover),
    tags,
    ...(typeof completa === 'boolean' ? { completa } : {})
  }, episodios, opciones);
}

async function obtenerVinhetas(ch) {
  const ruta = rutaDe(ch.url);
  if (!ruta?.cap) throw new Error(nombre);
  const destino = `${origen}/series/comic-${ruta.slug}/capitulo/${encodeURIComponent(ruta.cap)}`;
  const html = await pedirComic(destino, r => r.text(), { headers: cabeceras({ Referer: `${origen}/` }) });
  const doc = new JSDOM(html).window.document;
  const imgs = [...doc.querySelectorAll('.strip .panel img')];
  if (!imgs.length) {
    exigirQueNoSeaUnReto(nombre, { titulo: doc.title, texto: doc.body?.textContent, documento: doc, url: destino });
    throw new Error(`${nombre} · sin viñetas`);
  }
  return imgs.map(img => {
    const src = imagenSegura(img.getAttribute('src') || img.getAttribute('data-src'));
    if (!src) throw new Error(`${nombre} · imagen fuera del sitio`);
    return { url: src, ancho: Number(img.getAttribute('width')) || 800, alto: Number(img.getAttribute('height')) || 1280 };
  });
}

const downloadChapters = descargadorComic({ fuente, obtenerVinhetas, idDeObra, referer: () => `${origen}/` });
module.exports = { esUrlDeOlympus, obtenerEpisodios, scrape: obtenerEpisodios, obtenerVinhetas, downloadChapters };
