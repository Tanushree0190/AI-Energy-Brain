/*
  ESP32 + PZEM-004T-100A (V4.0) for AI Energy Brain
  Matches backend/routes/readings.js (/readings/iot) and backend/services/iot.js (ingestIot)
*/
#include <WiFi.h>
#include <HTTPClient.h>
#include <PZEM004Tv30.h>

const char* WIFI_NAME     = "Tanu";
const char* WIFI_PASSWORD = "tanushree2006";

// Match your Express mount + route, e.g. http://<PC_LAN_IP>:5000/api/readings/iot
const char* API_URL       = "http:// 10.214.170.220:5000/api/readings/iot";
// Leave empty ("") if cfg.iotApiKey is not set on the backend
const char* API_KEY       = "energybrain123";

const char* DEVICE_ID     = "esp32-01";
const char* APPLIANCE_TAG = "Smart meter";

// Optional meter coordinates (0.0, 0.0 = not set; server ignores 0,0)
const float DEVICE_LAT    = 0.0;
const float DEVICE_LON    = 0.0;

HardwareSerial meterSerial(2);
PZEM004Tv30 pzem(meterSerial, 16, 17);

const unsigned long PRINT_INTERVAL_MS = 2000;
const unsigned long SEND_INTERVAL_MS  = 60000;

unsigned long lastPrint = 0;
unsigned long lastSend  = 0;

bool readMeter(float &v, float &a, float &w, float &kwh, float &hz, float &pf) {
  v   = pzem.voltage();
  a   = pzem.current();
  w   = pzem.power();
  kwh = pzem.energy();
  hz  = pzem.frequency();
  pf  = pzem.pf();

  return !(isnan(v) || isnan(a) || isnan(w) || isnan(kwh));
}

void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 10000) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWi-Fi IP: " + WiFi.localIP().toString());
  } else {
    Serial.println("\nWi-Fi retry pending...");
  }
}

void postReading(float v, float a, float w, float kwh) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(API_URL);
  http.addHeader("Content-Type", "application/json");
  if (API_KEY && strlen(API_KEY) > 0) {
    http.addHeader("x-api-key", API_KEY);
  }

  String body = "{";
  body += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
  body += "\"appliance\":\"" + String(APPLIANCE_TAG) + "\",";
  body += "\"voltage\":" + String(v, 2) + ",";
  body += "\"current\":" + String(a, 3) + ",";
  body += "\"power\":" + String(w, 2) + ",";
  body += "\"watts\":" + String(w, 2) + ",";
  body += "\"meterKwh\":" + String(kwh, 3) + ",";
  body += "\"lat\":" + String(DEVICE_LAT, 6) + ",";
  body += "\"lon\":" + String(DEVICE_LON, 6);
  body += "}";

  int code = http.POST(body);
  Serial.print("HTTP status: ");
  Serial.println(code);
  if (code > 0) {
    Serial.println(http.getString());
  } else {
    Serial.println(http.errorToString(code));
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  meterSerial.begin(9600, SERIAL_8N1, 16, 17);
  ensureWiFi();
}

void loop() {
  ensureWiFi();

  float v, a, w, kwh, hz, pf;
  unsigned long now = millis();

  if (now - lastPrint >= PRINT_INTERVAL_MS) {
    lastPrint = now;
    if (readMeter(v, a, w, kwh, hz, pf)) {
      Serial.printf("V=%.2fV | I=%.3fA | P=%.2fW | kWh=%.3f | f=%.1fHz | PF=%.2f\n",
                    v, a, w, kwh, hz, pf);
    } else {
      Serial.println("Meter read failed (check UART TX/RX, 3.3V/GND, AC power)");
    }
  }

  if (now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;
    if (readMeter(v, a, w, kwh, hz, pf)) {
      postReading(v, a, w, kwh);
    }
  }
}