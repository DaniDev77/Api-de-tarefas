// Avisos dos hábitos sem horário que têm intervalo ("Beber água, a cada 30 min"), com o Pauta aberto.
// - Na janela do dia (Ajustes > Lembretes; padrão das 8h às 22h), um aviso a cada intervalo escolhido no hábito.
// - O intervalo conta do último aviso ou do último "Bebi": beber agora empurra o próximo aviso.
// - Os avisos continuam depois de o item do dia ser marcado: água se bebe o dia todo.
//   Para parar hoje: "Silenciar hoje" (no aviso ou no menu do item) ou "Pular hoje".
// - Com a aba em segundo plano, vai também uma notificação do sistema (pelo service worker, com os botões).
// - O navegador só avisa com o Pauta aberto (numa aba ou instalado). Com ele fechado, seria preciso Web Push.
// O mesmo relógio pede à API a pauta do dia quando o dia vira com o app aberto.
import { ler, gravar } from '../core/storage.js';
import { store, perfilAtual, mudarStatus, garantirPautaDeHoje } from '../state.js';
import { STATUS, estaFeita, foiPulada } from '../domain/enums.js';
import { chaveDia, minutosDeTexto, textoDeMinutos, textoIntervalo, horaTexto } from '../domain/rotina.js';
import { AVISOS_PADRAO } from '../config.js';
import { toast } from './toast.js';
import { emojiDe, chamadaLembrete, ehImagem, ehAgua } from './emojis.js';
import { notificarSistema } from './notificar.js';
import { pulsarFundo } from './fundo.js';

const TIQUE_MS = 20_000; // de quanto em quanto tempo confere (intervalos a partir de 5 min)

/** Avisa as telas que algo dos lembretes mudou (o Hoje redesenha o "próximo às"). */
const avisarMudanca = () => document.dispatchEvent(new CustomEvent('pauta:lembretes'));

// ---------------------------------------------------------------- janela do dia

/** A janela dos avisos em minutos do dia: { das: 480, ate: 1320 }. */
export function janelaAvisos() {
  const j = ler('avisosJanela', AVISOS_PADRAO) ?? AVISOS_PADRAO;
  const das = minutosDeTexto(j.das) ?? minutosDeTexto(AVISOS_PADRAO.das);
  const ate = minutosDeTexto(j.ate) ?? minutosDeTexto(AVISOS_PADRAO.ate);
  return das < ate ? { das, ate } : { das: minutosDeTexto(AVISOS_PADRAO.das), ate: minutosDeTexto(AVISOS_PADRAO.ate) };
}

/** Guarda a janela ("08:00", "22:00"). O início precisa vir antes do fim. */
export function definirJanelaAvisos(das, ate) {
  const a = minutosDeTexto(das);
  const b = minutosDeTexto(ate);
  if (a === null || b === null || a >= b) return false;
  gravar('avisosJanela', { das: textoDeMinutos(a), ate: textoDeMinutos(b) });
  avisarMudanca();
  return true;
}

// ---------------------------------------------------------------- registro do dia (neste navegador)
// { [habitoId]: { dia, ultimo: ms do último aviso ou "Bebi", feitoEm: ms do último "Bebi", vezes, silenciado } }

function registros() {
  return ler('lembretes', {}) ?? {};
}
function registroDe(habitoId, hoje = chaveDia(new Date())) {
  const r = registros()[habitoId];
  return r && r.dia === hoje ? r : { dia: hoje, ultimo: null, feitoEm: null, vezes: 0, silenciado: false };
}
function salvarRegistro(habitoId, r) {
  const todos = registros();
  // registros de outros dias não servem mais
  for (const k of Object.keys(todos)) if (todos[k]?.dia !== r.dia) delete todos[k];
  todos[habitoId] = r;
  gravar('lembretes', todos);
}

export const silenciadoHoje = (habitoId) => registroDe(habitoId).silenciado;

/** Para (ou volta a ligar) os avisos de um hábito só hoje. */
export function silenciarHoje(habitoId, silenciar = true) {
  const r = registroDe(habitoId);
  salvarRegistro(habitoId, { ...r, silenciado: silenciar, ultimo: silenciar ? r.ultimo : Date.now() });
  avisarMudanca();
}

// ---------------------------------------------------------------- quando é o próximo aviso

const doDia = (s, habitoId, hoje) => s.tarefas.find((t) => t.habitoId === habitoId && chaveDia(t.dataLimite) === hoje);

/**
 * Quando sai o próximo aviso do hábito hoje: conta do último aviso, do último "Bebi" ou da hora em que o
 * item foi marcado (o que for mais recente). null = sem aviso, silenciado, pulado ou depois da janela.
 */
export function proximoAviso(h, tarefa, agora = new Date()) {
  if (!h?.lembrarACadaMinutos || !h.ativo || h.horaInicio) return null;
  if (!tarefa || foiPulada(tarefa)) return null;
  const r = registroDe(h.id, chaveDia(agora));
  if (r.silenciado) return null;
  const { das, ate } = janelaAvisos();
  const meiaNoite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  const inicio = meiaNoite + das * 60_000;
  const fim = meiaNoite + ate * 60_000;
  const marcado = estaFeita(tarefa) && tarefa.concluidaEm ? tarefa.concluidaEm.getTime() : 0;
  const desde = Math.max(r.ultimo ?? agora.getTime(), marcado, inicio);
  const proximo = desde + h.lembrarACadaMinutos * 60_000;
  return proximo <= fim ? new Date(proximo) : null;
}

/** O texto do aviso no item de Hoje: "aviso a cada 30 min · próximo às 10:45". */
export function textoAvisoDoItem(h, tarefa, agora = new Date()) {
  if (!h?.lembrarACadaMinutos) return '';
  const base = `aviso a cada ${textoIntervalo(h.lembrarACadaMinutos)}`;
  if (!tarefa || chaveDia(tarefa.dataLimite) !== chaveDia(agora) || foiPulada(tarefa)) return base;
  if (silenciadoHoje(h.id)) return 'avisos silenciados hoje';
  const proximo = proximoAviso(h, tarefa, agora);
  return proximo ? `${base} · próximo às ${horaTexto(proximo)}` : base;
}

// ---------------------------------------------------------------- avisar e registrar

/** "Bebi"/"Fiz": anota agora (o próximo aviso conta daqui) e marca o item do dia, se ainda não estiver. */
export async function registrarLembrete(habitoId) {
  const s = store.get();
  const h = s.habitos.find((x) => x.id === habitoId);
  if (!h) return;
  const hoje = chaveDia(new Date());
  const r = registroDe(habitoId, hoje);
  const agora = Date.now();
  const novo = { ...r, ultimo: agora, feitoEm: agora, vezes: r.vezes + 1 };
  salvarRegistro(habitoId, novo);
  const tarefa = doDia(s, habitoId, hoje);
  // cada copo é uma gota no fundo (na linha do item, se Hoje estiver aberto)
  pulsarFundo(tarefa ? document.querySelector(`[data-marcar="${tarefa.id}"]`) : null);
  if (tarefa && !estaFeita(tarefa)) await mudarStatus(tarefa.id, STATUS.CONCLUIDA, { desfazer: false }).catch(() => {});
  const depois = doDia(store.get(), habitoId, hoje);
  const proximo = proximoAviso(h, depois);
  toast(ehAgua(h.titulo) ? `${novo.vezes}º copo anotado hoje` : `Anotado: ${h.titulo}`, {
    tipo: 'sucesso',
    emoji: emojiDe(h.titulo),
    detalhe: proximo ? `Próximo aviso às ${horaTexto(proximo)}.` : 'Sem mais avisos hoje.',
    duracao: 4200,
  });
  avisarMudanca();
}

function silenciarComAviso(h) {
  silenciarHoje(h.id, true);
  toast(`Avisos de ${h.titulo} silenciados hoje`, {
    detalhe: 'Amanhã eles voltam sozinhos.',
    acao: { rotulo: 'Desfazer', fn: () => silenciarHoje(h.id, false) },
  });
}

/** Mostra o aviso: dentro do app e, com a aba em segundo plano, também no sistema. */
function avisar(h, tarefa, r) {
  const agua = ehAgua(h.titulo);
  const emoji = emojiDe(h.titulo);
  const chamada = chamadaLembrete(agua);
  const marcado = estaFeita(tarefa) && tarefa.concluidaEm ? tarefa.concluidaEm.getTime() : null;
  const desde = Math.max(r.feitoEm ?? 0, marcado ?? 0) || null;
  const detalhe = desde
    ? `${agua ? 'Último copo' : 'Última vez'} há ${textoIntervalo(Math.max(1, Math.round((Date.now() - desde) / 60_000)))}.`
    : `${agua ? 'Nenhum copo' : 'Nada'} anotado hoje ainda.`;
  const rotulo = agua ? 'Bebi' : 'Fiz';
  toast(`${h.titulo}: ${chamada}`, {
    emoji,
    efeito: 'chamar',
    detalhe,
    duracao: 15_000,
    chave: `lembrete-${h.id}`,
    acoes: [
      { rotulo, fn: () => registrarLembrete(h.id).catch(() => {}) },
      { rotulo: 'Silenciar hoje', fn: () => silenciarComAviso(h) },
    ],
  });
  if (document.visibilityState !== 'visible') {
    notificarSistema(ehImagem(emoji) ? h.titulo : `${emoji} ${h.titulo}`, {
      corpo: `${chamada} ${detalhe}`,
      icone: ehImagem(emoji) ? emoji : undefined,
      tag: `pauta-lembrete-${h.id}`,
      dados: { habitoId: h.id },
      acoes: [
        { acao: 'feito', titulo: rotulo },
        { acao: 'silenciar', titulo: 'Silenciar hoje' },
      ],
    });
  }
}

/** "Testar um aviso" em Ajustes: mostra como o aviso chega (no app e no sistema). */
export function testarAviso() {
  const s = store.get();
  const perfil = perfilAtual(s);
  const h = s.habitos.find((x) => x.usuarioId === perfil?.id && x.ativo && !x.horaInicio && x.lembrarACadaMinutos) ?? { id: 0, titulo: 'Beber água', lembrarACadaMinutos: 30 };
  const emoji = emojiDe(h.titulo);
  const chamada = chamadaLembrete(ehAgua(h.titulo));
  toast(`${h.titulo}: ${chamada}`, { emoji, efeito: 'chamar', detalhe: 'Este é um aviso de teste.', duracao: 8000 });
  return notificarSistema(ehImagem(emoji) ? h.titulo : `${emoji} ${h.titulo}`, { corpo: `${chamada} (teste)`, icone: ehImagem(emoji) ? emoji : undefined, tag: 'pauta-teste' });
}

// ---------------------------------------------------------------- o relógio

function verificar() {
  garantirPautaDeHoje();
  const s = store.get();
  const perfil = perfilAtual(s);
  if (s.fase !== 'pronto' || !perfil || !s.suportaHabitos) return;
  const agora = new Date();
  const hoje = chaveDia(agora);
  const { das, ate } = janelaAvisos();
  const minuto = agora.getHours() * 60 + agora.getMinutes();
  if (minuto < das || minuto >= ate) return;
  for (const h of s.habitos) {
    if (h.usuarioId !== perfil.id || !h.ativo || h.horaInicio || !h.lembrarACadaMinutos) continue;
    const tarefa = doDia(s, h.id, hoje);
    if (!tarefa || foiPulada(tarefa)) continue;
    const r = registroDe(h.id, hoje);
    if (r.silenciado) continue;
    // primeira conferência do dia: começa a contar agora (abrir o app não dispara um aviso na hora)
    if (!r.ultimo) {
      salvarRegistro(h.id, { ...r, ultimo: agora.getTime() });
      continue;
    }
    const proximo = proximoAviso(h, tarefa, agora);
    if (proximo && agora >= proximo) {
      salvarRegistro(h.id, { ...r, ultimo: agora.getTime() });
      avisar(h, tarefa, r);
      avisarMudanca();
    }
  }
}

export function iniciarLembretes() {
  // os botões da notificação do sistema ("Bebi", "Silenciar hoje") chegam pelo service worker
  navigator.serviceWorker?.addEventListener('message', (e) => {
    const m = e.data;
    if (m?.tipo !== 'pauta:lembrete' || !m.habitoId) return;
    if (m.acao === 'feito') registrarLembrete(Number(m.habitoId)).catch(() => {});
    if (m.acao === 'silenciar') silenciarHoje(Number(m.habitoId), true);
  });
  verificar();
  const timer = setInterval(verificar, TIQUE_MS);
  // voltou para a aba: confere na hora (o navegador segura os relógios de abas escondidas)
  const aoVoltar = () => document.visibilityState === 'visible' && verificar();
  document.addEventListener('visibilitychange', aoVoltar);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', aoVoltar);
  };
}
