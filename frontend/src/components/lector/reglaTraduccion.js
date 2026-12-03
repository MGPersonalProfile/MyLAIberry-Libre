const CATEGORIA = /^(?:(?:todos|todas)\s+)?(?:los|las|el|la|all|any|the|cualquier|ning[uú]n|ninguna)\s+(?:\S+\s+){0,2}?(?:nombres?|palabras?|t[eé]rminos?|t[ií]tulos?|honor[ií]ficos?|apellidos?|lugares|sitios|hechizos?|t[eé]cnicas?|habilidades|ataques|rangos?|names?|words?|terms?|titles?|honorifics?|places?|spells?|skills?)\b/i;

const SIN_TRADUCIR = [
  /^(?:no\s+traduzcas|no\s+traducir|deja(?:r)?\s+sin\s+traducir|mant[eé]n(?:er)?|conserva(?:r)?|respeta(?:r)?)\s+(.+)$/i,
  /^(.+?)\s+(?:no\s+se\s+traduce|sin\s+traducir|tal\s+cual)$/i
];

const FIJAR = [
  /^traduce\s+(.+?)\s+(?:como|por)\s+(.+)$/i,
  /^(.+?)\s*(?:=>|->|=)\s*(.+)$/
];

function limpiar(s) {
  return String(s || '').trim()
    .replace(/^[«"'¡¿([]+|[»"'.,;:!?)\]]+$/g, '').trim()
    .replace(/^(?:la\s+palabra|el\s+t[eé]rmino|el\s+nombre|the\s+(?:word|term|name))\s+/i, '')
    .replace(/^[«"'¡¿([]+|[»"'.,;:!?)\]]+$/g, '').trim();
}

export function reglaGuardableDe(instruccion) {
  const t = String(instruccion || '').trim();
  if (!t) return null;

  for (const re of SIN_TRADUCIR) {
    const m = t.match(re);
    const termino = m && limpiar(m[1]);
    if (termino && !CATEGORIA.test(termino) && termino.length <= 60) {
      return { termino, accion: 'no-traducir', origen: 'manual' };
    }
  }

  for (const re of FIJAR) {
    const m = t.match(re);
    const termino = m && limpiar(m[1]);
    const valor = m && limpiar(m[2]);
    if (termino && valor && termino.length <= 60 && valor.length <= 60 && !CATEGORIA.test(termino)) {
      return { termino, accion: 'fijar', valor, origen: 'manual' };
    }
  }

  return null;
}
