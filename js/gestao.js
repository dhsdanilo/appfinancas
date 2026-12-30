// A gestão: onde a estrutura do app se constrói — o que era a "bancada".
// design/04-categorias.md §7 · design/03-alimentacao.md §10
//
// Desde 03/10/2026 ela não é uma tela: cada coisa nasce na tela dela. As contas
// de cada área ficam na página da área ("Suas contas", "Seus cartões", "Seus
// empréstimos"…), com o seu botão de criar; categorias, etiquetas e detalhes
// ficam em Configurações. Este módulo serve às duas, conforme o que a página
// tem.
//
// Três regras que vêm do design e governam tudo aqui:
//   1. Nenhuma lista vem de fábrica. O que vem pronto é o mecanismo.
//   2. O uso de cada item fica à vista — sem o número, arquivar vira palpite,
//      e no palpite ninguém arquiva nada e a lista só cresce.
//   3. Nunca um "não pode" seco: toda recusa vem com o caminho que resolve.
//
// Três listas, três abas. Pessoa não tem tela: o dono é um campo de texto da
// conta, e o app cria a pessoa por trás, a partir desse nome — é o que mantém a
// lente Pessoa (D3) e a divisão (R12) possíveis depois sem pedir cadastro
// nenhum agora. O aparelho também se registra sozinho: quem precisa vê-lo é a
// página de verificação.

import * as estado from './core/estado.js';
import { novoId } from './core/id.js';
import { deTexto } from './core/dinheiro.js';
import { hoje, saldoReal, visiveis } from './core/lancamentos.js';
import { emArvore, filhasDe, gemeaDe, destinosDeMudanca, usosPorFamilia } from './core/categorias.js';
import { usos, podeRemover, podeArquivarConta, acharPorNome, chaveDoNome } from './core/listas.js';
import { dinheiroHTML } from './app/dinheiro-html.js';
import { NOVA_CONTA, CICLO, CONTRATO, EDITAR_CONTA } from './app/marcacao-gestao.js';
import { AREAS, areaDaConta, AREAS_COM_CATEGORIA, opcoesDeConta } from './app/areas.js';
import { salvarContrato, fotografar, excluirDivida } from './app/contrato.js';
import { situacao, saldoDevedor } from './core/divida.js';
import { calendarioDePagamento, taxaImplicita } from './core/contrato.js';
import { somarMeses, inicioDoMes } from './core/datas.js';
import { porOrdemDaConta } from './core/ordem.js';
import { escolhasDeIcone } from './core/icones-conta.js';
import { pessoaDoAparelho, definirPessoaDoAparelho, curarPessoaDoAparelho } from './core/repasse.js';
import { envelopesAtivos } from './core/envelopes.js';

const $ = (id) => document.getElementById(id);

// ── a área da tela, quando é uma tela de área ─────────────────────────────

const AREA_DA_PAGINA = {
  contas: 'caixa', cartoes: 'cartoes', renda: 'folha', investimentos: 'investimentos', dividas: 'dividas',
};
// A área da tela em que se está, quando é uma tela de área. Muda com a rota,
// sem recarregar (js/app/rotas.js).
let AREA_GESTAO = null;

const TEXTOS = {
  caixa: { novo: 'Nova conta', lista: 'Suas contas', criar: 'Criar conta', titulo: 'nova conta', exemplo: 'Conta do dia a dia' },
  cartoes: { novo: 'Novo cartão', lista: 'Seus cartões', criar: 'Criar cartão', titulo: 'novo cartão', exemplo: 'Cartão do banco' },
  folha: { novo: 'Nova fonte de renda', lista: 'Suas fontes de renda', criar: 'Criar', titulo: 'nova fonte de renda', exemplo: 'Salário, contrato PJ, atendimentos' },
  investimentos: { novo: 'Novo investimento', lista: 'Seus investimentos', criar: 'Criar', titulo: 'novo investimento', exemplo: 'Corretora, poupança' },
  dividas: { novo: 'Novo empréstimo', lista: 'Seus empréstimos', criar: 'Criar empréstimo', titulo: 'novo empréstimo', exemplo: 'Consignado do banco' },
};

// As janelas de criar, de ciclo e de contrato existem uma vez; cada área
// ajusta a de criar para o que ela cria.
document.body.insertAdjacentHTML('beforeend', NOVA_CONTA + CICLO + CONTRATO + EDITAR_CONTA);
$('f-conta').insertAdjacentHTML('beforeend', '<p class="aviso erro" id="aviso-nova-conta" hidden></p>');
const TODOS_OS_TIPOS = [...$('f-conta').elements.tipo.options].map((o) => ({ valor: o.value, texto: o.text }));

/** Monta "Suas contas" e o botão de criar da área — ou tira, fora de uma área. */
function montarArea(area) {
  AREA_GESTAO = area;
  confirmando = null;
  fundindo = null;
  // A lista "Suas contas" de baixo saiu de todas as áreas (pedido dele,
  // 03/10/2026): cada conta se edita pelo "editar" do canto de cima, e cada
  // contrato de dívida pelo "corrigir" dele. Fica só o botão de criar.
  $('gestao').hidden = true;
  if (!area) return;

  const t = TEXTOS[area];
  $('gestao').dataset.area = area;
  $('titulo-gestao').textContent = t.lista;
  $('aviso-gestao').hidden = true;

  // O formulário só oferece os tipos desta área; com um tipo só, nem pergunta.
  const tipos = AREAS.find((a) => a.id === area).tipos;
  const select = $('f-conta').elements.tipo;
  select.innerHTML = TODOS_OS_TIPOS.filter((o) => tipos.includes(o.valor))
    .map((o) => `<option value="${o.valor}">${escapar(o.texto)}</option>`)
    .join('');
  select.closest('.campo').hidden = tipos.length < 2;
  $('titulo-nova-conta').textContent = t.titulo;
  $('f-conta').elements.nome.placeholder = t.exemplo;
  // A fonte de renda não guarda saldo: é passagem, e zera a cada holerite (D25).
  for (const nome of ['saldo', 'data']) $('f-conta').elements[nome].closest('.campo').hidden = area === 'folha';
  // A dívida entra no app hoje: não há "conferido em" para perguntar.
  $('f-conta').elements.data.closest('.campo').hidden = area === 'folha' || area === 'dividas';
  $('b-criar-conta').textContent = t.criar;

  // O botão de criar é o "+" no fim das abas (js/dinheiro.js); aqui só o clique.
  if (app) pintar();
}

const SINGULAR = { contas: 'conta', categorias: 'categoria', etiquetas: 'etiqueta', detalhes: 'detalhe', pessoas: 'pessoa' };

/** O nome do evento: "detalhe" é masculino, as outras listas são femininas. */
const evento = (especie, acao) =>
  `${SINGULAR[especie]}.${especie === 'detalhes' ? acao.replace(/a$/, 'o') : acao}`;

const NOME_DO_TIPO = {
  corrente: 'conta corrente',
  cartao: 'cartão',
  especie: 'espécie',
  investimento: 'investimento',
  divida: 'dívida',
  folha: 'folha',
};

let app = null;
let contagem = null;
let confirmando = null; // "especie:id" esperando o segundo toque do apagar
let movendo = null; // id da categoria escolhendo para onde ir
let criandoSub = null; // id da principal que está ganhando subcategoria
let familias = new Map(); // principal → lançamentos dela com as subcategorias
let fundindo = null; // "especie:id" escolhendo em qual outro fundir

// ── abas ──────────────────────────────────────────────────────────────────

function mostrarAba(nome) {
  if (!$('abas-config')) return;
  for (const aba of $('abas-config').querySelectorAll('[data-aba]')) {
    const atual = aba.dataset.aba === nome;
    aba.setAttribute('aria-selected', String(atual));
    aba.tabIndex = atual ? 0 : -1;
  }
  for (const painel of document.querySelectorAll('[data-painel]')) {
    painel.hidden = painel.dataset.painel !== nome;
  }
  // A aba entra no endereço, para voltar a ela (app.html#/configuracoes/etiquetas).
  const rota = `#/configuracoes/${nome}`;
  if (location.hash.startsWith('#/configuracoes') && location.hash !== rota) history.replaceState(null, '', rota);
}

for (const aba of $('abas-config')?.querySelectorAll('[data-aba]') ?? []) {
  aba.addEventListener('click', () => mostrarAba(aba.dataset.aba));
}

// Seta anda entre abas, que é o que o teclado espera de uma tablist.
$('abas-config')?.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const abas = [...$('abas-config').querySelectorAll('[data-aba]')];
  const atual = abas.findIndex((a) => a.getAttribute('aria-selected') === 'true');
  const proxima = abas[(atual + (e.key === 'ArrowRight' ? 1 : abas.length - 1)) % abas.length];
  mostrarAba(proxima.dataset.aba);
  proxima.focus();
});

// ── pintura ───────────────────────────────────────────────────────────────

async function recarregar() {
  app = await estado.calcular();
  contagem = usos(app);
  pintar();
}

function pintar() {
  pintarPagadoras();
  if ($('lista-contas')) pintarContas();
  if ($('lista-categorias')) pintarCategorias();
  if ($('lista-etiquetas')) pintarEtiquetas();
  if ($('lista-detalhes')) pintarDetalhes();
  if ($('lista-pessoas')) pintarPessoas();
  if ($('donos')) pintarDonos();
  pintarContadores();
}

function pintarContadores() {
  const quantos = {
    contas: Object.values(app.contas).filter((c) => !c.arquivada).length,
    categorias: Object.values(app.categorias).filter((c) => !c.arquivada).length,
    etiquetas: Object.values(app.etiquetas).filter((t) => !t.arquivada).length,
    detalhes: Object.values(app.detalhes ?? {}).filter((d) => !d.arquivado).length,
    pessoas: Object.keys(app.pessoas ?? {}).length,
  };
  for (const [especie, n] of Object.entries(quantos)) {
    const contador = document.querySelector(`[data-contador="${especie}"]`);
    if (contador) contador.textContent = n || '';
  }
}

function pintarDonos() {
  $('donos').innerHTML = Object.values(app.pessoas)
    .map((p) => `<option value="${escapar(p.nome)}">`)
    .join('');
}

/**
 * Contas em blocos por natureza, com subtotal — é a "faixa" do design virando
 * pixel (09-identidade §7). Uma lista corrida de seis contas não responde
 * "quanto eu tenho em caixa"; três blocos com subtotal respondem sem contar
 * nada na cabeça.
 */
const BLOCOS_DE_CONTA = AREAS.map((a) => ({ ...a, titulo: a.titulo.toLowerCase() }));

/**
 * O número da conta na lista. Na dívida é o saldo devedor (da foto ou estimado
 * pelo contrato), negativo: é o que se deve.
 */
function valorDaConta(c) {
  if (c.tipo === 'divida') {
    const devedor = saldoDevedor(app, c.id);
    if (devedor != null) return -devedor;
  }
  return saldoReal(app, c.id);
}

function pintarContas() {
  // Na página de uma área, só as contas dela.
  const tiposDaArea = AREA_GESTAO ? AREAS.find((a) => a.id === AREA_GESTAO).tipos : null;
  const contas = Object.values(app.contas).filter((c) => !tiposDaArea || tiposDaArea.includes(c.tipo));
  if (!contas.length) {
    $('lista-contas').innerHTML = vazio(`Nenhuma ainda. Crie no botão "${TEXTOS[AREA_GESTAO]?.novo ?? 'Nova conta'}", lá em cima.`);
    return;
  }

  const desenhar = (c) => {
    const detalhes = [NOME_DO_TIPO[c.tipo] ?? c.tipo];
    if (c.titular && app.pessoas[c.titular]) detalhes.push(app.pessoas[c.titular].nome);
    if (c.tipo === 'cartao') {
      if (c.diaFechamento && c.diaVencimento) {
        detalhes.push(`fecha ${c.diaFechamento} · vence ${c.diaVencimento}`);
      } else {
        // Sem os dois dias o app não sabe a qual fatura a compra pertence, e
        // a compra volta a pesar no dia em que foi feita.
        detalhes.push('sem ciclo');
      }
      const pagadora = app.contas[c.pagaCom];
      if (pagadora) detalhes.push(`paga com ${pagadora.nome}`);
    }
    if (c.tipo === 'divida') {
      const s = situacao(app, c.id);
      if (s) detalhes.push(`${s.parcelasPagas} de ${s.parcelasTotal} parcelas`);
      else detalhes.push('sem contrato');
      const pagadora = app.contas[c.pagaCom];
      if (pagadora) detalhes.push(`paga com ${pagadora.nome}`);
    }
    // A corrente diz quais cartões ela paga: é o vínculo visto do outro lado.
    const pagos = Object.values(app.contas)
      .filter((o) => o.tipo === 'cartao' && o.pagaCom === c.id && !o.arquivada)
      .map((o) => o.nome);
    if (pagos.length) detalhes.push(`paga ${pagos.join(', ')}`);
    return linha({
      especie: 'contas',
      id: c.id,
      nome: c.nome,
      meta: escapar(detalhes.join(' · ')),
      // O saldo de hoje é o número de primeira classe; o inicial é nota de
      // rodapé — e é por isso que o conserto dele mora na ação da linha.
      valor: valorDaConta(c),
      uso: contarUso('contas', c.id),
      arquivada: c.arquivada,
      extras:
        (c.tipo === 'cartao' ? '<button type="button" class="elo" data-acao="ciclo">ciclo</button>' : '') +
        (c.tipo === 'divida'
          ? '<button type="button" class="elo" data-acao="contrato">contrato</button>'
          : '<button type="button" class="elo" data-acao="saldo-inicial">saldo inicial</button>'),
    });
  };

  const ativas = contas.filter((c) => !c.arquivada).sort(porNome);
  const arquivadas = contas.filter((c) => c.arquivada).sort(porNome);

  let html = cabecalhoDeColunas(['conta', 'tipo e dono', AREA_GESTAO === 'dividas' ? 'devedor' : 'saldo', 'uso']);

  for (const bloco of BLOCOS_DE_CONTA) {
    const doBloco = ativas.filter((c) => bloco.tipos.includes(c.tipo));
    if (!doBloco.length) continue;
    // Na página da área o divisor repetiria o título da seção.
    if (!AREA_GESTAO) html += divisor(bloco.titulo, doBloco.length, bloco.id);
    html += doBloco.map(desenhar).join('');
    // Subtotal só quando há o que somar: com uma conta só, ele repetiria a linha.
    if (doBloco.length > 1) {
      const soma = doBloco.reduce((t, c) => t + valorDaConta(c), 0);
      html += subtotal(bloco.titulo, soma);
    }
  }

  if (arquivadas.length) {
    html += divisor('arquivadas', arquivadas.length) + arquivadas.map(desenhar).join('');
  }

  $('lista-contas').innerHTML = html;
}

function pintarCategorias() {
  familias = usosPorFamilia(app, visiveis(app));
  const categorias = Object.values(app.categorias);
  if (!categorias.length) {
    $('lista-categorias').innerHTML = vazio(
      'Nenhuma ainda. Crie poucas, e crie as que faltarem quando a falta doer.'
    );
    return;
  }

  const desenhar = (c) => linha({
    especie: 'categorias',
    id: c.id,
    nome: c.nome,
    meta: chipsDeArea(c),
    // A principal conta a família inteira, cada lançamento uma vez.
    uso: textoDoUso(c.pai ? contagem.categorias.get(c.id) ?? 0 : familias.get(c.id) ?? 0),
    arquivada: c.arquivada,
    sub: Boolean(c.pai) && !c.arquivada,
    extras: c.arquivada ? '' :
      (c.pai ? '' : `<button type="button" class="elo" data-acao="sub" title="Criar uma subcategoria de ${escapar(c.nome)}">+ sub</button>`) +
      (c.pai || destinosDeMudanca(app, c.id).length ? '<button type="button" class="elo" data-acao="mover">mover</button>' : ''),
  });

  const bloco = (natureza, titulo) => {
    const lista = categorias.filter((c) => (c.natureza ?? 'despesa') === natureza);
    if (!lista.length) return '';
    return (
      divisor(titulo, lista.length) +
      lista.filter((c) => !c.arquivada && !c.pai).sort(porNome).map((c) =>
        desenhar(c) + filhasDe(app, c.id).map((s) => desenhar(s)).join('') + (criandoSub === c.id ? linhaDeNovaSub(c) : '')
      ).join('') +
      blocoDeArquivadas(emArvore(app, (c) => c.arquivada && (c.natureza ?? 'despesa') === natureza), desenhar)
    );
  };

  $('lista-categorias').innerHTML =
    cabecalhoDeColunas(['categoria', 'aparece em', '', 'uso']) +
    bloco('despesa', 'despesa') +
    bloco('receita', 'receita');
}

/** A linha com o campo da subcategoria nova; Enter cria e deixa pronta para a próxima. */
const linhaDeNovaSub = (c) => `<li class="item sub nova-sub" data-id="${escapar(c.id)}">
    <input type="text" class="em-edicao" data-nova-sub maxlength="60" autocomplete="off" placeholder="nova em ${escapar(c.nome)}" aria-label="Nova subcategoria de ${escapar(c.nome)}">
    <span class="acoes-item"><button type="button" data-acao="sub-criar">criar</button><button type="button" class="elo" data-acao="sub-nao">fechar</button></span>
  </li>`;

async function criarSub(id, campo) {
  const nome = campo.value.trim();
  if (!nome || campo.disabled) return campo.focus();
  const mae = app.categorias[id];
  const natureza = mae.natureza ?? 'despesa';
  const gemea = gemeaDe(app, nome, { natureza, pai: id });
  if (gemea) return avisar(gemea.arquivada ? `"${gemea.nome}" já existe em ${mae.nome}, arquivada. Desarquive.` : `Já existe "${gemea.nome}" em ${mae.nome}.`);
  campo.disabled = true;
  await estado.aplicarEvento('categoria.criada', {
    id: novoId('cat'), nome, pai: id, natureza, areas: mae.areas, obrigatoria: Boolean(mae.obrigatoria),
  });
  avisar('');
  await recarregar();
  document.querySelector('[data-nova-sub]')?.focus();
}

/** Muda de lugar: '' = vira principal; senão, entra na escolhida, com as subcategorias que tiver. */
async function moverCategoria(id, item) {
  const para = item.querySelector('.destino-mover').value || null;
  const c = app.categorias[id];
  // As que vão junto também não podem encontrar uma de mesmo nome lá.
  for (const x of [c, ...(para ? filhasDe(app, id, { arquivadas: true }) : [])]) {
    const gemea = gemeaDe(app, x.nome, { natureza: c.natureza ?? 'despesa', pai: para, exceto: x.id });
    if (gemea && gemea.id !== id) return avisar(`Já existe "${gemea.nome}" ${para ? `em ${app.categorias[para].nome}` : 'entre as principais'}. Para juntar as duas, use "fundir".`);
  }
  movendo = null;
  await estado.aplicarEvento('categoria.alterada', { id, pai: para });
  avisar(para ? `"${c.nome}" agora fica em "${app.categorias[para].nome}", com o histórico dela.` : `"${c.nome}" agora é uma categoria principal.`);
  await recarregar();
}

const TITULO_DA_AREA = { caixa: 'em caixa', cartoes: 'cartões', folha: 'folha' };

/**
 * Onde a categoria aparece, editável num toque (D26, design/10 §1). Despesa
 * que aparece na folha pode ser obrigatória: IR, previdência.
 */
function chipsDeArea(c) {
  const areas = c.areas ?? ['caixa', 'cartoes'];
  return (
    `<span class="chips-area">` +
    AREAS_COM_CATEGORIA.map(
      (a) =>
        `<button type="button" data-acao="area" data-alvo="${a}" data-area="${a}" aria-pressed="${areas.includes(a)}"><span class="ponto-area" aria-hidden="true"></span>${TITULO_DA_AREA[a]}</button>`
    ).join('') +
    ((c.natureza ?? 'despesa') === 'despesa' && areas.includes('folha')
      ? `<button type="button" class="obrigatoria" data-acao="obrigatoria" aria-pressed="${Boolean(c.obrigatoria)}" title="Fica fora de gasto, como IR e previdência">obrigatória</button>`
      : '') +
    `</span>`
  );
}

async function alternarArea(id, area) {
  const c = app.categorias[id];
  const atuais = c.areas ?? ['caixa', 'cartoes'];
  const novas = atuais.includes(area) ? atuais.filter((a) => a !== area) : [...atuais, area];
  if (!novas.length) {
    // A recusa diz o que resolve.
    return avisar(`${c.nome} precisa aparecer em algum lugar. Para tirá-la de uso, arquive.`);
  }
  const mudancas = { id, areas: AREAS_COM_CATEGORIA.filter((a) => novas.includes(a)) };
  // Saiu da folha, deixa de ser obrigatória: a marca só existe lá.
  if (!novas.includes('folha') && c.obrigatoria) mudancas.obrigatoria = false;
  await estado.aplicarEvento('categoria.alterada', mudancas);
  avisar('');
  await recarregar();
}

function pintarEtiquetas() {
  const etiquetas = Object.values(app.etiquetas);
  $('lista-etiquetas').innerHTML = etiquetas.length
    ? cabecalhoDeColunas(['etiqueta', 'uso']) +
      emBlocos(etiquetas, (t) =>
        linha({
          especie: 'etiquetas',
          id: t.id,
          nome: t.nome,
          uso: contarUso('etiquetas', t.id),
          arquivada: t.arquivada,
          simples: true,
        })
      )
    : vazio('Nenhuma ainda. Elas se aplicam corrigindo um lançamento no extrato.');
}

/**
 * Detalhes: o uso e as categorias onde aparecem — "Mercado X" em Supermercado
 * e em Padaria diz que talvez seja o mesmo lugar com dois nomes.
 */
function pintarDetalhes() {
  const detalhes = Object.values(app.detalhes ?? {}).map((d) => ({ ...d, arquivada: d.arquivado }));
  const onde = new Map();
  for (const l of Object.values(app.lancamentos)) {
    if (l.removido || !l.detalheId || !app.categorias[l.categoriaId]) continue;
    if (!onde.has(l.detalheId)) onde.set(l.detalheId, new Set());
    onde.get(l.detalheId).add(app.categorias[l.categoriaId].nome);
  }
  $('lista-detalhes').innerHTML = detalhes.length
    ? cabecalhoDeColunas(['descrição', 'categorias', '', 'uso']) +
      emBlocos(detalhes, (d) =>
        linha({
          especie: 'detalhes',
          id: d.id,
          nome: d.nome,
          meta: escapar([...(onde.get(d.id) ?? [])].join(' · ')),
          uso: contarUso('detalhes', d.id),
          arquivada: d.arquivado,
        })
      )
    : vazio('Nenhuma ainda. Elas nascem na captura, no campo "descrição".');
}

/**
 * Pessoas: de quem são as contas e quantas compras levam a marca dela. Não se
 * arquiva nem se apaga — duas pessoas iguais se juntam ("fundir"), e o
 * histórico vai todo para a que fica.
 */
function pintarPessoas() {
  const pessoas = Object.values(app.pessoas ?? {});
  curarPessoaDoAparelho(app);
  const doAparelho = pessoaDoAparelho();
  $('lista-pessoas').innerHTML = pessoas.length
    ? cabecalhoDeColunas(['pessoa', 'contas', '', 'uso']) +
      pessoas.sort(porNome).map((p) => {
        const contas = Object.values(app.contas).filter((c) => c.titular === p.id).map((c) => c.nome);
        const compras = contagem.pessoas.get(p.id) ?? 0;
        const partes = [];
        if (contas.length) partes.push(`${contas.length} conta${contas.length > 1 ? 's' : ''}`);
        const comprasMarcadas = compras - contas.length;
        if (comprasMarcadas > 0) partes.push(`${comprasMarcadas} compra${comprasMarcadas > 1 ? 's' : ''} marcada${comprasMarcadas > 1 ? 's' : ''}`);
        if (p.id === doAparelho) partes.push('este aparelho');
        return linha({
          especie: 'pessoas',
          id: p.id,
          nome: p.nome,
          meta: escapar(contas.join(' · ')),
          uso: partes.length ? escapar(partes.join(' · ')) : '<span class="sem-uso">sem uso</span>',
          sempreAtiva: true,
        });
      }).join('')
    : vazio('Nenhuma ainda. Elas nascem quando se dá um dono a uma conta.');
}

/**
 * Ativas primeiro, arquivadas num bloco próprio no fim. Arquivada misturada no
 * meio é ruído: ela não aparece mais nas telas de lançamento, e quem está
 * organizando a lista quer ver o que está em uso.
 */
function emBlocos(itens, desenhar) {
  const ordenado = [...itens].sort(porNome);
  const ativas = ordenado.filter((i) => !i.arquivada);
  const arquivadas = ordenado.filter((i) => i.arquivada);
  return ativas.map(desenhar).join('') + blocoDeArquivadas(arquivadas, desenhar);
}

const blocoDeArquivadas = (lista, desenhar) =>
  (lista.length ? divisor('arquivadas', lista.length) + lista.map(desenhar).join('') : '');

/** Uma linha da lista: nome editável, o uso à vista e as ações. */
function linha({ especie, id, nome, meta = '', valor = null, uso, arquivada = false, extras = '', simples = false, sempreAtiva = false, sub = false }) {
  const confirmar = confirmando === `${especie}:${id}`;
  const fundir = fundindo === `${especie}:${id}`;
  const destinos = especie === 'contas' ? [] : destinosDeFusao(especie, id);
  const mover = especie === 'categorias' && movendo === id;
  const acoes = mover
    ? `<span class="pergunta">mover para</span>
       <select class="em-edicao destino-mover" aria-label="Mover para onde">${app.categorias[id].pai ? '<option value="">principal</option>' : ''}${destinosDeMudanca(app, id)
         .map((d) => `<option value="${escapar(d.id)}">${escapar(d.nome)}</option>`)
         .join('')}</select>
       <button type="button" data-acao="mover-sim">mover</button>
       <button type="button" class="elo" data-acao="mover-nao">não</button>`
    : fundir
    ? `<span class="pergunta">fundir em</span>
       <select class="em-edicao destino-fusao" aria-label="Fundir em qual">${destinos
         .map((d) => `<option value="${escapar(d.id)}">${escapar(d.nome)}</option>`)
         .join('')}</select>
       <button type="button" class="perigo" data-acao="fundir-sim">fundir</button>
       <button type="button" class="elo" data-acao="fundir-nao">não</button>`
    : confirmar
    ? '<span class="pergunta">apagar mesmo?</span>' +
      '<button type="button" class="perigo" data-acao="apagar-sim">apagar</button>' +
      '<button type="button" class="elo" data-acao="apagar-nao">não</button>'
    : extras +
      (destinos.length ? '<button type="button" class="elo" data-acao="fundir">fundir</button>' : '') +
      (sempreAtiva ? '' : `<button type="button" class="elo" data-acao="${arquivada ? 'desarquivar' : 'arquivar'}">${arquivada ? 'desarquivar' : 'arquivar'}</button>` +
      '<button type="button" class="elo" data-acao="apagar">apagar</button>');

  // Categoria e etiqueta não têm detalhe nem valor: duas colunas vazias no meio
  // só deixariam um rastro de espaço entre o nome e o uso.
  const meio = simples
    ? ''
    : `<span class="meta">${meta}</span>
    <span class="valor ${valor < 0 ? 'negativo' : ''}">${valor === null ? '' : dinheiroHTML(valor)}</span>`;

  return `<li class="item ${arquivada ? 'arquivada' : ''} ${confirmar || fundir || mover ? 'confirmando' : ''} ${sub ? 'sub' : ''}" data-id="${escapar(id)}">
    <button type="button" class="nome" data-acao="renomear" title="renomear">${escapar(nome)}</button>
    ${meio}
    <span class="uso">${uso}</span>
    <span class="acoes-item">${acoes}</span>
  </li>`;
}

/**
 * Em quem se pode fundir: os outros da mesma lista — e, na categoria, da mesma
 * natureza, porque fundir receita em despesa trocaria o sinal do passado.
 */
function destinosDeFusao(especie, id) {
  const item = app[especie]?.[id];
  if (!item) return [];
  if (especie === 'categorias') return emArvore(app, (o) => o.id !== id && (o.natureza ?? 'despesa') === (item.natureza ?? 'despesa'));
  return Object.values(app[especie])
    .filter((o) => o.id !== id)
    .sort(porNome);
}

/**
 * Fundir move o histórico inteiro para o que fica, e se desfaz (02 §3.15).
 * É a cura do "Mercado" e "Supermercado" criados em aparelhos diferentes.
 */
async function fundirItem(especie, id, item) {
  const para = item.querySelector('.destino-fusao')?.value;
  if (!para) return;
  const nomeDe = app[especie][id].nome;
  const nomePara = app[especie][para].nome;
  const movidos = contagem[especie].get(id) ?? 0;
  const idFusao = novoId('fus');
  await estado.aplicarEvento(evento(especie, 'fundida'), { id: idFusao, de: id, para });
  // O aparelho era dela? Passa a ser da que ficou.
  if (especie === 'pessoas' && pessoaDoAparelho() === id) definirPessoaDoAparelho(para);
  fundindo = null;
  await recarregar();
  avisarComAcao(
    `"${nomeDe}" agora faz parte de "${nomePara}"${movidos ? (especie === 'pessoas' ? ' — as contas e as compras dela vieram junto' : ` — ${movidos} lançamento${movidos > 1 ? 's' : ''} foram junto`) : ''}.`,
    `<button type="button" class="elo" data-desfazer-fusao="${escapar(idFusao)}">desfazer</button>`
  );
}

function contarUso(especie, id) {
  return textoDoUso(contagem[especie].get(id) ?? 0);
}

function textoDoUso(n) {
  if (n === 0) return '<span class="sem-uso">sem uso</span>';
  return `${n} lançamento${n > 1 ? 's' : ''}`;
}

const porNome = (a, b) =>
  a.nome.toLocaleLowerCase('pt-BR') < b.nome.toLocaleLowerCase('pt-BR') ? -1 : 1;

const divisor = (texto, quantos, area = '') =>
  `<li class="divisor"${area ? ` data-area="${area}"` : ''}>${area ? '<span class="ponto-area" aria-hidden="true"></span>' : ''}${escapar(texto)}${quantos ? `<span class="quantos">${quantos}</span>` : ''}</li>`;

/** A última linha do bloco, separada por um fio — 09-identidade §7. */
const subtotal = (titulo, centavos) =>
  `<li class="item subtotal">
    <span class="nome">${escapar(titulo)}</span>
    <span class="meta"></span>
    <span class="valor ${centavos < 0 ? 'negativo' : ''}">${dinheiroHTML(centavos)}</span>
    <span class="uso"></span>
    <span class="acoes-item"></span>
  </li>`;

/** No PC a lista é tabular, e tabela sem cabeçalho faz adivinhar coluna. */
const cabecalhoDeColunas = (titulos) =>
  `<li class="item colunas">${titulos
    .map((t, i) => `<span class="${['nome', 'meta', 'valor', 'uso'][i]}">${escapar(t)}</span>`)
    .join('')}<span class="acoes-item"></span></li>`;
const vazio = (texto) => `<li class="vazio">${escapar(texto)}</li>`;

// ── ações sobre um item ───────────────────────────────────────────────────

function ligarLista(idDaLista, especie) {
  $(idDaLista).addEventListener('click', async (e) => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const item = botao.closest('[data-id]');
    if (!item) return;
    const id = item.dataset.id;

    switch (botao.dataset.acao) {
      case 'renomear': return renomear(especie, id, item);
      case 'arquivar': return arquivar(especie, id, true);
      case 'desarquivar': return arquivar(especie, id, false);
      case 'apagar': return pedirParaApagar(especie, id);
      case 'apagar-sim': return apagar(especie, id);
      case 'apagar-nao': confirmando = null; avisar(''); return pintar();
      case 'saldo-inicial': return corrigirSaldoInicial(id, item);
      case 'area': return alternarArea(id, botao.dataset.alvo);
      case 'obrigatoria':
        await estado.aplicarEvento('categoria.alterada', { id, obrigatoria: !app.categorias[id].obrigatoria });
        return recarregar();
      case 'sub':
        criandoSub = id; movendo = null; fundindo = null; confirmando = null;
        pintar();
        return document.querySelector('[data-nova-sub]')?.focus();
      case 'sub-criar': return criarSub(id, item.querySelector('[data-nova-sub]'));
      case 'sub-nao': criandoSub = null; avisar(''); return pintar();
      case 'mover': movendo = id; fundindo = null; confirmando = null; return pintar();
      case 'mover-nao': movendo = null; avisar(''); return pintar();
      case 'mover-sim': return moverCategoria(id, item);
      case 'fundir': fundindo = `${especie}:${id}`; movendo = null; confirmando = null; return pintar();
      case 'fundir-nao': fundindo = null; return pintar();
      case 'fundir-sim': return fundirItem(especie, id, item);
      case 'ciclo': return abrirCiclo(id);
      case 'contrato': return abrirContrato(id);
    }
  });
}

$('lista-categorias')?.addEventListener('keydown', (e) => {
  const campo = e.target.closest('[data-nova-sub]');
  if (!campo) return;
  if (e.key === 'Enter') { e.preventDefault(); criarSub(campo.closest('[data-id]').dataset.id, campo); }
  if (e.key === 'Escape') { criandoSub = null; avisar(''); pintar(); }
});

/** Renomear é livre e vale no passado inteiro: o lançamento aponta pro id. */
function renomear(especie, id, item) {
  const botao = item.querySelector('.nome');
  const antes = nomeDe(especie, id);
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.className = 'em-edicao';
  campo.value = antes;
  botao.replaceWith(campo);
  campo.focus();
  campo.select();

  let fechado = false;
  const terminar = async (salvar) => {
    if (fechado) return;
    fechado = true;
    const novo = campo.value.trim();
    if (!salvar || !novo || novo === antes) return pintar();
    if (especie === 'pessoas') {
      const igual = acharPorNome(app.pessoas, novo);
      if (igual && igual.id !== id) {
        avisar(`Já existe "${igual.nome}". Para juntar as duas, use "fundir".`);
        return pintar();
      }
    }
    // Renomear para o nome de outro item da mesma lista faz as duas se confundirem (auditoria N).
    const colecao = { categorias: app.categorias, etiquetas: app.etiquetas, detalhes: app.detalhes, contas: app.contas }[especie];
    const gemea = colecao ? Object.values(colecao).find((x) => x.id !== id && !x.arquivada && !x.arquivado && chaveDoNome(x.nome) === chaveDoNome(novo)
      && (especie !== 'categorias' || (x.natureza === colecao[id]?.natureza && (x.pai ?? null) === (colecao[id]?.pai ?? null)))) : null;
    if (gemea) {
      avisar(`Já existe "${gemea.nome}". Para juntar as duas, use "fundir".`);
      return pintar();
    }
    await estado.aplicarEvento(evento(especie, 'alterada'), { id, nome: novo });
    avisar('');
    await recarregar();
  };

  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); terminar(true); }
    if (e.key === 'Escape') { e.preventDefault(); terminar(false); }
  });
  campo.addEventListener('blur', () => terminar(true));
}

async function arquivar(especie, id, guardar) {
  if (especie === 'contas' && guardar) {
    const resposta = podeArquivarConta(app, id);
    if (!resposta.pode) {
      return avisar(
        `${nomeDe(especie, id)} ainda tem ${formatarSimples(resposta.saldo)}. Transfira ou ajuste o saldo antes de arquivar — conta guardada com dinheiro dentro faz o total do app mentir.`
      );
    }
  }
  await estado.aplicarEvento(evento(especie, 'arquivada'), {
    id,
    [especie === 'detalhes' ? 'arquivado' : 'arquivada']: guardar,
  });
  avisar('');
  await recarregar();
}

/** "a, b e c" — para dizer o que ainda usa o item. */
function listaDe(itens) {
  const lista = itens.length > 4 ? [...itens.slice(0, 4), `mais ${itens.length - 4}`] : itens;
  return lista.length > 1 ? `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}` : lista[0];
}

function pedirParaApagar(especie, id) {
  const resposta = podeRemover(app, especie, id);
  const nome = nomeDe(especie, id);

  if (!resposta.pode) {
    // A recusa nunca vem sozinha: ao lado dela está o botão que resolve.
    confirmando = null;
    pintar();
    if (resposta.motivo === 'em uso') return avisar(`${nome} ainda é usado por ${listaDe(resposta.dependentes)}. Tire de lá antes de apagar — ou arquive.`);
    return avisar(
      especie === 'contas'
        ? `${nome} tem ${resposta.usos} lançamento${resposta.usos > 1 ? 's' : ''}. Conta com passado não se apaga — arquive: ela sai das telas de lançamento e o extrato dela continua existindo.`
        : `${nome} tem ${resposta.usos} lançamento${resposta.usos > 1 ? 's' : ''}. Arquive em vez de apagar — sai das telas de lançamento e continua somando nos relatórios do passado — ou, se for repetido de outro, funda nele.`
    );
  }

  confirmando = `${especie}:${id}`;
  const conta = especie === 'contas' ? app.contas[id] : null;
  const filhas = especie === 'categorias' ? filhasDe(app, id, { arquivadas: true }).length : 0;
  avisar(
    filhas ? `Apagar ${nome} não apaga ${filhas === 1 ? 'a subcategoria dela: ela vira principal' : `as ${filhas} subcategorias dela: elas viram principais`}.`
    : conta && conta.saldoInicial
      ? `Apagar ${nome} leva junto o saldo inicial de ${formatarSimples(conta.saldoInicial)}. Ela nunca foi usada, então nada fica órfão.`
      : ''
  );
  pintar();
}

async function apagar(especie, id) {
  await estado.aplicarEvento(evento(especie, 'removida'), { id });
  confirmando = null;
  avisar('');
  await recarregar();
}

/**
 * O saldo inicial não se corrige pela porta do renomear: ele move todo saldo
 * calculado dali pra frente, então tem evento próprio (04-categorias §5).
 */
function corrigirSaldoInicial(id, item) {
  const conta = app.contas[id];
  // No cartão o marco zero é o que já estava na fatura aberta: digita-se o
  // valor da fatura, positivo, e ele entra como dívida (02 §3.2).
  const cartao = conta.tipo === 'cartao';
  const mostrado = cartao ? -(conta.saldoInicial ?? 0) : conta.saldoInicial ?? 0;
  const alvo = item.querySelector('.meta');
  alvo.innerHTML = `<input type="text" class="em-edicao" inputmode="decimal"
      value="${formatarSimples(mostrado).replace('R$ ', '')}"
      aria-label="${cartao ? 'Já na fatura aberta quando o cartão entrou no app' : 'Saldo inicial da conta'}">`;
  const campo = alvo.querySelector('input');
  campo.focus();
  campo.select();

  let fechado = false;
  const terminar = async (salvar) => {
    if (fechado) return;
    fechado = true;
    const digitado = deTexto(campo.value);
    const novo = cartao ? -Math.abs(digitado) : digitado;
    if (!salvar || novo === (conta.saldoInicial ?? 0)) return pintar();
    await estado.aplicarEvento('conta.saldoInicialCorrigido', { id, saldoInicial: novo });
    avisar(
      cartao
        ? `${conta.nome} entrou no app com ${formatarSimples(-novo)} na fatura aberta.`
        : `Saldo inicial de ${conta.nome} agora é ${formatarSimples(novo)} — todo saldo dali pra frente mudou junto.`
    );
    await recarregar();
  };

  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); terminar(true); }
    if (e.key === 'Escape') { e.preventDefault(); terminar(false); }
  });
  campo.addEventListener('blur', () => terminar(true));
}

// ── criar ─────────────────────────────────────────────────────────────────

$('f-categoria')?.addEventListener('submit', (e) =>
  criar(e, 'categorias', (nome, campos) => [
    'categoria.criada',
    {
      id: novoId('cat'), nome, pai: null, natureza: campos.natureza.value,
      areas: areasDaNova(),
      obrigatoria: campos.natureza.value === 'despesa' && areasDaNova().includes('folha') && campos.obrigatoria.checked,
    },
  ])
);

$('f-etiqueta')?.addEventListener('submit', (e) =>
  criar(e, 'etiquetas', (nome) => ['etiqueta.criada', { id: novoId('etq'), nome }])
);

$('f-detalhe')?.addEventListener('submit', (e) =>
  criar(e, 'detalhes', (nome) => ['detalhe.criado', { id: novoId('det'), nome }])
);

$('f-conta')?.addEventListener('submit', (e) =>
  criar(e, 'contas', async (nome, campos) => {
    const tipo = campos.tipo.value;
    const dados = {
      id: novoId('cta'),
      nome,
      tipo,
      titular: await pessoaChamada(campos.dono.value),
      // No cartão o número digitado é o que já está na fatura aberta, e ele
      // entra como dívida (02 §3.2).
      saldoInicial: tipo === 'cartao' ? -Math.abs(deTexto(campos.saldo.value)) : deTexto(campos.saldo.value),
      dataInicial: campos.data.value || hoje(),
    };
    if (tipo === 'divida') {
      // O saldo da dívida é o que se deve: vira a primeira foto, não saldo
      // inicial (design/10 §4.2).
      const devedor = Math.abs(deTexto(campos.saldo.value));
      dados.saldoInicial = 0;
      // A dívida entra no app hoje: o que venceu até aqui não cai de novo.
      dados.dataInicial = hoje();
      if (devedor) dados.foto = { data: dados.dataInicial, valor: devedor };
      const contrato = lerContrato(campos);
      if (contrato.erro) {
        avisar(contrato.erro);
        return [null, null];
      }
      if (contrato.valor) {
        return ['conta.criada', dados, async () => {
          app = await estado.calcular();
          await salvarContrato(app, dados.id, contrato.valor, campos.pagaComDivida.value || null);
        }];
      }
    }
    if (tipo === 'investimento') {
      dados.caixaEm = campos.caixaEm.value || null;
      // No banco não há caixa parado: o saldo de partida não existe.
      if (dados.caixaEm) dados.saldoInicial = 0;
    }
    if (tipo === 'cartao') {
      dados.limite = deTexto(campos.limite.value) || null;
      dados.diaFechamento = Number(campos.fechamento.value) || null;
      dados.diaVencimento = Number(campos.vencimento.value) || null;
      dados.pagaCom = campos.pagaCom.value || null;
    }
    return ['conta.criada', dados];
  })
);

/**
 * O dono é texto na tela e pessoa no modelo. Digitou um nome que já existe,
 * reusa; nome novo, cria. "Maria" e "maria" são a mesma pessoa — duas
 * quebrariam a lente Pessoa (D3) sem ninguém perceber.
 */
async function pessoaChamada(texto) {
  const nome = String(texto).trim();
  if (!nome) return null;
  const existente = acharPorNome(app.pessoas, nome);
  if (existente) return existente.id;

  const id = novoId('pes');
  await estado.aplicarEvento('pessoa.criada', { id, nome });
  app = await estado.calcular();
  return id;
}

/**
 * Criar é sempre o mesmo ato: nome não vazio, nome que ainda não existe, e um
 * evento. O nome repetido é barrado na entrada porque "Mercado" e "mercado"
 * convivendo é exatamente o que apodrece relatório depois.
 */
async function criar(e, especie, montar) {
  e.preventDefault();
  const campos = e.target.elements;
  const nome = campos.nome.value.trim();
  if (!nome) return avisar('Falta o nome.');
  const mesmaLista = especie === 'categorias' ? Object.fromEntries(Object.entries(app.categorias).filter(([, c]) => !c.pai)) : app[especie];
  if (acharPorNome(mesmaLista, nome)) {
    return avisar(`Já existe "${nome}" aqui. Renomeie a que existe, se for o caso.`);
  }

  // A gravação é assíncrona, e um segundo Enter antes dela terminar criaria o
  // mesmo item duas vezes — a lista não pode depender da velocidade do dedo.
  const botao = e.target.querySelector('[type="submit"]');
  botao.disabled = true;
  try {
    const [tipo, dados, depois] = await montar(nome, campos);
    if (dados === null) return;
    await estado.aplicarEvento(tipo, dados);
    if (depois) await depois();

    // O que foi escolhido fica: quem cadastra três receitas seguidas não quer
    // reescolher "receita" três vezes, e a data da conta é a mesma na leva toda.
    const natureza = campos.natureza?.value;
    e.target.reset();
    if (campos.jaPagas) {
      delete campos.jaPagas.dataset.mexido;
      e.target.querySelector('[data-papel="conferencia-contrato"]').hidden = true;
    }
    if (especie === 'contas') {
      campos.data.value = hoje();
      mostrarCamposDeCartao();
      // Criada a conta, a janela fecha: a lista embaixo já mostra ela.
      if ($('dialogo-nova-conta')?.open) $('dialogo-nova-conta').close();
    }
    if (natureza) pintarPilulas(natureza);
    avisar('');
    await recarregar();
  } finally {
    botao.disabled = false;
  }
  campos.nome.focus();
}

function mostrarCamposDeCartao() {
  const tipo = $('f-conta').elements.tipo.value;
  const cartao = tipo === 'cartao';
  $('conta-campo-caixa').hidden = tipo !== 'investimento';
  // Ligada à corrente do banco, a conta não tem saldo próprio para informar.
  const noBanco = tipo === 'investimento' && Boolean($('f-conta').elements.caixaEm.value);
  $('f-conta').elements.saldo.closest('.campo').hidden = noBanco || AREA_GESTAO === 'folha';
  $('campos-divida').hidden = tipo !== 'divida';
  if (tipo === 'divida') $('rotulo-saldo').textContent = 'Saldo devedor hoje';
  // O "criar conta" veste a cor da área do tipo escolhido (09-identidade §3).
  $('f-conta').dataset.area = areaDaConta({ tipo });
  $('campos-cartao').hidden = !cartao;
  if (tipo !== 'divida') $('rotulo-saldo').textContent = cartao ? 'Já na fatura aberta' : 'Saldo de hoje';
  // A dica fala do campo que está na tela: no cartão, não existe "saldo".
  $('dica-conta').innerHTML = cartao
    ? '<strong>O valor é o que já está na fatura aberta hoje</strong>: as compras de antes de o cartão entrar no app. Dali pra frente, cada compra lançada cai na fatura certa sozinha.'
    : tipo === 'divida'
      ? '<strong>O saldo devedor é o que o banco mostra hoje</strong>, se você souber — é a foto que manda. Sem ele, o app estima pelo contrato.'
      : tipo === 'folha'
        ? '<strong>Uma fonte de renda por origem</strong>: o salário, o contrato PJ, os atendimentos. O contracheque de cada uma se lança na tela de Renda.'
        : DICA_DO_SALDO;
}

/**
 * Lê os campos do contrato. Nenhum preenchido: dívida sem contrato (vale, a
 * D22 continua funcionando só com fotos). Algum preenchido: os essenciais
 * passam a ser obrigatórios, e a recusa diz qual falta.
 */
function lerContrato(campos) {
  const parcelas = Number(campos.parcelas.value) || 0;
  const valorParcela = Math.abs(deTexto(campos.valorParcela.value));
  const valorTomado = Math.abs(deTexto(campos.tomado.value));
  const primeira = campos.primeira.value;
  const taxaTexto = campos.taxa.value.trim();
  const cetTexto = campos.cet?.value.trim() ?? '';
  const algum = parcelas || valorParcela || valorTomado || primeira || taxaTexto || cetTexto;
  if (!algum) return { valor: null };
  if (!valorTomado) return { erro: 'Falta o valor tomado do empréstimo.' };
  if (!parcelas) return { erro: 'Falta o número de parcelas.' };
  if (!valorParcela) return { erro: 'Falta o valor da parcela.' };
  if (!primeira) return { erro: 'Falta a data da primeira parcela.' };
  // Juros muito longe do que o valor, as parcelas e a prestação implicam: quase sempre é a
  // unidade trocada (24 "ao mês" querendo 24% ao ano) — não deixa gravar assim (auditoria J5).
  const informada = taxaDeTexto('taxa', taxaTexto, campos.taxaUn?.value).taxa;
  const implicita = taxaImplicita(valorTomado, parcelas, valorParcela);
  if (informada && implicita > 0 && (informada > implicita * 2.5 || informada < implicita / 2.5)) {
    const p = (v) => `${(v * 100).toFixed(2).replace('.', ',')}%`;
    return { erro: `Os juros digitados dão ${p(informada)} ao mês, mas o valor, as parcelas e a prestação implicam ${p(implicita)} ao mês. Confira se a unidade (ao mês × ao ano) está certa.` };
  }
  return {
    valor: {
      valorTomado,
      data: campos.dataContrato.value || primeira,
      parcelas,
      valorParcela,
      primeira: primeiraConferida(campos),
      // Os juros do contrato ("1,82" % ao mês → 0,0182) e o CET, em decimal ao mês; o que foi
      // digitado ao ano também fica (`taxaAno`, `cetAno`) para reabrir como o contrato diz.
      // Vazio: o app usa a observada ou a implícita.
      ...taxaDeTexto('taxa', taxaTexto, campos.taxaUn?.value),
      ...taxaDeTexto('cet', cetTexto, campos.cetUn?.value),
    },
  };
}

/** "20,8" ao ano → { taxa: 0,0159…, taxaAno: 0,208 }; ao mês → { taxa: 0,0159 }. Vazio → { taxa: null }. */
function taxaDeTexto(chave, texto, unidade) {
  if (!texto) return { [chave]: null };
  const x = Math.abs(deTexto(texto)) / 10000;
  if (unidade === 'a') return { [chave]: (1 + x) ** (1 / 12) - 1, [`${chave}Ano`]: x };
  return { [chave]: x };
}

/** A taxa de um contrato como o formulário a mostra: { texto, unidade }. */
function taxaParaTexto(contrato, chave) {
  const mensal = contrato?.[chave];
  if (mensal == null) return { texto: '', unidade: 'm' };
  const ano = contrato[`${chave}Ano`];
  const v = ano != null ? ano * 100 : mensal * 100;
  return { texto: String(v.toFixed(2)).replace('.', ','), unidade: ano != null ? 'a' : 'm' };
}

/** Embaixo dos campos de taxa: o equivalente ao ano (ou ao mês) e o aviso de CET menor que os juros. */
function conferirTaxas(form) {
  const campos = form.elements;
  const saida = form.querySelector('[data-papel="conferencia-taxas"]');
  if (!saida || !campos.cet) return;
  const mensal = (texto, un) => {
    if (!texto.trim()) return null;
    const x = Math.abs(deTexto(texto)) / 10000;
    return un === 'a' ? (1 + x) ** (1 / 12) - 1 : x;
  };
  const p = (v) => `${(v * 100).toFixed(2).replace('.', ',')}%`;
  const juros = mensal(campos.taxa.value, campos.taxaUn.value);
  const cet = mensal(campos.cet.value, campos.cetUn.value);
  const partes = [];
  const par = (nome, v, un) => `${nome}: ${p(v)} ao mês ≈ ${p((1 + v) ** 12 - 1)} ao ano`;
  if (juros != null) partes.push(par('Juros', juros));
  if (cet != null) partes.push(par('CET', cet));
  const aviso = juros != null && cet != null && cet < juros
    ? ' O CET inclui os juros, então costuma ser maior. Confira se os dois não estão trocados.'
    : '';
  // Os juros iguais à taxa implícita no contrato, sem CET informado: pode ser o CET digitado no lugar.
  const tomado = Math.abs(deTexto(campos.tomado?.value ?? ''));
  const parcelas = Number(campos.parcelas.value) || 0;
  const parcela = Math.abs(deTexto(campos.valorParcela?.value ?? ''));
  const implicita = tomado && parcelas && parcela ? taxaImplicita(tomado, parcelas, parcela) : 0;
  const dica = juros != null && cet == null && implicita && Math.abs(implicita - juros) < 0.0003
    ? ` A taxa que o valor, as parcelas e a prestação implicam é ${p(implicita)} ao mês, igual a esta. Se este número for o CET, ponha ele no campo do CET.`
    : '';
  saida.innerHTML = `${partes.map(escapar).join(' · ')}${escapar(aviso)}${escapar(dica)}`;
  saida.hidden = !saida.innerHTML;
}

// ── "pelo calendário, 18 de 42 já pagas" (design/10 §4.4) ─────────────────

/** Quantas parcelas venceram até hoje, se a primeira for `primeira`. */
function vencidasAteHoje(primeira, parcelas) {
  return calendarioDePagamento({ primeira, parcelas, valorParcela: 1 }).filter((p) => p.data <= hoje()).length;
}

/**
 * A primeira parcela que vale: a do contrato, deslocada quando a pessoa
 * corrigiu o "já pagas" (atraso, carência). Pagou uma a menos do que o
 * calendário diz, o calendário anda um mês.
 */
function primeiraConferida(campos) {
  const primeira = campos.primeira.value;
  const parcelas = Number(campos.parcelas.value) || 0;
  const texto = campos.jaPagas?.value ?? '';
  if (!primeira || !parcelas || texto === '' || !campos.jaPagas.dataset.mexido) return primeira;
  const pagas = Math.min(parcelas, Math.max(0, Number(texto) || 0));
  return somarMeses(primeira, vencidasAteHoje(primeira, parcelas) - pagas);
}

const mesAno = (dia) => `${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** A frase que confere o calendário, embaixo dos campos do contrato. */
function conferirContrato(form) {
  const campos = form.elements;
  const saida = form.querySelector('[data-papel="conferencia-contrato"]');
  if (!saida) return;
  const parcelas = Number(campos.parcelas.value) || 0;
  if (!campos.primeira.value || !parcelas) {
    saida.hidden = true;
    return;
  }
  // O "já pagas" acompanha o calendário até a pessoa mexer nele.
  if (!campos.jaPagas.dataset.mexido) campos.jaPagas.value = String(vencidasAteHoje(campos.primeira.value, parcelas));
  const calendario = calendarioDePagamento({ primeira: primeiraConferida(campos), parcelas, valorParcela: 1 });
  const pagas = calendario.filter((p) => p.data <= hoje()).length;
  const proxima = calendario.find((p) => p.data > hoje());
  const ultima = calendario[calendario.length - 1];
  // O mês corrente conta inteiro: a parcela dele cai, mesmo já vencida.
  const doMes = calendario.find((p) => p.data.slice(0, 7) === hoje().slice(0, 7) && p.data <= hoje());
  const antes = calendario.filter((p) => p.data < inicioDoMes(hoje())).length;
  const resumo = proxima || doMes
    ? `${pagas} de ${parcelas} já pagas${proxima ? ` · próxima em ${proxima.data.slice(8, 10)}/${mesAno(proxima.data)}` : ''} · termina em ${mesAno(ultima.data)}`
    : `as ${parcelas} já venceram`;
  const partes = [];
  if (antes) partes.push(`As ${antes} de antes deste mês não mexem em conta nenhuma.`);
  if (doMes) partes.push(`A deste mês (${doMes.data.slice(8, 10)}/${doMes.data.slice(5, 7)}) já cai na conta que paga.`);
  if (proxima) partes.push('Daqui pra frente, cada parcela cai sozinha no dia.');
  if (antes) partes.push('Atraso ou carência? Corrija o "já pagas".');
  const explica = partes.length ? ` ${partes.join(' ')}` : '';
  saida.innerHTML = `<strong>${escapar(resumo)}</strong>${escapar(explica)}`;
  saida.hidden = false;
}

for (const form of [$('f-conta'), $('f-contrato')]) {
  form?.addEventListener('input', (e) => {
    if (e.target.name === 'jaPagas') e.target.dataset.mexido = '1';
    if (['primeira', 'parcelas', 'jaPagas'].includes(e.target.name)) conferirContrato(form);
    if (['taxa', 'taxaUn', 'cet', 'cetUn', 'tomado', 'parcelas', 'valorParcela'].includes(e.target.name)) conferirTaxas(form);
  });
}

// ── o contrato de uma dívida que já existe ────────────────────────────────

let contratoDe = null;

function abrirContrato(id) {
  const c = app.contas[id];
  contratoDe = id;
  const f = $('f-contrato').elements;
  const ct = c.contrato ?? {};
  $('titulo-contrato').textContent = 'contrato';
  f.nome.value = c.nome;
  delete f.jaPagas.dataset.mexido;
  f.tomado.value = ct.valorTomado ? formatarSimples(ct.valorTomado).replace('R$ ', '') : '';
  f.dataContrato.value = ct.data ?? '';
  f.parcelas.value = ct.parcelas ?? '';
  f.valorParcela.value = ct.valorParcela ? formatarSimples(ct.valorParcela).replace('R$ ', '') : '';
  f.primeira.value = ct.primeira ?? '';
  const juros = taxaParaTexto(ct, 'taxa');
  const cet = taxaParaTexto(ct, 'cet');
  f.taxa.value = juros.texto;
  f.taxaUn.value = juros.unidade;
  f.cet.value = cet.texto;
  f.cetUn.value = cet.unidade;
  f.foto.value = '';
  pintarPagadoras();
  manterOpcao(f.pagaComDivida, c.pagaCom);
  f.pagaComDivida.value = c.pagaCom ?? '';
  $('aviso-contrato').hidden = true;
  $('alcance-contrato').hidden = true;
  for (const r of $('f-contrato').querySelectorAll('[name="alcance"]')) r.checked = false;
  conferirContrato($('f-contrato'));
  conferirTaxas($('f-contrato'));
  pintarFimDoContrato();
  $('dialogo-contrato').showModal();
  f.tomado.focus();
}

/** Arquivar (quitado) e excluir (cadastro errado), ao pé da janela do contrato. */
function pintarFimDoContrato() {
  const c = app.contas[contratoDe];
  if (!c) return;
  const s = situacao(app, c.id);
  const arquivar = $('b-arquivar-divida');
  arquivar.textContent = c.arquivada ? 'desarquivar' : 'arquivar (quitado)';
  arquivar.hidden = !c.arquivada && !s?.quitada;
  $('b-excluir-divida').hidden = false;
  $('confirma-exclusao').hidden = true;
}

$('b-arquivar-divida')?.addEventListener('click', async () => {
  const c = app.contas[contratoDe];
  // Arquivada, a parcela para de cair depois deste dia.
  await estado.aplicarEvento('conta.arquivada', { id: c.id, arquivada: !c.arquivada, data: hoje() });
  $('dialogo-contrato').close();
  await recarregar();
});

$('b-excluir-divida')?.addEventListener('click', () => {
  const c = app.contas[contratoDe];
  const ligados = Object.values(app.lancamentos).filter(
    (l) => !l.removido && (l.contaId === c.id || l.contaDestinoId === c.id)
  ).length;
  const extra = ligados
    ? ` e ${ligados} lançamento${ligados > 1 ? 's' : ''} ligado${ligados > 1 ? 's' : ''} a ele (amortizações)`
    : '';
  // As parcelas que já caíram também deixam de existir: o dinheiro "volta" para quem pagou.
  const caidas = visiveis(app).filter((l) => l.automatico && l.parcelaDe?.dividaId === c.id && l.confirmado);
  const devolve = caidas.reduce((t, l) => t + l.valor, 0);
  const pagadoras = [...new Set(caidas.map((l) => app.contas[l.contaId]?.nome).filter(Boolean))].join(', ');
  const efeito = caidas.length
    ? ` As ${caidas.length} parcelas que já caíram somem junto: o saldo de ${pagadoras} sobe ${formatarSimples(devolve)}. Se o empréstimo foi quitado, arquive em vez de excluir.`
    : ' As parcelas automáticas somem junto.';
  $('texto-exclusao').textContent = `Excluir ${c.nome}${extra}?${efeito}`;
  $('b-excluir-divida').hidden = true;
  $('confirma-exclusao').hidden = false;
});
$('b-excluir-nao')?.addEventListener('click', pintarFimDoContrato);
$('b-excluir-sim')?.addEventListener('click', async () => {
  await excluirDivida(app, contratoDe);
  $('dialogo-contrato').close();
  contratoDe = null;
  await recarregar();
});

// ── editar uma conta: nome, saldo inicial, ciclo do cartão, arquivar, excluir ──

let editandoConta = null;
let iconeEscolhido = '';

/** Desenha as escolhas de ícone e marca a atual. */
function pintarEscolhaDeIcone(nome) {
  const e = escolhasDeIcone(nome);
  $('ec-icone-grade').innerHTML =
    `<div class="linha-icones">${e.inicial}${e.desenhos}</div><p class="rotulo-icones">Bancos</p><div class="linha-icones">${e.bancos}</div>`;
  for (const b of $('ec-icone-grade').querySelectorAll('[data-icone]')) {
    b.setAttribute('aria-pressed', String(b.dataset.icone === iconeEscolhido));
  }
}

$('ec-icone-grade')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-icone]');
  if (!b) return;
  iconeEscolhido = b.dataset.icone;
  for (const x of $('ec-icone-grade').querySelectorAll('[data-icone]')) {
    x.setAttribute('aria-pressed', String(x === b));
  }
});

function abrirEditarConta(id) {
  const c = app.contas[id];
  if (!c) return;
  editandoConta = id;
  const f = $('f-editar-conta').elements;
  const cartao = c.tipo === 'cartao';
  const folha = c.tipo === 'folha';
  $('f-editar-conta').dataset.area = areaDaConta(c);
  $('titulo-editar-conta').textContent = NOME_DO_TIPO[c.tipo] ?? 'conta';
  f.nome.value = c.nome;
  iconeEscolhido = c.icone ?? '';
  pintarEscolhaDeIcone(c.nome);
  f.dono.value = (c.titular && app.pessoas[c.titular]?.nome) || '';
  $('ec-campo-recebe').hidden = !folha;
  if (folha) f.recebe.value = c.recebimento === 'avulso' ? 'avulso' : 'contracheque';
  $('ec-cartao').hidden = !cartao;
  if (cartao) {
    f.fechamento.value = c.diaFechamento ?? '';
    f.vencimento.value = c.diaVencimento ?? '';
    f.limite.value = c.limite ? formatarSimples(c.limite).replace('R$ ', '') : '';
    pintarPagadoras();
    // O que já está guardado e saiu da lista (conta arquivada, envelope encerrado) continua nela:
    // salvar o cartão não pode apagar isso em silêncio (auditoria G2).
    manterOpcao(f.pagaCom, c.pagaCom);
    f.pagaCom.value = c.pagaCom ?? '';
    manterOpcaoDeCofrinho(f.cofrinho, c);
    f.cofrinho.value = c.cofrinhoEnvelopeId ? `envelope:${c.cofrinhoEnvelopeId}` : c.cofrinhoAtivoId ? `ativo:${c.cofrinhoAtivoId}` : c.cofrinhoId ? `conta:${c.cofrinhoId}` : '';
  }
  $('ec-campo-caixa').hidden = c.tipo !== 'investimento';
  if (c.tipo === 'investimento') {
    pintarPagadoras();
    f.caixaEm.value = c.caixaEm ?? '';
  }
  // A folha não tem saldo inicial: é passagem, zera a cada holerite (D25).
  $('ec-campo-saldo').hidden = folha;
  $('ec-campo-data').hidden = folha;
  $('ec-rotulo-saldo').textContent = cartao ? 'Já na fatura aberta quando entrou no app' : 'Saldo inicial';
  const mostrado = cartao ? -(c.saldoInicial ?? 0) : c.saldoInicial ?? 0;
  f.saldo.value = formatarSimples(mostrado).replace('R$ ', '');
  f.data.value = c.dataInicial ?? '';
  $('ec-dica').innerHTML = folha
    ? ''
    : '<strong>O saldo inicial é o marco zero</strong>: mudar ele muda todo saldo calculado dali pra frente.';
  $('aviso-editar-conta').hidden = true;
  pintarFimDaConta();
  pintarOrdemDaConta();
  $('dialogo-editar-conta').showModal();
  f.nome.focus();
}

/** As contas ativas da mesma área da conta, na ordem das abas. */
function irmasDaArea(c) {
  const area = AREAS.find((a) => a.tipos.includes(c.tipo));
  return Object.values(app.contas).filter((x) => area?.tipos.includes(x.tipo) && !x.arquivada).sort(porOrdemDaConta);
}

/** Habilita ‹ e › conforme a conta esteja no começo, no meio ou no fim da fila. */
function pintarOrdemDaConta() {
  const c = app.contas[editandoConta];
  const lista = c ? irmasDaArea(c) : [];
  const i = lista.findIndex((x) => x.id === editandoConta);
  $('ec-ordem').hidden = lista.length < 2 || i < 0;
  $('b-mover-antes').disabled = i <= 0;
  $('b-mover-depois').disabled = i < 0 || i >= lista.length - 1;
}

/** Troca a conta com a vizinha e grava a ordem de todas (1, 2, 3…): a fila fica sem buracos. */
async function moverConta(delta) {
  const c = app.contas[editandoConta];
  if (!c) return;
  const lista = irmasDaArea(c);
  const i = lista.findIndex((x) => x.id === c.id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= lista.length) return;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  for (const [k, x] of lista.entries()) {
    if (x.ordem !== k + 1) await estado.aplicarEvento('conta.alterada', { id: x.id, ordem: k + 1 });
  }
  await recarregar();
  pintarOrdemDaConta();
}

for (const b of document.querySelectorAll('#ec-ordem [data-mover]')) {
  b.addEventListener('click', () => moverConta(Number(b.dataset.mover)));
}

// O "+" no fim das abas (js/dinheiro.js) cria uma conta da área em que se está.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-nova-conta]') && AREA_GESTAO) abrirNovaConta();
});

function avisoDaEdicao(texto) {
  $('aviso-editar-conta').textContent = texto;
  $('aviso-editar-conta').hidden = !texto;
}

function pintarFimDaConta() {
  const c = app.contas[editandoConta];
  if (!c) return;
  $('b-arquivar-conta').textContent = c.arquivada ? 'desarquivar' : 'arquivar';
  $('b-excluir-conta').hidden = false;
  $('confirma-exclusao-conta').hidden = true;
}

$('f-editar-conta')?.addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'salvar') return;
  e.preventDefault();
  const id = editandoConta;
  const c = app.contas[id];
  const f = $('f-editar-conta').elements;
  const nome = f.nome.value.trim();
  if (!nome) return avisoDaEdicao('A conta precisa de um nome.');

  const mudou = {};
  if (nome !== c.nome) mudou.nome = nome;
  if (iconeEscolhido !== (c.icone ?? '')) mudou.icone = iconeEscolhido;
  // O dono (titular): é por ele que o "a repassar" sabe de quem é cada conta e cartão.
  const dono = f.dono.value.trim();
  const titularAntes = (c.titular && app.pessoas[c.titular]?.nome) || '';
  if (dono !== titularAntes) mudou.titular = dono ? await pessoaChamada(dono) : null;
  if (c.tipo === 'cartao') {
    const novo = {
      diaFechamento: Number(f.fechamento.value) || null,
      diaVencimento: Number(f.vencimento.value) || null,
      limite: deTexto(f.limite.value) || null,
      pagaCom: f.pagaCom.value || null,
      // "envelope:ID", "ativo:ID" ou "conta:ID": um só vale, os outros são limpos.
      cofrinhoEnvelopeId: f.cofrinho.value.startsWith('envelope:') ? f.cofrinho.value.slice(9) : null,
      cofrinhoAtivoId: f.cofrinho.value.startsWith('ativo:') ? f.cofrinho.value.slice(6) : null,
      cofrinhoId: f.cofrinho.value.startsWith('conta:') ? f.cofrinho.value.slice(6) : null,
    };
    for (const [k, v] of Object.entries(novo)) if ((c[k] ?? null) !== v) mudou[k] = v;
  }
  if (c.tipo === 'folha' && f.recebe.value !== (c.recebimento ?? 'contracheque')) mudou.recebimento = f.recebe.value;
  if (c.tipo === 'investimento' && (f.caixaEm.value || null) !== (c.caixaEm ?? null)) {
    // Com movimento, trocar onde o dinheiro fica muda o "rendeu" e o caixa de toda a história (auditoria G4).
    const temHistoria = (usos(app).contas.get(id) ?? 0) > 0 || Object.values(app.ativos ?? {}).some((a) => a.contaId === id);
    if (temHistoria && !confirm('Trocar onde o dinheiro fica muda o "rendeu" e o caixa dessa conta desde o começo, não só daqui pra frente. Trocar mesmo?')) return;
    mudou.caixaEm = f.caixaEm.value || null;
  }
  if (Object.keys(mudou).length) await estado.aplicarEvento('conta.alterada', { id, ...mudou });

  if (c.tipo !== 'folha') {
    // Saldo inicial tem evento próprio: ele move todo saldo dali pra frente.
    const digitado = deTexto(f.saldo.value);
    const saldoInicial = c.tipo === 'cartao' ? -Math.abs(digitado) : digitado;
    const dataInicial = f.data.value || c.dataInicial;
    const corrigido = {};
    if (saldoInicial !== (c.saldoInicial ?? 0)) corrigido.saldoInicial = saldoInicial;
    if (dataInicial && dataInicial !== c.dataInicial) corrigido.dataInicial = dataInicial;
    if (Object.keys(corrigido).length) await estado.aplicarEvento('conta.saldoInicialCorrigido', { id, ...corrigido });
  }
  $('dialogo-editar-conta').close();
  editandoConta = null;
  await recarregar();
});

$('b-arquivar-conta')?.addEventListener('click', async () => {
  const c = app.contas[editandoConta];
  if (!c.arquivada) {
    const resposta = podeArquivarConta(app, c.id);
    if (!resposta.pode && resposta.motivo === 'paga dívida') {
      return avisoDaEdicao(`${c.nome} paga as parcelas de ${resposta.divida.nome}, que continuam caindo nela. Mude o "paga com" no contrato antes de arquivar.`);
    }
    if (!resposta.pode) {
      return avisoDaEdicao(`${c.nome} ainda tem ${formatarSimples(resposta.saldo)}. Transfira ou ajuste o saldo antes de arquivar — conta guardada com dinheiro dentro faz o total do app mentir.`);
    }
  }
  await estado.aplicarEvento('conta.arquivada', { id: c.id, arquivada: !c.arquivada, data: hoje() });
  $('dialogo-editar-conta').close();
  editandoConta = null;
  await recarregar();
});

$('b-excluir-conta')?.addEventListener('click', () => {
  const c = app.contas[editandoConta];
  const resposta = podeRemover(app, 'contas', c.id);
  if (!resposta.pode && resposta.motivo === 'em uso') {
    return avisoDaEdicao(`${c.nome} ainda é usada por ${listaDe(resposta.dependentes)}. Tire de lá antes de excluir — ou arquive.`);
  }
  if (!resposta.pode) {
    return avisoDaEdicao(`${c.nome} tem ${resposta.usos} lançamento${resposta.usos > 1 ? 's' : ''}. Conta com passado não se apaga — arquive: ela sai das telas de lançamento e o extrato dela continua existindo.`);
  }
  $('texto-exclusao-conta').textContent = `Excluir ${c.nome}?${c.saldoInicial ? ` Leva junto o saldo inicial de ${formatarSimples(c.saldoInicial)}.` : ''}`;
  $('b-excluir-conta').hidden = true;
  $('confirma-exclusao-conta').hidden = false;
});
$('b-excluir-conta-nao')?.addEventListener('click', pintarFimDaConta);
$('b-excluir-conta-sim')?.addEventListener('click', async () => {
  await estado.aplicarEvento('conta.removida', { id: editandoConta });
  $('dialogo-editar-conta').close();
  editandoConta = null;
  await recarregar();
});

document.addEventListener('conta:editar', async (e) => {
  app = await estado.calcular();
  contagem = usos(app);
  abrirEditarConta(e.detail);
});

// O cartão do contrato, na tela de Dívidas, pede a janela por aqui.
document.addEventListener('divida:corrigir', async (e) => {
  app = await estado.calcular();
  if (app.contas[e.detail]) abrirContrato(e.detail);
});

$('f-contrato')?.addEventListener('submit', async (e) => {
  if (e.submitter?.value !== 'salvar') return;
  e.preventDefault();
  const id = contratoDe;
  const f = $('f-contrato').elements;
  const contrato = lerContrato(f);
  if (contrato.erro || !contrato.valor) {
    $('aviso-contrato').textContent = contrato.erro ?? 'Preencha o contrato.';
    $('aviso-contrato').hidden = false;
    return;
  }
  const pagaCom = f.pagaComDivida.value || null;
  // Mudou o que as parcelas que já caíram usaram (conta que paga, valor, calendário)?
  // Pergunta se a mudança é daqui pra frente ou correção desde o início.
  const caidas = parcelasJaCaidas(id);
  const antes = app.contas[id].contrato;
  const mexeNoPassado = caidas > 0 && antes && (
    (app.contas[id].pagaCom ?? null) !== pagaCom ||
    ['valorParcela', 'primeira', 'parcelas'].some((k) => (antes[k] ?? null) !== (contrato.valor[k] ?? null)));
  const alcance = $('f-contrato').querySelector('[name="alcance"]:checked')?.value;
  if (mexeNoPassado && !alcance) {
    $('alcance-texto').textContent = `${caidas} parcela${caidas > 1 ? 's' : ''} deste contrato já ${caidas > 1 ? 'caíram' : 'caiu'}. A mudança vale:`;
    $('alcance-contrato').hidden = false;
    return;
  }
  await salvarContrato(app, id, contrato.valor, pagaCom, { daquiPraFrente: mexeNoPassado && alcance === 'frente' });
  const nome = f.nome.value.trim();
  if (nome && nome !== app.contas[id].nome) await estado.aplicarEvento('conta.alterada', { id, nome });
  const foto = Math.abs(deTexto(f.foto.value));
  if (foto) await fotografar(id, foto);
  $('dialogo-contrato').close();
  contratoDe = null;
  avisar('');
  await recarregar();
});

/** Quantas parcelas automáticas deste contrato já caíram até hoje. */
function parcelasJaCaidas(dividaId) {
  return visiveis(app).filter((l) => l.automatico && l.parcelaDe?.dividaId === dividaId && l.confirmado).length;
}

/** A escolha guardada que não está mais na lista (conta arquivada) continua lá, para salvar não a apagar. */
function manterOpcao(select, id) {
  if (!id || [...select.options].some((o) => o.value === id)) return;
  const c = app.contas[id];
  if (!c) return;
  const o = document.createElement('option');
  o.value = id;
  o.textContent = `${c.nome} (arquivada)`;
  select.append(o);
}

/** O cofrinho guardado no cartão que já não aparece na lista (arquivado, encerrado) continua como opção. */
function manterOpcaoDeCofrinho(select, c) {
  const chave = c.cofrinhoEnvelopeId ? `envelope:${c.cofrinhoEnvelopeId}` : c.cofrinhoAtivoId ? `ativo:${c.cofrinhoAtivoId}` : c.cofrinhoId ? `conta:${c.cofrinhoId}` : '';
  if (!chave || [...select.options].some((o) => o.value === chave)) return;
  const nome = c.cofrinhoEnvelopeId ? app.envelopes?.[c.cofrinhoEnvelopeId]?.nome
    : c.cofrinhoAtivoId ? app.ativos?.[c.cofrinhoAtivoId]?.nome : app.contas[c.cofrinhoId]?.nome;
  if (!nome) return;
  const o = document.createElement('option');
  o.value = chave;
  o.textContent = `${nome} (fora da lista)`;
  select.append(o);
}

/** Quem pode pagar a fatura: as contas de caixa — corrente e espécie. */
function pintarPagadoras() {
  const pagadoras = Object.values(app.contas)
    .filter((c) => !c.arquivada && (c.tipo === 'corrente' || c.tipo === 'especie'))
    .sort(porNome);
  const opcoes =
    '<option value="">—</option>' +
    pagadoras.map((c) => `<option value="${escapar(c.id)}">${escapar(c.nome)}</option>`).join('');
  for (const select of document.querySelectorAll('[data-papel="paga-com"]')) {
    const antes = select.value;
    select.innerHTML = opcoes;
    select.value = antes;
  }
  // O cofrinho do cartão: qualquer conta onde o dinheiro fica guardado.
  const cofrinhos = Object.values(app.contas)
    .filter((c) => !c.arquivada && ['corrente', 'especie', 'investimento'].includes(c.tipo))
    .sort(porNome);
  for (const select of document.querySelectorAll('[data-papel="cofrinho"]')) {
    const antes = select.value;
    const ativos = Object.values(app.ativos ?? {})
      .filter((a) => !a.arquivado && app.contas[a.contaId] && !app.contas[a.contaId].arquivada)
      .sort((a, b) => (a.nome < b.nome ? -1 : 1));
    const envelopes = envelopesAtivos(app);
    select.innerHTML = '<option value="">nenhum</option>' +
      (envelopes.length ? `<optgroup label="Envelopes">${envelopes.map((v) => `<option value="envelope:${escapar(v.id)}">${escapar(v.nome)}</option>`).join('')}</optgroup>` : '') +
      (ativos.length ? `<optgroup label="Ativos">${ativos.map((a) => `<option value="ativo:${escapar(a.id)}">${escapar(a.nome)} · ${escapar(app.contas[a.contaId].nome)}</option>`).join('')}</optgroup>` : '') +
      `<optgroup label="Contas">${cofrinhos.map((c) => `<option value="conta:${escapar(c.id)}">${escapar(c.nome)}</option>`).join('')}</optgroup>`;
    select.value = antes;
  }
  // A parcela de uma dívida pode sair da corrente, do cartão ou da folha
  // (consignado) — design/10 §4.1.
  const quemPagaDivida = Object.values(app.contas).filter(
    (c) => !c.arquivada && ['corrente', 'especie', 'cartao', 'folha'].includes(c.tipo)
  );
  // Onde fica o dinheiro de uma conta de investimento: nela mesma, ou numa
  // corrente (design/10 §3.6).
  const correntes = Object.values(app.contas).filter((c) => !c.arquivada && c.tipo === 'corrente').sort(porNome);
  for (const select of document.querySelectorAll('[data-papel="caixa-em"]')) {
    const antes = select.value;
    select.innerHTML = '<option value="">na própria conta (corretora, poupança)</option>' +
      correntes.map((c) => `<option value="${escapar(c.id)}">na conta corrente ${escapar(c.nome)}</option>`).join('');
    select.value = antes;
  }
  for (const select of document.querySelectorAll('[data-papel="paga-divida"]')) {
    const antes = select.value;
    select.innerHTML = opcoesDeConta(quemPagaDivida, antes, { vazia: true });
    select.value = antes;
  }
}

const DICA_DO_SALDO = $('dica-conta')?.innerHTML ?? '';

// ── o ciclo de um cartão que já existe ────────────────────────────────────

let cicloDe = null;

function abrirCiclo(id) {
  const c = app.contas[id];
  cicloDe = id;
  const f = $('f-ciclo').elements;
  $('titulo-ciclo').textContent = c.nome;
  f.fechamento.value = c.diaFechamento ?? '';
  f.vencimento.value = c.diaVencimento ?? '';
  f.limite.value = c.limite ? formatarSimples(c.limite).replace('R$ ', '') : '';
  pintarPagadoras();
  f.pagaCom.value = c.pagaCom ?? '';
  $('dialogo-ciclo').showModal();
  f.fechamento.focus();
}

$('dialogo-ciclo')?.addEventListener('close', async () => {
  const id = cicloDe;
  cicloDe = null;
  if (!id || $('dialogo-ciclo').returnValue !== 'salvar') return;

  const c = app.contas[id];
  const f = $('f-ciclo').elements;
  const novo = {
    diaFechamento: Number(f.fechamento.value) || null,
    diaVencimento: Number(f.vencimento.value) || null,
    limite: deTexto(f.limite.value) || null,
    pagaCom: f.pagaCom.value || null,
  };
  // Só o que mudou: "salvou igual" não é evento.
  const mudou = Object.fromEntries(Object.entries(novo).filter(([k, v]) => (c[k] ?? null) !== v));
  if (!Object.keys(mudou).length) return;
  await estado.aplicarEvento('conta.alterada', { id, ...mudou });
  avisar('');
  await recarregar();
});

$('f-conta')?.elements.tipo.addEventListener('change', mostrarCamposDeCartao);
$('f-conta')?.elements.caixaEm.addEventListener('change', mostrarCamposDeCartao);

// "Nova conta", "Novo cartão", "Novo empréstimo"… — a janela de criar da área.
function abrirNovaConta() {
  $('f-conta').reset();
  $('f-conta').elements.data.value = hoje();
  avisar('');
  mostrarCamposDeCartao();
  pintarPagadoras();
  $('dialogo-nova-conta').showModal();
  $('f-conta').elements.nome.focus();
}
$('b-cancelar-conta')?.addEventListener('click', () => $('dialogo-nova-conta').close());

/** As áreas escolhidas no formulário de criar. */
const areasDaNova = () =>
  [...document.querySelectorAll('[data-area-nova][aria-pressed="true"]')].map((b) => b.dataset.areaNova);

function pintarObrigatoriaNova() {
  const despesa = $('f-categoria').elements.natureza.value === 'despesa';
  $('obrigatoria-nova').hidden = !(despesa && areasDaNova().includes('folha'));
}

$('areas-nova')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-area-nova]');
  if (!b) return;
  const ligado = b.getAttribute('aria-pressed') === 'true';
  // Pelo menos uma: categoria que não aparece em lugar nenhum não serve.
  if (ligado && areasDaNova().length === 1) return;
  b.setAttribute('aria-pressed', String(!ligado));
  pintarObrigatoriaNova();
});

// Natureza em pílulas, como na captura — select para duas opções é pesado, e
// as duas telas falando a mesma língua valem mais que a economia de código.
function pintarPilulas(natureza) {
  $('f-categoria').elements.natureza.value = natureza;
  for (const b of $('f-categoria').querySelectorAll('[data-natureza]')) {
    b.setAttribute('aria-pressed', String(b.dataset.natureza === natureza));
  }
  pintarObrigatoriaNova();
}

$('f-categoria')?.querySelector('.pilulas').addEventListener('click', (e) => {
  const botao = e.target.closest('[data-natureza]');
  if (botao) pintarPilulas(botao.dataset.natureza);
});

// ── utilidades ────────────────────────────────────────────────────────────

function nomeDe(especie, id) {
  return app[especie][id]?.nome ?? '';
}

/** Texto puro, para as frases de aviso — a versão com centavos menores é HTML. */
function formatarSimples(centavos) {
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  const reais = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negativo ? '−' : ''}R$ ${reais},${String(abs % 100).padStart(2, '0')}`;
}

/**
 * O aviso vai para onde se está olhando: a janela de criar, se aberta; a lista
 * da área, numa tela de área; o topo, nas Configurações.
 */
function avisar(mensagem) {
  const el = $('dialogo-nova-conta')?.open ? $('aviso-nova-conta') : AREA_GESTAO ? $('aviso-gestao') : $('aviso');
  if (!el) return;
  el.textContent = mensagem;
  el.hidden = !mensagem;
}

/** Aviso com o botão que desfaz, ao lado da frase. */
function avisarComAcao(mensagem, botaoHTML) {
  const el = $('aviso');
  el.innerHTML = `${escapar(mensagem)} ${botaoHTML}`;
  el.hidden = false;
}

$('aviso')?.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-desfazer-fusao]');
  if (!b) return;
  await estado.aplicarEvento('fusao.desfeita', { id: b.dataset.desfazerFusao });
  avisar('Fusão desfeita: os dois voltaram, cada um com o seu histórico.');
  await recarregar();
});

function escapar(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ── partida ───────────────────────────────────────────────────────────────

for (const [lista, especie] of [
  ['lista-contas', 'contas'],
  ['lista-categorias', 'categorias'],
  ['lista-etiquetas', 'etiquetas'],
  ['lista-detalhes', 'detalhes'],
  ['lista-pessoas', 'pessoas'],
]) {
  if ($(lista)) ligarLista(lista, especie);
}

// A rota manda: tela de área monta a gestão dela; Configurações mostra a aba
// pedida no endereço.
document.addEventListener('app:tela', (e) => {
  montarArea(e.detail.grupo === 'dinheiro' ? AREA_DA_PAGINA[e.detail.tela] ?? null : null);
  if (e.detail.tela === 'configuracoes') mostrarAba(e.detail.sub ?? 'categorias');
});

$('f-conta').elements.data.value = hoje();
await recarregar();
// O que muda em outra parte da página (um lançamento, um contrato) muda o uso
// e os saldos daqui.
estado.aoAplicar(() => recarregar());
