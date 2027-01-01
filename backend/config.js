// Central configuration. Every value has a safe default so the app runs with zero setup.
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

const env = process.env;
const razorpayReady = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

export const cfg = {
  rootDir: __dirname,
  port: Number(env.PORT) || 5000,
  iotApiKey: env.IOT_API_KEY || "",
  defaultRate: Number(env.ELECTRICITY_RATE_PER_UNIT || env.DEFAULT_RATE_PER_UNIT) || 7,

  // Storage: "auto" = MongoDB if MONGODB_URI works, otherwise a local JSON file. "mongo" / "file" force one.
  dbDriver: (env.DB_DRIVER || "auto").toLowerCase(),
  mongoUri: (env.MONGODB_URI || "").trim(),
  dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(__dirname, "data"),
  datasetCsv: path.join(__dirname, "dataset", "ai_energy_brain_training_dataset.csv"),
  aiModelDir: path.resolve(__dirname, "../ai-model"),
  pythonBin: env.PYTHON_BIN || "",

  payment: {
    // razorpay: real gateway keys present.
    // upi_direct: no gateway, but your own UPI ID is set -> customers pay in their UPI app and submit a UTR; you approve in the Admin tab.
    // demo: neither -> everything is simulated, no real money moves.
    mode: razorpayReady ? "razorpay" : env.UPI_PAYEE_VPA ? "upi_direct" : "demo",
    razorpayKeyId: env.RAZORPAY_KEY_ID || "",
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || "",
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || "",
    upiPayeeVpa: env.UPI_PAYEE_VPA || "",
    upiPayeeName: env.UPI_PAYEE_NAME || "AI Energy Brain Bill Pay",
    maxUpiInr: Number(env.MAX_UPI_AMOUNT_INR) || 100000,
    adminKey: env.ADMIN_KEY || "",
  },

  anthropicKey: env.ANTHROPIC_API_KEY || "",
  anthropicModel: env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  nominatimUrl: env.NOMINATIM_URL || "https://nominatim.openstreetmap.org",
  overpassUrl: env.OVERPASS_URL || "https://overpass-api.de/api/interpreter",
  geoUserAgent: env.GEO_USER_AGENT || "AI-Energy-Brain/1.0 (college project)",
  locationCacheHours: Number(env.LOCATION_CACHE_HOURS) || 24,
};
