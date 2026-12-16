# Firmware ESP32 (Arduino IDE) — Fuzzy Mamdani IoT

Sketsa Arduino IDE (`.ino`) untuk board **ESP32** membaca sensor DHT22, menjalankan inferensi Fuzzy Mamdani lokal (beserta mode `onoff` dan `pid` untuk uji evaluasi), mengendalikan kipas PWM, serta berkomunikasi melalui MQTT TLS (port 8883) atau non-TLS untuk pengembangan.

## Pinout Default
- **DHT22 DATA**: `GPIO 4` (tambahkan resistor pull-up 10 kΩ ke 3.3V bila tidak memakai modul ber-resistor)
- **PWM Kipas**: `GPIO 18` (25 kHz, resolusi 8-bit, melalui driver MOSFET/transistor untuk kipas 12V/5V)

## Pustaka yang Perlu Dipasang di Arduino IDE (Library Manager)
1. `DHT sensor library` (oleh Adafruit)
2. `Adafruit Unified Sensor` (oleh Adafruit)
3. `PubSubClient` (oleh Nick O'Leary)
4. `ArduinoJson` v7.x (oleh Benoit Blanchon)

## Cara Memasang & Mengunggah
1. Salin `config.h.example` menjadi `config.h` di folder yang sama (`firmware/esp32_fuzzy_mamdani/config.h`).
2. Isi `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_HOST`, `MQTT_USER`, `MQTT_PASS`, dan `MQTT_CA_CERT` (salin isi `/etc/mosquitto/certs/ca.crt` dari STB bila `USE_MQTT_TLS` bernilai `1`).
3. Buka `firmware/esp32_fuzzy_mamdani/esp32_fuzzy_mamdani.ino` di **Arduino IDE**.
4. Pilih **Tools → Board → esp32 → ESP32 Dev Module** dan pilih port COM ESP32.
5. Klik **Verify** lalu **Upload**, dan buka **Serial Monitor** (115200 baud).

## Catatan Pengamanan
- Jangan mengunggah `config.h` ke Git jika menyimpan kredensial produksi.
- Jika sensor DHT22 gagal terbaca (`NaN`), firmware otomatis mengirim `quality: "bad"` dan menyetel PWM ke `100%` (fail-safe).
