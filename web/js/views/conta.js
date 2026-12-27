// Entrar e criar conta. Aparece quando a API pede login e este navegador não tem uma sessão.
// As duas abas são o mesmo formulário: trocar de aba não apaga o que a pessoa já escreveu.
import { html, render } from '../core/html.js';
import { ler } from '../core/storage.js';
import { APP } from '../config.js';
import { store, entrar, criarConta, definirFonte } from '../state.js';
import { icone, marca } from '../ui/icons.js';
import { campo, mostrarErros, limparErros, estadoEnviando, emailValido } from '../forms/campos.js';

export const SENHA_MIN = 8; // a mesma regra da API (CriarContaModel)

const TEXTOS = {
  entrar: { titulo: 'Entre na sua conta', enviar: 'Entrar', enviando: 'Entrando…' },
  criar: { titulo: 'Crie a sua conta', enviar: 'Criar conta', enviando: 'Criando a conta…' },
};

// um dia do Pauta, só para mostrar do que se trata (os itens são marcados um a um ao abrir)
const DIA = [
  ['06:30', 'Acordar', 3],
  ['08:00', 'Beber água', 0],
  ['14:00', 'Estudar', 1],
  ['18:30', 'Academia', 2],
  ['22:30', 'Ler 20 min', 4],
];

function formulario(modo, valores, aviso) {
  const criar = modo === 'criar';
  const t = TEXTOS[modo];
  return html`<div class="acesso__cartao">
    <div class="segmentos acesso__abas" role="radiogroup" aria-label="Entrar ou criar conta">
      ${['entrar', 'criar'].map((m) => html`<label class="segmento"><input type="radio" name="modo" value="${m}" ${m === modo ? 'checked' : ''}><span>${TEXTOS[m].enviar}</span></label>`)}
    </div>
    <h2 class="acesso__titulo">${t.titulo}</h2>
    ${aviso ? html`<p class="acesso__aviso" role="status">${aviso}</p>` : ''}
    <form class="form" data-form-conta novalidate>
      ${criar ? campo({ nome: 'nome', rotulo: 'Nome', obrigatorio: true, controle: html`<input id="f-nome" name="nome" class="entrada" maxlength="100" autocomplete="name" value="${valores.nome}">` }) : ''}
      ${campo({
        nome: 'email',
        rotulo: 'E-mail',
        obrigatorio: true,
        controle: html`<input id="f-email" name="email" type="email" class="entrada" maxlength="150" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" value="${valores.email}">`,
        ajuda: criar ? 'Já usava o Pauta? Use o e-mail do seu perfil e a sua rotina continua.' : '',
      })}
      ${campo({
        nome: 'senha',
        rotulo: 'Senha',
        obrigatorio: true,
        controle: html`<div class="entrada-senha">
          <input id="f-senha" name="senha" type="password" class="entrada" maxlength="100" autocomplete="${criar ? 'new-password' : 'current-password'}" value="${valores.senha}">
          <button type="button" class="botao-icone botao-icone--p" data-ver-senha aria-pressed="false" aria-label="Mostrar a senha">${icone('eye', { tamanho: 18 })}</button>
        </div>`,
        ajuda: criar ? `Pelo menos ${SENHA_MIN} caracteres. Uma frase curta é fácil de lembrar.` : '',
      })}
      <button type="submit" class="botao botao--primario acesso__enviar">${t.enviar}</button>
    </form>
  </div>`;
}

/** @returns {{ atualizar: (s: object) => void }} */
export function montarConta(raiz, estado) {
  let modo = ler('jaEntrou', false) ? 'entrar' : 'criar';
  let aviso = estado.avisoConta;
  const valores = { nome: '', email: '', senha: '' };

  render(
    raiz,
    html`<div class="acesso">
      <section class="acesso__lado">
        <p class="marca-link">${marca(30)}<span>${APP.nome}</span></p>
        <h1 class="acesso__h1">${APP.descricao}.</h1>
        <ol class="acesso__dia" aria-hidden="true">
          ${DIA.map(([hora, titulo, tom], i) => html`<li class="tom-${tom}" style="--i:${i}"><span class="acesso__hora">${hora}</span><span class="acesso__item"><span class="ponto"></span>${titulo}</span><span class="acesso__marca">${icone('check', { tamanho: 14 })}</span></li>`)}
        </ol>
      </section>
      <section class="acesso__form" aria-label="Sua conta">
        <div data-cartao></div>
        <p class="acesso__rodape">
          <button type="button" class="botao-texto" data-exemplo>Ver um exemplo sem conta</button>
          <a class="botao-texto" href="#/ajustes">Endereço da API</a>
        </p>
      </section>
    </div>`
  );
  const cartao = raiz.querySelector('[data-cartao]');
  const desenhar = () => render(cartao, formulario(modo, valores, aviso));
  desenhar();
  // no celular o teclado cobriria a tela logo ao abrir: só foca sozinho com mouse
  if (matchMedia('(hover: hover)').matches) cartao.querySelector('form input')?.focus();

  raiz.addEventListener('input', (e) => {
    if (e.target.name in valores) valores[e.target.name] = e.target.value;
  });
  raiz.addEventListener('change', (e) => {
    if (e.target.name !== 'modo') return;
    modo = e.target.value;
    aviso = '';
    desenhar();
    cartao.querySelector(`input[name="modo"][value="${modo}"]`)?.focus();
  });
  raiz.addEventListener('click', (e) => {
    if (e.target.closest('[data-exemplo]')) return definirFonte('demo');
    const ver = e.target.closest('[data-ver-senha]');
    if (!ver) return;
    const senha = cartao.querySelector('[name="senha"]');
    const mostrar = senha.type === 'password';
    senha.type = mostrar ? 'text' : 'password';
    ver.setAttribute('aria-pressed', String(mostrar));
    ver.setAttribute('aria-label', mostrar ? 'Esconder a senha' : 'Mostrar a senha');
    render(ver, icone(mostrar ? 'eye-off' : 'eye', { tamanho: 18 }));
    senha.focus();
  });
  raiz.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const criar = modo === 'criar';
    // o preenchimento automático do navegador nem sempre avisa: lê os campos na hora de enviar
    for (const nome of Object.keys(valores)) if (form[nome]) valores[nome] = form[nome].value;
    const erros = {};
    if (criar && !valores.nome.trim()) erros.nome = 'Escreva o seu nome.';
    if (!valores.email.trim()) erros.email = 'Escreva o seu e-mail.';
    else if (!emailValido(valores.email)) erros.email = 'Esse e-mail parece incompleto.';
    if (!valores.senha) erros.senha = criar ? 'Crie uma senha.' : 'Escreva a sua senha.';
    else if (criar && valores.senha.length < SENHA_MIN) erros.senha = `Faltam ${SENHA_MIN - valores.senha.length} para chegar a ${SENHA_MIN} caracteres.`;
    if (Object.keys(erros).length) return mostrarErros(form, erros);

    limparErros(form);
    estadoEnviando(form, true, TEXTOS[modo].enviando);
    try {
      await (criar ? criarConta(valores) : entrar(valores));
      // deu certo: o estado muda e a pauta entra no lugar desta tela
    } catch (erro) {
      if (!form.isConnected) return;
      estadoEnviando(form, false);
      const campos = erro.campos ?? {};
      mostrarErros(form, campos, Object.keys(campos).length ? '' : erro.message);
      // senha errada: o cursor já volta para ela, com o texto selecionado
      if (!criar && !Object.keys(campos).length) form.senha.select();
    }
  });

  return {
    atualizar(s) {
      if (s.avisoConta === aviso || !s.avisoConta) return;
      aviso = s.avisoConta;
      modo = 'entrar';
      desenhar();
    },
  };
}
