const cola = require('../cola.js');
const { getFanficById, updateChapterList, marcarRevisado, getSettings } = require('../db.js');
const { scrapeStory, urlDeAutor, opcionesDeRelectura } = require('../scrapers/index.js');
const avisos = require('../avisos.js');
const { avisar } = require('../ventana.js');
const { esDelDisco } = require('../epub-importar.js');

async function comprobarCapitulos({ fanficId }) {
  const id = String(fanficId);
  const fanfic = await getFanficById(id);
  if (!fanfic || fanfic.origen === 'descartada') return;
  if (fanfic.needsChapterSelection) return;

  if (!fanfic?.url || esDelDisco(fanfic.url)) return;

  const fresh = await scrapeStory(fanfic.url, undefined, opcionesDeRelectura(fanfic));
  if (fresh.needsChapterSelection) return;
  if (!fresh.chapters || fresh.chapters.length === 0) return;

  const res = await updateChapterList(id, fresh.chapters, {
    title: fresh.title,
    author: require('../webtoon-orden.js').normalizarAutorGuardado(fresh.author, fresh.source, fanfic.url),
    synopsis: fresh.synopsis,
    coverUrl: fresh.coverUrl,

    autorUrl: fresh.autorUrl ? (urlDeAutor(fresh.autorUrl) || fresh.autorUrl) : fresh.autorUrl,
    tags: fresh.tags,

    completa: fresh.completa,
    wordCount: fresh.wordCount,
    kudos: fresh.kudos,

    capitulosDePago: fresh.capitulosDePago,
    capitulosLibres: fresh.capitulosLibres,

    series: fresh.series?.length ? fresh.series : undefined
  });

  await marcarRevisado(id, res?.nuevos || 0);

  if (res?.nuevos > 0) {
    console.log(`[Capítulos] "${fanfic.title}": ${res.nuevos} nuevo(s).`);

    await cola.encolar('descargar-capitulos', fanfic.origen === 'descubierta' ? { fanficId: id, hasta: 1 } : { fanficId: id });
    avisar('chapters-updated', { fanficId: id, nuevos: res.nuevos });

    const ajustesAviso = await getSettings();
    if (fanfic.origen !== 'descubierta') {
      await avisos.hayCapitulosNuevos({ id, titulo: fanfic.title, nuevos: res.nuevos,
        capitulos: res.identificadoresNuevos, local: ajustesAviso?.avisarCapitulos !== false });
    }
  }
}

module.exports = {
  comprobarCapitulos
};
