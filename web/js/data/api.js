// Fonte de dados real: a API ASP.NET Core (Controllers Usuario, Categoria, Tarefa e Habito).
// Na rotina: Usuario = perfil, Categoria = área, Habito = a regra que se repete,
// Tarefa = um item da pauta de um dia (gerado pelo hábito ou avulso).
// Os "normalizadores" convertem o JSON da API no formato que as telas usam
// e descartam as navegações (usuario/categoria aninhados), que já temos no estado.
import { requisicao } from './http.js';
import { lerData, paraApi } from '../core/format.js';

export const normalizarUsuario = (u) => ({
  id: Number(u.id),
  nome: u.nome ?? '',
  email: u.email ?? '',
  telefone: u.telefone ?? '',
});

export const normalizarCategoria = (c) => ({
  id: Number(c.id),
  nome: c.nome ?? '',
  descricao: c.descricao ?? '',
});

// Dentro do app, dataLimite é "quando o item está na pauta" (o início) e fim é quando termina.
// Na API: DataInicio = início (nulo nos avulsos) e DataLimite = fim (ou o próprio horário, nos avulsos).
// Assim as telas continuam ordenando e agrupando por dataLimite, com ou sem hábitos na API.
export const normalizarTarefa = (t) => {
  const inicio = lerData(t.dataInicio);
  const limite = lerData(t.dataLimite);
  return {
    id: Number(t.id),
    titulo: t.titulo ?? '',
    descricao: t.descricao ?? '',
    dataCriacao: lerData(t.dataCriacao),
    dataLimite: inicio ?? limite,
    fim: inicio ? limite : null,
    status: Number(t.status) || 1,
    prioridade: Number(t.prioridade) || 2,
    usuarioId: Number(t.usuarioId),
    categoriaId: Number(t.categoriaId),
    habitoId: t.habitoId == null ? null : Number(t.habitoId),
    // quando começou (início do foco) e quando foi concluída; vazias numa API antiga
    iniciadaEm: lerData(t.iniciadaEm),
    concluidaEm: lerData(t.concluidaEm),
  };
};

/** "1,3,5" -> [1, 3, 5] */
const lerDias = (texto) =>
  [...new Set(String(texto ?? '').split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
/** "18:30:00" -> "18:30" */
const lerHora = (v) => (v ? String(v).slice(0, 5) : null);
const meiaNoite = (d) => (d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null);

export const normalizarHabito = (h) => ({
  id: Number(h.id),
  titulo: h.titulo ?? '',
  descricao: h.descricao ?? '',
  dias: lerDias(h.diasSemana),
  horaInicio: lerHora(h.horaInicio),
  horaFim: lerHora(h.horaFim),
  lembrarACadaMinutos: h.lembrarACadaMinutos == null ? null : Number(h.lembrarACadaMinutos),
  dataInicio: meiaNoite(lerData(h.dataInicio)),
  dataFim: meiaNoite(lerData(h.dataFim)),
  // null = a API ainda não tem a coluna Prioridade em Habito
  prioridade: h.prioridade == null ? null : Number(h.prioridade) || 2,
  ativo: h.ativo !== false,
  dataCriacao: lerData(h.dataCriacao),
  usuarioId: Number(h.usuarioId),
  categoriaId: Number(h.categoriaId),
});

// Corpo enviado nos POST/PUT: exatamente as propriedades dos Models em C#.
const corpoUsuario = (d, id = 0) => ({ id, nome: d.nome.trim(), email: (d.email ?? '').trim(), telefone: (d.telefone ?? '').trim() });
const corpoCategoria = (d, id = 0) => ({ id, nome: d.nome.trim(), descricao: (d.descricao ?? '').trim() });
const corpoTarefa = (d, id = 0) => ({
  id,
  titulo: d.titulo.trim(),
  descricao: (d.descricao ?? '').trim(),
  dataInicio: d.fim ? paraApi(d.dataLimite) : null,
  dataLimite: paraApi(d.fim ?? d.dataLimite),
  status: Number(d.status),
  prioridade: Number(d.prioridade),
  usuarioId: Number(d.usuarioId),
  categoriaId: Number(d.categoriaId),
  habitoId: d.habitoId ?? null,
  iniciadaEm: d.iniciadaEm ? paraApi(d.iniciadaEm) : null,
  concluidaEm: d.concluidaEm ? paraApi(d.concluidaEm) : null,
});
const corpoHabito = (d, id = 0) => {
  const lembrete = !d.horaInicio;
  return {
    id,
    titulo: d.titulo.trim(),
    descricao: (d.descricao ?? '').trim(),
    diasSemana: [...new Set(d.dias)].sort().join(','),
    horaInicio: lembrete ? null : `${d.horaInicio}:00`,
    horaFim: lembrete ? null : `${d.horaFim}:00`,
    lembrarACadaMinutos: lembrete && d.lembrarACadaMinutos ? Number(d.lembrarACadaMinutos) : null,
    dataInicio: paraApi(meiaNoite(d.dataInicio ?? new Date())),
    dataFim: d.dataFim ? paraApi(meiaNoite(d.dataFim)) : null,
    prioridade: Number(d.prioridade) || 2,
    ativo: d.ativo !== false,
    usuarioId: Number(d.usuarioId),
    categoriaId: Number(d.categoriaId),
  };
};
const chave = (d) => paraApi(meiaNoite(d)).slice(0, 10);

function recurso(r, nome, normalizar, corpo) {
  return {
    listar: async () => (await r(`/${nome}`)).map(normalizar),
    criar: async (dados) => normalizar(await r(`/${nome}`, { metodo: 'POST', corpo: corpo(dados) })),
    atualizar: async (id, dados) => normalizar(await r(`/${nome}/${id}`, { metodo: 'PUT', corpo: corpo(dados, id) })),
    excluir: async (id) => {
      await r(`/${nome}/${id}`, { metodo: 'DELETE' });
      return true;
    },
  };
}

/**
 * @param {string} baseUrl
 * @param {{ token?: () => string|null, aoExpirar?: (token: string) => void }} sessao quem está conectado (state.js cuida disso)
 */
export function criarFonteApi(baseUrl, { token = () => null, aoExpirar = () => {} } = {}) {
  /** Todo pedido leva o token. Se a API recusar um token que tínhamos, a sessão acabou. */
  const r = async (caminho, opcoes) => {
    const atual = token();
    try {
      return await requisicao(baseUrl, caminho, { ...opcoes, token: atual });
    } catch (e) {
      if (e?.status === 401 && atual) aoExpirar(atual);
      throw e;
    }
  };
  /** Entrar e criar conta vão sem token: um 401 aqui é senha errada, não sessão vencida. */
  const conectar = async (caminho, corpo) => {
    const x = await requisicao(baseUrl, caminho, { metodo: 'POST', corpo });
    return { token: x.accessToken, segundos: Number(x.expiresIn) };
  };
  const tarefas = recurso(r, 'Tarefa', normalizarTarefa, corpoTarefa);
  const habitos = recurso(r, 'Habito', normalizarHabito, corpoHabito);
  return {
    tipo: 'api',
    baseUrl,
    /** Testa a conexão com uma chamada leve. "Entre na sua conta" (401) também é a API respondendo. */
    testar: async () => {
      try {
        await requisicao(baseUrl, '/Categoria', { timeout: 6000 });
      } catch (e) {
        if (e?.status !== 401) throw e;
      }
    },
    conta: {
      /** Quem está conectado. null = a API ainda não tem login (o app usa os perfis, como antes). */
      eu: async () => {
        try {
          return normalizarUsuario(await r('/Conta/eu'));
        } catch (e) {
          if (e?.status === 404 || e?.status === 405) return null;
          throw e;
        }
      },
      entrar: ({ email, senha }) => conectar('/Conta/entrar', { email: email.trim(), senha }),
      criar: ({ nome, email, senha }) => conectar('/Conta/criar', { nome: nome.trim(), email: email.trim(), senha }),
      renovar: async () => {
        const x = await r('/Conta/renovar', { metodo: 'POST' });
        return { token: x.accessToken, segundos: Number(x.expiresIn) };
      },
    },
    usuarios: recurso(r, 'Usuario', normalizarUsuario, corpoUsuario),
    categorias: recurso(r, 'Categoria', normalizarCategoria, corpoCategoria),
    tarefas: {
      ...tarefas,
      // ?de= limita o histórico carregado (uma API antiga ignora o filtro e devolve tudo)
      listar: async ({ de } = {}) => (await r(`/Tarefa${de ? `?de=${chave(de)}` : ''}`)).map(normalizarTarefa),
    },
    habitos: {
      ...habitos,
      /** null = a API ainda não tem o HabitoController (o app usa o modo antigo, só com tarefas). */
      listar: async () => {
        try {
          return (await r('/Habito')).map(normalizarHabito);
        } catch (e) {
          if (e?.status === 404 || e?.status === 405) return null;
          throw e;
        }
      },
      /** Cria as tarefas que faltam dos hábitos nesses dias e devolve as tarefas de hábito do período. */
      gerar: async (usuarioId, de, ate = de) =>
        (await r(`/Habito/gerar?usuarioId=${usuarioId}&de=${chave(de)}&ate=${chave(ate)}`, { metodo: 'POST' })).map(normalizarTarefa),
    },
  };
}
