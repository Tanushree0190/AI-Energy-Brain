// Offline payment points: live look-up of real places from OpenStreetMap (Nominatim + Overpass), cached.
import { cfg } from "../config.js";
import { db } from "../db.js";
import { discomsFor, norm } from "./providers.js";
import { guidance } from "./ai.js";
import { HttpError } from "./payments.js";

const H = { "User-Agent": cfg.geoUserAgent, Accept: "application/json" };
const rad = (d) => (d * Math.PI) / 180;
export function km(a, b, c, d) {
  const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
const esc = (s) => s.replace(/[\\"]/g, "").replace(/[.*+?^${}()|[\]]/g, "\\$&");

export async function geocode(city, state, country) {
  const q = [city, state, country].filter(Boolean).join(", ");
  const res = await fetch(`${cfg.nominatimUrl}/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, { headers: H, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error("geocoder " + res.status);
  const j = await res.json();
  if (!j.length) return null;
  const lat = +j[0].lat, lon = +j[0].lon, bb = (j[0].boundingbox || []).map(Number);
  // keep the search box city-sized (±0.2°) even if the geocoder returns a whole district
  const lim = (v, c) => Math.min(Math.max(v, c - 0.2), c + 0.2);
  const box = bb.length === 4 ? [lim(bb[0], lat), lim(bb[2], lon), lim(bb[1], lat), lim(bb[3], lon)] : [lat - 0.1, lon - 0.1, lat + 0.1, lon + 0.1];
  return { lat, lon, name: j[0].display_name, box };
}

export function overpassQuery(box, names) {
  const bb = box.join(","), re = names.map(esc).join("|");
  return `[out:json][timeout:25];(
nwr["name"~"${re}",i]["office"](${bb});
nwr["name"~"${re}",i]["amenity"](${bb});
nwr["operator"~"${re}",i](${bb});
nwr["amenity"="post_office"](${bb});
nwr["amenity"="bank"]["name"](${bb});
);out center tags 150;`;
}

export function classify(tags, nameRe) {
  const hay = `${tags.name || ""} ${tags.operator || ""} ${tags.brand || ""}`;
  if (nameRe.test(hay) && tags.amenity !== "bank") return "electricity_office";
  if (tags.amenity === "post_office") return "post_office";
  if (tags.amenity === "bank") return "bank";
  return "other";
}

export function toPlace(el, center, nameRe) {
  const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  const addr = [t["addr:housename"], t["addr:housenumber"], t["addr:street"], t["addr:suburb"], t["addr:city"], t["addr:postcode"]].filter(Boolean).join(", ");
  return {
    id: `osm-${el.type}-${el.id}`, name: t.name || t.operator || "Unnamed", category: classify(t, nameRe), address: addr || null,
    phone: t.phone || t["contact:phone"] || null, openingHours: t.opening_hours || null, lat, lon,
    distanceKm: Math.round(km(center.lat, center.lon, lat, lon) * 10) / 10,
    mapUrl: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`,
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`, source: "OpenStreetMap",
  };
}

async function overpass(q) {
  const res = await fetch(cfg.overpassUrl, { method: "POST", headers: { ...H, "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error("overpass " + res.status);
  return (await res.json()).elements || [];
}

export async function findPayPoints({ country, state, city }) {
  country = String(country || "").trim(); state = String(state || "").trim(); city = String(city || "").trim();
  if (!country || !city) throw new HttpError(400, "Enter at least your country and city.");
  const discoms = discomsFor(country, state, city);
  const key = `loc:${norm(country)}|${norm(state)}|${norm(city)}`;
  const cached = await db.findOne("geocache", { key });
  const fresh = cached && Date.now() - new Date(cached.createdAt).getTime() < cfg.locationCacheHours * 3600e3;
  let places = [], center = null, warnings = [];
  if (fresh) ({ places, center } = cached.value);
  else {
    try {
      center = await geocode(city, state, country);
      if (!center) warnings.push("The place could not be found on the map. Check the spelling of the city.");
      else {
        const names = [...(discoms.exact.length ? discoms.exact : discoms.list).map((d) => d.replace(/\(.*?\)/g, "").trim()), "electricity", "electric supply", "power distribution", "power supply", "vidyut", "bijli", "utility"];
        const nameRe = new RegExp(names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
        const els = await overpass(overpassQuery(center.box, names));
        const seen = new Set();
        places = els.map((e) => toPlace(e, center, nameRe)).filter((p) => p && !seen.has(p.id) && seen.add(p.id));
        const rank = { electricity_office: 0, post_office: 1, bank: 2, other: 3 };
        places.sort((a, b) => rank[a.category] - rank[b.category] || a.distanceKm - b.distanceKm);
        const cap = { electricity_office: 30, post_office: 10, bank: 10, other: 5 }, cnt = {};
        places = places.filter((p) => (cnt[p.category] = (cnt[p.category] || 0) + 1) <= cap[p.category]);
        await db.upsert("geocache", { key }, { value: { places, center } });
      }
    } catch (e) {
      warnings.push("Live map lookup is unavailable right now (" + e.message + "). Showing provider information only.");
    }
  }
  const g = await guidance({ country, state, city, discoms, places });
  return {
    query: { country, state, city }, center: center ? { lat: center.lat, lon: center.lon, name: center.name } : null,
    discoms, places, guidance: g.text, guidanceBy: g.by, warnings,
    disclaimer: "Places come from OpenStreetMap volunteers and may be incomplete or out of date. Confirm timings and accepted payment modes with the provider before you travel.",
  };
}

// Coordinates -> country / state / city (used by the "Use my location" buttons and IoT device locations).
export async function reverseGeocode(latIn, lonIn) {
  const lat = Number(latIn), lon = Number(lonIn);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new HttpError(400, "Latitude/longitude are not valid.");
  const key = `rev:${lat.toFixed(2)},${lon.toFixed(2)}`; // ~1 km cache cell
  const cached = await db.findOne("geocache", { key });
  if (cached && Date.now() - new Date(cached.createdAt).getTime() < 30 * 24 * 3600e3) return cached.value;
  let j;
  try {
    const res = await fetch(`${cfg.nominatimUrl}/reverse?format=jsonv2&addressdetails=1&zoom=12&lat=${lat}&lon=${lon}`, { headers: H, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error("geocoder " + res.status);
    j = await res.json();
  } catch (e) { throw new HttpError(502, "Could not look up that location right now (" + e.message + "). Type your city instead."); }
  const a = j?.address;
  if (!a) throw new HttpError(404, "No address found for that location.");
  const value = {
    country: a.country || "", state: a.state || a.region || a.state_district || "",
    city: a.city || a.town || a.village || a.municipality || a.suburb || a.county || a.state_district || "", displayName: j.display_name || "",
  };
  await db.upsert("geocache", { key }, { value });
  return value;
}
