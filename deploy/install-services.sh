#!/usr/bin/env bash
# Skrip pemasangan service systemd untuk Mosquitto (MQTT) dan Web/Backend Fuzzy HMI di STB
set -euo pipefail

APP_DIR="${1:-/mnt/sdcard/fuzzy-hmi}"
NODE_BIN="$(command -v node)"

if [ -z "$NODE_BIN" ]; then
  echo "Error: Node.js tidak ditemukan di PATH"
  exit 1
fi

echo "Menggunakan Node.js: $NODE_BIN ($($NODE_BIN -v))"
echo "Direktori aplikasi : $APP_DIR"

# 1. Buat user sistem fuzzyhmi bila belum ada & atur izin SD card
sudo useradd -r -s /usr/sbin/nologin fuzzyhmi 2>/dev/null || true
sudo chown -R fuzzyhmi:fuzzyhmi "$APP_DIR"

# 2. Sesuaikan ExecStart & path pada berkas service
for svc in fuzzy-hmi.service fuzzy-hmi-backup.service fuzzy-hmi-sim.service; do
  sed -i "s|/usr/bin/node|$NODE_BIN|g" "$APP_DIR/deploy/$svc"
  sed -i "s|/mnt/sdcard/fuzzy-hmi|$APP_DIR|g" "$APP_DIR/deploy/$svc"
done

# 3. Pasang unit systemd
sudo cp "$APP_DIR/deploy/fuzzy-hmi.service" /etc/systemd/system/
sudo cp "$APP_DIR/deploy/fuzzy-hmi-backup.service" /etc/systemd/system/
sudo cp "$APP_DIR/deploy/fuzzy-hmi-backup.timer" /etc/systemd/system/
sudo cp "$APP_DIR/deploy/fuzzy-hmi-sim.service" /etc/systemd/system/

sudo systemctl daemon-reload

# 4. Aktifkan Mosquitto (MQTT) dan Web/Backend Fuzzy HMI
if systemctl list-unit-files | grep -q '^mosquitto.service'; then
  sudo systemctl enable --now mosquitto.service
fi
sudo systemctl enable --now fuzzy-hmi.service
sudo systemctl enable --now fuzzy-hmi-backup.timer

echo ""
echo "Selesai! Status layanan:"
sudo systemctl is-active mosquitto.service || true
sudo systemctl is-active fuzzy-hmi.service || true
echo "Untuk menyalakan simulator ESP32 sebagai service (opsional):"
echo "  sudo systemctl enable --now fuzzy-hmi-sim.service"
