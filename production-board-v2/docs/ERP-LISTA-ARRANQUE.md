# Lista de arranque del laboratorio

**En construcción y no exhaustiva.** Creada el 2026-11-19 por decisión de David. Solo pasos de configuración **sin valor
de fábrica** que el laboratorio debe hacer antes de operar, uno por línea, con su referencia. «Si falta» dice qué hace
el ERP sin ese paso: **rechaza** (responde con error y no deja seguir) o **en silencio** (sigue operando sin la regla).
Rutas relativas a `production-board-v2/`; `estructura.js` es `apps/web/src/components/configuracion/estructura.js`.

| # | Paso | Quién | Referencia | Si falta |
|---|---|---|---|---|
| 1 | Delegar `payments.manual.record` a cada recepcionista (Configuración › pagos manuales) | Administración | `apps/api/src/dominio/pago-anticipado.js:82`, `apps/api/src/modulos/finanzas.js:590`; SPEC-CAPTURA-ORDEN R-251; DECISIONES 11-09 C11 | Rechaza: 403 `FACULTAD_PAGO_REQUERIDA` al registrar el anticipo o un pago manual |
| 2 | Capturar el porcentaje de `comercial.pago_anticipado` | Dirección o Administración | `apps/api/src/ajustes/base.js:46`, `apps/api/src/dominio/pago-anticipado.js:25`; `estructura.js:302`; SPEC R-251, R-253 | En silencio: sin porcentaje no hay descuento por pronto pago ni de «Volumen» |
| 3 | Dar de alta los grupos de pago («Volumen: cobro mensual y descuento fijo» y «Pago semanal») con los días de crédito de cada cliente | Dirección o Administración | Por construir: SPEC R-253, CA-253; DECISIONES 11-09 C11; PREGUNTAS COB-02, COB-05 | Por construir (sin grupo rige la regla general) |
| 4 | Declarar `ERP_ARCHIVOS_PROVEEDOR` (`s3`, `bytea` o `disco`) en el servicio de la API | Operación (David autoriza) | `apps/api/src/dominio/almacenamiento-archivos.js:16`; `docs/ERP-ARCHIVOS-ALMACENAMIENTO.md:10` | Hoy en silencio: usa `bytea` (archivos dentro de la base). Con la fase 2 y `APP_ENV=produccion`, rechaza: la API no arranca |
| 5 | Crédito: días por defecto, aviso de tope y bloqueo con vencido (`finanzas.credito`) | Dirección o Administración | `apps/api/src/ajustes/base.js:50`, `apps/api/src/dominio/ordenes.js:139`, `apps/api/src/modulos/finanzas.js:263`; `estructura.js:800` | Mixto: rechaza (409 `CONFIGURACION_PENDIENTE`) al crear el cargo y aprobar la orden; el aviso de tope no sale, en silencio |
| 6 | Listas de precios y ajuste de precios (`comercial.precios`) | Administración | `apps/api/src/dominio/captura-cotizacion-registro.js:55`, `apps/api/src/dominio/captura-cotizacion.js:85`; `estructura.js:291` | Mixto: sin `comercial.precios` rechaza (409); sin precio la cotización queda «sin cotizar» (`PRECIOS_PENDIENTES`) |
| 7 | Folio de captura (`ordenes.folio`) | Administración | `apps/api/migrations/107_captura_ciclo.sql:42`, `apps/api/src/dominio/captura-ciclo.js:12`; `estructura.js:162` | Rechaza: 409 `CONFIGURACION_PENDIENTE` al publicar o enviar la orden (los borradores no lo necesitan) |
| 8 | Estaciones, rutas y tiempos de producción | Producción | `apps/api/src/dominio/captura-incorporacion.js:18`, `apps/api/src/dominio/flujo.js:284`; `estructura.js:315`, `:317` | Mixto: sin ruta publicada rechaza (409 `RUTA_NO_ASIGNADA` o `RUTA_NO_PUBLICADA`); sin tiempos, en silencio (tiempo estándar y «estimación incompleta») |
| 9 | Almacenes y ubicaciones | Inventario | `apps/api/src/dominio/inventarios.js:185`; `estructura.js:579` | Rechaza al operar (422 `DATOS_INVALIDOS` o 409 `ALMACEN_INACTIVO`); la aprobación ya no rechaza por almacén inactivo (2026-12-07): deja la reserva «faltante» y el trabajo espera |
| 10 | Zonas de logística y tránsito (`logistica.transito`) | Logística | `apps/api/src/ajustes/logistica.js:46`, `apps/api/src/modulos/logistica/base.js:31`; `estructura.js:723`, `:782` | En silencio: lista vacía y sin estimación de llegada |
| 11 | Días de las alertas de órdenes (HR-4: `ordenes.alertas`, `inteligencia.alertas`) | Dirección | `apps/api/src/ajustes/captura.js:25`, `apps/api/src/dominio/inteligencia.js:540`, `:550`; `docs/ERP-PENDIENTES.md:6769` | Mixto: la regla rechaza (409 `CONFIGURACION_PENDIENTE`); el tablero solo lo informa |
| 12 | Motivos de cancelación, repetición y corrección de estado | Administración | `apps/api/src/dominio/captura-cancelacion.js:13`, `:15`, `apps/api/src/dominio/captura-repeticion.js:68`; `estructura.js:276`–`:278` | Rechaza al cancelar o corregir (409 `CONFIGURACION_PENDIENTE`); repetición sin motivo válido que elegir (código no confirmado) |
| 13 | Guías y tonos de color de captura | Producción | `apps/api/src/dominio/captura-colores.js:3`; `estructura.js:283`–`:284` | En silencio: lista vacía, no se elige color del catálogo |
| 14 | Razón social y RFC del laboratorio | Administración | `apps/api/src/ajustes/base.js:14`–`:15`; `estructura.js:144`–`:145` | En silencio: hoy ninguna regla los usa |
| 15 | Memoria compartida de PostgreSQL: variable `RAILWAY_SHM_SIZE_BYTES` en el servicio `postgres18` (Railway, entorno production), `536870912` (512 MiB); antes `/dev/shm` era de 64 000 000 bytes (unos 61 MiB). Opción A elegida por David (2026-11-19). **Hecho el 2026-11-26**, con autorización de David, en el pase a `main` del PR #250: tras el reinicio de la base, `df -B1 /dev/shm` dentro del servicio muestra 536 870 912 bytes | Operación (David autoriza) | `docs/ERP-P7-JORNADA-RAILWAY-26K-20261119.md` §12.9 (rama `docs/produccion-piloto`, 31b5af6); docs.railway.com/databases/postgresql («Increasing the SHM size»); postgresql.org/docs/18/runtime-config-resource.html | Rechaza: con el año de datos las consultas paralelas fallan con el error 53100 («could not resize shared memory segment») |
| 16 | Dar de alta los motivos de pérdida en Configuración (catálogo «Motivos de merma»): manipulación, rechazo en control de calidad y fallas de equipo, los tres que escribió el laboratorio | Inventario | DECISIONES 11-23 §1 INV-19 (David, 2026-11-26); PREGUNTAS INV-19; `apps/api/src/modulos/configuracion.js:68`; `estructura.js:686` | Rechaza: registrar una merma o una baja exige motivo (`apps/api/src/modulos/inventarios/operaciones.js:280`) y, sin motivos en el catálogo, no hay cuál elegir y responde 422 `DATOS_INVALIDOS` (`apps/api/src/dominio/inventarios.js:251`) |

## Carga de lo que manda el laboratorio

Regla de David (2026-11-27): «Toda la información que mande el laboratorio se carga al ERP. "Arrancar en blanco" solo significa no migrar su historial de trabajos ni lo que el propio laboratorio diga que no es confiable (por ejemplo, los saldos de ARR-01 y ARR-02). Lo que el laboratorio manda, lo manda porque confía en que es fidedigno, y se carga.»

Qué dato entra dónde, si ya se puede cargar y quién lo carga: `docs/ERP-CARGA-LABORATORIO.md`.

## Pendiente de decidir

No son pasos ni reglas: son decisiones abiertas de David que afectan el arranque.

### Tamaño de la base de producción (David, 2026-11-19)

**Pendiente de decidir.**

**Con qué se mide la jornada 26k.** Se mide con la configuración actual de `pgcarga`, en el entorno «rendimiento»:

- Límite de 32 vCPU y 32 GB.
- `shared_buffers` 8 GB, `work_mem` 32 MB, `effective_cache_size` 24 GB y `maintenance_work_mem` 2 GB.
- `max_worker_processes` 16, `max_parallel_workers` 8 y `max_parallel_workers_per_gather` 2.
- `random_page_cost` 1.1 y `effective_io_concurrency` 200.
- `max_wal_size` 16 GB y `checkpoint_timeout` 900 s.
- `/dev/shm` de 512 MiB, tras el reinicio.

**Cómo está la base de producción hoy.** El servicio `postgres18` tiene los valores de fábrica:

- `shared_buffers` 128 MB, `work_mem` 4 MB y `effective_cache_size` 4 GB.
- 8 workers.
- `random_page_cost` 4.
- `max_wal_size` 1 GB.
- `/dev/shm` de 512 MiB desde el 2026-11-26 (paso 15; antes 61 MB).

Sus datos ocupan 31 MB.

**Costo aproximado al mes.** Se calcula con los precios publicados de Railway: unos 10 USD por GB de RAM, unos 20 USD por vCPU y unos 0.15 USD por GB de volumen, todo al mes. Railway cobra la memoria usada, incluida la caché.

| Escenario | Costo aproximado |
|---|---|
| Con el uso medido en `pgcarga` durante la jornada: promedio de 27.9 GB de RAM (casi toda caché de páginas), 1.1 vCPU y volumen de 50 GB | ≈ 280 + 22 + 7.5 ≈ 310 USD/mes |
| Con `shared_buffers` de 8 GB, pero solo el año de datos en caché (unos 10–12 GB residentes) | ≈ 130–150 USD/mes |
| Base de producción hoy | Unos pocos USD/mes |

Falta otra corrida con memoria reducida, que todavía no está preparada.
