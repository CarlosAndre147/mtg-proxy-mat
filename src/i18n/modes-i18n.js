/* The words of the sheet where somebody chooses who to play against. Each way of playing has
 * a file of its own, which joins the texts in the same way and comes with it. */
globalThis.joinWords = (words) => {
  const join = () => {
    for (const [code, texts] of Object.entries(words)) {
      const table = STRINGS[code] || globalThis.LOCALES?.[code];
      if (table) Object.assign(table, texts);
    }
  };
  join();
  // Before anybody writes again in the new language.
  globalThis.document?.addEventListener("uilangchange", join, true);
};
joinWords({
  en: {
    "modes.against": "Who you play against",
    "modes.race": "Race",
    "modes.horde": "Zombie horde",
  },
  pt: {
    "modes.against": "Contra quem",
    "modes.race": "Corrida",
    "modes.horde": "Horda de zumbis",
  },
  de: {
    "modes.against": "Gegen wen du spielst",
    "modes.race": "Wettlauf",
    "modes.horde": "Zombiehorde",
  },
  es: {
    "modes.against": "Contra quién juegas",
    "modes.race": "Carrera",
    "modes.horde": "Horda de zombis",
  },
  fr: {
    "modes.against": "Contre qui vous jouez",
    "modes.race": "Course",
    "modes.horde": "Horde de zombies",
  },
  it: {
    "modes.against": "Contro chi giochi",
    "modes.race": "Corsa",
    "modes.horde": "Orda di zombie",
  },
  ja: {
    "modes.against": "対戦相手",
    "modes.race": "レース",
    "modes.horde": "ゾンビの群れ",
  },
  ru: {
    "modes.against": "Против кого вы играете",
    "modes.race": "Гонка",
    "modes.horde": "Орда зомби",
  },
});
