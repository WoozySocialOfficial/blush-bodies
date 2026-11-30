import { mkdir, readFile, writeFile } from "node:fs/promises";

const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
const destination = new URL("../dist/privacy/", import.meta.url);

await mkdir(destination, { recursive: true });
await writeFile(new URL("index.html", destination), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Privacy policy | Blush Bodies Planner</title>
  <link rel="icon" href="/favicon.ico">
  <link rel="stylesheet" href="/policies.css">
</head>
<body>
  <main>
${readme.trim()}
  </main>
  <footer aria-label="Blush Bodies links">
    <a href="/support/">Support</a>
    <a href="/delete-account/">Delete your account</a>
    <a href="/">Open the planner</a>
  </footer>
</body>
</html>
`, "utf8");
