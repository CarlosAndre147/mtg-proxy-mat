// Confere o limiar de "borrada" (server/sharpness.cjs) em cartas reais: amostra
// coleções boas e suspeitas, e compara os pares conhecidos. Usa a internet.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sharp = require("sharp");
const S = require("../server/sharpness.cjs");

const SAMPLE = 8;
const SUSPECT = ["scd", "ncc", "dmc", "onc"],
  GOOD = ["lcc", "cmm", "2xm", "fdn", "mh3", "eld", "woe", "ltr"];
const PAIRS = [
  ["scd", "172", "lcc", "233"],
  ["ncc", "371", "2xm", "267"],
  ["scd", "279", "fdc", "291"],
  ["scd", "177", "cmm", "889"],
];
const headers = { "User-Agent": "proxy-table/1.0", Accept: "*/*" };
const request = async (url) => {
  const r = await fetch(url, { headers });
  if (!r.ok) throw Error(`${r.status} ${url}`);
  return r;
};
// O Scryfall pede no máximo uma busca por segundo.
const api = async (path) => {
  await new Promise((r) => setTimeout(r, 1100));
  return (await request(`https://api.scryfall.com/${path}`)).json();
};
const measure = async (card) => {
  const image = (card.image_uris || card.card_faces[0].image_uris).large;
  const data = Buffer.from(await (await request(image)).arrayBuffer());
  return S.measure(sharp, data);
};

for (const set of [...SUSPECT, ...GOOD]) {
  const { data } = await api(
    `cards/search?unique=prints&order=set&q=${encodeURIComponent(`e:${set} game:paper`)}`,
  );
  let soft = 0;
  for (let i = 0; i < SAMPLE; i++)
    soft += (await measure(data[Math.floor((i * data.length) / SAMPLE)]))
      .borrada;
  console.log(set, `${soft}/${SAMPLE} borradas`);
}

const correlation = (a, b) => {
  const mean = (v) => v.reduce((n, x) => n + x, 0) / v.length;
  const ma = mean(a),
    mb = mean(b);
  let product = 0,
    da = 0,
    db = 0;
  for (let i = 0; i < a.length; i++) {
    product += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return product / Math.sqrt(da * db);
};
for (const [set, cn, otherSet, otherCn] of PAIRS) {
  const a = await measure(await api(`cards/${set}/${cn}`)),
    b = await measure(await api(`cards/${otherSet}/${otherCn}`));
  const box = (m) => Buffer.from(m.sinal, "base64").subarray(24 * 34);
  console.log(
    `${set} ${cn} x ${otherSet} ${otherCn}`,
    `borrada ${a.borrada} x ${b.borrada}`,
    `texto ${(b.texto / a.texto).toFixed(2)}`,
    `arte ${(b.arte / a.arte).toFixed(2)}`,
    `correlação da caixa ${correlation(box(a), box(b)).toFixed(2)}`,
  );
}
