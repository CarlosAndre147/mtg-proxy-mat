/* What the game needs to know about a card, taken from the cards of a deck: its names,
 * types, cost and numbers, and where its pictures are. The pictures the person made stay
 * with the deck and are looked up by `key` (images.js), so a saved game is small. */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  const api = factory(
    node ? require("./formats.js") : root.PlayFormats,
    node ? require("./keywords.js") : root.PlayKeywords,
    node ? require("./abilities.js") : root.PlayAbilities,
    node ? require("./answers.js") : root.PlayAnswers,
    node ? require("./boosts.js") : root.PlayBoosts,
    node ? require("./effects.js") : root.PlayEffects,
    node ? require("./instead.js") : root.PlayInstead,
  );
  if (node) module.exports = api;
  else root.PlayCards = api;
})(globalThis, function (Formats, Keywords, Abilities, Answers, Boosts, Effects, Instead) {
  "use strict";
  const TWO_PICTURES = new Set(["transform", "modal_dfc", "double_faced_token", "reversible_card", "meld"]);
  const ZONE_OF = { commander: "command", sideboard: "sideboard" };

  const printOf = (card) => card.prints?.[card.printIndex] || card.english || card.card;
  const oracleOf = (card) => card?.oracle_id || card?.card_faces?.[0]?.oracle_id || card?.id || card?.name;
  // Two copies with other editions, or another picture, are two kinds of card.
  function keyOf(card, mark = "") {
    const print = printOf(card);
    return [oracleOf(card.english || card.card), print?.id, card.backPrint?.id, mark && hash(mark)]
      .filter(Boolean)
      .join(":");
  }
  function hash(text) {
    let n = 5381;
    for (let i = 0; i < text.length; i++) n = (Math.imul(n, 33) ^ text.charCodeAt(i)) >>> 0;
    return n.toString(36);
  }

  const number = (value) => (value == null || value === "" ? null : String(value));
  // The faces to turn between. A split card or an adventure has two halves on one side:
  // both are in `halves`, and none of them is the spell of the whole card.
  // The keywords a face has or gives, and what of its text counts in a combat.
  function wordsOf(text) {
    const words = Keywords.read(text),
      abilities = Abilities.read(text);
    return { ...(words && { words }), ...(abilities.length && { abilities }) };
  }
  // What an aura says it enchants, by the types that are on the cards, and whether it has to be
  // one of the person's.
  function enchants(face) {
    const [, what = ""] = /^Enchant ([^\n(]+)/m.exec((/\bAura\b/.test(face.type_line) && face.oracle_text) || "") || [],
      kinds = what.match(/\b(creature|land|artifact|enchantment|planeswalker)\b/g);
    return { ...(kinds && { enchants: kinds }), ...(kinds && / you control/.test(what) && { enchantsOwn: true }) };
  }
  // How it enters, when the text says so with nothing to choose or to count: "This land enters
  // tapped.", "This creature enters with two +1/+1 counters on it."
  const NUMBERS = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const countOf = (word) => NUMBERS.indexOf(word === "an" || word === "one" ? "a" : word);
  // "a Plains or an Island", "basic lands": the words that have to be in a line of types. What
  // asks for more than that, like a color, is not read.
  function kindsOf(said) {
    const kinds = said.split(" or ").map((kind) => kind.replace(/^(an?|other) /, ""));
    if (!kinds.every((kind) => /^((basic|legendary|snow) )?[a-z]+$/i.test(kind))) return null;
    return kinds.map((kind) => (/Plains$/.test(kind) ? kind : kind.replace(/s$/, "")).replace(/\b[a-z]/g, (letter) => letter.toUpperCase()));
  }
  // What the person has to control for it not to enter tapped, which the table can count.
  function unlessOf(sentence) {
    const [, who, many, side, said] = /^(.+?) enters tapped unless you control (\w+) (?:or (more|fewer) )?(.+)\.\s*$/.exec(sentence) || [],
      [, from, others, whose] = /^If you control (\w+) or more (.+), (.+?) enters tapped\.\s*$/.exec(sentence) || [],
      n = countOf(many || from),
      what = n > 0 && kindsOf(said || others);
    if (!what) return null;
    return { who: who || whose, unless: { ...(from ? { most: n - 1 } : side === "fewer" ? { most: n } : { least: n }), what } };
  }
  const capital = (word) => word[0].toUpperCase() + word.slice(1),
    COLOR_OF = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  // The words of boosts.js for a kind of card, in the shape that the abilities use.
  function kindIn(words) {
    const kind = { types: [] };
    // A word that lost its end, as "Urza's" does.
    if (words.some((said) => said.some((word) => word.endsWith("'")))) return null;
    const types = words.map((said) =>
      said.flatMap((word) => {
        if (word === "card" || word === "permanent") return [];
        if (word === "token") return ((kind.token = true), []);
        if (word === "non-token") return ((kind.token = false), []);
        if (word.startsWith("non-")) return ((kind.without ||= []).push(capital(word.slice(4))), []);
        if (COLOR_OF[word]) return ((kind.color = COLOR_OF[word]), []);
        return [capital(word)];
      }),
    );
    // A color or a token among others would be asked of all of them.
    if (words.length > 1 && (kind.color || kind.token != null || kind.without)) return null;
    if (types.some((said) => said.length)) kind.types = types;
    else delete kind.types;
    return kind;
  }
  // How many counters it enters with when that is not printed: the X of its cost, or a count.
  function countedIn(said) {
    let [, twice, kind] = /^with (twice )?X (\S+) counters on (?:it|him|her|them)$/.exec(said) || [];
    if (kind) return { [kind]: { x: true, ...(twice && { times: 2 }) } };
    const found = /^with (?:an?|one) (\S+) counter on (?:it|him|her|them) for each (other )?(.+?) (you control|on the battlefield|in your graveyard|in all graveyards)$/.exec(said);
    if (!found) return null;
    const [, what, other, things, where] = found,
      kinds = Boosts.kindsOf(things),
      of = kinds && kindIn(kinds);
    if (!of) return null;
    return {
      [what]: {
        count: of,
        side: /you/.test(where) ? "mine" : "any",
        ...(where.startsWith("in ") && { zone: "graveyard" }),
        ...(other && { other: true }),
      },
    };
  }
  /* What is asked or chosen as it comes in, and the conditions to come in untapped that newer
   * games check: `pay`, `reveal`, `choose` with `options` or `not`, and `check`. */
  function arrivalOf(line, itself) {
    const found = {};
    let match = /^As (.+?) enters, (.*)$/.exec(line);
    if (match && itself(match[1])) {
      let rest = match[2];
      const chosen = /^(?:you )?choose (?:(a creature type|a color|a basic land type|a card type)(?: other than (white|blue|black|red|green))?|([A-Z][a-z]+(?:(?:, or |, | or )[A-Z][a-z]+)+))\.(?: |$)/.exec(rest);
      if (chosen) {
        const [all, what, not, options] = chosen;
        rest = rest.slice(all.length).replace(/^Then /, "");
        found.choose = what ? { "a creature type": "type", "a color": "color", "a basic land type": "land", "a card type": "cardType" }[what] : "word";
        if (not) found.not = COLOR_OF[not];
        if (options) found.options = options.split(/, or |, | or /);
      }
      const paid = /^you may pay (\d+) life\. If you don't, (?:it|this land) enters tapped\.$/i.exec(rest);
      if (paid) found.pay = { life: Number(paid[1]) };
      const shown = /^you may reveal an? (.+?) card from your hand\. If you don't, (?:it|this land) enters tapped\.$/.exec(rest),
        kinds = shown && Boosts.kindsOf(shown[1]);
      if (kinds) found.reveal = kindIn(kinds);
    }
    match = /^(.+?) enters tapped unless (.+)\.$/.exec(line);
    if (match && itself(match[1])) {
      const condition =
        match[2] === "you have two or more opponents"
          ? { opponents: { least: 2 } }
          : match[2] === "it's your first, second, or third turn of the game"
            ? { turns: { most: 3 } }
            : Boosts.conditionOf(match[2], itself);
      if (condition) found.check = condition;
    }
    return found;
  }
  function entryOf(text, name) {
    if (!/\benters\b/.test(text || "")) return {};
    const own = [name, name.split(",")[0]],
      enters = {};
    const plain = text.replace(/\s*\([^)]*\)/g, ""),
      itself = (words) => /^This [A-Z]?[a-z]+$/i.test(words) || own.includes(words);
    for (const line of plain.split("\n")) Object.assign(enters, arrivalOf(line.trim(), itself));
    for (const sentence of plain.split(/\n|(?<=\.)\s+/)) {
      const [, who, how] = /^(.+?) enters (tapped\b.*|with .*)\.\s*$/.exec(sentence) || [];
      const asked = unlessOf(sentence);
      if (asked && itself(asked.who)) enters.unless = asked.unless;
      if (!who || !itself(who)) continue;
      // What is counted of the type that is only chosen as it comes waits for that.
      const [, late] = /^with an? (\S+) counter on (?:it|him|her) for each creature you control of the chosen type$/.exec(how) || [];
      if (late) enters.after = late;
      const counted = countedIn(how);
      if (counted) enters.counters = { ...enters.counters, ...counted };
      if (/\b(unless|if|equal|where|for each|as|attacking)\b/.test(how)) continue;
      if (how.startsWith("tapped")) enters.tapped = true;
      const [, many, kind] = /\bwith (\w+) (\S+(?: strike)?) counters? on (?:it|him|her|them)$/.exec(how) || [],
        n = countOf(many);
      if (n > 0) enters.counters = { ...enters.counters, [kind]: n };
    }
    // One that takes more counters under a condition has a number that is not known from here.
    if (/it enters with an additional/.test(plain)) delete enters.counters;
    // What unlessOf reads is counted by the older games as it was.
    if (enters.unless) delete enters.check;
    return Object.keys(enters).length ? { enters } : {};
  }
  // What it makes when it is tapped and nothing else is paid: ["W"], ["B", "G"] for one or the
  // other, ["CC"] for two at once. "id" is any color of the commander. What has to be counted,
  // or paid for, is left to the person.
  const LANDS = { Plains: "W", Island: "U", Swamp: "B", Mountain: "R", Forest: "G" };
  function makesOf(text, type) {
    const makes = has(type, "Land") ? Object.keys(LANDS).filter((kind) => has(type, kind)).map((kind) => LANDS[kind]) : [];
    for (const line of (text || "").replace(/\([^)]*\)/g, "").split("\n")) {
      const [, what = ""] = /^\{T\}: Add ([^.]+)\./.exec(line.trim()) || [],
        [, many, whose] = /^(one|two|three) mana of any (?:one )?color( in your commander's color identity)?$/.exec(what) || [];
      if (many) {
        const n = countOf(many);
        makes.push(...(whose ? ["id"] : [..."WUBRG"].map((color) => color.repeat(n))));
      } else if (/^(\{[WUBRGC]\})+((, or |, | or )(\{[WUBRGC]\})+)*$/.test(what))
        makes.push(...what.split(/, or |, | or /).map((each) => each.replace(/[{}]/g, "")));
    }
    return makes.length ? { makes: [...new Set(makes)] } : {};
  }
  // What is paid for a mana ability besides tapping: each part has to be known.
  function paidWith(said, itself) {
    const cost = {};
    for (const part of said.split(", ")) {
      let found;
      const is = (how) => (found = new RegExp(`^${how}$`).exec(part)),
        thing = (words) => {
          const kinds = Boosts.kindsOf(words);
          return kinds && kindIn(kinds);
        };
      if (part === "{T}") cost.tap = true;
      else if (is("(\\{[0-9WUBRGC/]+\\})+")) cost.mana = (cost.mana || "") + part;
      else if (is("[Pp]ay (\\d+) life")) cost.life = Number(found[1]);
      else if (is("[Pp]ay ((?:\\{E\\})+)")) cost.energy = found[1].length / 3;
      else if (is("Sacrifice (?:this \\w+|~)")) cost.sacrifice = "self";
      else if (is("Sacrifice (an?|another) (.+)")) {
        const kind = thing(found[2]);
        if (!kind) return null;
        cost.sacrifice = { kind, n: 1, ...(found[1] === "another" && { other: true }) };
      } else if (is("Tap (an|two) untapped (.+?) you control")) {
        const kind = thing(found[2]);
        if (!kind) return null;
        cost.tapOther = { kind, n: countOf(found[1]) };
      } else if (is("[Rr]emove (an?|one|two|three|four|five) (\\S+) counters? from (.+)") && itself(found[3]))
        cost.remove = { kind: found[2], n: countOf(found[1]) };
      else if (part === "Discard a card") cost.discard = 1;
      else if (part === "Discard your hand") cost.discard = "all";
      else if (part === "Mill a card") cost.mill = 1;
      else if (part === "Exile this card from your hand") cost.fromHand = true;
      else return null;
    }
    return cost;
  }
  const PIPS = "(?:\\{[WUBRGC]\\})+",
    ANY = [..."WUBRG"];
  // What the mana is: colors, and what else has to be found out on the table to know them.
  function manaIn(said, itself) {
    let found;
    const is = (how) => (found = new RegExp(`^${how}$`).exec(said));
    if (is(`${PIPS}(?:(?:, or |, | or )${PIPS})*`)) return { colors: said.split(/, or |, | or /).map((each) => each.replace(/[{}]/g, "")) };
    if (is("(one|two|three) mana of any (?:one )?color")) return { colors: ANY.map((color) => color.repeat(countOf(found[1]))) };
    if (is("(one|two|three|four|five) mana in any combination of colors")) return { colors: ANY, n: countOf(found[1]), mix: true };
    if (is("two mana in any combination of \\{([WUBRG])\\}(?: and/or |, (?:and/or )?)\\{([WUBRG])\\}(?:, and/or \\{([WUBRG])\\})?"))
      return { colors: found.slice(1).filter(Boolean), n: 2, mix: true };
    if (is("two mana of different colors")) return { colors: ANY, n: 2, mix: true, different: true };
    if (is("one mana of any color in your commander's color identity")) return { colors: ["id"] };
    if (is("one mana of any (color|type) that a (land|basic land|Gate) (you control|an opponent controls) could produce"))
      return { colors: [], like: { side: found[3] === "you control" ? "mine" : "theirs", of: found[2], ...(found[1] === "type" && { colorless: true }) } };
    if (is(`(?:(${PIPS}) or )?one mana of the chosen color`)) return { colors: found[1] ? [found[1].replace(/[{}]/g, "")] : [], chosen: true };
    if (is("(\\{[WUBRGC]\\}) for each (.+)")) {
      const [, pip, what] = found,
        amount = amountCounted(what, itself);
      return amount && { colors: [pip.replace(/[{}]/g, "")], n: amount };
    }
    if (is("an amount of (\\{[WUBRGC]\\}) equal to (.+?)'s power") && itself(found[2])) return { colors: [found[1].replace(/[{}]/g, "")], n: { of: "power", on: "self" } };
    if (is("X mana (?:of any one color|in any combination of colors), where X is (.+)")) {
      const [, what] = found,
        number = /^the number of (.+)$/.exec(what),
        own = /^(.+?)'s power$/.exec(what),
        amount = own && itself(own[1]) ? { of: "power", on: "self" } : number && amountCounted(number[1], itself);
      return amount && { colors: ANY, n: amount, ...(/combination/.test(said) && { mix: true }) };
    }
    return null;
  }
  // "creature you control", "charge counter on this artifact", "Elf on the battlefield".
  function amountCounted(said, itself) {
    let found = /^(\S+) counters? on (.+)$/.exec(said);
    if (found) return itself(found[2]) ? { of: "counters", on: "self", kind: found[1] } : null;
    found = /^(other )?(.+?) (you control|on the battlefield)$/.exec(said);
    const kinds = found && Boosts.kindsOf(found[2]),
      kind = kinds && kindIn(kinds);
    return kind ? { count: kind, side: found[3] === "you control" ? "mine" : "any", ...(found[1] && { other: true }) } : null;
  }
  /* The mana that is not just tapped for, or is not just a color (`makesFor`, which leaves
   * `makes` as it was), and the damage that comes with some of it (`pain`). */
  function waysOf(text, name) {
    const own = [name, name.split(",")[0]],
      itself = (words) => /^(?:this [A-Za-z]+|~)$/i.test(words) || own.includes(words),
      makesFor = [];
    let pain = null;
    const free = []; // what another of its abilities makes with no damage
    for (const whole of (text || "").replace(/\s*\([^)]*\)/g, "").split("\n")) {
      const line = whole.trim().replace(/^[A-Z][A-Za-z' ]+ — /, ""),
        [, paid, added, rest = ""] = /^([^:"]+): Add ([^."]+)\.(.*)$/.exec(line) || [];
      if (!paid) continue;
      const cost = paidWith(paid, itself),
        mana = cost && manaIn(added, itself);
      if (!mana) continue;
      const more = {};
      let known = true,
        hurts = 0;
      for (const sentence of rest.split(/(?<=\.)\s+/).map((each) => each.trim()).filter(Boolean)) {
        let found;
        const is = (how) => (found = new RegExp(`^${how}\\.$`).exec(sentence));
        if (is("(.+?) deals (\\d+) damage to you") && /^this /i.test(found[1])) hurts = Number(found[2]);
        else if (is("Activate only once each turn")) more.once = true;
        else if (is("Activate only as an? (?:instant|sorcery)")) continue;
        else if (is("Activate only if (.+)")) {
          const condition = Boosts.conditionOf(found[1], itself);
          if (condition) more.if = condition;
          else known = false;
        } else if (is("Spend this mana only (.+)")) more.only = found[1];
        else known = false;
      }
      if (!known) continue;
      if (!hurts && !more.if && Object.keys(cost).join() === "tap") free.push(...mana.colors);
      if (hurts) pain = { n: hurts, colors: [...new Set([...(pain?.colors || []), ...mana.colors])] };
      // What makes is already there: tapping alone, for colors that are written.
      const plain = Object.keys(cost).join() === "tap" && !mana.n && !mana.like && !mana.chosen && !hurts && !more.once;
      if (!plain) makesFor.push({ cost, ...mana, ...more, ...(hurts && { pain: hurts }) });
    }
    if (pain) pain.colors = pain.colors.filter((color) => !free.includes(color));
    return { ...(makesFor.length && { makesFor }), ...(pain?.colors.length && { pain }) };
  }
  // The colors that its cost does not tell, and whether it is every kind of creature.
  function kindOf(face, colors) {
    const paid = "WUBRG".match(/./g).filter((color) => (face.mana_cost || "").includes(color));
    return {
      ...(colors && [...colors].sort().join() !== paid.sort().join() && { tint: colors }),
      ...(/^Changeling\b/m.test(face.oracle_text || "") && { every: true }),
    };
  }
  /* The spells of a card that has more than one on its picture, which the person says one of when
   * it is cast: { name, type, cost, spell }, and `way`, which is "split", "adventure" or "omen".
   * Both parts of a split card are here and none is the spell of its face. */
  function halvesOf(card) {
    const [first, second] = card.card_faces || [],
      type = second?.type_line || "",
      way = card.layout === "split" ? "split" : card.layout === "adventure" ? (/\bOmen\b/.test(type) ? "omen" : "adventure") : null;
    if (!way || !isSpell(type)) return null;
    const list = way === "split" ? [first, second] : [second];
    return {
      halves: list.map((half) => {
        const { spell, casts } = Effects.of(half, half.type_line),
          left = spell?.asides?.filter((each) => !/^(?:Fuse|Aftermath)$/.test(each)); // the card tells those itself
        if (left) left.length ? (spell.asides = left) : delete spell.asides;
        return { name: half.name, type: half.type_line, cost: half.mana_cost || "", way, ...(spell && { spell }), ...(casts && { casts }) };
      }),
      ...(/^Fuse\b/m.test(second.oracle_text || "") && { fuse: true }),
    };
  }
  /* "While it's prepared, you may cast a copy of its spell." is one more thing that the card does
   * for a cost while it stays on the table. */
  function preparedOf(card) {
    const half = card.layout === "prepare" && card.card_faces?.[1],
      spell = half && Effects.of(half, half.type_line).spell;
    if (!spell || !half.mana_cost) return null;
    const { does, may, modes, ...rest } = spell,
      sorcery = has(half.type_line, "Sorcery");
    if (Object.keys(rest).some((key) => key !== "spell")) return null;
    return {
      cost: { mana: half.mana_cost },
      does,
      ...(may && { may }),
      ...(modes && { modes }),
      ...(sorcery && { sorcery }),
      only: "While it's prepared, you may cast a copy of its spell.",
      says: `${half.name} ${half.mana_cost}`,
    };
  }
  function facesOf(card, print, names, own) {
    const sides = TWO_PICTURES.has(card.layout) ? card.card_faces || [card] : [card.card_faces?.[0] || card],
      more = halvesOf(card),
      prepared = preparedOf(card);
    return sides.map((face, i) => ({
      name: names?.[i] || face.name,
      type: face.type_line || card.type_line || "",
      cost: face.mana_cost || (i ? "" : card.mana_cost) || "",
      ...numbersOf(face, own(i)?.stats, face.defense ?? (i ? null : card.defense)),
      art: pictures((print.card_faces?.[i]?.image_uris && print.card_faces[i]) || (i ? null : print) || print),
      ...wordsOf(face.oracle_text),
      ...enchants(face),
      ...entryOf(face.oracle_text, face.name),
      ...makesOf(face.oracle_text, face.type_line || card.type_line || ""),
      ...waysOf(face.oracle_text, face.name),
      ...kindOf({ mana_cost: i ? "" : card.mana_cost, ...face }, face.colors || card.colors),
      ...answersOf(face, card.type_line || ""),
      ...Boosts.of(face, card),
      ...partsOf(face, card, more, prepared),
    }));
  }
  function partsOf(face, card, more, prepared) {
    const found = { ...Effects.of(face, card.type_line || ""), ...more };
    if (more?.halves.length > 1) {
      delete found.spell;
      delete found.casts;
    }
    if (prepared) found.presses = [...(found.presses || []), prepared];
    return found;
  }
  // What it answers, and what it changes in what others do: a change that is known is no longer
  // one of those that leave everything to the person.
  function answersOf(face, type) {
    const found = Answers.of(face, type),
      changes = Instead.read(face.oracle_text, face.name, face.type_line || type);
    if (found.bends) {
      const left = Answers.bends(changes.rest, face.name);
      left.length ? (found.bends = left) : delete found.bends;
    }
    return { ...found, ...Instead.of(changes) };
  }
  // The numbers the person wrote ("7/9", or "7" on a planeswalker), or else the printed ones.
  function numbersOf(face, written, defense) {
    const printed = {
      power: number(face.power),
      toughness: number(face.toughness),
      loyalty: number(face.loyalty),
      defense: number(defense),
    };
    if (typeof written !== "string" || !written) return printed;
    const [first, second] = written.split("/");
    if (printed.power != null) return second ? { ...printed, power: first, toughness: second } : printed;
    return { ...printed, [printed.loyalty != null ? "loyalty" : "defense"]: first };
  }
  function pictures(source) {
    const uris = source?.image_uris || source?.card_faces?.[0]?.image_uris;
    return uris ? { normal: uris.normal || uris.large, large: uris.large || uris.normal } : null;
  }
  const isToken = (card) => /token|emblem/.test(card.layout || "") || /^Token\b|^Emblem\b/.test(card.type_line || "");

  // `card` is a card of a deck ({ english, prints, printIndex, ... }) or one that was left
  // out of it when it was read ({ card }). `tools` come from the table.
  function define(card, { nameOf, mark } = {}) {
    const english = card.english || card.card,
      print = printOf(card),
      shown = nameOf?.(card) || card.printedName || english.printed_name || english.name,
      halves = shown.split(" // "),
      two = TWO_PICTURES.has(english.layout) && (english.card_faces?.length || 0) > 1,
      own = (side) => card.customArt?.[side];
    return {
      key: keyOf(card, mark?.(card)),
      name: two ? halves[0] : shown,
      plain: english.name,
      cmc: english.cmc || 0,
      colors: english.color_identity || [],
      faces: facesOf(english, print, two ? halves.map((name, i) => own(i)?.name || name) : [shown], own),
      ...(card.rotated && { lying: true }),
      ...(isToken(english) && { token: true }),
    };
  }

  // The card that waits outside the deck (rule 702.139). A list names it among the commanders,
  // where it is not alone, or in the sideboard.
  const mayJoin = (entry) => {
    const card = entry.english || entry.card;
    return /^Companion\b/m.test(card.oracle_text || card.card_faces?.[0]?.oracle_text || "");
  };
  function companionOf(entries) {
    const bosses = entries.filter((entry) => entry.section === "commander");
    return (
      (bosses.some((entry) => !mayJoin(entry)) && bosses.find(mayJoin)) ||
      entries.find((entry) => entry.section === "sideboard" && mayJoin(entry))
    );
  }

  // Everything the game starts from: the kinds of card and one line for each entry.
  function fromDeck(deck, tools = {}) {
    const defs = {},
      list = [],
      tokens = [],
      rarities = {};
    const entries = [...(deck.cards || []), ...(deck.deferredEntries || []).filter((entry) => entry.card)];
    const friend = companionOf(entries);
    for (const entry of entries) {
      if (entry.section === "maybeboard") continue;
      const def = define(entry, tools);
      defs[def.key] ||= def;
      if (entry.section === "tokens" || def.token) tokens.push(def.key);
      else {
        const n = (entry.qty || 1) - (entry === friend ? 1 : 0);
        if (entry === friend) list.push({ def: def.key, n: 1, zone: "sideboard", companion: true });
        if (n) list.push({ def: def.key, n, zone: ZONE_OF[entry.section] || "library" });
        rarities[def.key] = printOf(entry)?.rarity;
      }
    }
    // What the source said it is, or what the cards say.
    const format = Formats.ARCHIDEKT[deck.playFormat] || Formats.guess({ defs, list }, rarities);
    return { defs, list, tokens: [...new Set(tokens)], format };
  }

  /* ---- Reading a kind of card ---- */

  const faceOf = (def, side = 0) => def.faces[side] || def.faces[0];
  /* What a card is for the one that becomes a copy of it "except ...": `as` has the changes
   * (exceptOf of effects.js), `name` the name that it keeps, and `own` the ability that goes along,
   * as { press }, { answer, says } or { hand }. The picture is still the one of the copied card. */
  function varied(def, side, { nonlegendary, types = [], power, toughness, colors } = {}, { name, own } = {}) {
    const old = faceOf(def, side),
      face = { ...old },
      [front, ...rest] = old.type.split(" // "),
      [kinds, after = ""] = front.split(" — "),
      isFirst = (word) => /^(?:Legendary|Snow|Basic|Artifact|Battle|Creature|Enchantment|Land|Planeswalker)$/.test(word),
      isSuper = (word) => /^(?:Legendary|Snow|Basic)$/.test(word),
      line = [...new Set([...types.filter(isSuper), ...kinds.split(" "), ...types.filter((word) => isFirst(word) && !isSuper(word))])].filter((word) => !(nonlegendary && word === "Legendary")),
      last = [...new Set([...after.split(" ").filter(Boolean), ...types.filter((word) => !isFirst(word))])];
    face.type = [line.join(" ") + (last.length ? " — " + last.join(" ") : ""), ...rest].join(" // ");
    if (power != null) Object.assign(face, { power: String(power), toughness: String(toughness) });
    if (colors) face.tint = [...new Set([...(old.tint || (old.cost || "").match(/[WUBRG]/g) || []), ...colors])];
    if (name) face.name = name;
    const lacks = (list, says) => !(list || []).some((each) => (each.says ?? each) === says);
    if (own?.press && lacks(old.presses, own.press.says)) face.presses = [...(old.presses || []), own.press];
    if (own?.answer && lacks(old.says, own.says)) Object.assign(face, { answers: [...(old.answers || []), own.answer], says: [...(old.says || []), own.says] });
    if (own?.hand && lacks(old.hand, own.hand.says)) face.hand = [...(old.hand || []), own.hand];
    const at = def.faces[side] ? side : 0;
    return {
      ...def,
      key: def.key + "~" + hash(JSON.stringify([at, nonlegendary, types, power, toughness, colors, name, own])),
      look: def.look || def.key,
      ...(name && { name, plain: name }),
      faces: def.faces.map((each, i) => (i === at ? face : each)),
    };
  }
  const has = (type, word) => new RegExp(`\\b${word}\\b`).test(type.split("//")[0]);
  const isSpell = (type) => has(type, "Instant") || has(type, "Sorcery");
  // Where it goes on the battlefield: creatures, the others, lands.
  const rowOf = (type) => (has(type, "Creature") ? 0 : has(type, "Land") ? 2 : 1);
  // What it enters with, as printed on it.
  function startsWith(face) {
    const whole = (text) => Number(/^\d+(?=½?$)/.exec(text || "")?.[0] || 0);
    if (has(face.type, "Planeswalker") && whole(face.loyalty)) return { loyalty: whole(face.loyalty) };
    if (has(face.type, "Battle") && whole(face.defense)) return { defense: whole(face.defense) };
    if (has(face.type, "Saga")) return { lore: 1 };
    return {};
  }

  return { define, varied, fromDeck, keyOf, oracleOf, faceOf, has, isSpell, rowOf, startsWith, TWO_PICTURES };
});
