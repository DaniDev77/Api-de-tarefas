// O aviso de "mesmo horário" dos formulários e da adição rápida: com o que bate, o que a prioridade
// diz sobre isso e os horários livres para trocar com um clique. Só avisa: salvar assim continua possível.
import { html } from '../core/html.js';
import { diaMes } from '../core/format.js';
import { PRIORIDADE_INFO } from '../domain/enums.js';
import { horaTexto, textoDias, textoIntervalo, chaveDia } from '../domain/rotina.js';
import { prioridadeDe, terminaEm } from '../domain/agenda.js';
import { icone } from './icons.js';

export const nomePrioridade = (p) => PRIORIDADE_INFO[p]?.rotulo.toLowerCase() ?? 'média';

/** Um item da pauta no mesmo formato dos choques de um hábito. */
export const comoChoque = (t) => ({ titulo: t.titulo, prioridade: prioridadeDe(t), inicio: t.dataLimite, fim: terminaEm(t), recorrente: false });

/** O que a prioridade recomenda. */
function conselho(minha, outro) {
  if (minha > outro.prioridade) return `Este é mais importante: pode ficar. A tela Hoje vai sugerir outro horário para ${outro.titulo}.`;
  if (minha < outro.prioridade) return `${outro.titulo} é mais importante: melhor mudar este.`;
  return 'Os dois têm a mesma prioridade.';
}

/**
 * @param {{ choques: object[], prioridade: number, vagas: Array<{ valor: string, rotulo: string }>, duracao: number, semEspaco?: string }} x
 *   cada vaga vira um botão com data-vaga="valor"
 */
export function avisoChoque({ choques, prioridade, vagas, duracao, inicio, semEspaco = 'nesse dia' }) {
  if (!choques.length) return '';
  const [c] = choques;
  const quando = c.recorrente ? `, ${textoDias(c.dias).toLowerCase()}` : c.dias ? `, em ${diaMes(c.data)}` : '';
  const mesmo = inicio && horaTexto(c.inicio) === inicio;
  return html`<div class="choque" data-key="choque">
    <span class="choque__icone" aria-hidden="true">${icone('triangle-alert', { tamanho: 16 })}</span>
    <div class="choque__texto">
      <p><strong>${mesmo ? 'Mesmo horário de' : 'Bate com'} ${c.titulo}</strong> (${horaTexto(c.inicio)} às ${horaTexto(c.fim)}${quando}, prioridade ${nomePrioridade(c.prioridade)})${choques.length > 1 ? ` e com mais ${choques.length - 1}` : ''}. ${conselho(prioridade, c)}</p>
      ${vagas.length
        ? html`<div class="choque__vagas" role="group" aria-label="Horários livres">
            <span>${vagas.length === 1 ? 'Livre:' : 'Livres:'}</span>
            ${vagas.map((v) => html`<button type="button" class="chip chip--p" data-vaga="${v.valor}">${v.rotulo}</button>`)}
          </div>`
        : html`<p>Não há espaço livre de ${textoIntervalo(duracao)} ${semEspaco}.</p>`}
    </div>
  </div>`;
}

/** "18:30" no mesmo dia do item; "amanhã, 08:00" quando a sugestão é para o dia seguinte. */
export const rotuloVaga = (data, dia) => (chaveDia(data) === chaveDia(dia) ? horaTexto(data) : `dia seguinte, ${horaTexto(data)}`);
