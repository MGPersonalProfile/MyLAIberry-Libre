const ARTICULOS = new Set(['the', 'a', 'an', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas']);
const VACIAS = new Set([...ARTICULOS, 'of', 'and', 'de', 'del', 'y']);

const normalTexto = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function claveSignos(t) {
  return String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/(\p{L})['’`´](\p{L})/gu, '$1$2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const esqueleto = (t) => claveSignos(t).replace(/(\p{L})\1+/gu, '$1');

const sinArticuloInicial = (palabras) => (palabras.length > 1 && ARTICULOS.has(palabras[0]) ? palabras.slice(1) : palabras);

function singularizar(p) {
  if (p.length >= 5 && p.endsWith('ies')) return p.slice(0, -3) + 'y';
  if (p.length >= 5 && /(?:sh|ch|x|z|ss|o)es$/.test(p)) return p.slice(0, -2);
  if (p.length >= 4 && p.endsWith('s') && !/(?:ss|us|is)$/.test(p)) return p.slice(0, -1);
  return p;
}

const esPluralEs = (larga, corta) => corta.length >= 4 && /[bcdfghjklmnñpqrstvwxyz]$/.test(corta) && larga === corta + 'es';
const mismaPalabra = (a, b) => a === b || singularizar(a) === singularizar(b) || esPluralEs(a, b) || esPluralEs(b, a);
const mismasPalabras = (a, b) => a.length > 0 && a.length === b.length && a.every((p, i) => mismaPalabra(p, b[i]));
const claveVariante = (t, fn = claveSignos) => sinArticuloInicial(fn(t).split(' ').filter(Boolean)).map(singularizar).join(' ');
const contienePalabras = (grande, chico) => Boolean(chico) && (` ${grande} `).includes(` ${chico} `);

const numerosDe = (s) => (String(s).match(/\d+/g) || []).join(',');
const sirveParaContencion = (c) => c.includes(' ') || (c.length >= 4 && !VACIAS.has(c));

function distancia(a, b, tope) {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      menor = Math.min(menor, fila[j]);
    }
    if (menor > tope) return tope + 1;
    previa = fila;
  }
  return previa[b.length];
}

const mismosNumeros = (a, b) => numerosDe(a) === numerosDe(b);

function contenidoAprox(pedido, titulo) {
  const a = esqueleto(pedido), b = esqueleto(titulo);
  const av = claveVariante(pedido, esqueleto), bv = claveVariante(titulo, esqueleto);
  if (Math.max(a.length, av.length) < 4 || !b || !mismosNumeros(pedido, titulo)) return false;
  if (b === a || (av && bv === av)) return true;
  if (sirveParaContencion(a) && contienePalabras(b, a)) return true;

  if (av.includes(' ') && contienePalabras(bv, av)) return true;
  const sigB = claveSignos(titulo);
  return sigB.length >= 4 && (contienePalabras(a, b) || (bv.length >= 4 && contienePalabras(av, bv)));
}

function conErrata(pedido, titulo) {
  const a = esqueleto(pedido), b = esqueleto(titulo);
  const av = claveVariante(pedido, esqueleto), bv = claveVariante(titulo, esqueleto);
  if (Math.max(a.length, av.length) < 4 || !b || !mismosNumeros(pedido, titulo)) return false;
  const pares = [[a, b], ...(av && bv && (av !== a || bv !== b) ? [[av, bv]] : [])];
  return pares.some(([x, y]) => {
    const tope = Math.min(3, Math.floor(x.length / 6));
    return tope > 0 && distancia(x, y, tope) <= tope;
  });
}

const conErratas = (pedido, titulo) => contenidoAprox(pedido, titulo) || conErrata(pedido, titulo);

function coincidePorSignos(pedido, titulo) {
  const a = claveSignos(pedido), b = claveSignos(titulo);
  if (!a || !b) return false;
  if (a === b) return true;

  const ja = a.replace(/ /g, ''), jb = b.replace(/ /g, '');
  return ja === jb && mismosNumeros(pedido, titulo);
}

function coincideVariante(pedido, titulo) {
  const pa = sinArticuloInicial(claveSignos(pedido).split(' ').filter(Boolean));
  const pb = sinArticuloInicial(claveSignos(titulo).split(' ').filter(Boolean));
  return mismasPalabras(pa, pb);
}

function clasificarCandidatas(pedida, obras, tituloDe = (o) => o?.title) {
  const buscada = normalTexto(pedida);
  const sig = claveSignos(pedida);
  if (!buscada || !sig) return { candidatas: [], identifica: false };

  const porSignos = obras.filter(o => coincidePorSignos(pedida, tituloDe(o)));
  const exactas = porSignos.filter(o => normalTexto(tituloDe(o)) === buscada);
  if (exactas.length && exactas.length === porSignos.length) return { candidatas: exactas, identifica: exactas.length === 1 };
  const parecidas = (excluidas) => {
    const mismas = (o) => mismosNumeros(pedida, tituloDe(o));
    const variantes = obras.filter(o => !excluidas.includes(o) && coincideVariante(pedida, tituloDe(o)) && mismas(o));
    const lit = sirveParaContencion(sig) ? obras.filter(o => contienePalabras(claveSignos(tituloDe(o)), sig) && mismas(o)) : [];
    const varPedida = claveVariante(pedida);
    const porVarCont = varPedida.includes(' ') ? obras.filter(o => contienePalabras(claveVariante(tituloDe(o)), varPedida) && mismas(o)) : [];

    const inversa = obras.filter(o => { const t = claveSignos(tituloDe(o)); return sirveParaContencion(t) && contienePalabras(sig, t) && mismas(o); });
    const cercanas = [...new Set([...variantes, ...lit, ...porVarCont, ...inversa])].filter(o => !excluidas.includes(o));
    return cercanas.length ? cercanas : obras.filter(o => !excluidas.includes(o) && conErratas(pedida, tituloDe(o)));
  };
  const extra = parecidas(porSignos);
  const candidatas = [...porSignos, ...extra];
  return { candidatas, identifica: porSignos.length === 1 && !extra.length };
}

const buscarCandidatas = (pedida, obras, tituloDe) => clasificarCandidatas(pedida, obras, tituloDe).candidatas;

function coincideTitulo(pedido, titulo) {
  return clasificarCandidatas(pedido, [{ title: titulo }]).identifica;
}

function nombraA(busqueda, titulo) {
  if (coincideTitulo(busqueda, titulo)) return true;
  const palabras = esqueleto(busqueda).split(' ').filter(p => p.length > 2 && !VACIAS.has(p)).map(singularizar);
  const delTitulo = new Set(esqueleto(titulo).split(' ').map(singularizar));
  return palabras.length >= 2 && palabras.every(p => delTitulo.has(p));
}

module.exports = { conErratas, esqueleto, nombraA, buscarCandidatas, clasificarCandidatas, coincideTitulo };
