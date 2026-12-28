// Writes into core/molds-showcase.js, as text, so that the rest of it stays as it was.

const written = (value) => {
  if (Array.isArray(value)) return `[${value.map(written).join(", ")}]`;
  if (value && typeof value === "object")
    return `{ ${Object.entries(value)
      .map(([key, own]) => `${/^[a-z]\w*$/i.test(key) ? key : JSON.stringify(key)}: ${written(own)}`)
      .join(", ")} }`;
  return JSON.stringify(value);
};

const END = "\n  };\n  // The scans of one set lie alike";

// The file with one more mold after the others.
export function addEntry(source, name, entry) {
  if (!source.includes(END)) throw Error("The list of molds does not end where it used to");
  if (source.includes(`"${name}":`)) throw Error(`There is a mold called ${name} already`);
  return source.replace(END, () => `\n    ${JSON.stringify(name)}: ${written(entry)},${END}`);
}

// The file with one more set for a mold it has.
export function addSet(source, name, set) {
  const place = new RegExp(`("${name}": \\{\\s*sets: \\[)([^\\]]*)\\]`);
  if (!place.test(source)) throw Error(`There is no mold called ${name}`);
  return source.replace(place, (all, start, sets) => (sets.includes(`"${set}"`) ? all : `${start}${sets}, "${set}"]`));
}
