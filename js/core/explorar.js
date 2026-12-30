// O relatório flexível (design/12 §0, D33; as regras da seleção em
// design/14): o que casa com os filtros, num período, agrupado no tempo (mês
// ou ano) e na lista (categoria, etiqueta, descrição ou conta). Nada daqui é
// gravado além da seleção salva; tudo é conta sobre os lançamentos.
//
// Os filtros: { categorias, etiquetas, descricoes, contas, cruzar }.
//   - sem filtro nenhum, é tudo;
//   - o "o quê" (categorias, etiquetas, descrições) SOMA: casa com qualquer
//     um; com `cruzar`, casa com cada tipo de filtro escolhido;
//   - as contas sempre restringem.
// O gasto segue as regras dos relatórios (12 §2): despesa por competência
// menos as devoluções dela; renda é a receita, nunca somada ao gasto.

import { hoje, fimDoMes, somarMeses, proximoMes } from './datas.js';
import { lancados, partesDaCompra } from './lancamentos.js';
import { ehProjeto } from './relatorios.js';
import { comFamilia, raizDe } from './categorias.js';

const mesDe = (dia) => dia.slice(0, 7);

/**
 * O primeiro mês com gasto ou receita: daí em diante há o que mostrar. A
 * aplicação de "antes do app", de anos atrás, não conta — ela diluiria a
 * média e esticaria o "tudo".
 */
export function primeiroMes(estado) {
  let primeiro = null;
  for (const l of lancados(estado)) {
    if (!l.confirmado || !['despesa', 'estorno', 'receita'].includes(l.tipo)) continue;
    if (!primeiro || l.dataCompetencia < primeiro) primeiro = l.dataCompetencia;
  }
  return primeiro ? mesDe(primeiro) : null;
}

/** Nenhum filtro escolhido: o relatório é de tudo. */
export const selecaoVazia = (s) =>
  !s || !(s.categorias?.length || s.etiquetas?.length || s.descricoes?.length || s.contas?.length);

/**
 * O lançamento casa com os filtros? `ref` é de onde vêm categoria, etiquetas
 * e descrição — na devolução, a compra quando ela não traz as próprias.
 */
function casa(sel, l, ref) {
  if (sel?.contas?.length && !sel.contas.includes(l.contaId)) return false;
  const testes = [];
  if (sel?.categorias?.length) testes.push(sel.familia.has(ref.categoriaId));
  if (sel?.etiquetas?.length) testes.push((ref.etiquetas ?? []).some((t) => sel.etiquetas.includes(t)));
  if (sel?.descricoes?.length) testes.push(sel.descricoes.includes(ref.detalheId));
  if (!testes.length) return true;
  return sel.cruzar ? testes.every(Boolean) : testes.some(Boolean);
}

/**
 * Os movimentos que casam, por competência:
 * [{ l, valor, natureza: 'gasto' | 'renda', categoriaId, detalheId, etiquetas, contaId, projeto }].
 * A devolução entra negativa no gasto. A despesa obrigatória da folha (IR) só
 * entra quando a categoria dela foi escolhida.
 */
export function movimentos(estado, selecao, de, ate) {
  // A principal escolhida traz as subcategorias dela; escolhidas as duas, conta uma vez.
  const sel = selecao && { ...selecao, familia: comFamilia(estado, selecao.categorias) };
  const saida = [];
  for (const l of lancados(estado)) {
    if (!l.confirmado || l.dataCompetencia < de || l.dataCompetencia > ate) continue;
    if (l.tipo === 'despesa') {
      // Compra dividida em categorias: cada parte casa e conta por conta própria;
      // `repetida` marca as partes além da primeira que entrou, para quem conta compras.
      let primeira = true;
      for (const p of partesDaCompra(l)) {
        const obrigatoria = estado.categorias[p.categoriaId]?.obrigatoria;
        if (obrigatoria && !sel?.categorias?.includes(p.categoriaId)) continue;
        if (!casa(sel, l, { ...l, categoriaId: p.categoriaId })) continue;
        saida.push({ l, valor: p.valor, natureza: 'gasto', categoriaId: p.categoriaId, detalheId: l.detalheId ?? null, etiquetas: l.etiquetas ?? [], contaId: l.contaId, projeto: ehProjeto(l), repetida: !primeira });
        primeira = false;
      }
    } else if (l.tipo === 'estorno') {
      const compra = estado.lancamentos[l.estornoDe];
      const ref = {
        detalheId: l.detalheId ?? compra?.detalheId ?? null,
        etiquetas: l.etiquetas?.length ? l.etiquetas : compra?.etiquetas ?? [],
      };
      let primeira = true;
      for (const p of partesDaCompra(l, l.categoriaId ?? compra?.categoriaId ?? null)) {
        if (!casa(sel, l, { ...ref, categoriaId: p.categoriaId })) continue;
        saida.push({ l, valor: -p.valor, natureza: 'gasto', ...ref, categoriaId: p.categoriaId, contaId: l.contaId, projeto: compra ? ehProjeto(compra) : false, repetida: !primeira });
        primeira = false;
      }
    } else if (l.tipo === 'receita') {
      if (!casa(sel, l, l)) continue;
      saida.push({ l, valor: l.valor, natureza: 'renda', categoriaId: l.categoriaId, detalheId: l.detalheId ?? null, etiquetas: l.etiquetas ?? [], contaId: l.contaId, projeto: false });
    }
  }
  return saida;
}

/** Os meses ('2026-10') de `de` a `ate`, inclusive. */
function mesesEntre(de, ate) {
  const lista = [];
  for (let m = de; m <= ate; m = proximoMes(m)) lista.push(m);
  return lista;
}

export const PERIODOS = [
  ['mes', 'um mês'], ['3', '3 meses'], ['12', '12 meses'], ['ano', 'este ano'], ['5anos', '5 anos'], ['tudo', 'tudo'],
];

/**
 * O período: 'mes' é o mês `mesRef` (navegável); os outros terminam no mês
 * atual — '3' e '12' meses, 'ano' (este ano), '5anos', 'tudo' (desde o
 * primeiro lançamento). { opcao, de, ate, meses }
 */
export function periodo(estado, opcao, mesRef = mesDe(hoje()), dia = hoje()) {
  const atual = mesDe(dia);
  if (opcao === 'mes') return { opcao, de: `${mesRef}-01`, ate: fimDoMes(`${mesRef}-01`), meses: [mesRef] };
  let de;
  if (opcao === 'ano') de = `${atual.slice(0, 4)}-01`;
  else if (opcao === '5anos') de = `${Number(atual.slice(0, 4)) - 4}-01`;
  else if (opcao === 'tudo') de = primeiroMes(estado) ?? atual;
  else de = somarMeses(`${atual}-01`, 1 - Number(opcao)).slice(0, 7);
  if (de > atual) de = atual;
  return { opcao, de: `${de}-01`, ate: fimDoMes(`${atual}-01`), meses: mesesEntre(de, atual) };
}

/** O período de mesmo tamanho logo antes: a base da diferença. */
export function periodoAnterior(per) {
  const n = per.meses.length;
  const ultimo = somarMeses(`${per.meses[0]}-01`, -1).slice(0, 7);
  const primeiro = somarMeses(`${per.meses[0]}-01`, -n).slice(0, 7);
  return { de: `${primeiro}-01`, ate: fimDoMes(`${ultimo}-01`), meses: mesesEntre(primeiro, ultimo) };
}

/** As chaves de um movimento no agrupamento da lista. Etiqueta pode ser mais de uma. */
function chavesDe(estado, x, agrupar) {
  if (agrupar === 'etiqueta') return x.etiquetas.length ? x.etiquetas : ['—'];
  if (agrupar === 'descricao') return [x.detalheId ?? '—'];
  if (agrupar === 'conta') return [x.contaId ?? '—'];
  if (!x.categoriaId) return ['—'];
  // 'categoria' soma a família na principal; 'sub' separa cada uma.
  return [agrupar === 'sub' ? x.categoriaId : raizDe(estado, x.categoriaId)];
}

/**
 * O quanto de um valor cabe a cada chave. Com uma chave só, tudo; com várias (um lançamento de duas etiquetas), o valor
 * se DIVIDE em partes iguais — e os centavos que sobram vão um a um para as primeiras, em ordem estável —, para a soma
 * dos grupos fechar com o total e nada contar duas vezes (pedido dele, 09/11/2026).
 */
export function repartir(valor, chaves) {
  const n = chaves.length;
  const base = Math.trunc(valor / n);
  const sobra = valor - base * n;
  const ordem = [...chaves].sort();
  const parte = new Map(chaves.map((c) => [c, base]));
  for (let i = 0; i < Math.abs(sobra); i += 1) parte.set(ordem[i], parte.get(ordem[i]) + Math.sign(sobra));
  return parte;
}

/** Soma por chave: [{ chave, valor, vezes, lancamentos }], do maior para o menor. */
function agruparPor(estado, itens, agrupar) {
  const mapa = new Map();
  const vistos = new Map();
  for (const x of itens) {
    const chaves = chavesDe(estado, x, agrupar);
    const partes = repartir(x.valor, chaves);
    for (const chave of chaves) {
      if (!mapa.has(chave)) { mapa.set(chave, { chave, valor: 0, vezes: 0, lancamentos: [] }); vistos.set(chave, new Set()); }
      const g = mapa.get(chave);
      g.valor += partes.get(chave);
      // Duas partes da mesma compra, no mesmo grupo, são uma compra só.
      if (vistos.get(chave).has(x.l.id)) continue;
      vistos.get(chave).add(x.l.id);
      if (x.valor > 0) g.vezes += 1;
      g.lancamentos.push(x.l.id);
    }
  }
  return [...mapa.values()].sort((a, b) => b.valor - a.valor);
}

/**
 * O relatório de Gastos (ou de renda) de um período.
 *
 * { total, anterior, media, porAno, projeto, vazia,
 *   baldes: [{ chave ('2026-10' ou '2026'), partes: Map, total }],
 *   pilha: o agrupamento das colunas, series: [{ chave, valor }],
 *   grupos: [{ chave, valor, vezes, anterior, lancamentos }] }
 *
 * As colunas empilham pelo agrupamento da lista quando ele reparte o total
 * (categoria, descrição, conta); por etiqueta — que pode ser mais de uma por
 * lançamento —, empilham por categoria, para nada contar duas vezes.
 *
 * Por categoria, cada grupo é a família inteira, com `subs`: as subcategorias e,
 * no fim, o que ficou direto na principal — a soma delas é a do grupo. Quando o
 * filtro deixa uma família só, a lista e as colunas já se abrem nela (`agrupar`
 * volta como 'sub').
 */
export function relatorio(estado, sel, per, { natureza = 'gasto', agrupar = 'categoria', tempo = 'mes' } = {}, dia = hoje()) {
  // O mês que ainda corre se compara com o anterior até o mesmo dia: outubro
  // até o dia 5 contra setembro inteiro faria todo mês parecer econômico. E
  // os dois param no mesmo dia — a parcela do dia 20 não entra de um lado só.
  const ateODia = per.opcao === 'mes' && per.meses[0] === mesDe(dia);
  const daqui = movimentos(estado, sel, per.de, ateODia && dia < per.ate ? dia : per.ate).filter((x) => x.natureza === natureza);
  const ant = periodoAnterior(per);
  if (ateODia) {
    const mesmoDia = `${ant.meses[0]}-${dia.slice(8, 10)}`;
    if (mesmoDia < ant.ate) ant.ate = mesmoDia;
  }
  const antes = movimentos(estado, sel, ant.de, ant.ate).filter((x) => x.natureza === natureza);

  const familias = new Set(daqui.map((x) => (x.categoriaId ? raizDe(estado, x.categoriaId) : '—')));
  const umaFamilia = Boolean(sel?.categorias?.length) && familias.size === 1
    && daqui.some((x) => estado.categorias[x.categoriaId]?.pai);
  const porCategoria = umaFamilia ? 'sub' : 'categoria';
  if (agrupar === 'categoria') agrupar = porCategoria;
  const pilha = agrupar === 'etiqueta' ? porCategoria : agrupar;
  const ranking = agruparPor(estado, daqui, pilha);
  const comCor = ranking.slice(0, ranking.length > 7 ? 6 : 7).map((g) => g.chave);
  const series = [...comCor.map((chave) => ({ chave, valor: ranking.find((g) => g.chave === chave).valor })),
    ...(ranking.length > comCor.length ? [{ chave: 'outras', valor: ranking.slice(comCor.length).reduce((t, g) => t + g.valor, 0) }] : [])];

  const chaveDoBalde = (dia) => (tempo === 'ano' ? dia.slice(0, 4) : mesDe(dia));
  const ordem = [...new Set(per.meses.map((m) => (tempo === 'ano' ? m.slice(0, 4) : m)))];
  const baldes = ordem.map((chave) => ({ chave, partes: new Map(), total: 0 }));
  const doBalde = new Map(baldes.map((b) => [b.chave, b]));
  for (const x of daqui) {
    const b = doBalde.get(chaveDoBalde(x.l.dataCompetencia));
    if (!b) continue;
    const k = chavesDe(estado, x, pilha)[0];
    const s = comCor.includes(k) ? k : 'outras';
    b.partes.set(s, (b.partes.get(s) ?? 0) + x.valor);
    b.total += x.valor;
  }

  const total = daqui.reduce((t, x) => t + x.valor, 0);
  const anterior = antes.length ? antes.reduce((t, x) => t + x.valor, 0) : null;
  // A média conta só o tempo desde que o app tem lançamento: o mês de antes
  // do app não é mês de gasto zero.
  const desde = primeiroMes(estado);
  const contados = baldes.filter((b) => !desde || b.chave >= (tempo === 'ano' ? desde.slice(0, 4) : desde)).length;
  const antesPorChave = new Map(agruparPor(estado, antes, agrupar).map((g) => [g.chave, g.valor]));
  const comAnterior = (lista, mapa) => lista.map((g) => ({ ...g, anterior: mapa.get(g.chave) ?? 0 }));
  const subsDe = new Map();
  if (agrupar === 'categoria') {
    const antesPorSub = new Map(agruparPor(estado, antes, 'sub').map((g) => [g.chave, g.valor]));
    for (const g of comAnterior(agruparPor(estado, daqui, 'sub'), antesPorSub)) {
      const raiz = raizDe(estado, g.chave);
      if (!subsDe.has(raiz)) subsDe.set(raiz, []);
      subsDe.get(raiz).push(g);
    }
    // Só a principal, sem subcategoria com valor: não há o que abrir. O "sem subcategoria" fecha a lista.
    for (const [raiz, lista] of subsDe) {
      if (lista.length === 1 && lista[0].chave === raiz) subsDe.delete(raiz);
      else lista.sort((a, b) => (a.chave === raiz) - (b.chave === raiz) || b.valor - a.valor);
    }
  }

  return {
    total,
    anterior,
    ateODia: ateODia ? Number(dia.slice(8, 10)) : null,
    media: Math.round(total / Math.max(1, contados)),
    porAno: tempo === 'ano',
    projeto: daqui.filter((x) => x.projeto).reduce((t, x) => t + x.valor, 0),
    vazia: !daqui.length,
    baldes,
    agrupar,
    pilha,
    series,
    grupos: comAnterior(agruparPor(estado, daqui, agrupar), antesPorChave).map((g) => (subsDe.has(g.chave) ? { ...g, subs: subsDe.get(g.chave) } : g)),
  };
}

/**
 * O ritmo de um mês: o acumulado dia a dia, contra o mês anterior inteiro
 * (o pontilhado). { atual, anterior, hoje, noMesmoDia, mesAnterior }
 */
export function ritmo(estado, sel, mes, natureza = 'gasto', dia = hoje()) {
  const ant = somarMeses(`${mes}-01`, -1).slice(0, 7);
  const ultimoDia = (m) => Number(fimDoMes(`${m}-01`).slice(8, 10));
  const dias = Math.max(ultimoDia(mes), ultimoDia(ant));
  const acumulado = (m, ate) => {
    const porDia = new Array(dias + 1).fill(0);
    for (const x of movimentos(estado, sel, `${m}-01`, fimDoMes(`${m}-01`))) {
      if (x.natureza === natureza) porDia[Number(x.l.dataCompetencia.slice(8, 10))] += x.valor;
    }
    const saida = [];
    let t = 0;
    for (let d = 1; d <= dias; d += 1) {
      t += porDia[d];
      saida.push(d > ate ? null : t);
    }
    return saida;
  };
  const hojeNoMes = mes === mesDe(dia) ? Number(dia.slice(8, 10)) : ultimoDia(mes);
  const anterior = acumulado(ant, ultimoDia(ant));
  return {
    atual: acumulado(mes, hojeNoMes),
    anterior,
    hoje: hojeNoMes,
    corrente: mes === mesDe(dia),
    mesAnterior: ant,
    noMesmoDia: anterior[Math.min(hojeNoMes, ultimoDia(ant)) - 1] ?? 0,
  };
}
