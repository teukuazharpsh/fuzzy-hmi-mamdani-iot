# Changelog

Semua perubahan penting pada proyek **Fuzzy HMI Mamdani IoT** dicatat di berkas ini.

## [0.11.0] - Tahap 11: Firmware ESP32 & ESP8266 (Arduino IDE)
### Ditambahkan
- `firmware/esp32_fuzzy_mamdani/esp32_fuzzy_mamdani.ino`, `config.h.example`, dan `README.md` untuk Arduino IDE (board ESP32): pembacaan DHT22, inferensi Fuzzy Mamdani lokal (plus `onoff` & `pid`), kontrol PWM kipas (kompatibel ESP32 Core 2.x & 3.x), MQTT TLS + LWT, sinkronisasi NTP UTC, dan penanganan perintah `cmd/*`.
- `firmware/esp8266_fuzzy_mamdani/esp8266_fuzzy_mamdani.ino`, `config.h.example`, dan `README.md` untuk board ESP8266 (NodeMCU / Wemos D1 Mini) dengan `BearSSL::WiFiClientSecure`, `analogWriteRange`/`analogWriteFreq`, serta inferensi Fuzzy Mamdani, ON/OFF, dan PID yang identik.
- Tombol **Perbarui dari GitHub** (`POST /api/system/git-pull`) pada tab **Konfigurasi** (khusus `engineer`) beserta pencatatan di `audit_log`.

## [0.10.0] - Tahap 10: Retensi, Cadangan, Systemd, Mosquitto & Dokumentasi STB
### Ditambahkan
- `src/jobs/retentionJob.js` dan penjadwalan harian di `src/server.js` (agregasi data mentah > 14 hari ke `telemetry_1m`, retensi `telemetry_1m` 365 hari, `wal_checkpoint`, dan `optimize`).
- `scripts/backup.js` (`npm run backup`) memakai `VACUUM INTO` dengan rotasi 7 salinan.
- Berkas deploy di `deploy/`: `fuzzy-hmi.service`, `fuzzy-hmi-backup.service`, `fuzzy-hmi-backup.timer`, `mosquitto.conf`, `mosquitto.acl`, dan `gen-certs.sh`.
- `docs/pemasangan-stb.md` berisi panduan pemasangan langkah demi langkah di STB B860H v2.1 (Armbian) serta prosedur uji beban 1 jam.
- `tests/retention_backup.test.js` untuk uji unit retensi dan rotasi cadangan.

## [0.9.0] - Tahap 9: Halaman Konfigurasi & Diagnostik
### Ditambahkan
- `src/api/routes/config.js` (`/api/fuzzy/config`, `/api/fuzzy/evaluate`, `/api/fuzzy/versions`, `/api/fuzzy/versions/:id/restore`, `/api/alarm-config`) dengan pembuatan versi baru tanpa menimpa versi lama.
- `src/api/routes/admin.js` (`/api/users`, `/api/audit`, `/api/devices`) dan penambahan informasi disk STB pada `/api/health`.
- `public/js/pages/konfigurasi.js` (khusus `engineer`): editor fungsi keanggotaan dengan pratinjau SVG langsung & validasi, editor rule base 3×3, daftar versi & pulihkan, ambang alarm, manajemen pengguna & peran, serta bagian Diagnostik (latensi, pesan/menit, perangkat, memori/disk STB, audit log tersaring).
- `tests/config_admin.test.js` untuk menguji pembuatan versi fuzzy, pemulihan versi lama, RBAC `engineer`, dan manajemen pengguna.

## [0.8.0] - Tahap 8: Metrik Kinerja, Uji Step Otomatis & Halaman Evaluasi
### Ditambahkan
- `src/metrics/stepMetrics.js` untuk menghitung IAE, ISE, overshoot (%), rise time (10%–90%), dan settling time (pita ±2%) hanya dari data `quality === 'good'`.
- `src/metrics/testRunManager.js` dan `src/api/routes/testRuns.js` (`/api/test-runs`, `/api/test-runs/compare`, `/api/test-runs/:id`, `/api/test-runs/:id/stop`, `/api/test-runs/:id/export`) dengan orkestrasi `cmd/controller` dan `cmd/setpoint`.
- `public/js/pages/evaluasi.js` dengan pemilih uji tersimpan, dialog "Mulai uji baru" (khusus `engineer`), grafik respons step uPlot overlay + pita penetapan 2%, tabel metrik (sorotan hijau nilai terbaik), serta ekspor laporan CSV.
- `tests/metrics.test.js` untuk uji unit perhitungan metrik step.

## [0.7.0] - Tahap 7: Manajemen Alarm (ISA-18.2) & Halaman Alarm
### Ditambahkan
- `src/alarms/alarmManager.js` mengimplementasikan logika ISA-18.2: prioritas (`low`, `medium`, `high`, `critical`), on-delay, deadband, anti-duplikat, siklus `active` → `acknowledged` → `cleared`, serta deteksi komunikasi hilang (`COMM_LOST`).
- `src/api/routes/alarms.js` menyediakan `/api/alarms`, `/api/alarms/stats`, dan `/api/alarms/:id/ack` (`operator`/`engineer` + `audit_log`).
- Integrasi evaluasi alarm ke `src/server.js` dan emisi `alarm:update` melalui Socket.IO.
- `public/js/pages/alarm.js` (4 kartu ringkasan prioritas, tabel alarm aktif dengan tombol Akui berkonfirmasi, riwayat berfilter, grafik batang 12 jam terakhir dengan garis acuan) dan tombol Akui pada Overview.
- `tests/alarms.test.js` untuk uji unit on-delay, anti-duplikat, pengakuan, deadband, dan `COMM_LOST`.

## [0.6.0] - Tahap 6: Autentikasi, Peran, Perintah Terkontrol & Panel Kontrol
### Ditambahkan
- Dependensi `jsonwebtoken`.
- `src/db/auditRepo.js` untuk pencatatan `audit_log` (append-only).
- `src/api/middleware/auth.js` untuk verifikasi JWT dari cookie `httpOnly` dan middleware RBAC (`viewer`, `operator`, `engineer`).
- `src/api/routes/auth.js` (`/api/auth/login` dengan rate limiting, `/api/auth/logout`, `/api/auth/me`).
- `src/api/routes/cmd.js` (`/api/cmd/mode`, `/api/cmd/setpoint`, `/api/cmd/output-manual`) dengan validasi `zod`, pembatasan laju, pencatatan `audit_log` & `events`, serta publikasi MQTT QoS 1.
- `public/js/components/modals.js` untuk dialog konfirmasi dan dialog masuk (login).
- Pembaruan `public/js/components/shell.js`, `public/js/pages/overview.js`, dan `public/js/app.js` untuk menampilkan panel **Kontrol proses** interaktif (khusus `operator`/`engineer`) dan menyembunyikan menu `Konfigurasi` dari selain `engineer`.
- `tests/auth_cmd.test.js` untuk menguji 401/403/200, audit log, events, dan validasi rentang perintah.

## [0.5.0] - Tahap 5: Halaman Tren, Events & Ekspor CSV
### Ditambahkan
- `src/db/telemetryRepo.js` dan `src/db/eventsRepo.js` untuk kueri historis (pemilihan otomatis mentah vs `telemetry_1m`, maks 2000 titik), statistik, pencatatan peristiwa, dan ekspor CSV.
- `src/api/routes/telemetry.js` menyediakan `/api/telemetry`, `/api/telemetry/stats`, `/api/events`, dan `/api/export/telemetry.csv`.
- Pencatatan otomatis peristiwa `setpoint_change`, `mode_change`, dan `controller_change` di `src/server.js`.
- `public/js/pages/tren.js` dengan grafik uPlot dual-axis, garis setpoint tangga putus-putus, zoom, toggle seri, penanda vertikal `events`, 4 kartu statistik, dan ekspor CSV.
- `tests/telemetry_api.test.js` untuk uji unit repositori telemetri, downsampling, statistik, CSV, dan events.

## [0.4.0] - Tahap 4: Halaman Fuzzy
### Ditambahkan
- `public/js/components/fuzzySvg.js` untuk menggambar kurva fungsi keanggotaan dan kurva agregasi + garis centroid secara dinamis dengan SVG buatan sendiri.
- `public/js/pages/fuzzy.js` menampilkan 3 kartu perbandingan (PWM ESP32, PWM backend, selisih dengan toleransi yang dapat diatur), 2 kurva fungsi keanggotaan (suhu & kelembapan), matriks aturan 3×3, serta kurva agregasi & centroid.
- Pembaruan `public/css/main.css` dan rute `#/fuzzy` di `public/js/app.js`.

## [0.3.0] - Tahap 3: Mesin Fuzzy Mamdani, API Realtime, Kerangka Frontend & Overview
### Ditambahkan
- Dependensi `express`, `socket.io`, `helmet`, dan aset lokal `uplot` + `socket.io.esm.min.js` di `public/`.
- `src/fuzzy/schema.js` dan `src/fuzzy/engine.js` sebagai mesin Fuzzy Mamdani murni (trapesium/segitiga, AND=min, implikasi=min, agregasi=max, centroid resolusi 0.5, clamp 0–100) beserta validasi `zod`.
- `src/state/runtimeState.js` untuk snapshot telemetri langsung, deteksi data basi (`stale`), shadow fuzzy, dan ring buffer tren 10 menit.
- `src/realtime/socket.js` (Socket.IO dengan pembatasan emisi telemetri maks 1x/detik per klien).
- `src/api/app.js` dan `src/server.js` dengan endpoint `/api/health`, `/api/overview`, `/api/fuzzy/state`, serta penutupan aman (`SIGINT`/`SIGTERM`).
- Kerangka antarmuka web neo-brutalist (`public/index.html`, `public/css/main.css`, `public/js/components/shell.js`, `public/js/app.js`) dengan tema terang/gelap, rute hash, dan tab **Overview** hanya-baca (`public/js/pages/overview.js`).
- `tests/fuzzy.test.js` untuk uji unit mesin fuzzy dan validasi definisi.

## [0.2.0] - Tahap 2: Klien MQTT, Validasi Payload, Batch Buffer & Simulator
### Ditambahkan
- Dependensi `mqtt` (MQTT.js).
- `src/mqtt/schemas.js` untuk validasi payload telemetri dan status menggunakan `zod` tanpa menghentikan proses bila cacat.
- `src/db/telemetryBuffer.js` untuk penyangga memori dan penulisan batch dalam satu transaksi SQLite (tiap 5 detik atau 200 baris, flush saat `stop()`/`SIGTERM`).
- `src/db/deviceRepo.js` untuk pencatatan status `online`/`offline` (LWT), RSSI, dan firmware pada tabel `devices`.
- `src/mqtt/pipeline.js` dan `src/mqtt/client.js` untuk berlangganan topik ISA-95 (`telemetry`, `status`, `alarm`, `cmd/ack`) serta publikasi perintah QoS 1.
- `scripts/simulator.js` sebagai simulator ESP32 dengan model plant orde satu (mendukung `fuzzy`, `onoff`, `pid`), LWT, dan respons perintah `cmd/*`.
- `tests/mqtt_pipeline.test.js` untuk uji unit validasi payload, batch buffer, dan integrasi pipeline ke SQLite.

## [0.1.0] - Tahap 1: Fondasi Proyek, Konfigurasi, Logger, Migrasi & Seed
### Ditambahkan
- `package.json` (`type: module`), `.gitignore`, `.env.example`, dan `CHANGELOG.md`.
- `src/config/index.js` dengan validasi konfigurasi lingkungan menggunakan `zod`.
- `src/utils/logger.js` menggunakan `pino` (menulis ke stdout tanpa file log untuk melindungi eMMC, dengan redaksi field sensitif).
- `src/db/connection.js` menggunakan modul bawaan `node:sqlite` (`DatabaseSync`) dengan mode WAL, `synchronous = NORMAL`, `busy_timeout = 5000`, dan `foreign_keys = ON`.
- `src/db/migrate.js` dan `src/db/migrations/001_initial.js` untuk skema berversi (`schema_version`) dan 10 tabel inti beserta indeks dan pemicu `audit_log` append-only.
- `src/db/seed.js` untuk pengguna awal (`viewer`, `operator`, `engineer`), `fuzzy_config` versi 1, dan `alarm_config` awal.
- `tests/db.test.js` untuk menguji WAL, migrasi idempoten, seed idempoten, dan proteksi `audit_log`.
