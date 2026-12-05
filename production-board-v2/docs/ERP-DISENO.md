# LABDEN 2.0 · Backend y base de datos del tablero completo — diseño

Fechas: diseño 2026-10-02; implementación y verificación final 2026-10-03. Alcance: conectar los 9 módulos del tablero
(`apps/web/src/pages/DashboardPage.jsx`) con operaciones persistentes, ejecutables en local en macOS. Entorno
**sintético**: ningún dato real (AGENTS.md).

Este documento es la referencia de la implementación. La matriz de cobertura vive en
`docs/ERP-MATRIZ-COBERTURA.md` y la operación local en `docs/ERP-LOCAL-MAC.md`.

## 1. Punto de partida verificado

| Pieza | Estado al empezar | Evidencia |
|---|---|---|
| Frontend | React 18 + Vite 7; 9 módulos, ~105 pestañas; casi todo con datos en memoria (`src/data/*.js`) | Recorrido Playwright de 105 pestañas y 734 acciones (`../_analisis/recorrido-ui/`) |
| Backend | Fastify 5 + `pg` + PostgreSQL 18 + Keycloak (OIDC de ensayo). Cubre alta/consulta de órdenes, contextos comerciales, concesión de pagos manuales, recepción, surtido, reservas por outbox y cuarentena | `apps/api/src`, migraciones 001–018 |
| Pruebas | `test:api` (perfil h021 regresión): 261 pruebas, 259 aprobadas, 0 fallos, 2 omitidas por opt-in | `../_analisis/baseline-test-api.log` |
| Acciones simuladas | 42 botones que solo muestran «— demo»; selectores de rol y de estado simulados en 8 módulos | Recorrido de interfaz |

## 2. Decisiones

### 2.1 Confirmadas por el usuario en esta intervención
- **Cargo (CxC):** nace al **aprobar** la orden (revisión conforme). Importe = Σ, por trabajo, de (precio de lista
  vigente del cliente con el descuento del segmento, redondeado al centavo, mitad hacia arriba) × cantidad (**sustituido por C1,
  David 2026-11-09:** sin segmentos; precio conservado > lista propia del cliente > lista predeterminada), con cada línea
  al centavo; el total es la suma de las líneas (AUD-26, decidida por David el 2026-10-06; la lista propia del cliente no
  lleva el descuento del segmento, H-05). Queda **congelado** en la aprobación. Si falta algún precio, el revisor con
  permiso de economía captura el importe con motivo obligatorio, también en producción, y queda en la bitácora; puede
  ser 0, y entonces la orden se aprueba sin cargo (AUD-27 y AUD-28, decididas por David el 2026-10-06). Ese importe manual
  vale solo para el tablero actual: en la captura nueva manda la SPEC y se retira cuando F3 sustituya la aprobación
  (AUD-41, 2026-10-07). Los anticipos se registran como pagos sin aplicar y se aplican automáticamente (por fecha) al
  nacer el cargo. Vencimiento = fecha del cargo + días de crédito del cliente (o el valor por defecto configurado).
- **Portal de clínica:** solo **vista interna** del laboratorio (lo que vería la clínica) y administración de sus
  permisos de visualización. Sin accesos externos en esta entrega.
  **Actualizado el 2026-10-04 (David):** el alcance de Captura de orden incluye los pedidos desde el portal de la
  clínica, con acceso de la clínica desde fuera del laboratorio, y también para los dentistas independientes. Para ese
  alcance se retira «sin accesos externos». Lo
  especificará `docs/specs/SPEC-CAPTURA-ORDEN.md` (carpeta raíz del proyecto, en preparación); ver E-10 en
  `ERP-DECISIONES-PENDIENTES.md`.
- La otra sesión que trabajaba en paralelo se detuvo; sus borradores (`comun.js`, 019, 020) se conservan y se integran.

### 2.2 Documentadas en el repositorio (se respetan, no se reabren)
- ACC-01…07 (SPEC-02 §9.1.1): cliente responsable explícito (clínica o dentista independiente); el paciente nunca es
  cliente; visibilidad económica solo para dentista independiente y administrador de clínica; pagos manuales solo
  **efectivo o transferencia** y solo por usuarios internos con la concesión `payments.manual.record`; autoridad
  siempre del servidor.
- Un trabajo es un conjunto que avanza unido: **una Unidad de Producción (UP) por trabajo**; la cantidad no crea
  ejecuciones (SPEC-02:251,332). Se corrige el prototipo, que dividía por «N uds.».
- Revisión del laboratorio obligatoria antes de producción; incorporación «Orden completa» por defecto
  (la incorporación es siempre de la orden completa, CAP-03; «Por trabajos» queda en la base solo como valor técnico sin pantalla, no se ofrece; AUD-102). Líneas de producción Fija, Removible e Implanto; el catálogo propone ruta y una
  persona autorizada la ajusta.
- Estado de la orden **derivado** de revisión, incorporación, ejecución y entrega; «terminada» y «entregada» exigen
  registros explícitos, no mover tarjetas (SPEC-02:412-457).
- Fecha solicitada ≠ fecha compromiso; nunca fechas ficticias (SPEC-02:318). La fecha compromiso la confirma el revisor
  (con sugerencia calculada de la configuración de plazos).
- Sin reglas fiscales (IVA, CFDI, retenciones) ni identificadores productivos inventados (AGENTS.md:15).
- Libro mayor de inventario append-only, decimales exactos, sin `Math.max(0)` en destajo (REPORTE_ARQUITECTURA_ERP R3;
  payroll.contract.md).

### 2.3 Decisiones técnicas reversibles tomadas en esta implementación
| Tema | Decisión | Motivo |
|---|---|---|
| Políticas de negocio (tarifas, plazos, umbrales, capacidades, crédito, metas) | Configuración **versionada** por ámbito (`settings_versions`); el código no contiene valores. La semilla carga valores **de ejemplo SINTÉTICOS** tomados del prototipo y marcados como tales | Cumple «no inventar reglas» y deja la app ejecutable |
| Entorno | `APP_ENV=desarrollo` (pila local: proyecto Compose y volumen **propios**; no toca los volúmenes `innovatech-*` existentes) o `produccion` (todo por variables, https, sin credenciales en el código; `ERP-PRODUCCION.md`) | Regla del repositorio: no reutilizar volúmenes; instalación real sin datos de ejemplo |
| Archivos | PostgreSQL `bytea` (metadatos + contenido), descarga re-autorizada; límites configurables (por defecto 10 MiB imágenes/PDF y 70 MiB STL/PLY/DICOM, decisión de David del 2026-10-22, antes 60 MiB; máximo técnico 70 MiB, también en la base desde la migración 214; antes 30 MiB, evidencia legacy SPEC-02:130-132) | Un solo respaldo (`pg_dump`) cubre todo |
| Escritura de tablas protegidas (`customers`, `dentists`, `customer_dentists`, `users`, `roles`…) | Solo mediante funciones `SECURITY DEFINER` que verifican en la base la operación reservada y el permiso (patrón de `authorize_and_resume_v2`) | Conserva la frontera de privilegios existente |
| Consumo de material | Explícito: al completar una estación con material previsto pendiente se ofrece registrar el consumo (lote y cantidad) o completar sin registrarlo; completar nunca descuenta solo | Regla observada y deliberada del prototipo |
| Retenciones de lote (cuarentena, bloqueo, recall) | Un lote retenido no es elegible ni en Inventarios ni en el surtido heredado (misma definición de existencia utilizable) y un disparador lo impide en la base | Un solo criterio de existencia; defensa en profundidad |
| Rentabilidad y margen | Solo con costos completos (material valorado con el método de costeo configurado + destajo); sin prorrateos ni indirectos; Inteligencia usa el mismo cálculo de Finanzas | No inventar costos |
| Visibilidad económica | Ventas: `ordenes.economia` o `finanzas.leer`; costos de material: `inventario.costos`; mano de obra: `nomina.leer`; el margen exige los tres | Mínimo privilegio; la interfaz no pide lo que el rol no puede leer |
| Salida de Calidad | Solo con liberación aprobada, sin excepción: «Adelantar» (permiso `produccion.supervisar` y motivo auditado) no puede omitir Calidad sin inspección aprobada (409 `NO_SE_PUEDE_OMITIR_CALIDAD`) | SPEC-02:457 y hallazgo R-CAL-09 (el prototipo permitía saltarla: defecto, no regla) |
| Notificaciones por correo | Se guarda la preferencia; el entorno local no envía correo | Sin servicios externos |
| Visibilidad de la configuración de cuenta matriz | Se eliminan «dentistas ven precios» y «ven órdenes de otros» | Contradicen ACC-03 |
| Selectores de rol y de estado simulados, «Reiniciar demo» | Se retiran: los permisos y estados vienen del servidor; reiniciar borraría datos | AGENTS.md:13 y política de no borrar |
| Cambio de datos de una orden aprobada (fase 3) | La fecha compromiso nueva no puede ser anterior a hoy, igual que al aprobar (422) | Cerrar un rodeo: se aprobaba con fecha válida y se cambiaba a una pasada. Si se requiere registrar fechas pasadas, es una decisión (ver `ERP-DECISIONES-PENDIENTES.md`) |
| Entrega desde el tablero frente a Logística (fase 3) | El tablero bloquea las UP antes de buscar envíos vigentes | Una consolidación confirmada entre la consulta y el bloqueo permitía una entrega duplicada; reproducido y cubierto por `API:integracion` «carrera tablero ↔ Logística…» |
| Ajustes y reglas sin efecto (fase 3) | Se muestran con la marca «pendiente»; una prueba falla si una clave que ningún código lee queda sin marca, o si una regla de aviso sin emisor no lo advierte | No presentar como activo lo que no hace nada |

### 2.4 Pendientes de negocio que quedan como configuración editable (no bloquean)
Tarifas y reglas de destajo, plazos (SLA) por línea y prioridad, capacidades por estación, días y límite de crédito,
tramos de aging, umbrales de inventario y de BI, criterios del checklist de calidad, métodos de depreciación,
política de clínicas suspendidas/inactivas, folio de orden (prefijo). Todos se editan en Configuración y quedan
versionados con motivo.

## 3. Arquitectura

```
Navegador (React/Vite :3020) ──/api, /auth──▶ API Fastify (:3120, monolito modular)
                                                │  sesión OIDC (cookie HttpOnly) + CSRF + Idempotency-Key
                                                ├─ módulos núcleo existentes (alta de órdenes, surtido, recepción, cuarentena…)
                                                ├─ módulos del tablero: src/modulos/<modulo>.js (registro automático,
                                                │   solo en el perfil erp): ajustes, archivos, avisos, tablero-ordenes,
                                                │   produccion, calidad, rutas, destajo, inventarios, equipos, logistica,
                                                │   finanzas (+ finanzas-cxp, finanzas-analisis), dentistas,
                                                │   configuracion, cuenta, catalogos, inteligencia
                                                ├─ dominio/: reglas compartidas (flujo, rentabilidad, finanzas-cxp,
                                                │   inventarios, destajo, inteligencia…)
                                                └─ dispatcher outbox (reservas de material)
                                    PostgreSQL 18 (:55441)   rol owner (DDL/semilla) · rol innovatech_api (runtime mínimo)
                                    Keycloak 26.7.4 (:58091)  realm innovatech-local, usuarios sintéticos por rol
```
- **Lecturas:** transacción `REPEATABLE READ READ ONLY`; laboratorio y actor salen de la sesión; paginación por cursor
  opaco ligado a los filtros. Orden de comprobación: 401 → 403 (sin revelar existencia) → 400 → 404. Sobre un
  recurso concreto (p. ej., retirar un archivo), quien no puede leerlo recibe 404 como si no existiera; quien lo lee pero
  no puede hacer la acción, 403.
- **Comandos:** `runCommand` (clave de idempotencia, CSRF, doble autorización con bloqueo, rechazo terminal
  reproducible). Concurrencia optimista con `revision` (409 `REVISION_CAMBIO`).
- **Dinero y cantidades:** `numeric` en PostgreSQL, texto en la API. Moneda única MXN por laboratorio.
- **Tiempo:** `timestamptz` del servidor; fecha de negocio en la zona del laboratorio (`America/Mexico_City`).
- **Permisos:** códigos `modulo.accion` con alcance laboratorio, concedidos por roles; protegidos los de administración
  de accesos. Pagos manuales: concesión `payments.manual.record` por contexto interno (H02.2).
- **Perfiles:** hay un solo perfil, `erp`. Los perfiles heredados del alta local (h021, h021-review, h022), su alta sin
  cliente (contrato 1 de órdenes), el contrato 1 de resoluciones y sus pruebas se retiraron el 2026-10-06, antes de subir
  el repositorio; sus escenarios vigentes se portaron a `apps/api/test-erp` y a `tests/erp-*.e2e.mjs`. Las menciones a
  «h021 259/261» en las verificaciones fechadas de abajo describen ese periodo.

## 4. Modelo de datos (migraciones nuevas)

| Migración | Contenido principal |
|---|---|
| 019 base_modulos | sedes, personal operativo, configuración versionada, preferencias personales, catálogos técnicos, auditoría, avisos, archivos |
| 020 administracion_accesos | lectura de roles/permisos, funciones controladas de roles y usuarios, invitaciones, **catálogo completo de permisos** |
| 021 clientes | perfil de cliente (estado, segmento [sin uso desde C1, David 2026-11-09], lista de precios, crédito), contactos, perfil y preferencias de dentista, notas CRM, configuración del portal, segmentos, listas de precios por variante; funciones controladas de alta/edición |
| 022 flujo | estaciones, líneas/rutas versionadas con nodos, asignación por variante; administración de la orden (folio, prioridad, sede, fecha compromiso, revisión, incorporación, importe congelado), **UP por trabajo** con eventos append-only, entregas, notas internas y bitácora de la orden |
| 023 calidad | plantillas de checklist versionadas, intentos de inspección, no conformidades, retrabajos |
| 024 cxc | cargos, pagos (efectivo/transferencia), aplicaciones con signo (reverso = contramovimiento), revisión por cuenta |
| 025 destajo | participaciones por UP y estación (versionadas), cuarentena de participaciones, periodos y corridas de nómina inmutables, ajustes y pagos |
| 026 inventarios | perfiles de almacén y artículo, ubicaciones, proveedores, retenciones de lote (disparador que impide sacar un lote retenido), recall, transferencias, mermas, consumos por UP, unidades abiertas, conteos, reorden, solicitudes/cotizaciones/OC/recepciones con costo, funciones de costeo |
| 027 equipos | equipos, planes y órdenes de mantenimiento, uso, fallas, bloqueos productivos, avisos |
| 028 logistica | celdas, rutas de reparto, envíos, bultos, unidades del envío, acuses, recolecciones, incidencias, custodia append-only, custodia de efectivo |
| 029 finanzas | casos de cobranza (folio, prioridad, responsable, revisión) y gestiones append-only con catálogo; notas de crédito/cargo y pagos usan las tablas de 024 |
| 030 crm | sin tablas nuevas (reutiliza 021): transiciones de estado comercial por configuración `clientes.transiciones` (disparador), índices del directorio, comandos del módulo; corrige la ambigüedad de `require_command_authority` de 020 |
| 031 configuracion | misma corrección de `require_command_authority` (020) para las rutas controladas de roles y usuarios; comandos del módulo |
| 032 rutas | completa 022: un borrador vivo por ruta, publicación con cierre Calidad → Entrega obligatorio (disparador), estaciones y líneas editables |
| 033 inteligencia | estrategias con bitácora, instantáneas de pronóstico semanal |
| 034 finanzas_cxp | facturas de proveedor contra OC y recepciones de Inventarios (sin cálculo fiscal), pagos a proveedor con aplicaciones con signo, reverso y anulación con motivo, invariantes diferidos y concurrencia por proveedor |
| 035 correccion_ordenes | corregir y reenviar una orden devuelta (bloque B): el runtime solo sube `orders.revision`/`header_revision` y `works.work_revision` (disparadores; nunca en un trabajo con UP); una sola reserva **vigente** por trabajo y artículo (las canceladas quedan como historia); comando `corregirOrden` |
| 036 cambios_cabecera | cambio administrativo de fecha solicitada y de recepción (bloque C): registro inmutable con valores anteriores y nuevos, motivo, versión base y cobertura por trabajo «no afectado» con justificación (la base exige cobertura completa); comando `registrarCambioCabecera` |
| 037 retiro_precios | retiro lógico de un precio de lista con quién, cuándo, por qué y operación (bloque E); retirar no cambia el importe; comando `retirarPrecio` |
| 038 avisos_vencidos | comando `evaluarSaldosVencidos` (bloque F); sin tablas nuevas |
| 039 altas_retiros_trabajos | agregar y retirar trabajos al corregir: retiro lógico del trabajo (quién, cuándo, por qué y operación), irreversible, nunca con UP ni dejando la orden sin trabajos vigentes; un retirado no se incorpora; la cobertura de cambios de cabecera es la de los vigentes |
| 040 custodia_produccion | modelo de material entregado consolidado el 2026-10-04 (datos de desarrollo descartados; instalación desde cero): el surtido entrega a la custodia de producción del trabajo (una custodia por entrega, nace asignada y refleja su movimiento; estados asignado, por resolver, en devolución, devuelto, consumido, perdido, no apto y dado de baja que siempre suman lo entregado); bitácora inmutable con origen (asignado o por resolver), causa y referencias; consumo siempre consumo: desde la custodia (sin movimiento de almacén, `delivery_movement_id`) o directo de un almacén, con la versión del trabajo fijada por la base; devoluciones registradas con recepción única, recepción sin cuantificar y cuantificación parcial (`parent_return_id`); devolución por UP solo de lo asignado, con su movimiento ligado (`devuelto_up`); toda devolución al almacén viene de exactamente una entrega (diferido); cobertura provisional al corregir; consumo inutilizado por retrabajo (solo de la versión vigente); `inventory_satisfied_quantity`; una reserva pendiente por trabajo y artículo; comandos de resolución, recepción, cuantificación e inutilización |
| 041 cuarentena_evaluacion | cuarentena general (toda entrada a un almacén de tipo cuarentena abre su registro en evaluación con el instante de su movimiento, retenido por cantidad); evaluaciones inmutables de Calidad (`calidad.liberar_material`) sobre lo entregado o sobre la cuarentena, con medición, justificación y criterio o marca manual; bajas inmutables de lo no apto (en cuarentena, merma «baja»; lo entregado no sale dos veces); coherencia diferida de custodias y registros con sus evaluaciones y bajas |
| 042 costos_congelados | costo de cada movimiento congelado al confirmar con los tres métodos y su procedencia (compra, costo de la entrega de la que vuelve —desconocido si la entrega no lo tenía—, promedio, referencia o sin costo); promedio corriente por artículo en el orden de los movimientos; `inventory_movement_costs`, `inventory_lot_costs`; cargos de material por orden y trabajo (`inventory_material_charges`: consumo directo y, de la custodia, consumo, pérdida y baja al costo de la entrega) y valor en custodia (`inventory_custody_value`) |
| 043 compras_aprobacion | aprobación de compras (2026-10-04): permisos `inventario.aprobar_compras` y `inventario.politica_compras` (se conceden por rol); OC con aprobación (pendiente, aprobada o no requerida), huella de proveedor, almacén y líneas que vence al editar, y política aplicada al enviar (`send_policy`); la base exige la aprobación vigente en borrador→enviada y solo deja editar líneas en borrador; solicitudes con aprobación explícita o no requerida |
| 044 (retirada) | Solo redefinía la función de inventario de ejemplo; desde el 2026-10-06 ese inventario vive en `src/semillas/inventario-ejemplo.js` (solo desarrollo) y la 044 se borró, como la 005 |

Reglas comunes: claves `(laboratory_id, id)` y FK compuestas; historia inmutable por disparador; datos maestros con
`revision` +1; privilegios del runtime declarados por migración en `src/privilegios/` y verificados por el migrador.

## 5. Estado derivado de la orden (tablero)
`en-revision` (revisión pendiente o con correcciones) → `aprobada` (conforme, sin incorporar) → `en-proceso`
(UP en flujo) → `terminada` (todas las UP liberadas por Calidad y en Entrega) → `entregada` (entrega registrada).
La UP avanza por los nodos de su ruta; sus eventos alimentan tiempos de espera, capacidad, riesgo y destajo.

## 6. Estado final (2026-10-03)

Implementado e integrado en el árbol principal: núcleo (Órdenes, Producción/Torre de control, Calidad), Rutas, Destajo y
nómina, Inventarios, Equipos, Logística, Finanzas (CxC, CxP, rentabilidad, valuación, activos), Dentistas (CRM),
Configuración (47 ámbitos con formulario, almacenes, estaciones, roles, usuarios) e Inteligencia de Negocios. Cada módulo
se construyó en una copia aislada con su propia base de prueba y se fusionó con verificación; las copias se eliminaron.

Verificación final en una pila nueva (`inovatech-erp-local`): migraciones 001–034 y semillas en una base vacía; 136 pruebas
de API; recorridos de navegador con Keycloak real (núcleo 13, Finanzas 9, Configuración 18, Logística 2, Inteligencia 24
pasos, Rutas 28 pasos, Dentistas); barrido de solo lectura de las 105 pestañas con los 9 roles; persistencia tras
retirar y recrear los contenedores; respaldo → cambios → restauración; suite heredada h021 259/261 (2 omitidas por
opt-in); `npm test`, lint y build. El detalle por función está en `docs/ERP-MATRIZ-COBERTURA.md`.

**Fase 3 (2026-10-03): cierre de pendientes técnicos.**
- Las 11 funciones que solo tenían prueba de API se verificaron desde la interfaz, con permisos y consulta a la base
  (`tests/erp-cierre.e2e.mjs`, `tests/logistica-cierre-browser.mjs`).
- La precisión del pronóstico se verificó con historia sintética en la base de prueba.
- La eficiencia de flujo pasó a medirse con los eventos y se muestra con su cobertura.
- La simulación es una estimación por diseño, documentada y probada en `docs/ERP-ESTIMACIONES.md`.
- Cada suite corre con el arnés aislado `dev/erp/entorno-prueba.mjs`, con una base nueva por suite y limpieza
  controlada. La regresión h021 corre en un espacio de red aislado (`dev/regresion-h021-aislada.mjs`).
- Resultados de dos pasadas completas, ambas aprobadas:
  - API 140;
  - Configuración 18, núcleo 13, Finanzas 9 y cierre 10;
  - Logística: 3 recorridos;
  - Inteligencia 24 pasos, Rutas 28, Dentistas y Estimaciones 13;
  - barrido de los 9 roles;
  - h021 259/261;
  - `npm test` 38 aprobadas y 25 opt-in; lint y build.
- Las decisiones de negocio pendientes están en `docs/ERP-DECISIONES-PENDIENTES.md`.

