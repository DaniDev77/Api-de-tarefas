// Fundo vivo: água em movimento atrás do app (js/ui/agua.js, em WebGL).
// - O período do dia escolhe as cores (manhã, tarde, noite).
// - progressoDoDia(0..1): mais luz conforme o dia é cumprido.
// - pulsarFundo(elemento): uma gota cai onde o item foi marcado e acende na cor da área.
// - festejarFundo(): dia completo, a água se ilumina e três gotas caem no centro.
// - Com o mouse, a mão passando deixa ondinhas na água.
// Sem WebGL (ou se o navegador derrubar o contexto), fica o fundo em CSS: manchas que derivam e
// uma onda de luz (css/fundo.css). Os dois respeitam "Parado", "Sem fundo" e "reduzir movimento".
import { periodoDe } from '../domain/rotina.js';
import { criarAgua } from './agua.js';

let fundo = null;
let agua = null;

const calmo = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const modo = () => document.documentElement.dataset.fundo || 'vivo';
/** O que a água faz: anima, fica parada num quadro só, ou nem desenha. */
const modoDaAgua = () => (modo() === 'desligado' ? 'desligado' : modo() === 'parado' || calmo() ? 'parado' : 'vivo');

// qualquer cor do CSS (hex, rgb, color-mix…) vira [r, g, b] de 0 a 1, pintando um pixel
let pincel = null;
function rgb(cor) {
  pincel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  pincel.clearRect(0, 0, 1, 1);
  pincel.fillStyle = '#000';
  pincel.fillStyle = cor || '#000';
  pincel.fillRect(0, 0, 1, 1);
  const d = pincel.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
}

/** As cores da água: a moldura e as três cores do período (as mesmas das manchas em CSS). */
function lerCores() {
  const css = getComputedStyle(fundo);
  const base = rgb(getComputedStyle(document.documentElement).getPropertyValue('--moldura').trim());
  const luminancia = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2];
  return {
    base,
    c1: rgb(css.getPropertyValue('--m1').trim()),
    c2: rgb(css.getPropertyValue('--m2').trim()),
    c3: rgb(css.getPropertyValue('--m3').trim()),
    escuro: luminancia < 0.35 ? 1 : 0,
  };
}

// atrás da barra lateral (só no computador) a água fica mais calma: o texto pequeno dela fica sobre a água
const CALMA_LATERAL = 0.5;
function atualizarCalma() {
  if (!agua) return;
  const lateral = document.querySelector('.lateral');
  const r = lateral?.getBoundingClientRect();
  const visivel = r && r.width > 0 && r.height > 0 && getComputedStyle(lateral).display !== 'none';
  agua.calma(visivel ? Math.min(1, r.right / Math.max(1, window.innerWidth)) : 0, visivel ? CALMA_LATERAL : 0);
}

function atualizarPeriodo() {
  if (!fundo) return;
  fundo.dataset.periodo = periodoDe(new Date()).id;
  agua?.cores(lerCores());
}

export function iniciarFundo() {
  if (fundo) return;
  fundo = document.createElement('div');
  fundo.className = 'fundo';
  fundo.setAttribute('aria-hidden', 'true');
  fundo.innerHTML = `<canvas class="fundo__agua"></canvas>
  <div class="fundo__camada">
    <span class="fundo__mancha fundo__mancha--1"></span>
    <span class="fundo__mancha fundo__mancha--2"></span>
    <span class="fundo__mancha fundo__mancha--3"></span>
    <span class="fundo__mancha fundo__mancha--4"></span>
  </div>`;
  document.body.prepend(fundo);
  atualizarPeriodo();

  agua = criarAgua(fundo.querySelector('.fundo__agua'), {
    // o navegador derrubou o WebGL (pouca memória, driver): volta para as manchas em CSS
    aoPerder: () => {
      agua = null;
      fundo.classList.remove('fundo--agua');
    },
  });
  if (agua) {
    fundo.classList.add('fundo--agua');
    agua.cores(lerCores());
    agua.modo(modoDaAgua());
  }

  setInterval(atualizarPeriodo, 5 * 60_000);
  // tema (claro/escuro) e modo do fundo mudam no <html>
  new MutationObserver(() => {
    agua?.cores(lerCores());
    agua?.modo(modoDaAgua());
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema', 'data-fundo'] });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => agua?.cores(lerCores()));
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => agua?.modo(modoDaAgua()));
  window.addEventListener(
    'resize',
    () => {
      agua?.redimensionar();
      atualizarCalma();
    },
    { passive: true }
  );

  // o mouse: na água, deixa ondinhas por onde passa; nas manchas em CSS, um leve deslocamento
  if (window.matchMedia('(pointer: fine)').matches) {
    let rastro = { x: -1e4, y: -1e4, t: 0 };
    let pedido = 0;
    let x = 0;
    let y = 0;
    window.addEventListener(
      'pointermove',
      (e) => {
        if (modo() !== 'vivo' || calmo()) return;
        if (agua) {
          const agora = performance.now();
          if (Math.hypot(e.clientX - rastro.x, e.clientY - rastro.y) > 56 && agora - rastro.t > 200) {
            agua.esteira(e.clientX, e.clientY);
            rastro = { x: e.clientX, y: e.clientY, t: agora };
          }
          return;
        }
        x = (e.clientX / window.innerWidth) * 2 - 1;
        y = (e.clientY / window.innerHeight) * 2 - 1;
        if (pedido) return;
        pedido = requestAnimationFrame(() => {
          pedido = 0;
          fundo.style.setProperty('--px', (-x).toFixed(3));
          fundo.style.setProperty('--py', (-y).toFixed(3));
        });
      },
      { passive: true }
    );
  }
}

/** Quanto do dia já foi cumprido (0 a 1): a água ganha luz junto. */
export function progressoDoDia(fracao) {
  const f = Math.max(0, Math.min(1, fracao || 0));
  fundo?.style.setProperty('--dia', String(f));
  agua?.forca(f);
  atualizarCalma(); // a barra lateral já está na tela (o app desenha antes de chamar aqui)
}

/**
 * Uma gota cai onde o item foi marcado (o botão) e acende na cor da área do item.
 * @param {Element} [origem] sem origem, cai no centro da tela
 */
export function pulsarFundo(origem) {
  if (!fundo || modo() !== 'vivo' || calmo()) return;
  const r = origem?.getBoundingClientRect();
  // o centro do botão (preso à tela, se a linha estiver fora de vista); sem origem, o centro da tela
  const x = r ? Math.min(window.innerWidth - 24, Math.max(24, r.left + r.width / 2)) : window.innerWidth / 2;
  const y = r ? Math.min(window.innerHeight - 24, Math.max(24, r.top + r.height / 2)) : window.innerHeight / 2;
  const cor = origem ? getComputedStyle(origem).getPropertyValue('--t').trim() : '';
  if (agua) {
    agua.gota(x, y, rgb(cor || getComputedStyle(document.documentElement).getPropertyValue('--acento').trim()));
    return;
  }
  // sem WebGL: a onda de luz em CSS
  const onda = document.createElement('span');
  onda.className = 'fundo__onda';
  onda.style.left = `${x}px`;
  onda.style.top = `${y}px`;
  if (cor) onda.style.setProperty('--c', cor);
  fundo.append(onda);
  onda.addEventListener('animationend', () => onda.remove(), { once: true });
  setTimeout(() => onda.remove(), 2200);
}

let fimDaFesta = 0;
/** Dia completo: a água se ilumina e três gotas caem no centro. */
export function festejarFundo() {
  if (!fundo || modo() === 'desligado') return;
  if (agua) {
    if (!calmo()) agua.festa(rgb(getComputedStyle(document.documentElement).getPropertyValue('--acento').trim()));
    return;
  }
  fundo.classList.add('fundo--festa');
  clearTimeout(fimDaFesta);
  fimDaFesta = setTimeout(() => fundo.classList.remove('fundo--festa'), 3200);
  [0, 260, 520].forEach((atraso) => setTimeout(() => pulsarFundo(), atraso));
}

/** Para os testes: a água está desenhando? */
export const estadoDoFundo = () => ({ agua: Boolean(agua), ...(agua?.estado ?? {}) });
