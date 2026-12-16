#!/usr/bin/env bash
# Skrip pembuatan sertifikat self-signed CA & Server untuk Mosquitto TLS di jaringan lokal (LAN)
set -euo pipefail

OUT_DIR="${1:-/etc/mosquitto/certs}"
SERVER_IP="${2:-192.168.1.100}"

mkdir -p "$OUT_DIR"
cd "$OUT_DIR"

# 1. Buat CA
openssl genrsa -out ca.key 2048
openssl req -x509 -new -nodes -key ca.key -sha256 -days 1825 \
  -subj "/CN=FuzzyHMI-Local-CA" -out ca.crt

# 2. Buat Server key & CSR dengan SAN IP LAN
openssl genrsa -out server.key 2048
cat > san.cnf <<EOF
[req]
distinguished_name = req_distinguished_name
req_extensions = v3_req
prompt = no

[req_distinguished_name]
CN = $SERVER_IP

[v3_req]
subjectAltName = @alt_names

[alt_names]
IP.1 = $SERVER_IP
IP.2 = 127.0.0.1
DNS.1 = localhost
EOF

openssl req -new -key server.key -out server.csr -config san.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days 825 -sha256 -extensions v3_req -extfile san.cnf

chmod 640 ca.key server.key
echo "Sertifikat selesai dibuat di $OUT_DIR untuk IP $SERVER_IP"
