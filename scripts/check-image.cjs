// Confere que o servidor no endereço dado entrega cada arquivo de public/.
const fs = require("node:fs"),
  path = require("node:path");
const root = path.join(__dirname, "..", "public");
const origin = process.argv[2] || "http://127.0.0.1:8080";

(async () => {
  const files = fs
    .readdirSync(root, { recursive: true })
    .map((f) => f.replaceAll("\\", "/"))
    .filter(
      // Arquivo oculto é do próprio servidor e não sai pela porta.
      (f) =>
        !f.endsWith(".gz") &&
        !path.basename(f).startsWith(".") &&
        fs.statSync(path.join(root, f)).isFile(),
    );
  for (const file of files) {
    // O fetch descompacta, então o .gz servido também é conferido.
    const response = await fetch(
      `${origin}/${file.split("/").map(encodeURIComponent).join("/")}`,
    );
    const body = Buffer.from(await response.arrayBuffer());
    if (!response.ok || !body.equals(fs.readFileSync(path.join(root, file))))
      throw new Error(`${file}: ${response.status}`);
  }
  console.log(`${files.length} arquivos conferidos`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
