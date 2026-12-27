// Agenda do dia, em funções puras (sem DOM e sem API): o que ocupa cada horário,
// quais itens se chocam, quem deveria mudar de lugar e quais horários estão livres.
//
// As regras, em uma frase cada:
// - dois itens se chocam quando um começa antes de o outro terminar (encostar não é choque);
// - lembretes (sem horário), feitos e pulados não ocupam a agenda;
// - um item avulso não tem fim na API: aqui ele ocupa a duração do título ("Ler 20 min") ou 30 minutos;
// - no choque, fica quem tem prioridade maior; o outro recebe a sugestão de um horário livre;
// - Alta e Urgente preferem antecipar; Baixa prefere esperar; Média pega o livre mais perto.
import { normalizar, inicioDoDia, somarDias } from '../core/format.js';
import { STATUS, PRIORIDADE, estaAberta } from './enums.js';
import { chaveDia, minutosDoDia, minutosDeTexto, duracaoDoTitulo, ehLembrete, itensDoDia, serieDe, ocorreEm, horarioEm, DIAS_PREVISTOS } from './rotina.js';

export const DURACAO_PADRAO = 30;
/** Sem "Acordar" e "Dormir" na rotina, as sugestões ficam entre 7h e 22h. */
export const JANELA_PADRAO = { de: 7 * 60, ate: 22 * 60 };

const MIN = 60_000;
export const prioridadeDe = (t) => t.prioridade ?? PRIORIDADE.MEDIA;

/** A prioridade de um hábito (série): a da regra ou, no modo antigo, a do item mais recente. */
export const prioridadeDaSerie = (serie) => serie.habito?.prioridade ?? (serie.habito ? null : serie.itens.at(-1)?.prioridade) ?? PRIORIDADE.MEDIA;

/** Quando o item libera a agenda. */
export const terminaEm = (t) => t.fim ?? new Date(t.dataLimite.getTime() + (duracaoDoTitulo(t.titulo) ?? DURACAO_PADRAO) * MIN);
export const duracaoDe = (t) => Math.max(5, Math.round((terminaEm(t) - t.dataLimite) / MIN));
/** Duração de um início e um fim em texto ("23:00", "07:00" -> 480). */
export const duracaoEntre = (horaInicio, horaFim) => (minutosDeTexto(horaFim) - minutosDeTexto(horaInicio) + 1440) % 1440 || DURACAO_PADRAO;

const sobrepoe = (aIni, aFim, bIni, bFim) => aIni < bFim && bIni < aFim;
const comeca = (titulo, palavra) => normalizar(titulo).startsWith(palavra);
/** "Dormir 23:00 às 07:00" e "Acordar 06:30" são o mesmo sono, não um choque. */
const mesmoSono = (a, b) => (comeca(a, 'dormir') && comeca(b, 'acordar')) || (comeca(a, 'acordar') && comeca(b, 'dormir'));

const ocupa = (t) => estaAberta(t) && !ehLembrete(t);

/** O que ocupa a agenda perto de um dia (inclui o que atravessa a meia-noite). */
function ocupados(indice, dia, { ignorarId = null, ignorarSerie = null } = {}) {
  return [-1, 0, 1]
    .flatMap((n) => itensDoDia(indice, somarDias(inicioDoDia(dia), n)))
    .filter((t) => ocupa(t) && t.id !== ignorarId && !(ignorarSerie && serieDe(indice, t)?.chave === ignorarSerie));
}

/** Itens que batem com um intervalo; o mais importante primeiro. */
export function choquesDoIntervalo(indice, { inicio, fim, titulo = '' }, ignorar = {}) {
  return ocupados(indice, inicio, ignorar)
    .filter((t) => sobrepoe(inicio, fim, t.dataLimite, terminaEm(t)) && !mesmoSono(titulo, t.titulo))
    .sort((a, b) => prioridadeDe(b) - prioridadeDe(a) || a.dataLimite - b.dataLimite);
}

// ------------------------------------------------------------------ horários livres

/** De que hora a que hora sugerir: entre o "Acordar" e o "Dormir" do dia, se existirem. */
export function janelaDoDia(indice, dia) {
  const itens = itensDoDia(indice, dia).filter((t) => !ehLembrete(t));
  const acordar = itens.find((t) => comeca(t.titulo, 'acordar'));
  const dormir = itens.find((t) => comeca(t.titulo, 'dormir'));
  const de = acordar ? minutosDoDia(acordar.dataLimite) : JANELA_PADRAO.de;
  const ate = dormir ? minutosDoDia(dormir.dataLimite) : JANELA_PADRAO.ate;
  return ate > de ? { de, ate } : { ...JANELA_PADRAO };
}

/** Quanto um horário se afasta do desejado, conforme a prioridade. */
function custo(minuto, preferido, prioridade) {
  const d = minuto - preferido;
  if (prioridade >= PRIORIDADE.ALTA) return d > 0 ? d * 2 : -d; // importante: antes é melhor que depois
  if (prioridade === PRIORIDADE.BAIXA) return d < 0 ? -d * 2 : d; // menos importante: pode esperar
  return Math.abs(d);
}

/**
 * Os melhores inícios livres, em minutos do dia.
 * @param {Array<[number, number]>} blocos o que está ocupado, em minutos do dia
 */
export function escolherVagas(blocos, { de, ate, duracao, preferido, prioridade = PRIORIDADE.MEDIA, quantos = 3 }) {
  // 1. os espaços entre os blocos
  const espacos = [];
  let cursor = de;
  for (const [ini, fim] of [...blocos].sort((a, b) => a[0] - b[0])) {
    if (ini > cursor) espacos.push([cursor, Math.min(ini, ate)]);
    cursor = Math.max(cursor, fim);
  }
  if (cursor < ate) espacos.push([cursor, ate]);

  // 2. em cada espaço que comporta a duração: o ponto mais perto do desejado e os vizinhos de 30 min
  const candidatos = new Set();
  for (const [ini, fim] of espacos) {
    const ultimo = fim - duracao;
    if (ultimo < ini) continue;
    const perto = Math.min(Math.max(preferido, ini), ultimo);
    for (const m of [perto, perto - 60, perto - 30, perto + 30, perto + 60]) if (m >= ini && m <= ultimo) candidatos.add(m);
  }

  // 3. os de menor custo, sem dois quase iguais
  const escolhidos = [];
  for (const m of [...candidatos].sort((a, b) => custo(a, preferido, prioridade) - custo(b, preferido, prioridade) || (prioridade === PRIORIDADE.BAIXA ? b - a : a - b))) {
    if (escolhidos.every((x) => Math.abs(x - m) >= 30)) escolhidos.push(m);
    if (escolhidos.length === quantos) break;
  }
  return escolhidos;
}

const paraMinutos = (dia, d) => Math.round((d - inicioDoDia(dia)) / MIN);
const arredondar = (m, passo = 15) => Math.ceil(m / passo) * passo;
const noDia = (dia, m) => new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), Math.floor(m / 60), m % 60);

/**
 * Horários livres num dia para algo de `duracao` minutos, do melhor para o pior.
 * Hoje, só o que ainda não passou. Dia que já passou: nenhum.
 * @returns {Date[]}
 */
export function horariosVagos(indice, { dia, duracao = DURACAO_PADRAO, preferido, prioridade, ignorar = {}, agora = new Date(), quantos = 3 }) {
  const chave = chaveDia(dia);
  const chaveHoje = chaveDia(agora);
  if (chave < chaveHoje) return [];
  const janela = janelaDoDia(indice, dia);
  const de = chave === chaveHoje ? Math.max(janela.de, arredondar(minutosDoDia(agora) + 1)) : janela.de;
  const blocos = ocupados(indice, dia, ignorar).map((t) => [paraMinutos(dia, t.dataLimite), paraMinutos(dia, terminaEm(t))]);
  return escolherVagas(blocos, { de, ate: janela.ate, duracao, preferido, prioridade, quantos }).map((m) => noDia(dia, m));
}

// ------------------------------------------------------------------ choques de um dia (tela Hoje)

/**
 * Quem fica no lugar quando dois itens se chocam: o que está em foco agora; depois a prioridade maior;
 * empatou, o compromisso avulso (tem hora marcada) fica e o hábito cede; por fim, quem começa antes.
 */
export function quemFica(a, b) {
  return (
    (b.status === STATUS.EM_ANDAMENTO) - (a.status === STATUS.EM_ANDAMENTO) ||
    prioridadeDe(b) - prioridadeDe(a) ||
    Boolean(a.habitoId) - Boolean(b.habitoId) ||
    a.dataLimite - b.dataLimite ||
    String(a.id).localeCompare(String(b.id), 'pt-BR', { numeric: true })
  );
}

/**
 * Os choques de um dia, um por item que deveria mudar.
 * @returns {Array<{ chave: string, sai: object, fica: object[] }>}
 */
export function choquesDoDia(indice, dia, agora = new Date()) {
  if (chaveDia(dia) < chaveDia(agora)) return [];
  const itens = itensDoDia(indice, dia).filter((t) => ocupa(t) && terminaEm(t) > agora);
  const lugares = [];
  const choques = [];
  for (const t of [...itens].sort(quemFica)) {
    const fica = lugares.filter((x) => {
      const fimJuntos = Math.min(terminaEm(x), terminaEm(t));
      return sobrepoe(t.dataLimite, terminaEm(t), x.dataLimite, terminaEm(x)) && fimJuntos > agora && !mesmoSono(t.titulo, x.titulo);
    });
    if (fica.length) choques.push({ chave: chaveDoChoque(t, fica), sai: t, fica });
    else lugares.push(t);
  }
  return choques.sort((a, b) => a.sai.dataLimite - b.sai.dataLimite);
}

/** Identifica um choque: os itens e os horários (mudou o horário, é outro choque). A ordem não importa. */
const chaveDoChoque = (sai, fica) => `${chaveDia(sai.dataLimite)}:${[sai, ...fica].map((t) => `${t.id}@${minutosDoDia(t.dataLimite)}`).sort().join('+')}`;

/**
 * Para onde mandar um item: os livres do mesmo dia ou, para um avulso num dia cheio, o melhor de amanhã.
 * O item de um hábito não muda de dia: a API criaria o de hoje outra vez.
 */
export function sugestoesPara(indice, t, agora = new Date()) {
  const base = { duracao: duracaoDe(t), preferido: minutosDoDia(t.dataLimite), prioridade: prioridadeDe(t), ignorar: { ignorarId: t.id }, agora };
  const hoje = horariosVagos(indice, { ...base, dia: t.dataLimite });
  if (hoje.length || t.habitoId) return hoje;
  return horariosVagos(indice, { ...base, dia: somarDias(inicioDoDia(t.dataLimite), 1), quantos: 1 });
}

// ------------------------------------------------------------------ choques de um hábito (formulário e Rotina)

/** Os dias em que a regra acontece nas próximas semanas, com início e fim. */
function ocorrencias(regra, agora) {
  if (!regra.horaInicio || !regra.horaFim) return [];
  const saida = [];
  for (let i = 0; i <= DIAS_PREVISTOS; i++) {
    const dia = somarDias(inicioDoDia(agora), i);
    if (!ocorreEm(regra, dia)) continue;
    const { inicio, fim } = horarioEm(regra, dia);
    if (fim > agora) saida.push({ dia, inicio, fim });
  }
  return saida;
}

/**
 * Com o que um hábito bate nas próximas semanas, um resultado por hábito ou item avulso.
 * @param {{ titulo?: string, dias: number[], horaInicio: string|null, horaFim: string|null, dataInicio?: Date, dataFim?: Date|null }} regra
 * @returns {Array<{ titulo: string, prioridade: number, inicio: Date, fim: Date, recorrente: boolean, dias: number[], data: Date }>}
 */
export function choquesDaRegra(indice, regra, { ignorarSerie = null, agora = new Date() } = {}) {
  const porOrigem = new Map();
  for (const o of ocorrencias({ ativo: true, ...regra }, agora)) {
    for (const t of choquesDoIntervalo(indice, { ...o, titulo: regra.titulo }, { ignorarSerie })) {
      const serie = serieDe(indice, t);
      const origem = serie?.recorrente ? serie.chave : `t${t.id}`;
      const c = porOrigem.get(origem) ?? { titulo: t.titulo, prioridade: serie?.recorrente ? prioridadeDaSerie(serie) : prioridadeDe(t), inicio: t.dataLimite, fim: terminaEm(t), recorrente: Boolean(serie?.recorrente), dias: new Set(), data: o.dia };
      c.dias.add(o.dia.getDay());
      porOrigem.set(origem, c);
    }
  }
  return [...porOrigem.values()].map((c) => ({ ...c, dias: [...c.dias].sort() })).sort((a, b) => b.recorrente - a.recorrente || b.prioridade - a.prioridade || a.inicio - b.inicio);
}

/** Inícios livres em TODOS os dias do hábito ("HH:MM" em minutos), do melhor para o pior. */
export function vagasDaRegra(indice, regra, { prioridade, ignorarSerie = null, agora = new Date(), quantos = 3 } = {}) {
  const dias = ocorrencias({ ativo: true, ...regra }, agora);
  if (!dias.length) return [];
  let { de, ate } = { de: 0, ate: 1440 };
  const blocos = [];
  for (const { dia } of dias) {
    const janela = janelaDoDia(indice, dia);
    de = Math.max(de, janela.de);
    ate = Math.min(ate, janela.ate);
    for (const t of ocupados(indice, dia, { ignorarSerie })) blocos.push([paraMinutos(dia, t.dataLimite), paraMinutos(dia, terminaEm(t))]);
  }
  return escolherVagas(blocos, { de, ate, duracao: duracaoEntre(regra.horaInicio, regra.horaFim), preferido: minutosDeTexto(regra.horaInicio), prioridade, quantos });
}
