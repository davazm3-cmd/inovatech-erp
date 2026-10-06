# Inovatech ERP

Sistema del laboratorio dental Inovatech (portal LABDEN 2.0). Cubre la captura y el flujo de órdenes de trabajo,
producción por estaciones y rutas, calidad, destajo y nómina, inventarios (recepción, surtido, custodia, consumo y
compras), equipos, logística, finanzas (cuentas por cobrar y por pagar), clientes y dentistas, inteligencia de negocios y
configuración.

Está en construcción. La SPEC de Captura de orden (v1.0, aprobada por David) se construye por fases según su plan.

## Estructura

| Carpeta | Contenido |
|---|---|
| `production-board-v2/apps/api` | API Fastify 5 + PostgreSQL 18 (`migrations/`, `src/`, pruebas en `test-erp/` y `test-aislado/`) |
| `production-board-v2/apps/web` | Portal React 18 + Vite 7 + Tailwind |
| `production-board-v2/shared` | Modelo dental compartido por API y web |
| `production-board-v2/dev` | Pila local (Docker Compose, Keycloak), arnés de pruebas aislado y clúster desechable |
| `production-board-v2/tests` | Pruebas de navegador (Playwright), pruebas de presentación y el oráculo de precios de la SPEC |
| `production-board-v2/docs` | Diseño, guías, matriz de cobertura, pendientes y decisiones |
| `docs/specs` | SPEC de Captura de orden y su plan de construcción |
| `.github/workflows/ci.yml` | CI de verificación (sin despliegues) |

## Empezar

- **Desarrollo local:** `production-board-v2/docs/ERP-LOCAL-MAC.md`. Node 22 (`.nvmrc`) y Docker. `npm run erp:up`,
  `erp:migrate`, `erp:seed`, `erp:api` y `erp:web`, con datos de ejemplo.
- **Instalación real:** `production-board-v2/docs/ERP-PRODUCCION.md`. `APP_ENV=produccion`, `npm run migrar` y
  `npm run instalar`, sin datos de ejemplo.
- **Pruebas** (desde `production-board-v2`):
  - `npm test`, `npm run lint` y `npm run build`;
  - API con el arnés aislado: `npm run test:api`;
  - migrador, privilegios e instalación: `npm run test:db-isolation`;
  - navegador: ERP-LOCAL-MAC §5.

## Reglas de trabajo

`AGENTS.md`:

- ramas `main` y `dev`; todo cambio va a `dev` y `main` solo con el OK de David;
- las migraciones integradas no se editan;
- las verificaciones se corren solo con el arnés aislado;
- sin datos reales ni credenciales en el repositorio.

## Estado y decisiones

- `production-board-v2/docs/ERP-PENDIENTES.md`: lo construido por fase, con sus pruebas. La §12 cubre la limpieza
  previa a la primera subida.
- `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` y `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`: lo que decide el
  laboratorio o David.
- `production-board-v2/docs/ERP-MATRIZ-COBERTURA.md`: cada función con su endpoint, sus tablas y su verificación.

Siguiente, en orden:

1. Construir la Captura de orden (`docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md`, fases F0 a F10).
2. Levantar en el laboratorio sus datos reales y las decisiones que esperan su práctica.
3. Elegir la nube, el dominio y el proveedor de identidad, y salir a producción con el portal (D9 y D10).
