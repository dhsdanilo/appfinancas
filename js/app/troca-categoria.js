// A janela de trocar a categoria (design/04 §2, D37): a mesma para um
// lançamento (escolher já troca) e para os marcados na lista (escolher mostra o
// resumo, e só então troca). E a lista das últimas trocas, para desfazer.

import * as estado from '../core/estado.js';
import { novoId } from '../core/id.js';
import { formatar } from '../core/dinheiro.js';
import { chaveDoNome } from '../core/listas.js';
import { emArvore } from '../core/categorias.js';
import { nomeDaCategoria } from '../core/lancamentos.js';
import { planoDeTroca, naturezaDe, efeitoNaRenda, ultimasTrocas } from '../core/troca-categoria.js';
import { categoriaNaArea } from './areas.js';
import { umaVez } from './uma-vez.js';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;

/** @param {{ aoTrocar: (troca: {id, texto}) => void }} opcoes */
export function criarTrocaDeCategoria({ aoTrocar }) {
  const janela = document.createElement('dialog');
  janela.className = 'dialogo-captura dialogo-troca';
  janela.setAttribute('aria-label', 'Trocar categoria');
  janela.innerHTML = `
    <div class="cabecalho-dialogo"><strong data-t-titulo></strong><button type="button" class="elo" data-t-fechar>fechar</button></div>
    <div class="corpo-troca" data-t-corpo></div>`;
  document.body.append(janela);
  const corpo = janela.querySelector('[data-t-corpo]');
  const titulo = (t) => { janela.querySelector('[data-t-titulo]').textContent = t; };

  let app = null;
  let marcados = [];
  let familia = null;
  let direto = false;
  let destinos = {};
  let ativa = null; // a natureza cuja lista está aberta
  let proximos = true;

  const naturezas = () => ['despesa', 'receita'].filter((x) => marcados.some((l) => naturezaDe(l) === x));
  const plano = (d = destinos) => planoDeTroca(app, marcados, { destinos: d, familia, proximos });

  function abrir(estadoAtual, lista, opcoes = {}) {
    app = estadoAtual;
    marcados = lista;
    familia = opcoes.familia ?? null;
    direto = Boolean(opcoes.direto);
    destinos = {};
    proximos = true;
    ativa = naturezas()[0];
    if (!ativa) return;
    titulo(direto ? 'Trocar categoria' : `Trocar categoria · ${n(marcados.length, 'marcado', 'marcados')}`);
    pintar();
    if (!janela.open) janela.showModal();
    focarBusca();
  }

  // No celular o teclado não sobe sozinho: a lista aparece inteira, e a busca é opcional.
  const focarBusca = () => { if (matchMedia('(pointer: fine)').matches) corpo.querySelector('[data-t-busca]')?.focus(); else corpo.querySelector('.lista-troca')?.focus(); };

  function categoriasDa(natureza) {
    const contas = marcados.filter((l) => naturezaDe(l) === natureza).map((l) => app.contas[l.contaId]);
    return emArvore(app, (c) => !c.arquivada && (c.natureza ?? 'despesa') === natureza && contas.some((k) => categoriaNaArea(c, k)));
  }

  function pintar() {
    corpo.innerHTML = naturezas().map((nat) => {
      const quantos = marcados.filter((l) => naturezaDe(l) === nat).length;
      const rotulo = naturezas().length > 1 ? `<span class="rotulo-troca">${nat === 'receita' ? 'receitas' : 'despesas'} · ${quantos}</span>` : '';
      if (nat !== ativa) {
        return `<div class="escolhida-troca">${rotulo}<strong>${destinos[nat] ? `→ ${esc(nomeDaCategoria(app, destinos[nat]))}` : 'a escolher'}</strong>
          <button type="button" class="elo" data-t-ativa="${nat}">${destinos[nat] ? 'mudar' : 'escolher'}</button></div>`;
      }
      return `${rotulo}
        <input type="text" data-t-busca placeholder="buscar categoria" autocomplete="off" aria-label="Buscar categoria">
        <div class="lista-troca" tabindex="-1" data-t-lista="${nat}"></div>`;
    }).join('') + '<div data-t-resumo></div>';
    pintarLista();
    pintarResumo();
  }

  function pintarLista() {
    const lista = corpo.querySelector('[data-t-lista]');
    if (!lista) return;
    const q = chaveDoNome(corpo.querySelector('[data-t-busca]').value);
    const atuais = new Set(marcados.filter((l) => naturezaDe(l) === ativa).map((l) => l.categoriaId));
    const achadas = categoriasDa(ativa).filter((c) => !q || chaveDoNome(c.nome).includes(q));
    lista.innerHTML = achadas.map((c) => {
      const atual = atuais.size === 1 && atuais.has(c.id) && !marcados.some((l) => l.divisao?.length > 1);
      return `<button type="button" class="${c.raiz === c.id ? '' : 'sub'}" data-t-escolher="${esc(c.id)}"${atual ? ' disabled' : ''}>${esc(q ? c.nome : c.curto)}${atual ? '<small>atual</small>' : ''}</button>`;
    }).join('') || '<p class="vazio-menu">Nenhuma categoria com este nome.</p>';
  }

  /** O que será feito, em poucas linhas, antes de fazer. */
  function pintarResumo() {
    const alvo = corpo.querySelector('[data-t-resumo]');
    // Sem destino ainda, o plano de um destino qualquer já diz se há "próximos".
    const pronto = naturezas().every((x) => destinos[x]);
    const p = plano(pronto ? destinos : Object.fromEntries(naturezas().map((x) => [x, destinos[x] ?? '?'])));
    const caixa = p.series || p.textos
      ? `<label class="proximos-troca"><input type="checkbox" data-t-proximos${proximos ? ' checked' : ''}><span>valer também para os próximos
          <small>${[p.series ? n(p.series, 'conta fixa', 'contas fixas') : '', p.textos ? n(p.textos, 'texto do banco', 'textos do banco') : ''].filter(Boolean).join(' · ')}</small></span></label>` : '';
    if (direto || !pronto || ativa) { alvo.innerHTML = pronto || direto ? caixa : ''; return; }

    const linhas = [];
    if (p.parcelas) linhas.push(`${n(p.parcelas, 'outra parcela vai', 'outras parcelas vão')} junto: a compra muda inteira.`);
    if (p.devolucoes) linhas.push(`${n(p.devolucoes, 'devolução acompanha', 'devoluções acompanham')} a compra.`);
    const futuras = new Set(marcados.filter((l) => l.projetado).map((l) => l.recorrenciaId)).size;
    if (futuras) linhas.push(`${n(futuras, 'conta prevista muda', 'contas previstas mudam')} daqui em diante, sem lançar nada.`);
    if (p.divididas) linhas.push(`${n(p.divididas, 'compra dividida fica', 'compras divididas ficam')} de fora: filtre pela categoria da parte que quer mudar.`);
    const e = efeitoNaRenda(app, p);
    if (e.viraObrigatorio) linhas.push(`<strong>${formatar(e.viraObrigatorio)} saem dos gastos</strong> e passam a descontar da renda (categoria obrigatória).`);
    if (e.viraGasto) linhas.push(`<strong>${formatar(e.viraGasto)} entram nos gastos</strong> e deixam de descontar da renda (categoria obrigatória).`);
    const nada = !p.lancamentos.length && !p.recorrencias.length && !p.regras.length;
    // De onde sai, somado: é a conferência que importa.
    const de = new Map();
    for (const x of p.lancamentos) {
      const l = app.lancamentos[x.id];
      const partes = l.divisao?.length > 1 && familia ? l.divisao.filter((y) => familia.has(y.categoriaId)) : [{ categoriaId: l.categoriaId, valor: l.valor }];
      for (const y of partes) {
        const k = `${nomeDaCategoria(app, y.categoriaId) || 'sem categoria'} → ${nomeDaCategoria(app, destinos[naturezaDe(l)])}`;
        const s = de.get(k) ?? { q: 0, v: 0 };
        s.q += 1; s.v += l.tipo === 'estorno' ? -y.valor : y.valor;
        de.set(k, s);
      }
    }
    alvo.innerHTML = `
      <ul class="resumo-troca">${[...de].map(([k, s]) => `<li><span>${esc(k)}</span><small>${s.q} · ${formatar(s.v)}</small></li>`).join('')}</ul>
      ${linhas.map((x) => `<p class="nota">${x}</p>`).join('')}
      ${nada ? '<p class="nota">Nada a mudar: já estão nela.</p>' : ''}
      ${caixa}
      <div class="acoes-troca"><button type="button" class="principal" data-t-trocar${nada ? ' disabled' : ''}>Trocar</button></div>`;
  }

  const aplicar = umaVez(async () => {
    // O que se confere é o de agora: a sincronização pode ter mexido no meio.
    app = await estado.calcular();
    marcados = marcados.map((l) => (l.projetado ? l : app.lancamentos[l.id])).filter((l) => l && !l.removido);
    const p = plano();
    janela.close();
    if (!p.lancamentos.length && !p.recorrencias.length && !p.regras.length) return;
    const id = novoId('troca');
    const para = naturezas().map((x) => nomeDaCategoria(app, destinos[x])).join(' e ');
    await estado.aplicarEvento('categoria.trocada', {
      id, destinos, lancamentos: p.lancamentos, recorrencias: p.recorrencias, regras: p.regras,
    });
    const oque = p.lancamentos.length ? n(p.lancamentos.length, 'lançamento foi', 'lançamentos foram') : n(p.recorrencias.length, 'conta prevista foi', 'contas previstas foram');
    aoTrocar({ id, texto: `${oque} para ${para}.` });
  });

  corpo.addEventListener('input', (e) => { if (e.target.matches('[data-t-busca]')) pintarLista(); });
  corpo.addEventListener('change', (e) => {
    if (!e.target.matches('[data-t-proximos]')) return;
    proximos = e.target.checked;
    if (!direto) pintarResumo();
  });
  corpo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-t-busca]')) return;
    e.preventDefault();
    // Enter escolhe quando a busca deixou uma só, ou a primeira do que se digitou.
    if (e.target.value.trim()) corpo.querySelector('[data-t-escolher]:not(:disabled)')?.click();
  });
  janela.addEventListener('click', async (e) => {
    if (e.target === janela || e.target.closest('[data-t-fechar]')) return janela.close();
    const escolher = e.target.closest('[data-t-escolher]');
    if (escolher) {
      destinos = { ...destinos, [ativa]: escolher.dataset.tEscolher };
      if (direto) return aplicar();
      ativa = naturezas().find((x) => !destinos[x]) ?? null;
      pintar();
      return ativa ? focarBusca() : corpo.querySelector('[data-t-trocar]')?.focus();
    }
    const outra = e.target.closest('[data-t-ativa]');
    if (outra) { ativa = outra.dataset.tAtiva; pintar(); return focarBusca(); }
    if (e.target.closest('[data-t-trocar]')) return aplicar();
    const desfaz = e.target.closest('[data-t-desfazer]');
    if (desfaz) {
      desfaz.disabled = true;
      await desfazer(desfaz.dataset.tDesfazer);
      return mostrarUltimas(await estado.calcular());
    }
  });

  const desfazer = (id) => estado.aplicarEvento('troca.desfeita', { id });

  /** As últimas trocas, cada uma com o seu desfazer. */
  function mostrarUltimas(estadoAtual) {
    app = estadoAtual;
    titulo('Últimas trocas');
    const quando = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const lista = ultimasTrocas(app);
    corpo.innerHTML = lista.length
      ? `<ul class="resumo-troca">${lista.map((t) => `<li><span>${esc([...new Set(Object.values(t.destinos))].map((id) => nomeDaCategoria(app, id) || 'categoria apagada').join(' e '))}
          <small>${t.lancamentos.length ? n(t.lancamentos.length, 'lançamento', 'lançamentos') : 'conta prevista'}${t.quando ? ` · ${quando.format(new Date(t.quando))}` : ''}</small></span>
          ${t.desfeita ? '<small>desfeita</small>' : `<button type="button" class="elo" data-t-desfazer="${esc(t.id)}">desfazer</button>`}</li>`).join('')}</ul>
        <p class="nota">O que você mudou depois da troca fica como está.</p>`
      : '<p class="vazio">Nenhuma troca ainda.</p>';
    if (!janela.open) janela.showModal();
  }

  return { abrir, mostrarUltimas, desfazer };
}
