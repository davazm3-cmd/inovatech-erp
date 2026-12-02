# Modelo de amenazas (STRIDE ligero) y revisión estática

Hoja de ruta previa a producción, filas 39 y 40, 2026-11-18. Alcance: la instalación del piloto en Railway (portal
nginx → API Fastify → PostgreSQL, Keycloak y almacenamiento de archivos). Un laboratorio por instalación.

## 1. Fronteras de confianza

1. **Navegador → borde de Railway (TLS) → portal nginx.** Este es el único servicio con dominio público. El portal sirve
   la web estática y pasa `/api` y `/auth` a la API por la red privada.
2. **Portal → API.** La API es un BFF: guarda la sesión en una cookie `innovatech_session` y la valida contra la base.
   Cada comando exige `Origin` y `X-CSRF-Token`. El navegador nunca ve los tokens OIDC.
3. **API → PostgreSQL.** Usa el rol `innovatech_api`, que no es dueño de nada, sobre TLS verificado. El dueño
   (`innovatech_owner`) solo lo usa el migrador. El laboratorio se resuelve en el servidor; ningún id viene del
   navegador.
4. **API → Keycloak** (OIDC con secreto de cliente) **y API → S3** (usuario IAM que solo sube y lee, cuando el destino
   es `s3`).

## 2. STRIDE

| | Amenaza | Lo que ya la contiene | Lo que falta (fila de la hoja) |
|---|---|---|---|
| **S** suplantación | Robar la sesión o entrar con credenciales adivinadas | Cookie `HttpOnly`, `Secure` y `SameSite`; token guardado como huella; bloqueo por intentos en Keycloak; 10 inicios por minuto por IP en el proxy | Confirmar el bloqueo en el Keycloak vivo (34). Confirmar que Railway reemplaza `X-Real-IP` (35). La sesión no vence por tiempo (decisión R-17): en equipos compartidos hay que cerrar sesión. |
| **T** alteración | Cambiar datos de otro laboratorio o de otra clínica | Filtro por `laboratory_id` en cada consulta, claves compuestas, permisos por ámbito (laboratorio, dentista, solicitante) revisados en el servidor, comandos con clave de operación y revisión esperada | Con RLS en la base (etapa 2 completa, 249): el filtro por `laboratory_id` del código sigue siendo la primera defensa. David adoptó RLS el 2026-11-30 (DV-1130-04; sustituye el «diferido» de 43); se adopta en etapas (DV-1130-04 y DV-1201-05): la 242 retira la guarda de la 088 y deja el laboratorio fijado en cada conexión del runtime; la 243 (etapa 2, tanda 1) enciende RLS con su política `laboratory_id = laboratorio_sesion()` en las 16 tablas de Logística y hace que las huellas de Salud, Historial y Unidades incluyan `relrowsecurity` y `pg_policy`; la 245 (tanda 2) la enciende en las 78 de Captura y órdenes y redefine `inventory_demand_original_valid` para que falle cerrado sin variable de sesión: la 246 (tanda 3) la enciende en las 55 de Inventario, pasa a `security_invoker` las cuatro vistas de Inventario (`inventory_pending_demand`, `inventory_consumptions_net` y las dos `*_lines_net`) y hace que las funciones invoker que leen esas tablas para los comparadores de Salud fallen cerradas (42501) sin variable de sesión: la 247 (tanda 4) la enciende en las 40 de Producción y calidad (incluidas nómina de destajo y `work*`) y hace que `health_production_canonical` y `unit_change_relevant` fallen cerradas (42501) sin variable de sesión: la 248 (tanda 5) la enciende en las 60 de Clientes, catálogo y finanzas (sin cambiar funciones: las invoker que las leen ya fallan cerradas o corren dentro de una escritura que exige la variable; renueva el certificado de Unidades, que vigila `customers`, `dentists`, `catalog_items` y `catalog_item_versions`): la 249 (tanda 6, la última) la enciende en las 48 restantes de Plataforma y Salud (`sites`, `attachment*`, `audit_entries`, `bi*`, `health*`, `notification*`, `read*`, `settings*`, `scheduler*`, `staff*`, `user*`, `role*`, `roles`, `sessions` y las bitácoras `health_changes`, `history_changes`, `history_new_orders` y `unit_changes`), sin excepciones: el pool de la API lleva la variable desde el arranque, así que login, OIDC, sesiones e invitaciones corren con ella (la conexión de arranque solo lee `laboratory_context`, fuera de RLS), y hace que `inventory_purchase_policy` falle cerrada (42501) sin variable de sesión; renueva, solo si eran válidos, los certificados de Producción, Custodia, Material, Historial y Unidades, que vigilan tablas de la tanda: son 297 tablas con RLS, todas las que tienen `laboratory_id` (etapa 2 completa; falta la etapa 3, pruebas en `test:db-isolation`). Las funciones `SECURITY DEFINER` (su dueño es superusuario y se salta RLS) conservan su filtro explícito por `laboratory_id`, y una prueba sin base avisa si una nueva no lo tiene. Limitación: la variable de sesión `innovatech.laboratory_id` la puede cambiar el propio rol runtime, así que RLS protege contra filtros olvidados en el código, no contra SQL arbitrario (p. ej. sentencias apiladas por una inyección) ni contra el dueño, que es superusuario. Con un laboratorio por instalación, el riesgo entre laboratorios no existe; entre clínicas sí, y lo cubren las pruebas de permisos. |
| **R** repudio | Negar haber hecho un cambio | Bitácora (`audit`) por comando con actor, operación y motivo; registro JSON por petición con `request_id`, el usuario de la sesión (`user_id`) y la IP de origen (`X-Real-IP` que reenvía el proxy del portal; sin ella, la del socket; solo se registra, no autoriza); rastro de cada exportación con nombres de pacientes en `patient_data_exports` (quién, cuándo, cuál, filtros y filas, sin los datos; si no se guarda, el archivo no sale; es la única escritura desde un GET, `/api/v1/tablero/ordenes.csv`, y solo agrega filas de rastro de quien descarga) | Que el registro de Railway se conserve el tiempo necesario: lo decide David junto con las alertas (22). La IP registrada vale como evidencia solo cuando se confirme que el borde reemplaza `X-Real-IP` (35); antes, un cliente puede fijarla. |
| **I** divulgación | Ver precios, archivos u órdenes ajenas; secretos en el repositorio | DTO por contexto (economía solo con permiso); archivos con hash y versión, servidos por la API tras autorizar; gitleaks sobre todo el historial (`npm run verificar`); registro sin cuerpos, cookies ni cabeceras | Bucket de producción propio, cifrado y versionado (31). Respaldo fuera de Railway, cifrado (8). Desde LIS-30 las cuatro listas (Órdenes, Producción › Unidades, Consumo UP y Diferencias) pueden servir datos de hasta 30 s de antigüedad: afecta a la frescura, no a quién ve qué, porque la autorización sigue siendo por petición (`authFor` y `labScope` en cada lectura; economía y costos se resuelven al leer, fuera de la foto). La marca de autor que le da su lista exacta a quien acaba de cambiarla vive en la memoria del proceso (`dominio/marca-autor.js`): con más de una réplica de la API deja de valer y el autor también puede verla con atraso. **Pendiente (2026-11-26):** el Postgres `pgcarga` del entorno «rendimiento» de Railway usa la contraseña de dueño de ejemplo que trae `dev/erp/railway-carga/Dockerfile:16` (y `bin/docker:12`); se comprobó leyendo sus variables, sin cambiar nada. No es la base de `production`. Falta darle una contraseña propia por variable de Railway y quitar el valor de la imagen; lo autoriza David. |
| **D** denegación de servicio | Saturar la API o la base | `statement_timeout` de 10 s; en las conexiones de la API, una transacción inactiva se corta a los 30 s y ninguna dura más de 60 s (`transaction_timeout`, PostgreSQL 17 o más; medido el 2026-11-27 en test:api y en la prueba de volumen de 2000 órdenes: la más larga, 1,1 s; falta medirlo en el escalón de 26 000 (13)); pool de 20, cuerpo máximo de 256 KiB (70 MiB solo en subidas), límites por IP en inicio de sesión, invitación y subidas; zod 4.6.7 (corrige el agotamiento de memoria con colecciones grandes) | El resto de `/api` no tiene límite por IP en el proxy: pide sesión, pero una cuenta comprometida podría saturarla. Sin límite general en /api, decidido en DV-1130-03 (David, 2026-11-30; `docs/DECISIONES-DISCREPANCIAS-SPEC.md`). |
| **E** elevación de privilegios | Que la API ejecute DDL o se dé permisos | La API corre sin ser dueña; el migrador verifica la frontera de privilegios (`test:db-isolation`); no puede crear tablas temporales; negar por defecto: toda ruta de `/api` y `/auth` declara su acceso (`config.acceso`: permisos, sesión o pública) y la que no lo declara responde 403 y deja `ruta_sin_permiso_declarado` en el registro; la que declara permisos o sesión exige una sesión vigente antes de su manejador, así que olvidar `authFor` no la deja abierta a quien no tiene sesión (401 `SESION_REQUERIDA`); el permiso y el ámbito siguen dependiendo del manejador (`authFor`) (`test-erp/negar-por-defecto-a3.test.js` recorre todas las rutas, y sin cookie solo las públicas responden) | Nada pendiente para el piloto. |

## 3. Revisión estática (Semgrep 1.157.0, 2026-11-18)

Reglas: `p/javascript`, `p/nodejsscan` y `p/sql-injection`, con `--metrics=off`. Se revisaron `apps/api/src`,
`apps/web/src` y `deploy`. Hubo 33 hallazgos y ninguno es un defecto. La repetición del 2026-11-26 (Semgrep 1.157.0,
sobre `dev` 29dffe7, antes del PR #250 a `main`) dio 36 en lo que llegó a analizar (ver «Cobertura incompleta» abajo): los
33 y las 3 filas marcadas con la fecha, que David revisó como falsos positivos:

| Regla | Cuántos | Revisión |
|---|---|---|
| `express_open_redirect` | 2 | `oidc.js:239` redirige solo a rutas internas que pasan `RETURN_TO` (ruta absoluta, sin `//` ni `..`). `oidc.js:276` y `oidc.js:300` redirigen al proveedor OIDC con la URL que arma la biblioteca (`POST /auth/salir` la entrega en JSON, `oidc.js:294`). |
| `node_password` | 1 | `semillas/identidades.js:4` es la contraseña sintética del entorno local; nunca se instala en producción. |
| `node_timing_attack` | 5 | El de la API compara la huella de la petición, que no es secreta. CSRF usa `equalSecret` (tiempo constante). Los otros cuatro están en el navegador. |
| `node_insecure_random_generator` | 3 | Espera aleatoria entre reintentos (`commands.js:40`) y claves de interfaz en el navegador. No protegen nada. |
| `node_sha1` | 1 | `captura-exocad.js:25` es la huella que exige el formato de exocad, no una firma. |
| `regex_dos` | 21 | Marca todo `.test()` sobre una entrada. Las expresiones revisadas están ancladas y acotadas (`^[a-z_]{1,60}$`, UUID, cantidades), sin repeticiones anidadas. |
| `express_xss` | 1 | `archivos.js:246` (David, 2026-11-26): la descarga solo muestra en línea PNG, JPEG, WebP y PDF (`SAFE_INLINE`); lo demás va como `application/octet-stream`, con la CSP `default-src 'none'; sandbox`, `Content-Disposition` y la verificación del sha256. |
| `direct-response-write` | 1 | `archivos.js:295` (David, 2026-11-26): la misma descarga que la fila anterior. |
| `node_insecure_random_generator` | 1 | `recargaSegura.js:36` (David, 2026-11-26): `Math.random()` solo distingue marcas internas de cambios sin guardar; no protege nada. |

Cobertura incompleta el 2026-11-26: Semgrep agotó el tiempo de 11 reglas en 9 archivos, así que esos archivos no se
revisaron completos: `apps/web/src/pages/CapturaOrdenPage.jsx` (3), `apps/api/src/dominio/captura-ordenes-contrato.js`,
`apps/api/src/modulos/configuracion.js`, `correccion-ordenes.js`, `dentistas.js`, `destajo.js`, `inteligencia.js` y
`tablero-ordenes.js` (los seis en `apps/api/src/modulos/`), y `apps/web/src/components/ordenes/OrdenesPage.jsx`.

Para repetirla: `semgrep scan --metrics=off --config p/javascript --config p/nodejsscan --config p/sql-injection
apps/api/src apps/web/src deploy`. No está en `npm run verificar` porque descarga reglas y tarda; se corre antes de
cada PR de `dev` a `main` (AGENTS.md, Infraestructura).

## 4. Dependencias (fila 18)

`npm run verificar` falla con vulnerabilidades altas o críticas en dependencias de ejecución (`npm audit --omit=dev
--audit-level=high`). Las de desarrollo se informan sin bloquear.

El 2026-11-18 encontró zod < 4.6.6 (alta), source-map-js (alta), fast-uri y postcss-selector-parser (moderadas) y
fastify 5.12.5 (baja). Se corrigieron en el lock, dentro de los rangos declarados.

Las alertas de Dependabot se activan en GitHub (Settings › Code security). Eso lo decide David.
