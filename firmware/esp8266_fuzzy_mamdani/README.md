# Firmware ESP8266 (Arduino IDE) — Fuzzy Mamdani IoT

Sketsa Arduino IDE (`.ino`) khusus board **ESP8266** (NodeMCU v2/v3, Wemos D1 Mini) untuk membaca sensor DHT22, menjalankan inferensi Fuzzy Mamdani lokal (beserta mode `onoff` dan `pid`), mengendalikan kipas PWM, serta berkomunikasi melalui MQTT TLS (BearSSL port 8883) atau non-TLS untuk pengembangan.

## Pinout Default (NodeMCU / Wemos D1 Mini)
- **DHT22 DATA**: `GPIO 4` (`D2`) — tambahkan resistor pull-up 10 kΩ ke 3.3V bila tidak memakai modul ber-resistor
- **PWM Kipas**: `GPIO 14` (`D5`) — pin PWM aman saat boot (`25 kHz`, `0–255`) melalui driver MOSFET/transistor

## Pustaka yang Perlu Dipasang di Arduino IDE (Library Manager)
1. `DHT sensor library` (oleh Adafruit)
2. `Adafruit Unified Sensor` (oleh Adafruit)
3. `PubSubClient` (oleh Nick O'Leary)
4. `ArduinoJson` v7.x (oleh Benoit Blanchon)

## Cara Memasang & Mengunggah
1. Salin `config.h.example` menjadi `config.h` di folder yang sama (`firmware/esp8266_fuzzy_mamdani/config.h`).
2. Isi `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_HOST`, `MQTT_USER`, `MQTT_PASS`, dan `MQTT_CA_CERT` (bila `USE_MQTT_TLS` = `1`).
3. Buka `firmware/esp8266_fuzzy_mamdani/esp8266_fuzzy_mamdani.ino` di **Arduino IDE**.
4. Pilih **Tools → Board → esp8266 → NodeMCU 1.0 (ESP-12E Module)** (atau **LOLIN(WEMOS) D1 R2 & mini**) dan pilih port COM.
5. Klik **Verify** lalu **Upload**, dan buka **Serial Monitor** (115200 baud).
