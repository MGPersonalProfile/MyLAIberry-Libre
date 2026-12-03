const { leerCapitulos, lectoresJsdom, TECHO_DEL_FICHERO } = require('../epub.js');
const { exigirAlgoGuardado } = require('./guardado.js');
const { cabeceras } = require('../user-agent.js');

const FICHUB_API = 'https://fichub.net/api/v0';

const TOPE_MS = 45_000;

async function apiGet(endpoint) {
  const r = await require('../red-publica.js').pedirPublico(`${FICHUB_API}${endpoint}`, {
    soloHttps: true, headers: cabeceras({ Accept: 'application/json' }), signal: AbortSignal.timeout(TOPE_MS)
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw new Error(`FicHub respondió HTTP ${r.status}`);
  }
  return r.json();
}

async function downloadFile(url, { techo = TECHO_DEL_FICHERO, saltos = 5, pedir = require('../red-publica.js').pedirPublico } = {}) {
  const r = await pedir(url, {
    soloHttps: true, maxSaltos: saltos, headers: cabeceras(), signal: AbortSignal.timeout(TOPE_MS)
  });
  const demasiado = () => new Error(`El EPUB de FicHub pasa de ${Math.round(techo / 1048576)} MB: no parece un libro`);
  if (!r.ok || Number(r.headers.get('content-length')) > techo) {
    await r.body?.cancel();
    if (!r.ok) throw new Error(`FicHub respondió HTTP ${r.status}`);
    throw demasiado();
  }
  const trozos = [];
  let bytes = 0;
  for await (const trozo of r.body ?? []) {
    bytes += trozo.length;
    if (bytes > techo) throw demasiado();
    trozos.push(trozo);
  }
  return Buffer.concat(trozos);
}

async function parseEpubToChapters(epubBuffer) {

  const p = lectoresJsdom();
  try {
    return await leerCapitulos(epubBuffer, p);
  } finally {
    p.cerrar();
  }
}

async function caerAlGenerico(url, onProgress, meta) {
  if (onProgress) {
    onProgress({ step: 'loading', message: 'FicHub no pudo generar el libro; leyendo la página directamente…' });
  }
  const alterno = await require('./universal').scrape(url, onProgress);
  return {
    ...alterno,

    title: meta.title || alterno.title,
    author: meta.author || alterno.author,
    synopsis: meta.description || alterno.synopsis,
    source: alterno.source || 'FicHub'
  };
}

async function obraDesdeEpub(url, onProgress, meta, epub) {
  if (onProgress) onProgress({ step: 'parsing', message: 'Descargando y parseando EPUB...' });

  const epubBuffer = await downloadFile(`https://fichub.net${epub.epub_url}`);
  const chapters = await parseEpubToChapters(epubBuffer);

  if (!chapters.length) {
    throw new Error('El EPUB de FicHub no traia ningun capitulo legible');
  }

  if (onProgress) {
    onProgress({ step: 'done', message: `${chapters.length} capítulos extraídos vía FicHub.` });
  }

  return {
    title: meta.title || epub.title || 'Historia sin título',
    author: meta.author || epub.author || 'Autor desconocido',
    synopsis: meta.description || '',
    coverUrl: '',
    url: url,
    chapters: chapters.map((ch, i) => ({ title: ch.title, url: `${url}#chapter-${i}` })),
    chapterContents: chapters.map(ch => ch.content),
    source: 'FicHub'
  };
}

async function pedirAFicHub(url, onProgress) {
  const meta = await apiGet(`/meta?q=${encodeURIComponent(url)}`);
  if (meta.err) throw new Error(`FicHub error: ${meta.err_msg || 'URL no soportada'}`);

  if (onProgress) {
    onProgress({
      step: 'extracting',
      message: `"${meta.title}" encontrado en FicHub.`,
      details: `${meta.chapters || 1} capítulos`
    });
    onProgress({ step: 'downloading', message: 'Generando EPUB vía FicHub...' });
  }

  const epub = await apiGet(`/epub?q=${encodeURIComponent(url)}`);

  if (epub.err) {
    console.warn(`[FicHub] EPUB no disponible (${epub.err}); se intenta con el extractor genérico.`);
    return caerAlGenerico(url, onProgress, meta);
  }
  if (!epub.epub_url) throw new Error('FicHub no devolvió URL de EPUB');

  return obraDesdeEpub(url, onProgress, meta, epub);
}

async function copiaDeAO3(url, onProgress) {
  const meta = await apiGet(`/meta?q=${encodeURIComponent(url)}`);
  if (meta.err) throw new Error(`FicHub no tiene copia: ${meta.err_msg || meta.msg || 'sin guardar'}`);
  if (onProgress) onProgress({ step: 'downloading', message: `AO3 está cerrado; «${meta.title}» sale de la copia de FicHub…` });
  const epub = await apiGet(`/epub?q=${encodeURIComponent(url)}`);
  if (epub.err || !epub.epub_url) {
    throw new Error(`FicHub no tiene copia: ${(epub.fixits || []).join(' ') || epub.msg || 'sin EPUB'}`);
  }
  return { ...(await obraDesdeEpub(url, onProgress, meta, epub)), meta };
}

async function scrape(url, onProgress) {
  if (onProgress) onProgress({ step: 'init', message: 'Consultando FicHub API...' });

  try {
    return await pedirAFicHub(url, onProgress);
  } catch (err) {

    if (onProgress) {
      onProgress({ step: 'fallback', message: `FicHub falló (${err.message}). Usando extractor universal...` });
    }
    return require('./universal').scrape(url, onProgress);
  }
}

async function downloadChapters(chapters, fanficId, onProgress, saveContentFn) {
  if (!chapters.length) return;

  const hilo = String(chapters[0].url || '').split('#')[0];
  if (!hilo) throw new Error('Esta obra de FicHub no guarda la dirección de su hilo.');

  if (onProgress) {
    onProgress({ step: 'loading', message: 'Pidiendo el libro a FicHub…' });
  }

  const obra = await pedirAFicHub(hilo, onProgress);
  const delEpub = (obra.chapterContents || []).map(content => ({ content }));

  if (!delEpub.length) {
    throw new Error('FicHub devolvió el libro sin capítulos legibles; se reintentará.');
  }

  let guardados = 0;
  for (let n = 0; n < chapters.length; n++) {

    const m = String(chapters[n].url || '').match(/#chapter-(\d+)$/);
    const i = m ? Number(m[1]) : n;

    const contenido = delEpub[i]?.content;
    if (!contenido || !contenido.trim()) {
      console.error(`[FicHub] El capítulo ${i + 1} no está en el libro; no se guarda.`);
      continue;
    }

    if (await saveContentFn(fanficId, i, contenido) !== false) guardados++;

    if (onProgress) {
      onProgress({
        step: 'downloading_chapters',
        message: `Guardando capítulo ${n + 1} de ${chapters.length}…`,
        details: chapters[n].title || ''
      });
    }
  }

  exigirAlgoGuardado(guardados, chapters.length, 'FicHub');
}

module.exports = { scrape, downloadChapters, admiteHuecos: true, downloadFile, copiaDeAO3, apiGet };
