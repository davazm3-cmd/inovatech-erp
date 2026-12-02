---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 19-plataforma
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Tareas migradas: Plataforma

Completada 2026-11-27: lectura completa y contraste con 11-27. Rutas relativas a `production-board-v2/` salvo `../docs/` y `../.github/`.

## Hecho (existe en el código)

- [x] Laboratorio único resuelto en el servidor (PLA-FR-003) y entorno por `APP_ENV` (PLA-FR-001, 002).
- [x] Sesión por cookie, CSRF y permisos por alcance (PLA-FR-010 a 016).
- [x] OIDC con PKCE, invitaciones, `vincular-identidad.js` y Keycloak de despliegue (PLA-FR-020 a 028).
- [x] `commandRoute` con idempotencia, reintentos y resultado terminal (PLA-FR-030 a 037).
- [x] Lecturas por corte, refrescadores, cola y versiones de lectura (PLA-FR-040 a 045).
- [x] Carga de módulos por `readdir` (PLA-FR-050 a 052).
- [x] Bitácora, disparadores `health_record_*` y registro por petición (PLA-FR-060 a 064).
- [x] Identidad de base, historial íntegro y frontera de privilegios con contrato por migración (PLA-FR-070 a 076).
- [x] Migrador con SCRAM, bloqueo consultivo y completado de datos de fábrica; instalador de una sola vez (PLA-FR-080 a 095).
- [x] Acceso del portal de clínica y conexiones (PLA-FR-100, 101).
- [x] Planificador apagado de fábrica con interruptor por tarea y despachador con cuarentena (PLA-FR-110 a 114).
- [x] Límites de cuerpo, archivo e IP; versión, salud y cabeceras (PLA-FR-120 a 124).
- [x] Sincronización, arnés aislado, respaldo y restauración manuales, CI (PLA-FR-130 a 134).
- [x] Cascarón web: sesión, cliente de API y mensajes de error (PLA-FR-140 a 143).

## Huecos frente a decisiones

- [ ] PLA-06: «Cerrar otras sesiones» no cierra la del proveedor de identidad (`apps/api/src/modulos/cuenta.js:113-115`).
- [ ] PLA-09: `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:544` aún pide segundo factor para Administración.
- [ ] Respaldo automático autorizado (`../docs/PREGUNTAS-LABORATORIO.md:315`) y exigido por `production-board-v2/docs/ERP-PRODUCCION.md:295-300`, `:321-325`: solo existen `dev/erp/respaldo.mjs` y `dev/erp/restaurar.mjs`, a mano.
- [ ] ACC-01 y C-7: el rol propuesto `tecnico` frente a producción sin acceso (fuente aún no en dev: `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`, `:128`). Espera a David.
- [ ] ARR-09: sin campo de domicilio ni contacto del laboratorio (`../docs/PREGUNTAS-LABORATORIO.md:88`).
- [ ] D7: el director 2 administra usuarios; hoy `configuracion.usuarios` se concede directo y ningún rol lo trae (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451`).
- [x] PRO-04: la línea «Barras» de fábrica ya existe en dev (PR #253): `origin/dev:production-board-v2/apps/api/src/lineas-fabrica.js:9-14`. Sin rutas; esperan SUP-23.
- [x] `apps/api/src/migrate.js:39-109` no completa los ajustes CAP-04 en una instalación existente; solo `instalar`. Decidido por David (2026-11-30, DV-1130-01): queda así; en Railway se cargan a mano desde Configuración.

## Huecos de pruebas y documentación

- [ ] Sin prueba hallada del TTL de sesión, del 403 `CSRF_INVALIDO` ni del flujo `/auth/login`, `/auth/logout` y `/auth/salir`.
- [ ] Sin prueba hallada de `apps/web/src/lib/session.jsx` ni de `apps/web/src/lib/api.js`.
- [ ] `apps/api/src/oidc.js:90` lee `config.oidcTimeoutPeticionSegundos`, que no existe.
- [ ] Comentarios obsoletos en `apps/api/src/app.js:141`, `apps/api/src/laboratorio.js:1-2` y `apps/api/src/config.js:6`.
- [x] `GET /auth/salir` cambiaba estado sin CSRF: ahora es `POST /auth/salir` con CSRF (decidido por David el 2026-11-30, DV-1130-02).
- [ ] El planificador acepta `encendido=true` sin frecuencia (`apps/api/src/planificador.js:154-203`).
- [ ] Un error de lógica de una petición sale como 503 `SERVICIO_NO_DISPONIBLE` (`apps/api/src/app.js:156`, `:169`).
- [ ] La migración 078 mezcla tres temas (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql`).
- [ ] `dev/erp/entorno-prueba.mjs:150` pone `creada = true` antes de comprobar la preparación.
- [ ] Sin seguridad por filas; el aislamiento depende de filtros por `laboratory_id`. **Decidido por David el 2026-11-30, DV-1130-04 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se adopta seguridad por filas (RLS) en PostgreSQL; la regla de la 088 (sin RLS, `NOT relrowsecurity`) queda superada y se corregirá con una migración nueva al construirla, por planear y construir.**
  - [x] Etapa 0 (DV-1201-05): migración 242 redefine `health_custody_fingerprint()` sin `NOT relrowsecurity`; `salud-cache.js` y `salud-hallazgos.test.js` aceptan RLS encendido solo con política: una tabla vigilada con RLS y sin política cuenta como cobertura incompleta, y `health_changes` con RLS exige además política y `laboratorio_sesion()` no nulo en la sesión; si no, Salud no reutiliza.
  - [x] Etapa 1 (DV-1201-05): cada conexión del rol runtime (pool principal, auxiliar de Salud, refrescadores) fija `innovatech.laboratory_id` al conectar (`dbConLaboratorio`, opción `-c` en el arranque; con un pooler en modo transacción hay que admitir `options`, `conexiones.js`); `public.laboratorio_sesion()` (242) devuelve el UUID o NULL; pruebas `rls-sesion-laboratorio.test.js` y `tests/rls-security-definer.test.mjs` (aviso de funciones SECURITY DEFINER nuevas sin `laboratory_id`).
  - [ ] Etapa 2: RLS y política por tandas de tablas con `laboratory_id` (297 en total; `ENABLE` sin `FORCE`, una política `TO innovatech_api` con `laboratory_id = laboratorio_sesion()` en `USING` y `WITH CHECK`).
    - [x] Requisitos previos (migración 243, DV-1201-05): las huellas de 087, 088, 090, 099, 100 y 101 incluyen `relrowsecurity`, `relforcerowsecurity` y `pg_policy` en el md5 y sus certificados se renuevan en la misma migración; `laboratory_context` queda fuera de RLS (la API la lee al arrancar sin variable de sesión; lo comprueba `rls-logistica.test.js`); constructor común `poolRuntime(config, opciones)` en `conexiones.js`, usado por las pruebas de `test-erp/`, las utilidades de `dev/erp/volumen/` y los e2e que se conectan como `innovatech_api`. Quedan con `new pg.Pool(config.db)` a propósito las pruebas de `test-aislado/` (migrador, instalar, privilegios: cada una arma su propia base y configuración) y las que prueban la conexión sin variable (`rls-sesion-laboratorio`; `limites-conexion-a3` usa `poolRuntime` salvo un caso con `options` propio, que no lee tablas con RLS). Las utilidades `proyeccion-transaccional-prototipo.mjs` y `verificar-railway.mjs` usan `dbConLaboratorio` (esta última con `P7_LAB_ID`).
    - [x] Tanda 1 (243): las 16 tablas `logistics_*`. Prueba `apps/api/test-erp/rls-logistica.test.js`. Ninguna quedó fuera: sus escritores (API, despachador, planificador) pasan por pools con la variable.
    - [x] Tanda 2 (245): Captura y órdenes, 78 tablas con `laboratory_id` (`order*` 48 con `orders`, `capture*` 27, `works`, `business_events`, `event_resolutions`; `capture_system_reasons` es catálogo global sin `laboratory_id` y no entra). Prueba `apps/api/test-erp/rls-captura-ordenes.test.js`. Requisito (a) cumplido en esta tanda: de los consumidores SQL de los `*_valid()` solo `inventory_demand_original_valid(lab)` (invoker) leía una tabla de la tanda (`works`) y con RLS y sin variable habría dado «válido» por ver cero obras (medido: la definición de la 099 devolvía `true` sin variable); la 245 la redefine para que devuelva falso cuando RLS aplica al llamador y su sesión no es la de `lab` (`row_security_active`; el propietario no se ve afectado). `history_change_valid` y `unit_change_valid` (SECURITY DEFINER) ven las filas reales; `health_production/custody/material_valid` solo comparan huellas del catálogo; no hay otros consumidores SQL (funciones, vistas ni disparadores) de los `*_valid`. Huellas: medido tabla por tabla, apagar RLS cambia Material, Demanda y Unidades con `works`; Demanda y Unidades con `business_events` y `event_resolutions`; Historial y Unidades con `order_admin`; Unidades con `orders`, `order_header_versions` y `order_price_lines`. La 245 renueva solo los certificados que eran válidos y dejaron de serlo, y aborta si alguno sigue inválido. Las 89 funciones SECURITY DEFINER que mencionan estas tablas se revisaron: todas filtran por `laboratory_id` (argumento, `NEW`/`OLD` o `single_laboratory()`) y fijan `search_path`; su dueño omite RLS por DV-1201-05, opción 1. Las vistas `inventory_pending_demand` e `inventory_consumptions_net` (dueño superusuario, sin `security_invoker`) también omiten RLS: sus consumidores filtran por `laboratory_id`; quedan para la tanda de Inventario. Escritores fuera de la API: el despachador y el planificador (`createApp`) y los refrescadores usan pools con la variable; las semillas, la instalación, las cargas y las utilidades de `dev/erp` usan `ownerDb` (superusuario) o `poolRuntime`; se corrigió `dev/erp/archivos/prueba-unidades-restauradas.mjs`, que leía con `config.db` sin variable y las pruebas que pasaban a `innovatech_api` con `SET ROLE` sin fijar la variable (`captura-usuarios-portal`, `medicion-flujo-conjuntos`, `nucleo-surtido-intenciones`, `captura-catalogo`, `salud-hallazgos`, `dev/erp/volumen/verificar-ordenes.mjs`) ahora la fijan con `set_config` antes del cambio de rol. Conocido, anterior a la 245 (reproducido en `origin/dev`): en una base compartida, `nucleo-piloto-r3` deja un encabezado de demanda inválido y la última prueba de `rls-logistica` falla si corre después; `inteligencia` (alertas) y `logistica-mensajero` fallan en el grupo común y pasan solas (también con RLS apagado).
    - [ ] Requisitos antes de la tanda que active RLS en una tabla vigilada por Salud (Producción, Custodia, Material, Demanda, Historial, Unidades): (a) revisar los consumidores SQL de `*_valid()` (funciones, vistas, disparadores) y comprobar que sin variable de sesión o sin política devuelven falso o fallan cerrado, nunca «válido» por haber visto cero filas; (b) la 239 (ya en dev) agregó `stations.block_stops` (fuente de las huellas de Historial y Unidades) sin renovarlas: quedaron inválidas (fallan cerrado). Los productores marcan filas completas, así que la equivalencia se cumple y la 243 las renueva, como la 186 y la 220; guarda el estado previo y avisa con NOTICE. Residuo aceptado: firma lo que hay sin comprobar la semántica si una base existente estuviera inválida por un cambio manual del dueño. Decidido por la sesión (2026-12-01), criterio técnico.
    - [ ] Para la tanda 3 (Inventario), por la 245: las funciones SECURITY INVOKER `inventory_material_line`, `inventory_material_lines`, `inventory_estimated_quantity` y `health_material_*canonical` leen tablas de Captura (`works`, `orders`, etc.) y, con RLS y sin variable de sesión, devuelven cero filas en lugar de fallar; revisar si algún comparador de Salud (Material, Demanda) las usa con el rol runtime y, si es así, hacerlas fallar cerrado como `inventory_demand_original_valid`. `inventory_pending_demand` e `inventory_consumptions_net` omiten RLS (vistas) y pasan a `security_invoker` en esa tanda.
    - [ ] Tandas siguientes, una migración por tanda y módulo (tablas con `laboratory_id` por prefijo; cada tanda enciende RLS, corre su suite y la de Salud; la 2, Captura y órdenes, ya está hecha, 245): 3 Inventario (`inventory*` 41, `stock*` 5, `supplier*` 7, `sku*`, `warehouses`); 4 Producción y calidad (`production*` 11, `quality*` 4, `reworks`, `nonconformities`, `station*`, `route*`, `piecework*` 3, `payroll*` 8, `work*` 8, `unit*`); 5 Clientes, catálogo y finanzas (`customer*` 9, `dentist*`, `catalog*` 7, `price*`, `recipe*`, `collection*` 4, `charge*`, `payment*`, `equipment*` 8); 6 Plataforma y Salud (`health*` 9, `user*`/`role*`/`staff*`/`audit*`, `notification*` 4, `read*` 4, `attachment*`, `settings*`, `scheduler*`, `bi*`). Al final, `health_changes`, `history_changes`, `unit_changes` y las tablas de sesión (`sessions`, `oidc_attempts`), que salud-cache.js excluye de la cobertura, con su propio análisis. `laboratory_context` no entra.
  - [ ] Etapa 3: pruebas en `test:db-isolation`; incluir ahí `rolbypassrls` del rol runtime y la definición de `laboratorio_sesion()` (que no la sustituya un objeto de otro esquema ni de `pg_temp`).

## Límites de lectura

- Todo lo que existe en `origin/dev` (b52b470) sobre la plataforma se leyó completo, con las salvedades siguientes.
- `apps/api/test-erp/salud-hallazgos.test.js` líneas 150-293: solo títulos. Algunos contratos de `apps/api/src/privilegios/` con líneas muy largas se leyeron cortados.
- No se abrieron los `tests/erp-*.e2e.mjs`; puede haber cobertura de navegador del inicio de sesión que esta spec no vio.
- No existe en dev: un respaldo programado ni la carga de lo entregado el 2026-11-27 (fuente en `origin/docs/entregas-laboratorio-1127`, leída sin fusionar). La línea «Barras» de fábrica ya está en dev (PR #253).
- No se abrió `_privado/` ni `ops/incidents/dumps`. No se copiaron credenciales. Nada se ejecutó.

## Dudas abiertas

PLA-D-01 a PLA-D-11 y preguntas propuestas P-1 a P-9 en `spec.md` §9 y §10. No están escritas en `../docs/PREGUNTAS-LABORATORIO.md`.
- [ ] Duda técnica: el proxy limita el cuerpo a 256k fuera de `/api/v1/archivos`, y la subida de Captura (`/api/v1/captura/preparaciones/:id/archivos`) admite 70 MiB en la API; comprobar con una subida real si el proxy la corta (no ejecutado). Decidido por David (2026-11-30, DV-1130-03): probar en Railway; si la corta, la ruta sube a 76 MB con límite por IP.

## Pendientes de construir (trazabilidad 2026-11-28)
- [ ] PEND-19-001: quitar de Mi cuenta tema, idioma, zona horaria y atajos (PLA-05; requiere autorización de David; no se construye sin ella) **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.**
- [ ] PEND-19-002: que «Cerrar otras sesiones» cierre también la sesión del proveedor de identidad (PLA-06; requiere autorización de David; no se construye sin ella)
- [ ] PEND-19-003: respaldos automáticos de base y archivos con prueba de restauración (Respaldos automáticos, D10-RESPALDOS, RESP-9.4; requiere autorización de David; espera respuesta del laboratorio y de David sobre dónde corre; no se construye sin ella)
- [ ] PEND-19-004: carga inicial de existencias con Excel (ARR-05; requiere autorización de David; espera respuesta del laboratorio: el archivo con lote, caducidad y costo; no se construye sin ella)
- [ ] PEND-19-005: importar catálogo y precios desde Excel (ARR-04; requiere autorización de David; espera respuesta del laboratorio: el archivo; no se construye sin ella)
- [ ] PEND-19-006: búsqueda en servidor en los filtros de doctor de Órdenes y Producción (ARR-06 c; requiere autorización de David; no se construye sin ella)
- [ ] PEND-19-007: puesto de asistente de dirección (N5 b, ACC-05 b; espera respuesta: si es rol propio o combinación de roles; no se construye)
