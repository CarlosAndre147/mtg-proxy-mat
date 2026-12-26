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
  return `<rect class="steel" x="${x - 4}" y="${y}" width="78" height="13" rx="1.5"/><path class="tick" d="${marcas}"/>${numeros}`;
};
const escala = svg(
  190,
  123,
  `<text class="big ok" x="43.5" y="12">100%</text>${carta(12, 19)}${regua(12, 109)}<path class="ok-line" d="M75 19v90"/>` +
    `<text class="big" x="143.5" y="12">93%</text><rect class="ghost" x="112" y="19" width="63" height="88" rx="3"/>${carta(112, 25.2, 0.93)}${regua(112, 109)}<path class="bad-line" d="M170.6 25.2v83.8M175 19v90"/>`,
);

// Os três jeitos de montar, com as peças puxadas para fora do sleeve.
const camada = (x, y, corpo) => `<g transform="translate(${x} ${y})">${corpo}</g>`;
const bolsa = camada(
  14,
  42,
  '<rect class="sleeve" width="66" height="92" rx="2.5"/><path class="lip" d="M0 6h66"/>',
);
const terreno =
  '<rect class="card" width="63" height="88" rx="3"/><rect class="art" x="5" y="14" width="53" height="36"/><path class="land" d="M5 50l15-21 9 12 9-16 20 25z"/><path class="ink" d="M6 9h22M6 56h30"/><circle class="land" cx="31.5" cy="71" r="7.5"/>';
const impressa =
  '<path class="ink dark" d="M6 9h30M6 56h36M6 64h50M6 70h50M6 76h32"/><rect class="art print" x="5" y="14" width="53" height="36"/>';
const frente = svg(
  190,
  138,
  bolsa +
    camada(62, 24, terreno) +
    camada(112, 6, `<rect class="paper" width="63" height="88"/>${impressa}`) +
    '<path class="move" d="M168 101c-14 21-52 27-79 24M95 120.500l-6 4.500 7 3.500"/>',
);
// O papel grosso mostra a espessura na borda.
const grosso = svg(
  190,
  138,
  bolsa +
    camada(
      92,
      14,
      `<path class="edge" d="M0 88l2.600 2.600h63V2.600L63 0v88z"/><rect class="paper" width="63" height="88"/>${impressa}`,
    ) +
    '<path class="move" d="M148 111c-14 16-36 18-59 14M95 120.500l-6 4.500 7 3.500"/>',
);
// O adesivo sai um pouco maior que a carta, com a ponta ainda por colar.
const adesivo = svg(
  190,
  138,
  bolsa +
    camada(
      92,
      16,
      `${terreno}<path class="paper" d="M-1.500 -1.500h48l18 18v73h-66z"/><rect class="art print" x="5" y="17" width="53" height="33"/><path class="ink dark" d="M6 9h30M6 56h36M6 64h50M6 70h50M6 76h32"/><path class="edge" d="M46.500 -1.500c1 7 0 12-4 16.500 6-2.500 14-1.500 22 1.500z"/>`,
    ) +
    '<path class="move" d="M148 113c-14 15-36 17-59 13M95 121.500l-6 4.500 7 3.500"/>',
);
// Carta, sleeve interno e sleeve comum, um dentro do outro.
const cota = (x1, y1, x2, y2, n) =>
  x1 === x2
    ? `<path class="tick" d="M${x1} ${y1}V${y2}M${x1 - 1.2} ${y1}h2.400M${x1 - 1.2} ${y2}h2.400"/><text x="${x1 + 5}" y="${(y1 + y2) / 2 + 1.5}">${n}</text>`
    : `<path class="tick" d="M${x1} ${y1}H${x2}M${x1} ${y1 - 1.2}v2.400M${x2} ${y1 - 1.2}v2.400"/><text x="${(x1 + x2) / 2}" y="${y1 - 1.6}">${n}</text>`;
const medidas = svg(
  108,
  126,
  [
    [66, 91, "sleeve", 2.5],
    [64, 89, "sleeve", 2],
  ]
    .map(
      ([l, a, classe, r]) =>
        `<rect class="${classe}" x="${38 - l / 2}" y="${76 - a / 2}" width="${l}" height="${a}" rx="${r}"/>`,
    )
    .join("") +
    camada(6.5, 32, carta(0, 0)) +
    cota(5, 7, 71, 7, 66) +
    cota(6, 15.5, 70, 15.5, 64) +
    cota(6.5, 24, 69.5, 24, 63) +
    cota(76, 32, 76, 120, 88) +
    cota(86, 31.5, 86, 120.5, 89) +
    cota(96, 30.5, 96, 121.5, 91),
);

// A folha com nove: os cortes compridos, depois cada tira e, por fim, o canto.
let nove = "";
for (let i = 0; i < 9; i++)
  nove += `<rect class="card flat" x="${10.5 + 63 * (i % 3)}" y="${16.5 + 88 * Math.floor(i / 3)}" width="63" height="88"/>`;
const cortes = (n, desenho) => [0, 1, 2, 3].map(desenho).join("") + n;
const corte = svg(
  640,
  341,
  `<g transform="translate(6 38)"><rect class="paper" width="210" height="297"/>${nove}<path class="cut" d="${cortes("", (i) => `M${10.5 + 63 * i} -6v309`)}"/></g><text class="step" x="111" y="22">1</text>` +
    `<g transform="translate(262 38)">${[0, 1, 2]
      .map(
        (c) =>
          `<g transform="translate(${c * 71} 16.500)">${[0, 1, 2].map((r) => `<rect class="card flat" y="${r * 88}" width="63" height="88"/>`).join("")}${c ? "" : `<path class="cut" d="M-7 0h77M-7 88h77M-7 176h77M-7 264h77"/>`}</g>`,
      )
      .join("")}</g><text class="step" x="364" y="22">2</text>` +
    `<g transform="translate(514 54.500) scale(1.900)"><path class="card flat" d="M6 0h51c3.300 0 6 2.700 6 6v76c0 3.300-2.700 6-6 6H6c-3.300 0-6-2.700-6-6V6c0-3.300 2.700-6 6-6z"/><path class="cut fine" d="M-3 7.500C-1.500 1.500 1.500-1.500 7.500-3M55.500-3C61.500-1.500 64.500 1.500 66 7.500M66 80.500C64.500 86.500 61.500 89.500 55.500 91M7.500 91C1.500 89.500-1.500 86.500-3 80.500"/></g><text class="step" x="573.800" y="22">3</text>`,
);

// As folhas da conta, na mesma escala, e a A3 partida no meio.
const cartas = (colunas, x0 = 21 * (colunas / 6)) =>
  Array.from(
    { length: colunas * 3 },
    (_, i) =>
      carta(x0 + 63 * (i % colunas), 16.5 + 88 * Math.floor(i / colunas)),
  ).join("");
const folha = (largura, colunas) =>
  svg(largura, 297, `<rect class="paper" width="${largura}" height="297"/>${cartas(colunas)}`);
const folhaA4 = folha(210, 3),
  folhaA3 = folha(420, 6);
const meia = (x, x0) =>
  `<g transform="translate(${x} 14)"><rect class="paper" width="210" height="297"/>${cartas(3, x0)}</g>`;
const metade = svg(
  468,
  325,
  `${meia(4, 21)}${meia(254, 0)}<path class="cut" d="M234 2v321"/>`,
);

module.exports = { escala, frente, grosso, adesivo, medidas, corte, folhaA4, folhaA3, metade };
