/* Nitidez de um scan do Scryfall (imagem "large", 672×936).
 *
 * arte e texto são a variância do laplaciano na arte e nas áreas impressas
 * (nome, linha de tipo e caixa de texto). Dependem do que está desenhado, então
 * só servem para comparar edições da mesma carta, que é o uso do contrato
 * (trocar quando a outra tem pelo menos 1,3 vez).
 *
 * "borrada" não pode depender do desenho e usa duas medidas das áreas impressas:
 *   borda: percentil 75 de (gradiente / degrau) nas bordas fortes. O degrau é a
 *          diferença entre o claro e o escuro ao longo do gradiente, então o
 *          quociente é o inverso da largura da borda (0,5 é uma borda perfeita).
 *   preto: percentil 1 da luminância. Scan lavado não chega perto do preto.
 *   borrada = borda − 0,001 × min(preto, 40) < 0,470
 *
 * Calibração em 25/12/2026 (scripts/calibrate-sharpness.mjs): 74 de 79 cartas de
 * SCD, NCC, DMC e ONC acusam, contra 3 de 80 de coleções boas. Erra em cartas
 * sem texto impresso escuro (full art com nome em branco sobre a arte), e uma
 * parte das ONC, que só é lavada, escapa. */
"use strict";

// Muda quando a medida muda: o que está no banco com outra versão é refeito.
const VERSION = 2;
const LIMIT = 0.47;
const W = 672,
  H = 936;
const ART = [[56, 110, 560, 400]];
const PRINTED = [
  [56, 590, 560, 250],
  [56, 48, 480, 42],
  [56, 532, 480, 40],
];
const TEXT_BOX = { left: 56, top: 590, width: 560, height: 260 };

function measureRegions(pixels, regions) {
  const at = (x, y) => pixels[y * W + x];
  const ratios = [],
    histogram = new Uint32Array(256);
  let count = 0,
    sum = 0,
    squares = 0;
  // Percorre o lado claro ou escuro da borda enquanto a luminância continuar indo.
  const walk = (x, y, dx, dy, direction) => {
    let last = at(x, y);
    for (let s = 1; s <= 6; s++) {
      const v = at(Math.round(x + dx * s), Math.round(y + dy * s));
      if ((v - last) * direction <= 0) break;
      last = v;
    }
    return last;
  };
  for (const [x0, y0, width, height] of regions)
    for (let y = y0; y < y0 + height; y++)
      for (let x = x0; x < x0 + width; x++) {
        const v = at(x, y);
        const l =
          at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * v;
        count++;
        sum += l;
        squares += l * l;
        histogram[v]++;
        const gx = (at(x + 1, y) - at(x - 1, y)) / 2,
          gy = (at(x, y + 1) - at(x, y - 1)) / 2,
          m = Math.hypot(gx, gy);
        if (m < 8) continue;
        const step =
          walk(x, y, gx / m, gy / m, 1) - walk(x, y, -gx / m, -gy / m, -1);
        if (step >= 50) ratios.push(m / step);
      }
  let dark = 0,
    seen = 0;
  while (dark < 255 && (seen += histogram[dark]) < count * 0.01) dark++;
  ratios.sort((a, b) => a - b);
  return {
    variance: squares / count - (sum / count) ** 2,
    edge: ratios.length ? ratios[Math.floor(0.75 * (ratios.length - 1))] : 0,
    black: dark,
    edges: ratios.length,
  };
}

const isSoft = ({ edge, black }) => edge - 0.001 * Math.min(black, 40) < LIMIT;

const gray = (sharp, pixels, width, height) =>
  sharp(pixels, { raw: { width, height, channels: 1 } });

// Sem o toColourspace o sharp devolve três canais depois do extract.
const textBox = (sharp, pixels) =>
  gray(sharp, pixels, W, H)
    .extract(TEXT_BOX)
    .toColourspace("b-w")
    .raw()
    .toBuffer();

// image é o arquivo baixado; sharp chega de fora para o módulo existir sem ele.
async function measure(sharp, image) {
  const input = sharp(image, { limitInputPixels: 4_000_000 });
  const pixels = await input
    .clone()
    .resize(W, H, { fit: "fill" })
    .greyscale()
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const art = measureRegions(pixels, ART),
    printed = measureRegions(pixels, PRINTED);
  const thumb = (pipeline, width, height) =>
    pipeline
      .resize(width, height, { fit: "fill" })
      .normalise()
      .toColourspace("b-w")
      .raw()
      .toBuffer();
  // Duas passagens: o sharp aplica um só resize por pipeline.
  const card = await thumb(gray(sharp, pixels, W, H), 24, 34);
  const { width, height } = TEXT_BOX;
  const box = await thumb(
    gray(sharp, await textBox(sharp, pixels), width, height),
    48,
    16,
  );
  return {
    arte: Math.round(art.variance),
    texto: Math.round(printed.variance),
    borrada: isSoft(printed),
    sinal: Buffer.concat([card, box]).toString("base64"),
    edge: printed.edge,
    black: printed.black,
  };
}

module.exports = { VERSION, LIMIT, TEXT_BOX, measure, textBox, isSoft };
