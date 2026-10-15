# Conciliación de captura de orden

Fecha: 2026-10-11. Base dev 4a4e4b9233ff5e6dc7406c0542daf59450083f2a; rama feat/captura-f1-validacion. Estado operativo único: [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). Inventario histórico de la base; no acredita ejecución integral de criterios. La evidencia posterior y el estado activo están en `CAPTURA-ACTIVA.md`.

## Brechas contrastadas por fase

| Fase | Existente | Brecha y evidencia | Dependencia |
|---|---|---|---|
| F1 | Contextos servidor, versiones, permisos de exportación y administración | clinic_staff/políticas/sucursales ausentes; contracts.js:30-44 aún un concepto/trabajo y origin_reference; paciente sin CHECK300/llave en 001:92 | CRM/accesos/catálogo; límites propios avanzan primero |
| F2 | Editor dental de ensayo | dental-contract.js:5-8 guarda positions en JSON; shared/dental-model.mjs:1-24 solo permanentes; faltan líneas y odontograma por orden | Modelo relacional nuevo; catálogo clínico |
| F3 | Precio por lista/segmento antiguo | dominio/ordenes.js:74-132 no calcula extras/descuentos/urgencia por trabajo; tablero-ordenes.js:525-531 congela/cobra al aprobar | Catálogo; interfaz Cobranza y guardas de transición |
| F4 | Validación fechas de cabecera | dominio/ordenes.js:137-151 usa días naturales/línea; faltan calendario/concepto y fechas/pruebas/elementos por trabajo | Consumidores Producción/Destajo/Logística |
| F5 | Alta idempotente/revisión/UP | orders.js:29-85 alta directa; faltan borradores sin folio/presupuestos/conversión/cotizaciones/registro impresión | Núcleo Órdenes; contratos de vecinos |
| F6 | Cancelación protegida por estado y permisos | tablero-ordenes.js:588-611 no satisface archivo por usuario/repetición/caso/ventana duplicados | Flujo F5 y llave paciente |
| F7 | Tope60MiB y orden cerrada | archivos.js:66 guarda bytes originales; restauración/reclasificación/enlaces/exocad faltantes | Dueño Archivos; verificación externa exocad |
| F8 | Lecturas con contexto y vista previa INTERNA | no chat/lecturas por persona; portal completo §10.17-21 pendiente | F5, accesos y audiencias de avisos |
| F9 | Parse estricto, mensaje V030 | contracts.js:80 usa primera issue; no field_errors/work_errors ni todos contadores/mensajes/ayuda | Nuevos contratos y UI |
| F10 | Integraciones heredadas | falta paridad/ciclo70casos y todas pruebas §14.13; no sustituir APIs vecinas | Coordinación §14.12 |

Las cancelaciones ya implementadas y el CSV general sanitizado se preservan. CA034 pide403 al solicitar expresamente pacientes sin permiso; AUD24 permite exportación general sin dicha columna. No bloquear todo CSV indiscriminadamente.

## Cobertura que debe acreditarse

Los estados de esta tabla son pendientes de verificación integral, aunque existan piezas implementadas. Cada cierre debe aportar archivo y prueba actual; V030 anterior tiene evidencia parcial en el registro, no cierra CA034.

| Criterio | Regla | Estado integral | Evidencia/pendiente |
|---|---|---|---|
| CA-000 | R-90 a R-120; R-75; R-130; R-194; R-203 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-001 | R-01 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-002 | R-02 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-003 | R-03 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-004 | R-04 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-005 | R-05 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-006 | R-06 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-007 | R-07 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-008 | R-08 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-009 | R-09 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-010 | R-10 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-011 | R-11 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-012 | R-12 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-013 | R-13 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-014 | R-14 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-015 | R-15 | verificado | S2 parcial (2026-10-13), recorte L4/L5/L9/L10: [coherencia SPEC–API–capacidad–UI–ayuda](../../production-board-v2/tests/captura-ca015-ayuda-coherencia.test.mjs) 2/2 y [navegador de tres actores](../../production-board-v2/tests/captura-s2-permisos.e2e.mjs) 1/1 antes y después de cancelar. Build/lint salida 0, unitarias 493/493. S2-A inició el [inventario de 64 filas](../tareas/CAPTURA-S2A-PERMISOS.md); VL06/L15/VP08 tienen prueba HTTP nueva, aún sin coherencia UI/ayuda. [Navegador VP12](../../production-board-v2/tests/captura-s2a-solicitantes.e2e.mjs) 1/1 muestra solicitantes correctos en cuatro contextos; ayuda cotejada para los cuatro contextos. VP07/P11: [API contextual](../../production-board-v2/apps/api/test-erp/captura-s2a-cuenta.test.js) 2/2 y [navegador](../../production-board-v2/tests/captura-s2a-cuenta.e2e.mjs) 1/1 con cuatro actores; política, revocación, contexto ajeno y 403 sin datos, panel y ayuda; pago, nota de crédito y saldo en revisión conciliados. El cierre integral vigente de §3.3–3.5 acredita 64/64 filas; ver la sección «Cierre integral S2-A · CA-015/016» al final de esta matriz. Véase [corte S2](../tareas/CAPTURA-ACTIVA.md). |
| CA-016 | R-16 | verificado | S2 parcial (2026-10-13): [API L4/L5](../../production-board-v2/apps/api/test-erp/captura-revision-dos-trabajos.test.js) 6/6: Recepción lee, recibe 403 sin datos ni escritura, Administración acepta/devuelve. [API L9/L10](../../production-board-v2/apps/api/test-erp/captura-cancelacion.test.js) y [L9 focal](../../production-board-v2/apps/api/test-erp/captura-ca015-l9.test.js) 4/4: Recepción 403, Coordinación cancela pero recibe 403 en las tres rutas administrativas, Administración descancela; éxitos de reabrir/anular en `captura-incorporacion-circuito.test.js` dentro de la global. API global S2 1504/1504 en 26 grupos (`/private/tmp/captura-s2-api.log`). S2-A: [DTO contextual](../../production-board-v2/apps/api/test-erp/captura-permisos-dto-contextos.test.js) con revocación de `orders.read` para cinco contextos 1/1, con 404 fuera de cliente; [notas VL06/L15/VP08](../../production-board-v2/apps/api/test-erp/captura-s2a-notas.test.js) con cinco escritores, tres rechazos sin escritura, ocho lectores y portal 403, focal 1/1; [Historia VP08](../../production-board-v2/apps/api/test-erp/captura-ca215-historia.test.js) 3/3, portal de clínica sin evento ni texto privado; [solicitantes VP12](../../production-board-v2/apps/api/test-erp/captura-s2a-solicitantes.test.js) 1/1 con cuatro contextos, alcance de dentista/sucursal y revocación. Regresión integrada S2-A 1506/1506 en 27 grupos, principal 1364/1364, cero fallas/omitidas/canceladas (`/private/tmp/captura-s2a-api.log`), bases eliminadas; VP12 entró después del arranque y conserva evidencia focal aparte. VP07/P11: [API contextual](../../production-board-v2/apps/api/test-erp/captura-s2a-cuenta.test.js) 1/1 con cuatro actores, política apagada, revocación, contexto ajeno y saldo igual a la cuenta interna; [navegador](../../production-board-v2/tests/captura-s2a-cuenta.e2e.mjs) 1/1 con panel y ayuda solo para positivos. Pagos, notas y saldo por decidir pasan en circuito real; quedan otras filas. Regresión actual S2-A **1508/1508** en **29 grupos**, principal **1364/1364**, cero fallas/omitidas/canceladas y bases eliminadas; build/lint 0, unitarias 493/493, navegador cuenta 1/1. El cierre integral vigente acredita 64/64 filas; ver la sección «Cierre integral S2-A · CA-015/016» al final de esta matriz. |
| CA-017 | R-17 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-018 | R-18 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-019 | R-19 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-020 | R-20 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-021 | R-21 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-022 | R-22 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-023 | R-23 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-024 | R-24 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-025 | R-25 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-026 | R-26 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-027 | R-27 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-028 | R-28 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-229 | R-229 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-230 | R-230 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-029 | R-29 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-030 | R-30 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-031 | R-31 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-032 | R-32 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-033 | R-33 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-034 | R-34 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-035 | R-35 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-036 | R-36 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-037 | R-37 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-038 | R-38 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-039 | R-39 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-040 | R-40 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-041 | R-41 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-042 | R-42 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-043 | R-43 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-044 | R-44 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-045 | R-45 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-046 | R-46 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-047 | R-47 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-048 | R-48 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-049 | R-49 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-050 | R-50 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-051 | R-51 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-052 | R-52 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-053 | R-53 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-054 | R-54 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-055 | R-55 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-056 | R-56 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-057 | R-57 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-058 | R-58 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-059 | R-59 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-060 | R-60 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-061 | R-61 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-062 | R-62 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-063 | R-63 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-064 | R-64 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-065 | R-65 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-066 | R-66 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-067 | R-67 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-068 | R-68 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-069 | R-69 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-070 | R-70 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-071 | R-71 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-072 | R-72 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-073 | R-73 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-074 | R-74 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-075 | R-75 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-076 | R-76 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-077 | R-77 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-078 | R-78 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-079 | R-79 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-080 | R-80 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-081 | R-81 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-082 | R-82 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-083 | R-83 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-084 | R-84 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-085 | R-85 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-086 | R-86 | verificado | S3: [focal API](../../production-board-v2/apps/api/test-erp/captura-ca086-ortodoncia.test.js) 3/3 prueba CASO-048/064 sintéticos a 900/1,800, alta/edición, `TRABAJO_VACIO`, cero y 51 con tope 50 sin escritura parcial; [navegador](../../production-board-v2/tests/captura-ca248.e2e.mjs) 1/1 muestra el tope, no recorta, recarga cantidad 2 y guarda/lee cotización 2 × 900. API global 1550/1553 aprobadas, 3 Playwright omitidas en modo sin servidores; navegador focal ejecutado aparte. Build, lint y unitarias 496/496. [Cierre S3](../tareas/CAPTURA-ACTIVA.md). La condición de dientes según concepto no se ejercitó: el aparato de estos casos no los pide; no se infiere una regla clínica para otros conceptos. |
| CA-087 | R-87 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-088 | R-88 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-089 | R-89 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-250 | R-250 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-090 | R-90 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-091 | R-91 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-092 | R-92 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-093 | R-93 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-094 | R-94 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-095 | R-95 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-096 | R-96 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-097 | R-97 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-098 | R-98 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-099 | R-99 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-100 | R-100 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-101 | R-101 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-102 | R-102 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-103 | R-103 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-104 | R-104 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-105 | R-105 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-235 | R-235 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-106 | R-106 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-107 | R-107 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-108 | R-108 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-109 | R-109 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-110 | R-110 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-111 | R-111 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-112 | R-112 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-113 | R-113 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-114 | R-114 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-115 | R-115 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-116 | R-116 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-233 | R-233 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-117 | R-117 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-118 | R-118 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-119 | R-119 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-120 | R-120 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-121 | R-121 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-122 | R-122 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-237 | R-237 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-123 | R-123 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-124 | R-124 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-125 | R-125 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-126 | R-126 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-127 | R-127 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-236 | R-236 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-128 | R-128 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-129 | R-129 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-130 | R-130 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-131 | R-131 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-234 | R-234 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-132 | R-132 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-133 | R-133 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-134 | R-134 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-135 | R-135 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-136 | R-136 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-137 | R-137 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-138 | R-138 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-139 | R-139 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-140 | R-140 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-141 | R-141 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-142 | R-142 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-143 | R-143 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-144 | R-144 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-145 | R-145 | verificado (2026-10-13, a85) | [API de límites](../../production-board-v2/apps/api/test-erp/dentistas.test.js) comprueba 60 MiB exactos, +1 byte, DICOM 61 MiB, política STL 40 MiB/45 MiB y 409 sin límite con mensajes de extensión; ejecutada en la global API a84 1503/1503, cero fallas/omitidas/canceladas (`/private/tmp/captura-a84-api.log`). |
| CA-146 | R-146 | verificado (2026-10-13, a85) | [API de archivo limpio](../../production-board-v2/apps/api/test-erp/captura-adjuntos.test.js), [prueba pura de fotografía](../../production-board-v2/tests/captura-fotos.test.mjs) y [navegador de cuatro vistas](../../production-board-v2/tests/captura-fotos-vistas.e2e.mjs) comprueban orientación 6 derecha en miniatura, visor, impresión y descarga, sin redimensionar, EXIF ni ubicación; solo persiste una versión limpia con huella. Navegador aislado 1/1 (`/private/tmp/cap_fotos146_a2.log`); unitarias/API a84 493/493 y 1503/1503, cero fallas/omitidas/canceladas. |
| CA-147 | R-147 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-148 | R-148 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-149 | R-149 | verificado (2026-10-13, S1) | [API de enlaces](../../production-board-v2/apps/api/test-erp/captura-escaneo.test.js) 6/6: HTTPS literal, seis rechazos con código y mensaje exactos, sin persistencia, autor/fecha, retiro del primer enlace, eventos y tres revisiones intactas; [envío con solo enlace y lectura posterior](../../production-board-v2/apps/api/test-erp/captura-estados.test.js) 2/2; [validador puro](../../production-board-v2/tests/captura-escaneo.test.mjs) 5/5. Arnés aislado, bases eliminadas; grupo API principal repetido 1363/1363 y navegador 1/1. Primera corrida global principal 1362/1363 con fallo no identificado por salida truncada; los 25 grupos aislados pasaron. Véase [corte S1](../tareas/CAPTURA-ACTIVA.md). |
| CA-246 | R-246 | verificado (2026-10-13, S1) | [API de enlaces](../../production-board-v2/apps/api/test-erp/captura-escaneo.test.js) 6/6: reemplazo por omisión, adicional, histórico con autor/fecha, 409 `ENLACE_NO_VIGENTE`, tres `enlace_agregado` y revisiones intactas; [navegador real](../../production-board-v2/tests/erp-captura-nativa.e2e.mjs) 1/1: V-347 antes del segundo, opción adicional, ambos vigentes e historial con autor/fecha. [Panel](../../production-board-v2/apps/web/src/components/captura/CapturaArchivosPanel.jsx) muestra fecha de alta. Arnés aislado, bases eliminadas; API principal repetida 1363/1363; primera global tuvo 1 fallo no identificado. Véase [corte S1](../tareas/CAPTURA-ACTIVA.md). |
| CA-150 | R-150 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-151 | R-151 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-152 | R-152 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-153 | R-153 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-154 | R-154 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-155 | R-155 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-156 | R-156 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-157 | R-157 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-158 | R-158 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-159 | R-159 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-160 | R-160 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-161 | R-161 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-162 | R-162 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-163 | R-163 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-164 | R-164 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-165 | R-165 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-166 | R-166 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-167 | R-167 | verificado (2026-10-14, S4) | [API focal](../../production-board-v2/apps/api/test-erp/captura-conversion-cambios.test.js) 6/6: presupuesto de 1,100 convertido sin cambios conserva orden, folio y cotización; administración añade trabajo y acepta 2,200; personal añade trabajo sin recibir importe ni referencia, convierte con cotización corriente nula y el laboratorio guarda después 2,200. El actor sin permiso recibe 403. La prueba de referencia obsoleta rechaza sin edición parcial por el mismo comando, con fixture de cambio de cantidad/precio, no de trabajo añadido. [Navegador](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) 1/1: confirma sin cambios, ve 2,200 antes de aceptar el trabajo añadido, convierte sin mostrar importes al personal y guarda la nueva cotización desde la pantalla de laboratorio. Build y lint salida 0; unitarias 496/496; API global repetida 1553/1556 aprobadas en 46 grupos, tres Playwright omitidas en modo sin servidores, cero fallidas. La primera global se detuvo por timeout SQL 57014 en `lecturas.test.js` ajena a Captura; repetición focal 9/9 y global completa verde. [Cierre S4](../tareas/CAPTURA-ACTIVA.md). |
| CA-231 | R-231 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-168 | R-168 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-169 | R-169 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-170 | R-170 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-171 | R-171 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-172 | R-172 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-173 | R-173 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-174 | R-174 | verificado (2026-10-14, S5) | [API de solicitud y retiro](../../production-board-v2/apps/api/test-erp/captura-solicitudes-cambio.test.js) 3/3, [API de resolución](../../production-board-v2/apps/api/test-erp/captura-aceptacion-actualizacion.test.js) 3/3 y [adaptador de formulario](../../production-board-v2/tests/captura-cambios-formulario.test.mjs) 5/5: edición directa 409, motivo de 500 íntegro, revisión vigente intacta, bloqueo de incorporación, retiro por autora, aplicación única con nueva versión aceptada y referencia, rechazo con motivo, avisos sin cargo ni UP extra. [Navegador CA-174](../../production-board-v2/tests/captura-ca174.e2e.mjs) 1/1 en arnés aislado: clínica prepara propuesta, retira, laboratorio revisa/aplica/rechaza y clínica ve versión e historia. Build/lint salida 0; unitarias 497/497; API global 1553/1556 aprobadas en 46 bases eliminadas, 3 casos Playwright omitidos por modo sin servidores, 0 fallidas. Sin migración; DB isolation e instalación no ejecutadas. [Cierre S5](../tareas/CAPTURA-ACTIVA.md). |
| CA-175 | R-175 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-176 | R-176 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-177 | R-177 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-178 | R-178 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-179 | R-179 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-180 | R-180 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-181 | R-181 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-182 | R-182 | verificado (2026-10-13, a85) | [Prueba de precedencia](../../production-board-v2/tests/captura-estados.test.mjs) recorre cancelada, borrador, presupuesto, devuelta, en revisión, entregada, aceptada, terminada y en producción; [circuito API](../../production-board-v2/apps/api/test-erp/captura-estados-circuito.test.js) confirma fases productivas. Unitarias a84 493/493 y API a84 1503/1503, cero fallas/omitidas/canceladas. |
| CA-183 | R-183 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-184 | R-184 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-185 | R-185 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-186 | R-186 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-187 | R-187 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-188 | R-188 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-189 | R-189 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-190 | R-190 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-191 | R-191 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-192 | R-192 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-193 | R-193 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-194 | R-194 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-195 | R-195 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-196 | R-196 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-197 | R-197 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-198 | R-198 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-199 | R-199 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-200 | R-200 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-201 | R-201 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-202 | R-202 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-203 | R-203 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-204 | R-204 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-205 | R-205 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-206 | R-206 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-207 | R-207 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-208 | R-208 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-209 | R-209 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-210 | R-210 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-211 | R-211 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-212 | R-212 | verificado (2026-10-13, a85) | [Prueba API de reenvío](../../production-board-v2/apps/api/test-erp/captura-duplicados.test.js) conserva la respuesta de la misma orden al repetir la clave y no añade eventos; global a84 1503/1503, cero fallas/omitidas/canceladas (`/private/tmp/captura-a84-api.log`). |
| CA-212b | R-212b | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-213 | R-213 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-214 | R-214 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-215 | R-215 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-216 | R-216 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-238 | R-238 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-239 | R-239 | verificado (2026-10-14, S6) | [API y base focales](../../production-board-v2/apps/api/test-erp/captura-mensajes.test.js) **10/10**: orden aceptada, 2,000 emoji íntegros con autor/lado/papel/hora del servidor, 2,001 con 400 `TEXTO_DEMASIADO_LARGO` y cuenta exacta, espacios solos con 422 `CAMPO_OBLIGATORIO`, replay de una sola fila, nombre original conservado tras renombrar usuario y UPDATE/DELETE rechazados por disparador. [Navegador](../../production-board-v2/tests/captura-ca239.e2e.mjs) **1/1** tras `npm ci`: contador permanente, V-342 visible, 2,000 enviados, autor/papel/lado/hora visibles y sin editar/borrar. Build/lint salida 0; unitarias **497/497**; API global **1555/1558** aprobadas en 46 bases eliminadas, 3 Playwright omitidas por modo sin servidores y 0 fallidas. Sin migración; DB isolation e instalación no ejecutadas. [Cierre S6](../tareas/CAPTURA-ACTIVA.md). |
| CA-240 | R-240 | verificado | S10: prueba HTTP aislada de cuatro personas y navegador de dos sesiones de laboratorio; avisos con folio y autor sin texto, GET sin marcar, apertura por persona, evento sin texto y revocación. Véase evidencia abajo y [corte S10](../tareas/CAPTURA-ACTIVA.md). |
| CA-217 | R-217 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-218 | R-218 | verificado (2026-10-13, a85) | [Prueba API de validación agregada](../../production-board-v2/apps/api/test-erp/captura-validacion-agregada.test.js) reproduce los tres errores en una respuesta, aserta `field_errors`/`work_errors` con trabajo y diente, mensaje español sin prefijo técnico y cero escritura; global a84 1503/1503, cero fallas/omitidas/canceladas (`/private/tmp/captura-a84-api.log`). |
| CA-219 | R-219 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-220 | R-220 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-221 | R-221 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-222 | R-222 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-248 | R-248 | verificado (2026-10-13, a84) | Ámbito versionado [captura.cantidades](../../production-board-v2/apps/api/src/ajustes/captura.js) y [pantalla de ajuste](../../production-board-v2/apps/web/src/components/configuracion/capturaSecciones.js); [validación compartida](../../production-board-v2/shared/captura-odontograma.mjs), [persistencia con tope del laboratorio](../../production-board-v2/apps/api/src/dominio/captura-odontograma.js) y [editor](../../production-board-v2/apps/web/src/pages/CapturaOrdenPage.jsx). [API aislada](../../production-board-v2/apps/api/test-erp/captura-ca248-cantidades.test.js) 2/2: 50 guardado, 51 rechazado con texto exacto en alta y edición/alta directa, 120 sin tope, decimal inválido y cantidad histórica sin cambio. [Navegador aislado](../../production-board-v2/tests/captura-ca248.e2e.mjs) 1/1: 50/51 y 120; [prueba pura](../../production-board-v2/tests/captura-ca248.test.mjs) 3/3: cantidad derivada exenta. API global 1503/1503 (`/private/tmp/captura-a84-api.log`), unitarias 493/493 (`/private/tmp/captura-a84-unit.log`), cero fallas/omitidas/canceladas. |
| CA-223 | R-223 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-224 | R-224 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-225 | R-225 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-226 | R-226 | pendiente | Conciliar e implementar las capas indicadas por la SPEC; pruebas de fase. |
| CA-227 | R-227 | verificado (2026-10-15, S8) | [Inventario AST](../tareas/CAPTURA-S8-AYUDA-INVENTARIO.md): 44 fuentes de Captura, 186 campos, 56 errores, 46 estados, 155 mensajes y 53 pantallas, todos con id literal y ayuda local o heredada; cero brechas de instancia. La [puerta de build](../../production-board-v2/dev/erp/verificar-ayuda-captura.mjs) rechaza falta/duplicado de id, ancla o guía, tipo sin guía, regla o fila de permiso ajena, estado/permiso inválido y límites contradictorios con validadores de servidor; [mutaciones](../../production-board-v2/tests/captura-ca227-compilacion.test.mjs) 9/9. Guías y asistente comparten `captura-v1`; CA-015/S2-A prueban guardas L4/L5/L7/L8/L9/L10 y la [API de estados](../../production-board-v2/apps/api/test-erp/captura-estados-circuito.test.js) prueba `can_change=false` en Terminada. [Navegador final](../../production-board-v2/tests/captura-ca227-ayuda.e2e.mjs) `s8_ca227_ui_final` 1/1: laboratorio y portal, ayuda inicial, foco, error de 301/300, dos trabajos, borrador guardado, ids compuestos únicos y precio interno ausente del portal; base eliminada. Build/lint 0; unitarias 506/506. La primera API global falló en `lecturas` por timeout SQL ajeno a S8, también en el primer reintento; el segundo pasó 9/9. Grupo principal 1360/1360; últimas ejecuciones de 46 grupos: 1555 aprobadas, 3 omitidas previstas, 0 fallidas. La comprobación JSX es estática para las 44 fuentes y el navegador es focal; no se atribuye ejecución a todas las ramas condicionales. [Corte S8](../tareas/CAPTURA-ACTIVA.md). |
| CA-228 | R-228 | verificado (2026-10-15, S9) | [Contrato puro](../../production-board-v2/tests/captura-ca228-privacidad.test.mjs) 3/3: seis audiencias reciben los mismos extractos de `GUIAS_CAPTURA`/`captura-v1`; propiedades de orden, paciente, precio, nota, rol y corpus inyectado no se leen; preguntas sensibles no reflejan marcadores; versión ajena y ayuda indisponible no entregan guías. El [componente](../../production-board-v2/apps/web/src/components/captura/AyudaCaptura.jsx) solo pasa pregunta y disponibilidad al resolvedor local, sin sesión ni servicio externo. [Navegador aislado](../../production-board-v2/tests/captura-ca227-ayuda.e2e.mjs) `s9_ca228_ui_final` 1/1: laboratorio con paciente sintético guardado y personal de clínica con dato escrito consultan preguntas sensibles y generales; la respuesta no contiene marcador, precio ni nota y la consulta no hace petición de red después de estabilizar la carga de la pantalla. Base eliminada y cero errores de página. Build/lint 0, unitarias 509/509. La primera corrida de navegador falló 0/1 porque coincidió con una carga clínica ajena al asistente; corregida la espera, `ui2` y la final pasaron 1/1. [Corte S9](../tareas/CAPTURA-ACTIVA.md). |

## Límites externos confirmados

- Exocad DEC-CAP58/59/108: apertura DentalDB y puente posterior requieren instalación y muestra; botón/estructuras no deben presentarse como verificados.
- Retención/disociación de pacientes TRV05: pendiente criterio legal, sin plazos inventados.
- Otros módulos: SPEC §14.12 y guía §1 asignan dueños; se solicitó delimitar autorización de sus integraciones. No se editan mientras esa decisión esté pendiente.
- Performance: solo lectura en su worktree, cambios actuales de dev/erp/volumen y ERP-ESCALA-IMPLEMENTACION.md; cualquier ampliación a archivos comunes exige conciliarla antes de escribir.


## Evidencia de construcción incorporada · 2026-10-11

El inventario inicial de arriba es histórico. El estado activo único permanece en CAPTURA-ACTIVA.md. Nuevos modelos097–107 y APIs propias ya se han integrado; no confundir archivo, pieza probada o fila de regla con criterio integral cerrado.

| Bloque | Evidencia funcional fresca | Alcance que permanece pendiente |
|---|---|---|
| Actores/catálogo | actores-catalogo-a5,17/17 | Catálogo técnico completo y UX/configuración |
| API nativa/chat/escaneo/precios/registrocotización | api-completo-a10,30/30 | Integraciones con UI, publicación/conversión/aceptación/producción |
| Adjuntos/fotos | adjuntos-fotos-a11,12/12 | Paneles web, clasificación operativa en todas las audiencias y exocad externo |
| Privacidad y finanzas | privacidad-finanzas-green-a14,32/32 | Paridad clínica70/44, descuentoscomerciales completos, ganchos/casos/integración producción |
| Odontograma/ciclo/calendario | modelos-green-a7,8/8+4/4+6/6 focales; conjunto46/56 | Nuevas regresiones e integración de fases; a7 no fue verde global |
| Editor |6/6unitarias; navegador a15 en comprobación | No declarar flujo browser aprobado antes de leer su salida |

Las corridas usan sólo arnés/base/puertos propios y se eliminaron sus bases; logs originales de fallos se conservan. No se corrió una suite global nueva ni se hizo commit/merge/despliegue.


## Evidencia incremental al 2026-10-12

Esta sección registra porciones comprobadas; **no** convierte en cerrados los 244 criterios de la tabla histórica. Las bases de los casos citados se eliminaron por el arnés aislado; el estado de implementación y los siguientes pasos están únicamente en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

| Criterio | Porción comprobada | Pendiente integral |
|---|---|---|
| CA-002 | Prueba negativa `captura-borrador-produccion.test.js` reproduce 2 borradores privados mostrados por Producción (`cap_borradorprod_a202`, 0/1). | Corregir lectura en consumidor reservado por P6, volver a probar y extender interfaces vecinas. |
| CA-116 | Aviso económico acotado a usuario autorizado, revocación y replay: `cap_oraculos_a213` 15/15 junto con lecturas. | Conciliar todas las rutas y destinatarios del criterio. |
| CA-136 y CA-211 | Política ausente en base fresca: `cap_absencia_a212` 7/7. | Mantener independencia de fixtures de la suite API completa. |
| CA-212b | Duplicación desde portal con OIDC real: `cap_dupportal_a197` 1/1. | Aclarar la interacción de «guardar sin cambios» con el borrador nativo antes de certificar todo el criterio. |
| CA-220 y V-034 | Pegado de 501 caracteres sin truncar y bloqueo visible: `motivos-longitud-a209.log` 2/2. | Alinear astrales con puntos de código de R-220 en pantalla, API y CHECK; completar matriz de campos. |
| CA-226 | Acuse explícito y reintento de portal: `cap_acuse_a184` 1/1. | Verificar totalidad de estados y destinatarios del criterio. |
| CA-227 | Ayuda rechaza texto contradictorio: prueba pura 8/8. | Revisar corpus y estados de interfaz completos. |
| CA-240 | S10: `s10_ca240_contract` 1/1 API (dos personas por lado, avisos de ambos sentidos sin texto, GET sin marca, POST individual, evento sin texto, revocación); `s10_ca240_ui5` 1/1 navegador aislado (dos sesiones OIDC de laboratorio, apertura individual, aviso con folio y autor sin texto). Build/lint 0; unitarias 509/509. Bases eliminadas. | La apertura de clínica se acredita por HTTP con dos usuarios; el navegador focal recorre las dos personas del laboratorio. Sin cambio de producto, API ni esquema. |

La suite API completa `api-completa-a195.log` dio 1345/1386 aprobadas, 41 fallidas, 0 omitidas/canceladas; no es gate verde. Su repetición `api-completa-a214.log` terminó 1373/1386 aprobadas, 13 fallidas, 0 omitidas/canceladas; tampoco es gate verde. Los 13 casos se clasifican en `CAPTURA-ACTIVA.md`. Las pruebas focales no sustituyen esa regresión ni las fuentes clínicas CA-000 todavía ausentes.

## Actualización de evidencia 2026-10-12

La tabla de 244 filas sigue siendo un inventario histórico; las porciones anteriores describen cortes de prueba y no son el estado vigente. El corte operativo y sus registros están en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). La API completa final pasó 1423/1423 en `cap_api_final_a66.log`. CA-002 ya filtra borradores privados en Producción y otros consumidores; CA-212b pasó navegador portal con copia idéntica 1/1 en `cap_browser_edges_a54.log`; CA-220 cuenta emoji por puntos de código 2/2 en `cap_motivos_a55.log`. Estas evidencias sustituyen las reproducciones rojas de la tabla anterior para esas porciones, sin cerrar automáticamente cada criterio completo.

| Criterio | Evidencia integrada | Límite para cierre integral |
|---|---|---|
| CA-000 y CA-180 | 63 casos clínicos completos hasta su estado final por comandos reales y lectura lab/portal (`cap_api_final_a66.log`, CA-180 71/71 en base propia); material de reposición por diente; siete rechazos por faltantes; calculador independiente 70/44/10; sondas/K nominales parciales, siete pruebas financieras K 7/7 y K-06 API 11/11. | Siete fuentes clínicas aprobadas y sus estados finales, comparación integral del ERP con todos los campos de 44 sondas y diez K. |
| CA-145/146 | Límite de archivo y falta de configuración 15/15; CA-145 exacto DICOM 61 MiB y STL con política 40/45 MiB 15/15 (`cap_ca145_exact_a2.log`); foto corregida en miniatura, visor, impresión y descarga 1/1. | Conciliar el resto de subcasos de §14.13 y conservar prueba real de exocad fuera de este entorno. |
| CA-172/175 | ORD-02 API 7/7; navegador Captura→estación con odontograma 1/1; revisión UP y contenido efectivo por paso. | Cambio de material en curso condicionado a contrato de Inventarios. |
| CA-178/195 | Demanda esquema 2 y cancelación completa de orden en producción. | Esquema nuevo DEC-CAP-88 y cancelación de trabajo individual con UP. |

## S2-A · evidencia incremental de CA-015/016 (2026-10-13)

En el corte inicial de S2-A, CA-015 y CA-016 seguían **pendientes**: [el inventario de 64 filas](../tareas/CAPTURA-S2A-PERMISOS.md) conservaba las brechas exactas de §3.3–3.5. Durante la tarea 2, VP07/P11 y VP12 alcanzaron aceptación por API/DTO y UI/ayuda en ese inventario, sin convertir aún en verificadas las dos filas integrales CA. El cierre vigente consta al final de esta sección.

- [Cuenta contextual VP07/P11](../../production-board-v2/apps/api/test-erp/captura-s2a-cuenta.test.js): focal aislada 2/2. Administrador habilitado e independiente reciben su cuenta; personal, dentista, política apagada, contexto ajeno y permiso revocado reciben 403 sin DTO. Saldo, vencido y cargos se concilian con la cuenta interna; un pago, nota de crédito, cancelación con saldo en revisión y decisión de cobro recorren comandos reales. [Navegador](../../production-board-v2/tests/captura-s2a-cuenta.e2e.mjs) 1/1 comprueba panel, cargos y ayuda solo para los actores autorizados.
- [Solicitantes VP12](../../production-board-v2/apps/api/test-erp/captura-s2a-solicitantes.test.js): focal aislada **2/2** con los cuatro actores, restricciones de personal por dentista/sucursal, directorio general 403 y revocación individual sin lista; seis roles del laboratorio leen directorios y Técnico/Calidad y Logística revocada reciben 403 sin lista. [Navegador](../../production-board-v2/tests/captura-s2a-solicitantes.e2e.mjs) 1/1 coteja opciones y texto de ayuda en los cuatro contextos. VL09 sigue parcial por referencias y pantalla de Captura de cada rol.
- [DTO y alcance](../../production-board-v2/apps/api/test-erp/captura-permisos-dto-contextos.test.js): focal aislada **2/2**. Laboratorio y los cuatro actores del portal reciben instrucciones, dientes y elementos propios; los cuatro portales reciben 404 sin datos fuera de cliente y los cinco contextos reciben 403 sin datos tras revocar `orders.read`. Técnico asignado pierde el DTO al revocar `ordenes.leer`. Evidencia parcial de VL01/02 y VP01–04/15.
- [Notas internas VL06](../../production-board-v2/apps/api/test-erp/captura-s2a-notas.test.js): focal HTTP 1/1 con ocho lectores del laboratorio, cinco escritores, tres rechazos sin escritura y 403 del portal sin texto. [Navegador](../../production-board-v2/tests/captura-s2-permisos.e2e.mjs) 1/1: Recepción crea una nota en Captura, Coordinación y Administración la leen, el portal no recibe panel ni texto, y la ayuda expresa el límite. L15 conserva una brecha de facultades alternativas en el inventario.
- VP08 se completó después de esa primera focal: la misma prueba HTTP, repetida **1/1** en `s2a_notas_four`, niega lectura y escritura sin texto a los cuatro tipos de portal en su orden alcanzable; [navegador de archivos/notas](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) **1/1** muestra una nota real al laboratorio y ninguna nota ni panel a los cuatro portales. L15 mantiene su brecha de facultades alternativas.
- VP13 se completó en la misma [focal de navegador e historia HTTP](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs), repetida **1/1** en `s2a_historia_ui3`: cuatro portales ven el evento compartido; solo administrador e independiente ven además el comercial; no se entrega evento/texto de nota interna ni salidas del laboratorio. Otro cliente responde 404 sin lista; revocar lectura responde 403 sin DTO. El panel Historia muestra los eventos permitidos. La distinción de auditoría de VL10 se verificó después con ocho roles.
- VP14 y parte de P15 se comprobaron en la misma focal, repetida **1/1** en `s2a_chat_ui`: cuatro portales leen un mensaje del laboratorio, escriben su respuesta, ven el hilo al abrir el panel y no reciben nota interna ni campos de costos. Otro cliente y revocación responden 403 sin hilo. P15 queda parcial por el estado cerrado de solo lectura por actor.
- [Archivos VL07/08 y VP09–11](../../production-board-v2/apps/api/test-erp/captura-s2a-archivos-visibilidad.test.js): focal aislada 1/1, posterior a la API integrada 1509/1509. Cuatro actores del portal leen los compartidos propios; solo administrador e independiente leen los comerciales; ninguno recibe internos. Administración del laboratorio lee las tres clases; Técnico solo con `produccion.leer` y Calidad solo con `calidad.leer` leen compartidos/internos; revocar la última vía da 403. Finanzas pierde comerciales tras revocar economía. Se verificaron contenido y lista, rechazo fuera de cliente y revocación sin DTO. [Navegador](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) 1/1 coteja las clases en los cuatro portales y laboratorio con ayuda. VL07/08 y VP09–11 quedan completas por ambas columnas del inventario.
- VL10/VL11: [focal nativa de API y navegador](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) **1/1** en `s2a_lab_ui_help`: los ocho roles de laboratorio abren Historia y chat en pantalla; Historia muestra archivo y nota internos, el hilo muestra el mensaje compartido, y la ayuda de ambos coincide. API permite lectura/escritura del chat nativo a los ocho, niega borrador privado ajeno y retira Historia/chat al revocar `ordenes.leer`; auditoría general queda 403 para Logística y 200 para Administración. [Focal API heredada](../../production-board-v2/apps/api/test-erp/captura-s2a-archivos-visibilidad.test.js) **1/1** en `s2a_lab_chat` confirma rechazo de escritura sin persistencia tras revocación. Ambas filas V/V; L20 conserva pruebas de acción y estado cerrado.
- VP02–04 mantienen evidencia parcial de UI: la focal nativa 1/1 muestra referencia del paciente e instrucción común a los cuatro actores y niega datos de otro cliente; faltan los demás campos, estructura clínica y autor/versiones tras edición. VL12/VP15: la misma focal 1/1 en `s2a_cost_fields` exige ausencia de claves de costo/remuneración en detalle, Historia y chat de ocho roles y cuatro portales; faltan rutas económicas y pantalla.
- [Focal monetaria](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) **4/4** en `s2a_money_lab`, base eliminada: administrador e independiente ven cotización guardada y previa por renglón; personal/dentista reciben 403 sin importes, presupuesto obedece política y revocación conserva detalle clínico sin dinero. Finanzas/Dirección leen total; Recepción/Técnico no, y Finanzas revocada pierde el DTO económico. VL03, VP05 y VP06 siguen parciales por desglose y pantalla. La semilla deshabilita el portal independiente; el fixture lo habilitó solo en la base sintética mediante versión de configuración.
- VP01: [focal nativa y navegador](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) **1/1** en `s2a_scope_ui2`: los cuatro tipos de portal abren su orden, reciben 404 sin datos de otra cuenta y 403 tras revocación; personal fuera de sucursal recibe 404 sin DTO y recupera 200 en la propia. La ayuda explica alcance, sucursal y presupuestos. La [focal monetaria](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) **4/4** verifica presupuesto `todos`/`designada`. VP01 V/V.
- VL04: [focal L6](../../production-board-v2/apps/api/test-erp/captura-ca015-l6.test.js) **3/3** en `s2a_quote_fix` reprodujo que economía sola recibía 200 con total en la cotización previa; la ruta ahora exige además `ordenes.revisar` al laboratorio. Administración recibe 200 con importe, Coordinación ve conceptos/faltantes sin dinero en Revisión, Recepción y economía sola reciben 403 sin cotización previa. [Regresión portal/comercial](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) **11/11** en `s2a_quote_portal`. API de VL04 completa; UI/ayuda pendiente. Estas focales son posteriores a la integrada de 30 grupos.
- VL04 completó después la pantalla: [navegador](../../production-board-v2/tests/captura-s2-permisos.e2e.mjs) **1/1** en `s2a_quote_ui4` con precio sintético de $100.00; Administración ve vista previa, Coordinación/Recepción no reciben importes y Finanzas ve la cotización guardada sin invocar vista previa. El DTO `commercialAccess.canPreview` refleja revisión más economía para el laboratorio. Ayuda cotejada. VL04 V/V.
- Regresión posterior al cambio de cotización: `npm run test:api` salida 0 en **30 grupos**, principal **1364/1364**, cero fallidas/omitidas/canceladas, bases eliminadas (`/private/tmp/s2a_api_post_quote.log`). Build y lint salida 0. La [focal de Historia](../../production-board-v2/apps/api/test-erp/captura-aceptacion-actualizacion.test.js) `s2a_instruction_history` pasó **3/3**: tras aplicar un cambio real de instrucciones, personal ve diferencias, autor y fecha. VP04 sigue parcial para los demás actores y pantalla.
- VP04 se amplió en `s2a_instruction_roles` **3/3**: administrador, personal y dentista de clínica leen el cambio real de instrucciones con autor y fecha. VL01/02: [focal de DTO](../../production-board-v2/apps/api/test-erp/captura-permisos-dto-contextos.test.js) `s2a_clinical_roles3` **3/3** coteja ocho roles del laboratorio contra el dentista en cabecera clínica, diente ausente, línea dental y elementos enviados; ambas filas siguen parciales por campos/pantalla restantes.
- VL05: [navegador Finanzas](../../production-board-v2/tests/erp-finanzas.e2e.mjs) `s2a_finance_account` **1/1** presenta cargo, pago, nota, reverso y saldo conciliado. La suite completa pasó **8/9**; falló el caso independiente de economía del flujo al esperar `fin-flujo-tabla`, sin afectar el recorrido de cuenta. VL05 UI parcial por roles/ayuda.
- VP06: [navegador portal](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) `s2a_quote_portal_ui3` **1/1** coteja costo previo del administrador, recotización y conversión; personal carece de tabla/precio. Independiente y dentista en pantalla pendientes.
- VL09: [API de directorio](../../production-board-v2/apps/api/test-erp/captura-s2a-solicitantes.test.js) **2/2** y [navegador de seis roles](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_lab_directory_ui2` **1/1**: el módulo carga para seis roles con permiso y no aparece a Técnico/Calidad. VL09 V/V.
- VL12/VP15: [focal económica](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) `s2a_cost_quote` **4/4** sin claves `internal_cost`/`remuneration` en cotización previa o guardada, y [navegador](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_cost_ui` **1/1** sin esos rótulos para ocho roles del laboratorio y cuatro actores del portal. Sumadas a las negativas previas de detalle, Historia y chat, VL12/VP15 V/V.
- VL01/02 y VP02/03: [navegador de campos](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_clinical_all_lab` **1/1** coteja paciente, dentista, fecha y textos del trabajo para los cuatro portales, y paciente/descripcion/instrucciones para ocho roles del laboratorio. La focal API de ocho roles `s2a_clinical_roles3` pasó **3/3**. Las cuatro filas siguen parciales por los campos aún no ejercitados.
- VP06: [navegador de cotización](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) `s2a_quote_ind_help` **1/1** verifica administrador e independiente con importe previo, personal sin tabla y dentista de clínica sin panel incluso con economía mal concedida; ayuda de alcance cotejada. Con la [focal API P10](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) **4/4** de positivo, 403, revocación y ausencia de DTO, VP06 V/V.
- VP05: el mismo [navegador portal](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) `s2a_saved_portal_ui` **1/1** verifica cotización guardada de $1150.00 para administrador e independiente y ausencia de panel para personal/dentista. Sigue parcial por descuento, recargo y congelación en pantalla.
- VL03: [navegador de roles económicos](../../production-board-v2/tests/captura-s2-permisos.e2e.mjs) `s2a_money_roles_ui` **1/1** verifica origen de lista, descuento real de $10.00 y recargo urgente positivo en Administración, Finanzas y Dirección; estas últimas consultan sin vista previa. Falta pantalla tras congelar por incorporación real. La base rechazó con `REVISION_PENDIENTE` una manipulación directa de `frozen_at` en el fixture; se retiró.
- VL05: [navegador de cuenta y roles](../../production-board-v2/tests/erp-finanzas.e2e.mjs) `s2a_finance_account` y `s2a_account_roles_ui`, ambos **1/1**, coteja movimientos/saldo y la pestaña Estados de cuenta para Administración, Finanzas y Dirección; Recepción/Técnico no la reciben. Con la [focal API](../../production-board-v2/apps/api/test-erp/captura-s2a-cuenta.test.js) **3/3** de 403 y revocación, VL05 V/V.
- VL03: [navegador de incorporación y congelación](../../production-board-v2/tests/captura-s2a-congelado.e2e.mjs) `s2a_frozen_real_ui3` **1/1** ejecuta el circuito real de incorporación en la misma base aislada y comprueba el total congelado, sin recotización/vista previa en Captura. Con el desglose monetario de tres roles y el 403/revocación de la focal API, VL03 V/V.
- VL02/VP03: [focal de DTO y guías](../../production-board-v2/apps/api/test-erp/captura-permisos-dto-contextos.test.js) `s2a_clinical_matrix` **3/3** y `s2a_colors_readonly_fix` **5/5** (incluye CA-027) coteja color A2, implante, diente ausente, líneas, instrucciones y elementos en ocho roles del laboratorio y cuatro portales, con rechazo por revocación/cliente ajeno. Se corrigió `/captura/colores` para exigir el permiso real de lectura o creación del laboratorio y se añadió el esquema clínico guardado como respaldo de presentación. [Navegador](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_clinical_color_lab_ui` **1/1** muestra esos datos a los doce actores. VL02/VP03 V/V.
- VL01/VP02: [navegador y HTTP operativos](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_ops_visibility5` **1/1** coteja cabecera, dentista, sucursal, estado, versiones, concepto/renglón, urgencia, prueba planificada y elementos en doce actores. Se corrigió la presentación del dentista/sucursal guardados para lector sin referencias de alta. Con la focal previa de revocación/alcance, ambas filas V/V.
- VP04: [edición real e Historia](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_instruction_ui5` **1/1** añade versión de instrucciones en orden clínica e independiente; los cuatro portales reciben antes/después, autor y fecha por HTTP y pantalla. VP04 V/V.
- VP05: [administrador y recargo/descuento](../../production-board-v2/tests/captura-s2-permisos.e2e.mjs) `s2a_portal_breakdown2` **1/1**; [independiente y descuento](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) `s2a_ind_breakdown1` **1/1**; [congelación por incorporación real](../../production-board-v2/tests/captura-s2a-congelado.e2e.mjs) `s2a_portal_frozen2` **1/1** para administrador. La focal API monetaria 4/4 cubre 403, revocación y presupuesto contextual. VP05 V/V. **Visibilidad S2-A: 27/27 V/V.** CA-015/016 continúan pendientes por las acciones L/P.

Build y lint pasaron; unitarias 493/493. La API integrada anterior a la nueva focal de archivos pasó **1509/1509** en **29 grupos** (principal **1364/1364**), cero fallidas/omitidas/canceladas (`/private/tmp/captura-s2a-api-next2.log`). La nueva corrida integrada, con archivos y ampliaciones de directorio/DTO/cotización, terminó con salida **0** en **30 grupos** de bases aisladas; el principal pasó **1364/1364**, cero fallidas/omitidas/canceladas. `s2a_branch_scope` se ejecutó después y pasó **1/1**. No hubo cambios de esquema ni migración; ninguna base de las focales permaneció.

- L11: [focal API y navegador de archivo personal](../../production-board-v2/tests/captura-s2a-archivos.e2e.mjs) `s2a_l11_archive5` **1/1**, base aislada eliminada. Ocho roles de laboratorio archivan/restauran; otro usuario no hereda el archivo, mientras el mismo usuario lo comparte entre contextos. La revocación de `ordenes.leer` da 403 y no inserta evento. La [guía contextual](../../production-board-v2/shared/captura-ayuda.mjs) explica el alcance de la acción. L11 V/V; CA-015/016 permanecen pendientes.
- L1/L3/L4/L5/L6/L10: la [focal de alta rápida](../../production-board-v2/apps/api/test-erp/captura-s2a-l3.test.js) `s2a_l3_roles` **1/1** y su [navegador](../../production-board-v2/tests/captura-alta-rapida-alcance.e2e.mjs) `s2a_l3_ui` **1/1** prueban alta sin usuario por Administración/Recepción, 403 sin escritura para Técnico y permiso revocado, acción contextual y ayuda. La [focal de revisión](../../production-board-v2/apps/api/test-erp/captura-revision-dos-trabajos.test.js) `s2a_coord_review` **7/7** prueba aceptación/devolución por Coordinación/Administración y 403 de Recepción/portal sin revisión. L1/L6/L10 conservan evidencia de lectura, economía, estados y 403 descrita en el [inventario](../tareas/CAPTURA-S2A-PERMISOS.md). Las seis filas V/V; CA-015/016 siguen pendientes.
- L17: [focal de catálogo](../../production-board-v2/tests/captura-s2a-l17-l22-catalogo.e2e.mjs) **1/1** de navegador y API **20/20** separan gestión de conceptos y configuración de precios; Administración opera, Recepción sin permiso no escribe. L17 V/V.
- L18: [focal de políticas](../../production-board-v2/apps/api/test-erp/captura-s2a-l17-l22-politicas.test.js) **1/1** y [navegador](../../production-board-v2/tests/captura-s2a-l17-l22-politicas.e2e.mjs) **1/1** prueban motivo, versión y 403 sin escritura para `dentistas.gestionar`; la ruta y [migración 170](../../production-board-v2/apps/api/migrations/170_captura_politicas_permiso.sql) exigen `configuracion.gestionar`. L18 V/V.
- L19: [comando de usuarios de portal](../../production-board-v2/tests/captura-usuarios-portal.e2e.mjs) **1/1** con OIDC y focal API **3/3** prueban rol, contexto, restricciones del personal y rechazo sin concesiones internas. L19 V/V.
- L22: [focal de exportación CSV](../../production-board-v2/apps/api/test-erp/captura-s2a-l17-l22-export.test.js) **1/1** con revocación, prueba de impresión **4/4** y navegador PDF **1/1** comprueban que Paciente desaparece sin `ordenes.exportar_pacientes`; ayuda cotejada. L22 V/V.
- L12–L16: [repetición API](../../production-board-v2/apps/api/test-erp/captura-repeticion.test.js) **4/4** crea nueva orden ligada y rechaza sin permiso; [pruebas](../../production-board-v2/apps/api/test-erp/captura-s2a-l12-l16-pruebas.test.js), [archivos](../../production-board-v2/apps/api/test-erp/captura-s2a-l12-l16-archivos.test.js), [notas](../../production-board-v2/apps/api/test-erp/captura-s2a-l12-l16-notas.test.js) y [exocad](../../production-board-v2/apps/api/test-erp/captura-s2a-l12-l16-exocad.test.js), cada focal **1/1**, cotejan actor positivo, permiso alternativo/revocación y ausencia de escritura; exocad funcional existente **7/7** produce archivo 201, hash y bitácora. [Navegador por roles](../../production-board-v2/tests/captura-s2a-l12-l16.e2e.mjs) `s2a_l12l16_ui5` **1/1** y focal de archivos/notas **1/1** cotejan controles y cinco guías; ayuda unitaria **20/20**. L12–L16 V/V. Los clics de repetición/exportación en navegador no se ejecutaron; su resultado funcional se comprobó en API. Bases eliminadas.
- L2/L7/L8: focal API de captura/contextos **19/19** y [ajustes administrativos](../../production-board-v2/apps/api/test-erp/captura-s2a-l2-l7-l10.test.js) **3/3** prueban contexto de Recepción, presupuesto con economía, dos permisos alternativos para compromiso/prioridad/sede/fechas, motivo, CAS y 403 sin escritura. [Migración 169](../../production-board-v2/apps/api/migrations/169_captura_ajustes_administrativos.sql) encierra la escritura de compromiso. `s2a_a_focal5` **4/4** y regresión productiva **7/7** prueban cambio de fecha con UP, motivo e impacto; [navegador](../../production-board-v2/tests/captura-s2a-l2-l7-l10.e2e.mjs) `s2a_a_browser4` **1/1** coteja panel, rol y ayuda en orden congelada. L2/L7/L8 V/V; verificación independiente de instalación de migraciones en curso.
- Migraciones 169/170: arnés aislado `s2a_m169170_seed3` probó base nueva, **165 migraciones**, semillas sintéticas y auditoría **36/36**, cero errores, dos avisos propios de los ejemplos; `s2a_m169170_install` probó migraciones e instalación sin ejemplos, **36/36** de auditoría con cero errores/avisos, 0 clientes/catálogo/versiones de ajustes de ejemplo. Ambas bases eliminadas; salidas 0.
- L9: `s2a_a_l9_states` **5/5**, cancelación/descancelación integrada **3/3** y pura **4/4** cotejan que Coordinación cancela con motivo/aviso, Recepción no escribe, Administración descancela y terminada/entregada rechazan sin nueva cancelación. Navegador de estados y guía S2 ya cotejados. L9 V/V.
- L2 adicional: [navegador nativo](../../production-board-v2/tests/captura-s2a-l2-l7-l10.e2e.mjs) `s2a_a_l2_native` **1/1** confirmó por OIDC el borrador privado, recarga, edición de la misma orden y envío único. Base aislada eliminada.
- L20: [navegador de chat](../../production-board-v2/tests/captura-s2a-l17-l22-chat.e2e.mjs) `s2a_l20_ui6` **1/1** muestra hilo real en orden nativa cancelada, aviso de solo lectura y ausencia de envío. Con la focal API de ocho roles de VL11 y el rechazo 409 sin escritura en estado cerrado, L20 V/V.
- L21: [focal API](../../production-board-v2/apps/api/test-erp/captura-s2a-l17-l22-archivos.test.js) `s2a_l21_api` **2/2** permite reclasificar a Recepción/Coordinación con motivo de 1–500 y registro inmutable; Técnico 403 sin registro, cerrada 409. [Navegador](../../production-board-v2/tests/captura-s2a-l17-l22-archivos.e2e.mjs) `s2a_l21_ui2` **1/1** guarda motivo, coteja ayuda y retira la acción en cerrada. L21 V/V. **Acciones de laboratorio: 22/22 V/V**; tarea 3 cerrada. CA-015/016 siguen pendientes por acciones de portal y regresión final.
- P12/P13/P15: [focal API y Playwright](../../production-board-v2/apps/api/test-erp/captura-s2a-p12-p15.test.js) `s2a_c_p12_p15` **2/2** y `s2a_c_p12_p15_ui` **4/4** prueban cuatro actores: 403 sin DTO/evento para aceptación, dinero o exocad incluso con concesiones internas erróneas; tras cancelación real el chat conserva historial, rechaza nueva escritura con 409 sin evento y oculta el formulario en pantalla. P12/P13 son prohibiciones absolutas cotejadas; P15 V/V.
- P14: la misma [focal API y navegador](../../production-board-v2/apps/api/test-erp/captura-s2a-p12-p15.test.js) `s2a_c_p12_p15_ui` **4/4** permite al administrador aprobar solo con política activa; personal 403, dentista e independiente 404 sin DTO, política ausente 409 sin aprobación y rechazo sin motivo 422. Ningún caso produce aceptación del laboratorio, precio congelado, cargo, UP ni evento productivo. Navegador muestra Aprobar/Rechazar solo al administrador, espera al personal y ninguna acción a dentistas; P14 V/V.
- P10: [focal API monetaria](../../production-board-v2/apps/api/test-erp/captura-ca015-p10.test.js) `s2a_c_p10_baseline` **4/4** coteja precio por renglón y cotización para administrador/independiente, 403 sin DTO para personal/dentista, revocación y presupuesto según política. [Navegador real](../../production-board-v2/tests/captura-portal-cotizacion.e2e.mjs) `s2a_c_p10_browser` **1/1** y [matriz de interfaz/ayuda](../../production-board-v2/tests/captura-s2a-p10-matriz.test.mjs) **2/2** verifican visibilidad, política todos/designada, contexto inactivo y excepción de presupuesto sin permiso económico. P10 V/V.
- P1–P5: [focal API](../../production-board-v2/apps/api/test-erp/captura-s2a-p1-p5.test.js) `s2a_a_p1p5_17` **5/5** prueba cuatro contextos: lectura propia/403 o 404 ajeno, revocación, borrador con urgencia y fecha por trabajo sin porcentaje portal, corrección/reenvío solo tras devolución, y solicitud de cambio/cancelación tras aceptación nativa real; rechazos sin DTO ni escritura. Política de «quién pide» CA-026 **2/2**. [Navegador](../../production-board-v2/tests/captura-s2a-p1-p5.e2e.mjs) `s2a_a_p1p5_browser4` **1/1** coteja los cuatro tipos, solicitud real, devolución, controles/ayuda y revocación; conversión/cotización P2 `s2a_a_p2_browser` **1/1** previa. P1–P5 V/V. Bases aisladas eliminadas.
- P9 parcial: [migración 171](../../production-board-v2/apps/api/migrations/171_captura_archivos_solicitud_cambio.sql) y focal `s2a_p9_request3` **3/3** prueban vínculo inmutable de archivo a solicitud abierta, 409 de subida directa tras aceptar, 403 de actor ajeno o solicitud retirada y 413 por límite configurado, todos sin vínculo. Dos verificaciones independientes de base nueva→**166 migraciones**→semillas→auditoría y migraciones→instalación sin ejemplos pasaron **36/36** sin errores, bases eliminadas. P9 sigue pendiente de estado cerrado y navegador.
- P7/P8: [focal API y Playwright](../../production-board-v2/apps/api/test-erp/captura-s2a-p7-p8.test.js) `s2a_c_p7_p8_ui` **5/5** prueba cuatro archivos personales antes de aceptar, aislamiento por usuario/laboratorio, 409 sin evento tras aceptar y pantalla/ayuda por cuatro contextos. Dentista de clínica e independiente responden prueba enviada y piden ajuste con motivo; administrador/personal 403 sin evento y motivo ausente 422 sin escritura; navegador ofrece acciones solo a ambos dentistas. P7/P8 V/V, base aislada eliminada.
- P6/P9: [focal API de retiro](../../production-board-v2/apps/api/test-erp/captura-s2a-p6-p10-retiro.test.js) **2/2** prueba cuatro actores antes de aceptar, motivo y 403 ajeno/revocado sin escritura. [Focal API de archivos](../../production-board-v2/apps/api/test-erp/captura-s2a-p6-p10-solicitud-archivos.test.js) `s2a_p9_closed5` **4/4** verifica PDF ligado a solicitud abierta, 409 directo tras aceptar, 403 ajeno/retirado, 413 de límite configurado y 409 en orden entregada sin contenido/vínculo. [Navegador](../../production-board-v2/tests/captura-s2a-p6-p9.e2e.mjs) `s2a_p6_p9_browser7` **1/1** retira orden nativa enviada y carga PDF en solicitud de cambio de orden nativa aceptada, con guía visible. P6/P9 V/V; `s2a_p6_delivery1` **3/3** añade entregada sintética 409 sin `order_id` ni cambio de estado/historia; bases eliminadas. La orden entregada de la focal P9 se fijó sintéticamente para cotejar la guarda, sin recorrer circuito de entrega.

### Cierre integral S2-A · CA-015/016

[Inventario §3.3–3.5](../tareas/CAPTURA-S2A-PERMISOS.md): **64/64 filas** aceptadas por API/DTO y UI/ayuda: visibilidad **27/27**, acciones de laboratorio **22/22** y acciones de portal **15/15**. P12/P13 son prohibiciones absolutas y se acreditan por rechazo de los cuatro actores de portal, ausencia de DTO/evento y ausencia de control. La aceptación cubre alcance, revocación, economía contextual, estado cerrado y ausencia de escritura en los rechazos indicados en cada fila. **CA-015 y CA-016: verificado.** [Plan y condiciones de cierre](PLAN-CIERRE-CAPTURA-ORDEN.md).

Regresión final: `npm ci --ignore-scripts --no-audit --no-fund` salida 0; build y lint repetidos tras instalar, salida 0; unitarias repetidas **495/495**; [runner API](../../production-board-v2/dev/erp/test-api.mjs) en arnés aislado **1547/1550** aprobadas en **44 grupos**, cero fallidas/canceladas, tres subpruebas Playwright omitidas por `--sin-servidores` y ejecutadas en el arnés de navegador; grupo principal **1364/1364**. Navegadores focales repetidos **13/13** en seis bases eliminadas. Aislamiento de base **30/30**, sin fallas/omisiones y contenedores retirados. Tras añadir los disparadores de Salud a la [migración 171](../../production-board-v2/apps/api/migrations/171_captura_archivos_solicitud_cambio.sql), la [focal de cobertura](../../production-board-v2/apps/api/test-erp/salud-captura-cobertura.test.js) pasó **1/1** y el grupo principal volvió a pasarla; base nueva con semillas y auditoría salida 0; instalación sin ejemplos y auditoría **36/36**, cero errores/avisos. Logs: `/private/tmp/captura-s2a-t5-api-final.log`, `/private/tmp/captura-s2a-t5-install-audit.log` y `/private/tmp/captura-s2a-t5-dbiso-final.log`.

La primera API global de tarea 5 tuvo **47 fallidas de 1399**, tres omitidas. Reveló el disparador faltante y pruebas S2-A que revocaban permisos de usuarios sembrados en una base compartida. Se corrigieron la migración y la partición de archivos en el runner, sin rebajar aserciones; la repetición completa pasó. Bloqueos de S2-A: ninguno. S3 no iniciado.

Comprobación posterior para el checkpoint: una actualización sintética en el arnés desde el esquema 100 al 171 pasó con el migrador real y 24 aserciones de `dev/erp/verificar-upgrade-101-105.mjs` sobre retiro auditado de precio cero y cotización legada de 125.00. La primera corrida encontró PostgreSQL 55006 en 143; se corrigió el `ENABLE ALWAYS TRIGGER` redundante y la repetición terminó con salida 0 y base eliminada. Esta evidencia comprueba la ruta de actualización de 101/105 para el fixture indicado; no cambia la aceptación CA-015/016 ni certifica todas las formas de datos previos.

### Cierre S3 · CA-086

La [focal API](../../production-board-v2/apps/api/test-erp/captura-ca086-ortodoncia.test.js) `s3_ca086_api2` y la repetición dentro de la global pasaron **3/3**: dos aparatos sintéticos de CASO-048/064 preservan cantidad 1, línea de precio y totales 900/1,800; el vacío devuelve V-180 `TRABAJO_VACIO`, cero V-181 `CANTIDAD_INVALIDA` y 51 el texto de tope 50, en alta y edición sin escritura parcial. [Formulario y navegador](../../production-board-v2/tests/captura-ca248.e2e.mjs) `s3_ca086_ui5` **1/1** comprobó mensaje V-180, máximo visible, rechazo 51, guardado 50, edición a 2, detalle recargado y cotización guardada 2 × 900 = 1,800; sin tope guardó 120. La prueba del formulario pasó **10/10**. Todo corrió en bases propias eliminadas.

Regresión final: build y lint salida 0, `npm test` **496/496**, `npm run test:api` **1550/1553 aprobadas en 46 grupos**, cero fallidas/canceladas y tres subpruebas Playwright omitidas por `--sin-servidores`; el navegador focal corrió aparte y pasó. No cambió el esquema, por lo que aislamiento de BD e instalación sin ejemplos no eran condición de S3 y no se repitieron. Se verificó `git diff --check` y **155 enlaces relativos** del plan, corte y matriz. La condición de dientes dependiente del concepto no se probó con estos aparatos sin dientes; no se amplió CA-087/092/248. Sin bloqueos de S3. Logs: `/private/tmp/captura-s3-{npm-run-build,npm-run-lint,npm-test,api-global}.log`.
