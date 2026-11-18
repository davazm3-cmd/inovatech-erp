# Continuidad del trabajo con IA

Actualización: 2026-10-13. Este documento orienta el arranque de Codex y Claude; no concede autorizaciones de infraestructura ni decide reglas de negocio.

## Al retomar

1. Leer `AGENTS.md` y las instrucciones aplicables al área. Confirmar rama, HEAD, diff de trabajo y staged con Git antes de atribuirse cambios. No mover ni limpiar cambios de otras sesiones.
2. Leer la SPEC y el plan de la tarea; para Captura, [SPEC](specs/SPEC-CAPTURA-ORDEN.md), [plan de cierre vigente](specs/PLAN-CIERRE-CAPTURA-ORDEN.md) y [plan de construcción histórico](specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md). Consultar [pendientes](../production-board-v2/docs/ERP-PENDIENTES.md), [decisiones](../production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md) y [cobertura](../production-board-v2/docs/ERP-MATRIZ-COBERTURA.md) para el área afectada. Sus encabezados iniciales pueden describir una etapa anterior: leer también actualizaciones posteriores.
3. Tomar como decisión vigente solo la confirmada por David y su fuente/fecha. Una autorización limitada a una sesión, noche o tarea no se convierte en permiso permanente. Si hay contradicción, aislar esa parte y reportarla; conservar el resto del trabajo.
4. Derivar el estado actual de Git, los archivos y evidencia reciente. Las notas de memoria son ayudas de continuidad; no sustituyen esa comprobación ni una prueba ejecutada. Registrar resultados como aprobados, fallidos, omitidos o no ejecutados.

## Decisiones vigentes que corrigen informes anteriores

- **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Detalle: `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md`, D-A3.

## Antecedentes y decisiones

| Fuente | Clasificación y uso |
|---|---|
| Memoria Claude `production-board-backend-state.md`, `inventory-audit-2026-10-04.md`, `captura-orden-spec.md`, `git-linaje-lab-inovatech.md` | Antecedentes con estados del 2026-10-04/06. «Git solo local», «sin subir», números de migración o siguiente fase describen su fecha; confirmar lo actual en Git y documentos del checkout. |
| Índice local Claude `MEMORY.md` | Mezcla antecedentes, requisitos, decisiones y preferencias. Se revisaron notas pertinentes, sin copiar memorias completas ni historiales al repositorio. No es el estado compartido del proyecto. |
| Memoria `feedback-autoriza-sugerencias-noche.md` | Autorización para la tanda de auditoría de la noche del 2026-10-08, expresamente no permanente ni válida para main/despliegues. No ampliar ese alcance al retomar. |
| Notas de gobernanza de Web-LABDEN | Referencia de otro proyecto; no son las reglas de Inovatech. No usar sus credenciales, dominios, infraestructura ni código. |
| AGENTS, SPEC y registros de decisiones | Reglas del proyecto y decisiones confirmadas, con sus actualizaciones. No interpretar una propuesta como aprobación ni un informe de implementación como prueba fresca. |
| Plan, Paso 0 | Registra limpieza y primera subida concluidas el 2026-10-06. Los textos sobre migración 052 y limpieza de una sola sesión son antecedentes; no fijan el estado de hoy. |

Las memorias locales se conservaron intactas. Esta reconciliación se carga por la instrucción de lectura en AGENTS; evita depender de cambios en memoria de usuario o de su disponibilidad en otra máquina.

## Estado comprobado al actualizar

- Repositorio declarado: `davazm3-cmd/inovatech-erp`; HEAD `9704a9a942f796d3b0b5918b5e9225330ebc7618`, rama `feat/ordenes-corte-600ms`. Existen main y dev locales. Al iniciar la puesta a punto era esa instantánea; durante el trabajo otra sesión avanzó HEAD a `54fcfde811deddb30abb490c617a5d474473b628` (`perf(ordenes): crear cortes completos bajo 600 ms`). No se hizo ese commit desde esta puesta a punto. Confirmar siempre Git al retomar; no es una rama recomendada para futuras tareas.
- Había cambios concurrentes de rendimiento/órdenes, incluida una migración 095 sin seguimiento, y dos informes nuevos. Se conservaron; esto no acredita que estén terminados o integrados. El próximo número de migración se determina al crearla, incluyendo las reservas de otras sesiones.
- El ERP requiere Node **22**: `.nvmrc` contiene `22`, el API declara `>=22 <23` y CI usa `.nvmrc`. Codex se ejecuta desde un Node 24.21.0 de usuario; son entornos distintos. No se cambió ni se infirió el runtime de la API en ejecución.
- Pruebas DB/navegador mediante [arnés](../production-board-v2/dev/erp/entorno-prueba.mjs); reglas de ejecución en [ERP local §5](../production-board-v2/docs/ERP-LOCAL-MAC.md). Verificar puede crear sus resultados/temporales propios; corregir fuentes es otro papel.
- En Claude, `mycommit` personal está desactivada mediante settings del proyecto. La adaptación propia es `erp-commit`: selecciona cambios de la tarea y separa commit de publicación. No se modificó la skill global.
- Context7: el endpoint público existente respondió desde ambos CLI. `.mcp.json` lo declara para Claude en el proyecto, sin credenciales; evita depender de la URL OAuth de usuario que exigió autenticación en el diagnóstico. No se cambió la configuración global. Una sesión interactiva puede pedir aprobar el servidor del proyecto; no se preaprobaron otros servidores ni se modificaron permisos de cuentas.

## Fuentes archivadas y documentos por localizar

La [radiografía histórica de Captura](../../lab-inovatech-archivo/docs-specs/RADIOGRAFIA-CAPTURA-ORDEN-LABDEN.md) existe en el archivo hermano, fuera de Git por decisión D6. Su ubicación está respaldada por el `LEEME.md` del archivo; no se copió su contenido ni se abrió ningún dump. En un clon sin ese archivo, la referencia histórica no estará disponible: conservar esa limitación y usar la SPEC aprobada para requisitos actuales.

`docs/specs/CONCILIACION-CAPTURA-ORDEN.md` es una salida prevista en F0 que no se encontró en este checkout. Falta localizar su evidencia o producirla bajo el encargo de conciliación correspondiente; no se inventó su contenido y la ausencia no demuestra que ese trabajo se omitiera.

## Distribución mínima

AGENTS, este documento, SPEC/plan, las skills propias Claude, sus settings de proyecto y `.mcp.json` forman el contrato compartido. Las skills externas se registran mediante `skills-lock.json` y [manifiesto de procedencia](SKILLS-EXTERNAS.md); sus árboles siguen ignorados. No es necesario instalar todas las capacidades personales del host. Una nueva sesión necesita comprobar sus herramientas y permisos efectivos antes de usarlas.

## Tarea activa de este worktree

Consultar [registro de captura](tareas/CAPTURA-ACTIVA.md). Es la única fuente de su estado; las instantáneas históricas anteriores no lo sustituyen. Una petición de revisión no autoriza corregir ni implementar.

## Relevo verificado de Captura · 2026-10-12

La nota anterior sobre `CONCILIACION-CAPTURA-ORDEN.md` ausente corresponde al corte del 2026-10-10: el archivo existe ahora y registra un inventario histórico de 244 CA. El estado operativo actualizado y las corridas están al final de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md); confirmar rama, HEAD, índice y diff con Git antes de continuar. Al escribir este relevo, el trabajo permanece en el worktree `inovatech-captura`, rama `feat/captura-f1-validacion`, base `4a4e4b9`, sin commit ni merge. CA-180 corre en base propia del arnés porque su fixture crea 63 órdenes finales y políticas globales; la suite API completa `cap_api_final_a66.log` pasó 1423/1423 en cuatro bases independientes. No dar por terminada la SPEC por una suite verde: siete casos CA-000 requieren fuente clínica aprobada, y las decisiones de prueba física, Inventarios, cancelación granular y validación real de exocad siguen abiertas según el registro activo.

La aceptación posterior a ese relevo se documenta en `docs/tareas/CAPTURA-TRAZABILIDAD-CA-001.md`, `CAPTURA-TRAZABILIDAD-CA-002.md` y `CAPTURA-TRAZABILIDAD-CA-003.md`. El estado comprobable más reciente está en el corte **a70** de `docs/tareas/CAPTURA-ACTIVA.md`: migraciones hasta 160, API completa **1442/1442**, unitarias **463/463**, aislamiento de BD e instalación sin semillas aprobados. Los informes CA son una auditoría estática con cobertura parcial, no un certificado de SPEC terminada. R-195 es implementación pendiente con regla aprobada; R-143 físico e Inventarios requieren contrato/decisión de sus responsables. Los registros sintéticos se conservan fuera del repositorio en `inovatech-captura-evidencia`.


## Corte de continuidad de Captura · 2026-10-13

El corte a70 citado arriba es histórico. El estado operativo más reciente está al final de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md), corte **a72**: rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9`, índice vacío y trabajo sin commit. Después de a71 se implementaron acciones del odontograma CA-049 a CA-054, ciclo de usuarios del portal CA-028 con bloqueo de reingreso OIDC tras suspensión, y contrato explícito de medios al enviar/publicar/convertir CA-161. La migración 166 cubre bitácora de Salud para sus tres tablas nuevas.

Evidencia ya terminada: build y lint con salida 0, unitarias **473/473**, focal API/OIDC **3/3**, focal CA-161 **2/2**, aislamiento de BD **37/37 + 4/4 + 30/30** e instalación sin semillas con salida 0. La suite API completa posterior a estos cambios terminó **1462/1462** en once grupos aislados, cero fallidas/omitidas/canceladas (`/private/tmp/captura-api-final166.log`); la regresión de navegador afectada terminó **27/27** en siete suites aisladas (logs `/private/tmp/ca161-browser.l3ylFZ/` y `/private/tmp/ca161-browser-rerun.ZZCssL/`); falta E2E específico del ciclo de cuentas portal CA-028. CA-161 mantiene pendiente la interpretación literal de «no se guarda nada» frente al borrador privado preexistente. También siguen la matriz completa de permisos/acciones/ayuda CA-015, las siete fuentes clínicas CA-000, circuito físico R-143, contrato DEC-CAP-88/Inventarios, material de UP, cancelación individual R-195, exocad real y aceptación campo por campo de los 244 CA. Confirmar Git y registros de prueba nuevos antes de declarar otra situación.

### Actualización del corte · a73

El estado operativo más reciente es el corte **a73** al final de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md). Se confirmaron siete suites de navegador **27/27** y un E2E específico de CA-028 **1/1** tras corregir CSRF; build/lint salieron 0 y UX pasó **15/15** después de esa corrección. CA-026 tiene matriz API focal **2/2**. Las validaciones CA-055/057 tienen prueba pura **3/3**; build/lint salieron 0 y unitarias pasaron **476/476**. La SPEC corrigió el resumen L9 de cancelación. CA-057 aún necesita contrato para proponer dos líneas al separar un conector; CA-185 tiene solo un parche candidato fuera del repositorio en el consumidor reservado por P6.

La nueva suite API global `/private/tmp/captura-api-final-ca026-ca055.log` terminó **1464/1464** en doce grupos aislados, cero fallidas, omitidas o canceladas, salida 0 y bases eliminadas. Se mantienen las dependencias y los límites de aceptación del corte a72, en especial el literal de CA-161 y el cotejo de los 244 CA.



### Actualización del corte · a74

El estado operativo más reciente está en el corte **a74** al final de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md). La API global posterior a CA-026/055/057 y CSRF terminó **1464/1464** en doce grupos aislados, salida 0 y cero fallidas/omitidas/canceladas (`/private/tmp/captura-api-final-ca026-ca055.log`). Luego se añadió la focal L9 de permisos, **1/1** en base propia (`/private/tmp/captura-ca015-l9-focal.log`), sin cambio de producto. No se repitió la global después de esa prueba aislada. Conservan vigencia los bloqueos y límites de aceptación descritos en a74; verificar Git y logs al retomar.


### Actualización del corte · a75

Consultar el corte **a75** de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md). CA-015/016 tiene evidencia parcial adicional: L13/L14 API 2/2, P1/P2/P8/P10 pura 3/3, ayuda/acción L4/L5/L9/L10 focal 14/14; unitarias 481/481. La última API global sigue 1464/1464 antes de estas adiciones; no inferir un nuevo total. CA-161 alta directa se trabaja con lote temporal de archivos y transacción única; verificar código y pruebas frescos antes de atribuirlo como implementado.


### Actualización del corte · a76

Consultar [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md), corte a76. CA-161 alta directa ya tiene focal API 13/13, navegador 1/1 + acciones R-160 1/1 + duplicación/salida SPA 2/2, y API global **1480/1480** en quince grupos aislados. Build/lint salieron 0, unitarias **483/483**, aislamiento de BD e instalación nueva sin semillas salieron 0. El nuevo trabajo CA-015/016 P10 no está acreditado por estas corridas. Quedan fuentes/contratos externos y matriz de 244 CA pendientes. Al retomar, confirmar rama, commit, diff y logs: una nota histórica no certifica el estado actual.


### Actualización del corte · a77

Consultar [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md), corte a77. P10, L6 y P9 tienen focales aisladas y API global **1487/1487** en dieciocho grupos; build/lint salida 0 y unitarias **486/486**. L6 corrigió la autorización de recotización y su botón; P9 corrigió adjuntos del pedido convertido. CA-027 se prepara después de este corte, sin atribuirle sus pruebas. Persisten los insumos clínicos y contratos externos de a76 y la conciliación completa de §11. Confirmar Git y resultados frescos al retomar.


### Actualización del corte · a78

Consultar [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md), corte a78. CA-027 filtra los contextos legados sin recepción explícita de las acciones de alta y conserva su lectura histórica: focal API 2/2, navegador 1/1, API global **1489/1489** en diecinueve grupos, build/lint 0 y unitarias **486/486**. La asignación administrativa de recepción global en instalación real se trabaja después de este corte; no atribuirle este verde. Persisten fuentes/contratos externos y la matriz de 244 CA pendiente.


### Actualización del corte · a82

Consultar [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md), corte a82. La recepción global administrativa (migración 168) y las guardas de `ordenes.crear`/`ordenes.leer` quedaron integradas; CA-033 valida sucursal activa también en el POST legado. API global **1499/1499** en 24 grupos (principal 1362/1362), build/lint salida 0, unitarias **486/486**, navegador administrativo 1/1 y CA-032 alcance 1/1. Aislamiento de BD e instalación nueva sin semillas para 168 terminaron con salida 0. Estas corridas preceden a la matriz P7 y a cambios posteriores de interfaz/documentación. La SPEC completa sigue pendiente de la matriz de aceptación y fuentes/contratos externos. Confirmar Git y evidencia fresca al retomar.


Corte a83 (2026-10-13): CA-015/016 P7 HTTP 2/2, L3/L12 presentación 2/2 y CA-027 navegador 1/1 en arnés aislado. Build/lint 0, unit 488/488 y API global 1501/1501 en 25 grupos (principal 1362/1362), cero fallas/omitidas/canceladas; ver `docs/tareas/CAPTURA-ACTIVA.md`. La auditoría de trazabilidad cubre 244/244 CA con el cuarto bloque `docs/tareas/CAPTURA-TRAZABILIDAD-CA-004.md`; el registro de aceptación integral sigue pendiente. CA-154 y CA-248 son brechas expresas. No hubo commit, push, merge, PR ni despliegue.

Corte a84 (2026-10-13): ver [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md) y [conciliación](specs/CONCILIACION-CAPTURA-ORDEN.md). CA-248 tiene tope opcional por línea en `captura.cantidades` y validación de pantalla/API; conserva cantidades históricas sin cambio si el laboratorio baja el tope. Focal API **2/2**, navegador **1/1**, pruebas puras/UI **12/12**, build/lint salida 0. Unitarias completas **493/493** (`/private/tmp/captura-a84-unit.log`) y API completa **1503/1503** en 26 grupos aislados, principal 1362/1362 (`/private/tmp/captura-a84-api.log`), cero fallas/omitidas/canceladas y bases eliminadas. CA-248 es el único criterio marcado verificado en la tabla de 244; 243 siguen pendientes de aceptación integral. CA-154, fuentes clínicas y pruebas/contratos externos siguen abiertos. No se creó migración ni se repitieron aislamiento de BD e instalación sin semillas; no hubo commit, push, merge, PR ni despliegue. Confirmar Git y evidencia al retomar.


Corte a85 (2026-10-13): conciliación documental de CA-145, CA-146, CA-182, CA-212 y CA-218 con pruebas API/unitarias vigentes a84 y navegador CA-146 del corte anterior; junto con CA-248 hay 6/244 criterios verificados y 238 pendientes en `docs/specs/CONCILIACION-CAPTURA-ORDEN.md`. No se modificó producto ni se ejecutaron suites nuevas en este corte. Ver `docs/tareas/CAPTURA-ACTIVA.md`; continuar por lotes de aceptación y mantener visibles las dependencias externas. Sin commit, push, merge, PR ni despliegue.


Plan de cierre propuesto (2026-10-13): [PLAN-CIERRE-CAPTURA-ORDEN](specs/PLAN-CIERRE-CAPTURA-ORDEN.md) organiza fases y sprints pequeños. S1 CA-149/246 (enlaces de escaneo) cerró 5/5 tareas con ambas filas verificadas; este párrafo registra el corte anterior al arranque de S2. Leer el último corte de `docs/tareas/CAPTURA-ACTIVA.md` para el estado vigente y sus pruebas.

Cierre S2-A (2026-10-13): S2 funcional cerró 3/3 tareas y su ampliación S2-A cerró 5/5. El [inventario de permisos](tareas/CAPTURA-S2A-PERMISOS.md) registra 64/64 filas aceptadas y la [matriz](specs/CONCILIACION-CAPTURA-ORDEN.md) marca CA-015/016 `verificado`; S3 no inició. La regresión final del corte activo pasó build, lint y unitarias 495/495; API aislada 1547/1550, con tres subpruebas Playwright omitidas por `--sin-servidores` y ejecutadas en navegador aislado 13/13; aislamiento de BD 30/30 e instalación sin ejemplos con auditoría 36/36. La primera API global falló 47/1399; se corrigieron el disparador de Salud de la migración 171 y la partición de bases del runner antes de repetirla. Confirmar rama, HEAD, índice y archivos actuales con Git; estas cifras son evidencia de ese corte, no una prueba automática de cambios posteriores. No hubo commit, push, merge, PR ni despliegue.

Revisión de checkpoint (2026-10-13): el corte más reciente de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md) registra una prueba de actualización sintética 100→171 en base desechable. Su primera corrida encontró PostgreSQL 55006 en 143; se evitó un `ENABLE ALWAYS TRIGGER` redundante y la repetición pasó 24 aserciones de retiro auditado de precio cero y cotización legada. Después pasaron `test:db-isolation` (frontera final 30/30) y una instalación sin ejemplos con auditoría de Inventarios, salida 0 y cero avisos. No equivale a verificar toda variante de datos históricos. El conjunto funcional aún depende de cambios acumulados sin commit; consultar el inventario actual y mantener el índice y trabajo ajenos intactos.

Checkpoint funcional (2026-10-13): `feat/captura-f1-validacion` avanzó a **`6251f9d22c00654d19713f8c46add92d0818ced6`** con 736 rutas de producto/pruebas; el índice quedó vacío y 26 rutas documentales/de agentes permanecen sin commit para su revisión separada. La API global del checkpoint salió 1 por un timeout 57014 de una consulta en `lecturas`; esa focal pasó 9/9 al repetirla y el grupo principal pasó 1355/1355 por separado. Ver el corte final de [CAPTURA-ACTIVA](tareas/CAPTURA-ACTIVA.md) para conteos, omisiones y logs; no afirmar una corrida global única en verde. S3 no inició. Sin push, merge, PR ni despliegue.

Checkpoint posterior (2026-10-13): las diez rutas de configuración/agentes se versionaron en **`46f10ceba91069716e8504107f685de9110a31b0`**; las 16 documentales se revisaron por separado, con 180 enlaces relativos válidos en este checkout y dos celdas CA-015/016 actualizadas para remitir al cierre integral. El índice vacío tras cada commit es normal. Confirmar HEAD, índice y árbol con Git al retomar: los párrafos anteriores describen sus cortes, no el estado permanente de los archivos. S3 continúa sin iniciar; no hubo push, merge, PR ni despliegue.
