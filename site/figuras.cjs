"use strict";
// Desenhos do guia, em milímetros, com as medidas de verdade. Só números, para
// servirem em qualquer idioma.
const svg = (largura, altura, corpo) =>
  `<svg viewBox="0 0 ${largura} ${altura}" aria-hidden="true">${corpo}</svg>`;
// Uma carta de 63 × 88: moldura, arte, linha de tipo e texto.
const carta = (x, y, escala = 1, extra = "") =>
  `<g transform="translate(${x} ${y}) scale(${escala})"><rect class="card" width="63" height="88" rx="3"/><path class="ink" d="M6 9h30"/><rect class="art" x="5" y="14" width="53" height="36"/><path class="ink" d="M6 56h36M6 64h50M6 70h50M6 76h32"/>${extra}</g>`;

// A régua confere a carta em 100% e mostra o que falta na encolhida.
const regua = (x, y) => {
  let marcas = "";
  for (let mm = 0; mm <= 70; mm++)
    marcas += `M${x + mm} ${y}v${mm % 10 ? (mm % 5 ? 2 : 3.2) : 4.8}`;
  const numeros = [0, 1, 2, 3, 4, 5, 6, 7]
    .map((n) => `<text x="${x + n * 10}" y="${y + 9.6}">${n}</text>`)
    .join("");
  return `<rect class="ruler" x="${x - 4}" y="${y}" width="78" height="13" rx="1.5"/><path class="tick" d="${marcas}"/>${numeros}`;
};
const escala = svg(
  190,
  123,
  `<text class="big ok" x="43.5" y="12">100%</text>${carta(12, 19)}${regua(12, 109)}<path class="ok-line" d="M75 19v90"/>` +
    `<text class="big" x="143.5" y="12">93%</text><rect class="ghost" x="112" y="19" width="63" height="88" rx="3"/>${carta(112, 25.2, 0.93)}${regua(112, 109)}<path class="bad-line" d="M170.6 25.2v83.8M175 19v90"/>`,
);

// Sleeve, papel na frente e a carta de verdade atrás, puxados para fora.
const camada = (x, y, corpo) => `<g transform="translate(${x} ${y})">${corpo}</g>`;
const sleeve = svg(
  190,
  138,
  camada(
    14,
    42,
    `<rect class="sleeve" width="66" height="92" rx="2.5"/><path class="lip" d="M0 6h66"/>`,
  ) +
    camada(
      62,
      24,
      `<rect class="card" width="63" height="88" rx="3"/><rect class="art" x="5" y="14" width="53" height="36"/><path class="land" d="M5 50l15-21 9 12 9-16 20 25z"/><path class="ink" d="M6 9h22M6 56h30"/><circle class="land" cx="31.5" cy="71" r="7.5"/>`,
    ) +
    camada(
      112,
      6,
      `<rect class="paper" width="63" height="88"/><path class="ink dark" d="M6 9h30M6 56h36M6 64h50M6 70h50M6 76h32"/><rect class="art print" x="5" y="14" width="53" height="36"/>`,
    ) +
    '<path class="move" d="M168 101c-14 21-52 27-79 24M95 120.500l-6 4.500 7 3.500"/>',
);

// A folha com nove: primeiro os cortes compridos, depois cada tira.
let nove = "";
for (let i = 0; i < 9; i++)
  nove += `<rect class="card flat" x="${10.5 + 63 * (i % 3)}" y="${16.5 + 88 * Math.floor(i / 3)}" width="63" height="88"/>`;
const cortes = (n, desenho) => [0, 1, 2, 3].map(desenho).join("") + n;
const corte = svg(
  470,
  341,
  `<g transform="translate(6 38)"><rect class="paper" width="210" height="297"/>${nove}<path class="cut" d="${cortes("", (i) => `M${10.5 + 63 * i} -6v309`)}"/></g><text class="step" x="111" y="22">1</text>` +
    `<g transform="translate(262 38)">${[0, 1, 2]
      .map(
        (c) =>
          `<g transform="translate(${c * 71} 16.500)">${[0, 1, 2].map((r) => `<rect class="card flat" y="${r * 88}" width="63" height="88"/>`).join("")}${c ? "" : `<path class="cut" d="M-7 0h77M-7 88h77M-7 176h77M-7 264h77"/>`}</g>`,
      )
      .join("")}</g><text class="step" x="364" y="22">2</text>`,
);

module.exports = { escala, sleeve, corte };
