// "Duas coisas às 13:00": a pergunta que o Pauta faz quando dois itens caem no mesmo horário.
// Aparece sozinha na hora em que acontece (ao adicionar, adiar ou editar) e pelo botão "Resolver" de Hoje.
// A pessoa só escolhe qual muda e para quando: a sugestão já vem marcada, pela prioridade.
import { html, morph } from '../core/html.js';
import { ler, gravar } from '../core/storage.js';
import { navegar } from '../core/router.js';
import { inicioDoDia, diaMes } from '../core/format.js';
import { STATUS } from '../domain/enums.js';
import * as R from '../domain/rotina.js';
import * as A from '../domain/agenda.js';
import { store, perfilAtual, moverItem, mudarStatus } from '../state.js';
import { abrirModal } from './modal.js';
import { icone } from './icons.js';
import { ponto, bandeira } from './pecas.js';

/** Avisa as telas que um conflito foi dispensado (não muda nada no banco). */
export const EVENTO_CONFLITO = 'pauta:conflitos';

const lista = (nomes) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0]);
const indiceAtual = () => {
  const s = store.get();
  const perfil = perfilAtual(s);
  return perfil ? R.indiceRotina(s.tarefas, perfil.id, s.habitos) : null;
};

// ---- "Deixar assim": o que a pessoa dispensou não volta a aparecer
const dispensados = () => new Set(ler('choquesAceitos', []));
function dispensar(chave) {
  const hoje = R.chaveDia(new Date());
  // guarda só de hoje em diante (a chave começa pelo dia)
  gravar('choquesAceitos', [...dispensados(), chave].filter((c) => c.slice(0, 10) >= hoje));
  document.dispatchEvent(new CustomEvent(EVENTO_CONFLITO));
}

/** Os conflitos do dia que ainda esperam uma decisão. */
export function conflitosDoDia(indice, dia, agora = new Date()) {
  const fora = dispensados();
  return A.choquesDoDia(indice, dia, agora).filter((c) => !fora.has(c.chave));
}

export const itensDoConflito = (c) => [...c.fica, c.sai];

/** "Duas coisas às 13:00" ou, quando só uma parte coincide, "Duas coisas ao mesmo tempo". */
export function tituloConflito(c) {
  const itens = itensDoConflito(c);
  const quantas = itens.length === 2 ? 'Duas coisas' : `${itens.length} coisas`;
  return itens.every((t) => +t.dataLimite === +itens[0].dataLimite) ? `${quantas} às ${R.horaTexto(itens[0].dataLimite)}` : `${quantas} ao mesmo tempo`;
}
export const nomesDoConflito = (c) => lista(itensDoConflito(c).map((t) => t.titulo));

/** Depois de adicionar, adiar ou editar: se o item caiu em cima de outro, pergunta na hora. */
export function conferirConflito(tarefa) {
  const indice = tarefa && indiceAtual();
  if (!indice || R.ehLembrete(tarefa)) return;
  const c = conflitosDoDia(indice, tarefa.dataLimite).find((x) => itensDoConflito(x).some((t) => t.id === tarefa.id));
  if (c) abrirConflito(c);
}

const podeMudar = (t) => t.status !== STATUS.EM_ANDAMENTO;

export function abrirConflito(c) {
  const itens = itensDoConflito(c);
  const dia = inicioDoDia(c.sai.dataLimite);
  let escolhido = c.sai; // quem vai mudar
  let para = null; // Date escolhida
  let vagas = [];
  let outro = false; // digitou um horário em vez de escolher um dos livres
  const sugerir = () => {
    vagas = escolhido.previsto ? [] : A.sugestoesPara(indiceAtual(), escolhido);
    para = vagas[0] ?? null;
    outro = false;
  };
  sugerir();

  const rotulo = (d) => (R.chaveDia(d) === R.chaveDia(dia) ? R.horaTexto(d) : `${diaMes(d)}, ${R.horaTexto(d)}`);

  /** O que falar sobre um horário digitado à mão. */
  const recadoDoHorario = () => {
    if (!outro) return '';
    if (!para) return 'Escolha a hora.';
    if (para < new Date()) return 'Essa hora já passou.';
    const fim = new Date(para.getTime() + A.duracaoDe(escolhido) * 60_000);
    const [ocupa] = A.choquesDoIntervalo(indiceAtual(), { inicio: para, fim, titulo: escolhido.titulo }, { ignorarId: escolhido.id });
    return ocupa ? `Às ${R.horaTexto(ocupa.dataLimite)} você já tem ${ocupa.titulo}.` : 'Esse horário está livre.';
  };

  const tela = () => {
    const recado = recadoDoHorario();
    const vale = para && para >= new Date();
    // por que essa é a sugestão (só quando a prioridade decide)
    const maisImportante = c.fica.find((t) => A.prioridadeDe(t) > A.prioridadeDe(c.sai));
    return html`<form class="conflito" novalidate>
      <fieldset class="conflito__itens">
        <legend class="conflito__pergunta">Qual delas muda de horário?</legend>
        ${itens.map((t) => {
          const muda = t === escolhido;
          return html`<label class="conflito__item${muda ? ' conflito__item--muda' : ''}" data-key="i${t.id}">
            <input type="radio" name="muda" value="${t.id}" ${muda ? 'checked' : ''} ${podeMudar(t) ? '' : 'disabled'}>
            <span class="conflito__bola" aria-hidden="true"></span>
            <span class="conflito__quem">
              <span class="conflito__nome">${ponto(t.categoriaId)}${t.titulo}</span>
              <span class="conflito__meta">${t.status === STATUS.EM_ANDAMENTO ? 'fazendo agora' : `${R.horaTexto(t.dataLimite)} às ${R.horaTexto(A.terminaEm(t))}`}${bandeira(A.prioridadeDe(t), { sempre: true })}</span>
            </span>
            <span class="conflito__destino">${muda ? (vale ? html`<s>${R.horaTexto(t.dataLimite)}</s> <strong>${rotulo(para)}</strong>` : 'muda') : 'fica'}</span>
          </label>`;
        })}
      </fieldset>
      ${maisImportante && escolhido === c.sai ? html`<p class="conflito__motivo" data-key="motivo">${maisImportante.titulo} é mais importante, por isso sugerimos mudar ${c.sai.titulo}.</p>` : ''}

      ${escolhido.previsto
        ? html`<p class="conflito__motivo" data-key="previsto">Esse dia ainda não chegou. Dá para mudar o horário do hábito, em todos os dias dele.</p>`
        : html`<div class="conflito__quando" data-key="quando">
            <p class="conflito__pergunta">${vagas.length ? 'Para quando? Estes horários estão livres:' : 'Não sobrou espaço livre neste dia. Escolha a hora ou pule só desta vez.'}</p>
            <div class="chips">
              ${vagas.map((d) => html`<button type="button" class="chip" data-vaga="${d.getTime()}" data-key="v${d.getTime()}" aria-pressed="${!outro && +d === +para ? 'true' : 'false'}">${rotulo(d)}</button>`)}
              <label class="conflito__outro${outro ? ' ativo' : ''}" data-key="outro"><span>Outra hora</span><input type="time" name="hora" class="entrada entrada--compacta" value="${outro && para ? R.horaTexto(para) : ''}"></label>
            </div>
            <p class="conflito__recado" aria-live="polite">${recado}</p>
          </div>`}

      <div class="acoes-form conflito__acoes">
        <button type="button" class="botao botao--fantasma" data-deixar>Deixar assim</button>
        ${escolhido.previsto
          ? html`<button type="submit" class="botao botao--primario" data-key="ok">Mudar o hábito</button>`
          : !vagas.length && !outro
            ? html`<button type="submit" class="botao botao--primario" data-key="ok">Pular só desta vez</button>`
            : html`<button type="submit" class="botao botao--primario" data-key="ok" ${vale ? '' : 'disabled'}>${vale ? `Mudar para ${rotulo(para)}` : 'Mudar'}</button>`}
      </div>
      ${escolhido.habitoId && !escolhido.previsto
        ? html`<p class="conflito__habito" data-key="habito">Muda só neste dia. <button type="button" class="botao-texto" data-habito>Mudar o hábito todos os dias</button></p>`
        : ''}
    </form>`;
  };

  return abrirModal({
    titulo: tituloConflito(c),
    largura: 'p',
    conteudo: tela(),
    aoMontar(dialogo, fechar) {
      dialogo.classList.add('modal--conflito');
      const corpo = dialogo.querySelector('.modal__corpo');
      const desenhar = () => morph(corpo, tela());
      const irAoHabito = () => {
        fechar();
        navegar('rotina', { habito: `h${escolhido.habitoId}` });
      };

      corpo.addEventListener('input', (e) => {
        if (e.target.name === 'muda') {
          escolhido = itens.find((t) => String(t.id) === e.target.value) ?? escolhido;
          sugerir();
        } else if (e.target.name === 'hora') {
          const m = R.minutosDeTexto(e.target.value);
          outro = true;
          para = m === null ? null : new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), Math.floor(m / 60), m % 60);
        }
        desenhar();
      });
      corpo.addEventListener('click', (e) => {
        const vaga = e.target.closest('[data-vaga]');
        if (vaga) {
          para = new Date(Number(vaga.dataset.vaga));
          outro = false;
          desenhar();
        }
        if (e.target.closest('[data-deixar]')) {
          dispensar(c.chave);
          fechar();
        }
        if (e.target.closest('[data-habito]')) irAoHabito();
      });
      corpo.addEventListener('submit', (e) => {
        e.preventDefault();
        if (escolhido.previsto) return irAoHabito();
        fechar();
        if (para) moverItem(escolhido.id, para).catch(() => {});
        else mudarStatus(escolhido.id, STATUS.CANCELADA).catch(() => {});
      });
      // Enter aceita a sugestão
      requestAnimationFrame(() => dialogo.querySelector('[type="submit"]')?.focus());
    },
  });
}

/** O aviso no alto da tela Hoje: o que aconteceu, em uma linha, e o botão que resolve. */
export function avisoConflito(conflitos) {
  if (!conflitos.length) return '';
  const [c] = conflitos;
  return html`<section class="aviso-conflito" aria-label="Conflito de horário" data-key="conflito">
    <span class="aviso-conflito__icone" aria-hidden="true">${icone('clock', { tamanho: 20 })}</span>
    <p class="aviso-conflito__texto"><strong>${tituloConflito(c)}</strong><span>${nomesDoConflito(c)}${conflitos.length > 1 ? ` · mais ${conflitos.length - 1} para resolver` : ''}</span></p>
    <button type="button" class="botao botao--primario" data-resolver="${c.chave}">Resolver</button>
  </section>`;
}
