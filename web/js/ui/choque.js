// O aviso de "mesmo horário" dos formulários e da adição rápida: o que já está ali, o que a prioridade
// diz sobre isso e os horários livres para trocar com um clique. Só avisa: salvar assim continua possível.
import { html } from '../core/html.js';
import { diaMes } from '../core/format.js';
import { horaTexto, textoDias, textoIntervalo } from '../domain/rotina.js';
import { prioridadeDe, terminaEm } from '../domain/agenda.js';

/** Um item da pauta no mesmo formato dos choques de um hábito. */
export const comoChoque = (t) => ({ titulo: t.titulo, prioridade: prioridadeDe(t), inicio: t.dataLimite, fim: terminaEm(t), recorrente: false });

/** O que a prioridade recomenda, em uma frase. */
function conselho(minha, outro) {
  if (minha > outro.prioridade) return `Este é mais importante. Se ficar, o Pauta ajuda a mudar ${outro.titulo}.`;
  if (minha < outro.prioridade) return `${outro.titulo} é mais importante.`;
  return '';
}

/**
 * @param {{ choques: object[], prioridade: number, vagas: Array<{ valor: string, rotulo: string }>, duracao: number, semEspaco?: string }} x
 *   cada vaga vira um botão com data-vaga="valor"
 */
export function avisoChoque({ choques, prioridade, vagas, duracao, inicio, semEspaco = 'nesse dia' }) {
  if (!choques.length) return '';
  const [c] = choques;
  const quando = c.recorrente ? ` (${textoDias(c.dias).toLowerCase()})` : c.dias ? ` (${diaMes(c.data)})` : '';
  const inicioDele = horaTexto(c.inicio);
  const faixa = inicioDele === inicio ? `Às ${inicio}` : `Das ${inicioDele} às ${horaTexto(c.fim)}`;
  return html`<div class="choque" data-key="choque">
    <div class="choque__texto">
      <p>${faixa} você já tem <strong>${c.titulo}</strong>${choques.length > 1 ? ` e mais ${choques.length - 1}` : ''}${quando}. ${conselho(prioridade, c)}</p>
      ${vagas.length
        ? html`<div class="choque__vagas" role="group" aria-label="Horários livres">
            <span>${vagas.length === 1 ? 'Horário livre:' : 'Horários livres:'}</span>
            ${vagas.map((v) => html`<button type="button" class="chip chip--p" data-vaga="${v.valor}">${v.rotulo}</button>`)}
          </div>`
        : html`<p>Não há espaço livre de ${textoIntervalo(duracao)} ${semEspaco}.</p>`}
    </div>
  </div>`;
}
