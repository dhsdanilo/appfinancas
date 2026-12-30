// Trocar a categoria de vários lançamentos de uma vez (design/04 §2, D37).
// Aqui se monta o PLANO — tudo o que muda, já com os irmãos de parcela, as
// devoluções, a conta fixa e a regra do texto do banco. A tela mostra o plano,
// e ele vira UM evento (`categoria.trocada`), que se desfaz inteiro.

import { hoje } from './datas.js';
import { repartirDivisao } from './dinheiro.js';
import { chave, idDaRegra } from './importar.js';

/** De que natureza é a categoria deste lançamento. */
export const naturezaDe = (l) => (l.tipo === 'receita' ? 'receita' : 'despesa');

/** Só gasto, ganho e devolução têm categoria a trocar; fatura, transferência e parcela automática, não. */
export function podeTrocar(l) {
  if (!l || l.removido || l.fatura || l.liquido || l.automatico) return false;
  if (l.projetado) return Boolean(l.recorrenciaId) && (l.tipo === 'despesa' || l.tipo === 'receita');
  return ['despesa', 'receita', 'estorno'].includes(l.tipo);
}

/** As devoluções de uma compra. */
export const devolucoesDe = (estado, id) =>
  Object.values(estado.lancamentos).filter((l) => !l.removido && l.tipo === 'estorno' && l.estornoDe === id);

/** A divisão com as partes da família passadas para o destino; nulo quando sobra uma categoria só. */
function dividirDeNovo(divisao, familia, destino) {
  const partes = [];
  for (const p of divisao) {
    const id = familia.has(p.categoriaId) ? destino : p.categoriaId;
    const ja = partes.find((x) => x.categoriaId === id);
    if (ja) ja.valor += p.valor; else partes.push({ categoriaId: id, valor: p.valor });
  }
  return partes;
}

const mesmaDivisao = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * O que muda ao trocar a categoria dos marcados.
 *
 * @param marcados  lançamentos gravados ou ocorrências previstas de conta fixa
 * @param destinos  { despesa: id, receita: id }
 * @param familia   Set das categorias do filtro, ou nulo. Só com ele a compra dividida entra, e só a parte dela.
 * @param proximos  vale também para os próximos: muda a conta fixa e a regra do texto do banco
 */
export function planoDeTroca(estado, marcados, { destinos, familia = null, proximos = true, dia = hoje() }) {
  const lancamentos = new Map();
  const recorrencias = new Map();
  const regras = new Map();
  // O que os marcados têm de "próximos", para a tela saber se oferece a caixa.
  const comProximos = { series: new Set(), textos: new Set() };
  const divididas = new Set();
  const ids = new Set(marcados.map((l) => l.id));
  let parcelas = 0;
  let devolucoes = 0;

  const vivos = Object.values(estado.lancamentos).filter((l) => !l.removido);
  const porCompra = new Map();
  const porOrigem = new Map();
  const juntar = (mapa, chaveDele, l) => mapa.set(chaveDele, [...(mapa.get(chaveDele) ?? []), l]);
  for (const l of vivos) {
    if (l.parcela?.compraId) juntar(porCompra, l.parcela.compraId, l);
    if (l.tipo === 'estorno' && l.estornoDe) juntar(porOrigem, l.estornoDe, l);
  }

  const por = (l, categoriaId, divisao) => {
    if (l.categoriaId === categoriaId && mesmaDivisao(l.divisao, divisao)) return;
    lancamentos.set(l.id, { id: l.id, categoriaId, divisao });
  };

  for (const m of marcados) {
    if (!podeTrocar(m)) continue;
    const destino = destinos[naturezaDe(m)];
    if (!destino) continue;

    if (m.projetado) {
      const r = estado.recorrencias[m.recorrenciaId];
      if (r && r.categoriaId !== destino) recorrencias.set(r.id, { id: r.id, categoriaId: destino });
      continue;
    }

    // A devolução marcada leva a compra dela; a parcela, a compra inteira.
    const compra = (m.tipo === 'estorno' && vivos.find((l) => l.id === m.estornoDe)) || m;
    const irmas = compra.parcela?.compraId ? porCompra.get(compra.parcela.compraId) : [compra];
    let inteira = true;
    for (const l of irmas) {
      let categoriaId = destino;
      let divisao = null;
      if (l.divisao?.length > 1) {
        const partes = familia ? dividirDeNovo(l.divisao, familia, destino) : null;
        if (!partes) { divididas.add(m.id); inteira = false; continue; }
        if (!l.divisao.some((p) => familia.has(p.categoriaId))) { inteira = false; continue; }
        if (partes.length > 1) { divisao = partes; categoriaId = partes[0].categoriaId; inteira = false; }
      }
      por(l, categoriaId, divisao);
      if (!ids.has(l.id) && lancamentos.has(l.id) && l.id !== compra.id) parcelas += 1;
      for (const d of porOrigem.get(l.id) ?? []) {
        por(d, categoriaId, repartirDivisao(divisao, d.valor));
        if (!ids.has(d.id) && lancamentos.has(d.id)) devolucoes += 1;
      }
    }
    // Quando só uma parte da compra mudou, os próximos não têm uma resposta só.
    if (!inteira || m.tipo === 'estorno') continue;

    const r = estado.recorrencias[m.recorrenciaId];
    if (r && !(r.fim && r.fim < dia) && r.categoriaId !== destino) {
      comProximos.series.add(r.id);
      if (proximos) recorrencias.set(r.id, { id: r.id, categoriaId: destino });
    }
    const padrao = m.textoBanco ? chave(m.textoBanco) : '';
    const regra = estado.regras?.[idDaRegra(padrao)];
    if (padrao && !regra?.transferePara && regra?.categoriaId !== destino) {
      comProximos.textos.add(padrao);
      if (proximos) {
        regras.set(padrao, {
          id: idDaRegra(padrao), padrao, categoriaId: destino,
          detalheId: regra ? regra.detalheId : m.detalheId ?? null,
          etiquetas: regra ? regra.etiquetas : m.etiquetas ?? [],
        });
      }
    }
  }
  return {
    lancamentos: [...lancamentos.values()],
    recorrencias: [...recorrencias.values()],
    regras: [...regras.values()],
    marcados: marcados.length,
    parcelas,
    devolucoes,
    divididas: divididas.size,
    series: comProximos.series.size,
    textos: comProximos.textos.size,
  };
}

/** Quanto deixa de ser gasto (vira desconto obrigatório da renda) e quanto passa a ser, em centavos. */
export function efeitoNaRenda(estado, plano) {
  const obrigatorio = (categoriaId, divisao, valor) =>
    (divisao ?? [{ categoriaId, valor }]).reduce((t, p) => t + (estado.categorias[p.categoriaId]?.obrigatoria ? p.valor : 0), 0);
  let viraObrigatorio = 0;
  let viraGasto = 0;
  for (const x of plano.lancamentos) {
    const l = estado.lancamentos[x.id];
    if (naturezaDe(l) !== 'despesa') continue;
    const d = obrigatorio(x.categoriaId, x.divisao, l.valor) - obrigatorio(l.categoriaId, l.divisao, l.valor);
    const valor = l.tipo === 'estorno' ? -d : d;
    if (valor > 0) viraObrigatorio += valor; else viraGasto -= valor;
  }
  return { viraObrigatorio, viraGasto };
}

/** As últimas trocas em lote, da mais nova para a mais velha. */
export const ultimasTrocas = (estado) => [...(estado.trocas ?? [])].reverse();
