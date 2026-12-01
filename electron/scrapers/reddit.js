const { fetchWeb } = require('../user-agent.js');
const { ventanaVigilada } = require('./ventana-aislada.js');

const HILOS_LEIDOS = 3;
const COMENTARIOS_POR_HILO = 10;

const recortar = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);

const PIDE_RECOMENDACIONES = /\b(recs?|recommend\w*|suggest\w*|best|favou?rites?|looking for|lists?|top \d+|must.?reads?)\b/i;

const BORRADO = /^\[(deleted|removed|eliminado|borrado|supprimé)\]$/i;

const OBRA = String.raw`https?:\/\/(?:www\.|m\.)?(?:archiveofourown\.org\/works\/\d+|fanfiction\.net\/s\/\d+|royalroad\.com\/fiction\/\d+)`;
function enlacesDe(texto) {
  const t = String(texto || '');
  const vistos = new Map();
  for (const m of t.matchAll(new RegExp(String.raw`\[([^\]]{1,150})\]\((${OBRA})[^)]*\)`, 'gi'))) {
    const url = m[2].replace('://m.', '://www.');
    if (!vistos.has(url)) vistos.set(url, { titulo: m[1].replace(/\s+/g, ' ').trim(), url });
  }
  for (const m of t.matchAll(new RegExp(OBRA, 'gi'))) {
    const url = m[0].replace('://m.', '://www.');
    if (!vistos.has(url)) vistos.set(url, { url });
  }
  return [...vistos.values()];
}

function urlDeBusqueda({ consulta, subreddit }) {
  const p = new URLSearchParams({ q: String(consulta || ''), sort: 'relevance', t: 'all', limit: '15', type: 'link' });
  const sub = String(subreddit || '').replace(/^\/?r\//i, '').replace(/[^\w]/g, '');
  if (sub) p.set('restrict_sr', 'on');
  return `https://www.reddit.com/${sub ? `r/${sub}/` : ''}search.json?${p}`;
}

const subLimpio = subreddit => String(subreddit || '').replace(/^\/?r\//i, '').replace(/[^\w]/g, '');

function urlDeBusquedaRss({ consulta, subreddit, global = false }) {
  const sub = subLimpio(subreddit);

  const q = global && sub ? `(${consulta}) subreddit:${sub}` : String(consulta || '');
  const p = new URLSearchParams({ q, sort: 'relevance', t: 'all', limit: '15' });
  if (sub && !global) p.set('restrict_sr', 'on');
  return `https://www.reddit.com/${sub && !global ? `r/${sub}/` : ''}search.rss?${p}`;
}

function hilosDeListado(json) {
  return (json?.data?.children || []).filter(c => c.kind === 't3').map(({ data: d }) => ({
    id: d.id,
    titulo: recortar(d.title, 200),
    subreddit: d.subreddit,
    puntos: d.score,
    numComentarios: d.num_comments,
    fecha: d.created_utc ? new Date(d.created_utc * 1000).toISOString().slice(0, 10) : undefined,
    url: `https://www.reddit.com${d.permalink || `/comments/${d.id}`}`,

    texto: recortar(d.selftext, 1500),
    enlaces: enlacesDe(d.selftext)
  }));
}

function comentariosDeHilo(json) {
  const lista = Array.isArray(json) ? json[1] : null;
  return (lista?.data?.children || [])
    .filter(c => c.kind === 't1' && c.data?.body && !BORRADO.test(c.data.body.trim()))
    .sort((a, b) => (b.data.score || 0) - (a.data.score || 0))
    .slice(0, COMENTARIOS_POR_HILO)
    .map(c => ({ puntos: c.data.score, texto: recortar(c.data.body, 400), enlaces: enlacesDe(c.data.body) }));
}

const entidades = (t) => String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const campo = (xml, re) => (String(xml).match(re) || [])[1] || '';

function textoDeEntrada(contenido) {
  let html = entidades(entidades(contenido));
  const md = html.match(/<div class="md">([\s\S]*?)<\/div>\s*<!-- SC_ON -->/);
  if (md) html = md[1];
  return entidades(html.replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, url, t) => `[${t.replace(/<[^>]+>/g, '').trim()}](${url})`)
    .replace(/<(br|\/p|\/li)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
}

function entradasDe(xml) {
  return String(xml || '').split('<entry>').slice(1).map(e => e.split('</entry>')[0]).map(e => ({
    id: campo(e, /<id>([^<]+)<\/id>/), titulo: entidades(campo(e, /<title>([^<]*)<\/title>/)),
    url: campo(e, /<link href="([^"]+)"/), fecha: campo(e, /<published>([^<]+)<\/published>/).slice(0, 10) || undefined,
    subreddit: campo(e, /<category term="([^"]+)"/) || undefined, texto: textoDeEntrada(campo(e, /<content type="html">([\s\S]*?)<\/content>/))
  }));
}

function hilosDeRss(xml) {
  return entradasDe(xml).filter(e => e.id.startsWith('t3_')).map(e => ({
    id: e.id.slice(3), titulo: recortar(e.titulo, 200), subreddit: e.subreddit, fecha: e.fecha, url: e.url,
    texto: recortar(e.texto, 1500), enlaces: enlacesDe(e.texto)
  }));
}

function comentariosDeRss(xml) {
  return entradasDe(xml).filter(e => e.id.startsWith('t1_') && e.texto.trim() && !BORRADO.test(e.texto.trim()))
    .slice(0, COMENTARIOS_POR_HILO).map(e => ({ texto: recortar(e.texto, 400), enlaces: enlacesDe(e.texto) }));
}

const ENFRIAR = true;
const ENFRIAMIENTO_MS = 120000;
const MENSAJE_429 = 'Reddit está limitando las peticiones (429): vuelve a probar en unos minutos.';
let rssEnfriadoHasta = 0;
const reiniciarEnfriamiento = () => { rssEnfriadoHasta = 0; };

async function pedirRss(url) {
  if (ENFRIAR && Date.now() < rssEnfriadoHasta) throw Object.assign(new Error(MENSAJE_429), { limitado: true });
  const r = await fetchWeb(url);
  if (r.status === 429) {
    const espera = Number(r.headers?.get?.('retry-after')) * 1000;
    rssEnfriadoHasta = Date.now() + (espera > 0 ? Math.min(espera, 600000) : ENFRIAMIENTO_MS);
    throw Object.assign(new Error(MENSAJE_429), { limitado: true });
  }
  if (!r.ok) throw new Error(`Reddit no devolvió el RSS (HTTP ${r.status}).`);
  return r.text();
}

function elegirHilos(hilos) {
  const peso = h => (PIDE_RECOMENDACIONES.test(h.titulo) ? 100000 : 0) + (h.numComentarios || 0);
  return [...hilos].sort((a, b) => peso(b) - peso(a)).slice(0, HILOS_LEIDOS);
}

async function recomendaciones({ consulta, subreddit }) {
  if (!String(consulta || '').trim()) return [];
  const win = ventanaVigilada({ width: 1200, height: 900, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true } }, { conSesion: true, sitio: 'reddit' });
  try {
    let hilos, porRss = false, busquedaGlobal = false;
    try {
      hilos = hilosDeListado(await pedirJson(win, urlDeBusqueda({ consulta, subreddit })));
    } catch (e) {

      try {
        hilos = hilosDeRss(await pedirRss(urlDeBusquedaRss({ consulta, subreddit })));
      } catch (e2) {

        if (!subLimpio(subreddit) || !/HTTP 404/.test(e2.message)) throw e2;
        hilos = hilosDeRss(await pedirRss(urlDeBusquedaRss({ consulta, subreddit, global: true })));
        busquedaGlobal = true;
      }
      porRss = true;
    }
    const aLeer = elegirHilos(hilos);

    let corte = '';
    for (const hilo of aLeer) {
      if (corte) { hilo.errorComentarios = corte; continue; }
      try {
        hilo.comentarios = porRss
          ? comentariosDeRss(await pedirRss(`${hilo.url.replace(/\/?$/, '/')}.rss?sort=top&depth=1&limit=25`))
          : comentariosDeHilo(await pedirJson(win, `https://www.reddit.com/comments/${hilo.id}.json?sort=top&limit=25&depth=1`));
      } catch (e) {
        hilo.errorComentarios = e.message;
        if ((e.limitado && ENFRIAR) || e.reto) {
          corte = e.reto ? `Reddit pidió una comprobación de seguridad; no se insistió con este hilo.`
            : MENSAJE_429.replace('vuelve', 'no se insistió; vuelve');
        }
      }
    }

    const nota = porRss ? 'Reddit bloquea a la app sin sesión: esto sale de su RSS, sin votos y a veces sin comentarios. ' +
      'Si el autor entra en Reddit en Ajustes > Tus cuentas, se lee entero.' +
      (busquedaGlobal ? ` Reddit no dejó buscar dentro de r/${subLimpio(subreddit)}: se buscó en todo Reddit con subreddit:${subLimpio(subreddit)}.` : '') : undefined;

    return hilos.map(h => (aLeer.includes(h) ? { ...h, nota } : { ...h, texto: undefined }));
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

module.exports = { recomendaciones, urlDeBusqueda, hilosDeListado, comentariosDeHilo, elegirHilos, enlacesDe, hilosDeRss, comentariosDeRss, reiniciarEnfriamiento, pedirRss };

async function entrarPorLaPortada(win) {
  const { cargarPagina } = require('./navegar.js');
  await cargarPagina(win, 'https://www.reddit.com/');
  for (let i = 0; i < 15; i++) {
    const nombres = (await win.webContents.session.cookies.get({ domain: 'reddit.com' })).map(c => c.name);
    if (nombres.includes('loid')) return;
    await new Promise(r => setTimeout(r, 1000));
  }
}

async function pedirJson(win, url) {
  const { cargarPagina } = require('./navegar.js');
  let texto = '';
  for (let intento = 0; intento < 2; intento++) {
    if (intento) await entrarPorLaPortada(win);
    await cargarPagina(win, url);
    texto = await win.webContents.executeJavaScript('document.body ? document.body.innerText : ""');
    try { return JSON.parse(texto); } catch {  }
  }
  throw new Error(`Reddit no devolvió datos (${recortar(texto, 80) || 'página vacía'}).`);
}

module.exports = { recomendaciones, urlDeBusqueda, hilosDeListado, comentariosDeHilo, elegirHilos, enlacesDe, hilosDeRss, comentariosDeRss, reiniciarEnfriamiento, pedirRss };
