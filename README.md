# Fuzzy HMI Mamdani IoT — Buku Manual & Dokumentasi

Sistem supervisi (HMI web + backend) untuk kendali suhu dan kelembapan berbasis **Fuzzy Mamdani IoT**.
Inferensi fuzzy utama berjalan secara lokal di **ESP32 (edge)** agar kontrol tetap aktif meski jaringan atau server terputus, sedangkan **STB B860H v2.1 (Armbian)** menjalankan broker MQTT (Mosquitto TLS), backend Node.js, penyimpanan SQLite (`node:sqlite` mode WAL), dan antarmuka web neo-brutalist. Backend juga menghitung fuzzy yang sama sebagai pembanding (*shadow*) untuk visualisasi dan validasi.

---

## 1. Fitur Utama

- **Overview**: diagram proses 3 kotak (DHT22 → Inferensi Mamdani → Kipas PWM), tren 10 menit terakhir, kartu alarm aktif + tombol Akui, batang kekuatan penyulutan 9 aturan, serta panel Kontrol (`Auto`, `Manual`, `Fail-safe`, setpoint).
- **Fuzzy**: kurva fungsi keanggotaan suhu & kelembapan (SVG dinamis), matriks aturan 3×3, kurva agregasi & garis centroid merah, serta perbandingan PWM ESP32 vs backend dengan toleransi yang dapat diatur.
- **Tren**: grafik historis dual-axis (uPlot lokal) dengan rentang `1 mnt`, `1 jam`, `1 hari`, atau `Kustom`, pemilihan otomatis data mentah vs agregasi `1 menit`, penanda vertikal peristiwa (`events`), 4 kartu statistik, dan ekspor CSV.
- **Alarm (ISA-18.2)**: ringkasan prioritas (`Kritis`, `Tinggi`, `Sedang`, `Rendah`), tabel alarm aktif dengan tombol **Akui**, riwayat berfilter & pencarian, serta grafik batang jumlah alarm per jam (12 jam terakhir).
- **Evaluasi**: orkestrasi uji step otomatis untuk membandingkan metode **Fuzzy**, **ON/OFF**, dan **PID** pada skala waktu sama, lengkap dengan metrik **IAE**, **ISE**, **Overshoot (%)**, **Rise time**, **Settling time** (pita ±2%), dan ekspor laporan CSV.
- **Konfigurasi & Diagnostik** *(khusus Engineer)*: editor fungsi keanggotaan berversi + pratinjau langsung, editor rule base 3×3, pemulihan versi lama tanpa menimpa, ambang alarm, manajemen pengguna & peran, diagnostik STB (memori, disk, latensi, perangkat), serta `audit_log` tersaring.

---

## 2. Arsitektur & Struktur Folder

```text
ESP32 (DHT22 + Fuzzy Mamdani + PWM)
   │  MQTT over TLS (port 8883) / TCP (dev)
   ▼
Eclipse Mosquitto  ──▶  Backend Node.js (Express + Socket.IO + node:sqlite WAL)
                              │
                              ▼
                        HMI Web (HTML/CSS/JS ES Modules + uPlot lokal, port 4000)
```

- `src/` — backend (`config`, `db`, `mqtt`, `fuzzy`, `alarms`, `metrics`, `state`, `realtime`, `api`, `jobs`, `utils`)
- `public/` — antarmuka web tanpa framework & tanpa CDN (`index.html`, `css/`, `js/pages/`, `js/components/`, `js/lib/`)
- `scripts/` — `simulator.js` (simulator ESP32) dan `backup.js` (cadangan `VACUUM INTO` rotasi 7 salinan)
- `firmware/esp32_fuzzy_mamdani/` — sketsa **Arduino IDE** (`.ino`) untuk board ESP32
- `deploy/` — unit `systemd`, konfigurasi Mosquitto TLS & ACL, dan skrip sertifikat
- `tests/` — uji unit dan integrasi (`node:test`)
- `docs/` — panduan pemasangan STB ([docs/pemasangan-stb.md](docs/pemasangan-stb.md))

---

## 3. Prasyarat

- **Backend & HMI**: Node.js **>= 22.5 / 24 LTS** (memakai modul bawaan `node:sqlite`, tanpa kompilasi native).
- **Broker MQTT**: Eclipse Mosquitto (TLS port `8883` di STB) atau broker publik (misal `broker.hivemq.com`) saat pengembangan di PC.
- **Perangkat keras**: STB B860H v2.1 (Armbian, RAM 2 GB, eMMC 8 GB) & ESP32 + DHT22 + kipas PWM (opsional, dapat diganti simulator).

---

## 4. Panduan Instalasi

### A. Pengembangan & Uji Coba di PC (Windows / Linux)

1. **Pasang dependensi**:
   ```powershell
   npm install
   # Di Windows PowerShell jika npm.ps1 terblokir ExecutionPolicy:
   npm.cmd install
   ```
2. **Salin konfigurasi lingkungan**:
   ```powershell
   Copy-Item .env.example .env
   ```
   Secara bawaan `.env.example` memakai `PORT=4000` dan `MQTT_URL=mqtt://broker.hivemq.com:1883`.
3. **Jalankan migrasi dan data awal (seed)**:
   ```powershell
   npm run migrate
   npm run seed
   ```
4. **Jalankan server backend & HMI**:
   ```powershell
   npm run dev
   ```
5. **Jalankan simulator ESP32 (di terminal terpisah)**:
   ```powershell
   node scripts/simulator.js
   ```
6. Buka peramban ke **`http://localhost:4000`**.

### B. Pemasangan Produksi di STB B860H v2.1 (Armbian)

Ikuti panduan lengkap langkah demi langkah (pemasangan Node.js 24 LTS, Mosquitto TLS 8883, ACL, sertifikat self-signed, `systemd`, dan uji beban 1 jam) pada [docs/pemasangan-stb.md](docs/pemasangan-stb.md).

### C. Pemasangan Firmware ESP32 (Arduino IDE)

1. Buka [firmware/esp32_fuzzy_mamdani/README.md](firmware/esp32_fuzzy_mamdani/README.md) untuk daftar pustaka Arduino IDE (`DHT sensor library`, `Adafruit Unified Sensor`, `PubSubClient`, `ArduinoJson` v7).
2. Salin `config.h.example` menjadi `config.h` di folder yang sama, lalu isi Wi-Fi dan kredensial MQTT.
3. Unggah `esp32_fuzzy_mamdani.ino` ke board **ESP32 Dev Module** (`DHT22` di `GPIO 4`, `PWM Kipas` di `GPIO 18`).

---

## 5. Buku Manual Penggunaan HMI

### Masuk & Hak Akses Peran

Klik tombol **Masuk** di bilah atas kanan. Akun bawaan hasil `npm run seed` (kata sandi dapat diubah di `.env` sebelum seed):

| Peran | Username | Kata sandi awal | Hak akses |
| :--- | :--- | :--- | :--- |
| **Viewer** | `viewer` | `viewer123` | Melihat Overview, Fuzzy, Tren, Alarm, Evaluasi, dan ekspor CSV |
| **Operator** | `operator` | `operator123` | Semua hak Viewer + mengirim perintah kontrol (`Auto`/`Manual`/`Fail-safe`, setpoint, PWM manual) & mengakui alarm |
| **Engineer** | `engineer` | `engineer123` | Semua hak Operator + membuka menu **Konfigurasi**, mengubah fungsi keanggotaan/rule base, ambang alarm, pengguna, dan menjalankan uji step |

### Panduan Singkat Tiap Tab

1. **Overview**: Pantau suhu, kelembapan, kualitas data (`good`/`bad`/`stale`), kekuatan penyulutan 9 aturan, dan tren 10 menit. Operator/Engineer dapat mengubah mode & setpoint pada panel **Kontrol** (meminta dialog konfirmasi).
2. **Fuzzy**: Periksa posisi nilai saat ini pada kurva keanggotaan, sel aturan yang menyala (ungu), area agregasi, centroid merah, serta selisih PWM ESP32 vs hitungan backend.
3. **Tren**: Pilih rentang waktu (`1 mnt`, `1 jam`, `1 hari`, `Kustom`), nyalakan/matikan seri lewat kotak warna legenda, lihat penanda peristiwa (`Setpoint`, `Mode`, `Alarm`), lalu unduh data lewat **Ekspor CSV**.
4. **Alarm**: Lihat jumlah alarm per prioritas. Baris alarm yang belum diakui disorot kuning; klik **Akui** untuk mengakui. Gunakan filter di **Riwayat alarm** untuk menelusuri riwayat.
5. **Evaluasi**: Centang uji tersimpan untuk membandingkan kurva respons step dan metrik kinerja (sel hijau menandai nilai terbaik). Engineer dapat menekan **Mulai uji baru** untuk menjalankan uji step `fuzzy`, `onoff`, atau `pid`.
6. **Konfigurasi** *(hanya muncul setelah masuk sebagai Engineer)*:
   - Ubah titik `a, b, c, d` dan lihat kurva langsung di kanan. Klik **Pratinjau** untuk menguji hasil centroid, lalu **Terapkan sebagai vN** untuk menyimpan versi baru tanpa menimpa versi lama.
   - Pulihkan versi lama lewat tombol **Pulihkan** pada kartu **Versi konfigurasi**.
   - Atur **Ambang alarm**, kelola **Pengguna dan peran**, serta pantau **Diagnostik & audit log** di bagian bawah.

---

## 6. Topik MQTT (ISA-95 Sederhana)

Awalan diatur melalui `TOPIC_ROOT` (default: `polindo/lab1/zona1/fuzzy01`):
- `TOPIC_ROOT/telemetry` (QoS 1) — data sensor, PWM, setpoint, mode, kualitas, kontroler, dan detail fuzzy
- `TOPIC_ROOT/status` (retained) — `online` / `offline` (LWT ESP32)
- `TOPIC_ROOT/alarm` — alarm dari perangkat
- `TOPIC_ROOT/cmd/setpoint`, `cmd/mode`, `cmd/output_manual`, `cmd/controller` (QoS 1) — perintah dari backend
- `TOPIC_ROOT/cmd/ack` — balasan konfirmasi dari ESP32

---

## 7. Pengujian & Pemeliharaan

- **Jalankan seluruh uji unit & integrasi**:
  ```powershell
  npm test
  ```
- **Cadangkan database secara manual** (`VACUUM INTO`, menyimpan maksimal 7 salinan terbaru di `./backups`):
  ```powershell
  npm run backup
  ```
- **Proteksi eMMC**: telemetri ditulis berkelompok setiap 5 detik atau 200 baris, log aplikasi hanya ke `stdout`/`journald`, dan tugas harian meringkas data > 14 hari ke `telemetry_1m` (disimpan 365 hari).
