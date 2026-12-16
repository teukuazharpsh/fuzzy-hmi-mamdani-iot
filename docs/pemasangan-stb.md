# Panduan Pemasangan di STB B860H v2.1 (Armbian)

Panduan langkah demi langkah memasang sistem supervisi **Fuzzy HMI Mamdani IoT** pada STB B860H v2.1 (RAM 2 GB, eMMC 8 GB, Armbian tanpa antarmuka grafis, terhubung LAN).

---

## 1. Persiapan Sistem & Node.js LTS (>= 22.5 / 24)
Proyek ini memakai modul bawaan `node:sqlite`, sehingga tidak membutuhkan kompilasi native (`build-essential`/`python3`).

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git mosquitto mosquitto-clients openssl

# Periksa arsitektur STB (umumnya aarch64 atau armv7l)
uname -m

# Pasang Node.js 24 LTS (atau 22.x >= 22.5)
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

---

## 2. Konfigurasi Eclipse Mosquitto (TLS Port 8883, Autentikasi & ACL)
1. Buat sertifikat self-signed untuk IP LAN STB (misal `192.168.1.100`):
```bash
sudo bash /opt/fuzzy-hmi/deploy/gen-certs.sh /etc/mosquitto/certs 192.168.1.100
sudo chown -R mosquitto:mosquitto /etc/mosquitto/certs
```
2. Buat akun pengguna MQTT (`backend` dan `esp32`):
```bash
sudo mosquitto_passwd -c /etc/mosquitto/passwd backend
sudo mosquitto_passwd /etc/mosquitto/passwd esp32
```
3. Salin konfigurasi Mosquitto dan ACL:
```bash
sudo cp /opt/fuzzy-hmi/deploy/mosquitto.conf /etc/mosquitto/conf.d/fuzzy-hmi.conf
sudo cp /opt/fuzzy-hmi/deploy/mosquitto.acl /etc/mosquitto/acl
sudo systemctl restart mosquitto
sudo systemctl enable mosquitto
```

---

## 3. Pemasangan Aplikasi Backend & HMI
1. Buat user sistem dan direktori aplikasi:
```bash
sudo useradd -r -s /usr/sbin/nologin fuzzyhmi || true
sudo mkdir -p /opt/fuzzy-hmi
sudo chown -R $USER:$USER /opt/fuzzy-hmi
```
2. Salin/clone repositori ke `/opt/fuzzy-hmi` lalu pasang dependensi produksi:
```bash
cd /opt/fuzzy-hmi
npm ci --omit=dev
```
3. Buat dan sesuaikan `.env`:
```bash
cp .env.example .env
nano .env
```
Pastikan nilai berikut diisi untuk produksi:
- `NODE_ENV=production`
- `MQTT_URL=mqtts://127.0.0.1:8883`
- `MQTT_USERNAME=backend`
- `MQTT_PASSWORD=<password_backend>`
- `MQTT_CA_PATH=/etc/mosquitto/certs/ca.crt`
- `JWT_SECRET=<string acak minimal 32 karakter>`
- `SEED_VIEWER_PASS`, `SEED_OPERATOR_PASS`, `SEED_ENGINEER_PASS` diubah sebelum `seed`.

4. Jalankan migrasi dan seed awal:
```bash
npm run migrate
npm run seed
sudo chown -R fuzzyhmi:fuzzyhmi /opt/fuzzy-hmi
```

---

## 4. Layanan `systemd` & Jadwal Cadangan Harian
```bash
sudo cp /opt/fuzzy-hmi/deploy/fuzzy-hmi.service /etc/systemd/system/
sudo cp /opt/fuzzy-hmi/deploy/fuzzy-hmi-backup.service /etc/systemd/system/
sudo cp /opt/fuzzy-hmi/deploy/fuzzy-hmi-backup.timer /etc/systemd/system/

sudo systemctl daemon-reload
sudo systemctl enable --now fuzzy-hmi.service
sudo systemctl enable --now fuzzy-hmi-backup.timer

# Periksa status dan log (journald, tanpa menulis file log ke eMMC)
sudo systemctl status fuzzy-hmi.service
journalctl -u fuzzy-hmi.service -f
```

---

## 5. Uji Beban Ringan di STB (1 Jam, 1 Pesan/Detik)
1. Jalankan simulator dari PC lain atau di STB dengan mengarah ke broker TLS:
```bash
node scripts/simulator.js
```
2. Pantau pemakaian memori dan ukuran database selama 1 jam:
```bash
# Memori proses (target RSS < 200 MB)
curl -s http://localhost:4000/api/health | jq '.memoryMB, .database'

# Ukuran berkas SQLite & WAL
ls -lh /opt/fuzzy-hmi/data/
```
3. Uji pencadangan manual:
```bash
sudo -u fuzzyhmi npm run backup
ls -lh /opt/fuzzy-hmi/backups/
```
