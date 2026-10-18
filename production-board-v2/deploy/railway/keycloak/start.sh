#!/bin/bash
set -euo pipefail

if [[ -z "${KC_DB_CA_PEM:-}" ]]; then
  printf 'KC_DB_CA_PEM is required for PostgreSQL certificate verification\n' >&2
  exit 1
fi

if [[ "${KC_DB_CA_PEM}" != *"-----BEGIN CERTIFICATE-----"* || "${KC_DB_CA_PEM}" != *"-----END CERTIFICATE-----"* ]]; then
  printf 'KC_DB_CA_PEM must contain a PEM certificate\n' >&2
  exit 1
fi

umask 077
printf '%s\n' "${KC_DB_CA_PEM}" > /tmp/railway-postgres-ca.pem
unset KC_DB_CA_PEM
export KC_DB_TLS_MODE=verify-server
export KC_DB_TLS_TRUST_STORE_FILE=/tmp/railway-postgres-ca.pem

exec /opt/keycloak/bin/kc.sh start --optimized --import-realm
