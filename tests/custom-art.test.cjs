const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  vm = require("node:vm"),
  source = require("./helpers/app-source.cjs"),
  core = require("../src/core/core.js"),
  CustomArt = require("../src/core/custom-art.js");

const PHOTO = "a".repeat(40),
  HALF = "c".repeat(40),
  side = (own) => ({ photo: "", fit: "art", x: 0.5, y: 0.5, zoom: 1, name: "", ...own });
// What is kept from one realm of the tests compares by its text.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a side is kept with a picture, a name or a text of its own", () => {
  assert.equal(CustomArt.clean([side({})]), undefined);
  assert.equal(CustomArt.clean([side({ name: "DIO" })])[0].name, "DIO");
  assert.equal(CustomArt.clean([side({ text: "{T}: Draw." })])[0].text, "{T}: Draw.");
  // An empty box on purpose is not the same as the printed one.
  assert.equal(CustomArt.clean([side({ flavor: "" })])[0].flavor, "");
  assert.ok(!("text" in CustomArt.clean([side({ name: "DIO" })])[0]));
  // The credit goes the same way: another artist, or none.
  assert.equal(CustomArt.clean([side({ artist: "  Ana   Lima " })])[0].artist, "Ana Lima");
  assert.equal(CustomArt.clean([side({ artist: "" })])[0].artist, "");
  assert.ok(!("artist" in CustomArt.clean([side({ name: "DIO", artist: 7 })])[0]));
  // The back alone keeps its place.
  assert.deepEqual(CustomArt.clean([null, side({ name: "Fly" })])[0], null);
});

test("what comes in a file is checked", () => {
  const [kept] = CustomArt.clean([
    { photo: "../x", fit: "?", x: 7, y: "a", zoom: 99, name: 5, text: "a\r\nb".padEnd(5000, "x"), flavor: {} },
  ]);
  assert.equal(kept.photo, "");
  assert.equal(kept.fit, "art");
  assert.equal(kept.x, 1);
  assert.equal(kept.y, 0.5);
  assert.equal(kept.zoom, CustomArt.MAX_ZOOM);
  assert.equal(kept.name, "");
  assert.equal(kept.text.length, CustomArt.MAX_TEXT);
  assert.ok(kept.text.startsWith("a\nb"));
  assert.ok(!("flavor" in kept));
});

test("the other half of a card may have a picture of its own", () => {
  const OTHER = "b".repeat(40),
    second = { name: "", photo: OTHER, x: 0.2, y: 2, zoom: 3 },
    [kept] = CustomArt.clean([side({ photo: PHOTO, second })]);
  assert.deepEqual(kept.second, { name: "", photo: OTHER, x: 0.2, y: 1, zoom: 3 });
  assert.deepEqual(CustomArt.photosOf([kept, null]), [PHOTO, OTHER]);
  // It is enough for a card to be the person's.
  assert.equal(CustomArt.clean([side({ second })])[0].second.photo, OTHER);
  assert.deepEqual(CustomArt.photosOf(CustomArt.clean([side({ second })])), [OTHER]);
  // A picture over the whole card leaves no place for it.
  assert.ok(!("second" in CustomArt.clean([side({ photo: PHOTO, fit: "card", second })])[0]));
  // Nor does one picture for both halves, which takes a picture to be so.
  const [both] = CustomArt.clean([side({ photo: PHOTO, fit: "both", second: { ...second, name: "Ice" } })]);
  assert.equal(both.fit, "both");
  assert.deepEqual(both.second, { name: "Ice" });
  assert.equal(CustomArt.clean([side({ fit: "both", second })])[0].fit, "art");
  // One with words alone is kept as it always was.
  assert.deepEqual(CustomArt.clean([side({ second: { name: "Ice", photo: "../x", x: 1 } })])[0].second, { name: "Ice" });
  assert.equal(CustomArt.clean([side({ second: { name: "", x: 0.3 } })]), undefined);
});

const print = {
  id: "11111111-1111-4111-8111-111111111111",
  set: "abc",
  collector_number: "1",
  lang: "en",
  name: "Card",
};
const card = (customArt) => ({
  name: "Card",
  qty: 1,
  section: "mainboard",
  lang: "en",
  english: print,
  prints: [print],
  printIndex: 0,
  faces: ["x.jpg"],
  customArt,
});
const decks = [
  {
    id: "d",
    title: "Deck",
    selected: true,
    cards: [
      card(CustomArt.clean([side({ photo: PHOTO, name: "Secret name", text: "Secret text", artist: "Secret artist", stats: "77/88" })])),
      card(undefined),
      card(CustomArt.clean([side({ flavor: "Secret flavor" })])),
      card(CustomArt.clean([side({ second: { name: "Secret half", photo: HALF, x: 0.1, y: 0.2, zoom: 2 } })])),
    ],
  },
];

test("a power, a toughness or a loyalty is kept as it can be written", () => {
  const kept = (stats, own) => CustomArt.clean([side({ ...own, stats })])?.[0].stats;
  // It is enough for a card to be the person's.
  assert.equal(kept("5/5"), "5/5");
  assert.equal(kept("7"), "7");
  assert.equal(kept(" x / 1+★ "), "X/1+*");
  assert.equal(kept("3.5/0.5"), "3½/½");
  assert.equal(kept("−1/123456789"), "-1/12345");
  for (const wrong of ["", "/", "5/", "1/2/3", "<b>", 5, null]) assert.equal(kept(wrong), undefined);
  assert.ok(!("stats" in CustomArt.clean([side({ name: "DIO", stats: "/" })])[0]));
  // Alone it asks for no other letters, and the second half has its own.
  const [both] = CustomArt.clean([side({ stats: "2/2", lettering: "standard", second: { name: "", stats: "9/9" } })]);
  assert.ok(!("lettering" in both));
  assert.deepEqual(both.second, { name: "", stats: "9/9" });
  // A picture over the whole card covers the number.
  assert.equal(CustomArt.clean([side({ fit: "card", stats: "5/5" })]), undefined);
  assert.notEqual(
    CustomArt.mark({ customArt: [side({ stats: "5/5" })] }),
    CustomArt.mark({ customArt: [side({ stats: "5/6" })] }),
  );
});

test("the printed number is known on each side that has one", () => {
  const { statsOf } = CustomArt;
  assert.deepEqual(statsOf({ power: "1+*", toughness: "3.5" }), { kind: "power", text: "1+*/3½" });
  assert.deepEqual(statsOf({ loyalty: "X" }), { kind: "loyalty", text: "X" });
  const battle = { card_faces: [{ defense: "6" }, { power: "8", toughness: "8" }] };
  assert.deepEqual(statsOf(battle), { kind: "defense", text: "6" });
  assert.deepEqual(statsOf(battle, 1), { kind: "power", text: "8/8" });
  assert.equal(statsOf({ card_faces: [{ power: "4", toughness: "3" }, {}] }, 1), null);
  assert.equal(statsOf({}), null);
  assert.equal(statsOf({ power: "*²", toughness: "*²" }), null);
  assert.equal(statsOf({ power: "?", toughness: "?" }), null);
});

test("links and the account never get what the person made", () => {
  const text = JSON.stringify(core.portableSession(decks, {}));
  assert.doesNotMatch(text, /customArt|Secret|77.88|aaaaaaaa|cccccccc/);
});

test("a deck file takes the pictures and texts, and gives them back", async () => {
  const start = source.indexOf("const CustomArtDecks = (() => {"),
    picture = "data:image/webp;base64,AAAA";
  const context = vm.createContext({
    CustomArt,
    createLimiter: () => (job) => job(),
    ArtPhotos: { get: async () => picture },
    FileReader: class {
      readAsDataURL(blob) {
        this.result = blob;
        this.onload();
      }
    },
  });
  vm.runInContext(source.slice(start, source.indexOf("\n})();", start) + 6) + ";globalThis.api = CustomArtDecks;", context);
  const file = plain(await context.api.pack(core.portableSession(decks, {}), decks));
  assert.deepEqual(file.photos, { [PHOTO]: picture, [HALF]: picture });
  const { photos, sides } = context.api.unpack(file);
  assert.deepEqual(plain([...photos]), [
    [PHOTO, picture],
    [HALF, picture],
  ]);
  assert.deepEqual(
    plain(sides[0].map((art) => art || null)),
    plain(decks[0].cards.map((c) => c.customArt || null)),
  );
  const strange = { photos: { x: picture, [PHOTO]: "https://example.com/a.png" }, decks: [{ cards: [{}] }] };
  assert.equal(context.api.unpack(strange).photos.size, 0);
});

test("the scan without its words is made once for each set of words", () => {
  const released = [],
    context = { releaseImage: (canvas) => canvas && released.push(canvas) };
  vm.runInNewContext(
    source.slice(source.indexOf("function bareScans"), source.indexOf("// One image of a card with the words")) +
      ";scans = bareScans(2);",
    context,
  );
  const { scans } = context;
  let made = 0;
  const get = (key) => scans.get(key, () => (made++, { canvas: key }));
  assert.equal(get("name"), get("name"));
  get("text");
  assert.equal(made, 2);
  // Those used last stay, and the memory of the others is given back.
  get("name");
  get("both");
  assert.deepEqual(released, ["text"]);
  get("name");
  assert.equal(made, 3);
  // A frame that is not known is not looked at again either.
  assert.equal(scans.get("odd", () => null), null);
  assert.equal(scans.get("odd", () => assert.fail("asked twice")), null);
  scans.clear();
  assert.deepEqual(released.sort(), ["both", "name", "text"]);
});
