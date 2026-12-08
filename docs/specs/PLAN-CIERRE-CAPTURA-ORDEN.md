# Plan de cierre por sprints · Captura de orden

Fecha: 2026-10-15. Estado: **S1 cerrado (5/5); S2 funcional cerrado (3/3); S2-A cerrado (5/5); S3 cerrado (4/4); S4 cerrado (5/5); S5 cerrado (5/5); S6 cerrado (4/4); S7 cerrado (4/4); S8 cerrado (5/5); S9 cerrado (4/4); S10–S47 cerrados (detalle abajo); en espera de las decisiones de David; secuencia S24–S47 por sección al final**. Aplica al worktree `feat/captura-f1-validacion`. Este plan organiza el cierre de la SPEC vigente; no sustituye sus reglas ni autoriza cambiar otros módulos.

## Punto de partida comprobado

- La [matriz de conciliación](CONCILIACION-CAPTURA-ORDEN.md) contiene 244 filas CA: 6 `verificado` y 238 `pendiente` al preparar este plan. Son estados de aceptación, **no un porcentaje de código construido**. Los cuatro bloques `docs/tareas/CAPTURA-TRAZABILIDAD-CA-001.md` a `-004.md` diagnostican 244/244, con mucha evidencia parcial. Sus dictámenes estáticos y las brechas históricas de la matriz no acreditan por sí solos el código actual.
- [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md), corte a84, registra build/lint 0, unitarias 493/493 y API 1503/1503 en el arnés aislado; a85 solo concilió cinco filas con evidencia anterior. Es una base de regresión, no aceptación automática de las otras 238 filas.
- Hay trabajo sin integrar en la rama. Antes de cada sprint se confirma rama, HEAD, índice, propietarios de archivos y diff; no se mezclan cambios ajenos. La revisión de hoy fue documental y no ejecutó suites.

## Fases y secuencia provisional

Un solo sprint activo y una tarea en curso. Las filas futuras indican el **siguiente resultado pequeño** de cada fase; sus tareas se fijarán al arrancarlas según evidencia fresca. El resto de criterios de la fase queda en su backlog, sin declararse terminado por proximidad.

| Fase | Backlog de aceptación | Sprint siguiente y resultado observable | Dependencia principal |
|---|---|---|---|
| 1. Entrada y medios seguros | §11.1–2, §11.7 y §11.8 hasta CA-149; CA-246 | **S1, S2 y S2-A cerrados abajo:** enlaces de escaneo claros e historial; recorte L4/L5/L9/L10 y aceptación integral de las 64 filas de permisos CA-015/016. | Contexto de orden, permisos y alta ya existentes; otros criterios de esta fase conservan su propio estado en la matriz. |
| 2. Odontograma, trabajo y cotización | §11.3–6; CA-000 y cotización de §11.9 | S3 cerrado: aparato ortodóntico y límite visible (CA-086); S4 cerrado: convertir presupuesto conservando o recalculando el precio según actor (CA-167). | Catálogo y reglas confirmadas; CA-055/057 y siete fuentes clínicas quedan separados como bloqueados. |
| 3. Flujo, estados y producción | §11.9–10, incluidos CA-159–212b | S5 cerrado: solicitud de cambio en una orden aceptada, bloqueo productivo y aviso de decisión (CA-174). Luego sprints pequeños de estados/cancelación. | Órdenes aceptadas y permisos; cancelación individual con UP depende de Inventarios/DEC-CAP-88. |
| 4. Portal, mensajes, documentos y ayuda | §11.11–12 y archivos restantes de §11.8 | S6 cerró mensaje inmutable (CA-239); S7/S8 cerraron ayuda e identificadores (CA-227); S9 verificó privacidad del asistente (CA-228). Siguen audiencias del portal en recortes. | Contextos/lecturas de fases 1 y 3; exocad se reserva para validación real. |
| 5. Integración y aceptación final | CA-000, CA-180, §14.13 y criterios aún abiertos de cada fase | Sprints de recorridos completos y conciliación de los 244 CA; cada lote entrega un caso operable y su evidencia, sin confundir prueba verde con fila aceptada. | Sprints funcionales previos y fuentes/contratos externos aprobados. |

La secuencia es provisional después de S2: se adelanta trabajo desbloqueado sin convertir una decisión pendiente en regla. El plan de construcción original conserva su mapa F0–F10 y puertas de fase; este documento gobierna el **orden de cierre por sprints**.

## S1 · Enlaces de escaneo claros y seguros

**Resultado demostrable:** en una orden sintética, agregar un enlace HTTPS, ver por qué se rechaza uno inválido, reemplazar el vigente o conservar ambos, consultar el historial con autor/fecha y enviar la orden usando el enlace como elemento recibido. Criterios objetivo: **CA-149 y CA-246** (SPEC §11.8; R-149/R-246; V-038/V-204/V-346/V-347). Estado conocido: ambos `pendiente` en la matriz; `captura-escaneo.test.js` y `captura-escaneo.test.mjs` prueban gran parte del servidor, y `CapturaArchivosPanel.jsx` contiene V-347. Falta cotejo integral y observación de pantalla. No se presupone defecto de producto donde solo falta prueba.

| Orden | Tarea pequeña | Estado conocido y cambio necesario | Dependencia | Prueba enfocada y condición de cierre |
|---|---|---|---|---|
| 1 | CA-149: URL y mensajes | La API rechaza variantes, pero la prueba actual acepta indistintamente 400/422 y no coteja cada causa. Precisar el resultado para `http`, credenciales, puerto, barra invertida y 2,049 caracteres; corregir validador o mensaje solo si una aserción falla. | Contexto autorizado y validador existente. | Prueba pura y HTTP aislada con código/mensaje de V-038/V-204 o causa aplicable por entrada; ningún rechazo crea enlace ni normaliza una URL inválida para aceptarla. |
| 2 | CA-149: autoría, retiro e historia | Agregar/retirar y los eventos ya tienen pruebas parciales; falta afirmar autor y fecha visibles en lectura/historia. Completar proyección solo si la prueba lo demuestra necesario. | Tarea 1: enlace válido. | HTTP aislada: enlace vigente y retirado conservan URL, autor y fecha; `enlace_agregado`/`enlace_retirado` presentes; revisiones de orden, cabecera y administración no suben. |
| 3 | CA-149: enlace como elemento enviado | Hay lógica que reconoce enlaces vigentes; falta el recorrido de envío con ese elemento. Ajustar solo el paso que falle. | Tarea 2 y comando de envío existente. | HTTP aislada: una orden con el enlace vigente como elemento se envía sin `ELEMENTO_REQUERIDO`, y la lectura confirma el elemento y su enlace. |
| 4 | CA-246: reemplazo y adicional | La API ya prueba reemplazo por omisión, adicional y 409 del histórico; faltan aserciones completas de autor/fecha, eventos y versiones en la misma secuencia exacta. Corregir comportamiento únicamente si la focal queda roja. | Tarea 2: primer enlace vigente. | HTTP aislada: URL2 reemplaza URL1; URL3 queda adicional; URL1 permanece histórica con autor/fecha; sustituir URL1 da `ENLACE_NO_VIGENTE`; `enlace_agregado` por alta y sin aumento de revisión. |
| 5 | CA-246: aviso y acciones en pantalla | El componente contiene V-347, pero falta comprobarlo en un recorrido de navegador. Ajustar pantalla/ayuda solo si el recorrido falla. | Tarea 4, sesión sintética y arnés de navegador. | Navegador aislado: antes de añadir URL2 aparece V-347; la opción «Agregar como enlace adicional» conserva ambos; historial distingue vigente/reemplazado con autor/fecha. |

**Alcance excluido:** exocad CA-150–157, bytes/fotos CA-144–148, mensajes generales, permisos de otras operaciones, clientes reales, despliegue y rediseño del panel. No se prevé migración. Un hallazgo ajeno se anota en el backlog; solo entra a S1 si impide añadir, reemplazar, leer o enviar el enlace, y se registra el motivo.

**Definición de terminado de S1:** cinco tareas cerradas con aserciones del dado/cuando/entonces; recorrido sintético reproducible; CA-149 y CA-246 actualizados en la matriz **solo si cumplen completos**, con archivos y logs. Si una condición falla, queda pendiente con causa exacta. Por tarea se ejecuta la focal pertinente en el arnés aislado; al cerrar, build, lint, unitarias, navegador focal y **una** API global por el cambio del contrato HTTP compartido. Se registran aprobadas, fallidas, omitidas y no ejecutadas. `test:db-isolation` e instalación sin semillas solo si cambia esquema/migración; si eso ocurre, se informa antes de ampliar el alcance. No se debilitan pruebas. El resumen de cierre separa tareas terminadas/comprometidas, cambios funcionales, CA verificados, pruebas y bloqueos.

**Comprobación personal de David:** con datos de ejemplo, abrir una orden de Captura, agregar `https://escaneos.ejemplo.test/1`, intentar una URL inválida y leer su motivo, agregar `/2` y ver V-347, agregar `/3` como adicional, y consultar el historial para ver `/1` reemplazado con autor y fecha y `/2` y `/3` vigentes. Enviar la orden con enlace como elemento. El cierre adjuntará la prueba de navegador, la focal API y la fila de CA-149/246 para reproducir los pasos; no se usarán datos de LABDEN.

**Dudas indispensables para iniciar S1:** ninguna. No depende de precio, concepto clínico ni prueba física. David autorizó ejecutar S1 el 2026-10-13; el estado comprobable de su ejecución está en `docs/tareas/CAPTURA-ACTIVA.md`.

## Bloqueos separados de la cola ejecutable

- CA-000 y paridad clínica completa: faltan siete fuentes clínicas aprobadas para CASO-015/021/022/023/033/034/069. CA-055/057 requieren decisión de concepto clínico/comercial. Mientras tanto avanzan accesos, enlaces, flujos y validaciones con reglas confirmadas.
- R-143 requiere circuito físico DEC-1/RUT-04; CA-150–157/CA-154 exigen apertura DentalDB/WorkParams y puente posterior reales. No se presentan como cerrados por pruebas sintéticas.
- Cambio de material y cancelación individual con UP (CA-175/178/195) dependen del contrato Inventarios DEC-CAP-88 y material UP. Los sprints de solicitud de cambio, estados y mensajes pueden avanzar.

## Cierre S1 · 2026-10-13

Se cerraron las **5/5 tareas comprometidas**. Cambio funcional: el historial visible de enlaces ahora muestra la fecha de alta. La validación de URL, autoría, retiro, enlace como elemento enviado y reemplazo/adicional ya existían; se certificaron con aserciones precisas. La [matriz](CONCILIACION-CAPTURA-ORDEN.md) marca CA-149 y CA-246 verificadas; quedan **8/244 verificadas y 236 pendientes** como estado formal de aceptación, no como avance de construcción.

Evidencia: validador puro 5/5, API de escaneo 6/6, envío/lectura 2/2, navegador real 1/1, unitarias 493/493, build y lint salida 0 con Node 22. Los 25 grupos aislados de la primera API global pasaron; su grupo principal quedó 1362/1363 (1 fallo no identificado porque la salida quedó truncada). La repetición **solo** del grupo principal con log íntegro `/private/tmp/captura-s1-api-main2.log` pasó 1363/1363; no se presenta como una sola global íntegramente verde. Bases eliminadas. Sin cambio de esquema: aislamiento de BD e instalación limpia no se repitieron. Detalle y limitación en `docs/tareas/CAPTURA-ACTIVA.md`.

S2 se concretó en el corte operativo de `CAPTURA-ACTIVA.md` antes de editar pruebas. Se trabajó una tarea a la vez.

## S2 · Permisos de revisión y estado de la orden

**Resultado funcional:** con una orden sintética, Recepción puede leerla pero no aceptar, devolver, cancelar ni administrar su estado; Coordinación puede aceptar, devolver y cancelar, pero no administrar; Administración puede administrar. La pantalla y la ayuda muestran esas mismas facultades. Este sprint cubre las filas **L4, L5, L9 y L10** de §3.4 como recorte de CA-015/016. Las demás filas siguen pendientes y CA-015/016 solo se marcarán verificadas si se demuestra toda su matriz. (Cambió el 2026-12-08, David, ACC-01: Recepción también cancela; esto es el estado de S2-A.)

| Orden | Tarea | Prueba enfocada y condición de cierre |
|---|---|---|
| 1 | L4/L5: aceptación y devolución según `ordenes.revisar` | API aislada: actor autorizado ejecuta ambos caminos con órdenes sintéticas; Recepción recibe 403, sin campos de orden en el error ni escritura; capacidad y botones de revisión coherentes. |
| 2 | L9/L10: cancelación y administración de estado según permisos distintos | API aislada: Coordinación cancela, Recepción recibe 403; solo Administración puede descancelar/reabrir/anular devolución según estado. Respuestas denegadas sin datos internos ni cambio de estado. |
| 3 | Presentación y ayuda del mismo recorte | Navegador aislado con actores sintéticos: cada uno ve solo las acciones permitidas; prueba de coherencia rompe si difieren SPEC, guarda, capacidad, botón o texto de ayuda. |

**Cierre de S2:** tres tareas terminadas con evidencia de servidor y navegador; build, lint, unitarias y API global ejecutadas con Node 22. Las pruebas de base y navegador usan `dev/erp/entorno-prueba.mjs`. Registrar fallos, omisiones y lo no ejecutado; ningún cambio de esquema previsto. Un defecto fuera de estas cuatro filas se anota como bloqueo localizado, sin ampliar la auditoría.

## Cierre S2 · 2026-10-13

**3/3 tareas comprometidas y terminadas.** L4/L5: la API comprueba lectura de Recepción seguida de 403 para aceptación y devolución, sin `order_id` ni escritura; Administración completa ambos recorridos. L9/L10: Recepción no cancela, Coordinación cancela y no administra, Administración descancela; reabrir y anular devolución tienen éxitos existentes en `captura-incorporacion-circuito.test.js` y la focal S2 comprueba el 403 de Coordinación para las tres rutas. El navegador sintético comprueba revisión/cancelación por actor y descancelación visible solo para Administración tras cancelar. La coherencia entre SPEC, guarda, capacidad, interfaz y ayuda pasa 2/2. No hubo cambio funcional de producto: el comportamiento existente se certificó con pruebas más precisas. (Cambió el 2026-12-08, David, ACC-01: Recepción también cancela.)

Pruebas con Node 22 y arnés aislado: API focal de revisión 6/6; estado 4/4; navegador 1/1; coherencia 2/2; unitarias 493/493; build y lint salida 0; API global 1504/1504 en 26 grupos, principal 1363/1363, cero fallas/omitidas/canceladas. Logs globales: `/private/tmp/captura-s2-{build,lint,unit,api}.log`. La primera focal de revisión falló por un identificador duplicado en la prueba y la primera ampliación de navegador por selector ambiguo; se corrigieron y repitieron hasta verde. Las bases del arnés se eliminaron. Sin esquema nuevo: `test:db-isolation` e instalación sin semillas no se ejecutaron. [CA-015/016](CONCILIACION-CAPTURA-ORDEN.md) permanecen pendientes porque §3.3–3.5 requiere el resto de las filas. Sin commit, push, merge, PR ni despliegue.

## S2-A · aceptación integral de permisos antes de S3

David pidió resolver los pendientes de aceptación de CA-015/016 antes de iniciar S3. Esta ampliación se ejecutó como una sola unidad, una tarea a la vez. Cada fila conservó su estado hasta tener evidencia ejecutada; las pruebas previas fueron punto de partida para la batería de R-16.

| Orden | Tarea | Resultado y condición de cierre |
|---|---|---|
| 1 | Inventariar §3.3–3.5 y las pruebas existentes | Tabla de cada fila con API, actor autorizado/denegado, DTO, UI y ayuda; brechas concretas sin abrir otras reglas de la SPEC. |
| 2 | Cerrar visibilidad de datos §3.3 | Pruebas HTTP aisladas por audiencia y contexto: datos permitidos, rechazo por alcance y ausencia de campos ocultos; corregir solo los defectos reproducidos. |
| 3 | Cerrar acciones L1–L22 | Cada fila tiene éxito del actor con permiso y 403 sin él (o ausencia de acción para prohibición absoluta), sin escritura en rechazo; UI y ayuda coherentes con el servidor. |
| 4 | Cerrar acciones P1–P15 | Igual para administrador, personal y dentistas del portal, incluyendo alcance, revocación y economía contextual. |
| 5 | Regresión y decisión de aceptación | Build, lint, unitarias, API global y navegador pertinente en arnés aislado; matriz CA-015/016 `verificado` solo si todas las filas cumplen. Un bloqueo externo o decisión pendiente se registra con fila exacta y evidencia; S3 sigue sin iniciar. |

## Cierre S2-A · 2026-10-13

**5/5 tareas comprometidas y terminadas.** El [inventario](../tareas/CAPTURA-S2A-PERMISOS.md) acredita 27/27 filas de visibilidad, 22/22 acciones de laboratorio y 15/15 acciones de portal en API/DTO y UI/ayuda, con las prohibiciones absolutas P12/P13 probadas por rechazo. [CA-015 y CA-016](CONCILIACION-CAPTURA-ORDEN.md) pasan a `verificado` por esa evidencia integral. S3 no se inició.

Regresión final con Node 22 y arnés aislado: `npm ci --ignore-scripts --no-audit --no-fund` salida 0; build y lint repetidos tras instalar, salida 0; unitarias repetidas **495/495**; API global **1547/1550** aprobadas en **44 grupos**, cero fallidas/canceladas y tres subpruebas de navegador omitidas por `--sin-servidores` (ejecutadas en el arnés de navegador); grupo principal **1364/1364**. Navegadores focales repetidos **13/13**. Aislamiento de base **30/30**. Tras agregar cobertura de Salud a la migración 171, base nueva→migraciones→semillas→auditoría e instalación sin ejemplos→auditoría salieron 0; la instalación dio **36/36**, sin errores ni avisos. Las bases y contenedores desechables se retiraron. Registros: `/private/tmp/captura-s2a-t5-{npm-ci,build-after-ci,lint-after-ci,unit-after-ci,api-final,install-audit,dbiso-final}.log`.

La primera API global de tarea 5 falló **47/1399** y omitió tres subpruebas. Destapó un disparador de Salud ausente en la tabla nueva de vínculos y contaminación entre archivos de prueba que revocaban permisos de usuarios sembrados; se corrigieron la migración 171 y la partición por bases de `dev/erp/test-api.mjs`, y se repitió la suite completa hasta verde. No quedan bloqueos de S2-A. No hubo commit, push, merge, PR ni despliegue.

## S3 · aparato de ortodoncia y cantidad visible (CA-086)

**Resultado funcional comprometido:** desde Captura se registra y se edita un trabajo sintético de Ortodoncia con un aparato de cantidad entera positiva. La cotización y el detalle conservan la cantidad y el precio del concepto; un trabajo sin aparato y una cantidad cero se rechazan con el código de la SPEC. Con el tope que configure el laboratorio, el formulario muestra el máximo y rechaza un valor mayor sin recortarlo, igual que el servidor. CASO-048 y CASO-064 aportan aparatos y precios de 900 y 1,800; la fecha histórica inválida de CASO-064 pertenece a CA-127 y no se usa en esta focal.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Fijar el contrato CA-086 y reproducir la brecha | Prueba focal aislada para dos aparatos sintéticos con precios fuente, trabajo sin líneas, cantidad cero y tope. El rechazo vacío debe fallar antes de la corrección por código distinto; sin escrituras parciales. |
| 2 | Cerrar validación de alta y edición | API aislada: 1 × 900 y 1 × 1,800 guardados/cotizados; vacío `TRABAJO_VACIO`, cero `CANTIDAD_INVALIDA`, sobre tope mensaje exacto y cantidad intacta; probar alta y edición sin afectar otros tipos. |
| 3 | Cotejar formulario, detalle y ayuda | Navegador OIDC/API/BD aislado: seleccionar aparato, ver el tope, rechazar valor excesivo sin recortar, guardar cantidad válida y editarla; leer el detalle y cotización. Corregir pantalla solo ante defecto reproducido. |
| 4 | Regresión y aceptación | Build, lint, unitarias y API global en arnés; navegador focal, aislamiento de BD e instalación sin ejemplos solo si cambia esquema. Actualizar CA-086 a `verificado` únicamente con todos los resultados y límites registrados. |

Un solo sprint activo y una tarea en curso. No se amplían CA-000/087/092/248 por asociación; sus pruebas existentes sirven de regresión. No se prevé migración. Cualquier dependencia externa se registra con la fila precisa, sin abrir auditoría general.

**Cierre S3: 4/4 tareas.** CA-086 quedó `verificado` en la [matriz](CONCILIACION-CAPTURA-ORDEN.md) con focal API **3/3**, navegador **1/1**, formulario **10/10**, build/lint salida 0, unitarias **496/496** y API global **1550/1553** aprobadas (tres Playwright omitidas en modo sin servidores, cero fallidas). El detalle, la vista previa y la cotización guardada se leyeron tras editar la cantidad. No hubo migración, bloqueo, commit, push, merge, PR ni despliegue. S4 conserva estado provisional y no está iniciado.

## S4 · conversión de presupuesto con y sin cambios (CA-167)

**Resultado funcional comprometido:** sobre presupuestos sintéticos con cotización de 1,100, la clínica convierte sin cambios y conserva el importe; con un trabajo añadido, quien tiene acceso económico ve y acepta el cálculo nuevo al convertir. El personal que puede pedir pero no ver precios convierte con cambios sin recibir importe ni referencia financiera; el laboratorio puede guardar después una cotización nueva. No se amplían CA-166/231/233: sus permisos y referencias son condiciones del recorrido.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Fijar contrato y reproducir la brecha de conversión sin cambios | Focal API y navegador aislado con presupuesto publicado de 1,100. La API debe conservar cotización/folio; la pantalla debe demostrar la ausencia inicial de acción sin edición. Registrar la brecha antes de corregirla. |
| 2 | Habilitar conversión clínica sin cambios | Botón del portal para confirmar la conversión sin editar; API `edit:null`, misma cotización y orden/folio, sin segunda orden ni precio recalculado. Prueba de navegador y rechazo de actor sin permiso. |
| 3 | Añadir un trabajo con actor que ve precios | Focal API y navegador: administrador de clínica añade trabajo, consulta importe recalculado y lo acepta; se guarda cotización `aceptada_portal` y referencia vigente. Rechazo de referencia obsoleta sin edición parcial. |
| 4 | Añadir un trabajo con personal sin economía | Focal API y navegador: propuesta clínica válida sin importe recalculado ni referencia, conversión con cotización corriente invalidada, lectura posterior sin precio y nueva cotización del laboratorio. La política «todos» sí puede mostrarle el presupuesto original antes de convertir. |
| 5 | Regresión y decisión de aceptación | Build, lint, unitarias, API global y navegador focal en arnés aislado; base nueva e instalación sin ejemplos solo si cambia esquema. Registrar fallas/omisiones y actualizar CA-167 a `verificado` solo con los tres recorridos cerrados. |

Un solo sprint activo y una tarea en curso. No se prevé migración. El estado operativo está al final de [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

**Cierre S4 · 2026-10-14:** **5/5 tareas comprometidas y terminadas**; [CA-167](CONCILIACION-CAPTURA-ORDEN.md) `verificado` por los tres recorridos de la SPEC en API y navegador aislados. Build/lint salida 0, unitarias 496/496, focal API 6/6, navegador 1/1 y segunda API global 1553/1556 aprobadas en 46 grupos, cero fallidas y tres Playwright omitidas por `--sin-servidores`. La primera global falló 1/198 por timeout SQL 57014 de `lecturas.test.js` fuera de Captura; el grupo pasó 9/9 al repetirlo y la global completa quedó verde. No cambió el esquema; no se ejecutaron aislamiento de base ni instalación limpia en S4. El detalle y la limitación de la prueba de referencia obsoleta constan en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S5 · solicitud de cambio de pedido aceptado (CA-174)

**Resultado funcional comprometido:** sobre una orden aceptada sintética, la clínica no la edita directamente; prepara una propuesta clínica y la solicita con motivo de 500 caracteres sin alterar la versión vigente. La solicitud abierta impide pasar a producción. Su autora puede retirarla. El laboratorio puede aplicar otra propuesta como versión nueva aceptada y enlazada a la solicitud, o rechazar una tercera con motivo; la clínica ve cada resultado y su aviso. No se amplían la cancelación granular ni los cambios ya en producción de CA-175/176/178/192.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Fijar contrato y reproducir la brecha | Revisar comando, modelo, pantalla y pruebas de R-174; API aislada para edición directa 409, solicitud de 500 sin cambio de versión y bloqueo productivo. Navegador rojo si no permite preparar una propuesta aplicable. Registrar solo brechas observadas. |
| 2 | Cerrar solicitud y retiro | API aislada: propuesta con esquema estricto, revisión base, motivo 1–500 sin truncar, replay idempotente y retiro solo por autora; historia y versión vigente intactas. Corregir solo los fallos reproducidos. |
| 3 | Cerrar resolución del laboratorio | API aislada: retiro desbloquea, aplicar otra solicitud crea una única versión aceptada con referencia y aviso sin cargo ni UP extra; rechazar una tercera exige motivo y avisa, sin cambio clínico. Revisiones viejas y actor sin permiso no escriben. |
| 4 | Recorrido de pantalla | Navegador aislado: clínica edita una propuesta de orden aceptada y envía la solicitud de 500; observa bloqueo y retiro; laboratorio ve propuesta, aplica otra y rechaza otra; clínica ve versión e historia/avisos. La pantalla no ofrece edición directa. |
| 5 | Regresión y aceptación | Build, lint, unitarias, API global y navegador focal en arnés aislado; DB isolation e instalación sin ejemplos si hay migración. Conciliar CA-174 solo si el recorrido íntegro y los rechazos pasan, con fallas/omisiones explícitas. |

Una tarea en curso cada vez. El estado operativo se registra en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). No se presupone migración: la tabla `order_change_requests` y el adaptador de aplicación ya existen; se verificará si requieren corrección antes de tocar esquema.

## S6 · mensaje íntegro e inmutable (CA-239)

**Resultado funcional comprometido:** en una orden aceptada sintética, enviar exactamente 2,000 caracteres y conservar texto, autor, lado, papel y hora del servidor; rechazar 2,001 sin recortar y espacios solos con los códigos de V-342/V-341; reintentar la misma clave sin duplicar; impedir UPDATE y DELETE; conservar el nombre original del autor aunque cambie su perfil. La pantalla muestra contador y error claros, y no ofrece edición ni borrado. CA-238/240 siguen con su propio estado de aceptación.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Contrato y base reproducible | Cotejar R-239, V-341/342/345, API, migración 103 y pantalla; ejecutar la API focal existente en arnés aislado e identificar brechas con aserciones precisas antes de cambiar producto. |
| 2 | Límite, replay y autor congelado | API aislada: 2,000 caracteres íntegros y hora/lado/papel del servidor; 2,001 da 400 `TEXTO_DEMASIADO_LARGO` con cuenta exacta, espacios solos 422 `CAMPO_OBLIGATORIO`; ambos no escriben. Misma clave y cuerpo, un mensaje; nombre y papel persisten tras cambiar perfil. Corregir solo fallos reproducidos. |
| 3 | Inmutabilidad y pantalla | Base aislada rechaza UPDATE y DELETE; navegador aislado de orden aceptada muestra contador permanente, error claro para 2,001, permite 2,000, muestra autor/lado/hora y ninguna acción de edición/borrado. Ajustar solo defectos observados. |
| 4 | Regresión y conciliación | Build, lint, unitarias, API global y navegador focal; si hay migración, DB isolation e instalación sin ejemplos. Conciliar CA-239 solo si pasan los criterios íntegros; registrar fallidas, omitidas y no ejecutadas. |

Una tarea en curso a la vez. `order_messages` y su disparador inmutable ya existen; no se presupone una migración.

## S7 · ayuda de captura vinculada a código y pantallas (CA-227)

**Resultado funcional comprometido:** el paquete web falla al compilar si un tipo habilitado carece de guía, una guía cita un ancla/regla/estado/permiso inexistente o anuncia un límite distinto del servidor. La ayuda accesible en Captura muestra el tema del campo enfocado, con anclas estables en guías y respuestas. Este recorte no declara completa CA-227 hasta cotejar todos los mensajes y estados de todas las superficies de captura.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y corpus | Ejecutar la validación y pruebas de ayuda actuales; inventariar anclas de Captura y distinguir brecha funcional de cobertura. Registrar resultado antes de cambiar producto. |
| 2 | Puerta de compilación del catálogo | Pruebas de mutación del verificador real: tipo sin guía, referencia/regla/estado/permiso falsos, límite 200 frente a 300 y ancla visible sin guía deben fallar; corpus vigente debe pasar build. Corregir únicamente las brechas reproducidas. |
| 3 | Ayuda contextual en pantalla | Al enfocar un campo con `data-help-id`, la ayuda presenta su guía publicada; guías y respuesta tienen ids estables; la pantalla mantiene acceso desde el inicio. Prueba pura de resolución y navegador aislado con campo paciente, límite 300 y estado de versión. |
| 4 | Regresión y conciliación | Build, lint, unitarias y navegador focal; API global solo si cambia contrato HTTP/servidor, y arnés de base solo si cambia esquema. Registrar aprobadas, fallidas, omitidas y no ejecutadas; actualizar matriz CA-227 según alcance realmente probado. |

Una tarea en curso a la vez. CA-228 conserva su criterio separado de privacidad del asistente; no se supone un servicio externo ni migración.

**Cierre S7:** 4/4 tareas comprometidas y terminadas. La compilación y las mutaciones prueban el catálogo/anclas declarados; el navegador aislado prueba el tema contextual y la respuesta con id estable. CA-227 permanece pendiente por el inventario integral de campos, errores y estados y por la conciliación semántica completa de la ayuda. Detalle, resultados y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S8 · completar identificadores y coherencia de ayuda (CA-227)

**Resultado funcional comprometido:** todas las superficies de Captura alcanzables desde el editor tienen ids estables para pantalla, campo, mensaje de error y estado; cada campo se vincula con una guía publicada. El build detecta ausencias y contradicciones del catálogo con contratos de servidor que puedan comprobarse automáticamente. CA-227 solo pasa a `verificado` al demostrar todo el criterio, no por cantidad de anclas.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Inventario reproducible | Enumerar las superficies JSX de Captura y sus controles, errores y estados; clasificar ids estáticos, dinámicos o ausentes y referencias de guía. Registrar tamaño y brechas exactas, sin atribuir cobertura a un prefijo. |
| 2 | Identificadores completos y puerta | Dar id estable a cada superficie, campo, error y estado faltante, incluyendo listas repetidas con id de tipo más clave de instancia cuando aplica; el build y pruebas de mutación fallan si se elimina una categoría o una referencia. |
| 3 | Concordancia semántica | Comparar guía de tipos, estados, permisos, reglas y límites con catálogos/validadores/guardas del servidor; mutaciones sobre afirmaciones falsas deben fallar. Corregir texto o puerta solo ante brecha reproducida, sin inventar reglas clínicas. |
| 4 | Recorridos visibles | Navegador aislado en contextos sintéticos de laboratorio y portal: abrir ayuda desde el inicio, enfocar campos, provocar errores y cambiar estados; comprobar ids, texto, límite y ausencia de contenido que el actor no pueda ver. |
| 5 | Regresión y decisión CA-227 | Build, lint, unitarias, API global si cambia servidor/contrato, navegador focal y base aislada; DB isolation e instalación sin ejemplos si hay migración. Reconciliar matriz y registrar aprobadas, fallidas, omitidas, no ejecutadas y cualquier brecha restante antes de cerrar. |

Una tarea en curso a la vez. CA-228 permanece separado. Ninguna guía puede afirmar una regla comercial, fiscal o clínica no confirmada.

David autorizó el 2026-10-14 que **cada sprint terminado desde S8 lleve su propio commit local**, con solo sus archivos revisados y tras las pruebas de cierre. No autoriza push, merge, PR ni despliegue. S8 incluye expresamente el cierre integral de CA-227; si falta un criterio, registrar la brecha y conservar la fila pendiente, sin declarar terminado el sprint.

**Cierre S8:** 5/5 tareas comprometidas y terminadas; CA-227 verificado en la [matriz](CONCILIACION-CAPTURA-ORDEN.md). El inventario AST cubre 44 fuentes, y la prueba de navegador final recorre laboratorio y portal con error, foco, borrador guardado, ids efectivos y contenido reservado. Build, lint y 506/506 unitarias pasaron. La API global se detuvo por un timeout SQL de `lecturas` ajeno a S8; ese grupo falló también en el primer reintento y pasó 9/9 en el segundo, mientras el grupo principal pasó 1360/1360. El conjunto de las últimas ejecuciones aisladas de los 46 grupos suma 1555 aprobadas, 3 omitidas previstas y 0 fallidas. Sin migración: DB isolation e instalación sin ejemplos no se ejecutaron. Detalle y registros en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S9 · privacidad del asistente de ayuda (CA-228)

**Resultado funcional comprometido:** el asistente responde únicamente con guías publicadas de `captura-v1`, sin consultar ni devolver datos de órdenes, pacientes, precios o notas, incluso cuando esos datos son visibles para quien pregunta. No se introduce servicio externo. CA-228 solo se verifica con contrato puro y recorrido de navegador de laboratorio y portal; la ayuda general de CA-227 conserva su propio alcance.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y frontera de datos | Leer función, componente, pruebas y R-228; ejecutar focal existente y fijar qué entra/sale del asistente. Registrar cualquier brecha concreta antes de cambiar producto. |
| 2 | Contrato de respuesta pública | Pruebas puras con pregunta que lleva marcador sensible, contexto/rol/corpus inyectados, versión distinta e indisponibilidad: solo referencias del catálogo publicado o mensaje fijo, sin eco ni marcador. Corregir función solo si falla; verificar que no haya acceso a red o datos de orden en su camino. |
| 3 | Recorridos de dos audiencias | Navegador aislado: laboratorio con paciente sintético guardado y personal de clínica con dato escrito preguntan al asistente; respuesta y tráfico al consultar se limitan a ayuda local, sin marcador de paciente, precio o nota. Comprobar versión, guías publicadas y ausencia de error de página. |
| 4 | Regresión y conciliación | Build, lint, unitarias y navegador focal; API global solo si cambia servidor/contrato HTTP, DB isolation e instalación sin ejemplos solo si cambia esquema. Registrar resultados y límite de cobertura, actualizar matriz CA-228 y hacer commit local selectivo al cerrar. |

Una tarea en curso a la vez. No se presupone cambio de API, integración externa ni migración; cualquier defecto observado se corrige en el ámbito de R-228.

**Cierre S9:** 4/4 tareas comprometidas y terminadas; [CA-228](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. El asistente existente ya respetaba el contrato y no requirió modificación de producto; S9 añadió pruebas puras y de navegador para la frontera de datos. Build/lint salida 0, unitarias 509/509 y navegador final 1/1 en base aislada eliminada. El primer navegador coincidió con una carga clínica del guardado y falló 0/1 por una aserción de tráfico demasiado temprana; se corrigió la espera y dos repeticiones pasaron. API global no ejecutada porque no cambió servidor ni contrato HTTP; DB isolation e instalación sin ejemplos no ejecutadas por ausencia de migración. [Detalle](../tareas/CAPTURA-ACTIVA.md).

## S10 · lectura individual y avisos del chat (CA-240)

**Resultado funcional comprometido:** en una orden sintética con dos personas de clínica y dos de laboratorio, el mensaje del laboratorio produce avisos dirigidos a la clínica con folio y autor, sin texto; abrir el chat marca leído solo para quien lo abre. El camino inverso conserva destinatarios por persona. El evento `mensaje_enviado` tampoco contiene texto. La pantalla y la API deben coincidir sin canal externo.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Fijar contrato y línea base | Cotejar R-240, §9.9, prueba HTTP y componente; ejecutar focal API en base aislada. Registrar brecha exacta antes de cambiar producto. |
| 2 | Cerrar contrato por persona y privacidad | API aislada con dos usuarios por lado: GET sin marcar, POST de lectura individual, avisos de ambos sentidos sin texto ni destinatario del mismo lado, eventos sin texto y revocación sin fuga. Corregir solo defectos reproducidos. |
| 3 | Recorrer apertura real en pantalla | Navegador aislado con dos sesiones de laboratorio y mensaje sintético de clínica: antes de abrir, ambos tienen pendiente; abrir el chat marca solo una persona, muestra el mensaje y el aviso no expone su texto. Verificar también que el otro conserva su pendiente. |
| 4 | Regresión y aceptación | Build, lint, unitarias, focal API y navegador en arnés; API global si cambia servidor/HTTP; aislamiento e instalación sin ejemplos si hay migración. Registrar aprobadas, fallidas, omitidas y no ejecutadas; actualizar CA-240 solo con el contrato completo y hacer commit local selectivo. |

Una tarea en curso a la vez. No se presupone migración ni cambio de producto; CA-238 conserva su aceptación separada.

**Cierre S10:** 4/4 tareas comprometidas y terminadas; [CA-240](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. La API aislada prueba cuatro personas y avisos de ambos sentidos sin texto; el navegador aislado prueba dos sesiones del laboratorio y apertura individual. Build/lint salida 0, unitarias 509/509, focal API 1/1 y navegador 1/1. No cambió producto ni esquema; la API global, DB isolation e instalación sin ejemplos no se ejecutaron por alcance. Resultados fallidos previos del fixture y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S11 · hilo único y estados del chat (CA-238)

**Resultado funcional comprometido:** dentista, personal y administración de una clínica, más una persona del laboratorio, escriben y leen los mismos cuatro mensajes de un pedido enviado. Un borrador privado rechaza el chat; una orden entregada conserva lectura y rechaza escritura; otra clínica recibe 403 sin datos de la orden. No se introduce canal externo.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Contrato y línea base | Cotejar R-238, CA-238, guardas y pruebas existentes; ejecutar focal de mensajes en base aislada. Identificar la brecha exacta para los cuatro actores y estados. |
| 2 | Cuatro actores y aislamiento | API aislada: los cuatro escriben en un hilo y todos leen los cuatro; otra clínica no lee ni escribe y el rechazo no revela existencia. Corregir solo defecto reproducido. |
| 3 | Borrador, entrega y pantalla | API aislada: borrador 409 `TRANSICION_INVALIDA`, entregada 409 `ORDEN_CERRADA` con lectura intacta. Navegador aislado muestra hilo compartido y cierre sin caja de escritura. |
| 4 | Regresión y conciliación | Build, lint, unitarias y focales aisladas; API global si cambia servidor/HTTP, DB isolation e instalación si hay migración. Registrar pruebas y límites; verificar CA-238 solo si todo pasa y hacer commit local selectivo. |

Un sprint y una tarea en curso a la vez. No se presupone migración ni regla nueva de destinatarios; CA-240 conserva su cierre separado.

**Cierre S11:** 4/4 tareas terminadas; [CA-238](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. API 2/2 con cuatro actores, borrador, entrega y otra clínica; navegador 1/1 con hilo compartido y entrega en solo lectura. Build/lint salida 0 y unitarias 509/509. Tres intentos API previos fallaron por transiciones inválidas del fixture, registradas en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). Sin cambio de producto, integración ni esquema.

## S12 · aviso de pedido aceptado (CA-216)

**Resultado funcional comprometido:** aceptar por API un pedido sintético de dos trabajos emite un aviso interno con ambos trabajos para cada destinatario vigente del portal, sin duplicados al reintentar. Apagar la regla de ese tipo suprime nuevos avisos sin impedir la aceptación ni alterar otras reglas. No se envía correo ni WhatsApp.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y destinatarios | Ejecutar la focal CA-216 en base aislada; cotejar R-216, §9.9, regla y evento. Precisar lo que ya acredita y lo que falta. |
| 2 | Evento, replay y canal | API aislada: aceptación única por orden con dos trabajos en cada aviso dirigido; reintento sin duplicar, otra clínica sin aviso y regla apagada sin afectar la aceptación. Verificar que el camino no despacha canal externo. |
| 3 | Regresión y conciliación | Build, lint, unitarias y focal aislada; API global si cambia servidor/HTTP, navegador si cambia pantalla, DB isolation e instalación si hay migración. Registrar fallas, omisiones y no ejecutadas; verificar CA-216 solo con evidencia y hacer commit local selectivo. |

Una tarea en curso a la vez. No se presupone cambio de producto, integración o esquema.

**Cierre S12:** 3/3 tareas terminadas; [CA-216](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. API aislada 2/2 con aceptación de dos trabajos, destinatarios, replay, evento único y regla apagada; build/lint 0 y unitarias 509/509. Sin cambio de producto o esquema. Pruebas no ejecutadas y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S13 · normalización del paciente (CA-221)

**Resultado funcional comprometido:** el servidor trata `"   "` como vacío con `CAMPO_OBLIGATORIO` y conserva `"Ana  López"` con sus dos espacios interiores después de quitar los espacios externos. El rechazo no escribe orden.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Contrato y línea base | Cotejar R-221, V-045, validador y prueba API existente; ejecutar la focal en base aislada y fijar lo que falta. |
| 2 | Casos exactos de entrada y persistencia | API aislada: espacios solos `CAMPO_OBLIGATORIO` sin escritura; `"  Ana  López  "` guarda y devuelve `"Ana  López"` sin colapsar espacios interiores. Corregir solo fallo reproducido. |
| 3 | Regresión y conciliación | Build, lint, unitarias y focal aislada; API global si cambia servidor/HTTP, navegador si cambia pantalla, DB isolation e instalación si hay migración. Registrar resultados, actualizar CA-221 y hacer commit selectivo. |

Un sprint y una tarea en curso a la vez. No se presupone migración.


**Cierre S13:** 3/3 tareas terminadas; [CA-221](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. API aislada 4/4 prueba rechazo sin escritura y persistencia de los dos espacios interiores; build/lint 0 y unitarias 509/509. Sin cambio de producto o esquema; detalle y pruebas no ejecutadas en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S14 · acuse de envío del portal (CA-226)

**Resultado funcional comprometido:** un archivo fallido impide enviar y no produce acuse de éxito; tras recuperarlo con la misma clave, el pedido se envía una vez y el portal muestra folio, trabajos, avisos vigentes y espera de aceptación del laboratorio, sin importes para personal clínico.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y contrato | Cotejar R-226, CA-226, componente y navegador existente; ejecutar el recorrido en arnés aislado e identificar brechas concretas. |
| 2 | Recuperación y contenido del acuse | Navegador aislado: subida fallida y reintento con misma clave, botón bloqueado hasta resolver, envío una vez aun con lectura posterior fallida, acuse final con folio, trabajos, avisos y estado; sin precio en personal. Corregir solo defecto reproducido. |
| 3 | Regresión y conciliación | Build, lint y unitarias; API global si cambia servidor/HTTP, DB isolation e instalación si hay migración. Registrar resultados y límites, actualizar CA-226 y hacer commit local selectivo. |

Una tarea en curso a la vez. No se presupone migración ni cambio de producto.

**Cierre S14:** 3/3 tareas terminadas; [CA-226](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. El navegador OIDC/API/BD aislado existente pasó 1/1 con archivo fallido, recuperación, envío único y acuse completo; build/lint 0 y unitarias 509/509. No cambió producto ni prueba; detalle y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S15 · navegación y envío explícito (CA-225)

**Resultado funcional comprometido:** en captura con cambios, Enter en un campo no guarda ni envía; salir mediante navegación ofrece quedarse, descartar o guardar borrador; cerrar la pestaña pide confirmación. Los controles «Cancelar» y «Volver» que aparecen en Captura navegan o cierran su acción sin disparar comandos de envío. Las altas siguen teniendo un botón de acción explícito.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Inventario y línea base | Cotejar R-225, CA-225, función de Enter, guardas de salida y botones Cancelar/Volver; ejecutar focal pura y navegador SPA en arnés. Registrar brechas exactas. |
| 2 | Enter y botones sin envío accidental | Navegador aislado con captura sucia: pulsar Enter en campo y los controles Cancelar/Volver alcanzables; comprobar cero POST de alta/envío y estado local coherente. Corregir solo defecto reproducido. |
| 3 | Cierre de pestaña y salida con cambios | Playwright aislado: diálogo `beforeunload` al cerrar pestaña sucia y cancelarlo; navegación SPA ofrece quedarse, descartar y guardar borrador con un solo POST explícito. |
| 4 | Regresión y conciliación | Build, lint, unitarias y navegador; API global si cambia servidor/HTTP, DB isolation e instalación si hay migración. CA-225 se verifica solo si toda la matriz se observa; registrar límites, hacer commit local selectivo. |

Una tarea en curso a la vez. No se presupone migración.

**Cierre S15:** 3/4 tareas terminadas; [CA-225](CONCILIACION-CAPTURA-ORDEN.md) permanece `pendiente` porque faltó ejecutar «Cancelar» y «Volver» en navegador con captura sucia. Enter, navegación SPA y `beforeunload` tienen evidencia aislada; build/lint 0 y unitarias 509/509. La brecha se registra en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md) para otro sprint.

## S16 · mensajes de duplicados por audiencia (CA-223)

**Resultado funcional comprometido:** el rechazo de un duplicado fuera del alcance del portal y la ausencia de configuración de ventana no revelan folio, dentista, otro cliente ni nombre del laboratorio; el laboratorio conserva el detalle de su duplicado visible. No se cambia la política de duplicados.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y rutas de mensajes | Cotejar R-223/CA-223, proyección de duplicados, mensajes y pruebas actuales; registrar brechas sin auditoría general. |
| 2 | Portal fuera de alcance y sin ventana | API aislada con envíos sintéticos: comprobar mensaje y cuerpo sin identificadores ajenos, y 409 de configuración sin nombre del ámbito. Corregir solo defecto reproducido. |
| 3 | Laboratorio visible y regresión | API aislada exige detalle de orden, fecha y capturista para laboratorio autorizado; build, lint y unitarias. Conciliar CA-223 y hacer commit local selectivo. |

Una tarea en curso a la vez. Sin migración prevista.

**Cierre S16:** 3/3 tareas terminadas; [CA-223](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. API aislada 7/7, build/lint 0 y unitarias 509/509; detalle y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S17 · resultados deducidos en Captura (CA-224)

**Resultado funcional comprometido:** Removible, Fija y revisión muestran cada resultado deducido con su origen; la persona cambia dientes, ganchos, diseño bilateral, papel o fecha con motivo y el resultado se recalcula, sin campo editable para sobrescribirlo.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Inventario y línea base | Cotejar R-224/CA-224 con componentes, derivaciones y pruebas actuales; ejecutar focales puras y señalar brechas concretas de las tres pantallas. |
| 2 | Removible y Fija | Navegador aislado: cambiar entradas y verificar arcada, extensión, piezas, cantidad por gancho/pieza, papel inicial y orden de boca; ningún resultado deducido es editable. Corregir solo defecto reproducido. |
| 3 | Revisión de fecha y recargo | Navegador/API aislados: propuesta de fecha con concepto origen y recargo calculado; cambio de entrada actualiza el resultado y la fecha compromiso solo se cambia con motivo. Corregir solo defecto reproducido. |
| 4 | Regresión y conciliación | Focales, build, lint, unitarias; API global si cambia servidor/HTTP, aislamiento e instalación si hay migración. Registrar evidencia, cerrar CA-224 solo con todas las partes comprobadas y hacer commit local selectivo. |

Un sprint y una tarea en curso a la vez. No se presupone migración.

**Cierre S17:** 4/4 tareas terminadas; [CA-224](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. Navegador aislado 1/1 en odontograma y 1/1 en revisión, API global final 1560 aprobadas/3 omitidas previstas/0 fallidas, build/lint 0 y unitarias 513/513; detalle, fallos previos y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## S18 · controles de salida de Captura (CA-225)

**Resultado funcional comprometido:** los controles de retorno o cancelación alcanzables en Captura cierran su acción local, conservan la orden o sus cambios según el flujo y no crean, envían ni convierten una orden accidentalmente.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Alcance y línea base | Identificar «Cancelar» y «Volver» alcanzables con estado local modificado en los flujos de Captura y cotejar la brecha exacta de S15; probar la focal existente antes de cambiarla. |
| 2 | Recorrido de botones | Navegador aislado: abrir al menos un retorno y una cancelación con datos locales escritos; pulsar los controles y comprobar cero POST de alta, envío o conversión y estado local coherente. Corregir solo defecto reproducido. |
| 3 | Regresión y conciliación | Focales, build, lint y unitarias; API global si cambia servidor/HTTP. Actualizar CA-225 con evidencia y límites, registrar bloqueos si los hay y hacer commit local selectivo. |

Un sprint y una tarea en curso a la vez. Sin migración prevista.

**Cierre S18:** 3/3 tareas terminadas; [CA-225](CONCILIACION-CAPTURA-ORDEN.md) `verificado`. «Cancelar acción» y «Volver» con datos locales escritos en navegador aislado 1/1 cada uno, build/lint 0 y unitarias 513/513. Detalle y límites en [CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md).

## Orden por dependencia de los pendientes y secuencia provisional S19–S30 · 2026-10-15

Punto de partida comprobado con Git: rama `feat/captura-f1-validacion`, HEAD `a27366c`, índice y árbol limpios. La [matriz](CONCILIACION-CAPTURA-ORDEN.md) tiene **24 `verificado` y 220 `pendiente`**. Para ordenarlos no se abrió otra auditoría: se cruzó el estado de cada fila con el dictamen estático ya registrado en `docs/tareas/CAPTURA-TRAZABILIDAD-CA-001.md` a `-004.md` (2026-10-12/13), normalizando sus escalas: **listo** = aserción del núcleo ya existente; **parcial**; **sin aserción**; **externo** = requiere fuente, contrato o prueba real ajena al repositorio. Ese dictamen es anterior a S1–S18 y se reconfirma con una corrida fresca al abrir cada sprint; los 24 verificados no se repiten.

| Sección SPEC | Pendientes | Listo | Parcial | Sin aserción | Externo |
|---|---:|---:|---:|---:|---:|
| §11.0 cálculo | 1 | – | – | – | CA-000 |
| §11.1 actores y acceso | 28 | – | 26 | CA-010, 028 | – |
| §11.2 datos y paciente | 10 | – | 9 | CA-032 | – |
| §11.3 odontograma | 20 | – | 16 | CA-049, 051, 054, 056 | – |
| §11.4 tipos de trabajo | 31 | – | 25 | CA-064, 070, 081, 085, 087, 089 | – |
| §11.5 precio | 33 | – | 33 | – | – |
| §11.6 fechas y urgencia | 14 | – | 12 | CA-129, 131 | – |
| §11.7 elementos y pruebas | 12 | – | 10 | CA-141 | CA-143 |
| §11.8 archivos y exocad | 12 | – | 7 | – | CA-150, 151, 154, 156, 157 |
| §11.9 estados y versiones | 30 | CA-160, 163, 183, 184 | 24 | – | CA-175, 178 |
| §11.10 cancelación y duplicados | 22 | CA-198 | 19 | CA-206 | CA-195 |
| §11.11 bitácora y chat | 3 | – | 3 | – | – |
| §11.12 validaciones | 4 | CA-219 | 3 | – | – |

**Regla de orden.** (1) Primero las filas *listas*, porque solo exigen corrida fresca y cotejo del dado/cuando/entonces. (2) Después la cadena de dependencias de la SPEC: acceso y contexto (§11.1) → datos de la orden (§11.2) → odontograma (§11.3) → tipos de trabajo (§11.4) → precio (§11.5) → fechas (§11.6) → elementos, pruebas y archivos (§11.7–8) → estados y cancelación (§11.9–10) → bitácora y validaciones restantes. (3) Dentro de cada sección, las filas *sin aserción* se tratan antes que las parciales de su mismo tema, porque pueden esconder producto faltante. (4) Las diez filas *externas* quedan fuera de la cola hasta que llegue su fuente o contrato (siete fuentes clínicas de CA-000, R-143, exocad real, DEC-CAP-88/Inventarios); en §11.4–5 se excluye además cualquier caso que dependa de esas siete fuentes clínicas.

| Sprint | Resultado observable provisional | Filas objetivo |
|---|---|---|
| **S19** | Seis filas listas conciliadas con corrida fresca | CA-160, 163, 183, 184, 198, 219 |
| S20 | Palabras ambiguas y altas de cuenta del portal | CA-010, CA-028 (sin aserción, §11.1) |
| S21 | Contexto y autoridad sin mezcla de facultades | CA-011, 012, 013 y vecinas parciales de §11.1 |
| S22 | Datos de la orden y paciente | CA-032 y parciales de §11.2 |
| S23 | Acciones del odontograma sin aserción | CA-049, 051, 054, 056 |
| S24 | Tipos de trabajo sin aserción (I) | CA-064, 070, 081 |
| S25 | Tipos de trabajo sin aserción (II) | CA-085, 087, 089 |
| S26 | Precio: primer lote de parciales desbloqueados | por fijar al abrir S26 (§11.5 sin fuentes CA-000) |
| S27 | Fechas y urgencia sin aserción | CA-129, 131 y vecinas de §11.6 |
| S28 | Elementos y pruebas | CA-141 y parciales de §11.7 sin R-143 |
| S29 | Archivos no exocad | parciales de §11.8 fuera de CA-150–157 |
| S30 | Cancelación y duplicados sin aserción | CA-206 y vecinas de §11.10 sin CA-195 |

La tabla es provisional: cada sprint fija sus 3–5 tareas al iniciarse con evidencia fresca y puede adelantar o partir un lote, sin convertir una decisión pendiente en regla. Aun completa, S30 no cierra las 220 filas: las parciales restantes de cada sección permanecen en su backlog y la aceptación final sigue en la fase 5.

## S19 · conciliar las filas con aserción existente (CA-160, 163, 183, 184, 198, 219)

**Resultado comprometido:** con la corrida fresca de las pruebas ya citadas en la trazabilidad, cada una de las seis filas queda `verificado` si sus aserciones reproducen todo el dado/cuando/entonces de §11.9, §11.10 o §11.12; si falta una condición, la fila conserva `pendiente` con la brecha exacta, y solo se completa la prueba o el producto cuando la brecha es pequeña y está dentro de la misma regla.

| Orden | Tarea pequeña | Prueba y condición de cierre |
|---|---|---|
| 1 | Línea base y cotejo | Ejecutar en el arnés aislado, con caso propio, las focales citadas para las seis filas; comparar cada aserción con la fila de la SPEC y registrar por fila qué parte queda acreditada y qué falta. |
| 2 | Altas y borradores (CA-160, CA-163) | Cuatro maneras de guardar el alta con y sin permisos; borrador invisible al otro lado, fuera de duplicados, sin folio ni demanda, descartar/restaurar sin motivo y registrados, folio al enviar. Completar solo aserciones faltantes reproducidas. |
| 3 | Indicadores, estado por trabajo y descancelación (CA-183, 184, 198) | Prueba enviada y entrega parcial como indicadores sin cambiar estado; cada trabajo con estado, urgencia y compromiso; descancelación agregada sin borrar ni modificar la cancelación. |
| 4 | Avisos con motivo (CA-219) | 422 `AVISO_SIN_MOTIVO` con la lista; con motivo se guarda y devuelve avisos vigentes; la sugerencia no cambia datos. |
| 5 | Regresión y conciliación | Build, lint y unitarias; API global solo si cambia servidor/HTTP; navegador si cambia pantalla; DB isolation e instalación sin ejemplos si hay migración. Actualizar las seis filas, registrar aprobadas/fallidas/omitidas/no ejecutadas y hacer commit local selectivo. |

Un sprint y una tarea en curso a la vez. No se prevé migración. Las filas externas CA-175/178/195 de las mismas secciones no entran.

### Cierre S19 · 2026-10-15 · 5/5
Cinco filas a **verificado** (CA-160, 183, 184, 198, 219); CA-163 queda **pendiente** solo por la demanda de material al
aceptar (R-178, externa). Cambio de producto: la pantalla de Captura muestra estado, urgencia y compromiso de cada trabajo
(CA-184). Sin migración ni cambio de API. Regresión: build/lint 0, unitarias 513/513, `test:api` 48 grupos 1564/1567
(3 Playwright omitidas por `--sin-servidores`), navegador focal 1/1. Detalle en el corte de cierre de
[CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). Siguiente según la secuencia provisional: S20 (CA-010, CA-028), por definir.

## S20 · términos calificados y altas del portal (CA-010, CA-028) · 2026-10-15
Filas de §11.1 sin aserción. Ejecución con subagentes Sonnet (exploradores y ejecutores), cada uno con sus archivos y su
`--caso` (`s20t*`); una sola tarea en curso por responsable y S20 como único sprint activo.
1. **Línea base y cotejo.** Mapear fuentes de texto visibles de Captura y el comando de usuarios del portal; anotar lo ya
   afirmado y las brechas exactas de cada fila.
2. **CA-010.** Prueba que recorre los textos visibles de Captura (pantallas, ayuda, mensajes, hoja) y rechaza «pilar»,
   «revisión», «cuenta» de acceso y «sede» de clínica a secas; corregir solo los textos que la violen.
3. **CA-028.** Pruebas del comando del laboratorio: alta con rol, suspensión y baja con motivo en la bitácora; personal
   restringido a dentistas o sucursales; rechazo de permiso interno y de economía; el administrador de la clínica solo
   solicita. Si falta una capa de producto, se detalla antes de construirla; sin decisiones de negocio nuevas.
4. **Regresión y conciliación.** Build/lint/unitarias; `test:api` si cambia servidor; navegador si cambia pantalla;
   aislamiento de base e instalación si hay migración; actualizar las dos filas; commit local selectivo.

### Cierre S20 · 2026-10-15 · 4/4
CA-010 y CA-028 a **verificado**. Cambios de producto solo de texto: 33 textos de Captura calificados según R-10; por
decisión de David se quitaron «requiere revisión» del enlace no disponible y el saldo y la columna «en revisión» del estado
de cuenta del portal, y la SPEC retiró el nombre de estado «En revisión» («Por aceptar»). Sin migración ni cambio de API.
Regresión: build/lint 0, unitarias 515/515; `test:api` completo por grupos: los 47 aislados verdes salvo `api_lecturas`,
que falló una vez con timeout SQL 57014 bajo la carga del clúster de escala de otra sesión y pasó 9/9 al repetirlo sin
carga; grupo `api` 1368/1368; 3 Playwright omitidas por `--sin-servidores`. Navegador focal del texto verde y
`captura-s2a-cuenta` 1/1. `captura-s2-permisos` arrastraba una expresión de S17 («Urgencia calculada»): corregida, 1/1.
Adelanto de S21 (OK de David): `captura-estado-recuperacion` fallaba desde que nació (6251f9d) porque sembraba un contexto
`lab_staff` sin `capture_duty`; corregida la siembra, 1/1. Detalle en
[CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). Siguiente según la secuencia provisional: S21, por definir.

## S21 · contexto y autoridad sin mezcla de facultades (CA-011, CA-012, CA-013) · 2026-10-15
Filas de §11.1 con aserción parcial según el dictamen previo; se reconfirman con corrida fresca. Subagentes Sonnet con sus
archivos y `--caso` (`s21t*`); una tarea en curso y S21 como único sprint activo. Las vecinas parciales de §11.1 quedan en
su backlog: entran en otro sprint si la línea base muestra que comparten prueba sin crecer el lote.
1. **Prueba de navegador `captura-estado-recuperacion`** (adelantada con OK de David). Hecha: sembraba un contexto
   `lab_staff` sin `capture_duty`; corregida la siembra, 1/1 (commit `6f6b479`).
2. **Línea base y cotejo.** Corrida fresca de las pruebas existentes de contexto, acceso y campos no permitidos; anotar por
   fila qué parte del dado/cuando/entonces ya se afirma y la brecha exacta.
3. **CA-011 y CA-013 (V-086).** Un usuario con contexto de recepción y otro de clínica: el pedido con el contexto de la
   clínica toma cliente y dentista del contexto y rechaza `rol`, `customer_id`, `dentist_id` con 400 `CAMPO_NO_PERMITIDO`;
   en un pedido de Guarda se rechazan `precio`, `descuento`, `porcentaje_urgencia`, `fecha_compromiso`, `fecha_recepcion`,
   `nota_interna` y campos de Removible con el nombre del campo, sin guardar nada; una edición válida no cambia estado,
   cliente, aceptación ni importe congelado.
4. **CA-012 (V-001 a V-004).** Detalle de una orden de la clínica B pedido por la clínica A: 401 sin sesión, 403 sin
   permiso sin revelar existencia, 400 con parámetro inválido; nunca 404 antes de 403 y ningún mensaje nombra orden,
   dentista ni cliente ajenos. Si falta una capa de producto, se detalla antes de construirla.
5. **Regresión y conciliación.** Build/lint/unitarias; `test:api` si cambia servidor; navegador si cambia pantalla;
   actualizar las tres filas; commit local selectivo.

### Cierre S21 · 2026-10-15 · 5/5
CA-011, CA-012 y CA-013 a **verificado** con `captura-s21-autoridad.test.js` (4 pruebas). Cambio de producto: el rechazo
de `header.received_at` desde el portal nombra el campo (`CAMPO_NO_PERMITIDO`, V-086). CA-012: con permiso, una orden de
otra clínica responde 404 igual que una inexistente, conforme a V-004. Regresión: build/lint 0, unitarias 515/515,
`test:api` 48 grupos 1574/1577 (3 Playwright omitidas por `--sin-servidores`), focal 16/16. Sin migración. Detalle en
[CAPTURA-ACTIVA](../tareas/CAPTURA-ACTIVA.md). Siguiente: S22 (§11.2).

## S22 · datos de la orden y paciente (§11.2, CA-029 a CA-038) · 2026-10-15
Línea base de solo lectura en CAPTURA-ACTIVA (el dictamen previo quedó viejo: CA-032 ya tenía aserciones). CA-031 entra
tras la decisión de David del mismo día. Cuatro ejecutores Sonnet en paralelo, cada uno con un archivo nuevo propio y su
`--caso` (`s22t1_*` a `s22t4_*`), sin tocar producto: si una aserción de la SPEC falla, se informa y se decide antes de
construir.
1. **Textos y límites (CA-036, 037, 038).** Instrucciones editadas y vaciadas dejan versión con autor y motivo; nota
   interna y observaciones de devolución: 4 000 se guarda, 4 001 se rechaza con `TEXTO_DEMASIADO_LARGO`; la nota no
   aparece en la orden, la lista ni la historia del portal.
2. **Folio (CA-035).** Descartar un borrador no consume folio; el folio externo se rechaza con `CAMPO_NO_PERMITIDO`.
3. **Quién y para quién (CA-030, 031, 032, 033).** Pedido del portal con autor, contexto, quien envía, cliente,
   sucursal, dentista, canal y hora del servidor; la sucursal enviada no cambia si después cambia el vínculo; sin
   dentista 400 › `CAMPO_OBLIGATORIO` sin guardar; alta rápida sin usuario; ninguna cédula.
4. **Paciente y trabajos (CA-029, 034).** CASO-057 con dos trabajos; editar uno no cambia el otro; `quantity` del trabajo
   no cobra; llave del paciente comparable entre dentistas.
5. **Regresión y conciliación.**

### Cierre de S22 · 2026-10-15
5/5. CA-029, 030, 031, 033, 034, 036, 037 y 038 verificadas; CA-032 y CA-035 parciales (aviso de parecido y «ninguna
pantalla pide folio externo» solo se prueban en navegador). Cambios de producto: devolución de 2 001–4 000 caracteres
ya no da 503; textos literales de V-033 y V-355; CA-031 responde 400 `CAMPO_OBLIGATORIO` (decisión de David). Regresión:
build 0, lint 0, unitarias 515/515, `test:api` 49 grupos, 1 589 aprobadas, 0 fallidas, 3 omitidas (Playwright en
`--sin-servidores`). Siguiente: S23 (§11.3, CA-049, 051, 054, 056).


## S23 · acciones del odontograma (§11.3, CA-049, 051, 054, 056) · 2026-10-15
Línea base en CAPTURA-ACTIVA: las cuatro son parciales. Cuatro ejecutores Sonnet en paralelo, archivos propios y
`--caso` `s23t1_*` a `s23t4_*`. V-127 y V-129 fijan texto literal: se alinea el producto.
1. **CA-056 en shared.** Mensaje V-129 en `shared/captura-odontograma.mjs` y unitaria nueva: cofia o corona completa en
   el pilar 35 válidas; en póntico y unidad `ATRIBUTO_NO_APLICA` con el texto de V-129; valor fuera del catálogo.
2. **CA-056 por API.** Cofia en el pilar no cambia la cotización; cofia en póntico 422 `ATRIBUTO_NO_APLICA` sin guardar.
3. **CA-051 y CA-054.** Aviso V-127 literal en `OdontogramaCaptura.jsx` (con su e2e); unitaria nueva: rechazos
   informados por rango, cuadrante, arcada y todos; copiar deja el 13 ausente y copia tipo de póntico y de pilar.
4. **CA-049.** Cambiar lo ya guardado crea versión nueva y la anterior queda en la historia; aclarar «quitar una
   estructura» contra la SPEC y cubrirlo o dejar el hueco escrito.
5. **Regresión y conciliación.**

### Cierre de S23 · 2026-10-15
5/5. CA-051, 054 y 056 verificadas; CA-049 parcial («quitar una estructura» sin acción propia y sin definición en la
SPEC). Producto: textos V-127 (aplicar y copiar) y V-129 (tipo de pilar) literales. Regresión: build 0, lint 0,
unitarias 525/525, e2e del odontograma con servidores 1/1, `test:api` 49 grupos 1 592 aprobadas, 0 fallidas, 3 omitidas.
La primera corrida de `test:api` cortó en `api_lecturas` por tiempo agotado de consulta bajo carga (503); sola pasó 9/9 y
la corrida completa repetida quedó verde.

## Secuencia por sección S24–S47 y agentes por sprint · 2026-10-15
David: «de acuerdo» con armar los sprints por sección completa, y pidió fijar cuántos agentes usar por sprint. Esta
tabla sustituye a la provisional S24–S30. Conteos de la matriz al cerrar S23: unos 196 `pendiente`, de los cuales unos
10 son externos (CA-000, 143, 150, 151, 154, 156, 157, 175, 178, 195) y no entran en sprints hasta tener el dato o la
decisión. Cada sprint toma de 7 a 10 filas de una sola sección. Si la línea base muestra más trabajo de producto, se parte.

| Sprint | Sección | Filas |
|---|---|---:|
| S24 | §11.4 tipos de trabajo (I): CA-064, 070, 081 y vecinas | 8 |
| S25–S27 | §11.4 tipos de trabajo (II–IV), con CA-085, 087, 089 | 23 |
| S28–S30 | §11.1 actores y acceso, parciales restantes | 23 |
| S31–S32 | §11.3 odontograma, parciales restantes | 16 |
| S33–S36 | §11.5 precio, sin fuentes de CA-000 | 33 |
| S37–S38 | §11.6 fechas y urgencia | 14 |
| S39–S40 | §11.7 elementos y pruebas, sin CA-143 | 11 |
| S41 | §11.8 archivos, fuera de CA-150 a 157 | 7 |
| S42–S44 | §11.9 estados y versiones, sin CA-175 y 178 | 25 |
| S45–S46 | §11.10 cancelación y duplicados, sin CA-195 | 19 |
| S47 | §11.11, §11.12 y filas sueltas | ≈12 |

**Agentes por sprint (todos Sonnet).**
- 1 explorador hace la línea base del sprint siguiente, solo leyendo, mientras corre la regresión del actual.
- De 4 a 5 ejecutores en paralelo, uno por tarea y archivo propio, cada uno con su `--caso` en el arnés. En §11.5 son 5.
- La regresión es una sola corrida secuencial, que hace la sesión principal o 1 verificador.
- En total, de 6 a 7 agentes por sprint. No más de 5 a la vez con el arnés: con más carga aparecen tiempos agotados
  ajenos al cambio (`lecturas` en S23).
- Las decisiones de producto y los textos de la SPEC los resuelve la sesión principal.

### Cierre de S24 · 2026-10-15
CA-059, 060, 063, 070, 074 y 081 verificadas; CA-064 y 071 parciales (etiquetas clínicas duplicadas entre editor y
hoja; «la pantalla propone dos prótesis»). Producto alineado a la SPEC: V-170, V-171, V-175, V-105, «concepto
desactivado», 409 `CONFIGURACION_PENDIENTE` de V-172 en la guarda sin arcadas, nombres de tipos de R-60. Regresión: build
0, lint 0, unitarias 536/536, e2e de ambas arcadas y odontograma 2/2 (la primera corrida falló por un texto viejo en el
e2e, corregido), `test:api` 49 grupos 1 610 aprobadas, 0 fallidas, 3 omitidas. El texto de V-105 se cambió después de esa
corrida; ninguna prueba de API afirma ese mensaje y las unitarias y el lint se repitieron en verde.


## S25 · tipos de trabajo (II) · CA-061, 062, 065, 066, 067, 068, 069, 075 · 2026-10-15
Línea base en CAPTURA-ACTIVA. Cinco ejecutores Sonnet, `--caso` `s25t1_*` a `s25t5_*`, archivos de producto sin cruce.
1. **CA-061** cambio de tipo: V-073 y V-078 literales, lista de lo descartado, deshacer y bloqueo tras enviar
   (`CapturaOrdenPage.jsx`, `captura-declaraciones.mjs`, `dominio/captura-ordenes.js`).
2. **CA-062** aviso de nombre repetido en el alta del catálogo (V-357) y helper normalizado «está en {tipo}». El
   umbral de nombre parecido no tiene valor en la SPEC: queda sin valor de fábrica y como decisión de David.
3. **CA-066 y 067** `TRABAJO_SIN_DIENTES` (V-140), V-147, avisos de puente y V-092 (`captura-odontograma.mjs`,
   `captura-cobro.mjs`).
4. **CA-065, 068 y 069** pruebas de cotización por tipo (solo pruebas; semillas si falta un concepto de ejemplo).
5. **CA-075** celda inactiva: detalle en `ACEPTACION_INCOMPLETA`, activación con versión nueva y permiso (V-155,
   V-156), componente de aviso nuevo, sin editar la página.

### Cierre de S25 · 2026-10-15
CA-066, 068 y 069 verificadas; CA-061, 062, 065, 067 y 075 parciales con el hueco escrito en la matriz. Producto alineado
a la SPEC: V-073, V-078, V-140, V-147, V-120 a V-125, V-155, V-357; búsqueda «está en {tipo}» y aviso de celda inactiva
montados en el editor. Ajustes de regresión: el contrato de mensajes clínicos admite `deduccion` (sin ella la creación
devolvía `RESULTADO_ILEGIBLE`); `captura-s25-ca062-alta` y `captura-s25-ca061-tipo` van en grupos aislados porque
cambian un ajuste compartido o necesitan un tipo sin conceptos; dos expresiones del e2e de odontograma siguen el texto
nuevo de confirmación. Regresión: build 0, lint 0, unitarias 560/560, e2e 2/2, `test:api` 51 grupos 1 629 aprobadas,
0 fallidas, 5 omitidas (3 Playwright sin servidores y 2 fuentes externas).


## S26 · removible y extras · CA-072, 076, 077, 078, 079, 080 · 2026-10-15
Línea base en CAPTURA-ACTIVA. El conector mayor no se construye: la SPEC no fija su forma de datos y su obligatoriedad es
ORD-01; CA-072 y la parte de CA-079 que depende de él (V-160, V-358) quedan como decisión. Cuatro ejecutores Sonnet,
`--caso` `s26t1_*` a `s26t4_*`, con archivos propios:
1. V-163 y V-176 literales (`shared/captura-odontograma.mjs` y las pruebas que fijan el texto viejo).
2. Cobro de ganchos sobre `pilar_removible` y ganchos incluidos de la celda (`shared/captura-cobro.mjs`,
   `captura-cotizacion-registro.js`); CA-076 de punta a punta.
3. V-162 con el ajuste `captura.removible.mostrar_aviso_unilateral` (`captura-deducciones.js` y sus llamadores;
   `capturaSecciones.js`).
4. Pruebas de CA-077, CA-078 y CA-080 (solo pruebas).

### Cierre de S26 · 2026-10-15
CA-077 verificada; CA-072, 076, 078, 079 y 080 parciales con el hueco escrito. Producto: V-163 y V-176 literales; el
gancho se cobra por los `pilar_removible` marcados (también en el número de V-163) y descuenta los incluidos de la celda;
V-162 conectado a su ajuste. Grupos aislados nuevos: `captura-s26-ca079-unilateral` (ajuste de removible) y
`captura-s26-ca077-080` (política de precio por segmento). Regresión: build 0, lint 0, unitarias 568/568, e2e 2/2,
`test:api` 53 grupos 1 645 aprobadas, 0 fallidas, 5 omitidas, 1 `todo` (fórmula por línea de R-80).
**Sustituida por C1 (David, 2026-11-09):** los segmentos ya no cotizan ni se configuran; la política de precio por segmento de esa tanda queda como historial.


## S27 · guardas, ortodoncia y servicios · CA-082–085, 087–089 · 2026-10-15
Línea base en CAPTURA-ACTIVA. CA-086 ya verificada. Cuatro ejecutores Sonnet, `--caso` `s27t1_*` a `s27t4_*`:
1. Validador compartido (`shared/captura-odontograma.mjs`): V-173 `DIENTE_DE_OTRA_ARCADA`, V-177, V-178
   `EXTRA_FUERA_DE_LINEA`, V-182 y V-183 literales; la prueba de CA-085 sigue el código de la SPEC.
2. Odontograma de guarda (`OdontogramaCaptura.jsx` y un `.mjs` nuevo): V-174 y solo la arcada de la guarda.
3. Ortodoncia sin aparatos: V-185 [L] y [C] en servidor y pantalla (`CapturaOrdenPage.jsx`, declaraciones).
4. Pruebas de CA-083, 084, 088 y 089 (solo pruebas).

### Cierre de S27 · 2026-10-15 · 4/4 tareas
- Verificado: CA-083, 084, 085, 087, 088. Parcial: CA-082 (texto de «arcada distinta» no dado; sin navegador de la
  sugerencia), CA-089 (guarda entregada como `test.todo`).
- Producto: V-173/V-177/V-178/V-182/V-183 literales en el validador; odontograma de guarda con solo su arcada y V-174;
  V-185 sustituye a V-078 en ortodoncia. Corregido un defecto real de R-84: una opción técnica configurada por el
  laboratorio respondía 503 porque el contrato enviaba `other:null` al disparador de 147.
- Pruebas desactualizadas corregidas: `captura-ortodoncia-catalogo.e2e.mjs` creaba un contexto de recepción sin
  `capture_duty`; `captura-textos.test.mjs` leía el esquema técnico antes de la transformación.
- Grupos aislados nuevos: `api_s27_v185`, `api_s27_guardas_servicios`.
- Regresión (`/private/tmp/captura-s27`): build y lint 0; unitarias 580/580; navegador 4/4 (ambas arcadas, acciones del
  odontograma, ortodoncia, servicio existente); `test:api` 55 grupos, 1 662 aprobadas, 0 fallidas, 5 omitidas, 2 `todo`.
- Decisiones para David: concepto de guarda con una sola cobertura; texto V-174 para arcada distinta; literal de
  R-87/CA-087 frente a V-185; código del rechazo de Servicios sin líneas.

## S28 · cotización, listas y descuentos · CA-090–105, 235 · 2026-10-15
Línea base: el motor ya cubre aritmética y códigos; faltan textos V-077 y V-080–084, V-319, desglose en pantalla,
señales de revisión en catálogo y segmentos, y pruebas por API. Cuatro tareas (`--caso s28t1_*` a `s28t4_*`):
1. Textos de cotización (`shared/captura-textos-cotizacion.mjs`, motor y avisos de cambio).
2. Pruebas de cotejo CA-092–095 y 098 (solo pruebas).
3. Desglose y panel «¿Cómo se calcula?» (después de 1).
4. Catálogo y segmentos: precio por revisar, señales y clientes afectados (grupo aislado; migración nueva si hace falta).
   **Sustituida por C1 (David, 2026-11-09):** la parte de segmentos de esta tarea ya no rige.

### Cierre de S28 · 2026-10-15 · 4/4 tareas
- Verificado: CA-091, 092, 093, 095, 097, 098, 099, 100, 101, 102, 105, 235. Parcial: CA-090 (formato de importes y orden
  de dientes por decidir), 094 (variante de conectores), 096 (listas explícitas 93/26 no están en el repositorio),
  103 (el motor no emite V-081), 104 (bitácora quién/cuándo por API).
- Producto: textos V-077, V-080–084 y V-319 (`shared/captura-textos-cotizacion.mjs`); desglose con orígenes literales,
  «incluido en», «$0.00 · sin cargo», «faltan precios» y panel «¿Cómo se calcula?»; aceptación con V-080; migración 172
  (precios «por revisar», con registro de Salud); excepciones de segmento por revisar y clientes afectados al desactivar
  (Sustituida por C1 (David, 2026-11-09):** los segmentos y sus excepciones ya no existen).
- Corregido en integración: la migración 172 nacía sin los disparadores de Salud (4 fallas de Salud); dos `todo` de
  cotejo eran falsos (1.5 ya da `CANTIDAD_INVALIDA`; `PRUEBA_CON_PRECIO` no es error de orden según la SPEC).
- Intermitente ajeno: `lecturas.test.js` «registro de eventos» (statement timeout en `/produccion/eventos`) falla
  también en el commit de S27; área de rendimiento de Producción (P7). No se tocó.
- Regresión (`/private/tmp/captura-s28`): build y lint 0; unitarias 595/595; navegador 7/7; `test:api` 57 grupos,
  1 690 aprobadas, 0 fallidas, 5 omitidas, 3 `todo` (corrida completa sin cortar en la intermitente).
- Decisiones para David: textos de las señales «por revisar» en Configuración; importes `$450.00` frente a `$450`;
  «al peso»/«al centavo»; «pilar» frente a «pilar de puente» en §10.8 (glosario DP24); código
  `ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES`; textos de «sin cargo», ajuste y repetición sin motivo (la SPEC no los da).

## S29 · ajustes, urgencia, congelamiento y fechas · CA-106–122, 233, 237 · 2026-10-15
Línea base: el motor y el registro cubren casi toda la aritmética; faltan textos de urgencia y descuento del dentista,
lista de cambios V-318 en el portal, `MOTIVO_REQUERIDO` del ajuste, códigos y ventana de fechas. Cuatro tareas en
paralelo con archivos exclusivos (`--caso s29t1_*` a `s29t4_*`):
1. Textos de cotización en pantalla (CA-107, 109, 114): `shared/captura-textos-cotizacion.mjs`, `cotizacion-ui.mjs`.
2. API comercial y portal (CA-106, 111, 116, 120, 233): `captura-comercial.js`, `captura-portal-cotizacion.js`.
3. Fechas de punta a punta (CA-121, 122, 237): `shared/captura-fechas.mjs`, `captura-ordenes.js`, pantalla.
4. Cotejo por API (CA-108, 110, 112, 113, 115, 117, 118, 119), solo pruebas, grupo aislado.

### Cierre de S29 · 2026-10-15 · 4/4 tareas
- Verificado: CA-106, 107, 108, 109, 110, 111, 112, 116, 117, 118, 119, 120, 122. Parcial: CA-113 (revisor sin
  economía y vista lado a lado), 114 (versión del concepto y columnas «Trabajo»/«Repetición» de §10.15), 115 (línea
  nueva con precio vigente), 233 (borrador del independiente y pedido del personal), 121 (pantallas heredadas fuera de
  captura; no hay exportación propia), 237 (prueba de navegador de la ventana y respuesta por trabajo al aceptar).
- Producto: «Descuento del dentista x % sobre $s» y «Urgencia p % sobre $b = $r»; ajuste sin motivo 422
  `MOTIVO_REQUERIDO`; urgencia con `order_events` y `audit_entries`; 409 `COTIZACION_CAMBIO` con la lista V-318; tres
  nombres de fecha y «Sin fecha»; `FECHA_DESEADA_PASADA` (V-050), V-328 y V-329; ventana «Fecha deseada por trabajo».
- Corregido en integración: «Compromiso:» → «Fecha compromiso:» en el estado por trabajo; la prueba CA-116 daba
  economía al personal y luego afirmaba que no recibía aviso (ahora sin economía y acotada a su contexto); el
  dato de una prueba de navegador creaba un trabajo único con fecha propia, que V-329 ahora prohíbe.
- Regresión (`/private/tmp/captura-s29`): build y lint 0; unitarias 603/603; navegador 6/6; `test:api` 59 grupos,
  1 713 aprobadas, 0 fallidas, 5 omitidas, 3 `todo` (grupo `api` repetido tras la corrección: 1 441/1 441;
  `lecturas` pasó en esta corrida).
- Grupos aislados nuevos: `api_s29_cotejo` (modo de incorporación) y `api_s29_config_pendiente` (ajustes compartidos).
- Decisiones para David: formato de `{lista}` en V-318 y decimales («1,100.00 → 1,150.00» frente a «1,100 → 1,150»);
  separador del monto en el descuento del dentista; texto visible de la versión del concepto; origen del precio de
  CA-099 («segmento (regla): …»; sustituida por C1, David 2026-11-09: solo «lista», «especial» y «sin precio») frente a §10.15
  («Segmento {nombre}: {regla}», «Precio especial»); si las pantallas
  heredadas (Órdenes, impresión, Resumen) adoptan los tres nombres de fecha.

## S30 · recepción, propuesta, compromiso, motivos y urgencia · CA-123–131, 234, 236 · 2026-10-15
Línea base: calendario, propuesta y autor de la urgencia ya existen; faltan `AVISO_SIN_MOTIVO` (V-056/057), textos
V-055/060/061/062/087/320, motivo opcional salvo «Otro», `MOTIVO_FUERA_DE_LISTA` en el descuento, subcódigo
`URGENCIA_SIN_PORCENTAJE` en la aceptación, avisos de urgencia y compromiso, y urgencia/puntualidad por trabajo en
Destajo, Inteligencia y Dentistas. El contenido de la lista de motivos (R-236) es dato de David: no se siembra.
1. Validador de compromiso y motivos (CA-123, 127, 236): `shared/captura-fechas.mjs`, `captura-ajustes-administrativos.js`.
2. Urgencia en aceptación, cotización y descuento (CA-130, 234, 236): `captura-revision.js`, `dominio/captura-comercial.js`.
3. Destajo y puntualidad por trabajo (CA-128, 131): `destajo.js`, `inteligencia*.js`, `dentistas.js`.
4. Cotejo por API (CA-124, 125, 126, 127, 129, 130), solo pruebas, grupo aislado si toca calendario o catálogo.

### Cierre de S30 · 2026-10-15 · 5/5 tareas
- Verificado: CA-124, 125, 128, 129. Parcial: CA-123 (recepción automática del pedido solo digital, V-330), 126
  (`/revision` sin el aviso «Falta registrar la recepción»), 127 (aviso a la clínica, V-330), 130 (aviso a quien ve
  importes, V-320 en pantalla), 131 (término de la visita repetida), 234 (aviso a la clínica; orden en Producción),
  236 (contenido de las listas de motivos: dato de David).
- Producto: validador de compromiso con `AVISO_SIN_MOTIVO`, `FECHA_COMPROMISO_PASADA`, V-054–057, 060–062, 327 con
  texto literal y contexto; motivo de lista sin texto (migración 174); `MOTIVO_FUERA_DE_LISTA` en el descuento;
  `ACEPTACION_INCOMPLETA › URGENCIA_SIN_PORCENTAJE` con V-087; V-088, V-089; quitar la urgencia vacía el % con
  auditoría; Destajo con urgencia por trabajo (migración 173); puntualidad por trabajo en Inteligencia y Dentistas.
- Quinta tarea añadida en integración para los huecos de T1/T2 (migración 174, contexto de textos, alta directa con
  `FECHA_COMPROMISO_PASADA`, vaciar el % al quitar la urgencia). La limpieza del cotejo borraba el permiso
  `catalogo.gestionar` de todo el usuario: ahora solo la fila que crea.
- Grupos aislados nuevos: `api_s30_cotejo`, `api_s30_cotejo_ajustes` (calendario, catálogo, plazos) y `api_s30_cierre`
  (motivo de lista sembrado en la tabla global).
- Regresión (`/private/tmp/captura-s30`): build y lint 0; unitarias 610/610; navegador 4/4; instalación real
  (`--instalar`, migraciones 173–174) 2/2; `test:api` 62 grupos, 1 751 aprobadas, 0 fallidas, 5 omitidas, 4 `todo`.
- Decisiones para David: contenido inicial de las listas de motivos (R-236); término para la «visita repetida» en
  Destajo (R-131); S-43/V-089 piden «400 › FORMATO_INVALIDO» y la API responde `DATOS_INVALIDOS` con subcódigo
  `FORMATO_INVALIDO` (patrón de las demás rutas).

## S31 · elementos enviados, pruebas y archivos · CA-132–142, 144, 147, 148 · 2026-10-15
Línea base: la lógica existe; faltan los textos literales (V-035, 179, 200, 201, 208, 210, 212, 214, 315, 321,
331–336, 338–340), 422 `MOTIVO_REQUERIDO` al reclasificar o retirar archivos (hoy 400), los tiempos con el dentista y
en el laboratorio (CA-139) y cotejo por API. Sin migración. CA-143 sigue externo.
1. Elementos (CA-132, 133, 135): `captura-elementos.js`, `ElementosCaptura.jsx`.
2. Pruebas: textos y tiempos (CA-136, 139, 140): `captura-pruebas*.js`, `shared/captura-pruebas.mjs`.
3. Archivos (CA-144, 147, 148): `shared/captura-adjuntos.mjs`, `captura-adjuntos.js`, `archivos.js`.
4. Cotejo por API (CA-133, 134, 137, 138, 141, 142), solo pruebas, grupo aislado.

### Cierre de S31 · 2026-10-15 · 4/4 tareas
- Verificado: CA-134, 135, 137, 138, 140, 141, 142, 147, 148. Parcial: CA-132 («Otro» vacío en el alta por esquema;
  V-203 [C] en el alta del laboratorio), 133 (V-292 frente a `ELEMENTO_REQUERIDO`), 136 (formato V-230, redacción
  V-235), 139 (etiqueta de los tiempos), 144 (V-208/210 en el alta directa, V-212 en `CapturaOrdenPage.jsx`). CA-143
  externo.
- Producto: textos de elementos en `shared/captura-textos-elementos.mjs` (V-037, 179 por tipo, 200–203, 338–340); V-338
  422 también en la edición nativa; V-252 usa el texto de aceptación; textos de pruebas en
  `shared/captura-textos-pruebas.mjs` y tiempos con el dentista y en el laboratorio; archivos con 422
  `MOTIVO_REQUERIDO` (V-214, V-321), V-315, V-035, V-208, V-210, V-212. Sin migración.
- Integración: el retiro sin motivo de archivos que no son de orden (Destajo) vuelve a 400 `DATOS_INVALIDOS`; la prueba
  de CA-140 ahora exige que el dentista apruebe (200) y compara el acceso a otros trabajos antes y después.
- Grupos aislados nuevos: `api_s31_cotejo`, `api_s31_pruebas` (`ordenes.pruebas`), `api_s31_elementos` (catálogo de
  elementos).
- Regresión (`/private/tmp/captura-s31`): build y lint 0; unitarias 614/614; navegador 3/3; API 65 grupos, 1 778
  aprobadas, 2 fallidas, 5 omitidas, 4 todo. Fallas: `lecturas` «registro de eventos» (intermitente conocida, pasa
  aislada) y Destajo (retiro 400 → corregido; grupo `api` repetido: 1 458/0, `api2.log`).
- Decisiones nuevas: V-230 formato, V-235 redacción, V-233 sin texto para `cancelada`, etiqueta de tiempos de prueba,
  V-292 frente a `ELEMENTO_REQUERIDO`, texto de restaurar sin motivo, `CANAL_INVALIDO` sin texto.

## S32 · odontograma · CA-039–048, 050, 052, 053, 055, 057, 058 · 2026-10-15
Línea base: la lógica está en `shared/captura-odontograma.mjs`; faltan textos literales (V-101, 104, 111, 112, 113,
128, 130, 132, 141), V-101 en la aplicación al cambiar la dentición (hoy solo el trigger de 099), el marcador de
material faltante en el diente (CA-048), los nombres de botones de la SPEC (CA-053) y pruebas por CA. Sin migración.
1. Textos (CA-041, 043, 045, 046, 055, 057, 058): `shared/captura-odontograma.mjs`, `dominio/captura-colores.js`.
2. Dentición y cabecera (CA-039, 040): `dominio/captura-edicion-nativa.js`, `captura-errors.js`; grupo aislado.
3. Interfaz (CA-048, 050, 052, 053): `OdontogramaCaptura.jsx`, `odontograma-captura.css`, e2e de acciones.
4. Cotejo por API (CA-042, 044, 045, 047), solo pruebas, grupo aislado.

### Cierre de S32 · 2026-10-15 · 5/5 tareas
- Verificado: CA-039, 040, 042, 044–048, 050, 052, 053, 055, 057, 058. Parcial: CA-041 (bloqueo al aceptar sin
  probar), 043 (motivo en la hoja de producción).
- Producto: textos literales V-104, 111, 112, 113, 128, 130, 132, 141; V-101 en la aplicación (edición nativa y
  borrador); botones de zona con los nombres de la SPEC y marca de dato faltante en el diente.
- Quinta tarea añadida en integración: `registrarCambioCabecera` no copiaba dentición, estados ni elementos y daba 503
  en órdenes de Captura con líneas; ahora copia como el ajuste de fechas.
- Grupos aislados nuevos: `api_s32_denticion`, `api_s32_cotejo`.
- Regresión (`/private/tmp/captura-s32`): build y lint 0; unitarias 626/626; navegador 3/3; API 67 grupos, 1 794
  aprobadas, 0 fallidas, 5 omitidas, 4 todo.
- Decisiones nuevas: formato de `{lista}` en V-101; qué concepto nombra V-111; V-141 en puente y línea sin dientes;
  «Todos» en dentición mixta sin dientes elegidos no selecciona nada; V-164 `AVISO_SIN_MOTIVO` como subcódigo.

## S33 · actores y acceso (I) · CA-001–009, 014 · 2026-10-15
Línea base: falta la prueba de principios de los comandos de Captura (CA-004), el texto V-007 [L] y el aviso por tipo
de lo que falta configurar (CA-005), el catálogo de ejemplo en semillas (CA-006, R-06) y cotejos. Sin migración.
CA-017 (segundo factor) y CA-229 («Quién aprueba cargos» en el CRM) quedan como decisión de David.
1. Principios y alcance (CA-001, 003, 004, 007): solo pruebas.
2. Configuración pendiente (CA-005): texto V-007 en Captura y aviso por tipo en la pantalla; grupo aislado.
3. Catálogo de ejemplo en semillas (CA-006); grupo aislado.
4. Cotejo (CA-002, 008, 009, 014): pruebas; textos solo en `shared/captura-textos-*.mjs`.

### Cierre de S33 · 2026-10-15 · 4/4 tareas
- Verificado: CA-001, 002, 003, 005, 008, 014. Parcial: CA-004 (CSRF tardío en 6 rutas), 006 (catálogo de ejemplo
  incompleto, plantilla del removible), 007 (`capture_system_reasons` global), 009 («Ajuste de prueba»).
- Producto: V-007 [L]/[C] con helper propio de Captura (`dominio/captura-configuracion.js`) sin tocar `comun.js`;
  aviso de configuración pendiente en la captura; semilla `097_captura_catalogo_ejemplo` (solo desarrollo).
- Grupos aislados nuevos: `api_s33_config`, `api_s33_cotejo`, `api_s33_semilla`. `captura-s33-principios` va en el
  grupo principal.
- Regresión (`/private/tmp/captura-s33`): build y lint 0; unitarias 635 + 1 todo; navegador 3/3; instalación real 2/2;
  API 70 grupos, 1 824 aprobadas, 1 fallida, 5 omitidas, 6 todo. La fallida es `lecturas` «registro de eventos»
  (intermitente conocida; sola 9/9).
- Decisiones nuevas: segundo factor y caducidad configurable (CA-017); «Quién aprueba cargos» en el CRM (CA-229);
  «Ajuste de prueba»; `capture_system_reasons` sin `laboratory_id`; clasificación del resto del catálogo de ejemplo y
  plantilla del removible; `double_arch` de las guardas; CSRF antes de autorizar en 6 rutas.

## S34 · actores y acceso (II) · CA-017–027, 229, 230 · 2026-10-15
Línea base: la lógica existe salvo el rechazo en base de `orders.economy.read` para personal y dentista de clínica
(CA-025); faltan códigos y textos literales (V-002, 304, 305, 306, 314, 317, «Aceptar y pasar a producción») y
cotejos. CA-017 (segundo factor, inactividad) y CA-229 («Quién aprueba cargos» en el CRM) siguen como decisión; CA-020
«agrupadas por dentista» también.
1. Disparador de permisos del contexto (CA-025): migración 175; grupo aislado.
2. Rechazos V-305, 306, 314, 317 (CA-229, código): `captura-clientes.js`, `dentistas.js`, `customer-access.js`.
3. Textos V-304, V-002 y «Aceptar y pasar a producción» (CA-026, 017, 230).
4. Cotejo (CA-017 parte técnica, 018, 019, 021–024, 027, 230): solo pruebas, grupo aislado.
5. Selector de solicitantes para el personal de clínica (CA-023).
6. Pruebas de navegador `captura-s2-permisos` y `captura-salida-spa` (fallaban desde S33).
7. Datos de prueba adaptados a la migración 175 (siete archivos).

### Cierre de S34 · 2026-10-15 · 7/7 tareas
- Verificado: CA-018, 019, 021, 022, 023, 024, 025, 027. Parcial: CA-017 (segundo factor, caducidad), 020 («agrupadas
  por dentista»), 026 (V-304 [L] sin emisión), 229 (CRM, V-317 al crear cuenta), 230 (confirmación de T11).
- Producto: migración 175 (`guard_economy_context_grant`); V-305/306/314/317 con código y texto de la SPEC; V-304,
  V-002; «Aceptar orden», «Devolver para corrección» y T11 «Aceptar y pasar a producción» (una transacción en
  `aceptarYProducirCaptura`); `/alta/solicitantes` para `clinic_staff` acotado por alcance.
- Grupos aislados nuevos: `api_s34_economia`, `api_s34_rechazos`, `api_s34_cotejo` (contaminaba `nucleo-alta` en el
  grupo principal), `api_s34_producir`.
- Regresión (`/private/tmp/captura-s34`, segunda corrida): build y lint 0; unitarias 638 + 1 todo; navegador 6/6
  (se suman `captura-s2-permisos`, `captura-salida-spa`, `captura-devolucion-trabajos`); instalación real 2/2; API
  74 grupos, 1 847 aprobadas, 0 fallidas, 5 omitidas, 6 todo. La primera corrida tuvo 15 fallas de datos de prueba
  que concedían economía a personal y dentista de clínica (tarea 7).
- Decisiones nuevas: V-304 [L] sin emisión (¿se bloquea al laboratorio?); V-317 de la migración 166 al crear cuenta;
  confirmación de T11; T11 pasa siempre la orden completa, sin elegir trabajos (CAP-03, David, 2026-10-30/2026-11-10; antes: «T11 en «Por trabajos» produce todos»); código `NO_AUTORIZADO` de la 175; selector de solicitantes
  para el administrador de clínica.

## S35 · deducción, guía quirúrgica y exocad por diente · CA-073, 250, 152, 153, 155, 158 · 2026-10-15
Línea base: la deducción (CA-073), el papel planeado (CA-250) y el XML de exocad existen; faltan cotejos de extremo a
extremo, textos V-106/V-356 en la API y comprobaciones por diente del XML. La prueba real en DentalDB (CA-150–157)
sigue externa; los mapeos de cofia y materiales son configuración del laboratorio.
1. CA-073: cotización y aviso de CASO-019, 022 y 025 por API y UI.
2. CA-250: guía quirúrgica con 36 y 46 planeados, V-356 y V-106 literales, cobro por unidad y R-46.
3. CA-152, 153, 155: XML por diente (orden de campos, póntico, cofia, cementada, antagonistas, temporales).
4. CA-158: privacidad del archivo exportado y del repositorio; el portal no exporta.

### Cierre de S35 · 2026-10-15 · 4/4 tareas
- Verificado: CA-073, 158. Parcial: CA-250 (cobro del sitio planeado por pieza), 152, 153, 155 (DentalDB real y
  mapeos del laboratorio, externos).
- Producto: V-356 y V-106 literales; sitio planeado fuera de Servicios da `PAPEL_NO_ADMITIDO`; el sitio planeado
  cuenta como pieza en `captura-cobro.mjs` (R-88, interpretación); textos de configuración de exocad con V-007 [L].
- Grupos aislados nuevos: `api_s35_ca158`, `api_s35_ca250`. `captura-s35-ca073` va en el grupo principal.
- Regresión (`/private/tmp/captura-s35`): build y lint 0; unitarias 655 + 1 todo; navegador 7/7 (se suma
  `captura-exocad`); API 76 grupos, 1 862 aprobadas, 0 fallidas, 5 omitidas, 6 todo.
- Decisiones nuevas: sitio planeado como pieza para el cobro; formato de `{estado}` en V-356 y `{papel}` en V-106;
  temporales mezclados en exocad (rechazo total u omitirlos); cierre 1,910 de CASO-022 con la lista Convenio.

## S36 · alta, revisión, aceptación y estado · CA-159–181 salvo 175, 178 · 2026-10-15
Línea base: el circuito existe y la mayoría tiene pruebas; faltan cotejos de códigos (V-311, V-312, `DUPLICADO`,
`REVISION_CAMBIO`, `CAMPO_OBLIGATORIO`, `MOTIVO_REQUERIDO`), rechazos de paso a producción, la bandeja «Por aceptar»,
la demanda de material al aceptar (R-178), el barrido de estado derivado y la transición no declarada por la base.
1. Presupuestos y conversión (CA-165, 166, 167).
2. Edición antes y después de aceptar (CA-172, 173).
3. Bandeja, revisión, aceptación y paso a producción (CA-164, 168–171, 176, 177).
4. Alta del laboratorio, borradores e idempotencia (CA-159–163).
5. Estado derivado, 70 casos y disparadores (CA-179, 180, 181).

### Cierre de S36 · 2026-10-16 · 6/6 tareas
- Verificados: CA-159, 161, 162, 163, 166, 168, 170, 172, 173, 179, 181. Parciales: CA-164 (columnas y filtros de
  §10.21), 165 (V-312 como configuración), 169 (tope de 500 y reenvío), 171 (urgente sin % y removible sin celda), 176
  (sin modo de incorporación), 177 (los cuatro tipos juntos), 180 (los 70 casos).
- Producto: V-311 y V-312 en presupuestos; `RUTA_NO_PUBLICADA`/`RUTA_NO_ASIGNADA` nombran el concepto; edición nativa
  responde 422 `CAMPO_OBLIGATORIO` (V-259) y 422 `MOTIVO_REQUERIDO` solo a la clínica (V-260); el motivo del laboratorio es opcional y vacío queda «Completada por el laboratorio al revisar» (David, 2026-12-07); lista de faltantes en la revisión (incluye
  `SOLICITUD_ABIERTA`, `COTIZACION_REQUERIDA` y la configuración pendiente sin fallar la vista) y bandeja «Por aceptar».
  Sin migración (siguiente libre: 176).
- Grupos aislados nuevos: `api_s36_presupuestos`, `api_s36_disparadores`, `api_s36_bandeja`, `api_s36_alta`.
- Regresión (`/private/tmp/captura-s36`): build y lint verdes; unitarias 671 aprobadas, 0 fallidas, 1 todo; e2e 9/9
  (CA-174 en sus puertos 3028/3128); API 80 grupos, 1 897 aprobadas, 0 fallidas, 5 omitidas, 6 todo. La primera corrida
  sacó dos fallas reales (revisión sin calendario rompía la vista; `captura-s36-alta` contaminaba precios y vencidos),
  corregidas antes del cierre.
- Decisiones nuevas para David: V-312 permiso o configuración; formato de `{fecha}` en V-311; consulta de operación
  para el alta; `POST /orders` heredado emite `orden_enviada` al crear (R-178); tipo de aviso `orden_registrada`;
  `SOLICITUD_ABIERTA` en lugar de 409 `SOLICITUD_CAMBIO_ABIERTA`; columnas y filtros de la bandeja; bandeja filtrada por
  cliente del contexto; texto de `COTIZACION_REQUERIDA`; `DUPLICADO` y compromisos fuera de la lista de faltantes.

## S37 · estados, cancelación, impresión, casos, repetición y duplicados · CA-185–211 salvo 195 · 2026-10-16
Línea base: todo existe salvo cotejos; CA-198 ya verificado. Códigos que divergen de la SPEC y se alinean a su texto
literal: cancelar entregada `ORDEN_ENTREGADA` → 409 `TRANSICION_INVALIDA`; agrupar `*_INCOMPATIBLE` → 422
`PACIENTE_DISTINTO`/`CLIENTE_DISTINTO` (V-285/286); repetir antes de entregar o cancelada → `TRANSICION_INVALIDA`
(V-351/352). Externos: catálogos de motivos y trato de repetición (CA-199, 203), ventana de duplicados (CA-209, 211),
política de importes de la clínica (CA-190).
1. Cancelación y correcciones (CA-186, 191, 192, 193, 196, 197, 199).
2. Impresión de hoja de producción y presupuesto (CA-189, 190).
3. Casos, archivo, alta de dos trabajos y finanzas de canceladas (CA-194, 200, 201, 207, 208).
4. Duplicados (CA-209, 210, 211).
5. Matrices de estado, visibilidad y orden cerrada (CA-185, 187, 188), después de T1.
6. Repetición y retrabajo (CA-202–206), después de T3.

### Cierre de S37 · 2026-10-16 · 6/6 tareas
- Verificados: CA-189, 193, 196, 197, 200, 202, 206, 207, 208, 209, 210, 211. Parciales: CA-185, 186, 187, 188, 190,
  191, 192, 194, 199, 201, 203, 204, 205 (lo que falta está en cada fila). CA-198 seguía verificado.
- Producto: cancelar entregada 409 `TRANSICION_INVALIDA` (también la ruta heredada); reabrir y anular devolución
  emiten `orden_reabierta` y `estado_corregido`; agrupar 422 `PACIENTE_DISTINTO`/`CLIENTE_DISTINTO` (V-285/286) y total
  del caso; repetir antes de entregar o cancelada 409 `TRANSICION_INVALIDA` (V-351/352) y con otro cliente 422
  `CLIENTE_DISTINTO`. Sin migración (siguiente libre: 176).
- Prueba ajena corregida: `inteligencia-ingreso-neto` dependía de la fecha (CLN-007 sale del top sin órdenes en el
  periodo); ausente equivale a 0.00. Fallaba también en `e596383`.
- Grupos aislados nuevos: `api_s37_impresion`, `_cancelacion`, `_duplicados`, `_casos_b`, `_repeticion`, `_matrices`.
- Regresión (`/private/tmp/captura-s37`): build y lint verdes; unitarias 747 aprobadas, 0 fallidas, 1 todo; e2e 9/9;
  API 86 grupos, 1 947 aprobadas, 0 fallidas, 5 omitidas, 12 todo (6 nuevos de las matrices).
- Decisiones nuevas para David: el pasaje de la SPEC sobre `ORDEN_ENTREGADA` frente a CA-186; fecha en cerrada y cotizar entregada
  sin `ORDEN_CERRADA`; presupuesto impreso con política `designada`; CA-194 frente a D28 con pago aplicado; V-043
  `DENTISTA_NO_VINCULADO` (hoy 403); `CLIENTE_DISTINTO` en la repetición (inferido); orden de validaciones con portal
  sin confirmar (409 antes que 403); etiqueta de repetición y métrica de Calidad inexistentes; texto de confirmación de
  cancelar.

## S38 · historia, transacción y validación · CA-213–215, 217, 220, 222 · 2026-10-16
Línea base: §11.11 y §11.12 sin CA-212, 216, 218, 219, 221 (ya verificados). Triggers de inmutabilidad, historia
contextual (163), `PUENTE_SIN_PILAR` y límites (147, 148) existen; faltan cotejos por familia, la prueba de fallo de
auditoría, la matriz de campos de CA-220 y el monto de descuento V-085 (no existe). Divergencia: V-121 dice «no tiene
pilar.» y el código «no tiene pilar de puente.». Solo T4 puede tomar la migración 176.
1. Historia inmutable y revisión + 1; evento y auditoría en una transacción (CA-213, 214).
2. Historia visible por audiencia contra §9.8 (CA-215).
3. Puente sin pilar por API y números estrictos con V-085 (CA-217, 222).
4. Límites de longitud por campo en pantalla, API y CHECK (CA-220).

### Cierre de S38 · 2026-10-16 · 5/5 tareas
- Verificados: CA-213, 214, 217. Parciales: CA-215, 220, 222 (lo que falta está en cada fila). Con esto §11.11 y §11.12
  quedan sin pendientes.
- Producto: migración 176 (CHECK de 500 en `order_reviews.reason_text`, `NOT VALID`); V-085 del monto de descuento en
  cotización y comercial; tabla única `shared/captura-limites.mjs`; la solicitud de alta del portal cuenta y bloquea en
  vez de recortar. V-121 conserva «pilar de puente» por CA-010.
- T5: dos e2e de CA-220 que ya fallaban en `28508df` reparadas (sustituto sin `describeError`; selector «Cliente de la
  orden» previo al de solicitantes). Solo pruebas.
- Grupos aislados nuevos: `api_s38_transaccion`, `_historia_visible`, `_limites`.
- Regresión (`/private/tmp/captura-s38`): build y lint verdes; unitarias 760 aprobadas, 0 fallidas, 1 todo; e2e 11/11
  (dos tras T5), CA-174 1/1; instalación 2/2; API 89 grupos, 1 996 aprobadas, 0 fallidas, 5 omitidas, 12 todo.
- Decisiones nuevas para David: V-121 frente a CA-010; V-085 «hasta 2 decimales» frente a exactamente 2; doble fila de
  auditoría por edición; `cotizacion_guardada` como evento (rompería CA-216); `pedido_devuelto` frente a
  `revision_con_observaciones`; visibilidad de `borrador_*`; texto de V-122 distinto de la SPEC.

## S39–S47 · parciales accionables · 2026-10-16
Clasificación de las 78 filas parciales y CA-231: unas 45 con parte accionable (prueba o producto con texto literal),
24 solo con decisión de David y 8 externas (CA-006, 065, 096, 152, 153, 180, 199, 236). Las externas CA-150, 151, 154,
156, 157 (DentalDB real) y CA-175, 178, 195 (Inventarios DEC-CAP-88) siguen fuera. Orden por dependencia:
S39 pruebas de revisión, ciclo de vida y CA-231; S40 fundamentos (CSRF CA-004, textos CA-009/064); S41 cotización y
motor (CA-103, 067, 104, 233, 113); S42 pantalla de cotización (CA-114, 115, 062); S43 fechas y compromiso (CA-121,
123, 126, 127, 234, 237); S44 urgencia, elementos y archivos (CA-130, 132, 144, 220); S45 repetición y cancelación en
pantalla (CA-191, 203, 204, 205); S46 navegador (CA-032, 035, 071, 075, 082); S47 cierre y decisiones consolidadas.

## S39 · revisión, ciclo de vida y presupuesto por política · 2026-10-16
1. Revisión y aceptación: CA-169 (tope 500 y reenvío), 171 (urgente sin % y removible sin celda), 176 (sin modo de
   incorporación), 177 (orden mixta).
2. Ciclo de vida: CA-185 (imprimir y agrupar cerrada), 188 (independiente y R-233), 192 (rechazo con motivo), 194
   (descancelar con la última cotización), 201 (pedido retirado T14).
3. CA-231: V-310 en la lectura del presupuesto y pruebas de lista, conversión, importes tras convertir e independiente.
4. Cotejos sueltos: CA-041 (bloqueo al aceptar), 043 (motivo en la hoja), 089 (guarda original entregada), 094
   (variante de conectores).

### Cierre de S39 · 2026-10-16 · 4/4 tareas
- Verificados: CA-041, 043, 089, 094, 169, 171, 176, 177, 185, 192, 201, 231. Parcial: CA-194. Matriz: 166
  verificados, 67 parciales, 9 pendientes (8 externos y CA-000), 1 externo.
- Producto: V-113 (implante fuera de catálogo 422 `IMPLANTE_INVALIDO` en vez de 503, `captura-odontograma.js`); V-310
  (presupuesto con política `designada` leído por id: 403 en vez de 404, `captura-ordenes.js` y `orders.js`).
- Pruebas: corregida la carrera de `erp-captura-textos.e2e.mjs` (el selector de cliente aparece después del contexto),
  3/3 corridas verdes.
- Grupos aislados nuevos: `api_s39_revision`, `_ciclo`, `_presupuesto`, `_cotejos`.
- Regresión (`/private/tmp/captura-s39`): build y lint verdes; unitarias 760, 0 fallidas, 1 todo; e2e 10/11 y la
  restante 3/3 tras corregir la carrera; CA-174 1/1; instalación 2/2; API 93 grupos, 2 016 aprobadas, 1 fallida
  (`lecturas` 503 por carga, 9/9 sola, el mismo tiempo agotado de S23), 5 omitidas, 9 todo.
- Decisiones nuevas para David: tope de texto como `DATOS_INVALIDOS`/`TEXTO_DEMASIADO_LARGO`; celda activada crea
  versión nueva y la orden cotizada sigue en la vieja; `amount_source` al descancelar; CA-231 403 frente a V-003 (no
  revelar existencia); variantes de conectores; choque de fixture entre s27 y s28 en una misma base.

## S40 · fundamentos, textos y cotización · CA-004, 009, 064, 067, 103, 104, 233 · 2026-10-16
1. CA-004: las 6 rutas que autorizan antes del CSRF responden `CSRF_INVALIDO` sin CSRF válido.
2. CA-009 y CA-064: «Ajuste de prueba» según §10.3; barrido de impresión y textos del servidor; una sola fuente de
   etiquetas clínicas para editor y hoja.
3. CA-103 y CA-067: el motor emite V-081 y la aceptación usa V-092.
4. CA-104 y CA-233: bitácora de cotización con quién y cuándo por API; borrador del independiente y pedido del personal.

### Cierre de S40 · 2026-10-16 · 5/5 tareas
- Verificados: CA-004, 009, 064, 067, 103, 233. Parcial: CA-104. Matriz: 172 verificados, 61 parciales, 9 pendientes.
- Producto: CSRF antes de autorizar en 6 rutas (`csrfPrimero`, gancho en `app.js`); etiquetas clínicas de una sola
  fuente (`shared/captura-etiquetas-clinicas.mjs`; la hoja cambia «Grosor», «Ganchos», «Color»); «Ajuste de prueba»
  como título del formulario; V-081 en el motor y V-092 en la aceptación; dos textos fuera del glosario corregidos.
- T5: `captura-s2-permisos` y `captura-s2a-archivos` desactivan al terminar los contextos de recepción de solo lectura
  que creaban en Clínica A; `erp-captura-textos` tomaba uno de ellos.
- Grupos aislados nuevos: `api_s40_motor`, `api_s40_bitacora`.
- Regresión (`/private/tmp/captura-s40`): build y lint verdes; unitarias 764/764; e2e 10/11 y lista completa 11/11 tras
  T5; CA-174 1/1; instalación 2/2; API 95 grupos, 2 022 aprobadas, 0 fallidas, 5 omitidas, 9 todo.
- Decisiones nuevas para David: etiquetas clínicas (texto y «Color del trabajo» repetido); estado «Requiere ajuste»;
  V-081 inalcanzable desde el catálogo; columnas `adjustment_*` sin llenar (una línea tiene varios ajustes);
  `DESCUENTO_DOBLE` frente al 400 de formato; descuentos y ajustes fuera de la historia; /alta-local sin mensaje cuando
  el contexto de recepción no puede crear órdenes.

## S41 · pantalla de cotización y fechas · CA-062, 113, 114, 115, 121, 237 · 2026-10-16
1. CA-113, 114, 115: la pantalla de cotización muestra la versión del concepto, la inicial junto a la nueva y la línea
   nueva con precio vigente; revisor sin economía (DEC-CAP-76) por API.
2. CA-062: aviso V-357 en la pantalla de alta de concepto, si la SPEC la define.
3. CA-121: vocabulario de fechas en las pantallas heredadas (Órdenes, impresión).
4. CA-237: prueba de navegador de «Fecha deseada por trabajo» y respuesta por trabajo al aceptar.

### Cierre de S41 · 2026-10-16 · 4/4 tareas (T2 detenida por falta de SPEC)
- Verificados: CA-115, 121, 237. Parciales: CA-062, 113, 114. Matriz: 175 verificados, 58 parciales, 9 pendientes.
- Producto: pantalla de cotización con versión del concepto y comparación inicial/actual (`cotizacion-ui.mjs`,
  `CotizacionCaptura.jsx`); vocabulario de fechas en 15 pantallas heredadas y en el cambio productivo de Captura.
- T2 no construyó el alta de concepto: la SPEC no define la pantalla.
- La e2e nueva de CA-237 filtra contextos activos (otras e2e desactivan los suyos al terminar).
- Grupos aislados nuevos: `api_s41_cotizacion`, `api_s41_fecha_trabajo`; e2e `captura-s41-fecha-trabajo` en la lista.
- Regresión (`/private/tmp/captura-s41`): build y lint verdes; unitarias 772/772; e2e 11/12 y lista completa 12/12 tras
  el filtro; CA-174 1/1; instalación 2/2; API 97 grupos, 2 026 aprobadas, 0 fallidas, 5 omitidas, 9 todo.
- Fuera de Captura y previas (fallan igual en `eb9d436`): `erp-bloques` G «Aceptar doctores sin clínica»
  (`OPCION_NO_DISPONIBLE`) y `erp-uxresto-etapa6` H-113 (tablero de flujo vacío).
  - Nota del 2026-11-21: esa causa de G quedó superada; la prueba volvió a pasar (pasa en `9d0accb`). Desde `1af7bf6`
    (2026-11-13, DP30 «una sola clínica») fallaba por otra razón: la clínica de «Nuevo doctor» se elige con botón de
    opción y la prueba buscaba una casilla. Corregida en la rama `fix/erp-bloques-g-clinica` sin cambiar sus
    aserciones.
- Decisiones nuevas para David: forma del alta de concepto; rótulos de la comparación de cotizaciones; columnas
  «Trabajo»/«Repetición»; vacíos de la fecha compromiso; respuesta de un solo trabajo como fila de trabajo (§5.3).

## S42 · compromiso, urgencia, revisión y alta directa · CA-113, 123, 126, 127, 130, 132, 144, 234 · 2026-10-16
1. CA-123, 127, 234: recepción automática del pedido solo digital (DEC-CAP-53), V-330 al registrar la recepción y
   aviso a la clínica tras cambiar el compromiso.
2. CA-130: aviso a quien ve importes al marcar urgencia y V-320 en pantalla antes de guardar.
3. CA-113 y CA-126: V-252 en la aceptación sin economía y «Falta registrar la recepción» en `/revision`.
4. CA-132 y CA-144: «Otro» vacío con V-202 y V-203 en versión [L]; V-208, V-210 y V-212 en el alta directa.

### Cierre de S42 · 2026-10-16 · 7/7 tareas (4 previstas + 3 derivadas)
- Verificados: CA-113, 123, 126, 127, 132, 144, 234. Parcial: CA-130 (falta navegador de V-320, pasa a S46). Matriz: 182
  verificados, 51 parciales, 9 pendientes, 1 externo.
- Producto: recepción automática del pedido solo digital al enviar o aprobar (DEC-CAP-53) y V-330; aviso a la clínica al
  cambiar el compromiso, también por urgencia (migración 177 añade `ajustarAdministracionCaptura` a la guarda de avisos);
  aviso a quien ve importes al fijar el % de urgencia y V-320 montado junto a «Urgente»; V-252 en la aceptación y en
  `/revision`; «Falta registrar la recepción» en `/revision` y en la pantalla; «Otro» vacío con V-202 (422) y V-203 [L]/[C];
  V-208, V-210 y V-212 en el alta directa (`shared/captura-textos-archivos.mjs`).
- Decisión de David (2026-10-16), asentada en la SPEC (R-123, DEC-CAP-53, modelo de datos, CA-123): un pedido creado y
  enviado en la misma operación (alta directa) guarda la recepción en la misma versión de la cabecera. Migración 178: guarda
  propia de `order_header_versions` que solo admite `received_at` NULL→valor en una versión de la transacción en curso
  (`pg_xact_status(xmin)`), el resto de la fila idéntico; DELETE sigue prohibido. El portal (crear, subir escaneo y enviar
  son operaciones distintas) y el borrador enviado después crean su versión.
- Pruebas adaptadas sin rebajar aserciones: ~40 archivos de `test-erp` instalan un calendario sintético
  (`instalarCalendarioSintetico`, revisión siguiente libre) porque con recepción la aceptación lo exige; `captura-s29-cotejo`
  responde la fecha deseada; `captura-edicion-noop-position` conserva `received_at`; e2e `captura-exocad` con calendario.
- Grupos aislados nuevos: `api_s42_compromiso`, `api_s42_elementos`, `api_s42_portal_recepcion`, `api_s42_revision`,
  `api_s42_urgencia` y `api_fechas` (`captura-fechas` exige base sin calendario).
- Regresión (`/private/tmp/captura-s42b`): build y lint verdes; unitarias 781/781; e2e 12/12; CA-174 1/1; instalación 2/2;
  API 103 grupos, 2 043 aprobadas, 2 fallidas, 5 omitidas, 8 todo. Fallidas previas y fuera de Captura:
  `inteligencia` «alertas…» (falla igual en `2b071d9`; depende de la fecha) y `lecturas` «registro de eventos» (503
  intermitente por carga, 9/9 y 8/9 al repetir; la sesión P7 corría su prueba pesada en la misma máquina).
- Decisiones nuevas para David: texto y destinatarios del aviso de compromiso a la clínica; texto y filtro del aviso de
  urgencia y si fijar el % recotiza; redacción de «{qué}» en V-252 y su código principal (`ACEPTACION_INCOMPLETA` con
  subcódigo); definición de «solo digital» y actor de la recepción automática; recepción por archivo o enlace posterior al
  envío (no implementada); órdenes congeladas sin recepción automática; V-330 solo en `ajustes-administrativos`.

## S43 · límites restantes y matrices de estado · CA-186, 187, 188, 220 · 2026-10-16
Reordenamiento: S41 y S42 adelantaron fechas, compromiso, urgencia, elementos y archivos. Quedan S43 (este), S44
repetición y cancelación en pantalla (CA-191, 203, 204, 205), S45 navegador (CA-032, 035, 071, 075, 082 y V-320 de
CA-130), S46 parciales accionables restantes y S47 cierre con decisiones consolidadas.
1. CA-220: API con texto literal de V-034, 035, 037, 038, 342 y 355; CHECK de longitud del chat (V-342), migración 179.
2. CA-186: transiciones T01–T21 de §9.5 completas, cada una con su efecto (estado, evento, auditoría) o su rechazo.
3. CA-187 y CA-188: `todo` de `captura-s37-matrices` (editar, fecha compromiso, trabajos que faltan y subir archivos tras
   aceptar; dentista independiente y R-233 «Enviado» con el precio aceptado).

### Cierre de S43 · 2026-10-16 · 3/3 tareas
- Verificados: CA-188, 220. Parciales: CA-186, 187. Matriz: 184 verificados, 49 parciales, 9 pendientes, 1 externo.
- Producto: V-034 en todo motivo (`motivoCaptura()` en `contracts.js`, unos 30 módulos), V-035, V-038 sin recorte, V-355 en
  observaciones y nota por trabajo; `presupuesto_publicado` ya no se registra dos veces (`captura-presupuesto-ciclo.js`).
  La migración 179 no hizo falta: el CHECK del chat (V-342) existe desde la 149. Siguiente libre: 179.
- Pruebas: `captura-s43-limites`, `captura-s43-transiciones` (T01–T21) y `captura-s37-matrices` ampliada (§9.6 editar,
  fecha, archivos, trabajos que faltan; §9.7 dentista independiente; R-233 «Enviado»). Grupos aislados nuevos:
  `api_s43_limites`, `api_s43_transiciones`.
- Regresión (`/private/tmp/captura-s43`): build y lint verdes; unitarias 781/781; e2e 11/12 en la corrida y 12/12 al
  repetir la lista completa (`captura-s2-permisos` esperó la nota interna más de 30 s; sola 1/1); CA-174 1/1; instalación
  2/2; API 105 grupos, 2 078 aprobadas, 2 fallidas previas (`inteligencia` alertas por fecha; `lecturas` 503 por carga),
  5 omitidas, 15 todo.
- Decisiones nuevas para David: nombres de evento `borrador_guardado`, `revision_con_observaciones`, `orden_incorporada`
  (el producto usa otros); AUD-13 `ORDEN_ENTREGADA` o `TRANSICION_INVALIDA`; editar el presupuesto publicado (§9.6 sí, hoy
  409); «instrucción común» editable en producción y terminada y su ruta; fecha compromiso en terminada; lista de
  acciones permitidas en cada orden; texto de la nota por trabajo (se usa V-355); V-034 también en motivos de configuración.

## S44 · repetición y cancelación en pantalla · CA-191, 203, 204, 205 · 2026-10-16
1. CA-191: texto de confirmación de la cancelación en pantalla, literal de la SPEC.
2. CA-203 y CA-204: etiqueta «Repetición de #folio · motivo · trato» y «marcar lo que difiere» en la pantalla de repetición.
3. CA-205: métrica de Calidad que cuente repetición y retrabajo por separado, si la SPEC la define.

### Cierre de S44 · 2026-10-16 · 3/3 tareas
- Verificados: CA-191, 203. Parciales con decisiones: CA-204, 205. Matriz: 186 verificados, 47 parciales, 9 pendientes, 1 externo.
- Producto: confirmación de cancelar con el texto de §10.22 (`textoConfirmacionCancelacion`, `/estado` trae folio, producción y
  órdenes del caso); el diálogo del tablero dice que un administrador puede descancelar (R-191); etiqueta de repetición y columna
  «Repetición» en el desglose; marca «Difiere de la original» por campo; contador «Repeticiones» por motivo en Calidad ›
  Retrabajos, aparte de los retrabajos. Sin migración (siguiente libre: 179).
- Regresión (`/private/tmp/captura-s44`): build y lint verdes; unitarias 789/789; e2e 12/12; CA-174 1/1; instalación 2/2;
  API 105 grupos, 2 081 aprobadas, 1 fallida previa (`inteligencia` alertas por fecha), 5 omitidas, 15 todo.
- Decisiones nuevas para David: rótulos «Sí, cancelar la orden» y «Volver»; texto «Difiere de la original»; dónde se ve la
  referencia a la original en la orden (estado, listado, hoja o solo el desglose); métrica de repeticiones: ubicación, periodo,
  motivo o causa y trato de cobro; V-287 del portal pendiente.

## S45 · navegador · CA-032, 035, 071, 075, 082, 130 (V-320) · 2026-10-16
1. CA-032 y CA-035: alta rápida de dentista con aviso de parecido y captura que conserva lo escrito; ninguna pantalla pide folio externo.
2. CA-071 y CA-082: la pantalla propone dos prótesis; sugerencia de arcada de la guarda.
3. CA-075 y CA-130: aviso de celda inactiva con y sin permiso; V-320 al quitar la urgencia.

### Cierre de S45 · 2026-10-16 · 3/3 tareas
- Verificados: CA-032, 035, 071, 075. Parciales: CA-082 (texto de arcada distinta), CA-130 (decisiones). Matriz: 190
  verificados, 43 parciales, 9 pendientes, 1 externo.
- Producto: V-048 literal (nombre del cliente); «Ambas arcadas: crear dos prótesis» para removibles (R-71) sin copiar la
  superior; V-151 literal en el servidor; la guarda deja marcar dientes como excepción sin papel (R-83); el reporte de una
  orden guardada conserva `deduccion` y el editor vuelve a mostrar el aviso de celda (V-155/V-156). Sin migración (179 libre).
- Pruebas: `captura-s45-dentista-folio`, `captura-s45-removibles`, `captura-s45-avisos` (navegador) y
  `captura-s45-ca075-version` (API). Las dos primeras tomaban un contexto inactivo o con cliente fijo de pruebas anteriores
  en la corrida conjunta; ahora piden contexto activo sin cliente fijo.
- Regresión (`/private/tmp/captura-s45`): build y lint verdes; unitarias 791/791; e2e 22/22 (17 viejas + 5 nuevas, tras el
  arreglo de contexto); CA-174 1/1; instalación 2/2; API 105 grupos, 2 081 aprobadas, 2 fallidas previas (`inteligencia`
  por fecha; `lecturas` 503 por carga), 5 omitidas, 15 todo.
- Decisiones nuevas para David: rótulo del botón «Ambas» de removible; qué pasa con los dientes inferiores ya marcados;
  orden de boca de los dientes en el aviso de celda; si una orden creada conserva la versión del concepto (la SPEC no lo
  dice explícito; se afirmó por catálogo versionado).

## S46 · conciliar los 8 pendientes · CA-150, 151, 154, 156, 157, 175, 178, 195 · 2026-10-16
Los pendientes nunca se conciliaron. Cada tarea prueba con datos sintéticos lo que ya existe, cierra los huecos que la SPEC
fija de forma literal y deja como externo lo que exige DentalDB, el puente posterior real o el contrato de Inventarios
(DEC-CAP-57/58/59/88/108). Ninguno se declara cerrado por pruebas sintéticas si su criterio pide la prueba real.
1. exocad: exportación, formato del archivo y configuración (CA-150, 151, 156).
2. exocad: conectores y «pendiente de verificación» (CA-154, 157).
3. Orden en producción: cambios permitidos y cancelación con UP (CA-175, 195).
4. Demanda de material: emisión única en la aceptación y liberación al cancelar (CA-178).

### Cierre de S46 · 2026-10-16 · 4/4 tareas
- Verificados: CA-150, 156. De pendiente a parcial: CA-151, 154, 157, 175, 178, 195. Matriz: 192 verificados,
  49 parciales, 1 pendiente (CA-000, fila de fase), 1 externo.
- Producto: el rechazo de estructuras exocad explica por qué (R-154/R-157). Nada más cambió: lo demás ya cumplía.
- Pruebas: `captura-s46-exocad-exportar` (grupo aislado `api_s46_exocad_exportar`: fija la configuración exocad, que no
  se borra), `captura-s46-exocad-conectores`, `captura-s46-produccion`, `captura-s46-demanda`.
- Regresión (`/private/tmp/captura-s46`): build y lint verdes; unitarias 793/793; e2e 22/22; CA-174 1/1; instalación 2/2;
  API 106 grupos, 2 098 aprobadas, 2 fallidas previas (`inteligencia` por fecha; `lecturas` 503 por carga), 5 omitidas, 19 todo.
- Decisiones nuevas para David: reemisión de la demanda al editar una aceptada (guarda 409, extraer el mecanismo legacy o
  dejarlo); `MesialConnector` antes de DEC-CAP-59; registro de la evidencia de las dos pruebas exocad (migración);
  `WorkParams` vacío u omitido; nombres del modelo de exportación (§5.11 frente a la migración 139).

## S47 · cierre con la lista de decisiones · 2026-10-16
1. Consolidar las decisiones de S24–S46 en `docs/tareas/CAPTURA-DECISIONES-S24-S46.md`.
2. Resolver lo que al consolidar resultó literal en la SPEC y no decisión (V-043).

### Cierre de S47 · 2026-10-16 · 2/2 tareas
- Lista: 98 fichas D-CAP-01..98 (97 abiertas; D-CAP-66 resuelta por V-043) y 12 externos, con recomendaciones al inicio.
- Producto: V-043 para el laboratorio, 422 `DENTISTA_NO_VINCULADO` con el texto [L]; la clínica sigue en 403
  (`customer-access.js`). Pruebas ajustadas: `captura-s37-repeticion` (exige 422) y `captura-actores` (CA027).
- `captura-s47-v043` en grupo aislado `api_s47_v043`: deja un dentista inactivo que las pruebas posteriores tomaban
  (primera corrida: 15 fallidas de API y 3 e2e + CA-174 por tiempo con la máquina cargada; segunda corrida en verde).
- Regresión (`/private/tmp/captura-s47b`): build y lint verdes; unitarias 793/793; e2e 22/22; CA-174 1/1; instalación 2/2;
  API 107 grupos, 2 103 aprobadas, 1 fallida previa (`inteligencia` por fecha), 5 omitidas, 19 todo.
- Matriz: 192 verificados, 49 parciales, 1 pendiente (CA-000), 1 externo. Sin migración (179 libre).
- Commits: `3b204a8` (código y lista) y este cierre documental.
- Siguiente: ninguna fase nueva sin las respuestas de David a la lista.

## Fusión con `dev` · 2026-10-17
- Se trajo `origin/dev` (`df21185`, P7 y flujos del tablero) a `feat/captura-f1-validacion` para subirla por PR a `dev`.
- **Migraciones renumeradas +7:** `dev` ya usaba 096–103, así que las de Captura 097–178 pasaron a 104–185 sin cambiar
  su contenido (nunca se habían subido). Los nombres de archivo citados en código, pruebas y matriz se actualizaron; los
  números que aparecen en los cierres anteriores de este documento son los de antes: sumar 7 a cualquiera entre 097 y 178.
- Siguiente libre: **187** (la 186 la usa la segunda fusión, abajo).
- Conflictos resueltos: `commands.js` (ganchos `alConfirmar/alRevertir` de P7 + `onRejected` y detalles de Captura),
  `dominio/tablero-produccion.js` y `modulos/tablero-ordenes.js` (estructura de P7 con el «hay órdenes» de Captura, que no
  cuenta borradores ni canceladas), `modulos/archivos.js` (almacenamiento externo de `dev` con contexto del portal, foto
  preparada y registro de descargas de Captura; con objeto externo, la descarga lo trae y verifica fuera de la transacción
  y después vuelve a autorizar, comprueba la huella y registra la entrega).

### Segunda fusión con `dev` (`9c154d3`) y marcas de P7 · 2026-10-18
- Se trajo `origin/dev` `9c154d3` (PR #36 frescura, #37 gitleaks, #38 CI) sin conflictos.
- `archivos.js`: la comprobación de orden abierta para escribir pasa del `authorize` al preflight y a `execute`, para que
  un rechazo por orden cerrada durante la transferencia deje recibo terminal (prueba de P7 `archivos-almacenamiento`).
- Fallaban pruebas de P7 (`historial-marcas`, `lectura-cache`, `refrescador-lecturas`, `ordenes-fuente-compartida`)
  porque los certificados de Historial (100) y Unidades (101) quedaban inválidos al terminar las migraciones:
  - La 150 ponía disparadores de Salud también en `unit_changes` y demás tablas de marcas; la firma de Unidades exige
    un único disparador ahí. La 150 (nunca subida a `dev`) excluye ahora la misma lista que `salud-cache.js`.
  - Las migraciones de Captura alteran tablas fuente después de 100/101. La nueva **186**
    (`186_captura_recertificar_marcas.sql`) quita disparadores de Salud sobrantes en tablas de marcas y vuelve a firmar
    ambos certificados; se detiene si un productor está incompleto.
- Las cuatro pruebas: 37/37 en el arnés. Siguiente libre: **187**.

### Integración en `dev` · PR #39 · 2026-10-18
- Con OK de David, `feat/captura-f1-validacion` entró a `dev` por el PR #39 (merge `3007fb8`). El CI corrió en local 5/5 porque
  los minutos de Actions están agotados; la evidencia está en el comentario del PR.
- `8337d6d`, ajustes que aparecieron al correr el CI completo:
  - El job api de `ci.yml` corre `npm run test:api` (particiones; timeout de 60 min) en lugar de `erp:test` en una sola
    base. Las pruebas de Captura que cambian configuración global (por ejemplo, desactivar una sucursal) se encadenaban
    con las siguientes: 252 fallas.
  - `instalacion-aprobacion.e2e.mjs`: el alta usa el contexto de recepción global (CA-027) en lugar de uno con cliente fijo.
  - `captura-consumidores-ca002`: lee Salud con `actualizar=1`, la lectura exacta de P7 frescura.
  - `salud-captura-cobertura`: excluye las mismas tablas que `salud-cache.js`.
  - `unidades-fuente` (de P7): `SET CONSTRAINTS ALL IMMEDIATE` antes del DDL, por el disparador diferido
    `check_capture_cycle_admin` sobre `order_admin`.
- Resultado: 105 bases propias 584 aprobadas y 0 fallidas; grupo común 1621/1628 con 0 fallidas; instalación 1/1 y 3/3;
  aislado sin fallas; gitleaks limpio; migraciones 104–186. Siguiente libre: **187**. P7 avisada.
- Siguiente: ninguna fase nueva sin las respuestas de David a `docs/tareas/CAPTURA-DECISIONES-S24-S46.md`.

### Decisiones de David sobre los pendientes S24–S46 · 2026-10-21
- Rama `feat/captura-decisiones-13`, desde `dev` `59b05ef`; sin commit, push ni PR. David respondió las 13 decisiones de
  `docs/tareas/CAPTURA-DECISIONES-S24-S46.md` (tarjetas actualizadas con su respuesta).
- Aplicado: guardar un borrador ya no escribe evento en la historia (solo la bitácora); devolver usa `pedido_devuelto` y
  pasar a producción `orden_en_produccion` (la ruta heredada conserva sus nombres y la SPEC quedó conforme al sistema);
  una orden entregada no se cancela (409 `TRANSICION_INVALIDA`); el presupuesto publicado se edita; instrucciones en una
  orden terminada dan 409 `PRECIO_CONGELADO`; la fecha compromiso de una terminada se cambia con motivo (migración 193);
  `capture_system_reasons` es global, como excepción escrita en CA-007; `DESCUENTO_DOBLE` responde 422 con V-082 y llena
  las columnas `adjustment_*`; la fórmula se lee «cantidad × precio unitario = importe»; el reemplazo de demanda vive en
  `dominio/demanda-reemplazo.js`, compartido por la corrección heredada, la actualización de la aceptación y el retiro;
  INV-10 se prueba por la ruta de Captura (CA-195) y CA-096 por API con datos sintéticos.
- Retiro con reservas abiertas: ya no se rechaza con `RETIRO_INVENTARIO_REQUIERE_ADAPTADOR`; cancela las reservas
  pendientes, deja el material entregado «por resolver» y avisa a Inventarios. En el retiro no se exige que la demanda
  anterior esté procesada (`reemplaza:false`): no hay demanda nueva y el despachador ya omite los trabajos retirados
  (H-13). La primera suite global lo detectó (409 `DEMANDA_PENDIENTE` en el retiro sin despachador).
- Matriz: CA-007, 080, 096 y 195 verificadas; CA-104, 178, 186, 187 y 215 siguen parciales con lo resuelto anotado.
- Verificación con Node 22 y arnés aislado: build y lint 0; `npm test` 967/967; focales s43 23/23, s37 29/29, s40 3/3,
  s26 12/12, s46-demanda 8/8, s46-produccion 7/7, s28 7/7, s33 21/21, d13 5/5; retiro tras la corrección 9/9.
  `npm run test:api`: 114 grupos aislados 618 aprobadas, 3 omitidas (Playwright con `--sin-servidores`), 0 fallidas; el
  grupo principal falló 1/1632 (el retiro, antes de la corrección) y se repitió solo: 1630/1632, 0 fallidas, 2 omitidas. Instalación
  sin ejemplos con la 193 y auditoría 36/36 sin errores ni avisos. `npm run test:db-isolation` 37/37 + 4/4 + 31/31, clúster retirado. Bases eliminadas.
- Migración 193 en esta rama; 192 es de `feat/escaneo-up` y 194 de `feat/up-espera`: a `dev` deben llegar en ese orden.
  Siguiente libre: **195**.

## Cierre con las 48 decisiones de David · 2026-10-21/22
- Fuente: `docs/tareas/CAPTURA-DECISIONES-CIERRE.md`, «Respuestas de David (2026-10-21)». Las 48 quedan aplicadas en
  código, pruebas, SPEC y CONCILIACION.
- La 30 queda como decisión definitiva: los puentes se liberan solo con la regla de MesialConnector programada.
- Migraciones 195–199. Entra a `dev` después de #71 (192), #76 (193), #73 (194), #78 y #79.
- Verificación y avisos: corte homónimo en `docs/tareas/CAPTURA-ACTIVA.md`.
- Abierto, no bloquea:
  - Decisión 5: falta el texto literal de confirmación.
  - Decisión 13: queda sin V nueva.
  - V-286 queda con CLIENTE_DISTINTO.
  - Filas duplicadas en CONCILIACION para CA-116 y CA-212b.
