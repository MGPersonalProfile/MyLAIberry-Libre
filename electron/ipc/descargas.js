const { ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

const {
  getFanficById, getFanfics, getAssistantState, addFanfic, updateChapterList, saveChapterContent,
  updateDownloadCount, countChaptersOnDisk, firstMissingChapter, medirPalabras,
  saveCoverLocally, updateLocalCoverPath, getSettings, elegirCapitulos
} = require('../db.js');
const cola = require('../cola.js');
const { scrapeStory, urlDeAutor, opcionesDeRelectura, fuenteDeComic } = require('../scrapers/index.js');
const { esIdiomaComic } = require('../scrapers/mangadex-url.js');
const traduccion = require('../traduccion-anticipada.js');
const { avisar, ventana } = require('../ventana.js');
const { dirDeFanfic } = require('../rutas.js');
const { obraDeEpub, esDelDisco } = require('../epub-importar.js');
const { TECHO_DEL_FICHERO } = require('../epub.js');
const { obraDePdf } = require('../pdf-importar.js');
const { tipoLibro } = require('../libro-enlace.js');
const { obraDeHtmlAo3 } = require('../html-ao3-importar.js');
const { obraDeTexto } = require('../texto-importar.js');

const capitulosGuardados = (n) => `${n} ${n === 1 ? 'capítulo guardado' : 'capítulos guardados'}`;
const { crearProveedor } = require('../asistente-proveedor.js');
const { conDisco } = require('../barrera-disco.js');
const { apartarCapitulos: apartarObra } = require('../reparar-obra.js');
const { normalizarAutorGuardado, necesitaReleerWebtoon } = require('../webtoon-orden.js');

function camposFrescos(fresh) {
  return {
    title: fresh.title,
    author: normalizarAutorGuardado(fresh.author, fresh.source, fresh.url),
    synopsis: fresh.synopsis,
    coverUrl: fresh.coverUrl,

    autorUrl: fresh.autorUrl ? (urlDeAutor(fresh.autorUrl) || fresh.autorUrl) : fresh.autorUrl,

    tags: fresh.tags,

    completa: fresh.completa,
    wordCount: fresh.wordCount,
    kudos: fresh.kudos,
    capitulosDePago: fresh.capitulosDePago,
    capitulosLibres: fresh.capitulosLibres,

    series: Array.isArray(fresh.series) && fresh.series.length ? fresh.series : undefined
  };
}

async function repararCapitulos(id, fresh, { conservarTraducciones = false, traduccionesDudosas = [] } = {}) {
  if (!Array.isArray(fresh.chapterContents) || fresh.chapterContents.length === 0) return 0;

  let reparados = 0;

  for (let i = 0; i < fresh.chapterContents.length; i++) {
    const nuevo = fresh.chapterContents[i];
    if (!nuevo || nuevo.length < 500) continue;
    const dir = dirDeFanfic(id);
    const archivo = path.join(dir, `chapter_${i}.html`);
    const viejo = fs.existsSync(archivo) ? fs.readFileSync(archivo, 'utf-8') : '';
    if (viejo === nuevo) continue;

    await saveChapterContent(id, i, nuevo);

    const sirve = conservarTraducciones && !traduccionesDudosas.includes(i);

    await conDisco(async () => {
      for (const idioma of sirve ? [] : ['es', 'en']) {
        const t = path.join(dirDeFanfic(id), `chapter_${i}.${idioma}.html`);
        if (fs.existsSync(t)) fs.unlinkSync(t);
      }
    });
    reparados++;
  }

  if (reparados > 0) {
    await updateDownloadCount(id, await countChaptersOnDisk(id));

    await medirPalabras(id, { forzar: true }).catch(() => {});
    console.log(`[Reparación] "${fresh.title}": ${reparados} capítulo(s) reescritos.`);
  }
  return reparados;
}

function resumenDeRefresco(nuevos, reparados, total) {
  const partes = [];
  if (nuevos > 0) partes.push(`${nuevos} capítulo(s) nuevo(s)`);
  if (reparados > 0) partes.push(`${reparados} recuperado(s)`);
  return partes.length
    ? `${partes.join(' y ')}: ahora hay ${total}.`
    : `Sin novedades: siguen siendo ${total}.`;
}

const TOPE_EPISODIOS = 5000;
function opcionesDeImportacion(opciones) {
  const episodios = Array.isArray(opciones?.episodios) ? opciones.episodios.filter(e => typeof e === 'string').slice(0, TOPE_EPISODIOS) : [];
  return {
    respaldoFicHub: true, ...(episodios.length ? { episodios } : {}),
    ...(esIdiomaComic(opciones?.idiomaComic) ? { idiomaComic: opciones.idiomaComic } : {}),
    ...(['es', 'en'].includes(opciones?.idiomaInterfaz) ? { idiomaInterfaz: opciones.idiomaInterfaz } : {})
  };
}

async function episodiosDeComic(url, opciones) {
  const fuente = fuenteDeComic(url);
  if (!fuente) return { status: 'error', clave: 'import.comic_invalid_url' };
  try {
    return { status: 'success', data: await fuente.scraper.obtenerEpisodios(url.trim(), undefined, opcionesDeImportacion(opciones)) };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

function obraParaGuardar(storyData) {
  return {
    title: storyData.title,
    author: normalizarAutorGuardado(storyData.author, storyData.source, storyData.url),
    synopsis: storyData.synopsis,
    coverUrl: storyData.coverUrl || '',
    totalChapters: storyData.chapters ? storyData.chapters.length : 0,
    currentChapter: 0,
    progress: 0,
    url: storyData.url,
    source: storyData.source,
    ...(storyData.urlOrigen ? { urlOrigen: storyData.urlOrigen } : {}),
    ...(storyData.language || storyData.idiomaOriginal ? { idiomaOriginal: storyData.language || storyData.idiomaOriginal } : {}),
    chapterList: storyData.chapters,
    tipoObra: require('../tipo-obra.js').derivarTipoObra(storyData),
    ...(storyData.esComic || storyData.tipo === 'comic' ? { esComic: true, tipo: 'comic' } : {}),
    ...(Array.isArray(storyData.episodiosElegidos) && storyData.episodiosElegidos.length ? { episodiosElegidos: storyData.episodiosElegidos } : {}),
    ...(storyData.needsChapterSelection === true ? { needsChapterSelection: true } : {}),
    tags: storyData.tags || [],
    wordCount: storyData.wordCount || 0,
    kudos: storyData.kudos || 0,

    ...(storyData.autorUrl ? { autorUrl: urlDeAutor(storyData.autorUrl) || storyData.autorUrl } : {}),

    ...(typeof storyData.completa === 'boolean' ? { completa: storyData.completa } : {}),

    ...(Array.isArray(storyData.series) && storyData.series.length ? { series: storyData.series } : {}),

    ...(typeof storyData.capitulosDePago === 'number'
      ? { capitulosDePago: storyData.capitulosDePago, capitulosLibres: storyData.capitulosLibres || 0 }
      : {})
  };
}

async function guardarCapitulosTraidos(id, contenidos) {
  for (let i = 0; i < contenidos.length; i++) {
    await saveChapterContent(id, i, contenidos[i]);
  }
  await updateDownloadCount(id, contenidos.length);
  await medirPalabras(id).catch(() => {});

  const ajustes = await getSettings();
  if (ajustes?.autoTranslate !== false && ajustes?.lang) {
    traduccion.encolar(id, [0, 1, 2], ajustes.lang);
  }
}

function bajarPortada(saved) {
  if (!saved.coverUrl) return;
  saveCoverLocally(saved.id, saved.coverUrl).then(async (localPath) => {
    if (localPath) {
      await updateLocalCoverPath(saved.id, localPath, saved.coverUrl);
      console.log(`[Backend] Portada guardada: ${localPath}`);
    }
  });
}

const esObraDeAo3 = (obra) => /^https:\/\/archiveofourown\.org\/works\/\d+$/.test(obra?.url || '');

async function ampliarHtmlAo3(saved, storyData, sendProgress) {
  const anteriores = saved.chapterList || [];
  if (!/^https:\/\/archiveofourown\.org\/works\/\d+$/.test(saved.url)
      || saved.url !== storyData.url || anteriores.length >= storyData.chapters.length
      || !anteriores.every((c, i) => c.title === storyData.chapters[i].title)) return null;
  const actualizado = await updateChapterList(saved.id, storyData.chapters, camposFrescos(storyData));
  if (actualizado?.conservado) return null;
  sendProgress({ step: 'saving_chapters', message: 'Guardando capítulos nuevos...' });
  for (let i = anteriores.length; i < storyData.chapterContents.length; i++) {
    await saveChapterContent(saved.id, i, storyData.chapterContents[i]);
  }
  await updateDownloadCount(saved.id, await countChaptersOnDisk(saved.id));
  await medirPalabras(saved.id, { forzar: true }).catch(() => {});
  const ajustes = await getSettings();
  if (ajustes?.autoTranslate !== false && ajustes?.lang) {
    traduccion.encolar(saved.id, storyData.chapters.slice(anteriores.length).map((_, i) => i + anteriores.length), ajustes.lang);
  }
  const nueva = await getFanficById(saved.id);
  sendProgress({ step: 'complete', message: `¡Importado! ${capitulosGuardados(storyData.chapters.length - anteriores.length)}.` });
  return { status: 'success', data: nueva };
}

async function importarLibro(ruta, sendProgress, { proveedor = crearProveedor(), urlOrigen } = {}) {
  sendProgress({ step: 'fetching', message: 'Leyendo el libro…' });

  if ((await fs.promises.stat(ruta)).size > TECHO_DEL_FICHERO) {
    throw new Error('Ese fichero pasa de 300 MB: no parece un libro.');
  }
  const datos = await fs.promises.readFile(ruta);
  const tipo = tipoLibro(datos);
  const storyData = tipo === 'pdf'
    ? await obraDePdf(datos, ruta, {
      proveedor,

      modelo: (await getAssistantState())?.settings?.model,
      alAvanzar: (hechos, total) => sendProgress({ step: 'fetching', message: `Maquetando con DeepSeek… ${hechos} de ${total}` })
    })
    : tipo === 'html' ? obraDeHtmlAo3(datos, urlOrigen) : await obraDeEpub(datos, ruta);

  return importarDatos(storyData, sendProgress, tipo);
}

async function importarDatos(storyData, sendProgress, tipo = 'texto') {
  sendProgress({ step: 'saving_metadata', message: 'Guardando metadatos...' });
  const saved = await addFanfic(obraParaGuardar(storyData));

  if (tipo === 'html' || esObraDeAo3(storyData)) {
    const ampliada = await ampliarHtmlAo3(saved, storyData, sendProgress);
    if (ampliada) return ampliada;
  }

  if (saved.totalChapters !== storyData.chapters.length) {
    const aviso = 'El libro ya estaba importado con otra división del índice. Se conserva esa copia y su progreso; no se sobrescriben capítulos ni traducciones.';
    sendProgress({ step: 'complete', message: aviso });
    return { status: 'success', data: saved, yaEstaba: true, aviso };
  }

  if (await countChaptersOnDisk(saved.id) >= storyData.chapterContents.length) {
    sendProgress({ step: 'complete', message: `«${saved.title}» ya estaba en tu biblioteca.` });
    return { status: 'success', data: saved, yaEstaba: true };
  }

  sendProgress({ step: 'saving_chapters', message: 'Guardando capítulos...' });
  await guardarCapitulosTraidos(saved.id, storyData.chapterContents);

  const sinRepaso = storyData.maquetado?.total > 0 && storyData.maquetado.pulidos === 0
    ? ' DeepSeek no pudo repasar la maquetación: queda la automática.' : '';
  sendProgress({ step: 'complete', message: `¡Importado! ${capitulosGuardados(storyData.chapterContents.length)}.${sinRepaso}` });
  return { status: 'success', data: saved };
}

async function importarTexto(entrada, sendProgress = () => {}) {
  return importarDatos(obraDeTexto(entrada), sendProgress);
}

function registrar() {
  ipcMain.handle('importar-texto', async (_event, entrada) => {
    try { return await importarTexto(entrada); }
    catch (e) { return { status: 'error', message: e.message }; }
  });

  let reanudar = null;
  let reanudaA = null;
  ipcMain.handle('queue-status', async () => {
    const porTipo = {};
    for (const t of await cola.pendientes()) porTipo[t.tipo] = (porTipo[t.tipo] || 0) + 1;
    return { status: 'ok', enMarcha: cola.enMarcha(), trabajandoAhora: cola.enCurso(), porTipo, reanudaA: cola.enMarcha() ? null : reanudaA };
  });
  ipcMain.handle('queue-pause', async (event, pausar) => {
    clearTimeout(reanudar); reanudar = null; reanudaA = null;
    if (pausar) {
      cola.parar();
      reanudaA = Date.now() + 2 * 60 * 60 * 1000;
      reanudar = setTimeout(() => { reanudar = null; reanudaA = null; cola.arrancar(); }, reanudaA - Date.now());
    } else await cola.arrancar();
    return { status: 'ok', enMarcha: cola.enMarcha(), reanudaA };
  });

  ipcMain.handle('importar-enlace-libro', async (event, url) => {
    try { return await require('../libro-enlace').importarEnlace(url, p => avisar('scrape-progress', { ...p, url })); }
    catch (e) { return { status: 'error', message: e.message }; }
  });
  ipcMain.handle('abrir-importador-web', async (event, url) => {
    try { return require('../importador-web').abrirImportador(url || undefined); }
    catch (e) { return { status: 'error', message: e.message }; }
  });
  ipcMain.handle('elegir-capitulos', async (event, fanficId, indices) => {
    try {
      const obra = await elegirCapitulos(fanficId, indices);
      await cola.encolar('descargar-capitulos', { fanficId: String(obra.id) });
      return { status: 'success', data: obra };
    } catch (error) {
      return { status: 'error', message: error.message };
    }
  });
  ipcMain.handle('comic-estado', async (event, fanficId) => {
    if (!fanficId || typeof fanficId !== 'string') return { status: 'error', message: 'ID de obra no válido' };
    try {
      const { estadoComicObra } = require('../db.js');
      const data = await estadoComicObra(fanficId);
      return { status: 'success', data };
    } catch (error) {
      return { status: 'error', message: error.message };
    }
  });
  ipcMain.handle('obtener-episodios-comic', (_event, url, opciones) => episodiosDeComic(url, opciones));
  ipcMain.handle('obtener-episodios-webtoon', (_event, url) => {
    if (typeof url !== 'string' || !require('../scrapers/webtoon.js').esUrlDeWebtoon(url)) {
      return { status: 'error', message: 'Dirección de Webtoon no válida.' };
    }
    return episodiosDeComic(url);
  });
  ipcMain.handle('importar-libro', async (event, opciones = {}) => {
    const sendProgress = (data) => avisar('scrape-progress', data);

    const rutaSugerida = typeof opciones?.rutaSugerida === 'string' ? opciones.rutaSugerida.slice(0, 500) : undefined;
    const { canceled, filePaths } = await dialog.showOpenDialog(ventana(), {
      title: 'Importar un libro',
      defaultPath: rutaSugerida,
      filters: [{ name: 'EPUB, PDF o HTML de AO3', extensions: ['epub', 'pdf', 'html', 'htm'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths?.length) return { status: 'cancelled' };
    try {
      return await importarLibro(filePaths[0], sendProgress);
    } catch (error) {
      sendProgress({ step: 'error', message: `Error: ${error.message}` });
      return { status: 'error', message: error.message };
    }
  });

  ipcMain.handle('resume-download', async (event, fanficId) => {
    const id = String(fanficId);
    const fanfic = await getFanficById(id);
    if (!fanfic) return { status: 'error', message: 'Fanfic no encontrado' };
    if (fanfic.needsChapterSelection) return { status: 'error', message: 'Elige los capítulos en la ficha' };

    let lista = fanfic.chapterList;
    if (!Array.isArray(lista) || lista.length === 0 || necesitaReleerWebtoon(fanfic)) {
      const leido = await releerIndice(id);
      if (leido.status !== 'ok') return leido;
      lista = (await getFanficById(id)).chapterList || [];
    }

    const total = lista.length;
    const startFrom = await firstMissingChapter(id, total);
    if (startFrom >= total) {
      await updateDownloadCount(id, total);
      return { status: 'complete', message: 'Ya está completo', downloaded: total, total };
    }

    await cola.encolar('descargar-capitulos', { fanficId: id });
    return { status: 'queued', downloaded: startFrom, total };
  });

  ipcMain.handle('repair-work', async (event, fanficId) => {
    const id = String(fanficId);
    const fanfic = await getFanficById(id);
    if (!fanfic) return { status: 'error', message: 'Fanfic no encontrado' };
    if (esDelDisco(fanfic.url)) return { status: 'error', message: 'Esta obra viene de un fichero del disco: no hay ninguna web de la que volver a bajar sus capítulos' };
    if (fanfic.needsChapterSelection) return { status: 'error', message: 'Elige los capítulos en la ficha' };
    const total = Array.isArray(fanfic.chapterList) ? fanfic.chapterList.length : 0;
    if (!total) return { status: 'error', message: 'La obra no tiene índice de capítulos: busca capítulos nuevos primero' };

    if ((await cola.pendientes()).some(t => t.tipo === 'descargar-capitulos' && String(t.carga?.fanficId) === id)) {
      return { status: 'error', message: 'Esta obra se está descargando: repárala cuando termine.' };
    }
    const dir = dirDeFanfic(id);
    const plan = await require('../en-hilo.js').enHilo('plan-de-reparacion', { dir, n: total });
    if (!plan.aRehacer.length) {
      return { status: 'ok', ...plan, apartados: 0, message: 'No hay capítulos vacíos ni duplicados que rehacer.' };
    }

    const { apartados } = await conDisco(async () => apartarObra(dirDeFanfic(id), plan.aRehacer));
    await updateDownloadCount(id, await countChaptersOnDisk(id));
    const desde = (await firstMissingChapter(id, total)) + 1;
    await cola.encolar('descargar-capitulos', { fanficId: id });
    return {
      status: 'queued', ...plan, apartados, desdeCapitulo: desde,
      message: `Capítulos ${plan.aRehacer.join(', ')} apartados en «reparados/» (no se borra nada) y en cola para volver a bajarlos ` +
        `del sitio, desde el ${desde}.`
    };
  });

  ipcMain.handle('refresh-chapters', (event, fanficId) => releerIndice(String(fanficId)));

  ipcMain.handle('refresh-chapters-all', async () => ({
    status: 'ok', enCola: await require('../planificador.js').encolarRevisiones(await getFanfics(), Date.now(), { todas: true })
  }));

  async function releerIndice(id) {
    const fanfic = await getFanficById(id);
    if (!fanfic) return { status: 'error', message: 'Fanfic no encontrado' };
    if (!fanfic.url) return { status: 'error', message: 'Este fanfic no guarda su dirección de origen' };
    if (fanfic.needsChapterSelection) return { status: 'error', message: 'Elige los capítulos en la ficha' };
    if (esDelDisco(fanfic.url)) return { status: 'error', message: 'Esta obra viene de un fichero del disco: no tiene índice en ninguna web que releer' };

    const sendProgress = (data) => {
      avisar('download-progress', { fanficId: id, ...data });
    };

    try {
      sendProgress({ step: 'refreshing', message: 'Releyendo el índice…' });
      const fresh = await scrapeStory(fanfic.url, sendProgress, opcionesDeRelectura(fanfic));
      if (fresh.needsChapterSelection) throw new Error('El índice es ambiguo; se conservan los capítulos elegidos');

      if (!fresh.chapters || fresh.chapters.length === 0) {
        sendProgress({ step: 'error', message: 'No se encontró ningún capítulo' });
        return { status: 'error', message: 'El índice no devolvió capítulos' };
      }

      const res = await updateChapterList(id, fresh.chapters, camposFrescos(fresh));

      const reparados = res.conservado ? 0 : await repararCapitulos(id, fresh, {
        conservarTraducciones: !!res.realineado?.porTitulo, traduccionesDudosas: res.realineado?.dudosas
      });

      const nuevos = res.nuevos;

      sendProgress({
        step: 'complete',
        message: resumenDeRefresco(nuevos, reparados, res.after),
        downloaded: await countChaptersOnDisk(id),
        total: res.after
      });

      return { status: 'ok', before: res.before, after: res.after, nuevos, reparados };
    } catch (err) {
      sendProgress({ step: 'error', message: err.message });
      return { status: 'error', message: err.message };
    }
  }

  ipcMain.handle('scrape-story', async (event, url, opciones = {}) => {
    console.log(`[Backend] Iniciando extracción para: ${url}`);

    const sendProgress = (data) => {
      avisar('scrape-progress', { ...data, url });
    };

    try {

      require('../asistente-web-libre.js').comprobarForma(url);

      if (require('../libro-enlace').esEnlaceLibro(url)) return await require('../libro-enlace').importarEnlace(url, sendProgress);

      const storyData = await scrapeStory(url, sendProgress, opcionesDeImportacion(opciones));
      if (storyData.esComic && !storyData.chapters?.length) return { status: 'error', clave: 'import.comic_empty' };

      sendProgress({ step: 'saving_metadata', message: 'Guardando metadatos...' });
      const saved = await addFanfic(obraParaGuardar(storyData));

      const traidos = storyData.chapterContents;
      if (saved.needsChapterSelection) {
        sendProgress({ step: 'complete', message: '¡Importado! Hay que elegir los capítulos en la ficha antes de descargarlos.' });
      } else if (traidos && traidos.length > 0) {
        sendProgress({ step: 'saving_chapters', message: 'Guardando capítulos descargados...' });
        await guardarCapitulosTraidos(saved.id, traidos);
        sendProgress({ step: 'complete', message: `¡Importado! ${capitulosGuardados(traidos.length)}.` });
      } else {

        if (saved.chapterList && saved.chapterList.length > 0) {
          await cola.encolar('descargar-capitulos', { fanficId: String(saved.id) });
        }
        sendProgress({ step: 'complete', message: '¡Importado! Los capítulos se descargan en segundo plano.' });
      }

      bajarPortada(saved);

      return { status: 'success', data: saved };
    } catch (error) {
      console.error('[Backend] Error en scrape:', error);
      sendProgress({ step: 'error', message: `Error: ${error.message}` });
      return { status: 'error', message: error.message };
    }
  });

}

module.exports = { registrar, importarLibro, importarTexto, obraParaGuardar, camposFrescos, repararCapitulos, opcionesDeImportacion };
