// Notificação do sistema (a que aparece fora da aba). Vai pelo service worker quando ele existe: é o
// único jeito que funciona no Chrome do Android e no app instalado, e permite botões ("Bebi").
// Sem service worker, usa a Notification da página. Sem permissão, não faz nada: o Pauta continua
// avisando pelas notificações de dentro do app.

/** 'granted' | 'denied' | 'default' | 'indisponivel' */
export const permissaoNotificacao = () => ('Notification' in window ? Notification.permission : 'indisponivel');
export const podeNotificar = () => permissaoNotificacao() === 'granted';

/** Pede permissão (só funciona a partir de um clique da pessoa). */
export async function pedirPermissao() {
  if (!('Notification' in window)) return 'indisponivel';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * @param {string} titulo
 * @param {{ corpo?: string, icone?: string, tag?: string, dados?: object, acoes?: Array<{ acao: string, titulo: string }> }} [opcoes]
 *   tag: uma notificação nova com a mesma tag substitui a anterior (não empilha avisos de água)
 *   acoes: até dois botões; o clique chega à página como mensagem do service worker
 * @returns {Promise<boolean>} se a notificação foi mostrada
 */
export async function notificarSistema(titulo, { corpo = '', icone = 'assets/icone-192.png', tag, dados = {}, acoes = [] } = {}) {
  if (!podeNotificar()) return false;
  const opcoes = { body: corpo, icon: icone, badge: 'assets/icone-192.png', data: dados, ...(tag ? { tag, renotify: true } : {}) };
  try {
    const registro = await navigator.serviceWorker?.getRegistration?.();
    if (registro?.showNotification) {
      await registro.showNotification(titulo, { ...opcoes, actions: acoes.slice(0, 2).map((a) => ({ action: a.acao, title: a.titulo })) });
      return true;
    }
  } catch {
    /* sem service worker: tenta a notificação da página */
  }
  try {
    new Notification(titulo, opcoes);
    return true;
  } catch {
    return false;
  }
}
