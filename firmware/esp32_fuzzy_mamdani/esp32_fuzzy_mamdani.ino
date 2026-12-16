#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <time.h>

// ================= KONFIGURASI PENGGUNA =================
#define WIFI_SSID "NAMA_WIFI_ANDA"
#define WIFI_PASSWORD "PASSWORD_WIFI_ANDA"

// 0 = non-TLS (misal broker.hivemq.com:1883), 1 = TLS port 8883
#define USE_MQTT_TLS 0
#define MQTT_HOST "broker.hivemq.com"
#define MQTT_PORT 1883
#define MQTT_USER ""
#define MQTT_PASS ""

#define DEVICE_ID "fuzzy01"
#define TOPIC_ROOT "polindo/lab1/zona1/fuzzy01"
#define FIRMWARE_VERSION "1.0.0"

// Pin perangkat keras ESP32
#define DHT_PIN 4
#define DHT_TYPE DHT22
#define FAN_PWM_PIN 18
#define FAN_PWM_CHANNEL 0
#define FAN_PWM_FREQ 25000
#define FAN_PWM_RES 8

// Isi sertifikat CA jika USE_MQTT_TLS == 1
static const char* MQTT_CA_CERT = R"EOF(
-----BEGIN CERTIFICATE-----
TEMPEL_ISI_CA_CRT_DI_SINI
-----END CERTIFICATE-----
)EOF";
// ========================================================

// Firmware ESP32 (Arduino IDE) untuk kontrol Fuzzy Mamdani, ON/OFF, dan PID
DHT dht(DHT_PIN, DHT_TYPE);

#if USE_MQTT_TLS
WiFiClientSecure netClient;
#else
WiFiClient netClient;
#endif
PubSubClient mqtt(netClient);

// Status kontrol
String currentMode = "auto";         // auto | manual | failsafe
String currentController = "fuzzy";  // fuzzy | onoff | pid
float setpointSuhu = 27.0f;
float manualPwm = 50.0f;
float currentPwm = 0.0f;

// Keadaan PID & ON/OFF
float pidIntegral = 0.0f;
float pidPrevError = 0.0f;
bool onoffState = false;
unsigned long lastLoopMs = 0;

// Definisi himpunan keanggotaan (versi 1)
const float SUHU_PTS[3][4] = {
  {20, 20, 22, 28},  // dingin
  {24, 30, 30, 36},  // normal
  {29, 36, 40, 40}   // panas
};
const float HUM_PTS[3][4] = {
  {30, 30, 40, 60},  // kering
  {40, 60, 60, 80},  // normal
  {60, 80, 90, 90}   // lembap
};
const float PWM_PTS[3][4] = {
  {0, 0, 20, 50},    // rendah
  {25, 50, 50, 75},  // sedang
  {50, 80, 100, 100} // tinggi
};

// Rule base 3x3 (baris suhu 0..2, kolom kelembapan 0..2 -> output 0=rendah,1=sedang,2=tinggi)
const int RULE_BASE[3][3] = {
  {0, 0, 1}, // dingin
  {0, 1, 2}, // normal
  {1, 2, 2}  // panas
};

float clampVal(float v, float lo, float hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

float evalMembership(float x, const float pts[4]) {
  float a = pts[0], b = pts[1], c = pts[2], d = pts[3];
  if (x < a || x > d) return 0.0f;
  if (x >= b && x <= c) return 1.0f;
  if (x > a && x < b) return (b == a) ? 1.0f : (x - a) / (b - a);
  if (x > c && x < d) return (d == c) ? 1.0f : (d - x) / (d - c);
  return 0.0f;
}

float computeFuzzyMamdani(float suhu, float hum, float muSuhu[3], float muHum[3], float firing[9]) {
  for (int i = 0; i < 3; i++) {
    muSuhu[i] = evalMembership(suhu, SUHU_PTS[i]);
    muHum[i] = evalMembership(hum, HUM_PTS[i]);
  }

  int idx = 0;
  for (int s = 0; s < 3; s++) {
    for (int h = 0; h < 3; h++) {
      firing[idx++] = min(muSuhu[s], muHum[h]);
    }
  }

  // Defuzzifikasi centroid dengan resolusi 0.5
  float num = 0.0f;
  float den = 0.0f;
  for (float y = 0.0f; y <= 100.0f; y += 0.5f) {
    float agg = 0.0f;
    for (int r = 0; r < 9; r++) {
      if (firing[r] <= 0.0f) continue;
      int sIdx = r / 3;
      int hIdx = r % 3;
      int outSet = RULE_BASE[sIdx][hIdx];
      float muOut = evalMembership(y, PWM_PTS[outSet]);
      agg = max(agg, min(firing[r], muOut));
    }
    num += y * agg;
    den += agg;
  }

  if (den <= 0.0f) return 0.0f;
  return clampVal(num / den, 0.0f, 100.0f);
}

void setFanPwm(float pct) {
  currentPwm = clampVal(pct, 0.0f, 100.0f);
  int duty = (int)roundf((currentPwm / 100.0f) * 255.0f);
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(FAN_PWM_PIN, duty);
#else
  ledcWrite(FAN_PWM_CHANNEL, duty);
#endif
}

String getIsoUtcNow() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo, 10)) {
    return "1970-01-01T00:00:00Z";
  }
  char buf[30];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
  return String(buf);
}

void publishAck(const String& cmd) {
  JsonDocument doc;
  doc["ts"] = getIsoUtcNow();
  doc["cmd"] = cmd;
  doc["accepted"] = true;
  String out;
  serializeJson(doc, out);
  String topic = String(TOPIC_ROOT) + "/cmd/ack";
  mqtt.publish(topic.c_str(), out.c_str(), false);
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, msg);
  if (err) return;

  String t = String(topic);
  String prefix = String(TOPIC_ROOT) + "/cmd/";
  if (!t.startsWith(prefix)) return;
  String sub = t.substring(prefix.length());

  if (sub == "setpoint" && doc["setpoint"].is<float>()) {
    setpointSuhu = clampVal(doc["setpoint"].as<float>(), 20.0f, 40.0f);
    publishAck("setpoint");
  } else if (sub == "mode" && doc["mode"].is<const char*>()) {
    String m = doc["mode"].as<String>();
    if (m == "auto" || m == "manual" || m == "failsafe") {
      currentMode = m;
      publishAck("mode");
    }
  } else if (sub == "output_manual" && doc["pwm"].is<float>()) {
    manualPwm = clampVal(doc["pwm"].as<float>(), 0.0f, 100.0f);
    publishAck("output_manual");
  } else if (sub == "controller" && doc["controller"].is<const char*>()) {
    String c = doc["controller"].as<String>();
    if (c == "fuzzy" || c == "onoff" || c == "pid") {
      currentController = c;
      pidIntegral = 0.0f;
      pidPrevError = 0.0f;
      publishAck("controller");
    }
  }
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
  }
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
}

void connectMqtt() {
  if (mqtt.connected()) return;
  String statusTopic = String(TOPIC_ROOT) + "/status";
  String clientId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);

  const char* user = strlen(MQTT_USER) > 0 ? MQTT_USER : nullptr;
  const char* pass = strlen(MQTT_PASS) > 0 ? MQTT_PASS : nullptr;

  if (mqtt.connect(clientId.c_str(), user, pass, statusTopic.c_str(), 1, true, "offline")) {
    mqtt.publish(statusTopic.c_str(), "online", true);
    String cmdWildcard = String(TOPIC_ROOT) + "/cmd/#";
    mqtt.subscribe(cmdWildcard.c_str(), 1);
  }
}

void setup() {
  Serial.begin(115200);
  dht.begin();

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(FAN_PWM_PIN, FAN_PWM_FREQ, FAN_PWM_RES);
#else
  ledcSetup(FAN_PWM_CHANNEL, FAN_PWM_FREQ, FAN_PWM_RES);
  ledcAttachPin(FAN_PWM_PIN, FAN_PWM_CHANNEL);
#endif
  setFanPwm(0.0f);

#if USE_MQTT_TLS
  netClient.setCACert(MQTT_CA_CERT);
#endif
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1024);
  mqtt.setCallback(onMqttMessage);

  connectWifi();
  connectMqtt();
}

void loop() {
  connectWifi();
  if (!mqtt.connected()) {
    connectMqtt();
  }
  mqtt.loop();

  unsigned long nowMs = millis();
  if (nowMs - lastLoopMs < 1000) return;
  lastLoopMs = nowMs;

  float suhu = dht.readTemperature();
  float hum = dht.readHumidity();
  bool sensorBad = isnan(suhu) || isnan(hum);

  float muSuhu[3] = {0, 0, 0};
  float muHum[3] = {0, 0, 0};
  float firing[9] = {0};

  if (sensorBad) {
    // Pengaman saat sensor gagal terbaca
    setFanPwm(100.0f);
    suhu = 0.0f;
    hum = 0.0f;
  } else if (currentMode == "manual") {
    setFanPwm(manualPwm);
  } else if (currentMode == "failsafe") {
    setFanPwm(100.0f);
  } else {
    float effSuhu = clampVal(suhu + (30.0f - setpointSuhu), 20.0f, 40.0f);
    float fuzzyOut = computeFuzzyMamdani(effSuhu, clampVal(hum, 30.0f, 90.0f), muSuhu, muHum, firing);

    if (currentController == "fuzzy") {
      setFanPwm(fuzzyOut);
    } else if (currentController == "onoff") {
      float err = suhu - setpointSuhu;
      if (err > 0.5f) onoffState = true;
      else if (err < -0.5f) onoffState = false;
      setFanPwm(onoffState ? 100.0f : 0.0f);
    } else if (currentController == "pid") {
      float err = suhu - setpointSuhu;
      pidIntegral = clampVal(pidIntegral + err, -40.0f, 40.0f);
      float deriv = err - pidPrevError;
      pidPrevError = err;
      setFanPwm(18.0f * err + 1.2f * pidIntegral + 6.0f * deriv + 30.0f);
    }
  }

  JsonDocument doc;
  doc["ts"] = getIsoUtcNow();
  doc["device_id"] = DEVICE_ID;
  doc["input"]["suhu"] = roundf(suhu * 100.0f) / 100.0f;
  doc["input"]["kelembapan"] = roundf(hum * 100.0f) / 100.0f;
  doc["output"]["pwm_kipas"] = roundf(currentPwm * 100.0f) / 100.0f;
  doc["setpoint"]["suhu"] = setpointSuhu;
  doc["mode"] = currentMode;
  doc["quality"] = sensorBad ? "bad" : "good";
  doc["controller"] = currentController;
  doc["rssi"] = WiFi.RSSI();
  doc["firmware"] = FIRMWARE_VERSION;

  doc["fuzzy"]["membership"]["suhu"]["dingin"] = muSuhu[0];
  doc["fuzzy"]["membership"]["suhu"]["normal"] = muSuhu[1];
  doc["fuzzy"]["membership"]["suhu"]["panas"] = muSuhu[2];
  doc["fuzzy"]["membership"]["kelembapan"]["kering"] = muHum[0];
  doc["fuzzy"]["membership"]["kelembapan"]["normal"] = muHum[1];
  doc["fuzzy"]["membership"]["kelembapan"]["lembap"] = muHum[2];
  JsonArray fArr = doc["fuzzy"]["firing"].to<JsonArray>();
  for (int i = 0; i < 9; i++) fArr.add(firing[i]);

  String payload;
  serializeJson(doc, payload);
  String telTopic = String(TOPIC_ROOT) + "/telemetry";
  mqtt.publish(telTopic.c_str(), payload.c_str(), false);
}
