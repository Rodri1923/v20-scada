#!/bin/sh
# Certificado autofirmado SOLO para pruebas locales.
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=localhost" \
  -keyout certs/key.pem -out certs/cert.pem
echo "Listo. Corré: TLS_KEY=certs/key.pem TLS_CERT=certs/cert.pem npm run dev"
