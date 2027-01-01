// Every request to the backend goes through here.
const BASE = import.meta.env?.VITE_API_URL || ""; // empty = same origin, proxied to the backend by vite.config.js

const banner = () => document.getElementById("offline");
export async function api(path, { method = "GET", body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(BASE + "/api" + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    if (banner()) banner().style.display = "block";
    throw new Error("Cannot reach the backend. Start it with: cd backend && npm run dev");
  }
  const data = await res.json().catch(() => ({}));
  // Dev proxy answers 500/502/503/504 with no JSON body when nothing is listening on the backend port.
  if (!res.ok && [500, 502, 503, 504].includes(res.status) && !data.message) {
    if (banner()) banner().style.display = "block";
    throw new Error("Cannot reach the backend. Start it with: cd backend && npm run dev");
  }
  if (banner()) banner().style.display = "none";
  if (!res.ok) throw new Error(data.message || res.statusText);
  return data;
}
export const get = (p) => api(p);
export const post = (p, body = {}) => api(p, { method: "POST", body });
export const put = (p, body = {}) => api(p, { method: "PUT", body });
export const del = (p) => api(p, { method: "DELETE" });
