// Redutores: como cada evento muda o estado.
//
// O estado NÃO é armazenado — é calculado lendo os eventos em ordem
// (design/02-modelo-de-dados.md §2). Cada redutor recebe o rascunho do estado e
// o altera no lugar; a ordem de aplicação é garantida por quem chama.
//
// Cobertos: pessoa, conta, categoria, lançamento, recorrência, ativo e
// envelope (com as alocações: o aporte e o resgate do envelope).

import { datarNoCartao, temCiclo, cicloDaCompra } from './cartao.js';
import { somarDias } from './datas.js';

/** As áreas de uma categoria nova, quando ninguém disse outra coisa. */
export const AREAS_PADRAO = ['caixa', 'cartoes'];

/**
 * Versão da FORMA do estado derivado — diferente da versão do formato dos
 * eventos (formato.js).
 *
 * Os eventos no disco podem continuar idênticos enquanto o estado calculado
 * ganha um campo novo: foi o que aconteceu ao acrescentar `categorias` e
 * `lancamentos`. Sem este número, o estado consolidado gravado com a forma
 * antiga continuaria sendo aceito, e o código novo quebraria num campo que não
 * existe lá dentro.
 *
 * **Suba este número sempre que mexer em `estadoVazio()` ou na forma que um
 * redutor produz.** O cache é descartável: subir aqui custa um recálculo.
 */
export const VERSAO_ESTADO = 42;

/** Anota de que dia em diante um lugar é inteiro de um envelope (ou de nenhum). Sem data = desde sempre. */
function marcarInteiro(e, lugarId, envelopeId, desde) {
  (e.inteirosHist ??= []).push({ lugarId, envelopeId, desde: desde ?? '0000-00-00' });
}

export function estadoVazio() {
  return {
    pessoas: {},
    contas: {},
    categorias: {},
    etiquetas: {},
    detalhes: {},
    recorrencias: {},
    // Os ativos das contas de investimento: o CDB, o Tesouro, a ação
    // (design/10 §3). O que eles valem sai das operações e das avaliações.
    ativos: {},
    lancamentos: {},
    // Dinheiro com destino declarado (design/11). De quem é cada pedaço sai
    // das alocações — o aporte e o resgate do envelope — e dos `donos` de cada
    // movimento entre lugares.
    envelopes: {},
    inteirosHist: [],
    alocacoes: {},
    // O que o texto do banco vira (design/13 §2), e as linhas de extrato que
    // se mandou ignorar ("conta|número do banco"), para não voltarem.
    regras: {},
    importIgnorados: {},
    // As seleções salvas do Explorar (design/14, D32): categorias, etiquetas,
    // descrições e contas com um nome. Só leitura de lançamento, nunca escrita.
    selecoes: {},
    // Energia (sistema fotovoltaico): um registro por mês (AAAA-MM), digitado à mão — a leitura
    // da concessionária, o injetado, o produzido e as tarifas. js/core/energia.js faz a conta.
    energia: {},
    // O vínculo da Energia com um envelope (a economia vira compromisso dele) e com a conta que paga a fatura.
    energiaConfig: null,
    // Fusões feitas, com o que foi movido — é o que permite desfazer (02 §3.15).
    fusoes: {},
    // As últimas trocas de categoria em lote, com o antes e o depois de cada coisa (D37).
    trocas: [],
    // Tipos de evento que este app não conhece. Não é erro fatal (um aparelho
    // mais novo pode ter emitido algo), mas precisa ficar VISÍVEL — dado
    // financeiro ignorado em silêncio é a pior falha possível.
    desconhecidos: {},
  };
}

export const redutores = {
  // ── pessoa ──────────────────────────────────────────────────────────────

  'pessoa.criada'(e, d) {
    e.pessoas[d.id] = {
      id: d.id,
      nome: d.nome,
      contaPadrao: d.contaPadrao ?? null,
    };
  },

  'pessoa.alterada'(e, d) {
    const p = e.pessoas[d.id];
    if (!p) return;
    if (d.nome !== undefined) p.nome = d.nome;
    if (d.contaPadrao !== undefined) p.contaPadrao = d.contaPadrao;
  },

  // ── conta ───────────────────────────────────────────────────────────────

  'conta.criada'(e, d) {
    e.contas[d.id] = {
      id: d.id,
      nome: d.nome,
      tipo: d.tipo, // corrente · cartao · especie · investimento · divida · folha
      titular: d.titular ?? null,
      saldoInicial: d.saldoInicial ?? 0,
      dataInicial: d.dataInicial ?? null,
      arquivada: false,
      // A última conferência com o banco ou a carteira (02 §3.12). A R16 cobra
      // quando passa de um mês.
      conferidaEm: null,
      ultimaConferencia: null,
      // Só em cartão (D13)
      limite: d.limite ?? null,
      diaFechamento: d.diaFechamento ?? null,
      diaVencimento: d.diaVencimento ?? null,
      // A conta que paga a fatura: é o que faz a fatura pesar no saldo
      // previsto dela (03-alimentacao §6.2).
      pagaCom: d.pagaCom ?? null,
      // Só em folha: para onde vai o líquido do holerite (design/10 §2).
      liquidoPara: d.liquidoPara ?? null,
      // Só em folha: 'contracheque' (mensal) ou 'avulso' (recebimentos soltos no mês).
      recebimento: d.recebimento ?? 'contracheque',
      // Só em dívida: o contrato (design/10 §4) e as fotos do saldo devedor
      // que o banco informa (02 §3.11). A foto manda; o contrato estima entre
      // uma e outra.
      contrato: d.contrato ?? null,
      // As versões anteriores do contrato e do "paga com", cada uma valendo
      // para as parcelas até o dia `ate`: mudar daqui pra frente não reescreve
      // as parcelas que já caíram (design/10 §4.4).
      historicoContrato: [],
      fotos: d.foto ? [d.foto] : [],
      // As amortizações feitas, com o resultado escolhido no dia, e as
      // parcelas que não foram debitadas (design/10 §4.4).
      amortizacoes: [],
      parcelasPuladas: [],
      parcelasCorrigidas: {},
      // Só em investimento: onde fica o dinheiro dela (design/10 §3.6). Nulo
      // é a própria corretora, com caixa parado; o id de uma corrente é o
      // banco — aplicar sai dela, resgatar volta para ela.
      caixaEm: d.caixaEm ?? null,
      // Só em investimento (D16)
      risco: d.risco ?? null,
      liquidez: d.liquidez ?? null,
    };
  },

  'conta.alterada'(e, d, evento) {
    const c = e.contas[d.id];
    if (!c) return;
    const cicloAntes = temCiclo(c) ? `${c.diaFechamento}/${c.diaVencimento}` : null;
    // Contrato ou "paga com" mudando DAQUI PRA FRENTE: a versão de antes fica
    // valendo para as parcelas até a véspera de `vigenteDesde`. Sem ele, a
    // mudança corrige a versão atual inteira (o cadastro estava errado).
    if (c.tipo === 'divida' && d.vigenteDesde && c.contrato) {
      const mudaContrato = d.contrato !== undefined && JSON.stringify(d.contrato) !== JSON.stringify(c.contrato);
      const mudaPagadora = d.pagaCom !== undefined && (d.pagaCom ?? null) !== (c.pagaCom ?? null);
      if (mudaContrato || mudaPagadora) {
        c.historicoContrato = [
          ...(c.historicoContrato ?? []),
          { ate: somarDias(d.vigenteDesde, -1), contrato: c.contrato, pagaCom: c.pagaCom ?? null },
        ];
      }
    }
    for (const campo of [
      'nome',
      'titular',
      'limite',
      'diaFechamento',
      'diaVencimento',
      'pagaCom',
      'liquidoPara',
      'recebimento',
      'contrato',
      'caixaEm',
      // O cofrinho que guarda, de antemão, o que o cartão deve (design/11 §9).
      'cofrinhoId',
      'cofrinhoAtivoId',
      'cofrinhoEnvelopeId',
      // A ordem das abas da área, escolhida por ele (js/core/ordem.js).
      'ordem',
      // O ícone escolhido ("i:banco", "b:caixa"); sem ele, a inicial (js/core/icones-conta.js).
      'icone',
      'risco',
      'liquidez',
      // O número da conta no arquivo do banco: a segunda importação já sabe qual é.
      'importId',
    ]) {
      if (d[campo] !== undefined) c[campo] = d[campo];
    }
    // tipo, saldoInicial e dataInicial não mudam por aqui de propósito:
    // mexem em saldo histórico e precisam de evento próprio, deliberado.

    const cicloDepois = temCiclo(c) ? `${c.diaFechamento}/${c.diaVencimento}` : null;
    if (cicloDepois === cicloAntes) return;
    // Mudou o ciclo: refaz só as faturas que ainda não tinham fechado no dia
    // da mudança. Fatura fechada é passado — o banco também não a refaz
    // (03-alimentacao §6.2). Lançamento que nunca teve ciclo entra agora.
    // O dia da mudança é o do relógio de quem mudou, não o UTC: depois das 21h o UTC já é amanhã (auditoria L1).
    const dia = evento?.t ? new Date(evento.t).toLocaleDateString('sv-SE') : '';
    for (const l of Object.values(e.lancamentos)) {
      if (l.contaId !== c.id) continue;
      if (l.cicloFatura && l.cicloFatura <= dia) continue;
      const tinha = Boolean(l.cicloFatura);
      datarNoCartao(l, c);
      // A compra de uma fatura que ainda estava aberta não vai parar numa fatura já fechada: vai para a
      // aberta de agora (o banco também não reabre o passado).
      if (tinha && l.cicloFatura && l.cicloFatura <= dia && temCiclo(c)) {
        const aberta = cicloDaCompra(c, dia);
        l.cicloFatura = aberta.fechamento;
        l.dataCaixa = aberta.vencimento;
        l.dataVencimento = aberta.vencimento;
      }
    }
  },

  'conta.saldoInicialCorrigido'(e, d) {
    // Evento próprio, e deliberado, porque mexe em saldo histórico: corrigir o
    // marco zero muda todo saldo calculado dali pra frente. O design avisa que
    // este é o campo que todo mundo erra (04-categorias §5) — então ele tem
    // conserto, mas não pela porta do "renomear".
    const c = e.contas[d.id];
    if (!c) return;
    if (d.saldoInicial !== undefined) c.saldoInicial = d.saldoInicial;
    if (d.dataInicial !== undefined) c.dataInicial = d.dataInicial;
  },

  'conta.arquivada'(e, d, evento) {
    const c = e.contas[d.id];
    if (!c) return;
    c.arquivada = d.arquivada !== false;
    // O dia importa na dívida: arquivada, a parcela para de cair depois dele.
    c.arquivadaEm = c.arquivada ? (d.data ?? evento?.t?.slice(0, 10) ?? null) : null;
  },

  'conta.fotografada'(e, d, evento) {
    // A foto do saldo: o número que o banco mostra, com a data. Uma por dia —
    // a mais nova do dia substitui a anterior. O `lc` diz o que veio antes no
    // mesmo dia: a foto tirada antes de amortizar não apaga a amortização.
    const c = e.contas[d.id];
    if (!c) return;
    c.fotos = [...(c.fotos ?? []).filter((f) => f.data !== d.data), { data: d.data, valor: d.valor, lc: evento?.lc ?? null }]
      .sort((a, b) => (a.data < b.data ? -1 : 1));
  },

  'divida.amortizada'(e, d, evento) {
    // A amortização guarda o resultado escolhido no dia — quantas parcelas
    // sobraram, ou a parcela nova —, e o calendário passa a segui-lo. A
    // transferência que levou o dinheiro é lançamento comum, à parte.
    const c = e.contas[d.id];
    if (!c) return;
    c.amortizacoes = [
      ...(c.amortizacoes ?? []).filter((a) => a.lancamentoId !== d.lancamentoId),
      {
        lancamentoId: d.lancamentoId ?? null,
        data: d.data,
        valor: d.valor,
        modo: d.modo,
        restantes: d.restantes ?? null,
        ultima: d.ultima ?? null,
        parcela: d.parcela ?? null,
        lc: evento?.lc ?? null,
      },
    ].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  },

  'divida.parcelaCorrigida'(e, d) {
    // A parcela que o banco cobrou diferente — valor, dia ou conta. Continua
    // automática (cai no dia, sem pendência); só ela muda, o contrato não.
    // Com d.desfazer, volta a ser a do contrato.
    const c = e.contas[d.id];
    if (!c) return;
    const corrigidas = { ...(c.parcelasCorrigidas ?? {}) };
    if (d.desfazer) delete corrigidas[d.k];
    else corrigidas[d.k] = { valor: d.valor ?? null, data: d.data ?? null, contaId: d.contaId ?? null };
    c.parcelasCorrigidas = corrigidas;
  },

  'divida.parcelaPulada'(e, d) {
    // "Não foi debitada": a parcela automática daquele número não cai. Volta
    // com d.pulada === false.
    const c = e.contas[d.id];
    if (!c) return;
    const puladas = new Set(c.parcelasPuladas ?? []);
    if (d.pulada === false) puladas.delete(d.k);
    else puladas.add(d.k);
    c.parcelasPuladas = [...puladas].sort((a, b) => a - b);
  },

  'conta.conferida'(e, d) {
    // A conferência fica registrada sempre; a conta só ganha "conferida em"
    // quando o saldo bateu (ou foi ajustado, na espécie) — 03 §8.
    const c = e.contas[d.id];
    if (!c) return;
    c.ultimaConferencia = { data: d.data, saldoInformado: d.saldoInformado, bateu: Boolean(d.bateu) };
    if (d.bateu) c.conferidaEm = d.data;
  },

  // ── ativo ───────────────────────────────────────────────────────────────
  //
  // O papel, o título, a aplicação dentro de uma conta de investimento
  // (design/10 §3). Aplicar, resgatar e provento são lançamentos com
  // `ativoId`; o valor de hoje é uma avaliação, como a foto do saldo.

  'ativo.criado'(e, d) {
    e.ativos[d.id] = {
      id: d.id,
      contaId: d.contaId,
      nome: d.nome,
      classe: d.classe ?? 'renda_fixa',
      // 'valor' (CDB, Tesouro: acompanha-se o valor total) ou 'cotas' (ação,
      // FII, cripto: quantidade e preço por unidade).
      unidade: d.unidade ?? 'valor',
      vencimento: d.vencimento ?? null,
      // Cotação automática: { fonte: 'b3' | 'tesouro', chave } — js/core/cotacoes.js.
      cotacao: d.cotacao ?? null,
      avaliacoes: [],
      arquivado: false,
    };
  },

  'ativo.alterado'(e, d) {
    const a = e.ativos[d.id];
    if (!a) return;
    for (const campo of ['nome', 'classe', 'vencimento', 'contaId', 'unidade', 'cotacao']) {
      if (d[campo] !== undefined) a[campo] = d[campo];
    }
  },

  'ativo.avaliado'(e, d, evento) {
    // O valor de hoje, informado: uma por dia, a mais nova substitui. No
    // ativo por cotas vem o preço de uma unidade (a cotação), não o total.
    const a = e.ativos[d.id];
    if (!a) return;
    a.avaliacoes = [...a.avaliacoes.filter((v) => v.data !== d.data), { data: d.data, valor: d.valor ?? null, preco: d.preco ?? null, lc: evento?.lc ?? null, auto: d.auto === true }]
      .sort((x, y) => (x.data < y.data ? -1 : 1));
  },

  // Corrigiu ou apagou uma operação: os valores que a cotação automática calculou dali em
  // diante partiram de uma base errada. Saem, e a próxima rodada os refaz (auditoria J3).
  'ativo.cotacaoRefeita'(e, d) {
    const a = e.ativos[d.id];
    if (!a) return;
    a.avaliacoes = a.avaliacoes.filter((v) => !(v.auto && v.valor != null && v.data >= d.desde));
  },

  'ativo.arquivado'(e, d) {
    const a = e.ativos[d.id];
    if (a) a.arquivado = d.arquivado !== false;
  },

  'ativo.removido'(e, d) {
    delete e.ativos[d.id];
  },

  // ── envelope (design/11) ────────────────────────────────────────────────
  //
  // Projeto tem data (IPVA 2027, viagem); o que acumula, não (reserva,
  // aposentadoria). Sem campo `tipo`: o comportamento vem do que está
  // preenchido (D20, design/11 §1).

  'envelope.criado'(e, d) {
    e.envelopes ??= {};
    e.envelopes[d.id] = {
      id: d.id,
      nome: d.nome,
      inicio: d.inicio ?? null,
      alvoValor: d.alvoValor ?? null,
      alvoData: d.alvoData ?? null,
      // Os lugares que são inteiros dele: o que chega ali sem dono é dele.
      inteiros: d.inteiros ?? [],
      // Data em que VOCÊ declarou o fim (D18): o único estado guardado.
      encerradoEm: null,
      arquivado: false,
    };
    for (const lugarId of d.inteiros ?? []) marcarInteiro(e, lugarId, d.id, d.desde);
  },

  'envelope.encerrado'(e, d) {
    const v = e.envelopes?.[d.id];
    if (v) v.encerradoEm = d.data;
  },

  'envelope.reaberto'(e, d) {
    const v = e.envelopes?.[d.id];
    if (v) v.encerradoEm = null;
  },

  'envelope.alterado'(e, d) {
    const v = e.envelopes?.[d.id];
    if (!v) return;
    const antes = v.inteiros ?? [];
    for (const campo of ['nome', 'inicio', 'alvoValor', 'alvoData', 'inteiros']) {
      if (d[campo] !== undefined) v[campo] = d[campo];
    }
    // O "inteiro" vale de uma data em diante: não reescreve o passado (auditoria I2).
    if (d.inteiros) {
      for (const lugarId of antes) if (!d.inteiros.includes(lugarId)) marcarInteiro(e, lugarId, null, d.desde);
      for (const lugarId of d.inteiros) if (!antes.includes(lugarId)) marcarInteiro(e, lugarId, v.id, d.desde);
    }
    // Um lugar é inteiro de um envelope só.
    if (d.inteiros) {
      for (const outro of Object.values(e.envelopes)) {
        if (outro.id !== v.id) outro.inteiros = outro.inteiros.filter((l) => !d.inteiros.includes(l));
      }
    }
  },

  'envelope.arquivado'(e, d) {
    const v = e.envelopes?.[d.id];
    if (v) v.arquivado = d.arquivado !== false;
  },

  'envelope.removido'(e, d) {
    // Só chega aqui o envelope que nunca recebeu nada.
    delete e.envelopes?.[d.id];
  },

  // A alocação: muda o dono do dinheiro num lugar, sem mexer em saldo de
  // conta nenhuma (02 §3.6, design/11 §3). de nulo = vem do sem dono (aporte);
  // para nulo = volta ao sem dono (resgate); os dois = remanejamento.
  'envelope.alocado'(e, d, evento) {
    e.alocacoes ??= {};
    e.alocacoes[d.id] = {
      // A ordem do registro: no mesmo dia, aporte e movimento valem na ordem
      // em que foram feitos (design/11 §4).
      lc: evento?.lc ?? 0,
      id: d.id,
      lugarId: d.lugarId,
      de: d.de ?? null,
      para: d.para ?? null,
      valor: d.valor,
      data: d.data,
      // Só ao tirar do envelope da Energia: o dinheiro volta a ser cobrado (true) ou não (false); null = não se aplica.
      repor: d.repor ?? null,
      removida: false,
    };
  },

  // ── energia (sistema fotovoltaico) ──────────────────────────────────────

  // O mês inteiro de uma vez: gravar de novo o mesmo mês corrige, o último vale.
  // kWh em número; tarifas em milionésimos de real (te6, tusd6, bandeira6); dinheiro em centavos.
  'energia.registrada'(e, d) {
    e.energia ??= {};
    e.energia[d.mes] = {
      mes: d.mes,
      consumo: d.consumo ?? null,
      // O número do mostrador do medidor (consumo e injeção); o kWh do mês sai da diferença para o mês anterior.
      // As "anteriores" só existem no primeiro mês, que não tem um registro antes dele.
      // O custo de disponibilidade em kWh (monofásico 30, bifásico 50, trifásico 100): o mínimo que se paga.
      minimo: d.minimo ?? null,
      // O Fio B, separado: a tarifa (milionésimos de real por kWh), a parte do ano que se cobra (%, vazio = pela lei) e o
      // valor cobrado na fatura (centavos, vazio = calculado).
      // O jeito de hoje: a TUSD da "energia injetada" da fatura; o Fio B sai da diferença para a TUSD do consumo.
      tusdInj6: d.tusdInj6 ?? null,
      fiob6: d.fiob6 ?? null,
      fiobPct: d.fiobPct ?? null,
      fiobValor: d.fiobValor ?? null,
      leituraConsumo: d.leituraConsumo ?? null,
      leituraInjetada: d.leituraInjetada ?? null,
      antConsumo: d.antConsumo ?? null,
      antInjetada: d.antInjetada ?? null,
      injetado: d.injetado ?? null,
      // Fatura por média: consumo e injetado acima são o REAL (do medidor); aqui o que a fatura cobrou.
      media: Boolean(d.media),
      // As leituras que a fatura mostrou (a concessionária estima o mostrador): o consumo/injetado da fatura saem da diferença
      // para as da fatura do mês anterior — que, num mês normal, são as próprias leituras do medidor.
      leituraConsumoFatura: d.media ? d.leituraConsumoFatura ?? null : null,
      leituraInjetadaFatura: d.media ? d.leituraInjetadaFatura ?? null : null,
      consumoFatura: d.media ? d.consumoFatura ?? null : null,
      injetadoFatura: d.media ? d.injetadoFatura ?? null : null,
      producao: d.producao ?? null,
      // O saldo de créditos de kWh no fim do mês (o que sobrou de injetar mais do que consumir), digitado da fatura.
      saldo: d.saldo ?? null,
      te6: d.te6 ?? 0,
      tusd6: d.tusd6 ?? 0,
      bandeira6: d.bandeira6 ?? 0,
      ilum: d.ilum ?? 0,
      conta: d.conta ?? null,
      // O vencimento da fatura (AAAA-MM-DD): é a data da despesa que o app gera na conta que paga.
      vencimento: d.vencimento ?? null,
    };
  },

  // O envelope que "cobra" a economia (e quantos meses depois), a partir de que mês de economia, e a conta em
  // que a fatura vira despesa agendada. envelopeId nulo desliga o vínculo.
  'energia.configurada'(e, d) {
    // Desligar o envelope não desliga a despesa da fatura: a conta fica (auditoria M1).
    e.energiaConfig = d.envelopeId || d.contaId
      ? { envelopeId: d.envelopeId ?? null, desde: d.envelopeId ? d.desde : null, defasagem: d.defasagem ?? 2, contaId: d.contaId ?? null }
      : null;
  },

  'energia.removida'(e, d) {
    if (e.energia) delete e.energia[d.mes];
  },

  'envelope.alocacaoRemovida'(e, d) {
    const a = e.alocacoes?.[d.id];
    if (a) a.removida = true;
  },

  // ── regras e importação (design/13) ─────────────────────────────────────

  // Uma regra por texto limpo: o id é o próprio texto, então redefinir é
  // substituir, e os dois celulares chegam à mesma regra.
  'regra.definida'(e, d) {
    e.regras ??= {};
    e.regras[d.id] = {
      id: d.id,
      padrao: d.padrao,
      categoriaId: d.categoriaId ?? null,
      detalheId: d.detalheId ?? null,
      etiquetas: d.etiquetas ?? [],
      transferePara: d.transferePara ?? null,
    };
  },

  'regra.removida'(e, d) {
    delete e.regras?.[d.id];
  },

  // ── seleções do Explorar (design/14) ──────────────────────────────────────

  // Salvar de novo com o mesmo id atualiza: é assim que "salvar" edita.
  'selecao.salva'(e, d) {
    e.selecoes ??= {};
    e.selecoes[d.id] = {
      id: d.id,
      nome: d.nome,
      categorias: d.categorias ?? [],
      etiquetas: d.etiquetas ?? [],
      descricoes: d.descricoes ?? [],
      contas: d.contas ?? [],
      cruzar: Boolean(d.cruzar),
      // Como a seleção se mostra: período, mês ou ano, gasto ou renda, e o
      // agrupamento da lista (design/12 §0).
      vista: d.vista ?? null,
    };
  },

  'selecao.removida'(e, d) {
    delete e.selecoes?.[d.id];
  },

  'importacao.ignorada'(e, d) {
    e.importIgnorados ??= {};
    for (const f of d.fitids ?? []) e.importIgnorados[`${d.contaId}|${f}`] = true;
  },

  // ── categoria ───────────────────────────────────────────────────────────

  'categoria.criada'(e, d) {
    e.categorias[d.id] = {
      id: d.id,
      nome: d.nome,
      pai: paiValido(e, d.id, d.pai, d.natureza ?? 'despesa'), // nulo = principal (04-categorias §2)
      natureza: d.natureza ?? 'despesa',
      // Onde a categoria aparece (D26, design/10 §1). Categoria antiga, de
      // antes disto existir, vale para o dia a dia: em caixa e cartões.
      areas: d.areas ?? AREAS_PADRAO,
      // Só em despesa de folha: IR, previdência oficial. Fica fora de "gasto",
      // e a renda disponível desconta só ela (D25).
      obrigatoria: d.obrigatoria ?? false,
      arquivada: false,
      ordem: d.ordem ?? 0,
    };
  },

  'categoria.alterada'(e, d) {
    const c = e.categorias[d.id];
    if (!c) return;
    for (const campo of ['nome', 'ordem', 'areas', 'obrigatoria']) {
      if (d[campo] !== undefined) c[campo] = d[campo];
    }
    if (d.pai === null) c.pai = null;
    else if (d.pai !== undefined) {
      const pai = paiValido(e, d.id, d.pai, c.natureza);
      if (!pai) return;
      c.pai = pai;
      // Dois níveis só: as subcategorias dela vão junto, para a mesma principal.
      for (const o of Object.values(e.categorias)) if (o.pai === d.id) o.pai = pai;
    }
  },

  'categoria.arquivada'(e, d) {
    const c = e.categorias[d.id];
    if (!c) return;
    c.arquivada = d.arquivada !== false;
    delete c.arquivadaCom;
    // A principal leva as subcategorias, e ao voltar traz só as que foram com
    // ela; a subcategoria que volta traz a principal.
    for (const o of Object.values(e.categorias)) {
      if (o.pai !== c.id) continue;
      if (c.arquivada && !o.arquivada) { o.arquivada = true; o.arquivadaCom = c.id; }
      else if (!c.arquivada && o.arquivadaCom === c.id) { o.arquivada = false; delete o.arquivadaCom; }
    }
    if (!c.arquivada && e.categorias[c.pai]?.arquivada) e.categorias[c.pai].arquivada = false;
  },

  'categoria.removida'(e, d) {
    // Se ela era grupo de alguém, as filhas não podem ficar apontando pro
    // vazio: voltam a ser categorias soltas. Referência pendurada é o começo
    // de um relatório que some com dinheiro sem avisar.
    for (const c of Object.values(e.categorias)) {
      if (c.pai === d.id) c.pai = null;
    }
    delete e.categorias[d.id];
  },

  // ── etiqueta ────────────────────────────────────────────────────────────
  //
  // A etiqueta responde "de quem/do que é" e ATRAVESSA categorias: combustível
  // e seguro são categorias diferentes e os dois são do carro
  // (04-categorias §3). Por isso ela é lista própria, múltipla por lançamento,
  // e não um nível a mais na árvore.

  'etiqueta.criada'(e, d) {
    e.etiquetas[d.id] = { id: d.id, nome: d.nome, arquivada: false };
  },

  'etiqueta.alterada'(e, d) {
    const t = e.etiquetas[d.id];
    if (t && d.nome !== undefined) t.nome = d.nome;
  },

  'etiqueta.arquivada'(e, d) {
    const t = e.etiquetas[d.id];
    if (t) t.arquivada = d.arquivada !== false;
  },

  'etiqueta.removida'(e, d) {
    // Só chega aqui o que nunca foi usado (js/core/listas.js). Remoção é
    // evento, nunca ausência de dado (design/06 §5).
    delete e.etiquetas[d.id];
  },

  // ── detalhe ─────────────────────────────────────────────────────────────
  //
  // O detalhe é o que distingue um lançamento dos outros DA MESMA categoria:
  // em supermercado é o mercado, em manutenção é o serviço (04-categorias §3).
  // A frequência por categoria não se guarda — calcula-se dos lançamentos, e é
  // por isso que a sugestão da E3 está sempre certa sem ninguém manter nada.

  'detalhe.criado'(e, d) {
    e.detalhes[d.id] = { id: d.id, nome: d.nome, arquivado: false };
  },

  'detalhe.alterado'(e, d) {
    const x = e.detalhes[d.id];
    if (x && d.nome !== undefined) x.nome = d.nome;
  },

  'detalhe.arquivado'(e, d) {
    const x = e.detalhes[d.id];
    if (x) x.arquivado = d.arquivado !== false;
  },

  'detalhe.removido'(e, d) {
    delete e.detalhes[d.id];
  },

  // ── recorrência ─────────────────────────────────────────────────────────
  //
  // Entidade separada do lançamento que ela gera (exigência F4): a série
  // precisa existir sozinha pra projetar os meses à frente, inclusive os meses
  // em que ninguém lançou nada.

  'recorrencia.criada'(e, d) {
    e.recorrencias[d.id] = {
      id: d.id,
      nome: d.nome,
      tipo: d.tipo,                       // despesa · receita · transferencia
      contaId: d.contaId,
      contaDestinoId: d.contaDestinoId ?? null,
      categoriaId: d.categoriaId ?? null,
      detalheId: d.detalheId ?? null,
      // As etiquetas da série, para o primeiro mês projetado antes de haver
      // um lançamento dela (depois, vale o último lançado).
      etiquetas: d.etiquetas ?? [],
      // fixa = valor travado; estimada = média das últimas 3 cobranças (E2), e
      // o valor aparece sempre com ~, porque total com estimativa dentro leva ~.
      tipoValor: d.tipoValor ?? 'fixa',
      valor: d.valor ?? null,
      periodicidade: d.periodicidade ?? 'mensal',
      dia: d.dia ?? 1,
      inicio: d.inicio,
      fim: d.fim ?? null,                 // nulo = indeterminada
      esporadica: d.esporadica ?? false,
      envelopeId: d.envelopeId ?? null,
      // Débito automático: no dia vira lançamento sozinho, a partir de
      // `caiSozinhaDesde` (design/13 §1).
      caiSozinha: d.caiSozinha ?? false,
      caiSozinhaDesde: d.caiSozinhaDesde ?? null,
      arquivada: false,
    };
  },

  'recorrencia.alterada'(e, d, evento) {
    const r = e.recorrencias[d.id];
    if (!r) return;
    // Retomar uma série encerrada (o fim some, ou vai para depois de hoje): os
    // meses em que ela ficou parada não existiram — nem caem sozinhos de uma
    // vez, nem viram pendência. A pausa vai do fim antigo até o dia da retomada.
    if (d.fim !== undefined && r.fim && (d.fim === null || d.fim > r.fim)) {
      const retomada = d.retomadaEm ?? evento?.t?.slice(0, 10) ?? null;
      if (retomada && retomada > r.fim) r.pausas = [...(r.pausas ?? []), { de: r.fim, ate: retomada }];
    }
    for (const [campo, valor] of Object.entries(d)) {
      if (campo !== 'id' && campo !== 'retomadaEm' && valor !== undefined) r[campo] = valor;
    }
    // Corrigir o valor de uma série com reajustes corrige o valor vigente —
    // o último —, não reescreve a história dos anteriores.
    if (d.valor !== undefined && r.valores?.length) {
      r.valores = [...r.valores.slice(0, -1), { ...r.valores[r.valores.length - 1], valor: d.valor }];
    }
  },

  'recorrencia.reajustada'(e, d) {
    // Reajuste: um valor novo, a partir de uma data. Os meses antes dela
    // continuam com o valor que tinham — previsão e histórico (design/10 §7).
    const r = e.recorrencias[d.id];
    if (!r) return;
    const base = r.valores?.length ? r.valores : r.valor ? [{ desde: r.inicio ?? d.desde, valor: r.valor }] : [];
    r.valores = [...base.filter((v) => v.desde !== d.desde), { desde: d.desde, valor: d.valor }]
      .sort((a, b) => (a.desde < b.desde ? -1 : 1));
    r.valor = r.valores[r.valores.length - 1].valor;
  },

  'recorrencia.arquivada'(e, d) {
    const r = e.recorrencias[d.id];
    if (r) r.arquivada = d.arquivada !== false;
  },

  'recorrencia.removida'(e, d) {
    delete e.recorrencias[d.id];
  },

  'recorrencia.pulada'(e, d) {
    // "Não houve este mês": a ocorrência sai da projeção e da fila sem virar
    // lançamento. Nunca beco sem saída (03 §10).
    const r = e.recorrencias[d.id];
    if (!r) return;
    r.pulados = [...new Set([...(r.pulados ?? []), d.mes])];
  },

  // ── fusão ───────────────────────────────────────────────────────────────
  //
  // Fundir A em B remapeia as referências de A para B e remove A. Como o estado
  // é derivado, a fusão guarda o que moveu e pode ser desfeita (02 §3.15).

  'categoria.fundida'(e, d) { fundir(e, 'categorias', 'categoriaId', d); },
  'etiqueta.fundida'(e, d) { fundir(e, 'etiquetas', 'etiquetas', d); },
  'detalhe.fundido'(e, d) { fundir(e, 'detalhes', 'detalheId', d); },
  'pessoa.fundida'(e, d) { fundirPessoa(e, d); },

  // Trocar a categoria de vários de uma vez (D37): um evento só, com tudo o que
  // muda (js/core/troca-categoria.js monta), guardando o antes para desfazer.
  'categoria.trocada'(e, d, evento) {
    e.trocas ??= [];
    if (e.trocas.some((t) => t.id === d.id)) return;
    const copia = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);
    const troca = { id: d.id, quando: evento?.t ?? null, destinos: d.destinos ?? {}, lancamentos: [], recorrencias: [], regras: [], desfeita: false };
    for (const x of d.lancamentos ?? []) {
      const l = e.lancamentos[x.id];
      if (!l || !e.categorias[x.categoriaId]) continue;
      const depois = { categoriaId: x.categoriaId, divisao: copia(x.divisao) };
      troca.lancamentos.push({ id: x.id, antes: { categoriaId: l.categoriaId, divisao: copia(l.divisao) }, depois });
      l.categoriaId = depois.categoriaId;
      l.divisao = copia(depois.divisao);
    }
    for (const x of d.recorrencias ?? []) {
      const r = e.recorrencias[x.id];
      if (!r || !e.categorias[x.categoriaId]) continue;
      troca.recorrencias.push({ id: x.id, antes: r.categoriaId ?? null, depois: x.categoriaId });
      r.categoriaId = x.categoriaId;
    }
    e.regras ??= {};
    for (const x of d.regras ?? []) {
      if (!e.categorias[x.categoriaId]) continue;
      troca.regras.push({ id: x.id, antes: copia(e.regras[x.id]), depois: x.categoriaId });
      redutores['regra.definida'](e, x);
    }
    // Só as últimas: é um desfazer, não um histórico.
    e.trocas = [...e.trocas, troca].slice(-20);
  },

  'troca.desfeita'(e, d) {
    const t = (e.trocas ?? []).find((x) => x.id === d.id);
    if (!t || t.desfeita) return;
    // A de antes pode ter sido fundida em outra no meio do caminho: vale a que ficou.
    const viva = (id) => {
      let atual = id;
      for (let i = 0; i < 20 && atual && !e.categorias[atual]; i += 1) {
        atual = Object.values(e.fusoes).find((f) => f.especie === 'categorias' && !f.desfeita && f.item.id === atual)?.para ?? null;
      }
      return atual;
    };
    const iguais = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    for (const x of t.lancamentos) {
      const l = e.lancamentos[x.id];
      // O que foi mexido depois da troca é decisão nova, e vale.
      if (!l || l.categoriaId !== x.depois.categoriaId || !iguais(l.divisao, x.depois.divisao)) continue;
      if (x.antes.categoriaId && !viva(x.antes.categoriaId)) continue;
      if ((x.antes.divisao ?? []).some((p) => !e.categorias[p.categoriaId] || p.valor > l.valor)) continue;
      l.categoriaId = x.antes.categoriaId ? viva(x.antes.categoriaId) : null;
      l.divisao = x.antes.divisao ? JSON.parse(JSON.stringify(x.antes.divisao)) : null;
    }
    for (const x of t.recorrencias) {
      const r = e.recorrencias[x.id];
      if (r && r.categoriaId === x.depois) r.categoriaId = x.antes ? viva(x.antes) : null;
    }
    for (const x of t.regras) {
      const g = e.regras?.[x.id];
      if (!g || g.categoriaId !== x.depois) continue;
      if (x.antes) g.categoriaId = x.antes.categoriaId ? viva(x.antes.categoriaId) : null;
      else delete e.regras[x.id];
    }
    t.desfeita = true;
  },

  'fusao.desfeita'(e, d) {
    const f = e.fusoes[d.id];
    if (!f || f.desfeita) return;
    e[f.especie][f.item.id] = f.item;
    if (f.especie === 'categorias') {
      f.item.pai = paiValido(e, f.item.id, f.item.pai, f.item.natureza);
      // As subcategorias voltam para onde estavam, se ninguém as moveu depois.
      for (const x of f.filhas ?? []) {
        const c = e.categorias[x.id];
        if (c && (c.pai ?? null) === x.depois) c.pai = x.antes;
      }
    }
    for (const id of f.lancamentos) {
      const l = e.lancamentos[id];
      if (!l) continue;
      if (f.campo === 'etiquetas') {
        // Quem só tinha a de origem volta a tê-la no lugar da de destino; quem
        // já tinha as duas só recupera a de origem. O que foi mexido depois da
        // fusão é decisão nova, e vale.
        if (f.substituiu.includes(id)) {
          if (l.etiquetas.includes(f.para)) {
            l.etiquetas = l.etiquetas.map((t) => (t === f.para ? f.item.id : t));
          }
        } else if (!l.etiquetas.includes(f.item.id)) {
          l.etiquetas = [...l.etiquetas, f.item.id];
        }
      } else if (l[f.campo] === f.para) {
        l[f.campo] = f.item.id;
      }
    }
    for (const id of f.recorrencias ?? []) {
      const r = e.recorrencias[id];
      if (r && r[f.campo] === f.para) r[f.campo] = f.item.id;
    }
    // Regras, seleções e etiquetas das séries voltam a apontar para a de antes.
    const volta = (lista) => (lista ?? []).map((x) => (x === f.para ? f.item.id : x));
    for (const id of f.regras ?? []) {
      const g = e.regras?.[id];
      if (!g) continue;
      if (f.campo === 'etiquetas') g.etiquetas = volta(g.etiquetas);
      else if (g[f.campo] === f.para) g[f.campo] = f.item.id;
    }
    const lista = { categoriaId: 'categorias', etiquetas: 'etiquetas', detalheId: 'descricoes' }[f.campo];
    for (const id of f.selecoes ?? []) {
      const s = e.selecoes?.[id];
      if (s && lista) s[lista] = volta(s[lista]);
    }
    for (const id of f.etiquetasDeSeries ?? []) {
      const r = e.recorrencias[id];
      if (r) r.etiquetas = volta(r.etiquetas);
    }
    // Compras divididas voltam à divisão de antes, se ninguém mexeu nelas depois.
    for (const x of f.divisoes ?? []) {
      const l = e.lancamentos[x.id];
      const hoje = x.depois.length > 1 ? x.depois : null;
      if (l && JSON.stringify(l.divisao ?? null) === JSON.stringify(hoje)) l.divisao = x.antes;
    }
    // Pessoa: as contas voltam ao titular de antes, e as compras que a fusão
    // limpou (comprou no cartão dela mesma) voltam a levar a marca.
    for (const id of f.contas ?? []) {
      if (e.contas[id]?.titular === f.para) e.contas[id].titular = f.item.id;
    }
    for (const id of f.anulados ?? []) {
      if (e.lancamentos[id] && !e.lancamentos[id].compradoPor) e.lancamentos[id].compradoPor = f.item.id;
    }
    f.desfeita = true;
  },

  // ── lançamento ──────────────────────────────────────────────────────────

  'lancamento.registrado'(e, d, evento) {
    // O que cai sozinho tem id fixo por série e mês, e os dois aparelhos podem
    // gravá-lo. Vale o primeiro na ordem canônica: o segundo não desfaz a
    // correção feita depois nem ressuscita o que foi apagado. E não nasce para
    // série apagada, encerrada antes do mês, mês "não houve" ou série parada.
    if (String(d.id).startsWith('auto-rec:')) {
      if (e.lancamentos[d.id]) return;
      const r = e.recorrencias[d.recorrenciaId];
      const dia = d.dataCompetencia ?? '';
      if (!r) return;
      if (r.fim && dia > r.fim) return;
      if ((r.pulados ?? []).includes(dia.slice(0, 7))) return;
      if ((r.pausas ?? []).some((p) => dia > p.de && dia < p.ate)) return;
    }
    e.lancamentos[d.id] = {
      id: d.id,
      // A ordem do registro, para o que acontece no mesmo dia (design/11 §4).
      lc: evento?.lc ?? 0,
      tipo: d.tipo,                       // despesa · receita · transferencia · ...
      valor: d.valor,                     // centavos, positivo (02 §1)
      // As três datas, sempre presentes. Nos lançamentos comuns são iguais; no
      // cartão divergem, e é essa divergência que faz a visão dupla da D4
      // existir sem nenhum caso especial.
      dataCompetencia: d.dataCompetencia,
      dataCaixa: d.dataCaixa ?? d.dataCompetencia,
      dataVencimento: d.dataVencimento ?? d.dataCaixa ?? d.dataCompetencia,
      contaId: d.contaId,
      contaDestinoId: d.contaDestinoId ?? null,
      categoriaId: d.categoriaId ?? null, // nulo em transferência (02 §3.6)
      // Compra de mais de uma categoria: [{ categoriaId, valor }], somando o valor;
      // a primeira é a de `categoriaId`. Só os relatórios leem (null = uma só).
      divisao: d.divisao ?? null,
      detalheId: d.detalheId ?? null,
      etiquetas: d.etiquetas ?? [],
      observacao: d.observacao ?? '',
      // Confirmado = o dinheiro se moveu. Não é escolhido: vem da origem e da
      // data (D2). O ESTADO (realizado/previsto/vencido) é calculado disto.
      confirmado: d.confirmado !== false,
      // Pendente: existe, mas o dinheiro ainda não se moveu (o banco não debitou). No
      // cartão, fica fora do total da fatura. `baixaDe`: de onde a baixa veio, para desfazê-la.
      pendente: d.pendente ?? false,
      baixaDe: d.baixaDe ?? null,
      origemValor: d.origemValor ?? 'digitado',
      valorEstimadoOriginal: d.valorEstimadoOriginal ?? null,
      recorrenciaId: d.recorrenciaId ?? null,
      parcela: d.parcela ?? null,
      // A parcela de um contrato de dívida que este lançamento substitui —
      // a automática corrigida pela linha (design/10 §4.4).
      parcelaDe: d.parcelaDe ?? null,
      // Aplicação, resgate e provento: o ativo de que se trata (design/10 §3.6).
      ativoId: d.ativoId ?? null,
      // Compra e venda de um ativo por cotas: quantidade, preço de uma unidade
      // (centavos) e taxas. O valor é o que mexeu na conta.
      quantidade: d.quantidade ?? null,
      preco: d.preco ?? null,
      taxas: d.taxas ?? null,
      // No cartão: quantas faturas a compra anda para frente (+) ou para trás
      // (−) da que a data dela daria — o banco às vezes processa na vizinha.
      faturaDesloca: d.faturaDesloca ?? 0,
      estornoDe: d.estornoDe ?? null,
      custeadoPor: d.custeadoPor ?? null,
      // O gasto pago com o envelope da Energia: volta a ser cobrado (true) ou foi do sistema elétrico (false).
      reporEnvelope: d.reporEnvelope ?? null,
      // A despesa da fatura que a Energia gerou: o mês de referência.
      energiaMes: d.energiaMes ?? null,
      envelopeId: d.envelopeId ?? null,
      // De quem é o dinheiro que este movimento leva de um lugar a outro:
      // [{ envelopeId, valor }]. O resto é sem dono (design/11 §4).
      donos: d.donos ?? [],
      // Caiu sozinho: a conta fixa em débito automático (design/13 §1).
      caiuSozinha: d.caiuSozinha ?? false,
      // Importado do banco (design/13 §3): o número que o banco dá à linha
      // (reimportar não duplica) e o texto dele (é dele que a regra aprende).
      fitid: d.fitid ?? null,
      // A transferência importada dos dois lados: o número do outro extrato, e de que conta veio o primeiro (auditoria K1).
      fitid2: d.fitid2 ?? null,
      fitidConta: d.fitidConta ?? null,
      textoBanco: d.textoBanco ?? null,
      extraordinario: d.extraordinario ?? Boolean(d.custeadoPor),
      lancadoPor: d.lancadoPor ?? null,
      // Quem comprou, numa compra no cartão de outra pessoa; e, na transferência,
      // se é repasse dessas compras (design/16).
      compradoPor: d.compradoPor ?? null,
      repasse: d.repasse ?? false,
      // Só no estorno: quando o dinheiro voltou (02 §3.6). No cartão, é isso
      // que põe a devolução na fatura em formação, e não na da compra.
      devolvidoEm: d.devolvidoEm ?? null,
      cicloFatura: null,
      removido: false,
    };
    // No cartão, o evento traz a data da compra e o ciclo diz o resto (D4).
    // É aqui, e não na captura, para que as compras lançadas antes de o ciclo
    // existir no app caiam na fatura certa sem evento novo (02 §3.8).
    datarNoCartao(e.lancamentos[d.id], e.contas[d.contaId]);
  },

  'lancamento.alterado'(e, d, evento) {
    const l = e.lancamentos[d.id];
    if (!l) return;
    // Mudou o dia: na fila do dia vale o momento da correção, não o do registro
    // original (senão passaria na frente de um aporte feito depois — auditoria I8).
    if ((d.dataCaixa !== undefined && d.dataCaixa !== l.dataCaixa) || (d.dataCompetencia !== undefined && d.dataCompetencia !== l.dataCompetencia)) {
      l.lc = evento?.lc ?? l.lc;
    }
    for (const [campo, valor] of Object.entries(d)) {
      // No cartão, caixa e vencimento são do ciclo, nunca do dedo.
      if (l.cicloFatura && (campo === 'dataCaixa' || campo === 'dataVencimento')) continue;
      if (campo !== 'id' && valor !== undefined) l[campo] = valor;
    }
    if (d.contaId !== undefined || d.dataCompetencia !== undefined || d.devolvidoEm !== undefined || d.faturaDesloca !== undefined) {
      // Estorno fora do cartão: o caixa é quando o dinheiro voltou.
      if (d.devolvidoEm !== undefined && !l.cicloFatura) l.dataCaixa = d.devolvidoEm;
      datarNoCartao(l, e.contas[l.contaId]);
    }
  },

  'lancamento.removido'(e, d) {
    // Remoção é EVENTO, e o lançamento fica marcado em vez de sumir: é o que
    // impede o aparelho do outro de ressuscitá-lo na sincronização (06 §5).
    const l = e.lancamentos[d.id];
    if (l) l.removido = true;
  },

  'conta.removida'(e, d) {
    // Só chega aqui o que nunca foi usado — a regra está na camada de aplicação
    // (design/02-modelo-de-dados.md §3.15). Remoção é EVENTO, nunca ausência de
    // dado, senão a sincronização ressuscita o que foi apagado (design/06 §5).
    delete e.contas[d.id];
  },
};

/**
 * A principal em que uma categoria pode ficar, ou null: tem de existir, ser da
 * mesma natureza e ser principal (dois aparelhos podem mover ao mesmo tempo;
 * quem apontar para uma subcategoria fica com a principal dela).
 */
function paiValido(e, id, pai, natureza) {
  let p = pai ? e.categorias[pai] : null;
  if (p?.pai) p = e.categorias[p.pai];
  return p && p.id !== id && (p.natureza ?? 'despesa') === (natureza ?? 'despesa') ? p.id : null;
}

/** Aplica um evento ao rascunho. Devolve true se o tipo era conhecido. */
export function aplicar(rascunho, evento) {
  const redutor = redutores[evento.tipo];
  if (!redutor) {
    rascunho.desconhecidos[evento.tipo] =
      (rascunho.desconhecidos[evento.tipo] || 0) + 1;
    return false;
  }
  redutor(rascunho, evento.dados ?? {}, evento);
  return true;
}

/**
 * Fundir uma pessoa em outra: o titular das contas e o `compradoPor` das
 * compras passam para quem fica. Compra marcada como de quem agora é o titular
 * do próprio cartão deixa de levar a marca (ninguém repassa a si mesmo).
 */
function fundirPessoa(e, d) {
  const item = e.pessoas[d.de];
  if (!item || !e.pessoas[d.para] || d.de === d.para) return;
  const contas = [];
  for (const c of Object.values(e.contas)) {
    if (c.titular === d.de) { c.titular = d.para; contas.push(c.id); }
  }
  const movidos = [];
  const anulados = [];
  for (const l of Object.values(e.lancamentos)) {
    if (l.compradoPor !== d.de) continue;
    if (e.contas[l.contaId]?.titular === d.para) { l.compradoPor = null; anulados.push(l.id); }
    else { l.compradoPor = d.para; movidos.push(l.id); }
  }
  delete e.pessoas[d.de];
  e.fusoes[d.id] = {
    id: d.id, especie: 'pessoas', campo: 'compradoPor', item, para: d.para,
    lancamentos: movidos, substituiu: [], recorrencias: [], contas, anulados, desfeita: false,
  };
}

/**
 * Fundir `d.de` em `d.para` dentro de uma lista. Guarda em `e.fusoes` o item
 * removido e quem foi movido, para o desfazer.
 */
function fundir(e, especie, campo, d) {
  const item = e[especie][d.de];
  if (!item || !e[especie][d.para] || d.de === d.para) return;

  const movidos = [];
  const substituiu = [];
  // Compra dividida em categorias: a parte da de origem passa à de destino (somando, se já havia).
  const divisoes = [];
  for (const l of Object.values(e.lancamentos)) {
    if (campo === 'categoriaId' && l.divisao?.some((p) => p.categoriaId === d.de)) {
      const depois = [];
      for (const p of l.divisao) {
        const id = p.categoriaId === d.de ? d.para : p.categoriaId;
        const ja = depois.find((x) => x.categoriaId === id);
        if (ja) ja.valor += p.valor; else depois.push({ categoriaId: id, valor: p.valor });
      }
      divisoes.push({ id: l.id, antes: l.divisao, depois });
      l.divisao = depois.length > 1 ? depois : null;
    }
    if (campo === 'etiquetas') {
      if (!l.etiquetas.includes(d.de)) continue;
      // Se o lançamento já tinha as duas, a de origem só sai: não há o que
      // trocar, e no desfazer ela volta sem tirar a de destino.
      if (!l.etiquetas.includes(d.para)) substituiu.push(l.id);
      l.etiquetas = [...new Set(l.etiquetas.map((t) => (t === d.de ? d.para : t)))];
      movidos.push(l.id);
    } else if (l[campo] === d.de) {
      l[campo] = d.para;
      movidos.push(l.id);
    }
  }
  const recorrencias = [];
  if (campo !== 'etiquetas') {
    for (const r of Object.values(e.recorrencias)) {
      if (r[campo] === d.de) {
        r[campo] = d.para;
        recorrencias.push(r.id);
      }
    }
  }
  // Regras, seleções salvas e etiquetas das séries seguem junto: senão a regra
  // gravaria numa categoria que não existe mais e a seleção perderia o filtro.
  const troca = (lista) => [...new Set(lista.map((x) => (x === d.de ? d.para : x)))];
  const regras = [];
  for (const g of Object.values(e.regras ?? {})) {
    if (campo === 'etiquetas' ? (g.etiquetas ?? []).includes(d.de) : g[campo] === d.de) {
      if (campo === 'etiquetas') g.etiquetas = troca(g.etiquetas);
      else g[campo] = d.para;
      regras.push(g.id);
    }
  }
  const lista = { categoriaId: 'categorias', etiquetas: 'etiquetas', detalheId: 'descricoes' }[campo];
  const selecoes = [];
  for (const s of Object.values(e.selecoes ?? {})) {
    if (lista && (s[lista] ?? []).includes(d.de)) {
      s[lista] = troca(s[lista]);
      selecoes.push(s.id);
    }
  }
  const etiquetasDeSeries = [];
  if (campo === 'etiquetas') {
    for (const r of Object.values(e.recorrencias)) {
      if ((r.etiquetas ?? []).includes(d.de)) {
        r.etiquetas = troca(r.etiquetas);
        etiquetasDeSeries.push(r.id);
      }
    }
  }
  delete e[especie][d.de];
  // As subcategorias da que sai passam para a família da que fica. Fundida
  // numa subcategoria dela mesma, esta assume o lugar de principal.
  const filhas = [];
  if (especie === 'categorias') {
    const destino = e.categorias[d.para];
    const nova = destino.pai && destino.pai !== d.de ? destino.pai : d.para;
    for (const c of Object.values(e.categorias)) {
      if (c.pai !== d.de) continue;
      const depois = c.id === nova ? null : nova;
      filhas.push({ id: c.id, antes: d.de, depois });
      c.pai = depois;
    }
  }
  e.fusoes[d.id] = {
    id: d.id, especie, campo, item, filhas, para: d.para,
    lancamentos: movidos, substituiu, recorrencias, regras, selecoes, etiquetasDeSeries, divisoes, desfeita: false,
  };
}
