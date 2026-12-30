const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  CardLettering = require("../src/core/card-lettering.js"),
  CustomArt = require("../src/core/custom-art.js"),
  SoftFill = require("../src/core/soft-fill.js");
const root = path.join(__dirname, "..");
const print = (set, ...effects) => ({ set, frame_effects: effects });

test("only the showcases of some sets have letters of their own", () => {
  assert.equal(CardLettering.of(print("pip", "inverted", "showcase"))[0].family, "Card Terminal");
  assert.equal(CardLettering.of(print("trk", "showcase")).length, 2);
  for (const other of [print("pip", "extendedart"), print("who"), { set: "who" }, print("neo", "showcase")])
    assert.deepEqual(CardLettering.of(other), []);
});

test("capitals are only for the letters that have no small ones", () => {
  const [comic] = CardLettering.of(print("spm", "showcase")),
    [terminal] = CardLettering.of(print("pip", "showcase"));
  assert.equal(CardLettering.inLetters("São Jorge", comic), "SÃO JORGE");
  assert.equal(CardLettering.inLetters("{T}: Add {G}.", comic.text), "{T}: ADD {G}.");
  assert.equal(CardLettering.inLetters("São Jorge", terminal), "São Jorge");
  assert.equal(CardLettering.inLetters("São Jorge", undefined), "São Jorge");
});

test("every font of an edition comes with the site, with its files and its credit", () => {
  const css = fs.readFileSync(path.join(root, "src/styles/custom-art.css"), "utf8"),
    readme = fs.readFileSync(path.join(root, "README.md"), "utf8"),
    sets = ["who", "spm", "msh", "tmt", "pip", "acr", "trk", "otp"];
  for (const { family, weight } of sets.flatMap((set) => CardLettering.of(print(set, "showcase")))) {
    const faces = css
      .split("@font-face")
      .filter((face) => face.includes(`"${family}"`) && face.includes(`font-weight: ${weight}`));
    assert.ok(faces.length, family);
    for (const face of faces)
      assert.ok(fs.existsSync(path.join(root, /url\(\/(fonts\/[^)]+)\)/.exec(face)[1])), family);
  }
  for (const name of [
    "Cabin",
    "Comic Relief",
    "Luckiest Guy",
    "Share Tech Mono",
    "Barlow",
    "Smooch Sans",
    "Bebas Neue",
    "Sancreek",
  ])
    assert.ok(readme.includes(name), name);
});

test("the usual letters are kept with what was written, and only with that", () => {
  assert.equal(CustomArt.cleanSide({ name: "Alfa", lettering: "standard" }).lettering, "standard");
  assert.equal(CustomArt.cleanSide({ name: "", text: "Voa", lettering: "standard" }).lettering, "standard");
  assert.equal("lettering" in CustomArt.cleanSide({ name: "Alfa", lettering: "gothic" }), false);
  assert.equal("lettering" in CustomArt.cleanSide({ photo: "a".repeat(40), name: "", lettering: "standard" }), false);
  assert.equal(
    CustomArt.cleanSide({ name: "A", second: { name: "B", lettering: "standard" } }).second.lettering,
    "standard",
  );
});

test("a hole is filled with the colours around it, and nothing else changes", () => {
  const w = 40,
    h = 24,
    at = (x, y) => (y * w + x) * 4,
    data = new Uint8ClampedArray(w * h * 4),
    hole = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = x >= 12 && x < 26 && y >= 8 && y < 16;
      hole[y * w + x] = inside ? 1 : 0;
      data.set(inside ? [255, 255, 255, 255] : [x * 4, 60, 90, 255], at(x, y));
    }
  const before = data.slice();
  SoftFill.fill(data, w, h, hole);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [red, green, blue, alpha] = data.subarray(at(x, y), at(x, y) + 4);
      if (!hole[y * w + x]) assert.deepEqual([red, green, blue, alpha], [...before.subarray(at(x, y), at(x, y) + 4)]);
      else {
        // From dark on the left to lighter on the right, as around it.
        assert.ok(Math.abs(red - x * 4) < 26, `${x},${y}: ${red}`);
        assert.deepEqual([green, blue, alpha], [60, 90, 255]);
      }
    }
});

test("the text can stay as printed on a card with a new name", () => {
  const kept = (side) => CustomArt.cleanSide(side).asPrinted;
  assert.equal(kept({ name: "Alfa", asPrinted: true }), true);
  assert.equal(kept({ name: "Alfa" }), undefined);
  // What the person wrote is what goes on the card.
  assert.equal(kept({ name: "Alfa", text: "Voa", asPrinted: true }), undefined);
  assert.equal(CustomArt.cleanSide({ name: "", asPrinted: true }), null);
});

test("the plate with the original name can be left out of a card with a new one", () => {
  const plateOf = (side) => CustomArt.cleanSide(side).plate;
  assert.equal(plateOf({ name: "Alfa", plate: false }), false);
  assert.equal(plateOf({ name: "Alfa" }), undefined);
  assert.equal(plateOf({ name: "Alfa", plate: true }), undefined);
  assert.equal(plateOf({ text: "Voa", plate: false }), undefined);
  assert.equal(CustomArt.cleanSide({ name: "", second: { name: "B", plate: false } }).second.plate, false);
});
