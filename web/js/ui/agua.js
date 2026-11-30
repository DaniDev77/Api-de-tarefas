// Fundo de água (WebGL): a cor flui devagar como água, a luz da superfície (as cáusticas) dança no fundo
// e cada tarefa feita cai como uma gota: anéis que se abrem, entortam o que está embaixo e acendem na cor
// da área. Quanto mais do dia cumprido, mais luz.
//
// Por dentro:
// - um só triângulo cobre a tela; tudo é feito no fragment shader;
// - o movimento é ruído deformado por ruído ("domain warping"); o ruído vem de uma textura 256×256 de
//   gradientes, que se repete — por isso os deslocamentos do tempo podem dar a volta em 256 sem salto;
// - desenha em resolução reduzida (o fundo é macio) e a 30 quadros por segundo quando nada está
//   acontecendo; com gotas ou a mão na água, 60;
// - sem WebGL, sem precisão alta ou se o contexto cair, devolve null e o fundo em CSS continua valendo.

const MAX_GOTAS = 12;
const VIDA_GOTA = 4.5; // segundos até a gota sumir
const VOLTA = 256; // a textura de ruído se repete a cada 256 unidades

const VERTICE = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENTO = `
precision highp float;

uniform vec2 uRes;
uniform float uTempo;
uniform vec4 uD1;          // deslocamentos do fluxo, já com a volta de 256
uniform vec4 uD2;
uniform vec4 uD3;
uniform vec3 uBase;        // a cor da moldura (claro ou escuro)
uniform vec3 uCor1;        // as cores do período do dia
uniform vec3 uCor2;
uniform vec3 uCor3;
uniform float uForca;      // 0 a 1: quanto do dia já foi cumprido (mais luz)
uniform float uFesta;      // 0 a 1: dia completo
uniform float uEscuro;     // 0 claro, 1 escuro
uniform vec2 uCalma;       // a faixa da esquerda (a barra lateral, com texto direto sobre a água): até onde e quanto acalma
uniform vec4 uGota[${MAX_GOTAS}];    // x, y (0 a 1, y para cima), início (s), força (0 = vazia)
uniform vec4 uGotaCor[${MAX_GOTAS}]; // cor da área e quanto acende
uniform sampler2D uRuido;

vec2 gradiente(vec2 i) {
  return texture2D(uRuido, (i + 0.5) / 256.0).xy * 2.0 - 1.0;
}

// ruído de gradiente: suave, de -1 a 1
float ruido(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = dot(gradiente(i), f);
  float b = dot(gradiente(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(gradiente(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(gradiente(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y);

  // as gotas: anéis que se abrem, entortam a água e acendem
  vec2 desvio = vec2(0.0);
  float luz = 0.0;
  vec3 luzCor = vec3(0.0);
  for (int k = 0; k < ${MAX_GOTAS}; k++) {
    vec4 g = uGota[k];
    float idade = uTempo - g.z;
    if (g.w > 0.0 && idade >= 0.0 && idade < ${VIDA_GOTA.toFixed(1)}) {
      vec2 d = p - vec2(g.x * asp, g.y);
      float r = length(d);
      float x = r - idade * 0.42;             // a frente do anel anda
      float queda = exp(-idade * 1.05) * g.w; // e enfraquece
      float trem = exp(-x * x * 45.0);
      float onda = sin(x * 62.0) * trem * queda;
      desvio += d / max(r, 0.001) * onda * 0.022;
      float crista = exp(-x * x * 700.0) * queda;
      float brilho = exp(-r * r * 7.0) * exp(-idade * 2.4) * 0.8; // a luz que acende onde a gota caiu
      float l = (crista + brilho) * uGotaCor[k].a;
      luz += l;
      luzCor += uGotaCor[k].rgb * l;
    }
  }
  vec2 q = p + desvio;

  // a água: o fluxo deforma o desenho, devagar
  vec2 fluxo = vec2(ruido(q * 1.15 + uD1.xy), ruido(q * 1.15 + uD1.zw));
  vec2 w = q + 0.65 * fluxo;
  float n1 = ruido(w * 1.5 + uD2.xy);
  float n2 = ruido(w * 2.6 + uD2.zw);
  vec3 cor = mix(uCor1, uCor2, smoothstep(-0.45, 0.45, n1));
  cor = mix(cor, uCor3, smoothstep(-0.05, 0.6, n2) * 0.75);

  // as cáusticas: a rede de luz que a superfície da água projeta no fundo
  float c1 = 1.0 - abs(ruido(w * 4.4 + uD3.xy));
  float c2 = 1.0 - abs(ruido(w * 6.8 + uD3.zw));
  float causticas = pow(c1, 9.0) + 0.55 * pow(c2, 12.0);

  // atrás da barra lateral a água fica mais calma: o texto pequeno de lá continua legível
  float calma = 1.0 - uCalma.y * (1.0 - smoothstep(uCalma.x - 0.015, uCalma.x + 0.035, uv.x));
  float forca = 0.55 + 0.45 * uForca + 0.35 * uFesta;
  float alfa = mix(0.38, 0.30, uEscuro) * forca * calma;
  vec3 col = mix(uBase, cor, alfa);
  vec3 tomLuz = mix(vec3(1.0), cor, mix(0.35, 0.55, uEscuro));
  col += tomLuz * causticas * (0.05 + 0.09 * uForca + 0.10 * uFesta) * mix(1.0, 0.6, uEscuro) * calma;

  vec3 corDaLuz = luzCor / max(luz, 0.0001);
  col = mix(col, corDaLuz, clamp(luz * 0.45, 0.0, 0.5));
  col += vec3(luz * mix(0.05, 0.03, uEscuro));
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Gerador com semente (mulberry32): a textura de ruído é sempre a mesma. */
function sorteio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function compilar(gl, tipo, fonte) {
  const s = gl.createShader(tipo);
  gl.shaderSource(s, fonte);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('[Pauta] fundo de água: shader não compilou', gl.getShaderInfoLog(s));
    return null;
  }
  return s;
}

const volta = (x) => ((x % VOLTA) + VOLTA) % VOLTA;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ aoPerder?: () => void }} [opcoes] aoPerder: o navegador derrubou o WebGL (volta para o fundo em CSS)
 * @returns {null | { gota, esteira, festa, forca, cores, calma, modo, redimensionar, destruir }}
 */
export function criarAgua(canvas, { aoPerder } = {}) {
  let gl;
  try {
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  if (!gl) return null;
  const alta = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  if (!alta || alta.precision < 16 || gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) < 64) return null;

  const vs = compilar(gl, gl.VERTEX_SHADER, VERTICE);
  const fs = compilar(gl, gl.FRAGMENT_SHADER, FRAGMENTO);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  // um triângulo maior que a tela cobre tudo
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  // a textura de ruído: uma direção aleatória em cada ponto da grade 256×256
  const rnd = sorteio(1875304898);
  const dados = new Uint8Array(VOLTA * VOLTA * 4);
  for (let i = 0; i < VOLTA * VOLTA; i++) {
    const ang = rnd() * Math.PI * 2;
    dados[i * 4] = Math.round((Math.cos(ang) * 0.5 + 0.5) * 255);
    dados[i * 4 + 1] = Math.round((Math.sin(ang) * 0.5 + 0.5) * 255);
    dados[i * 4 + 3] = 255;
  }
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, VOLTA, VOLTA, 0, gl.RGBA, gl.UNSIGNED_BYTE, dados);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

  const u = {};
  for (const nome of ['uRes', 'uTempo', 'uD1', 'uD2', 'uD3', 'uBase', 'uCor1', 'uCor2', 'uCor3', 'uForca', 'uFesta', 'uEscuro', 'uCalma', 'uGota', 'uGotaCor', 'uRuido']) {
    u[nome] = gl.getUniformLocation(prog, nome);
  }
  gl.uniform1i(u.uRuido, 0);

  // ------------------------------------------------------------ estado
  const inicio = performance.now();
  const agoraSeg = () => (performance.now() - inicio) / 1000;
  const gotas = []; // { x, y, t0, forca, cor: [r,g,b], luz }
  let proxima = 0;
  let paleta = { base: [0.94, 0.94, 0.93], c1: [0.2, 0.4, 0.4], c2: [0.2, 0.3, 0.6], c3: [0.2, 0.5, 0.3], escuro: 0 };
  let forcaAlvo = 0;
  let forcaAtual = 0;
  let festaDe = -1e9; // a festa: a luz sobe em 0,6 s, fica e desce no último 1,2 s
  let festaAte = -1e9;
  let modoAtual = 'vivo'; // vivo | parado | desligado
  let pedido = 0;
  let ultimoQuadro = 0;
  let perdido = false;
  let tempoParado = 40; // o quadro do modo parado (um momento bonito, sempre o mesmo)
  let calmaAte = 0; // a borda direita da barra lateral (0 a 1); 0 = sem barra (celular)
  let calmaForca = 0;

  const gotaVet = new Float32Array(MAX_GOTAS * 4);
  const corVet = new Float32Array(MAX_GOTAS * 4);

  function redimensionar() {
    // resolução reduzida: o fundo é macio; telas pequenas ficam perto de 1:1
    const escala = Math.min(1, Math.max(0.5, 700 / Math.max(1, innerWidth)));
    const w = Math.max(1, Math.round(innerWidth * escala));
    const h = Math.max(1, Math.round(innerHeight * escala));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }

  function desenhar(t) {
    if (perdido) return;
    redimensionar();
    forcaAtual += (forcaAlvo - forcaAtual) * 0.06;
    if (Math.abs(forcaAlvo - forcaAtual) < 0.001) forcaAtual = forcaAlvo;
    const subida = Math.max(0, Math.min(1, (t - festaDe) / 0.6));
    const descida = Math.max(0, Math.min(1, (festaAte - t) / 1.2));
    const festa = modoAtual === 'vivo' ? Math.min(subida, descida) : 0;

    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uTempo, t);
    // cada camada anda numa direção e numa velocidade; tudo dá a volta em 256 sem salto
    gl.uniform4f(u.uD1, 0, volta(t * 0.035), 4.1, volta(-t * 0.03));
    gl.uniform4f(u.uD2, volta(t * 0.02), 0, 0, volta(-t * 0.025));
    gl.uniform4f(u.uD3, volta(t * 0.09), volta(t * 0.05), volta(-t * 0.06), volta(t * 0.08));
    gl.uniform3fv(u.uBase, paleta.base);
    gl.uniform3fv(u.uCor1, paleta.c1);
    gl.uniform3fv(u.uCor2, paleta.c2);
    gl.uniform3fv(u.uCor3, paleta.c3);
    gl.uniform1f(u.uForca, forcaAtual);
    gl.uniform1f(u.uFesta, festa);
    gl.uniform1f(u.uEscuro, paleta.escuro);
    gl.uniform2f(u.uCalma, calmaAte, calmaForca);

    gotaVet.fill(0);
    corVet.fill(0);
    if (modoAtual === 'vivo') {
      gotas.forEach((g, i) => {
        if (!g || t - g.t0 > VIDA_GOTA) return;
        gotaVet.set([g.x, g.y, g.t0, g.forca], i * 4);
        corVet.set([...g.cor, g.luz], i * 4);
      });
    }
    gl.uniform4fv(u.uGota, gotaVet);
    gl.uniform4fv(u.uGotaCor, corVet);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const ocupado = (t) => gotas.some((g) => g && t - g.t0 < VIDA_GOTA) || t < festaAte || Math.abs(forcaAlvo - forcaAtual) > 0.002;

  function quadro(ms) {
    pedido = requestAnimationFrame(quadro);
    const t = (ms - inicio) / 1000;
    // parado no fundo: 30 quadros por segundo bastam; com gotas, 60
    if (!ocupado(t) && ms - ultimoQuadro < 1000 / 30 - 2) return;
    ultimoQuadro = ms;
    desenhar(t);
  }

  function ligar() {
    cancelAnimationFrame(pedido);
    pedido = 0;
    if (perdido || modoAtual === 'desligado') return;
    if (modoAtual === 'parado') {
      desenhar(tempoParado);
      return;
    }
    pedido = requestAnimationFrame(quadro);
  }

  // sem preventDefault: o contexto não volta e o fundo fica nas manchas em CSS até recarregar
  canvas.addEventListener('webglcontextlost', () => {
    perdido = true;
    cancelAnimationFrame(pedido);
    aoPerder?.();
  });

  function soltarGota(x, y, { cor = [1, 1, 1], forca = 1, luz = 1 } = {}) {
    if (perdido || modoAtual !== 'vivo') return;
    gotas[proxima] = { x, y, t0: agoraSeg(), forca, cor, luz };
    proxima = (proxima + 1) % MAX_GOTAS;
  }

  ligar();

  return {
    /** Uma gota que acende (tarefa feita). x, y em pixels da tela; cor [r, g, b] de 0 a 1. */
    gota(xPx, yPx, cor) {
      soltarGota(xPx / innerWidth, 1 - yPx / innerHeight, { cor, forca: 1, luz: 1 });
    },
    /** A mão passando na água: ondinhas sem luz. */
    esteira(xPx, yPx) {
      soltarGota(xPx / innerWidth, 1 - yPx / innerHeight, { forca: 0.32, luz: 0 });
    },
    /** Dia completo: mais luz por alguns segundos e três gotas no centro. */
    festa(cor) {
      if (perdido || modoAtual !== 'vivo') return;
      festaDe = agoraSeg();
      festaAte = festaDe + 3.2;
      [0, 280, 560].forEach((atraso, i) => setTimeout(() => soltarGota(0.5 + (i - 1) * 0.06, 0.55, { cor, forca: 1, luz: 1 }), atraso));
    },
    /** Quanto do dia foi cumprido (0 a 1). */
    forca(fracao) {
      forcaAlvo = Math.max(0, Math.min(1, fracao || 0));
      if (modoAtual === 'parado') {
        forcaAtual = forcaAlvo;
        desenhar(tempoParado);
      }
    },
    /** As cores: base (moldura), c1..c3 (período do dia), escuro (0 ou 1). */
    cores(nova) {
      paleta = { ...paleta, ...nova };
      if (modoAtual === 'parado') desenhar(tempoParado);
    },
    /** A faixa calma da esquerda: até onde vai (0 a 1 da largura) e quanto acalma (0 a 1). */
    calma(ate, quanto) {
      if (ate === calmaAte && quanto === calmaForca) return;
      calmaAte = ate;
      calmaForca = quanto;
      if (modoAtual === 'parado') desenhar(tempoParado);
    },
    /** 'vivo' anima; 'parado' desenha um quadro só; 'desligado' para tudo. */
    modo(novo) {
      if (novo === modoAtual) return;
      modoAtual = novo;
      ligar();
    },
    redimensionar() {
      if (modoAtual === 'parado') desenhar(tempoParado);
    },
    /** Para os testes: o estado das gotas e o modo. */
    get estado() {
      return { modo: modoAtual, gotasAtivas: gotas.filter((g) => g && agoraSeg() - g.t0 < VIDA_GOTA).length, forca: forcaAlvo, perdido };
    },
    destruir() {
      cancelAnimationFrame(pedido);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
