# Servicio de carga para la prueba de rendimiento en Railway (David, 2026-11-18): corre el arnés de volumen sin el Mac.
# Lleva el repositorio de production-board-v2 completo (sin node_modules ni dist), Node 22, psql y socat. El PostgreSQL
# es un servicio aparte del mismo entorno; aquí se alcanza por un túnel en 127.0.0.1:55465 (ver arrancar.sh).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client socat ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace=@lab-inovatech/api --include-workspace-root=false --ignore-scripts --no-audit --no-fund
COPY . .
ARG ERP_COMMIT=desconocido
ENV ERP_COMMIT=$ERP_COMMIT PATH=/app/dev/erp/railway-carga/bin:$PATH APP_ENV=desarrollo \
    ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_PRUEBAS_OIDC_PORT=58092 ERP_OIDC_PORT=58092 \
    PGUSER=innovatech_owner PGPASSWORD=innovatech_local_owner
CMD ["/app/dev/erp/railway-carga/arrancar.sh"]
