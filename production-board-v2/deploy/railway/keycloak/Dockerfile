FROM quay.io/keycloak/keycloak:26.7.4 AS builder

ENV KC_DB=postgres \
    KC_HEALTH_ENABLED=true \
    KC_METRICS_ENABLED=true

RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.7.4

COPY --from=builder /opt/keycloak/ /opt/keycloak/
COPY --chown=keycloak:keycloak deploy/railway/keycloak/start.sh /opt/keycloak/bin/railway-start.sh
COPY --chown=keycloak:keycloak deploy/railway/keycloak/realm.json /opt/keycloak/data/import/inovatech-realm.json

ENV KC_DB=postgres \
    KC_DB_TLS_MODE=verify-server \
    KC_DB_TLS_TRUST_STORE_FILE=/tmp/railway-postgres-ca.pem \
    KC_HTTP_ENABLED=true \
    KC_HTTP_PORT=8080 \
    KC_PROXY_HEADERS=xforwarded \
    KC_HEALTH_ENABLED=true \
    KC_METRICS_ENABLED=true

EXPOSE 8080

ENTRYPOINT ["/bin/bash", "/opt/keycloak/bin/railway-start.sh"]
