# Despliegue en Railway: variables obligatorias de la API

Servicio `api` (no hay Dockerfile propio aquí; `web/` y `keycloak/` sí). Con `APP_ENV=produccion` la API no tiene valores
por omisión: si falta una variable obligatoria, no arranca, lo dice en su línea `arranque_fallido` y Railway conserva el
despliegue anterior.

| Variable | Valores | Obligatoria | Nota |
|---|---|---|---|
| `ERP_ARCHIVOS_PROVEEDOR` | `s3`, `bytea` o `disco` | Sí, desde la fase 2 (`apps/api/src/dominio/almacenamiento-archivos.js:17`) | Railway «production» declara `s3` (leído el 2026-11-19, con `ERP_ARCHIVOS_S3_BUCKET`, `_REGION`, `_DESTINO` y `_CIFRADO`). «rendimiento» declara `bytea` en `carga` desde el 2026-11-22 (David). Con `s3` o `disco` van sus variables propias (`docs/ERP-ARCHIVOS-ALMACENAMIENTO.md`). Detalle: `docs/ERP-OPERACION-PILOTO.md` §1. Paso 4 de `docs/ERP-LISTA-ARRANQUE.md`. |
| `ERP_ALTA_CLASICA` | `pruebas` o sin declarar | No (`apps/api/src/config.js`, candado en `apps/api/src/orders.js`) | Alta clásica `POST /api/v1/orders` (sin la Captura), solo para pruebas (David, 2026-11-23). Sin declarar responde 403 `ALTA_CLASICA_CERRADA`: «production» **no** la declara. «rendimiento» debe declarar `pruebas` **antes** de recibir este cambio, porque las herramientas de `dev/erp/volumen` crean órdenes por esa ruta. Cualquier otro valor detiene el arranque. |

Declarar o cambiar una variable en Railway es un cambio de infraestructura: requiere la autorización de David.
