// Adição rápida: escreva como fala ("academia 18h seg qua sex") e o app separa o que é título,
// horário, dias e área. Enquanto digita, a leitura aparece embaixo para conferir antes de salvar.
// Com dias da semana vira um hábito; sem, é um item do dia escolhido.
// Hábito com um horário: começa nele e termina pela duração do título ("Ler 20 min") ou em 30 min.
// Prioridade: "urgente", "prioridade alta" ou pelo seletor. Se o horário já está ocupado, avisa e
// oferece os livres; sem horário na frase, já sugere um livre.
// Hábito sem horário, ou com vários ("água 4x ao dia"): lembrete do dia todo, com aviso no intervalo.
import { html, render } from '../core/html.js';
import { inicioDoDia, dataCompleta, diaMes, diferencaDias, capitalizar, somarDias } from '../core/format.js';
import { ler } from '../core/storage.js';
import { lerFrase } from '../domain/frase.js';
import { textoDias, textoFaixa, minutosDeTexto, textoDeMinutos, horaTexto, chaveDia, fimSugerido, intervaloEntre, indiceRotina, duracaoDoTitulo } from '../domain/rotina.js';
import * as A from '../domain/agenda.js';
import { tomArea, ORDEM_PRIORIDADE, PRIORIDADE_INFO } from '../domain/enums.js';
import { store, perfilAtual, habitoTemPrioridade, criarItem, criarHabito, garantirArea } from '../state.js';
import { icone } from '../ui/icons.js';
import { avisoChoque, comoChoque } from '../ui/choque.js';
import { conferirConflito } from '../ui/conflito.js';

const EXEMPLOS = ['beber água a cada 40 min', 'acordar 6h30 dias úteis', 'academia 18h seg qua sex', 'dentista amanhã 14h'];

/** Horário quando a frase não diz: a próxima hora cheia (hoje) ou 9h (outro dia). */
function horarioPadrao(dia, agora = new Date()) {
  if (chaveDia(dia) !== chaveDia(agora)) return '09:00';
  const m = Math.min(23 * 60 + 30, (agora.getHours() + 1) * 60);
  return textoDeMinutos(m);
}

const quandoTexto = (d, agora = new Date()) => {
  const dias = diferencaDias(d, agora);
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  if (dias === -1) return 'ontem';
  return dataCompleta(d);
};

export function adicaoRapida({ dia }) {
  let areaEscolhida = null; // a pessoa trocou a área na leitura
  let prioridadeEscolhida = null; // idem, a prioridade
  let horarioEscolhido = null; // clicou num horário livre
  let form = null;
  let enviando = false;

  /** Interpreta o texto atual e completa o que faltou. */
  function interpretar(texto) {
    const s = store.get();
    const agora = new Date();
    const p = lerFrase(texto, { categorias: s.categorias, agora });
    const diaBase = p.data ?? dia();
    const prioridade = prioridadeEscolhida ?? p.prioridade ?? 2;
    const perfil = perfilAtual(s);
    const indice = perfil ? indiceRotina(s.tarefas, perfil.id, s.habitos) : null;
    if (horarioEscolhido) p.horarios = [horarioEscolhido];
    const horarios = p.horarios.length ? p.horarios : [horarioLivre(indice, p.titulo, diaBase, prioridade, agora)];
    const ultima = ler('ultimaArea');
    const categoriaId = areaEscolhida ?? p.categoriaId ?? (s.categorias.some((c) => c.id === ultima) ? ultima : s.categorias[0]?.id ?? null);
    let habito = null;
    if (p.dias) {
      const dataInicio = inicioDoDia(diaBase) < inicioDoDia(agora) ? inicioDoDia(agora) : inicioDoDia(diaBase);
      // "a cada 40 min" vira sem horário, com aviso nesse intervalo
      const umHorario = p.horarios.length === 1 && !p.intervalo;
      habito = {
        dias: p.dias,
        horaInicio: umHorario ? p.horarios[0] : null,
        horaFim: umHorario ? fimSugerido(p.horarios[0], p.titulo) : null,
        lembrarACadaMinutos: p.intervalo ?? (p.horarios.length > 1 ? intervaloEntre(p.horarios) : null),
        dataInicio,
        dataFim: p.semanas ? somarDias(dataInicio, p.semanas * 7 - 1) : null,
      };
    }
    const lido = { ...p, prioridade, diaBase, horarios, horarioSugerido: !p.horarios.length, categoriaId, habito };
    return { ...lido, ...conferirHorario(indice, lido, agora) };
  }

  /** Sem horário na frase: a próxima hora cheia (ou 9h); se ela estiver ocupada, o livre mais perto. */
  function horarioLivre(indice, titulo, dia, prioridade, agora) {
    const padrao = horarioPadrao(dia, agora);
    if (!indice) return padrao;
    const x = intervaloDoItem(titulo, dia, padrao);
    if (!A.choquesDoIntervalo(indice, x).length) return padrao;
    const [vaga] = A.horariosVagos(indice, { dia, duracao: x.duracao, preferido: minutosDeTexto(padrao), prioridade, agora, quantos: 1 });
    return vaga ? horaTexto(vaga) : padrao;
  }

  function intervaloDoItem(titulo, dia, hhmm) {
    const m = minutosDeTexto(hhmm);
    const duracao = duracaoDoTitulo(titulo) ?? A.DURACAO_PADRAO;
    const inicio = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), Math.floor(m / 60), m % 60);
    return { titulo, inicio, fim: new Date(inicio.getTime() + duracao * 60_000), duracao };
  }

  /** O que já ocupa o horário lido e os horários livres para trocar. */
  function conferirHorario(indice, p, agora) {
    const nada = { choques: [], vagas: [], duracao: 0 };
    if (!indice || !p.titulo) return nada;
    if (p.habito) {
      if (!p.habito.horaInicio) return nada;
      const regra = { ...p.habito, titulo: p.titulo };
      const choques = A.choquesDaRegra(indice, regra, { agora });
      return choques.length ? { choques, duracao: A.duracaoEntre(regra.horaInicio, regra.horaFim), vagas: A.vagasDaRegra(indice, regra, { prioridade: p.prioridade, agora }).map(textoDeMinutos) } : nada;
    }
    if (p.horarios.length !== 1) return nada;
    const x = intervaloDoItem(p.titulo, p.diaBase, p.horarios[0]);
    const choques = x.fim > agora ? A.choquesDoIntervalo(indice, x).map(comoChoque) : [];
    return choques.length
      ? { choques, duracao: x.duracao, vagas: A.horariosVagos(indice, { dia: p.diaBase, duracao: x.duracao, preferido: minutosDeTexto(p.horarios[0]), prioridade: p.prioridade, agora }).map(horaTexto) }
      : nada;
  }

  function leitura(texto) {
    if (!texto.trim()) {
      return html`<p class="adicao__exemplos">Escreva como fala, por exemplo:
        ${EXEMPLOS.map((ex, i) => html`${i ? ', ' : ' '}<button type="button" class="botao-texto" data-exemplo="${ex}">${ex}</button>`)}</p>`;
    }
    const s = store.get();
    const p = interpretar(texto);
    const pedacos = [];
    if (p.habito) {
      const h = p.habito;
      pedacos.push(html`<span class="leitura__peca">${icone('repeat-2', { tamanho: 14 })}${textoDias(h.dias)}</span>`);
      pedacos.push(html`<span class="leitura__peca">${icone(h.horaInicio ? 'clock' : 'bell', { tamanho: 14 })}${textoFaixa(h)}</span>`);
      const desde = chaveDia(h.dataInicio) === chaveDia(new Date()) ? '' : `de ${diaMes(h.dataInicio)} `;
      pedacos.push(html`<span class="leitura__peca">${icone('calendar', { tamanho: 14 })}${h.dataFim ? `${desde}até ${diaMes(h.dataFim)}` : `${desde}sem prazo`}</span>`);
    } else {
      pedacos.push(html`<span class="leitura__peca">${icone('calendar', { tamanho: 14 })}${quandoTexto(p.diaBase)}</span>`);
      pedacos.push(html`<span class="leitura__peca">${icone('clock', { tamanho: 14 })}${p.horarios.join(', ')}${p.horarioSugerido ? ' (sugerido)' : ''}</span>`);
    }
    const area = s.categorias.find((c) => c.id === p.categoriaId);
    const comPrioridade = !p.habito || habitoTemPrioridade(s);
    return html`<div class="leitura">
      <span class="leitura__titulo">${p.titulo || 'Sem título'}</span>
      ${pedacos}
      <label class="leitura__peca leitura__area tom-${tomArea(area?.id)}">
        <span class="ponto" aria-hidden="true"></span>
        <span class="sr-only">Área</span>
        <select data-area-adicao aria-label="Área">
          ${s.categorias.length
            ? s.categorias.map((c) => html`<option value="${c.id}" ${c.id === p.categoriaId ? 'selected' : ''}>${c.nome}</option>`)
            : html`<option value="">Geral (nova área)</option>`}
        </select>
      </label>
      ${comPrioridade
        ? html`<label class="leitura__peca leitura__area leitura__prioridade leitura__prioridade--${p.prioridade}">
            ${icone('flag', { tamanho: 14 })}
            <select data-prioridade-adicao aria-label="Prioridade">
              ${ORDEM_PRIORIDADE.map((n) => html`<option value="${n}" ${n === p.prioridade ? 'selected' : ''}>${PRIORIDADE_INFO[n].rotulo}</option>`)}
            </select>
          </label>`
        : ''}
    </div>
    ${avisoChoque({
      choques: p.choques,
      prioridade: p.prioridade,
      duracao: p.duracao,
      inicio: p.habito?.horaInicio ?? p.horarios[0],
      vagas: p.vagas.map((h) => ({ valor: h, rotulo: h })),
      semEspaco: p.habito ? 'em todos esses dias' : 'nesse dia',
    })}`;
  }

  function esquecerEscolhas() {
    areaEscolhida = null;
    prioridadeEscolhida = null;
    horarioEscolhido = null;
  }

  function atualizarLeitura() {
    if (!form) return;
    const texto = form.texto.value;
    render(form.querySelector('[data-leitura]'), leitura(texto));
    form.querySelector('[type="submit"]').disabled = !texto.trim() || enviando;
  }

  async function enviar() {
    const texto = form.texto.value;
    const p = interpretar(texto);
    if (!p.titulo) {
      form.texto.focus();
      form.classList.remove('treme');
      void form.offsetWidth;
      form.classList.add('treme');
      return;
    }
    enviando = true;
    atualizarLeitura();
    let novo = null; // o item que entrou na pauta
    try {
      let categoriaId = p.categoriaId;
      if (!categoriaId) categoriaId = (await garantirArea('Geral', 'Itens sem uma área específica.')).id;
      if (p.habito) {
        const habito = await criarHabito({ titulo: p.titulo, categoriaId, prioridade: p.prioridade, ...p.habito });
        if (habito) novo = store.get().tarefas.find((t) => t.habitoId === habito.id) ?? null;
      } else {
        for (const h of p.horarios) {
          const m = minutosDeTexto(h);
          const d = p.diaBase;
          const quando = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60);
          novo = await criarItem(
            { titulo: p.titulo, categoriaId, prioridade: p.prioridade, dataLimite: quando },
            { mensagem: `${p.titulo} na pauta de ${quandoTexto(quando)}, ${h}` }
          );
        }
      }
      form.texto.value = '';
      esquecerEscolhas();
    } catch {
      /* o erro já apareceu numa notificação; o texto fica para tentar de novo */
    } finally {
      enviando = false;
      atualizarLeitura();
      form.texto.focus();
    }
    // caiu em cima de outra coisa: pergunta na hora qual das duas muda
    conferirConflito(novo);
  }

  return {
    html: () => html`<form class="adicao" data-adicao data-key="adicao" data-morph-manter novalidate autocomplete="off">
      <div class="adicao__campo">
        <span class="adicao__icone" aria-hidden="true">${icone('plus', { tamanho: 18 })}</span>
        <label class="sr-only" for="adicao-texto">Adicionar à pauta</label>
        <input id="adicao-texto" class="adicao__entrada" name="texto" maxlength="160" placeholder="Adicionar à pauta" enterkeyhint="done" spellcheck="false" />
        <button type="submit" class="botao botao--primario botao--p" disabled>Adicionar</button>
      </div>
      <div class="adicao__leitura" data-leitura aria-live="polite"></div>
    </form>`,

    /** Liga os eventos uma vez por formulário (o formulário sobrevive aos redesenhos). */
    ligar(el) {
      if (!el || el === form) {
        // mesmo formulário: só atualiza a leitura (áreas ou dia podem ter mudado)
        if (el && !enviando && document.activeElement !== el.querySelector('select')) atualizarLeitura();
        return;
      }
      form = el;
      atualizarLeitura();
      form.addEventListener('input', (e) => {
        if (e.target.name === 'texto') {
          esquecerEscolhas();
          atualizarLeitura();
        }
      });
      form.addEventListener('change', (e) => {
        if (e.target.matches('[data-prioridade-adicao]')) {
          prioridadeEscolhida = Number(e.target.value) || null;
          atualizarLeitura();
        }
        if (e.target.matches('[data-area-adicao]')) {
          areaEscolhida = Number(e.target.value) || null;
          atualizarLeitura();
        }
      });
      form.addEventListener('click', (e) => {
        const vaga = e.target.closest('[data-vaga]');
        if (vaga) {
          horarioEscolhido = vaga.dataset.vaga;
          atualizarLeitura();
          form.texto.focus();
        }
        const ex = e.target.closest('[data-exemplo]');
        if (!ex) return;
        form.texto.value = capitalizar(ex.dataset.exemplo);
        atualizarLeitura();
        form.texto.focus();
      });
      form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          form.texto.value = '';
          atualizarLeitura();
          form.texto.blur();
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!enviando) enviar();
      });
    },
    destruir() {
      form = null;
    },
  };
}

