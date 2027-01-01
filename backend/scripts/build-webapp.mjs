// Copies the frontend into backend/public so `npm start` serves the whole app on one port, with no Vite needed.
// Chart.js is loaded from a CDN through an import map (internet required for the charts).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fe = path.join(root, "..", "frontend");
const out = path.join(root, "public");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "src"), { recursive: true });
for (const f of fs.readdirSync(path.join(fe, "src"))) fs.copyFileSync(path.join(fe, "src", f), path.join(out, "src", f));
const map = { imports: { "chart.js/auto": "https://cdn.jsdelivr.net/npm/chart.js@4.4.7/auto/+esm" } };
const html = fs.readFileSync(path.join(fe, "index.html"), "utf8").replace("<head>", `<head>\n<script type="importmap">${JSON.stringify(map)}</script>`);
fs.writeFileSync(path.join(out, "index.html"), html);
console.log("Web app written to backend/public");
