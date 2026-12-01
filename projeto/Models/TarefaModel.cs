using projeto.Enums;
using System.Text.Json.Serialization;

namespace projeto.Models
{
    public class TarefaModel
    {
        public int Id { get; set; }
        public string Titulo { get; set; } = string.Empty;
        public string Descricao { get; set; } = string.Empty;
        public DateTime DataCriacao { get; set; } = DateTime.Now;

        // Quando a tarefa começa. Nulo nas tarefas avulsas (só têm o prazo).
        public DateTime? DataInicio { get; set; }

        // Quando a tarefa termina (prazo). Num lembrete é 23:59 do dia.
        public DateTime DataLimite { get; set; }

        public StatusTarefa Status { get; set; } = StatusTarefa.AFazer;
        public const int ToleranciaAtrasoMinutos = 5;   // logo no início da classe
        public DateTime? IniciadaEm { get; set; }       // início do foco
        public DateTime? ConcluidaEm { get; set; }      // toque em "Concluído"

        public PrioriedadeTarefa Prioridade { get; set; } = PrioriedadeTarefa.Media;

        // Chave estrangeira - Usuario
        public int UsuarioId { get; set; }
        public UsuarioModel? Usuario { get; set; }

        // Chave estrangeira - Categoria
        public int CategoriaId { get; set; }
        public CategoriaModel? Categoria { get; set; }

        // Chave estrangeira OPCIONAL - Habito (nula nas tarefas avulsas)
        public int? HabitoId { get; set; }
        [JsonIgnore]
        public HabitoModel? Habito { get; set; }
    
    public int? MinutosDeAtraso
        {
            get
            {
                if (Status != StatusTarefa.Concluida) return null;
                DateTime? realizada = IniciadaEm ?? ConcluidaEm;
                if (realizada == null) return null;
                int minutos = (int)Math.Floor((realizada.Value - DataLimite).TotalMinutes);
                return minutos > ToleranciaAtrasoMinutos ? minutos : 0;
            }
        }
        public bool ConcluidaComAtraso => MinutosDeAtraso > 0;

        public void RegistrarRealizacao(StatusTarefa? statusAnterior, DateTime? iniciadaInformada, DateTime? concluidaInformada, DateTime agora)
        {
            switch (Status)
            {
                case StatusTarefa.EmAndamento:
                    IniciadaEm = iniciadaInformada ?? IniciadaEm ?? agora;
                    ConcluidaEm = null;
                    break;
                case StatusTarefa.Concluida:
                    ConcluidaEm = concluidaInformada ?? (statusAnterior == StatusTarefa.Concluida ? ConcluidaEm : null) ?? agora;
                    IniciadaEm = iniciadaInformada ?? IniciadaEm ?? ConcluidaEm;
                    if (IniciadaEm > ConcluidaEm) IniciadaEm = ConcluidaEm;
                    break;
                default:
                    IniciadaEm = null;
                    ConcluidaEm = null;
                    break;
            }
        }
    }
}
