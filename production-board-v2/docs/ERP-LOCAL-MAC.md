# ERP local en macOS (perfil `erp`)

Aplicación completa —frontend, API y base de datos— ejecutándose en la Mac, con datos **sintéticos**. Todo escucha
solo en `127.0.0.1`. Probado en Apple M5 (arm64) con macOS 26.6.2 y Docker 29.3.1; las imágenes usadas (PostgreSQL 18,
Keycloak 26.7.4) tienen variante arm64 nativa.

| Servicio | Dirección | Persistencia |
|---|---|---|
| Web (Vite) | http://127.0.0.1:3020 | — (hace de proxy de `/api` y `/auth`) |
| API (Fastify + despachador de eventos) | http://127.0.0.1:3120 | — |
| PostgreSQL 18 | 127.0.0.1:55441, base `innovatech_erp_local` | volumen Docker `labden-erp-local_erp-postgres` |
| Keycloak 26.7.4 (OIDC de ensayo) | http://127.0.0.1:58091, realm `innovatech-local` | se reimporta del archivo generado al arrancar |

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

## 2. Primer arranque

```sh
cp .env.example .env        # opcional: los valores por defecto ya funcionan
npm run erp:up              # genera el realm, levanta PostgreSQL y Keycloak y espera a que estén sanos
npm run erp:migrate         # aplica las migraciones y verifica privilegios del rol de ejecución
npm run erp:seed            # SOLO la primera vez: carga datos sintéticos (usuarios, catálogos, clientes, órdenes)
npm run erp:auditar-inventario   # opcional: comprueba cantidades y costos de Inventarios (solo lectura)
```

La semilla de Inventarios escribe una historia de ~210 días en orden (reservas, surtido a la custodia de producción,
consumo, devoluciones, pérdidas, retrabajo, recall, cuarentena, faltantes y compras) y termina auditando su consistencia:
si algo no cuadra, la instalación se aborta. Detalle en `ERP-PENDIENTES.md` §11.8.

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
| `direccion` | Dirección (solo lectura) | indicadores con economía |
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

Una base sembrada desde cero ya tiene el almacén CUARENTENA y el permiso del rol Calidad. Para una base que no los tenga,
con la API y la web de trabajo levantadas:

```sh
node --env-file-if-exists=.env dev/erp/configurar-evaluacion.mjs     # inicia sesión como admin-lab
```

El script usa los comandos reales de la API, no SQL. Crea el almacén de cuarentena si no existe uno equivalente (por tipo,
código o nombre) y agrega `calidad.liberar_material` al rol Calidad si aún no lo tiene. Repetirlo no cambia nada. Asignar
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
ese nombre de caso que no lleva la marca, se niega y pide otro `--caso`.

No toca la base de trabajo, otras bases ni procesos ajenos, y cada suite empieza siempre desde el mismo estado: el orden
entre suites ya no importa y cualquiera se puede repetir. Con `ERP_COMPOSE_PROJECT`, `ERP_DB_PORT` y `ERP_OIDC_PORT` se
dirige a otra pila Compose (la verificación de la fase 3 usó una pila de desarrollo propia, `labden-erp-dev`, en
55442/58092; sin esas variables usa `labden-erp-local`).

```sh
# Función (zsh y bash) para no repetir la ruta del arnés:
prueba() { node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs "$@"; }

# 1) API (crean sus propios datos; sin servidores: el despachador de una API en marcha procesaría en paralelo los
#    eventos que crean las pruebas).
prueba --caso api --sin-servidores -- npm run erp:test

# 2) Navegador (Keycloak real + consulta a la base después de cada acción). Una base nueva por suite:
prueba --caso configuracion --web 3023 --api 3123 -- node tests/configuracion-browser/run.mjs     # 18 recorridos
prueba --caso nucleo   -- npm run erp:e2e                                                        # núcleo (13)
prueba --caso finanzas -- node --test tests/erp-finanzas.e2e.mjs                                 # Finanzas (9)
prueba --caso cierre   -- node --test --test-concurrency=1 tests/erp-cierre.e2e.mjs              # cierre fase 3 (10)
prueba --caso bloque_a -- node --test --test-concurrency=1 tests/erp-bloque-a.e2e.mjs            # bloque A: permisos y aviso de crédito (3)
prueba --caso bloques  -- node --test --test-concurrency=1 tests/erp-bloques.e2e.mjs             # bloques B a G (11)
prueba --caso material -- node --test --test-concurrency=1 tests/erp-material.e2e.mjs            # material entregado, cuarentena, evaluación y baja (4)
prueba --caso custodia --web 3025 --api 3125 -- node --test --test-concurrency=1 tests/erp-custodia.e2e.mjs   # surtido a custodia, consumo de lo entregado y devolución (1)
prueba --caso compras --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-compras.e2e.mjs     # compra manual con aprobación obligatoria (1)
# Recorridos de módulo: cada uno con su propia base (algunos registran datos que otro espera crear, p. ej. el pronóstico
# de la próxima semana en Inteligencia y en Estimaciones; compartir la base los haría depender del orden). La única
# pareja es Logística: «acciones» continúa por diseño el envío que el primer recorrido deja en ruta, en la misma base.
prueba --caso m_logistica -- sh -c 'node tests/logistica-browser.mjs && node tests/logistica-acciones-browser.mjs'
for t in logistica-cierre-browser inteligencia-browser rutas-browser dentistas-recorrido.browser estimaciones-browser; do
  prueba --caso "m_$(echo $t | tr -c 'a-z0-9\n' '_' | cut -c1-30)" -- node tests/$t.mjs || break
done
# Barrido de SOLO LECTURA de los 9 módulos y todas sus pestañas con un rol (sirve también sobre la base de trabajo):
prueba --caso barrido  -- node tests/erp-barrido.mjs admin-lab    # o coordinador, tecnico, calidad, almacen, logistica, finanzas, direccion, recepcion

# 3) Regresión del repositorio (SSR, formularios de Configuración, fórmulas de estimación sin pilas, build):
npm run build && npm test && npm run lint
```

Las estimaciones (precisión del pronóstico, eficiencia de flujo y simulación) tienen sus fórmulas, supuestos y límites en
`docs/ERP-ESTIMACIONES.md`; sus pruebas de unidad (`tests/estimaciones-*.test.mjs`) entran en `npm test` y su recorrido
(`tests/estimaciones-browser.mjs`) crea historia sintética de pronósticos solo en la base de prueba.

`tests/erp-cierre.e2e.mjs` cubre, desde la interfaz, las operaciones que antes solo tenían prueba de API (avisos,
revisión con corrección, incorporación, cambio de datos, trazabilidad, surtido con lote retenido, devolución a
estación, participación desde el avance, salud del dato y evidencia de Destajo con descarga byte a byte). Se niega a
correr fuera de una base `innovatech_erp_local_test_*`.

### Regresión de los perfiles heredados (h021)

La suite `apps/api/test` (contratos de alta v1/v2, OIDC, surtido, resoluciones, privilegios) usa puertos fijos del
perfil h021 (PostgreSQL 55435, OIDC 58083), que la API comprueba como guarda de destino. Para no depender de que esos
puertos estén libres en el Mac (otra sesión puede estar usándolos), se ejecuta en un **espacio de red aislado**:
PostgreSQL, Keycloak y un contenedor Node comparten la red del servicio `red` de `dev/compose.h021-aislado.yml`, sin
publicar puertos en el Mac, así que 127.0.0.1:55435/58083 dentro de ese espacio son de esta verificación y la guarda se
cumple sin modificarla. Los datos viven en tmpfs y el proyecto se baja al terminar (no quedan contenedores ni
volúmenes):

```sh
node dev/regresion-h021-aislada.mjs     # crea la base de regresión, migra, siembra y ejecuta npm run test:api
```

Resultado de referencia: 261 pruebas, 259 aprobadas, 0 fallos, 2 omitidas (opt-in), igual que la línea base previa al
backend del tablero. Las pruebas de navegador heredadas de `npm test` (`tests/*-browser.test.mjs`, OIDC real) siguen
siendo opt-in: requieren su propia pila heredada con puertos fijos y un navegador en el Mac.

## 6. Problemas frecuentes

- **Puerto ocupado**: cambie `ERP_*_PORT` en `.env` y repita `npm run erp:up` (regenera el realm con el puerto web).
- **«No se pudo contactar al servidor local»**: la API no está corriendo o apunta a otra base; revise la terminal de `erp:api`.
- **Error de callback OIDC**: abra la aplicación con `127.0.0.1` y el puerto de `ERP_WEB_PORT`.
- **«Configuración pendiente»** en el tablero: falta un ámbito de configuración (por ejemplo, en una base creada sin
  `erp:seed`); configúrelo en Configuración o siembre una base nueva.
- **Una orden queda en «Cuarentena»**: su variante de categoría crítica no tiene receta de material; un usuario con
  `inventario.resolver` la resuelve en `/inventario/cuarentena`.
