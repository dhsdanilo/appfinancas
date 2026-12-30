// Categoria e subcategoria (design/04 §2, D37). São dois níveis, no campo `pai`:
// nulo = principal. Um lançamento pode ficar na principal ("sem subcategoria")
// ou numa subcategoria; a FAMÍLIA é a principal com as subcategorias dela.

import { chaveDoNome } from './nomes.js';

/** A principal de uma categoria: o pai, ou ela mesma. */
export function raizDe(estado, id) {
  const pai = estado.categorias[id]?.pai;
  return pai && estado.categorias[pai] ? pai : id;
}

export const ehSub = (estado, id) => raizDe(estado, id) !== id;

const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');

/** As subcategorias de uma principal, em ordem de nome. */
export const filhasDe = (estado, id, { arquivadas = false } = {}) =>
  Object.values(estado.categorias).filter((c) => c.pai === id && (arquivadas || !c.arquivada)).sort(porNome);

/** Os ids com as famílias inteiras: a principal traz as subcategorias; a subcategoria, só ela. */
export function comFamilia(estado, ids) {
  const todos = new Set(ids ?? []);
  for (const c of Object.values(estado.categorias)) if (c.pai && todos.has(c.pai)) todos.add(c.id);
  return todos;
}

/**
 * As categorias que passam no filtro, cada principal seguida das suas, com o
 * nome completo ("Mercado · Feira"): é a ordem de toda lista de escolha.
 */
export function emArvore(estado, filtro = () => true) {
  const nomeDe = (id) => estado.categorias[id].nome;
  return Object.values(estado.categorias)
    .filter(filtro)
    .map((c) => {
      const raiz = raizDe(estado, c.id);
      return { ...c, raiz, curto: c.nome, nome: raiz === c.id ? c.nome : `${nomeDe(raiz)} · ${c.nome}` };
    })
    .sort((a, b) => nomeDe(a.raiz).localeCompare(nomeDe(b.raiz), 'pt-BR') || (a.raiz < b.raiz ? -1 : a.raiz > b.raiz ? 1 : 0)
      || (a.id === a.raiz ? -1 : b.id === b.raiz ? 1 : a.curto.localeCompare(b.curto, 'pt-BR')));
}

/** Outra categoria com o mesmo nome no mesmo lugar (mesma natureza, mesma principal). */
export function gemeaDe(estado, nome, { natureza = 'despesa', pai = null, exceto = null } = {}) {
  const chave = chaveDoNome(nome);
  return Object.values(estado.categorias).find((c) => c.id !== exceto && (c.natureza ?? 'despesa') === natureza
    && (c.pai ?? null) === pai && chaveDoNome(c.nome) === chave) ?? null;
}

/** Para dentro de quais principais esta categoria pode ir. */
export function destinosDeMudanca(estado, id) {
  const c = estado.categorias[id];
  if (!c) return [];
  return Object.values(estado.categorias)
    .filter((o) => !o.pai && !o.arquivada && o.id !== id && o.id !== c.pai && (o.natureza ?? 'despesa') === (c.natureza ?? 'despesa'))
    .sort(porNome);
}

/** Quantos lançamentos cada principal tem com as subcategorias dela, cada lançamento uma vez. */
export function usosPorFamilia(estado, lancamentos) {
  const usos = new Map();
  for (const l of lancamentos) {
    const raizes = new Set([l.categoriaId, ...(l.divisao ?? []).map((p) => p.categoriaId)].filter(Boolean).map((id) => raizDe(estado, id)));
    for (const r of raizes) usos.set(r, (usos.get(r) ?? 0) + 1);
  }
  return usos;
}
