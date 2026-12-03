const { JSDOM } = require('jsdom');
const { exigirQueNoSeaUnReto } = require('./navegar.js');
const { pedirComic } = require('./comic-red.js');
const { urlHttp, datosComic, tituloCapitulo, descargadorComic } = require('./comic.js');
const { cabeceras } = require('../user-agent.js');

const origen = 'https://zonatmo.org';
const fuente = 'zonatmo';
const nombre = 'ZonaTMO';
const DOMINIO_WEB = /^(?:www\.)?zonatmo\.org$/i;
const DOMINIO_IMG = /(^|\.)zonatmo\.org$/i;

function rutaDe(url) {
  const u = urlHttp(url);
  if (!u || !DOMINIO_WEB.test(u.hostname)) return null;
  const serie = u.pathname.match(/^\/library\/([a-z0-9_-]+)\/(\d+)(?:\/([^/]+))?\/?$/i);
  if (serie) return { tipo: 'serie', categoria: serie[1].toLowerCase(), id: serie[2], slug: serie[3] || '' };
  const cap = u.pathname.match(/^\/view_uploads\/(\d+)\/?$/i);
  if (cap) return { tipo: 'capitulo', uploadId: cap[1] };
  return null;
}

const esUrlDeZonaTmo = url => !!rutaDe(url);
const idDeObra = url => {
  const r = rutaDe(url);
  return r?.tipo === 'serie' ? r.id : r?.uploadId || '';
};

function imagenSegura(bruta) {
  const u = urlHttp(bruta);
  return u && u.protocol === 'https:' && DOMINIO_IMG.test(u.hostname) ? u.href : '';
}

const numeroLimpio = n => String(n || '').trim().replace(/\.(\d*?)0+$/, (_, d) => d ? `.${d}` : '');

function estadoDe(doc) {
  const texto = doc.querySelector('.zt-hd__kicker')?.textContent || '';
  if (/finalizado|completado/i.test(texto)) return true;
  if (/public[aá]ndose|en emisi[oó]n/i.test(texto)) return false;
  return undefined;
}

function episodiosDe(doc) {
  const vistos = new Map();
  for (const li of doc.querySelectorAll('li.upload-link')) {
    const numBruto = li.getAttribute('data-chapter-number')
      || li.querySelector('.chapter-number')?.getAttribute('data-number') || '';
    const numero = numeroLimpio(numBruto);
    if (!numero || vistos.has(numero)) continue;
    const enlace = [...li.querySelectorAll('a[href*="/view_uploads/"]')]
      .map(a => { try { return new URL(a.getAttribute('href'), origen).href; } catch { return ''; } })
      .find(href => rutaDe(href)?.tipo === 'capitulo');
    const ruta = rutaDe(enlace);
    if (!ruta) continue;
    vistos.set(numero, {
      title: tituloCapitulo(numero, 'es'),
      url: `${origen}/view_uploads/${ruta.uploadId}`,
      episodeNo: ruta.uploadId,
      numero,
      idioma: 'es'
    });
  }
  return [...vistos.values()].sort((a, b) => Number(a.numero) - Number(b.numero));
}

async function resolverSerie(url) {
  const ruta = rutaDe(url);
  if (!ruta) throw new Error(nombre);
  if (ruta.tipo === 'serie') {
    return `${origen}/library/${ruta.categoria}/${ruta.id}${ruta.slug ? '/' + ruta.slug : ''}`;
  }
  const html = await pedirComic(`${origen}/view_uploads/${ruta.uploadId}`, r => r.text());
  const doc = new JSDOM(html).window.document;
  for (const a of doc.querySelectorAll('a[href*="/library/"]')) {
    let href;
    try { href = new URL(a.getAttribute('href'), origen).href; } catch { continue; }
    const r = rutaDe(href);
    if (r?.tipo === 'serie') return `${origen}/library/${r.categoria}/${r.id}${r.slug ? '/' + r.slug : ''}`;
  }
  exigirQueNoSeaUnReto(nombre, { titulo: doc.title, texto: doc.body?.textContent, documento: doc, url });
  throw new Error(`${nombre} · no se encontró la serie del capítulo`);
}

async function obtenerEpisodios(url, _onProgress, opciones) {
  const canon = await resolverSerie(url);
  const html = await pedirComic(canon, r => r.text());
  const doc = new JSDOM(html).window.document;
  const episodios = episodiosDe(doc);
  if (!episodios.length) {
    exigirQueNoSeaUnReto(nombre, { titulo: doc.title, texto: doc.body?.textContent, documento: doc, url: canon });
    throw new Error(`${nombre} · 0 capítulos`);
  }
  const completa = estadoDe(doc);
  const tags = [...doc.querySelectorAll('.zt-hd__genres a')]
    .map(a => ({ name: a.textContent.trim(), category: 'genre' })).filter(t => t.name);
  return datosComic({
    source: nombre, url: canon,
    title: doc.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || nombre,
    author: '', language: 'es',
    synopsis: doc.querySelector('.zt-hd__syn, .element-description')?.textContent?.trim()
      || doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '',
    coverUrl: imagenSegura(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')
      || doc.querySelector('.book-thumbnail')?.getAttribute('src')),
    tags,
    ...(typeof completa === 'boolean' ? { completa } : {})
  }, episodios, opciones);
}

async function obtenerVinhetas(ch) {
  const ruta = rutaDe(ch.url);
  if (ruta?.tipo !== 'capitulo') throw new Error(nombre);
  const destino = `${origen}/view_uploads/${ruta.uploadId}`;
  const html = await pedirComic(destino, r => r.text(), { headers: cabeceras({ Referer: `${origen}/` }) });
  const doc = new JSDOM(html).window.document;
  const imgs = [...doc.querySelectorAll('img.reader-image, .reader-img-wrap img')];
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
module.exports = { esUrlDeZonaTmo, obtenerEpisodios, scrape: obtenerEpisodios, obtenerVinhetas, downloadChapters };
