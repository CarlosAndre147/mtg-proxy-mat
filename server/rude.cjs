"use strict";
/* Names of decks and authors come from strangers. One with a dirty word does not go in the
 * lists of this site. Whole words are looked for, so that Cockatrice, Assassin and Scunthorpe
 * stay; the few in STEMS are dirty inside any word. Words that are clean in another of the
 * languages of the site ("con", "bite", "pinto", "troia") are left out on purpose. */

const WORDS = new Set(
  `ass arse asses asshole assholes arsehole arseholes dumbass jackass fatass dick dicks dickhead dickheads
  cock cocks cocksucker cocksuckers pussy pussies tits titties titty boobs boobies penis penises vagina
  cum cumming cumshot cumslut jizz dildo dildos whore whores slut sluts slutty wank wanker wankers twat twats
  prick pricks piss pissed pissing bastard bastards sex sexy porn porno pornhub milf milfs hentai anal orgasm
  horny rape raped rapist fag fags retard retards retarded tranny kike spic hitler nazi nazis kkk
  fck fcking fuk fukin fking wtf stfu milfy blowjob handjob bollocks
  puta putas puto putos putinha putaria merda merdas caralho caralhos porra porras foda fodas fodase foder
  fodido fodida buceta bucetas boceta viado viados viadinho arrombado arrombada bosta bostas punheta punheteiro
  piroca pirocas boquete cuzao cuzinho cacete xoxota xereca piranha fdp pqp vsf krl vtnc
  mierda mierdas joder jodido jodida coño coños polla pollas gilipollas cabron cabrones cabrona pendejo pendejos
  pendeja verga vergas culero culeros maricon maricones hijueputa malparido
  cazzo cazzi stronzo stronza stronzi vaffanculo puttana puttane minchia coglione coglioni culo culos
  merde merdes putain putains connard connards connasse salope salopes encule encules couille couilles pute putes nique niquer
  scheisse scheiss scheiße scheiß arsch arschloch fotze fotzen hurensohn hure huren wichser ficken fick ficker schlampe nutte nutten
  сука суки мудак мудаки говно пидор пидоры пидорас жопа жопы залупа шлюха`
    .split(/\s+/)
    .filter(Boolean),
);
const STEMS = [
  /fuck|f[uv]ck|phuck|motherf|bullshit|horseshit|dipshit|nigg(?:a|er)|faggot|cunt(?!horpe)/,
  /^shit(?!ake|ennou)/,
  /^bitch/,
  /^ching(?:a|u?e|on)/,
  /ху[йеёяи]|пизд|^бля|^(?:за|вы|по|на|у|от|пере|про|съ|до|объ?)?[её]б(?:а|л|и|у|н|$)/,
  /ちんこ|ちんぽ|まんこ|うんこ|^くそ|クソ|ファック|セックス|(?:^|[^パ])チンコ|チンポ|マンコ|ウンコ/,
];
const DISGUISE = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i", "|": "i" };

// Without accents, but ñ stays: without it "coño" would be a cone.
const plain = (text) =>
  String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ñ/g, "\u0001")
    .normalize("NFD")
    .replace(/[\u0300-\u0307\u0309-\u036f]/g, "")
    .replace(/\u0001/g, "ñ")
    .normalize("NFC");
const dirty = (word) => WORDS.has(word) || STEMS.some((stem) => stem.test(word));
// "fuuuck" is one letter too many; two of them may be how the word is written.
const calm = (word) => word.replace(/(.)\1{2,}/gu, "$1");

function isRude(text) {
  const said = plain(text);
  const words = said.match(/[\p{L}\p{M}]+/gu) || [];
  if (words.some((word) => dirty(word) || dirty(calm(word)))) return true;
  // Numbers and signs in the place of letters, inside a word that has letters too.
  for (const chunk of said.match(/[^\s,;:/()[\]{}"&+-]+/gu) || []) {
    if (!/\p{L}/u.test(chunk)) continue;
    const word = calm([...chunk.replace(/[!.?]+$/, "")].map((c) => DISGUISE[c] ?? c).join("").replace(/[^\p{L}\p{M}]/gu, ""));
    if (dirty(word)) return true;
    if (/^[a-z]+[*#]+[a-z]+$/.test(chunk) && /^(?:f[*#]+(?:c?k)|s[*#]+t|b[*#]+(?:t?c)?h|c[*#]+nt|fu[*#]+k?|sh[*#]+t)(?:s|ing|er|ed)?$/.test(chunk)) return true;
  }
  // Letters one by one: "f u c k", "f.u.c.k".
  return (said.match(/(?<!\p{L})\p{L}(?:[\s._-]\p{L}){2,}(?!\p{L})/gu) || []).some((run) =>
    dirty(run.replace(/[\s._-]/g, "")),
  );
}

module.exports = { isRude };