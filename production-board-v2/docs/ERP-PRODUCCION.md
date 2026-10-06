# Instalación real (APP_ENV=produccion)

Qué necesita el sistema para correr con un laboratorio real y en qué orden se prepara. El proveedor de nube, el
dominio y el proveedor de identidad aún no están elegidos (D9 y D10 en `docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md`
§1.3). Esta guía describe solo lo que el código exige. El desarrollo local está en `ERP-LOCAL-MAC.md`.

## 1. Piezas

| Pieza | Qué es | Notas |
|---|---|---|
| PostgreSQL 18 | Una base para el laboratorio | Dos roles con nombre fijo: `innovatech_owner` (dueño: migra e instala) e `innovatech_api` (la API). TLS hacia la base por omisión (`DB_SSL=require`). |
| Proveedor OIDC | Cuentas de las personas (Keycloak u otro compatible) | Un cliente confidencial con redirección a `https://<origen>/auth/callback`. |
| API (Node 22) | `node apps/api/src/server.js` | Atiende `/api` y `/auth`; incluye el despachador de eventos. Escucha en `API_HOST:API_PORT` (por omisión `127.0.0.1:3120`), detrás de un proxy https. |
| Web | `npm run build` → `dist/apps/web` | Archivos estáticos. El mismo origen https sirve la web y reenvía `/api` y `/auth` a la API. |

## 2. Variables de entorno de la API

Sin valores por omisión para credenciales: si falta una, la API no arranca y nombra la variable. Los secretos van en
el gestor de secretos del servicio donde corre, nunca en el repositorio ni en un archivo `.env`.

| Variable | Obligatoria | Ejemplo / valor por omisión | Uso |
|---|---|---|---|
| `APP_ENV` | sí | `produccion` | Entorno. `desarrollo` es la pila local. |
| `APP_ORIGIN` | sí | `https://portal.<dominio>` | Origen https del portal (sin ruta). Fija la redirección OIDC y la comprobación CSRF. |
| `OIDC_ISSUER` | sí | `https://<proveedor>/realms/<realm>` | Emisor OIDC (https). |
| `OIDC_CLIENT_ID` | sí | — | Cliente del portal en el proveedor. |
| `OIDC_CLIENT_SECRET` | sí, secreto | — | Secreto de ese cliente. |
| `DB_HOST` | sí | — | Servidor de PostgreSQL. |
| `DB_PORT` | no | `5432` | |
| `DB_NAME` | sí | — | Base del laboratorio. |
| `DB_PASSWORD` | sí, secreto | — | Contraseña de `innovatech_api`. `migrar` se la asigna al rol. |
| `DB_SSL` | no | `require` | `require` (TLS verificado) o `disable`. |
| `DB_POOL_MAX` | no | `10` | Conexiones de la API. |
| `DB_OWNER_PASSWORD` | solo administración, secreto | — | Contraseña de `innovatech_owner`. La piden `migrar`, `instalar`, `vincular-identidad` y la auditoría; la API no. |
| `API_HOST` / `API_PORT` | no | `127.0.0.1` / `3120` | Dónde escucha la API. |
| `LAB_TIMEZONE` | no | `America/Mexico_City` | Zona horaria del laboratorio (confirmada por el responsable). |

Comportamiento en producción: las cookies llevan `Secure`, `HttpOnly` y `SameSite=Lax`. El origen y el emisor OIDC
solo se aceptan por https. La semilla de ejemplo y las recetas de referencia se niegan a correr.

## 3. Primera instalación

Desde `production-board-v2`, con las variables del §2 (incluida `DB_OWNER_PASSWORD`):

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run migrar        # crea el esquema, el rol innovatech_api (si falta) y le asigna DB_PASSWORD
npm run instalar -- --admin-nombre "Nombre del responsable" --admin-subject "<sub de su cuenta OIDC>" [--admin-correo …]
npm run build         # web estática en dist/apps/web
```

`instalar` corre una sola vez y crea solo lo estructural:

- el laboratorio;
- «Administración del laboratorio» y 9 roles **propuestos**, rotulados «· propuesta» para que el laboratorio los ajuste
  en Configuración;
- el primer administrador, con su cuenta OIDC;
- el almacén predeterminado («Almacén principal», renombrable);
- el modo de incorporación inicial (orden completa).

No carga catálogo, precios, clientes, recetas ni ajustes: el administrador los captura en el portal. Mientras falte un
ajuste, la pantalla que lo necesita lo dice (409 `CONFIGURACION_PENDIENTE`).

El «sub» del administrador lo da el proveedor OIDC (en Keycloak: Usuarios › el usuario › ID).

## 4. Operación

- **Proceso de la API:** correrla bajo un supervisor que la reinicie si termina (systemd, el del contenedor o el de la
  plataforma). Una conexión que la base corta ya no la tumba: se descarta, queda una línea `{"where":"pg-pool"}` o
  `{"where":"pg-cliente-en-uso"}` en el registro, y la petición que la usaba responde 503 con su clave intacta. Otro
  fallo fatal sí termina el proceso.
- **Actualizar:** `npm run migrar` antes de arrancar la versión nueva. Las migraciones integradas no se editan; cada
  cambio es una migración nueva (lo comprueba CI).
- **Recuperar el acceso de un administrador** (cambió su cuenta en el proveedor):
  `npm run vincular-identidad -- --usuario <id del usuario> --subject <sub nuevo>`. No concede permisos.
- **Auditoría de Inventarios** (solo lectura): `node apps/api/src/auditar-inventario.js`.
- **Respaldos:** los del servicio de PostgreSQL elegido. `npm run erp:respaldo` y `erp:restaurar` son solo para la pila
  local de desarrollo. Objetivos que decidió David el 2026-10-06 (AUD-17):
  - se pierden como máximo 15 minutos de datos, con recuperación a un instante (PITR);
  - respaldos diarios guardados 30 días y uno mensual guardado 12 meses, en otra región;
  - se restaura en 4 horas o menos, en horario laboral;
  - responsable: David o quien designe.

## 5. Pendiente antes de salir a producción

- Elegir y contratar la nube, el dominio y el proveedor de identidad (con el OK de David).
- Definir cómo se crean los dos roles en la base administrada. Las migraciones crean `innovatech_api` si el dueño puede
  crear roles; si no, lo crea antes quien administra la base.
- Montar el proxy https que sirve la web y reenvía `/api` y `/auth`.
- Escribir el procedimiento de desastre (roles, permisos de la base, marcador, `migrar` y auditoría de Inventarios) y
  hacer un simulacro de restauración con fecha y duración. Después, uno cada 3 meses (AUD-17).
- Probar la instalación de punta a punta en ese entorno. En local ya lo prueban `test-aislado/instalar.test.js` y
  `tests/instalacion.e2e.mjs`.
