/* Who leads the decks of a list. Searching by commander, Archidekt also finds the decks
 * that had it once and now only play it, and a list does not come with the cards. The
 * picture Archidekt gives a deck is one of its commanders, though, so a picture of
 * somebody else says enough, and the cards of a deck that is kept say the rest. */
"use strict";
const ArchidektDeck = require("../src/core/archidekt-deck.js");

// Two names of the same card: with both faces, or only the first.
const keyOf = (name) => name.split(" // ")[0].trim().toLowerCase();

// What is needed of a card to know whether it leads, and beside whom.
function slimLead(card) {
  const faces = card.card_faces || [],
    type = card.type_line || faces[0]?.type_line || "",
    text = card.oracle_text || faces.map((face) => face.oracle_text || "").join("\n"),
    front = type.split(" // ")[0];
  const after = (rule) => rule.exec(text)?.[1].trim().toLowerCase() || "";
  return {
    key: keyOf(card.name),
    leads:
      /\bBackground\b/.test(front) ||
      (/\bLegendary\b/.test(front) && /\b(Creature|Vehicle|Spacecraft)\b/.test(front)) ||
      /can be your commander/i.test(text),
    background: /\bBackground\b/.test(front),
    doctor: /\bTime Lord Doctor\b/.test(front),
    named: after(/^Partner with ([^\n(]+)/m),
    kind: after(/^Partner\s*[—–-]\s*([^\n(]+)/m),
    partner: /^Partner\s*(\(|$)/m.test(text),
    friends: /^Friends forever\b/im.test(text),
    choosesBackground: /^Choose a Background\b/im.test(text),
    companion: /^Doctor[’']s companion\b/im.test(text),
  };
}
const beside = (a, b) =>
  (a.named && keyOf(a.named) === b.key) ||
  (a.kind && a.kind === b.kind) ||
  (a.partner && b.partner) ||
  (a.friends && b.friends) ||
  (a.choosesBackground && b.background) ||
  (a.companion && b.doctor);
const goTogether = (a, b) => !!(beside(a, b) || beside(b, a));

// Somebody may tag half of the deck as commander: then the cards do not tell.
const MOST = 3;
function leadsOf(deck) {
  const leads = ArchidektDeck.read(deck).filter(({ section }) => section === "commander");
  return leads.length && leads.length <= MOST ? leads.map(({ name }) => keyOf(name)) : null;
}

/* Whether a deck of a list is led by everyone in `wanted`, and whether that is certain.
 * `auto` is the card in the picture Archidekt gave it, `chosen` the one its author did
 * and `kept` the deck itself, each when there is one. */
function judge(wanted, { auto = null, chosen = null, kept = null }) {
  const leads = kept && leadsOf(kept);
  if (leads) return { fits: wanted.every(({ key }) => leads.includes(key)), sure: true };
  if (auto && wanted.some(({ key }) => key === auto.key)) return { fits: true, sure: true };
  if (!auto?.leads) return { fits: true, sure: false };
  if (wanted.length > 1 || !goTogether(auto, wanted[0])) return { fits: false, sure: false };
  // One of two commanders. The other may be the one its author put in the picture.
  const other = chosen?.leads && chosen.key !== auto.key && chosen.key !== wanted[0].key && goTogether(auto, chosen);
  return { fits: !other, sure: false };
}

module.exports = { slimLead, goTogether, judge };
