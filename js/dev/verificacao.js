// Suíte de verificação da fundação.
//
// Roda no navegador, contra um banco PRÓPRIO ('appfinancas-teste'), porque
// apaga tudo que toca. O banco de verdade não é encostado.
//
// O teste mais importante daqui é "cache == recálculo do zero": se esses dois
// resultados divergirem, o estado consolidado está mentindo, e todo o resto do
// app passa a mentir junto.

import * as dinheiro from '../core/dinheiro.js';
import * as db from '../core/db.js';
import * as log from '../core/log.js';
import * as estado from '../core/estado.js';
import { promover, ErroDeFormato } from '../core/formato.js';
import * as lanc from '../core/lancamentos.js';
import * as listas from '../core/listas.js';
import * as cripto from '../core/cripto.js';
import * as sincronia from '../core/sincronia.js';
import { VERSAO_ESTADO } from '../core/redutores.js';
import * as cartao from '../core/cartao.js';
import * as previsto from '../core/previsto.js';
import * as cofrinho from '../core/cofrinho.js';
import * as mesDaConta from '../core/mes-da-conta.js';
import * as cotacoes from '../core/cotacoes.js';
import * as repasse from '../core/repasse.js';
import * as datas from '../core/datas.js';
import * as pendencias from '../core/pendencias.js';
import { categoriaNaArea, areasParaConta } from '../app/areas.js';
import * as holerite from '../core/holerite.js';
import * as divida from '../core/divida.js';
import * as energia from '../core/energia.js';
import * as compromissoEnergia from '../core/energia-envelope.js';
import * as contratoPuro from '../core/contrato.js';
import * as investimentos from '../core/investimentos.js';
import * as envelopes from '../core/envelopes.js';
import * as relatorios from '../core/relatorios.js';
import * as automaticas from '../core/automaticas.js';
import * as importar from '../core/importar.js';
import * as explorar from '../core/explorar.js';
import * as exportar from '../core/exportar.js';
import * as ir from '../core/ir-venda.js';
import * as copia from '../core/copia.js';
import * as avisos from '../core/avisos.js';
import * as icones from '../core/icones-conta.js';
import * as parcelas from '../core/parcelas.js';
import * as pin from '../core/pin.js';
import * as sugestao from '../core/sugestao-etiquetas.js';
import * as classes from '../core/classes.js';
import * as pendencia from '../core/pendencia.js';
import * as cats from '../core/categorias.js';
import { planoDeTroca, efeitoNaRenda, podeTrocar, ultimasTrocas } from '../core/troca-categoria.js';

const BANCO_DE_TESTE = 'appfinancas-teste';

// ── mini arcabouço ────────────────────────────────────────────────────────

class Falha extends Error {}

function igual(obtido, esperado, nota = '') {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a !== b) throw new Falha(`${nota}\n  obtido:   ${a}\n  esperado: ${b}`);
}

function verdade(valor, nota = '') {
  if (!valor) throw new Falha(nota || 'esperava verdadeiro');
}

async function lanca(fn, Tipo, nota = '') {
  try {
    await fn();
  } catch (e) {
    if (Tipo && !(e instanceof Tipo)) {
      throw new Falha(`${nota}: lançou ${e.name}, esperava ${Tipo.name}`);
    }
    return e;
  }
  throw new Falha(nota || 'esperava que lançasse, e não lançou');
}

// ── casos ─────────────────────────────────────────────────────────────────

const casos = [];
const caso = (grupo, nome, fn) => casos.push({ grupo, nome, fn });

// dinheiro ─────────────────────────────────────────────────────────────────

caso('dinheiro', 'entrada estilo calculadora', () => {
  let v = 0;
  for (const d of '12740') v = dinheiro.acrescentarDigito(v, d);
  igual(v, 12740, 'digitar 1-2-7-4-0 deve dar R$ 127,40');
  igual(dinheiro.removerDigito(v), 1274);
  igual(dinheiro.deDigitos('R$ 1.274,0'), 12740, 'ignora tudo que não é dígito');
});

caso('dinheiro', 'texto humano para centavos', () => {
  igual(dinheiro.deTexto('1.234,56'), 123456);
  igual(dinheiro.deTexto('1234.56'), 123456);
  igual(dinheiro.deTexto('1234'), 123400, 'sem decimal = reais inteiros');
  igual(dinheiro.deTexto('12,5'), 1250, 'um decimal vira dois');
  igual(dinheiro.deTexto('-5,55'), -555);
  igual(dinheiro.deTexto('−241,90'), -24190, 'o menos que o próprio app escreve (−) é negativo: editar uma conta no vermelho não vira positivo');
  igual(dinheiro.deTexto(dinheiro.formatar(-24190, { comPrefixo: false })), -24190, 'o que o app mostra, ele lê de volta');
  igual(dinheiro.deTexto(''), 0);
  igual(dinheiro.deTexto('1.500'), 150000, 'ponto com três dígitos depois é milhar: R$ 1.500 não pode virar R$ 1,50');
  igual(dinheiro.deTexto('5.000'), 500000);
  igual(dinheiro.deTexto('1.234.567'), 123456700);
  igual(dinheiro.deTexto('-1.500'), -150000);
  igual(dinheiro.deTexto('12.50'), 1250, 'dois dígitos depois do ponto continuam sendo centavos');
  igual(dinheiro.deTexto('1.5'), 150);
});

caso('dinheiro', 'sempre vírgula, dois dígitos e milhar', () => {
  igual(dinheiro.formatar(184250), 'R$ 1.842,50');
  igual(dinheiro.formatar(100), 'R$ 1,00', 'nunca "R$ 1"');
  igual(dinheiro.formatar(5), 'R$ 0,05');
  igual(dinheiro.formatar(-3060), '−R$ 30,60', 'negativo com sinal explícito');
  igual(dinheiro.formatar(100000000), 'R$ 1.000.000,00');
  igual(dinheiro.formatarEstimado(28700), '~R$ 287,00', 'estimativa leva ~');
});

caso('dinheiro', 'partes separadas para a tela', () => {
  igual(dinheiro.partes(184250), {
    negativo: false, sinal: '', reais: '1.842', centavos: '50',
  });
  igual(dinheiro.partes(5).centavos, '05', 'centavos sempre com dois dígitos');
});

caso('dinheiro', 'rateio nunca perde nem inventa centavo', () => {
  // O caso clássico: dividir 100 por 3.
  const r = dinheiro.ratear(100, [1, 1, 1]);
  igual(dinheiro.somar(r), 100, 'a soma tem de ser exatamente o total');
  igual(r, [34, 33, 33]);

  // Pesos desiguais, total ímpar, muitos participantes.
  for (const total of [1, 7, 101, 99999, 1234567]) {
    for (const pesos of [[1, 2], [3, 3, 3], [1, 1, 1, 1, 1, 1, 1], [8400, 1200, 3200, 4800]]) {
      const parts = dinheiro.ratear(total, pesos);
      igual(dinheiro.somar(parts), total, `ratear(${total}, [${pesos}]) deve fechar`);
      verdade(parts.every((p) => p >= 0), 'nenhuma parte pode ser negativa');
    }
  }
  igual(dinheiro.ratear(500, [0, 0]), [0, 0], 'pesos zerados não explodem');
});

caso('dinheiro', 'zero não é lançável', () => {
  verdade(!dinheiro.valorLancavel(0));
  verdade(!dinheiro.valorLancavel(-100));
  verdade(!dinheiro.valorLancavel(10.5), 'centavo fracionário não existe');
  verdade(dinheiro.valorLancavel(1));
});

// formato ──────────────────────────────────────────────────────────────────

caso('formato', 'evento na versão atual passa intacto', () => {
  const ev = { id: 'ev_1', v: 1, tipo: 'teste', dados: { a: 1 } };
  igual(promover(ev, { ate: 1 }), ev);
});

caso('formato', 'promove em cadeia, 1 → 2 → 3', () => {
  const tabela = {
    1: (ev) => ({ ...ev, v: 2, dados: { ...ev.dados, veioDa1: true } }),
    2: (ev) => ({ ...ev, v: 3, dados: { ...ev.dados, veioDa2: true } }),
  };
  const fora = promover({ id: 'ev_1', v: 1, dados: {} }, { migracoes: tabela, ate: 3 });
  igual(fora.v, 3);
  igual(fora.dados, { veioDa1: true, veioDa2: true }, 'as duas migrações rodaram, em ordem');
});

caso('formato', 'evento mais novo que o app é erro claro, não chute', async () => {
  const e = await lanca(
    () => promover({ id: 'ev_1', v: 9, dados: {} }, { ate: 1 }),
    ErroDeFormato,
    'formato futuro'
  );
  verdade(/formato 9/.test(e.message), 'a mensagem tem de dizer qual versão');
});

caso('formato', 'migração faltando é erro, não silêncio', async () => {
  await lanca(
    () => promover({ id: 'ev_1', v: 1, dados: {} }, { migracoes: {}, ate: 2 }),
    ErroDeFormato,
    'sem a migração 1→2'
  );
});

// log ──────────────────────────────────────────────────────────────────────

caso('log', 'sequência e relógio lógico só crescem', async () => {
  await limpar();
  await log.registrarAparelho('PC de teste');

  const a = await log.registrar('pessoa.criada', { id: 'p1', nome: 'Maria' });
  const b = await log.registrar('pessoa.criada', { id: 'p2', nome: 'João' });

  igual(a.seq, 1);
  igual(b.seq, 2, 'seq do aparelho incrementa');
  verdade(b.lc > a.lc, 'relógio lógico cresce');
  igual(a.ap, 'pc-de-teste', 'id do aparelho vem do nome, em slug');
  igual(a.v, 1, 'todo evento carrega a versão do formato');
});

caso('log', 'ordem canônica é (lc, aparelho), não horário', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  // Eventos de outro aparelho, com horário EMBARALHADO de propósito:
  // relógio de celular erra, e a ordem não pode depender dele.
  await log.absorver([
    { id: 'x1', ap: 'celular', seq: 1, lc: 3, t: '2030-01-01T00:00:00Z', v: 1, tipo: 'pessoa.criada', dados: { id: 'p3', nome: 'C' } },
    { id: 'x2', ap: 'celular', seq: 2, lc: 1, t: '2020-01-01T00:00:00Z', v: 1, tipo: 'pessoa.criada', dados: { id: 'p1', nome: 'A' } },
    { id: 'x3', ap: 'celular', seq: 3, lc: 2, t: '2025-01-01T00:00:00Z', v: 1, tipo: 'pessoa.criada', dados: { id: 'p2', nome: 'B' } },
  ]);

  const lidos = await log.ler();
  igual(lidos.map((e) => e.lc), [1, 2, 3], 'ordena por relógio lógico');
  igual(lidos.map((e) => e.dados.nome), ['A', 'B', 'C']);
});

caso('log', 'absorver o mesmo evento duas vezes não muda nada', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const lote = [
    { id: 'y1', ap: 'outro', seq: 1, lc: 1, t: '2026-01-01T00:00:00Z', v: 1, tipo: 'pessoa.criada', dados: { id: 'p1', nome: 'A' } },
  ];

  const primeira = await log.absorver(lote);
  const segunda = await log.absorver(lote);

  igual(primeira.novos, 1);
  igual(segunda.novos, 0, 'idempotente: sincronizar de novo é inofensivo');
  igual(await log.contar(), 1);
});

caso('log', 'relógio local sobe ao receber de fora', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await log.absorver([
    { id: 'z1', ap: 'outro', seq: 1, lc: 500, t: '2026-01-01T00:00:00Z', v: 1, tipo: 'pessoa.criada', dados: { id: 'p1', nome: 'A' } },
  ]);
  const meu = await log.registrar('pessoa.criada', { id: 'p2', nome: 'B' });
  verdade(meu.lc > 500, `lc local devia passar de 500, veio ${meu.lc}`);
});

caso('log', 'escritas simultâneas não colidem', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  // Dois toques rápidos no botão de lançar, ou um lançamento enquanto a
  // sincronização absorve: sem fila, estes disputariam o mesmo seq e o mesmo lc.
  const quantos = 20;
  const eventos = await Promise.all(
    Array.from({ length: quantos }, (_, i) =>
      log.registrar('conta.criada', { id: `c${i}`, nome: `Conta ${i}`, tipo: 'corrente' })
    )
  );

  igual(eventos.length, quantos);
  igual(await log.contar(), quantos, 'nenhum evento se perdeu');

  const seqs = eventos.map((e) => e.seq).sort((a, b) => a - b);
  igual(seqs, Array.from({ length: quantos }, (_, i) => i + 1), 'seq de 1 a 20, sem repetir');

  const lcs = new Set(eventos.map((e) => e.lc));
  igual(lcs.size, quantos, 'cada evento com relógio lógico próprio');

  const e = await estado.calcular();
  igual(Object.keys(e.contas).length, quantos, 'e todas as contas existem no estado');
});

// criptografia ─────────────────────────────────────────────────────────────

caso('cripto', 'o que sobe volta igual, e a frase errada não abre', async () => {
  const sal = cripto.novoSal();
  const chave = await cripto.derivarChave('a frase da casa', sal);

  const linha = JSON.stringify({ tipo: 'lancamento.registrado', valor: 12740, nome: 'Feira · açaí' });
  const cifrada = await cripto.cifrar(chave, linha);

  verdade(!cifrada.includes('12740'), 'o valor não pode aparecer no que sobe');
  verdade(!cifrada.includes('lancamento'), 'nem o tipo do evento');
  igual(await cripto.decifrar(chave, cifrada), linha, 'e volta byte a byte, com acento e tudo');

  const outra = await cripto.derivarChave('a frase errada', sal);
  await lanca(() => cripto.decifrar(outra, cifrada), null,
    'frase errada tem de FALHAR, nunca devolver lixo em silêncio');
});

caso('cripto', 'o selo detecta a frase errada antes de qualquer dado', async () => {
  const sal = cripto.novoSal();
  const certa = await cripto.derivarChave('frase certa', sal);
  const errada = await cripto.derivarChave('frase errada', sal);
  const selo = await cripto.criarSelo(certa);

  verdade(await cripto.seloConfere(certa, selo), 'a frase certa abre o selo');
  verdade(!(await cripto.seloConfere(errada, selo)),
    'a errada não abre — e o app avisa antes de tentar ler o histórico');
});

caso('cripto', 'cada linha tem nonce próprio: o mesmo texto nunca sobe igual', async () => {
  const chave = await cripto.derivarChave('frase', cripto.novoSal());
  const a = await cripto.cifrar(chave, 'mesma linha');
  const b = await cripto.cifrar(chave, 'mesma linha');

  verdade(a !== b, 'duas cifras iguais entregariam que o lançamento se repetiu');
  igual(await cripto.decifrar(chave, a), 'mesma linha');
  igual(await cripto.decifrar(chave, b), 'mesma linha');
});

caso('cripto', 'o mesmo sal e a mesma frase dão a mesma chave em qualquer aparelho', async () => {
  const sal = cripto.novoSal();
  const noPc = await cripto.derivarChave('frase da casa', sal);
  const noCelular = await cripto.derivarChave('frase da casa', sal);

  const cifradaNoPc = await cripto.cifrar(noPc, 'lançado no PC');
  igual(await cripto.decifrar(noCelular, cifradaNoPc), 'lançado no PC',
    'sem isto, um aparelho não leria o que o outro escreveu');
});

// sincronização ────────────────────────────────────────────────────────────
//
// O repositório é falso, de memória: o que se testa aqui é o ciclo, não a rede.
// Mesmo assim ele cobra o sha como o GitHub cobra, para o envio não passar por
// cima do que já está lá.

function repositorioFalso({ privado = true } = {}) {
  const arquivos = new Map();
  let n = 0;
  return {
    repo: 'teste/dados',
    arquivos,
    async informacoes() {
      return { privado, ramo: 'main' };
    },
    async listar(pasta) {
      return [...arquivos.entries()]
        .filter(([caminho]) => caminho.startsWith(pasta + '/'))
        .map(([caminho, v]) => ({ nome: caminho.slice(pasta.length + 1), caminho, sha: v.sha }));
    },
    async ler(caminho) {
      const a = arquivos.get(caminho);
      return a ? { texto: a.texto, sha: a.sha } : null;
    },
    async gravar(caminho, texto, { sha = null }) {
      const atual = arquivos.get(caminho);
      if (atual && atual.sha !== sha) throw new Falha('gravou sem o sha certo: passaria por cima');
      n += 1;
      arquivos.set(caminho, { texto, sha: 'sha' + n });
      return { sha: 'sha' + n };
    },
  };
}

const ACESSO = { repo: 'teste/dados', token: 'token-de-teste', frase: 'a frase da casa' };

async function lancarAlgo() {
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: null });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', valor: 12740, contaId: 'c1', categoriaId: 'k1',
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
}

caso('sincronia', '★ o que o PC lança chega no celular, e o que sobe é ilegível', async () => {
  const nuvem = repositorioFalso();

  // ── o PC
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  const pareado = await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  verdade(pareado.primeiro, 'o primeiro aparelho cria o sal e o selo');
  const ida = await sincronia.sincronizar({ cliente: nuvem });
  igual(ida.enviados, 3, 'os três eventos do PC subiram');

  const subiu = nuvem.arquivos.get('log/pc.ndjson').texto;
  verdade(!subiu.includes('Supermercado'), 'o nome da categoria não pode estar legível lá');
  verdade(!subiu.includes('12740'), 'nem o valor');
  verdade(!subiu.includes('lancamento.registrado'), 'nem o tipo do evento');

  // ── o celular, que nunca viu nada disto
  await limpar();
  await sincronia.parear({ ...ACESSO, aparelho: 'celular' }, { cliente: nuvem });
  const volta = await sincronia.sincronizar({ cliente: nuvem });
  igual(volta.recebidos, 3, 'o celular absorveu os três');

  const e = await estado.calcular();
  igual(e.contas.c1.nome, 'Banco');
  igual(lanc.saldoReal(e, 'c1'), 87260, 'e o saldo bate com o do PC: 100.000 − 12.740');
});

caso('sincronia', 'sincronizar de novo não duplica nada', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });

  await sincronia.sincronizar({ cliente: nuvem });
  const segunda = await sincronia.sincronizar({ cliente: nuvem });
  igual(segunda.enviados, 0, 'o que já subiu não sobe de novo');

  const QUEBRA = String.fromCharCode(10);
  const linhas = nuvem.arquivos.get('log/pc.ndjson').texto.trim().split(QUEBRA);
  igual(linhas.length, 3, 'e o arquivo continua com três linhas');
});

caso('sincronia', '★ repositório PÚBLICO: nada sobe, e o aviso é grave', async () => {
  const nuvem = repositorioFalso({ privado: false });
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();

  const erro = await lanca(
    () => sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem }),
    sincronia.ErroDeSincronia,
    'parear com repositório público tem de falhar'
  );
  verdade(erro.grave, 'e falhar como alerta GRAVE — é o pior cenário do projeto');
  igual(nuvem.arquivos.size, 0, 'nenhum byte foi enviado');
});

caso('sincronia', 'frase errada não pareia, e não encosta no que está lá', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  await sincronia.sincronizar({ cliente: nuvem });
  const antes = nuvem.arquivos.get('log/pc.ndjson').texto;

  await limpar();
  await lanca(
    () => sincronia.parear({ ...ACESSO, frase: 'frase errada', aparelho: 'celular' }, { cliente: nuvem }),
    sincronia.ErroDeSincronia,
    'frase que não bate com o selo tem de ser recusada'
  );
  igual(nuvem.arquivos.get('log/pc.ndjson').texto, antes, 'e o arquivo do outro aparelho fica intacto');
});

caso('sincronia', 'esquecer o aparelho apaga o token e a chave', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  verdade(await sincronia.configuracao(), 'pareado');

  await sincronia.esquecerAparelho();
  igual(await sincronia.configuracao(), null, 'nada de token guardado');
  await lanca(() => sincronia.sincronizar({ cliente: nuvem }), sincronia.ErroDeSincronia,
    'e sincronizar passa a pedir pareamento de novo');
});

caso('sincronia', '★ dois aparelhos com o mesmo nome não dividem o arquivo', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('Celular');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'Celular' }, { cliente: nuvem });
  await sincronia.sincronizar({ cliente: nuvem });
  const doPrimeiro = nuvem.arquivos.get('log/celular.ndjson').texto;

  // O segundo celular, com o nome que o app sugere.
  await limpar();
  await log.registrarAparelho('Celular');
  await estado.aplicarEvento('pessoa.criada', { id: 'p9', nome: 'Maria' });
  const pareado = await sincronia.parear({ ...ACESSO, aparelho: 'Celular' }, { cliente: nuvem });
  igual(pareado.aparelho, 'celular-2', 'o nome já estava em uso: ganha outro');
  verdade(pareado.nomeOcupado, 'e a tela pode dizer isso');
  const r = await sincronia.sincronizar({ cliente: nuvem });
  igual(r.recebidos, 3, 'recebe o que o primeiro lançou');
  igual(r.enviados, 1, 'e o seu sobe no arquivo dele');
  igual(nuvem.arquivos.get('log/celular.ndjson').texto, doPrimeiro, 'o arquivo do primeiro ficou intacto');
  igual((await estado.calcular()).pessoas.p9.nome, 'Maria', 'o que ele lançou antes de parear continua');
});

caso('sincronia', '★ o que se lançou antes de parear sobe, mesmo com outro nome', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('Celular');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'Celular da Maria' }, { cliente: nuvem });
  const r = await sincronia.sincronizar({ cliente: nuvem });
  igual(r.enviados, 3, 'os três eventos de antes do pareamento subiram');
  igual(nuvem.arquivos.get('log/celular-da-maria.ndjson').texto.trim().split(String.fromCharCode(10)).length, 3);
  igual(lanc.saldoReal(await estado.calcular(), 'c1'), 87260, 'e nada mudou nos números');
});

caso('sincronia', '★ celular reinstalado com o mesmo nome recupera o histórico e não perde o novo', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  await sincronia.sincronizar({ cliente: nuvem });

  // Dados limpos: começa do zero e lança uma coisa antes de parear de novo.
  await limpar();
  await log.registrarAparelho('pc');
  await estado.aplicarEvento('pessoa.criada', { id: 'p9', nome: 'Maria' });
  const pareado = await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  igual(pareado.aparelho, 'pc-2');
  const r = await sincronia.sincronizar({ cliente: nuvem });
  igual(r.recebidos, 3, 'o histórico antigo voltou');
  igual(r.enviados, 1, 'e o lançamento novo subiu');
  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'c1'), 87260);
  igual(e.pessoas.p9.nome, 'Maria');
});

caso('sincronia', 'parear de novo o mesmo aparelho continua no mesmo arquivo', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  await sincronia.sincronizar({ cliente: nuvem });
  await sincronia.esquecerAparelho();

  const pareado = await sincronia.parear({ ...ACESSO, aparelho: 'Computador' }, { cliente: nuvem });
  igual(pareado.aparelho, 'pc', 'os eventos dele já estão em pc.ndjson: fica lá');
  await estado.aplicarEvento('pessoa.criada', { id: 'p9', nome: 'Maria' });
  const r = await sincronia.sincronizar({ cliente: nuvem });
  igual(r.enviados, 1);
  igual(nuvem.arquivos.size, 2, 'só o sincronia.json e o pc.ndjson');
});

caso('sincronia', '★ arquivo que não bate com o aparelho: nada sobe, e o aviso é grave', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  await sincronia.sincronizar({ cliente: nuvem });
  const deOutro = nuvem.arquivos.get('log/pc.ndjson');
  nuvem.arquivos.delete('log/pc.ndjson');

  // Outro aparelho, pareado como "pc" quando o arquivo não estava lá.
  await limpar();
  await log.registrarAparelho('pc');
  await estado.aplicarEvento('pessoa.criada', { id: 'p9', nome: 'Maria' });
  await sincronia.parear({ ...ACESSO, aparelho: 'pc' }, { cliente: nuvem });
  nuvem.arquivos.set('log/pc.ndjson', deOutro);

  const erro = await lanca(() => sincronia.sincronizar({ cliente: nuvem }), sincronia.ErroDeSincronia,
    'enviar contando linhas de outro aparelho perderia eventos');
  verdade(erro.grave, 'e é aviso grave');
  igual(nuvem.arquivos.get('log/pc.ndjson').texto, deOutro.texto, 'o arquivo ficou intacto');
});

caso('sincronia', 'eventos que ficaram com um id antigo aparecem e sobem quando ele pede', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lancarAlgo();
  // Uma versão antiga trocava o id ao parear e deixava estes para trás.
  await db.gravarMeta('aparelho', { id: 'computador', nome: 'Computador', criadoEm: '2026-01-01' });
  await sincronia.parear({ ...ACESSO, aparelho: 'Computador' }, { cliente: nuvem });
  const r = await sincronia.sincronizar({ cliente: nuvem });
  igual(r.enviados, 0);
  igual(await sincronia.orfaos(), { pc: 3 }, 'os três ficaram para trás, e o app sabe');

  const depois = await sincronia.enviarOrfaos({ cliente: nuvem });
  igual(depois.enviados, 3, 'subiram no arquivo do aparelho');
  igual(await sincronia.orfaos(), {});
  igual(lanc.saldoReal(await estado.calcular(), 'c1'), 87260, 'os números daqui não mudaram');
});

// estado ───────────────────────────────────────────────────────────────────

caso('estado', 'eventos viram estado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  await estado.aplicarEvento('pessoa.criada', { id: 'p1', nome: 'Maria' });
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Banco', tipo: 'corrente', titular: 'p1',
    saldoInicial: 491050, dataInicial: '2026-10-01',
  });
  await estado.aplicarEvento('conta.alterada', { id: 'c1', nome: 'Banco da Maria' });

  const e = await estado.calcular();
  igual(e.pessoas.p1.nome, 'Maria');
  igual(e.contas.c1.nome, 'Banco da Maria', 'a edição posterior venceu');
  igual(e.contas.c1.saldoInicial, 491050);
  igual(e.contas.c1.arquivada, false);
});

caso('estado', 'remoção é evento, não ausência de dado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Carteira', tipo: 'especie' });
  await estado.aplicarEvento('conta.removida', { id: 'c1' });

  const e = await estado.calcular();
  igual(e.contas.c1, undefined, 'a conta saiu do estado');
  igual(await log.contar(), 2, 'mas os dois eventos continuam no registro');

  const refeito = await estado.recalcular();
  igual(refeito.contas.c1, undefined, 'e ela não ressuscita no recálculo');
});

caso('estado', 'toda gravação avisa quem está ouvindo', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  const motivos = [];
  const parar = estado.aoAplicar((motivo) => motivos.push(motivo));

  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: null });
  await estado.aplicarEvento('categoria.alterada', { id: 'k1', nome: 'Mercado' });
  igual(motivos, ['local', 'local'], 'é por este aviso que a sincronização acontece sozinha');

  parar();
  await estado.aplicarEvento('categoria.arquivada', { id: 'k1' });
  igual(motivos.length, 2, 'e quem sai de cena para de ser avisado');
});

caso('estado', '★ cache e recálculo do zero dão o MESMO resultado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  await estado.aplicarEvento('pessoa.criada', { id: 'p1', nome: 'Maria' });
  await estado.aplicarEvento('pessoa.criada', { id: 'p2', nome: 'João' });
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', titular: 'p1' });
  await estado.aplicarEvento('conta.criada', { id: 'c2', nome: 'Tesouro', tipo: 'investimento', titular: 'p1', risco: 'baixo' });
  await estado.aplicarEvento('conta.criada', { id: 'c3', nome: 'Carteira', tipo: 'especie', titular: 'p2' });
  await estado.aplicarEvento('conta.arquivada', { id: 'c3', arquivada: true });
  await estado.aplicarEvento('conta.alterada', { id: 'c2', liquidez: 1 });

  const comCache = limpo(await estado.calcular());
  const doZero = limpo(await estado.recalcular());

  igual(comCache, doZero, 'se estes dois divergirem, o cache está mentindo');
});

caso('estado', 'cache é descartável: apagar e refazer não perde nada', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Outro banco', tipo: 'corrente' });

  const antes = limpo(await estado.calcular());
  await db.limparConsolidado();
  estado.invalidarMemoria();
  const depois = limpo(await estado.calcular());

  igual(depois, antes);
});

caso('estado', 'sobrevive a fechar e reabrir', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Caixa', tipo: 'corrente', saldoInicial: 100000 });
  const antes = limpo(await estado.calcular());

  // Simula o app fechando: tudo que estava em memória vai embora, e a próxima
  // leitura tem de sair exclusivamente do IndexedDB.
  estado.invalidarMemoria();
  db.usarBanco(BANCO_DE_TESTE);

  const depois = limpo(await estado.calcular());
  igual(depois, antes, 'o estado tem de vir inteiro do disco');
  igual(depois.contas.c1.saldoInicial, 100000);
});

caso('estado', 'evento atrasado da sincronização força recálculo', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');

  // Primeiro, o relógio local sobe por causa de um evento vindo de fora (lc 5).
  await estado.absorverEventos([
    { id: 'remoto5', ap: 'celular', seq: 1, lc: 5, t: '2026-01-01T00:00:00Z', v: 1,
      tipo: 'conta.criada', dados: { id: 'c5', nome: 'Veio de fora', tipo: 'corrente' } },
  ]);
  // Agora um evento local, que nasce depois (lc 6).
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Primeira', tipo: 'corrente' });
  const consolidado = await estado.calcular();
  verdade(consolidado.ateLc >= 6, `ateLc devia ser 6 ou mais, veio ${consolidado.ateLc}`);

  // Só então chega o atrasado, com lc 3 — menor que o já consolidado. É o caso
  // dos dois aparelhos offline no mesmo dia: a ordem muda, o cache não serve.
  const r = await estado.absorverEventos([
    { id: 'atrasado', ap: 'celular', seq: 2, lc: 3, t: '2026-01-01T00:00:00Z', v: 1,
      tipo: 'conta.criada', dados: { id: 'c0', nome: 'Chegou atrasada', tipo: 'especie' } },
  ]);

  verdade(r.recalculado, 'devia ter recalculado do zero');
  igual(r.estado.contas.c0.nome, 'Chegou atrasada');
  igual(r.estado.contas.c1.nome, 'Primeira', 'e o que já existia continua lá');

  // E a ordem final tem de ser por lc: 3, 5, 6.
  const ordem = (await log.ler()).map((e) => e.lc);
  igual(ordem, [3, 5, 6], 'o atrasado entrou no lugar certo da fila');
});

caso('estado', 'tipo de evento desconhecido é contado, não derruba o app', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await log.absorver([
    { id: 'w1', ap: 'futuro', seq: 1, lc: 1, t: '2026-01-01T00:00:00Z', v: 1,
      tipo: 'coisa.que.ainda.nao.existe', dados: {} },
  ]);

  const e = await estado.calcular();
  igual(e.desconhecidos['coisa.que.ainda.nao.existe'], 1, 'fica visível em vez de sumir');
});

// lançamento ───────────────────────────────────────────────────────────────

caso('lançamento', 'o estado vem da confirmação e da data, nunca de um campo', () => {
  const dia = '2027-03-15';
  const em = (confirmado, dataCaixa) => lanc.estadoDoLancamento({ confirmado, dataCaixa }, dia);

  igual(em(true, '2027-03-15'), 'realizado');
  igual(em(true, '2027-01-02'), 'realizado', 'confirmado é realizado em qualquer data');
  igual(em(false, '2027-04-10'), 'previsto', 'data futura e não confirmado');
  igual(em(false, '2027-03-10'), 'vencido', 'passou da data e ninguém confirmou');
  igual(em(false, '2027-03-15'), 'vencido', 'vence hoje e não foi confirmado');
});

caso('lançamento', 'confirmado nasce da origem e da data', () => {
  const dia = '2027-03-15';
  verdade(lanc.nasceConfirmado({ manual: true, dataCaixa: '2027-03-15' }, dia), 'manual hoje');
  verdade(lanc.nasceConfirmado({ manual: true, dataCaixa: '2027-03-14' }, dia), 'manual ontem');
  verdade(!lanc.nasceConfirmado({ manual: true, dataCaixa: '2027-03-20' }, dia),
    'manual com data futura é compromisso, não gasto');
  verdade(!lanc.nasceConfirmado({ manual: false, dataCaixa: '2027-03-01' }, dia),
    'recorrência nasce não confirmada mesmo com data passada');
});

caso('lançamento', 'saldo real conta só o que se moveu', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000,
  });
  const comum = { tipo: 'despesa', contaId: 'c1', dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10' };

  await estado.aplicarEvento('lancamento.registrado', { id: 'l1', ...comum, valor: 25000, confirmado: true });
  await estado.aplicarEvento('lancamento.registrado', { id: 'l2', ...comum, valor: 90000, confirmado: false });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l3', tipo: 'receita', contaId: 'c1', valor: 5000,
    dataCompetencia: '2027-03-11', dataCaixa: '2027-03-11', confirmado: true,
  });

  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'c1'), 80000,
    '100.000 − 25.000 + 5.000. O previsto de 90.000 NÃO entra: o saldo real é o que bate com o banco');
});

caso('lançamento', 'remover é marcar, e o saldo volta', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', contaId: 'c1', valor: 25000,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.removido', { id: 'l1' });

  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'c1'), 100000, 'o saldo voltou');
  igual(lanc.visiveis(e).length, 0, 'sumiu da lista');
  verdade(e.lancamentos.l1.removido, 'mas continua no estado, marcado — senão a sincronização o ressuscita');
});

caso('lançamento', 'corrigir grava só o que mudou', () => {
  const l = {
    id: 'l1', tipo: 'despesa', valor: 12740, categoriaId: 'k1', contaId: 'c1',
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', dataVencimento: '2027-03-10',
    confirmado: true,
  };
  const pedido = { valor: 13000, tipo: 'despesa', categoriaId: 'k1', contaId: 'c2', dataCaixa: '2027-03-10' };

  igual(lanc.correcao(l, pedido, '2027-03-20'), { valor: 13000, contaId: 'c2' },
    'o evento diz "mudou o valor e a conta", não "regravou o lançamento"');

  igual(lanc.correcao(l, { valor: 12740, contaId: 'c1' }, '2027-03-20'), {},
    'abriu, olhou e fechou: não existe evento "salvou igual"');
});

caso('lançamento', 'corrigir a data move as três quando elas são a mesma', () => {
  const comum = {
    valor: 1000, confirmado: true,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', dataVencimento: '2027-03-10',
  };
  igual(lanc.correcao(comum, { dataCaixa: '2027-03-08' }, '2027-03-20'), {
    dataCaixa: '2027-03-08', dataCompetencia: '2027-03-08', dataVencimento: '2027-03-08',
  }, 'no lançamento comum as três datas são a mesma coisa');

  // Datas que divergem sem ser cartão (boleto pago atrasado): só o caixa anda.
  const divergentes = {
    valor: 1000, confirmado: true,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-04-10', dataVencimento: '2027-04-10',
  };
  igual(lanc.correcao(divergentes, { dataCaixa: '2027-04-12' }, '2027-05-01'), {
    dataCaixa: '2027-04-12', dataVencimento: '2027-04-12',
  }, 'a competência fica onde estava');
});

caso('lançamento', 'data no futuro devolve o lançamento a previsto, e o contrário não vale', () => {
  const dia = '2027-03-20';
  const realizado = { valor: 1000, confirmado: true, dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', dataVencimento: '2027-03-10' };
  const m = lanc.correcao(realizado, { dataCaixa: '2027-04-02' }, dia);
  igual(m.confirmado, false, 'data no futuro é compromisso, não gasto (D2)');

  const vencido = { valor: 1000, confirmado: false, dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', dataVencimento: '2027-03-10' };
  igual(lanc.correcao(vencido, { valor: 1200, dataCaixa: '2027-03-11' }, dia),
    { valor: 1200, dataCaixa: '2027-03-11', dataCompetencia: '2027-03-11', dataVencimento: '2027-03-11' },
    'corrigir um vencido NÃO o promove a realizado: confirmar é ação própria, e o saldo não muda sozinho');
});

caso('estado', 'editar é evento novo: o passado continua lá', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', contaId: 'c1', valor: 25000,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.alterado', { id: 'l1', valor: 13000 });

  const e = await estado.calcular();
  igual(e.lancamentos.l1.valor, 13000, 'a correção venceu');
  igual(lanc.saldoReal(e, 'c1'), 87000, 'e o saldo seguiu a correção');

  const eventos = await log.ler();
  const registro = eventos.find((ev) => ev.tipo === 'lancamento.registrado');
  igual(registro.dados.valor, 25000,
    'o evento original continua dizendo 25.000 — nada reescreve o passado');

  const refeito = await estado.recalcular();
  igual(refeito.lancamentos.l1.valor, 13000, 'e o recálculo do zero chega no mesmo lugar');
});

caso('lançamento', 'transferência é uma linha e mexe nas duas contas', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('conta.criada', { id: 'c2', nome: 'Reserva', tipo: 'investimento', saldoInicial: 0 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'transferencia', valor: 50000, contaId: 'c1', contaDestinoId: 'c2',
    categoriaId: null, dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });

  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'c1'), 50000, 'saiu da origem');
  igual(lanc.saldoReal(e, 'c2'), 50000, 'entrou no destino');
  igual(lanc.visiveis(e).length, 1,
    'UMA linha, nunca uma despesa numa conta mais uma receita na outra — duas dobrariam o gasto do mês');
  igual(e.lancamentos.l1.categoriaId, null, 'sem categoria: o dinheiro não saiu da vida, trocou de bolso');
});

caso('lançamento', 'corrigir etiqueta é lista, e a ordem não é informação', () => {
  const l = {
    valor: 1000, confirmado: true, etiquetas: ['t1', 't2'],
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', dataVencimento: '2027-03-10',
  };
  igual(lanc.correcao(l, { etiquetas: ['t2', 't1'] }, '2027-03-20'), {},
    'as mesmas etiquetas em outra ordem não são uma mudança');
  igual(lanc.correcao(l, { etiquetas: ['t1'] }, '2027-03-20'), { etiquetas: ['t1'] });
  igual(lanc.correcao(l, { etiquetas: [] }, '2027-03-20'), { etiquetas: [] }, 'tirar todas também é mudança');
});

caso('lançamento', 'a compra parcelada é N parcelas iguais, sem linha-mãe', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Cartão', tipo: 'cartao' });

  // 10× de R$ 299,00 — o valor digitado é o da PARCELA (03-alimentacao §6.1).
  const compraId = 'cmp1';
  for (let i = 0; i < 10; i += 1) {
    const mes = String(10 + i).padStart(2, '0');
    const ano = 2027 + (10 + i > 12 ? 1 : 0);
    const dia = `${ano}-${String(((9 + i) % 12) + 1).padStart(2, '0')}-05`;
    await estado.aplicarEvento('lancamento.registrado', {
      id: 'l' + i, tipo: 'despesa', valor: 29900, contaId: 'c1', categoriaId: 'k1',
      dataCompetencia: dia, dataCaixa: dia, confirmado: i === 0,
      parcela: { compraId, numero: i + 1, total: 10 },
    });
    void mes;
  }

  const e = await estado.calcular();
  const daCompra = lanc.visiveis(e).filter((l) => l.parcela?.compraId === compraId);
  igual(daCompra.length, 10, 'dez parcelas, e nenhuma linha-mãe com o total');
  igual(daCompra.reduce((t, l) => t + l.valor, 0), 299000, 'o total é a soma, não um campo');
  igual(lanc.saldoReal(e, 'c1'), -29900,
    'só a parcela confirmada mexeu no saldo — as nove seguintes são compromisso, não gasto');
  verdade(
    new Set(daCompra.map((l) => l.dataCompetencia.slice(0, 7))).size === 10,
    'cada parcela no SEU mês de competência, senão a R2 veria um pico que não houve'
  );
});

caso('estado', 'a recorrência é entidade separada do lançamento que ela gera', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'r1', nome: 'Energia', tipo: 'despesa', contaId: 'c1', categoriaId: 'k1',
    tipoValor: 'variavel', periodicidade: 'mensal', dia: 10, inicio: '2027-03-10',
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', valor: 28700, contaId: 'c1', categoriaId: 'k1',
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
    recorrenciaId: 'r1',
  });

  const e = await estado.calcular();
  igual(e.recorrencias.r1.tipoValor, 'variavel', 'estimada = média das últimas 3 (E2)');
  igual(e.recorrencias.r1.valor, null, 'variável não trava valor');
  igual(e.lancamentos.l1.recorrenciaId, 'r1', 'e o lançamento sabe de que série nasceu');

  // Apagar o lançamento não apaga a série: ela existe sozinha, e é o que
  // permite projetar o mês que vem mesmo sem ninguém ter lançado nada.
  await estado.aplicarEvento('lancamento.removido', { id: 'l1' });
  const depois = await estado.calcular();
  verdade(depois.recorrencias.r1, 'a série continua de pé');
});

caso('lançamento', 'as três datas existem mesmo quando são iguais', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', contaId: 'c1', valor: 1000, dataCompetencia: '2027-03-10',
  });
  const l = (await estado.calcular()).lancamentos.l1;
  igual([l.dataCompetencia, l.dataCaixa, l.dataVencimento],
    ['2027-03-10', '2027-03-10', '2027-03-10'],
    'as três sempre preenchidas: é o que faz a visão dupla do cartão não ter caso especial');
});

caso('lançamento', 'o detalhe é sugerido pela categoria, do mais usado ao menos', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: null });
  await estado.aplicarEvento('categoria.criada', { id: 'k2', nome: 'Combustível', pai: null });
  await estado.aplicarEvento('detalhe.criado', { id: 'd1', nome: 'Mercado do bairro' });
  await estado.aplicarEvento('detalhe.criado', { id: 'd2', nome: 'Atacadão' });
  await estado.aplicarEvento('detalhe.criado', { id: 'd3', nome: 'Posto da estrada' });

  const compra = (id, categoriaId, detalheId) =>
    estado.aplicarEvento('lancamento.registrado', {
      id, tipo: 'despesa', valor: 1000, contaId: 'c1', categoriaId, detalheId,
      dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
    });

  await compra('l1', 'k1', 'd2');
  await compra('l2', 'k1', 'd1');
  await compra('l3', 'k1', 'd1');
  await compra('l4', 'k2', 'd3');

  const e = await estado.calcular();
  igual(lanc.detalhesDaCategoria(e, 'k1').map((d) => d.nome), ['Mercado do bairro', 'Atacadão'],
    'em Supermercado aparecem os mercados, o mais usado na frente');
  igual(lanc.detalhesDaCategoria(e, 'k2').map((d) => d.nome), ['Posto da estrada'],
    'e o posto não polui a lista do supermercado — é isso que a E3 pede');
});

caso('lançamento', 'categoria com grupo mostra o caminho', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'g1', nome: 'Alimentação', pai: null });
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: 'g1' });
  await estado.aplicarEvento('categoria.criada', { id: 'k2', nome: 'Sem grupo ainda', pai: null });

  const e = await estado.calcular();
  igual(lanc.nomeDaCategoria(e, 'k1'), 'Alimentação · Supermercado');
  igual(lanc.nomeDaCategoria(e, 'k2'), 'Sem grupo ainda');
});

caso('estado', 'apagar um grupo não deixa as filhas penduradas', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'g1', nome: 'Alimentação', pai: null });
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: 'g1' });
  await estado.aplicarEvento('categoria.removida', { id: 'g1' });

  const e = await estado.calcular();
  igual(e.categorias.g1, undefined);
  igual(e.categorias.k1.pai, null, 'a filha volta a ser categoria solta, não aponta pro vazio');
  igual(lanc.nomeDaCategoria(e, 'k1'), 'Supermercado');
});

caso('listas', 'o uso de cada item fica à vista', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente' });
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: null });
  await estado.aplicarEvento('etiqueta.criada', { id: 't1', nome: 'carro' });
  const comum = { tipo: 'despesa', contaId: 'c1', categoriaId: 'k1', dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10' };

  await estado.aplicarEvento('lancamento.registrado', { id: 'l1', ...comum, valor: 1000, etiquetas: ['t1'] });
  await estado.aplicarEvento('lancamento.registrado', { id: 'l2', ...comum, valor: 2000 });
  await estado.aplicarEvento('lancamento.registrado', { id: 'l3', ...comum, valor: 3000 });
  await estado.aplicarEvento('lancamento.removido', { id: 'l3' });

  const u = listas.usos(await estado.calcular());
  igual(u.categorias.get('k1'), 2, 'o que foi apagado não conta no uso');
  igual(u.contas.get('c1'), 2);
  igual(u.etiquetas.get('t1'), 1);
});

caso('listas', 'o dono da conta vira pessoa, e "Maria" não é outro que "maria"', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('pessoa.criada', { id: 'p1', nome: 'Maria' });

  const e = await estado.calcular();
  igual(listas.acharPorNome(e.pessoas, 'maria')?.id, 'p1', 'caixa diferente é a mesma pessoa');
  igual(listas.acharPorNome(e.pessoas, '  Maria  ')?.id, 'p1', 'espaço nas pontas não cria outra');
  igual(listas.acharPorNome(e.pessoas, 'Bruna'), null);
  igual(listas.acharPorNome(e.pessoas, '   '), null, 'nome vazio não acha ninguém');
});

caso('listas', 'item com histórico não se apaga — arquiva', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Usada', pai: null });
  await estado.aplicarEvento('categoria.criada', { id: 'k2', nome: 'Nunca usada', pai: null });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', contaId: 'c1', categoriaId: 'k1', valor: 1000, dataCompetencia: '2027-03-10',
  });

  const e = await estado.calcular();
  igual(listas.podeRemover(e, 'categorias', 'k1'), { pode: false, motivo: 'tem histórico', usos: 1 },
    'apagar deixaria lançamento órfão');
  igual(listas.podeRemover(e, 'categorias', 'k2'), { pode: true, usos: 0 },
    'o que nunca foi usado sai sem cerimônia');
});

caso('listas', 'conta com saldo não se arquiva antes de resolver o saldo', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 50000 });
  await estado.aplicarEvento('conta.criada', { id: 'c2', nome: 'Vazia', tipo: 'corrente', saldoInicial: 0 });

  const e = await estado.calcular();
  igual(listas.podeArquivarConta(e, 'c1').pode, false, 'conta guardada com dinheiro dentro faz o total mentir');
  igual(listas.podeArquivarConta(e, 'c1').saldo, 50000);
  igual(listas.podeArquivarConta(e, 'c2').pode, true);

  // Mas ela sai inteira enquanto ninguém a usou: nada fica órfão, e quem errou
  // o cadastro na primeira semana não fica num beco sem saída.
  igual(listas.podeRemover(e, 'contas', 'c1').pode, true);
});

caso('estado', 'etiqueta é lista própria, com a mesma manutenção das outras', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('etiqueta.criada', { id: 't1', nome: 'caro' });
  await estado.aplicarEvento('etiqueta.alterada', { id: 't1', nome: 'carro' });
  await estado.aplicarEvento('etiqueta.criada', { id: 't2', nome: 'casa' });
  await estado.aplicarEvento('etiqueta.arquivada', { id: 't2' });

  const e = await estado.calcular();
  igual(e.etiquetas.t1.nome, 'carro', 'renomear vale no passado inteiro: o lançamento aponta pro id');
  verdade(e.etiquetas.t2.arquivada, 'arquivada sai das telas de lançamento e segue nos relatórios');
});

caso('estado', 'corrigir o saldo inicial move o saldo dali pra frente', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Banco', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', contaId: 'c1', valor: 25000,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
  igual(lanc.saldoReal(await estado.calcular(), 'c1'), 75000);

  await estado.aplicarEvento('conta.saldoInicialCorrigido', { id: 'c1', saldoInicial: 120000 });
  igual(lanc.saldoReal(await estado.calcular(), 'c1'), 95000, 'o marco zero mudou, e todo o resto junto');

  // E não é a mesma porta do renomear: alterar a conta não mexe no marco zero.
  await estado.aplicarEvento('conta.alterada', { id: 'c1', nome: 'Banco da Maria', saldoInicial: 1 });
  const e = await estado.calcular();
  igual(e.contas.c1.nome, 'Banco da Maria');
  igual(e.contas.c1.saldoInicial, 120000, 'saldo histórico só muda por evento deliberado');
});

caso('estado', 'cache de forma antiga é descartado, não usado torto', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'k1', nome: 'Supermercado', pai: null });

  // Simula um cache gravado por uma versão anterior do app: forma antiga, sem
  // os campos que os redutores de hoje produzem. Aceitá-lo faria o app quebrar
  // num campo inexistente — foi exatamente o que aconteceu na vida real.
  const atual = await estado.calcular();
  await db.gravarMeta('consolidado', {
    formato: 1,
    formatoEstado: VERSAO_ESTADO - 1,
    ateLc: atual.ateLc,
    aplicados: atual.aplicados,
    estado: { pessoas: {}, contas: {}, desconhecidos: {} }, // sem categorias nem lançamentos
  });
  estado.invalidarMemoria();

  const e = await estado.calcular();
  igual(e.categorias.k1?.nome, 'Supermercado', 'recalculou do zero em vez de usar a forma velha');
  verdade(e.lancamentos !== undefined, 'e o estado veio completo');
});


// cartão ───────────────────────────────────────────────────────────────────

caso('cartão', 'a compra cai na fatura pelo dia do fechamento', () => {
  const fecha3 = { tipo: 'cartao', diaFechamento: 3, diaVencimento: 10 };
  igual(cartao.cicloDaCompra(fecha3, '2027-03-02'), { fechamento: '2027-03-03', vencimento: '2027-03-10' },
    'antes do fechamento: a fatura que fecha neste mês');
  igual(cartao.cicloDaCompra(fecha3, '2027-03-03'), { fechamento: '2027-04-03', vencimento: '2027-04-10' },
    'no dia do fechamento já é a seguinte — como os bancos fazem');
  igual(cartao.cicloDaCompra(fecha3, '2027-12-20'), { fechamento: '2028-01-03', vencimento: '2028-01-10' },
    'e atravessa o ano');

  const fecha28 = { tipo: 'cartao', diaFechamento: 28, diaVencimento: 5 };
  igual(cartao.cicloDaCompra(fecha28, '2027-03-10'), { fechamento: '2027-03-28', vencimento: '2027-04-05' },
    'vencimento menor que o fechamento vence no mês seguinte');

  const fecha31 = { tipo: 'cartao', diaFechamento: 31, diaVencimento: 8 };
  igual(cartao.cicloDaCompra(fecha31, '2027-02-15').fechamento, '2027-02-28',
    'dia 31 em fevereiro é o último dia de fevereiro');
  igual(cartao.cicloDaCompra(fecha31, '2027-02-28').fechamento, '2027-03-31');
});

caso('cartão', 'a compra guarda as três datas, e a parcela vai para as faturas seguintes', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10,
  });
  // Como a captura sempre gravou: data da compra + i meses, e parcela futura
  // "não confirmada". É o cálculo do estado que põe cada uma na sua fatura.
  for (let i = 0; i < 3; i += 1) {
    const dia = datas.somarMeses('2027-03-20', i);
    await estado.aplicarEvento('lancamento.registrado', {
      id: 'l' + i, tipo: 'despesa', valor: 29900, contaId: 'c1', categoriaId: 'k1',
      dataCompetencia: dia, dataCaixa: dia, confirmado: i === 0,
      parcela: { compraId: 'cmp1', numero: i + 1, total: 3 },
    });
  }
  const e = await estado.calcular();
  const l0 = e.lancamentos.l0;
  igual([l0.dataCompetencia, l0.cicloFatura, l0.dataCaixa, l0.dataVencimento],
    ['2027-03-20', '2027-04-03', '2027-04-10', '2027-04-10'],
    'competência é a compra; caixa e vencimento são da fatura (D4)');
  igual(['l0', 'l1', 'l2'].map((id) => e.lancamentos[id].cicloFatura),
    ['2027-04-03', '2027-05-03', '2027-06-03'], 'uma parcela por fatura, em sequência');
  verdade(['l0', 'l1', 'l2'].every((id) => e.lancamentos[id].confirmado),
    'a parcela é realizada: a compra aconteceu, o que falta é o pagamento');
  igual(lanc.saldoReal(e, 'c1'), -89700, 'a dívida do cartão é a compra inteira');
});

caso('cartão', 'compra lançada antes do ciclo cai na fatura quando o ciclo é definido', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'c1', nome: 'Cartão', tipo: 'cartao' });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'l1', tipo: 'despesa', valor: 5000, contaId: 'c1', categoriaId: 'k1',
    dataCompetencia: '2027-03-20', dataCaixa: '2027-03-20', confirmado: true,
  });
  let e = await estado.calcular();
  igual([e.lancamentos.l1.cicloFatura, e.lancamentos.l1.dataCaixa], [null, '2027-03-20'],
    'sem ciclo, a compra pesa no dia em que foi feita');

  await estado.aplicarEvento('conta.alterada', { id: 'c1', diaFechamento: 3, diaVencimento: 10 });
  e = await estado.calcular();
  igual([e.lancamentos.l1.cicloFatura, e.lancamentos.l1.dataCaixa], ['2027-04-03', '2027-04-10'],
    'definido o ciclo, ela vai pra fatura certa sem evento novo nela');

  const doZero = await estado.recalcular();
  igual(doZero.lancamentos.l1, e.lancamentos.l1, 'e o recálculo do zero chega no mesmo lugar');
});

caso('cartão', 'mudar o fechamento refaz só as faturas que ainda não fecharam', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10,
  });
  const compra = (id, dia) => estado.aplicarEvento('lancamento.registrado', {
    id, tipo: 'despesa', valor: 1000, contaId: 'c1', categoriaId: 'k1',
    dataCompetencia: dia, dataCaixa: dia, confirmado: true,
  });
  await compra('antiga', '2020-01-10');
  await compra('futura', '2099-01-10');
  await estado.aplicarEvento('conta.alterada', { id: 'c1', diaFechamento: 15, diaVencimento: 22 });

  const e = await estado.calcular();
  igual(e.lancamentos.antiga.cicloFatura, '2020-02-03', 'fatura fechada é passado: o banco também não a refaz');
  igual(e.lancamentos.futura.cicloFatura, '2099-01-15', 'a que ainda não fechou segue o ciclo novo');
  const antiga = previsto.faturas(e, 'c1', '2050-01-01').find((f) => f.fechamento === '2020-02-03');
  igual(antiga.vencimento, '2020-02-10', 'e a fatura fechada continua vencendo quando vencia, não no dia novo');
});

caso('cartão', 'corrigir a data no cartão corrige a compra', () => {
  const l = {
    valor: 1000, confirmado: true, cicloFatura: '2027-04-03',
    dataCompetencia: '2027-03-20', dataCaixa: '2027-04-10', dataVencimento: '2027-04-10',
  };
  igual(lanc.correcao(l, { dataCaixa: '2027-03-21' }, '2027-03-25'), { dataCompetencia: '2027-03-21' },
    'a data que se vê no cartão é a da compra; caixa e vencimento o ciclo refaz');
  igual(lanc.correcao(l, { dataCaixa: '2027-03-20' }, '2027-03-25'), {}, 'mesma compra, nada mudou');
});

caso('cartão', 'o pagamento quita a fatura mais antiga primeiro', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1',
  });
  const compra = (id, dia, valor) => estado.aplicarEvento('lancamento.registrado', {
    id, tipo: 'despesa', valor, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: dia, dataCaixa: dia, confirmado: true,
  });
  await compra('a', '2027-02-20', 10000); // fecha 03/03
  await compra('b', '2027-03-20', 5000); // fecha 03/04

  let e = await estado.calcular();
  let f = previsto.faturas(e, 'c1', '2027-03-25');
  igual(f.map((c) => [c.fechamento, c.situacao, c.aPagar]),
    [['2027-03-03', 'fechada', 10000], ['2027-04-03', 'aberta', 5000]]);

  await estado.aplicarEvento('lancamento.registrado', {
    id: 'p1', tipo: lanc.tipoDaTransferencia(e, 'c1'), valor: 6000, contaId: 'k1', contaDestinoId: 'c1',
    dataCompetencia: '2027-03-08', dataCaixa: '2027-03-08', confirmado: true,
  });
  e = await estado.calcular();
  igual(e.lancamentos.p1.tipo, 'pagamento_fatura', 'transferir para o cartão é pagar a fatura');
  f = previsto.faturas(e, 'c1', '2027-03-25');
  igual(f.map((c) => c.aPagar), [4000, 5000], 'pagou menos que a fechada: o resto continua nela (rotativo)');
  const r = previsto.resumoDoCartao(e, 'c1', '2027-03-25');
  igual([r.fechada.aPagar, r.fechada.atrasada, r.aberta.aPagar], [4000, true, 5000]);

  await estado.aplicarEvento('lancamento.registrado', {
    id: 'p2', tipo: 'pagamento_fatura', valor: 6000, contaId: 'k1', contaDestinoId: 'c1',
    dataCompetencia: '2027-03-26', dataCaixa: '2027-03-26', confirmado: true,
  });
  e = await estado.calcular();
  f = previsto.faturas(e, 'c1', '2027-03-26');
  igual(f.map((c) => c.aPagar), [0, 3000], 'pagou mais: a sobra abate a aberta');
  igual(lanc.saldoReal(e, 'k1'), 88000, 'pagamento mexe na corrente e não é despesa');
});

caso('cartão', 'o saldo já na fatura quando o cartão entrou no app conta como dívida', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10,
    saldoInicial: -45000, dataInicial: '2027-03-10',
  });
  const f = previsto.faturas(await estado.calcular(), 'c1', '2027-03-12');
  igual(f.map((c) => [c.fechamento, c.aPagar]), [['2027-04-03', 45000]], 'entra na fatura aberta do dia');
});

caso('previsto', 'saldo previsto = real − faturas − recorrentes e agendados', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-10';
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1',
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'compra', tipo: 'despesa', valor: 20000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: '2027-03-05', dataCaixa: '2027-03-05', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'boleto', tipo: 'despesa', valor: 5000, contaId: 'k1', categoriaId: 'x',
    dataCompetencia: '2027-03-20', dataCaixa: '2027-03-20', confirmado: false,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'salario', tipo: 'receita', valor: 300000, contaId: 'k1', categoriaId: 'y',
    dataCompetencia: '2027-03-30', dataCaixa: '2027-03-30', confirmado: false,
  });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'r1', nome: 'Plano', tipo: 'despesa', contaId: 'k1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 15000, dia: 25, inicio: '2027-01-25',
  });

  let e = await estado.calcular();
  let p = previsto.saldoPrevisto(e, 'k1', dia);
  igual([p.real, p.faturas.map((f) => f.valor), p.aSair, p.previsto, p.totalProximas, p.provisionado, p.ate],
    [100000, [], 20000, 380000, 20000, 360000, '2027-03-31'],
    'a fatura aberta vence em abril: é a próxima fatura, pesa só no provisionado; o salário previsto (3.000) entra igual às despesas');

  // Lançada a ocorrência do mês, ela deixa de ser prevista.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'plano-mar', tipo: 'despesa', valor: 15000, contaId: 'k1', categoriaId: 'x',
    dataCompetencia: '2027-03-25', dataCaixa: '2027-03-25', confirmado: false, recorrenciaId: 'r1',
  });
  e = await estado.calcular();
  p = previsto.saldoPrevisto(e, 'k1', dia);
  igual(p.aSair, 20000, 'virou agendado: conta uma vez só, não duas');
  igual(previsto.ocorrenciasPrevistas(e, '2027-03-01', '2027-04-30', dia).map((o) => o.dataCaixa),
    ['2027-04-25'], 'e a próxima ocorrência é a de abril');
});

caso('previsto', '★ cofrinho do cartão: alvo = limite usado + previstas da fatura aberta; cai quando a fatura é paga', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-10';
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await estado.aplicarEvento('conta.criada', { id: 'cf', nome: 'Cofrinho', tipo: 'corrente', saldoInicial: 300000 });
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1',
  });
  await estado.aplicarEvento('conta.alterada', { id: 'c1', cofrinhoId: 'cf' });
  igual(cofrinho.provisaoDoCartao(await estado.calcular(), 'c1', dia)?.alvo, 0, 'sem dívida, o alvo é zero');
  // Fatura que fechou em 03/03 (vence 10/03): 5.000; compra de 400 na aberta.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'a', tipo: 'despesa', valor: 500000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: '2027-02-20', dataCaixa: '2027-02-20', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'b', tipo: 'despesa', valor: 40000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: '2027-03-05', dataCaixa: '2027-03-05', confirmado: true,
  });
  // Streaming fixo que ainda não caiu na fatura aberta (dia 12 → fatura de 03/04).
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'r1', nome: 'Streaming', tipo: 'despesa', contaId: 'c1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 3990, dia: 12, inicio: '2027-03-12',
  });
  let p = cofrinho.provisaoDoCartao(await estado.calcular(), 'c1', dia);
  igual([p.limiteUsado, p.previstas, p.alvo, p.provisionado, p.falta], [540000, 3990, 543990, 300000, 243990],
    'limite usado 5.400 + previstas 39,90; cofrinho com 3.000');
  // Paga a fechada: transfere do cofrinho para a corrente e quita a fatura.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'tr', tipo: 'transferencia', valor: 300000, contaId: 'cf', contaDestinoId: 'k1',
    dataCompetencia: dia, dataCaixa: dia, confirmado: true,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'pg', tipo: 'pagamento_fatura', valor: 500000, contaId: 'k1', contaDestinoId: 'c1',
    dataCompetencia: dia, dataCaixa: dia, confirmado: true,
  });
  p = cofrinho.provisaoDoCartao(await estado.calcular(), 'c1', dia);
  igual([p.limiteUsado, p.alvo, p.provisionado], [40000, 43990, 0], 'paga a fechada: o alvo cai para o que sobrou no cartão');
  // O cofrinho pode ser um ativo numa conta de investimento: só o valor dele conta.
  await estado.aplicarEvento('conta.criada', { id: 'inv', nome: 'Investimentos', tipo: 'investimento', saldoInicial: 0 });
  await estado.aplicarEvento('ativo.criado', { id: 'cofre', contaId: 'inv', nome: 'Cofrinho', classe: 'renda_fixa', unidade: 'valor' });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'ap', tipo: 'aplicacao', valor: 200000, contaId: null, ativoId: 'cofre',
    dataCompetencia: '2027-03-01', dataCaixa: '2027-03-01', confirmado: true,
  });
  await estado.aplicarEvento('conta.alterada', { id: 'c1', cofrinhoId: null, cofrinhoAtivoId: 'cofre' });
  p = cofrinho.provisaoDoCartao(await estado.calcular(), 'c1', dia);
  igual([p.cofrinho.nome, p.provisionado, p.falta], ['Cofrinho', 200000, 43990 - 200000], 'o ativo do cofrinho é a provisão; o resto da conta não conta');
  await estado.aplicarEvento('conta.alterada', { id: 'c1', cofrinhoId: null, cofrinhoAtivoId: null });
  igual(cofrinho.provisaoDoCartao(await estado.calcular(), 'c1', dia), null, 'sem vínculo, não há provisão');
});

caso('previsto', '★ cofrinho como envelope: só o envelope conta, e abate a fatura aberta no mês seguinte (piso zero)', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-05';
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'k1' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('conta.criada', { id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1' });
  await ev('envelope.criado', { id: 'fat', nome: 'Fatura do cartão' });
  await ev('envelope.criado', { id: 'outro', nome: 'Reserva' });
  await ev('lancamento.registrado', { id: 'ap', tipo: 'aplicacao', valor: 800000, contaId: null, ativoId: 'cdb', dataCompetencia: '2027-03-01', confirmado: true });
  await ev('envelope.alocado', { id: 'x1', lugarId: 'cdb', de: null, para: 'fat', valor: 400000, data: '2027-03-01' });
  await ev('envelope.alocado', { id: 'x2', lugarId: 'cdb', de: null, para: 'outro', valor: 300000, data: '2027-03-01' });
  // Fatura aberta (fecha 03/04, vence 10/04): 3.000 lançados.
  await ev('lancamento.registrado', {
    id: 'b', tipo: 'despesa', valor: 300000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: dia, dataCaixa: dia, confirmado: true,
  });
  await ev('conta.alterada', { id: 'c1', cofrinhoEnvelopeId: 'fat' });
  let e = await estado.calcular();
  let p = cofrinho.provisaoDoCartao(e, 'c1', dia);
  igual([p.cofrinho.nome, p.provisionado, p.alvo], ['Fatura do cartão', 400000, 300000], 'só o que é do envelope conta, não o CDB inteiro');
  const abril = () => mesDaConta.saidasDoMes(e, new Set(['k1']), '2027-04', dia);
  let sai = abril();
  igual([sai.faturas[0].valor, sai.faturas[0].abatido, sai.total], [300000, 300000, 0],
    'envelope maior que a fatura: abate a fatura inteira e para em zero (nunca vira entrada)');
  // Menos no envelope que na fatura: abate só o que há.
  await ev('envelope.alocado', { id: 'x3', lugarId: 'cdb', de: 'fat', para: null, valor: 300000, data: '2027-03-02' });
  e = await estado.calcular();
  sai = abril();
  igual([sai.faturas[0].abatido, sai.total], [100000, 200000], 'envelope com 1.000 abate 1.000 da fatura de 3.000');
  igual([mesDaConta.abatimentoDaAberta(e, 'c1', 300000, dia), mesDaConta.abatimentoDaAberta(e, 'c1', 50000, dia), mesDaConta.abatimentoDaAberta(e, 'k1', 300000, dia)],
    [100000, 50000, 0], 'a linha da fatura: abate o que há, até o valor dela; conta sem envelope, nada');
  // Só a aberta: a do mês seguinte ao seguinte não é abatida, e sem vínculo nada abate.
  igual(mesDaConta.saidasDoMes(e, new Set(['k1']), '2027-05', dia).total, 0, 'só a fatura aberta é abatida');
  await ev('conta.alterada', { id: 'c1', cofrinhoEnvelopeId: null });
  e = await estado.calcular();
  igual(abril().total, 300000, 'sem cofrinho, a fatura pesa inteira');
});

caso('previsto', '★ cofrinho pagou a fatura do mês: o que se sabe da seguinte precisa ser guardado, e sai do resultado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-05';
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'k1' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('conta.criada', { id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1' });
  await ev('envelope.criado', { id: 'fat', nome: 'Fatura do cartão' });
  await ev('lancamento.registrado', { id: 'ap', tipo: 'aplicacao', valor: 800000, contaId: null, ativoId: 'cdb', dataCompetencia: '2027-03-01', confirmado: true });
  await ev('envelope.alocado', { id: 'x1', lugarId: 'cdb', de: null, para: 'fat', valor: 400000, data: '2027-03-01' });
  await ev('conta.alterada', { id: 'c1', cofrinhoEnvelopeId: 'fat' });
  // A aberta (fecha 03/04, vence 10/04): 3.000. A seguinte (fecha 03/05, vence 10/05): 2.000 já cadastrados (uma parcela).
  await ev('lancamento.registrado', { id: 'b', tipo: 'despesa', valor: 300000, contaId: 'c1', categoriaId: 'x', dataCompetencia: dia, dataCaixa: dia, confirmado: true });
  await ev('lancamento.registrado', { id: 'p', tipo: 'despesa', valor: 200000, contaId: 'c1', categoriaId: 'x', dataCompetencia: '2027-04-10', dataCaixa: '2027-04-10', confirmado: false });
  let e = await estado.calcular();
  const abril = () => mesDaConta.saidasDoMes(e, new Set(['k1']), '2027-04', dia);
  let sai = abril();
  igual([sai.faturas[0].abatido, sai.total], [300000, 0], 'a fatura de abril está toda no cofrinho: nada sai da conta');
  igual([sai.reserva, sai.proximoMes, sai.reservas[0].vencimento], [100000, '2027-05', '2027-05-10'], 'a de maio (2.000) menos o que sobra no cofrinho (1.000) = 1.000 a guardar');
  const r = mesDaConta.resultadoDoMes(e, new Set(['k1']), '2027-04', dia);
  igual(r.resultado, r.entra.total - 100000, 'o resultado do mês desconta o que falta guardar');

  // Os meses seguintes em cadeia: a fatura de maio já foi guardada em abril e não pesa de novo; em maio guarda-se a de junho.
  await ev('lancamento.registrado', { id: 'q', tipo: 'despesa', valor: 50000, contaId: 'c1', categoriaId: 'x', dataCompetencia: '2027-05-10', dataCaixa: '2027-05-10', confirmado: false });
  e = await estado.calcular();
  const mesDe = (m) => mesDaConta.saidasDoMes(e, new Set(['k1']), m, dia);
  igual([mesDe('2027-04').reserva], [100000], 'abril: a de maio (2.000) menos a sobra do cofrinho (1.000)');
  const maio = mesDe('2027-05');
  igual([maio.faturas[0].valor, maio.faturas[0].abatido, maio.total, maio.reserva, maio.proximoMes], [200000, 200000, 0, 50000, '2027-06'], 'maio: a fatura de maio já estava guardada (R$ 0 na conta) e guarda-se a de junho (500)');
  const junho = mesDe('2027-06');
  igual([junho.faturas[0].valor, junho.faturas[0].abatido, junho.total, junho.reserva], [50000, 50000, 0, 0], 'junho: idem, e nada a guardar para julho');
  igual(mesDe('2027-03').reserva, 0, 'antes do mês em que a aberta vence, não há cadeia');

  // Cofrinho com menos: sobra zero, guarda a seguinte inteira.
  await ev('envelope.alocado', { id: 'x3', lugarId: 'cdb', de: 'fat', para: null, valor: 300000, data: '2027-03-02' });
  e = await estado.calcular();
  igual(abril().reserva, 200000, 'sem sobra no cofrinho, a fatura seguinte inteira');
  // Sem cofrinho, nada a reservar: a fatura de maio simplesmente pesa em maio.
  await ev('conta.alterada', { id: 'c1', cofrinhoEnvelopeId: null });
  e = await estado.calcular();
  igual(abril().reserva, 0, 'sem cofrinho vinculado, não há reserva');
});

caso('investimento', '★ venda por cotas: quantidade, preço e total se completam; valem os dois digitados por último', () => {
  const c = investimentos.completarCotas;
  igual(c({ quantidade: 10, preco: 0, bruto: 0 }, ['quantidade']), null, 'um só preenchido: nada a calcular');
  igual(c({ quantidade: 10, preco: 2550, bruto: 0 }, ['quantidade', 'preco']), { campo: 'bruto', valor: 25500 }, 'cotas × preço dá o total');
  igual(c({ quantidade: 10, preco: 0, bruto: 25500 }, ['bruto', 'quantidade']), { campo: 'preco', valor: 2550 }, 'total ÷ cotas dá o preço');
  igual(c({ quantidade: 0, preco: 2550, bruto: 25500 }, ['preco', 'bruto']), { campo: 'quantidade', valor: 10 }, 'total ÷ preço dá as cotas');
  igual(c({ quantidade: 0, preco: 333, bruto: 1000 }, ['preco', 'bruto']), { campo: 'quantidade', valor: 3.003003 }, 'cotas fracionadas até 8 casas');
  // Os três digitados: o mais antigo é o recalculado.
  igual(c({ quantidade: 10, preco: 2000, bruto: 25500 }, ['quantidade', 'preco', 'bruto']), { campo: 'quantidade', valor: 12.75 }, 'o mais antigo sai da conta dos outros dois');
  igual(c({ quantidade: 10, preco: 2550, bruto: 0 }, ['bruto', 'quantidade', 'preco']), { campo: 'bruto', valor: 25500 }, 'campo apagado não conta como digitado');
});

caso('investimento', '★ cotação automática: o vínculo vira série; o preço entra como avaliação, sem pisar na manual', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const cot = {
    acoes: { datas: ['2027-03-01', '2027-03-02', '2027-03-03'], p: { PETR4: [3000, null, 3200] } },
    tesouro: { datas: ['2027-03-01', '2027-03-03'], p: { 'Tesouro Selic|2029-03-01': [1500000, 1500500] }, nomes: { 'Tesouro Selic|2029-03-01': 'Tesouro Selic 2029' } },
  };
  igual(cotacoes.serieDoVinculo(cot, { fonte: 'b3', chave: 'PETR4' }),
    [{ data: '2027-03-01', preco: 3000 }, { data: '2027-03-03', preco: 3200 }], 'dia sem negócio some da série');
  igual(cotacoes.ultimoPreco(cot, { fonte: 'tesouro', chave: 'Tesouro Selic|2029-03-01' }), { data: '2027-03-03', preco: 1500500 });
  igual(cotacoes.serieDoVinculo(cot, { fonte: 'b3', chave: 'XXXX3' }), [], 'papel desconhecido: série vazia');
  igual(cotacoes.titulosDoTesouro(cot), [{ chave: 'Tesouro Selic|2029-03-01', nome: 'Tesouro Selic 2029' }]);

  await estado.aplicarEvento('conta.criada', { id: 'inv', nome: 'Corretora', tipo: 'investimento', saldoInicial: 0 });
  await estado.aplicarEvento('ativo.criado', { id: 'a', contaId: 'inv', nome: 'PETR', classe: 'acoes', unidade: 'cotas', cotacao: { fonte: 'b3', chave: 'PETR4' } });
  igual((await estado.calcular()).ativos.a.cotacao, { fonte: 'b3', chave: 'PETR4' });
  await estado.aplicarEvento('ativo.alterado', { id: 'a', cotacao: null });
  igual((await estado.calcular()).ativos.a.cotacao, null, 'desvincular volta ao manual');
});

caso('investimento', '★ cotação automática em ativo por valor: o valor cadastrado segue a variação, sem trocar de unidade', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const cot = {
    acoes: { datas: [], p: {} },
    tesouro: {
      datas: ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04'],
      p: { 'Tesouro Selic|2029-03-01': [1000000, 1010000, 1010000, 1030300] },
      nomes: { 'Tesouro Selic|2029-03-01': 'Tesouro Selic 2029' },
    },
  };
  await estado.aplicarEvento('conta.criada', { id: 'inv', nome: 'Corretora', tipo: 'investimento', saldoInicial: 0 });
  await estado.aplicarEvento('ativo.criado', { id: 'a', contaId: 'inv', nome: 'Selic', classe: 'tesouro', unidade: 'valor' });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'ap', tipo: 'aplicacao', valor: 500000, contaId: null, ativoId: 'a',
    dataCompetencia: '2027-02-01', dataCaixa: '2027-02-01', confirmado: true,
  });
  await estado.aplicarEvento('ativo.alterado', { id: 'a', cotacao: { fonte: 'tesouro', chave: 'Tesouro Selic|2029-03-01' } });
  const n = await cotacoes.atualizar({ cot });
  let e = await estado.calcular();
  igual(n, 3, 'o primeiro pregão só marca o ponto de partida');
  igual(e.ativos.a.unidade, 'valor', 'vincular não troca a forma de acompanhar');
  igual(e.ativos.a.avaliacoes.map((v) => [v.data, v.valor]),
    [['2027-03-02', 505000], ['2027-03-03', 505000], ['2027-03-04', 515150]], 'o valor segue o preço: +1%, 0%, +2%');
  igual(lanc.visiveis(e).filter((l) => l.ativoId === 'a').map((l) => l.valor), [500000], 'o valor inicial continua lá');
  igual(await cotacoes.atualizar({ cot }), 0, 'de novo não grava nada');
  // Quem já foi por cotas deixou avaliações só com preço: elas não travam o valor.
  await estado.aplicarEvento('ativo.avaliado', { id: 'a', data: '2027-03-02', preco: 1010000 });
  igual((await estado.calcular()).ativos.a.avaliacoes.find((v) => v.data === '2027-03-02').valor, null, 'sobrou só o preço');
  await cotacoes.atualizar({ cot });
  igual((await estado.calcular()).ativos.a.avaliacoes.find((v) => v.data === '2027-03-02').valor, 505000, 'o valor volta a ser gravado por cima');
});

caso('repasse', '★ compra no cartão de outro: a repassar = compras − repasses marcados; só o marcado abate', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-10';
  await estado.aplicarEvento('pessoa.criada', { id: 'p1', nome: 'João' });
  await estado.aplicarEvento('pessoa.criada', { id: 'p2', nome: 'Maria' });
  await estado.aplicarEvento('conta.criada', { id: 'cj', nome: 'Corrente João', tipo: 'corrente', titular: 'p1', saldoInicial: 0 });
  await estado.aplicarEvento('conta.criada', { id: 'cm', nome: 'Corrente Maria', tipo: 'corrente', titular: 'p2', saldoInicial: 100000 });
  await estado.aplicarEvento('conta.criada', { id: 'ct', nome: 'Cartão João', tipo: 'cartao', titular: 'p1', diaFechamento: 3, diaVencimento: 10, pagaCom: 'cj' });
  let e = await estado.calcular();
  igual([repasse.compradoPorDaCompra(e, 'ct', 'p2'), repasse.compradoPorDaCompra(e, 'ct', 'p1'), repasse.compradoPorDaCompra(e, 'cm', 'p2'), repasse.compradoPorDaCompra(e, 'ct', null)],
    ['p2', null, null, null], 'só marca em cartão de outra pessoa, e só com dono no aparelho');
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'c1', tipo: 'despesa', valor: 10000, contaId: 'ct', categoriaId: 'x', compradoPor: 'p2',
    dataCompetencia: '2027-03-05', dataCaixa: '2027-03-05', confirmado: true,
  });
  // Uma compra dele mesmo no mesmo cartão não entra.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'c2', tipo: 'despesa', valor: 99900, contaId: 'ct', categoriaId: 'x',
    dataCompetencia: '2027-03-06', dataCaixa: '2027-03-06', confirmado: true,
  });
  e = await estado.calcular();
  igual(repasse.aRepassarAo(e, 'p2', 'p1', dia), 10000, 'só a compra dela');
  // Transferência sem marca: não é repasse.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 't0', tipo: 'transferencia', valor: 2500, contaId: 'cm', contaDestinoId: 'cj', categoriaId: null,
    dataCompetencia: '2027-03-07', dataCaixa: '2027-03-07', confirmado: true,
  });
  igual(repasse.aRepassarAo(await estado.calcular(), 'p2', 'p1', dia), 10000, 'sem a marca, não abate');
  await estado.aplicarEvento('lancamento.registrado', {
    id: 't1', tipo: 'transferencia', valor: 4000, contaId: 'cm', contaDestinoId: 'cj', categoriaId: null, repasse: true,
    dataCompetencia: '2027-03-08', dataCaixa: '2027-03-08', confirmado: true,
  });
  e = await estado.calcular();
  igual(repasse.aRepassarAo(e, 'p2', 'p1', dia), 6000, 'o repasse marcado abate');
  igual(repasse.aReceber(e, 'p1', dia), [{ pessoa: 'p2', aRepassar: 6000 }], 'e ele vê o que vai receber');
  const d = repasse.disponivelDe(e, 'p2', (id) => lanc.saldoReal(e, id), dia);
  igual([d.saldo, d.aRepassar, d.disponivel], [100000 - 2500 - 4000, 6000, 100000 - 2500 - 4000 - 6000], 'o disponível de verdade desconta o que é dele');
  await estado.aplicarEvento('lancamento.alterado', { id: 't1', valor: 12000 });
  const s2 = repasse.repassesDe(await estado.calcular(), 'p2', dia)[0];
  igual([s2.aRepassar, s2.adiantado], [0, 2000], 'repassou a mais: vira adiantado');

  // O aporte do repasse: o envelope do cartão de quem recebe vira dono do que chega.
  e = await estado.calcular();
  igual(repasse.aporteDoRepasse(e, 'cj', 4000), null, 'cartão sem envelope: nada a aportar');
  await estado.aplicarEvento('envelope.criado', { id: 'fat', nome: 'Fatura João' });
  await estado.aplicarEvento('conta.alterada', { id: 'ct', cofrinhoEnvelopeId: 'fat' });
  e = await estado.calcular();
  igual(repasse.aporteDoRepasse(e, 'cj', 4000), { lugarId: 'cj', envelopeId: 'fat', valor: 4000 }, 'chega em cj: aporta ao envelope do cartão do João');
  igual(repasse.aporteDoRepasse(e, 'cj', 4000, [{ envelopeId: 'fat', valor: 1500 }]), { lugarId: 'cj', envelopeId: 'fat', valor: 2500 }, 'só o que não veio com dono');
  igual(repasse.aporteDoRepasse(e, 'cm', 4000), null, 'destino de quem não tem cartão com envelope: nada');
});

caso('previsto', 'recorrência estimada projeta a média das últimas 3', () => {
  const r = { tipoValor: 'variavel', valor: null };
  const serie = [
    { valor: 30000, dataCompetencia: '2027-01-10' },
    { valor: 27000, dataCompetencia: '2027-02-10' },
    { valor: 28000, dataCompetencia: '2027-03-10' },
    { valor: 99999, dataCompetencia: '2026-12-10' },
  ];
  igual(previsto.valorDaSerie(r, serie), { valor: 28333, estimado: true, origem: 'estimado_media' },
    'só as três mais recentes, e sempre marcada como estimativa');
  igual(previsto.valorDaSerie({ tipoValor: 'fixa', valor: 15000 }, serie), { valor: 15000, estimado: false, origem: 'digitado' });
});

caso('previsto', 'mês que passou sem lançamento não é projetado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente' });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'r1', nome: 'Plano', tipo: 'despesa', contaId: 'k1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 15000, dia: 5, inicio: '2027-01-05',
  });
  const e = await estado.calcular();
  igual(previsto.ocorrenciasPrevistas(e, '2027-01-01', '2027-03-31', '2027-03-10').map((o) => o.dataCaixa),
    ['2027-03-05'], 'janeiro e fevereiro são assunto da fila de vencidos, não da projeção');
});


// estorno, fusão, pendências ───────────────────────────────────────────────

caso('estorno', 'devolução abate a compra no mês dela e sobe o saldo quando voltou', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'compra', tipo: 'despesa', valor: 30000, contaId: 'k1', categoriaId: 'x',
    dataCompetencia: '2027-10-20', dataCaixa: '2027-10-20', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'dev', tipo: 'estorno', valor: 12000, contaId: 'k1', categoriaId: 'x', estornoDe: 'compra',
    dataCompetencia: '2027-10-20', dataCaixa: '2027-11-05', devolvidoEm: '2027-11-05', confirmado: true,
  });
  const e = await estado.calcular();
  igual([e.lancamentos.dev.dataCompetencia, e.lancamentos.dev.dataCaixa], ['2027-10-20', '2027-11-05'],
    'competência da compra (outubro volta a ser verdade), caixa de quando voltou');
  igual(lanc.saldoReal(e, 'k1'), 82000, 'o saldo sobe com o que voltou');
  igual(lanc.estornado(e, 'compra'), 12000);
  igual(lanc.restanteEstornavel(e, 'compra'), 18000, 'nunca mais que a compra');
});

caso('estorno', 'no cartão a devolução cai na fatura em formação', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'compra', tipo: 'despesa', valor: 30000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: '2027-10-20', dataCaixa: '2027-10-20', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'dev', tipo: 'estorno', valor: 30000, contaId: 'c1', categoriaId: 'x', estornoDe: 'compra',
    dataCompetencia: '2027-10-20', dataCaixa: '2027-11-15', devolvidoEm: '2027-11-15', confirmado: true,
  });
  const e = await estado.calcular();
  igual(e.lancamentos.dev.cicloFatura, '2027-12-03', 'a fatura de quando o dinheiro voltou, não a da compra');
  const f = previsto.faturas(e, 'c1', '2027-11-20');
  igual(f.map((c) => [c.fechamento, c.aPagar]), [['2027-11-03', 0], ['2027-12-03', 0]],
    'a fechada ficou paga pelo crédito da devolução');
});

caso('fusão', 'fundir categoria leva o histórico e se desfaz', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'a', nome: 'Mercado' });
  await estado.aplicarEvento('categoria.criada', { id: 'b', nome: 'Supermercado' });
  for (const id of ['l1', 'l2']) {
    await estado.aplicarEvento('lancamento.registrado', {
      id, tipo: 'despesa', valor: 1000, contaId: 'k', categoriaId: 'a',
      dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
    });
  }
  await estado.aplicarEvento('categoria.fundida', { id: 'f1', de: 'a', para: 'b' });
  let e = await estado.calcular();
  verdade(!e.categorias.a, 'a de origem some');
  igual([e.lancamentos.l1.categoriaId, e.lancamentos.l2.categoriaId], ['b', 'b'], 'o histórico vai junto');

  await estado.aplicarEvento('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual(e.categorias.a?.nome, 'Mercado', 'desfazer devolve a categoria');
  igual([e.lancamentos.l1.categoriaId, e.lancamentos.l2.categoriaId], ['a', 'a'], 'e os lançamentos dela');
  const doZero = await estado.recalcular();
  igual(doZero.lancamentos.l1.categoriaId, 'a', 'e o recálculo do zero concorda');
});

caso('fusão', '★ fundir pessoa: contas e compras marcadas vão junto, a marca some no cartão dela mesma, e desfaz', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('pessoa.criada', { id: 'p1', nome: 'Ana' });
  await ev('pessoa.criada', { id: 'p2', nome: 'Aná' });
  await ev('pessoa.criada', { id: 'p3', nome: 'Beto' });
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', titular: 'p2' });
  await ev('conta.criada', { id: 'ct', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, titular: 'p3' });
  await ev('conta.criada', { id: 'cp', nome: 'Cartão da Ana', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, titular: 'p1' });
  const compra = (id, contaId, compradoPor) => ev('lancamento.registrado', {
    id, tipo: 'despesa', valor: 1000, contaId, categoriaId: 'x', compradoPor,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
  await compra('l1', 'ct', 'p2');
  await compra('l2', 'cp', 'p2');
  igual(listas.acharPorNome((await estado.calcular()).pessoas, 'ANA')?.id, 'p1', 'a busca por nome ignora acento e caixa');
  await ev('pessoa.fundida', { id: 'f1', de: 'p2', para: 'p1' });
  let e = await estado.calcular();
  verdade(!e.pessoas.p2, 'a de origem some');
  igual([e.contas.cc.titular, e.lancamentos.l1.compradoPor, e.lancamentos.l2.compradoPor], ['p1', 'p1', null],
    'a conta e a compra vão junto; no cartão dela mesma a marca some');
  await ev('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual([e.pessoas.p2?.nome, e.contas.cc.titular, e.lancamentos.l1.compradoPor, e.lancamentos.l2.compradoPor], ['Aná', 'p2', 'p2', 'p2'], 'desfazer devolve tudo');
  const doZero = await estado.recalcular();
  igual([doZero.contas.cc.titular, doZero.lancamentos.l2.compradoPor], ['p2', 'p2'], 'e o recálculo do zero concorda');
});

caso('fusão', 'o aparelho que era da pessoa fundida passa a ser da que ficou, e a que ainda não chegou não é mexida', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const antes = repasse.pessoaDoAparelho();
  try {
    await estado.aplicarEvento('pessoa.criada', { id: 'p1', nome: 'Ana' });
    await estado.aplicarEvento('pessoa.criada', { id: 'p2', nome: 'Aná' });
    repasse.definirPessoaDoAparelho('p2');
    igual(repasse.curarPessoaDoAparelho(await estado.calcular()), 'p2', 'pessoa que existe: nada muda');
    repasse.definirPessoaDoAparelho('p-ainda-nao-chegou');
    igual(repasse.curarPessoaDoAparelho(await estado.calcular()), 'p-ainda-nao-chegou', 'sem fusão no estado, não mexe');
    repasse.definirPessoaDoAparelho('p2');
    await estado.aplicarEvento('pessoa.fundida', { id: 'f1', de: 'p2', para: 'p1' });
    igual(repasse.curarPessoaDoAparelho(await estado.calcular()), 'p1', 'fundida em outro aparelho: este passa para a que ficou');
  } finally {
    repasse.definirPessoaDoAparelho(antes);
  }
});

caso('fusão', 'fundir etiqueta não duplica quem já tinha as duas', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('etiqueta.criada', { id: 'a', nome: 'carro' });
  await estado.aplicarEvento('etiqueta.criada', { id: 'b', nome: 'Carro' });
  const lanca = (id, etiquetas) => estado.aplicarEvento('lancamento.registrado', {
    id, tipo: 'despesa', valor: 1000, contaId: 'k', categoriaId: 'x', etiquetas,
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true,
  });
  await lanca('so-a', ['a']);
  await lanca('as-duas', ['a', 'b']);
  await estado.aplicarEvento('etiqueta.fundida', { id: 'f1', de: 'a', para: 'b' });
  let e = await estado.calcular();
  igual([e.lancamentos['so-a'].etiquetas, e.lancamentos['as-duas'].etiquetas], [['b'], ['b']]);
  await estado.aplicarEvento('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual([e.lancamentos['so-a'].etiquetas, [...e.lancamentos['as-duas'].etiquetas].sort()], [['a'], ['a', 'b']],
    'desfazer devolve cada um como era');
});

caso('previsto', 'receita estimada pelo piso, despesa pela média (E2)', () => {
  const serie = [
    { valor: 500000, dataCompetencia: '2027-01-05' },
    { valor: 420000, dataCompetencia: '2027-02-05' },
    { valor: 610000, dataCompetencia: '2027-03-05' },
  ];
  igual(previsto.valorDaSerie({ tipo: 'receita', tipoValor: 'variavel' }, serie).valor, 420000,
    'receita: a menor das últimas — subestimar a entrada é prudência');
  igual(previsto.valorDaSerie({ tipo: 'despesa', tipoValor: 'variavel' }, serie).valor, 510000,
    'despesa: a média');
});

caso('pendências', 'a fila junta vencidos, ocorrências esquecidas, fatura vencida e conta sem conferir', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const dia = '2027-03-20';
  await estado.aplicarEvento('conta.criada', {
    id: 'k1', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000, dataInicial: '2027-01-01',
  });
  await estado.aplicarEvento('conta.criada', {
    id: 'c1', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'k1',
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'boleto', tipo: 'despesa', valor: 5000, contaId: 'k1', categoriaId: 'x',
    dataCompetencia: '2027-03-15', dataCaixa: '2027-03-15', confirmado: false,
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'compra', tipo: 'despesa', valor: 8000, contaId: 'c1', categoriaId: 'x',
    dataCompetencia: '2027-02-10', dataCaixa: '2027-02-10', confirmado: true,
  });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'r1', nome: 'Plano', tipo: 'despesa', contaId: 'k1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 15000, dia: 5, inicio: '2027-02-05',
  });
  let e = await estado.calcular();
  let fila = pendencias.pendencias(e, dia);
  igual(fila.map((i) => i.tipo), ['conferir', 'ocorrencia', 'ocorrencia', 'fatura', 'vencido'],
    'da mais antiga para a mais nova');

  // Resolver cada um tira da fila.
  await estado.aplicarEvento('recorrencia.pulada', { id: 'r1', mes: '2027-02' });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'plano-mar', tipo: 'despesa', valor: 15000, contaId: 'k1', categoriaId: 'x', recorrenciaId: 'r1',
    dataCompetencia: '2027-03-05', dataCaixa: '2027-03-05', confirmado: true,
  });
  await estado.aplicarEvento('lancamento.alterado', { id: 'boleto', confirmado: true });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'pag', tipo: 'pagamento_fatura', valor: 8000, contaId: 'k1', contaDestinoId: 'c1',
    dataCompetencia: '2027-03-18', dataCaixa: '2027-03-18', confirmado: true,
  });
  await estado.aplicarEvento('conta.conferida', { id: 'k1', data: dia, saldoInformado: 72000, bateu: true });
  e = await estado.calcular();
  fila = pendencias.pendencias(e, dia);
  igual(fila, [], 'nada mais a fazer');
  igual(e.contas.k1.conferidaEm, dia, 'conferida em');
});


caso('categoria', 'a categoria aparece só nas áreas dela (D26)', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('categoria.criada', { id: 'mer', nome: 'Supermercado' });
  await estado.aplicarEvento('categoria.criada', {
    id: 'ir', nome: 'IR', natureza: 'despesa', areas: ['folha'], obrigatoria: true,
  });
  await estado.aplicarEvento('categoria.criada', { id: 'sau', nome: 'Saúde', areas: ['caixa', 'cartoes', 'folha'] });
  const e = await estado.calcular();
  const corrente = { tipo: 'corrente' };
  const folha = { tipo: 'folha' };
  igual(e.categorias.mer.areas, ['caixa', 'cartoes'], 'categoria antiga, ou criada sem dizer, é do dia a dia');
  igual(['mer', 'ir', 'sau'].filter((id) => categoriaNaArea(e.categorias[id], corrente)), ['mer', 'sau'],
    'na corrente, IR não existe');
  igual(['mer', 'ir', 'sau'].filter((id) => categoriaNaArea(e.categorias[id], folha)), ['ir', 'sau'],
    'na folha, supermercado não existe');
  verdade(e.categorias.ir.obrigatoria, 'IR é obrigatória: fora de gasto');
  igual(areasParaConta(folha), ['folha'], 'criada lançando na folha, é da folha');

  await estado.aplicarEvento('categoria.alterada', { id: 'mer', areas: ['caixa'] });
  igual((await estado.calcular()).categorias.mer.areas, ['caixa'], 'e muda quando se muda');
});


caso('folha', '★ folha de recebimentos avulsos: sem líquido previsto nem cobrança de contracheque', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente' });
  await ev('conta.criada', { id: 'fo', nome: 'Avaliações', tipo: 'folha', liquidoPara: 'cc' });
  await ev('categoria.criada', { id: 'sal', nome: 'Honorários', natureza: 'receita', areas: ['folha'] });
  await ev('recorrencia.criada', { id: 'r1', contaId: 'fo', tipoValor: 'estimada', dia: 5, inicio: '2027-01-01', tipo: 'receita', categoriaId: 'sal', valor: 100000 });
  let e = await estado.calcular();
  igual(e.contas.fo.recebimento, 'contracheque', 'o padrão é o contracheque mensal');
  verdade(holerite.liquidoPrevisto(e, 'fo', '2027-03', '2027-03-10') !== null, 'no contracheque há líquido previsto');
  verdade(pendencias.pendencias(e, '2027-03-20').some((p) => p.tipo === 'holerite'), 'e cobrança do contracheque');
  await ev('conta.alterada', { id: 'fo', recebimento: 'avulso' });
  e = await estado.calcular();
  igual(holerite.liquidoPrevisto(e, 'fo', '2027-03', '2027-03-10'), null, 'avulsa: nada previsto');
  verdade(!pendencias.pendencias(e, '2027-03-20').some((p) => p.tipo === 'holerite'), 'avulsa: ninguém cobra contracheque');
});

caso('folha', 'o holerite traz as linhas do mês, e o líquido zera a folha', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente' });
  await ev('conta.criada', { id: 'emp', nome: 'Consignado', tipo: 'divida' });
  await ev('conta.criada', { id: 'fo', nome: 'Folha', tipo: 'folha', liquidoPara: 'cc' });
  await ev('categoria.criada', { id: 'sal', nome: 'Salário base', natureza: 'receita', areas: ['folha'] });
  await ev('categoria.criada', { id: 'ir', nome: 'IR', natureza: 'despesa', areas: ['folha'], obrigatoria: true });
  await ev('categoria.criada', { id: 'sau', nome: 'Saúde', natureza: 'despesa', areas: ['caixa', 'folha'] });
  const serie = (id, d) => ev('recorrencia.criada', { id, contaId: 'fo', tipoValor: 'fixa', dia: 1, inicio: '2027-01-01', ...d });
  await serie('r-con', { tipo: 'transferencia', contaDestinoId: 'emp', valor: 60000 });
  await serie('r-sau', { tipo: 'despesa', categoriaId: 'sau', valor: 40000 });
  await serie('r-ir', { tipo: 'despesa', categoriaId: 'ir', valor: 100000 });
  await serie('r-sal', { tipo: 'receita', categoriaId: 'sal', valor: 820000 });

  let e = await estado.calcular();
  const linhas = holerite.linhasDoHolerite(e, 'fo', '2027-03', '2027-03-05');
  igual(linhas.map((l) => l.recorrenciaId), ['r-sal', 'r-ir', 'r-sau', 'r-con'],
    'a ordem do papel: entra, obrigatório, o resto, outras contas');
  igual(holerite.liquido(linhas), 620000, '8.200 − 1.000 − 400 − 600');

  for (const l of linhas) {
    await ev('lancamento.registrado', { ...l, id: 'l-' + l.recorrenciaId, confirmado: true, projetado: undefined });
  }
  await ev('lancamento.registrado', {
    id: 'liq', tipo: 'transferencia', valor: 620000, contaId: 'fo', contaDestinoId: 'cc',
    dataCompetencia: '2027-03-01', dataCaixa: '2027-03-01', confirmado: true,
  });
  e = await estado.calcular();
  igual(lanc.saldoReal(e, 'fo'), 0, 'a folha zera: é a conferência (D25)');
  igual(lanc.saldoReal(e, 'cc'), 620000, 'na corrente, uma linha só: o líquido');
  igual(holerite.linhasDoHolerite(e, 'fo', '2027-03', '2027-03-05'), [], 'nada mais a lançar em março');
  igual(holerite.rendaDisponivel(e, lanc.visiveis(e)), 720000,
    'renda disponível desconta só o obrigatório: o plano de saúde é gasto, não imposto');
});


caso('dívida', 'a taxa embutida no contrato sai do valor, das parcelas e da prestação', () => {
  const pv = 5000000;
  const i = 0.0182;
  const n = 42;
  const pmt = Math.round((pv * i) / (1 - (1 + i) ** -n));
  const achada = divida.taxaImplicita(pv, n, pmt);
  verdade(Math.abs(achada - i) < 0.00001, `achou ${achada}, esperava ${i}`);
  igual(divida.taxaImplicita(pv, n, Math.floor(pv / n)), 0, 'parcela que nem paga o valor não tem taxa');
});

caso('dívida', 'o saldo devedor: estimado pelo contrato, e a foto do banco manda', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const contrato = {
    valorTomado: 1200000, data: '2027-01-01', parcelas: 12, valorParcela: 110000, primeira: '2027-01-10', taxa: null,
  };
  await estado.aplicarEvento('conta.criada', { id: 'emp', nome: 'Empréstimo', tipo: 'divida', contrato });
  let e = await estado.calcular();
  let s = divida.situacao(e, 'emp', '2027-04-15');
  igual([s.parcelasPagas, s.restantes, s.somaRestante], [4, 8, 880000], '4 parcelas venceram, faltam 8');
  igual(s.origemTaxa, 'implicita', 'sem taxa informada nem fotos, a embutida no contrato');
  verdade(s.estimado && s.saldoDevedor > 0 && s.saldoDevedor < 1200000, 'estimado pelo calendário');
  igual(s.termina, '2027-12-10');
  igual(s.jurosFuturos, s.somaRestante - s.saldoDevedor, 'os dois quanto-falta da D22');

  await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2027-04-15', valor: 900000 });
  e = await estado.calcular();
  s = divida.situacao(e, 'emp', '2027-04-15');
  igual([s.saldoDevedor, s.estimado], [900000, false], 'no dia da foto, o número do banco, sem ~');
  const depois = divida.situacao(e, 'emp', '2027-05-15');
  verdade(depois.estimado && depois.saldoDevedor < 900000, 'depois da foto, estima a partir dela');
});

caso('dívida', 'a taxa observada entre duas fotos (D24)', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await estado.aplicarEvento('conta.criada', {
    id: 'emp', nome: 'Empréstimo', tipo: 'divida', foto: { data: '2027-01-01', valor: 1000000 },
    contrato: { valorTomado: 1000000, data: '2027-01-01', parcelas: 10, valorParcela: 120000, primeira: '2027-02-01', taxa: null },
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'p1', tipo: 'transferencia', valor: 120000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2027-02-01', dataCaixa: '2027-02-01', confirmado: true,
  });
  // Pagou 1.200, o saldo caiu 1.000: 200 foram juros, em um mês sobre 10.000 → 2%.
  await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2027-02-01', valor: 900000 });
  const e = await estado.calcular();
  const s = divida.situacao(e, 'emp', '2027-02-01');
  igual(s.origemTaxa, 'observada');
  verdade(Math.abs(s.taxa - 0.02) < 0.001, `taxa ${s.taxa}`);
});


caso('previsto', 'reajuste: cada mês com o valor que valia nele', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente' });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'alug', nome: 'Aluguel', tipo: 'despesa', contaId: 'k1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 60000, dia: 5, inicio: '2027-01-05',
  });
  await estado.aplicarEvento('recorrencia.reajustada', { id: 'alug', desde: '2027-04-05', valor: 70000 });
  let e = await estado.calcular();
  const valores = () => previsto
    .ocorrenciasPrevistas(e, '2027-01-01', '2027-06-30', '2027-01-01')
    .map((o) => o.valor / 100);
  igual(valores(), [600, 600, 600, 700, 700, 700], 'antes do reajuste, o valor antigo; depois, o novo');
  igual(e.recorrencias.alug.valores.map((v) => v.desde), ['2027-01-05', '2027-04-05'], 'a história fica guardada');

  await estado.aplicarEvento('recorrencia.alterada', { id: 'alug', valor: 72000 });
  e = await estado.calcular();
  igual(valores(), [600, 600, 600, 720, 720, 720], 'corrigir mexe no valor vigente, não na história');
});

caso('dívida', 'os juros de cada parcela, pelo contrato', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', {
    id: 'emp', nome: 'Empréstimo', tipo: 'divida',
    contrato: { valorTomado: 1000000, data: '2027-01-01', parcelas: 12, valorParcela: 94560, primeira: '2027-02-01', taxa: 0.02 },
  });
  const e = await estado.calcular();
  igual(divida.jurosDaParcela(e, 'emp', 1), 20000, 'a primeira: 2% sobre os R$ 10.000,00 tomados');
  verdade(divida.jurosDaParcela(e, 'emp', 12) < divida.jurosDaParcela(e, 'emp', 2), 'e diminui conforme a dívida cai');
});

// O empréstimo das verificações abaixo: 12 parcelas de R$ 1.000,00 a partir de
// 10/10/2024, incluído no app em 15/01/2025 — tudo no passado, para o teste
// não depender do dia em que roda. O mês da inclusão conta inteiro: a parcela
// de 10/01 cai.
const EMPRESTIMO = {
  valorTomado: 1000000, data: '2024-09-10', parcelas: 12, valorParcela: 100000,
  primeira: '2024-10-10', taxa: 0.02, incluidoEm: '2025-01-15',
};

async function comEmprestimo(pagaCom = 'cc', extra = {}) {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 2000000, dataInicial: '2025-01-01' });
  await estado.aplicarEvento('conta.criada', {
    id: 'emp', nome: 'Empréstimo', tipo: 'divida', dataInicial: '2025-01-15', pagaCom, contrato: { ...EMPRESTIMO, ...extra },
  });
  return estado.calcular();
}

caso('dívida', 'a parcela cai sozinha, e o que venceu antes do mês da inclusão não mexe em conta nenhuma', async () => {
  const e = await comEmprestimo();
  const doEmp = lanc.visiveis(e, '2025-12-31').filter((l) => l.contaDestinoId === 'emp');
  igual(doEmp.map((l) => l.parcelaDe.k), [4, 5, 6, 7, 8, 9, 10, 11, 12],
    'as 3 de out a dez/2024 ficam fora das contas; a de 10/01 cai — o mês da inclusão (15/01) conta inteiro');
  verdade(doEmp.every((l) => l.confirmado && l.automatico), 'realizadas sem ninguém confirmar');
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 9 * 100000, 'a corrente perdeu só as 9 do mês da inclusão em diante');
  igual(Object.keys(e.lancamentos).length, 0, 'e nada foi gravado: a parcela sai do contrato');
  igual(pendencias.pendencias(e, '2025-12-31').filter((p) => p.tipo !== 'conferir'), [],
    'parcela automática nunca vira pendência');
  const s = divida.situacao(e, 'emp', '2025-06-01');
  igual([s.parcelasPagas, s.antesDoApp, s.restantes], [8, 3, 4], 'a análise conta as anteriores como pagas');
  igual([s.totalDoContrato, s.jurosDoContrato], [1200000, 200000], '12 × 1.000 = 12.000, sobre 10.000 tomados');
});

caso('dívida', 'a parcela que ainda vai cair é prevista, e no dia vira realizada', async () => {
  const e = await comEmprestimo();
  const previstas = previsto.ocorrenciasPrevistas(e, '2025-06-01', '2025-06-30', '2025-06-01');
  igual(previstas.map((o) => [o.parcelaDe.k, o.projetado, o.confirmado]), [[9, true, false]], 'junho: a 9ª, prevista');
  const realizada = lanc.visiveis(e, '2025-06-10').find((l) => l.parcelaDe?.k === 9);
  verdade(realizada?.confirmado, 'no dia 10, ela já aconteceu');
  igual(previsto.ocorrenciasPrevistas(e, '2025-06-01', '2025-06-30', '2025-06-10'), [], 'e sai da projeção');
});

caso('dívida', 'paga com o cartão: a parcela é compra na fatura do mês dela', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'ct', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, dataInicial: '2025-01-01' });
  await estado.aplicarEvento('conta.criada', { id: 'emp', nome: 'Empréstimo', tipo: 'divida', pagaCom: 'ct', contrato: EMPRESTIMO });
  const e = await estado.calcular();
  const p = lanc.visiveis(e, '2025-03-15').find((l) => l.parcelaDe?.k === 6);
  igual([p.contaId, p.dataCompetencia, p.cicloFatura, p.dataCaixa], ['ct', '2025-03-10', '2025-04-03', '2025-04-10'],
    'compra de 10/03 fecha em 03/04 e vence em 10/04');
});

caso('dívida', 'a exceção, pela linha: corrigir uma parcela, ou dizer que não foi debitada', async () => {
  let e = await comEmprestimo();
  await estado.aplicarEvento('divida.parcelaCorrigida', { id: 'emp', k: 6, valor: 105000, data: '2025-03-12', contaId: 'cc' });
  await estado.aplicarEvento('divida.parcelaPulada', { id: 'emp', k: 7 });
  e = await estado.calcular();
  const ks = lanc.visiveis(e, '2025-12-31').filter((l) => l.contaDestinoId === 'emp').map((l) => l.parcelaDe.k).sort((a, b) => a - b);
  igual(ks, [4, 5, 6, 8, 9, 10, 11, 12], 'a 7ª não caiu');
  const sexta = lanc.visiveis(e, '2025-12-31').find((l) => l.parcelaDe?.k === 6);
  igual([sexta.valor, sexta.dataCaixa, sexta.automatico, sexta.corrigida], [105000, '2025-03-12', true, true],
    'a 6ª corrigida continua automática, com o valor e o dia do banco');
  igual(Object.keys(e.lancamentos).length, 0, 'e nada virou lançamento gravado — nem pendência quando a data passar');
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 7 * 100000 - 105000, 'só aquela parcela mudou de valor');
  igual(divida.situacao(e, 'emp', '2025-12-31').parcelasTotal, 12, 'o contrato continua igual');
  verdade(!lanc.visiveis(e, '2025-03-11').some((l) => l.parcelaDe?.k === 6), 'no dia 11 ainda não tinha caído');

  await estado.aplicarEvento('divida.parcelaCorrigida', { id: 'emp', k: 6, desfazer: true });
  await estado.aplicarEvento('divida.parcelaPulada', { id: 'emp', k: 7, pulada: false });
  e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 9 * 100000, 'desfeitas as duas, as automáticas voltam');
});

async function comDuasCorrentes() {
  await comEmprestimo();
  await estado.aplicarEvento('conta.criada', { id: 'c2', nome: 'Outra', tipo: 'corrente', saldoInicial: 2000000, dataInicial: '2025-01-01' });
  return estado.calcular();
}

caso('dívida', '★ trocar quem paga DAQUI PRA FRENTE não mexe nas parcelas que já caíram', async () => {
  await comDuasCorrentes();
  await estado.aplicarEvento('conta.alterada', { id: 'emp', pagaCom: 'c2', vigenteDesde: '2025-05-01' });
  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 4 * 100000, 'jan a abr continuam saindo da conta antiga');
  igual(lanc.saldoReal(e, 'c2'), 2000000 - 5 * 100000, 'de maio em diante, da nova');
  igual(e.contas.emp.historicoContrato.length, 1, 'a versão de antes ficou guardada');
});

caso('dívida', 'trocar quem paga DESDE O INÍCIO (cadastro errado) leva todas', async () => {
  await comDuasCorrentes();
  await estado.aplicarEvento('conta.alterada', { id: 'emp', pagaCom: 'c2' });
  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000);
  igual(lanc.saldoReal(e, 'c2'), 2000000 - 9 * 100000);
});

caso('dívida', 'reajuste da parcela daqui pra frente: as antigas mantêm o valor', async () => {
  await comEmprestimo();
  await estado.aplicarEvento('conta.alterada', { id: 'emp', contrato: { ...EMPRESTIMO, valorParcela: 120000 }, vigenteDesde: '2025-05-01' });
  const e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 4 * 100000 - 5 * 120000);
  const ks = lanc.visiveis(e, '2025-12-31').filter((l) => l.parcelaDe?.dividaId === 'emp').map((l) => l.id).sort();
  igual(new Set(ks).size, 9, 'nove parcelas, sem id repetido');
});

caso('dívida', '★ quitada no banco (foto zero) ou arquivada: a parcela para de cair', async () => {
  await comEmprestimo();
  await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2025-04-15', valor: 0 });
  let e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 4 * 100000, 'só jan a abr, até a foto zerada');

  await comEmprestimo();
  await estado.aplicarEvento('conta.arquivada', { id: 'emp', arquivada: true, data: '2025-06-20' });
  e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 6 * 100000, 'arquivada em 20/06: até junho');
  await estado.aplicarEvento('conta.arquivada', { id: 'emp', arquivada: false });
  e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 9 * 100000, 'desarquivada, o calendário volta inteiro');
});

caso('dívida', 'conta que paga parcelas por vir não se arquiva', async () => {
  const e = await comEmprestimo();
  igual(listas.dividaPagaPor(e, 'cc', '2025-05-01')?.id, 'emp', 'em maio ainda faltam parcelas');
  igual(listas.dividaPagaPor(e, 'cc', '2025-12-01'), null, 'depois da última, pode');
});

caso('dívida', '★ contrato posto numa dívida antiga não cobra os meses de antes de hoje', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 2000000, dataInicial: '2025-01-01' });
  await estado.aplicarEvento('conta.criada', { id: 'emp', nome: 'Empréstimo', tipo: 'divida', dataInicial: '2025-01-15' });
  const { salvarContrato } = await import('../app/contrato.js');
  const primeira = datas.somarMeses(datas.inicioDoMes(lanc.hoje()), -9);
  await salvarContrato(await estado.calcular(), 'emp', { valorTomado: 2000000, data: primeira, parcelas: 24, valorParcela: 100000, primeira }, 'cc');
  const e = await estado.calcular();
  const meses = lanc.visiveis(e, '2099-12-31').filter((l) => l.parcelaDe?.dividaId === 'emp').map((l) => l.dataCompetencia.slice(0, 7));
  igual(meses[0], lanc.hoje().slice(0, 7), 'a primeira que cai é a deste mês, não as nove de antes');
  igual(meses.length, 24 - 9);
});

caso('dívida', '★ a parcela paga à mão: o aviso pergunta, e "é a parcela" tira a automática', async () => {
  await comEmprestimo();
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'mao', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2025-03-10', dataCaixa: '2025-03-10', confirmado: true,
  });
  let e = await estado.calcular();
  const dobro = parcelas.parcelasEmDobro(e, lanc.lancados(e), '2025-12-31');
  igual(dobro.map((x) => [x.lancamento.id, x.parcela.parcelaDe.k]), [['mao', 6]], 'março: a automática e a manual');
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 10 * 100000, 'saiu duas vezes');

  await estado.aplicarEvento('lancamento.alterado', { id: 'mao', parcelaDe: { dividaId: 'emp', k: 6, total: 12 } });
  e = await estado.calcular();
  igual(parcelas.parcelasEmDobro(e, lanc.lancados(e), '2025-12-31'), [], 'marcada, nada em dobro');
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 9 * 100000, 'e a parcela sai uma vez só');
});

caso('dívida', 'amortizar: reduzir prazo e reduzir parcela, lado a lado', async () => {
  const e = await comEmprestimo();
  const sim = divida.simularAmortizacao(e, 'emp', 200000, '2025-05-15');
  verdade(!sim.quita, 'R$ 2.000 não quitam');
  verdade(sim.prazo.restantes < 5 && sim.prazo.mesesAMenos >= 1, `prazo: ${sim.prazo.restantes} restantes`);
  verdade(sim.parcela.parcela < 100000, `parcela: cai para ${sim.parcela.parcela}`);
  verdade(sim.prazo.economia > sim.parcela.economia, 'reduzir prazo economiza mais juros que reduzir parcela');

  await estado.aplicarEvento('lancamento.registrado', {
    id: 'am', tipo: 'transferencia', valor: 200000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2025-05-15', dataCaixa: '2025-05-15', confirmado: true, observacao: 'amortização',
  });
  await estado.aplicarEvento('divida.amortizada', {
    id: 'emp', lancamentoId: 'am', data: '2025-05-15', valor: 200000, modo: 'parcela', parcela: sim.parcela.parcela,
  });
  let depois = await estado.calcular();
  const parcelas = lanc.visiveis(depois, '2025-12-31').filter((l) => l.automatico && l.contaDestinoId === 'emp');
  igual(parcelas.filter((l) => l.dataCompetencia > '2025-05-15').map((l) => l.valor),
    Array(4).fill(sim.parcela.parcela), 'reduzir parcela: as 4 que faltam com o valor novo');
  igual(parcelas.filter((l) => l.dataCompetencia < '2025-05-15').map((l) => l.valor), Array(5).fill(100000),
    'as de antes não mudam');

  await estado.aplicarEvento('lancamento.removido', { id: 'am' });
  depois = await estado.calcular();
  igual(divida.situacao(depois, 'emp', '2025-06-01').valorParcela, 100000, 'apagada a transferência, a amortização some junto');
});

caso('dívida', 'amortizar reduzindo prazo encurta o calendário', async () => {
  let e = await comEmprestimo();
  const sim = divida.simularAmortizacao(e, 'emp', 200000, '2025-05-15');
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'am', tipo: 'transferencia', valor: 200000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2025-05-15', dataCaixa: '2025-05-15', confirmado: true,
  });
  await estado.aplicarEvento('divida.amortizada', {
    id: 'emp', lancamentoId: 'am', data: '2025-05-15', valor: 200000, modo: 'prazo', restantes: sim.prazo.restantes, ultima: sim.prazo.ultima,
  });
  e = await estado.calcular();
  const s = divida.situacao(e, 'emp', '2025-05-16');
  igual([s.parcelasTotal, s.termina], [8 + sim.prazo.restantes, sim.prazo.termina], 'termina antes, como simulado');
  const quita = divida.simularAmortizacao(e, 'emp', 99999999, '2025-05-16');
  verdade(quita.quita && quita.valor === s.saldoDevedor, 'valor acima do saldo: quita pelo saldo');
});

caso('dívida', 'no mesmo dia, a foto tirada antes de amortizar não apaga a amortização', async () => {
  let e = await comEmprestimo();
  await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2025-05-15', valor: 500000 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'am', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2025-05-15', dataCaixa: '2025-05-15', confirmado: true,
  });
  await estado.aplicarEvento('divida.amortizada', { id: 'emp', lancamentoId: 'am', data: '2025-05-15', valor: 100000, modo: 'prazo', restantes: 3 });
  e = await estado.calcular();
  let s = divida.situacao(e, 'emp', '2025-05-15');
  igual([s.saldoDevedor, s.estimado, s.amortizouDepois], [400000, true, true], 'foto − amortização, com ~');
  await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2025-05-15', valor: 395000 });
  e = await estado.calcular();
  s = divida.situacao(e, 'emp', '2025-05-15');
  igual([s.saldoDevedor, s.estimado], [395000, false], 'a foto tirada depois já inclui a amortização, e manda');
});

caso('dívida', 'consignado: a parcela já vem pronta no holerite, e conta no líquido', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente' });
  await ev('conta.criada', { id: 'fo', nome: 'Folha', tipo: 'folha', liquidoPara: 'cc' });
  await ev('conta.criada', {
    id: 'emp', nome: 'Consignado', tipo: 'divida', pagaCom: 'fo',
    contrato: { valorTomado: 1000000, data: '2027-01-01', parcelas: 24, valorParcela: 60000, primeira: '2027-02-05', taxa: null, incluidoEm: '2027-01-01' },
  });
  await ev('categoria.criada', { id: 'sal', nome: 'Salário base', natureza: 'receita', areas: ['folha'] });
  await ev('recorrencia.criada', { id: 'r-sal', tipo: 'receita', contaId: 'fo', categoriaId: 'sal', tipoValor: 'fixa', valor: 500000, dia: 5, inicio: '2027-01-05' });
  const e = await estado.calcular();
  const linhas = holerite.linhasDoHolerite(e, 'fo', '2027-03', '2027-03-01');
  igual(linhas.map((l) => [l.recorrenciaId, Boolean(l.automatico)]), [['r-sal', false], [null, true]],
    'o salário a lançar, e a parcela que cai sozinha');
  igual(holerite.liquido(linhas), 440000, '5.000 − 600 do consignado');

  // Lançado o mês: a renda líquida desconta o consignado, e o líquido que
  // vai para a corrente não desconta — ele é a própria renda líquida.
  await ev('categoria.criada', { id: 'ir', nome: 'IR', natureza: 'despesa', areas: ['folha'], obrigatoria: true });
  await ev('lancamento.registrado', { id: 's', tipo: 'receita', valor: 500000, contaId: 'fo', categoriaId: 'sal', recorrenciaId: 'r-sal', dataCompetencia: '2027-03-05', confirmado: true });
  await ev('lancamento.registrado', { id: 'i', tipo: 'despesa', valor: 50000, contaId: 'fo', categoriaId: 'ir', dataCompetencia: '2027-03-05', confirmado: true });
  await ev('lancamento.registrado', { id: 'q', tipo: 'transferencia', valor: 390000, contaId: 'fo', contaDestinoId: 'cc', dataCompetencia: '2027-03-05', confirmado: true });
  const depois = await estado.calcular();
  const doMes = lanc.visiveis(depois, '2027-03-31').filter((l) => l.dataCompetencia.slice(0, 7) === '2027-03');
  igual(holerite.rendaDaFolha(depois, doMes, new Set(['fo'])), { bruta: 500000, descontos: 50000, emprestimos: 60000, liquida: 390000 },
    'bruta 5.000; descontos 500 de IR; empréstimos 600 do consignado; líquida 3.900');
});

caso('dívida', 'a série que a primeira versão criava não projeta mais nem repete o mês já lançado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', dataInicial: '2025-01-01' });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'velha', nome: 'Parcela', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'emp', tipoValor: 'fixa', valor: 100000, dia: 10, inicio: '2025-02-10',
  });
  await estado.aplicarEvento('conta.criada', {
    id: 'emp', nome: 'Empréstimo', tipo: 'divida', pagaCom: 'cc', contrato: { ...EMPRESTIMO, recorrenciaId: 'velha' },
  });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'pela-serie', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'emp',
    dataCompetencia: '2025-02-10', dataCaixa: '2025-02-10', confirmado: true, recorrenciaId: 'velha',
  });
  const e = await estado.calcular();
  igual(previsto.ocorrenciasPrevistas(e, '2025-03-01', '2025-03-31', '2025-03-01').map((o) => o.id), ['auto:emp:6'],
    'março: só a parcela do contrato, não a da série velha');
  const fev = lanc.visiveis(e, '2025-02-28').filter((l) => l.contaDestinoId === 'emp' && l.dataCompetencia >= '2025-02-01');
  igual(fev.map((l) => l.id), ['pela-serie'], 'fevereiro já lançado pela série: não cai de novo');
});

caso('cartão', 'a compra pode cair na fatura vizinha, sem mudar a data dela', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'ct', nome: 'Cartão', tipo: 'cartao', diaFechamento: 25, diaVencimento: 5 });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'c1', tipo: 'despesa', valor: 10000, contaId: 'ct', dataCompetencia: '2027-03-24', confirmado: true,
  });
  let e = await estado.calcular();
  igual([e.lancamentos.c1.cicloFatura, e.lancamentos.c1.dataCaixa], ['2027-03-25', '2027-04-05'], 'pela data: fecha 25/03');
  await estado.aplicarEvento('lancamento.alterado', { id: 'c1', faturaDesloca: 1 });
  e = await estado.calcular();
  igual([e.lancamentos.c1.dataCompetencia, e.lancamentos.c1.cicloFatura, e.lancamentos.c1.dataCaixa],
    ['2027-03-24', '2027-04-25', '2027-05-05'], 'movida: a data fica, a fatura é a seguinte');
  await estado.aplicarEvento('lancamento.alterado', { id: 'c1', faturaDesloca: -1 });
  e = await estado.calcular();
  igual(e.lancamentos.c1.cicloFatura, '2027-02-25', 'e para trás também');
});

caso('previsto', 'o mês seguinte de uma conta fixa vem com as etiquetas e a descrição do último', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'k1', nome: 'Corrente', tipo: 'corrente' });
  await estado.aplicarEvento('recorrencia.criada', {
    id: 'alug', nome: 'Aluguel', tipo: 'despesa', contaId: 'k1', categoriaId: 'x',
    tipoValor: 'fixa', valor: 60000, dia: 5, inicio: '2027-01-05', etiquetas: ['casa'],
  });
  let e = await estado.calcular();
  igual(previsto.ocorrenciasPrevistas(e, '2027-01-01', '2027-01-31', '2027-01-01')[0].etiquetas, ['casa'],
    'antes de lançar: as da série');
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'jan', tipo: 'despesa', valor: 60000, contaId: 'k1', categoriaId: 'x', recorrenciaId: 'alug',
    dataCompetencia: '2027-01-05', confirmado: true, etiquetas: ['casa', 'apto'], detalheId: 'imob',
  });
  e = await estado.calcular();
  const fev = previsto.ocorrenciasPrevistas(e, '2027-02-01', '2027-02-28', '2027-01-10')[0];
  igual([fev.etiquetas, fev.detalheId], [['casa', 'apto'], 'imob'], 'depois: as do último lançado');
});

caso('investimento', 'no banco: aplicar sai da corrente, resgatar volta, e o ganho é rendimento', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Investimentos do banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 500000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-01-10', confirmado: true });
  let e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 500000, 'a aplicação saiu da corrente');
  let p = investimentos.posicao(e, 'cdb', '2025-02-01');
  igual([p.valorAtual, p.rendeu, p.estimado], [500000, 0, true], 'sem valor informado: vale o aplicado, com ~');

  await ev('ativo.avaliado', { id: 'cdb', data: '2025-06-01', valor: 510000 });
  e = await estado.calcular();
  p = investimentos.posicao(e, 'cdb', '2025-06-01');
  igual([p.valorAtual, p.rendeu, p.estimado], [510000, 10000, false], 'o valor do banco manda');

  await ev('lancamento.registrado', { id: 'r1', tipo: 'resgate', valor: 518000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-07-01', confirmado: true });
  await ev('lancamento.registrado', { id: 'j1', tipo: 'provento', valor: 5000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-07-01', confirmado: true });
  e = await estado.calcular();
  p = investimentos.posicao(e, 'cdb', '2025-07-01');
  igual([p.valorAtual, p.rendeu, p.encerrado], [0, 23000, true], 'resgate total: rendeu 180 + 50 de provento');
  igual(lanc.saldoReal(e, 'cc'), 1000000 - 500000 + 518000 + 5000, 'resgate e provento voltaram para a corrente');
  const r = investimentos.resumoDaConta(e, e.contas.inv, '2025-07-01');
  igual([r.valorAtual, r.rendeu, r.caixa], [0, 23000, 0], 'no banco não há caixa parado');
  const doMes = lanc.visiveis(e, '2025-07-31');
  igual(holerite.rendaDaFolha(e, doMes, new Set(['cc'])).bruta, 0, 'provento não é receita');
});

caso('investimento', 'na própria corretora: aporte vira caixa parado, aplicar tira dele', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await ev('conta.criada', { id: 'cor', nome: 'Corretora', tipo: 'investimento' });
  await ev('ativo.criado', { id: 'tes', contaId: 'cor', nome: 'Tesouro', classe: 'tesouro' });
  await ev('lancamento.registrado', { id: 't1', tipo: 'transferencia', valor: 300000, contaId: 'cc', contaDestinoId: 'cor', dataCompetencia: '2025-01-05', confirmado: true });
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 200000, contaId: 'cor', ativoId: 'tes', dataCompetencia: '2025-01-06', confirmado: true });
  await ev('ativo.avaliado', { id: 'tes', data: '2025-03-01', valor: 210000 });
  const e = await estado.calcular();
  const r = investimentos.resumoDaConta(e, e.contas.cor, '2025-03-01');
  igual([r.caixa, r.valorAtual, r.investido, r.rendeu], [100000, 310000, 300000, 10000],
    'caixa 1.000 + tesouro 2.100; aportado 3.000; rendeu 100');
});

caso('investimento', 'conta sem ativos: o valor informado mostra quanto rendeu', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000 });
  await ev('conta.criada', { id: 'poup', nome: 'Poupança', tipo: 'investimento' });
  await ev('lancamento.registrado', { id: 't1', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'poup', dataCompetencia: '2025-01-05', confirmado: true });
  await ev('conta.fotografada', { id: 'poup', data: '2025-02-05', valor: 101000 });
  await ev('lancamento.registrado', { id: 't2', tipo: 'transferencia', valor: 50000, contaId: 'cc', contaDestinoId: 'poup', dataCompetencia: '2025-02-10', confirmado: true });
  const e = await estado.calcular();
  const r = investimentos.resumoDaConta(e, e.contas.poup, '2025-02-20');
  igual([r.valorAtual, r.investido, r.rendeu], [151000, 150000, 1000], 'o rendimento da foto acompanha o aporte de depois');
});

caso('investimento', 'ação: preço médio da B3, venda pelas compras mais antigas, valor pela cotação', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 2000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'petr', contaId: 'inv', nome: 'PETR4', classe: 'acoes', unidade: 'cotas' });
  const op = (id, tipo, data, quantidade, preco, taxas = 0) => ev('lancamento.registrado', {
    id, tipo, contaId: 'cc', ativoId: 'petr', dataCompetencia: data, confirmado: true, quantidade, preco, taxas,
    valor: tipo === 'aplicacao' ? Math.round(quantidade * preco) + taxas : Math.round(quantidade * preco) - taxas,
  });
  await op('c1', 'aplicacao', '2025-02-01', 100, 3000, 500);
  await op('c2', 'aplicacao', '2025-03-01', 100, 4000);
  await op('v1', 'resgate', '2025-04-01', 50, 4500);
  await ev('ativo.avaliado', { id: 'petr', data: '2025-04-05', preco: 4200 });
  const e = await estado.calcular();
  const p = investimentos.posicao(e, 'petr', '2025-04-05');
  igual([p.quantidade, Math.round(p.precoMedio * 10) / 10], [150, 3502.5], '150 na mão; médio (3.005 + 4.000) / 200');
  igual(p.custo, 525375, 'a venda tira 50 ao preço médio, sem mudar o médio');
  igual(p.valorAtual, 630000, '150 × R$ 42,00');
  igual(p.rendeu, 630000 + 225000 - 700500, 'valor + o que voltou − o que foi pago');
  igual(p.lotes.map((l) => [l.data, l.resta]), [['2025-02-01', 50], ['2025-03-01', 100]], 'a venda consumiu a compra mais antiga');
  igual(Math.round(p.lotes[0].variacao * 100), 40, 'a primeira compra, de R$ 30, subiu 40%');
  igual(lanc.saldoReal(e, 'cc'), 2000000 - 300500 - 400000 + 225000, 'compra e venda pela corrente');
});

caso('investimento', 'aplicação de antes de a conta entrar no app não mexe nela, e o período aparece', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000, dataInicial: '2026-09-01' });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  let e = await estado.calcular();
  igual(investimentos.contaDaOperacao(e, e.contas.inv, '2025-03-01'), null, 'antes do marco da corrente: conta nenhuma');
  igual(investimentos.contaDaOperacao(e, e.contas.inv, '2026-09-15'), 'cc', 'depois: a corrente');
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('lancamento.registrado', { id: 'a0', tipo: 'aplicacao', valor: 1000000, contaId: null, ativoId: 'cdb', dataCompetencia: '2025-09-01', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-09-01', valor: 1120000 });
  e = await estado.calcular();
  igual(lanc.saldoReal(e, 'cc'), 1000000, 'a corrente não perdeu nada');
  const p = investimentos.posicao(e, 'cdb', '2026-09-01');
  igual([p.desde, p.rendeu, Math.round(p.aoAno * 1000)], ['2025-09-01', 120000, 120], 'um ano: rendeu 12%, 12% ao ano');
});

// ── envelopes (design/11) ─────────────────────────────────────────────────

/** Uma corrente, um banco com CDB e os envelopes do exemplo dele. */
async function baseDeEnvelopes() {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 500000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  for (const [id, nome] of [['res', 'Reserva'], ['ipva', 'IPVA 2027'], ['via', 'Viagem']]) {
    await ev('envelope.criado', { id, nome });
  }
  return ev;
}

const aporte = (id, lugarId, para, valor, data, de = null) =>
  estado.aplicarEvento('envelope.alocado', { id, lugarId, de, para, valor, data });

caso('envelope', '★ distribuir: aportes do sem dono, e o rendimento segue a fração', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 2000000, contaId: null, ativoId: 'cdb', dataCompetencia: '2025-01-10', confirmado: true });
  await aporte('x1', 'cdb', 'res', 1500000, '2025-01-10');
  await aporte('x2', 'cdb', 'ipva', 135000, '2025-01-10');
  let r = envelopes.donosNoDia(await estado.calcular(), '2025-01-10');
  igual([r.porEnvelope.get('res').total, r.porEnvelope.get('ipva').total, r.porLugar.get('cdb').semDono], [1500000, 135000, 365000],
    'chegou sem dono, e os aportes deram dono');
  await ev('ativo.avaliado', { id: 'cdb', data: '2025-06-01', valor: 2020000 });
  r = envelopes.donosNoDia(await estado.calcular(), '2025-06-01');
  igual([r.porEnvelope.get('res').total, r.porEnvelope.get('ipva').total, r.porLugar.get('cdb').semDono], [1515000, 136350, 368650],
    'o CDB rendeu 1%: cada um na sua proporção');
  igual([r.porEnvelope.get('res').posto, r.porEnvelope.get('res').rendeu], [1500000, 15000], 'aportou 15.000, rendeu 150');
  igual(r.porEnvelope.get('res').extrato.map((x) => x.tipo), ['aporte'], 'o extrato do envelope tem o aporte');
});

caso('previsão', 'auditoria: pagamento agendado para o mês seguinte não tira a fatura do previsto; transferência interna no Geral não sai', async () => {
  const ev = await baseDeRelatorios();
  await ev('conta.criada', { id: 'esp', nome: 'Carteira', tipo: 'especie' });
  await lanc1('c1', 'despesa', 10000, 'cart', '2026-10-10', { categoriaId: 'merc' });
  // O pagamento da fatura que vence 05/11, agendado para o dia.
  await ev('lancamento.registrado', { id: 'pg', tipo: 'pagamento_fatura', valor: 10000, contaId: 'cc', contaDestinoId: 'cart', dataCompetencia: '2026-11-05', dataCaixa: '2026-11-05', confirmado: false });
  await ev('recorrencia.criada', { id: 'rt', nome: 'para a carteira', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'esp', valor: 5000, dia: 20, inicio: '2026-10-20' });
  const e = await estado.calcular();
  const p = previsto.saldoPrevisto(e, 'cc', '2026-10-15');
  igual(p.proximas.map((f) => f.valor), [10000], 'a fatura aberta é a próxima fatura em outubro, mesmo com o pagamento agendado em novembro');
  igual(p.partes.recorrentes, 5000, 'sozinha, a corrente vê a transferência para a carteira sair');
  const noGeral = previsto.saldoPrevisto(e, 'cc', '2026-10-15', new Set(['cc', 'esp']));
  igual(noGeral.partes.recorrentes, 0, 'no Geral, corrente → carteira não sai do conjunto');
});

caso('investimento', 'o mês dos investimentos: saldo, aporte e rendimento fecham entre si', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 2000000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2026-09-10', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-09-30', valor: 2020000 });
  await ev('lancamento.registrado', { id: 'a2', tipo: 'aplicacao', valor: 100000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2026-10-10', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-10-31', valor: 2130000 });
  const e = await estado.calcular();
  const ids = new Set(['inv']);
  const set = relatorios.mesDosInvestimentos(e, ids, '2026-09', '2026-11-15');
  igual([set.inicio, set.aportado, set.rendeu, set.fim], [0, 2000000, 20000, 2020000], 'setembro: aportou 20.000, rendeu 200');
  const out = relatorios.mesDosInvestimentos(e, ids, '2026-10', '2026-11-15');
  igual([out.inicio, out.aportado, out.resgatado, out.rendeu, out.fim], [2020000, 100000, 0, 10000, 2130000], 'outubro: começa onde setembro acabou, aporta 1.000, rende 100');
  igual(out.inicio + out.aportado - out.resgatado + out.rendeu, out.fim, 'começo + aporte − resgate + rendimento = fim');
});

caso('envelope', 'a evolução: aportado e rendimento no fim de cada mês, partindo do zero', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 2000000, contaId: null, ativoId: 'cdb', dataCompetencia: '2025-01-10', confirmado: true });
  await aporte('x1', 'cdb', 'res', 1500000, '2025-01-10');
  await ev('ativo.avaliado', { id: 'cdb', data: '2025-06-01', valor: 2020000 });
  const meses = ['2024-11', '2024-12', '2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06'];
  const ev1 = envelopes.evolucaoDosEnvelopes(await estado.calcular(), ['res'], meses, 'mes', '2025-06-15');
  igual(ev1.map((p) => p.balde)[0], '2024-12', 'novembro sai; dezembro fica, zerado, como ponto de partida');
  igual([ev1[0].total, ev1[0].aportado], [0, 0], 'antes do aporte, nada');
  const fim = ev1.at(-1);
  igual([fim.dia, fim.total, fim.aportado, fim.rendeu], ['2025-06-15', 1515000, 1500000, 15000], 'o mês que corre vale hoje: aportou 15.000, rendeu 150');
  const porAno = envelopes.evolucaoDosEnvelopes(await estado.calcular(), ['res'], meses, 'ano', '2025-06-15');
  igual(porAno.map((p) => [p.balde, p.total]), [['2024', 0], ['2025', 1515000]], 'por ano, o fim de cada ano');
});

caso('envelope', '★ mover leva o dono: o IPVA da corrente vai para o CDB sem mudar de valor', async () => {
  const ev = await baseDeEnvelopes();
  await aporte('x1', 'cc', 'ipva', 100000, '2025-02-01');
  let r = envelopes.donosNoDia(await estado.calcular(), '2025-02-01');
  igual([r.porLugar.get('cc').donos.get('ipva'), r.porLugar.get('cc').semDono], [100000, 400000], 'na corrente: valor fixo do IPVA, o resto sem dono');
  await ev('lancamento.registrado', {
    id: 'a1', tipo: 'aplicacao', valor: 200000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-02-05', confirmado: true,
    donos: [{ envelopeId: 'ipva', valor: 100000 }],
  });
  await ev('lancamento.registrado', { id: 'd1', tipo: 'despesa', valor: 50000, contaId: 'cc', categoriaId: 'x', dataCompetencia: '2025-02-06', confirmado: true });
  r = envelopes.donosNoDia(await estado.calcular(), '2025-02-10');
  igual([r.porLugar.get('cc').donos.get('ipva') ?? 0, r.porLugar.get('cc').semDono], [0, 250000], 'a corrente: o IPVA saiu, o gasto saiu do sem dono');
  igual([r.porLugar.get('cdb').donos.get('ipva'), r.porLugar.get('cdb').semDono], [100000, 100000], 'no CDB: IPVA 1.000 + sem dono 1.000');
  igual([r.porEnvelope.get('ipva').total, r.porEnvelope.get('ipva').posto], [100000, 100000], 'o IPVA só mudou de lugar');
  igual(r.porEnvelope.get('ipva').extrato.map((x) => x.tipo), ['movido', 'aporte'], 'e o extrato mostra a mudança de lugar');

  // Resgatar dizendo o dono: chega à corrente ainda sendo dele (D18).
  await ev('lancamento.registrado', {
    id: 'r1', tipo: 'resgate', valor: 30000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-03-01', confirmado: true,
    donos: [{ envelopeId: 'ipva', valor: 30000 }],
  });
  // Sem dizer: sai do sem dono.
  await ev('lancamento.registrado', { id: 'r2', tipo: 'resgate', valor: 20000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-03-01', confirmado: true });
  r = envelopes.donosNoDia(await estado.calcular(), '2025-03-02');
  igual([r.porLugar.get('cdb').donos.get('ipva'), r.porLugar.get('cdb').semDono], [70000, 80000], 'no CDB: cada resgate saiu de quem devia');
  igual(r.porLugar.get('cc').donos.get('ipva'), 30000, 'na corrente, o resgatado continua do IPVA');
  igual(r.porEnvelope.get('ipva').total, 100000, 'o envelope não mudou');
});

caso('envelope', 'no mesmo dia vale a ordem do registro: aportar na corrente e logo aplicar', async () => {
  const ev = await baseDeEnvelopes();
  await aporte('x1', 'cc', 'ipva', 30000, '2025-04-01');
  await ev('lancamento.registrado', {
    id: 'a1', tipo: 'aplicacao', valor: 50000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-04-01', confirmado: true,
    donos: [{ envelopeId: 'ipva', valor: 30000 }],
  });
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-04-01');
  igual([r.porLugar.get('cdb').donos.get('ipva'), r.porLugar.get('cc').donos.get('ipva') ?? 0], [30000, 0], 'o IPVA foi junto para o CDB');
});

caso('envelope', 'o aporte vale a partir da data: o rendimento de antes fica com o sem dono', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 1000000, contaId: null, ativoId: 'cdb', dataCompetencia: '2025-01-01', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2025-06-01', valor: 1100000 });
  await aporte('x1', 'cdb', 'via', 550000, '2025-07-01');
  await ev('ativo.avaliado', { id: 'cdb', data: '2025-12-01', valor: 1210000 });
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-12-01');
  igual([r.porEnvelope.get('via').total, r.porEnvelope.get('via').rendeu], [605000, 55000], 'metade do CDB desde julho: rendeu só o de depois');
  igual(r.porLugar.get('cdb').semDono, 605000, 'a outra metade, sem dono');
});

caso('envelope', 'o valor informado hoje vale para o aporte de hoje: distribui-se o que está lá', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 1000000, contaId: null, ativoId: 'cdb', dataCompetencia: '2025-01-01', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2025-10-03', valor: 1210000 });
  await aporte('x1', 'cdb', 'ipva', 135000, '2025-10-03');
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-10-03');
  igual([r.porEnvelope.get('ipva').total, r.porLugar.get('cdb').semDono], [135000, 1075000], 'aportou 1.350: tem 1.350');
});

caso('envelope', '"inteiro": o que chega no ativo é do envelope, e o rendimento todo também', async () => {
  const ev = await baseDeEnvelopes();
  await ev('ativo.criado', { id: 'prev', contaId: 'inv', nome: 'Previdência', classe: 'previdencia' });
  await ev('envelope.criado', { id: 'apos', nome: 'Aposentadoria', inteiros: ['prev'] });
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 100000, contaId: null, ativoId: 'prev', dataCompetencia: '2025-01-01', confirmado: true });
  await ev('lancamento.registrado', { id: 'a2', tipo: 'aplicacao', valor: 50000, contaId: 'cc', ativoId: 'prev', dataCompetencia: '2025-02-01', confirmado: true });
  await ev('ativo.avaliado', { id: 'prev', data: '2025-03-01', valor: 160000 });
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-03-01');
  igual([r.porEnvelope.get('apos').total, r.porLugar.get('prev').semDono], [160000, 0], 'tudo da aposentadoria');
  igual([r.porEnvelope.get('apos').posto, r.porEnvelope.get('apos').rendeu], [150000, 10000], 'entrou 1.500, rendeu 100');
});

caso('envelope', 'remanejar é resgatar de um e aportar no outro, e os dois extratos mostram', async () => {
  await baseDeEnvelopes();
  await aporte('x1', 'cc', 'via', 50000, '2025-02-01');
  await aporte('x2', 'cc', 'ipva', 30000, '2025-02-02', 'via');
  await aporte('x3', 'cc', null, 5000, '2025-02-03', 'via');
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-02-05');
  igual([r.porEnvelope.get('via').total, r.porEnvelope.get('ipva').total, r.porLugar.get('cc').semDono], [15000, 30000, 455000],
    'viagem 500 − 300 para o IPVA − 50 de volta ao sem dono');
  igual(r.porEnvelope.get('via').extrato.map((x) => x.tipo), ['resgate', 'remanejo', 'aporte'], 'o extrato da viagem');
  igual(r.porEnvelope.get('ipva').extrato.map((x) => [x.tipo, x.de]), [['remanejo', 'via']], 'o do IPVA diz de onde veio');
});

caso('envelope', 'gastar dinheiro de envelope sem dizer deixa o sem dono negativo à vista', async () => {
  const ev = await baseDeEnvelopes();
  await aporte('x1', 'cc', 'ipva', 400000, '2025-02-01');
  await ev('lancamento.registrado', { id: 'd1', tipo: 'despesa', valor: 200000, contaId: 'cc', categoriaId: 'x', dataCompetencia: '2025-02-06', confirmado: true });
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-02-10');
  igual([r.porLugar.get('cc').donos.get('ipva'), r.porLugar.get('cc').semDono], [400000, -100000], 'o IPVA continua; o sem dono fica −1.000');
});

caso('envelope', '★ o gasto pago pelo envelope sai do que ele tem na conta, e o resto é estouro', async () => {
  const ev = await baseDeEnvelopes();
  await aporte('x1', 'cc', 'ipva', 150000, '2026-01-05');
  await ev('lancamento.registrado', {
    id: 'g1', tipo: 'despesa', valor: 180000, contaId: 'cc', categoriaId: 'imp', custeadoPor: 'ipva',
    dataCompetencia: '2026-01-20', confirmado: true,
  });
  const e = await estado.calcular();
  igual(e.lancamentos.g1.extraordinario, true, 'gasto do envelope é extraordinário por construção (D19)');
  const r = envelopes.donosNoDia(e, '2026-01-31');
  const ipva = r.porEnvelope.get('ipva');
  igual([ipva.total, ipva.custo, ipva.financiado, ipva.estouro], [0, 180000, 150000, 30000], 'custou 1.800: 1.500 do envelope, 300 do caixa comum');
  igual(r.porLugar.get('cc').semDono, 500000 - 180000, 'a corrente fecha: o sem dono é o saldo');
  igual(ipva.extrato[0].tipo, 'gasto', 'o gasto aparece no extrato do envelope');
  igual(envelopes.estadoDoEnvelope(e.envelopes.ipva, ipva), 'em uso', 'já pagou algo: em uso');
});

caso('envelope', 'no cartão, o gasto do envelope sai da corrente que paga a fatura, no dia da compra', async () => {
  const ev = await baseDeEnvelopes();
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 25, diaVencimento: 5, pagaCom: 'cc' });
  await aporte('x1', 'cc', 'via', 100000, '2026-03-01');
  await ev('lancamento.registrado', {
    id: 'g1', tipo: 'despesa', valor: 60000, contaId: 'cart', categoriaId: 'hotel', custeadoPor: 'via',
    dataCompetencia: '2026-03-10', confirmado: true,
  });
  const r = envelopes.donosNoDia(await estado.calcular(), '2026-03-11');
  igual([r.porEnvelope.get('via').total, r.porEnvelope.get('via').estouro, r.porLugar.get('cc').donos.get('via')], [40000, 0, 40000],
    'a viagem pagou o hotel no cartão com o que tinha na corrente');
});

caso('envelope', 'encerrar e abrir o próximo: IPVA 2027 vira IPVA 2028, um ano depois', async () => {
  await baseDeEnvelopes();
  await estado.aplicarEvento('envelope.alterado', { id: 'ipva', alvoValor: 180000, inicio: '2026-02-01', alvoData: '2027-01-31' });
  await estado.aplicarEvento('envelope.encerrado', { id: 'ipva', data: '2027-01-31' });
  let e = await estado.calcular();
  igual(envelopes.envelopesAtivos(e).map((v) => v.id).includes('ipva'), false, 'encerrado sai dos que estão em uso');
  igual(envelopes.estadoDoEnvelope(e.envelopes.ipva, {}), 'encerrado', 'e o estado diz');
  igual(envelopes.proximoDoProjeto(e.envelopes.ipva), { nome: 'IPVA 2028', alvoValor: 180000, inicio: '2027-02-01', alvoData: '2028-01-31' },
    'o próximo: mesmo alvo, um ano depois');
  igual(envelopes.proximoDoProjeto({ nome: 'Reforma', alvoData: '2027-05-31' }).nome, 'Reforma (próximo)', 'sem ano no nome');
  await estado.aplicarEvento('envelope.reaberto', { id: 'ipva' });
  e = await estado.calcular();
  igual(e.envelopes.ipva.encerradoEm, null, 'e pode ser reaberto');
});

caso('envelope', 'projeto: "no ritmo, deveria ter", quanto falta e quanto por mês', () => {
  const ipva = { alvoValor: 180000, inicio: '2026-02-01', alvoData: '2027-01-31' };
  const n = envelopes.numerosDoEnvelope(ipva, 100000, '2026-10-03');
  igual([n.deveriaTer, n.falta, n.mesesRestantes, n.porMes], [135000, 80000, 3, 26667], 'fev a out = 9 de 12 meses');
  igual(envelopes.numerosDoEnvelope({ alvoValor: 3000000 }, 1200000, '2026-10-03').deveriaTer, null, 'o que acumula não tem ritmo');
  igual(envelopes.numerosDoEnvelope(ipva, 190000, '2026-10-03').completo, true, 'chegou no alvo: completo');
});

// ── relatórios (design/12) ────────────────────────────────────────────────

/** Uma corrente, um cartão pago por ela, uma folha, categorias e um envelope. */
async function baseDeRelatorios() {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 500000, titular: 'p1' });
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 25, diaVencimento: 5, pagaCom: 'cc', titular: 'p2' });
  await ev('conta.criada', { id: 'fol', nome: 'Folha', tipo: 'folha' });
  for (const [id, nome, extra] of [['merc', 'Mercado', {}], ['luz', 'Energia', {}], ['sal', 'Salário', { natureza: 'receita' }], ['ir', 'IR', { obrigatoria: true }]]) {
    await ev('categoria.criada', { id, nome, ...extra });
  }
  await ev('envelope.criado', { id: 'ipva', nome: 'IPVA' });
  return ev;
}

const lanc1 = (id, tipo, valor, contaId, data, extra = {}) =>
  estado.aplicarEvento('lancamento.registrado', { id, tipo, valor, contaId, dataCompetencia: data, confirmado: true, ...extra });

caso('relatório', '★ o mês em categorias: rotina nas linhas, projeto à parte, devolução abate a categoria', async () => {
  await baseDeRelatorios();
  await lanc1('m1', 'despesa', 40000, 'cc', '2026-09-10', { categoriaId: 'merc' });
  await lanc1('m2', 'despesa', 60000, 'cc', '2026-10-05', { categoriaId: 'merc' });
  await lanc1('m3', 'despesa', 20000, 'cart', '2026-10-12', { categoriaId: 'merc' });
  await lanc1('d1', 'estorno', 5000, 'cart', '2026-10-12', { categoriaId: 'merc', estornoDe: 'm3' });
  await lanc1('l1', 'despesa', 15000, 'cc', '2026-10-08', { categoriaId: 'luz' });
  await lanc1('p1', 'despesa', 180000, 'cc', '2026-10-09', { categoriaId: 'luz', custeadoPor: 'ipva' });
  await lanc1('i1', 'despesa', 70000, 'fol', '2026-10-01', { categoriaId: 'ir' });
  const r = relatorios.mesEmCategorias(await estado.calcular(), '2026-10');
  igual(r.linhas.map((x) => [x.categoriaId, x.valor, x.anterior, x.diferenca]), [['merc', 75000, 40000, 35000], ['luz', 15000, 0, 15000]],
    'mercado 600 + 200 − 50 de devolução; IR não é gasto');
  igual([r.rotina, r.totalProjetos, r.projetos[0].envelopeId], [90000, 180000, 'ipva'], 'o pago pelo IPVA é projeto, à parte');
});

caso('relatório', 'gasto × pagamento: a compra do cartão é do mês dela, a fatura sai no mês seguinte', async () => {
  await baseDeRelatorios();
  await lanc1('c1', 'despesa', 30000, 'cart', '2026-09-20', { categoriaId: 'merc' });
  await lanc1('c2', 'despesa', 50000, 'cart', '2026-10-10', { categoriaId: 'merc' });
  await lanc1('d1', 'despesa', 10000, 'cc', '2026-10-11', { categoriaId: 'luz' });
  await lanc1('pf', 'pagamento_fatura', 30000, 'cc', '2026-10-05', { contaDestinoId: 'cart' });
  const r = relatorios.gastoEPagamento(await estado.calcular(), '2026-10');
  igual([r.gasto, r.saiu, r.faturasPagas, r.diferenca], [60000, 40000, 30000, 20000], 'consumiu 600, saiu 400 (fatura de set + luz); 200 sai em novembro');
});

caso('relatório', 'taxa de poupança: renda disponível sem o IR, gasto de rotina sem o projeto', async () => {
  await baseDeRelatorios();
  await lanc1('s1', 'receita', 1000000, 'fol', '2026-10-01', { categoriaId: 'sal' });
  await lanc1('i1', 'despesa', 200000, 'fol', '2026-10-01', { categoriaId: 'ir' });
  await lanc1('m1', 'despesa', 400000, 'cc', '2026-10-05', { categoriaId: 'merc' });
  await lanc1('p1', 'despesa', 100000, 'cc', '2026-10-06', { categoriaId: 'luz', custeadoPor: 'ipva' });
  const r = relatorios.taxaDePoupanca(await estado.calcular(), '2026-10');
  igual([r.renda, r.rotina, r.sobrou, Math.round(r.taxa * 100)], [800000, 400000, 400000, 50], 'renda 8.000, gastou 4.000: 50%');
});

caso('relatório', '★ projeção: saldo dia a dia com fatura, recorrente e agendado, e o pior dia', async () => {
  const ev = await baseDeRelatorios();
  await lanc1('c1', 'despesa', 120000, 'cart', '2026-10-10', { categoriaId: 'merc' });
  await ev('recorrencia.criada', { id: 'r1', nome: 'Aluguel', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 200000, dia: 20, inicio: '2026-01-20' });
  await ev('recorrencia.criada', { id: 'r2', nome: 'Salário', tipo: 'receita', contaId: 'cc', categoriaId: 'sal', valor: 300000, dia: 1, inicio: '2026-01-01' });
  await ev('lancamento.registrado', { id: 'ag', tipo: 'despesa', valor: 50000, contaId: 'cc', categoriaId: 'luz', dataCompetencia: '2026-10-15', confirmado: false });
  const e = await estado.calcular();
  const p = relatorios.projecaoDeSaldo(e, 30, '2026-10-12');
  const no = (d) => p.pontos.find((x) => x.dia === d).saldo;
  igual(p.inicio, 500000 - 0, 'começa no saldo real');
  igual([no('2026-10-15'), no('2026-10-20'), no('2026-11-01'), no('2026-11-05')], [450000, 250000, 550000, 430000],
    'agendado 500 · aluguel 2.000 · salário 3.000 · fatura 1.200 no vencimento');
  igual([p.pior.dia, p.pior.saldo], ['2026-10-20', 250000], 'o pior dia é o do aluguel, antes do salário');
});

caso('relatório', 'comprometimento e custo de existir: poupar não é custo, IR fica fora', async () => {
  const ev = await baseDeRelatorios();
  await ev('conta.criada', { id: 'res', nome: 'Reserva', tipo: 'investimento' });
  await ev('recorrencia.criada', { id: 'r1', nome: 'Aluguel', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 200000, dia: 20, inicio: '2026-01-20' });
  await ev('recorrencia.criada', { id: 'r2', nome: 'Seguro', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 120000, dia: 5, inicio: '2026-03-05', periodicidade: 'anual' });
  await ev('recorrencia.criada', { id: 'r3', nome: 'Poupar', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'res', valor: 50000, dia: 2, inicio: '2026-01-02' });
  await ev('recorrencia.criada', { id: 'r4', nome: 'Salário', tipo: 'receita', contaId: 'fol', categoriaId: 'sal', valor: 1000000, dia: 1, inicio: '2026-01-01' });
  await ev('recorrencia.criada', { id: 'r5', nome: 'IR', tipo: 'despesa', contaId: 'fol', categoriaId: 'ir', valor: 200000, dia: 1, inicio: '2026-01-01' });
  const e = await estado.calcular();
  const c = relatorios.custoDeExistir(e, '2026-10-12');
  igual([c.itens.map((x) => [x.nome, x.mensal]), c.total, c.renda], [[['Aluguel', 200000], ['Seguro', 10000]], 210000, 800000],
    'aluguel + seguro ÷ 12; renda 10.000 − IR');
  const m = relatorios.comprometimento(e, 3, '2026-10-12');
  igual(m.map((x) => [x.mes, x.recorrentes, x.renda]), [['2026-10', 200000, null], ['2026-11', 200000, 800000], ['2026-12', 200000, 800000]],
    'outubro: só o aluguel que falta (o salário de outubro já passou do dia)');
});

caso('relatório', 'para onde vai: por etiqueta, por descrição e de qual conta saiu', async () => {
  const ev = await baseDeRelatorios();
  await ev('etiqueta.criada', { id: 'carro', nome: 'carro' });
  await ev('detalhe.criado', { id: 'mt', nome: 'Mercado Tal' });
  await lanc1('a', 'despesa', 20000, 'cc', '2026-10-03', { categoriaId: 'merc', detalheId: 'mt' });
  await lanc1('b', 'despesa', 30000, 'cart', '2026-10-04', { categoriaId: 'merc', detalheId: 'mt' });
  await lanc1('c', 'despesa', 25000, 'cc', '2026-10-20', { categoriaId: 'luz', etiquetas: ['carro'] });
  const r = relatorios.paraOndeVai(await estado.calcular(), '2026-10-01', '2026-10-31');
  igual([r.etiquetas[0].etiquetaId, r.etiquetas[0].valor], ['carro', 25000], 'o carro');
  igual([r.descricoes[0].detalheId, r.descricoes[0].valor, r.descricoes[0].vezes], ['mt', 50000, 2], 'Mercado Tal: 500 em 2 idas');
  igual(r.titulares, [{ pessoaId: 'p1', valor: 45000 }, { pessoaId: 'p2', valor: 30000 }], 'pela conta de onde saiu');
  igual(r.quinzenas, [50000, 25000], 'primeira e segunda quinzena');
});

caso('relatório', '★ patrimônio: contas + investimentos − cartão − dívida, também no passado', async () => {
  const ev = await baseDeRelatorios();
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB' });
  await lanc1('a1', 'aplicacao', 100000, 'cc', '2026-08-10', { ativoId: 'cdb' });
  await lanc1('c1', 'despesa', 30000, 'cart', '2026-08-20', { categoriaId: 'merc' });
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-09-30', valor: 101000 });
  const e = await estado.calcular();
  const ago = relatorios.patrimonioNoDia(e, '2026-08-31');
  igual([ago.caixa, ago.investimentos, ago.cartoes, ago.total], [400000, 100000, 30000, 470000], 'agosto: o CDB conta, a compra no cartão desconta');
  const set = relatorios.patrimonioNoDia(e, '2026-09-30');
  igual(set.total, 471000, 'setembro: o CDB rendeu 10');
  const t = relatorios.dinheiroTrabalhando(e, '2026-09-01', '2026-09-30');
  igual(t.rendeu, 1000, 'rendeu 10 em setembro');
});

caso('relatório', 'tendência: por que o mês apertou, contra a mediana, separando evento de hábito', async () => {
  await baseDeRelatorios();
  for (const [i, m] of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].entries()) {
    await lanc1(`m${i}`, 'despesa', 50000, 'cc', `${m}-10`, { categoriaId: 'merc' });
    await lanc1(`l${i}`, 'despesa', 10000, 'cc', `${m}-12`, { categoriaId: 'luz' });
  }
  await lanc1('mo', 'despesa', 50000, 'cc', '2026-10-10', { categoriaId: 'merc' });
  await lanc1('lo', 'despesa', 70000, 'cc', '2026-10-12', { categoriaId: 'luz' });
  const e = await estado.calcular();
  igual(relatorios.mesesDeHistorico(e, '2026-10'), 5, 'cinco meses fechados antes de outubro');
  const r = relatorios.porQueApertou(e, '2026-10');
  igual([r.acima, r.linhas[0].categoriaId, r.linhas[0].desvio, r.linhas[0].evento?.id], [60000, 'luz', 60000, 'lo'], 'energia +600: um lançamento');
});

caso('relatório', 'ritmo do mês e entrou × saiu: acumulado no mesmo dia, meses vazios fora', async () => {
  await baseDeRelatorios();
  await lanc1('a', 'despesa', 10000, 'cc', '2026-09-03', { categoriaId: 'merc' });
  await lanc1('b', 'despesa', 30000, 'cc', '2026-09-20', { categoriaId: 'merc' });
  await lanc1('c', 'despesa', 20000, 'cc', '2026-10-02', { categoriaId: 'merc' });
  await lanc1('s', 'receita', 100000, 'fol', '2026-10-01', { categoriaId: 'sal' });
  const e = await estado.calcular();
  const r = relatorios.ritmoDoMes(e, '2026-10', '2026-10-04');
  igual([r.atual[3], r.atual[4], r.noMesmoDia, Math.round(r.parte * 100)], [20000, null, 10000, 50], 'dia 4: 200 contra 100 em setembro; 50% de setembro');
  const f = relatorios.fluxoDosMeses(e, '2026-10', 12);
  igual(f.map((x) => [x.mes, x.renda, x.rotina]), [['2026-09', 0, 40000], ['2026-10', 100000, 20000]], 'só a partir do primeiro mês com algo');
});

caso('relatório', 'o investido por classe e por envelope (o sem dono à parte)', async () => {
  const ev = await baseDeRelatorios();
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('ativo.criado', { id: 'tes', contaId: 'inv', nome: 'Tesouro', classe: 'tesouro' });
  await lanc1('a1', 'aplicacao', 100000, null, '2026-08-01', { ativoId: 'cdb' });
  await lanc1('a2', 'aplicacao', 50000, null, '2026-08-01', { ativoId: 'tes' });
  await estado.aplicarEvento('envelope.alocado', { id: 'x', lugarId: 'cdb', de: null, para: 'ipva', valor: 30000, data: '2026-08-02' });
  const r = relatorios.investido(await estado.calcular(), '2026-10-04');
  igual(r.classes.map((x) => [x.id, x.valor]).sort(), [['renda_fixa', 100000], ['tesouro', 50000]], 'por classe');
  igual(r.envelopes.map((x) => [x.id, x.valor]).sort(), [['', 120000], ['ipva', 30000]], 'IPVA 300 no CDB; o resto sem dono');
});

caso('entrada', '★ conta fixa que cai sozinha: do dia em que se ligou, um por mês, sem duplicar', async () => {
  const ev = await baseDeRelatorios();
  await ev('recorrencia.criada', {
    id: 'luz', nome: 'Energia', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 25000, dia: 10,
    inicio: '2026-01-10', caiSozinha: true, caiSozinhaDesde: '2026-09-05',
  });
  let e = await estado.calcular();
  let p = automaticas.automaticasPendentes(e, '2026-11-12');
  igual(p.map((x) => [x.id, x.dataCompetencia, x.valor]), [['auto-rec:luz:2026-09', '2026-09-10', 25000], ['auto-rec:luz:2026-10', '2026-10-10', 25000], ['auto-rec:luz:2026-11', '2026-11-10', 25000]],
    'setembro (ligada no dia 5), outubro e novembro — agosto não');
  for (const dados of p) await ev('lancamento.registrado', dados);
  e = await estado.calcular();
  igual(automaticas.automaticasPendentes(e, '2026-11-12').length, 0, 'o que já caiu não cai de novo');
  igual([e.lancamentos['auto-rec:luz:2026-10'].caiuSozinha, e.lancamentos['auto-rec:luz:2026-10'].recorrenciaId], [true, 'luz'], 'marcado, e amarrado à série');
  await ev('lancamento.removido', { id: 'auto-rec:luz:2026-11' });
  e = await estado.calcular();
  igual(automaticas.automaticasPendentes(e, '2026-11-12').length, 0, 'apagado de propósito não volta');
  igual(lanc.saldoReal(e, 'cc'), 500000 - 50000, 'setembro e outubro saíram da corrente');
});

caso('entrada', '★ retomar uma série encerrada não despeja os meses parados', async () => {
  const ev = await baseDeRelatorios();
  await ev('recorrencia.criada', {
    id: 'alug', nome: 'Aluguel', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 150000, dia: 5,
    inicio: '2026-01-05', caiSozinha: true, caiSozinhaDesde: '2026-01-01',
  });
  let e = await estado.calcular();
  for (const dados of automaticas.automaticasPendentes(e, '2026-03-20')) await ev('lancamento.registrado', dados);
  await ev('recorrencia.alterada', { id: 'alug', fim: '2026-03-20' });
  await ev('recorrencia.alterada', { id: 'alug', fim: null, retomadaEm: '2026-10-13' });
  e = await estado.calcular();
  igual(automaticas.automaticasPendentes(e, '2026-10-13').length, 0, 'abril a outubro não caem de uma vez');
  igual(previsto.ocorrenciasPrevistas(e, '2026-04-01', '2026-11-30', '2026-10-13', { comPassado: true }).map((o) => o.dataCompetencia),
    ['2026-11-05'], 'nem viram pendência: a próxima é novembro');
  igual(automaticas.automaticasPendentes(e, '2026-11-06').map((x) => x.id), ['auto-rec:alug:2026-11'], 'e novembro cai no dia');
});

caso('entrada', '★ a conta que cai sozinha gravada de novo pelo outro aparelho não desfaz a correção', async () => {
  const ev = await baseDeRelatorios();
  await ev('recorrencia.criada', {
    id: 'luz', nome: 'Energia', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 18000, dia: 10,
    inicio: '2026-01-10', caiSozinha: true, caiSozinhaDesde: '2026-10-01',
  });
  let e = await estado.calcular();
  const [luz] = automaticas.automaticasPendentes(e, '2026-10-12');
  await ev('lancamento.registrado', luz);
  await ev('lancamento.alterado', { id: luz.id, valor: 24300 });
  await ev('lancamento.registrado', luz); // o outro celular, que ainda não tinha recebido
  e = await estado.calcular();
  igual(e.lancamentos[luz.id].valor, 24300, 'a correção continua valendo');

  await ev('lancamento.removido', { id: luz.id });
  await ev('lancamento.registrado', luz);
  e = await estado.calcular();
  verdade(e.lancamentos[luz.id].removido, 'e o apagado não volta');

  await ev('recorrencia.alterada', { id: 'luz', fim: '2026-10-31' });
  await ev('lancamento.registrado', { ...luz, id: 'auto-rec:luz:2026-11', dataCompetencia: '2026-11-10', dataCaixa: '2026-11-10' });
  e = await estado.calcular();
  igual(e.lancamentos['auto-rec:luz:2026-11'], undefined, 'série encerrada não ganha mês novo de outro aparelho');
});

caso('entrada', '★ fundir categoria leva junto a regra e a seleção salva (e desfazer volta)', async () => {
  const ev = await baseDeRelatorios();
  await ev('categoria.criada', { id: 'merc', nome: 'Mercado', pai: null, natureza: 'despesa' });
  await ev('categoria.criada', { id: 'super', nome: 'Supermercado', pai: null, natureza: 'despesa' });
  await ev('regra.definida', { id: 'regra:padaria', padrao: 'padaria', categoriaId: 'merc' });
  await ev('selecao.salva', { id: 's1', nome: 'Comida', categorias: ['merc', 'super'] });
  await ev('categoria.fundida', { id: 'f1', de: 'merc', para: 'super' });
  let e = await estado.calcular();
  igual(e.regras['regra:padaria'].categoriaId, 'super', 'a regra aponta para a que ficou');
  igual(e.selecoes.s1.categorias, ['super'], 'a seleção também, sem repetir');
  await ev('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual(e.regras['regra:padaria'].categoriaId, 'merc', 'desfeita, a regra volta');
  igual(e.selecoes.s1.categorias, ['merc'], 'e a seleção também');
});

const OFX_EXEMPLO = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0001<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261001<DTEND>20261010
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261003120000[-3:BRT]<TRNAMT>-127.40<FITID>A1<MEMO>COMPRA CARTAO MERCADO BOM PRECO 0457</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261005<TRNAMT>-250.00<FITID>A2<MEMO>DEBITO AUTOMATICO ENERGIA</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261006<TRNAMT>-89.90<FITID>A3<MEMO>POSTO SHELL 123</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261008<TRNAMT>1500.00<FITID>A4<MEMO>PIX RECEBIDO JOAO</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>5033.70<DTASOF>20261010</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

caso('importar', 'ler: OFX, valores e datas de banco, e o texto limpo', () => {
  const o = importar.lerOFX(OFX_EXEMPLO);
  igual([o.tipo, o.conta.numero, o.linhas.length, o.saldo], ['conta', '12345-6', 4, { valor: 503370, data: '2026-10-10' }], 'conta, número, 4 linhas, saldo do fim');
  igual(o.linhas[0], { fitid: 'A1', data: '2026-10-03', valor: -12740, texto: 'COMPRA CARTAO MERCADO BOM PRECO 0457' }, 'a primeira linha');
  igual([importar.lerValor('1.234,56'), importar.lerValor('-1234.56'), importar.lerValor('R$ -12,34'), importar.lerValor('50,00 D'), importar.lerValor('(10,00)')],
    [123456, -123456, -1234, -5000, -1000], 'valores escritos de todo jeito');
  igual([importar.lerData('03/10/2026'), importar.lerData('2026-10-03'), importar.lerData('03/10/26')], ['2026-10-03', '2026-10-03', '2026-10-03'], 'datas');
  igual([importar.chave('COMPRA CARTAO POSTO SHELL 123'), importar.chave('POSTO SHELL 0457'), importar.chave('PIX ENVIADO MARIA SOUZA')],
    ['posto shell', 'posto shell', 'maria souza'], 'o texto do banco, limpo');
});

caso('importar', 'ler: CSV com as colunas achadas sozinhas, débito e crédito separados', () => {
  const csv = importar.lerCSV('Extrato da conta\nData;Histórico;Débito;Crédito;Saldo\n03/10/2026;Mercado X;127,40;;1.000,00\n08/10/2026;Salário;;3.000,00;4.000,00\n');
  igual([csv.mapa.data, csv.mapa.texto, csv.mapa.debito, csv.mapa.credito], [0, 1, 2, 3], 'as colunas pelo nome');
  const ls = importar.linhasDoCSV(csv);
  igual(ls.map((l) => [l.data, l.valor, l.texto]), [['2026-10-03', -12740, 'Mercado X'], ['2026-10-08', 300000, 'Salário']], 'débito sai, crédito entra');
  igual(importar.linhasDoCSV(csv)[0].fitid, ls[0].fitid, 'o mesmo arquivo dá o mesmo número: reimportar não duplica');
});

caso('importar', '★ casar: já lançada, prevista, nova pela regra — e reimportar não duplica', async () => {
  const ev = await baseDeRelatorios();
  await ev('categoria.criada', { id: 'comb', nome: 'Combustível' });
  await ev('regra.definida', { id: importar.idDaRegra('posto shell'), padrao: 'posto shell', categoriaId: 'comb' });
  // Lançado à mão dois dias antes do banco: casa.
  await lanc1('m', 'despesa', 12740, 'cc', '2026-10-01', { categoriaId: 'merc' });
  // A luz é recorrente e ainda não foi lançada: casa com a prevista.
  await ev('recorrencia.criada', { id: 'r1', nome: 'Energia', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', valor: 25000, dia: 5, inicio: '2026-01-05' });
  let e = await estado.calcular();
  const o = importar.lerOFX(OFX_EXEMPLO);
  let r = importar.casar(e, 'cc', o.linhas, { dia: '2026-10-10' });
  igual(r.map((x) => x.situacao), ['lancada', 'prevista', 'nova', 'nova'], 'mercado já lançado, luz prevista, posto e pix novos');
  igual([r[0].lancamento.id, r[1].ocorrencia.recorrenciaId], ['m', 'r1'], 'casou com o certo');
  igual([r[2].sugestao.tipo, r[2].sugestao.categoriaId, r[3].sugestao.tipo, r[3].sugestao.categoriaId], ['despesa', 'comb', 'receita', null], 'a regra do posto; o pix sem regra');
  // Gravado o posto com o número do banco, ele vira "já importada".
  await lanc1('p', 'despesa', 8990, 'cc', '2026-10-06', { categoriaId: 'comb', fitid: 'A3', textoBanco: 'POSTO SHELL 123' });
  await ev('importacao.ignorada', { contaId: 'cc', fitids: ['A4'] });
  e = await estado.calcular();
  r = importar.casar(e, 'cc', o.linhas, { dia: '2026-10-10' });
  igual([r[2].situacao, r[3].situacao], ['importada', 'ignorada'], 'reimportar: o posto já está, o pix foi ignorado');
  igual(importar.usosDasRegras(e).get(importar.idDaRegra('posto shell')), 1, 'a regra acertou uma vez');
});

caso('importar', 'cartão: a parcela de meses atrás cai na fatura escolhida', async () => {
  const ev = await baseDeRelatorios();
  const e = await estado.calcular();
  igual(importar.deslocamentoParaFatura(e.contas.cart, '2026-07-10', '2026-10-25'), 3, 'compra de julho, fatura que fecha em outubro: 3 faturas à frente');
  await lanc1('c', 'despesa', 10000, 'cart', '2026-07-10', { categoriaId: 'merc', faturaDesloca: 3 });
  const l = (await estado.calcular()).lancamentos.c;
  igual(l.cicloFatura, '2026-10-25', 'e cai nela');
  void ev;
});

caso('relatório', '★ flexível: soma ou cruza, devolução abate, renda à parte, por ano, e o mês corrente contra o mesmo dia', async () => {
  const ev = await baseDeRelatorios();
  await ev('etiqueta.criada', { id: 'carro', nome: 'carro' });
  await lanc1('m0', 'despesa', 10000, 'cc', '2025-03-10', { categoriaId: 'merc' });
  await lanc1('m1', 'despesa', 40000, 'cc', '2026-09-03', { categoriaId: 'merc' });
  await lanc1('m9', 'despesa', 30000, 'cc', '2026-09-20', { categoriaId: 'merc' });
  await lanc1('m2', 'despesa', 20000, 'cart', '2026-10-05', { categoriaId: 'merc', etiquetas: ['carro'] });
  await lanc1('d1', 'estorno', 5000, 'cart', '2026-10-06', { categoriaId: 'merc', estornoDe: 'm2' });
  await lanc1('l1', 'despesa', 15000, 'cc', '2026-10-08', { categoriaId: 'luz', etiquetas: ['carro'] });
  await lanc1('s1', 'receita', 300000, 'cc', '2026-10-01', { categoriaId: 'sal' });
  await lanc1('i1', 'despesa', 70000, 'fol', '2026-10-01', { categoriaId: 'ir' });
  const e = await estado.calcular();
  const dia = '2026-10-15';
  const doze = explorar.periodo(e, '12', '2026-10', dia);
  igual([doze.meses[0], doze.meses.at(-1), doze.meses.length], ['2025-11', '2026-10', 12], '12 meses terminando no atual');
  const sel = (x) => ({ categorias: [], etiquetas: [], descricoes: [], contas: [], ...x });
  const total = (x, o = {}) => explorar.relatorio(e, sel(x), doze, o, dia).total;
  igual(total({}), 100000, 'sem filtro: todo o gasto dos 12 meses (400 + 300 + 200 − 50 + 150), sem o IR e sem março de 2025');
  igual(total({ categorias: ['merc'], etiquetas: ['carro'] }), 100000, 'soma: todo o mercado e tudo do carro, sem contar duas vezes');
  igual(total({ categorias: ['merc'], etiquetas: ['carro'], cruzar: true }), 15000, 'cruza: só o mercado do carro; a devolução herda a etiqueta da compra');
  igual(total({ categorias: ['merc'], contas: ['cart'] }), 15000, 'a conta restringe');
  igual(total({}, { natureza: 'renda' }), 300000, 'a renda à parte, nunca somada ao gasto');
  igual(total({ categorias: ['ir'] }), 70000, 'o IR só entra quando a categoria dele foi escolhida');
  const cinco = explorar.relatorio(e, sel({ categorias: ['merc'] }), explorar.periodo(e, '5anos', '2026-10', dia), { tempo: 'ano' }, dia);
  igual(cinco.baldes.map((b) => [b.chave, b.total]), [['2022', 0], ['2023', 0], ['2024', 0], ['2025', 10000], ['2026', 85000]], 'cinco anos, por ano');
  igual(cinco.media, 47500, 'a média só dos anos desde o primeiro lançamento');
  const out = explorar.relatorio(e, sel({ categorias: ['merc'] }), explorar.periodo(e, 'mes', '2026-10', dia), {}, dia);
  igual([out.total, out.anterior, out.ateODia], [15000, 40000, 15], 'outubro até o dia 15 contra setembro até o dia 15 (o de 20/09 fica fora)');
  const porEtiqueta = explorar.relatorio(e, sel({}), doze, { agrupar: 'etiqueta' }, dia);
  igual([porEtiqueta.pilha, porEtiqueta.grupos.map((g) => g.chave)], ['categoria', ['—', 'carro']], 'por etiqueta a lista agrupa, mas as colunas empilham por categoria');
  await ev('selecao.salva', { id: 'sel1', nome: 'Carro', etiquetas: ['carro'], vista: { periodo: '12', agrupar: 'categoria' } });
  igual((await estado.calcular()).selecoes.sel1.vista.periodo, '12', 'salva com a vista: vai para os dois aparelhos');
  await ev('selecao.removida', { id: 'sel1' });
  igual((await estado.calcular()).selecoes.sel1, undefined, 'e apagada some');
});

caso('relatório', 'lançamento com mais de uma etiqueta: o valor se divide e a lista fecha com o total, sem contar duas vezes', async () => {
  const ev = await baseDeRelatorios();
  await ev('etiqueta.criada', { id: 'casa', nome: 'casa' });
  await ev('etiqueta.criada', { id: 'sitio', nome: 'sitio' });
  await lanc1('t1', 'despesa', 10001, 'cc', '2026-10-05', { categoriaId: 'merc', etiquetas: ['casa', 'sitio'] });
  await lanc1('t2', 'despesa', 5000, 'cc', '2026-10-06', { categoriaId: 'merc', etiquetas: ['casa'] });
  await lanc1('t3', 'despesa', 3000, 'cc', '2026-10-07', { categoriaId: 'merc', etiquetas: [] });
  const e = await estado.calcular();
  const dia = '2026-10-15';
  const sel = { categorias: [], etiquetas: [], descricoes: [], contas: [] };
  const r = explorar.relatorio(e, sel, explorar.periodo(e, 'mes', '2026-10', dia), { agrupar: 'etiqueta' }, dia);
  const por = Object.fromEntries(r.grupos.map((g) => [g.chave, g.valor]));
  igual(r.total, 18001, 'o total é o gasto de verdade');
  igual(r.grupos.reduce((t, g) => t + g.valor, 0), r.total, 'a soma das linhas da lista fecha com o total (antes passava)');
  igual([por.casa, por.sitio, por['—']], [10001, 5000, 3000], 'o lançamento de duas etiquetas se divide (R$ 100,01: 50,01 + 50,00); o centavo vai para a primeira da ordem');
  igual([...explorar.repartir(100, ['b', 'a', 'c']).entries()].sort().map(([c, v]) => `${c}:${v}`).join(' '), 'a:34 b:33 c:33', 'o centavo que sobra vai para as primeiras, em ordem estável');
  igual([...explorar.repartir(-100, ['x', 'y', 'z']).values()].reduce((t, v) => t + v, 0), -100, 'valor negativo também fecha');
});

// ── apoio ─────────────────────────────────────────────────────────────────

caso('exportar', 'a planilha: BOM, ponto e vírgula, vírgula decimal, aspas e texto de banco protegido', async () => {
  const t = exportar.csvDosLancamentos([
    { data: '2026-10-05', tipo: 'Despesa', descricao: 'Mercado; "mês"', categoria: 'Mercado', subcategoria: 'Feira', detalhes: 'Alimentação · Conta', etiquetas: ['casa', 'fixo'], parcela: '2/3', situacao: 'realizado', valor: -12345 },
    { data: '2026-10-06', tipo: 'Receita', descricao: '=SOMA(A1)', detalhes: '', etiquetas: [], valor: 500000, situacao: 'previsto' },
  ]);
  igual(t.charCodeAt(0), 0xFEFF, 'começa com o BOM');
  const linhas = t.slice(1).split('\r\n');
  igual(linhas[0], 'Data;Tipo;Descrição;Categoria;Subcategoria;Detalhes;Etiquetas;Parcela;Situação;Valor', 'o cabeçalho');
  igual(linhas[1], '05/10/2026;Despesa;"Mercado; ""mês""";Mercado;Feira;Alimentação · Conta;casa, fixo;2/3;realizado;-123,45', 'a linha com aspas e sinal');
  igual(linhas[2], "06/10/2026;Receita;'=SOMA(A1);;;;;;previsto;5000,00", 'a fórmula do texto não executa');
  igual(exportar.valorDaPlanilha(5), '0,05', 'centavos sem sinal');
});

caso('exportar', 'o ícone da conta: desenho, banco, e a inicial quando não há escolha', async () => {
  igual(icones.marcaDoIcone('b:caixa', 'X').fundo, '#0F6DB5', 'a marca do banco');
  verdade(icones.marcaDoIcone('i:banco', 'X').html.startsWith('<svg'), 'o desenho genérico');
  igual(icones.marcaDoIcone('', 'Banco Azul').html, 'BA', 'sem escolha: as iniciais');
  igual(icones.marcaDoIcone('b:nao-existe', 'Moeda').html, 'M', 'código desconhecido cai nas iniciais');
});

caso('investimento', 'vender o Tesouro: IR regressivo por compra, só sobre o ganho, perda não compensa', async () => {
  const lote = (data, quantidade, preco) => ({ data, quantidade, resta: quantidade, preco, valor: quantidade * preco });
  const p = (lotes, preco) => ({ porCotas: true, quantidade: lotes.reduce((t, l) => t + l.resta, 0), cotacao: { data: '2026-10-05', preco }, lotes });
  const um = ir.liquidoDaVenda(p([lote('2025-05-23', 100, 10000)], 15000), '2026-10-06');
  igual([um.bruto, um.ganho, um.ir, um.liquido, um.aliquotas], [1500000, 500000, 87500, 1412500, [0.175]], '501 dias: 17,5% sobre o ganho de 5.000');
  const dois = ir.liquidoDaVenda(p([lote('2025-05-23', 100, 10000), lote('2026-08-01', 50, 16000)], 15000), '2026-10-06');
  igual([dois.bruto, dois.ganho, dois.ir], [2250000, 500000, 87500], 'a compra mais nova deu perda: sem IR e sem abater a outra');
  const novo = ir.liquidoDaVenda(p([lote('2026-08-01', 100, 10000)], 11000), '2026-10-06');
  igual([novo.ir, novo.aliquotas], [22500, [0.225]], '66 dias: 22,5%');
  igual([ir.aliquotaDoIR(180), ir.aliquotaDoIR(181), ir.aliquotaDoIR(360), ir.aliquotaDoIR(361), ir.aliquotaDoIR(720), ir.aliquotaDoIR(721)],
    [0.225, 0.2, 0.2, 0.175, 0.175, 0.15], 'os limites da tabela');
  igual(ir.liquidoDaVenda({ porCotas: true, quantidade: 1, cotacao: null, lotes: [] }), null, 'sem cotação não calcula');
});

caso('investimento', 'a linha do tempo do ativo: um ponto por dia com movimento, da primeira compra até hoje', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 2000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'petr', contaId: 'inv', nome: 'PETR4', classe: 'acoes', unidade: 'cotas' });
  const op = (id, tipo, data, quantidade, preco) => ev('lancamento.registrado', {
    id, tipo, contaId: 'cc', ativoId: 'petr', dataCompetencia: data, confirmado: true, quantidade, preco, valor: Math.round(quantidade * preco),
  });
  await op('c1', 'aplicacao', '2025-02-01', 100, 3000);
  await op('c2', 'aplicacao', '2025-03-01', 100, 4000);
  await ev('ativo.avaliado', { id: 'petr', data: '2025-03-15', preco: 4200 });
  const e = await estado.calcular();
  const s = investimentos.serieDoAtivo(e, 'petr', '2000-01-01', '2025-04-05');
  igual(s.map((x) => x.data), ['2025-02-01', '2025-03-01', '2025-03-15', '2025-04-05'], 'as compras, a cotação e o dia de hoje');
  igual([s[0].investido, s[0].valor], [300000, 300000], 'no primeiro dia: o que custou (sem cotação ainda)');
  igual([s[3].investido, s[3].valor, s[3].preco], [700000, 840000, 4200], 'no fim: 200 × R$ 42,00 contra R$ 7.000 pagos');
  igual(investimentos.serieDoAtivo(e, 'petr', '2025-03-10', '2025-04-05').map((x) => x.data)[0], '2025-03-10', 'o período corta o começo');
  igual(investimentos.serieDoAtivo(e, 'nada', '2000-01-01'), [], 'ativo que não existe');
});

caso('cópia', 'a cópia de segurança: cifrada, frase errada não abre, restaurar só acrescenta', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000 });
  await ev('lancamento.registrado', { id: 'l1', tipo: 'despesa', contaId: 'cc', valor: 5000, dataCompetencia: '2026-10-01', dataCaixa: '2026-10-01', confirmado: true });
  const { texto, registros } = await copia.criarCopia('uma frase boa', { marcar: false });
  verdade(registros >= 2, 'levou os registros');
  verdade(!texto.includes('Corrente') && !texto.includes('despesa'), 'o arquivo não tem nada em claro');

  const falha = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
  igual(await falha(() => copia.lerCopia(texto, 'outra frase qualquer')), 'Frase errada.', 'frase errada não abre');
  igual(await falha(() => copia.lerCopia('{"a":1}', 'x')), 'Este arquivo não é uma cópia do app.', 'arquivo que não é cópia');
  verdade((await falha(() => copia.criarCopia('curta', { marcar: false })))?.includes('pelo menos'), 'frase curta demais');

  const { eventos } = await copia.lerCopia(texto, 'uma frase boa');
  igual(eventos.length, registros, 'tudo volta na leitura');
  const igualAoAtual = await copia.conferirCopia(eventos);
  igual([igualAoAtual.jaTem, igualAoAtual.novos.length], [registros, 0], 'no mesmo aparelho não há nada novo');

  await limpar();
  const vazio = await copia.conferirCopia(eventos);
  igual(vazio.novos.length, registros, 'num aparelho vazio, tudo é novo');
  igual(await copia.restaurarCopia(vazio.novos), registros, 'restaurou todos');
  igual(await copia.restaurarCopia((await copia.conferirCopia(eventos)).novos), 0, 'restaurar de novo não acrescenta nada');
  const e = await estado.calcular();
  igual([Object.keys(e.contas), e.lancamentos.l1?.valor], [['cc'], 5000], 'o app volta com as contas e os lançamentos');
});

caso('cópia', 'o aviso de cópia: nunca, antiga, recente, e sem aviso quando não se sabe', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 0 });
  const e = await estado.calcular();
  const titulos = (u) => avisos.avisosDoInicio(e, '2026-10-06', { ultimaCopia: u }).map((a) => a.titulo).filter((t) => /cópia/.test(t));
  igual(titulos(null), ['Nenhuma cópia de segurança guardada'], 'nunca guardou');
  igual(titulos('2026-09-01'), ['Última cópia de segurança há 35 dias'], 'antiga');
  igual(titulos('2026-10-01'), [], 'recente: sem aviso');
  igual(titulos(undefined), [], 'sem a informação: sem aviso');
});

caso('investimento', 'o rendimento do ativo no período: sobre o que estava posto, média por mês e ao ano compostas', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 2000000 });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'petr', contaId: 'inv', nome: 'PETR4', classe: 'acoes', unidade: 'cotas' });
  const op = (id, tipo, data, quantidade, preco) => ev('lancamento.registrado', {
    id, tipo, contaId: 'cc', ativoId: 'petr', dataCompetencia: data, confirmado: true, quantidade, preco, valor: Math.round(quantidade * preco),
  });
  await op('c1', 'aplicacao', '2025-02-01', 100, 3000);
  await op('c2', 'aplicacao', '2025-03-01', 100, 4000);
  await ev('ativo.avaliado', { id: 'petr', data: '2025-03-15', preco: 4200 });
  const e = await estado.calcular();
  const tudo = investimentos.rendimentoDoAtivo(e, 'petr', '2000-01-01', '2025-04-05');
  igual([tudo.desde, tudo.base, tudo.fim, tudo.rendeu, Math.round(tudo.pct * 1000) / 1000], ['2025-02-01', 700000, 840000, 140000, 0.2], 'desde o início: 20% sobre os R$ 7.000 postos');
  const meses = 63 / 30.4375;
  igual(Math.round(tudo.mensal * 1e6), Math.round((1.2 ** (1 / meses) - 1) * 1e6), 'média por mês composta');
  igual(Math.round(tudo.anual * 1e6), Math.round((1.2 ** (12 / meses) - 1) * 1e6), 'equivalente ao ano composto');
  const meio = investimentos.rendimentoDoAtivo(e, 'petr', '2025-03-10', '2025-04-05');
  igual([meio.inicio, meio.aplicado, meio.rendeu], [700000, 0, 140000], 'período que já começa com tudo comprado');
  const curto = investimentos.rendimentoDoAtivo(e, 'petr', '2025-03-20', '2025-04-05');
  igual([curto.mensal, curto.anual], [null, null], 'menos de 1 mês: sem média nem anual');
  igual(investimentos.rendimentoDoAtivo(e, 'petr', '2000-01-01', '2025-01-01'), null, 'antes da primeira compra');
});

caso('dívida', 'o valor para quitar sai dos juros do contrato, não do valor tomado, e o CET não entra', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  // 12 parcelas de uma Price de R$ 10.000 a 2% ao mês; o "valor tomado" é o líquido (R$ 9.000: sem IOF e tarifas).
  const i = 0.02;
  const parcela = Math.round(contratoPuro.parcelaPrice(1000000, i, 12));
  const base = { valorTomado: 900000, data: '2027-01-01', parcelas: 12, valorParcela: parcela, primeira: '2027-02-10', taxa: i };
  await estado.aplicarEvento('conta.criada', { id: 'emp', nome: 'Empréstimo', tipo: 'divida', contrato: base });
  await estado.aplicarEvento('conta.criada', { id: 'cet', nome: 'Com CET', tipo: 'divida', contrato: { ...base, cet: 0.03 } });
  const e = await estado.calcular();
  const antes = divida.situacao(e, 'emp', '2027-01-15');
  verdade(Math.abs(antes.saldoDevedor - 1000000) < 100, `antes da 1ª parcela deve R$ 10.000 (valor financiado), deu ${antes.saldoDevedor}`);
  const meio = divida.situacao(e, 'emp', '2027-06-15'); // 5 pagas, 7 restantes
  const esperado = Math.round(contratoPuro.saldoPrice(1000000, i, parcela, 5));
  verdade(Math.abs(meio.saldoDevedor - esperado) < 100, `depois de 5 parcelas: ${meio.saldoDevedor} contra ${esperado}`);
  igual(divida.situacao(e, 'cet', '2027-06-15').saldoDevedor, meio.saldoDevedor, 'o CET não muda o valor para quitar');
  igual(divida.situacao(e, 'cet', '2027-06-15').cet, 0.03, 'o CET fica guardado para mostrar');
  const cr = divida.cronograma(e, 'emp');
  igual(cr.parcelas[cr.parcelas.length - 1].saldoDepois, 0, 'o cronograma fecha em zero na última parcela');
  const foto = await (async () => {
    await estado.aplicarEvento('conta.fotografada', { id: 'emp', data: '2027-06-15', valor: 650000 });
    return divida.situacao(await estado.calcular(), 'emp', '2027-06-15');
  })();
  igual([foto.saldoDevedor, foto.estimado], [650000, false], 'o saldo que o banco mostra continua mandando');
});

caso('cartão', '★ compra pendente (o banco ainda não debitou): fora do total da fatura, dentro do limite; a baixa a leva para a fatura do dia, e desfazer volta', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const pend = await import('../core/pendencia.js');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000, dataInicial: '2027-01-01' });
  await ev('conta.criada', { id: 'ct', nome: 'Cartão', tipo: 'cartao', diaFechamento: 3, diaVencimento: 10, pagaCom: 'cc', limite: 500000, dataInicial: '2027-01-01' });
  const compra = (id, valor, extra = {}) => ev('lancamento.registrado', {
    id, tipo: 'despesa', valor, contaId: 'ct', categoriaId: null, dataCompetencia: '2027-03-01', dataCaixa: '2027-03-01', confirmado: true, ...extra,
  });
  await compra('n1', 10000);
  await compra('p1', 5000, { confirmado: false, pendente: true });
  let e = await estado.calcular();
  const aberta = (dia) => previsto.faturas(e, 'ct', dia).find((f) => f.situacao === 'aberta');
  igual([aberta('2027-03-02').total, aberta('2027-03-02').pendentes.map((l) => l.id)], [10000, ['p1']], 'a pendente fica fora do total da fatura');
  let r = previsto.resumoDoCartao(e, 'ct', '2027-03-02');
  igual([r.divida, r.pendente, r.limiteLivre], [15000, 5000, 485000], 'mas pesa no limite');

  // O banco debitou depois do fechamento (dia 3): cai na fatura seguinte, a do dia da baixa.
  const baixa = pend.dadosDaBaixa(e, e.lancamentos.p1, '2027-03-05');
  igual([baixa.confirmado, baixa.pendente, baixa.faturaDesloca, baixa.baixaDe.faturaDesloca], [true, false, 1, 0], 'baixa depois do fechamento: a fatura seguinte');
  await ev('lancamento.alterado', { id: 'p1', ...baixa });
  e = await estado.calcular();
  const depois = previsto.faturas(e, 'ct', '2027-03-06');
  igual(depois.map((f) => [f.fechamento, f.total]), [['2027-03-03', 10000], ['2027-04-03', 5000]], 'a compra entrou na fatura de abril, a data dela continua 01/03');
  igual(e.lancamentos.p1.dataCompetencia, '2027-03-01', 'a data da compra não muda');

  // Desfazer a baixa: volta a pendente e à fatura de antes.
  await ev('lancamento.alterado', { id: 'p1', ...pend.dadosDeFicarPendente(e, e.lancamentos.p1) });
  e = await estado.calcular();
  igual([e.lancamentos.p1.pendente, e.lancamentos.p1.confirmado, e.lancamentos.p1.faturaDesloca, e.lancamentos.p1.baixaDe], [true, false, 0, null], 'voltou a pendente');
  igual(previsto.faturas(e, 'ct', '2027-03-06').find((f) => f.fechamento === '2027-03-03').total, 10000, 'fora do total de novo');

  // Fora do cartão: agendado com data futura cai no dia da baixa; ↩ devolve a data.
  await ev('lancamento.registrado', { id: 'ag', tipo: 'despesa', valor: 3000, contaId: 'cc', categoriaId: null, dataCompetencia: '2027-04-20', dataCaixa: '2027-04-20', confirmado: false });
  e = await estado.calcular();
  const b2 = pend.dadosDaBaixa(e, e.lancamentos.ag, '2027-03-10');
  igual([b2.dataCaixa, b2.baixaDe.dataCaixa], ['2027-03-10', '2027-04-20'], 'baixa de agendado: cai no dia, guardando a data');
  await ev('lancamento.alterado', { id: 'ag', ...b2 });
  e = await estado.calcular();
  igual(pend.dadosDeFicarPendente(e, e.lancamentos.ag).dataCaixa, '2027-04-20', 'desfazer devolve a data original');
});

caso('categoria', '★ compra de mais de uma categoria: os relatórios repartem o valor, o total não muda, e fundir/usar categoria enxerga a divisão', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000, dataInicial: '2027-01-01' });
  for (const [id, nome] of [['a', 'Mercado'], ['b', 'Farmácia'], ['c', 'Casa']]) await ev('categoria.criada', { id, nome, pai: null, natureza: 'despesa' });
  const compra = (id, valor, divisao, extra = {}) => ev('lancamento.registrado', {
    id, tipo: 'despesa', valor, contaId: 'cc', categoriaId: 'a', divisao, dataCompetencia: '2027-03-10', dataCaixa: '2027-03-10', confirmado: true, ...extra,
  });
  await compra('c1', 10000, [{ categoriaId: 'a', valor: 6000 }, { categoriaId: 'b', valor: 4000 }]);
  await compra('c2', 3000, null);
  let e = await estado.calcular();

  const g = relatorios.gastos(e, '2027-03-01', '2027-03-31');
  const por = (lista) => lista.reduce((m, x) => m.set(x.categoriaId, (m.get(x.categoriaId) ?? 0) + x.valor), new Map());
  igual([...por(g).entries()].sort(), [['a', 9000], ['b', 4000]], 'cada categoria fica com a sua parte');
  igual(g.reduce((t, x) => t + x.valor, 0), 13000, 'e o total do mês é o das compras');
  igual(g.filter((x) => x.l.id === 'c1').map((x) => x.repetida), [false, true], 'só a primeira parte conta como a compra');

  const m = explorar.movimentos(e, null, '2027-03-01', '2027-03-31');
  igual(m.reduce((t, x) => t + x.valor, 0), 13000, 'Explorar: o total também');
  const so = explorar.movimentos(e, { categorias: ['b'] }, '2027-03-01', '2027-03-31');
  igual(so.map((x) => [x.l.id, x.valor]), [['c1', 4000]], 'filtrar por Farmácia traz só a parte dela');

  igual([listas.usos(e).categorias.get('a'), listas.usos(e).categorias.get('b'), listas.usos(e).categorias.get('c') ?? 0], [2, 1, 0], 'a categoria da parte conta como usada (não dá para apagar)');
  igual(dinheiro.repartirDivisao([{ categoriaId: 'a', valor: 6000 }, { categoriaId: 'b', valor: 4000 }], 2500), [{ categoriaId: 'a', valor: 1500 }, { categoriaId: 'b', valor: 1000 }], 'a devolução segue a proporção');
  igual(dinheiro.repartirDivisao(null, 100), null, 'sem divisão, nada a repartir');

  // Devolução de parte: entra negativa, nas mesmas categorias.
  await ev('lancamento.registrado', {
    id: 'e1', tipo: 'estorno', valor: 2500, estornoDe: 'c1', contaId: 'cc', categoriaId: 'a',
    divisao: [{ categoriaId: 'a', valor: 1500 }, { categoriaId: 'b', valor: 1000 }],
    dataCompetencia: '2027-03-10', dataCaixa: '2027-03-15', devolvidoEm: '2027-03-15', confirmado: true,
  });
  e = await estado.calcular();
  igual([...por(relatorios.gastos(e, '2027-03-01', '2027-03-31')).entries()].sort(), [['a', 7500], ['b', 3000]], 'a devolução abate de cada categoria');

  // Fundir Farmácia em Mercado: a divisão vira uma categoria só; desfazer devolve a divisão.
  await ev('categoria.fundida', { id: 'f1', de: 'b', para: 'a' });
  e = await estado.calcular();
  igual([e.lancamentos.c1.divisao, e.lancamentos.c1.categoriaId], [null, 'a'], 'fundida: sobra uma categoria só');
  await ev('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual(e.lancamentos.c1.divisao, [{ categoriaId: 'a', valor: 6000 }, { categoriaId: 'b', valor: 4000 }], 'desfeita: a divisão volta');
});

caso('recorrência', '★ transferência de série: o que mudou, e "esta e as próximas" reajusta ou divide a série sem mexer no que já foi lançado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const { mudancasNaSerie, aplicarNasProximas } = await import('../app/serie-transferencia.js');
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 5000000, dataInicial: '2027-01-01' });
  await estado.aplicarEvento('conta.criada', { id: 'pp', nome: 'Poupança', tipo: 'corrente', saldoInicial: 0, dataInicial: '2027-01-01' });
  await estado.aplicarEvento('conta.criada', { id: 'p2', nome: 'Outra', tipo: 'corrente', saldoInicial: 0, dataInicial: '2027-01-01' });
  await estado.aplicarEvento('recorrencia.criada', { id: 'sr', nome: 'Reserva', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'pp', tipoValor: 'fixa', valor: 10000, periodicidade: 'mensal', dia: 10, inicio: '2027-01-01' });
  await estado.aplicarEvento('recorrencia.criada', { id: 'sv', nome: 'Variável', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'pp', tipoValor: 'variavel', valor: null, periodicidade: 'mensal', dia: 10, inicio: '2027-01-01' });
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'jan', tipo: 'transferencia', valor: 10000, contaId: 'cc', contaDestinoId: 'pp', categoriaId: null, recorrenciaId: 'sr',
    dataCompetencia: '2027-01-10', dataCaixa: '2027-01-10', confirmado: true,
  });
  let e = await estado.calcular();
  const base = { valor: 10000, contaId: 'cc', contaDestinoId: 'pp', dataCompetencia: '2027-02-10' };
  const tela = { valor: 10000, origem: 'cc', destino: 'pp', data: '2027-02-10' };
  igual(mudancasNaSerie(e.recorrencias.sr, base, tela), null, 'nada mudou: nenhuma pergunta');
  igual(mudancasNaSerie(e.recorrencias.sr, base, { ...tela, valor: 12000 }), { valor: 12000 }, 'o valor');
  igual(mudancasNaSerie(e.recorrencias.sr, base, { ...tela, origem: 'p2', data: '2027-02-15' }), { contaId: 'p2', dia: 15 }, 'a conta e o dia');
  igual(mudancasNaSerie(e.recorrencias.sv, base, { ...tela, valor: 12000 }), null, 'série estimada: o valor não é da série');

  // Só o valor: reajuste a partir desta ocorrência, na mesma série.
  igual(await aplicarNasProximas(e, e.recorrencias.sr, base, { ...tela, valor: 12000 }), 'sr', 'a série é a mesma');
  e = await estado.calcular();
  igual([previsto.valorVigente(e.recorrencias.sr, '2027-01-10'), previsto.valorVigente(e.recorrencias.sr, '2027-03-10')], [10000, 12000], 'janeiro fica, de fevereiro em diante vale o novo');

  // Conta e dia: a série divide — a antiga termina em janeiro (onde há lançamento) e nasce outra.
  const nova = await aplicarNasProximas(e, e.recorrencias.sr, base, { valor: 12000, origem: 'p2', destino: 'pp', data: '2027-02-15' });
  e = await estado.calcular();
  verdade(nova !== 'sr', 'nasceu outra série');
  igual([e.recorrencias.sr.fim, e.recorrencias[nova].contaId, e.recorrencias[nova].dia, e.recorrencias[nova].inicio, e.recorrencias[nova].valor], ['2027-01-31', 'p2', 15, '2027-02-01', 12000], 'a antiga fecha em janeiro; a nova é a partir de fevereiro');
  igual(e.lancamentos.jan.recorrenciaId, 'sr', 'o lançamento de janeiro continua na série antiga');

  // Sem nenhum lançamento fora desta, a série antiga some em vez de ficar vazia.
  const sem = await aplicarNasProximas(e, e.recorrencias.sv, { ...base, valor: 0 }, { valor: 0, origem: 'p2', destino: 'pp', data: '2027-02-10' });
  e = await estado.calcular();
  verdade(sem !== 'sv' && !e.recorrencias.sv && e.recorrencias[sem], 'série sem lançamentos: a antiga some, a nova fica');
});

caso('dívida', '★ quitar: grava o valor que o banco cobrou, as parcelas restantes somem e o que estava lançado para depois sai junto', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const { quitar } = await import('../app/contrato.js');
  const i = 0.02;
  const parcela = Math.round(contratoPuro.parcelaPrice(1000000, i, 12));
  await estado.aplicarEvento('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 5000000, dataInicial: '2027-01-01' });
  await estado.aplicarEvento('conta.criada', {
    id: 'emp', nome: 'Empréstimo', tipo: 'divida', pagaCom: 'cc',
    contrato: { valorTomado: 1000000, data: '2027-01-01', parcelas: 12, valorParcela: parcela, primeira: '2027-02-10', taxa: i },
  });
  // Uma transferência agendada para depois e uma série para a dívida; e uma transferência para outra conta, que não é da dívida.
  await estado.aplicarEvento('lancamento.registrado', {
    id: 'ag', tipo: 'transferencia', valor: 50000, contaId: 'cc', contaDestinoId: 'emp', categoriaId: null,
    dataCompetencia: '2027-09-01', dataCaixa: '2027-09-01', confirmado: false,
  });
  await estado.aplicarEvento('recorrencia.criada', { id: 'sr', nome: 'Extra', tipo: 'transferencia', contaId: 'cc', contaDestinoId: 'emp', tipoValor: 'fixa', valor: 10000, periodicidade: 'mensal', dia: 20, inicio: '2027-02-20' });
  let e = await estado.calcular();
  const dia = '2027-06-15'; // 5 parcelas pagas, 7 restantes
  const sim = divida.simularQuitacao(e, 'emp', dia);
  igual([sim.restantes, sim.agendados.map((l) => l.id), sim.series.map((r) => r.id)], [7, ['ag'], ['sr']], 'faltam 7 parcelas; o agendado e a série aparecem');
  igual(sim.somaRestante, 7 * parcela, 'a soma do que faltava pagar');
  igual(divida.simularQuitacao(e, 'emp', '2028-06-01'), null, 'depois da última parcela, nada a quitar');

  // O banco cobrou mais que o app estimava: vale o que o banco cobrou.
  const cobrado = sim.saldo + 12345;
  igual(await quitar(e, { dividaId: 'emp', origemId: 'cc', valor: cobrado, data: dia, cancelar: ['ag'], encerrar: ['sr'], arquivar: true }), true, 'quitou');
  e = await estado.calcular();
  igual([e.contas.emp.arquivada, e.contas.emp.arquivadaEm], [true, dia], 'e arquivou a dívida na data da quitação');
  const t = Object.values(e.lancamentos).find((l) => l.observacao === 'quitação');
  igual([t.valor, t.contaId, t.contaDestinoId], [cobrado, 'cc', 'emp'], 'a transferência leva o valor digitado, não o estimado');
  igual(e.lancamentos.ag.removido, true, 'o agendado marcado foi cancelado');
  igual(e.recorrencias.sr.fim, dia, 'a série termina na quitação');
  const s = divida.situacao(e, 'emp', dia);
  igual([s.quitada, s.restantes], [true, 0], 'a dívida está quitada, sem parcelas restantes');
  igual(divida.simularQuitacao(e, 'emp', dia), null, 'e não há mais o que quitar');
  const { parcelasAutomaticas } = await import('../core/parcelas.js');
  verdade(!parcelasAutomaticas(e, lanc.lancados(e), dia).some((l) => l.parcelaDe?.dividaId === 'emp' && l.dataCaixa > dia), 'nenhuma parcela automática depois da quitação');
});

caso('saldo previsto', 'previsto é tudo o que está previsto: entrada e saída por igual, e entre contas do mesmo conjunto nada muda', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000, dataInicial: '2027-01-01' });
  await ev('conta.criada', { id: 'po', nome: 'Poupança', tipo: 'corrente', saldoInicial: 500000, dataInicial: '2027-01-01' });
  const agendado = (id, tipo, extra) => ev('lancamento.registrado', { id, tipo, dataCompetencia: '2027-03-20', dataCaixa: '2027-03-20', confirmado: false, ...extra });
  const previstoDeCc = (ids = null) => previsto.saldoPrevisto(e, 'cc', '2027-03-10', ids);
  let e;
  await agendado('desp', 'despesa', { contaId: 'cc', valor: 120000 });
  e = await estado.calcular();
  igual(previstoDeCc().previsto, -20000, 'só a despesa prevista: 1.000 − 1.200');
  await agendado('rec', 'receita', { contaId: 'cc', valor: 80000 });
  e = await estado.calcular();
  igual(previstoDeCc().previsto, 60000, 'a receita prevista entra igual à despesa: 1.000 − 1.200 + 800');
  await agendado('trf', 'transferencia', { contaId: 'po', contaDestinoId: 'cc', valor: 50000 });
  e = await estado.calcular();
  igual(previstoDeCc().previsto, 110000, 'a transferência agendada que chega também: + 500');
  igual(previstoDeCc(new Set(['cc', 'po'])).previsto, 60000, 'no Geral, a transferência entre as contas do conjunto não é entrada');
});

caso('energia', 'a conta do mês: consumo real = rede + produzido − injetado; custo integral; economia', async () => {
  // Os números de uma fatura de verdade (setembro): 925 kWh da rede, 229 injetados, TE, TUSD, bandeira e iluminação.
  const mes = {
    mes: '2026-09', consumo: 925, injetado: 229, producao: 600,
    te6: 338941, tusd6: 527568, bandeira6: 19943, ilum: 2139, conta: 66718,
  };
  const c = energia.calculoDoMes(mes);
  igual([c.diretoFV, c.consumoReal, c.tarifa6, c.faturado], [371, 1296, 886452, 696], 'direto 600−229; real 925+371; tarifa TE+TUSD+bandeira');
  igual(c.custoEnergia, Math.round((1296 * 886452) / 10000), 'custo da energia: 1.296 kWh × R$ 0,886452');
  igual([c.custoIntegral, c.economia], [c.custoEnergia + 2139, c.custoEnergia + 2139 - 66718], 'custo integral soma a iluminação; economia = custo integral − conta paga');
  igual(energia.calculoDoMes({ ...mes, conta: null }).economia, null, 'sem a conta paga, sem economia');
  igual(energia.calculoDoMes({ ...mes, producao: null }), null, 'sem a produção não há conta');
  const torto = energia.calculoDoMes({ ...mes, producao: 100 });
  igual([torto.inconsistente, torto.diretoFV, torto.consumoReal], [true, 0, 925], 'injetou mais do que produziu: avisa e não inventa consumo');
  igual([energia.tarifaDeTexto('0,338941'), energia.tarifaDeTexto('0,52'), energia.tarifaDeTexto('')], [338941, 520000, 0], 'a tarifa digitada em milionésimos de real');
  igual([energia.kwhDeTexto('1.296,5'), energia.kwhDeTexto('925'), energia.kwhDeTexto('')], [1296.5, 925, null], 'o kWh digitado');
});

caso('energia', 'o saldo de créditos: a sobra do mês e a sugestão a partir do último saldo registrado', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const reg = (d) => estado.aplicarEvento('energia.registrada', { te6: 338941, tusd6: 527568, producao: 1500, ...d });
  await reg({ mes: '2026-08', consumo: 900, injetado: 900, saldo: 0 });
  await reg({ mes: '2026-09', consumo: 925, injetado: 1200, saldo: 275 });
  const e = await estado.calcular();
  igual(energia.calculoDoMes(e.energia['2026-09']).sobra, 275, 'injetou 1.200 e consumiu 925: sobram 275 kWh de crédito');
  igual(energia.calculoDoMes(e.energia['2026-08']).sobra, 0, 'injetou o mesmo que consumiu: sem sobra');
  igual(energia.sugestaoDeSaldo(e, '2026-10', 500, 400), { anterior: 275, sugerido: 175 }, 'consumiu 100 a mais do que injetou: gasta do saldo');
  igual(energia.sugestaoDeSaldo(e, '2026-10', 1000, 400).sugerido, 0, 'o saldo não fica negativo');
  igual(energia.sugestaoDeSaldo(e, '2026-08', 900, 900), { anterior: 0, sugerido: 0 }, 'sem saldo anterior registrado, parte de zero');
  igual(energia.sugestaoDeSaldo(e, '2026-10', null, 0), null, 'sem consumo não sugere');
  igual(e.energia['2026-09'].saldo, 275, 'o saldo digitado fica guardado');
});

caso('energia', 'o registro do mês entra no estado, o último do mesmo mês vale, e dá para apagar', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const reg = (d) => estado.aplicarEvento('energia.registrada', d);
  await reg({ mes: '2026-08', consumo: 800, injetado: 200, producao: 500, te6: 330000, tusd6: 520000, ilum: 2100 });
  await reg({ mes: '2026-09', consumo: 925, injetado: 229, producao: 600, te6: 338941, tusd6: 527568, bandeira6: 19943, ilum: 2139, conta: 66718 });
  await reg({ mes: '2026-09', consumo: 900, injetado: 229, producao: 600, te6: 338941, tusd6: 527568, bandeira6: 19943, ilum: 2139, conta: 66718 });
  let e = await estado.calcular();
  igual(energia.mesesDeEnergia(e).map((x) => [x.registro.mes, x.registro.consumo]), [['2026-08', 800], ['2026-09', 900]], 'um por mês, em ordem; regravar corrige');
  const p = energia.resumoDeEnergia(energia.periodoDeEnergia(e, null, '2026-09'));
  igual([p.meses, p.mesesComConta, p.consumo], [2, 1, 1700], 'o resumo conta os dois meses; a economia só onde há conta paga');
  igual(energia.periodoDeEnergia(e, '2026-09', '2026-09').length, 1, 'o período recorta os meses');
  await estado.aplicarEvento('energia.removida', { mes: '2026-08' });
  e = await estado.calcular();
  igual(energia.mesesDeEnergia(e).map((x) => x.registro.mes), ['2026-09'], 'apagado');
});

caso('energia', 'o compromisso do envelope: a economia cobrada 2 meses depois, só os depósitos abatem, o rendimento não', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 5000000, dataInicial: '2026-01-01' });
  await ev('envelope.criado', { id: 'env', nome: 'Energia elétrica' });
  await ev('conta.criada', { id: 'inv', nome: 'Banco', tipo: 'investimento', caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('lancamento.registrado', { id: 'ap', tipo: 'aplicacao', contaId: 'cc', ativoId: 'cdb', valor: 100000, dataCompetencia: '2026-10-01', dataCaixa: '2026-10-01', confirmado: true });
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-10-01', valor: 100000 });
  // Tarifa de R$ 1,00/kWh e sem consumo da rede: o custo integral é a produção × 100 centavos. Agosto: custo 600, conta 100 → economia 500.
  const mes = (m, producao, conta) => ev('energia.registrada', { mes: m, consumo: 0, injetado: 0, producao, te6: 500000, tusd6: 500000, ilum: 0, conta });
  await mes('2026-08', 600, 10000);
  await mes('2026-09', 300, 15000);
  await ev('energia.configurada', { envelopeId: 'env', desde: '2026-08', defasagem: 2, contaId: 'cc' });
  const aloc = (id, data, valor, extra = {}) => ev('envelope.alocado', { id, lugarId: 'cdb', de: null, para: 'env', valor, data, ...extra });
  await aloc('a1', '2026-10-05', 30000);
  let e = await estado.calcular();
  const em = (dia) => compromissoEnergia.compromissoDaEnergia(e, dia);
  igual([em('2026-09-30').cobrado, em('2026-09-30').faltando], [0, 0], 'em setembro ninguém foi cobrado nem depositou ainda');
  const outubro = em('2026-10-20');
  igual([outubro.cobrado, outubro.depositado, outubro.faltando], [50000, 30000, 20000], 'outubro: a economia de agosto (500) menos os 300 depositados');
  const novembro = em('2026-11-10');
  igual([novembro.cobrado, novembro.faltando, novembro.itens.map((i) => [i.ref, i.cobraEm, i.valor, i.vencido])],
    [65000, 35000, [['2026-08', '2026-10', 50000, true], ['2026-09', '2026-11', 15000, true]]], 'novembro soma a de setembro (150): faltam 200 + 150 = 350');
  igual(em('2026-10-20').itens.find((i) => i.ref === '2026-09').vencido, false, 'a de setembro ainda não venceu em outubro');

  // O rendimento não abate: o valor do envelope sobe, o depositado e o que falta não mudam.
  await ev('ativo.avaliado', { id: 'cdb', data: '2026-11-01', valor: 110000 });
  e = await estado.calcular();
  igual(envelopes.donosNoDia(e, '2026-11-10').porEnvelope.get('env').total, 33000, 'o envelope rendeu: 300 viraram 330');
  igual([em('2026-11-10').depositado, em('2026-11-10').faltando], [30000, 35000], 'o rendimento não abate: só o que ele depositou conta');

  // Tirar do envelope: com repor, volta a ser cobrado; sem repor (sistema elétrico) ou sem marcação, não.
  await ev('envelope.alocado', { id: 't1', lugarId: 'cdb', de: 'env', para: null, valor: 10000, data: '2026-11-05', repor: true });
  await ev('envelope.alocado', { id: 't2', lugarId: 'cdb', de: 'env', para: null, valor: 5000, data: '2026-11-06', repor: false });
  await ev('envelope.alocado', { id: 't3', lugarId: 'cdb', de: 'env', para: null, valor: 2000, data: '2026-11-07' });
  e = await estado.calcular();
  igual([em('2026-11-10').reposicao, em('2026-11-10').faltando], [10000, 45000], 'só o que foi tirado marcando "repor" volta a ser cobrado');

  // Pagar com o envelope: o gasto marcado para repor também volta. O dinheiro do envelope sai do ativo para a conta e é gasto.
  await ev('lancamento.registrado', { id: 'rg', tipo: 'resgate', valor: 6000, contaId: 'cc', ativoId: 'cdb', categoriaId: null, donos: [{ envelopeId: 'env', valor: 6000 }], dataCompetencia: '2026-11-08', dataCaixa: '2026-11-08', confirmado: true });
  await ev('lancamento.registrado', { id: 'g1', tipo: 'despesa', valor: 4000, contaId: 'cc', categoriaId: null, custeadoPor: 'env', reporEnvelope: true, dataCompetencia: '2026-11-08', dataCaixa: '2026-11-08', confirmado: true });
  e = await estado.calcular();
  igual(em('2026-11-10').reposicao, 14000, 'o gasto com o envelope marcado para repor soma na reposição');
  igual(compromissoEnergia.compromissoDaEnergia({ ...e, energiaConfig: null }, '2026-11-10'), null, 'sem vínculo, nada');
});

caso('energia', 'a despesa da fatura: agendada no vencimento, na conta escolhida, com id fixo por mês', async () => {
  const r = { mes: '2026-09', conta: 66718, vencimento: '2026-10-28' };
  const cfg = { envelopeId: 'env', desde: '2026-08', defasagem: 2, contaId: 'cc' };
  const l = energia.lancamentoDaFatura(cfg, r, 'cat');
  igual([l.id, l.tipo, l.valor, l.contaId, l.categoriaId, l.dataCaixa, l.confirmado, l.energiaMes],
    ['energia-2026-09', 'despesa', 66718, 'cc', 'cat', '2026-10-28', false, '2026-09'], 'despesa agendada no vencimento, na conta, sem confirmar');
  igual(energia.lancamentoDaFatura({ ...cfg, contaId: null }, r, 'cat'), null, 'sem conta escolhida, não gera');
  igual(energia.lancamentoDaFatura(cfg, { ...r, conta: null }, 'cat'), null, 'sem a conta paga, não gera');
  igual(energia.lancamentoDaFatura(cfg, { ...r, vencimento: null }, 'cat'), null, 'sem o vencimento, não gera');
  igual(energia.lancamentoDaFatura(null, r, 'cat'), null, 'sem vínculo, não gera');
  const est = energia.lancamentoDaFatura(cfg, { ...r, estimada: true }, 'cat');
  igual(/estimado pelas leituras/.test(est.observacao), true, 'a fatura sem valor digitado nasce estimada e diz isso');
});

caso('envelope', 'auditoria I1: poupança — o dia do passado usa o saldo daquele dia, não o de hoje', async () => {
  const ev = await baseDeEnvelopes();
  await ev('conta.criada', { id: 'pou', nome: 'Poupança', tipo: 'investimento', saldoInicial: 50000 });
  await aporte('p1', 'pou', 'ipva', 50000, '2025-01-01');
  await ev('lancamento.registrado', { id: 't1', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'pou', categoriaId: null, dataCompetencia: '2025-03-01', dataCaixa: '2025-03-01', confirmado: true });
  const e = await estado.calcular();
  igual(envelopes.donosNoDia(e, '2025-02-01').porEnvelope.get('ipva').total, 50000, 'antes da transferência: R$ 500');
  igual(envelopes.donosNoDia(e, '2025-04-01').porEnvelope.get('ipva').total, 50000, 'depois dela: continua R$ 500, não R$ 250');
  igual(envelopes.donosNoDia(e, '2025-04-01').porEnvelope.get('ipva').rendeu, 0, 'sem rendimento inventado');
});

caso('envelope', 'auditoria I2: marcar um lugar como inteiro vale dali em diante, não reescreve o passado', async () => {
  const ev = await baseDeEnvelopes();
  await ev('ativo.criado', { id: 'prev', contaId: 'inv', nome: 'Previdência', classe: 'previdencia' });
  await ev('envelope.criado', { id: 'apos', nome: 'Aposentadoria' });
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 100000, contaId: null, ativoId: 'prev', dataCompetencia: '2025-01-01', confirmado: true });
  await ev('envelope.alterado', { id: 'apos', inteiros: ['prev'], desde: '2025-03-01' });
  await ev('lancamento.registrado', { id: 'a2', tipo: 'aplicacao', valor: 20000, contaId: null, ativoId: 'prev', dataCompetencia: '2025-03-02', confirmado: true });
  const e = await estado.calcular();
  igual(envelopes.donosNoDia(e, '2025-02-15').porEnvelope.get('apos').total, 0, 'antes da marcação, nada era dele');
  igual(envelopes.donosNoDia(e, '2025-03-05').porEnvelope.get('apos').total, 20000, 'depois dela, o que chega é dele');
  await ev('envelope.alterado', { id: 'apos', inteiros: [], desde: '2025-04-01' });
  await ev('lancamento.registrado', { id: 'a3', tipo: 'aplicacao', valor: 30000, contaId: null, ativoId: 'prev', dataCompetencia: '2025-04-02', confirmado: true });
  igual(envelopes.donosNoDia(await estado.calcular(), '2025-04-05').porEnvelope.get('apos').total, 20000, 'desmarcado: o que chega depois não é dele');
});

caso('envelope', 'auditoria I3: um ativo vazio não transforma a poupança em caixa', async () => {
  const ev = await baseDeEnvelopes();
  await ev('conta.criada', { id: 'pou', nome: 'Poupança', tipo: 'investimento', saldoInicial: 50000 });
  igual(envelopes.lugarDaConta(await estado.calcular(), 'pou').tipo, 'fracao', 'sem ativo: rende');
  await ev('ativo.criado', { id: 'vazio', contaId: 'pou', nome: 'Novo', classe: 'renda_fixa' });
  igual(envelopes.lugarDaConta(await estado.calcular(), 'pou').tipo, 'fracao', 'ativo ainda vazio: continua rendendo');
  await ev('lancamento.registrado', { id: 'ap', tipo: 'aplicacao', valor: 10000, contaId: 'pou', ativoId: 'vazio', dataCompetencia: '2025-02-01', confirmado: true });
  igual(envelopes.lugarDaConta(await estado.calcular(), 'pou').tipo, 'caixa', 'com movimento: o que sobra é caixa parado');
});

caso('envelope', 'auditoria I4: o dinheiro da fatura custeada por envelope não vira sem dono na corrente', async () => {
  const ev = await baseDeEnvelopes();
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 25, diaVencimento: 5, pagaCom: 'cc' });
  await aporte('x1', 'cc', 'via', 100000, '2026-03-01');
  await ev('lancamento.registrado', { id: 'g1', tipo: 'despesa', valor: 60000, contaId: 'cart', categoriaId: 'hotel', custeadoPor: 'via', dataCompetencia: '2026-03-10', confirmado: true });
  const cc = envelopes.donosNoDia(await estado.calcular(), '2026-03-11').porLugar.get('cc');
  igual([cc.reservado, cc.semDono], [60000, 400000], 'R$ 600 seguem na corrente até a fatura: não estão livres');
});

caso('envelope', 'auditoria I5/I7: envelopes que passam do lugar viram furo; projeto que já pagou não está atrasado', async () => {
  const ev = await baseDeEnvelopes();
  await aporte('x1', 'cc', 'ipva', 400000, '2025-02-01');
  await aporte('x2', 'cc', 'via', 300000, '2025-02-01');
  const r = envelopes.donosNoDia(await estado.calcular(), '2025-02-10');
  igual([r.furos.length, r.porLugar.get('cc').furo], [1, 200000], 'R$ 7.000 de envelopes numa conta de R$ 5.000: furo de R$ 2.000');
  const avisos = (await import('../core/avisos.js')).avisosDoInicio(await estado.calcular(), '2025-02-10');
  igual(avisos.some((a) => /a mais do que há aqui/.test(a.titulo)), true, 'o Início avisa');
});

caso('envelope', 'auditoria I8: corrigir a data de um movimento põe ele na fila do dia pelo momento da correção', async () => {
  const ev = await baseDeEnvelopes();
  await ev('lancamento.registrado', { id: 'tr', tipo: 'transferencia', valor: 100000, contaId: 'cc', contaDestinoId: 'inv', categoriaId: null, dataCompetencia: '2025-02-01', dataCaixa: '2025-02-01', confirmado: true });
  await aporte('x1', 'cc', 'via', 100000, '2025-02-10');
  const antes = (await estado.calcular()).lancamentos.tr.lc;
  await ev('lancamento.alterado', { id: 'tr', dataCaixa: '2025-02-10', dataCompetencia: '2025-02-10' });
  const e = await estado.calcular();
  igual(e.lancamentos.tr.lc > antes, true, 'a correção que muda o dia leva o lc novo');
});

// ── auditoria 13/10: o resto dos grupos ─────────────────────────────────────

async function baseDeAuditoria() {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 1000000, dataInicial: '2025-01-01' });
  await ev('conta.criada', { id: 'inv', nome: 'Corretora', tipo: 'investimento', saldoInicial: 0 });
  await ev('categoria.criada', { id: 'luz', nome: 'Luz', natureza: 'despesa' });
  return ev;
}

caso('investimentos', 'auditoria J1/J2: venda sem cotas na data, apagar compra com venda, resgate maior que o valor', async () => {
  const ev = await baseDeAuditoria();
  await ev('ativo.criado', { id: 'acao', contaId: 'inv', nome: 'ACAO', classe: 'acao', unidade: 'cotas' });
  await ev('lancamento.registrado', { id: 'c1', tipo: 'aplicacao', valor: 100000, quantidade: 100, preco: 1000, contaId: 'cc', ativoId: 'acao', dataCompetencia: '2025-03-01', dataCaixa: '2025-03-01', confirmado: true });
  await ev('lancamento.registrado', { id: 'v1', tipo: 'resgate', valor: 50000, quantidade: 50, preco: 1000, contaId: 'cc', ativoId: 'acao', dataCompetencia: '2025-04-01', dataCaixa: '2025-04-01', confirmado: true });
  const e = await estado.calcular();
  igual(!!investimentos.conferirOperacao(e, 'acao', { op: { tipo: 'resgate', data: '2025-02-01', valor: 1000, quantidade: 10 } }).bloqueio, true, 'vender antes de comprar: bloqueia');
  igual(!!investimentos.conferirOperacao(e, 'acao', { op: { tipo: 'resgate', data: '2025-05-01', valor: 1000, quantidade: 10 } }).bloqueio, false, 'vender depois, com cotas: passa');
  igual(!!investimentos.conferirOperacao(e, 'acao', { id: 'c1' }).bloqueio, true, 'apagar a compra que tinha venda: bloqueia');
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa' });
  await ev('lancamento.registrado', { id: 'a1', tipo: 'aplicacao', valor: 100000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2025-03-01', dataCaixa: '2025-03-01', confirmado: true });
  const e2 = await estado.calcular();
  igual(!!investimentos.conferirOperacao(e2, 'cdb', { op: { tipo: 'resgate', data: '2025-06-01', valor: 1500000 } }).aviso, true, 'resgate de R$ 15.000 num CDB de R$ 1.000: avisa');
  igual(investimentos.conferirOperacao(e2, 'cdb', { op: { tipo: 'resgate', data: '2025-06-01', valor: 50000 } }).aviso, '', 'resgate dentro do valor: nada');
});

caso('investimentos', 'auditoria J3: corrigir uma operação refaz o que a cotação automática tinha calculado', async () => {
  const ev = await baseDeAuditoria();
  await ev('ativo.criado', { id: 'tes', contaId: 'inv', nome: 'Tesouro', classe: 'renda_fixa' });
  await ev('ativo.avaliado', { id: 'tes', data: '2025-03-02', valor: 100000, preco: 100, auto: true });
  await ev('ativo.avaliado', { id: 'tes', data: '2025-03-10', valor: 50000 });
  await ev('ativo.cotacaoRefeita', { id: 'tes', desde: '2025-03-01' });
  const a = (await estado.calcular()).ativos.tes;
  igual(a.avaliacoes.map((v) => v.data), ['2025-03-10'], 'só a automática sai; o valor informado à mão fica');
});

caso('listas', 'auditoria H3/H4: não apaga o que ainda é usado por série, regra ou envelope', async () => {
  const ev = await baseDeAuditoria();
  await ev('categoria.criada', { id: 'solta', nome: 'Solta', natureza: 'despesa' });
  igual(listas.podeRemover(await estado.calcular(), 'categorias', 'solta').pode, true, 'sem uso nenhum: apaga');
  await ev('recorrencia.criada', { id: 'r1', nome: 'Luz da casa', tipo: 'despesa', contaId: 'cc', categoriaId: 'solta', tipoValor: 'fixa', valor: 10000, dia: 10, inicio: '2025-01-10' });
  const r = listas.podeRemover(await estado.calcular(), 'categorias', 'solta');
  igual([r.pode, r.motivo, r.dependentes.length], [false, 'em uso', 1], 'usada só por uma série: recusa e diz qual');
  await ev('envelope.criado', { id: 'env', nome: 'IPVA' });
  await ev('conta.criada', { id: 'nova', nome: 'Nova', tipo: 'corrente', saldoInicial: 50000 });
  await ev('envelope.alocado', { id: 'al2', lugarId: 'nova', de: null, para: 'env', valor: 50000, data: '2025-02-01' });
  const n = listas.podeRemover(await estado.calcular(), 'contas', 'nova');
  igual([n.pode, n.motivo], [false, 'em uso'], 'conta só com saldo inicial mas com dinheiro de envelope: não apaga');
});

caso('energia', 'auditoria M1/M4: desligar o envelope mantém a conta da fatura', async () => {
  const ev = await baseDeAuditoria();
  await ev('envelope.criado', { id: 'env', nome: 'Energia' });
  await ev('energia.configurada', { envelopeId: 'env', desde: '2026-01', defasagem: 2, contaId: 'cc' });
  await ev('energia.configurada', { envelopeId: null, contaId: 'cc' });
  const e = await estado.calcular();
  igual([e.energiaConfig?.contaId, e.energiaConfig?.envelopeId], ['cc', null], 'o vínculo com o envelope sai, a conta da fatura fica');
  igual(compromissoEnergia.compromissoDaEnergia(e, '2026-06-01'), null, 'sem envelope, sem compromisso');
});

caso('importação', 'auditoria K: data inválida, pagamento de fatura, antes do marco zero e as duas pontas', async () => {
  igual(importar.lerData('10/25/2026'), null, 'mês 25 não existe');
  igual(importar.lerData('25/10/2026'), '2026-10-25', 'dia/mês/ano normal');
  const ev = await baseDeAuditoria();
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 25, diaVencimento: 5, pagaCom: 'cc' });
  const e = await estado.calcular();
  const [pag, loja] = importar.casar(e, 'cart', [
    { fitid: 'a', data: '2025-02-01', valor: 50000, texto: 'PAGAMENTO RECEBIDO' },
    { fitid: 'b', data: '2025-02-01', valor: 5000, texto: 'PAG*Loja do Ze' },
  ]).map((x) => x.sugestao);
  igual([pag.tipo, loja.tipo], ['transferencia', 'estorno'], 'só o pagamento vira transferência; PAG*Loja é estorno');
  await ev('lancamento.registrado', { id: 'pg', tipo: 'pagamento_fatura', valor: 50000, contaId: 'cc', contaDestinoId: 'cart', dataCompetencia: '2025-02-05', dataCaixa: '2025-02-05', confirmado: true, fitid: 'cc-1', fitidConta: 'cc' });
  const dois = importar.casar(await estado.calcular(), 'cart', [{ fitid: 'cartao-9', data: '2025-02-05', valor: 50000, texto: 'PAGAMENTO RECEBIDO' }]);
  igual(dois[0].situacao, 'lancada', 'o extrato do cartão casa com o pagamento que o da corrente já trouxe');
  const antes = importar.casar(await estado.calcular(), 'cc', [{ fitid: 'z', data: '2024-12-30', valor: -1000, texto: 'COMPRA ANTIGA' }]);
  igual([antes[0].situacao, antes[0].anterior], ['ignorada', true], 'linha de antes da data inicial da conta não soma');
});

caso('previsão', 'auditoria D1: a conta lançada à mão é a da série; o salário lançado não soma o líquido de novo', async () => {
  const ev = await baseDeAuditoria();
  await ev('recorrencia.criada', { id: 'rl', nome: 'Luz', tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', tipoValor: 'fixa', valor: 20000, dia: 20, inicio: '2026-01-20' });
  const e = await estado.calcular();
  const nova = { tipo: 'despesa', contaId: 'cc', categoriaId: 'luz', dataCompetencia: '2026-10-18', valor: 18000 };
  igual(previsto.ocorrenciaParecida(e, nova, '2026-10-10')?.recorrenciaId, 'rl', 'luz de R$ 180 é a luz prevista de R$ 200');
  igual(previsto.ocorrenciaParecida(e, { ...nova, valor: 900000 }, '2026-10-10'), null, 'valor sem relação: não é ela');
  igual(previsto.ocorrenciaParecida(e, { ...nova, categoriaId: 'outra' }, '2026-10-10'), null, 'outra categoria: não é ela');
});

caso('cartão', 'auditoria L1: mudar o fechamento não manda compra da fatura aberta para uma fatura já fechada', async () => {
  const hojeDia = datas.hoje();
  const diaDoMes = Number(hojeDia.slice(8, 10));
  if (diaDoMes < 8 || diaDoMes > 27) return; // precisa de um fechamento novo "dois dias atrás" dentro do mês
  const ev = await baseDeAuditoria();
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 28, diaVencimento: 8, pagaCom: 'cc' });
  const compra = datas.somarDias(hojeDia, -5);
  await ev('lancamento.registrado', { id: 'g', tipo: 'despesa', valor: 10000, contaId: 'cart', categoriaId: 'luz', dataCompetencia: compra, dataCaixa: compra, confirmado: true });
  const antes = (await estado.calcular()).lancamentos.g.cicloFatura;
  await ev('conta.alterada', { id: 'cart', diaFechamento: diaDoMes - 2, diaVencimento: Math.min(28, diaDoMes + 6) });
  const depois = (await estado.calcular()).lancamentos.g.cicloFatura;
  igual([antes > hojeDia, depois > hojeDia], [true, true], 'continua numa fatura que ainda não fechou');
});

caso('energia', 'custo de disponibilidade: o mínimo é piso do que se paga e não mexe nas leituras', () => {
  // Outubro da fatura dele: nada puxado da rede, 692 injetados, 30 kWh mínimos.
  const r = { mes: '2026-10', consumo: 0, injetado: 692, producao: 1000, te6: 345333, tusd6: 598000, bandeira6: 0, ilum: 0, minimo: 30, conta: 2888 };
  const c = energia.calculoDoMes(r);
  igual([c.consumo, c.injetado], [0, 692], 'as leituras seguem como são');
  igual(c.minimoPagar, Math.round((30 * (345333 + 598000)) / 10000), 'mínimo = 30 kWh × tarifa');
  igual(c.contaEsperada, c.minimoPagar, 'sem consumo líquido, a conta esperada é o mínimo');
  const sem = energia.calculoDoMes({ ...r, minimo: undefined });
  igual(sem.minimoPagar, null, 'sem mínimo informado, não há mínimo a mostrar');
  const casaVazia = energia.calculoDoMes({ ...r, producao: 692, injetado: 692 });
  igual(casaVazia.custoIntegral, Math.round((30 * (345333 + 598000)) / 10000), 'consumo real abaixo do mínimo: o custo sem o sistema é o mínimo');
});

caso('energia', 'Fio B separado: a parte do ano sobre a energia compensada, ou o valor da fatura', () => {
  igual([2023, 2026, 2028, 2029, 2030].map((a) => energia.fioBPercentual(`${a}-05`)), [15, 60, 90, 100, 100], 'Lei 14.300: 15% em 2023 a 100% em 2029');
  const r = { mes: '2026-10', consumo: 338, injetado: 480, producao: 752, te6: 345333, tusd6: 598000, bandeira6: 0, ilum: 0, minimo: 30, fiob6: 200000 };
  const c = energia.calculoDoMes(r, 692);
  igual([c.compensada, c.fioBPct, c.fioB], [338, 60, Math.round((338 * 200000 * 60) / 100 / 10000)], 'compensa o consumo da rede; 60% do Fio B em 2026');
  igual(c.contaEsperada, Math.max(c.fioB, Math.round((30 * (345333 + 598000)) / 10000)), 'o Fio B vale se passa do mínimo (que ele já cobre)');
  igual(energia.calculoDoMes({ ...r, fiobValor: 5000 }, 692).fioB, 5000, 'o valor da fatura manda');
  igual(energia.calculoDoMes({ ...r, fiobPct: 0 }, 692).fioB, 0, 'parte 0%: regime antigo, sem Fio B');
  igual(energia.calculoDoMes({ ...r, fiob6: null }, 692).fioB, 0, 'sem a tarifa do Fio B, nada a somar');
  igual(c.custoIntegral, energia.calculoDoMes({ ...r, fiob6: null }, 692).custoIntegral, 'o custo sem o sistema não tem Fio B');
});

caso('cartão', 'parcela mostra a data da compra, como o app do banco, e ordena por ela', () => {
  const parcela3 = { cicloFatura: '2026-11-25', dataCompetencia: '2026-11-03', parcela: { compraId: 'c', numero: 3, total: 10, dataCompra: '2026-09-03' } };
  igual(lanc.dataDaCompra(parcela3), '2026-09-03', 'a data gravada da compra');
  const antiga = { ...parcela3, parcela: { compraId: 'c', numero: 3, total: 10 } };
  igual(lanc.dataDaCompra(antiga), '2026-09-03', 'parcela antiga, sem a data gravada: volta (número − 1) meses');
  igual(lanc.dataDaCompra({ cicloFatura: '2026-11-25', dataCompetencia: '2026-11-03', parcela: null }), '2026-11-03', 'compra à vista: a própria data');
  igual(lanc.dataDaCompra({ cicloFatura: null, dataCompetencia: '2026-11-03', dataCaixa: '2026-11-05', parcela: { numero: 2, total: 3 } }), '2026-11-05', 'fora do cartão não muda');
});

caso('energia', 'a fatura de novembro: o Fio B sai da TUSD do consumo menos a da energia injetada', () => {
  // CONSUMO TE/TUSD 338 kWh a 0,341183 / 0,590976; ENERGIA INJETADA TUSD −338 kWh a 0,450030; iluminação R$ 5,34; total R$ 52,98.
  const r = { mes: '2026-11', consumo: 338, injetado: 480, producao: 752, te6: 341183, tusd6: 590976, tusdInj6: 450030, ilum: 534, minimo: 30, conta: 5298 };
  const c = energia.calculoDoMes(r, 692);
  igual([c.fioB6, c.compensada, c.fioB], [140946, 338, 4764], 'Fio B = 338 × (0,590976 − 0,450030) = R$ 47,64');
  igual(c.contaEsperada, 5298, 'a conta esperada fecha com a fatura: R$ 47,64 + iluminação R$ 5,34');
  igual(energia.calculoDoMes({ ...r, tusdInj6: null }, 692).fioB, 0, 'sem a TUSD da injetada (e sem o jeito antigo), não há Fio B');
  const outubro = energia.calculoDoMes({ mes: '2026-10', consumo: 0, injetado: 692, producao: 1000, te6: 345333, tusd6: 598000, tusdInj6: 450030, minimo: 30 }, 0);
  igual([outubro.compensada, outubro.fioB, outubro.contaEsperada], [0, 0, outubro.minimoPagar], 'sem consumo da rede, sem Fio B: paga o mínimo');
});

caso('sincronia', 'segurança: a frase de quem começa a família precisa de 12 caracteres; quem entra usa a que existe', async () => {
  const nuvem = repositorioFalso();
  await limpar();
  await log.registrarAparelho('pc');
  await lanca(
    () => sincronia.parear({ ...ACESSO, frase: 'frase curta', aparelho: 'pc' }, { cliente: nuvem }),
    sincronia.ErroDeSincronia,
    'frase curta no primeiro aparelho: recusada',
  );
  igual(nuvem.arquivos.size, 0, 'e nada foi gravado no repositório');
  await sincronia.parear({ ...ACESSO, frase: 'doze letras ok', aparelho: 'pc' }, { cliente: nuvem });
  igual(nuvem.arquivos.has('sincronia.json'), true, 'com 12 ou mais, a família nasce');
});

caso('segurança', 'PIN: guarda só a impressão, errar faz esperar (nunca apaga), trocar e tirar pedem o de agora', async () => {
  await limpar();
  igual(await pin.pinAtivo(), false, 'começa sem PIN');
  igual(pin.pinValido('12345'), false, '5 dígitos não vale');
  igual(pin.pinValido('12a456'), false, 'letra não vale');
  await lanca(() => pin.definirPin('123'), pin.ErroDoPin, 'PIN curto é recusado');
  await pin.definirPin('483920');
  igual(await pin.pinAtivo(), true, 'com PIN');
  const guardado = JSON.stringify(await db.lerMeta('pin'));
  igual(guardado.includes('483920'), false, 'o número não fica guardado em lugar nenhum');
  igual((await pin.conferirPin('483920')).ok, true, 'o certo abre');
  const t0 = 1_000_000;
  let r;
  for (let i = 1; i <= 4; i += 1) { r = await pin.conferirPin('000000', t0); igual([r.ok, r.esperarMs], [false, 0], `erro ${i}: ainda sem esperar`); }
  r = await pin.conferirPin('000000', t0);
  igual([r.ok, r.esperarMs], [false, 30000], 'o 5º erro seguido faz esperar 30 s');
  r = await pin.conferirPin('483920', t0 + 1000);
  igual([r.ok, r.esperarMs > 0], [false, true], 'durante a espera nem o PIN certo vale');
  r = await pin.conferirPin('483920', t0 + 31000);
  igual(r.ok, true, 'passada a espera, o certo abre e zera os erros');
  const t1 = t0 + 100000;
  for (let i = 0; i < 5; i += 1) r = await pin.conferirPin('111111', t1);
  igual(r.esperarMs, 30000, 'a primeira rodada de 5 erros espera 30 s');
  for (let i = 0; i < 5; i += 1) r = await pin.conferirPin('111111', t1 + 31000);
  igual(r.esperarMs, 60000, 'se segue errando, a rodada seguinte espera o dobro (1 min)');
  await pin.conferirPin('483920', t1 + 31000 + 61000);
  await lanca(() => pin.trocarPin('999999', '135790'), pin.ErroDoPin, 'trocar com o PIN de agora errado: recusado');
  await lanca(() => pin.removerPin('999999'), pin.ErroDoPin, 'tirar com o PIN de agora errado: recusado');
  igual(await pin.pinAtivo(), true, 'e o PIN continua');
  igual(pin.devePedirDeNovo(null, 5_000_000, 3), false, 'sem ter saído, não pede');
  igual([pin.devePedirDeNovo(1_000_000, 1_000_000 + 2 * 60000, 3), pin.devePedirDeNovo(1_000_000, 1_000_000 + 3 * 60000, 3)], [false, true], 'pede de novo a partir de 3 min fora');
  await limpar();
  igual(await pin.pinAtivo(), false, 'o PIN mora no banco do aparelho (some com ele)');
});

caso('etiquetas', 'sugestão de etiquetas pela descrição parecida: só sugere, e só quando a maioria dos parecidos concorda', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 100000, dataInicial: '2026-01-01' });
  await ev('categoria.criada', { id: 'cat', nome: 'Mercado', natureza: 'despesa' });
  await ev('etiqueta.criada', { id: 'casa', nome: 'Casa' });
  await ev('etiqueta.criada', { id: 'sitio', nome: 'Sítio' });
  await ev('detalhe.criado', { id: 'd1', nome: 'Mercado Central' });
  await ev('detalhe.criado', { id: 'd2', nome: 'Mercado Central Filial 2' });
  await ev('detalhe.criado', { id: 'd3', nome: 'Posto Shell' });
  const lanc = (id, detalheId, etiquetas, extra = {}) => ev('lancamento.registrado', {
    id, tipo: 'despesa', valor: 1000, contaId: 'cc', categoriaId: 'cat', detalheId, etiquetas,
    dataCompetencia: '2026-03-10', dataCaixa: '2026-03-10', confirmado: true, ...extra,
  });
  await lanc('a', 'd1', ['casa']);
  await lanc('b', 'd1', ['casa']);
  await lanc('c', 'd1', ['sitio']);
  await lanc('nova', 'd1', []);
  await lanc('outra', 'd3', []);
  await lanc('banco', null, [], { textoBanco: 'COMPRA CARTAO MERCADO CENTRAL 123' });
  const e = await estado.calcular();
  const sugerir = sugestao.criarSugestor(e, lanc_(e));
  function lanc_(x) { return Object.values(x.lancamentos); }
  const nova = sugerir(e.lancamentos.nova);
  igual(nova.map((x) => [x.etiquetaId, x.vezes, x.de]), [['casa', 2, 3]], 'a Casa (2 de 3 parecidos) é sugerida; o Sítio (1 de 3) não');
  igual(sugerir(e.lancamentos.outra), [], 'descrição sem parecido etiquetado: nada');
  igual(sugerir(e.lancamentos.banco).map((x) => x.etiquetaId), ['casa'], 'o texto do banco limpo também é parecido');
  igual(sugerir(e.lancamentos.a).map((x) => x.etiquetaId), [], 'quem já tem a etiqueta não ganha sugestão dela');
  const antes = JSON.stringify(e.lancamentos.nova.etiquetas);
  igual(antes, '[]', 'sugerir nunca grava nada');
});

caso('lançamento', 'classificação para filtrar: despesas, receitas e movimentações (transferência, fatura, aplicação, resgate, renda recebida)', () => {
  const c = classes.classeDoLancamento;
  igual(c({ tipo: 'despesa' }), 'despesas', 'despesa');
  igual(c({ tipo: 'estorno' }), 'despesas', 'a devolução abate o gasto: fica nas despesas');
  igual(c({ tipo: 'receita' }), 'receitas', 'receita');
  igual(['transferencia', 'pagamento_fatura', 'aplicacao', 'resgate', 'provento', 'ajuste_caixa'].map((tipo) => c({ tipo, ativoId: tipo === 'aplicacao' || tipo === 'resgate' || tipo === 'provento' ? 'a' : undefined })),
    ['movimentacoes', 'movimentacoes', 'movimentacoes', 'movimentacoes', 'movimentacoes', 'movimentacoes'], 'o que só muda o dinheiro de lugar');
  igual([c({ tipo: 'despesa', fatura: {} }), c({ tipo: 'receita', liquido: {} })], ['movimentacoes', 'movimentacoes'], 'a fatura prevista e a renda que chega (líquido da folha)');
});

caso('cartão', 'agendada no cartão que passou do dia: dá para dar baixa, sem mudar de fatura; desfazer volta a agendada', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 0, dataInicial: '2026-01-01' });
  await ev('conta.criada', { id: 'cart', nome: 'Cartão', tipo: 'cartao', diaFechamento: 1, diaVencimento: 8, pagaCom: 'cc', dataInicial: '2026-01-01' });
  await ev('lancamento.registrado', { id: 'net', tipo: 'despesa', valor: 6680, contaId: 'cart', categoriaId: null, dataCompetencia: '2026-11-29', dataCaixa: '2026-11-29', confirmado: false });
  await ev('lancamento.registrado', { id: 'pen', tipo: 'despesa', valor: 1000, contaId: 'cart', categoriaId: null, dataCompetencia: '2026-11-29', dataCaixa: '2026-11-29', confirmado: false, pendente: true });
  let e = await estado.calcular();
  const ciclo = e.lancamentos.net.cicloFatura;
  const baixa = pendencia.dadosDaBaixa(e, e.lancamentos.net, '2026-12-03');
  igual([baixa.confirmado, baixa.faturaDesloca], [true, undefined], 'a agendada confirma e fica na fatura da compra');
  igual(pendencia.dadosDaBaixa(e, e.lancamentos.pen, '2026-12-03').faturaDesloca, 1, 'a pendente (o banco cobrou depois) vai para a fatura do dia da baixa');
  await ev('lancamento.alterado', { id: 'net', ...baixa });
  e = await estado.calcular();
  igual([e.lancamentos.net.confirmado, e.lancamentos.net.cicloFatura], [true, ciclo], 'confirmada, na mesma fatura');
  const volta = pendencia.dadosDeFicarPendente(e, e.lancamentos.net);
  igual([volta.confirmado, volta.pendente], [false, false], 'desfazer a baixa volta a agendada, não a pendente de débito');
});

caso('envelope', 'resgate agendado do envelope: o dinheiro é do envelope até o dia, e no dia sai dele', async () => {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = (t, d) => estado.aplicarEvento(t, d);
  await ev('conta.criada', { id: 'cc', nome: 'Corrente', tipo: 'corrente', saldoInicial: 500000, dataInicial: '2026-11-01' });
  await ev('conta.criada', { id: 'inv', nome: 'Investimentos', tipo: 'investimento', saldoInicial: 0, caixaEm: 'cc' });
  await ev('ativo.criado', { id: 'cdb', contaId: 'inv', nome: 'CDB', classe: 'renda_fixa', unidade: 'valor' });
  await ev('envelope.criado', { id: 'func', nome: 'Funcionário' });
  await ev('lancamento.registrado', { id: 'ap', tipo: 'aplicacao', valor: 150000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2026-12-01', dataCaixa: '2026-12-01', confirmado: true });
  await ev('lancamento.registrado', { id: 'rg', tipo: 'resgate', valor: 150000, contaId: 'cc', ativoId: 'cdb', dataCompetencia: '2026-12-15', dataCaixa: '2026-12-15', confirmado: false });
  let e = await estado.calcular();
  const ag = envelopes.saidasAgendadas(e, 'cdb');
  igual([ag.total, ag.itens[0].envelopeId], [150000, null], 'o resgate do dia 15 aparece como saída agendada, ainda sem envelope');
  igual(envelopes.donosNoDia(e, '2026-12-03').porLugar.get('cdb').semDono, 150000, 'o sem dono do lugar não desconta o que ainda vai sair');
  await ev('envelope.alocado', { id: 'a1', lugarId: 'cdb', de: null, para: 'func', valor: 150000, data: '2026-12-03' });
  await ev('lancamento.alterado', { id: 'rg', donos: [{ envelopeId: 'func', valor: 150000 }] });
  e = await estado.calcular();
  igual(envelopes.saidasAgendadas(e, 'cdb').itens[0].envelopeId, 'func', 'a saída lembra de que envelope sai');
  igual(envelopes.donosNoDia(e, '2026-12-03').porEnvelope.get('func').total, 150000, 'até o dia, o dinheiro é do envelope');
  await ev('lancamento.alterado', { id: 'rg', confirmado: true });
  await ev('lancamento.registrado', { id: 'vale', tipo: 'despesa', valor: 150000, contaId: 'cc', dataCompetencia: '2026-12-15', dataCaixa: '2026-12-15', confirmado: true, custeadoPor: 'func' });
  e = await estado.calcular();
  const d = envelopes.donosNoDia(e, '2026-12-15');
  igual([d.porEnvelope.get('func').total, d.porEnvelope.get('func').estouro, d.porLugar.get('cc').semDono, d.furos.length], [0, 0, 350000, 0],
    'no dia, o resgate leva o dinheiro do envelope à corrente e o vale o gasta, sem estouro nem furo');
});

caso('energia', 'fatura por média: a conta segue a fatura, o custo integral e a economia seguem o medidor', async () => {
  const base = { mes: '2026-11', producao: 700, te6: 400000, tusd6: 300000, bandeira6: 0, ilum: 1000, conta: 20000 };
  const pelaFatura = energia.calculoDoMes({ ...base, consumo: 850, injetado: 200 });
  const peloMedidor = energia.calculoDoMes({ ...base, consumo: 900, injetado: 600 });
  const media = energia.calculoDoMes({ ...base, consumo: 900, injetado: 600, media: true, consumoFatura: 850, injetadoFatura: 200 });
  igual([media.contaEsperada, media.fioB, media.compensada, media.faturado], [pelaFatura.contaEsperada, pelaFatura.fioB, pelaFatura.compensada, pelaFatura.faturado],
    'a conta esperada, o Fio B e o compensado vêm dos kWh da fatura');
  igual([media.consumoReal, media.custoIntegral, media.diretoFV, media.sobra], [peloMedidor.consumoReal, peloMedidor.custoIntegral, peloMedidor.diretoFV, peloMedidor.sobra],
    'o consumo real, o custo integral e o que se produziu seguem o medidor');
  igual([media.difConsumo, media.difInjetado], [50, 400], 'mostra o quanto a média errou (real − fatura)');
  const normal = energia.calculoDoMes({ ...base, consumo: 900, injetado: 600, consumoFatura: 1, injetadoFatura: 1 });
  igual(normal.contaEsperada, peloMedidor.contaEsperada, 'sem a caixa ligada, os kWh da fatura são ignorados');
});

// ── subcategorias (design/04 §2, D37) ─────────────────────────────────────

/** Mercado (Feira, Limpeza), Casa (Reparos) e Farmácia, com compras em outubro e setembro de 2026. */
async function comSubcategorias() {
  await limpar();
  await log.registrarAparelho('meu-pc');
  const ev = estado.aplicarEvento;
  await ev('conta.criada', { id: 'c', nome: 'Conta', tipo: 'corrente', saldoInicial: 0, dataInicial: '2026-09-01' });
  for (const [id, nome, pai] of [['merc', 'Mercado', null], ['feira', 'Feira', 'merc'], ['limp', 'Limpeza', 'merc'], ['casa', 'Casa', null], ['rep', 'Reparos', 'casa'], ['farm', 'Farmácia', null]]) {
    await ev('categoria.criada', { id, nome, pai, natureza: 'despesa' });
  }
  const lanca = (id, valor, categoriaId, dia = '2026-10-05', mais = {}) => ev('lancamento.registrado', { id, tipo: 'despesa', valor, contaId: 'c', categoriaId, dataCompetencia: dia, ...mais });
  await lanca('l1', 8000, 'merc');
  await lanca('l2', 2600, 'feira');
  await lanca('l3', 3000, 'merc', '2026-10-06', { divisao: [{ categoriaId: 'merc', valor: 1000 }, { categoriaId: 'limp', valor: 1500 }, { categoriaId: 'farm', valor: 500 }] });
  await lanca('l4', 700, 'farm');
  await lanca('l5', 2000, 'feira', '2026-09-05');
  return { ev, lanca };
}
const deOutubro = (e, sel, opcoes) => explorar.relatorio(e, sel, explorar.periodo(e, 'mes', '2026-10', '2026-12-30'), opcoes, '2026-12-30');

caso('subcategoria', 'o relatório soma a família e abre nas subcategorias, sem contar duas vezes', async () => {
  await comSubcategorias();
  const e = await estado.calcular();
  const r = deOutubro(e, null);
  igual(r.total, 14300, 'o total');
  igual(r.grupos.map((g) => [g.chave, g.valor, g.vezes]), [['merc', 13100, 3], ['farm', 1200, 2]], 'a compra dividida conta uma vez em Mercado');
  igual(r.grupos[0].subs.map((s) => [s.chave, s.valor, s.anterior]), [['feira', 2600, 2000], ['limp', 1500, 0], ['merc', 9000, 0]], 'as subcategorias e, no fim, o que ficou sem');
  igual(r.grupos[0].subs.reduce((t, s) => t + s.valor, 0), r.grupos[0].valor, 'as partes fecham com o total');
  verdade(!r.grupos[1].subs, 'sem subcategoria, nada a abrir');
  igual(r.series.map((s) => s.chave), ['merc', 'farm'], 'o gráfico empilha por principal');
});

caso('subcategoria', 'filtrar pela principal traz a família; pela subcategoria, só ela; as duas, uma vez', async () => {
  await comSubcategorias();
  const e = await estado.calcular();
  const f = (...categorias) => deOutubro(e, { categorias });
  igual(f('merc').total, 13100, 'a família, com a parte da compra dividida');
  igual([f('merc').agrupar, f('merc').grupos.map((g) => g.chave)], ['sub', ['merc', 'feira', 'limp']], 'uma família só: a lista já se abre nela');
  igual(f('feira').total, 2600, 'só a subcategoria');
  igual(f('merc', 'feira').total, 13100, 'as duas não somam em dobro');
  igual(f('merc', 'farm').agrupar, 'categoria', 'duas famílias: por principal');
});

caso('subcategoria', 'mover: vira subcategoria com o histórico, leva as dela, e nunca passa de dois níveis', async () => {
  const { ev } = await comSubcategorias();
  await ev('categoria.alterada', { id: 'casa', pai: 'merc' });
  let e = await estado.calcular();
  igual([e.categorias.casa.pai, e.categorias.rep.pai], ['merc', 'merc'], 'as subcategorias dela vão junto');
  await ev('categoria.alterada', { id: 'farm', pai: 'feira' });
  e = await estado.calcular();
  igual(e.categorias.farm.pai, 'merc', 'para dentro de uma subcategoria: fica na principal dela');
  await ev('categoria.alterada', { id: 'merc', pai: 'feira' });
  e = await estado.calcular();
  igual(e.categorias.merc.pai, null, 'nunca dentro de si mesma');
  await ev('categoria.criada', { id: 'sal', nome: 'Salário', natureza: 'receita' });
  await ev('categoria.alterada', { id: 'sal', pai: 'merc' });
  await ev('categoria.alterada', { id: 'feira', pai: null });
  e = await estado.calcular();
  igual([e.categorias.sal.pai, e.categorias.feira.pai], [null, null], 'receita não entra em despesa; e volta a ser principal');
  igual(e.lancamentos.l2.categoriaId, 'feira', 'o lançamento não se mexe');
});

caso('subcategoria', 'fundir leva as subcategorias, e desfazer devolve', async () => {
  const { ev } = await comSubcategorias();
  await ev('categoria.fundida', { id: 'f1', de: 'merc', para: 'casa' });
  let e = await estado.calcular();
  igual([e.categorias.feira.pai, e.categorias.limp.pai, e.lancamentos.l1.categoriaId], ['casa', 'casa', 'casa']);
  await ev('fusao.desfeita', { id: 'f1' });
  e = await estado.calcular();
  igual([e.categorias.feira.pai, e.categorias.limp.pai, e.lancamentos.l1.categoriaId, e.categorias.rep.pai], ['merc', 'merc', 'merc', 'casa']);
  await ev('categoria.fundida', { id: 'f2', de: 'merc', para: 'feira' });
  e = await estado.calcular();
  igual([e.categorias.feira.pai, e.categorias.limp.pai], [null, 'feira'], 'fundida numa das suas: ela assume o lugar');
  await ev('fusao.desfeita', { id: 'f2' });
  e = await estado.calcular();
  igual([e.categorias.feira.pai, e.categorias.limp.pai], ['merc', 'merc']);
  igual(limpo(await estado.recalcular()), limpo(e), 'cache == recálculo');
});

caso('subcategoria', 'arquivar a principal leva as subcategorias; ao voltar, só as que foram com ela', async () => {
  const { ev } = await comSubcategorias();
  await ev('categoria.arquivada', { id: 'limp', arquivada: true });
  await ev('categoria.arquivada', { id: 'merc', arquivada: true });
  let e = await estado.calcular();
  igual(['merc', 'feira', 'limp'].map((x) => e.categorias[x].arquivada), [true, true, true]);
  await ev('categoria.arquivada', { id: 'merc', arquivada: false });
  e = await estado.calcular();
  igual(['merc', 'feira', 'limp'].map((x) => e.categorias[x].arquivada), [false, false, true]);
});

caso('subcategoria', 'as listas de escolha: a principal seguida das suas; nomes iguais só em lugares diferentes', async () => {
  await comSubcategorias();
  const e = await estado.calcular();
  igual(cats.emArvore(e).map((c) => c.nome), ['Casa', 'Casa · Reparos', 'Farmácia', 'Mercado', 'Mercado · Feira', 'Mercado · Limpeza']);
  igual(cats.gemeaDe(e, 'FEIRA', { pai: 'merc' })?.id, 'feira');
  igual(cats.gemeaDe(e, 'Feira', { pai: 'casa' }), null, 'em outra principal pode');
  igual(cats.destinosDeMudanca(e, 'feira').map((c) => c.id), ['casa', 'farm']);
  igual(cats.usosPorFamilia(e, lanc.lancados(e)).get('merc'), 4, 'cada lançamento uma vez');
});

// ── trocar a categoria em lote (D37) ───────────────────────────────────────

async function trocar(ids, categoriaId, opcoes = {}) {
  const e = await estado.calcular();
  const p = planoDeTroca(e, ids.map((id) => e.lancamentos[id]), { destinos: { despesa: categoriaId, receita: categoriaId }, ...opcoes });
  await estado.aplicarEvento('categoria.trocada', { id: opcoes.id ?? 't1', destinos: { despesa: categoriaId }, lancamentos: p.lancamentos, recorrencias: p.recorrencias, regras: p.regras });
  return { p, e: await estado.calcular() };
}

caso('troca em lote', 'a parcela marcada muda a compra inteira, e as devoluções acompanham', async () => {
  const { ev, lanca } = await comSubcategorias();
  for (const i of [1, 2, 3]) await lanca(`p${i}`, 1000, 'merc', `2026-1${i - 1}-10`, { parcela: { numero: i, total: 3, compraId: 'cmp' } });
  await ev('lancamento.registrado', { id: 'dev', tipo: 'estorno', valor: 400, estornoDe: 'p2', categoriaId: 'merc', contaId: 'c', dataCompetencia: '2026-11-10', devolvidoEm: '2026-11-12' });
  const { p, e } = await trocar(['p1', 'l1'], 'limp');
  igual([p.lancamentos.length, p.parcelas, p.devolucoes], [5, 2, 1]);
  igual(['p1', 'p2', 'p3', 'dev', 'l1', 'l2'].map((x) => e.lancamentos[x].categoriaId), ['limp', 'limp', 'limp', 'limp', 'limp', 'feira']);
  // Marcar só a devolução leva a compra.
  const { e: e2 } = await trocar(['dev'], 'farm', { id: 't2' });
  igual(['p1', 'p2', 'p3', 'dev'].map((x) => e2.lancamentos[x].categoriaId), ['farm', 'farm', 'farm', 'farm']);
});

caso('troca em lote', 'a compra dividida: só a parte da categoria filtrada; sem filtro, fica de fora', async () => {
  const { ev } = await comSubcategorias();
  await ev('lancamento.registrado', { id: 'dev', tipo: 'estorno', valor: 600, estornoDe: 'l3', categoriaId: 'merc', divisao: [{ categoriaId: 'merc', valor: 200 }, { categoriaId: 'limp', valor: 300 }, { categoriaId: 'farm', valor: 100 }], contaId: 'c', dataCompetencia: '2026-10-06' });
  const antes = await estado.calcular();
  const fora = planoDeTroca(antes, [antes.lancamentos.l3], { destinos: { despesa: 'feira' } });
  igual([fora.lancamentos.length, fora.divididas], [0, 1], 'sem filtro');
  const { e } = await trocar(['l3'], 'feira', { familia: cats.comFamilia(antes, ['merc']) });
  igual(e.lancamentos.l3.divisao, [{ categoriaId: 'feira', valor: 2500 }, { categoriaId: 'farm', valor: 500 }], 'as duas partes da família viram uma');
  igual(e.lancamentos.l3.categoriaId, 'feira', 'a principal da compra é a da primeira parte');
  igual(e.lancamentos.dev.divisao, [{ categoriaId: 'feira', valor: 500 }, { categoriaId: 'farm', valor: 100 }], 'a devolução na mesma proporção');
  const { e: e2 } = await trocar(['l3'], 'farm', { id: 't2', familia: new Set(['feira']) });
  igual([e2.lancamentos.l3.categoriaId, e2.lancamentos.l3.divisao], ['farm', null], 'sobrou uma categoria: não é mais dividida');
  igual(deOutubro(e2, null).total, 8000 + 2600 + 3000 - 600 + 700, 'o total não muda');
});

caso('troca em lote', 'os próximos: a conta fixa e a regra do texto do banco, só se a caixa estiver marcada', async () => {
  const { ev, lanca } = await comSubcategorias();
  await ev('recorrencia.criada', { id: 'r', nome: 'Entrega', tipo: 'despesa', contaId: 'c', categoriaId: 'merc', valor: 900, dia: 5, inicio: '2026-10-05' });
  await lanca('s1', 900, 'merc', '2026-10-05', { recorrenciaId: 'r', textoBanco: 'ENTREGA VERDE 123', etiquetas: ['x'] });
  const e0 = await estado.calcular();
  const sem = planoDeTroca(e0, [e0.lancamentos.s1], { destinos: { despesa: 'feira' }, proximos: false });
  igual([sem.recorrencias.length, sem.regras.length, sem.series, sem.textos], [0, 0, 1, 1], 'desmarcada, a tela ainda sabe que existem');
  const { e } = await trocar(['s1'], 'feira');
  igual([e.recorrencias.r.categoriaId, Object.values(e.regras).map((g) => [g.padrao, g.categoriaId, g.etiquetas])], ['feira', [['entrega verde', 'feira', ['x']]]]);
  await ev('troca.desfeita', { id: 't1' });
  const d = await estado.calcular();
  igual([d.recorrencias.r.categoriaId, d.lancamentos.s1.categoriaId, Object.keys(d.regras).length], ['merc', 'merc', 0], 'desfazer devolve os três');
  // A conta prevista marcada muda a série e não lança nada.
  const previsto = { id: 'x', projetado: true, recorrenciaId: 'r', tipo: 'despesa', categoriaId: 'merc' };
  const p = planoDeTroca(d, [previsto], { destinos: { despesa: 'limp' }, proximos: false });
  igual([p.lancamentos, p.recorrencias], [[], [{ id: 'r', categoriaId: 'limp' }]]);
});

caso('troca em lote', 'desfazer não mexe no que mudou depois, e só guarda as últimas vinte', async () => {
  const { ev } = await comSubcategorias();
  await trocar(['l1', 'l4'], 'casa');
  await ev('lancamento.alterado', { id: 'l4', categoriaId: 'rep' });
  await ev('categoria.fundida', { id: 'f', de: 'merc', para: 'farm' });
  await ev('troca.desfeita', { id: 't1' });
  let e = await estado.calcular();
  igual([e.lancamentos.l1.categoriaId, e.lancamentos.l4.categoriaId], ['farm', 'rep'], 'a de antes foi fundida: volta para a que ficou');
  igual(ultimasTrocas(e).map((t) => t.desfeita), [true]);
  igual(limpo(await estado.recalcular()), limpo(e), 'cache == recálculo');
  for (let i = 0; i < 22; i += 1) await trocar(['l2'], i % 2 ? 'feira' : 'limp', { id: `n${i}` });
  e = await estado.calcular();
  igual([e.trocas.length, ultimasTrocas(e)[0].id], [20, 'n21']);
});

caso('troca em lote', 'categoria obrigatória: avisa quanto sai dos gastos; transferência não se marca', async () => {
  const { ev } = await comSubcategorias();
  await ev('categoria.criada', { id: 'ir', nome: 'IR', natureza: 'despesa', obrigatoria: true });
  const e = await estado.calcular();
  const ida = planoDeTroca(e, [e.lancamentos.l1], { destinos: { despesa: 'ir' } });
  igual(efeitoNaRenda(e, ida), { viraObrigatorio: 8000, viraGasto: 0 });
  igual([{ tipo: 'transferencia' }, { tipo: 'pagamento_fatura' }, { tipo: 'despesa', automatico: true }, { tipo: 'estorno' }, { tipo: 'receita' }].map(podeTrocar), [false, false, false, true, true]);
});

async function limpar() {
  db.usarBanco(BANCO_DE_TESTE);
  await db.apagarTudo();
  estado.invalidarMemoria();
}

/** Tira do estado o que muda a cada execução, pra poder comparar. */
function limpo(e) {
  const { aplicados, ...resto } = e;
  void aplicados;
  return resto;
}

// ── execução ──────────────────────────────────────────────────────────────

export async function rodar({ aoAndar } = {}) {
  const bancoReal = db.bancoEmUso();
  const resultados = [];

  for (const c of casos) {
    const inicio = performance.now();
    try {
      await c.fn();
      resultados.push({ ...c, passou: true, ms: performance.now() - inicio });
    } catch (e) {
      resultados.push({
        ...c, passou: false, ms: performance.now() - inicio,
        erro: e instanceof Falha ? e.message : `${e.name}: ${e.message}`,
      });
    }
    if (aoAndar) aoAndar(resultados[resultados.length - 1], resultados.length, casos.length);
  }

  // Deixa o banco de teste fora do caminho e devolve o app ao banco de verdade.
  db.usarBanco(BANCO_DE_TESTE);
  await db.apagarTudo();
  db.usarBanco(bancoReal);
  estado.invalidarMemoria();

  return {
    resultados,
    total: resultados.length,
    passaram: resultados.filter((r) => r.passou).length,
  };
}

export const quantidadeDeCasos = casos.length;
