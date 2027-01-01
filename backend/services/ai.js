// Plain-language guidance for "where can I pay my bill in person".
// With ANTHROPIC_API_KEY set, Claude writes it from the verified data below (it is told never to invent places).
// Without a key, or if the call fails, a rule-based text is returned so the feature always works.
import { cfg } from "../config.js";

function ruleBased({ country, state, city, discoms, places }) {
  const where = [city, state, country].filter(Boolean).join(", ");
  const L = [];
  if (discoms.exact?.length) L.push(`For ${city}, your electricity is most likely supplied by ${discoms.exact.join(" or ")}.`);
  else if (discoms.list?.length) L.push(`Electricity in ${state} is supplied by: ${discoms.list.join(", ")}. The name printed on your bill tells you which one serves you.`);
  else L.push("Check the provider's name on your bill; it decides where you can pay.");
  const elec = places.filter((p) => p.category === "electricity_office");
  if (elec.length) L.push(`I found ${elec.length} electricity office(s) near ${where} on OpenStreetMap; the closest is ${elec[0].name}${elec[0].distanceKm != null ? ` (about ${elec[0].distanceKm} km from the city centre)` : ""}.`);
  else L.push("No electricity office was found in the map data for this area.");
  const other = places.length - elec.length;
  if (other > 0) L.push(`Nearby post offices and banks are also listed; many accept electricity bills, but confirm with the counter first.`);
  L.push("Carry your latest bill or consumer number. Office hours and cash limits vary, so call ahead or check the provider's website before travelling.");
  return L.join(" ");
}

export async function guidance(ctx) {
  const fallback = { text: ruleBased(ctx), by: "rules" };
  if (!cfg.anthropicKey) return fallback;
  try {
    const slim = { query: { country: ctx.country, state: ctx.state, city: ctx.city }, discoms: ctx.discoms, places: ctx.places.slice(0, 15).map(({ name, category, address, distanceKm, phone, openingHours }) => ({ name, category, address, distanceKm, phone, openingHours })) };
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": cfg.anthropicKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: cfg.anthropicModel, max_tokens: 600,
        system: "You help people find where to pay an electricity bill in person. Use ONLY the JSON provided. Never invent addresses, phone numbers, hours or office names. If the data is thin, say so and tell the user to confirm with the provider. Reply in under 150 words of plain text, no markdown.",
        messages: [{ role: "user", content: JSON.stringify(slim) }],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json();
    const t = j?.content?.find((c) => c.type === "text")?.text?.trim();
    return res.ok && t ? { text: t, by: "claude" } : fallback;
  } catch { return fallback; }
}
