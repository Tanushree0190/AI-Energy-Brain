// Slab tariff: energy charge by slab + fixed charge, then tax on (energy + fixed).
export const DEFAULT_TARIFF = { s1: 100, r1: 4, s2: 100, r2: 6.5, r3: 8, fx: 50, tx: 9 };

export const num = (v, def, min = -Infinity, max = Infinity) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export function cleanTariff(t = {}) {
  const d = DEFAULT_TARIFF;
  return {
    s1: num(t.s1, d.s1, 0, 1e6), r1: num(t.r1, d.r1, 0, 1000),
    s2: num(t.s2, d.s2, 0, 1e6), r2: num(t.r2, d.r2, 0, 1000),
    r3: num(t.r3, d.r3, 0, 1000), fx: num(t.fx, d.fx, 0, 1e6), tx: num(t.tx, d.tx, 0, 100),
  };
}

export function bill(kwh, T = DEFAULT_TARIFF) {
  const k = Math.max(0, kwh);
  const a = Math.min(k, T.s1);
  const b = Math.min(Math.max(k - T.s1, 0), T.s2);
  const c = Math.max(k - T.s1 - T.s2, 0);
  const e = a * T.r1 + b * T.r2 + c * T.r3;
  const t = ((e + T.fx) * T.tx) / 100;
  return { e, fx: T.fx, t, tot: e + T.fx + t };
}
