/* Identificação de precons sem baixar o catálogo.
 *
 * data/precons-signatures.json guarda, por precon, o que core.js compara em
 * matchPrecons: quais cartas e quantas, no principal e no sideboard. Cada nome
 * vira um número (hash de 32 bits), então a nota calculada aqui é a mesma, e só
 * os arquivos dos candidatos precisam ser baixados para as diferenças. */
(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./core.js"));
  else root.PreconIndex = factory(root.ProxyCore);
})(globalThis, function (C) {
  "use strict";

  // FNV-1a sobre o nome como o core o compara.
  function hash(name) {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++)
      h = Math.imul(h ^ name.charCodeAt(i), 16777619) >>> 0;
    return h;
  }

  // { "0:nome" | "1:nome": quantidade }, 1 = sideboard.
  function composition(entries, withSide) {
    const map = new Map();
    for (const e of entries) {
      if (e.section === "tokens" || e.section === "maybeboard") continue;
      const side = e.section === "sideboard" ? 1 : 0;
      if (side && !withSide) continue;
      const key = `${side}:${hash(C.baseName(e.name))}`;
      map.set(key, (map.get(key) || 0) + e.qty);
    }
    return map;
  }

  const toBase64 = (bytes) => {
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768)
      text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  };
  const fromBase64 = (text) =>
    Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  // Os nomes mais comuns ganham os menores números, e cada lista é guardada
  // como saltos entre números em varint. O bit baixo diz se a quantidade é 1.
  function encode(references) {
    const lists = references.map((reference) =>
      composition(reference.cards, true),
    );
    const uses = new Map();
    for (const list of lists)
      for (const key of list.keys()) {
        const name = Number(key.slice(2));
        uses.set(name, (uses.get(name) || 0) + 1);
      }
    const names = [...uses.keys()].sort(
      (a, b) => uses.get(b) - uses.get(a) || a - b,
    );
    const ids = new Map(names.map((name, i) => [name, i]));
    const out = [];
    const write = (n) => {
      for (; n >= 128; n = Math.floor(n / 128)) out.push((n % 128) | 128);
      out.push(n);
    };
    for (const list of lists)
      for (const side of ["0", "1"]) {
        const items = [...list]
          .filter(([key]) => key[0] === side)
          .map(([key, qty]) => [ids.get(Number(key.slice(2))), qty])
          .sort((a, b) => a[0] - b[0]);
        write(items.length);
        let previous = 0;
        for (const [id, qty] of items) {
          write((id - previous) * 2 + (qty === 1 ? 0 : 1));
          if (qty !== 1) write(qty);
          previous = id;
        }
      }
    const table = new Uint8Array(names.length * 4);
    const view = new DataView(table.buffer);
    names.forEach((name, i) => view.setUint32(i * 4, name));
    return { names: toBase64(table), decks: toBase64(Uint8Array.from(out)) };
  }

  function decode(signatures) {
    const table = fromBase64(signatures.names);
    const view = new DataView(table.buffer);
    const bytes = fromBase64(signatures.decks);
    let at = 0;
    const read = () => {
      let n = 0,
        scale = 1,
        byte;
      do {
        byte = bytes[at++];
        n += (byte & 127) * scale;
        scale *= 128;
      } while (byte & 128);
      return n;
    };
    const decks = [];
    while (at < bytes.length) {
      const list = [];
      let total = 0,
        hasSide = false;
      for (const side of [0, 1]) {
        const length = read();
        if (side && length) hasSide = true;
        let id = 0;
        for (let i = 0; i < length; i++) {
          const step = read();
          id += Math.floor(step / 2);
          const qty = step % 2 ? read() : 1;
          total += qty;
          list.push([`${side}:${view.getUint32(id * 4)}`, qty]);
        }
      }
      decks.push({ list, total, hasSide });
    }
    return decks;
  }

  // Posições, na ordem do índice, dos precons cujo arquivo é preciso: os que
  // têm a lista igual e os cinco de maior nota. references[i] só precisa do nome.
  function candidates(entries, decks, references) {
    const measure = (map) => ({
      map,
      total: [...map.values()].reduce((a, b) => a + b, 0),
    });
    const withSide = measure(composition(entries, true)),
      main = measure(composition(entries, false));
    const found = [];
    decks.forEach((deck, index) => {
      const actual = deck.hasSide ? withSide : main;
      let shared = 0;
      for (const [key, qty] of deck.list)
        shared += Math.min(qty, actual.map.get(key) || 0);
      const union = actual.total + deck.total - shared;
      const score = union ? shared / union : 0;
      if (score >= 0.5) found.push({ index, score });
    });
    found.sort(
      (a, b) =>
        b.score - a.score ||
        references[a.index].name.localeCompare(references[b.index].name),
    );
    return found
      .filter((c, i) => i < 5 || c.score === 1)
      .map((c) => c.index)
      .sort((a, b) => a - b);
  }

  return { hash, encode, decode, candidates };
});
