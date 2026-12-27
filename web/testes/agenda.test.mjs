// Testes das regras de agenda: choques de horário, prioridade e horários livres.
// Rodar na raiz do repositório: node web/testes/agenda.test.mjs
import * as R from '../js/domain/rotina.js';
import * as A from '../js/domain/agenda.js';
import { lerFrase } from '../js/domain/frase.js';

let falhas = 0;
const ok = (nome, cond, info = '') => {
  if (!cond) falhas++;
  console.log(`${cond ? 'PASSOU' : 'FALHOU'}  ${nome}${cond ? '' : `  ${typeof info === 'string' ? info : JSON.stringify(info)}`}`);
};

// quarta, 21/10/2026, 10:00
const agora = new Date(2026, 9, 21, 10, 0);
const em = (h, m = 0, d = 21) => new Date(2026, 9, d, h, m);
let id = 0;
const avulso = (titulo, h, m, extra = {}) => ({ id: ++id, titulo, categoriaId: 1, usuarioId: 1, dataLimite: em(h, m), fim: null, status: 1, prioridade: 2, descricao: '', habitoId: null, ...extra });
const habito = (hid, titulo, ini, fim, extra = {}) => ({ id: hid, titulo, descricao: '', dias: [0, 1, 2, 3, 4, 5, 6], horaInicio: ini, horaFim: fim, lembrarACadaMinutos: null, dataInicio: new Date(2026, 9, 1), dataFim: null, ativo: true, usuarioId: 1, categoriaId: 1, prioridade: 2, ...extra });
const doHabito = (h, d = 21, extra = {}) => { const x = R.horarioEm(h, new Date(2026, 9, d)); return { id: ++id, titulo: h.titulo, categoriaId: 1, usuarioId: 1, dataLimite: x.inicio, fim: x.fim, status: 1, prioridade: h.prioridade, descricao: '', habitoId: h.id, ...extra }; };
const indice = (tarefas, habitos = []) => R.indiceRotina(tarefas, 1, habitos, agora);
const horas = (ds) => ds.map((d) => (d instanceof Date ? R.horaTexto(d) : R.textoDeMinutos(d))).join(' ');

// ------------------------------------------------------------ duração
ok('avulso ocupa 30 min ou a duração do título', A.duracaoDe(avulso('Dentista', 14, 0)) === 30 && A.duracaoDe(avulso('Estudar 1 h', 14, 0)) === 60);
ok('duração que atravessa a meia-noite', A.duracaoEntre('23:00', '07:00') === 480);

// ------------------------------------------------------------ choques do dia
const estudar = habito(1, 'Estudar', '20:00', '21:00', { prioridade: 3 });
let a = doHabito(estudar);
let b = avulso('Ligar para a operadora', 20, 0, { prioridade: 1 });
let i = indice([a, b], [estudar]);
let c = A.choquesDoDia(i, agora, agora);
ok('mesmo horário: cede quem tem prioridade menor', c.length === 1 && c[0].sai.id === b.id && c[0].fica[0].id === a.id, c);
b = { ...b, prioridade: 4 };
c = A.choquesDoDia(indice([a, b], [estudar]), agora, agora);
ok('urgente fica e o hábito Alta cede', c[0].sai.id === a.id, c);
b = { ...b, prioridade: 3 };
c = A.choquesDoDia(indice([a, b], [estudar]), agora, agora);
ok('empate: o compromisso avulso fica, o hábito cede', c[0].sai.id === a.id, c);
c = A.choquesDoDia(indice([{ ...a, status: 2 }, { ...b, prioridade: 4 }], [estudar]), agora, agora);
ok('o que está em foco não cede', c[0].fica[0].id === a.id, c);
ok('horários encostados não são choque', A.choquesDoDia(indice([avulso('A', 14, 0), avulso('B', 14, 30)]), agora, agora).length === 0);
ok('choque parcial conta', A.choquesDoDia(indice([avulso('Estudar 1 h', 14, 0), avulso('B', 14, 30)]), agora, agora).length === 1);
ok('feito, pulado e lembrete não chocam', A.choquesDoDia(indice([avulso('A', 14, 0), avulso('B', 14, 0, { status: 3 }), avulso('C', 14, 0, { status: 4 }), doHabito(habito(9, 'Beber água', null, null))]), agora, agora).length === 0);
ok('o que já terminou não vira aviso', A.choquesDoDia(indice([avulso('A', 8, 0), avulso('B', 8, 0)]), agora, agora).length === 0);
ok('dia que passou não vira aviso', A.choquesDoDia(indice([avulso('A', 14, 0, { dataLimite: em(14, 0, 20) }), avulso('B', 14, 0, { dataLimite: em(14, 0, 20) })]), em(0, 0, 20), agora).length === 0);
c = A.choquesDoDia(indice([avulso('A', 14, 0, { prioridade: 3 }), avulso('B', 14, 0), avulso('C', 14, 0, { prioridade: 1 })]), agora, agora);
ok('três no mesmo horário: só o mais importante fica', c.length === 2 && c.every((x) => x.fica[0].titulo === 'A'), c);
const x1 = avulso('A', 14, 0), x2 = avulso('B', 14, 0);
ok('chave do choque muda com o horário, não com a prioridade', A.choquesDoDia(indice([x1, x2]), agora, agora)[0].chave === A.choquesDoDia(indice([x1, { ...x2, prioridade: 4 }]), agora, agora)[0].chave
  && A.choquesDoDia(indice([x1, x2]), agora, agora)[0].chave !== A.choquesDoDia(indice([x1, { ...x2, dataLimite: em(14, 10) }]), agora, agora)[0].chave);

// ------------------------------------------------------------ horários livres
const V = { de: 480, ate: 1200, duracao: 60, preferido: 840 };
const blocos = [[840, 900]];
ok('alta: antecipar é melhor', horas(A.escolherVagas(blocos, { ...V, prioridade: 3 })) === '13:00 12:30 12:00', horas(A.escolherVagas(blocos, { ...V, prioridade: 3 })));
ok('baixa: esperar é melhor', horas(A.escolherVagas(blocos, { ...V, prioridade: 1 })) === '15:00 15:30 16:00', horas(A.escolherVagas(blocos, { ...V, prioridade: 1 })));
ok('média: os mais perto dos dois lados', horas(A.escolherVagas(blocos, { ...V, prioridade: 2 })) === '13:00 15:00 12:30', horas(A.escolherVagas(blocos, { ...V, prioridade: 2 })));
ok('blocos sobrepostos e dia cheio', A.escolherVagas([[480, 900], [600, 1200]], V).length === 0);
ok('espaço curto demais não serve', !A.escolherVagas([[480, 800], [840, 1200]], V).length);
i = indice([avulso('A', 10, 30)]);
const vagas = A.horariosVagos(i, { dia: agora, duracao: 30, preferido: 630, prioridade: 3, agora });
ok('hoje: nada antes de agora', vagas.length === 3 && vagas.every((d) => d > agora), horas(vagas));
ok('nenhuma sugestão bate com outro item', vagas.every((d) => !A.choquesDoIntervalo(i, { inicio: d, fim: new Date(+d + 30 * 6e4) }).length));
ok('dia passado: nenhuma', !A.horariosVagos(i, { dia: em(0, 0, 20), preferido: 600, agora }).length);
const acordar = habito(2, 'Acordar', '06:30', '06:45');
const dormir = habito(3, 'Dormir', '23:00', '07:00');
i = indice([doHabito(acordar, 21), doHabito(dormir, 21)], [acordar, dormir]);
ok('janela entre acordar e dormir', JSON.stringify(A.janelaDoDia(i, em(0, 0, 22))) === '{"de":390,"ate":1380}', A.janelaDoDia(i, em(0, 0, 22)));
ok('acordar dentro do "Dormir" não é choque', A.choquesDaRegra(i, acordar, { ignorarSerie: 'h2', agora }).length === 0);
// dia cheio: avulso vai para amanhã, item de hábito não
const cheio = habito(4, 'Plantão', '07:00', '22:00', { prioridade: 4, dias: [3] });
b = avulso('Comprar pão', 15, 0);
a = doHabito(habito(5, 'Ler', '16:00', '16:30'));
i = indice([doHabito(cheio), b, a], [cheio]);
ok('dia cheio: avulso recebe o dia seguinte', A.sugestoesPara(i, b, agora).length === 1 && A.sugestoesPara(i, b, agora)[0].getDate() === 22, A.sugestoesPara(i, b, agora));
ok('dia cheio: item de hábito fica sem sugestão', A.sugestoesPara(i, a, agora).length === 0);

// ------------------------------------------------------------ regra de um hábito
const academia = habito(6, 'Academia', '18:30', '19:30', { dias: [1, 3, 5], prioridade: 3 });
i = indice([doHabito(academia), avulso('Dentista', 19, 0, { dataLimite: em(19, 0, 24) })], [academia]);
let r = A.choquesDaRegra(i, { titulo: 'Inglês', dias: [1, 2, 3], horaInicio: '19:00', horaFim: '20:00' }, { agora });
ok('hábito novo bate só nos dias em comum', r.length === 1 && r[0].titulo === 'Academia' && r[0].dias.join() === '1,3' && r[0].prioridade === 3, r);
r = A.choquesDaRegra(i, { titulo: 'Inglês', dias: [6], horaInicio: '19:00', horaFim: '20:00' }, { agora });
ok('bate com um avulso de um dia só', r.length === 1 && !r[0].recorrente && r[0].data.getDate() === 24, r);
ok('não bate consigo mesmo', A.choquesDaRegra(i, academia, { ignorarSerie: 'h6', agora }).length === 0);
ok('depois do prazo do hábito não bate', A.choquesDaRegra(indice([], [{ ...academia, dataFim: em(0, 0, 25) }]), { dias: [1], horaInicio: '18:30', horaFim: '19:00', dataInicio: em(0, 0, 26) }, { agora }).length === 0);
const vr = A.vagasDaRegra(i, { titulo: 'Inglês', dias: [1, 2, 3], horaInicio: '19:00', horaFim: '20:00' }, { prioridade: 2, agora });
ok('vagas livres em todos os dias do hábito', vr.length > 0 && vr.every((m) => !A.choquesDaRegra(i, { dias: [1, 2, 3], horaInicio: R.textoDeMinutos(m), horaFim: R.textoDeMinutos(m + 60) }, { agora }).length), horas(vr));

// ------------------------------------------------------------ prioridade
ok('previsto herda a prioridade do hábito', R.itensDoDia(i, em(0, 0, 23)).find((t) => t.previsto)?.prioridade === 3);
const res = R.resumoDia([avulso('A', 8, 0), avulso('B', 9, 0, { prioridade: 4 })], agora);
ok('"ficou para trás" começa pelo mais importante', res.atrasados[0].titulo === 'B');
const f = (t) => lerFrase(t, { agora });
ok('frase: urgente', f('entregar relatório 16h urgente').prioridade === 4 && f('entregar relatório 16h urgente').titulo === 'Entregar relatório');
ok('frase: prioridade alta e !baixa', f('estudar 20h prioridade alta').prioridade === 3 && f('estudar 20h prioridade alta').titulo === 'Estudar' && f('lavar o carro !baixa sáb').prioridade === 1);
ok('frase sem prioridade', f('academia 18h').prioridade === null && f('média móvel 18h').prioridade === null);

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo');
process.exitCode = falhas ? 1 : 0;
