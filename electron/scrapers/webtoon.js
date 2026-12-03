const { JSDOM } = require('jsdom');
const navegar = require('./navegar.js');
const { detectarReto } = require('../asistente-reto.js');
const { cabeceras, fetchWeb } = require('../user-agent.js');
const { pedirPublico, urlPublica } = require('../red-publica.js');
const { descargadorComic } = require('./comic.js');

const HOST_VINHETA_WEBTOON = /(^|\.)(pstatic\.net|webtoons?\.com|naver\.(net|com))$/i;
const TOPE_PAGINAS = 500;
const RITMO_PAGINA_MS = 300;
const ETIQUETA_INFO_AUTOR = /(?:author\s+info|informaci[oó]n\s+del\s+autor|infos?\s+auteur|autoreninfo|info\s+autor|informa[cç][oõ]es\s+do\s+autor|작가\s*정보|作者情報)/i;
const esLocalDePrueba = u => process.env.MYLAIBERRY_WEBTOON_LOCAL === '1' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');

function idDeObra(url) {
  const m = String(url || '').match(/title_?no=(\d+)/i);
  return m ? m[1] : null;
}

function esUrlDeWebtoon(url) {
  try {
    const u = new URL(String(url).trim());
    return /^https?:$/.test(u.protocol) && /^(?:[a-z0-9-]+\.)*webtoons?\.com$/i.test(u.hostname);
  } catch { return false; }
}

function urlCanonica(url) {
  const tid = idDeObra(url);
  if (!tid) return url;
  try {
    const u = new URL(url);
    const m = u.pathname.match(/^(\/[a-z]{2}\/[^/]+\/[^/]+)/i);
    const base = m ? m[1] : '/en/comic';

    const deLaPrueba = esLocalDePrueba(u);
    const origin = deLaPrueba ? u.origin : 'https://www.webtoons.com';
    return `${origin}${base}/list?title_no=${tid}`;
  } catch {
    return `https://www.webtoons.com/en/comic/list?title_no=${tid}`;
  }
}

function numeroDePagina(url) {
  try {
    const n = Number(new URL(url).searchParams.get('page') || '1');
    return Number.isInteger(n) && n >= 1 ? n : null;
  } catch { return null; }
}

function claveDePagina(url) {
  const n = numeroDePagina(url);
  return n !== null ? `p:${n}` : String(url);
}

function extraerEpisodios(html, base = 'https://www.webtoons.com') {
  const doc = new JSDOM(html).window.document;
  const items = Array.from(doc.querySelectorAll('#_listUl li, .detail_lst li'));

  return items.map(li => {
    const a = li.querySelector('a');
    const rawHref = a ? (a.getAttribute('href') || '') : '';
    let href = rawHref;
    if (rawHref && !/^https?:\/\//i.test(rawHref)) {
      try { href = new URL(rawHref, base).href; } catch { href = ''; }
    }
    const m = href.match(/episode_no=(\d+)/i);
    const episodeNo = li.getAttribute('data-episode-no') || (m ? m[1] : '');
    const subj = li.querySelector('.subj > span:not([class])') || (() => {
      const el = li.querySelector('.subj')?.cloneNode(true);
      el?.querySelectorAll('em, .tx_up, .ico_up, .ico_new').forEach(b => b.remove());
      return el;
    })();
    const title = subj?.textContent?.trim() || `Episode ${episodeNo}`;
    const date = li.querySelector('.date')?.textContent?.trim() || '';
    return { episodeNo, title, url: href, date };
  }).filter(e => e.episodeNo && e.url);
}

function paginasDeSerie(html, base = 'https://www.webtoons.com') {
  const doc = new JSDOM(html).window.document;
  const links = Array.from(doc.querySelectorAll('.paginate a, .paginate_area a'));
  let origenBase = '';
  try { origenBase = new URL(base).origin; } catch {  }
  const urls = [];
  for (const a of links) {
    const href = a.getAttribute('href');
    if (!href || href === '#' || href.startsWith('javascript:')) continue;
    try {
      const u = new URL(href, base);
      if (u.username || u.password) continue;
      if (esUrlDeWebtoon(u.href) || (esLocalDePrueba(u) && u.origin === origenBase)) urls.push(u.href);
    } catch {  }
  }
  return [...new Set(urls)];
}

function ordenarEpisodios(episodios) {
  const lista = [...(episodios || [])];
  const todosNumericos = lista.every(e => Number.isFinite(Number(e?.episodeNo)) && Number(e?.episodeNo) > 0);
  if (todosNumericos) return lista.sort((a, b) => Number(a.episodeNo) - Number(b.episodeNo));
  return lista.reverse();
}

function extraerVinhetas(html) {
  const doc = new JSDOM(html).window.document;
  const imgs = Array.from(doc.querySelectorAll('#_imageList img, .viewer_img img, .viewer_lst img'));

  const vinhetas = [];
  for (const img of imgs) {
    const dataUrl = img.getAttribute('data-url');
    const src = img.getAttribute('src');
    const url = dataUrl || src;

    if (!url || url.includes('bg_transparency.png')) continue;
    let u;
    try { u = new URL(url); } catch { continue; }
    if (u.username || u.password) continue;
    const permitida = esLocalDePrueba(u)
      ? /^https?:$/.test(u.protocol)
      : u.protocol === 'https:' && HOST_VINHETA_WEBTOON.test(u.hostname);
    if (!permitida) continue;

    vinhetas.push({
      url: u.href,
      ancho: Number(img.getAttribute('width')) || 800,
      alto: Number(img.getAttribute('height')) || 1280,
      alt: img.getAttribute('alt') || 'Viñeta'
    });
  }
  return vinhetas;
}

function limpiarAutor(texto) {
  return String(texto || '')
    .replace(/[\s\u00a0]+/g, ' ')
    .replace(new RegExp(`\\s*(?:\\.\\.\\.|…)?\\s*${ETIQUETA_INFO_AUTOR.source}\\s*$`, 'i'), '')
    .replace(/\s*(?:\.\.\.|…)\s*$/, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/(?:,\s*){2,}/g, ', ')
    .replace(/^,\s*|\s*,$/g, '')
    .trim();
}

function autoresDe(doc) {
  const enlaces = [...doc.querySelectorAll('.author_area a.author')].map(a => limpiarAutor(a.textContent)).filter(Boolean);
  if (enlaces.length) return [...new Set(enlaces)].join(', ');
  const area = doc.querySelector('.detail_header .author_area, .info .author_area, .author_area, .detail_header .author')?.cloneNode(true);
  if (area) {
    area.querySelectorAll('button, .btn_info, .ico_info, .ico_info2, [class*="_btnAuthorInfo"]').forEach(b => b.remove());
    const limpio = limpiarAutor(area.textContent);
    if (limpio) return limpio;
  }
  const metaAutor = doc.querySelector('meta[property="com-linewebtoon:webtoon:author"]')?.getAttribute('content') || '';
  return limpiarAutor(metaAutor.replace(/\s*\/\s*/g, ', '));
}

function extraerMetadatosSerie(doc) {
  const title = doc.querySelector('.detail_header .subj, .info .subj, h1.subj, .subj, h1')?.textContent?.trim() || 'Webtoon';
  const author = autoresDe(doc);
  const coverCruda = doc.querySelector('meta[property="og:image"]')?.getAttribute('content')
    || doc.querySelector('.detail_header .thmb img, .thmb img')?.getAttribute('src') || '';
  const cover = urlPublica(coverCruda, 'https://www.webtoons.com');
  const description = doc.querySelector('.summary')?.textContent?.trim()
    || doc.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim()
    || doc.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
  return { title, author, cover, coverUrl: cover, description, synopsis: description };
}

async function pedirHtmlWebtoon(destino, pedirWebtoon) {
  const res = await pedirWebtoon(destino);
  const html = await res.text();
  if ([418, 429].includes(res.status)) throw navegar.limitado(destino, res.status, html);
  const cfMitigated = res.headers?.get?.('cf-mitigated') || '';
  if (cfMitigated || !res.ok) {
    const doc = new JSDOM(html).window.document;
    const senales = { titulo: doc.title, texto: doc.body?.textContent, documento: doc, cfMitigated, url: destino };
    if (cfMitigated || detectarReto(senales)) navegar.exigirQueNoSeaUnReto('Webtoon', senales);
    if (!res.ok) throw new Error(`Webtoon · HTTP ${res.status}`);
  }
  return html;
}

async function leerPaginaConReintento(pagUrl, pedirWebtoon) {
  for (let intento = 0; intento < 2; intento++) {
    try {
      return await navegar.conRitmo(pagUrl, () => pedirHtmlWebtoon(pagUrl, pedirWebtoon), RITMO_PAGINA_MS);
    } catch (err) {
      if (err.limitado || err.reto) throw err;
      if (intento === 1) throw new Error(`Webtoon · no se pudo leer ${pagUrl}: ${err.message}`, { cause: err });
    }
  }
}

async function leerTodasLasPaginas(canon, htmlInicial, pedirWebtoon, avisar) {
  const uBase = (() => { try { return new URL(canon).origin; } catch { return 'https://www.webtoons.com'; } })();
  const episodios = extraerEpisodios(htmlInicial, uBase);
  const vistosEp = new Set(episodios.map(ep => ep.episodeNo));
  const encoladas = new Set([claveDePagina(canon)]);
  const pendientes = [];
  const encolar = (urls) => {
    for (const u of urls) {
      const k = claveDePagina(u);
      if (encoladas.has(k)) continue;
      encoladas.add(k);
      pendientes.push({ url: u, pagina: numeroDePagina(u) ?? Infinity });
    }
    pendientes.sort((a, b) => a.pagina - b.pagina);
  };
  encolar(paginasDeSerie(htmlInicial, uBase));

  let leidas = 1;
  while (pendientes.length && leidas < TOPE_PAGINAS) {
    const { url: pagUrl, pagina } = pendientes.shift();
    leidas++;
    avisar(`Leyendo página ${Number.isFinite(pagina) ? pagina : leidas} de episodios…`);
    const pHtml = await leerPaginaConReintento(pagUrl, pedirWebtoon);
    const deEsta = extraerEpisodios(pHtml, uBase);
    let nuevos = 0;
    for (const ep of deEsta) {
      if (!vistosEp.has(ep.episodeNo)) { vistosEp.add(ep.episodeNo); episodios.push(ep); nuevos++; }
    }
    if (nuevos > 0) encolar(paginasDeSerie(pHtml, uBase));
  }
  return episodios;
}

async function scrape(url, onProgress, opciones = {}) {
  const avisar = (msg, step = 'loading') => onProgress && onProgress({ step, message: msg });
  avisar('Leyendo la serie de Webtoon...');

  const pedirWebtoon = (destino) => {
    const u = new URL(destino);
    return esLocalDePrueba(u)
      ? fetchWeb(u.href, { headers: cabeceras(), credentials: 'omit' })
      : pedirPublico(u.href, { headers: cabeceras() });
  };
  const canon = urlCanonica(url);
  const html = await navegar.conRitmo(canon, () => pedirHtmlWebtoon(canon, pedirWebtoon), RITMO_PAGINA_MS);
  const meta = extraerMetadatosSerie(new JSDOM(html).window.document);
  const episodios = await leerTodasLasPaginas(canon, html, pedirWebtoon, avisar);

  const idioma = (() => { try { return new URL(canon).pathname.split('/')[1] || 'en'; } catch { return 'en'; } })();
  let capitulosOrdenados = ordenarEpisodios(episodios).map((ep, idx) => ({
    title: ep.title, url: ep.url, index: idx, episodeNo: ep.episodeNo, idioma
  }));

  let episodiosElegidos;
  if (Array.isArray(opciones?.episodios) && opciones.episodios.length > 0) {
    const permitidos = new Set(opciones.episodios.map(String));
    const sonIndices = opciones.episodios.every(x => typeof x === 'number');
    capitulosOrdenados = capitulosOrdenados.filter((ep, idx) =>
      permitidos.has(String(ep.episodeNo)) || (sonIndices && permitidos.has(String(idx)))
    ).map((ep, idx) => ({ ...ep, index: idx }));

    episodiosElegidos = capitulosOrdenados.map(ep => ep.episodeNo);
  }

  return {
    ...meta,
    source: 'Webtoon',
    url: canon,
    tipo: 'comic',
    esComic: true,
    chapters: capitulosOrdenados,
    totalChapters: capitulosOrdenados.length,
    ...(episodiosElegidos ? { episodiosElegidos } : {})
  };
}

async function obtenerVinhetas(ch) {
  const { pedirComic } = require('./comic-red.js');
  const html = await pedirComic(ch.url, r => r.text(), {
    headers: cabeceras({ Referer: 'https://www.webtoons.com/' }), redirect: 'follow'
  });
  return extraerVinhetas(html);
}

const downloadChapters = descargadorComic({ fuente: 'webtoon', obtenerVinhetas, idDeObra, referer: ch => ch.url });

async function obtenerEpisodios(url, onProgress) {
  return await scrape(url, onProgress);
}

module.exports = {
  limpiarAutor,
  extraerMetadatosSerie,
  esUrlDeWebtoon,
  idDeObra,
  urlCanonica,
  extraerEpisodios,
  paginasDeSerie,
  ordenarEpisodios,
  extraerVinhetas,
  scrape,
  downloadChapters,
  obtenerEpisodios,

  admiteHuecos: true
};
