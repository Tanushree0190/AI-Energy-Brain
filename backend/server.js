import express from "express";
import cors from "cors";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { cfg } from "./config.js";
import { initDb, db } from "./db.js";
import readings from "./routes/readings.js";
import features from "./routes/features.js";
import payments from "./routes/payments.js";
import ml from "./routes/ml.js";
import { seedIfNeeded } from "./routes/common.js";

// Helps MongoDB Atlas (mongodb+srv) resolve on networks with flaky DNS. Harmless otherwise.
try { dns.setServers(["8.8.8.8", "8.8.4.4"]); } catch { /* ignore */ }

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { req.rawBody = buf.toString("utf8"); } }));

app.get("/api/health", (req, res) => res.json({ status: "OK", message: "AI Energy Brain API is running", database: db.name, paymentMode: cfg.payment.mode }));
app.get("/api", (req, res) => res.json({ message: "Welcome to AI Energy Brain Backend" }));
app.use("/api", readings);
app.use("/api", features);
app.use("/api", payments);
app.use("/api", ml);

// The complete web app (no build step): http://localhost:PORT/  — regenerate with `npm run webapp` after editing frontend/.
const publicDir = path.join(cfg.rootDir, "public");
if (fs.existsSync(path.join(publicDir, "index.html"))) app.use(express.static(publicDir));

app.use("/api", (req, res) => res.status(404).json({ message: `No such endpoint: ${req.method} ${req.originalUrl}` }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err instanceof SyntaxError ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? "Server error: " + err.message : err.message });
});

async function start() {
  await initDb();
  await seedIfNeeded();
  app.listen(cfg.port, () => console.log(`AI Energy Brain running → open http://localhost:${cfg.port}   (payments: ${cfg.payment.mode})`));
}
start().catch((e) => { console.error("Server startup error:", e.message); process.exit(1); });
