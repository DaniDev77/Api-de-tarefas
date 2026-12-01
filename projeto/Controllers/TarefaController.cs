using Microsoft.AspNetCore.Mvc;
using projeto.Models;
using projeto.Repositorios.Interfaces;

namespace projeto.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class TarefaController : ControllerBase
    {
        private readonly ITarefaRepositorio _tarefaRepositorio;

        public TarefaController(ITarefaRepositorio tarefaRepositorio)
        {
            _tarefaRepositorio = tarefaRepositorio;
        }

        // GET api/Tarefa                                   -> todas
        // GET api/Tarefa?usuarioId=1&de=2026-10-01&ate=2026-10-31 -> filtradas
        [HttpGet]
        public async Task<ActionResult<List<TarefaModel>>> BuscarTodasTarefas([FromQuery] int? usuarioId, [FromQuery] DateTime? de, [FromQuery] DateTime? ate)
        {
            List<TarefaModel> tarefas = await _tarefaRepositorio.BuscarTodasTarefas(usuarioId, de, ate);
            return Ok(tarefas);
        }

        [HttpGet("{id}")]
        public async Task<ActionResult<TarefaModel>> BuscarPorId(int id)
        {
            TarefaModel? tarefa = await _tarefaRepositorio.BuscarPorId(id);
            if (tarefa == null) return NotFound("Tarefa nao encontrada.");
            return Ok(tarefa);
        }

        [HttpPost]
        public async Task<ActionResult<TarefaModel>> Cadastrar([FromBody] TarefaModel tarefaModel)
        {
            ValidarDatas(tarefaModel);
            if (!ModelState.IsValid) return ValidationProblem(ModelState);
            TarefaModel tarefa = await _tarefaRepositorio.Adicionar(tarefaModel);
            return Ok(tarefa);
        }

        [HttpPut("{id}")]
        public async Task<ActionResult<TarefaModel>> Atualizar([FromBody] TarefaModel tarefaModel, int id)
        {
            ValidarDatas(tarefaModel);
            if (!ModelState.IsValid) return ValidationProblem(ModelState);
            TarefaModel tarefa = await _tarefaRepositorio.Atualizar(tarefaModel, id);
            return Ok(tarefa);
        }

        [HttpDelete("{id}")]
        public async Task<ActionResult<bool>> Apagar(int id)
        {
            bool apagado = await _tarefaRepositorio.Apagar(id);
            return Ok(apagado);
        }

        // As datas que chegam do site. Cada erro vai para o campo certo.
        private void ValidarDatas(TarefaModel t)
        {
            if (t.DataInicio > t.DataLimite)
                ModelState.AddModelError(nameof(t.DataLimite), "O fim vem antes do início.");

            if (t.IniciadaEm != null && t.ConcluidaEm != null && t.IniciadaEm > t.ConcluidaEm)
                ModelState.AddModelError(nameof(t.ConcluidaEm), "A conclusão vem antes do início.");

            // folga de 5 minutos para o relógio do aparelho
            DateTime limite = DateTime.Now.AddMinutes(5);
            if (t.IniciadaEm > limite)
                ModelState.AddModelError(nameof(t.IniciadaEm), "O início não pode estar no futuro.");
            if (t.ConcluidaEm > limite)
                ModelState.AddModelError(nameof(t.ConcluidaEm), "A conclusão não pode estar no futuro.");
        }
    }
}
    

