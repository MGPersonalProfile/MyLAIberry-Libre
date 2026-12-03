const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function claveWebtoon(raw) {
  try {
    const parsed = new URL(raw);
    const titleNo = parsed.searchParams.get('title_no') || parsed.searchParams.get('titleNo');
    const episodeNo = parsed.searchParams.get('episode_no');
    if (/^\d+$/.test(titleNo || '') && /^\d+$/.test(episodeNo || '')
      && require('./scrapers/webtoon.js').esUrlDeWebtoon(parsed.href)) {
      return `webtoon:${titleNo}:${episodeNo}`;
    }
  } catch {  }
  return null;
}

function claveDeCapitulo(url) {
  let u = String(url || '');
  const wt = claveWebtoon(u);
  if (wt) return wt;
  try { u = decodeURIComponent(u); } catch {  }
  u = u.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  const ultimo = u.split('/').pop() || '';
  const id = ultimo.match(/(\d{10,})$/);
  return id ? `id:${id[1]}` : u.replace(/^https?:\/\/(www\.)?/, '');
}

function sonDistintas(lista) {
  return new Set(lista.map(c => claveDeCapitulo(c.url))).size === lista.length;
}

const esDeLibro = (lista) => lista.length > 0 && lista.every(c => /gutenberg\.org\/ebooks\/\d+#capitulo-\d+$/i.test(String(c.url || '')));

function planPorTitulo(viejo, nuevo) {
  const nada = { mapa: new Map(), huerfanos: [], cambia: false };
  if (!esDeLibro(viejo) || !esDeLibro(nuevo)) return nada;
  const { claveDeTitulo } = require('./epub-limpiar.js');
  const donde = new Map();
  for (let i = 0; i < nuevo.length; i++) {
    const k = claveDeTitulo(nuevo[i].title);
    if (!k || donde.has(k)) return nada;
    donde.set(k, i);
  }
  const mapa = new Map();
  const huerfanos = [];
  const repetidos = new Set();
  const usados = new Set();
  viejo.forEach((c, i) => {
    const k = claveDeTitulo(c.title);
    const a = donde.get(k);
    if (a === undefined) { huerfanos.push(i); return; }
    if (usados.has(k)) { huerfanos.push(i); repetidos.add(a); return; }
    usados.add(k);
    mapa.set(i, a);
  });
  const cambia = huerfanos.length > 0 || [...mapa].some(([de, a]) => de !== a);
  return { mapa, huerfanos, cambia, porTitulo: true, dudosos: [...repetidos] };
}

function planDeRealineado(viejo = [], nuevo = []) {

  if (!sonDistintas(viejo) || !sonDistintas(nuevo)) return planPorTitulo(viejo, nuevo);
  const donde = new Map();
  nuevo.forEach((c, i) => { const k = claveDeCapitulo(c.url); if (!donde.has(k)) donde.set(k, i); });
  const mapa = new Map();
  const huerfanos = [];
  viejo.forEach((c, i) => {
    const a = donde.get(claveDeCapitulo(c.url));
    if (a === undefined) huerfanos.push(i); else mapa.set(i, a);
  });
  const cambia = huerfanos.length > 0 || [...mapa].some(([de, a]) => de !== a);
  return { mapa, huerfanos, cambia };
}

function ficherosDe(dir, indice, todos) {
  const re = new RegExp(`^chapter_${indice}(\\.[a-z]{2,8})?\\.html$`);
  return todos.filter(n => re.test(n));
}

function actualizarHtmlComic(rutaHtml, de, a, escribir = fs.writeFileSync) {
  if (!fs.existsSync(rutaHtml)) return;
  const crudo = fs.readFileSync(rutaHtml, 'utf8');
  if (!/data-tipo=["']comic["']/i.test(crudo)) return;
  const actualizado = crudo
    .replace(new RegExp(`(comic[/\\\\])chapter_${de}([/\\\\])`, 'g'), `$1chapter_${a}$2`)
    .replace(new RegExp(`data-capitulo=(["'])${de}\\1`, 'g'), `data-capitulo=$1${a}$1`);
  if (actualizado !== crudo) escribir(rutaHtml, actualizado, 'utf8');
}

function moverCarpetasComic(dir, mapa, huerfanos) {
  const dirComic = path.join(dir, 'comic');
  if (!fs.existsSync(dirComic)) return;
  const provisionales = [];
  const apartarComic = (origen, etiqueta) => {
    const fuera = path.join(dir, 'fuera-del-indice', 'comic');
    fs.mkdirSync(fuera, { recursive: true });
    fs.renameSync(origen, path.join(fuera, `${Date.now()}_${etiqueta}`));
  };
  for (const [de, a] of mapa) {
    if (de === a) continue;
    const origen = path.join(dirComic, `chapter_${de}`);
    if (!fs.existsSync(origen)) continue;
    const provisional = `realinear_${de}_chapter_${de}`;
    fs.renameSync(origen, path.join(dirComic, provisional));
    provisionales.push([provisional, `chapter_${a}`, de, a]);
  }
  for (const de of huerfanos) {
    const origen = path.join(dirComic, `chapter_${de}`);
    if (fs.existsSync(origen)) apartarComic(origen, `chapter_${de}`);
  }
  for (const [provisional, definitivo, de, a] of provisionales) {
    const destino = path.join(dirComic, definitivo);
    if (fs.existsSync(destino)) apartarComic(destino, `prev_${definitivo}`);
    fs.renameSync(path.join(dirComic, provisional), destino);
    actualizarHtmlComic(path.join(dir, `chapter_${a}.html`), de, a);
  }
}

function moverFicheros(dir, { mapa, huerfanos }) {
  let todos;
  try { todos = fs.readdirSync(dir); } catch { return { movidos: 0, apartados: 0 }; }
  const provisionales = [];
  for (const [de, a] of mapa) {
    if (de === a) continue;
    for (const nombre of ficherosDe(dir, de, todos)) {
      const provisional = `realinear_${de}_${nombre}`;
      fs.renameSync(path.join(dir, nombre), path.join(dir, provisional));
      provisionales.push([provisional, nombre.replace(`chapter_${de}`, `chapter_${a}`)]);
    }
  }
  let apartados = 0;
  for (const de of huerfanos) {
    for (const nombre of ficherosDe(dir, de, todos)) {
      const fuera = path.join(dir, 'fuera-del-indice');
      fs.mkdirSync(fuera, { recursive: true });
      fs.renameSync(path.join(dir, nombre), path.join(fuera, `${Date.now()}_${nombre}`));
      apartados++;
    }
  }
  for (const [provisional, definitivo] of provisionales) {
    const destino = path.join(dir, definitivo);
    if (fs.existsSync(destino)) {
      const fuera = path.join(dir, 'fuera-del-indice');
      fs.mkdirSync(fuera, { recursive: true });
      fs.renameSync(destino, path.join(fuera, `${randomUUID()}_prev_${definitivo}`));
      apartados++;
    }
    fs.renameSync(path.join(dir, provisional), destino);
  }
  moverCarpetasComic(dir, mapa, huerfanos);
  return { movidos: provisionales.length, apartados };
}

function remapearDatos(obra, mapa, total) {
  const mover = (por) => {
    const nuevo = {};
    for (const [k, v] of Object.entries(por || {})) {
      const a = mapa.get(Number(k));
      if (a !== undefined) nuevo[a] = v;
    }
    return nuevo;
  };
  const actual = Number(obra.currentChapter) || 0;
  return {
    currentChapter: mapa.has(actual) ? mapa.get(actual) : Math.min(actual, Math.max(0, total - 1)),
    scrollPositions: mover(obra.scrollPositions),
    recaps: mover(obra.recaps),
    titulosTraducidos: {}
  };
}

module.exports = { actualizarHtmlComic, claveDeCapitulo, planDeRealineado, moverFicheros, remapearDatos };
