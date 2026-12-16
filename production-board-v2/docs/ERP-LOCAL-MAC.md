# ERP local en macOS (entorno de desarrollo)

Aplicación completa —frontend, API y base de datos— ejecutándose en la Mac (`APP_ENV=desarrollo`, que los scripts
`npm run erp:*` ya fijan), con datos **de ejemplo**. Todo escucha solo en `127.0.0.1`. La instalación real está en
`ERP-PRODUCCION.md`. Probado en Apple M5 (arm64) con macOS 26.6.2 y Docker 29.3.1; las imágenes usadas (PostgreSQL 18,
Keycloak 26.7.4) tienen variante arm64 nativa.

| Servicio | Dirección | Persistencia |
|---|---|---|
| Web (Vite) | http://127.0.0.1:3020 | — (hace de proxy de `/api` y `/auth`) |
| API (Fastify + despachador de eventos) | http://127.0.0.1:3120 | — |
| PostgreSQL 18 | 127.0.0.1:55441, base `innovatech_erp_local` | volumen Docker `inovatech-erp-local_erp-postgres` |
| Keycloak 26.7.4 (OIDC de ensayo) | http://127.0.0.1:58091, realm `innovatech-local` | se reimporta del archivo generado al arrancar |
| Keycloak de pruebas (solo el arnés) | http://127.0.0.1:58092, proyecto `inovatech-erp-e2e`, realm sintético | `entorno-prueba.mjs` lo genera y levanta si no responde; el de 58091 lleva la contraseña del portal |

Los puertos y el nombre del proyecto se cambian en `.env` (copiar de `.env.example`; no contiene secretos).

## 1. Requisitos (una vez)

1. Docker Desktop para Mac (Apple Silicon) en ejecución.
2. Node 22 (el repositorio fija la versión en `.nvmrc`): `nvm install && nvm use`.
3. Dependencias, desde `production-board-v2`:

```sh
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npx playwright install chromium   # solo si va a correr las pruebas de navegador
```

4. Gancho de Git `pre-push` (versionado en `.githooks/`), una vez por clon; vale para todos sus worktrees. Desde la raíz
   del repositorio:

```sh
git config core.hooksPath .githooks
git config --get core.hooksPath   # debe decir .githooks
```

   Antes de cada `git push` corre `npm run verificar` sobre el commit que se sube y bloquea la subida si algo falla.
   Revisa lint, build, `npm test`, las migraciones integradas contra la última `origin/dev` conocida (no hace fetch),
   `npm audit` y gitleaks sobre los commits que el remoto aún no tiene. Tarda unos 20 s. Necesita Node 22 (lo toma de nvm
   si la terminal tiene otro) y gitleaks o Docker. Lint, build y unitarias ven el árbol de trabajo; si hay cambios sin
   commit, la tabla lo avisa. No se salta con `git push --no-verify` sin el OK de David (AGENTS.md, §Verificación). A
   mano: `npm run verificar` (opciones en `dev/erp/verificar-pr.mjs`).

## 2. Primer arranque

```sh
cp .env.example .env        # opcional: los valores por defecto ya funcionan
npm run erp:up              # genera el realm, levanta PostgreSQL y Keycloak y espera a que estén sanos
npm run erp:migrate         # aplica las migraciones y verifica privilegios del rol de ejecución
npm run erp:seed            # SOLO la primera vez: carga datos de ejemplo (usuarios, catálogos, clientes, órdenes)
npm run erp:auditar-inventario   # opcional: comprueba cantidades y costos de Inventarios (solo lectura)
```

La semilla de Inventarios escribe una historia de ~210 días en orden (reservas, surtido a la custodia de producción,
consumo, devoluciones, pérdidas, retrabajo, recall, cuarentena, faltantes y compras) y termina auditando su consistencia:
si algo no cuadra, la instalación se aborta. Detalle en `ERP-PENDIENTES.md` §11.8.

Para ver el sistema como lo recibe un laboratorio real (sin datos de ejemplo), en una base recién migrada use la
instalación en lugar de la semilla, con `admin-lab` del Keycloak local como primer administrador:

```sh
APP_ENV=desarrollo npm run instalar -- --admin-nombre "Administración" --admin-subject 55555555-5555-4555-8555-555555555501
```

**Base de trabajo creada antes del 2026-10-06.** Las migraciones se reescribieron por última vez antes de subir el
repositorio, así que `erp:migrate` rechaza esa base (`HISTORIAL_INCOMPATIBLE`). Se recrea vacía y se vuelve a sembrar.
Se pierde lo que se haya capturado en ella:

```sh
docker exec inovatech-erp-local-postgres-1 psql -U innovatech_owner -d postgres -c 'DROP DATABASE innovatech_erp_local WITH (FORCE)' -c 'CREATE DATABASE innovatech_erp_local OWNER innovatech_owner'
npm run erp:migrate && npm run erp:seed
```

**Reglas de aviso de una base de trabajo existente (AUD-64).** La semilla no vuelve a correr sobre una base ya sembrada,
pero `npm run erp:migrate` crea las reglas de aviso que le falten, una por cada tipo de `apps/api/src/avisos-catalogo.js`,
con el comportamiento de fábrica, y no toca las que ya tiene. En una base sembrada antes de AUD-61 crea la de «OC
aprobada»; en una sembrada antes de la 068, también las que no traía la semilla vieja. Lo dice en su salida y lo anota en
Configuración › Auditoría con la acción «Reglas aviso creadas», a nombre de `admin-lab`, que en la semilla tiene la
concesión directa de administrar accesos. La regla de `inventario.compra` que ya existía se conserva (sin destinatario
desde la 068; antes, fija en quien aprueba compras): en los dos casos, «Compra por aprobar» sigue llegando a quien aprueba
compras. Ya no hace falta recrear la base.

Después, en dos terminales:

```sh
npm run erp:api             # terminal 1 · API en 3120 (incluye el despachador que crea reservas de material)
npm run erp:web             # terminal 2 · interfaz en 3020
```

Abrir **http://127.0.0.1:3020** (use `127.0.0.1`, no `localhost`: el callback OIDC está registrado con esa dirección)
y pulsar «Iniciar sesión». Usuarios sintéticos (contraseña común `Sintetico-local-123!`):

| Usuario | Rol | Para probar |
|---|---|---|
| `admin-lab` | Administración del laboratorio | todo, incluida la administración de usuarios |
| `coordinador` | Coordinación de producción | revisar/aprobar órdenes, tablero, rutas |
| `tecnico` | Técnico de producción | avanzar UP; sin economía ni revisión |
| `calidad` | Calidad | inspección, no conformidades, retrabajos |
| `almacen` | Almacén | inventarios |
| `logistica` | Logística | entregas, rutas de reparto |
| `finanzas` | Finanzas | cuentas por cobrar, pagos |
| `direccion` | Dirección | indicadores con economía |
| `recepcion` | Atención a clientes | captura de órdenes (`/ordenes`), Dentistas |

Para cambiar de usuario: menú del usuario → «Cerrar sesión» (Keycloak pide confirmar) → «Iniciar sesión».

## 3. Detener y reanudar (los datos se conservan)

```sh
# Ctrl+C en las terminales de erp:api y erp:web
npm run erp:down            # detiene y retira contenedores; el volumen con la base NO se borra
```

Para reanudar: `npm run erp:up`, `npm run erp:migrate` (no hace nada si no hay migraciones nuevas), `npm run erp:api`
y `npm run erp:web`. **No** vuelva a sembrar: `erp:seed` detecta la base inicializada y no sobrescribe nada.
`npm run erp:estado` muestra el estado de los contenedores. Los scripts rechazan `-v`/`--volumes`: nunca borran el volumen.

Empezar de cero sin tocar lo existente: use otro `ERP_COMPOSE_PROJECT` en `.env` (crea un volumen nuevo y vacío).

### Evaluación de material: almacén de cuarentena y permiso de Calidad

Una base sembrada desde cero ya tiene el permiso del rol Calidad (con la Bodega única, 270, no hay almacén de cuarentena: lo que
espera evaluación queda en su lote «en revisión»). Para una base que no lo tenga,
con la API y la web de trabajo levantadas:

```sh
node --env-file-if-exists=.env dev/erp/configurar-evaluacion.mjs     # inicia sesión como admin-lab
```

El script usa los comandos reales de la API, no SQL. Agrega `calidad.liberar_material` al rol Calidad si aún no lo tiene. Repetirlo no cambia nada. Asignar
el permiso a otro responsable se hace después en Configuración → Roles y permisos.

### Comprobar que los datos persisten

`tests/erp-persistencia.mjs` toma una huella de los datos (por la API con inicio de sesión real y por consulta a
PostgreSQL: conteos de 28 tablas, sumas de control de dinero, cantidades y contenido de archivos) y la compara después
de detener y volver a levantar todo. Solo lee:

```sh
node --env-file-if-exists=.env tests/erp-persistencia.mjs antes respaldos/huella.json
# Ctrl+C en erp:api y erp:web; npm run erp:down; npm run erp:up; npm run erp:api; npm run erp:web
node --env-file-if-exists=.env tests/erp-persistencia.mjs despues respaldos/huella.json   # → PERSISTENCIA OK
```

## 4. Respaldo y restauración

```sh
npm run erp:respaldo                                   # → respaldos/innovatech_erp_local-AAAAMMDD-HHMMSS.dump (+ sha256)
npm run erp:respaldo -- /ruta/a/otro/directorio        # destino alternativo
```

El respaldo es `pg_dump` en formato custom e incluye los archivos adjuntos (se guardan en la base). Restaurar
**reemplaza** el contenido de la base, por eso exige confirmación, que la API esté detenida y crea antes un respaldo
automático del estado actual:

```sh
# detener npm run erp:api (Ctrl+C)
npm run erp:restaurar -- respaldos/innovatech_erp_local-AAAAMMDD-HHMMSS.dump --confirmar
```

## 5. Pruebas

Cada suite se ejecuta con el **arnés aislado** `dev/erp/entorno-prueba.mjs`, que en cada corrida:

1. recrea una base de **prueba** propia (`innovatech_erp_local_test_<caso>`), migrada y sembrada;
2. arranca **su propia** API y **su propia** web en puertos dedicados (web 3021–3029, API 3121–3129; 3020/3120 son la
   aplicación de trabajo y nunca se usan), comprobando antes que estén libres;
3. ejecuta el comando con las variables de ese entorno;
4. al terminar —con éxito, con error o con Ctrl+C— detiene solo los procesos que lanzó y elimina su base de prueba
   (`--conservar` la deja para inspeccionarla).

Solo recrea o elimina bases que él mismo creó (las marca con el comentario `entorno-prueba`): si ya existe una base con
ese nombre de caso que no lleva la marca, se niega y pide otro `--caso`. Con `--instalar`, la base se instala
(`npm run instalar`, sin datos de ejemplo) en lugar de sembrarse.

La API que arranca lleva las listas de Órdenes, Tablero de producción, Consumo UP y Diferencias **exactas**
(`ERP_FRESCURA_LISTAS_S=0`; David, 2026-11-26): las suites siembran y cambian datos con su propia conexión, sin pasar por esa
API, y esperan verlos al instante; con la foto de hasta 30 s de producción (LIS-30) fallarían según qué termine primero. La
suite `erp-lis30-listas` ejercita el atraso real y exige `--frescura-listas 30`. Producción no admite 0.

Donde esta guía dice «el CI» se refiere al flujo de `ci.yml`, que ya no corre en GitHub (David, 2026-12-15): todo se corre
en local.

Para correr muchas suites seguidas (David, 2026-12-15; AGENTS.md, Infraestructura), desde `production-board-v2` con la
pila arriba y la web compilada (`npm run build`):

- `npm run test:navegador-completo`: todas las `tests/erp-*.e2e.mjs` y las cuatro de instalación, como el CI completo.
- `npm run test:navegador-completo -- --suites "a b c"`: esas suites, con las mismas opciones por suite que el CI
  (`--instalar`, `--frescura-listas 30`, guiones `*-browser.mjs`, logística encadenada).
  Las suites que recorren también Firefox (p. ej. `captura-s4-precios-dentistas`) necesitan `npx playwright install firefox`.
- `npm run test:api -- --seguir`: todos los grupos de la API aunque uno falle; al final lista los grupos rojos.

No toca la base de trabajo, otras bases ni procesos ajenos, y cada suite empieza siempre desde el mismo estado: el orden
entre suites ya no importa y cualquiera se puede repetir. Con `ERP_COMPOSE_PROJECT`, `ERP_DB_PORT` y `ERP_OIDC_PORT` se
dirige a otra pila Compose (la verificación de la fase 3 usó una pila de desarrollo propia, `inovatech-erp-dev`, en
55442/58092; sin esas variables usa `inovatech-erp-local`).

```sh
# Función (zsh y bash) para no repetir la ruta del arnés:
prueba() { node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs "$@"; }

# 1) API (crean sus propios datos; sin servidores: el despachador de una API en marcha procesaría en paralelo los
#    eventos que crean las pruebas).
prueba --caso api --sin-servidores -- npm run erp:test
# H-26 sobre una instalación real (sin datos de ejemplo): aprobar sin la configuración comercial responde 409. El CI la
# corre en el job de la suite de API (revisión de la etapa 3, R9 y R27).
prueba --caso instalacion_aprobacion --sin-servidores --instalar -- node --test tests/instalacion-aprobacion.e2e.mjs
# AUD-47 sobre una instalación real: una regla de aviso por cada tipo del catálogo y su ajuste (panel, correo y
# destinatario, con revisión y bitácora). Exige un laboratorio recién instalado, sin ajustes: base propia, como en el CI,
# que también la corre en el job de la suite de API. No la junte con instalacion-aprobacion en el mismo caso: esa la
# modifica antes y esta falla con «Esta suite exige un laboratorio recién instalado».
prueba --caso instalacion_avisos --sin-servidores --instalar -- node --test tests/instalacion-avisos.e2e.mjs
# AUD-121 sobre una instalación real: `npm run instalar` crea la cuenta «Sistema (planificador)» y el migrador la crea en
# una instalación sin ella. Base propia, como las dos de arriba.
prueba --caso instalacion_usuario_sistema --sin-servidores --instalar -- node --test tests/instalacion-usuario-sistema.e2e.mjs
# 219: la instalación deja las terminaciones cervicales de fábrica y el migrador las crea si no hay ninguna. Base propia.
prueba --caso instalacion_terminaciones --sin-servidores --instalar -- node --test tests/instalacion-terminaciones.e2e.mjs
# PRO-04: la instalación deja la línea «Barras», sin rutas, y el migrador la crea si no existe. Base propia.
prueba --caso instalacion_lineas --sin-servidores --instalar -- node --test tests/instalacion-lineas.e2e.mjs

# 2) Navegador (Keycloak real + consulta a la base después de cada acción). Una base nueva por suite, como en CI:
for t in tests/erp-*.e2e.mjs; do
  # erp-invitacion y erp-instalacion-datos-laboratorio (H-48) corren sobre un laboratorio recién instalado (--instalar),
  # como en el CI; las demás, sobre la semilla.
  extra=(); case "$(basename "$t")" in erp-invitacion.e2e.mjs|erp-instalacion-datos-laboratorio.e2e.mjs) extra=(--instalar) ;; esac
  prueba --caso "$(basename "$t" .e2e.mjs | tr -c 'a-z0-9\n' '_' | cut -c1-30)" --web 3022 --api 3122 "${extra[@]}" -- \
    node --test --test-concurrency=1 "$t" || break
done
# Una sola suite, con su propia base. Por ejemplo, la de compras (AUD-21 y AUD-22: Compras con «Pagos y costos» y con
# quien aprueba, y la carga inicial sin costos para Almacén); el bucle de arriba ya la recoge:
prueba --caso compras_costos --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-compras-costos.e2e.mjs
prueba --caso configuracion --web 3023 --api 3123 -- node tests/configuracion-browser/run.mjs     # 18 recorridos
# El portal sobre un laboratorio recién instalado (sin datos de ejemplo): todos los módulos y pestañas sin errores, y
# Configuración › Notificaciones con una regla por cada tipo de aviso (AUD-47).
prueba --caso instalacion --web 3022 --api 3122 --instalar -- node --test tests/instalacion.e2e.mjs
# Etapa 6 sobre un laboratorio recién instalado: Órdenes vacía con el recuadro y el camino a Configuración (H-113) y el
# aviso de ajustes (H-49). Base propia, como en el CI; no la junte con otra de instalación.
prueba --caso instalacion_navegacion --web 3022 --api 3122 --instalar -- node --test --test-concurrency=1 tests/instalacion-navegacion.e2e.mjs
# Recorridos de módulo: cada uno con su propia base (algunos registran datos que otro espera crear, p. ej. el pronóstico
# de la próxima semana en Inteligencia y en Estimaciones; compartir la base los haría depender del orden). La única
# pareja es Logística: «acciones» continúa por diseño el envío que el primer recorrido deja en ruta, en la misma base.
prueba --caso m_logistica -- sh -c 'node tests/logistica-browser.mjs && node tests/logistica-acciones-browser.mjs'
for t in logistica-cierre-browser inteligencia-browser rutas-browser dentistas-recorrido.browser estimaciones-browser; do
  prueba --caso "m_$(echo $t | tr -c 'a-z0-9\n' '_' | cut -c1-30)" -- node tests/$t.mjs || break
done
# Barrido de SOLO LECTURA de los 9 módulos y todas sus pestañas con un rol (sirve también sobre la base de trabajo):
prueba --caso barrido  -- node tests/erp-barrido.mjs admin-lab    # o coordinador, tecnico, calidad, almacen, logistica, finanzas, direccion, recepcion

# Volumen (H-21): unas 2 000 órdenes con los comandos reales y tiempo máximo de las lecturas principales (lento, unos 15 min).
npm run erp:volumen

# 3) Regresión del repositorio (SSR, formularios de Configuración, fórmulas de estimación sin pilas, build):
npm run build && npm test && npm run lint
```

Las suites de navegador abren Chromium (importan `chromium` de `playwright`), también en el CI. Para revisar una en
Firefox, el navegador de David, sin modificarla:
- instale el navegador una vez con `npx playwright install firefox`;
- córrala con un registro de módulos de Node que resuelva `playwright` a un módulo que exporte `firefox` con el nombre
  `chromium`: `node --import <registro.mjs> --test …`, dentro del arnés como cualquier otra suite.

`tests/erp-ingreso-cartera.e2e.mjs` corre en Firefox sin registro de módulos, con `NAVEGADOR=firefox`:

```sh
NAVEGADOR=firefox prueba --caso ingreso_cartera_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-ingreso-cartera.e2e.mjs
```

Igual corren en Firefox `tests/erp-cartera-decision.e2e.mjs`, `tests/erp-ingreso-posterior.e2e.mjs`,
`tests/erp-pantallas-aud65-66.e2e.mjs`; desde AUD-71 a AUD-81, `tests/erp-cartera-reversion.e2e.mjs`,
`tests/erp-vencidos-dentistas.e2e.mjs` y `tests/erp-pantallas-aud75-76.e2e.mjs`; y desde AUD-83 a AUD-94,
`tests/erp-pagos-por-decidir.e2e.mjs` (AUD-83, AUD-84 y AUD-94), `tests/erp-por-decidir-ordenes.e2e.mjs` (AUD-87 a
AUD-89) y `tests/erp-compras-evidencias.e2e.mjs` (AUD-86). Las de AUD-71 a AUD-94 escriben datos y exigen una web del
arnés (3021–3029); si no, se niegan a correr. `erp-compras-evidencias` exige además una base
`innovatech_erp_local_test_*`. Con `CARTERA_CAPTURAS=<carpeta>` (`erp-ingreso-cartera`, `erp-cartera-decision`,
`erp-cartera-reversion` y `erp-pagos-por-decidir`), `INGRESO_CAPTURAS=<carpeta>` (`erp-ingreso-posterior`) o
`VENCIDOS_CAPTURAS=<carpeta>` (`erp-vencidos-dentistas`) guardan una captura de cada vista. El bucle de arriba ya recoge
todas. La regla de navegación (AUD-65 y AUD-66) tiene además prueba sin pilas en `npm test`
(`tests/navegacion-pestanas.test.mjs`), y la de AUD-76 también (`tests/navegacion-aud76.test.mjs`):

```sh
NAVEGADOR=firefox prueba --caso pantallas_aud65_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-pantallas-aud65-66.e2e.mjs
NAVEGADOR=firefox prueba --caso cartera_reversion_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-cartera-reversion.e2e.mjs
NAVEGADOR=firefox prueba --caso vencidos_dentistas_ff --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-vencidos-dentistas.e2e.mjs
NAVEGADOR=firefox prueba --caso pantallas_aud75_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-pantallas-aud75-76.e2e.mjs
NAVEGADOR=firefox prueba --caso pagos_por_decidir_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-pagos-por-decidir.e2e.mjs
NAVEGADOR=firefox prueba --caso por_decidir_ordenes_ff --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-por-decidir-ordenes.e2e.mjs
NAVEGADOR=firefox prueba --caso compras_evidencias_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-compras-evidencias.e2e.mjs
```

Las tres suites de la etapa 5 (AUD-02 a AUD-16, `ERP-PENDIENTES.md` §13.12) también corren en Firefox con
`NAVEGADOR=firefox`. Escriben datos y exigen una web del arnés (3021–3029); si no, se niegan a correr:
- `tests/erp-ordenes-estados.e2e.mjs` (H-34, AUD-06 y H-105): su cabecera usa la web 3023 y la API 3123. Con
  `ERP_CAPTURAS=<carpeta>` guarda capturas;
- `tests/erp-caja-dinero.e2e.mjs` (AUD-02, AUD-15 y AUD-09; desde la novena tanda, AUD-107 y AUD-108): web 3024 y API
  3124. Con `DINERO_CAPTURAS=<carpeta>`
  guarda una captura de cada vista. En Firefox, la prueba de AUD-02 falla a veces al volver a abrir Caja
  (`ERP-PENDIENTES.md` §13.12.6);
- `tests/erp-compras-calidad-etapa5.e2e.mjs` (AUD-14 b, AUD-10 y AUD-16; desde la novena tanda, AUD-110): web 3026 y
  API 3126. Exige además una base `innovatech_erp_local_test_*`.

Las dos suites de la novena tanda (AUD-103 a AUD-111, `ERP-PENDIENTES.md` §13.13) corren igual, también en Firefox con
`NAVEGADOR=firefox`, y exigen una web del arnés:
- `tests/erp-seguimiento-etapa5.e2e.mjs` (AUD-103 a AUD-106): web 3023 y API 3123. Con `ERP_CAPTURAS=<carpeta>` guarda
  capturas;
- `tests/erp-excedente-conteos-aud109-111.e2e.mjs` (AUD-109 y AUD-111): web 3026 y API 3126. Exige además una base
  `innovatech_erp_local_test_*`.

Las suites de la etapa 6 (`ERP-PENDIENTES.md` §13.14) corren igual, también en Firefox con `NAVEGADOR=firefox`, y exigen
una web del arnés (3021–3029); si no, se niegan a correr:
- `tests/erp-navegacion-etapa6.e2e.mjs` (H-44, H-45, H-47, H-49, H-108, H-113 y AUD-101, a 1366×768): web 3023 y API
  3123, sobre la semilla;
- `tests/erp-formularios-etapa6.e2e.mjs` (H-50 a H-52, H-103, H-107, H-111, H-112 y H-116): web 3024 y API 3124, sobre
  la semilla;
- `tests/erp-etapa6-plandatos.e2e.mjs` (H-114 y H-117: teléfono y la sombra de Firefox): web 3026 y API 3126, sobre la
  semilla;
- `tests/erp-instalacion-datos-laboratorio.e2e.mjs` (H-48 y el planificador): web 3026 y API 3126. **Exige
  `--instalar`**: sobre la semilla se niega a correr;
- `tests/instalacion-navegacion.e2e.mjs` (arriba): **exige `--instalar`**.

Además, `tests/erp-conteo-movil.e2e.mjs` e `instalacion.e2e.mjs` aceptan `NAVEGADOR=firefox` desde la etapa 6. Un
script que reparta las suites en carriles debe dar `--instalar` a las dos que lo exigen (`ERP-PENDIENTES.md` §13.14.8).

```sh
NAVEGADOR=firefox prueba --caso navegacion_e6_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-navegacion-etapa6.e2e.mjs
NAVEGADOR=firefox prueba --caso formularios_e6_ff --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-formularios-etapa6.e2e.mjs
NAVEGADOR=firefox prueba --caso plandatos_e6_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-etapa6-plandatos.e2e.mjs
NAVEGADOR=firefox prueba --caso datos_lab_ff --web 3026 --api 3126 --instalar -- node --test tests/erp-instalacion-datos-laboratorio.e2e.mjs
NAVEGADOR=firefox prueba --caso instalacion_nav_ff --web 3022 --api 3122 --instalar -- node --test --test-concurrency=1 tests/instalacion-navegacion.e2e.mjs
```

Notas de la etapa 6 para quien escribe pruebas y revisa en Firefox:
- desde H-45, `page.reload()` conserva el módulo y la pestaña. Para volver a la pantalla de inicio se usa
  ``page.goto(`${BASE}/`)``;
- en Firefox, el primer clic en una pestaña puede caer en otra mientras la barra se reacomoda al llegar sus contadores.
  Las suites nuevas repiten el clic hasta ver la pestaña elegida (`irAPestana`);
  desde la undécima tanda, `BarraDesplazable` abre la pestaña que se apretó (prueba con el ratón real en
  `erp-uxresto-etapa6`);
- el portal usa `:has()` en `components/ui/table.jsx`: pide Firefox 121 o posterior. En uno anterior solo se pierde el
  ajuste de relleno de las celdas con casilla.

Las suites de la undécima tanda y su cierre (`ERP-PENDIENTES.md` §13.15) corren igual, también en Firefox con
`NAVEGADOR=firefox`, sobre la semilla. Escriben datos y exigen una web del arnés (3021–3029); si no, se niegan a correr:
- `tests/erp-avisos-cxp-planificador.e2e.mjs` (AUD-115, AUD-117, AUD-121 y AUD-122): web 3024 y API 3124;
- `tests/erp-uxresto-etapa6.e2e.mjs` (AUD-123, AUD-125, H-109, H-45, H-51, H-111, H-113, H-114 y el clic en las
  pestañas; a 1366×768 y 390×844): web 3026 y API 3126. Con `FOTOS=<carpeta>` guarda capturas;
- `tests/erp-cierre-tanda11.e2e.mjs` (AUD-126, AUD-127 y AUD-128): web 3021 y API 3121.

`tests/erp-etapa6-plandatos.e2e.mjs` supone una base propia: no la corra en la misma base después de otra suite. La
cuenta del sistema se prueba con `--instalar` en `tests/instalacion-usuario-sistema.e2e.mjs` (arriba).

```sh
NAVEGADOR=firefox prueba --caso avisos_cxp_ff --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-avisos-cxp-planificador.e2e.mjs
NAVEGADOR=firefox prueba --caso uxresto_e6_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-uxresto-etapa6.e2e.mjs
NAVEGADOR=firefox prueba --caso cierre_t11_ff --web 3021 --api 3121 -- node --test --test-concurrency=1 tests/erp-cierre-tanda11.e2e.mjs
```

`tests/erp-concesiones-pago.e2e.mjs` (la concesión de pagos manuales, con la regla de AUD-09) solo corre en Chromium:
importa solo `chromium` y no lee `NAVEGADOR`. Su cabecera usa la web 3029 y la API 3129.

```sh
NAVEGADOR=firefox prueba --caso ordenes_estados_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-ordenes-estados.e2e.mjs
NAVEGADOR=firefox prueba --caso caja_dinero_ff --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-caja-dinero.e2e.mjs
NAVEGADOR=firefox prueba --caso compras_calidad_e5_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-compras-calidad-etapa5.e2e.mjs
NAVEGADOR=firefox prueba --caso seguimiento_e5_ff --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-seguimiento-etapa5.e2e.mjs
NAVEGADOR=firefox prueba --caso excedente_conteos_ff --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-excedente-conteos-aud109-111.e2e.mjs
```

Las estimaciones (precisión del pronóstico, eficiencia de flujo y simulación) tienen sus fórmulas, supuestos y límites en
`docs/ERP-ESTIMACIONES.md`; sus pruebas de unidad (`tests/estimaciones-*.test.mjs`) entran en `npm test` y su recorrido
(`tests/estimaciones-browser.mjs`) crea historia sintética de pronósticos solo en la base de prueba.

`tests/erp-cierre.e2e.mjs` cubre, desde la interfaz, las operaciones que antes solo tenían prueba de API (avisos,
revisión con corrección, incorporación, cambio de datos, trazabilidad, surtido con lote retenido, devolución a
estación, participación desde el avance, salud del dato y evidencia de Destajo con descarga byte a byte). Se niega a
correr fuera de una base `innovatech_erp_local_test_*`.

### Migrador y frontera de privilegios (clúster desechable)

`apps/api/test-aislado` (identidad de la base, historial del migrador, privilegios del runtime e instalación) crea a propósito un rol
global en el clúster, así que nunca corre contra `inovatech-erp-*`. Se ejecuta en el clúster desechable de
`dev/compose.erp-aislado.yml` (PostgreSQL en tmpfs, sin puertos publicados en el Mac); al terminar se baja el proyecto y
no quedan contenedores, volúmenes ni el rol:

```sh
npm run test:db-isolation
```

Si otra sesión lo está corriendo en el mismo Docker, dé a la suya otro nombre de proyecto para no chocar:
`COMPOSE_PROJECT_NAME=<propio> npm run test:db-isolation`. Docker Compose da prioridad a esa variable sobre el `name:` del
archivo, y al terminar se baja solo ese proyecto.

## 6. Problemas frecuentes

- **Puerto ocupado**: cambie `ERP_*_PORT` en `.env` y repita `npm run erp:up` (regenera el realm con el puerto web).
- **«No se pudo contactar al servidor local»**: la API no está corriendo o apunta a otra base; revise la terminal de `erp:api`.
- **Error de callback OIDC**: abra la aplicación con `127.0.0.1` y el puerto de `ERP_WEB_PORT`.
- **«Configuración pendiente»** en el tablero: falta un ámbito de configuración (por ejemplo, en una base creada sin
  `erp:seed`); configúrelo en Configuración o siembre una base nueva.
- **Una orden queda en «Cuarentena»**: su variante de categoría crítica no tiene receta de material; un usuario con
  `inventario.resolver` la resuelve en `/inventario/cuarentena`.
