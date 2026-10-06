# Alta persistente: ensayo local aislado v2

> **Tablero completo (perfil `erp`).** Para ejecutar la aplicación completa —los 9 módulos con API y PostgreSQL— en la
> Mac, siga `docs/ERP-LOCAL-MAC.md` (pila `labden-erp-local`, puertos 3020/3120/55441/58091). Diseño y modelo de datos:
> `docs/ERP-DISENO.md`; cobertura función ↔ endpoint ↔ entidades ↔ verificación: `docs/ERP-MATRIZ-COBERTURA.md`. Lo que
> sigue en este archivo describe los perfiles heredados (alta local, h021, h022), que conservan su contrato.

El entorno corregido es **`innovatech-alta-local-v2`**, DB **`innovatech_alta_local_v2`** en **`127.0.0.1:55433`**, con volumen nuevo **`innovatech-alta-local-v2_orders-postgres`**. No reutiliza los volúmenes del primer incremento ni los de auditoría.

Este entorno implementa el primer incremento de SPEC-03 v0.2 y SPEC-02 v0.6: autenticación, captura y envío de una orden con múltiples trabajos, consulta y recuperación del resultado de un envío. Las demostraciones del tablero siguen siendo independientes. No se habilitan revisión, incorporación ni avance productivo.

Todos los usuarios, contraseñas, pacientes, concesiones y variantes del catálogo de este entorno son **sintéticos**. Las concesiones de ensayo no resuelven P5; el catálogo no aprueba mínimos clínicos P1 ni rutas P2. P7 sigue pendiente. Keycloak se utiliza como proveedor OIDC de ensayo: su necesidad operativa y adopción en producción no quedan decididas por esta implementación.

## Preparación y arranque

Requisitos: Docker Compose, Node 22 según `.nvmrc` y npm. Ejecutar desde `production-board-v2`, con Docker activo. No cargar archivos `.env` existentes ni reutilizar bases de datos. Revisar los scripts de `package.json` antes de ejecutarlos.

```sh
nvm use
env -i PATH="$PATH" HOME="$HOME" npm ci --ignore-scripts --no-audit --no-fund
docker compose -f dev/compose.yml config
docker compose -f dev/compose.yml up -d --wait
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run db:migrate
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run db:seed
```

En una terminal iniciar la API, y en otra Vite:

```sh
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run dev:api
```

```sh
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run dev
```

Abrir `http://127.0.0.1:3000/alta-local`, conservando ese host durante el recorrido OIDC. Vite sirve el frontend y remite `/api` y `/auth` a la API local en `127.0.0.1:3100`. El callback registrado es exactamente `http://127.0.0.1:3000/auth/callback`; `localhost` no es un alias autorizado de ese callback.

## Servicios y aislamiento

| Servicio | Dirección de ensayo | Persistencia |
|---|---|---|
| PostgreSQL 18 | `127.0.0.1:55433`, DB `innovatech_alta_local_v2` | Volumen del proyecto Compose `innovatech-alta-local-v2`, separado de bases existentes. |
| Keycloak 26.7.4 | `http://127.0.0.1:58081`, realm `innovatech-local` | H2 del contenedor de desarrollo. Recrearlo importa de nuevo las identidades sintéticas con sus mismos UUID. Las sesiones OIDC anteriores pueden dejar de servir. |
| API Node/Fastify | `127.0.0.1:3100` | Sesiones, órdenes y resultados idempotentes en PostgreSQL. |
| React/Vite | `http://127.0.0.1:3000` | Recuperación del envío en el navegador, sin sustituir el acuse persistido del servidor. |

Compose solo publica puertos loopback. La imagen PostgreSQL 18 monta `/var/lib/postgresql`; el volumen no se elimina al parar/recrear contenedores. La cuenta de migración `innovatech_owner` usa la contraseña pública de ensayo `innovatech_local_owner`; la cuenta runtime es `innovatech_api`, contraseña `innovatech_local_api`, creada por las migraciones y sin DDL. No utilizar ninguna de estas credenciales fuera de este entorno.

En este ensayo HTTP de loopback, la cookie es HttpOnly/SameSite=Lax y el cliente OIDC permite HTTP únicamente para el issuer fijo local; Secure requiere HTTPS y no se simula como control activo aquí. La configuración rechaza ejecución fuera de APP_MODE=local-synthetic y no consume DATABASE_URL ni credenciales de un .env. Estas excepciones no habilitan despliegue ni uso real.

El cliente OIDC confidencial `innovatech-web` usa `synthetic-local-client-secret`, Authorization Code y PKCE S256. No admite registro, password grant ni cuentas de servicio. El secreto reside en la API; el navegador no declara permisos ni identidades ERP. El vínculo verificado es emisor + subject OIDC → usuario local; los vínculos a dentistas y las concesiones se consultan en el servidor.

Keycloak se fija a 26.7.4 según su [descarga oficial](https://www.keycloak.org/downloads). El arranque `start-dev` y la [importación al iniciar](https://www.keycloak.org/server/importExport) son exclusivamente de desarrollo; no equivalen a configuración de producción.

## Usuarios sintéticos

Contraseña de todos: `Sintetico-local-123!`. No tienen concesión de administrador de Keycloak. Los nombres son identificadores de ensayo, no roles productivos.

| Usuario OIDC | Subject estable | Uso del caso sintético |
|---|---|---|
| `dentista-a` | `11111111-1111-4111-8111-111111111111` | Captura propia y consulta dentro de sus concesiones explícitas. |
| `dentista-b` | `22222222-2222-4222-8222-222222222222` | Captura propia separada; permite comprobar rechazo de acceso ajeno. |
| `capturista` | `33333333-3333-4333-8333-333333333333` | Caso con alcance explícito de ensayo para captura por cuenta ajena. |
| `sin-vinculo` | `44444444-4444-4444-8444-444444444444` | Identidad autenticable sin vínculo a dentista; nunca debe adquirir un solicitante por fallback. |

Las semillas de PostgreSQL determinan los vínculos y concesiones efectivos. No se deducen del nombre de usuario, email ni rol enviado por el navegador. El import del realm no concede permisos ERP.

## Migraciones y reintentos

Ejecutar `db:migrate` antes de `db:seed`. Ambos usan `src/database-identity.js`: antes de cambios de esquema, datos o permisos, validan destino fijo, marcador `public.innovatech_database_identity` (aplicación `innovatech-orders-backend`, entorno `local-synthetic-v2`, formato 1 y nombre exacto de base) e historial propio. `APP_MODE=local-synthetic` sigue siendo el requisito de arranque; no reemplaza la comprobación de entorno en DB. La API y los comandos apuntan al puerto nuevo: no consumen `DATABASE_URL` ni adoptan el destino anterior.

**Inicialización:** solo el migrador crea marcador e historial, dentro de la misma transacción que el esquema y sus permisos. Exige una base vacía: únicamente esquemas del sistema/public y extensión plpgsql, sin relaciones (incluye vistas/secuencias), funciones ni tipos en esquemas de usuario, esquemas adicionales, otras extensiones, objetos grandes, event triggers o ACL por defecto personalizados. La semilla nunca inicializa un marcador, incluso en base vacía.

**Bases existentes:** marcador ausente/incompatible, tablas de metadatos con tipo/propietario distinto, historial ausente/vacío, nombres ajenos, huecos o SHA-256 distintos se rechazan antes de escribir. El historial debe ser un prefijo no vacío, ordenado y de huellas exactas de los archivos propios; la semilla exige todas las migraciones aplicadas. Encontrar `schema_migrations`, `users` o `laboratory_context` no acredita pertenencia. Un marcador copiado desde otra base no coincide con su nombre. Esta comprobación evita adopción accidental; no pretende autenticar un historial falsificado por un administrador con control total de PostgreSQL.

**Permisos:** `001_capture.sql` nueva concede SELECT solo sobre 17 tablas usadas por el runtime; INSERT/UPDATE/DELETE siguen limitados a sus tablas/columnas operativas. Marcador e historial no son legibles por runtime. No hay `GRANT ... ON ALL TABLES`, privilegios de tabla por defecto ni membresías generales. Se conserva UPDATE requerido por PostgreSQL para bloqueos de filas de autorización/catálogo, con triggers que rechazan su modificación efectiva por runtime. La prevalidación también rechaza runtime elevado/con roles heredados, CREATE general en public, ACL por defecto personalizados y acceso efectivo a tablas ajenas: SELECT, INSERT, UPDATE, DELETE y TRUNCATE, además de SELECT/INSERT/UPDATE por columna. PostgreSQL resuelve las concesiones directas, PUBLIC y roles heredados mediante `has_table_privilege` y `has_any_column_privilege`; no se deduce su efectividad buscando nombres en ACL. Se conserva el conjunto de lectura de 17 tablas; `work_assignments` y `business_events` son tablas propias de escritura y no amplían ese conjunto de lectura. Todos los ACL por defecto personalizados siguen siendo incompatibles, incluso sin tablas futuras creadas. No corrige ni revoca ACL ajenas automáticamente. El caso positivo verifica que una tabla ajena creada después tampoco resulta legible ni escribible tras repetir migrador/semilla. Rechazar el entorno no elimina el permiso preexistente: los negativos demuestran que el runtime todavía puede ejercerlo después del rechazo; no se presenta el rechazo como saneamiento ni como protección del runtime ya arrancado.

La semilla crea únicamente datos sintéticos; repetirla no restaura concesiones revocadas ni sobrescribe configuración. No valida uso operativo.

El envío conserva una clave estable anterior al primer intento. Un resultado incierto se recupera mediante la consulta de operación o reenvío del mismo contenido y clave. No crear otra clave para solucionar una respuesta perdida. El servidor devuelve éxito solo después del commit de cabecera, trabajos y resultado idempotente. Reiniciar únicamente la API debe conservar las órdenes y resultados en PostgreSQL.

Para detener servicios sin borrar el volumen:

```sh
docker compose -f dev/compose.yml down
```

## Volúmenes anteriores: conservados, no corregidos

`innovatech-alta-local_orders-postgres` y `innovatech-audit-20260925_orders-postgres` permanecen intactos. En esta corrección solo se inspeccionó su metadata Docker; no se montaron, arrancaron, migraron, sembraron ni borraron. El segundo conserva el caso negativo original del auditor. Sus datos/ACL instaladas **no se declaran corregidos**: editar `001_capture.sql` no revoca permisos ya concedidos, y esta tarea no incluye reparación/migración de esos volúmenes. No copiarles el marcador ni ajustar sus huellas para hacerlos pasar.

`dev/compose.yml` ahora identifica exclusivamente v2 y monta su volumen nuevo. No usar `docker compose -p` con nombres anteriores ni `down -v`. Los comandos de parada de esta guía afectan solo v2 y conservan también su volumen. La corrección de cualquier entorno anterior requiere otra intervención explícita.

## Verificación

Instalar el navegador de prueba una vez con `npx playwright install chromium`. Con los servicios locales activos, ejecutar los scripts disponibles, desde un entorno limpio:

```sh
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run test:api
env -i PATH="$PATH" HOME="$HOME" APP_MODE=local-synthetic npm run test:browser
env -i PATH="$PATH" HOME="$HOME" npm run build
env -i PATH="$PATH" HOME="$HOME" npm run lint
env -i PATH="$PATH" HOME="$HOME" npm test
```

**Ejecutar `test:db-isolation` solo en un clúster nuevo dedicado, después de `test:api`, siguiendo el procedimiento de cierre de permisos ajenos más abajo.** Su último caso conserva una membresía global deliberadamente incompatible; no ejecutarlo sobre el entorno habitual ni repetir la suite completa sobre el mismo clúster. `test:db-isolation` crea exclusivamente bases nuevas `innovatech_alta_local_v2_test_<caso>_<sufijo>` dentro del clúster v2; no reutiliza ni borra ninguna. Conserva los fixtures negativos y positivos para inspección. Cada rechazo compara esquema, filas, ACL de tablas/columnas/esquemas, funciones, roles, membresías completas y ACL por defecto antes/después. La suite API existente comprueba alta, transacciones, reintentos y permisos de runtime sobre la DB principal v2.

La regresión SSR de `tests/edition.test.mjs` desactiva **solo su** transporte WebSocket con `server.ws:false`: `hmr:false` no evitaba que Vite intentase abrir `0.0.0.0:24678`. Estas pruebas no usan HTTP/HMR; se verifica que no dejan servidor TCP. No se depende del sandbox para restringir la escucha y no se desactiva el servidor de desarrollo de la aplicación.

**Alcance efectivo de lint:** `npm run lint` ejecuta ESLint de `apps/web` (incluida su comprobación de escapes Unicode). No analiza `apps/api`, SQL, scripts de DB, Compose ni la suite Node de integración. No se presenta como lint del repositorio completo; el backend se comprueba mediante carga/sintaxis Node y suites de integración. No se ampliaron reglas ni se desactivaron comprobaciones. No usar datos reales para verificar.


## Resultado histórico del primer incremento — 2026-09-25 (entorno anterior)

La clasificación del primer incremento fue **completo para ensayo local sintético**, no habilitado para uso real. La auditoría posterior detectó que el migrador aceptaba historial genérico y concedía SELECT sobre todas las tablas de public; los resultados históricos siguientes no acreditan su corrección. Node 22.23.3, PostgreSQL 18, Keycloak 26.7.4; lockfile resuelve Fastify 5.12.5, pg 8.23.0, openid-client 6.8.8 y Playwright 1.63.0. No se actualizaron versiones preexistentes del lockfile. Las SPECs 01/02/03 y AGENTS/ORIGEN conservaron sus huellas iniciales.

| Comando ejecutado | Resultado |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Aprobado: instalación desde lockfile; aviso de obsolescencia de Recharts heredado, sin actualizarlo. |
| `docker compose -f dev/compose.yml up -d --wait` | Ambos servicios locales sanos; volumen nuevo aislado. |
| `APP_MODE=local-synthetic npm run db:migrate` | Aplicada la versión original de `001_capture.sql` en la base del primer incremento. Su marcador genérico no garantizaba pertenencia y sus permisos amplios no quedan corregidos en ese volumen por este cambio de código. |
| `APP_MODE=local-synthetic npm run db:seed` | Usuarios/vínculos/concesiones sintéticos, seis variantes sin rutas y configuración inicial explícita. Reejecución no restaura concesiones revocadas ni sobrescribe configuración. |
| `APP_MODE=local-synthetic npm run test:api` | 8/8 aprobadas. Rollback tras primer trabajo, ocho solicitudes concurrentes, rechazo terminal, revocación, callbacks inválidos y consulta/acuse entre dos procesos de backend. Los casos DB crean sesiones sintéticas explícitas para probar transacciones; no sustituyen la prueba OIDC real del navegador. |
| `APP_MODE=local-synthetic npm run test:browser` | 5 subescenarios y suite envolvente aprobados (6 entradas del runner). Login real con cuatro cuentas de ensayo, autorización propia/ajena, captura de seis categorías, recarga, respuesta perdida después de commit y recuperación sin segundo POST. |
| `npm run build`, `npm run lint` | Aprobados. Build conserva avisos por tamaño de bundle y ubicación del directorio de salida; no se cambiaron umbrales. |
| `npm test` | 5 pruebas existentes aprobadas; suite de navegador omitida en este comando por opt-in y ejecutada separadamente arriba. Avisos SSR useLayoutEffect sin fallo. |

La primera ejecución de navegador detectó nombres accesibles ambiguos en selects, corregidos sin debilitar el escenario. La segunda detectó que la prueba buscaba la referencia de recuperación global en vez de por actor; se corrigió la prueba manteniendo las comprobaciones de clave previa, contenido no clínico y recuperación. La tercera pasó íntegra. Intentos iniciales de conexión DB/socket desde sandbox fueron bloqueados por el entorno y se repitieron con permiso para localhost; no eran fallos de persistencia ni aprobación de infraestructura productiva.

La configuración HTTP/cookie de loopback y el proveedor Keycloak siguen siendo de ensayo. P1/P2/P5/P7 no quedan resueltos; no existen endpoints de revisión, incorporación ni avance. No se portó código legacy ni su payload SaaS.

## Verificación de esta corrección — entorno v2, 2026-09-25

Estos resultados corresponden únicamente al proyecto nuevo `innovatech-alta-local-v2`, puerto DB 55433, issuer OIDC 58081 y DB principal `innovatech_alta_local_v2`. Se usó Node 22.23.3 con `env -i` y el lockfile existente, sin cambios de dependencias.

| Comando / comprobación ejecutada | Resultado real |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Exit 0; aviso heredado de Recharts sin actualización. |
| `docker compose -f dev/compose.yml up -d --wait` | Exit 0; se creó volumen v2 nuevo, PostgreSQL y Keycloak saludables. Ningún volumen anterior montado. |
| `APP_MODE=local-synthetic npm run test:db-isolation` | Ejecución final: **17/17 aprobadas**, exit 0. Ausencia/incompatibilidad de marcador, historial ajeno/incompleto/huella distinta, bases no vacías, inicialización/semilla propia, ACL efectiva y rechazo de destinos antiguos/no locales. Comparación antes/después sin cambios tras rechazos. |
| `APP_MODE=local-synthetic npm run db:migrate` y `npm run db:seed` con el mismo APP_MODE | Exit 0 en la DB principal nueva v2; marcador específico, historial de la versión corregida y datos sintéticos inicializados. |
| `APP_MODE=local-synthetic npm run test:api` | **8/8 aprobadas**, exit 0; conserva alta multitrabajo, rollback, concurrencia, recuperación y permisos de runtime, incluida persistencia entre procesos. |
| `npm test` | **6 aprobadas, 1 omitida por opt-in**, exit 0. Incluye regresión SSR sin HTTP/WebSocket ni recursos de servidor TCP, ejecutada también fuera del sandbox: no aparece escucha `0.0.0.0:24678`. La omisión es la suite de navegador. |
| `npm run build` / `npm run lint` | Exit 0 ambos. Avisos de bundle/outDir y SSR previos conservados; lint cubre solo el frontend según el alcance arriba. |
| `npm run test:browser` | **No ejecutado en esta corrección**; sus resultados históricos no se atribuyen al entorno v2. |

La primera corrida de aislamiento obtuvo 15/17: dos recorridos positivos detectaron que PostgreSQL interpretaba el parámetro OID de `has_table_privilege` como nombre de rol. Se añadió el cast explícito a `oid`; la repetición completa aprobó 17/17. No se desactivaron casos ni se rebajaron sus expectativas.

Fixtures conservados en el volumen v2: bases con sufijos `52ee4a6a` (primera corrida) y `a80b59c5` (corrida final). En particular, `innovatech_alta_local_v2_test_auditor_a80b59c5` mantiene un `schema_migrations` ajeno y `foreign_business` con datos sintéticos; migrador y semilla lo rechazan sin alterarlo. El caso positivo conserva su tabla ajena sin SELECT para runtime. El fixture `wide_acl` conserva deliberadamente permisos inválidos como caso de rechazo: no es un entorno de arranque ni se declara corregido.

Los volúmenes original y de auditoría permanecen sin verificar internamente y sin cambios. Solo se detienen los contenedores v2 iniciados por esta intervención, sin `-v`; DB principal y fixtures quedan disponibles para inspección al arrancar v2. No se modificaron las SPECs ni se habilitó uso productivo.


## Cierre de permisos ajenos — 2026-09-25

Cambio limitado a `src/database-identity.js`, `test-db/isolation.test.js` y esta guía. No se cambian migraciones, concesiones del runtime, SPECs ni configuración. La causa era comprobar únicamente SELECT de tabla: PUBLIC INSERT sin SELECT pasaba la prevalidación. Ahora se examinan lectura/escritura efectivas y concesiones por columna; los controles de membresías y defaults se mantienen. No se revoca ni sanea ninguna concesión.

**Entorno de esta ejecución:** proyecto nuevo `innovatech-write-acl-20260925`, volumen nuevo `innovatech-write-acl-20260925_orders-postgres`, PostgreSQL 55433 y Keycloak 58081 en loopback. La base principal se llama `innovatech_alta_local_v2` por el contrato local existente; el aislamiento físico lo proporciona el volumen nuevo, no un cambio de marcador. No había contenedores activos antes del arranque y Docker confirmó la creación del volumen. Los cuatro volúmenes anteriores (`innovatech-alta-local`, `innovatech-alta-local-v2`, `innovatech-audit-20260925`, `innovatech-audit-v2-20260925-close`, todos con sufijo `_orders-postgres`) no se montaron, modificaron ni eliminaron.

Comandos ejecutados desde `production-board-v2`, con Node 22.23.3 y entorno limpio. Para una repetición, escoger **otro nombre de proyecto todavía inexistente**, comprobar que sus puertos estén libres y no reutilizar este volumen negativo ni ninguno anterior. La suite API debe preceder a la suite de aislamiento: el último negativo conserva una membresía PostgreSQL global.

```sh
docker compose -p innovatech-write-acl-20260925 -f dev/compose.yml up -d --wait
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)")":/usr/bin:/bin:/opt/homebrew/bin APP_MODE=local-synthetic npm run db:migrate
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)")":/usr/bin:/bin:/opt/homebrew/bin APP_MODE=local-synthetic npm run db:seed
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)")":/usr/bin:/bin:/opt/homebrew/bin APP_MODE=local-synthetic npm run test:api
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)")":/usr/bin:/bin:/opt/homebrew/bin APP_MODE=local-synthetic npm run test:db-isolation
docker compose -p innovatech-write-acl-20260925 -f dev/compose.yml down
```

Resultados reales: arranque/migración/semilla finales exit 0; API **29/29** (incluye las ocho pruebas de captura/persistencia y las pruebas adicionales existentes); aislamiento **30/30**, exit 0. No se repitieron navegador, SSR, build ni lint: el cambio no afecta esos recorridos. No se instalaron dependencias.

Antes de corregir, la prueba enfocada `node --test --test-name-pattern='permiso ajeno public_insert' test-db/isolation.test.js` (desde `apps/api`, con el mismo entorno limpio) falló con `Missing expected rejection: migrador`: INSERT real sin SELECT funcionaba. Su fixture `innovatech_alta_local_v2_test_public_insert_84516463` queda conservado. Durante la corrección una primera semilla fue rechazada al usar solo el conjunto de tablas legibles como conjunto propio; se distinguieron las dos tablas propias de escritura, sin ampliar SELECT. La semilla posterior y ambas suites completas aprobaron; no se modificó la migración para resolverlo.

| Caso | Privilegio efectivo previo | Migrador / semilla | Ausencia de cambios |
|---|---|---|---|
| PUBLIC INSERT, reproducción exacta | INSERT de tabla verdadero; SELECT falso | Ambos rechazan | Snapshot idéntico; INSERT real sigue funcionando después |
| UPDATE directo; DELETE por PUBLIC; TRUNCATE directo | Privilegio correspondiente verdadero; SELECT falso | Ambos rechazan | Snapshot idéntico; cada operación sigue funcionando después |
| INSERT por columna/PUBLIC; UPDATE por columna/directo | Columna verdadera, tabla falsa; sin SELECT | Ambos rechazan | Incluye `attacl` sin cambios; escritura sigue funcionando |
| INSERT por rol heredado | INSERT verdadero sin SELECT | Ambos rechazan por acceso efectivo ajeno | ACL, rol y membresía íntegros; INSERT sigue funcionando |
| Membresía sin acceso ajeno en otra DB | Sin escritura ajena; membresía existente | Ambos rechazan por membresía | Snapshot idéntico |
| SELECT de tabla/PUBLIC y SELECT por columna | Lectura efectiva | Ambos rechazan | Snapshot idéntico; lectura por columna sigue funcionando |
| Defaults SELECT/INSERT/UPDATE/DELETE/TRUNCATE | Concesión para tablas futuras, todavía no materializada | Ambos rechazan | Default ACL intacto; ninguna tabla futura creada |
| Base propia compatible | Solo permisos operativos previstos | Ambos aceptan; repetición idempotente | Estado sembrado estable; tabla ajena sin lectura/escritura |

Las operaciones reales de comprobación se ejecutan en transacciones con ROLLBACK para no retener cambios de datos. La comparación antes/después de cada comando rechazado es independiente de esas operaciones. Los negativos anteriores de marcador/historial y los nuevos se conservaron. La corrida final creó fixtures con sufijo `491bc5eb`, incluido `public_insert`, `inherited_insert` y `membership_only`. El rol `foreign_writer_491bc5eb` y su membresía se conservan: **todo este clúster queda como evidencia negativa, no como entorno compatible de arranque**. La aceptación y la suite API se verificaron antes de crear esa membresía; no se declaran compatibles después.

Se detienen exclusivamente los dos contenedores de este proyecto, sin `-v`. El volumen y todos los fixtures permanecen para inspección. Ningún entorno anterior queda reparado ni se habilita producción.

## H02.1 — recursos propios, separados de la auditoría

Usar Node 22.23.3 y `APP_MODE=local-synthetic APP_PROFILE=h021`. Compose `dev/compose.h021.yml` declara proyecto `innovatech-h021-20260925`, PostgreSQL 55435, OIDC 58083, API 3102 y Vite 3002. No reutilizar puertos/volúmenes de auditoría ni del proyecto manual. No ejecutar `down -v`. No lee .env ni DATABASE_URL heredadas.

Tras revisar scripts: `npm run db:migrate`, `npm run db:seed`, `npm run dev:api` y `npm run dev`, con ese entorno limpio. La suite H02.1 invoca `h021Fixture()` de `tests/h021-fixtures.mjs`; ese módulo no es un CLI. Las relaciones sintéticas se inicializan una vez; el seed no restaura concesiones retiradas. Migraciones 002/003 no atribuyen clientes a órdenes v1. El runtime no administra relaciones.

Nuevo contrato v2 exige cliente/contexto explícitos, obtenidos de `/api/v1/order-contexts`; header `X-Order-Context` selecciona sin conferir autoridad. No hay cliente por defecto. Una instalación de ensayo anterior sin relaciones no habilita nuevas altas v1; requiere preparación controlada. La opción `APP_H021_DATABASE=regression` se limita a una base sintética separada y permite crear v1 para regresión histórica. El runner `node tests/run-h021-auditor.mjs` crea otra base única propia y cierra su API; exige puerto 3102 libre y credenciales **sintéticas** por variables documentadas en el script, nunca de producción. No borra bases ni cambia expectativas.

Pruebas integradas: `INNOVATECH_H021_TEST=1 node --test tests/h021-browser.test.mjs` (password OIDC sintético por `H021_LOGIN_PASSWORD`); para verificar una orden existente después de reiniciar API/PostgreSQL añadir `H021_RESTART_VERIFY=1`. Migración de datos anteriores: `INNOVATECH_H021_DB_TEST=1 node --test tests/h021-migration.test.mjs`. Estos opt-in requieren revisar scripts y entorno. El runner independiente usa `AUDIT_TEST_DB_PASSWORD` y `AUDIT_TEST_LOGIN_PASSWORD`; nunca registrar sesiones/tokens.

Resultado verificable y límites: [entrega H02.1](../docs/auditoria/H02.1/ENTREGA.md). No habilitado para datos reales; economía autorizada se distingue de contenido financiero no implementado.


## Continuación H02.1 — verificación sin interferir con sesiones activas

La continuación usa el perfil fijo `APP_PROFILE=h021-review`: PostgreSQL 55437, OIDC 58085, API 3104 y frontend 3004, todos en `127.0.0.1`. El proyecto nuevo `innovatech-h021-review-20260925` y su volumen `innovatech-h021-review-20260925_orders-postgres` pertenecen solo a esta verificación. No sustituye el entorno manual ni el perfil H02.1 anterior. No cambiar a este perfil servicios de otra sesión.

Desde `production-board-v2`, comprobar primero puertos y que el nombre de proyecto/volumen no exista para una corrida nueva. Usar Node 22 en PATH y entorno limpio; no cargar `.env`:

```sh
docker compose -p innovatech-h021-review-20260925 -f dev/compose.h021-review.yml up -d --wait
env -i HOME="$HOME" PATH="$PATH" APP_MODE=local-synthetic APP_PROFILE=h021-review npm run db:migrate
env -i HOME="$HOME" PATH="$PATH" APP_MODE=local-synthetic APP_PROFILE=h021-review npm run db:seed
# Terminal API y terminal frontend, respectivamente:
env -i HOME="$HOME" PATH="$PATH" APP_MODE=local-synthetic APP_PROFILE=h021-review npm run dev:api
env -i HOME="$HOME" PATH="$PATH" APP_MODE=local-synthetic APP_PROFILE=h021-review npm run dev
```

`node tests/run-h021-review.mjs integrated` con ese mismo entorno limpio inicializa relaciones sintéticas mediante el helper controlado y ejecuta PostgreSQL/OIDC/navegador reales. Los modos `api`, `migration`, `restart`, `auditor`, `profiles`, `build`, `lint` y `test` registran evidencia separada en `docs/auditoria/H02.1/continuacion-20260925/`. El runner toma exclusivamente credenciales públicas de la configuración sintética del propio perfil; no las escribe en sus logs. No administra relaciones reales. `api` exige que su base de regresión aún no exista; `migration` y `auditor` crean nombres nuevos. `restart` requiere reiniciar previamente la API/DB propias; no simula ese reinicio. `auditor` requiere detener antes la API propia en 3104 y conservar frontend/OIDC: administra una API temporal con una base nueva.

No repetir estos comandos a ciegas en el volumen ya verificado. Para otra entrega usar proyecto nuevo y carpeta de resultados nueva; estos runners no son un administrador general de entornos. No ejecutar aislamiento negativo sobre este clúster. No ejecutar `npm ci` sobre dependencias compartidas mientras otras sesiones las usan; esta continuación utilizó las instaladas y no cambió lockfile. Build escribió en un directorio propio para no reemplazar `dist` compartido; lint conserva alcance exclusivamente frontend.

Para parar, terminar únicamente los procesos API/Vite iniciados en las terminales propias y ejecutar `docker compose -p innovatech-h021-review-20260925 -f dev/compose.h021-review.yml down`, sin `-v`. Los resultados y limitaciones de esta continuación están en [su entrega separada](../docs/auditoria/H02.1/continuacion-20260925/ENTREGA.md). No atribuir esos resultados a otra instantánea ni a toda H02.

## H02.2 — administración de una concesión manual

Corte de permiso, no registro de pagos. Contrato: SPEC-03 §4.3. Configuración → Usuarios, roles y permisos → Concesión de pagos manuales. El administrador necesita contexto lab_admin con payments.manual.delegate preparado por herramienta controlada; ningún botón crea esa autoridad. Cada destino es un contexto interno explícito. La política económica no cambia.

Ensayo propio: `APP_MODE=local-synthetic APP_PROFILE=h022`, Node 22, PostgreSQL 55439, API 3106, OIDC 58087 y Vite **3008** (3006 estaba ocupado y se preservó). `dev/compose.h022.yml`: proyecto `innovatech-h022-20260926`, volumen nuevo, base `innovatech_alta_local_v2_test_h022`. No reutilizar bases/volúmenes de auditoría. Revisar comandos, entorno limpio sin .env heredadas y puertos/volúmenes antes de otra ejecución. No copiar credenciales públicas de ensayo a un entorno real.

Preparación ejecutada: Compose up, `npm run db:migrate`, `npm run db:seed`; la suite opt-in prepara relaciones y administrador sintéticos una vez. `tests/h022-fixtures.mjs` no es CLI ni restaura concesiones retiradas. Migración 004 no cambia 001–003 ni concede facultades automáticamente. `npm run dev:api` y `npm run dev` usan el perfil; no arrancarlos sobre servicios ajenos.

Pruebas: `H022_TEST=1 node --test tests/h022-browser.test.mjs`, con `H022_LOGIN_PASSWORD` sintético explícito, sobre base nueva para suite completa (supone ninguna operación H02.2 previa). Reinicio separado: detener/reiniciar API y PostgreSQL propios conservando volumen, luego añadir `H022_RESTART_VERIFY=1`. El test recupera/reintenta; no ejecuta el reinicio por sí mismo. `H022_MIGRATION_TEST=1 node --test tests/h022-migration.test.mjs` crea base propia nueva, aplica 001–003 con contexto de prueba y actualiza 004 sin concesión automática. Regresión H02.1 admite explícitamente perfil h022 propio; sus expectativas se conservan. Prueba adicional tras H02.1: `H022_EXISTING_ORDERS=1 H022_TEST=1 node --test --test-name-pattern='H02.2 grants preserve' tests/h022-browser.test.mjs`.

`APP_H021_DATABASE=regression` en h022 selecciona exclusivamente `innovatech_alta_local_v2_test_h022_regression`; crearla nueva, migrar/sembrar antes de regresiones API v1. No habilita fallback v1 en base principal. No ejecutar `down -v`, borrar bases o resembrar concesiones para ocultar fallos. Resultados y límites en [entrega H02.2](../docs/auditoria/H02.2/ENTREGA.md). Para otra corrida usar recursos propios adicionales y otra carpeta de evidencia sin sobrescribir ésta.


## Captura dental integrada en el entorno manual limpio

URL de entrada: http://127.0.0.1:3002/ordenes (también enlazada desde el dashboard). Mantiene proyecto/volumen `innovatech-manual-clean-20260925`, DB `innovatech_alta_local_v2_test_h021` en 55435, OIDC 58083, API 3102. Código runtime aislado en `<tmp>/innovatech-manual-clean-20260925/production-board-v2`; no ejecutar desde el árbol compartido mientras otra sesión trabaja en él. PID vigente en el `pids.json` de ese directorio padre. El directorio temporal debe conservarse mientras se use esta instancia.

Se aplicaron 004 (H02.2 existente, sin bootstrap de nuevas concesiones) y 005 (catálogo dental aditivo). Órdenes y relaciones manuales previas conservadas, sin semillas repetidas. El entorno propio H02.2 no se modifica. Los cambios fuente de esta captura están en el repositorio; el runtime manual copia esos archivos, sin cambiar dependencias.

Para probar: login sintético habitual, seleccionar cuenta/contexto, paciente y solicitante; elegir variantes que terminan en «ensayo dental», añadir posiciones/colores y enviar. Se conservan seis categorías y variantes básicas sin editor clínico completo. El guardado de detalles está verificado; su lectura sigue pendiente de la decisión de alcance enviada a David (SPEC-03 §12), sin ampliar la proyección por suposición.

Comprobaciones: Node 22; `node --test apps/api/test/dental-contract.test.js apps/api/test/order-access.test.js apps/api/test/order-access-http.test.js apps/api/test/audit-independent.test.js` (38 aprobadas). `APP_MODE=local-synthetic APP_PROFILE=h021 node tests/dental-capture.browser.mjs` usa OIDC/PostgreSQL del entorno manual y añade una orden sintética por ejecución, no modifica concesiones. La prueba de fallo usa un servidor en proceso con seam de prueba, sin interruptor de fallo HTTP público. `npm run lint` y build del workspace web a `<tmp>/innovatech-dental-integrated-build` aprobaron; no sustituyen la evidencia de navegador.
