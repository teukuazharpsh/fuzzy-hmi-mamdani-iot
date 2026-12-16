<div align="center">

# 🎛️ Fuzzy HMI Mamdani IoT

**Sistem Supervisi Web & Backend Ringan untuk Kendali Suhu–Kelembapan Fuzzy Mamdani Berbasis IoT**

[![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%28node%3Asqlite%29-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](#)
[![MQTT](https://img.shields.io/badge/MQTT-TLS%208883%20%2F%20ISA--95-660066?style=for-the-badge&logo=eclipse-mosquitto&logoColor=white)](#)
[![Frontend](https://img.shields.io/badge/HMI-Vanilla%20JS%20%2B%20uPlot-5B5BF0?style=for-the-badge)](#)
[![Target](https://img.shields.io/badge/Server-STB%20B860H%20v2.1%20Armbian-111111?style=for-the-badge)](#)

[🚀 Mulai Cepat](#-mulai-cepat-5-menit) • [🏗️ Arsitektur](#️-arsitektur-sistem) • [📖 Buku Manual HMI](#-buku-manual-penggunaan-hmi) • [🔌 Firmware ESP32](#-pemasangan-firmware-esp32) • [🖥️ Deploy STB](#-pemasangan-di-stb-b860h-v21)

</div>

---

> [!NOTE]
> **Kontrol Tetap Berjalan di Edge (ESP32):** Inferensi Fuzzy Mamdani utama dieksekusi langsung di ESP32 agar kendali kipas tetap berjalan walau jaringan atau server terputus. Backend STB bertugas sebagai **supervisi, penyimpanan historis, manajemen alarm, dan *shadow fuzzy*** untuk visualisasi serta validasi.

---

## ✨ Ringkasan Fitur

| Halaman HMI | Fungsi Utama | Akses Peran |
| :--- | :--- | :--- |
| 🎯 **Overview** | Diagram proses 3 kotak, tren 10 menit, alarm aktif, kekuatan penyulutan 9 aturan, & panel kontrol | Semua peran *(kontrol: Operator & Engineer)* |
| 🧠 **Fuzzy** | Kurva fungsi keanggotaan SVG dinamis, matriks aturan 3×3, agregasi & centroid merah, selisih ESP32 vs backend | Semua peran *(hanya baca)* |
| 📈 **Tren** | Grafik historis dual-axis (uPlot lokal), pemilihan otomatis data mentah vs `1m`, penanda `events`, ekspor CSV | Semua peran |
| 🚨 **Alarm** | Manajemen alarm **ISA-18.2** (prioritas, on-delay, deadband), tombol **Akui**, riwayat berfilter, grafik 12 jam | Semua peran *(akui: Operator & Engineer)* |
| ⚖️ **Evaluasi** | Uji step otomatis (**Fuzzy**, **ON/OFF**, **PID**), grafik overlay + pita 2%, metrik IAE/ISE/Overshoot/Rise/Settling | Semua peran *(mulai uji: Engineer)* |
| ⚙️ **Konfigurasi** | Editor fungsi keanggotaan berversi & rule 3×3, pemulihan versi lama, ambang alarm, pengguna, diagnostik & audit log | **Khusus Engineer** |

---

## 🏗️ Arsitektur Sistem

```mermaid
flowchart LR
    ESP["ESP32 Edge<br/>(DHT22 + Fuzzy Mamdani + PWM)"] -->|MQTT TLS 8883 / TCP| MQ["Eclipse Mosquitto<br/>(ACL + Auth)"]
    MQ -->|Telemetri, Status LWT, Alarm| BE["Backend Node.js<br/>(Express + Socket.IO)"]
    BE -->|Perintah QoS 1| MQ
    BE -->|Batch Write 5s / 200 baris| DB[("SQLite WAL<br/>(node:sqlite)")]
    BE <-->|Realtime 1Hz + REST| HMI["HMI Web Neo-Brutalist<br/>(Vanilla ES Modules + uPlot)"]
```

<details>
<summary><b>📁 Lihat Struktur Folder Proyek</b></summary>

```text
├── src/
│   ├── config/        # Pemuatan & validasi .env (zod)
│   ├── db/            # Koneksi node:sqlite (WAL), migrasi berversi, seed, batch buffer, repositori
│   ├── fuzzy/         # Mesin inferensi Fuzzy Mamdani murni & validator definisi
│   ├── alarms/        # Manajer alarm mengacu ISA-18.2
│   ├── metrics/       # Perhitungan metrik uji step & orkestrasi test_runs
│   ├── mqtt/          # Klien MQTT TLS, validasi payload, pipeline pesan masuk
│   ├── state/         # Snapshot langsung, shadow fuzzy, deteksi data stale
│   ├── realtime/      # Server Socket.IO (throttled maks 1x/detik per klien)
│   ├── api/           # Router REST (/api/*), autentikasi JWT cookie, RBAC, audit log
│   └── jobs/          # Tugas retensi & agregasi harian (telemetry -> telemetry_1m)
├── public/            # Antarmuka web tanpa build step & tanpa CDN (HTML, CSS, JS, uPlot lokal)
├── firmware/          # Sketsa Arduino IDE (.ino) untuk board ESP32
├── scripts/           # simulator.js (ESP32 virtual) & backup.js (VACUUM INTO rotasi 7 salinan)
├── deploy/            # Unit systemd, mosquitto.conf, mosquitto.acl, gen-certs.sh
├── tests/             # Uji unit & integrasi (node:test)
└── docs/              # Panduan pemasangan STB B860H v2.1
```

</details>

---

## 🚀 Mulai Cepat (5 Menit)

### Prasyarat
- **Node.js >= 22.5 / 24 LTS** (memakai `node:sqlite` bawaan, tanpa kompilasi native).

### Langkah Menjalankan di PC (Mode Pengembangan)

```powershell
# 1. Pasang dependensi (di Windows PowerShell pakai npm.cmd jika npm.ps1 diblokir)
npm.cmd install

# 2. Salin konfigurasi lingkungan (default: PORT=4000, MQTT=broker.hivemq.com)
Copy-Item .env.example .env

# 3. Inisialisasi skema database & isi data awal
npm.cmd run migrate
npm.cmd run seed

# 4. Jalankan server backend & HMI
npm.cmd run dev
```

Buka terminal kedua untuk menjalankan **simulator ESP32**:

```powershell
node scripts/simulator.js
```

Lalu buka peramban dan akses **`http://localhost:4000`** 🎉

> [!TIP]
> Ingin melihat tampilan mode gelap atau mengubah toleransi selisih fuzzy? Gunakan tombol **Tema** di pojok kanan atas dan kolom **Toleransi (%)** pada tab **Fuzzy**!

---

## 📖 Buku Manual Penggunaan HMI

### 1. Masuk & Hak Akses Peran

Klik tombol **Masuk** di pojok kanan atas. Berikut akun bawaan hasil `npm run seed` *(ubah kata sandi di `.env` sebelum produksi)*:

| Peran | Username | Kata Sandi Awal | Hak Akses |
| :--- | :--- | :--- | :--- |
| 👁️ **Viewer** | `viewer` | `viewer123` | Memantau Overview, Fuzzy, Tren, Alarm, Evaluasi, & ekspor CSV |
| 🎛️ **Operator** | `operator` | `operator123` | Semua hak Viewer + mengirim perintah kontrol & mengakui alarm |
| 🛠️ **Engineer** | `engineer` | `engineer123` | Semua hak Operator + menu **Konfigurasi**, editor fuzzy/alarm, kelola pengguna, & mulai uji step |

> [!IMPORTANT]
> Menu **Konfigurasi** di navigasi kiri **hanya muncul setelah Anda masuk sebagai `engineer`**. Untuk peran lain atau tamu, menu tersebut disembunyikan otomatis demi keamanan.

### 2. Panduan Singkat Tiap Tab

- **🎯 Overview**: Pantau aliran data pada diagram 3 kotak, tren 10 menit, dan 9 batang aturan. Jika masuk sebagai **Operator/Engineer**, pilih mode (`Auto`, `Manual`, `Fail-safe`), atur setpoint dengan `−` / `+`, lalu klik **Kirim perintah** (akan muncul dialog konfirmasi).
- **🧠 Fuzzy**: Amati derajat keanggotaan suhu & kelembapan, sel matriks 3×3 yang menyala ungu, kurva agregasi + garis centroid merah, serta perbandingan PWM ESP32 vs backend.
- **📈 Tren**: Pilih rentang `1 mnt`, `1 jam`, `1 hari`, atau `Kustom`. Klik kotak warna legenda untuk menyembunyikan/menampilkan seri. Penanda vertikal di grafik menunjukkan perubahan setpoint, mode, atau alarm. Klik **Ekspor CSV** untuk mengunduh data mentah.
- **🚨 Alarm**: Baris alarm baru disorot kuning. Klik **Akui** untuk mengakui alarm aktif. Gunakan filter (`Semua`, `Diakui`, `Kembali normal`) dan kolom cari pada **Riwayat alarm**.
- **⚖️ Evaluasi**: Centang beberapa uji tersimpan untuk membandingkan kurva respons step pada grafik yang sama. Nilai metrik terbaik pada setiap baris disorot hijau secara objektif. Engineer dapat menekan **▷ Mulai uji baru** untuk menguji `fuzzy`, `onoff`, atau `pid`.
- **⚙️ Konfigurasi**:
  1. Ubah titik `a, b, c, d` pada tabel dan lihat bentuk kurva berubah langsung di sebelah kanan.
  2. Klik **Pratinjau** untuk menguji hasil centroid, lalu **Terapkan sebagai vN** untuk membuat versi baru tanpa menimpa versi lama.
  3. Gunakan **Pulihkan** pada kartu **Versi konfigurasi** kapan saja untuk kembali ke versi sebelumnya.
  4. Kelola **Ambang alarm**, **Pengguna dan peran**, serta pantau kesehatan STB & **Audit log** di bagian bawah.

---

## 🔌 Pemasangan Firmware ESP32

Firmware tersedia dalam format **Arduino IDE (`.ino`)** di [`firmware/esp32_fuzzy_mamdani/`](firmware/esp32_fuzzy_mamdani/README.md):

1. Pasang pustaka di **Arduino IDE Library Manager**: `DHT sensor library`, `Adafruit Unified Sensor`, `PubSubClient`, dan `ArduinoJson` (v7).
2. Salin `config.h.example` menjadi `config.h` di folder yang sama, lalu isi kredensial Wi-Fi dan MQTT.
3. Hubungkan **DHT22** ke `GPIO 4` dan **PWM Kipas** ke `GPIO 18`, lalu unggah `esp32_fuzzy_mamdani.ino` ke board **ESP32 Dev Module**.

---

## 🖥️ Pemasangan di STB B860H v2.1

Panduan lengkap instalasi dari nol di Armbian (Node.js 24 LTS, Mosquitto TLS port 8883 + ACL, sertifikat self-signed LAN, layanan `systemd` dengan batas memori `200 MB`, jadwal cadangan harian, dan prosedur uji beban 1 jam) tersedia di:

👉 **[docs/pemasangan-stb.md](docs/pemasangan-stb.md)**

---

## 🛡️ Keandalan, Keamanan & Pengujian

> [!WARNING]
> **Proteksi eMMC STB (8 GB):** Backend menulis telemetri ke SQLite secara berkelompok (*batch*) tiap **5 detik** atau **200 baris** dalam satu transaksi (di-flush saat `SIGTERM`), log aplikasi hanya dikirim ke `stdout`/`journald`, dan tugas harian meringkas data mentah > 14 hari ke `telemetry_1m`.

<details>
<summary><b>📡 Topik MQTT (ISA-95 Sederhana) & Perintah Pemeliharaan</b></summary>

Awalan topik diatur via `TOPIC_ROOT` (default `polindo/lab1/zona1/fuzzy01`):
- `TOPIC_ROOT/telemetry` *(QoS 1)* — JSON telemetri sensor, PWM, setpoint, mode, kualitas, kontroler, dan detail fuzzy
- `TOPIC_ROOT/status` *(retained)* — `online` / `offline` (LWT ESP32)
- `TOPIC_ROOT/alarm` — alarm dari perangkat
- `TOPIC_ROOT/cmd/setpoint`, `cmd/mode`, `cmd/output_manual`, `cmd/controller` *(QoS 1)* — hanya boleh dipublikasikan oleh backend
- `TOPIC_ROOT/cmd/ack` — balasan konfirmasi ESP32

**Perintah Uji & Cadangan:**
```powershell
npm.cmd test       # Menjalankan seluruh uji unit & integrasi (node:test)
npm.cmd run backup # Cadangan SQLite (VACUUM INTO) dengan rotasi 7 salinan di ./backups
```

</details>
