"use strict";
// O perfil de um precon, tirado das próprias cartas: cores, curva, tipos,
// tribo e temas. Vale para qualquer deck novo sem ninguém escrever nada; o
// texto feito à mão (data/precons-textos/) entra por cima quando existe.
const texto = (c) => (c.text || "").replace(/\([^)]*\)/g, "");
const tem = (re) => (c) => re.test(texto(c));
const tipo = (t) => (c) => c.types.includes(t);
const sub = (re) => (c) => c.subtypes.some((s) => re.test(s));

// [tema, o que faz uma carta contar, quantas pedem para o tema valer]
const TEMAS = [
  ["tokens", tem(/\bcreates? (?!a (Treasure|Food|Clue|Blood|Map))[^.]*\btokens?\b/i), 16],
  ["counters", tem(/\+1\/\+1 counter/i), 15],
  ["minus", tem(/-1\/-1 counter/i), 7],
  ["artifacts", (c) => (tipo("Artifact")(c) && !/\{T\}: Add|Add \{/.test(texto(c))) || /\bartifacts?\b(?! (or|and) enchantment)/i.test(texto(c)), 24],
  ["enchantments", (c) => tipo("Enchantment")(c) || /\benchantments? (you|spell|card|creature)/i.test(texto(c)), 20],
  ["auras", (c) => sub(/^Aura$/)(c) || /\bAuras?\b/.test(texto(c)), 12],
  ["equipment", (c) => sub(/^Equipment$/)(c) || /\bEquipment\b|\bequipped\b/.test(texto(c)), 12],
  ["vehicles", (c) => sub(/^(Vehicle|Spacecraft)$/)(c) || /\b(Vehicles?|Mounts?|Spacecraft)\b/.test(texto(c)), 11],
  ["spells", (c) => tipo("Instant")(c) || tipo("Sorcery")(c) || /instant (and|or) sorcery|noncreature spell|magecraft/i.test(texto(c)), 32],
  ["graveyard", tem(/\b(from|in|into) (your|a|their|that player's|any|all) graveyards?\b/i), 20],
  ["sacrifice", tem(/\bsacrifices? (a|an|another|one|two|X|that|any)\b|\bcreature(s)? (you control )?dies\b|\banother creature dies\b/i), 17],
  ["lifegain", tem(/\b(you )?gains? (\w+ )?life\b|\blifelink\b/i), 17],
  ["lifeloss", tem(/\b(opponents?|players?) loses? (\w+ )?life\b/i), 13],
  ["draw", tem(/whenever (you|a player|an opponent) draws?|for each card (in your hand|you've drawn)|no maximum hand size/i), 5],
  ["lands", tem(/\blandfall\b|whenever a land|\blands? (cards? )?(from|you control|onto the battlefield)|additional land|play lands from/i), 19],
  ["blink", tem(/exile [^.]*(creature|permanent|artifact)[^.]*(\.|,)? ?(then )?return/i), 6],
  ["theft", tem(/gain control of|you don't own|cards? (they|an opponent|opponents) owns?|from (target|an|each|that) (opponent|player)'s (library|graveyard|hand)/i), 9],
  ["damage", tem(/deals? (\w+|that much) damage to (each|any|target) (opponent|player|target|creature and each)|noncombat damage/i), 15],
  ["attack", tem(/whenever [^.]*\battacks?\b|additional combat|attacking creatures?/i), 17],
  ["politics", tem(/\bgoad|each player (may|draws|chooses)|\bvotes?\b|monarch|tempting offer|join forces|opponent of your choice|target opponent (may|gains|draws)/i), 9],
  ["exile", tem(/exile the top [^.]*(card|cards)[^.]*\.? ?[^.]*(play|cast)|(play|cast) (it|that card|those cards|cards? exiled)|foretell|\bplot\b|\bsuspend\b|adventure/i), 11],
  ["wheels", tem(/discards? (their|your|his or her) hand|each player discards|whenever [^.]*discards?/i), 6],
  ["mill", tem(/\bmills?\b|puts? the top [^.]*into (their|his or her|your) graveyard/i), 11],
  ["copy", tem(/\bcop(y|ies) (of|that|target|it|the)\b|becomes? a copy|token that's a copy/i), 13],
  ["planeswalkers", (c) => tipo("Planeswalker")(c) || /\bplaneswalkers? (you control|spell|card)|proliferate|loyalty/i.test(texto(c)), 10],
  ["big", (c) => tipo("Creature")(c) && c.manaValue >= 6, 13],
  ["energy", tem(/\{E\}/), 8],
  ["poison", tem(/\binfect\b|\btoxic\b|poison counter|corrupted/i), 8],
  ["treasure", tem(/\bTreasures?\b/), 8],
  ["food", tem(/\bFoods?\b/), 7],
  ["morph", tem(/\bmorph\b|megamorph|\bdisguise\b|\bmanifest\b|face[- ]down|\bcloak\b/i), 9],
  ["legends", tem(/\blegendary (creature|permanent|spell|card)s?|\bhistoric\b/i), 11],
  ["xspells", (c) => /\{X\}/.test(c.manaCost || ""), 9],
];
const CHAVES = TEMAS.map(([k]) => k).concat("tribal");
const NAO_TRIBO = /^(Human|Warrior|Wizard|Soldier|Shaman|Cleric|Rogue|Druid|Knight|Scout|Artificer|Advisor|Noble|Citizen|Performer|Detective|Mutant|Hero)$/;
const ORDEM = "WUBRG";
const TIPOS = ["Creature", "Planeswalker", "Battle", "Artifact", "Enchantment", "Instant", "Sorcery", "Land"];

// As que têm outra carta no verso, com imagem própria.
const temVerso = (c) => /^(transform|modal_dfc|reversible_card)$/.test(c.layout);

function perfil({ commander, mainBoard }) {
  const limpar = (lista) => lista.filter((c) => (!c.side || c.side === "a") && !c.isOversized);
  const chefes = limpar(commander),
    deck = limpar(mainBoard),
    cartas = deck.filter((c) => !c.types.includes("Land"));
  const soma = (lista) => lista.reduce((n, c) => n + c.count, 0);
  const cores = [...ORDEM].filter((k) => chefes.some((c) => c.colorIdentity.includes(k))).join("");
  const curva = Array(8).fill(0),
    tipos = {};
  let total = 0;
  for (const c of [...chefes, ...deck]) {
    const t = ["Land", ...TIPOS].find((k) => c.types.includes(k));
    if (t) tipos[t] = (tipos[t] || 0) + c.count;
    if (t === "Land") continue;
    curva[Math.min(7, Math.floor(c.manaValue))] += c.count;
    total += c.manaValue * c.count;
  }
  // A tribo é a do deck quando o comandante fala nela, ou quando toma conta.
  const criaturas = [...chefes, ...deck].filter((c) => c.types.includes("Creature")),
    conta = new Map();
  for (const c of criaturas)
    if (!/Changeling/.test((c.keywords || []).join()))
      for (const s of c.subtypes) conta.set(s, (conta.get(s) || 0) + c.count);
  const plural = (s) => new RegExp(`\\b(${s}|${s}s|${s.replace(/f$/, "ves")}|${s.replace(/y$/, "ies")})\\b`);
  const tribo = [...conta]
    .filter(([s, n]) => {
      const citada = soma(cartas.filter((c) => plural(s).test(texto(c))));
      const chefia = chefes.some((c) => plural(s).test(texto(c).replaceAll(c.name.split(",")[0], "")));
      return n >= 9 && (chefia ? n + citada >= 16 : n >= (NAO_TRIBO.test(s) ? 22 : 15) && citada >= 6);
    })
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  // Quanto do deck fala do tema, medido contra o que o tema pede; o que o
  // comandante diz pesa como um quarto disso.
  const forca = TEMAS.map(([k, conta, pede]) => [
    k,
    soma(cartas.filter(conta)) / pede + (chefes.some(conta) ? 0.3 : 0),
  ]).sort((a, b) => b[1] - a[1]);
  const temas = forca.filter(([, f], i) => f >= 1 || i === 0).slice(0, tribo ? 2 : 3).map(([k]) => k);
  if (tribo) temas.unshift("tribal");
  // A lista por tipo, do mais barato ao mais caro, e as cartas que mais falam
  // dos temas do deck (entre iguais, as que mais gente joga).
  const lista = {};
  for (const c of deck) {
    const t = ["Land", ...TIPOS].find((k) => c.types.includes(k));
    if (!t) continue;
    const linha = (lista[t] ||= new Map()),
      antes = linha.get(c.name);
    linha.set(c.name, {
      n: (antes?.n || 0) + c.count,
      custo: c.manaValue,
      foto: antes?.foto || [c.identifiers?.scryfallId || "", ...(temVerso(c) ? [1] : [])],
    });
  }
  const contam = TEMAS.filter(([k]) => temas.includes(k)).map(([, conta]) => conta);
  const destaques = cartas
    .map((c) => ({
      c,
      v: contam.filter((conta) => conta(c)).length + (tribo && plural(tribo).test(texto(c)) ? 1 : 0),
    }))
    .filter(({ c, v }) => v && c.identifiers?.scryfallId)
    .sort((a, b) => b.v - a.v || (a.c.edhrecRank || 1e6) - (b.c.edhrecRank || 1e6))
    .slice(0, 6)
    .map(({ c }) => [c.name, c.identifiers.scryfallId]);
  return {
    cores,
    media: Math.round((total / Math.max(1, curva.reduce((a, b) => a + b, 0))) * 100) / 100,
    curva,
    tipos,
    temas,
    ...(tribo ? { tribo } : {}),
    lista: Object.fromEntries(
      TIPOS.filter((t) => lista[t]).map((t) => [
        t,
        [...lista[t]]
          .sort(([a, x], [b, y]) => x.custo - y.custo || (a < b ? -1 : 1))
          .map(([nome, { n, foto }]) => [nome, n, ...foto]),
      ]),
    ),
    destaques,
  };
}
module.exports = { perfil, temVerso, CHAVES };
