// Directory of electricity distribution companies (discoms) by Indian state, plus generic guidance for other countries.
// Names only — no addresses are invented. Always confirm payment channels on your bill or the discom's official site.
export const INDIA_STATES = {
  "Andhra Pradesh": ["APSPDCL", "APEPDCL", "APCPDCL"],
  "Arunachal Pradesh": ["Arunachal Pradesh Dept. of Power"],
  "Assam": ["APDCL"],
  "Bihar": ["NBPDCL", "SBPDCL"],
  "Chhattisgarh": ["CSPDCL"],
  "Goa": ["Goa Electricity Department"],
  "Gujarat": ["UGVCL", "DGVCL", "MGVCL", "PGVCL", "Torrent Power"],
  "Haryana": ["UHBVN", "DHBVN"],
  "Himachal Pradesh": ["HPSEBL"],
  "Jharkhand": ["JBVNL"],
  "Karnataka": ["BESCOM", "MESCOM", "HESCOM", "GESCOM", "CESC Mysore", "HRECS Hukkeri"],
  "Kerala": ["KSEB"],
  "Madhya Pradesh": ["MP Poorv Kshetra (East) VVCL", "MP Madhya Kshetra (Central) VVCL", "MP Paschim Kshetra (West) VVCL"],
  "Maharashtra": ["MSEDCL (Mahavitaran)", "BEST", "Tata Power", "Adani Electricity Mumbai"],
  "Manipur": ["MSPDCL"],
  "Meghalaya": ["MePDCL"],
  "Mizoram": ["Power & Electricity Dept., Mizoram"],
  "Nagaland": ["Dept. of Power, Nagaland"],
  "Odisha": ["TPCODL", "TPNODL", "TPSODL", "TPWODL"],
  "Punjab": ["PSPCL"],
  "Rajasthan": ["JVVNL", "AVVNL", "JdVVNL"],
  "Sikkim": ["Energy & Power Dept., Sikkim"],
  "Tamil Nadu": ["TNPDCL (formerly TANGEDCO)"],
  "Telangana": ["TGSPDCL", "TGNPDCL"],
  "Tripura": ["TSECL"],
  "Uttar Pradesh": ["DVVNL", "MVVNL", "PVVNL", "PuVVNL", "KESCO"],
  "Uttarakhand": ["UPCL"],
  "West Bengal": ["WBSEDCL", "CESC"],
  "Andaman & Nicobar Islands": ["Electricity Dept., A&N"],
  "Chandigarh": ["Chandigarh Electricity Dept."],
  "Delhi": ["BSES Rajdhani (BRPL)", "BSES Yamuna (BYPL)", "Tata Power-DDL", "NDMC"],
  "Jammu & Kashmir": ["JPDCL", "KPDCL"],
  "Ladakh": ["Ladakh Power Development Dept."],
  "Puducherry": ["Puducherry Electricity Dept."],
};

// City -> discom hints I am confident about (the state list above is the fallback).
export const CITY_HINTS = {
  Karnataka: {
    BESCOM: ["bengaluru", "bangalore", "tumakuru", "kolar", "chikkaballapur", "ramanagara", "davanagere", "chitradurga", "shivamogga", "shimoga"],
    "CESC Mysore": ["mysuru", "mysore", "mandya", "hassan", "chamarajanagar", "kodagu", "madikeri"],
    MESCOM: ["mangaluru", "mangalore", "udupi", "chikkamagaluru"],
    HESCOM: ["hubballi", "hubli", "dharwad", "belagavi", "belgaum", "vijayapura", "bagalkot", "gadag", "haveri", "karwar", "uttara kannada"],
    GESCOM: ["kalaburagi", "gulbarga", "raichur", "ballari", "bellary", "bidar", "koppal", "yadgir"],
  },
  Delhi: { "BSES Rajdhani (BRPL)": [], "BSES Yamuna (BYPL)": [], "Tata Power-DDL": [] },
  Maharashtra: { BEST: ["mumbai"], "MSEDCL (Mahavitaran)": ["pune", "nagpur", "nashik", "aurangabad", "thane"] },
  "Tamil Nadu": { "TNPDCL (formerly TANGEDCO)": ["chennai", "coimbatore", "madurai", "tiruchirappalli", "salem"] },
  Telangana: { TGSPDCL: ["hyderabad", "secunderabad"], TGNPDCL: ["warangal", "karimnagar"] },
  "West Bengal": { CESC: ["kolkata", "howrah"] },
  Gujarat: { "Torrent Power": ["ahmedabad", "surat", "gandhinagar"] },
  Kerala: { KSEB: ["thiruvananthapuram", "kochi", "kozhikode", "thrissur"] },
};

export const COUNTRIES = ["India", "United States", "United Kingdom", "United Arab Emirates", "Singapore", "Australia", "Canada", "Germany", "France", "Nepal", "Bangladesh", "Sri Lanka", "Other"];
export const CURRENCIES = ["INR", "USD", "GBP", "EUR", "AED", "SGD", "AUD", "CAD", "NPR", "BDT", "LKR"];
export const COUNTRY_CURRENCY = { India: "INR", "United States": "USD", "United Kingdom": "GBP", "United Arab Emirates": "AED", Singapore: "SGD", Australia: "AUD", Canada: "CAD", Germany: "EUR", France: "EUR", Nepal: "NPR", Bangladesh: "BDT", "Sri Lanka": "LKR" };

export const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
export const findState = (s) => Object.keys(INDIA_STATES).find((k) => norm(k) === norm(s) || norm(k).replace(/&/g, "and") === norm(s).replace(/&/g, "and"));
export const isIndia = (c) => ["india", "in", "bharat"].includes(norm(c));

export function discomsFor(country, state, city) {
  if (!isIndia(country)) return { list: [], exact: [], note: "Providers outside India differ by region. Use the name printed on your bill." };
  const st = findState(state);
  if (!st) return { list: [], exact: [], note: "State not recognised. Choose a state from the list." };
  const list = INDIA_STATES[st];
  const hints = CITY_HINTS[st] || {};
  const c = norm(city);
  const exact = c ? Object.entries(hints).filter(([, cities]) => cities.some((x) => c.includes(x) || x.includes(c))).map(([n]) => n) : [];
  return { state: st, list, exact, note: exact.length ? "" : "Your exact discom depends on your locality. Check the name on your bill." };
}
