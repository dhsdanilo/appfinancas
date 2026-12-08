// Energia (sistema fotovoltaico): o registro mensal, digitado à mão, do que a fatura da
// concessionária e o inversor dizem, e a conta do que a luz custaria se não houvesse o
// sistema. Não tem ligação nenhuma com os envelopes: é só o demonstrativo do mês.
//
// O inversor de quem escreveu isto não mede o que o sistema gera e é consumido na hora, então:
//   consumido direto do FV = produzido − injetado na rede
//   consumo real           = consumo da concessionária + consumido direto do FV
//   custo integral         = consumo real × (TE + TUSD + bandeira) + iluminação pública
//   economia               = custo integral − conta paga
//
// As tarifas são os "preços unitários com tributos" da fatura, em R$/kWh com 6 casas: guardam-se
// em milionésimos de real (338941 = R$ 0,338941). Dinheiro continua em centavos inteiros.

import { hoje, nomeDoMes } from './datas.js';

/** A fração de real de uma tarifa digitada ("0,338941" → 338941). */
export const tarifaDeTexto = (texto) => {
  const n = Number(String(texto ?? '').trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1e6) : 0;
};

/** Milionésimos de real → "0,338941". */
export const tarifaParaTexto = (micro) => (micro / 1e6).toFixed(6).replace('.', ',');

/** Um número de kWh digitado ("1.296,5" → 1296.5); vazio ou inválido → null. */
export function kwhDeTexto(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * A conta de um mês. `r`: { consumo, injetado, producao, te6, tusd6, bandeira6, ilum, conta }.
 * Devolve null enquanto faltar o que a conta precisa (consumo, produção e as duas tarifas).
 * `inconsistente`: injetou mais do que produziu — os dois medidores não batem; o direto vira 0.
 */
/**
 * A parte do Fio B (componente da TUSD) que se paga sobre a energia compensada, pela Lei 14.300, art. 27, para quem
 * pediu acesso depois de 07/07/2023: 15% em 2023, 30% em 2024, 45% em 2025, 60% em 2026, 75% em 2027, 90% em 2028 e
 * 100% de 2029 em diante. Quem pediu antes tem outra regra (GD I e II): aí se digita a parte cobrada, ou 0.
 */
export function fioBPercentual(mes) {
  const ano = Number(String(mes).slice(0, 4));
  if (!ano || ano < 2023) return 0;
  return Math.min(100, (ano - 2022) * 15 + (ano >= 2029 ? 10 : 0));
}

export function calculoDoMes(r, creditos = 0) {
  if (!r || r.consumo == null || r.producao == null || !r.te6 || !r.tusd6) return null;
  const injetado = r.injetado ?? 0;
  const inconsistente = r.producao < injetado;
  const diretoFV = Math.max(0, r.producao - injetado);
  const consumoReal = r.consumo + diretoFV;
  const tarifa6 = r.te6 + r.tusd6 + (r.bandeira6 ?? 0);
  // O custo de disponibilidade (30, 50 ou 100 kWh): a concessionária cobra no mínimo isso, em dinheiro, e ele
  // nunca mexe nas leituras nem nos créditos — só no que se paga e no que se pagaria sem o sistema.
  const minimo = r.minimo ?? 0;
  // O Fio B não vem numa linha da fatura: aparece como a diferença entre a TUSD do consumo e a TUSD da "energia
  // injetada" (que volta como crédito por menos), vezes os kWh compensados — o que a rede consumiu e foi abatido pela
  // injeção e pelos créditos. Sem a TUSD da injetada, vale o que se digitou antes (valor, ou tarifa × parte do ano).
  // Fatura por média (a concessionária não leu o medidor): o que ela COBROU é digitado à parte. A conta esperada, o Fio B
  // e o que foi compensado seguem a fatura; o consumo real, o custo integral e a economia seguem o medidor (10/12/2026).
  const porMedia = Boolean(r.media);
  const consumoF = porMedia && r.consumoFatura != null ? r.consumoFatura : r.consumo;
  const injetadoF = porMedia && r.injetadoFatura != null ? r.injetadoFatura : injetado;
  const compensada = Math.max(0, Math.min(consumoF, injetadoF + creditos));
  const fioB6 = r.tusdInj6 ? Math.max(0, r.tusd6 - r.tusdInj6) : null;
  const fioBPct = fioB6 != null ? null : r.fiobPct ?? fioBPercentual(r.mes);
  const fioB = fioB6 != null
    ? Math.round((compensada * fioB6) / 10000)
    : r.fiobValor ?? (r.fiob6 ? Math.round((compensada * r.fiob6 * fioBPct) / 100 / 10000) : 0);
  // A conta que as leituras indicam: a energia que sobrou na rede + o Fio B, nunca menos que o mínimo (custo de
  // disponibilidade, que o Fio B já cobre quando é maior), mais a iluminação.
  const energiaNaRede = Math.round((Math.max(0, consumoF - injetadoF - creditos) * tarifa6) / 10000);
  const contaEsperada = Math.max(energiaNaRede + fioB, Math.round((minimo * tarifa6) / 10000)) + (r.ilum ?? 0);
  const custoEnergia = Math.round((Math.max(consumoReal, minimo) * tarifa6) / 10000);
  const custoIntegral = custoEnergia + (r.ilum ?? 0);
  const conta = r.conta ?? null;
  return {
    mes: r.mes,
    consumo: r.consumo,
    injetado,
    producao: r.producao,
    diretoFV,
    consumoReal,
    // O que a concessionária de fato cobra por energia: o consumo menos o abatido.
    faturado: Math.max(0, consumoF - injetadoF),
    porMedia,
    consumoFatura: consumoF,
    injetadoFatura: injetadoF,
    // O quanto a média errou: real − faturado (positivo = a fatura veio com menos do que se usou/injetou).
    difConsumo: porMedia ? r.consumo - consumoF : 0,
    difInjetado: porMedia ? injetado - injetadoF : 0,
    minimo,
    // O menor que a fatura pode ser, e a conta que as leituras indicam (com o mínimo como piso).
    minimoPagar: minimo ? Math.round((minimo * tarifa6) / 10000) + (r.ilum ?? 0) : null,
    contaEsperada,
    fioB,
    fioB6,
    fioBPct,
    compensada,
    tarifa6,
    custoEnergia,
    ilum: r.ilum ?? 0,
    custoIntegral,
    conta,
    economia: conta != null ? custoIntegral - conta : null,
    // Sem a fatura digitada: o que a economia seria pela conta estimada (não entra nas somas).
    economiaEstimada: conta == null ? custoIntegral - contaEsperada : null,
    inconsistente,
    // Injetou mais do que consumiu: o que passa disso vira crédito de kWh para os meses seguintes.
    sobra: Math.max(0, injetado - r.consumo),
    saldo: r.saldo ?? null,
  };
}

/**
 * O saldo de créditos que as leituras sugerem para o fim de `mes`: o último saldo registrado antes dele
 * (0 se nunca houve) + o injetado − o consumo, sem passar de zero. É só uma sugestão: vale o que a fatura diz
 * (a concessionária pode descontar o custo de disponibilidade e as regras de cada tipo de geração).
 * Devolve { anterior, sugerido } ou null sem consumo.
 */
export function sugestaoDeSaldo(estado, mes, consumo, injetado) {
  if (consumo == null) return null;
  const antes = Object.values(estado.energia ?? {})
    .filter((r) => r.mes < mes && r.saldo != null)
    .sort((a, b) => (a.mes < b.mes ? -1 : 1))
    .pop();
  const anterior = antes?.saldo ?? 0;
  return { anterior, sugerido: Math.max(0, anterior + (injetado ?? 0) - consumo) };
}

/** Os créditos de kWh que vinham de antes de `mes`: o saldo do último mês registrado antes dele (0 se não há). */
export function creditosAntes(estado, mes) {
  const antes = Object.values(estado.energia ?? {})
    .filter((r) => r.mes < mes && r.saldo != null)
    .sort((a, b) => (a.mes < b.mes ? -1 : 1))
    .pop();
  return antes?.saldo ?? 0;
}

/** Os meses registrados, do mais antigo ao mais novo, já com a conta de cada um. */
export function mesesDeEnergia(estado) {
  return Object.values(estado.energia ?? {})
    .sort((a, b) => (a.mes < b.mes ? -1 : a.mes > b.mes ? 1 : 0))
    .map((r) => ({ registro: r, calculo: calculoDoMes(r, creditosAntes(estado, r.mes)) }));
}

/** Os meses entre `de` e `ate` (AAAA-MM), inclusive; `de` null = desde o primeiro registro. */
export function periodoDeEnergia(estado, de = null, ate = hoje().slice(0, 7)) {
  return mesesDeEnergia(estado).filter((x) => (de == null || x.registro.mes >= de) && x.registro.mes <= ate);
}

/** Somas de um período: só os meses que têm conta pronta; a economia só onde há conta paga. */
export function resumoDeEnergia(meses) {
  const prontos = meses.filter((x) => x.calculo);
  const soma = (f) => prontos.reduce((t, x) => t + (f(x.calculo) ?? 0), 0);
  const comConta = prontos.filter((x) => x.calculo.conta != null);
  return {
    meses: prontos.length,
    consumoReal: soma((c) => c.consumoReal),
    diretoFV: soma((c) => c.diretoFV),
    consumo: soma((c) => c.consumo),
    injetado: soma((c) => c.injetado),
    producao: soma((c) => c.producao),
    custoIntegral: soma((c) => c.custoIntegral),
    conta: comConta.reduce((t, x) => t + x.calculo.conta, 0),
    economia: comConta.reduce((t, x) => t + x.calculo.economia, 0),
    mesesComConta: comConta.length,
  };
}

/**
 * A despesa que a fatura de um mês vira na conta que a paga, ou null quando não há de onde gerar (sem vínculo
 * com conta, sem a conta paga ou sem o vencimento). Agendada na data do vencimento: ele confirma ao pagar.
 * O id é fixo por mês, para corrigir o mês corrigir a mesma despesa.
 */
export function lancamentoDaFatura(config, r, categoriaId) {
  // Sem o valor digitado, a fatura existe do mesmo jeito: nasce com a conta estimada pelas leituras (`r.estimada`).
  if (!config?.contaId || !r?.conta || !r.vencimento) return null;
  return {
    id: `energia-${r.mes}`,
    tipo: 'despesa',
    valor: r.conta,
    contaId: config.contaId,
    categoriaId,
    dataCompetencia: r.vencimento,
    dataCaixa: r.vencimento,
    dataVencimento: r.vencimento,
    confirmado: false,
    observacao: `Conta de energia · ${nomeDoMes(r.mes)}${r.estimada ? ' · valor estimado pelas leituras' : ''}`,
    energiaMes: r.mes,
  };
}