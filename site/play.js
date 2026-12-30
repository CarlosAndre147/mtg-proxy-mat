/* The pages of the ways to play (site/play.cjs). A deck goes in the field (core/deck-field.js)
 * or is one of those already in this browser. Once it is known to be there, the table before
 * its game opens (src/play/lobby.js). */
(() => {
  "use strict";
  const form = document.getElementById("play-start");
  if (!form) return;
  const { tag, text: WORDS } = JSON.parse(document.getElementById("play-words").textContent),
    { mode, home } = form.dataset,
    plural = new Intl.PluralRules(tag);
  const say = (key, values = {}) => (WORDS[key] || "").replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all),
    many = (key, n) => say(WORDS[`${key}.${plural.select(n)}`] ? `${key}.${plural.select(n)}` : `${key}.other`, { n });

  /* ---- The decks that are already here ---- */

  // Those on the table, as it was last saved (core/persistence.js). They are only read, and
  // the base is not even opened where there was never a table.
  async function onTable() {
    let has = 0;
    try {
      has = Number(localStorage.getItem("proxy-mat-has-decks"));
    } catch {}
    if (!has) return [];
    const saved = await new Promise((resolve, reject) => {
      const open = indexedDB.open("proxy-mat");
      open.onupgradeneeded = () => open.transaction.abort();
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result,
          asked = db.transaction("state").objectStore("state").get("current");
        asked.onsuccess = () => (db.close(), resolve(asked.result?.value));
        asked.onerror = () => (db.close(), reject(asked.error));
      };
    });
    const { decks = [], activeId } = saved || {};
    return decks
      .map(PlayDecks.face)
      .filter(({ count }) => count)
      .sort((a, b) => (b.id === activeId) - (a.id === activeId));
  }
  // Together the two lists fill one row, whatever they have: up to two decks go under the
  // field, beside the picture, and more than that take the whole width (play.css).
  const MOST = 4,
    BESIDE = 2;
  function list(name, decks, most) {
    const box = document.querySelector(`[data-kept="${name}"]`),
      [head, lines] = box.children,
      more = head.lastElementChild;
    box.hidden = !decks.length;
    box.style.setProperty("--decks", Math.min(decks.length, most));
    lines.replaceChildren(
      ...decks.map((deck, i) => {
        const line = document.createElement("li"),
          link = document.createElement("a"),
          art = document.createElement("span"),
          about = document.createElement("span");
        line.hidden = i >= most;
        link.href = home + Loads.addressOf({ id: deck.id, play: mode });
        if (deck.art) {
          const image = Object.assign(new Image(), { alt: "", src: deck.art });
          image.addEventListener("error", () => image.remove());
          art.append(image);
        }
        about.append(
          Object.assign(document.createElement("b"), { textContent: deck.title }),
          Object.assign(document.createElement("small"), { textContent: many("imp.cards", deck.count) }),
        );
        link.append(art, about);
        line.append(link);
        return line;
      }),
    );
    more.hidden = decks.length <= most;
    more.textContent = say("precons.more", { n: decks.length - most });
    more.onclick = () => {
      for (const line of lines.children) line.hidden = false;
      more.hidden = true;
      box.parentElement.classList.add("is-open");
      lines.children[most].firstElementChild.focus();
    };
  }
  async function listKept() {
    const [mine, recent] = await Promise.all([onTable().catch(() => []), PlayDecks.list()]),
      box = document.querySelector(".play-kept"),
      ofMine = Math.min(mine.length, Math.max(MOST / 2, MOST - recent.length));
    list("mine", mine, ofMine);
    list("recent", recent, MOST - ofMine);
    box.hidden = !mine.length && !recent.length;
    box.classList.remove("is-open");
    box.classList.toggle("is-wide", mine.length + recent.length > BESIDE);
    asked.fit();
  }

  /* ---- The field ---- */

  // The words for what went wrong are already in the page, in the slip of the loads.
  const word = (key) =>
      WORDS[key] || document.querySelector(`#loads [data-i18n="${CSS.escape(key || "")}"]`)?.textContent,
    kept = document.querySelector(".play-kept"),
    asked = DeckField(form, {
      say,
      many,
      word,
      mode: () => mode,
      home: () => home,
      // It is a line shorter when there are decks between it and the end of the picture.
      least: () => (kept.hidden || kept.classList.contains("is-wide") ? 3 : 2),
      // From here on it is told in the corner, like any other on its way.
      found: (id) => (location.href = home + Loads.addressOf(Loads.change(id, { isSeen: false }))),
    });
  listKept();

  // Who goes to another page before the deck comes has given up on it.
  addEventListener("pagehide", () => asked.isAsking() && asked.stop());
  // Back with the button of the browser, the page is as it was left.
  addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    asked.show();
    listKept();
  });
})();
