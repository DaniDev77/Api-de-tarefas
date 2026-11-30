// Foco: um cronômetro para um item da pauta (estudar, ler, treinar).
// Enquanto roda, o item fica "Fazendo agora" (EmAndamento) na API. Quando o tempo acaba, o Pauta avisa e
// a pessoa decide: "Concluído" (o item fica feito) ou mais tempo (ela escolhe quantos minutos).
// Feito: realizado = quando o foco começou, concluído = quando ela apertou "Concluído".
// Se começou depois do horário, o item fica "feito com atraso".
// O cronômetro guarda a hora de término, não um contador: fechar a aba ou recarregar não perde o tempo.
import { html, morph } from '../core/html.js';
import { hora } from '../core/format.js';
import { STATUS, estaAberta, estaFeita, tomArea } from '../domain/enums.js';
import * as R from '../domain/rotina.js';
import { store, perfilAtual, iniciarFoco, maisTempoNoFoco, concluirFoco, pausarFoco, retomarFoco, encerrarFoco, restanteFoco, focoAcabou, mudarStatus } from '../state.js';
import { icone } from '../ui/icons.js';
import { tituloTela, ponto } from '../ui/pecas.js';
import { navegar } from '../core/router.js';
import { abrirDetalhesItem } from '../forms/item-form.js';
import { pedirPermissao, permissaoNotificacao } from '../ui/notificar.js';

const PADROES = [15, 25, 45, 60];
const MAIS_TEMPO = [5, 10, 15, 25, 45]; // quando o tempo acaba: quantos minutos a mais

/** 1534000 ms -> "25:34"; acima de uma hora, "1:05:00". */
export function relogio(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, '0'); // taste-skill-ignore: dígitos do relógio
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

let bloqueioTela = null;
async function manterTelaAcesa(ligar) {
  try {
    if (ligar && !bloqueioTela && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      bloqueioTela = await navigator.wakeLock.request('screen');
      bloqueioTela.addEventListener('release', () => (bloqueioTela = null));
    } else if (!ligar && bloqueioTela) {
      await bloqueioTela.release();
      bloqueioTela = null;
    }
  } catch {
    /* o navegador recusou (economia de bateria): o foco funciona igual */
  }
}

/** "Feito às 14:00, com 1 h de atraso." / "Feito às 13:02, no horário." */
function textoRealizado(t) {
  const r = R.realizadaEm(t);
  if (!r) return 'Feito.';
  const atraso = R.minutosDeAtraso(t);
  return `Feito às ${R.horaTexto(r)}${atraso > 0 ? `, com ${R.textoAtraso(atraso)} de atraso` : ', no horário'}.`;
}

export default {
  titulo: 'Foco',
  montar(raiz, { query, estado }) {
    let minutosEscolhidos = null;
    let desenhadoEm = 0;

    // sem item na URL: o foco em andamento, ou o item de hoje que faz mais sentido agora
    const tarefaAlvo = (s) => {
      const id = Number(query?.tarefa) || s.foco?.tarefaId || null;
      if (id) return s.tarefas.find((t) => t.id === id) ?? null;
      const perfil = perfilAtual(s);
      if (!perfil) return null;
      const doDia = R.itensDoDia(R.indiceRotina(s.tarefas, perfil.id, s.habitos), new Date());
      const r = R.resumoDia(doDia);
      return r.andamento ?? r.naHora ?? r.proximo ?? r.atrasados[0] ?? r.lembretes[0] ?? null;
    };

    const desenhar = (s) => {
      const perfil = perfilAtual(s);
      const t = tarefaAlvo(s);
      if (!perfil || !t) {
        // sem item escolhido: os itens em aberto de hoje
        const indice = perfil ? R.indiceRotina(s.tarefas, perfil.id, s.habitos) : null;
        const abertos = indice ? R.itensDoDia(indice, new Date()).filter(estaAberta) : [];
        morph(
          raiz,
          html`<div class="tela tela--foco" data-key="foco-escolha">
            ${tituloTela({ titulo: 'Foco', sub: abertos.length ? 'Escolha um item de hoje para focar.' : 'Nada em aberto hoje. Quando houver, o foco começa pelo próximo item da pauta.' })}
            <ul class="lista-curta foco__escolha">
              ${abertos.map((x) => html`<li data-key="e${x.id}"><a class="lista-curta__linha" href="#/foco?tarefa=${x.id}">${ponto(x.categoriaId)}<span class="lista-curta__nome">${x.titulo}</span><span class="lista-curta__valor">${R.ehLembrete(x) ? 'dia todo' : R.horaTexto(x.dataLimite)}</span></a></li>`)}
            </ul>
          </div>`
        );
        return;
      }
      const f = s.foco?.tarefaId === t.id ? s.foco : null;
      const outroFoco = s.foco && s.foco.tarefaId !== t.id ? s.tarefas.find((x) => x.id === s.foco.tarefaId) : null;
      // a duração vem do título ("Ler 20 min") ou do início e fim do hábito
      const doTitulo = R.duracaoDoTitulo(t.titulo) ?? (t.fim && !R.ehLembrete(t) ? Math.min(240, Math.max(5, Math.round((t.fim - t.dataLimite) / 60000))) : null);
      const opcoes = [...new Set([...(doTitulo ? [doTitulo] : []), ...PADROES])].sort((a, b) => a - b);
      minutosEscolhidos ??= doTitulo ?? 25;
      const restante = f ? restanteFoco(f) : minutosEscolhidos * 60_000;
      const total = f ? f.duracaoMs : minutosEscolhidos * 60_000;
      const fracao = total ? 1 - restante / total : 0;
      // acabou: o tempo terminou e o foco espera a pessoa ("Concluído" ou mais tempo)
      const fase = !f ? 'pronto' : f.pausado ? 'pausado' : focoAcabou(f) ? 'acabou' : 'rodando';
      const passou = fase === 'acabou' ? Math.floor((Date.now() - f.fimEm) / 60_000) : 0;
      const categoria = s.categorias.find((c) => c.id === t.categoriaId);
      const r = 132;
      const c = 2 * Math.PI * r;

      const textoFase = {
        pronto: estaFeita(t) ? textoRealizado(t) : 'Pronto para começar.',
        rodando: `Termina às ${hora(new Date(Date.now() + restante))}.`,
        pausado: 'Pausado.',
        acabou: `Acabou às ${hora(new Date(f?.fimEm ?? Date.now()))}${passou >= 1 ? `, há ${R.textoIntervalo(passou)}` : ''}.`,
      }[fase];
      const comeco = f ? new Date(f.iniciadoEm ?? t.iniciadaEm ?? Date.now()) : null;

      // ao lado: a nota do item e o que vem depois dele hoje
      const indice = R.indiceRotina(s.tarefas, perfil.id, s.habitos);
      const depois = R.itensDoDia(indice, new Date()).filter((x) => estaAberta(x) && x.id !== t.id && x.dataLimite >= t.dataLimite).slice(0, 4);
      const lado = html`<aside class="foco__lado" aria-label="Sobre este item">
        <section class="painel" aria-labelledby="foco-nota">
          <div class="painel__topo"><h2 id="foco-nota" class="painel__titulo">Nota</h2><span class="painel__fim"><button type="button" class="botao-texto" data-detalhes>Editar</button></span></div>
          <p class="foco__texto-nota${t.descricao ? '' : ' cinza'}">${t.descricao || 'Sem nota. Use para lembrar o que fazer neste foco: o capítulo, a lista de exercícios, o treino do dia.'}</p>
        </section>
        <section class="painel" aria-labelledby="foco-depois">
          <div class="painel__topo"><h2 id="foco-depois" class="painel__titulo">Depois deste, hoje</h2><span class="conta">${depois.length}</span></div>
          ${depois.length
            ? html`<ul class="lista-curta">${depois.map((x) => html`<li data-key="d${x.id}"><a class="lista-curta__linha" href="#/foco?tarefa=${x.id}">${ponto(x.categoriaId)}<span class="lista-curta__nome">${x.titulo}</span><span class="lista-curta__valor">${R.ehLembrete(x) ? 'dia todo' : R.horaTexto(x.dataLimite)}</span></a></li>`)}</ul>`
            : html`<p class="painel__vazio">Nada mais em aberto hoje depois deste.</p>`}
        </section>
      </aside>`;

      morph(
        raiz,
        html`<div class="tela tela--foco" data-key="foco">
          <a class="botao-texto foco__voltar" href="#/hoje">${icone('chevron-left', { tamanho: 16 })}Hoje</a>
          <div class="foco__grade">
          <div class="foco tom-${tomArea(t.categoriaId)} foco--${fase}">
            <p class="foco__area"><span class="area-nome">${ponto(t.categoriaId)}${categoria?.nome ?? 'Sem área'}</span> · ${R.ehLembrete(t) ? 'sem horário' : t.fim ? `das ${R.horaTexto(t.dataLimite)} às ${R.horaTexto(t.fim)}` : `na pauta às ${R.horaTexto(t.dataLimite)}`}</p>
            <h1 class="foco__titulo">${t.titulo}</h1>
            ${outroFoco ? html`<p class="aviso">Há outro foco em andamento: ${outroFoco.titulo}. Começar este encerra aquele.</p>` : ''}
            <div class="foco__relogio" role="timer" aria-label="Tempo restante">
              <svg class="foco__anel" viewBox="0 0 280 280" aria-hidden="true">
                <circle class="foco__trilho" cx="140" cy="140" r="${r}"/>
                <circle class="foco__progresso" cx="140" cy="140" r="${r}" transform="rotate(-90 140 140)" style="stroke-dasharray:${(c * Math.min(1, Math.max(0, fracao))).toFixed(1)} ${c.toFixed(1)}${fracao <= 0 ? ';opacity:0' : ''}"/>
              </svg>
              <span class="foco__tempo"${f ? html` data-relogio-foco` : ''}>${relogio(restante)}</span>
              <span class="foco__fase" aria-live="polite">${textoFase}</span>
            </div>

            ${fase === 'pronto'
              ? html`<div class="segmentos foco__duracoes" role="radiogroup" aria-label="Duração do foco">
                  ${opcoes.map((m) => html`<label class="segmento"><input type="radio" name="minutos" value="${m}" ${m === minutosEscolhidos ? 'checked' : ''}><span>${m} min</span></label>`)}
                </div>`
              : ''}

            ${fase === 'acabou'
              ? html`<p class="foco__pergunta">Terminou?</p>`
              : ''}

            <div class="foco__acoes">
              ${fase === 'pronto'
                ? html`<button type="button" class="botao botao--primario foco__principal" data-comecar ${estaFeita(t) ? 'disabled' : ''}>${icone('play', { tamanho: 16 })}Começar</button>`
                : ''}
              ${fase === 'rodando' ? html`<button type="button" class="botao botao--secundario" data-pausar>${icone('pause', { tamanho: 16 })}Pausar</button>` : ''}
              ${fase === 'pausado' ? html`<button type="button" class="botao botao--primario" data-retomar>${icone('play', { tamanho: 16 })}Retomar</button>` : ''}
              ${fase === 'acabou' ? html`<button type="button" class="botao botao--primario foco__principal" data-concluir>${icone('check', { tamanho: 16 })}Concluído</button>` : ''}
              ${fase === 'rodando' || fase === 'pausado' ? html`<button type="button" class="botao botao--fantasma" data-concluir>${icone('check', { tamanho: 16 })}Terminei antes</button>` : ''}
            </div>

            ${fase === 'acabou'
              ? html`<div class="foco__mais" role="group" aria-labelledby="foco-mais-rotulo">
                  <p class="foco__mais-rotulo" id="foco-mais-rotulo">Ainda não terminou? Mais tempo:</p>
                  <div class="foco__mais-opcoes">
                    ${MAIS_TEMPO.map((m) => html`<button type="button" class="chip" data-mais-tempo="${m}">+${m} min</button>`)}
                  </div>
                  <form class="foco__outro" data-outro data-morph-manter novalidate>
                    <label for="foco-outro">Outro tempo</label>
                    <input id="foco-outro" name="minutos" type="number" inputmode="numeric" min="1" max="240" step="1" class="entrada entrada--compacta foco__outro-numero" value="30" aria-describedby="foco-outro-erro">
                    <span class="foco__outro-unidade">min</span>
                    <button type="submit" class="botao botao--secundario botao--p">Continuar</button>
                    <p class="campo__erro" id="foco-outro-erro" hidden></p>
                  </form>
                </div>`
              : ''}

            ${f ? html`<div class="foco__parar"><button type="button" class="botao-texto" data-parar>Parar sem marcar</button></div>` : ''}
            <p class="foco__nota">${fase === 'acabou'
              ? `O Pauta não marca sozinho: ao tocar em Concluído, o item fica feito com a hora em que você começou (${R.horaTexto(comeco)}).${R.minutosDeAtraso({ ...t, status: STATUS.CONCLUIDA, iniciadaEm: comeco }) > 0 ? ' Como começou depois do horário, ele aparece como feito com atraso.' : ''}`
              : 'Quando o tempo acabar, o Pauta avisa e você decide: Concluído ou mais tempo. O item fica feito com a hora em que você começou; se começou depois do horário, aparece como feito com atraso.'}${permissaoNotificacao() === 'default' ? html` <button type="button" class="botao-texto" data-avisar>Avisar quando o tempo acabar</button>` : ''}</p>
          </div>
          ${lado}
          </div>
        </div>`
      );

      manterTelaAcesa(fase === 'rodando');
      desenhadoEm = Date.now();
    };

    // o anel e o texto andam a cada segundo (sem passar pelo estado global); depois que o tempo acaba,
    // só o "há N min" muda, então basta redesenhar de vez em quando
    const tique = setInterval(() => {
      const s = store.get();
      if (!s.foco || s.foco.pausado) return;
      if (focoAcabou(s.foco) && s.foco.avisadoEm && Date.now() - desenhadoEm < 15_000) return;
      desenhar(s);
    }, 1000);

    raiz.addEventListener('change', (e) => {
      if (e.target.name === 'minutos') {
        minutosEscolhidos = Number(e.target.value);
        desenhar(store.get());
      }
    });
    raiz.addEventListener('click', async (e) => {
      // descobre QUAL botão foi clicado antes de qualquer espera: durante o "await" a tela se
      // redesenha e o mesmo botão pode virar outro
      const botao = e.target.closest('[data-comecar], [data-pausar], [data-retomar], [data-mais-tempo], [data-concluir], [data-parar], [data-detalhes], [data-avisar]');
      if (!botao) return;
      const acao = Object.keys(botao.dataset).find((k) => ['comecar', 'pausar', 'retomar', 'maisTempo', 'concluir', 'parar', 'detalhes', 'avisar'].includes(k));
      const s = store.get();
      const t = tarefaAlvo(s);
      if (!t) return;
      switch (acao) {
        case 'comecar':
          if (s.foco && s.foco.tarefaId !== t.id) await encerrarFoco({ concluir: false });
          await iniciarFoco(t.id, minutosEscolhidos ?? 25);
          break;
        case 'pausar':
          pausarFoco();
          break;
        case 'retomar':
          retomarFoco();
          break;
        case 'maisTempo':
          // continua o mesmo foco: o início (a hora "realizada") não muda
          await maisTempoNoFoco(Number(botao.dataset.maisTempo));
          break;
        case 'concluir':
          if (s.foco?.tarefaId === t.id) await concluirFoco();
          else await mudarStatus(t.id, STATUS.CONCLUIDA).catch(() => {});
          navegar('hoje');
          break;
        case 'parar':
          await encerrarFoco({ concluir: false });
          break;
        case 'detalhes':
          abrirDetalhesItem(t);
          break;
        case 'avisar':
          await pedirPermissao();
          desenhar(store.get());
          break;
      }
    });
    // "Outro tempo": de 1 a 240 minutos
    raiz.addEventListener('submit', async (e) => {
      const form = e.target.closest('[data-outro]');
      if (!form) return;
      e.preventDefault();
      const n = Number(form.minutos.value);
      const erro = form.querySelector('.campo__erro');
      if (!Number.isInteger(n) || n < 1 || n > 240) {
        erro.textContent = 'Use de 1 a 240 minutos.';
        erro.hidden = false;
        form.minutos.setAttribute('aria-invalid', 'true');
        form.minutos.focus();
        return;
      }
      erro.hidden = true;
      form.minutos.removeAttribute('aria-invalid');
      await maisTempoNoFoco(n);
    });
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') desenhar(store.get());
    };
    document.addEventListener('visibilitychange', aoVoltar);

    desenhar(estado);
    return {
      atualizar: desenhar,
      destruir() {
        clearInterval(tique);
        document.removeEventListener('visibilitychange', aoVoltar);
        manterTelaAcesa(false);
      },
    };
  },
};
