// Checks that the server at the given address serves every file in public/.
const fs = require("node:fs"),
  path = require("node:path");
const root = path.join(__dirname, "..", "public");
const origin = process.argv[2] || "http://127.0.0.1:8080";

(async () => {
  const files = fs
    .readdirSync(root, { recursive: true })
    .map((f) => f.replaceAll("\\", "/"))
    .filter(
      // Hidden files belong to the server and are never served.
      (f) =>
        !f.endsWith(".gz") &&
        !path.basename(f).startsWith(".") &&
        fs.statSync(path.join(root, f)).isFile(),
    );
  for (const file of files) {
    // fetch decompresses, so the served .gz is checked too.
    const response = await fetch(
      `${origin}/${file.split("/").map(encodeURIComponent).join("/")}`,
    );
    const body = Buffer.from(await response.arrayBuffer());
    if (!response.ok || !body.equals(fs.readFileSync(path.join(root, file))))
      throw new Error(`${file}: ${response.status}`);
  }
  console.log(`${files.length} files checked`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
