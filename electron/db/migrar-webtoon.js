const fs = require('node:fs');
const { carpetaDeObra } = require('./nucleo.js');
const { ordenarEpisodios } = require('../scrapers/webtoon.js');
const { planDeRealineado, actualizarHtmlComic, remapearDatos } = require('../realinear-capitulos.js');
const {
  esObraWebtoon, normalizarAutorGuardado, necesitaReordenarWebtoon,
  indiceTruncadoWebtoon, planDesdeManifiestos
} = require('../webtoon-orden.js');

function contarHtmlEnDisco(dir) {
  try { return fs.readdirSync(dir).filter(n => /^chapter_\d+\.html$/.test(n)).length; }
  catch { return 0; }
}

const { leerDiario, crearDiario, ejecutarDiario, cerrarDiario } = require('./diario-webtoon.js');

function prepararReparacion(dir, f) {
  const pendiente = leerDiario(dir);
  if (pendiente) return pendiente;
  if (necesitaReordenarWebtoon(f)) {
    const ordenado = ordenarEpisodios(f.chapterList).map((ch, index) => ({ ...ch, index }));
    const plan = planDeRealineado(f.chapterList, ordenado);
    if (plan.cambia && plan.mapa.size === f.chapterList.length) {
      return crearDiario(dir, plan, {
        ...remapearDatos(f, plan.mapa, ordenado.length),
        chapterList: ordenado,
        totalChapters: ordenado.length
      });
    }
  }
  const planDisco = planDesdeManifiestos(dir, f.chapterList);
  return planDisco?.cambia ? crearDiario(dir, planDisco, {}) : null;
}

function repararOrdenObra(f, diarios) {
  let dir;
  try { dir = carpetaDeObra(f.id); } catch { return false; }
  const diario = prepararReparacion(dir, f);
  if (!diario) return false;
  ejecutarDiario(dir, diario, actualizarHtmlComic);
  Object.assign(f, diario.datos, { downloadedChapters: contarHtmlEnDisco(dir) });
  if (diario.pasos.length) diarios.push(dir);
  return true;
}

async function migrarObrasWebtoon({ db, writeDB, writeDBDurable = writeDB }) {
  const diarios = [];
  let tocado = false;
  let autores = 0, reordenadas = 0, aRefrescar = 0;
  for (const f of db.data.fanfics || []) {
    if (typeof f.author === 'string') {
      const limpio = normalizarAutorGuardado(f.author, f.source, f.url);
      if (limpio !== f.author) { f.author = limpio; autores++; tocado = true; }
    }
    if (!esObraWebtoon(f)) continue;
    if (repararOrdenObra(f, diarios)) { reordenadas++; tocado = true; }
    if (indiceTruncadoWebtoon(f) && !f._webtoonIndiceRefrescado) {
      f.revisadoEn = 0;
      f._webtoonIndiceRefrescado = true;
      aRefrescar++;
      tocado = true;
    }
  }
  if (!tocado) return;
  await (diarios.length ? writeDBDurable : writeDB)();
  diarios.forEach(cerrarDiario);
  console.log(`[Migración] Webtoon: ${autores} autor(es) limpio(s), ${reordenadas} reordenada(s), ${aRefrescar} marcada(s) para completar índice.`);
}

module.exports = { migrarObrasWebtoon };
