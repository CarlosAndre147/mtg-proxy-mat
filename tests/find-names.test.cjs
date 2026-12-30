const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  CustomArt = require("../src/core/custom-art.js"),
  source = require("./helpers/app-source.cjs");

const names = (card) => CustomArt.namesOf(card).map((n) => n.text);
const card = (name, own = {}) => ({
  name,
  printedName: name,
  english: { name },
  prints: [{}],
  printIndex: 0,
  ...own,
});

test("a card in English is found once", () => {
  assert.deepEqual(names(card("Sol Ring")), ["Sol Ring"]);
});

test("a translated card is found by the name on it and by the English one", () => {
  assert.deepEqual(names(card("Lightning Bolt", { printedName: "Raio" })), [
    "Raio",
    "Lightning Bolt",
  ]);
});

test("a name that is inside another does not count twice, accents or not", () => {
  assert.deepEqual(names(card("Seance", { printedName: "Séance" })), ["Séance"]);
  assert.deepEqual(names(card("Dragon", { printedName: "Dragon de Fogo" })), [
    "Dragon de Fogo",
  ]);
});

test("the other face, the name of the edition and the person's own are found too", () => {
  assert.deepEqual(
    CustomArt.namesOf(
      card("Delver of Secrets // Insectile Aberration", {
        printedName: "Pesquisador de Segredos // Aberração Insetoide",
      }),
    ),
    [
      { text: "Pesquisador de Segredos", side: 0 },
      { text: "Delver of Secrets", side: 0 },
      { text: "Aberração Insetoide", side: 1 },
      { text: "Insectile Aberration", side: 1 },
    ],
  );
  assert.deepEqual(
    names(
      card("Zilortha, Strength Incarnate", {
        prints: [{ flavor_name: "Godzilla, King of the Monsters" }],
      }),
    ),
    ["Godzilla, King of the Monsters", "Zilortha, Strength Incarnate"],
  );
  assert.deepEqual(names(card("Sol Ring", { customArt: [{ name: "Anel da Vó" }] })), [
    "Anel da Vó",
    "Sol Ring",
  ]);
});

test("the names stay out of the way of a screen reader and in their half of the card", () => {
  const node = () => ({
    className: "",
    attrs: {},
    vars: {},
    classes: new Set(),
    style: {},
    setAttribute(key, value) {
      this.attrs[key] = value;
    },
    replaceChildren(...children) {
      this.children = children;
    },
  });
  const make = () => {
    const el = node();
    el.style.setProperty = (key, value) => (el.vars[key] = value);
    el.classList = { toggle: (name, on) => on && el.classes.add(name) };
    return el;
  };
  const start = source.indexOf("function fillFindNames"),
    code = source.slice(start, source.indexOf("function makeTile", start)),
    context = vm.createContext({ CustomArt, document: { createElement: make } });
  vm.runInContext(code, context);
  const split = card("Fire // Ice", { printedName: "火 // 氷", rotated: true }),
    layer = context.fillFindNames(node(), split);
  assert.equal(layer.attrs["aria-hidden"], "true");
  assert.deepEqual(
    layer.children.map((n) => [n.textContent, n.vars["--letters"], n.classes.has("on-second")]),
    [
      ["火", 2, false],
      ["Fire", 4, false],
      ["氷", 2, true],
      ["Ice", 3, true],
    ],
  );
  // On a sheet each face has its own place.
  assert.deepEqual(
    context.fillFindNames(node(), split, 1).children.map((n) => n.textContent),
    ["氷", "Ice"],
  );
});

test("the names can be selected, or Safari would not find them", () => {
  const styles = path.join(__dirname, "../src/styles"),
    css = fs.readFileSync(path.join(styles, "cards.css"), "utf8"),
    [rule] = css.match(/\.find-names \{[^}]*\}/);
  assert.match(rule, /color: transparent/);
  assert.match(rule, /pointer-events: none/);
  assert.doesNotMatch(rule, /user-select|visibility|display: none/);
});

test("the browser says which card it stopped at, and only that one is marked", () => {
  const classes = () => {
    const all = new Set();
    return { add: (name) => all.add(name), remove: (name) => all.delete(name), has: (name) => all.has(name) };
  };
  const listeners = {},
    tile = () => {
      const place = { classList: classes() },
        layer = { isConnected: true, hidden: null, setAttribute: (_, value) => (layer.hidden = value) };
      layer.closest = (what) => (what === ".find-names" ? layer : place);
      return { place, layer };
    };
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../src/ui/page-find.js"), "utf8"),
    vm.createContext({ document: { addEventListener: (type, run) => (listeners[type] = run) } }),
  );
  const [first, second] = [tile(), tile()];
  listeners.beforematch({ target: first.layer });
  assert.ok(first.place.classList.has("is-found"));
  listeners.beforematch({ target: second.layer });
  assert.ok(!first.place.classList.has("is-found"));
  // Hidden again, so that the browser tells when it comes back to it.
  assert.equal(first.layer.hidden, "until-found");
  assert.ok(second.place.classList.has("is-found"));
  listeners.pointerdown();
  assert.ok(!second.place.classList.has("is-found"));
});
