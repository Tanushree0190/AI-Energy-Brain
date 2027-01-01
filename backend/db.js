// Small storage layer used by every feature.
// Two interchangeable drivers: MongoDB (your existing Atlas/local database) and a local JSON file.
// Documents always carry a string `id` and an ISO `createdAt`.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { cfg } from "./config.js";

const uid = () => crypto.randomUUID();
const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const iso = (v) => { const d = new Date(v); return Number.isNaN(+d) ? new Date().toISOString() : d.toISOString(); };

function matches(doc, filter) {
  return Object.entries(filter || {}).every(([k, v]) => doc[k] === v);
}
function sorter(sort) {
  if (!sort) return null;
  const [[key, dir]] = Object.entries(sort);
  return (a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (dir < 0 ? -1 : 1);
}

class FileDriver {
  constructor(dir) {
    this.name = "file";
    this.file = path.join(dir, "db.json");
    this.data = {};
    this.queue = Promise.resolve();
  }
  async init() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (fs.existsSync(this.file)) {
      try { this.data = JSON.parse(fs.readFileSync(this.file, "utf8")) || {}; }
      catch { fs.copyFileSync(this.file, this.file + ".corrupt-" + Date.now()); this.data = {}; }
    }
  }
  col(n) { return (this.data[n] ||= []); }
  save() {
    const tmp = this.file + ".tmp";
    this.queue = this.queue.then(() => {
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    });
    return this.queue;
  }
  prep(doc) { return { ...doc, id: doc.id || uid(), createdAt: iso(doc.createdAt ?? Date.now()) }; }
  async insert(col, doc) { const d = this.prep(doc); this.col(col).push(d); await this.save(); return clone(d); }
  async insertMany(col, docs) { const ds = docs.map((d) => this.prep(d)); this.col(col).push(...ds); await this.save(); return clone(ds); }
  async find(col, filter = {}, { sort, limit } = {}) {
    let r = this.col(col).filter((d) => matches(d, filter));
    const s = sorter(sort); if (s) r = [...r].sort(s);
    if (limit) r = r.slice(0, limit);
    return clone(r);
  }
  async findOne(col, filter) { return (await this.find(col, filter, { limit: 1 }))[0] || null; }
  async get(col, id) { return this.findOne(col, { id }); }
  async update(col, id, patch) {
    const d = this.col(col).find((x) => x.id === id);
    if (!d) return null;
    Object.assign(d, patch); await this.save(); return clone(d);
  }
  async upsert(col, filter, doc) {
    const d = this.col(col).find((x) => matches(x, filter));
    if (d) { Object.assign(d, doc); await this.save(); return clone(d); }
    return this.insert(col, { ...filter, ...doc });
  }
  async remove(col, id) {
    const a = this.col(col), i = a.findIndex((x) => x.id === id);
    if (i < 0) return false; a.splice(i, 1); await this.save(); return true;
  }
  async removeWhere(col, filter = {}) {
    const a = this.col(col), keep = a.filter((d) => !matches(d, filter)), n = a.length - keep.length;
    this.data[col] = keep; await this.save(); return n;
  }
  async count(col, filter = {}) { return this.col(col).filter((d) => matches(d, filter)).length; }
}

class MongoDriver {
  constructor(mongoose) { this.name = "mongo"; this.mongoose = mongoose; }
  c(n) { return this.mongoose.connection.db.collection(n); }
  out(d) {
    if (!d) return d;
    const { _id, ...rest } = d;
    return { ...rest, id: rest.id || String(_id), createdAt: rest.createdAt ? iso(rest.createdAt) : new Date().toISOString() };
  }
  prep(doc) { return { ...doc, id: doc.id || uid(), createdAt: iso(doc.createdAt ?? Date.now()) }; }
  idFilter(id) {
    const { ObjectId } = this.mongoose.mongo;
    return { $or: [{ id }, ...(ObjectId.isValid(id) && String(id).length === 24 ? [{ _id: new ObjectId(id) }] : [])] };
  }
  async insert(col, doc) { const d = this.prep(doc); await this.c(col).insertOne({ ...d }); return clone(d); }
  async insertMany(col, docs) { const ds = docs.map((d) => this.prep(d)); if (ds.length) await this.c(col).insertMany(ds.map((d) => ({ ...d }))); return clone(ds); }
  async find(col, filter = {}, { sort, limit } = {}) {
    let cur = this.c(col).find(filter);
    if (sort) cur = cur.sort(sort);
    if (limit) cur = cur.limit(limit);
    return (await cur.toArray()).map((d) => this.out(d));
  }
  async findOne(col, filter) { return (await this.find(col, filter, { limit: 1 }))[0] || null; }
  async get(col, id) { return this.out(await this.c(col).findOne(this.idFilter(id))); }
  async update(col, id, patch) {
    await this.c(col).updateOne(this.idFilter(id), { $set: patch });
    return this.get(col, id);
  }
  async upsert(col, filter, doc) {
    const ex = await this.c(col).findOne(filter);
    if (ex) { await this.c(col).updateOne({ _id: ex._id }, { $set: doc }); return this.out({ ...ex, ...doc }); }
    return this.insert(col, { ...filter, ...doc });
  }
  async remove(col, id) { return (await this.c(col).deleteOne(this.idFilter(id))).deletedCount > 0; }
  async removeWhere(col, filter = {}) { return (await this.c(col).deleteMany(filter)).deletedCount; }
  async count(col, filter = {}) { return this.c(col).countDocuments(filter); }
}

let driver = null;

export async function initDb() {
  const want = cfg.dbDriver;
  if (want !== "file" && cfg.mongoUri) {
    try {
      const mongoose = (await import("mongoose")).default;
      await mongoose.connect(cfg.mongoUri, { serverSelectionTimeoutMS: 8000 });
      driver = new MongoDriver(mongoose);
      console.log("Database: MongoDB connected");
      return driver;
    } catch (e) {
      if (want === "mongo") throw e;
      console.warn("MongoDB not reachable (" + e.message + "). Falling back to the local file database.");
    }
  } else if (want === "mongo") {
    throw new Error("DB_DRIVER=mongo but MONGODB_URI is empty");
  }
  const f = new FileDriver(cfg.dataDir);
  await f.init();
  driver = f;
  console.log("Database: local JSON file at " + f.file);
  return driver;
}

const d = () => { if (!driver) throw new Error("Database not initialised"); return driver; };
export const db = {
  get name() { return d().name; },
  insert: (...a) => d().insert(...a),
  insertMany: (...a) => d().insertMany(...a),
  find: (...a) => d().find(...a),
  findOne: (...a) => d().findOne(...a),
  get: (...a) => d().get(...a),
  update: (...a) => d().update(...a),
  upsert: (...a) => d().upsert(...a),
  remove: (...a) => d().remove(...a),
  removeWhere: (...a) => d().removeWhere(...a),
  count: (...a) => d().count(...a),
  async getConfig(key, fallback) { const r = await d().findOne("configs", { key }); return r ? r.value : fallback; },
  async setConfig(key, value) { await d().upsert("configs", { key }, { value }); return value; },
};
export const _FileDriver = FileDriver; // exported for tests
