/** O nome sem caixa, sem espaço nas pontas e sem acento: "Aná" e "ana" são a mesma. */
export const chaveDoNome = (nome) =>
  String(nome).normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase('pt-BR');
