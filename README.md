# Fuzzy HMI Mamdani IoT

Sistem supervisi dan pemantauan untuk kendali Fuzzy Mamdani berbasis IoT.
Inferensi fuzzy utama berjalan di ESP32 (edge), sedangkan server STB
menjalankan broker MQTT, backend Node.js, penyimpanan SQLite, dan HMI web
bergaya neo-brutalist.

> Status: dalam pengembangan. Fitur ditandai selesai hanya setelah diuji.

## Fitur

- Overview: diagram proses, tren ringkas, alarm aktif, kekuatan penyulutan aturan, dan panel kontrol
- Fuzzy: kurva fungsi keanggotaan, matriks aturan, agregasi dan centroid, perbandingan ESP32 dengan backend
- Tren: grafik historis dengan penanda peristiwa dan ekspor CSV
- Alarm: manajemen alarm mengacu ISA-18.2 dengan pengakuan operator
- Evaluasi: perbandingan Fuzzy, ON/OFF, dan PID (IAE, ISE, overshoot, rise time, settling time)
- Konfigurasi: editor fungsi keanggotaan berversi, ambang alarm, dan manajemen pengguna
- Peran pengguna: Viewer, Operator, dan Engineer, lengkap dengan audit log

## Arsitektur

ESP32 (sensor, fuzzy, aktuator)
   |  MQTT over TLS (port 8883)
   v
Mosquitto (STB)  -->  Backend Node.js  -->  SQLite (mode WAL)
                           |
                           v
                   HMI web (Socket.IO + REST)

Fuzzy tetap berjalan di ESP32 sehingga kontrol berlanjut walau jaringan
atau server terputus. Backend hanya menghitung fuzzy yang sama sebagai
pembanding.

## Perangkat keras

- ESP32 dengan sensor suhu dan kelembapan, aktuator kipas (PWM)
- Server: STB B860H v2.1 (RAM 2 GB, ROM 8 GB) dengan Armbian, tersambung kabel LAN

## Tumpukan teknologi

Node.js, Express, MQTT.js, Socket.IO, better-sqlite3, zod, pino,
Eclipse Mosquitto, uPlot, HTML/CSS/JavaScript tanpa framework.

## Struktur folder

src/        backend (config, mqtt, db, fuzzy, alarms, metrics, api, realtime, jobs)
public/     antarmuka web
scripts/    simulator ESP32, utilitas
deploy/     unit systemd, konfigurasi Mosquitto, skrip cadangan
tests/      uji unit dan integrasi
docs/       dokumentasi dan tangkapan layar

## Topik MQTT

polindo/lab1/zona1/fuzzy01/telemetry
polindo/lab1/zona1/fuzzy01/status
polindo/lab1/zona1/fuzzy01/alarm
polindo/lab1/zona1/fuzzy01/cmd/setpoint
polindo/lab1/zona1/fuzzy01/cmd/mode

## Memulai (pengembangan di PC)

npm install
cp .env.example .env
npm run migrate
npm run seed
npm run dev
node scripts/simulator.js

Isi `.env` dengan kredensial MQTT dan kunci JWT milik Anda sendiri.
Jangan pernah mengunggah berkas `.env`.

## Pengujian

npm test

## Pemasangan di STB

Lihat docs/pemasangan-stb.md.

## Standar yang diacu

ISA-95 (penamaan topik), ISA-101 (desain HMI), ISA-18.2 (manajemen alarm),
IEC 61131-7 (kontrol fuzzy), IEC 62443 (keamanan siber).

## Lisensi

Tentukan setelah berkonsultasi dengan pembimbing.