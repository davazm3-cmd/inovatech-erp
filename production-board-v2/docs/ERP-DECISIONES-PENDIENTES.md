# ERP · Decisiones de negocio pendientes

**Proyecto:** LAB INOVATECH · `production-board-v2` (perfil `erp`), árbol integrado al 2026-10-03.
**Tipo de documento:** documento de trabajo para decidir. Lo aprobado lleva «Decidida por David» con su fecha. Lo demás
son propuestas del análisis, rotuladas *(recomendación, no aprobada)*.
**Método:** lectura de código, migraciones, semillas, pruebas y documentos. No se levantaron servicios ni se ejecutaron
pruebas para este documento; las pruebas se citan por nombre.

> **Actualización de la fase 4 (2026-10-03):** `docs/ERP-PENDIENTES.md` reconcilia este documento con la matriz y el
> código. Clasifica cada pendiente en defecto, implementación con comportamiento definido, decisión, configuración u
> opcional, y ordena las 5 decisiones prioritarias (DEC-1 a DEC-5).
> - Pasan a defecto: DES-08 (b), INV-03 e INT-20.
> - Pasan a implementación: CFG-01, la parte administrativa de ORD-02, el aviso de FIN-01 y LOG-17.
> - Ninguna decisión se aprobó: las fichas siguen siendo preguntas abiertas.
>
> **Actualización del 2026-10-06 y del 2026-10-07 (auditoría técnica):** David decidió las 20 preguntas que dejó la
> auditoría, las 8 de la revisión de la etapa 3, las 16 que dejó su construcción, las 16 que dejaron las dos tandas
> siguientes, las 10 que dejó la tercera, las 12 que dejó la cuarta, las 12 que dejó la quinta, las 5 que dejó la sexta,
> las 3 del triage de las etapas 5 y 6, las 11 que dejó la construcción de la etapa 5, las 7 que dejó la de AUD-103 a
> AUD-111 y las 5 que dejó la de la etapa 6 (§4.13, AUD-01 a AUD-125). Las 5 que dejó la undécima tanda (AUD-126 a
> AUD-130) no las respondió David: se aceptaron por su autorización previa (2026-10-08, noche) y él debe revisarlas. Tocan
> DEC-1, DEC-3, DEC-5, TRV-04, TRV-05, CLI-05, FIN-04, FIN-12, FIN-16, DES-04, DES-13, INV-09, DEC-CAP-04, DEC-CAP-51 y
> DEC-CAP-86.

---

## 0. Cómo leer este documento

### 0.1 Qué cuenta como acordado (y nada más)

| Origen | Contenido | Dónde consta |
|---|---|---|
| **Acordado en la conversación** | 1) El cargo de CxC nace al aprobar la orden (importe congelado con la lista de precios del cliente; anticipos = pagos sin aplicar que se aplican al crear el cargo; vencimiento = fecha del cargo + días de crédito del cliente o el valor configurado). **Sustituido el 2026-10-04 por decisión de David (DEC-CAP-36, §4.12):** el cargo nace al pasar la orden a producción, con el importe congelado; aceptar no crea cargo y hay un solo cargo por orden. 2) Portal de clínica: solo vista interna del laboratorio, sin acceso externo. **Sustituido el 2026-10-04 por decisión de David:** el alcance de Captura de orden incluye los pedidos desde el portal de la clínica, con acceso externo (ficha E-10). 3) Restricciones del encargo: «No añadas módulos, microservicios ni servicios de pago sin necesidad demostrada»; «No conviertas datos ficticios ni comportamientos defectuosos del MVP en reglas definitivas»; «Pregunta únicamente por decisiones que cambien materialmente el negocio, la seguridad o el modelo de datos». 4) Política general de correcciones y materiales, aprobada por David el 2026-10-04: tratamiento por estado y cantidad del material entregado al corregir o retirar trabajos (ficha INV-10). 5) Recargo de urgencia, decidido por David: el dentista marca la urgencia y el laboratorio fija el % en cada orden, sin porcentaje por defecto (`_analisis/aprendizajes-labden/errores-y-mejoras.md`); y, el 2026-10-04, el recargo se calcula después de obtener el costo del trabajo con los precios del segmento del cliente o dentista. También el 2026-10-04: el recargo va al final, después de todos los descuentos (segmento, dentista cuando el laboratorio lo activa, y descuento por línea) (`docs/specs/RADIOGRAFIA-CAPTURA-ORDEN-LABDEN.md`, DP2). 6) Portal de la clínica y captura, decidido por David el 2026-10-04: el personal de la clínica hace pedidos directo al laboratorio sin ver precios; las cuentas que generan las órdenes de los dentistas solo las ve el administrador de la clínica, en el portal de clínicas que definirá la SPEC de Captura de orden; la SPEC contempla las órdenes de repetición; cada archivo de escaneo admite hasta 60 MB; ninguna prueba se cobra. 7) Captura de orden (registradas como DEC-CAP-01 a DEC-CAP-112 en §4.12; el 2026-10-05 David resolvió las 70 que seguían abiertas), respuestas de David del 2026-10-04 (detalle y estado de cada una en `docs/specs/RADIOGRAFIA-CAPTURA-ORDEN-LABDEN.md`, tabla 9.3 y sección 9.0): redondeo al centavo por línea, mitad hacia arriba; dentistas y clínicas pertenecen a segmentos; el descuento del dentista se suma solo si el laboratorio lo activa; puente provisional de las dos formas; la orden cancelada no cuenta para finanzas; renglón del removible fuera de la tabla: aviso en un modal y activación a decisión del usuario; fecha de recepción distinta de la de captura; repetición iniciada por el laboratorio, cobrada según el motivo y sin plazo; caso agrupado con urgencia y fecha por trabajo; un duplicado no se puede guardar; ayuda y asistente desde el inicio; archivar por actor: la clínica, antes de la aprobación; el laboratorio, siempre; no hay órdenes sin dentista; la clínica no ve notas internas, la cotización previa ni la lista de clientes; nada en una orden cerrada, ni chat; al menos un elemento enviado, con lista por tipo; un dentista trabaja con un solo laboratorio; no se importan órdenes de LABDEN; la fecha compromiso cuenta desde la llegada del trabajo físico; solo un administrador descancela, reabre o corrige estados; precios congelados al pasar a producción; implantes como tipo de trabajo; fotos sin girar al subirse; un descuento mayor que la línea se bloquea con un mensaje; la total exige subtipo y arcada, sin marcar dientes; «total» se sugiere con las posiciones 1 a 7 de ambos lados, sin terceros molares; límites de longitud con contador y mensaje claro; cada concepto declara sus días hábiles; la fecha compromiso no tiene hora de corte y no la mueven las pruebas ni la urgencia; antes de producción solo el laboratorio vuelve a cotizar; duplicado = mismo dentista, paciente, tipo y dientes o conceptos dentro de una ventana que configura el laboratorio; servicios digitales en un apartado de Servicios; el portal también es para dentistas independientes; odontograma estilo exocad con todas sus funciones: seleccionar varios dientes y aplicarles a todos el mismo tratamiento y material, selección por rango con Shift y arrastre, botones de cuadrante, arcada o todos, «copiar a», tipo de póntico por diente, tipo de pilar (corona completa o cofia), conectores puestos a mano, e implante y color por diente; exportación de la orden a exocad (`.dentalProject`) como función del módulo de captura, pendiente de probar que exocad abre el archivo generado; solo un administrador descancela, reabre o corrige un estado, y solo hasta que la orden está terminada; el personal de la clínica no ve precios y las cuentas de los dentistas solo las ve el administrador de la clínica, sin ocultar nada más; las pruebas pueden ir una tras otra o en paralelo; guardas, tabla del removible y estados por diente según las recomendaciones de la investigación de mercado, que David aceptó (radiografía §9.5); el laboratorio ve exactamente lo mismo que el dentista, desde el odontograma hasta todas las especificaciones que pidió (resuelve DEC-2 para el laboratorio y sustituye ahí a O-2); el segmento que manda es el del cliente que paga y el precio especial lo reemplaza (DEC-CAP-51); la clínica edita su pedido antes de la aceptación y después pide cambios que el laboratorio aplica o rechaza (DEC-CAP-67); no hay precio manual por línea (DEC-CAP-86; en el tablero actual se conserva, también en producción, el importe manual con motivo cuando falta un precio: FIN-16 d y AUD-28, del 2026-10-06; se retira cuando F3 sustituya la aprobación del tablero: AUD-41, del 2026-10-07). Se registrarán como fichas DEC-CAP en la SPEC. | `production-board-v2/docs/ERP-DISENO.md` §2.1; `_analisis/integracion/ENCARGO-COMUN.md:9-24` (las dos primeras restricciones; la tercera consta en el encargo de esta tarea); INV-10 y `docs/ERP-PENDIENTES.md` §9 (política del 2026-10-04) |
| **Decisión documentada del usuario** (no se reabre aquí salvo que usted lo pida) | SPEC-02 §9.1 (alcance confirmado: una orden con varios trabajos, revisión antes de producción, líneas Fija/Removible/Implanto, «Orden completa» por defecto, cambios controlados de fechas e instrucciones); §9.1.1 ACC-01…07 («decisión vigente de David, 2026-09-25»); O-2 D1–D7 (lectura dental solo del dentista solicitante, aprobada el 2026-09-28); recepción de material: «solo lotes vigentes con vencimiento conocido» (confirmada el 2026-09-27). | `lab-inovatech/docs/SPEC-02-ALTA-ORDENES-LEGACY.md:247-277`; `lab-inovatech/docs/auditoria/piloto-inventario/registro-decisiones.md:30`; `apps/api/migrations/016_material_reception.sql:2-5` |
| **Regla del repositorio** | «No crear reglas fiscales, comerciales, clínicas ni identificadores productivos sin información confirmada»; «No activar CI con escrituras, despliegues, cron, servicios pagados o recursos de infraestructura sin autorización explícita». | `lab-inovatech/AGENTS.md` (Seguridad y dominio; Infraestructura y publicación) |

Todo lo demás —incluidas las «decisiones técnicas reversibles» de `ERP-DISENO.md` §2.3 y las que tomaron los módulos en sus
informes— es **pendiente** o **reversible**, aunque hoy funcione.

### 0.2 Clases de decisión

- **[M] Material**: cambia el negocio, la seguridad o privacidad, o el modelo de datos. Conforme a la restricción del
  encargo, **solo estas son preguntas para usted**; la sección 1 las ordena por prioridad.
- **[C] Configurable**: ya funciona como ámbito versionado y editable en Configuración (con motivo, historial y
  restauración); hoy tiene **valores de EJEMPLO sintéticos**. El laboratorio puede confirmarlos o cambiarlos sin
  desarrollo.
- **[O] Otra**: requiere código, pero no cambia materialmente el negocio; se lista para no perder pendientes y puede
  esperar.

**Tipo de cambio** de cada ficha: «Configuración» (sin desarrollo), «Código» o «Código + migración».

### 0.3 Convenciones de evidencia

- Código: rutas relativas a `production-board-v2/` con `archivo:línea`. Pruebas: archivo + nombre exacto entre comillas.
- Matriz: `docs/ERP-MATRIZ-COBERTURA.md:línea` (abreviada «matriz :línea»). Las líneas corresponden a la versión del
  2026-10-03 al cierre de la fase 3, que ya incluye «E2E:cierre», Logística y Estimaciones, la reconciliación de la fase 4, los bloques A a G, los pendientes técnicos y la política de materiales del 2026-10-04 (390 líneas). Cada fila también se nombra por su texto, por si la
  matriz vuelve a cambiar.
- Informes de módulos: `_analisis/informes-modulos/<módulo>.md`.
- Formato: las decisiones [M] van en ficha con viñetas; las [C] y [O] en tablas (una fila = una ficha, con las mismas
  columnas: pregunta, situación actual con evidencia, impacto, recomendación, tipo de cambio y filas de la matriz).

---

## 1. Resumen

- **246 decisiones** en 12 áreas: **132 [M]**, **35 [C]** y **79 [O]** (al integrar la fase 3 se añadieron 3 [O] de Logística y 1 [M] + 6 [O] de Estimaciones; el 2026-10-04, INV-10: política de materiales aprobada, con su validación operativa por material o familia pendiente).
- **Captura de orden (DEC-CAP), 2026-10-05:** 112 fichas (71 [M], 6 [C] y 35 [O]), **ninguna abierta**: 41 aprobadas el 2026-10-04, 70 resueltas el 2026-10-05 y DEC-CAP-77 retirada (§4.12).
- **23 decisiones bloquean directamente** las 6 filas «pendiente de decisión» de la matriz (sección 2.1); otras 13 las
  condicionan.
- **Valores de ejemplo que ya funcionan como configuración editable:** las 29 [C], repartidas en los **47 ámbitos**
  registrados hoy en `apps/api/src/ajustes/*.js` (base 21, destajo 6, finanzas 4, inventarios 5, logística 5,
  inteligencia 3, equipos 2, dentistas 1) y en catálogos técnicos. Además, varias [M] se resuelven solo con
  configuración: método de costeo (INV-01), depreciación (FIN-09) y catálogo real de rutas (RUT-06). *Nota:* la matriz
  y `ERP-DISENO.md` hablan de «37
  ámbitos»; el código registra 47 (la cifra de los documentos es anterior a la fase 3).
- **Exclusiones (sección 5):** 1 acordada en la conversación (acceso externo al portal); 2 respaldadas por documento
  (reglas fiscales; cobros manuales solo en efectivo o transferencia, ACC-04); 1 condicionada a autorización explícita
  (tareas programadas, AGENTS.md); 1 con respaldo parcial (acciones de borrado masivo); **11 son alcance por confirmar**.

### 1.1 Decisiones por área

| Área | Total | [M] | [C] | [O] |
|---|---|---|---|---|
| Transversales (TRV) | 5 | 5 | 0 | 0 |
| Órdenes y detalle clínico (CLI, ORD) | 8 | 7 | 1 | 0 |
| Producción, rutas y calidad (RUT, CAL, PRO) | 19 | 8 | 8 | 3 |
| Equipos (EQU) | 8 | 4 | 1 | 3 |
| Destajo y nómina (DES) | 14 | 10 | 3 | 1 |
| Inventarios (INV) | 10 | 5 | 2 | 3 |
| Finanzas (FIN) | 16 | 11 | 2 | 3 |
| Logística (LOG) | 17 | 4 | 6 | 7 |
| Dentistas / CRM (DEN) | 9 | 3 | 2 | 4 |
| Configuración (CFG) | 6 | 1 | 1 | 4 |
| Inteligencia (INT) | 22 | 3 | 3 | 16 |
| Captura de orden (DEC-CAP) | 112 | 71 | 6 | 35 |
| **Total** | **246** | **132** | **35** | **79** |

### 1.2 Responder primero

La priorización vigente es la de `docs/ERP-PENDIENTES.md` §4. Agrupa las fichas en 5 decisiones, ordenadas por
integridad de datos, permisos, fabricación y pagos:

| # | Decisión | Fichas | Por qué primero |
|---|---|---|---|
| DEC-1 | Qué significa cada tipo de paso de una ruta *(Captura de orden, 2026-10-05: Sigue abierta; define el ciclo de prueba en producción (la salida y el regreso físico de la prueba). DEC-CAP-47, decidida por David el 2026-10-05, no la cierra: fija quién responde una prueba y que terminar o entregar con una prueba abierta pide confirmar con motivo. Fichas: DEC-CAP-47; R-142; R-143.)* *(Auditoría, 2026-10-06, AUD-12: sigue abierta; se decide antes de F4/F5.)* | RUT-01 a RUT-05, RUT-07 | Hoy se pagan, consumen y estiman pasos que pueden no ocurrir. Hay que distinguir opcional, condicional, bifurcación, ejecución paralela con sincronización, tiempo de máquina y lote |
| DEC-2 | Datos del paciente: detalle clínico, archivos clínicos y nombre en exportaciones. **Resuelta para el laboratorio por David el 2026-10-04:** el laboratorio ve exactamente lo mismo que el dentista (SPEC de Captura de orden, R-24) *(Captura de orden, 2026-10-05: **Resuelta para el laboratorio por David el 2026-10-04:** el laboratorio ve exactamente lo mismo que el dentista, desde el odontograma hasta todas las especificaciones que pidió (R-24). La lectura del portal la decidió David el 2026-10-05 (DEC-CAP-65): la clínica lee el detalle clínico y las instrucciones de las órdenes que alcanza (R-21, R-36). Fichas: DEC-CAP-45, DEC-CAP-65; R-24.)* *(Segunda ronda, 2026-10-05: David decidió CLI-03, CLI-04, CLI-05 y la exportación de TRV-05: el laboratorio reclasifica archivos con motivo; se registran impresiones y descargas; el nombre del paciente se ve en pantalla para quien fabrica o entrega y el CSV con nombre exige `ordenes.exportar_pacientes`; retención y disociación siguen pendientes de criterio legal.)* | CLI-01 a CLI-05, exportación de TRV-05 | Fabricación sin datos en el sistema; CSV con nombres de paciente para cualquier lector de órdenes |
| DEC-3 | Qué visitas de destajo se pagan y quién las declara *(Captura de orden, 2026-10-05: Sigue abierta; destajo de UP canceladas y de repeticiones. Fichas: DEC-CAP-37, DEC-CAP-54.)* *(D27, 2026-10-05: el destajo de los pasos hechos de una UP cancelada se paga normal; sigue abierta la parte de las repeticiones.)* *(Auditoría, 2026-10-06, AUD-12: sigue abierta para las repeticiones; AUD-08 decidió las correcciones de destajo y nómina.)* | DES-03, DES-07, DES-08 (a), CAL-01 | Las repeticiones se pagan completas aunque el error sea propio |
| DEC-4 | Qué hace un equipo bloqueado. **Decidida por David el 2026-11-30 (DV-1130-08):** el equipo bloqueado impide que entren piezas a su estación; un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo que queda en la bitácora; construido el 2026-12-01 (PRO-FR-014) | EQU-01 a EQU-04 | Se trabaja con equipos fuera de servicio sin aviso; un bloqueo por estación pararía todo |
| DEC-5 | Quién ve remuneración y costos internos. **Decidida por David el 2026-10-05:** se habilita desde la configuración del laboratorio; de fábrica solo la recepcionista; el administrador del laboratorio la reasigna a cualquier usuario (detalle en DES-01). **Construida el mismo día:** rol «Pagos y costos» (ERP-PENDIENTES §11.23) *(2026-10-06, AUD-03: Almacén no ve costos de compra, y la bitácora de auditoría muestra importes solo a quien los ve en su módulo.)* | DES-01, INT-02, TRV-01 (a) | ACC-03 los dejó sin definir; el técnico no ve lo suyo |

Las decisiones posteriores, la configuración y los opcionales están en `docs/ERP-PENDIENTES.md` §1.2.

<details><summary>Lista anterior «Responder primero» (fase 3), conservada como antecedente</summary>


| # | ID | Tema | Por qué primero |
|---|---|---|---|
| 1 | CLI-01, CLI-02, CLI-03 | Quién del laboratorio lee el detalle clínico, el texto libre y los archivos clínicos | Bloquea la fila «Detalle clínico»; privacidad de datos de salud |
| 2 | RUT-01 a RUT-05 | Qué hacen los nodos opcional, condicional, paralelo y decisión; si se publican mientras tanto | Bloquea la fila «Tipos de nodo»; hoy hay pagos, consumos y plazos sobre pasos que pueden no ocurrir |
| 3 | EQU-01, EQU-02 | Si un bloqueo de equipo detiene la producción y a qué alcanza | Bloquea la fila «Bloqueo»; riesgo de parar toda una estación por una máquina |
| 4 | DES-01 y TRV-01 | Vista «mis participaciones» y permisos sobre remuneración (ACC-03: «sin definir») | Bloquea la fila del técnico; privacidad de pagos |
| 5 | CFG-01 | Retirar un precio de una lista | Bloquea la fila de precios; cambia la cotización |
| 6 | INV-02 | Artículos sin caducidad y números de serie | Bloquea la fila de Inventarios; reabre la decisión confirmada de 2026-09-27 |
| 7 | TRV-02 | Mensajería externa (correo, WhatsApp, push) | Bloquea OC por correo y recall externo; define 4 exclusiones |
| 8 | TRV-03 | Autorizar o no tareas programadas | AGENTS.md exige autorización explícita; condiciona avisos de 4 módulos. Resuelta por AUD-100 (2026-10-08) |
| 9 | TRV-05 | Retención y exportación de datos de pacientes | Hoy el CSV con nombre de paciente lo descarga cualquier usuario con `ordenes.leer` |
| 10 | INV-01, FIN-09 | Método de costeo y depreciación | Cambian cifras de valuación, margen y activos (hoy de ejemplo) |
| 11 | DES-08 | Quién declara la participación pagable al completar una estación | La API acepta la participación del avance de cualquier usuario con `produccion.operar`, sin `destajo.registrar` (la interfaz no la envía, pero el comando sí la admite): riesgo de declarar pagos sin el permiso de destajo |

El resto de las [M] es prioridad 2.

</details>

---

## 2. Reconciliación

### 2.1 Las 6 filas «pendiente de decisión» de la matriz

| # | Fila (módulo · texto · línea) | Situación actual (evidencia) | Decisiones que la **bloquean** | Decisiones que la condicionan | Después de decidir |
|---|---|---|---|---|---|
| 1 | Órdenes · «Detalle clínico (dientes, colores, instrucciones)» · matriz :102 · **Resuelta para el laboratorio por David el 2026-10-04 (R-24 de la SPEC de captura); la matriz la pasa a «sin implementar · definido» el 2026-10-05** | El tablero devuelve `clinical_details: {status:'pending_read_policy'}` y no proyecta `details` ni instrucciones (`apps/api/src/modulos/tablero-ordenes.js:11-13,113`). Solo el dentista solicitante lo lee, en `/ordenes` (O-2). | CLI-01, CLI-02, CLI-03, CLI-04, CLI-05 | TRV-01 (P5), TRV-05, ORD-01 (P1), ORD-02 (P7), RUT-02 | Código + migración (permiso de lectura clínica, clase de archivo «clínica», bitácora de lectura) |
| 2 | Producción · «Tipos de nodo opcional/condicional/paralelo/decisión» · matriz :157 | Se guardan; el motor pasa siempre al siguiente nodo sin leer el tipo (`apps/api/src/dominio/flujo.js:59-74`). | RUT-01, RUT-02, RUT-03, RUT-04, RUT-05, RUT-06 | DES-03, DES-08, INV-03, LOG-04, CLI-01 | Según la opción: solo código (omisión controlada, tiempo desatendido) o código + migración (ramas paralelas, resultados de decisión) |
| 3 | Destajo · «Vista "mis participaciones" del técnico» · matriz :176 | El rol técnico no tiene `destajo.leer` (`apps/api/src/semillas/010_base_erp.js:14-15`); recibe 403 (prueba `apps/api/test-erp/destajo.test.js` «permisos de lectura por rol (el servidor responde 403 sin permiso)»). | DES-01, TRV-01 | DES-02, DES-03, DES-04, DES-05 | Código + migración (lectura filtrada por persona y permiso nuevo) |
| 4 | Equipos · «Bloqueo que impide avanzar UP en el tablero» · matriz :193 | Hasta DEC-4 (2026-12-01) era informativo y hoy detiene solo las estaciones configuradas «Detiene» (DV-1201-02): `equipment_blocks` solo se usaba en `apps/api/src/modulos/equipos.js` (y su privilegio y semilla); el motor no lo consulta. | EQU-01, EQU-02, EQU-03, EQU-04 | EQU-05 (`bloquear_en_falla_critica`), TRV-03 | Código (validación al entrar a la estación); migración solo si el bloqueo se liga a nodos o tipos de equipo |
| 5 | Configuración · «Retirar un precio de una lista» e «Importar precios desde archivo» (antes una sola fila) · matriz :222 | No existe retirar precio (`price_list_items` sin estado: `apps/api/migrations/021_clientes.sql:20-27`); importar está deshabilitado. | CFG-01, CFG-02 | FIN-16 | CFG-01: código + migración (y ajuste de `cotizar`); CFG-02: código (CSV) o dependencia nueva (Excel) |
| 6 | Inventarios · «Números de serie y artículos sin caducidad» y «Envío de OC por correo y aviso externo de recall» (antes una sola fila) · matriz :360 | «Enviar» la OC es un registro interno (`apps/api/src/modulos/inventarios/abastecimiento.js:403`); el recall no avisa fuera; todo lote exige vencimiento y no hay series (`apps/api/migrations/016_material_reception.sql:2-5,36-43`). | TRV-02, INV-02, INV-04, INV-05 | — | Correo: servicio externo + código; series: código + migración (y reabrir la decisión 016) |

Las filas 5 y 6 tenían en la matriz el estado mixto «fuera de alcance / pendiente de decisión»; desde la fase 3 la
matriz separa la parte de decisión (CFG-01, INV-02) de la de alcance por confirmar (E-13; E-12 quedó decidido el 2026-12-10: no se construye), como aquí.

### 2.2 Reconciliación con las decisiones enumeradas en el reporte final

| Decisión enumerada | ID | Fila que bloquea | Clase |
|---|---|---|---|
| Método de costeo de inventario | INV-01 | ninguna (afecta «Valor y método de costeo» :357, «Rentabilidad» :323, «Valuación» :324) | [M], solo configuración |
| Método de depreciación, valor residual y fecha base | FIN-09 | ninguna («…método de depreciación: decisión pendiente» :322) | [M], solo configuración |
| Días de crédito de proveedores | FIN-10 | ninguna | [C] |
| Destajo: porcentaje de colaboradores (sin objeto desde CX-08) | DES-02 | condiciona la fila 3 | [M] |
| Destajo: redondeo | DES-04 | condiciona la fila 3 | [M] |
| Destajo: repeticiones | DES-03 | condiciona las filas 2 y 3 | [M] |
| Destajo: demás reglas del informe (unidades, saldo negativo, bonos automáticos (retirado por CX-07: no hay bonos), captura de la participación al completar y quién la declara, periodicidad, pago por minuto, parcial, evidencia, segregación, prioridad) | DES-05 a DES-14 | — | [M]/[C]/[O] |
| Vista de participaciones del técnico | DES-01 | fila 3 | [M] |
| Equipo bloqueado impide avanzar | EQU-01 (y EQU-02 a EQU-04) | fila 4 | [M] |
| Tipos de nodo opcional, condicional, paralelo y decisión | RUT-01 a RUT-05 | fila 2 | [M] |
| Política de lectura del detalle clínico | CLI-01 a CLI-05 | fila 1 | [M] |
| Valores de Logística | LOG-09 a LOG-14 | ninguna | [C] |
| Severidades de alertas e importes de metas (Inteligencia) | INT-04, INT-05 | ninguna | [C] |
| Exclusiones del reporte (fiscal, correo/WhatsApp/push, GPS y mapas, cámara, acceso externo al portal, cobros solo efectivo o transferencia, alta manual en Keycloak) | E-02, E-05, E-06, E-09, E-10, E-08, E-11 | — | sección 5 |
| Finanzas f2: depreciación; días de crédito de proveedores; otros métodos de pago a proveedores; tolerancia de conciliación; mermas por orden; precio de reposición; ajustes de nómina por persona | FIN-09, FIN-10, FIN-11, FIN-12, FIN-13, FIN-14, FIN-15 | — | |
| Finanzas f1: DSO; incobrables; anticipos y notas de cargo; límite de crédito; reembolsos; avisos automáticos; otros métodos; comprobante; tramos y estimaciones | FIN-07, FIN-03, FIN-02, FIN-01, FIN-04, TRV-03, FIN-05, FIN-06, FIN-08 | — | |
| Inteligencia f1/f2 (inactividad y riesgo; severidades; cobertura; metas; rangos; acuse y ventana; origen de NC; Dirección con gestión; saldos con `finanzas.leer`; pronóstico; frescura; entrega anticipada; rotación; comparación por persona y muestra mínima; MTBF/MTTR; proveedores; ventana de caducidad duplicada) | INT-01, INT-04, INT-07, INT-05, INT-08, INT-09, CAL-01, INT-10, INT-03, INT-11, INT-12, INT-09, INT-13, INT-02, INT-14, INT-15, INV-06 | — | |
| Configuración f3 (Coordinación ve solo lo editable; dos ventanas «por caducar»; frecuencia de conteos; método de costeo; SKUs críticos) | CFG-03, INV-06, INV-07, INV-01, INV-08 | — | |
| Logística (valores de ejemplo; catálogo de incidencias; faltantes de caja; destino de devoluciones; etiquetas; recolecciones; cobro en entrega; transferencias; mensajeros; recepción; almacén de salida) | LOG-01 a LOG-14 | — | |
| Otros pendientes de los informes: Rutas, Equipos, Inventarios, Dentistas, Configuración f1 | RUT-06 a RUT-10, EQU-03 a EQU-08, INV-03, DEN-01 a DEN-09, CFG-02 a CFG-06, TRV-04, TRV-05 | — | |

Pendientes de los informes que **ya no son decisiones** (se verificó en el código):
- «Interfaz para capturar capacidad y plazos de estaciones y líneas nuevas» (informe Rutas §6): resuelta en
  Configuración fase 2 (clave desde catálogo y «Otras líneas»).
- «Caducidad de sesión configurable» (informe Configuración f1 §6): retirada el 2026-10-21. La sesión no vence por tiempo
  ni por inactividad (David, punto 1 de `docs/tareas/CAPTURA-DECISIONES-CIERRE.md`); que la duración sea configurable
  queda como opcional, sin construir.
- «Solicitar repuesto» (informe Equipos, entonces fuera de alcance): implementado (matriz :192).

### 2.3 Pendientes P1–P7 de SPEC-02 §10.3

| Pendiente | Estado documental | Dónde queda en este documento |
|---|---|---|
| P1 · Datos mínimos y evidencia por variante para envío y revisión | Abierto (recomendación propuesta) | ORD-01; condiciona CLI-01 |
| P2 · Catálogo inicial: variantes, rutas, primer paso. Recomendación propuesta: «rutas secuenciales con inicio inequívoco; si una variante necesita paralelismo/decisiones desde el inicio, definirlos o mantenerla no incorporable» | Abierto | RUT-06 y RUT-01 a RUT-05 |
| P3, P4 | Resueltos por SPEC-02 v0.5 (una UP por trabajo) | — |
| P5 · Usuarios facultados y alcance por objeto | Parcialmente resuelto por ACC-01…07; «costes/remuneración/precios/reembolsos/borrado» pendientes | TRV-01, DES-01, CLI-01, FIN-04, INT-03 |
| P6 · Backend propio | Implementado con la elección técnica propuesta en SPEC-03 §2 (Fastify + PostgreSQL + Keycloak); SPEC-03 deja pendiente «quién operará» Keycloak | TRV-04 |
| P7 · Punto de aplicación de cambios que alteran fabricación en curso | **Decidida por David (2026-10-05):** producción aplica el cambio desde el siguiente paso no iniciado (propuesta P7, DEC-CAP-67). Se construye con la captura nueva; hoy el cambio productivo sigue pendiente de DEC-2 (H-57, 2026-10-09) | ORD-02, DEC-CAP-67 |

---

## 3. Decisiones destacadas

### 3.1 Nodos opcional, condicional, paralelo y decisión: hoy se recorren en secuencia

#### a) Qué significa cada tipo hoy

| Tipo | En el prototipo | En la base | En las rutas de ejemplo (semilla) | En los documentos |
|---|---|---|---|---|
| obligatorio | Etiqueta azul | Valor por defecto. Es el único tipo con efecto: Calidad y Entrega deben serlo para publicar (`apps/api/migrations/032_rutas.sql:18-38`) | Casi todos los nodos | — |
| opcional | Etiqueta gris. Comentario: un nodo «puede … ser opcional, condicional o paralelo» | Valor admitido por el CHECK (`apps/api/migrations/022_flujo.sql:82`); sin efecto | Ningún nodo | Sin definición |
| condicional | Etiqueta ámbar | Admitido; sin efecto | «Caracterización estética» (R-FIJA-001); «Revestimiento composite» (R-IMP-001) | Sin definición |
| paralelo | Etiqueta violeta | Admitido; sin efecto | «Sinterizado», 90 min (R-FIJA-001) | SPEC-02 §9.6 y SPEC-03 §1: el paralelismo quedó fuera del primer corte, pero «no se eliminan esas necesidades del ERP» |
| decisión | Etiqueta naranja; ni siquiera aparece en el comentario | Admitido; sin efecto | «Prueba de estructura» (R-FIJA-002); «Prueba de dientes» (R-REM-001) | Sin definición. ACC-06: «Laboratorio envía prueba; dentista relacionado, independiente o de clínica, aprueba/solicita ajustes en su alcance» (posible relación, por confirmar) |

El prototipo declara que eran solo etiquetas: «Las rutas son definiciones visuales editables; el motor que las ejecuta no
está implementado aquí» y `NODE_TYPES` solo tiene etiqueta y color
(`lab-inovatech/production-board-v2/apps/web/src/data/rutas.js:1-36`). Su propia partida de ejemplo P-2441-01 muestra el
sinterizado «paralelo» ejecutado en serie antes de la caracterización (mismo archivo, líneas 160-170).

#### b) Qué hace hoy el motor

- **Incorporar:** toda UP empieza en el primer nodo de la versión publicada, sea del tipo que sea
  (`apps/api/src/dominio/flujo.js:125-143`; `first = nodes[0]` en la línea 133).
- **Completar estación:** la UP pasa siempre al siguiente ordinal (`dominio/flujo.js:59-74`; `next = nodes[idx + 1]` en la
  línea 62). `nodosRuta` lee `node_type` (línea 13), pero `avanzarUnidad` no lo usa. Permiso: `produccion.operar`
  (`apps/api/src/modulos/produccion.js:285-286`).
- **Saltar un nodo:** solo con «Adelantar a…», que exige `produccion.supervisar` y motivo y deja un evento `excepcion`
  (`dominio/flujo.js:77-93`; `modulos/produccion.js:300-301`). El rol técnico no tiene `produccion.supervisar`
  (`semillas/010_base_erp.js:15`).
- **Volver atrás:** «Regresar» con tipo y causa; reinicia la inspección (`dominio/flujo.js:96-116`).
- **Modelo:** una UP ocupa un solo nodo y una sola estación a la vez (`migrations/022_flujo.sql:230-249`); los eventos
  admiten 12 tipos y ninguno es «omitido» (`022_flujo.sql:269-270`).
- **Lo que el usuario ve:** el editor lo advierte: «el motor actual recorre todos los nodos en secuencia»
  (`apps/web/src/components/produccion/rutas/EditorRuta.jsx:304`).
- **Efectos laterales verificables:**
  - La ETA y el riesgo de entrega suman todos los nodos restantes, de cualquier tipo, en serie: espera base de la
    estación + minutos estándar (`apps/web/src/lib/flow.js:158-171`; espera base tomada de `produccion.capacidad` en
    `apps/web/src/lib/operacion.js:180`).
  - El material de la receta se planifica por nodo. Al completar una estación con material pendiente en el nodo actual se
    ofrece registrar el consumo (matriz :124). Si el material no se consume, Calidad exige justificación para liberar, o
    bloquea si `materiales_incompletos` vale «bloquear» (`apps/api/src/modulos/calidad.js:89-95`).
  - Destajo: cada salida de estación queda en Destajo como una «visita» (`apps/api/src/modulos/destajo.js:103-104,200`).
    Si el avance trae `data.participacion`, nace una participación pagable
    (`apps/api/migrations/025_destajo.sql:293-335`). La interfaz del tablero hoy no la envía
    (`apps/web/src/components/produccion/ProduccionPage.jsx:116,421`), así que la visita aparece «sin registro» y la
    participación se registra después en Destajo. La tarifa es por estación × línea, con excepción opcional por nodo
    (`apps/api/src/dominio/destajo.js:118`); una segunda visita al mismo nodo es «repetición» (`dominio/destajo.js:29`).
  - Logística solo consolida UP `lista`, es decir, liberadas por Calidad y en Entrega
    (`apps/api/src/modulos/logistica/comandos-salida.js:30-31`).

#### c) Ejemplos concretos con las rutas de ejemplo

Rutas sembradas en `apps/api/src/semillas/015_catalogo_flujo.js:15-71`. Son ejemplos sintéticos (P2 sigue abierto);
4 de las 7 rutas usan tipos no obligatorios.

- **R-FIJA-001 «Corona de zirconio»** (variantes: corona de zirconio, puente de zirconio, carilla de porcelana, inlay de
  composite): escaneo → recepción → diseño CAD → fresado → **Sinterizado (paralelo, 90 min, Producción)** →
  **Caracterización estética (condicional, 25 min, Acabado)** → verificación de ajuste → Calidad → Entrega.
  - El colorante de la corona (0.2), la porcelana de la carilla (2) y la resina del inlay (2) se planifican en
    «caracterización».
  - Si a una corona no le corresponde caracterización, el técnico tiene dos caminos. Puede «completar» un paso que no hizo:
    queda en Destajo una visita «sin registro», que invita a pagarla como paso realizado, y se le ofrece consumir
    colorante. O puede pedir a supervisión «Adelantar», que deja un evento `excepcion`.
  - En una carilla, omitir ese nodo deja sin consumir la porcelana planificada, y Calidad exige justificación.
  - La ETA de esa corona suma unas 6,2 h por estos dos nodos con los valores de ejemplo: Producción 2,4 h de espera base
    + 90 min; Acabado 1,9 h + 25 min. Las suma aunque el sinterizado sea tiempo de horno sin atención o la
    caracterización no aplique. Resultado posible: falsos «en riesgo».
- **R-FIJA-002 «Puente metal-cerámica»**: fundición → **Prueba de estructura (decisión)** → cerámica.
  **R-REM-001 «Prótesis total»** (también parcial acrílica, esquelético, rebase y parcial flexible): montaje →
  **Prueba de dientes (decisión)** → procesado.
  - Hoy la UP «completa» la prueba como cualquier estación.
  - Si el resultado es negativo, se registra un regreso manual con tipo y causa, y la segunda visita cuenta como
    repetición para destajo.
  - Si «prueba» significa enviar la prueba al dentista (inferencia por las etiquetas; ACC-06): no hay estado «en
    clínica», el tiempo fuera se cuenta como espera en Acabado y Logística no puede despachar la prueba porque la UP no
    está `lista`.
- **R-IMP-001 «Barra de fijación sobre implantes»** (variantes: barra de fijación, prótesis híbrida): verificación de
  tornillos → **Revestimiento composite (condicional)**. La resina de la prótesis híbrida (25) se planifica en ese nodo.

#### d) Riesgos de la situación actual

1. **Una UP pasa por un nodo opcional o condicional que no aplica.** Quedan dos salidas. Completarlo sin hacerlo deja una
   visita falsa, que puede pagarse a destajo, contamina el WIP, la espera y la capacidad de la estación, y ofrece consumir
   material. Adelantar exige supervisión, genera una «excepción» por algo normal y crea un cuello de botella, porque el
   técnico no puede hacerlo.
2. **Material planificado en un nodo condicional:** si se omite, la reserva queda pendiente y Calidad pide justificación
   (o bloquea).
3. **Tiempo de máquina contado como tiempo de persona:** el sinterizado (90 min de horno) ocupa la estación Producción en
   el tablero y suma a la ETA como si una persona trabajara; se sobrestiman plazos y utilización. Esto es un problema de
   tiempo desatendido o de lote, no de paralelismo de la ruta (ver RUT-03).
4. **Decisión sin resultado estructurado:** el «no aprobado» se modela como regreso manual. No hay a dónde enviar la UP
   según el resultado, ni registro del resultado, ni ciclo de prueba con el dentista.
5. **Condiciones que dependen del detalle clínico** (p. ej., si se pidió caracterización): hoy el laboratorio no ve ese
   detalle en el sistema (sección 3.3), así que no puede evaluarlas con datos.

#### e) Opciones y qué cambiaría

| Tipo | Opción | Qué cambia | Tipo de cambio | Riesgo |
|---|---|---|---|---|
| Todos | 0. Mantener la secuencia y declararlo (hoy) | Nada | — | Los riesgos 1 a 5 permanecen |
| Todos | 1. Política transitoria: no publicar rutas con tipos distintos de «obligatorio» hasta definirlos, o pedir confirmación explícita | Regla de validación al publicar | Código | Las rutas de ejemplo tendrían que rehacerse; las alternativas se modelan como rutas o variantes distintas |
| Opcional, condicional | 2. Omisión controlada: «Omitir nodo» con motivo por quien opera (o por supervisión), con evento propio (no `excepcion`), sin participación de destajo, liberando la reserva de material de ese nodo y sin exigir justificación en Calidad por ese material | Comando, evento, reservas, Calidad y ETA | Código + migración (nuevo tipo de evento en el CHECK de 022) | Abuso de la omisión: exige motivo y auditoría |
| Condicional | 3. Condición automática según los datos del trabajo (variante, detalle) | Reglas por nodo evaluadas al incorporar | Código + migración + reglas clínicas confirmadas + lectura clínica (CLI-01) | Inventar reglas clínicas (AGENTS.md lo prohíbe sin información confirmada) |
| (Ninguno: no es un tipo de flujo) | 4. Tiempo de máquina desatendido como atributo del paso (horno, sinterizado): la pieza sigue en ese paso, en secuencia, sin ocupar a una persona | ETA, capacidad de personal, eficiencia | Código (+ columna en el nodo) | No es ejecución paralela. Aplica si el laboratorio usó «paralelo» para decir «máquina» |
| (Ninguno: no es un tipo de flujo) | 4b. Lote: varias UP comparten un ciclo de máquina (el horno sinteriza varias coronas juntas) | Capacidad por ciclo, espera de lote | Código + migración | Tampoco es ejecución paralela de una UP |
| Paralelo | 5. Ejecución paralela real con sincronización: la UP, o partes de ella, está en dos pasos a la vez y un paso de unión espera a que terminen todas las ramas | Modelo de UP (varias posiciones), definición de ramas y unión en la ruta, tablero, Calidad, destajo, capacidad | Código + migración amplia | Complejidad alta; riesgo en las compuertas de Calidad. Es la única opción que implementa «paralelo» como flujo |
| Decisión | 6. Resultado estructurado definido en la ruta (p. ej., «aprobado → siguiente», «ajuste → nodo X») | Definición de ruta y comando de resultado | Código + migración | Requiere que el laboratorio liste los resultados |
| Decisión | 7. Ciclo de prueba con el dentista (ACC-06): estado «en prueba», envío y retorno por Logística, respuesta registrada por el laboratorio (no hay acceso externo) | Producción, Logística, Órdenes | Código + migración amplia | Alcance grande; si se quiere avisar al dentista, depende de TRV-02 |

#### f) Recomendación (recomendación, no aprobada)

- **Ahora:** opción 1. Además, pedir al laboratorio el catálogo real (RUT-06) marcando qué nodos de cada ruta no siempre
  aplican.
- **Después:**
  - opción 2 para opcional y condicional (decisión humana con motivo, sin reglas clínicas inventadas);
  - para lo marcado «paralelo», preguntar primero qué significa en la práctica. Si es horno o máquina, no es paralelismo: el paso se reclasifica como obligatorio con tiempo de máquina (opción 4) o con capacidad por lote (4b). Solo si una variante fabrica partes a la vez y las une después, opción 5 con su sincronización;
  - opción 6 para decisión, solo cuando el laboratorio liste los resultados posibles;
  - la opción 7, como fase aparte.
- **Justificación:** es lo mínimo que elimina pagos, consumos y excepciones por pasos que no ocurren. Además, coincide con
  la recomendación P2 de SPEC-02 y no obliga a definir reglas clínicas.
- **Preguntas concretas:** RUT-01 a RUT-05 (sección 4.3).

### 3.2 Bloqueo de equipos

#### a) Qué hace hoy

- Un bloqueo nace de dos formas:
  - a mano, con «Registrar bloqueo»;
  - solo, al registrar una falla de severidad alta, si `equipos.mantenimiento.bloquear_en_falla_critica` es verdadero
    (`apps/api/src/modulos/equipos.js:806`). El valor de ejemplo es verdadero (`semillas/060_equipos.js:79`).
- Al crearlo, el sistema (`modulos/equipos.js:167-188`):
  - copia la estación del equipo;
  - cuenta las UP no entregadas que están **hoy en esa estación**;
  - deja un evento en el historial;
  - avisa con severidad crítica a quien tenga `equipos.leer`.
- La consulta `/equipos/bloqueos` muestra como «UP afectadas» las UP no entregadas de la estación, «no atribuidas a una
  máquina concreta», y aparte cuántas son de la misma sede (`modulos/equipos.js:465-489`).
- **(Histórico, antes de DEC-4.)** `equipment_blocks` no aparece en el motor (`dominio/flujo.js`) ni en Producción. Una UP entra, se inicia y
  sale de una estación bloqueada sin aviso en el tablero. Inteligencia lo dice en su catálogo: «Son informativos: el
  tablero de producción no se detiene por ellos» (`apps/api/src/dominio/inteligencia-kpis.js:151-152`).
- **Quién crea y libera:** `equipos.gestionar` (`modulos/equipos.js:15-16,786-787`). En la propuesta de roles lo tienen
  Administración y Almacén; el técnico solo lee.
- **Prueba:** `apps/api/test-erp/equipos.test.js` «falla crítica: bloqueo automático de la estación, UP afectadas desde la
  base, aviso y liberación al cerrar». Incluye que el técnico recibe 403 al registrar la falla.

#### b) Qué UP se afectarían

Depende de la regla que se elija:

1. Las que ya están en la estación (lo que hoy se cuenta).
2. Las que tienen su **siguiente** nodo en la estación. Se detendrían al «Completar» la estación anterior. Es la
   propuesta del informe de Equipos, §7: validar el destino en avance, adelanto y regreso con un 409
   `ESTACION_BLOQUEADA`, condicionado a una opción nueva de `equipos.mantenimiento`.
3. Las que pasarán por ella más adelante (solo afecta la ETA y el riesgo).

**Ejemplo con la semilla:**
- La estación «Producción» agrupa cuatro equipos: EQ-01 Fresadora Norte, EQ-03 Fresadora industrial Sur, EQ-04 Horno de
  sinterización Norte y EQ-07 Sinterizador Sur (`semillas/060_equipos.js:15-21`).
- EQ-03 tiene una falla crítica con bloqueo vigente (`060_equipos.js:221-225`).
- Todas las rutas de ejemplo pasan por «Producción»: fresado, sinterizado, encerado, fundición, procesado acrílico,
  termoformado y vaciado.
- Con un bloqueo duro por estación, la falla de una fresadora de la Sede Sur detendría el trabajo de todas las líneas y
  sedes, aunque la fresadora de Norte y los hornos estén disponibles. En la semilla, «Producción» es una sola estación,
  sin sede, que agrupa equipos de Norte y Sur; la sede de una estación es opcional
  (`apps/api/migrations/022_flujo.sql:17`) y las rutas no distinguen sede.

#### c) Opciones

| Opción | Qué hace | Tipo de cambio | Riesgos |
|---|---|---|---|
| A. Informativo (hoy) | Nada en el tablero | — | Se trabaja con un equipo fuera de servicio sin aviso; posibles reprocesos; el bloqueo pierde utilidad |
| A+. Informativo visible | Aviso en la tarjeta de la UP y en la columna de la estación; confirmación al completar hacia una estación con bloqueo | Código | No impide; depende de la disciplina |
| B. Bloqueo duro por estación | 409 al entrar a una estación bloqueada, activable con una opción nueva de `equipos.mantenimiento` | Código (amplía el esquema del ámbito; sin migración) | Sobrebloqueo en estaciones con varias máquinas o sedes; colas; presión para liberar bloqueos «en falso» |
| B+. Duro con excepción | B, más «forzar» con `produccion.supervisar` y motivo (evento `excepcion`) | Código | Excepciones frecuentes si la estación agrupa equipos |
| C. Por requisito de equipo | Cada nodo declara el tipo de equipo que necesita; solo se bloquea si no queda ningún equipo disponible de ese tipo (opcionalmente por sede) | Código + migración | Requiere el catálogo real de equipos por nodo |
| D. Capacidad reducida | El bloqueo resta capacidad a la estación y alimenta ETA y riesgo, sin impedir | Código | No evita usar el equipo dañado |

#### d) Recomendación (recomendación, no aprobada)

- **Ahora:** A+ (visibilidad y confirmación).
- **Después:** elegir entre B y C cuando el laboratorio confirme cómo agrupa sus equipos por estación. Si una estación
  equivale a un equipo, basta B+; si no, conviene C.
- **Antes de cualquier bloqueo duro:** resolver EQU-03 (hoy el técnico que detecta la falla no puede registrarla) y
  revisar el valor de `bloquear_en_falla_critica` (EQU-05). Con un bloqueo duro, ese valor detendría la producción de
  forma automática.
- **Preguntas concretas:** EQU-01 a EQU-04 (sección 4.4).

### 3.3 Permisos sobre el detalle clínico

#### a) Qué datos existen (SPEC-03 §12 y migraciones)

- **Detalle estructurado por trabajo** en `work_versions.details` (JSONB): variante, arcada, colores de trabajo,
  sustrato y encía (guía y tono), y posiciones (diente FDI, ausente, soporte, función, tratamientos, material, componente,
  `confirmed`) (`apps/api/migrations/001_capture.sql:108-110`; SPEC-03 §12).
- **Texto libre del dentista:** `instructions` de la cabecera (`001_capture.sql:92`) y de cada trabajo, y `description`
  del trabajo (`001_capture.sql:108-109`).
- **Identificación del paciente:** `patient_reference`, el nombre en la cabecera (`001_capture.sql:91`; ACC-01).
- **Archivos** de la orden y de la UP: el sistema admite STL, PLY, DICOM e imágenes (`apps/api/src/dominio/archivos.js:19-28`).
- **Texto libre del laboratorio:** observaciones de revisión y notas internas de la orden.

#### b) Quién los ve hoy

| Dato | Quién lo ve | Evidencia |
|---|---|---|
| Detalle estructurado (captura) | Solo el dentista solicitante, en su contexto de dentista, en `GET /api/v1/orders/:id` (O-2, D1–D7). Recepción, administración del laboratorio, técnico y administrador de clínica reciben `not_authorized` (D5). | `apps/api/src/order-access.js:84-90`; `apps/api/src/orders.js:118`; pruebas `apps/api/test-erp/nucleo-alta.test.js` «O2-7 recepción que capturó y personal del laboratorio: sin lectura dental» y «O2-D decisión clínica de los contextos que la semilla erp no tiene (de O2-1, O2-2, O2-3, O2-4, O2-6 y O2-7), sobre la orden real», y `tests/erp-lectura-clinica.e2e.mjs` |
| Detalle estructurado (ERP) | Nadie. El tablero responde `pending_read_policy`. | `modulos/tablero-ordenes.js:11-13,113`; texto en la interfaz (`apps/web/src/components/produccion/orden/Resumen.jsx:160`) |
| Instrucciones y descripción | Nadie: se excluyen de toda proyección | SPEC-02 §9.1.1 («Los campos libres no clasificados … se excluyen conservadoramente … para impedir que transporten importes») |
| Nombre del paciente | Todo usuario con `ordenes.leer`, incluidos técnico, recepción, logística, almacén y calidad: listado, detalle, impresión y CSV de hasta 20 000 órdenes | `modulos/tablero-ordenes.js:21,416-428`; `apps/web/src/components/ordenes/impresion.js:21,35` |
| Archivos de la orden | Quien tenga `ordenes.leer`, `produccion.leer` o `calidad.leer`. Las clases de visibilidad son operacional, comercial e interna; no hay «clínica» | `modulos/tablero-ordenes.js:68`; `apps/api/src/modulos/archivos.js:17` |
| Observaciones de revisión | `ordenes.leer`, en el detalle del tablero | `modulos/tablero-ordenes.js:102` |

**Observación:** el texto de la interfaz de Producción remite a «Órdenes → captura». Pero ahí el personal del laboratorio
recibe `not_authorized` (D5), y técnico, coordinación y calidad ni siquiera tienen contexto de órdenes (en las semillas,
solo administración y finanzas tienen contexto `lab_admin` y recepción `lab_staff`). En la práctica, **nadie del
laboratorio lee el detalle clínico en el sistema**.

#### c) Qué debe decidir la política

- **Quién:** qué roles, o solo quien tiene la UP en su estación.
- **Qué campos:** estructurados, texto libre, archivos, nombre del paciente.
- **Dónde:** detalle de orden o de UP, inspección, impresión, exportación.
- **Cuándo:** p. ej., solo mientras la UP está en flujo.
- **Con qué registro:** bitácora de lecturas.
- **Retención:** cuánto tiempo se conserva (TRV-05).

D5 se decidió para la lectura de la captura «en este corte». No se reinterpreta aquí: dar lectura interna requiere una
decisión explícita nueva.

#### d) Riesgos de privacidad y de operación

- **Sin lectura interna:** el taller fabrica e inspecciona sin ver dientes ni colores en el sistema. Se usan canales
  paralelos (papel, mensajería, capturas de pantalla) sin control ni auditoría, con riesgo de errores de fabricación.
- **Con lectura amplia:** cualquier rol con `ordenes.leer` vería datos de salud unidos al nombre del paciente; la
  impresión y la exportación multiplican copias.
- **El texto libre puede llevar importes** (el motivo original de excluirlo) u otros datos personales.
- **Los archivos clínicos** (fotos intraorales, escaneos, DICOM) ya los lee cualquier rol con `produccion.leer` u
  `ordenes.leer` si se suben como «operacional». La política de archivos y la del detalle deben coincidir.
- **Sin bitácora de lectura** no se puede demostrar quién vio qué.
- **La política de privacidad configurada no se aplica:** `seguridad.privacidad` (retención, anonimizar, permitir
  exportación) no tiene efecto en el código (TRV-05).

#### e) Opciones

| Opción | Quién | Qué ve | Tipo de cambio |
|---|---|---|---|
| A. Sin lectura interna (hoy) | Nadie del laboratorio | — | — |
| B. Lectura estructurada por permiso explícito | Roles que fabrican o inspeccionan (técnico, coordinación, calidad) con un permiso nuevo, p. ej. `ordenes.clinico` | Los campos aprobados en D4 (sin texto libre ni `confirmed`), revisión vigente; en el detalle de orden/UP y en la inspección; nunca en listados ni CSV | Código + migración (permiso; reutiliza la proyección cerrada `projectDentalRead`) |
| C. B más instrucciones | Igual que B | Además el texto libre, una vez clasificado | Código (+ migración si se guarda la clasificación) |
| D. Por asignación | Solo quien tiene la UP en su estación o asignada | Igual que B | Código + modelo de asignación |

Complementos para cualquier opción distinta de A: bitácora de lecturas (migración), clase de archivo «clínica» (CLI-03) y
minimizar el nombre del paciente (CLI-05).

#### f) Recomendación (recomendación, no aprobada)

- **Opción B**, con bitácora de lectura, sin CSV y con la clase «clínica» para archivos.
- **Opción C en una segunda etapa**, si el laboratorio confirma que el taller necesita las instrucciones y define cómo
  separar lo económico.
- **Justificación:** mínimo privilegio, y reutiliza la proyección ya aprobada para el dentista (D4) sin tocar D1–D7.
- **Preguntas concretas:** CLI-01 a CLI-05 (sección 4.2).

---

## 4. Catálogo de decisiones

### 4.1 Transversales

**TRV-01 [M] · Matriz de roles y permisos (P5)**
- **Pregunta:** ¿Acepta como base la propuesta de 9 roles sembrada o la ajusta? En particular:
  - (a) quién ve costos internos y remuneración (ACC-03: «sus permisos siguen sin definirse»). **Decidida por David el
    2026-10-05 (DEC-5):** de fábrica solo Recepción; el administrador lo reasigna por usuario (ver DES-01); (desde el 2026-12-08 de fábrica nadie lo tiene, David);
  - (b) si el técnico lee órdenes completas, incluido el CSV con pacientes;
  - (c) si Dirección es solo lectura;
  - (d) si Almacén gestiona Equipos;
  - (e) si Recepción gestiona órdenes.
- **Hoy:** propuesta de ensayo editable en Configuración → Roles, «P5 sigue abierto»
  (`apps/api/src/semillas/010_base_erp.js:5-6,9-26`). Cada petición vuelve a autorizar. `configuracion.usuarios` solo lo
  concede el propietario.
- **Impacto:** seguridad y privacidad (alto); operativo. Sin cambio de modelo, salvo permisos nuevos.
- **Recomendación (no aprobada):** revisar rol por rol con el laboratorio, empezando por remuneración (DES-01), clínico
  (CLI-01) y exportación (TRV-05).
- **Alternativa:** mantener la propuesta hasta tener usuarios reales; no se recomienda con datos reales.
- **Cambio:** Configuración (Roles); migración si se crean permisos.
- **Filas:** «Módulos visibles por permiso» (:68), «Roles» (:208); condiciona las filas 1 y 3.

**TRV-02 [M] · Mensajería externa (correo, WhatsApp, push)**
- **Pregunta:** ¿En esta fase el sistema debe enviar mensajes fuera del laboratorio? Si sí:
  - ¿por qué canal: correo propio por SMTP, WhatsApp, push?
  - ¿para qué eventos: OC al proveedor, recall a clínicas, cobranza, invitaciones?
  - ¿con qué datos? Nunca clínicos.
- **Hoy:**
  - Solo hay avisos en el panel. La preferencia de correo se guarda pero no se envía: `notificaciones.canales` vale
    {panel: true, correo: false, push: false} (`semillas/010_base_erp.js:153`; `ERP-DISENO.md` §2.3).
  - «Enviar» una OC es un registro interno (`modulos/inventarios/abastecimiento.js:403`).
  - El recall no avisa fuera y no hay chat.
- **Impacto:**
  - operativo;
  - infraestructura: proveedor externo; si es de pago, la restricción del encargo exige necesidad demostrada;
  - privacidad: los datos salen del sistema;
  - modelo: bitácora de envíos.
- **Recomendación (no aprobada):** mantenerlo fuera en esta fase. Si hay necesidad, empezar por correo SMTP del
  laboratorio solo para OC y recall, sin datos clínicos y con bitácora.
- **Alternativas:** WhatsApp Business (servicio de pago); comunicación siempre manual.
- **Cambio:** Código + migración + servicio externo.
- **Filas:** 6 (:360); «Avisos (campana)» (:70); exclusiones E-01, E-04, E-05 y E-13.

**TRV-03 [M] · Tareas programadas (planificador local)**
- **Pregunta:** ¿Autoriza explícitamente un planificador dentro de la API, sin servicios externos, que evalúe y emita
  avisos sin intervención? ¿Con qué frecuencia y para qué: saldos vencidos, alertas de Equipos y Logística, pronóstico
  semanal, retención de datos?
- **Hoy:**
  - El único proceso periódico es el despachador de eventos de reservas de material
    (`apps/api/src/dispatcher.js:78-81`).
  - Equipos emite avisos al abrir Alertas o al registrar uso; Logística, con el botón «Evaluar y avisar».
  - La regla de aviso `finanzas.vencido` existe (`010_base_erp.js:106`). Desde el bloque F (2026-10-03) se evalúa bajo
    demanda con «Evaluar y avisar vencidos» en Finanzas › Cuentas por cobrar; la evaluación periódica sigue siendo esta decisión.
  - El pronóstico se registra a mano (`apps/api/src/modulos/inteligencia.js:513-514`).
  - AGENTS.md: «No activar … cron … sin autorización explícita».
- **Impacto:** operativo (avisos tardíos u olvidados); seguridad e infraestructura (proceso en segundo plano); datos
  (retención).
- **Recomendación (no aprobada):** autorizar un único planificador interno, con registro de ejecuciones y desactivable
  en Configuración.
- **Alternativa:** seguir manual y documentar quién evalúa y cuándo.
- **Cambio:** Código (+ migración si se registra cada ejecución).
- **Filas:** «Alertas» de Logística (:295); «Bloqueos…; alertas» de Equipos (:190); «Pronóstico semanal» (:384);
  exclusión E-14.

- **Resuelta por AUD-100 (2026-10-08):** planificador interno, apagado de fábrica, construido en la etapa 6 (migración
  076). El pronóstico semanal entra por AUD-122 (construida el 2026-10-08, 078); la retención de datos sigue en TRV-05.

**TRV-04 [M] · Identidad: operación de Keycloak, alta de cuentas y segundo factor**
- **Pregunta:** ¿Quién opera Keycloak? ¿Las cuentas se siguen creando a mano (hoy) o las debe crear la invitación? ¿Se
  exige segundo factor a algún rol (administración, finanzas, dirección)?
- **Hoy:**
  - La invitación registra la intención. Crear el usuario en Keycloak y vincular `(issuer, subject)` son pasos manuales
    del propietario (`apps/api/migrations/020_administracion_accesos.sql:10-11`; informe Configuración §6).
  - El correo de acceso y el segundo factor viven en el proveedor de identidad (matriz :226).
  - SPEC-03 §2: «sigue pendiente confirmar quién operará ese servicio».
  - `accesos.politica.verificacion_automatica` no tiene efecto en el código.
- **Impacto:** seguridad (altas, bajas, segundo factor); operativo.
- **Recomendación (no aprobada):** mantener el alta manual documentada en esta fase y activar OTP en Keycloak para
  administración y finanzas. Es configuración del proveedor, sin desarrollo. Automatizar el alta obligaría a guardar una
  credencial administrativa del proveedor dentro de la API.
- **Cambio:** configuración del proveedor; automatizar = Código.
- **Filas:** «Usuarios…» (:207), «Correo de acceso y 2FA» (:226); exclusiones E-03 y E-11.
- **Captura de orden (SPEC §15.4, 2026-10-05):** Siguen abiertas; ahora hay usuarios externos. Mientras tanto, alta manual documentada en Keycloak y segundo factor para quien ve dinero (DEC-CAP-39, aprobada). Fichas: DEC-CAP-39; R-17.
- **Decidida por David (2026-10-06), AUD-18:** alta por invitación vinculada al aceptar, segundo factor para Administración y para quien vea dinero o costos, bloqueo por intentos, y recuperar el acceso desactiva la cuenta anterior. El proveedor lo opera David hasta D9 y D10.
- **Segundo factor, superado (2026-12-06):** PLA-09, opción A («sin segundo factor por ahora», `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md`, cierre del 2026-11-10 en la misma fila), y `apps/api/src/oidc.js` («nadie entra con segundo factor», David, 2026-10-21) prevalecen sobre las líneas anteriores de esta ficha que piden segundo factor para Administración o para quien vea dinero (la recomendación de OTP, DEC-CAP-39 y AUD-18). Lo demás de AUD-18 (alta por invitación, bloqueo por intentos, recuperar el acceso desactiva la cuenta anterior) sigue.

**TRV-05 [M] · Datos personales: retención, disociación y exportación**
- **Pregunta:** ¿Cuánto tiempo se conservan las órdenes y los datos del paciente? ¿Se disocia el nombre del paciente al
  vencer ese plazo? ¿Quién puede exportar listados con el nombre del paciente?
- **Hoy:**
  - `seguridad.privacidad` = {retencion_anios: 3, anonimizar_pacientes: false, permitir_exportacion: true}. Son valores de
    ejemplo y ningún código los aplica: solo aparecen en `010_base_erp.js:154` y en el esquema
    (`apps/api/src/ajustes/base.js:80`).
  - El CSV de órdenes incluye el nombre del paciente para cualquier usuario con `ordenes.leer`
    (`modulos/tablero-ordenes.js:416-428`).
  - La historia es inmutable: tablas solo de alta.
- **Impacto:** legal y privacidad (alto); modelo (disociar sobre historia inmutable); operativo.
- **Recomendación (no aprobada):** pedir criterio legal. Mientras tanto, exigir un permiso explícito para exportar con
  nombre de paciente.
- **Cambio:** Código (exportación). Retención y disociación = Código + migración + TRV-03.
- **Filas:** «Exportar» (:87); fila 1.
- **Captura de orden (SPEC §15.4, 2026-10-05):** La exportación a exocad es otra salida de datos del paciente. Para ella, DEC-CAP-45 (aprobada por David el 2026-10-05) fija quién exporta (lectura clínica y permiso de exportación), el registro de cada exportación y si el archivo lleva el nombre del paciente o el folio; fuera de exocad siguen abiertas. Fichas: DEC-CAP-45.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** sustituye a «fuera de exocad siguen abiertas» en la exportación. Se aprueba la recomendación: exportar listados (CSV) con el nombre del paciente exige un permiso explícito, `ordenes.exportar_pacientes` [I nombre]; el nombre se ve en pantalla para quien fabrica o entrega (CLI-05). La retención y la disociación quedan pendientes de criterio legal y no se fija plazo. Fichas: DEC-CAP-45; R-34, R-158.
- **Decidida por David (2026-10-05):** [O] se aprueba la recomendación, junto con CLI-05: permiso explícito para exportar con nombre de paciente; retención y disociación, pendientes de criterio legal, sin plazo.

### 4.2 Órdenes y detalle clínico

**CLI-01 [M] · Lectura interna del detalle clínico estructurado**
- **Resuelta para el laboratorio por David el 2026-10-04 (DEC-2; R-24 de `docs/specs/SPEC-CAPTURA-ORDEN.md`):** todo usuario
  del laboratorio con acceso a la orden (captura, revisión, producción, calidad y exportación) ve lo mismo que el dentista.
  Equivale a la opción (d). Falta construirla con la captura de orden. Nota del 2026-10-05: esta ficha no se había
  actualizado.
- **Pregunta:** ¿Qué roles del laboratorio pueden ver dientes, colores, soportes y materiales de cada trabajo?
  - (a) nadie, como hoy;
  - (b) técnico, coordinación y calidad, con un permiso explícito;
  - (c) solo quien tiene la UP en su estación;
  - (d) otro.
- **Hoy:** ver la sección 3.3. Solo el dentista solicitante lo lee (O-2); el ERP no lo proyecta
  (`modulos/tablero-ordenes.js:11-13,113`).
- **Impacto:** privacidad (datos de salud); operativo (fabricación e inspección); modelo (permiso nuevo).
- **Recomendación (no aprobada):** (b), con bitácora de lectura.
- **Alternativa:** (c), si se quiere mínimo privilegio estricto.
- **Cambio:** Código + migración.
- **Filas:** 1 (:102).

**CLI-02 [M] · Instrucciones y descripción (texto libre)**
- **Resuelta para el laboratorio (R-24, 2026-10-04):** el laboratorio ve las instrucciones y la descripción igual que el
  dentista, sin clasificarlas antes. Lo que lee el portal es DEC-CAP-65.
- **Pregunta:** ¿Quien lea el detalle clínico debe ver también las instrucciones del dentista (de la orden y de cada
  trabajo) y la descripción? ¿Hay que clasificarlas antes, separando indicaciones técnicas de comentarios con importes o
  datos personales?
- **Hoy:** se excluyen de toda proyección (SPEC-02 §9.1.1). SPEC-03 §11 (entrega v0.3) deja como siguiente paso «Definir
  devolución clasificada de instrucciones sin exposición económica».
- **Impacto:** operativo; privacidad; posible exposición de economía (ACC-03).
- **Recomendación (no aprobada):** no mostrarlas hasta definir la clasificación. Si el taller las necesita, capturar
  aparte unas «indicaciones de fabricación».
- **Cambio:** Código (+ migración si se agrega un campo clasificado).
- **Filas:** 1.

**CLI-03 [M] · Archivos clínicos**
- **Resuelta para el laboratorio (R-24, 2026-10-04):** los archivos de la orden los ve todo usuario del laboratorio con
  acceso a la orden. La clase de los archivos que ve el portal sigue en DEC-CAP-42.
- **Pregunta:** ¿Escaneos STL/PLY, DICOM y fotos de pacientes deben tener una visibilidad «clínica» sujeta a la misma
  regla que CLI-01?
- **Hoy:**
  - Los archivos de la orden los lee cualquiera con `ordenes.leer`, `produccion.leer` o `calidad.leer`
    (`modulos/tablero-ordenes.js:68`).
  - Las clases de visibilidad son operacional, comercial e interna (`modulos/archivos.js:17`).
  - El sistema admite STL, PLY y DICOM (`dominio/archivos.js:19-28`).
- **Impacto:** privacidad (alto si hay fotos o tomografías); modelo.
- **Recomendación (no aprobada):** agregar la clase «clínica» con la regla de CLI-01.
- **Alternativa:** no subir archivos clínicos al ERP en esta fase.
- **Cambio:** Código + migración.
- **Filas:** 1; «Archivos: adjuntar, abrir, retirar» (:101).
- **Captura de orden (SPEC §15.4, 2026-10-05):** Sigue abierta en el registro del ERP. DEC-CAP-42 (aprobada por David el 2026-10-05) decidió que hay archivos internos, que nunca salen al portal, y comerciales, que solo ve quien ve dinero (R-147). La recomendación aprobada no respondió si se reclasifican los archivos viejos para que salgan al portal, quién lo hace y desde qué clase: eso sigue abierto en CLI-03, que es del registro del ERP. Mientras tanto ningún archivo viejo sale al portal y `attachment_visibility_changes` no se crea [I]. Fichas: DEC-CAP-42.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** resuelta para la captura; sustituye a la viñeta anterior. El laboratorio puede reclasificar un archivo, viejo o nuevo, para que salga al portal (de interno o comercial a compartido) o al revés, con motivo de 1 a 500 caracteres. El cambio queda en un registro de solo alta, `attachment_visibility_changes` [I], con quién y cuándo, y exige el permiso `ordenes.gestionar` [I]. La clínica nunca reclasifica. Fichas: DEC-CAP-42; R-147; §5.10; §5.15.
- **Decidida por David (2026-10-05):** [O] sí se reclasifica: solo el laboratorio, en ambos sentidos, con motivo y registro de solo alta.

**CLI-04 [M] · Dónde se muestra el detalle y si se registra la lectura**
- **En parte resuelta (R-24, 2026-10-04):** el detalle se muestra donde se trabaja la orden: captura, revisión, producción,
  calidad, la hoja de producción (R-189) y la exportación a exocad (R-150). Sigue abierto si se registra cada lectura; el
  CSV va con CLI-05.
- **Pregunta:** Si se aprueba la lectura interna:
  - ¿en qué pantallas? Detalle de orden, tarjeta o línea de tiempo de la UP, inspección de Calidad, hoja de trabajo
    impresa, CSV.
  - ¿Se registra cada lectura: quién, cuándo y qué orden?
- **Hoy:**
  - Ninguna pantalla interna lo muestra.
  - La impresión y el CSV llevan el paciente, pero no el detalle (`apps/web/src/components/ordenes/impresion.js:21,35`;
    `modulos/tablero-ordenes.js:425-428`).
  - La bitácora solo registra cambios, no lecturas.
- **Impacto:** privacidad (copias impresas o exportadas); modelo (bitácora).
- **Recomendación (no aprobada):** detalle de orden o UP e inspección; sin CSV; impresión solo si se decide una hoja de
  trabajo interna; bitácora de lectura.
- **Cambio:** Código + migración.
- **Filas:** 1; «Imprimir orden» (:86); «Exportar» (:87).
- **Captura de orden (SPEC §15.4, 2026-10-05):** Imprimir y descargar son lecturas: se registran si CLI-04 decide la bitácora de lectura.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** se registran las impresiones y las descargas del detalle clínico, de la hoja de producción (R-189) y de los archivos: quién, cuándo, qué orden y qué salió; la exportación a exocad ya se registra (R-150). No se registra cada vez que alguien abre la pantalla. Tabla de solo alta [I], consultable desde la historia de la orden [I]. Fichas: DEC-CAP-45; R-150, R-189; §5; §14.
- **Decidida por David (2026-10-05):** [O] se registran impresiones y descargas (quién, cuándo, qué orden y qué salió); no se registra abrir la pantalla.

**CLI-05 [M] · Nombre del paciente en listados y exportación**
- **Sigue abierta:** R-24 no la resuelve. La SPEC de captura la deja aquí y en TRV-05. *(Decidida por David el 2026-10-05: ver abajo.)*
- **Pregunta:** ¿Todos los roles con `ordenes.leer` deben ver el nombre del paciente en listado, detalle, impresión y
  CSV? ¿O a algunos (técnico, logística, almacén) les basta el folio?
- **Hoy:** lo ve todo usuario con `ordenes.leer`, y el CSV lo incluye (`modulos/tablero-ordenes.js:21,425-428`).
- **Impacto:** privacidad; operativo (identificar trabajos).
- **Recomendación (no aprobada):** mantenerlo en pantalla para quien fabrica o entrega, y quitarlo del CSV salvo permiso
  explícito (TRV-05).
- **Cambio:** Código.
- **Filas:** «Listado» (:80); «Exportar» (:87).
- **Captura de orden (SPEC §15.4, 2026-10-05):** La exportación a exocad es otra salida de datos del paciente. Para ella, DEC-CAP-45 (aprobada por David el 2026-10-05) fija quién exporta (lectura clínica y permiso de exportación), el registro de cada exportación y si el archivo lleva el nombre del paciente o el folio; fuera de exocad siguen abiertas. Fichas: DEC-CAP-45.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** deja de estar abierta. Se aprueba la recomendación: el nombre del paciente se ve en pantalla para quien fabrica o entrega; exportar listados (CSV) con el nombre del paciente exige `ordenes.exportar_pacientes` [I nombre]. Retención y disociación siguen en TRV-05, pendientes de criterio legal. Fichas: DEC-CAP-45; R-34, R-158.
- **Decidida por David (2026-10-05):** [O] se aprueba la recomendación: nombre en pantalla para quien fabrica o entrega; CSV con nombre solo con permiso explícito.

**ORD-01 [M] · P1: datos mínimos por variante para aprobar** · **Superada (2026-12-06): la pregunta vive en la fila PRO-20 de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Pregunta:** ¿Qué datos deben estar completos para aprobar cada variante (p. ej., colores en coronas, arcada en
  prótesis totales)? ¿Quién los define?
- **Hoy:** la captura dental valida formato y compatibilidades, pero «sin mínimos clínicos nuevos» (SPEC-03 §12). El
  revisor aprueba sin comprobación por variante. P1 sigue abierto.
- **Impacto:** operativo (órdenes incompletas pasan a producción); clínico. Sin cambio de modelo.
- **Recomendación (no aprobada):** una matriz de mínimos por variante, validada por el laboratorio, que el servidor
  aplique al aprobar. Requiere información clínica confirmada (AGENTS.md).
- **Cambio:** Código (+ configuración por variante).
- **Filas:** «Revisar: aprobar» (:88); condiciona la fila 1.
- **Captura de orden (SPEC §15.4, 2026-10-05):** Cubierta en parte: cada concepto declara los datos clínicos que pide y si los del implante son obligatorios; V-253 aplica lo que el concepto declare y, sin declaración, nada bloquea. Que un mínimo bloquee requiere criterios clínicos del laboratorio. Fichas: DEC-CAP-15, DEC-CAP-24.

**ORD-02 [M] · P7: cambios de instrucciones con el trabajo en curso**
- **Reclasificación (fase 4, `docs/ERP-PENDIENTES.md`):** los cambios administrativos de fecha solicitada y de recepción están definidos por SPEC-02 v0.6 y §9.5.2 y pasan a implementación (IMP-02). Siguen pendientes los cambios que alteran fabricación: requieren que el laboratorio vea las instrucciones (DEC-2) y la regla P7 para trabajo en curso. **Bloque C (2026-10-03):** implementado el cambio administrativo de fecha solicitada y de recepción; las instrucciones comunes y los cambios productivos siguen pendientes de DEC-2 y P7.
- **Pregunta:** Cuando el dentista cambia las instrucciones de un trabajo ya en producción, ¿desde qué paso se aplica el
  cambio, quién lo evalúa y cómo se avisa al taller?
- **Hoy:**
  - El tablero solo cambia prioridad, fecha compromiso y sede, con motivo (`modulos/tablero-ordenes.js:291-294`).
  - La API de captura no tiene comando para cambiar instrucciones después del envío (`apps/api/src/orders.js:12,67,83,105`).
  - SPEC-02 v0.6 confirma que se permiten cambios controlados de fechas e instrucciones; el punto de aplicación (P7)
    sigue abierto.
- **Impacto:** operativo y de calidad; modelo (enmiendas por trabajo).
- **Recomendación (no aprobada):** aplicar desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la
  estación (propuesta P7). Depende de CLI-02: hoy el taller no ve las instrucciones.
- **Cambio:** Código + migración.
- **Filas:** «Cambiar datos con motivo» (:91).
- **Captura de orden (SPEC §15.4, 2026-10-05):** Sigue abierta en el registro del ERP, para el módulo de producción. La tocan la edición con versiones de §4 y la solicitud de cambio después de aceptar; incluye cambiar instrucciones y datos clínicos con el trabajo en curso (el contenido incorporado es inmutable: `migrations/035_correccion_ordenes.sql:32`). DEC-CAP-67 (aprobada, 2026-10-04) adopta para captura la propuesta de P7: producción aplica el cambio desde el siguiente paso no iniciado. Fichas: DEC-CAP-67.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** deja de estar abierta; sustituye a la viñeta anterior. Un cambio a un trabajo ya en producción se aplica desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la estación; es lo que DEC-CAP-67 ya adoptaba para la captura. Lo que Producción debe construir se pide en §14.12 de la SPEC. Fichas: DEC-CAP-67; R-172, R-175, V-018, V-263; §4.5; §14.
- **Decidida por David (2026-10-05):** [O] se aprueba la recomendación (propuesta P7).

**Configurable (Órdenes)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| ORD-03 [C] | ¿Prefijo y largo del folio de orden? | `ordenes.folio` = {prefijo «OT-», relleno 4} (`010_base_erp.js:113`) | Operativo (identificación) | Usar el formato que ya emplea el laboratorio | «Listado…» (:80) |

### 4.3 Producción, rutas y calidad

**RUT-01 [M] · Qué significa «opcional»**
- **Pregunta:** ¿Un nodo opcional puede omitirlo quien opera la estación (con motivo) o solo supervisión? Si se omite,
  ¿no se paga destajo ni se consume el material de ese nodo?
- **Hoy:**
  - Se recorre siempre (`dominio/flujo.js:62`).
  - Omitir = «Adelantar» con `produccion.supervisar` y evento `excepcion` (`dominio/flujo.js:77-93`).
  - Ninguna ruta de ejemplo usa «opcional».
- **Impacto:** operativo; destajo (pago por pasos no hechos); inventario; métricas de estación.
- **Recomendación (no aprobada):** omisión controlada (opción 2 de la sección 3.1) por `produccion.operar`, con motivo y
  sin participación de destajo.
- **Cambio:** Código + migración (tipo de evento).
- **Filas:** 2 (:157).

**RUT-02 [M] · Qué significa «condicional»**
- **Pregunta:** ¿La condición la decide una persona al llegar al nodo o se calcula con los datos del trabajo? Si se
  calcula, ¿cuál es la condición exacta de cada nodo (p. ej., «caracterización estética», «revestimiento composite»)?
- **Hoy:** se recorre siempre. Las rutas de ejemplo R-FIJA-001 y R-IMP-001 tienen material planificado en esos nodos
  (`semillas/015_catalogo_flujo.js:21-22,40,53-68`).
- **Impacto:**
  - operativo;
  - inventario: justificación en Calidad (`modulos/calidad.js:89-95`);
  - destajo;
  - clínico, si la condición depende del detalle (CLI-01).
- **Recomendación (no aprobada):** decisión humana con motivo, igual que RUT-01, hasta que el laboratorio defina las
  condiciones. No inventar reglas clínicas.
- **Cambio:** Código + migración. La condición automática exige además reglas confirmadas.
- **Filas:** 2.

**RUT-03 [M] · Qué significa «paralelo»**
- **Pregunta:** en la práctica del laboratorio, ¿qué quiere decir «paralelo» en «Sinterizado»? Las respuestas posibles
  llevan a implementaciones distintas y **no son equivalentes**:
  - (a) **ejecución paralela real**: la pieza, o una parte de ella, avanza por otro paso al mismo tiempo, y un paso de
    **sincronización** espera a que terminen todas las ramas;
  - (b) **tiempo de máquina desatendido**: el horno trabaja sin ocupar a una persona; la pieza sigue en ese paso, en
    secuencia. No es paralelismo de la ruta;
  - (c) **lote**: el horno procesa varias piezas juntas. Afecta la capacidad, no el camino;
  - (d) otro.
- **Hoy:**
  - Se ejecuta en secuencia: «Sinterizado», 90 min, en R-FIJA-001 (`015_catalogo_flujo.js:21`).
  - El propio prototipo lo mostraba en serie (`lab-inovatech/production-board-v2/apps/web/src/data/rutas.js:160-170`).
  - La ETA lo suma con espera base (`apps/web/src/lib/flow.js:164`).
- **Impacto:** plazos y ETA; capacidad. Con (a), también el modelo de datos (UP en dos pasos, ramas y unión).
- **Recomendación (no aprobada):** confirmar el significado ruta por ruta (RUT-06). Si es (b) o (c), el paso deja de ser
  «paralelo» y se modela como paso obligatorio con tiempo de máquina (opción 4) o capacidad por lote (4b). Si es (a),
  implementar ramas con sincronización (opción 5) solo para las variantes que lo necesiten (P2). Ver la tabla de conceptos
  en `docs/ERP-PENDIENTES.md`, DEC-1.
- **Cambio:** (a) Código + migración amplia; (b) Código (+ columna en el nodo); (c) Código + migración.
- **Filas:** 2.

**RUT-04 [M] · Qué significa «decisión»**
- **Pregunta:** ¿Qué resultados admite un nodo de decisión y a qué nodo lleva cada uno? ¿Las «pruebas» (de estructura,
  de dientes) son pruebas que se envían al dentista (ACC-06)? Si lo son, ¿deben salir y volver por Logística, con la
  respuesta del dentista registrada?
- **Hoy:**
  - Se completa como cualquier nodo.
  - Un resultado negativo se registra como regreso manual con tipo y causa (`dominio/flujo.js:96-116`).
  - Destajo cuenta ese regreso como repetición (`dominio/destajo.js:29`).
  - Logística solo despacha UP `lista` (`modulos/logistica/comandos-salida.js:30-31`).
- **Impacto:** operativo, logístico, plazos y destajo; modelo de datos.
- **Recomendación (no aprobada):** primero confirmar el significado. Si el laboratorio lista los resultados, usar
  resultados estructurados (opción 6); el ciclo de prueba con el dentista (opción 7), como fase aparte.
- **Cambio:** Código + migración.
- **Filas:** 2; relaciona «Entregar» (:97) y Logística.

**RUT-05 [M] · Publicación mientras los tipos no tengan semántica**
- **Pregunta:** Mientras RUT-01 a RUT-04 no estén resueltas, ¿se siguen publicando rutas con nodos no obligatorios (como
  hoy, con un aviso en el editor), o se bloquea la publicación?
- **Hoy:** se permite. Solo Calidad y Entrega deben ser obligatorios (`migrations/032_rutas.sql:18-38`;
  `EditorRuta.jsx:304`). 4 de las 7 rutas de ejemplo usan otros tipos.
- **Impacto:** evita los riesgos de la sección 3.1 en rutas nuevas.
- **Recomendación (no aprobada):** bloquear, o pedir confirmación explícita, hasta definir la semántica. Es coherente con
  la recomendación P2.
- **Cambio:** Código (regla de validación al publicar).
- **Filas:** 2; «Validar y publicar» (:150).

**RUT-06 [M] · Catálogo real de rutas, estaciones, variantes y recetas (P2)** · **Superada (2026-12-06): se atiende en PRO-33 y PRO-02 de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Pregunta:** ¿Cuáles son las rutas, estaciones, variantes y recetas reales del laboratorio? ¿Qué nodos de cada ruta
  no siempre aplican?
- **Hoy:** todo es ejemplo sintético; «No son rutas aprobadas por el laboratorio (P2 sigue abierto)»
  (`semillas/015_catalogo_flujo.js:3-5`).
- **Impacto:** todo el flujo; destajo (tarifas por estación); inventario (recetas); capacidad; equipos por estación
  (EQU-02).
- **Recomendación (no aprobada):** levantar el catálogo por línea con el laboratorio y usarlo para responder RUT-01 a
  RUT-04 y EQU-02.
- **Cambio:** Configuración (Rutas, Estaciones, Ruteo del catálogo); sin desarrollo.
- **Filas:** 2; «Ruteo del catálogo» (:154).

**RUT-07 [M] · Nodos de trabajo entre Calidad y Entrega**
- **Pregunta:** ¿Se permite hacer trabajo después de la inspección final sin volver a inspeccionar?
- **Hoy:** se permite (informe Rutas §6). La UP conserva la inspección aprobada al salir de Calidad y llega a Entrega
  como `lista` (`dominio/flujo.js:64-70` y `colocar`, líneas 38-45).
- **Impacto:** calidad: se puede entregar trabajo no inspeccionado.
- **Recomendación (no aprobada):** no permitirlo al publicar, o exigir una nueva inspección.
- **Cambio:** Código.
- **Filas:** «Validar y publicar» (:150).

**CAL-01 [M] · Estación de origen de cada no conformidad**
- **Pregunta:** ¿Calidad debe registrar, además de dónde se detectó el defecto, la estación donde se originó?
- **Hoy:** solo se guarda la estación de detección. Inteligencia advierte que «la estación de origen confirmada aún no se
  captura, así que no se atribuye causa» (`apps/api/src/dominio/inteligencia.js:626`).
- **Impacto:** datos de calidad; penalizaciones de destajo (DES-07); indicadores; modelo (columna nueva).
- **Recomendación (no aprobada):** sí, como campo opcional, elegido de la lista de estaciones.
- **Cambio:** Código + migración.
- **Filas:** «No conformidades» (:137).

**Otras (Producción y rutas)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| RUT-08 [O] | ¿Se puede quitar la ruta asignada a una variante (estado «pendiente de enrutamiento»)? | No: una ruta asignada no se desactiva ni cambia de línea (informe Rutas §6) | Operativo | Permitirlo con estado que impida aprobar o incorporar (propuesta de SPEC-02 §9.4) | Código | «Ruteo del catálogo» (:154) |
| RUT-09 [O] | ¿Cómo se sustituye la única estación de Calidad o de Entrega? | Solo se puede renombrar; índices únicos (`022_flujo.sql:22-23`) | Operativo | Procedimiento de sustitución que reasigne las rutas publicadas | Código | «Estaciones» (:152) |
| RUT-10 [O] | ¿La tolerancia del 10 % del aviso de tiempo real contra estándar debe ser configurable? | Fija en el código, heredada del prototipo (informe Rutas §6); desde SPEC-PRODUCCION D-P4 el aviso vive en Producción › Capacidad y Supervisión de rutas se retiró | Presentación | Moverla a `produccion.restricciones` (clave interna; en pantalla «Cuello de botella y saturación») | Código | Capacidad, aviso «tiempo real contra estándar» (`components/produccion/Capacidad.jsx`) |

**Configurables (Producción y calidad)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| CAL-02 [C] | ¿Cuáles son los criterios reales del checklist de inspección por línea? | Checklist «Inspección final» con criterios genéricos (`semillas/015_catalogo_flujo.js:132-133`); AGENTS.md prohíbe inventar reglas clínicas | Calidad | Definirlos con el laboratorio por línea o variante | «Checklist versionado» (:132), «Checklist de calidad» (:215) |
| CAL-03 [C] | ¿Política de no conformidades? | `calidad.no_conformidades` = {exigir_causa: no, retrabajo regresa a estación: sí, materiales incompletos: advertir} (`010_base_erp.js:151`) | Calidad, inventario | Confirmar; valorar «exigir causa» cuando exista CAL-01 | «Liberar calidad» (:133), «No conformidades» (:137) |
| PRO-01 [C] | ¿Plazos de compromiso por línea y prioridad? | `produccion.plazos` = días fija 6, removible 8, implanto 9, otros 7; factor por prioridad 1 / 0,85 / 0,7; riesgo 18 h; incumplimiento 6 h; jornada 8 h; 5 días por semana (`010_base_erp.js:125`) | Compromisos con clientes | Usar los plazos que ya promete el laboratorio *(Captura de orden, 2026-10-05: Deja de proponer la fecha compromiso de las órdenes de la SPEC; `factor_prioridad` tampoco la propone: la urgencia no cambia sola la propuesta; el laboratorio puede adelantar el compromiso de un trabajo urgente con motivo, y ese trabajo pasa antes que cualquier trabajo normal en producción (DEC-CAP-84, R-234). Fichas: DEC-CAP-08, DEC-CAP-14, DEC-CAP-84.)* | «Revisar: aprobar» (:88), «Capacidad, restricciones, riesgo…» (:116) |
| PRO-02 [C] | ¿Capacidad y estándares por estación? | `produccion.capacidad`: capacidad por día, minutos estándar, espera base, personal y turno por estación (`010_base_erp.js:127-134`) | ETA, riesgo, cuello de botella | Medir 2 a 4 semanas y ajustar | :116 |
| PRO-03 [C] | ¿Pesos del índice de cuello de botella, umbrales de saturación y meta de entregas a tiempo? (en pantalla «Cuello de botella y saturación» desde SPEC-PRODUCCION §7) | `produccion.restricciones` = pesos 45/25/15/15; saturación 60/85/100; meta 95 % (`010_base_erp.js:135`) | Indicadores | Confirmar la meta; dejar los pesos | :116 |
| PRO-04 [C] | ¿Costos de referencia del flujo? | `produccion.costos` = demora 310 por UP y día; espera 42/h; margen 540; retrabajo 420; cuello de botella 1150/h (clave `costo_hora_restriccion`; en pantalla «Costo por hora del cuello de botella») (`010_base_erp.js:136`) | Estimaciones económicas (rotuladas) | Que los fije Finanzas o se oculten hasta tenerlos | :116, «Resumen de retrabajos» (:139) |
| PRO-05 [C] | ¿Acciones sugeridas por cuello de botella? (título en pantalla desde SPEC-PRODUCCION §7; clave `produccion.acciones_restriccion`) | `produccion.acciones_restriccion`: lista rotulada «· ejemplo» (`010_base_erp.js:138-150`) | Presentación | Reemplazarlas por las del laboratorio o vaciarlas | :116 |
| PRO-06 [C] | ¿Reglas del tablero? | `produccion.tablero` = avance automático al liberar: sí; permitir devolución: sí; mostrar entregadas: no; medir tiempo por estación: sí (`010_base_erp.js:124`) | Operativo | Confirmar | «Completar estación» (:110) |

### 4.4 Equipos

**EQU-01 [M] · ¿Un bloqueo vigente impide avanzar UP?** · **Superada (2026-12-06): DV-1130-08 y DV-1201-02 en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`; migración `239_estacion_bloqueo_detiene.sql`.**
- **Pregunta:** Si un equipo está bloqueado, ¿el sistema impide que las UP entren a su estación (con o sin excepción de
  supervisión), solo avisa, o solo reduce capacidad?
- **Hoy (2026-12-01):** el motor lo consulta y detiene la estación solo si su ajuste es «Detiene» (DV-1201-02); antes era informativo (sección 3.2). El motor no consultaba los bloqueos
  (`dominio/inteligencia-kpis.js:151-152`; `dominio/flujo.js:59-74`).
- **Impacto:** operativo (paros o trabajo con equipo dañado); calidad.
- **Recomendación (no aprobada):** A+ ahora (aviso visible y confirmación); B, B+ o C según EQU-02.
- **Cambio:** Código.
- **Filas:** 4 (:193).

**EQU-02 [M] · ¿A qué alcanza un bloqueo?** · **Superada (2026-12-06): DV-1201-02, punto D, en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`: cada estación elige «Detiene» o «Solo avisa» y el alcance es la estación.**
- **Pregunta:** ¿Afecta solo a los nodos que necesitan ese equipo, a toda la estación, o a la estación solo en la misma
  sede?
- **Hoy:** las «UP afectadas» son todas las de la estación, sin atribuirlas a una máquina; aparte se cuentan las de la
  misma sede (`modulos/equipos.js:465-489`). En la semilla, una estación agrupa varios equipos de distintas sedes
  (`semillas/060_equipos.js:15-21`), y las rutas no distinguen sede.
- **Impacto:** operativo (sobrebloqueo); modelo (requisito de equipo por nodo).
- **Recomendación (no aprobada):** por requisito de equipo (opción C) si las estaciones agrupan equipos; por estación si
  una estación equivale a un equipo.
- **Cambio:** por estación = Código; por equipo o nodo = Código + migración.
- **Filas:** 4; «Bloqueos con UP afectadas» (:190).

**EQU-03 [M] · ¿Quién registra fallas y bloqueos?**
- **Pregunta:** ¿Puede el técnico que detecta la falla registrarla (sin poder liberar bloqueos)? ¿Existirá un rol de
  mantenimiento?
- **Hoy:**
  - Se exige `equipos.gestionar`, que tienen Administración y Almacén. El técnico recibe 403 (prueba «falla crítica…»).
  - El rol «Técnico de mantenimiento» del prototipo no existe, y MTO-01 no tiene usuario (informe Equipos §6).
- **Impacto:** operativo (fallas registradas tarde); seguridad (permiso amplio si se da `equipos.gestionar`).
- **Recomendación (no aprobada):** un permiso nuevo para «reportar falla», que se conceda al técnico.
- **Cambio:** Código + migración (permiso). Alternativa: Configuración (dar `equipos.gestionar`, más amplio).
- **Filas:** «Planes preventivos y órdenes de trabajo» (:188), :190.

**EQU-04 [M] · Excepción y liberación** · **Superada (2026-12-06): DV-1130-08 en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`: quien tiene `produccion.supervisar` fuerza con motivo (construido 2026-12-01).**
- **Pregunta:** Si EQU-01 decide bloquear, ¿quién puede forzar el avance y con qué registro? ¿Quién libera el bloqueo?
- **Hoy:** liberar exige `equipos.gestionar` y una nota. Cerrar la orden correctiva con la opción «liberar bloqueos»
  también lo libera (prueba «falla crítica…»).
- **Impacto:** operativo; control.
- **Recomendación (no aprobada):** forzar con `produccion.supervisar` y motivo (evento de excepción); liberar, quien
  gestione Equipos.
- **Cambio:** Código.
- **Filas:** 4.

**Configurable (Equipos)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| EQU-05 [C] | ¿Valores de mantenimiento y vida útil? | `equipos.mantenimiento` = recordatorio activo, 7 días; aviso de uso al 85 %; evidencia obligatoria al cerrar; **bloqueo automático en falla crítica**. `equipos.vida_util` = 5 años; evaluar al 75 %; evaluar con desgaste alto; estimar reposición (`semillas/060_equipos.js:79-81`) | Operativo; si los bloqueos se vuelven duros, el bloqueo automático detiene la producción | Confirmar; revisar el bloqueo automático junto con EQU-01 | :188, :190, «Vida útil y Financiero» (:191) |

**Otras (Equipos)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| EQU-06 [O] | ¿El uso se registra por incrementos diarios o por lectura de horómetro? | Registro manual de horas y ciclos, con ajustes con motivo; trabajos de la estación derivados de los eventos de UP, por estación y no por máquina (informe Equipos §1 y §6) | Mantenimiento por uso | Lectura de horómetro donde exista | Código (+ migración) | «Uso real» (:189) |
| EQU-07 [O] | ¿De dónde sale el dato de desgaste? | Evaluación manual (`equipment.wear_level`, `apps/api/migrations/027_equipos.sql:36-37`) | Reposición | Mantener manual con fecha y nota | — | :191 |
| EQU-08 [O] | ¿Cerrar una orden de mantenimiento exige el checklist completo? | No se exige (informe Equipos §6) | Calidad del mantenimiento | Exigirlo en preventivos, como opción configurable | Código | :188 |

### 4.5 Destajo y nómina

**DES-01 [M] · Vista «mis participaciones» del técnico**
> **Decidida por David el 2026-10-05 (DEC-5) y construida el mismo día (ERP-PENDIENTES §11.23):** «Pagos y costos se habilita desde configuración del
> laboratorio. De fábrica, que quien vea pagos y costos solo sea la recepcionista que da de alta la orden directo en el
> laboratorio y que además reparte el trabajo en fija, removible e implante. Sin embargo, el administrador del laboratorio
> puede quitárselo y darle el permiso a otro usuario de su laboratorio, incluidos supervisores de alguna estación. Eso lo
> decide el administrador del laboratorio.»
> - Lectura para construir:
>   - «pagos» es la remuneración: destajo (`destajo.leer`) y nómina (`nomina.leer`); «costos» son los costos internos
>     (`inventario.costos`). Los precios y saldos de los clientes (`ordenes.economia`) no entran;
>   - de fábrica, solo el rol de Recepción («Atención a clientes») los tiene. Se quitan de los demás roles sembrados
>     (Coordinación, Finanzas, Dirección y Almacén) y Administración no los recibe con «todos»;
>   - el administrador los quita y los asigna por usuario desde Configuración.
> - Al construirla hay que revisar lo que hoy depende de esos permisos: aprobar y pagar la nómina, registrar y configurar
>   el destajo, la valuación de inventario y los costos de la orden.
> - **Confirmado por David el 2026-10-05** («De acuerdo con el alcance de permiso que recomiendas» y «OK»):
>   1. el mismo permiso incluye aprobar y pagar la nómina. De fábrica lo hace Recepción; si el administrador quiere que lo
>      haga Finanzas, le da el permiso;
>   2. Coordinación sigue registrando el destajo, pero sin ver montos.
> - **Construida (2026-10-05):** rol «Pagos y costos» con `destajo.leer`, `nomina.leer`, `nomina.aprobar`, `nomina.pagar` e
>   `inventario.costos`; de fábrica solo en la cuenta de Recepción; se da o se quita en Configuración → Usuarios. Las tarifas
>   del destajo las edita Administración, las consulta quien tiene «Pagos y costos» y Dirección las ve en solo lectura.
>   **Confirmado por David el 2026-10-05:** «Las tarifas de destajo déjalas así».
> - El técnico no ve pagos de fábrica. DEC-5 no pide una vista de «solo las propias»; si el administrador le da el permiso,
>   ve los pagos de todos.
- **Pregunta:** ¿El técnico debe ver sus propias participaciones? Si sí, ¿qué ve?
  - (a) visitas y unidades;
  - (b) además la estimación;
  - (c) además los montos de nómina del periodo.
  - Y siempre: ¿solo las suyas?
- **Hoy:**
  - El técnico no tiene `destajo.leer` (`010_base_erp.js:20-21`) y recibe 403 (prueba «permisos de lectura por rol…»).
  - Existe el vínculo persona ↔ cuenta (`staff_members.user_id`, `apps/api/migrations/019_base_modulos.sql:41,53`).
  - Las lecturas de destajo no filtran por persona (`apps/api/src/modulos/destajo.js:174,207,244`): dar `destajo.leer`
    mostraría la remuneración de todos.
- **Impacto:**
  - laboral y privacidad: remuneración ajena; ACC-03 deja esos permisos «sin definir»;
  - operativo: aclaraciones de pago;
  - modelo: permiso nuevo.
- **Recomendación (no aprobada):** (a) o (b), con un permiso nuevo de «participaciones propias» filtrado por
  `staff_members.user_id`. Nunca dar `destajo.leer` al técnico. Mostrar montos solo cuando DES-02 a DES-05 dejen de ser
  valores de ejemplo.
- **Cambio:** Código + migración.
- **Filas:** 3 (:176).

**DES-02 [M] · Reparto con colaboradores** *(sin objeto desde CX-08, 2026-11-28: el laboratorio no tiene responsables por área; se paga sin roles ni 30 % de colaborador)* · **Superada (2026-12-06): sin objeto desde CX-08 (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`; `DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`).**
- **Pregunta:** ¿El colaborador cobra un porcentaje del monto de la estación (como hoy) o su propia tarifa de
  «colaborador»? ¿Qué porcentaje por defecto?
- **Hoy:**
  - Se reparte por porcentaje: 30 % de ejemplo (`semillas/050_destajo.js:51-52`).
  - Histórico: el responsable cobraba 100 % menos la suma de colaboradores y existía una tarifa «colaborador» sin uso. CX-08 (2026-11-30) retiró ambos: hoy una persona cobra el 100 %.
- **Impacto:** financiero (pago); laboral.
- **Recomendación (no aprobada):** confirmar el modelo con el laboratorio. Si es tarifa propia, habilitarla en el cálculo.
- **Cambio:** porcentaje = Configuración; tarifa propia = Código.
- **Filas:** «Registrar visita…; corregir» (:171), «Configuración de tarifas» (:175).

**DES-03 [M] · Repeticiones**
- **Pregunta:** Cuando una UP vuelve a pasar por el mismo nodo (regreso, retrabajo, prueba no aprobada), ¿esa visita paga
  completa, paga menos, no paga o descuenta?
- **Hoy:** la regla «repetición» está inactiva, así que la repetición paga completa (`semillas/050_destajo.js:61`;
  condición `visit_number > 1` en `dominio/destajo.js:29`). `payroll.contract.md` §3 la deja pendiente.
- **Impacto:** financiero; incentivos de calidad. Interactúa con RUT-04.
- **Recomendación (no aprobada):** no pagar la repetición imputable al mismo responsable y pagar la no imputable (requiere
  CAL-01 y DES-07).
- **Alternativa:** un porcentaje reducido, que el sistema ya soporta.
- **Cambio:** Configuración (porcentaje y activación); imputabilidad = Código.
- **Filas:** :175.

**DES-04 [M] · Redondeo**
- **Pregunta:** ¿Se redondea cada línea (como hoy) o el total del periodo por persona? ¿A qué unidad?
- **Hoy:** por línea, a «entero» de ejemplo (`semillas/050_destajo.js:63`; `dominio/destajo.js:14`). La suma de las
  líneas puede diferir del monto de la estación: ejemplo real 17 + 6 = 23 frente a 22 (informe Destajo §6).
- **Impacto:** financiero.
- **Recomendación (no aprobada):** «centavo» por línea, que elimina diferencias visibles y es solo configuración.
  Redondear el total, solo si el laboratorio lo exige.
- **Cambio:** modo = Configuración; por total = Código.
- **Filas:** :175.
- **En parte decidida por David (2026-10-06), AUD-16:** el importe a pagar siempre va en centavos; «Sin redondeo» deja de ofrecerse para pagar. Por línea o por total sigue abierta.

**DES-05 [M] · Unidades de pago** · **Aplicada por omisión, revisable (2026-12-06): se paga por la cantidad del trabajo (valor por omisión); el registro lo citaba como decidida en el archivo del 10-30, que no la contiene. Sin respuesta de David; confirmación en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Pregunta:** ¿Se paga por la cantidad del trabajo de la UP o por las piezas que registra cada técnico?
- **Hoy:** por defecto, la cantidad del trabajo (informe Destajo §6). R-DES-18 advierte riesgo de doble pago si se
  registran piezas además de UP.
- **Impacto:** financiero.
- **Recomendación (no aprobada):** la cantidad del trabajo, coherente con «una UP por trabajo» (decisión confirmada en
  SPEC-02 v0.5). Piezas, solo para trabajo parcial.
- **Cambio:** Código, si cambia.
- **Filas:** «Detalle por UP» (:169), :171.

**DES-06 [M] · Saldo negativo**
- **Pregunta:** Si las penalizaciones dejan a una persona con saldo negativo en el periodo, ¿se arrastra al siguiente, se
  condona o se descuenta de otro concepto?
- **Hoy:** se muestra como «sin pago». El cálculo no lo recorta a cero (`dominio/destajo.js:138-139`); el arrastre está
  pendiente (informe Destajo §6).
- **Impacto:** financiero; laboral y legal (descuentos al salario).
- **Recomendación (no aprobada):** no arrastrar automáticamente; requiere criterio laboral.
- **Cambio:** Código + migración, si se arrastra.
- **Filas:** «Nómina: periodos, cálculo…» (:173).

**DES-07 [M] · Penalizaciones automáticas desde Calidad** *(CX-07, 2026-11-28: el laboratorio no tiene bonos de producción; solo quedan penalizaciones)*
- **Pregunta:** ¿Las penalizaciones por retrabajo o NC imputables y el bono de calidad deben aplicarse solos a partir de
  Calidad (el bono de calidad quedó retirado por CX-07), o seguir con marcas manuales?
- **Hoy:** son marcas manuales en la participación (`ajustes/destajo.js:51-52`). `payroll.contract.md` §1 preveía el
  evento «trabajo rechazado» como origen.
- **Impacto:** financiero; laboral. Depende de CAL-01.
- **Recomendación (no aprobada):** mantener las marcas manuales hasta tener CAL-01 y un criterio de imputabilidad.
- **Cambio:** Código.
- **Filas:** :171, :175.

**DES-08 [M] · Captura de la participación al completar una estación**
- **Reclasificación (fase 4, `docs/ERP-PENDIENTES.md`):** (b) es un defecto, no una decisión (DEF-01): registrar una participación ya exige `destajo.registrar` y la vía del avance lo evita. Cerrarla aplica la regla existente; ampliar quién declara sería una decisión nueva. (a) entra en DEC-3. **Bloque A (2026-10-03):** corregido; el avance con participación exige `destajo.registrar` (403 sin efectos).
- **Pregunta:**
  - (a) ¿La participación (persona, complejidad, evidencia) se captura en el tablero al completar la
    estación, o se sigue registrando después en Destajo?
  - (b) Si se captura al completar, ¿puede declararla quien avanza la UP con `produccion.operar` aunque no tenga
    `destajo.registrar`?
- **Hoy:**
  - La API lo admite: si el avance trae `data.participacion`, el disparador la crea en la misma transacción
    (`apps/api/migrations/025_destajo.sql:293-335`), sin exigir `destajo.registrar`.
  - La interfaz del tablero no la envía: «Completar» llama al avance sin participación
    (`apps/web/src/components/produccion/ProduccionPage.jsx:116,421`; `apps/web/src/pages/DashboardPage.jsx:72`).
  - Cada salida queda en Destajo como «visita sin registro» (`apps/api/src/modulos/destajo.js:103-104,185-186`). La
    registra después quien tenga `destajo.registrar` (Coordinación, en la propuesta de roles).
  - La matriz, en la fila «Participación desde el avance del tablero», remite a este documento: capturarla al completar
    es decisión pendiente. El informe Destajo §6 dejaba (b) «por confirmar».
- **Impacto:** operativo (doble captura, o visitas sin registrar al cierre del periodo); control interno (con (b),
  alguien declara su propio pago); financiero.
- **Recomendación (no aprobada):** capturarla al completar, porque reduce olvidos, pero que no sea pagable hasta que la
  revise alguien con `destajo.registrar`, o activar la segregación de `nomina.politica`.
- **Alternativa:** mantener el registro posterior en Destajo (hoy).
- **Cambio:** Código (diálogo en el tablero y regla de revisión).
- **Filas:** «Participación desde el avance del tablero» (:170).

**DES-09 [M] · Periodicidad y aprobador de la nómina productiva**
- **Pregunta:** ¿Periodos semanales, quincenales o mensuales? ¿Quién calcula, quién aprueba y quién paga?
- **Hoy:**
  - No hay regla; solo un límite técnico de 63 días (`dominio/destajo.js:184`) y un solo periodo en curso.
  - Aprobar exige `nomina.aprobar` y pagar `nomina.pagar`. La segregación está desactivada (DES-13).
- **Impacto:** financiero; laboral.
- **Recomendación (no aprobada):** quincenal, con segregación de cálculo, aprobación y pago si hay personas suficientes.
- **Cambio:** Configuración (roles y `nomina.politica`); Código si se fija la periodicidad.
- **Filas:** :173, «Ajustes con motivo y pagos» (:174).

**DES-10 [M] · Pago por tiempo**
- **Pregunta:** ¿Habrá pago por minuto trabajado («tiempo como trabajo»)?
- **Hoy:** no se puede activar (`ajustes/destajo.js:71`, valor fijo «falso»); los minutos son informativos. Además, ninguna
  de las 146 salidas sembradas tiene inicio registrado (informe Inteligencia §6).
- **Impacto:** financiero; laboral; modelo (tiempos fiables).
- **Recomendación (no aprobada):** no, mientras el inicio de trabajo no se registre de forma fiable.
- **Cambio:** Código.
- **Filas:** :175.

**Configurables (Destajo y nómina)** · Tipo de cambio: Configuración. Todas las cifras son de ejemplo y no están
confirmadas (`ajustes/destajo.js:4-8`; `payroll.contract.md` §3).

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| DES-11 [C] | ¿Qué evidencia hace pagable una participación? ¿Se paga el trabajo parcial? | `destajo.reglas_estacion` = evidencia «declarada»; pagar parcial: no (`semillas/050_destajo.js:63`) | Pago y control | «Archivo» solo donde la evidencia sea práctica; parcial, solo si el laboratorio lo usa | :171, :172, :175 |
| DES-12 [C] | ¿Tarifas, multiplicadores, penalizaciones y reglas por empleado? (sin bonos ni colaborador desde CX-07 y CX-08) | Tarifas por estación × línea; multiplicadores 1,00 / 1,15 / 1,30; complejidad por defecto «simple»; penalizaciones retrabajo 15 %, NC 10 %; reglas por empleado «advertir» (`semillas/050_destajo.js:49-62`) | Pago | Sustituir por la tabla del laboratorio, con fecha de vigencia | :175 |
| DES-13 [C] | ¿Separar cálculo, aprobación y pago? ¿Métodos de pago de nómina? **Decidida por David (2026-10-06), AUD-09:** cuatro ojos en nómina. **AUD-23 (2026-10-06; construida el 2026-10-07, migración 065):** apagar una regla de cuatro ojos exige «Política de nómina» (`nomina.politica`); cancelar un periodo con ajustes de otra persona, o en la ficha propia, lo autoriza otra persona (`separar_cancelacion_con_ajustes`) y se avisa a quien registró los ajustes. AUD-32 (2026-10-07; construida el 2026-10-07, rama `aud2/nomina2`): apagar «Quien calcula no aprueba» también exige «Política de nómina». AUD-45 y AUD-46 (2026-10-07; AUD-46 construida el mismo día, rama `aud3/avisos`): «Quien calcula no aprueba» sigue sin valor de fábrica; apagada, aprobar lo que uno calculó o envió a revisión deja la excepción en la auditoría, y Nómina productiva la lista entre las reglas apagadas. | `nomina.politica`: «Quien calcula no aprueba» apagada y las cinco reglas de cuatro ojos encendidas, incluida la de AUD-23; métodos transferencia y efectivo (`semillas/050_destajo.js:68-69`) | Control interno | Activar la segregación si hay al menos dos personas | :173, :174 |

**Otras (Destajo)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| DES-14 [O] | ¿La prioridad que da penalización (configurable, sin valor de fábrica; ya no hay bono, CX-07) es la de la orden al registrar la participación o la del momento del trabajo? | Se toma al registrar (informe Destajo §6) | Pago (bordes) | La del momento del trabajo *(Captura de orden, 2026-10-05: Relacionada: urgencia por trabajo. Fichas: DEC-CAP-17; R-131.)* | Código | :170 |

### 4.6 Inventarios

**Estado tras la autorización consolidada de David del 2026-10-04** (`ERP-PENDIENTES.md` §11):
- **Decididas y construidas:**
  - surtir frente a consumir: custodia de producción (DEC-INV-1);
  - compras con aprobación y permisos separados (DEC-INV-12, parte de compras);
  - devolución según la demanda vigente (DEC-INV-6 (c));
  - evaluación sin omitir restricciones;
  - cuantificación parcial;
  - consumo distinto de lo estimado (D20, aprobada el 2026-10-04 con E1-2, E2-1, E3-2, E4-2 y E5-2; construida en las
    fases 14 y 15, `ERP-PENDIENTES.md` §11.12 y §11.13);
  - material de clientes (2026-10-04): el laboratorio nunca lo custodia; cierra D24 (`ERP-PENDIENTES.md` §11.14).
- **Decididas el 2026-10-04 y construidas en la fase 17** (`ERP-PENDIENTES.md` §11.15 y §11.16):
  - D1, D2 (a) y (b), D3, D7, D8, D9, D11 (INV-01), D17, D18 (INV-02, sin los números de serie) y D26;
  - D15, salvo la corrección de recepciones contra OC y de consumos (pendiente técnico);
  - DEC-INV-10 no aplica;
  - requisito de David: un recuadro de aviso en cada pantalla que necesite datos que solo da el laboratorio;
  - recetas de referencia investigadas para fija, removible, implante y guarda, por confirmar con el laboratorio.
- **Abiertas:** las que siguen sin decidir, con ejemplo, opciones y recomendación, están en
  `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`: D4–D6, D10, D12–D14, D16, D19, D21–D23, D25 y D27. De D20 nacieron D25
  (aceptación contradicha por un consumo posterior) y D26 (ya decidida); de D2 (a) nació D27 (cancelar una orden en
  producción).

**INV-01 [M] · Método de costeo**
- **Decidida por David el 2026-10-04 (D11):** promedio ponderado como valor inicial, y el laboratorio elige su método en
  Configuración (David lo corrigió el mismo día). Una nota previa a la captura explica cada método. Construida en la fase
  17 (`ERP-PENDIENTES.md` §11.16).
- **Pregunta:** ¿Costo estándar, promedio ponderado o identificado por lote?
- **Hoy:**
  - Es configurable (`apps/api/src/ajustes/inventarios.js:13-17`). La semilla usa promedio ponderado como ejemplo
    (`semillas/055_inventarios.js:306`).
  - El prototipo usaba costo fijo por artículo, y Finanzas lo rotulaba «FIFO ilustrativo».
  - El método se usa en valor de inventario, valuación de Finanzas, rentabilidad e Inteligencia
    (`dominio/rentabilidad.js:9-13`).
- **Impacto:** financiero (valor de inventario y margen). Cambiarlo con historia cambia cifras ya vistas.
- **Recomendación (no aprobada):** promedio ponderado, si no hay costos estándar confiables. Identificado por lote, si se
  compran lotes a precios muy distintos y se quiere el costo exacto por lote.
- **Cambio:** Configuración.
- **Filas:** «Valor y método de costeo» (:357), «Rentabilidad…» (:323), «Valuación…» (:324).

**INV-02 [M] · Artículos sin caducidad y números de serie**
- **Decidida en parte por David el 2026-10-04 (D18):** «no caduca» explícito por categoría configurada, distinto de «sin
  dato». Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16). Los números de serie siguen sin decidir.
- **Pregunta:** ¿Hay artículos no perecederos (herramientas, componentes) que deban registrarse sin vencimiento? ¿Algún
  artículo, p. ej. componentes de implante, requiere número de serie?
- **Hoy:** todo lote exige vencimiento conocido, por decisión confirmada por el usuario el 2026-09-27
  (`migrations/016_material_reception.sql:2-5,36-43`). El inventario no maneja números de serie (los equipos sí).
- **Impacto:** modelo de datos; trazabilidad (recall por serie). Reabre una decisión documentada.
- **Recomendación (no aprobada):** mantener la decisión de 016. Si hay no perecederos, agregar un tipo de artículo «sin
  caducidad» explícito. Series, solo si hay obligación de trazabilidad.
- **Cambio:** Código + migración.
- **Filas:** 6 (:360).

**INV-03 [M] · Cierre de unidades abiertas por el técnico** · **Aplicada por omisión, revisable (2026-12-06): el defecto se corrigió (DEF-02, bloque A, `ERP-PENDIENTES.md`), pero la pregunta de fondo (¿el técnico puede cerrar una unidad abierta con merma?) sigue sin respuesta de David y está en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Reclasificación (fase 4, `docs/ERP-PENDIENTES.md`):** es un defecto (DEF-02): registrar una merma ya exige `inventario.ajustar` y el cierre de una unidad abierta la registra con `produccion.operar`. Cerrarla aplica la regla existente. **Bloque A (2026-10-03):** corregido; con remanente, cerrar exige `inventario.ajustar` (403 sin efectos) y la interfaz oculta el control. Sigue abierta la pregunta de fondo (¿debe el técnico poder cerrar con merma?), que ahora parte de la regla vigente.
- **Pregunta:** ¿El técnico puede cerrar una unidad abierta, con el remanente registrado como merma, o debe hacerlo
  Almacén?
- **Hoy:** basta `produccion.operar` para abrir, atribuir y cerrar
  (`apps/api/src/modulos/inventarios/operaciones.js:16,657-658`).
- **Impacto:** control de inventario (mermas sin revisión); financiero.
- **Recomendación (no aprobada):** el técnico abre y atribuye; el cierre con merma, solo Almacén o con aprobación.
- **Cambio:** Código.
- **Filas:** «Unidades abiertas» (:354).

**INV-04 [M] · Aviso externo de recall**
- **Pregunta:** Al abrir un recall, ¿el laboratorio avisa a las clínicas afectadas desde el sistema? ¿Quién avisa y por
  qué canal?
- **Hoy:** el recall calcula los clientes afectados con las tablas del núcleo, pero no avisa fuera (informe Inventarios
  §6). Depende de TRV-02.
- **Impacto:** seguridad del paciente; legal; privacidad.
- **Recomendación (no aprobada):** registrar dentro del recall el aviso manual (quién avisó, cuándo y a quién). El envío
  automático, solo con TRV-02.
- **Cambio:** Código + migración.
- **Filas:** 6; «Recall por lote» (:353).

**INV-10 [M] · Material entregado al corregir o retirar trabajos**
- **Política general: aprobada por David (2026-10-04).**
  - Al corregir, las reservas pendientes se ajustan a la demanda corregida descontando el material útil que sigue asignado,
    sin duplicar reservas, salidas ni consumos.
  - Lo entregado se resuelve por cantidad:
    - conservarlo, si sigue siendo compatible, confirmando cantidad y compatibilidad;
    - devolverlo, ligado a la entrega original; hasta que Almacén lo recibe sigue en custodia de producción y no está
      disponible;
    - declararlo consumido o perdido.
  - Lo no resuelto queda pendiente: no desaparece ni se libera solo.
  - Almacén confirma la cantidad y la recepción física. Si requiere evaluación, lo recibido queda retenido y fuera del
    disponible, y solo lo libera Calidad o un responsable técnico designado con permiso específico, registrando quién,
    cuándo y con qué justificación. Sin criterio aplicable o sin responsable habilitado, permanece retenido.
  - Se conservan consumos, pérdidas, mermas y costos históricos, cada concepto por separado, sin restituir existencias ni
    generar cargos o descuentos automáticos.
  - Lo adicional sigue la reserva, la entrega y el consumo normales.
  - Al retirar un trabajo se liberan sus reservas pendientes y su material sigue visible para Almacén, sin reasignarse.
- **Decisiones de la autorización de construcción (David, 2026-10-04)**, que resuelven las preguntas 2 a 5 de la validación y
  revisan la regla de conservar:
  - **Cuarentena:** un almacén de tipo cuarentena. Todo lo que entra en él queda en evaluación, fuera del disponible, hasta
    una liberación autorizada.
  - **Liberación técnica:** `calidad.liberar_material` para el rol Calidad, sin designar a nadie más por ahora. Un
    administrador puede asignarlo después a otro responsable. Se registra quién evalúa, la cantidad, el resultado, la
    justificación y la fecha.
  - **Criterios:** por material o familia. Sin criterio definido, Calidad evalúa manualmente con resultado y justificación
    obligatorios; no hay liberación automática.
  - **Revisión de «nada se conserva»:** lo entregado puede seguir asignado al trabajo corregido cuando Calidad confirma
    cantidad, condición y compatibilidad, sin devolución ni salida ficticias. Si no puede confirmarse, queda pendiente de
    evaluación y no disponible.
  - **Medición:** en la unidad de existencia y con conversiones fijas, registrando cantidad, unidad, método y responsable. Un
    método aún no soportado deja el registro pendiente de cuantificar, sin cantidad inventada. En discos se distingue el
    rendimiento estimado, lo atribuido y el remanente realmente aprovechable.
  - **No apto:** Calidad dictamina y Almacén ejecuta la baja con el permiso de bajas, una sola vez, con motivo y referencia
    a la evaluación. Mientras tanto queda retenido y excluido del disponible.
- **Implementación: hecha y verificada (2026-10-04).** Migraciones 040, 041 y 042; comandos `resolverMaterialEntregado`,
  `evaluarMaterial`, `recibirDevolucion`, `cuantificarDevolucion` y `darDeBajaNoApto`; Inventarios → «Material
  entregado» (entregas, devoluciones, cuarentena y no aptos); criterios en Configuración. Detalle y evidencia en
  `docs/ERP-PENDIENTES.md` §9 y §10. `liberarDevolucion` quedó retirado. Desde el 2026-10-04 el modelo está consolidado en
  las migraciones 040–044 (`ERP-PENDIENTES.md` §11.0).
- **Validación operativa: pendiente.** Son hechos que el laboratorio debe aportar; no bloquean el código:
  1. **Criterios reales** por material o familia: qué se verifica y si lo devuelto exige evaluación. Hoy no hay ninguno, así
     que todo se evalúa manualmente.
  2. **Mediciones reales:** qué materiales se pesan o se miden por volumen y con qué factor a la unidad de existencia. Hoy
     solo hay conversión a la presentación de compra; para lo demás existe el criterio «método no soportado».
  3. **Área física de cuarentena** que corresponda al almacén CUARENTENA.
  4. **Otros responsables** con `calidad.liberar_material`, si los hay.
- **Relación con la auditoría de Inventarios** (`ERP-AUDITORIA-INVENTARIOS.md`, del mismo día):
  - resuelve DEC-INV-6 (e) y, para la cuarentena general y este flujo, la parte de (b);
  - corrigió DEF-INV-01 a 06 y DEF-INV-10 a 12, y la corrección mínima de DEF-INV-08 (§10.4 de `ERP-PENDIENTES.md`);
  - DEF-INV-07 y DEF-INV-09 se corrigieron con las decisiones del 2026-10-04 (migraciones 043 y 040 del modelo consolidado); las demás DEC-INV
    abiertas están en `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`.
- **Cambio:** hecho (Código + migraciones + datos de la base de trabajo, mediante comandos). Lo pendiente es Configuración
  (criterios reales) y datos operativos.
- **Filas:** las de «Material entregado…» en Inventarios.
- **Captura de orden (SPEC §15.4, 2026-10-05):** Se aplican a la cancelación (DEC-CAP-37, aprobada) y a la demanda de la captura, que nace al aceptar el pedido (DEC-CAP-38, aprobada el 2026-10-05). Fichas: DEC-CAP-37, DEC-CAP-38, DEC-CAP-88.

**Configurables (Inventarios)** · Tipo de cambio: Configuración (y datos de reorden en Inventarios).

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| INV-08 [C] | ¿Qué es un SKU crítico? | Los puntos de reorden que Inventarios marca como críticos (`critico_pct_minimo` 50 %), más la regla `skus_reorden` de Inteligencia con severidad «advertencia» (`semillas/096_inteligencia_f2.js:26-28`). El campo «skus-criticos» del prototipo no se usa (informe Inteligencia §7.3) | Abasto | Cargar mínimos y máximos reales por artículo y almacén | «Reorden y compras» (:356), «Hoy: alertas…» (:380) |
| INV-09 [C] | ¿Valores de caducidad, reorden, conteos y compras? **Conteos decididos por David (2026-10-06), AUD-09:** permiso propio fuera de Almacén y aprobador distinto. Construidos el 2026-10-08 (074; `inventario.politica_conteos`). | Caducidad: ventana 90 días, crítico 30. Reorden: 30 días de historial, crítico 50 %. Conteos: aprobación sí, aprobador distinto no, tolerancia 0 %, conteo ciego no. Compras: aprobación sí, aprobador distinto no, tolerancia de recepción 0 % (`semillas/055_inventarios.js:307-310`) | Control interno | Activar «aprobador distinto» si hay personal; tolerancias reales | :340, :355, :356 |

**Otras (Inventarios)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| INV-05 [O] | ¿La OC se envía al proveedor desde el sistema? | «Enviar» la registra como enviada (`modulos/inventarios/abastecimiento.js:403`); la interfaz dice «no disponible» | Operativo menor; depende de TRV-02 | Registro interno, más PDF o impresión para enviarla por fuera | Código (+ servicio externo) | 6 (:360) |
| INV-06 [O] | ¿Una sola ventana «por caducar» para Inventarios e Inteligencia? **Superada (2026-12-06): CX-01 y la decisión del 2026-11-30 en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`.** | Hay dos ámbitos independientes, ambos con 90 días: `inventario.caducidad.ventana_dias` e `inteligencia.tablero.dias_por_caducar` (`apps/web/src/components/configuracion/estructura.js:728`) | Coherencia de cifras | Unificar: que Inteligencia lea la de Inventarios | Código | :218 |
| INV-07 [O] | ¿Hace falta un calendario de conteos cíclicos? | La frecuencia no es un ajuste: «cada conteo se crea en Inventarios cuando se necesita» (`estructura.js:530`) | Control de existencias | Calendario por clase de artículo si el laboratorio lo pide (con TRV-03) | Código | :355 |
| INV-11 [O] | ¿El conteo ciego también aplica al conteo móvil? **Decidida por David (2026-10-06): opción 1, construida** (`ERP-PENDIENTES.md` §12): el conteo móvil sigue el ajuste, y con él activo la pantalla de quien cuenta no muestra cantidades, valor ni diferencia antes de enviar. Ocultar Existencias a quien cuenta (D6 c) también se decidió y construyó el mismo día. | Antes de la decisión: Con «Conteo ciego» activo (`inventario.conteos`), el conteo creado en Inventarios lo respeta (`modulos/inventarios/conteos.js:158`), pero el conteo desde el móvil se crea siempre sin ciego (`conteos.js:275`, `blind=false`) y la pantalla muestra la diferencia aproximada antes de enviar (`apps/web/src/components/inventarios/MovilAlmacen.jsx:171`). Detectado en la limpieza del 2026-10-06 | Control interno: con el ajuste activo, quien cuenta desde el móvil ve el esperado | Que el móvil respete el ajuste (sin diferencia previa cuando el conteo es ciego); decidirlo junto con DEC-INV-12 (D6 c) | Código | — |

### 4.7 Finanzas

**FIN-01 [M] · Límite de crédito**
- **Reclasificación (fase 4, `docs/ERP-PENDIENTES.md`):** el aviso ya lo define el ajuste `finanzas.credito.avisar_tope_credito` («Avisa si una orden excede el tope de crédito») y pasa a implementación en la revisión (IMP-05). Solo queda como decisión si se quiere bloquear o pedir autorización. **Bloque A (2026-10-03):** aviso implementado (informativo, solo con permiso de economía).
- **Pregunta:** Al aprobar una orden de un cliente que supera su límite de crédito, ¿se bloquea, se pide autorización o
  solo se avisa?
- **Hoy:**
  - Solo hay un aviso en Finanzas (`apps/api/src/modulos/finanzas.js:187,196`); la aprobación no consulta el límite.
  - Sí puede bloquear por saldo vencido, si `bloquear_con_vencido` está activo (ejemplo: no)
    (`modulos/tablero-ordenes.js:204-212`).
- **Impacto:** financiero (exposición); operativo (órdenes detenidas).
- **Recomendación (no aprobada):** aviso al revisor, con confirmación y motivo; no bloqueo duro.
- **Cambio:** Código + configuración.
- **Filas:** «Revisar: aprobar» (:88).

**FIN-02 [M] · Anticipos y notas de cargo** · **Superada (2026-12-06): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` N2: «el anticipo se aplica a la orden que lo paga»; `modulos/captura-anticipo.js`.**
- **Pregunta:** ¿Los anticipos también se aplican solos a las notas de cargo, o solo al cargo de la orden (como dice la
  decisión acordada)?
- **Hoy:** solo al cargo de orden (`apps/api/src/dominio/ordenes.js:88-113`). La nota de cargo vence hoy + días de
  crédito y no aplica anticipos (informe Finanzas §6).
- **Impacto:** financiero (saldos).
- **Recomendación (no aprobada):** que no sea automático; aplicarlos desde Pagos.
- **Cambio:** Código, si se automatiza.
- **Filas:** «Notas de crédito y de cargo» (:314).

**FIN-03 [M] · Incobrables**
- **Pregunta:** ¿Cuándo se declara incobrable un saldo, quién lo autoriza y cómo se refleja?
- **Hoy:** «incobrable» es solo una marca de cobranza, sin efecto en el saldo (informe Finanzas §6).
- **Impacto:** financiero y contable; lo fiscal queda fuera (E-02).
- **Recomendación (no aprobada):** castigo mediante nota de crédito con motivo, permiso específico y aprobación.
- **Cambio:** Código.
- **Filas:** «Cobranza» (:315).

**FIN-04 [M] · Reembolsos**
- **Pregunta:** ¿Se devuelve dinero a clientes (pago de más, anticipo no usado)? ¿Quién lo autoriza?
- **Hoy:** no existe. ACC-04: «Leer economía no concede registrar pagos, cambiar precios, borrar ni reembolsar».
- **Impacto:** financiero; control; modelo (salida de dinero).
- **Recomendación (no aprobada):** registro de reembolso con permiso propio y segregación.
- **Cambio:** Código + migración.
- **Filas:** «Pagos» (:313).
- **Captura de orden (SPEC §15.4, 2026-10-05):** La necesitan las canceladas con pagos. Fichas: DEC-CAP-10.
- **En parte decidida por David (2026-10-06), AUD-07:** el anticipo que el sistema aplicó a una orden cancelada antes de producción vuelve a ser saldo a favor. Construido el 2026-10-08 (rama `aud8/dinero5`, `ERP-PENDIENTES.md` §13.12). Devolver dinero sigue abierto aquí.
- **AUD-59 (David, 2026-10-07; construida el mismo día, rama `aud3/cartera`):** mientras cobranza decide, el saldo de una orden cancelada antes de producción con un pago aplicado por una persona va aparte en la antigüedad de saldos («Orden cancelada · por decidir») y no entra al DSO. Si cobranza acredita el resto, el pago queda aplicado a la orden cancelada: devolverlo sigue abierto aquí.

**FIN-05 [M] · Otros métodos de cobro** · **Superada (2026-12-06): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §6, C3 y C4: efectivo sin IVA, transferencia más IVA.**
- **Pregunta:** ¿Se mantienen solo efectivo y transferencia en esta fase? ¿Cheque, depósito o tarjeta se registran de
  algún modo?
- **Hoy:**
  - El CHECK solo admite «efectivo» y «transferencia» (`apps/api/migrations/024_cxc.sql:67`).
  - Tarjeta responde 400 (prueba `apps/api/test-erp/finanzas.test.js` «pagos: registrar con aplicación, idempotencia,
    conflictos y validaciones del servidor»).
  - ACC-04 limita el registro manual a efectivo o transferencia. ACC-05 prevé pagos en línea, con proveedor pendiente.
- **Impacto:** financiero; modelo. Ampliarlo reabre ACC-04.
- **Recomendación (no aprobada):** mantener ACC-04. Registrar un depósito bancario como transferencia con referencia.
- **Cambio:** Código + migración, si se amplía.
- **Filas:** «Tarjeta, cheque, depósito» (:320); exclusión E-08.

**FIN-09 [M] · Depreciación de activos**
- **Pregunta:** ¿Línea recta o saldos decrecientes (y con qué factor)? ¿Qué valor residual? ¿Desde la compra o desde la
  instalación? ¿Se necesita la depreciación «acelerada» del prototipo?
- **Hoy:**
  - Línea recta, residual 5 %, factor 2 y fecha base «compra», todo de EJEMPLO (`semillas/095_finanzas_cxp.js:16`).
  - El esquema dice «decisión PENDIENTE del negocio» (`apps/api/src/ajustes/finanzas.js:31-40`).
  - Prueba: `apps/api/test-erp/finanzas-fase2.test.js` «activos: depreciación en línea recta y por saldos decrecientes
    según finanzas.depreciacion; baja congelada».
- **Impacto:** financiero y contable, sin reglas fiscales.
- **Recomendación (no aprobada):** la que use el contador del laboratorio; línea recta si no hay criterio.
- **Cambio:** Configuración; otro método = Código.
- **Filas:** «Días de crédito de proveedores y método de depreciación» (:322), «Activos y reposición» (:325).

**FIN-11 [M] · Métodos de pago a proveedores**
- **Pregunta:** ¿Se paga a proveedores con algo más que transferencia o efectivo?
- **Hoy:** el CHECK solo admite esos dos (`apps/api/migrations/034_finanzas_cxp.sql:107`). ACC-04 no regula los pagos a
  proveedores.
- **Impacto:** financiero; modelo.
- **Recomendación (no aprobada):** mantener los dos y agregar cheque solo si el laboratorio lo usa.
- **Cambio:** Código + migración.
- **Filas:** «Compras y CxP» (:321).

**FIN-13 [M] · Mermas atribuibles a una orden** · **Superada (2026-12-06): D13, opción B (David, 2026-10-30, `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`): se reparte la merma entre los trabajos que usaron el disco; por construir.**
- **Pregunta:** ¿Las mermas causadas por una orden (rotura, repetición) se suman al costo de material de esa orden?
- **Hoy:** no: «Las mermas no se cargan a la orden» (`apps/api/src/dominio/rentabilidad.js:12-13`). La merma ya puede
  guardar la orden y la UP (`apps/api/migrations/026_inventarios.sql:292`).
- **Impacto:** financiero (margen por orden).
- **Recomendación (no aprobada):** sí, cuando la merma indique la orden o la UP; las mermas generales, no.
- **Cambio:** Código.
- **Filas:** «Rentabilidad…» (:323).

**FIN-14 [M] · Precio de reposición de equipos**
- **Pregunta:** ¿Se registra el precio de reposición actual de cada equipo para planear su reemplazo?
- **Hoy:** el dato no existe. El equipo tiene costo de adquisición, vida útil, desgaste y fecha objetivo de reposición
  (`migrations/027_equipos.sql:34-38`).
- **Impacto:** financiero (planeación); modelo.
- **Recomendación (no aprobada):** campo opcional, con la fecha de la cotización.
- **Cambio:** Código + migración.
- **Filas:** «Activos y reposición» (:325).

**FIN-15 [M] · Ajustes de nómina por persona en la rentabilidad**
- **Pregunta:** ¿Los bonos o descuentos por persona del periodo se reparten entre las órdenes en que trabajó?
- **Hoy:** no se atribuyen a órdenes (`dominio/rentabilidad.js:19`).
- **Impacto:** financiero (margen).
- **Recomendación (no aprobada):** no repartirlos (son de la persona, no de la orden) y mostrarlos aparte.
- **Cambio:** Código, si se reparten.
- **Filas:** :323.

**FIN-16 [M] · Detalles de aplicación de la decisión acordada sobre el cargo**
- **(d) Decidida por David el 2026-10-06 (AUD-28):** el importe manual se conserva también en producción, con sus límites:
  solo cuando falta un precio, con motivo, con permiso de economía y en la bitácora. Puede ser 0, y entonces la orden se
  aprueba sin cargo (AUD-27). Vale solo para el tablero actual: en la captura nueva manda la SPEC, sin importe manual
  (DEC-CAP-86, R-102, R-103 y R-106), y AUD-27 y AUD-28 se retiran cuando F3 sustituya la aprobación del tablero (AUD-41,
  decidida por David el 2026-10-07). (a), (b) y (c) siguen sin confirmar.
- **Pregunta:** La decisión dice «lista de precios del cliente». ¿Confirma estas cuatro reglas de aplicación?
  - (a) si el cliente no tiene lista propia, se usa la del segmento y luego la predeterminada (**Sustituida por C1 (David, 2026-11-09):** sin segmentos: precio conservado > lista propia del cliente > lista predeterminada);
  - (b) el total se redondea según `comercial.precios`;
  - (c) los anticipos se aplican del más antiguo al más reciente;
  - (d) si falta un precio, el revisor captura el importe con motivo.
- **Hoy:** así está implementado (`dominio/ordenes.js:31-61,88-113`; `ERP-DISENO.md` §2.1).
- **Impacto:** financiero.
- **Recomendación (no aprobada):** confirmar las cuatro tal cual; son extensiones razonables de la decisión, pero no
  estaban dichas.
- **Cambio:** ninguno, si se confirman.
- **Filas:** «Revisar: aprobar» (:88).
- **Captura de orden (SPEC §15.4, 2026-10-05):** (a) queda sustituida por la regla del segmento con excepciones (C3) y (b) por DP1: no se redondea el total (DEC-CAP-51, aprobada); (c), anticipos, sin cambio; (d) lo resuelve DEC-CAP-86 (aprobada): no hay precio manual, ni de toda la orden (R-106) ni por línea; el cargo nace al pasar a producción (DEC-CAP-36, aprobada). Fichas: DEC-CAP-36, DEC-CAP-51, DEC-CAP-86. **Sustituida por C1 (David, 2026-11-09):** en (a) ya no hay segmento ni regla de segmento: precio conservado > lista propia > lista predeterminada.

**Configurables (Finanzas)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| FIN-08 [C] | ¿Tramos de antigüedad, estimaciones del flujo y política de crédito? | `finanzas.aging` = [30, 60, 90] (`semillas/070_finanzas.js:13`). `finanzas.estimaciones_flujo` = material por línea 34 / 28 / 40 / 32 %, mano de obra 1,8 por minuto (`070_finanzas.js:14`). `finanzas.credito` = 30 días; avisar tope: sí; bloquear con vencido: no (`010_base_erp.js:123`) | Cartera e indicadores | Tramos 30/60/90 si son los que usa cobranza; estimaciones: valores reales o retirarlas | «Antigüedad de saldos» (:316), «Configuración financiera» (:317), «Economía del flujo» (:318) |
| FIN-10 [C] | ¿Días de crédito de cada proveedor? | `finanzas.cxp` = 30 por defecto; PRV-A 15, PRV-C 21 (`semillas/095_finanzas_cxp.js:14`) | Vencimientos de CxP | Cargar los reales | :321, :322 |

**Otras (Finanzas)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| FIN-06 [O] | ¿El comprobante de pago es obligatorio? | Opcional; archivo de la entidad «pago» (`modulos/finanzas.js:95`) | Control interno | Obligatorio para transferencias | Código | :313 |
| FIN-07 [O] | ¿Qué fórmula usa el DSO? | (saldo al cierre ÷ cargos del periodo) × días del periodo (`apps/api/src/dominio/inteligencia-kpis.js:108-109`) | Indicador | Confirmarla, o usar saldo promedio | Código | «Producción, Calidad, Clientes, Finanzas» (:374) |
| FIN-12 [O] | ¿Qué diferencia entre factura y lo recibido se acepta? ¿Una diferencia impide pagar? **Decidida por David (2026-10-06), AUD-14 (b):** conciliación a tres vías con tolerancia configurable sin valor de fábrica. Construida el 2026-10-08 (074); la tolerancia la da el laboratorio (FIN-22). AUD-110 construida el 2026-10-08 (075): «Amparar recepciones» recalcula el excedente y «lo autoriza otra persona» se puede apagar; AUD-116 y AUD-117 la ajustan (construidas el 2026-10-08, 078); AUD-126, AUD-127 y AUD-130 cubren el excedente que sube después (079). | Igualdad exacta, solo informativa: «cuadra» o «diferencia» (`apps/api/src/modulos/finanzas-cxp.js:108`; prueba `finanzas-fase2.test.js` «CxP · factura de proveedor contra OC y recepciones…») | Control de pagos; material si se decide bloquear | Tolerancia configurable y aviso, sin bloquear | Código + configuración | :321 |

### 4.8 Logística

**LOG-01 [M] · Cobro en la entrega** · **Superada (2026-12-06): DV-1201-03, DV-1201-06, DV-1201-11 y DV-1201-12 en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`.**
- **Pregunta:** ¿Quién marca que un envío se cobra al entregar, cuánto se cobra y si el mensajero puede ver el saldo?
- **Hoy:**
  - El mensajero declara lo que recibió; Logística no ve saldos, por la regla de economía (informe Logística §6).
  - El efectivo queda en custodia; Finanzas lo confirma con segregación y luego lo concilia con un pago suyo.
- **Impacto:** financiero; seguridad (economía); operativo.
- **Recomendación (no aprobada):** Finanzas fija en el envío el importe a cobrar; el mensajero ve ese importe, no el
  saldo.
- **Cambio:** Código.
- **Filas:** «Mensajero…» (:290), «Caja» (:294).

**LOG-02 [M] · Transferencias en ruta**
- **Pregunta:** ¿El mensajero puede recibir comprobantes de transferencia?
- **Hoy:** la custodia solo admite efectivo (`apps/api/migrations/028_logistica.sql:460`).
- **Impacto:** financiero; modelo.
- **Recomendación (no aprobada):** no; las transferencias las registra Finanzas.
- **Cambio:** Código + migración, si se aceptan.
- **Filas:** :294.

**LOG-03 [M] · Cuenta propia por mensajero**
- **Pregunta:** ¿Cada mensajero tendrá su cuenta y verá solo sus rutas?
- **Hoy:** el rol «Logística» opera todas las rutas (`010_base_erp.js:19`).
- **Impacto:** seguridad (custodia de efectivo); trazabilidad.
- **Decidida por David (2026-11-30, DV-1130-06):** sí; cada mensajero tiene cuenta propia, con un rol «Mensajero» limitado a sus rutas. Se suma a ACC-01 y C-7, donde el laboratorio no listó al mensajero. Por construir.
- **Cambio:** Código + migración (alcance por persona).
- **Filas:** :290.

**LOG-04 [M] · Destino de las devoluciones**
- **Pregunta:** Cuando un bulto vuelve (no entregado, o rechazado por la clínica), ¿regresa al almacén de salida, genera
  un retrabajo o NC, o depende del motivo?
- **Hoy:** el envío que regresa sin entregar queda en el estado propio «Resguardo» (causa, intentos y desde cuándo; DV-1201-07,
  migración 241) y pasa a revisión de Calidad (DV-1130-07, migración 238); no sale otra vez sin su liberación.
- **Impacto:** calidad; operativo.
- **Decidida por David (2026-11-30, DV-1130-07):** todo paquete devuelto va siempre a Calidad para su revisión. Construido (migración 238).
- **Cambio:** Código.
- **Filas:** «Recepción · salida: acuses» (:292).

**Configurables (Logística)** · Tipo de cambio: Configuración. Valores de EJEMPLO de `semillas/065_logistica.js:23-33`.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| LOG-09 [C] | ¿Receta de empaque y sello? | `logistica.empaque` = 5 pasos (caja rígida, bolsa anti-humedad, etiqueta, foto opcional, sello numerado); número de sello no obligatorio | Calidad del envío | Ajustar a la práctica real; exigir el número si hay sellos numerados | «Empaque» (:287) |
| LOG-10 [C] | ¿Capacidad de ruta, política al exceder, ubicación previa y ventanas? | `logistica.despacho` = consolidar por ruta; 6 bultos por ruta; **«bloquear»** al exceder; ubicación exigida antes de rutear; ventana preferida «am»; ventanas 09–11, 13–15 y 16–18 | Operativo | Capacidad real por vehículo; «advertir» si hay rutas flexibles | «Despacho» (:289), «Consolidar» (:285) |
| LOG-11 [C] | ¿Evidencia y entrega parcial? | `logistica.entrega` = evidencia obligatoria; entrega parcial permitida | Prueba de entrega | Confirmar | :290, :297 |
| LOG-12 [C] | ¿Umbrales de alerta? | `logistica.alertas` = 4 h bulto sin ubicar; 8 h en ruta sin acuse; 24 h efectivo en custodia; 6 h de riesgo de entrega; 1 día de recolección sin vincular | Avisos | Confirmar | «Alertas» (:295) |
| LOG-13 [C] | ¿Tránsito por zona? | `logistica.transito` = norte 95, centro 40, sur 120 min; 60 por defecto | ETA del seguimiento | Medir tiempos reales | :284 |
| LOG-14 [C] | ¿Catálogo de incidencias, y plazo y responsable para vincular recolecciones? | Catálogo `incidencias_logistica` con 6 tipos (semilla 065); plazo de 1 día (LOG-12); el responsable no está definido | Operativo | Plazo y rol (p. ej., Recepción) definidos por el laboratorio; el rol se asigna en Roles | «Incidencias» (:296), «Recepción · entrada» (:291) |

**Otras (Logística)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| LOG-05 [O] | ¿Qué se hace con un faltante de caja (quién lo absorbe, si requiere aprobación)? | La diferencia exige motivo y genera aviso (`apps/api/src/modulos/logistica/comandos-caja.js:57-76`) | Financiero menor; sería **material** si implica descontarlo al mensajero (laboral) | Procedimiento fuera del sistema; registrar la resolución | Código, si se registra | :294 |
| LOG-06 [O] | ¿Recepción (mostrador) opera recolecciones? | Requiere `logistica.operar`; Recepción solo lee (`010_base_erp.js:25`) | Permisos | Un permiso específico, si se necesita | Configuración o migración | :291 |
| LOG-07 [O] | ¿El almacén de salida se vincula con Inventarios? | Independientes: ubicar no mueve existencias (informe Logística §6) | Trazabilidad | Mantener independientes | Código + migración | «Almacén de salida» (:288) |
| LOG-08 [O] | ¿Impresión física de etiquetas? | Solo hay vista de etiqueta (informe Logística 2 §6) | Operativo | Impresión desde el navegador con formato de etiqueta | Código | :287 |
| LOG-15 [O] | Fase 3: ¿el tablero debe ocultar «Entregar» para UP que están en un envío vigente, o mostrar «en envío CONS-x, entregar desde Logística»? | Se ofrece «Entregar» y el servidor siempre responde 409 `UNIDAD_EN_ENVIO_LOGISTICO` con el envío (`tests/logistica-cierre-browser.mjs` paso 4) | Operativo (un intento fallido evitable) | Mostrar el envío y dirigir a Logística | Código | «Entrega duplicada tablero ↔ Logística» |
| LOG-16 [O] | Fase 3: para roles de solo lectura, ¿los controles se ocultan o se muestran deshabilitados? | En el cierre de Logística se ocultaron los de bultos, paradas y entrega (Consolidador, Despacho, Mensajero); el resto del módulo los muestra deshabilitados. Sin convención única | Usabilidad; el servidor autoriza igual (403) | Una convención única para todo el ERP | Código | Logística |
| LOG-17 [O] | **Reclasificada (fase 4): comportamiento definido por la configuración → IMP-08. Bloque G (2026-10-03): implementado.** Fase 3: si la configuración no permite entregas parciales, ¿la interfaz debe impedir desmarcar bultos? | Hoy se pueden desmarcar y el servidor responde 409 con mensaje visible | Usabilidad | Reflejar la configuración en el diálogo de entrega | Código | «Editar contenido/peso…; entrega parcial» |

### 4.9 Dentistas (CRM)

**DEN-01 [M] · Aprobación por la clínica**
- **Pregunta:** ¿La clínica matriz debe aprobar órdenes o cargos de sus dentistas antes de producción? Si sí, ¿quién la
  registra? Sin acceso externo, sería el laboratorio.
- **Hoy:**
  - `clientes.matriz.matriz_aprueba_ordenes` (ejemplo: no) no tiene efecto. La interfaz lo dice: «El flujo de aprobación
    por la clínica no existe todavía» (`apps/web/src/components/configuracion/estructura.js:215`).
  - El botón «Aprobar» del prototipo era un aviso de demostración.
- **Impacto:** operativo; comercial; modelo.
- **Recomendación (no aprobada):** no en esta fase. Si se necesita, registrar dentro del sistema la aprobación de la
  clínica, con evidencia.
- **Cambio:** Código + migración.
- **Filas:** «Aprobación por la clínica…» (:272); exclusión E-04.
- **Captura de orden (SPEC §15.4, 2026-10-05):** Quedan resueltas para la captura por la Decisión de David (2026-10-05, DEC-CAP-40): las casillas tienen efecto solo en clínicas, y la clínica aprueba sus pedidos y sus importes antes que el laboratorio si su política lo pide (R-229, R-230). Se pide al registro anotarlo; aquí no se editan sus fichas. Fichas: DEC-CAP-40.
- **Captura de orden (SPEC §15.4, segunda ronda, 2026-10-05):** sustituye a la parte de importes de la viñeta anterior. **Solo el laboratorio aprueba cargos:** se retira la política «Quién aprueba cargos» (`who_approves_charges`), que queda fija en el laboratorio y sale de la pantalla, y se retira el paso de la clínica que aprueba importes (la parte de importes de R-230, V-309 y `order_clinic_approvals`, las restricciones a T11, los eventos `importe_aprobado_clinica`/`importe_rechazado_clinica`, P14 en lo que toca a importes y lo que R-116 decía sobre volver a aprobar); lo retirado conserva su número con la marca de retiro. **La clínica acepta el costo al guardar:** el dentista independiente, o el administrador de la clínica, ve el precio del laboratorio de cada renglón al capturar en el portal; guardar o enviar la orden es aceptar ese costo, y la cotización vista se guarda como cotización inicial (R-115) con quién la aceptó y cuándo. El personal y los dentistas de clínica no ven precios; si capturan ellos, la orden se envía sin aceptación de costo [I]. Si el laboratorio cambia la cotización antes de producción, la clínica recibe aviso con las diferencias (R-116), sin aprobarlas. Se conserva «La matriz aprueba órdenes» (R-229). Fichas: DEC-CAP-40.
- **Captura de orden (CAP-12, decisión de David, 2026-11-09):** sustituye a las dos viñetas anteriores en lo que queda de la aprobación de la clínica. «Quitar la aprobación interna y dejar casilla del administrador»: se retira «La clínica aprueba sus pedidos» (R-230, P14, V-307, V-308, `order_clinic_approvals`, la bandeja «Por aprobar» y sus avisos) y `clientes.matriz.matriz_aprueba_ordenes` no pasa a ninguna política; los pedidos de la clínica llegan directo a «Por aceptar». Se retira también «Quién ve los presupuestos» con su persona designada: los presupuestos siguen la casilla «Mis dentistas ven los precios» del administrador (R-231). Mapa en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §9.
- **Decidida por David (2026-10-05):** [O] la clínica no aprueba cargos: solo el laboratorio. La matriz sí aprueba órdenes antes de que lleguen al laboratorio, si su política lo pide.

**DEN-02 [M] · Cuenta de dentista independiente con un solo dentista**
- **Pregunta:** ¿Una cuenta de dentista independiente admite un solo dentista? Es una inferencia del módulo a partir de
  ACC-01, no una decisión confirmada.
- **Hoy:** está implementado así (informe Dentistas §6).
- **Impacto:** modelo de datos; comercial.
- **Recomendación (no aprobada):** confirmarlo. Si un consultorio factura a varios dentistas, debería darse de alta como
  clínica.
- **Cambio:** Código, si cambia.
- **Filas:** «Alta de clínica … y de doctor (con cuenta independiente)» (:263).
- **Captura de orden (SPEC §15.4, 2026-10-05):** Resuelta para la captura por DEC-CAP-68 (aprobada, 2026-10-05): el dentista independiente no tiene personal; si trabaja con personal, se da de alta como clínica. Fichas: DEC-CAP-68.

**DEN-03 [M] · Dueño de las condiciones comerciales**
- **Pregunta:** ¿Quién edita días de crédito, límite, lista de precios y segmento de un cliente: Finanzas o Dentistas? (**Sustituida por C1 (David, 2026-11-09):** el segmento ya no existe; queda la lista de precios.)
- **Hoy:** se editan en la ficha de Dentistas con `dentistas.gestionar` más un permiso de economía
  (`apps/api/src/modulos/dentistas.js:700-701`). En la propuesta de roles, solo Administración reúne ambos.
- **Impacto:** control financiero; seguridad.
- **Recomendación (no aprobada):** que las edite Finanzas; Dentistas, solo lectura.
- **Cambio:** Código (+ migración si hay permiso nuevo).
- **Filas:** «Fichas y edición» (:264).

**Configurables (Dentistas)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| DEN-08 [C] | **Cerrada por C1 (2026-11-09):** ¿Criterios de segmento de doctores y clientes? Los segmentos de cliente se retiraron; una sola lista y 10 % de pago anticipado. La clasificación del doctor (a/b/c/riesgo/nuevo) no se toca. | Segmentos de ejemplo (premium, estándar, independiente, riesgo) con listas y descuentos sintéticos (`semillas/020_clientes.js:4,17-32,52`) | Precios y descuentos | Definir criterios y descuentos reales | «Segmentos, listas…» (:212) |
| DEN-09 [C] | ¿Estados, transiciones, efecto en la aprobación y visibilidad del portal por defecto? | `clientes.transiciones`: alta como prospecto o activo; prospecto → activo o inactivo; activo → suspendido o inactivo; suspendido → activo o inactivo; inactivo → activo (`semillas/075_crm.js:7-15`). `clientes.estados`: suspendido e inactivo bloquean la aprobación (`010_base_erp.js:119-121`). Portal por defecto: solo «Órdenes» | Comercial | Confirmar | «Cambio de estado con motivo» (:264), «Portal de clínica» (:270) |

**Otras (Dentistas)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| DEN-04 [O] | ¿Qué ve la clínica en la vista previa del portal (estado comercial, % de avance, límite de crédito)? | Vista interna según la configuración del portal (informe Dentistas §6) | Ninguno mientras no haya acceso externo | Definirlo cuando se planee el acceso externo | Código | :270 |
| DEN-05 [O] | ¿Habrá portal para dentistas independientes? **Decidida por David el 2026-10-04: sí; el portal de Captura de orden también es para dentistas independientes.** | `clientes.independientes.portal_independientes` = no, sin efecto | Ninguno hoy | Mismo criterio que el portal de clínica *(Captura de orden, 2026-10-05: Ya decidida; agregar la referencia. Fichas: DEC-CAP-01.)* | Código | :270 |
| DEN-06 [O] | ¿Qué permite exactamente `dentistas.notas`? | Registrar notas y resolver alertas (informe Dentistas §3) | Permisos | Confirmar | — | «Notas y alertas» (:266) |
| DEN-07 [O] | ¿Los nombres de clínica deben ser únicos? | No se exige (informe Dentistas §6) | Calidad de datos | Advertir duplicados, sin impedir | Código | :262, :263 |

### 4.10 Configuración

**CFG-01 [M] · Retirar un precio de una lista** · **Superada (2026-12-06): era implementación y está hecha (IMP-04, bloque E, `ERP-PENDIENTES.md`).**
- **Reclasificación (fase 4, `docs/ERP-PENDIENTES.md`):** el comportamiento ya está definido y pasa a implementación (IMP-04): retiro lógico con motivo (la política del repositorio no borra) y un precio retirado se trata como faltante, con el importe manual y motivo que ya existen. No queda decisión indispensable. **Bloque E (2026-10-03):** implementado.
- **Pregunta:** ¿Se puede quitar un precio de una lista? Si sí:
  - ¿se borra o queda «retirado» con su historia?
  - ¿qué pasa al cotizar una orden cuyo precio se retiró?
- **Hoy:**
  - No existe. `price_list_items` no tiene estado ni fecha de baja (`apps/api/migrations/021_clientes.sql:20-27`).
  - `cotizar` toma el precio de la lista del cliente, luego la del segmento y luego la predeterminada. No revisa si la
    lista del cliente o del segmento está activa (`dominio/ordenes.js:31-51`). **Sustituida por C1 (David, 2026-11-09):** ya no hay paso por segmento.
  - Si falta un precio, el revisor captura el importe con motivo.
- **Impacto:** comercial y financiero; modelo.
- **Recomendación (no aprobada):** retiro lógico, con motivo y auditoría, sin borrar. Que `cotizar` ignore precios
  retirados y listas inactivas (cambio descrito en el informe Configuración §7).
- **Cambio:** Código + migración.
- **Filas:** 5 (:222).

**Configurable (Configuración)** · Tipo de cambio: Configuración.

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| CFG-06 [C] | ¿Datos del laboratorio, identidad visual, política de acceso, archivos, canales y reglas de precio? | `laboratorio.general` (sin razón social ni RFC); `laboratorio.operacion` (MXN, semana desde lunes); `identidad.*`; `accesos.politica` (invitar: sí; verificación automática: no; sesión de 8 h); `archivos.politica` (10 MiB imágenes y PDF; 60 MiB STL, PLY y DICOM desde el 2026-10-05, por decisión de David; antes 30 MiB; 20 por entidad); `notificaciones.canales` (panel); `comercial.precios` (precio por segmento: sí, ajuste retirado por C1, David 2026-11-09; redondeo: ninguno; «mostrar IVA incluido»: no, sin efecto) (`010_base_erp.js:111-122,152-153`) | Operativo; seguridad (vigencia de sesión) | Cargar los datos reales. La vigencia de sesión admite 4, 8 o 24 h (`oidc.js:60-65`) | «Ámbitos de configuración» (:213) |

**Otras (Configuración)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| CFG-02 [O] | ¿Se necesita importar precios desde archivo? ¿Excel (.xlsx) o CSV? | Botón deshabilitado; el motivo es técnico: «falta librería» (informe Configuración §4). Los precios ya se cambian en lote con motivo | Comodidad; carga inicial | CSV con vista previa, usando el mismo lote con motivo y sin dependencia nueva. Excel exigiría una librería nueva | Código | 5 (:222) |
| CFG-03 [O] | ¿Los perfiles de área (p. ej., Coordinación) ven en Configuración solo lo que pueden editar, o también lo que pueden leer, con candado? | Ven lo legible con candado (matriz :220: coordinación 12 categorías) | Presentación; mínimo privilegio | Mantener la lectura con candado | Código | :220 |
| CFG-04 [O] | ¿Idioma inglés y tema visual? | No existen (informe Configuración §6) | Presentación | Posponer | Código | — |
| CFG-05 [O] | ¿Carga del logotipo? | No disponible (informe Configuración §4) | Presentación | Posponer o subirlo como archivo | Código | :213 |

### 4.11 Inteligencia

**INT-02 [M] · Comparación por persona y muestra mínima**
> **DEC-5 (David, 2026-10-05):** quién ve pagos por persona ya está decidido: de fábrica solo Recepción, y el administrador
> lo reasigna (ver DES-01). Siguen abiertas la muestra mínima y si se publican destacados.
- **Pregunta:** ¿Se permiten indicadores de productividad por persona? ¿Quién los ve? ¿Con qué muestra mínima se publican
  destacados?
- **Hoy:**
  - Por persona, solo con `destajo.leer` o `nomina.leer` (`apps/api/src/dominio/inteligencia-modulos.js:21`). Sin rankings
    ni montos.
  - Muestra mínima 5 de ejemplo (`semillas/090_inteligencia.js:28`). Sin muestra configurada no se publican destacados
    (`dominio/inteligencia.js:616-618`).
- **Impacto:** laboral y privacidad.
- **Recomendación (no aprobada):** por estación para Coordinación; por persona, solo quien administra nómina; sin
  rankings.
- **Cambio:** Configuración (roles y muestra); Código si cambia la regla.
- **Filas:** «Productividad por estación y por empleado» (:375).

**INT-03 [M] · ¿Los saldos exigen solo `finanzas.leer`?**
- **Pregunta:** ¿Saldos y cobranza deben exigir `finanzas.leer`, en lugar de «`ordenes.economia` o `finanzas.leer`»?
- **Hoy:** basta cualquiera de los dos, la misma convención en todo el núcleo (`ERP-DISENO.md` §2.3; informe Inteligencia
  §6). Cambiarlo afecta Órdenes, Producción y Archivos.
- **Impacto:** seguridad (quién ve saldos).
- **Recomendación (no aprobada):** mantener la convención y revisar quién tiene `ordenes.economia` (TRV-01).
- **Cambio:** Código (varios módulos).
- **Filas:** «Monto, saldo, cobranza» (:82), «Acceso y economía por permiso» (:372).

**INT-17 [M] · Tiempo de proceso: horario laboral y pausas (fase 3)**
- **Pregunta:** ¿El tiempo de proceso se mide en horario laboral (lo que requiere un calendario del laboratorio) y se
  registran pausas dentro de una visita?
- **Hoy:** la eficiencia de flujo medida usa tiempo corrido entre «Iniciar en estación» y la salida
  (`apps/api/src/modulos/produccion.js`, `MEDICION_FLUJO_SQL`); no hay calendario ni eventos de pausa
  (`docs/ERP-ESTIMACIONES.md` §2).
- **Impacto:** indicadores de desempeño; modelo de datos (un tipo de evento nuevo); posible efecto en destajo si algún
  día se paga por minuto (DES-10).
- **Recomendación (no aprobada):** mantener el tiempo corrido, rotulado, hasta que el laboratorio defina su calendario y
  si quiere registrar pausas.
- **Cambio:** Código + migración.
- **Filas:** «Eficiencia de flujo».
- **Captura de orden (SPEC §15.4, 2026-10-05):** Un solo calendario por laboratorio sirve a ambas (DEC-CAP-56, aprobada el 2026-10-05). Fichas: DEC-CAP-56.

**Configurables (Inteligencia)** · Tipo de cambio: Configuración. Valores de EJEMPLO tomados del prototipo
(`semillas/090_inteligencia.js:10,27-41`; `semillas/096_inteligencia_f2.js:26-28`).

| ID | Pregunta | Valor de ejemplo hoy | Impacto | Recomendación (no aprobada) | Filas |
|---|---|---|---|---|---|
| INT-04 [C] | ¿Severidades y umbrales de las alertas? | Cartera vencida: crítica, desde 61 días y **5 000 MXN**. Clientes inactivos: advertencia, rango 31–60. Clientes nuevos: info. Órdenes vencidas: crítica. Materiales faltantes: advertencia. Falla de equipo: crítica. Mantenimiento vencido: advertencia. SKU bajo reorden: advertencia | Atención de Dirección | Fijar el importe con Finanzas; dejar las severidades | «Hoy (KPI, alertas)» (:373), :380 |
| INT-05 [C] | ¿Valores de las metas? | Entregas por día 12; margen 35 % (meta económica). El tiempo de ciclo se fija desde la pantalla | Seguimiento | Metas reales del plan del laboratorio | «Metas versionadas» (:383) |
| INT-06 [C] | ¿Parámetros del tablero? | Periodo «mes»; clientes activos 90 días; muestra mínima 5; por caducar 90 días; pronóstico con 4 semanas; cobertura mínima 90 %; umbrales de retrabajo, precisión y capacidad libre | Indicadores | Confirmar | «Hoy» (:373), «Salud del dato» (:381) |

**Otras (Inteligencia)**

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación (no aprobada) | Cambio | Filas |
|---|---|---|---|---|---|---|
| INT-01 [O] | ¿Qué es un cliente inactivo y debe existir un «riesgo por cliente»? | Alerta de inactivos con el rango 31–60 días; el «riesgo» del prototipo se retiró (informe Inteligencia §4) | Analítico; regla comercial (AGENTS.md: no inventarla) | No crear «riesgo» hasta definir criterios (mora, caída de volumen, NC) | Código | «Producción, Calidad, Clientes, Finanzas» (:374) |
| INT-07 [O] | ¿La cobertura global se pondera? | Promedio simple: varía según el rol, 83,3 % con economía y 80,0 % sin ella (`dominio/inteligencia-kpis.js:155-156`; informe Inteligencia §6) | Indicador | Ponderar por fuente crítica, o mostrar solo las coberturas por fuente | Código | :381 |
| INT-08 [O] | ¿Un solo juego de rangos de antigüedad para Finanzas e Inteligencia? | Dos ámbitos: `finanzas.aging` [30, 60, 90] e `inteligencia.alertas.rangos_cartera` (1–30, 31–60, 61–90, 91+) (`semillas/090_inteligencia.js:6-9`) | Coherencia de cifras | Unificar: que Inteligencia use los de Finanzas | Código | :316, :373 |
| INT-09 [O] | ¿Una entrega anterior al inicio de la ventana cuenta como «dentro»? | Cuenta como «antes», fuera de ventana (`dominio/inteligencia-modulos.js:133-137`) | Indicador de servicio | Definirlo con el laboratorio; con frecuencia la entrega anticipada se acepta | Código | :379 |
| INT-10 [O] | ¿Dirección puede gestionar estrategias y metas? | No tiene `inteligencia.gestionar` (`010_base_erp.js:24`) | Permisos | Darlo, si Dirección es dueña de las metas | Configuración (Roles) | «Estrategias» (:382), :383 |
| INT-11 [O] | ¿Quién registra el pronóstico semanal y cuándo? | Registro manual con `inteligencia.gestionar` antes de la semana (`modulos/inteligencia.js:513-514`) | Precisión del pronóstico | Un responsable, el viernes; o automático con TRV-03 | Código, si se automatiza | :384, «Precisión del pronóstico» (:118) |
| INT-12 [O] | ¿Se retira el campo «frescura esperada»? | No aplica, porque Inteligencia lee en línea (`estructura.js:723`) | Ninguno | Retirarlo | Código | — |
| INT-13 [O] | ¿Cómo se calcula la rotación? | Estimación con el valor al corte (Inventarios no guarda valor histórico) (`dominio/inteligencia-kpis.js:123-125`) | Indicador (rotulado) | Mantener la estimación rotulada o guardar valor mensual | Código + migración | «Inventario y compras» (:378) |
| INT-14 [O] | ¿Se requieren MTBF y MTTR de equipos? | No se calculan; hay fallas y órdenes correctivas con fechas (informe Equipos §1) | Mantenimiento | Definir la fórmula si se necesita | Código | «Logística y activos» (:379) |
| INT-15 [O] | ¿Se evalúa el desempeño de proveedores? | No: «sin evaluación de desempeño» (`apps/web/src/components/inteligencia/InventarioCompras.jsx:104`) | Compras | Definir criterios (puntualidad, calidad, precio) | Código | :378 |
| INT-16 [O] | Fase 3: ¿la barra ejecutiva fija debe mostrar también la precisión del pronóstico y la eficiencia de flujo? | Por diseño muestra 5 indicadores y el cuello de botella, que abre Capacidad (SPEC-PRODUCCION D-P9); ambos se ven en Producción › Analítica (el resumen lateral se retiró, RP-10) (`tests/estimaciones-browser.mjs`) | Visibilidad | Mantener la barra corta; decidir con Dirección | Código | «Precisión del pronóstico», «Eficiencia de flujo» |
| INT-18 [O] | Fase 3: ¿el trabajo de un paso que termina en regreso cuenta como proceso? ¿La estancia en Entrega es espera? | Solo cuentan como proceso las visitas que terminan en «salida»; el resto suma al ciclo (`docs/ERP-ESTIMACIONES.md` §2) | Definición del indicador | Mantener y documentar | Código | «Eficiencia de flujo» |
| INT-19 [O] | Fase 3: ¿validar el pronóstico (backtest y deriva, que pide el contrato de origen de Inteligencia), cómo tratar las semanas con pronóstico 0 y si se mantiene la ventana de 26 instantáneas? | Se excluyen las semanas con pronóstico 0 y se promedian las 26 instantáneas más recientes (`dominio/inteligencia.js`, `LIMITE_INSTANTANEAS`) | Confianza en el pronóstico | Backtest cuando haya historia real suficiente | Código | «Precisión del pronóstico» |
| INT-20 [O] | **Reclasificada (fase 4): defecto DEF-05 (valores supuestos sin configuración; AGENTS.md). Bloque G (2026-10-03): corregido (sin configuración, «configuración pendiente»; sin el factor ½).** Fase 3: sin configuración, ¿se usan valores por defecto del código o se muestra «configuración pendiente»? | Hay respaldos en código: jornada 8 h, umbrales 18 h y 6 h, 5 días hábiles, pesos y umbrales de saturación y el factor ½ del costo de retraso (`docs/ERP-ESTIMACIONES.md`) | Riesgo de presentar valores supuestos como configurados | Mostrar «configuración pendiente» cuando falte el ámbito | Código | Producción › Analítica, Riesgo de entrega |
| INT-21 [O] | Fase 3: `produccion.tablero.medir_tiempo_estacion` no tiene efecto: ¿se retira o debe controlar algo? | Los tiempos por estación se registran siempre con los eventos; el ajuste lleva la marca «pendiente» desde la fase 3 | Ninguno operativo | Retirarlo si no hay un uso definido | Código | «Reglas del tablero» |
| INT-22 [O] | Fase 3: valores de partida de la simulación (20 %, 15 %, +2 UP/día) y el modelo de capacidad con la estación de menor capacidad | Decisiones técnicas reversibles, documentadas en `docs/ERP-ESTIMACIONES.md` y probadas en `tests/estimaciones-simulacion.test.mjs` | Ninguno: es un escenario editable | Confirmar o ajustar los valores de partida | Configuración (si se vuelven ámbito) o código | «Simulación…» |

### 4.12 Captura de orden (DEC-CAP)

Fichas de la SPEC de Captura de orden (`docs/specs/SPEC-CAPTURA-ORDEN.md`, §15.2 y §15.3), insertadas el
2026-10-05 como pide su §15.5. **Ninguna está abierta:** 41 aprobadas por David el 2026-10-04; 70 resueltas el
2026-10-05 (50 aprobadas tal cual y 20 decididas con su respuesta, con su lectura aplicada); DEC-CAP-77, retirada.
La SPEC es la fuente: si esta copia y la SPEC difieren, vale la SPEC. Las referencias R-, CA-, V-, S- y § de estas
fichas son de la SPEC; las rutas de Inovatech son relativas a `apps/api/` y las de LABDEN, a su repositorio (solo
lectura).

#### 4.12.1 Decisiones aprobadas por David (2026-10-04)

#### Material [M]

**DEC-CAP-01 [M] · Pedidos desde el portal, con acceso externo, para clínicas y dentistas independientes**
- **Decisión: aprobada por David (2026-10-04).** El alcance de la captura incluye los pedidos desde el portal de la
  clínica, con acceso desde fuera del laboratorio. El portal también es para dentistas independientes. Para este alcance se
  retira «sin accesos externos».
- **Pregunta:** ¿La captura incluye pedidos de la clínica hechos desde fuera del laboratorio? ¿También de dentistas
  independientes?
- **Fuente:** radiografía §9.0 («Pedidos desde el portal de la clínica»); `ERP-DISENO.md` §2.1 (actualizado el
  2026-10-04); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 2, E-10 (sustituida) y DEN-05 (decidida).
- **Hoy:** el portal es una vista previa interna (matriz, fila «Portal de clínica…»: «verificado (sin acceso externo, por
  decisión)»); `clientes.independientes.portal_independientes` no tiene efecto.
- **Cambio:** Código + migración + infraestructura (R-17, R-25, R-33, R-180 y R-216).
- **Correcciones:** C13, C18. · **Queda abierto:** — (DEC-CAP-39 la aprobó David el 2026-10-04; DEC-CAP-40 la decidió el
  2026-10-05).

**DEC-CAP-02 [M] · Quién pide y quién ve dinero en el portal**
- **Decisión: aprobada por David (2026-10-04).** El personal de la clínica hace pedidos directo al laboratorio, pero no ve
  precios. Las cuentas que generan las órdenes de los dentistas solo las ve el administrador de la clínica, en el portal. No
  se oculta nada más. El dentista que actúa para una clínica tampoco ve importes: lo dice ACC-03 (decisión vigente del
  2026-09-25, `lab-inovatech/docs/SPEC-02-ALTA-ORDENES-LEGACY.md:263`).
- **Pregunta:** DP21: qué oculta el rol restringido además de los precios, si puede crear pedidos y quién ve importes.
- **Fuente:** radiografía §9.0 («Portal: quién pide y quién ve dinero») y §9.3 DP21; `ERP-DECISIONES-PENDIENTES.md` §0.1
  punto 6; responde PV-27.
- **Hoy:** economía solo para dentista independiente y administrador de clínica (`src/order-access.js:57-60`); no existe el
  personal de clínica.
- **Cambio:** Código + migración (R-20 y R-25).
- **Correcciones:** C18.

**DEC-CAP-03 [M] · Lo que la clínica no ve y la orden cerrada**
- **Decisión: aprobada por David (2026-10-04).** La clínica no ve las notas internas, la cotización previa (ve el precio
  cuando el laboratorio guarda la orden) ni la lista de dentistas o clientes. En una orden cerrada no se puede hacer nada,
  ni chatear.
- **Pregunta:** DP26: archivos internos y qué se permite en una orden cerrada.
- **Fuente:** radiografía §9.3 DP26; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** las notas internas son del laboratorio (`migrations/022_flujo.sql:307` — «Notas internas de la orden (privadas del
  laboratorio)»); los archivos tienen clase «interna» (`migrations/019_base_modulos.sql:195`).
- **Cambio:** Código.
- **Correcciones:** C16, C18. · **Resueltas el 2026-10-05:** DEC-CAP-42 (archivos internos, aprobada) y DEC-CAP-44
  (chat; la decidió David: entra el chat de la orden, R-238). **Queda abierto:** nada en la captura; la reclasificación de
  archivos viejos sigue en CLI-03, que es del registro del ERP.

**DEC-CAP-04 [M] · Redondeo**
- **Decisión: aprobada por David (2026-10-04).** Al centavo por línea, mitad hacia arriba. El recargo se redondea al mostrar
  la cotización: lo que se muestra es lo que se guarda.
- **Pregunta:** DP1: regla de redondeo, en qué punto se redondea el recargo y precisión del % de urgencia.
- **Fuente:** radiografía §9.3 DP1; §6.11 (diferencias de un centavo por flotante en LABDEN).
- **Hoy:** cada línea se redondea a centavos en PostgreSQL (`src/dominio/ordenes.js:47`), pero además el total se redondea a peso
  o decena según `comercial.precios` (`src/dominio/ordenes.js:57`).
- **Cambio:** Código (R-96).
- **Correcciones:** C11. · **Resuelto después:** DEC-CAP-62 (Decisión de David, 2026-10-05: el % de urgencia admite
  hasta 2 decimales).

**DEC-CAP-05 [M] · Urgencia y base del recargo**
- **Decisión: aprobada por David.** Quién marca y quién fija (decisión documentada en el análisis del 2026-10-03): el
  dentista marca la urgencia y el laboratorio fija el % en cada orden, sin porcentaje por defecto. Base del recargo
  (2026-10-04; el segmento y el descuento del dentista se retiraron por C1, David 2026-11-09): va al final, después de todos los descuentos: precio del segmento, descuento del dentista (cuando el
  laboratorio lo activa) y descuento por línea.
- **Pregunta:** C11 y DP2 (base del recargo).
- **Fuente:** `_analisis/aprendizajes-labden/errores-y-mejoras.md` («Decisión ya tomada por David: Urgencia»); radiografía
  §9.0 y §9.3 DP2; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 5.
- **Nota:** el LEEME de Vértice dice «sobre el subtotal, antes de descuentos»; DP2 lo sustituye. CASO-007 y CASO-024, los dos
  urgentes, no tienen descuentos: su total no cambia (radiografía §6.12, P6).
- **Hoy:** prioridad normal, alta o urgente que fija el laboratorio, `normal` por defecto en la tabla y sin recargo
  (`migrations/022_flujo.sql:121`).
- **Cambio:** Código + migración.
- **Correcciones:** C3, C11. · **Resuelto después:** DEC-CAP-50 (Decisión de David, 2026-10-05: la base es el importe
  ya calculado completo, sin excluir líneas, y el recargo se suma al final como renglón propio).

**DEC-CAP-06 [M] · Segmentos y descuento del dentista**
- **Sustituida por C1 (David, 2026-11-09):** los segmentos ya no existen; el descuento del dentista tampoco (10 % único de pago anticipado).
- **Decisión: aprobada por David (2026-10-04).** Dentistas y clínicas pertenecen a segmentos, como en LABDEN. El descuento del
  dentista se suma solo si el laboratorio lo activa.
- **Pregunta:** DP3: si el descuento del dentista y el segmento se acumulan o uno reemplaza al otro.
- **Fuente:** radiografía §9.3 DP3; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** el segmento está en el perfil del cliente (`migrations/021_clientes.sql:63`); no hay descuento del dentista.
- **Cambio:** Código + migración + configuración (R-96; R-101 y R-107).
- **Correcciones:** C3. Qué segmento manda y cómo se combina con el precio especial lo resolvió DEC-CAP-51 (aprobada,
  2026-10-04).

**DEC-CAP-07 [M] · Puente provisional**
- **Decisión: aprobada por David (2026-10-04).** Las dos formas: mano de obra propia por tipo de provisional, o puente
  genérico más material.
- **Pregunta:** DP4.
- **Fuente:** radiografía §9.3 DP4.
- **Hoy:** no hay puente provisional; solo variantes de ensayo (`migrations/005_dental_catalog.sql:8-10`).
- **Cambio:** Código (catálogo y cálculo).
- **Correcciones:** C1, C8.

**DEC-CAP-08 [M] · Días hábiles por concepto y calendario laboral**
- **Decisión: aprobada por David (2026-10-04).** DP5 se retira («Elimina esto»). Cada concepto del catálogo declara sus días
  hábiles, así siempre hay fecha propuesta. El calendario laboral sigue como configuración del laboratorio (C10).
- **Pregunta:** DP5: calendario laboral y conceptos sin días.
- **Fuente:** radiografía §9.0 (interpretaciones confirmadas) y §9.3 DP5; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** ver R-125.
- **Cambio:** Código + migración + configuración.
- **Correcciones:** C10. · **Resuelto después:** DEC-CAP-56 (forma del calendario), aprobada por David el 2026-10-05.

**DEC-CAP-09 [M] · Descuento mayor que la línea**
- **Decisión: aprobada por David (2026-10-04).** Se bloquea con un mensaje (opción A).
- **Pregunta:** DP6: bloquear o tope visible.
- **Fuente:** radiografía §9.3 DP6; prueba negativa P7 (§6.12).
- **Hoy:** no hay descuentos por línea.
- **Cambio:** Código.
- **Correcciones:** C3, C17.

**DEC-CAP-10 [M] · Importe de una orden cancelada**
- **Decisión: aprobada por David (2026-10-04).** La orden cancelada no cuenta para finanzas ni contabilidad: no conserva
  importe ni saldo. Su desglose queda en la historia (C16). Si tenía pagos, cobranza decide el reembolso o el saldo a favor;
  eso queda fuera de la captura.
- **Pregunta:** DP7.
- **Fuente:** radiografía §9.3 DP7 y §9.0 (interpretación confirmada); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** no hay cancelación; no hay reembolsos (FIN-04).
- **Cambio:** Código (Órdenes y Finanzas: R-194).
- **Correcciones:** C16. · **Relación:** FIN-04 (reembolsos), abierta.

**DEC-CAP-11 [M] · Removible: tabla tipo × tamaño y celda faltante**
- **Decisión: aprobada por David (2026-10-04).** Cada tipo de removible y cada variante de su base tienen su tabla: extensión
  (si el laboratorio la separa) × rango de piezas por puntos de corte. Cada celda activa declara precio, días hábiles,
  unidad («por prótesis» o «por pieza»), piezas incluidas y ganchos incluidos; no hay valores por defecto. El sistema deduce
  la celda de dientes y ganchos (C5). Si la celda no existe o está inactiva, avisa en un modal y la activa solo quien
  administra el catálogo; mientras tanto la prótesis queda sin precio y la orden no se aprueba. Entran desde la primera
  versión la unidad «por pieza» y «piezas incluidas más pieza adicional». Lo incluido se declara «incluido», no $0. Los
  extras tienen unidad cerrada. La estructura de Vértice (cortes en 3 y 7, unilateral y bilateral) se ofrece como plantilla
  opcional sin precios ni días.
- **Pregunta:** DP9 (renglón inexistente) y DP23 (tabla tipo × tamaño).
- **Fuente:** radiografía §9.3 DP9 y DP23; radiografía §9.5 (DP23 y su tabla de preguntas); `mercado/dp23-removible-decision.md`.
- **Hoy:** no existe (R-75).
- **Cambio:** Código + migración.
- **Correcciones:** C1, C5. · **Prueba:** con esa tabla, los 13 removibles de los casos dan la misma base y el mismo total
  (radiografía §9.5).

**DEC-CAP-12 [M] · Removible: total, terceros molares, inmediata y avisos**
- **Decisión: aprobada por David (2026-10-04).**
  - La total exige subtipo y arcada, sin marcar dientes (DP8). Total y sobredentadura van por arcada, sin tamaño; «ambas»
    son dos prótesis (en la SPEC, dos trabajos, uno por arcada: R-71).
  - Se sugiere «total» cuando están marcadas las posiciones 1 a 7 de ambos lados de la arcada, sin contar terceros molares;
    sugiere, no impone (DP11). Un gancho en un tercer molar impide la sugerencia: queda parcial de 8 o más. Un tercer molar
    marcado para reponer cuenta como pieza, con aviso.
  - Con conector mayor y deducción unilateral, el sistema avisa y sugiere «diseño bilateral».
  - Entran la parcial inmediata y el cobro por diente por extraer: diente presente más diente repuesto con el motivo «se
    extraerá».
  - Sin precio propio para la pareja de totales. La sobredentadura sobre implantes va donde el laboratorio ponga el
    concepto. El aviso clínico de la unilateral es una opción de cada laboratorio, sin valor por defecto.
  - Ejemplos: CASO-019 → unilateral 1 a 3; CASO-022 → bilateral 4 a 7; CASO-025 → superior, 8 o más, no total.
- **Pregunta:** DP8, DP11 y las preguntas de DP23 de la radiografía §9.5.
- **Fuente:** radiografía §9.3 (DP8 y DP11), §9.5 y §6.7; C5.
- **Hoy:** solo la total superior de ensayo; la arcada incompatible es un error (`production-board-v2/shared/dental-model.mjs:14`).
- **Cambio:** Código + migración + configuración (aviso clínico).
- **Correcciones:** C5.

**DEC-CAP-13 [M] · Fecha de recepción**
- **Decisión: aprobada por David (2026-10-04).** Sí: la fecha de recepción puede ser distinta de la fecha de captura.
- **Pregunta:** DP10.
- **Fuente:** radiografía §9.3 DP10.
- **Hoy:** la cabecera tiene `received_at` (`migrations/001_capture.sql:92`) y se cambia con motivo (`migrations/036_cambios_cabecera.sql`).
- **Cambio:** ninguno de modelo; la propuesta de fecha la usa (DEC-CAP-14, R-123).
- **Correcciones:** C10.

**DEC-CAP-14 [M] · Fecha compromiso: base, corte, pruebas y urgencia**
- **Decisión: aprobada por David (2026-10-04).** La propuesta cuenta desde la llegada del trabajo físico, sin hora de corte;
  ni las pruebas ni la urgencia la mueven. La fecha compromiso nunca queda vacía, se edita con motivo y la fecha deseada de
  la clínica va aparte y el laboratorio la acepta (C10).
- **Cambio posterior (2026-10-05):** DEC-CAP-84: la urgencia sí puede mover la fecha compromiso y un trabajo urgente
  pasa antes que cualquier trabajo normal; las pruebas siguen sin moverla y la propuesta no cambia sola (R-234).
- **Pregunta:** DP16.
- **Fuente:** radiografía §9.3 DP16; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** vacía hasta aprobar; sugerida desde hoy en días naturales y acortada por prioridad (`src/dominio/ordenes.js:67-79`).
- **Cambio:** Código + migración + configuración (R-125 y R-128).
- **Correcciones:** C10, C11, C15. · **Resuelto después:** DEC-CAP-53 y DEC-CAP-56, aprobadas por David el 2026-10-05.

**DEC-CAP-15 [M] · Guardas**
- **Decisión: aprobada por David (2026-10-04).**
  - Cada guarda es un aparato por arcada: una línea con concepto, arcada obligatoria y cantidad. Los precios por arcada no
    cambian.
  - «Ambas arcadas» es un atajo que crea dos líneas, cada una con su material; desaparecen el ×2 y el «material inferior».
    Un aparato de doble arcada con precio propio es un concepto aparte.
  - Los dientes son opcionales y solo anotan excepciones; todo diente es de la arcada de su línea (lo valida el servidor).
  - Cada concepto declara las arcadas que admite (si no admite la elegida, se bloquea), su cobertura y sus datos clínicos.
  - Una orden puede ser solo un servicio sobre una guarda existente (reparación, rebase o ajuste), en Servicios.
  - En guardas, la arcada entra en la llave del duplicado.
  - Las arcadas de los 8 conceptos de guarda de Vértice se configuran como ejemplo «(ejemplo)».
- **Cómo la aplica la SPEC (lectura confirmada por David el 2026-10-05, DEC-CAP-111):** «línea» se lee como «guarda»: «Ambas» crea dos trabajos, uno
  por arcada, cada uno con su línea principal (R-29, R-80, R-81). La decisión dice «dos líneas», y David aceptó que
  «Ambas» «se guarda como dos guardas»; por DP14, la urgencia, el % de recargo, la fecha compromiso, el plan de pruebas y
  la UP son de cada trabajo, y cada aparato avanza aparte. El importe no cambia.
- **Pregunta:** DP12.
- **Fuente:** radiografía §9.3 DP12; radiografía §9.5 (DP12 y su tabla de preguntas); `mercado/dp12-guardas-decision.md`.
- **Hoy:** las guardas no tienen esquema clínico (`src/dental-contract.js:11`).
- **Cambio:** Código + migración.
- **Correcciones:** C1, C6, C9, C14.

**DEC-CAP-16 [M] · Repeticiones**
- **Decisión: aprobada por David (2026-10-04).** Hoy no hay forma de manejar repeticiones y la SPEC debe contemplarlas. La
  repetición referencia la original, lleva motivo de catálogo, se cobra según el motivo, la inicia el laboratorio y no tiene
  plazo después de la entrega; enlaza con los retrabajos.
- **Pregunta:** PV-39 y DP13.
- **Fuente:** radiografía §9.0 («Repeticiones») y §9.3 DP13; `ERP-DECISIONES-PENDIENTES.md` §0.1 puntos 6 y 7; C19.
- **Hoy:** solo hay retrabajo dentro de la UP antes de entregar (`migrations/023_calidad.sql:86-122`).
- **Cambio:** Código + migración.
- **Correcciones:** C19. · **Queda abierto:** — (DEC-CAP-48 y DEC-CAP-54 las aprobó David el 2026-10-05).

**DEC-CAP-17 [M] · Caso agrupado**
- **Decisión: aprobada por David (2026-10-04).** Un caso puede ser una orden con varios trabajos y también un agrupador de
  órdenes del mismo paciente. La urgencia y la fecha van por trabajo.
- **Pregunta:** DP14.
- **Fuente:** radiografía §9.3 DP14 y §9.0 (interpretación confirmada); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** una orden con varios trabajos (`works`); no hay agrupador; prioridad y fecha por orden (`migrations/022_flujo.sql:121-122`).
- **Cambio:** Código + migración (Órdenes, Producción y Destajo: R-128 y R-131).
- **Correcciones:** C10, C11, C13. · **Queda abierto:** — (DEC-CAP-49 la aprobó David el 2026-10-05).

**DEC-CAP-18 [M] · Duplicados**
- **Decisión: aprobada por David (2026-10-04).** El sistema identifica el duplicado (mismo dentista, paciente, tipo y dientes o
  conceptos dentro de una ventana que configura el laboratorio; en guardas, también la arcada), alerta y no deja guardarlo.
- **Pregunta:** DP15.
- **Fuente:** radiografía §9.3 DP15 y §9.5 (DP12: la arcada entra en la llave); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** solo idempotencia técnica (`src/commands.js:48` — `OPERACION_REUTILIZADA`); sin aviso de negocio.
- **Cambio:** Código + configuración.
- **Correcciones:** C14. · **Queda abierto:** — (DEC-CAP-52 la aprobó David el 2026-10-05).

**DEC-CAP-19 [M] · Ayuda y asistente**
- **Decisión: aprobada por David (2026-10-04).** Inovatech tendrá ayuda y asistente desde el inicio. Los archivos de ayuda y su
  índice se crean al terminar el proyecto.
- **Pregunta:** DP17.
- **Fuente:** radiografía §9.0 (responde PV-26) y §9.3 DP17.
- **Hoy:** no existen.
- **Cambio:** Código (+ servicio, que se elige al escribir los archivos de ayuda: DEC-CAP-46).
- **Correcciones:** C12. · **Queda abierto:** nada (DEC-CAP-46 la aprobó David el 2026-10-05).

**DEC-CAP-20 [M] · Archivar por actor**
- **Decisión: aprobada por David (2026-10-04).** Archivan el usuario de la clínica, el administrador de la clínica y el
  laboratorio, cada uno en su propia vista. La clínica, antes de que el laboratorio apruebe; el laboratorio, en cualquier
  momento. Archivar no cambia el dinero.
- **Pregunta:** DP18.
- **Fuente:** radiografía §9.3 DP18 y §9.0 (interpretación confirmada).
- **Hoy:** no se archivan órdenes.
- **Cambio:** Código + migración.
- **Correcciones:** C13, C16. · **Relacionada:** DEC-CAP-69, decidida por David el 2026-10-05 (en el laboratorio,
  una vista por usuario; el dentista independiente archiva como la clínica).

**DEC-CAP-21 [M] · Descancelar, reabrir y corregir un estado**
- **Decisión: aprobada por David (2026-10-04).** Solo un administrador descancela, reabre o corrige un estado, con motivo, y
  solo mientras la orden no esté terminada.
- **Pregunta:** DP19.
- **Fuente:** radiografía §9.3 DP19; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7. Respaldo: en LABDEN hay 3
  `order.status_corrected` y 1 `order.status_restored_manual` hechos a mano (radiografía §8.3).
- **Hoy:** no existe.
- **Cambio:** Código + migración (permiso `ordenes.administrar`, propuesto en §4).
- **Correcciones:** C12, C16. · **Relacionada:** DEC-CAP-37, aprobada por David el 2026-10-04 (quién cancela, R-192);
  DEC-CAP-71 (qué son reabrir y corregir un estado, y la restricción en producción) y DEC-CAP-101 (quién tiene
  `ordenes.administrar`), decididas por David el 2026-10-05.

**DEC-CAP-22 [M] · No hay órdenes sin dentista**
- **Decisión: aprobada por David (2026-10-04).** No se permite una orden sin dentista.
- **Pregunta:** DP20.
- **Fuente:** radiografía §9.3 DP20.
- **Hoy:** el dentista solicitante es obligatorio (`migrations/001_capture.sql:91`; `src/order-access.js:101-106`).
- **Cambio:** ninguno (se conserva).
- **Correcciones:** C13, C14.

**DEC-CAP-23 [M] · Congelamiento del precio**
- **Decisión: aprobada por David (2026-10-04).** Antes de pasar a producción solo el laboratorio puede volver a cotizar; al
  pasar a producción el precio se congela para siempre.
- **Pregunta:** DP22.
- **Fuente:** radiografía §9.3 DP22 y §9.0 (interpretación confirmada); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** el importe se congela al aprobar (`migrations/022_flujo.sql:154-162`).
- **Cambio:** Código + migración (R-117).
- **Correcciones:** C2, C3. · **Relacionada:** DEC-CAP-36, aprobada por David el 2026-10-04 (cargo al pasar a producción; la
  orden se congela completa en el primer paso; edición con precios vigentes antes de producción, R-115).

**DEC-CAP-24 [M] · Estados por diente, papeles y dentición**
- **Decisión: aprobada por David (2026-10-04).**
  - Dos ejes. Estado en la boca: Normal, Ausente o Implante; excluyentes; uno por orden y posición; nunca cobra; el implante
    guarda su sistema y su conexión. Papel en cada línea: unidad, pilar de puente, póntico, diente repuesto, pilar de
    removible, anclaje o componente. «Pilar» es un papel sobre Normal o Implante.
  - Se bloquea lo imposible (ausente con corona, pilar, gancho o anclaje) y se avisa con motivo lo raro (implante con
    póntico; diente presente con póntico o con diente repuesto).
  - Puente sobre implantes = puente normal. El puente mixto se permite, donde el laboratorio ponga el concepto. El precio
    del puente es igual por unidad o por papel, según elija cada laboratorio al crear el concepto, sin valor por defecto.
  - No hay estado «por extraer». Los datos del implante son obligatorios o no según cada concepto.
  - Dentición por orden: adulta (11 a 48), infantil (51 a 85) o mixta. Un diente puede llevar definitiva y provisional, cada
    una en su línea con su material (C8).
- **Pregunta:** DP24.
- **Fuente:** radiografía §9.3 DP24; radiografía §9.5 (DP24 y su tabla); `mercado/dp24-estados-diente-decision.md`.
- **Hoy:** ausente, soporte y función repartidos por posición; solo adulto; un material por posición
  (`src/dental-contract.js:7`; `production-board-v2/shared/dental-catalog.mjs:2-3`).
- **Cambio:** Código + migración.
- **Correcciones:** C7, C8. · **Queda abierto:** nada (DEC-CAP-63 la aprobó David el 2026-10-05: papel «sitio planeado», R-250).

**DEC-CAP-26 [M] · Pruebas**
- **Decisión: aprobada por David (2026-10-04).** Ningún laboratorio cobra las pruebas: ninguna se cobra. Son parte de la orden,
  no órdenes aparte; no mueven la fecha compromiso; pueden ir una tras otra o en paralelo. Su catálogo es configurable por
  tipo y subtipo (C15).
- **Pregunta:** PV-34 y DP27.
- **Fuente:** radiografía §9.0 («Pruebas»; interpretación «van dentro de orden») y §9.3 DP27; `ERP-DECISIONES-PENDIENTES.md`
  §0.1 puntos 6 y 7.
- **Hoy:** no hay pruebas; solo su autorización (`src/order-access.js:65-76`).
- **Cambio:** Código + migración + catálogo (R-136 y R-143).
- **Correcciones:** C10, C15. · **Relacionada:** DEC-CAP-47, decidida por David el 2026-10-05 (quién responde una
  prueba y confirmar con motivo al terminar o entregar con una prueba abierta: R-140 y R-142).

**DEC-CAP-27 [M] · Elementos enviados**
- **Decisión: aprobada por David (2026-10-04).** Al menos un elemento es obligatorio; el escaneo cuenta como elemento; la lista
  cambia por tipo de trabajo, es cerrada y «Otro» es el único texto libre. Los elementos nunca se cobran.
- **Pregunta:** DP28.
- **Fuente:** radiografía §9.3 DP28; C4.
- **Hoy:** no existe (R-132).
- **Cambio:** Código + migración + catálogo.
- **Correcciones:** C4. · **Relacionadas:** DEC-CAP-82, aprobada por David el 2026-10-05 (no se exige en el borrador
  ni en el presupuesto, R-133), y DEC-CAP-94, decidida por David el 2026-10-05 (elementos de la orden; corrección
  después de recibir, R-135).

**DEC-CAP-28 [M] · Implantes y Servicios**
- **Decisión: aprobada por David (2026-10-04).** Implantes es un tipo de trabajo, como fija y removible. Los servicios
  digitales (guía quirúrgica, modelo impreso, diseño, escaneo) y los servicios sobre un trabajo existente van en un apartado
  de Servicios. Cada concepto vive solo en su tipo, con búsqueda por nombre (C9).
- **Pregunta:** DP29.
- **Fuente:** radiografía §9.3 DP29; radiografía §9.5 (DP12: un servicio sobre una guarda existente va en Servicios).
- **Hoy:** las categorías `implante` y `servicios` existen (`migrations/001_capture.sql:58`), sin esquema clínico
  (`src/dental-contract.js:11`).
- **Cambio:** Código + migración.
- **Correcciones:** C9. · **Queda abierto:** nada (DEC-CAP-63 la aprobó David el 2026-10-05: papel «sitio planeado», R-250).

**DEC-CAP-29 [M] · Un dentista, un laboratorio**
- **Decisión: aprobada por David (2026-10-04).** Un dentista trabaja con un solo laboratorio.
- **Pregunta:** DP30.
- **Fuente:** radiografía §9.3 DP30 («No»); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** una instalación por laboratorio (`migrations/001_capture.sql:1-3`).
- **Cambio:** ninguno (R-18).
- **Correcciones:** C13. · **Queda abierto:** — (la parte de DP30 sobre sucursales la decidió David el 2026-10-05,
  DEC-CAP-55).

**DEC-CAP-30 [M] · No se importan órdenes de LABDEN**
- **Decisión: aprobada por David (2026-10-04).** Inovatech no importa órdenes de LABDEN.
- **Pregunta:** DP31.
- **Fuente:** radiografía §9.3 DP31; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Consecuencia:** los casos de LABDEN con el mismo `caseId` (PV-40) no se migran y H-103 no afecta a la captura.
- **Cambio:** ninguno.
- **Correcciones:** C2, C3, C10.

**DEC-CAP-32 [M] · Archivos de escaneo de hasta 60 MB**
- **Decisión: aprobada por David (2026-10-04).** Cada archivo de escaneo admite hasta 60 MB.
- **Pregunta:** PV-28: ¿alcanzan 30 MB para los escaneos reales?
- **Fuente:** radiografía §9.0 («Archivos de escaneo» y «Límite de 60 MB»); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 6.
- **Hoy:** 30 MiB en cinco lugares (R-145).
- **Cambio:** Código + migración + configuración. Cambia una restricción de la base.
- **Correcciones:** —. · **Resuelta el 2026-10-05:** DEC-CAP-61 (aprobada): 60 MiB para STL, PLY y DICOM; el
  laboratorio puede fijar menos.

**DEC-CAP-34 [M] · Odontograma estilo exocad, con todas sus funciones**
- **Decisión: aprobada por David (2026-10-04).** Seleccionar varios dientes y aplicarles el mismo tratamiento y material;
  selección por rango (Shift y arrastre); botones de cuadrante, arcada o todos; «copiar a»; tipo de póntico por diente
  (anatómico, reducido o prensado); tipo de pilar (corona completa o cofia); conectores puestos a mano (puentes en
  extensión, Maryland o de incrustación); implante y color por diente.
- **Pregunta:** los tres bloques del cuestionario de agosto (LABDEN `22764fe:ops/research/exocad/README.md` §4). En agosto
  David había elegido dos opciones: aplicar el mismo tratamiento y material a varios dientes, y tipo de póntico por diente.
- **Fuente:** radiografía §9.0 («Odontograma estilo exocad»); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7.
- **Hoy:** odontograma de ensayo (`src/dental-contract.js:5-7`).
- **Cambio:** Código + migración.
- **Correcciones:** C7, C8.

**DEC-CAP-35 [M] · Exportación de la orden a exocad**
- **Decisión: aprobada por David (2026-10-04).** La exportación de la orden a exocad (archivo `.dentalProject`) es función del
  módulo de captura. Falta probar que exocad abre el archivo generado y confirmar la regla de conectores en un puente
  posterior.
- **Pregunta:** bloque 3 del cuestionario de agosto («Export XML»).
- **Fuente:** radiografía §9.0; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7; `DENTALPROJECT-FORMAT.md` §5.
- **Hoy:** no existe.
- **Cambio:** Código (+ migración si se registra cada exportación, como propone R-150).
- **Correcciones:** —. · **Resueltas el 2026-10-05:** DEC-CAP-45, 57, 58, 59 y 60 (aprobadas). Las pruebas de
  DEC-CAP-58 y DEC-CAP-59 siguen por hacer con el laboratorio piloto.

**DEC-CAP-36 [M] · Momento del cargo frente al congelamiento al pasar a producción**
- **Decisión: aprobada por David (2026-10-04).** El cargo nace al pasar a producción, con el importe congelado; aceptar no crea cargo. Antes de producción, el laboratorio edita la orden (agrega o cambia conceptos del catálogo, descuentos y recargo de urgencia) viendo la cotización inicial junto a la nueva, línea por línea, y guarda con el catálogo, los precios, los descuentos y el recargo vigentes en una versión nueva; si el total cambia, indica el motivo (R-115). Con incorporación «Por trabajos», la orden se congela completa en el primer paso a producción y hay un solo cargo por orden (R-117 y R-119). Desde producción nada se recotiza (409 `PRECIO_CONGELADO`). La clínica nunca cotiza.
- **Pregunta:** El acuerdo del 2026-10-02 dice que el cargo nace al aprobar, con el importe congelado. DP22 dice que el
  precio se congela al pasar a producción y que antes solo el laboratorio vuelve a cotizar. En Inovatech aprobar y pasar a
  producción pueden ser dos pasos, y la incorporación puede ser por trabajos. ¿El cargo nace al pasar a producción, con el
  importe congelado? Con incorporación «Por trabajos», ¿se congela cada trabajo al entrar (como decía antes R-117) o toda la orden en el primer paso, y nace un cargo por orden o uno por trabajo? ¿Qué pasa si el laboratorio
  recotiza entre la aprobación y la producción?
- **Hoy:** `aprobarOrden` congela importe y líneas y crea el cargo (`src/modulos/tablero-ordenes.js:215-229`); la incorporación es otro
  comando (`src/modulos/tablero-ordenes.js:278`) y puede ser parcial (`:256`); hay un solo cargo por orden (`migrations/024_cxc.sql:38`).
- **Impacto:** financiero (cargos que habría que corregir si se recotiza después de aprobar); modelo.
- **Recomendación (aprobada por David el 2026-10-04):** que el cargo nazca en el mismo comando que congela el importe, al
  pasar a producción; aceptar no crea cargo. Así se cumplen las dos decisiones: el cargo sigue naciendo con el importe
  congelado. Con «Orden completa» no hay más que decidir. Con «Por trabajos» se adopta congelar toda la orden en el primer
  paso, con un cargo único; los trabajos que aún no entran ya no se recotizan. (La otra lectura, congelar cada trabajo al
  entrar, obligaba a esperar al último trabajo para el cargo único o a crear un cargo por trabajo.) Los
  anticipos esperan sin aplicar hasta que nace el cargo (en los casos de Vértice: CASO-023, CASO-025, CASO-026, CASO-049 y
  CASO-050).
- **Alternativas:** cargo al aceptar, ajustado con nota de cargo o de crédito en cada recotización (más movimientos y
  saldos que cambian); o que aceptar y pasar a producción sean el mismo paso.
- **Cambio:** Código + migración (`order_admin`, `guard_order_admin`, momento de `crearCargoDeOrden`, cobranza).
- **Relación:** R-115, R-117, R-118 y R-119; FIN-16. Reúne P-FLU-01, P-DAT-01, DEC-CAP-PRE-1 y PEND-ACT-11 de
  los borradores.

**DEC-CAP-37 [M] · Quién cancela en cada estado, en producción y un trabajo suelto**
- **Decisión: aprobada por David (2026-10-04).** Se acepta la recomendación (tabla de R-192; R-193 y R-195).
- **2026-10-05 (D27):** David lo reconfirmó: «Una orden terminada NO se cancela». En producción la cancela Coordinación con
  motivo y el destajo de lo hecho se paga normal (D27, opción 1; `ERP-PENDIENTES.md` §11.22). El dinero de la cancelación
  lo decidió David en D28, opción 3 (2026-10-05; §11.24): sin unidades en producción y sin pagos, nota de crédito automática
  por el saldo (DP7); con pagos o en producción, decide Finanzas.
- **Pregunta:** DP19 decidió quién descancela, reabre y corrige, pero no quién cancela. ¿Quién cancela en cada estado y con
  qué efecto? ¿Se puede cancelar en producción, quién y qué pasa con las UP? ¿La política INV-10 de trabajos retirados
  aplica a la cancelación? ¿Se puede cancelar o retirar un solo trabajo de una orden ya aceptada (DP14)?
- **Hoy:** no hay cancelación; un trabajo con UP no se retira (`migrations/039_altas_retiros_trabajos.sql:7`); la UP no tiene un
  cierre distinto de la entrega (`migrations/022_flujo.sql:237`). En LABDEN el dentista cancela una orden aceptada sin que el
  laboratorio intervenga (RL-241) y cancela sin motivo, con reglas distintas por lado (H-60).
- **Impacto:** operativo (trabajo en curso), inventario (material entregado), destajo (visitas hechas), dinero (DP7).
- **Recomendación (aprobada por David el 2026-10-04):** la tabla de R-192: la clínica cancela su pedido antes de la
  aceptación; después solo pide la cancelación (como una solicitud de cambio) y el laboratorio decide. El laboratorio
  cancela con motivo de catálogo y aviso a la otra parte. En producción cancela solo el laboratorio, con motivo y a
  petición de la clínica si viene de ella; la UP se cierra con un evento propio, no como entregada; las reservas
  pendientes se liberan y el material entregado sigue INV-10; las visitas hechas las resuelve DEC-3. Terminada y entregada
  no se cancelan. Antes de producción, el laboratorio retira un trabajo con motivo (como en la corrección, 039) y la
  aceptación se actualiza; un trabajo suelto se cancela si la orden conserva otro vigente.
- **Cambio:** Código + migración (Órdenes, Producción, Inventarios).
- **Relación:** R-195; R-192 y R-193; DEC-3; INV-10. Reúne P-FLU-02, P-FLU-03, PEND-ACT-4 y P-VAL-01 de los
  borradores.

**DEC-CAP-39 [M] · Alta de usuarios del portal y alcance del personal de la clínica**
- **Decisión: aprobada por David (2026-10-04).** Se acepta la recomendación, con la restricción opcional del personal a ciertos dentistas o sucursales; si no se asigna nada, la persona ve toda la clínica.
- **Pregunta:** ¿Quién da de alta a los usuarios del portal: el laboratorio o el administrador de la clínica? ¿El
  administrador de la clínica también pide (A2)? ¿El personal pide por cualquier dentista de su clínica o solo por
  algunos, por qué sucursales, y qué órdenes ve? ¿Quién opera Keycloak y se exige segundo factor a quien ve dinero
  (TRV-04)?
- **Hoy:** nadie crea contextos desde la aplicación: solo el propietario o la semilla; las invitaciones registran la
  intención y la cuenta se crea a mano en Keycloak (`migrations/020_administracion_accesos.sql:10-11`); §5 propone el contexto
  `clinic_staff`, que pide por cualquier dentista con vínculo activo (R-25); Vevidental permite restringir al usuario a
  ciertos doctores y centros (VEVI-21, sin probar).
- **Impacto:** seguridad (accesos externos); operativo (alta de clínicas).
- **Recomendación (aprobada por David el 2026-10-04):** el laboratorio da de alta las cuentas del portal con el comando
  controlado de A9, con su rol y, para el personal, los dentistas y sucursales por los que puede pedir (restricción
  opcional por usuario; vacía, toda la clínica); el administrador de la clínica solicita las altas de su personal y sí
  puede pedir; el personal ve las órdenes de los dentistas por los que puede pedir (sin asignación, toda la clínica); alta manual documentada
  en Keycloak mientras TRV-04 siga abierta; segundo factor para el administrador de la clínica y el dentista independiente,
  que ven dinero. Delegar el alta al administrador de la clínica, después.
- **Alternativa:** que el administrador de la clínica invite a su personal desde el portal.
- **Cambio:** Código + migración; configuración del proveedor de identidad.
- **Relación:** R-17, R-25 y R-28; §3.6 (A1, A2 y A9); TRV-04, E-11; VEVI-21. Reúne PEND-ACT-6, PEND-ACT-7 y P-FLU-08 (sin la
  parte de la cédula: DEC-CAP-72, que David decidió el 2026-10-05 retirando la cédula).

#### Otras [O]

| ID | Pregunta | Decisión: aprobada por David (2026-10-04) | Fuente | Hoy (evidencia) | Cambio |
|---|---|---|---|---|---|
| DEC-CAP-25 [O] | DP25: límites de longitud por campo | Contador visible y mensaje claro, sin truncar: paciente 300, instrucciones 10,000, notas internas 4,000, motivos 500, nombre de archivo 200, folio externo 40 (retirado el 2026-10-05: no hay folio externo, DEC-CAP-81), texto de «Otro» 100 y enlace de escaneo 2,048 | Radiografía §9.3 DP25; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7 | El contrato ya limita paciente a 300 y textos a 10,000 (`src/contracts.js:9` y `:6`); notas a 4,000 (`migrations/022_flujo.sql:310`); nombre de archivo a 200 (`migrations/019_base_modulos.sql:191`); el rechazo es genérico (`src/contracts.js:24`) y algunos resúmenes se recortan sin marca (`src/modulos/tablero-ordenes.js:179`) | Código |
| DEC-CAP-31 [O] | DP32: re-medición en producción de LABDEN | Hecha el 2026-10-04, con autorización de David y solo lectura; no crea reglas | Radiografía §8.3 y §9.3 DP32; `_analisis/captura-orden-20261004/produccion/LEEME.md` | — | Ninguno |
| DEC-CAP-33 [O] | PV-29: impacto de las fotos que quedan giradas | Las fotos no deben quedar giradas al subirse | Radiografía §9.0 («Fotos»); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7 | Inovatech no recodifica (`src/modulos/archivos.js:58-61`) | Prueba de aceptación y código: se limpian los metadatos aplicando antes la orientación (DEC-CAP-43, aprobada el 2026-10-05) |

#### 4.12.2 Decisiones resueltas por David (2026-10-05)

Ya no queda ninguna ficha DEC-CAP abierta. David respondió el 2026-10-05 las 70 fichas que seguían aquí: aprobó 50 tal
cual y decidió 20 con su propia respuesta. Cada ficha conserva su número y su lugar y dice su estado. Las aprobadas tal
cual llevan «aprobada por David (2026-10-05)» en su estado o en su recomendación; si la ficha no traía recomendación, lo
aprobado es su «Mientras tanto» o la recomendación de la página de decisiones, y queda [O] con origen «Decisión de David
(2026-10-05, DEC-CAP-nn)» (DEC-CAP-93 y DEC-CAP-106). Las decididas con su respuesta llevan la respuesta de David y la
lectura aplicada, con lo que es [O] y lo que es interpretación [I].

| Estado al 2026-10-05 | [M] | [C] | [O] | Fichas |
|---|---|---|---|---|
| Aprobadas tal cual | 21 | 5 | 24 | DEC-CAP-38, 42, 43, 45, 46, 48, 49, 52, 53, 54, 56 a 61, 63 a 66, 68, 70, 71, 73 a 76, 79, 80, 82, 87 a 90, 92, 93, 96, 98, 99 y 102 a 112 |
| Decididas con su respuesta | 12 | 1 | 7 | DEC-CAP-40, 41, 44, 47, 50, 55, 62, 69, 72, 78, 81, 83, 84, 85, 91, 94, 95, 97, 100 y 101 |
| Aprobadas el 2026-10-04 que se quedaron aquí | 3 | — | — | DEC-CAP-51, 67 y 86, con «Estado (2026-10-04): aprobada por David» |
| Retirada | — | — | 1 | DEC-CAP-77: reabría DP26 |

- Ya no hay fichas que «responder primero» ni lecturas por confirmar: DEC-CAP-38 (demanda de material) y DEC-CAP-42
  (archivos internos), que bloqueaban dependencias, y las lecturas de DP28 (DEC-CAP-82), de «línea» en DP12 (DEC-CAP-111)
  y de reabrir en DP19 (DEC-CAP-71) quedaron aprobadas.
- DEC-CAP-58 y DEC-CAP-59 no eran preguntas sino pruebas: David las aprobó y quedan por hacer con el laboratorio piloto y
  exocad.
- DEC-CAP-36 (cargo), DEC-CAP-37 (cancelar) y DEC-CAP-39 (usuarios del portal), que surgieron aquí, las aprobó David el
  2026-10-04 y sus fichas están en §15.2.
- DEC-CAP-65 a DEC-CAP-108 vienen de los pendientes de las demás secciones (§15.3.5 a §15.3.7); DEC-CAP-109 a
  DEC-CAP-112, de la revisión final.

**Dependencias que siguen abiertas fuera de la captura.** No son fichas de la captura y esta SPEC no las decide: las
decide el dueño de cada una. La regla que toca cada una dice qué hace la captura mientras tanto (§14 y §15.4).

| Dónde | Ficha abierta | Qué queda abierto | Dónde la toca la SPEC |
|---|---|---|---|
| Registro del ERP | CLI-03 | Si se reclasifican los archivos viejos para que salgan al portal, quién lo hace y desde qué clase: la recomendación aprobada de DEC-CAP-42 no lo respondió. Mientras tanto, ningún archivo viejo sale al portal [I] *(Decidida por David el 2026-10-05: el laboratorio reclasifica, en ambos sentidos, con motivo; ver CLI-03.)* | R-147; §5.10; §14.6 |
| Registro del ERP | ORD-02 | Cambios con el trabajo en curso, para el módulo de producción; DEC-CAP-67 solo adopta para captura la propuesta de P7 *(Decidida por David el 2026-10-05: se aprueba P7; lo que construye Producción, en §14.12 de la SPEC; ver ORD-02.)* | R-36 y R-172 a R-175; §15.4 |
| Registro del ERP | DEC-2, en lo que no decidió David | El laboratorio ve lo mismo que el dentista (R-24) y el portal lee según DEC-CAP-65; siguen abiertos el registro de lecturas (CLI-04) y quién ve el nombre del paciente en listados y exportaciones (CLI-05) *(Decididas por David el 2026-10-05: ver CLI-04 y CLI-05.)* | R-24, R-34, R-150 y R-189; §15.4 |
| Registro del ERP | TRV-04 y E-11 | Acceso externo; mientras tanto, alta manual documentada en Keycloak y segundo factor para quien ve dinero (DEC-CAP-39) | R-17 |
| Registro del ERP | TRV-05 y CLI-05 | Salidas de datos del paciente fuera de exocad; la de exocad la fijó DEC-CAP-45 *(2026-10-05: CSV con nombre solo con `ordenes.exportar_pacientes`; retención y disociación, pendientes de criterio legal.)* | R-34 y R-158 |
| Registro del ERP | FIN-04 | Reembolso o saldo a favor de una orden cancelada con pagos | R-194 |
| Producción | DEC-1 (RUT-04) | Ciclo de prueba en producción (la salida y el regreso físico de la prueba); DEC-CAP-47 no lo cierra | R-142 y R-143 |
| Producción | RUT-06 | Catálogo real de rutas | §14.3 |
| Destajo | DEC-3 y DES-14 | Destajo de UP canceladas y de repeticiones; qué prioridad da bono | R-131, R-193 y R-195; §14.3 |
| Calidad | CAL-01 | Estación de origen del defecto | R-206 |
| Inventarios | D1 y D2 | Cuándo nace la reserva (D1); qué pasa con reservas y material entregado al descancelar (D2). DEC-CAP-38 fija cuándo emite la captura la demanda, no cuándo reserva Inventarios. También decide Inventarios qué hace con sus reservas al reabrir la revisión y el esquema nuevo del evento (DEC-CAP-88) | R-178, R-197 y R-198; §5.14 |

*Nota (Decisión de David, 2026-10-05):* DEC-1, DEC-3, TRV-04, D1 y D2 ya están creados en sus módulos y ya no se presentan como decisiones abiertas de la captura: al construir el módulo de Órdenes, investigar en el código y la documentación de cada módulo cómo quedaron DEC-1 (rutas y ciclo de prueba en Producción), DEC-3 (destajo), TRV-04 (cuentas en Keycloak), D1 y D2 (reservas de Inventarios), para conectar la captura con ellos; no bloquean la SPEC.

##### 4.12.2.1 Material [M]: surgen de las dependencias

DEC-CAP-36 (cargo), DEC-CAP-37 (cancelar) y DEC-CAP-39 (usuarios del portal), que surgieron aquí, las aprobó David el
2026-10-04: sus fichas se trasladaron a §15.2.

**DEC-CAP-38 [M] · Momento en que la captura emite la demanda de material**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿La demanda que reserva material se emite al enviar el pedido (hoy, y así lo describe §1.3) o al aceptarlo?
  En cualquier caso, ¿se confirma que un borrador o un presupuesto no la emiten?
- **Hoy:** el alta emite `orden_enviada` con la demanda y el despachador reserva (`src/orders.js:59-62`; `src/dispatcher.js:3`); la
  corrección cancela reservas y la vuelve a emitir (`src/modulos/correccion-ordenes.js:214-228`); D20 la usa como lo estimado (`045`).
- **Impacto:** inventario (reservas de pedidos que el laboratorio todavía no acepta, ahora que el portal abre el envío a
  usuarios de fuera); planeación.
- **Recomendación (aprobada por David el 2026-10-05):** emitirla al aceptar el pedido, que es la puerta explícita del laboratorio
  (C13); un borrador o un presupuesto nunca la emiten. Si se mantiene «al enviar», que una devolución sin corrección libere
  lo reservado.
- **Alternativa:** mantener «al enviar», como hoy.
- **Cambio:** Código.
- **Relación:** R-178; §1.3; D20 e INV-10.

**DEC-CAP-40 [M] · Políticas del portal que hoy no tienen efecto**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** `customer_portal_settings` guarda quién crea pedidos (dentistas, solo clínica o ambos), quién aprueba cargos y
  la visibilidad; `clientes.matriz` guarda si la matriz aprueba órdenes; `clientes.independientes.portal_independientes`
  dice si el portal es para independientes. Nada se aplica. ¿Cuáles se conservan y qué valor tienen sin configurar?
- **Hoy:** `migrations/021_clientes.sql:104-117` (valores por defecto en la tabla: `who_creates_orders … DEFAULT 'dentistas'`);
  `src/ajustes/base.js:28-32`; inovatech-modelo-H21; DEN-01 y E-04 siguen abiertas; DEN-05 ya decidió que el portal también es
  para independientes.
- **Impacto:** seguridad y operación del portal (la pantalla promete lo que el servidor no hace).
- **Recomendación original:** aplicar en el servidor «quién crea pedidos» (personal, dentistas o ambos),
  elegido al dar de alta la clínica y sin valor por omisión en la tabla (R-26); retirar de la pantalla «quién aprueba
  cargos» y «la matriz aprueba órdenes» hasta decidir DEN-01; la visibilidad la fijan DP21 y DP26, no casillas; dar efecto
  o retirar los ajustes sin efecto, no dejarlos como interruptores que no hacen nada.
- **Respuesta de David (2026-10-05):** «Hacer que funcionen todas las casillas solo para clínicas. El dentista
  independiente no tiene intermediarios entre el LAB y él, mientras que la clínica puede tener dentistas,
  recepcionistas, etc.»
- **Lectura aplicada:** [O] Todas las políticas del portal que hoy se guardan sin efecto (customer_portal_settings:
  quién crea pedidos, quién aprueba cargos, visibilidad; clientes.matriz: la matriz aprueba órdenes) tienen efecto en
  el servidor y aplican SOLO a clientes clínica; el dentista independiente no tiene estas políticas porque no hay
  intermediarios entre él y el laboratorio (él pide, ve y responde lo suyo). [O, recomendación no objetada] Cada
  política se elige al dar de alta la clínica, sin valor de fábrica. [I] El efecto de cada casilla se define desde su
  significado en Inovatech (migración 021, src/ajustes/base.js, ERP-DISENO, DEN-01 y E-04) y nunca contradice una
  decisión explícita de David: el personal no ve precios salvo la excepción de presupuestos de DEC-CAP-41; solo el
  administrador de la clínica ve las cuentas (DP21); detalle clínico según DEC-CAP-65; restricción opcional del
  personal (DEC-CAP-39); solo el laboratorio acepta (DEC-CAP-100). Si una opción de una casilla contradijera una de
  esas decisiones, esa opción no se ofrece y se dice por qué. [I] «La matriz aprueba órdenes»: activa, un pedido de un
  dentista o del personal de la clínica no llega al laboratorio hasta que el administrador de la clínica lo aprueba en
  el portal (paso del portal antes de «En revisión»; rechazar lo regresa a quien lo capturó con motivo). [I] «Quién
  aprueba cargos»: se define según su significado en Inovatech, sin crear un cobro distinto al de DEC-CAP-36 (el cargo
  nace al pasar a producción) ni dar a la clínica la cotización (la clínica nunca cotiza). DEN-01 y E-04 del registro
  del ERP quedan resueltas para la captura: se dice en §15.4 como cambio que se pide al registro, sin editarlo.
  Se aplica en R-26, R-229 y R-230.
- **Cambio posterior (decisión de David, 2026-11-09, CAP-12):** se retira también «La matriz aprueba órdenes»: la clínica
  ya no aprueba pedidos (R-230 retirada).
- **Cambio:** Código + migración.
- **Relación:** R-25; DEN-01, E-04, DEN-05. Reúne P-DAT-14 y PEND-ACT-13.
- **Cambio posterior (Decisión de David, 2026-10-05, segunda ronda):** [O] solo el laboratorio aprueba cargos: «Quién aprueba cargos» se retira (queda fija en el laboratorio y sale de la pantalla) y, con ella, la lectura [I] de arriba y la parte de importes de R-230. [O] La clínica acepta el costo al guardar o enviar la orden: quien ve precios (dentista independiente o administrador de la clínica) ve el precio de cada renglón al capturar, y la cotización vista queda como inicial (R-115), con quién y cuándo. Se conserva «La matriz aprueba órdenes». Detalle en DEN-01.

**DEC-CAP-41 [M] · Presupuesto en el portal: quién lo ve y quién lo convierte**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** El presupuesto lleva precios (VEVI-08) y la clínica lo convierte en pedido (C13). ¿Quién de la clínica lo
  ve y quién lo convierte?
- **Hoy:** no hay presupuesto (inovatech-modelo-H22).
- **Impacto:** privacidad comercial (C18); operación.
- **Recomendación original:** lo ven todos los usuarios de la clínica con acceso a esa orden; los
  importes, solo el administrador de la clínica o el dentista independiente; lo convierte quien puede enviar pedidos según
  DEC-CAP-40.
- **Respuesta de David (2026-10-05):** «Debe existir en configuración del portal del laboratorio si autoriza que todos
  sus colaboradores vean el presupuesto o si designa quién es la única persona encargada de ver presupuestos.»
- **Lectura aplicada:** [O] Nueva política del portal, por clínica, que fija el laboratorio en la configuración del
  portal de esa clínica (como las de DEC-CAP-40): «Quién ve los presupuestos»: (a) todos los usuarios de la clínica
  con acceso a la orden, o (b) una sola persona designada. Sin valor de fábrica: se elige al dar de alta la clínica.
  [I] Quien la política autoriza ve el presupuesto con sus importes: es la única excepción a que el personal no vea
  precios, y vale solo dentro del presupuesto. [I] El administrador de la clínica siempre lo ve (ya ve las cuentas,
  DP21). [I] Lo convierte en pedido quien lo ve y además puede enviar pedidos según la política «quién crea pedidos»
  (DEC-CAP-40). [O] No aplica al dentista independiente: él ve y convierte los suyos.
  Se aplica en R-231.
- **Sustituida por decisión de David (2026-11-09, CAP-12):** se retiran la política y la persona designada; el administrador
  de la clínica siempre ve los presupuestos, y su personal y sus dentistas solo con la casilla «Mis dentistas ven los
  precios» encendida (SPEC R-231).
- **Cambio:** Código.
- **Relación:** §4.3 (R-165 y R-166); DEC-CAP-02.

**DEC-CAP-42 [M] · Archivos internos del laboratorio frente al portal**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP26 preguntaba también si el laboratorio necesita archivos que la clínica no vea; la respuesta nombra las
  notas internas, no los archivos. ¿Hay archivos internos? Y, como la clase de un archivo es inmutable
  (`migrations/019_base_modulos.sql:206-213`), ¿se pueden reclasificar los archivos de hoy para que salgan al portal, con
  un registro de solo alta (`attachment_visibility_changes`, §5.10), quién lo hace y desde qué clase?
- **Hoy:** `attachments.visibility` admite `operacional`, `comercial` e `interna` (`migrations/019_base_modulos.sql:195`); en LABDEN todo
  archivo del laboratorio lo ve el dentista (RL-270; H-140). §4 ya los propone (R-147).
- **Impacto:** privacidad; operación.
- **Recomendación (aprobada por David el 2026-10-05):** sí: un archivo «interno» nunca sale al portal, igual que una nota interna;
  uno «comercial», solo a quien ve dinero; cada archivo muestra autor y lado.
- **Cambio:** Código.
- **Relación:** R-147; DEC-CAP-03; CLI-03 (archivos clínicos; decidida el 2026-10-05).
- **Cambio posterior (Decisión de David, 2026-10-05, CLI-03):** [O] el laboratorio puede reclasificar un archivo, viejo o nuevo, para que salga al portal (de interno o comercial a compartido) o al revés, con motivo de 1 a 500 caracteres, en `attachment_visibility_changes` [I] (solo alta, con quién y cuándo) y con `ordenes.gestionar` [I]; la clínica nunca reclasifica.

**DEC-CAP-43 [M] · Metadatos de las fotos y archivo original**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Se limpian los metadatos (EXIF, ubicación) de las fotos al subirlas? Si se limpian, ¿se conserva el
  original?
- **Hoy:** Inovatech guarda el contenido tal como llega (`src/modulos/archivos.js:58-61`), con sus metadatos. LABDEN los borra al
  recodificar, sin aplicar la orientación, y no guarda el original (RL-263; H-149).
- **Impacto:** privacidad (ubicación en la foto); fidelidad del archivo; dependencia nueva de una biblioteca de imágenes.
- **Recomendación (aprobada por David el 2026-10-05):** limpiar los metadatos aplicando antes la orientación (H-106 y H-149),
  guardar solo la versión limpia y su huella, y probarlo con una foto Orientation=6.
- **Alternativa:** guardar el original sin tocarlo, como hoy, y limpiar solo al mostrar o descargar.
- **Cambio:** Código.
- **Relación:** R-146; DEC-CAP-33.

**DEC-CAP-44 [M] · Chat de la orden**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** DP26 dice «en una orden cerrada no se puede hacer nada, ni chatear», pero E-01 (chat con el dentista) sigue
  «alcance por confirmar» y §1.3 deja el chat fuera mientras tanto. ¿Entra el chat de la orden?
- **Hoy:** Inovatech no tiene chat (matriz, fila «Chat con el dentista»: «alcance por confirmar (E-01)»). LABDEN tiene un hilo
  por orden, de solo alta, con 2,000 caracteres y cierre en orden cerrada (RL-279; H-110 acierto).
- **Impacto:** alcance; modelo; avisos.
- **Recomendación original:** decidirlo explícitamente. Si entra, copiar el modelo de LABDEN (solo alta,
  autor tomado de la sesión, límite con mensaje, cierre con la orden) con lectura por persona (RL-282) y sin canales
  externos (E-05).
- **Respuesta de David (2026-10-05):** «Sí habrá chat por cada orden entre clínica o dentista independiente y el laboratorio.»
- **Lectura aplicada:** [O] Entra el chat de la orden: un hilo por orden entre la clínica (sus usuarios con acceso a esa orden) o el dentista independiente, y el laboratorio. [O, recomendación no objetada] Modelo: conserva LABDEN (RL-279, H-110 acierto): mensajes de solo alta (no se editan ni se borran), el autor lo pone el servidor según la sesión, límite de 2,000 caracteres con contador y mensaje claro, y el hilo se cierra con la orden (DP26: en una orden cerrada no se chatea); agrega lectura por persona (RL-282) y sin canales externos (E-05). [I] Detalle: modelo de datos append-only con labScope y llave compuesta, avisos (R-216), pantallas, validaciones y criterios. §1.3 deja de excluir el chat; E-01 del registro del ERP queda resuelta para la captura: se dice en §15.4 como cambio que se pide al registro, sin editarlo.
- **Cambio:** Código + migración.
- **Relación:** E-01; DEC-CAP-03; R-216; R-238 a R-240.

**DEC-CAP-45 [M] · Exportación a exocad y datos del paciente**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** El `.dentalProject` lleva el nombre del paciente y el del consultorio. ¿Quién puede exportar? ¿Va el nombre
  del paciente o el folio? ¿Queda registrada cada exportación?
- **Hoy:** no existe; DEC-2 ya la resolvió David para el laboratorio (2026-10-04, R-24) y siguen abiertas CLI-04, CLI-05 y
  TRV-05; `seguridad.privacidad.permitir_exportacion` no tiene efecto. §4
  propone que exportar sea un comando con registro y que exporte solo quien tiene lectura clínica (R-150 y R-157).
- **Impacto:** privacidad (datos personales que salen del sistema).
- **Recomendación (aprobada por David el 2026-10-05):** solo personal del laboratorio con lectura clínica (DEC-2) y un permiso de
  exportación; cada exportación queda registrada con quién, cuándo y qué versión; el laboratorio configura si el archivo
  lleva el nombre del paciente o el folio, sin valor por defecto.
- **Cambio:** Código + migración (permiso y registro) + configuración.
- **Relación:** R-158; DEC-2, TRV-05, CLI-05.

**DEC-CAP-46 [M] · Asistente: servicio y datos que usa**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿El asistente usa un servicio externo de lenguaje, posiblemente de pago? ¿Qué datos puede leer?
- **Hoy:** no hay ayuda ni asistente en Inovatech. En LABDEN, respuestas fijas más un modelo de lenguaje que redacta con
  extractos de las guías (RL-341). Restricción del encargo sobre servicios de pago (`ERP-DECISIONES-PENDIENTES.md` §0.1,
  punto 3).
- **Impacto:** costo; privacidad; infraestructura.
- **Recomendación (aprobada por David el 2026-10-05):** que responda solo con la ayuda publicada de la misma versión, sin datos de
  órdenes, pacientes ni precios; elegir el servicio cuando se escriban los archivos de ayuda, al terminar el proyecto
  (DP17).
- **Cambio:** Código + servicio externo.
- **Relación:** R-227 y R-228; DEC-CAP-19; TRV-02.

**DEC-CAP-47 [M] · Pruebas abiertas al terminar o entregar; respuesta de un dentista sin portal**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Una prueba enviada o pendiente impide terminar o entregar el trabajo, o solo avisa? ¿El laboratorio registra
  la respuesta de un dentista que no usa el portal? ¿Y la de un dentista que sí tiene acceso al portal?
- **Hoy:** Inovatech solo tiene la autorización de ACC-06 (decisión vigente del 2026-09-25): envía el laboratorio; aprueba
  o pide ajuste el dentista solicitante (`src/order-access.js:65-76`). En LABDEN las pruebas no se relacionan con el estado
  (RL-202; H-128) y el laboratorio no puede registrar la respuesta de un dentista sin portal (H-89). DP27 no lo resolvió.
- **Impacto:** operativo y de calidad; quién responde por la aprobación.
- **Recomendación original:** terminar o entregar con una prueba abierta avisa a quien revisa
  (R-142) y exige confirmar con motivo, sin bloqueo duro; el laboratorio registra la respuesta en nombre del dentista
  sin portal, separando quién decide de quién captura: canal, persona, fecha y nota (H-89, R-140); por un dentista con
  portal, también, con el mismo registro; la salida y el regreso físico de la prueba, en DEC-1 (RUT-04).
- **Respuesta de David (2026-10-05):** «El laboratorio solo puede aprobar una prueba para un dentista sin portal. Para dentistas independientes o dentistas dentro de una clínica, solo ellos pueden aceptar o rechazar las pruebas que les envía el laboratorio.»
- **Lectura aplicada:** [O, recomendación no objetada] Terminar o entregar con una prueba abierta avisa a quien revisa y exige confirmar con motivo, sin bloqueo duro (R-142). [O] El laboratorio registra la respuesta de una prueba solo por un dentista sin portal, separando quién decide de quién captura: canal, persona, fecha y nota. [O] Si el dentista (independiente o de clínica) tiene portal, solo él acepta o rechaza sus pruebas: ni el laboratorio, ni el personal, ni el administrador de la clínica responden por él. [I] «Sin portal» = sin cuenta activa en el portal. La salida y el regreso físico de la prueba siguen en DEC-1 (RUT-04).
- **Cambio:** Código + migración.
- **Relación:** R-140, R-142 y R-143; V-234, V-335 a V-337; DEC-1, RUT-04; H-131. Reúne PEND-ACT-9, PEND-CLI-09,
  PEND-CLI-11, P-DAT-15 y P-VAL-26.

##### 4.12.2.2 Material [M]: subpreguntas de decisiones ya tomadas que la radiografía dejó sin respuesta

David respondió la pregunta central de cada DP. Estas fichas recogen las subpreguntas que la tabla 9.3 de la radiografía enumeraba y la
respuesta no cubre. Si otra sección de la SPEC ya las resuelve como regla, se retiran o se marcan «resuelta por la SPEC, sin
aprobar».

**DEC-CAP-48 [M] · Repetición: lo que DP13 dejó abierto**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) ¿la original debe estar entregada?; (b) ¿se puede repetir una cancelada?; (c) ¿se repite solo parte de
  las líneas?; (d) ¿número propio o derivado?; (e) ¿hereda la fecha deseada o recibe propuesta nueva?; (f) una reparación por
  falla del laboratorio, ¿es repetición o reparación con precio explícito?; (g) ¿el catálogo de motivos distingue la causa
  (laboratorio, clínica, paciente)?; (h) ¿puede cambiar el dentista?; (i) ¿qué se copia de la original: archivos, enlaces,
  elementos enviados, pruebas?
- **Hoy:** no existe la repetición; el retrabajo vive en la UP antes de entregar (R-205).
- **Recomendación (aprobada por David el 2026-10-05):** (a) sí: antes de entregar, rehacer es retrabajo de la misma UP; (b) no;
  (c) sí, se eligen trabajos y líneas; (d) folio propio de la serie normal, con la referencia a la original visible (H-174);
  (e) propuesta nueva desde la llegada del trabajo físico (DP16), con fecha deseada nueva; (f) lo decide el motivo, que
  declara su trato de cobro (DP13); (g) sí, cada motivo declara su causa; (h) puede cambiar dentro del mismo cliente;
  (i) se copian elementos enviados y pruebas; archivos y enlaces, por referencia, sin copiarlos.
- **Cambio:** Código + migración + catálogo.
- **Relación:** DEC-CAP-16; §4.11; H-78, H-158, H-173 a H-175. Reúne P-FLU-05, P-DAT-17 y P-VAL-20.

**DEC-CAP-49 [M] · Caso agrupado: lo que DP14 dejó abierto**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) ¿dos trabajos del mismo tipo en una orden?; (b) ¿aceptar o devolver un trabajo sin tocar el resto?;
  (c) ¿instrucciones, elementos enviados y archivos son de la orden, del trabajo o de ambos? (el folio externo ya no
  existe: DEC-CAP-81); (d) ¿una hoja de
  producción por trabajo?; (e) ¿agregar o quitar trabajos tras aceptar?; (f) ¿quién crea el agrupador de órdenes y qué
  comparten?; (g) si el paciente normalizado de las órdenes difiere, ¿se bloquea (propuesta de §5 y §8: V-285) o el
  laboratorio confirma con motivo (propuesta del borrador de flujos)?
- **Hoy:** orden con varios trabajos que avanzan como UP propias; altas y retiros de trabajos solo al corregir una orden
  devuelta (039); instrucciones en la cabecera y en cada trabajo (`migrations/001_capture.sql:92` y `:105-117`).
- **Recomendación (aprobada por David el 2026-10-05):** (a) sí; en LABDEN hubo un caso de fija más fija (PV-40); (b) devolver por
  trabajo, como la corrección por trabajo que ya existe (IMP-01); la cancelación de un trabajo, como decidió DEC-CAP-37 (R-192); (c) en ambos niveles, como
  hoy; los datos comunes del caso, una sola vez en la orden (H-170); (d) sí, una hoja por trabajo en un solo documento
  (R-189); (f) el laboratorio lo crea, comparte paciente y cliente, y cada orden conserva su ciclo; la clínica ve el
  caso; (g) bloquear, como dice R-208.
- **(e), resuelta por DEC-CAP-36 y DEC-CAP-37 (aprobadas, 2026-10-04):** antes de producción, el laboratorio agrega o
  cambia conceptos del catálogo al editar la orden (R-115; DEC-CAP-36) y retira un trabajo con motivo, como en la
  corrección (039), con lo que la aceptación se actualiza (R-192; DEC-CAP-37). Quitar no es solo cancelar ese trabajo: un
  trabajo suelto se cancela solo si la orden conserva otro vigente; si no, se cancela la orden. Desde la primera
  incorporación no se agregan trabajos: lo que falte se pide en otra orden (R-175).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-17, DEC-CAP-36, DEC-CAP-37; §4.12; H-93, H-170, H-176. Reúne P-FLU-17.

**DEC-CAP-50 [M] · Recargo de urgencia: lo que DP2 dejó abierto**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Preguntas:** (a) ¿un precio manual por línea entra en la base del recargo?; (b) ¿se excluye alguna línea?; (c) ¿es una
  línea del desglose o un cargo aparte?; (d) si la base cambia antes de producción, ¿se recalcula? (La pregunta de si el %
  es por trabajo o por orden ya la decidió DP14: la urgencia es por trabajo. No se pregunta.)
- **Hoy:** no hay recargo (`migrations/022_flujo.sql:121`).
- **Recomendación original:** (b) ninguna dentro del trabajo urgente;
  (c) una línea propia al final del desglose del trabajo, que guarda %, base y monto (H-8, H-163). La respuesta de David
  coincide con (b) y (c), que quedan [O] (lectura aplicada); R-109 ya no rotula (c) como [I].
- **Respuesta de David (2026-10-05):** «No te entendí, así que dejo la regla una vez más: el costo por urgencia es después del cálculo de TODA la orden (esto incluye si por su segmento el cliente tiene un precio con descuento especial), así que si el monto bruto es 1500, a eso se le agrega costo por urgencia.»
- **Lectura aplicada:** [O] (b) No se excluye ninguna línea: la base del recargo es el importe ya calculado completo, después de todo (precio del segmento o precio especial, descuento del dentista si está activo, descuentos y ajustes por línea). [O] (c) El recargo se suma al final, como renglón propio con %, base y monto (R-109 deja de ser [I] en eso). [I] Como la urgencia es por trabajo (DP14), la base es el importe completo de cada trabajo urgente; en una orden de un solo trabajo, o si todos sus trabajos son urgentes, es toda la orden. Ejemplo de David: importe calculado 1,500; con 20 % se agregan 300 y el total es 1,800. No cambia ningún total de los 70 casos. (R-108, R-109; sonda S-42.)
- **(a), resuelta por DEC-CAP-86 (aprobada, 2026-10-04):** ya no aplica: no hay precio manual por línea; lo que falte se
  resuelve en el catálogo, como DP9 (R-106).
- **(d), resuelta por DEC-CAP-36 (aprobada, 2026-10-04):** antes de producción, cada guardado cotiza la orden con el
  recargo vigente en una versión nueva: se recalcula con el mismo % y se muestra antes de guardar (R-109, R-115; DP1).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-05; §5.8 y §5.9; H-8, H-11, H-160, H-163.

**DEC-CAP-51 [M] · Segmentos: qué segmento manda y cómo se combina con el precio especial; FIN-16**
- **Sustituida por C1 (David, 2026-11-09):** sin segmentos; precio conservado > lista propia del cliente > lista predeterminada.
- **Estado (2026-10-04):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) en un pedido de un dentista de clínica, si la clínica y el dentista tienen segmentos distintos, ¿cuál
  manda? ¿Un dentista de clínica puede tener un segmento propio que prevalezca sobre el de la clínica?; (b) ¿el precio
  especial del cliente excluye el segmento o se acumulan?; (c) ¿cómo queda FIN-16 (lista del cliente → segmento →
  predeterminada; redondeo del total; anticipos)?
- **Hoy:** el segmento es del cliente (`migrations/021_clientes.sql:63`); el % del segmento también se aplica sobre la lista especial
  (`src/dominio/ordenes.js:42-43`; inovatech-modelo-H2); el total se redondea según `comercial.precios`
  (`src/dominio/ordenes.js:57`). §5 fija que cotice el segmento del cliente que paga (R-101; decidido en esta ficha).
- **Impacto:** financiero.
- **Recomendación (aprobada por David el 2026-10-04):** (a) el segmento del cliente que paga (R-101); el dentista de
  clínica aporta solo su descuento, que se suma si el laboratorio lo activa (DP3); no hay segmento propio del dentista de
  clínica que prevalezca sobre el de la clínica; (b) el precio especial excluye el
  segmento (R-98; Vevidental: VEVI-44, el precio especial gana sobre la tarifa [O]); (c) FIN-16 (a) queda sustituida
  por la regla del segmento con excepciones (C3); (b), por DP1: no se redondea el total; (c) sin cambio. El precio manual
  de FIN-16 (d) lo resuelve DEC-CAP-86 (aprobada): no hay precio manual por línea.
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-04, DEC-CAP-06; R-96; FIN-16. Reúne P-DAT-05 y DEC-CAP-PRE-2.

**DEC-CAP-52 [M] · Duplicados: lo que DP15 dejó abierto**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) ¿unidad de la ventana: horas corridas, días naturales o días hábiles en la zona del laboratorio?;
  (b) ¿se compara contra canceladas y archivadas?; (c) ¿cómo se compara el paciente (acentos, mayúsculas, apellidos en otro
  orden)?; (d) ¿cruza canales (portal contra laboratorio)?; (e) ¿qué pasa sin ventana configurada?; (f) ¿una repetición
  creada desde la original se bloquea?; (g) ¿la ventana se cuenta desde que la candidata dejó de ser privada o desde que se
  creó?; (h) ¿se excluyen los trabajos de la misma orden?
- **Hoy:** sin aviso de negocio. En LABDEN, entre las dos órdenes duplicadas pasan de 0.2 a 47.9 minutos (mediana 3.6) y el
  día cuenta igual en UTC que en la zona del laboratorio (PV-41).
- **Recomendación (aprobada por David el 2026-10-05):** (a) el laboratorio elige el valor y la unidad (horas, días calendario o
  días hábiles; ámbito `ordenes.duplicados`, R-05); las horas corridas con la hora del servidor evitan partir un
  duplicado por el cambio de día (H-180); (b) no contra canceladas; sí contra archivadas, porque archivar es solo una
  vista; (c) la llave normalizada de §5 (R-34; RL-335); el orden de los apellidos, sin resolver automáticamente;
  (d) sí; (e) 409 `CONFIGURACION_PENDIENTE` (regla del proyecto), con un valor «(ejemplo)» en la semilla; (f) no: la
  repetición ya liga su original (H-174); (g) desde que dejó de ser privada (envío, registro o publicación), como dice
  R-209; (h) sí.
- **Cambio:** Código + configuración.
- **Relación:** DEC-CAP-18; §4.13; H-178 a H-181. Reúne P-FLU-07, P-DAT-18 y P-VAL-10.

**DEC-CAP-53 [M] · Fecha propuesta de un pedido solo digital**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP16 cuenta la propuesta desde la llegada del trabajo físico y DP28 cuenta el escaneo como elemento enviado.
  Si un pedido solo trae escaneo, ¿desde cuándo se cuenta?
- **Hoy:** la fecha de recepción es un dato declarado de la cabecera (`migrations/001_capture.sql:92`).
- **Recomendación (aprobada por David el 2026-10-05):** desde que el laboratorio recibe el escaneo completo (archivo subido o
  enlace registrado), que se toma como la fecha de recepción del pedido, editable con motivo.
- **Cambio:** Código.
- **Relación:** DEC-CAP-14, DEC-CAP-27; R-123.

**DEC-CAP-54 [M] · El defecto de un trabajo entregado en Calidad**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** C19 dice que la repetición enlaza con los retrabajos, pero una UP entregada ya no admite no conformidades ni
  retrabajos. ¿Calidad registra el defecto de un trabajo entregado (no conformidad de cliente) y lo liga a la repetición?
- **Hoy:** `registrarNoConformidad` rechaza la UP entregada (`src/modulos/calidad.js:159`; `src/dominio/flujo.js:31`); CAL-01 (estación de
  origen) sigue abierta.
- **Recomendación (aprobada por David el 2026-10-05):** sí: una no conformidad posterior a la entrega, ligada al trabajo original
  y no a una UP activa, que la repetición referencia; su estación de origen, cuando exista CAL-01.
- **Cambio:** Código + migración (Calidad).
- **Relación:** R-206; DEC-CAP-16; CAL-01; DEC-3.

**DEC-CAP-55 [M] · DP30 y las sucursales: ¿un dentista pide por cualquier sucursal de su clínica?**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Ya decidido (no se reabre):** DP30 preguntaba si un dentista puede pedir por varias clínicas o sucursales, o trabajar
  con varios laboratorios, y David respondió «No» (radiografía §9.3). Para las clínicas la SPEC lo aplica tal cual: un
  dentista pide por una sola clínica o por su cuenta independiente (R-18, R-30). `ERP-DECISIONES-PENDIENTES.md` §0.1 registró
  solo la parte del laboratorio; al insertar las fichas se completa.
- **Pregunta abierta:** dentro de su única clínica, ¿el dentista pide por cualquier sucursal en cada pedido, o queda ligado
  a una sucursal?
- **Hoy:** dentistas y clientes se unen N:M (`migrations/002_order_customers.sql:8-13`); no hay sucursales.
- **Impacto:** modelo (sucursal libre por pedido o ligada al dentista); portal.
- **Recomendación original:** cualquier sucursal activa de su clínica en cada pedido.
- **Respuesta de David (2026-10-05):** «Cada dentista queda fijo en cada clínica.»
- **Lectura aplicada:** [O] El dentista de clínica no elige sucursal en cada pedido. [I] «Clínica» se lee como la
  sucursal: cuando la clínica tiene sucursales, cada dentista queda ligado a una sucursal en su vínculo con la clínica
  y el pedido toma esa sucursal; cambiarla es un cambio del vínculo que hace el laboratorio, con auditoría, y las
  órdenes ya enviadas conservan la sucursal copiada. Con DEC-CAP-80 (aprobada: cada clínica decide si la sucursal es
  obligatoria, sin valor de fábrica): si es obligatoria, cada vínculo dentista-clínica lleva sucursal. DP30 (un
  dentista, una sola clínica) no cambia.
  Se aplica en R-30 y R-33.
- **Cambio:** Código + migración (el vínculo único ya lo pide R-30).
- **Relación:** DEC-CAP-29; R-33; DEN-02.

##### 4.12.2.3 Configurables [C]

Tipo de cambio: Configuración (y código mínimo para que exista el ámbito).

| ID | Pregunta | Hoy | Impacto | Recomendación o decisión | Reglas |
|---|---|---|---|---|---|
| DEC-CAP-56 [C] | Calendario laboral: ¿uno por laboratorio o por sede? ¿Quién captura los feriados? Al cambiar el calendario o los días de un concepto, ¿se recalculan las propuestas abiertas? | No hay calendario; `dias_habiles_semana` sin uso (`src/ajustes/base.js:49`); INT-17 abierta | Fechas compromiso; indicadores | **Aprobada por David (2026-10-05).** Un ámbito por laboratorio con días que abre y feriados, que sirva también a INT-17; las fechas compromiso ya fijadas no cambian solas: solo se recalculan las propuestas que nadie confirmó | R-125; DEC-CAP-08, DEC-CAP-14 |
| DEC-CAP-57 [C] | Equivalencias con exocad: ¿quién carga los códigos de material de la instalación del laboratorio? ¿Qué `ImplantType` corresponde a cada forma de retención? ¿Hace falta el bloque `WorkParams`, y dónde se guarda? | No existe; la investigación copia el par `Material`/`MaterialName` del archivo y dice que el `ImplantType` por omisión es «decisión de producto» (`DENTALPROJECT-FORMAT.md` §2.2 y §2.4) | Exportación | **Aprobada por David (2026-10-05).** El laboratorio declara las equivalencias en el catálogo, sin valores por defecto; la retención se captura en la línea del implante y define el `ImplantType`; el bloque `WorkParams` se sube como archivo de configuración solo si la prueba de apertura lo exige | R-151 y R-153 |

##### 4.12.2.4 Otras [O]

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación o decisión | Cambio | Reglas |
|---|---|---|---|---|---|---|
| DEC-CAP-58 [O] | ¿exocad abre un `.dentalProject` generado por Inovatech? | Sin probar; hay dos variantes listas para la prueba: mínima (`<Parameters />` vacío) y con parámetros copiados de un archivo donante (`DENTALPROJECT-FORMAT.md` §5) | La exportación no se libera sin esto | **Aprobada por David (2026-10-05).** Una ida y vuelta con el laboratorio piloto: abrir las dos variantes en su DentalDB; si abre la mínima, el generador es simple. Comprobar también qué hace DentalDB al importar dos veces la misma orden | Prueba | R-157 |
| DEC-CAP-59 [O] | ¿Se confirma la regla de `MesialConnector` en un puente posterior? | Medida en un solo puente de línea media (12-11-21): marca verdadero si el diente contiguo hacia la línea media está en el puente; para 16-15-14 predice verdadero, verdadero y falso (`DENTALPROJECT-FORMAT.md` §2.1, «NO CONFIRMADO») | Puentes exportados mal | **Aprobada por David (2026-10-05).** Pedir al laboratorio piloto un `.dentalProject` de un puente posterior real, limpiando paciente y consultorio, y no construir los conectores sobre la regla hasta verlo | Prueba | R-153 y R-157 |
| DEC-CAP-60 [O] | ¿Qué tipos de trabajo exporta la primera versión? | Verificados en archivos reales: corona, póntico e implante; plausibles sin muestra: carilla, incrustación, onlay y Maryland; guardas con mapeo tentativo (`BiteSplint`); sin dato: chip cerámico y removibles (`DENTALPROJECT-FORMAT.md` §4; `README.md` §2) | Alcance de la función | **Aprobada por David (2026-10-05).** Primero fija e implantes con mapeo verificado; lo demás, cuando haya una muestra por tipo. La pantalla dice por qué un trabajo no se exporta | Código | R-153 |
| DEC-CAP-61 [O] | 60 MB: ¿MB o MiB? ¿Qué extensiones son «de escaneo»? ¿El laboratorio puede fijar un límite menor? | Todo el sistema mide en MiB (`src/ajustes/base.js:91`; `production-board-v2/apps/web/src/components/configuracion/estructura.js:873`); STL, PLY y DICOM comparten hoy el límite de 30 MiB (`src/semillas/010_base_erp.js:164`) | Rechazo de escaneos de entre 57.2 y 60 MiB si se lee como MB | **Aprobada por David (2026-10-05).** 60 MiB (62,914,560 bytes), que cubre cualquier archivo que un sistema operativo muestre como «60 MB»; aplica a STL, PLY y DICOM; el laboratorio puede fijar menos en `archivos.politica` | Código + migración | R-145 |
| DEC-CAP-62 [O] | DP1: ¿qué precisión tiene el % de urgencia? | El servidor ya tiene un formato de porcentaje con hasta 4 decimales (`src/comun.js:104`); en LABDEN el % se recorta distinto en cada pieza (H-161) | Recargo | **Decisión de David (2026-10-05):** «Aceptar hasta 2 decimales.». Lectura aplicada: [O] El % de urgencia admite de 0 a 100 con hasta 2 decimales, igual en el servidor y en la pantalla; uno con más decimales o fuera de rango se rechaza con mensaje y nunca se recorta. Recomendación original: Usar ese formato en el servidor y en la pantalla, sin recortes | Código | DEC-CAP-04, DEC-CAP-05 |
| DEC-CAP-63 [O] | ¿Cómo se marca un sitio de implante planeado para una guía quirúrgica (Servicios)? | La investigación de DP24 no lo revisó; propone un papel «sitio planeado» admitido en Ausente (`mercado/dp24-estados-diente-decision.md` §7) | Servicios digitales | **Aprobada por David (2026-10-05).** Agregar el papel «sitio planeado», solo en Ausente, para conceptos de Servicios que lo declaren | Código | R-63 y R-250; DEC-CAP-24, DEC-CAP-28 |
| DEC-CAP-64 [O] | ¿Con qué criterio avisa el catálogo de un nombre de concepto «parecido»? | H-122 deja el criterio como decisión pendiente; en LABDEN hay 12 pares casi iguales en 5 laboratorios (PV-01) | Catálogo limpio | **Aprobada por David (2026-10-05).** Avisar del nombre igual normalizado (RL-335) y de una distancia de edición pequeña dentro del mismo tipo, sin impedir guardar; el umbral, configurable | Código | R-62 |

##### 4.12.2.5 Material [M]: preguntas que traían los demás borradores

Vienen de los pendientes de las secciones de actores, flujos, modelo, precio, captura clínica y validaciones. Cada ficha
dice de qué pendientes viene (correspondencia completa en §15.6).

**DEC-CAP-65 [M] · Lectura del detalle clínico y de las instrucciones en el portal**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Estado (2026-10-04):** deja de ser bloqueante. Para el laboratorio, David decidió que ve exactamente lo mismo que el dentista (R-24, DEC-2). Sigue abierta solo la parte del portal, con su recomendación.
- **Pregunta:** ¿El personal y el administrador de la clínica leen el detalle clínico (odontograma, colores, implantes) de
  los pedidos de su clínica? ¿Quién del portal lee las instrucciones?
- **Hoy:** O-2 (D2, D5) da el detalle solo al dentista solicitante, en su contexto (`src/order-access.js:84-90`), y las
  instrucciones no se proyectan a nadie (`lab-inovatech/docs/SPEC-02-ALTA-ORDENES-LEGACY.md:273`). DP21 dice «No se oculta
  nada más», pero respondía sobre dinero.
- **Impacto:** privacidad del paciente; el personal no puede pedir, convertir presupuestos ni corregir sin ver lo que pide.
- **Recomendación (aprobada por David el 2026-10-05):** detalle: sí, para las órdenes de su clínica; el dentista de clínica, solo
  las suyas. Instrucciones: visibles para la clínica y el laboratorio, con autor y versiones (propuesta de H-120), una vez
  resuelto CLI-02; como mínimo, quien las escribe las lee. Mientras tanto se aplica O-2 tal como está.
- **Ya no es bloqueante:** el laboratorio ve todo (R-24). La lectura del portal quedó decidida el 2026-10-05 (R-21 y
  R-36); CLI-02 ya estaba resuelta para el laboratorio (R-24), así que no queda «mientras tanto». La SPEC lee DP21 sobre
  dinero y no como respuesta a esta pregunta (R-21).
- **Cambio:** Código.
- **Relación:** R-21 y R-24; DEC-2 (CLI-02); O-2. Viene de PEND-ACT-2 y de la parte del portal de P-VAL-13.

**DEC-CAP-66 [M] · Contexto de recepción: uno por cliente o uno para todos los clientes activos**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Recepción tiene un contexto de captura por cliente, como hoy, o uno para todos los clientes activos,
  eligiendo el cliente en cada alta?
- **Hoy:** la semilla crea un contexto por cliente (`src/semillas/020_clientes.js:120-126`) y ninguna función lo
  crea al dar de alta un cliente. Con la semilla de ensayo nadie podría publicar un presupuesto ni «Registrar y aceptar»:
  Recepción captura sin economía ni `ordenes.revisar`, y Administración y Coordinación no tienen contexto de captura.
- **Impacto:** operativo: un cliente nuevo no se puede capturar.
- **Recomendación (aprobada por David el 2026-10-05):** uno para todos los clientes activos, con el cliente elegido de forma
  explícita y validado en cada alta (cumple ACC-01).
- **Cambio:** Código + migración.
- **Relación:** R-27; §3.6 (A8). Viene de PEND-ACT-3. Lo que dice «Hoy» de la semilla describe Inovatech hoy: con
  esta ficha, DEC-CAP-100 («Registrar y aceptar» solo en el laboratorio, por roles con `ordenes.revisar`, R-160) y
  DEC-CAP-101 (permisos asignados a los roles de ejemplo, como muestra), ya está decidido cómo se corrige (§3.4, nota ¹).

**DEC-CAP-67 [M] · Cambios del pedido desde el portal, antes y después de aceptar**
- **Estado (2026-10-04):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿La clínica edita el pedido que envió mientras el laboratorio no lo acepta? ¿Cómo pide un cambio después
  de la aceptación, qué puede pedir y cómo se aplica?
- **Hoy:** Inovatech solo corrige pedidos devueltos y cambia fechas con motivo; ORD-02 (P7) sigue abierto.
- **Impacto:** modelo (solicitudes de cambio); producción (cambios con el trabajo en curso).
- **Recomendación (aprobada por David el 2026-10-04):** antes de la aceptación, la clínica edita el pedido que ella envió y la
  cotización guardada deja de mostrarse hasta que el laboratorio guarde otra (R-173); después, una solicitud de cambio
  con texto, archivos o una versión propuesta, que el laboratorio aplica con una versión nueva o rechaza con motivo
  (R-174, `order_change_requests`, R-174; H-70); producción la aplica desde el siguiente paso no iniciado (propuesta
  de P7). La clínica también guarda borradores (R-163).
- **Cambio:** Código + migración.
- **Relación:** R-173 y R-174; ORD-02, que sigue abierta en el registro del ERP: esta ficha solo adopta para captura la
  propuesta de P7. Viene de PEND-ACT-5, P-DAT-12 y P-VAL-12.

**DEC-CAP-71 [M] · Qué son «reabrir» y «corregir un estado»**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP19 dice que solo un administrador descancela, reabre o corrige un estado. ¿Qué son «reabrir» y «corregir
  un estado» en un estado que se deriva de registros?
- **Hoy:** no existen; `order_reviews` solo admite dos resultados (`migrations/022_flujo.sql:205`).
- **Impacto:** qué errores se pueden deshacer y cuáles no.
- **Recomendación (aprobada por David el 2026-10-05):** descancelar, reabrir la revisión (anular la aceptación antes de
  producción) y anular una devolución (R-198). La restricción «reabrir solo antes de producción» acorta DP19, que permite
  reabrir mientras la orden no esté terminada: se propone porque el precio congelado y las UP no se revierten (DP22). En
  producción sí caben descancelar (DEC-CAP-37 permite cancelar ahí), cambiar fechas con motivo y responder
  solicitudes de cambio. Consecuencia que se debe confirmar: una entrega registrada por error no se
  corrige por esta vía (la orden ya está terminada y los registros de entrega son inmutables, `migrations/022_flujo.sql:298`)
  (confirmada con la aprobación del 2026-10-05).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-21; R-197 y R-198. Viene de P-FLU-04.

**DEC-CAP-72 [M] · Cédula del dentista: obligatoriedad y longitud**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿La cédula profesional del dentista es obligatoria para enviar un pedido o para aceptarlo? ¿Qué longitud
  admite?
- **Hoy:** la ficha del dentista no tiene cédula (`migrations/021_clientes.sql:120-139`). C13 pide registrarla; DP25 no fija su
  límite. Mientras tanto, falta de cédula solo avisa (V-047).
- **Impacto:** registro de quién pidió (C13).
- **Recomendación original:** obligatoria en los pedidos del portal; el límite lo confirma David; sin
  reglas de formato: no se inventan identificadores.
- **Respuesta de David (2026-10-05):** «Ni siquiera debe existir un campo para pedir la cédula profesional. El
  laboratorio ya tiene años trabajando con sus dentistas y esto, lejos de ayudar, uno que otro hasta lo puede tomar a
  broma u ofensa.»
- **Lectura aplicada:** [O] No existe ningún campo de cédula profesional: ni en la ficha del dentista, ni en la orden,
  ni en el portal, ni en eventos, avisos, pantallas o impresiones. [O] La parte de la cédula de C13 queda retirada por
  David (C13 sigue: quién pidió = usuario y dentista). Se retiran las columnas propuestas (requesting_dentist_license,
  dentist_profiles.professional_license), V-047 y la cédula del mensaje de V-048; §13 dice que la cédula de Vevidental
  (VEVI-18, VEVI-20) no se copia, por decisión de David.
  Se aplica en R-30 y R-33 y en §5, §8, §10 y §13.
- **Cambio:** Código + migración.
- **Relación:** R-30 y R-33. Viene de P-DAT-03, P-VAL-03 y de la parte de la cédula de P-FLU-08.

**DEC-CAP-74 [M] · Restaurar un archivo retirado y deshacer el retiro de un trabajo**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Se puede restaurar un archivo retirado y deshacer el retiro de un trabajo?
- **Hoy:** Inovatech los hace irreversibles (`migrations/019_base_modulos.sql:187` — «Retirar un archivo es irreversible»;
  `migrations/039_altas_retiros_trabajos.sql:7`). C16 pide que nada sea irreversible.
- **Impacto:** cambia una restricción de la base del núcleo de Archivos.
- **Recomendación (aprobada por David el 2026-10-05):** sí, con un registro de restauración de solo alta, con motivo y quién
  (`attachment_withdrawals`, R-144).
- **Aplicación:** el «sí» aprobado responde las dos preguntas. Un archivo retirado se restaura con
  `attachment_withdrawals` (R-148). El retiro de un trabajo (hoy, `order_state_changes` con `retiro_trabajo`) también se
  deshace con otro registro de solo alta, con motivo y quién (R-192); quién lo hace, cuándo y con qué registro es [I].
- **Cambio:** Código + migración.
- **Relación:** R-148; R-192 y R-198 (retiro de un trabajo). Viene de P-FLU-12.

**DEC-CAP-76 [M] · ¿Quien acepta debe ver importes?**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Quien acepta un pedido debe poder ver los importes que acepta?
- **Hoy:** Inovatech deja aprobar a quien no ve el importe que congela (`src/modulos/tablero-ordenes.js:158-162`; inovatech-modelo-H30).
- **Impacto:** responsabilidad sobre el precio aceptado.
- **Recomendación (aprobada por David el 2026-10-05):** quien guarda o cambia una cotización visible para la clínica, sí
  (R-113). Aceptar sin ver importes solo si la cotización guardada está completa.
- **Cambio:** Código.
- **Relación:** R-113 y R-170. Viene de P-FLU-15.

**DEC-CAP-78 [M] · ¿Aceptar exige la recepción registrada?**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Se acepta un pedido cuyo trabajo físico no ha llegado? Es decir, ¿aceptar exige la fecha de recepción
  registrada (V-052) o se puede aceptar antes, con una fecha compromiso escrita a mano y su motivo?
- **Hoy:** la recepción es un dato declarado de la cabecera (`migrations/001_capture.sql:92`). DP16 cuenta la propuesta desde la
  llegada del trabajo físico; sin recepción no hay propuesta (R-126).
- **Impacto:** un pedido del portal a veces se acepta antes de que llegue el trabajo.
- **Recomendación original:** ninguna fuente recomendaba una opción: (1) exigir la recepción para aceptar
  (propuesta de §8, V-052); (2) aceptar antes, con una fecha compromiso escrita a mano y su motivo (propuesta de R-127).
  Si se adoptaba (1), un pedido solo digital necesitaba la regla de DEC-CAP-53.
- **Respuesta de David (2026-10-05):** «Sí se puede aceptar un pedido antes de que llegue el trabajo.»
- **Lectura aplicada:** [O] Aceptar no exige la recepción registrada. [I] Como sin llegada no hay propuesta (DP16 cuenta
  desde la llegada física), al aceptar antes de la llegada el laboratorio escribe la fecha compromiso a mano, con motivo
  (opción 2 de la ficha, R-127); al registrar la llegada, el sistema calcula la propuesta y la muestra junto a la fecha
  vigente, y el laboratorio la deja o la cambia con motivo. V-052 deja de bloquear. Un pedido solo digital sigue
  DEC-CAP-53 (aprobada).
- **Cambio:** Código.
- **Relación:** R-123, R-126, R-127 y R-171; DEC-CAP-53. Viene de P-FLU-18 y PEND-CLI-25.

**DEC-CAP-85 [M] · Enlaces de escaneo: varios vigentes, tope y dominios permitidos**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Una orden admite varios enlaces de escaneo vigentes a la vez? ¿Con tope? ¿Hay una lista de dominios
  permitidos?
- **Hoy:** Inovatech no tiene enlace de escaneo; LABDEN tiene uno solo por orden, que ninguna pantalla deja corregir, y no
  tiene lista de dominios (H-98, H-108). Un escaneo nuevo o vencido termina hoy en el chat.
- **Impacto:** seguridad (enlaces externos); modelo.
- **Recomendación original:** varios enlaces con autor, fecha e historial, como propone H-98 y admite el
  modelo (R-149), sin tope en el código; si hace falta un tope o una lista de dominios, configurables sin valor por
  defecto.
- **Respuesta de David (2026-10-05):** «Permitir varios enlaces, pero cuando se cargue un segundo, que exista una opción
  para habilitarlo; de lo contrario vamos a estar llenos de enlaces.»
- **Lectura aplicada:** [O] Una orden puede tener varios enlaces de escaneo, pero un segundo enlace solo queda si se
  habilita. [I] La orden tiene un enlace vigente; al cargar otro, por omisión reemplaza al anterior, que queda en el
  historial con autor y fecha; para que quede como enlace adicional vigente, quien lo carga activa la opción «Agregar
  como enlace adicional». Sin tope en el código; cada enlace con autor, fecha e historial (R-149). Regla R-246; V-346 y
  V-347; CA-246.
- **Cambio:** Código + configuración.
- **Relación:** R-149. Viene de P-DAT-11, PEND-CLI-08, PEND-CLI-23 y P-VAL-19.

**DEC-CAP-86 [M] · Precio manual por línea**
- **Estado (2026-10-04):** **aprobada por David**: no hay precio manual por línea; lo que falte se resuelve en el catálogo.
- **Pregunta:** ¿Se permite un precio manual por línea, con motivo, para aceptar una orden sin esperar al catálogo? El
  importe manual de toda la orden de hoy desaparece (R-106).
- **Hoy:** Inovatech permite un importe manual de toda la orden con motivo (`src/modulos/tablero-ordenes.js:217`; FIN-16 d, sin
  confirmar), que H-13 e inovatech-modelo-H8 corrigen. DP9 decidió, para el removible, que la orden no se aprueba hasta
  activar la celda.
- **Impacto:** financiero; origen visible del precio (C1, C3).
- **Recomendación (aprobada por David el 2026-10-04):** no hay precio manual por línea: lo que falte se resuelve en el
  catálogo, como DP9 (la orden no se acepta hasta que el concepto tenga precio). Sigue sin haber importe manual de toda la
  orden (R-106).
- **Cambio:** Código + migración.
- **Relación:** R-102 y R-106; FIN-16 (d); DEC-CAP-51. Viene de P-DAT-19, DEC-CAP-PRE-4 y P-VAL-30.

**DEC-CAP-90 [M] · Quién retira archivos desde el portal y hasta cuándo**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Qué archivos puede retirar la clínica desde el portal, y hasta cuándo?
- **Hoy:** el portal no sube ni retira archivos (`src/modulos/tablero-ordenes.js:68-70`).
- **Impacto:** la clínica sube archivos por primera vez; integridad de lo que recibió el laboratorio.
- **Recomendación (aprobada por David el 2026-10-05):** la clínica retira los suyos mientras puede editar su pedido; después, lo
  pide al laboratorio (R-148).
- **Cambio:** Código.
- **Relación:** R-147 y R-148. Viene de PEND-CLI-07.

**DEC-CAP-93 [M] · Marcar o quitar la urgencia después del alta**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿El laboratorio puede marcar o quitar la urgencia de un trabajo después del alta, por ejemplo por
  teléfono? ¿Qué pasa con el % ya fijado si se quita?
- **Hoy:** el dentista no marca urgencia en Inovatech; en LABDEN el laboratorio la marca al crear a nombre del dentista
  (RL-158) y un % enviado a una orden no urgente se ignora sin error (RL-159).
- **Impacto:** un recargo sin pedido del dentista.
- **Recomendación (aprobada por David el 2026-10-05):** resuelta en parte por DEC-CAP-36 (aprobada, 2026-10-04): antes de
  producción el laboratorio, con economía y motivo, marca o quita la urgencia de un trabajo al editar la orden y fija su
  %; la orden se cotiza en una versión nueva y la clínica recibe aviso (R-115, R-116); desde producción, 409
  `PRECIO_CONGELADO`. Lo que pasa con el % ya fijado si se quita la marca no tenía recomendación en la SPEC; David
  aprobó la de la página de decisiones (Decisión de David, 2026-10-05, DEC-CAP-93) [O]: «borrar el porcentaje al quitar
  la marca: el recargo desaparece de la nueva cotización y, si después vuelve a ser urgente, el laboratorio fija el
  porcentaje otra vez; el porcentaje anterior queda en la versión anterior de la cotización». Coincide con V-088. El
  aviso (V-320) y el valor anterior también en la auditoría son [I] (R-130).
- **Cambio:** Código.
- **Relación:** R-115, R-129 y R-130; DEC-CAP-36. Viene de PEND-CLI-15 y P-VAL-16.

**DEC-CAP-94 [M] · Elementos enviados: de la orden o de cada trabajo, y su corrección después de recibir**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Los elementos enviados son de la orden o de cada trabajo? ¿Se editan después de recibir el trabajo, y quién?
  ¿Un archivo de escaneo adjunto cuenta como elemento, además del enlace?
- **Hoy:** no existen (inovatech-modelo-H14). DP14 no lo dijo; DP28 dice que el escaneo cuenta.
- **Impacto:** trazabilidad de lo recibido.
- **Recomendación original:** de la orden, con la unión de las listas de los tipos de sus trabajos
  (R-132); un archivo de escaneo adjunto cuenta, como el enlace (lectura de DP28; R-133). Quién los edita después de
  recibir: sin recomendación.
- **Respuesta de David (2026-10-05):** «Los elementos son de la orden, y se eligen de la unión de las listas de los tipos de trabajo que trae. Un archivo de escaneo adjunto cuenta como elemento, igual que el enlace. Quién los corrige después: solamente el laboratorio, a petición del dentista independiente, del dentista de clínica o del personal intermediario designado por la clínica entre sus dentistas y el laboratorio.»
- **Lectura aplicada:** [O] Los elementos son de la orden, de la unión de las listas de los tipos de sus trabajos; un archivo de escaneo adjunto cuenta como elemento, igual que el enlace. [O] Después de recibir el trabajo, solo el laboratorio los corrige, a petición del dentista independiente, del dentista de la clínica o del personal que la clínica designó como intermediario. Antes de la aceptación, la clínica edita su propio pedido (DEC-CAP-67).
- **Cambio:** Código.
- **Relación:** R-132, R-133 y R-135; V-338 a V-340; DEC-CAP-67. Viene de PEND-CLI-19, P-VAL-07 y P-VAL-09.

**DEC-CAP-95 [M] · Fecha deseada por trabajo**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Hace falta una fecha deseada distinta por trabajo?
- **Hoy:** la fecha deseada es de la cabecera (`migrations/001_capture.sql:92`). DP14 fija por trabajo la urgencia y la fecha
  compromiso; la deseada queda por orden.
- **Impacto:** cambia la cabecera y el portal.
- **Recomendación original:** ninguna fuente daba recomendación; mientras tanto, una fecha deseada por orden
  (R-122).
- **Respuesta de David (2026-10-05):** «En órdenes que tienen varios trabajos se debe activar un modal que indique la fecha
  deseada, para diferenciar fechas de entrega por trabajo. Si la orden solo consta de un trabajo, este modal no debe
  activarse.»
- **Lectura aplicada:** [O] En una orden con varios trabajos, la captura abre una ventana para indicar la fecha deseada de
  cada trabajo; en una orden de un solo trabajo no aparece y vale la fecha deseada de la orden. [I] La fecha deseada pasa a
  ser por trabajo en órdenes con varios trabajos; la ventana parte de la fecha deseada de la orden y quien pide cambia la de
  cada trabajo; quién la pone y cuándo la cambia siguen R-122. Se aplica en R-237.
- **Cambio:** Código + migración.
- **Relación:** R-121 y R-122. Viene de PEND-CLI-21.

**DEC-CAP-101 [M] · Permisos internos de la captura**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Quién del laboratorio fija el % de urgencia y los descuentos, quién vuelve a cotizar, quién inicia
  repeticiones, quién exporta a exocad y qué administrador aplica DP19?
- **Hoy:** el importe manual exige permiso de economía (`src/modulos/tablero-ordenes.js:193`); quien cambia importes debe poder verlos
  (`src/modulos/configuracion.js:661`); no hay permiso para DP19. Con la semilla de ensayo nadie publicaría un presupuesto ni
  «Registrar y aceptar» (§3.4, nota 1).
- **Impacto:** seguridad; quién mueve el dinero.
- **Recomendación original:** la de la SPEC: % de urgencia, descuentos, ajustes y recotizar con
  `ordenes.revisar` y economía (R-120); repeticiones con la autoridad de captura del cliente de la orden original
  (R-202); exportar con lectura clínica (DEC-2; DEC-CAP-45); DP19 con la adición `ordenes.administrar`, solo para
  Administración (R-197). Asignar los permisos a los roles de la semilla como ejemplo (TRV-01).
- **Respuesta de David (2026-10-05):** «Recargo, descuentos, ajustes y recotizar: quien revisa pedidos y además ve importes. Repeticiones: quien puede capturar pedidos de ese cliente. Exportar a exocad: solamente personal del laboratorio, quien tiene permiso de leer el detalle clínico. Corregir estados: un permiso nuevo del administrador del laboratorio o de quien designe en roles para administración de órdenes. Y asignar estos permisos a los roles de ejemplo, como muestra.»
- **Lectura aplicada:** [O] % de urgencia, descuentos, ajustes y recotizar: ordenes.revisar más ver importes (economía). [O] Repeticiones: autoridad de captura del cliente de la orden original. [O] Exportar a exocad: solo personal del laboratorio con lectura del detalle clínico; nunca un usuario del portal. [O] Corregir estados (DP19): permiso nuevo ordenes.administrar, que tiene el administrador del laboratorio o quien él designe en roles para administrar órdenes (ya no «solo Administración»). [O] Se asignan a los roles de ejemplo de la semilla, como muestra.
- **Cambio:** Código + migración (permisos).
- **Relación:** §3.4 a §3.6. Viene de P-VAL-15.

**DEC-CAP-106 [M] · Total inmediata: dientes por extraer**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación. La ficha de la SPEC no traía
  recomendación; David aprobó la de la página de decisiones, que decía: «Mientras decides, sigue la regla de la total: va
  sin dientes, y el sistema avisa si alguien los marca». Lo que decía queda [O] (Decisión de David, 2026-10-05,
  DEC-CAP-106): la total inmediata sigue la regla de la total, sin dientes por extraer ni su cobro, y V-157 avisa si los
  trae (R-77).
- **Pregunta:** ¿La total inmediata marca los dientes que se extraerán y los cobra? DP23 aceptó la parcial inmediata y el
  cobro por diente por extraer; la total no se preguntó.
- **Hoy:** Vértice tiene «Total provisional inmediata»; Inovatech solo tiene la total superior de ensayo.
- **Impacto:** precio y captura del removible.
- **Mientras tanto (aprobado por David el 2026-10-05):** sigue la regla de la total: sin dientes; V-157 avisa si los trae. La SPEC no traía recomendación: la dio la página de decisiones (ver «Estado»).
- **Cambio:** Código.
- **Relación:** R-74 y R-77. Viene de P-VAL-31.

**DEC-CAP-110 [M] · Descuento de línea cuando cambia su concepto, su material o su celda**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** un descuento o un ajuste pasa a la cotización siguiente mientras la línea de precio exista (R-104). Si
  cambia el concepto, el material o la celda del removible de esa línea, ¿el descuento sigue o se pierde?
- **Hoy:** no hay descuento por línea en Inovatech; en LABDEN el descuento se busca por código (H-21).
- **Impacto:** precio; un descuento dado con un motivo sobre un precio puede quedar aplicado a otro.
- **Recomendación (aprobada por David el 2026-10-05):** se pierde, y la pantalla lo dice antes de guardar («El descuento de
  {línea} se quitará porque cambió {qué}»); el laboratorio lo vuelve a aplicar con su motivo. Si sigue, un descuento
  heredado que deje la línea en negativo se rechaza (R-105).
- **Cambio:** Código.
- **Relación:** R-104, R-105 y R-235; V-319; DP6; sonda S-44. Viene de la revisión del cálculo (§7.11, sonda S-41).

**DEC-CAP-111 [M] · «Ambas arcadas»: dos trabajos (lectura de «línea» en DP12)**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP12 dice «"Ambas arcadas" es solo un atajo que crea dos líneas, una por arcada», y David aceptó que
  «Ambas» «se guarda como dos guardas». Esta SPEC lo aplica como **dos trabajos**, uno por arcada, cada uno con su línea
  principal (R-29, R-65, R-71, R-80, R-81). ¿Lo confirma David?
- **Por qué:** DP14 hace de cada trabajo la unidad de urgencia, % de recargo, fecha compromiso, plan de pruebas y UP. Cada
  guarda y cada prótesis avanzan aparte en el taller. Con dos líneas en un trabajo, las dos arcadas tendrían que llevar la
  misma urgencia y la misma fecha.
- **Impacto:** número de UP, de fechas y de recargos; el importe no cambia (dos aparatos al mismo precio por arcada;
  CASO-046 en «ambas», 3,600; CASO-063, 5,800).
- **Recomendación (aprobada por David el 2026-10-05):** confirmar dos trabajos.
- **Cambio:** Código + migración.
- **Relación:** R-29, R-65, R-71, R-80, R-81; §7.5, §7.6 y §7.10; DP12, DP14, DP23.

**DEC-CAP-112 [M] · «Duplicar orden»: qué se copia**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** «Duplicar orden» precarga paciente, dentista y trabajos y no copia archivos, cotización, fechas ni vínculo
  (R-212b). ¿Copia también el estado de la boca, las instrucciones, los elementos enviados y el plan de pruebas?
- **Hoy:** Inovatech precarga paciente y trabajos (`ERP-MATRIZ-COBERTURA.md`, fila «Duplicar orden»).
- **Impacto:** captura más rápida frente a datos que son de cada envío.
- **Recomendación (aprobada por David el 2026-10-05):** estado de la boca e instrucciones sí, editables; elementos enviados y
  pruebas no, porque son de cada envío.
- **Cambio:** Código.
- **Relación:** R-212b; V-224.

##### 4.12.2.6 Configurables [C]: preguntas que traían los demás borradores

| ID | Pregunta | Hoy | Impacto | Recomendación o decisión | Reglas | Viene de |
|---|---|---|---|---|---|---|
| DEC-CAP-75 [C] | Presupuesto: ¿caduca? ¿La clínica lo rechaza de forma explícita o basta con archivarlo? ¿Lo puede copiar? | No hay presupuesto (inovatech-modelo-H22); Vevidental deja a la clínica editar, eliminar o copiar el presupuesto (VEVI-12) | Presupuestos viejos en el portal | **Aprobada por David (2026-10-05).** Vigencia configurable por laboratorio, sin valor por defecto; la clínica solo archiva | R-165 y R-166 | P-FLU-13, P-VAL-21 |
| DEC-CAP-80 [C] | Si la clínica tiene sucursales, ¿la orden debe indicar una? | Una sola dirección por cliente (`migrations/021_clientes.sql:58`) | Entrega en la sucursal correcta | **Aprobada por David (2026-10-05).** Configurable por cliente, sin valor por defecto; mientras tanto se valida si se elige (V-044). Ya no hay «mientras tanto»: la sucursal no se elige en el pedido, sale del vínculo del dentista (DEC-CAP-55); V-044 valida esa sucursal y V-313, la que exige la clínica (R-33) | R-33 | P-DAT-02, P-VAL-02 |
| DEC-CAP-89 [C] | En una repetición con «cobro completo», ¿el precio de referencia es el vigente o el congelado de la original? | No hay repetición | Dinero de la repetición | **Aprobada por David (2026-10-05).** El vigente, como en cualquier orden nueva; la repetición congela sus propias líneas | R-203 | DEC-CAP-PRE-3 |
| DEC-CAP-91 [C] | Pruebas: ¿hay «Otro» libre, una plantilla inicial del catálogo y un máximo de pruebas por trabajo? | No hay lista ni límite (H-114, RL-188); en LABDEN el tope de 5 vive solo en la pantalla (H-125) | Catálogo de pruebas | **Decisión de David (2026-10-05):** «Que cada laboratorio lo configure, sin valores puestos de antemano. Y que los campos de pruebas que ofrece el laboratorio sean campos libres de texto.» Lectura aplicada: [O] «Otro», la lista inicial y el máximo de pruebas por trabajo los configura cada laboratorio, sin valores de fábrica. [O] Las pruebas que ofrece el laboratorio son textos libres que él escribe (no códigos ni lista del sistema), dentro del catálogo por tipo y subtipo de C15. [I] Sin máximo configurado no hay tope. **CAP-02 (laboratorio, 2026-11-09):** el máximo, si se configura, no baja de 2. Recomendación original: Configurable por laboratorio, sin valor por defecto (R-05) | R-136 | PEND-CLI-10 |

##### 4.12.2.7 Otras [O]: preguntas que traían los demás borradores

| ID | Pregunta | Hoy (evidencia) | Impacto | Recomendación o decisión | Cambio | Reglas | Viene de |
|---|---|---|---|---|---|---|---|
| DEC-CAP-68 [O] | ¿Un dentista independiente puede tener personal que pida por él? | DEN-02: una cuenta independiente tiene un solo dentista (inferencia, sin confirmar) | Portal | **Aprobada por David (2026-10-05).** No: si trabaja con personal, se da de alta como clínica (recomendación de DEN-02) | Código | R-25 | PEND-ACT-8 |
| DEC-CAP-69 [O] | ¿La vista archivada del laboratorio es una para todo el laboratorio o una por usuario? ¿El dentista independiente archiva como la clínica? | DP18 dice «cada actor en su propia vista», «el laboratorio» y «el usuario de la clínica» | Listas del laboratorio | **Decisión de David (2026-10-05):** «Una vista por usuario en el laboratorio, igual que en la clínica. El dentista independiente archiva y no afecta al laboratorio y viceversa: el laboratorio archiva y no afecta la vista del dentista.». Lectura aplicada: [O] Archivar es por usuario en el laboratorio, igual que en la clínica. [O] El dentista independiente archiva sin afectar la vista del laboratorio, y lo que archiva un usuario del laboratorio no afecta la vista del dentista ni la de la clínica. Recomendación original: una vista por usuario, como en la clínica; el independiente, como la clínica | Código | R-200 y R-201 | PEND-ACT-10, P-FLU-06, P-DAT-10 |
| DEC-CAP-70 [O] | ¿Qué eventos de la bitácora ve el portal? | `order_events` solo lo lee el laboratorio (`src/modulos/tablero-ordenes.js:124`) | Lo que la clínica ve de su orden | **Aprobada por David (2026-10-05).** Adoptar el catálogo de §9.8, con la columna «La clínica lo ve» | Código | R-215 | PEND-ACT-15 |
| DEC-CAP-73 [O] | Datos de exocad sin muestra: `CustomAbutment`, pónticos reducido y prensado, carilla, incrustación, overlay, provisionales, Maryland, cementada y pilar prefabricado, dientes temporales; valores de `PracticeId`, `PatientId`, `TrayNo`, `Notes` y formato de `DateTime`; cómo exportar un diente con definitiva y provisional | `DENTALPROJECT-FORMAT.md` §2.2, §3, §4 y §5 | Esos casos no se exportan | **Aprobada por David (2026-10-05).** Vacíos los datos que la captura no tiene (`TrayNo`, banderas de escaneo); no exportar lo que no tenga muestra hasta probarlo | Código y configuración | R-153 | PEND-CLI-04, P-FLU-10 (4) |
| DEC-CAP-77 [O] | **Retirada** (el ID no se reutiliza): preguntaba si se agregan notas internas en una orden entregada, y DP26 ya lo decidió («en una orden cerrada no se puede hacer nada»). Si alguien quiere una excepción para seguir quejas, se registra como propuesta de cambio a DP26, no como hueco | Inovatech hoy permite notas en cualquier estado (`src/modulos/tablero-ordenes.js:425-438`): cambia | — | Retirada: no se pregunta | — | R-185 | P-FLU-16 |
| DEC-CAP-79 [O] | Confirmar que un borrador no consume folio del laboratorio | El folio nace al insertar (`migrations/022_flujo.sql:187-200`); R-35 y R-163 ya proponen que no | Numeración que ve el laboratorio: sin esto salta los borradores privados de las clínicas | **Aprobada por David (2026-10-05).** Folio solo cuando la orden deja de ser privada (publicar, enviar o registrar), como proponen R-35 y R-163; antes se identifica por su id. Exige mover la asignación del folio del alta al envío | Código y migración | R-35 y R-163 | P-FLU-19 |
| DEC-CAP-81 [O] | ¿El folio externo debe ser único por laboratorio? | `origin_reference` admite 10,000 caracteres y no es único (`src/contracts.js:6,10`) | Identificación de la hoja en papel | **Decisión de David (2026-10-05):** «¡NO debe existir un folio externo! Si un dentista manda su orden en folios que ya tenía del laboratorio antes de esta aplicación, se captura la orden pero NO el folio. El folio lo da el sistema al capturar la orden.». Lectura aplicada: [O] No existe folio externo: la captura no lo pide, no lo guarda ni lo muestra en ninguna pantalla, hoja o impresión. [O] Si el pedido llega en una hoja con un folio anterior, se captura la orden sin ese folio; el único folio es el que da el sistema al registrar (R-35). [I] `order_header_versions.origin_reference` deja de usarse para esto (cambio de modelo descrito en §5 y §14, sin código). Se retiran V-036, la fila del glosario y el límite de 40 de DP25 para ese campo; CA-035 se ajusta; DEC-CAP-49 (c) ya no menciona el folio externo. Recomendación original: avisar si se repite, sin impedir | Código | R-35 | P-DAT-04 |
| DEC-CAP-82 [O] | **Confirmación de una regla decidida, no un hueco:** DP28 (al menos un elemento, «sin él no se guarda») se aplica al enviar, registrar y convertir. ¿Confirma David que no se exige al guardar un borrador privado ni al publicar un presupuesto? | DP28 dice «sin él no se guarda»; un presupuesto se hace para decidir si se pide, casi siempre antes de que llegue nada | Presupuestos | **Aprobada por David (2026-10-05).** Confirmar la lectura de R-133: exigirlo al enviar, registrar y convertir (V-292), no en el borrador ni en el presupuesto | Código | R-133 | P-DAT-06 |
| DEC-CAP-83 [O] | Motivos del descuento por línea y del cambio de fecha compromiso: ¿salen de un catálogo o son texto? | H-21 propone catálogo para el descuento; R-104 y el modelo usan texto; R-199 propone catálogo para el cambio de fecha | Motivos comparables | **Decisión de David (2026-10-05):** «Una lista de motivos general propuesta por el sistema, más un campo de texto de hasta 500 caracteres.» Lectura aplicada: [O] Los motivos del descuento por línea y del cambio de fecha compromiso salen de una lista general que propone el sistema (igual para todos los laboratorios), más un texto de hasta 500 caracteres. [I] Elegir un motivo de la lista es obligatorio; el texto es opcional, salvo con «Otro», donde es obligatorio (1 a 500). [I] El contenido inicial de cada lista es una propuesta sacada de la evidencia (H-21, R-199, LABDEN, Vevidental, investigación) para que David la confirme; siempre incluye «Otro». En el cambio de fecha, la lista incluye la urgencia (DEC-CAP-84). Recomendación original: texto obligatorio de 1 a 500; un catálogo de motivos solo si el laboratorio lo pide | Código | R-104, R-127, R-199 y R-236 | P-DAT-07 |
| DEC-CAP-84 [O] | ¿Un trabajo urgente sube la prioridad de producción? | `order_admin.priority` con «normal» por defecto (`migrations/022_flujo.sql:121`) | Producción | **Decisión de David (2026-10-05):** «La fecha sí se puede mover en urgencia, pues en cualquier lugar, si se trata de urgencia, se le da prioridad y pasa antes que todos los formados en la fila; así que un trabajo urgente sí puede mover fecha de entrega y debe pasar antes que cualquier trabajo normal, pues de eso se trata la urgencia, y por ende se cobra más.». Lectura aplicada: [O] Un trabajo urgente pasa antes que cualquier trabajo normal en producción, y su urgencia sí puede mover la fecha de entrega. Esto cambia DP16 en la parte de urgencia («ni las pruebas ni la urgencia la mueven»): las pruebas siguen sin moverla. [I] Al marcar la urgencia o fijar su %, el laboratorio puede adelantar la fecha compromiso de ese trabajo por debajo de la propuesta, con la urgencia como motivo de la lista (DEC-CAP-83); la propuesta en días hábiles no cambia sola, porque no hay días de urgencia configurados. [I] La prioridad: la urgencia de cada trabajo viaja con su UP a Producción, que la atiende antes que cualquier trabajo normal; el orden de la fila lo aplica Producción y se pide en §14 como cambio a ese módulo, sin editarlo. R-130 deja de decir «La urgencia no mueve la fecha compromiso» y «si la urgencia la sube es DEC-CAP-84». Recomendación original: Es interfaz con Producción: lo decide Producción | Código | R-130 y R-234 | P-DAT-08 |
| DEC-CAP-87 [O] | ¿La fecha deseada y la fecha compromiso llevan hora? | Vértice trae horas en 6 casos; DP16 solo quitó la hora de corte; los borradores las admitían opcionales en R-122 y R-127 | Fechas | **Aprobada por David (2026-10-05).** Solo fecha | Código | R-121, R-122 y R-127 | P-DAT-21, P-VAL-18 |
| DEC-CAP-88 [O] (lo decide Inventarios) | ¿La demanda de material de un trabajo suma también la receta del concepto de material de sus líneas? | La demanda es la receta del concepto del trabajo por su cantidad (`src/inventory.js:20-27`); el evento esquema 2 lleva una sola versión de receta por trabajo | Inventario | **Aprobada por David (2026-10-05).** Sí, con una versión nueva del esquema del evento que acuerde Inventarios; mientras tanto nada cambia en la demanda | Código | R-178 | P-DAT-22 |
| DEC-CAP-92 [O] | Con 0 días hábiles y recepción en un día cerrado, ¿cuál es la propuesta? | No hay calendario | Fechas | **Aprobada por David (2026-10-05).** La de R-126: el mismo día si abre; si no, el siguiente día que abre (deducción) | Código | R-126 | PEND-CLI-14 |
| DEC-CAP-96 [O] | ¿Qué límite tienen los textos que DP25 no nombra: descripción del trabajo, observaciones al devolver, cédula y datos clínicos de texto? (El «Otro» de cualquier lista ya es 100 por DP25: V-037 y V-039.) | Descripción 10,000 (`src/contracts.js:6`); observaciones 1 a 4,000 (`src/modulos/tablero-ordenes.js:167`) | Validación | **Aprobada por David (2026-10-05).** Conservar los valores de Inovatech (§8.3) y fijar los demás con el mismo criterio. La parte de la cédula queda **retirada por decisión de David (2026-10-05, DEC-CAP-72):** no existe ningún campo de cédula y no se le fija límite | Código | R-220 | P-VAL-04 |
| DEC-CAP-97 [O] | ¿Hay un tope de cantidad por línea? | En LABDEN se recorta a 99 en silencio (H-133) | Validación | **Decisión de David (2026-10-05):** «Un tope fijado por el laboratorio en su configuración, con un mensaje claro como «La cantidad máxima es 50».». Lectura aplicada: [O] El tope de cantidad por línea lo fija el laboratorio en su configuración, con mensaje claro («La cantidad máxima es {tope}»); nunca se recorta en silencio. [I] Sin tope configurado, solo se valida el formato (R-222). Recomendación original: mientras tanto, solo el formato del proyecto (R-222) | Código | R-222 y R-248 | P-VAL-05 |
| DEC-CAP-98 [O] | ¿El plan de pruebas es de cada trabajo o de la orden? | No hay pruebas | Pruebas | **Aprobada por David (2026-10-05).** De cada trabajo, porque el catálogo es por tipo y subtipo (C15) | Código | R-137 | P-VAL-08 |
| DEC-CAP-99 [O] | Una fecha compromiso anterior a la recepción, ¿se bloquea? ¿Cómo se captura CASO-064 en las pruebas? | CASO-064 tiene compromiso anterior a la entrada y LABDEN lo acepta (RL-207) | Pruebas con los casos | **Aprobada por David (2026-10-05).** Bloquear (V-055); en las pruebas, CASO-064 espera el bloqueo (A-14) | Código | R-127 | P-VAL-11 |
| DEC-CAP-100 [O] | Las capturas del laboratorio, ¿pasan por aceptación o nacen aceptadas? | Todo nace en revisión en LABDEN (H-113) | Bandeja | **Decisión de David (2026-10-05):** «El estado de una orden creada por cualquier canal de la clínica o del dentista independiente es «En revisión». El único que puede pasar una orden de «En revisión» a «Aceptada» es el laboratorio. Y el único que puede pasar de capturar la orden a «Aceptada» inmediatamente después de salvar es el laboratorio, por medio de quien está autorizado a capturar. Es el laboratorio quien tiene la prerrogativa en todo momento de que la orden pase de «En revisión» a «Aceptada». Aun los dentistas cometen errores al capturar y su único filtro es el laboratorio.». Lectura aplicada: [O] Toda orden que crea la clínica o el dentista independiente, por cualquier canal, nace «En revisión»; solo el laboratorio la pasa a «Aceptada»; nadie del portal acepta. [O] Solo el laboratorio puede registrar y aceptar en el mismo paso, por medio de quien está autorizado a capturar. [I] Se conservan las cuatro maneras de guardar de R-160; «Registrar y aceptar» la tiene el personal del laboratorio autorizado a capturar, según los roles que fija el laboratorio. Recomendación original: las cuatro maneras de R-160: «Registrar orden» espera en la bandeja; «Registrar y aceptar», con `ordenes.revisar` | Código | R-160 | P-VAL-14 |
| DEC-CAP-102 [O] | ¿El personal de la clínica marca la urgencia en nombre del dentista? | El dentista no marca urgencia en Inovatech | Recargo | **Aprobada por David (2026-10-05).** Sí, y queda registrado quién | Código | R-129 | P-VAL-17 |
| DEC-CAP-103 [O] | ¿Cada conector mayor del removible declara su arcada? | No hay conectores en el catálogo (H-14, RL-105) | Avisos del removible | **Aprobada por David (2026-10-05).** Sí (R-79); mientras tanto no se filtra por arcada | Código | R-79 | P-VAL-24 |
| DEC-CAP-104 [O] | ¿Cada concepto declara los materiales que admite? | CASO-031 y CASO-044: incrustación metálica con cerómero | Validación | **Aprobada por David (2026-10-05).** Mientras tanto, solo se exige material activo de su tipo | Código | R-66 | P-VAL-25 |
| DEC-CAP-105 [O] | ¿Qué datos pide un servicio sobre un trabajo existente? | No existe | Servicios | **Aprobada por David (2026-10-05).** La orden y el trabajo originales, si los hizo el laboratorio, o una descripción (R-89); V-184 pide la descripción | Código | R-89 | P-VAL-28 |
| DEC-CAP-107 [O] | ¿El plan de pruebas puede marcar que una prueba espera a la anterior? | Las secciones de la SPEC difieren: sin orden impuesto (R-138 y R-139) o con la marca «espera a la anterior» (propuesta de R-138, V-232) | Pruebas | **Aprobada por David (2026-10-05).** Las dos cumplen DP27; mientras tanto, sin espera obligatoria | Código | R-138 | Diferencia entre borradores |
| DEC-CAP-108 [O] | Exocad: ¿qué se libera antes de pasar las dos pruebas? | Las secciones de la SPEC difieren: todo espera a las dos pruebas (R-157); coronas y cofias sueltas tras la primera (R-157); «pendiente de verificación» visible (R-157); puentes posteriores con aviso (V-303) | Alcance de la exportación | **Aprobada por David (2026-10-05).** Mientras tanto, nada se presenta como terminado y las estructuras no se exportan (R-154 y R-157) | Código | R-157 | Diferencia entre borradores |
| DEC-CAP-109 [O] | Calculadora de verificación (`calc-spec.mjs`): ¿se rehace para probar la forma, además del dinero? | Arma un trabajo por **tipo**, no por UP; usa las categorías de Vértice en lugar de las clases de la SPEC; cobra la zirconia de fija dentro de Implantes; modela CASO-003 y CASO-028 como forma (b) con material en $0; usa cantidad 1 sin arcada en los servicios por arcada; las sondas S-38 a S-41 se calcularon a mano | Verificación: el 70/70 de dinero no prueba R-29, R-45/§5.7, C9 ni el alcance de R-96 | **Aprobada por David (2026-10-05). Hecha el mismo día:** calc-spec v2, con 79 trabajos (uno por UP), total 70/70 y sondas 44/44. Rehacerla con un trabajo por UP, las clases de §5.5, los materiales dados de alta en Implantes, la forma (a) de CASO-003 y CASO-028, la arcada como dato faltante y las sondas S-38 a S-41; el total no debe cambiar | Código (de verificación, no del sistema) | R-29, R-45, R-96, R-104; §7.10 | Revisión del cálculo |

---

### 4.13 Decisiones de la auditoría técnica (2026-10-06)

La auditoría técnica independiente del 2026-10-06 dejó 20 preguntas para David. El mismo día, David:
- fijó la AUD-01 y la parte de Almacén de la AUD-03;
- en las demás aceptó la sugerencia del auditor.

Cada ficha dice qué pasaba antes, qué se decidió, qué hallazgo cierra y qué fichas de este registro toca. Lo decidido se
construye por etapas, según la hoja de ruta de la auditoría, que está fuera del repositorio, en
`../lab-inovatech-archivo/_analisis/auditoria-senior-20261006/`. La línea «Construir» de cada ficha dice la etapa que se
le asignó al decidirla; lo que ya está hecho lo detalla `ERP-PENDIENTES.md` §13. Al 2026-10-09, con la undécima y
última tanda fusionada en `dev`:
- las etapas 0 a 4 están construidas, con lo que quedó pendiente de cada una (§13.2 a §13.4);
- AUD-21 a AUD-28 están construidas y fusionadas en `dev` (§13.5);
- AUD-29 a AUD-40 están construidas y fusionadas en `dev` (§13.6);
- de AUD-45 a AUD-60, las once que piden código están construidas y fusionadas en `dev` (§13.7); las otras cinco
  confirman lo que hay;
- de AUD-61 a AUD-70, las nueve que piden código están construidas y fusionadas en `dev` (§13.8); AUD-63 confirma lo que
  hay;
- de AUD-71 a AUD-82, las ocho que piden código están construidas y fusionadas en `dev` (§13.9, migración 070); AUD-78,
  AUD-79, AUD-80 y AUD-82 confirman lo que hay;
- de AUD-83 a AUD-94, las once que piden código están construidas y fusionadas en `dev` (§13.10, sin migración);
  AUD-91 confirma lo construido;
- de AUD-95 a AUD-99, las cuatro que piden código están construidas y fusionadas en `dev` (§13.11, migración 071);
  AUD-97 confirma lo construido;
- de la etapa 5, lo que piden AUD-02, AUD-04 a AUD-07, AUD-09, AUD-10 y AUD-14 a AUD-16 está construido y fusionado en
  `dev` (§13.12, migraciones 072, 073 y 074); AUD-11 sigue con la captura (F4);
- de AUD-103 a AUD-113, decididas al construir la etapa 5, las nueve que piden código (AUD-103 a AUD-111) están
  construidas y fusionadas en `dev` (§13.13, migración 075); AUD-112 y AUD-113 confirman lo que hay;
- de AUD-114 a AUD-120, decididas al construir AUD-103 a AUD-111, las seis que piden código (AUD-114 a AUD-119) están construidas y fusionadas en `dev` (§13.15, migraciones 077 y 078); AUD-120
  confirma lo construido;
- de la etapa 6, lo que piden AUD-19, AUD-100 y AUD-101 está construido y fusionado en `dev` (§13.14, migración 076);
  lo que quedó abierto entró en la undécima tanda (§13.15);
- de AUD-121 a AUD-125, decididas al construir la etapa 6, AUD-121, AUD-122, AUD-123 y AUD-125 están construidas y
  fusionadas en `dev` (§13.15, migración 078); AUD-124 confirma lo construido;
- AUD-126 a AUD-130, aceptadas por autorización previa de David al construir la undécima tanda: AUD-126, AUD-127, AUD-128 y
  AUD-130 están construidas y fusionadas en `dev` (§13.15, migración 079); AUD-129 confirma lo construido. David debe
  revisarlas;
- AUD-131, aceptada por autorización previa de David al corregir el volumen en CI, está construida en `dev` (§13.17, sin
  migración). David debe revisarla;
- queda fuera de la auditoría: AUD-11 y AUD-41, con la captura (F3 y F4); lo que depende del laboratorio (cuestionario);
  el pull request a `main`, con el OK de David; y el despliegue (`ERP-PENDIENTES.md` §13.16).

**AUD-01 [M] · Cantidad de un trabajo**
- **Antes:**
  - la captura actual y la corrección aceptaban cualquier decimal;
  - una cantidad con decimales mandaba la demanda a cuarentena (`SNAPSHOT_INCONSISTENTE`) y la orden se aprobaba sin
    reservar material (hallazgo H-04).
- **Decidida por David (2026-10-06):**
  - como máximo dos decimales; lo demás se rechaza con 422;
  - los dos decimales son el tope técnico del formato;
  - la captura nueva de la SPEC sigue pidiendo enteros mayores que cero (V-176 y V-181); David lo confirmó al cruzarla
    con la SPEC.
- **Construir:** etapa 2. Un solo validador para la captura y la corrección, y la demanda congelada normalizada a
  `numeric(14,4)`.

**AUD-02 [M] · Reverso de un pago cuyo efectivo ya se concilió**
- **Antes:** el reverso procedía y la custodia de Caja quedaba «conciliada» contra un pago anulado, sin forma de
  corregirla (H-16).
- **Decidida por David (2026-10-06):**
  - mientras el efectivo esté conciliado, el reverso se rechaza con un aviso;
  - Finanzas primero usa «Reabrir conciliación», con motivo y registro en la bitácora, y la custodia vuelve a «recibido»;
  - después se reversa el pago;
  - conciliar bloquea la cuenta del cliente, como los demás comandos de dinero.
- **Construir:** etapa 5, con una migración nueva, porque la guarda de 028 prohíbe salir de «conciliado».
- **Construida (2026-10-08, rama `aud8/dinero5`, migración 073):**
  - mientras el efectivo esté conciliado, `reversarPago` responde 409 `EFECTIVO_CONCILIADO` con el folio del efectivo. La
    base lo repite (`guard_payment_cash_reconciled`);
  - «Reabrir conciliación»: `POST /api/v1/logistica/caja/:id/reapertura` (`reabrirConciliacionEfectivo`), con
    `finanzas.cobranza`, motivo y revisión esperada. Registra el evento `conciliacion_reabierta` con el pago que se
    desvincula y la entrada en la bitácora. El efectivo vuelve a «recibido», o a «diferencia» si el conteo difirió del
    importe declarado (la regla de 028 no admite «recibido» con otro importe);
  - la 073 reemplaza `guard_logistics_cash`: solo sale de «conciliado» con esa reapertura. Conciliar exige un pago en
    efectivo vigente del mismo cliente; nunca el reversado;
  - conciliar y reabrir bloquean primero la cuenta del cliente y después la custodia. No avanzan la revisión de la
    cuenta, porque los saldos no cambian;
  - pantalla: Caja ofrece «Reabrir conciliación» y muestra la última reapertura («pago vigente» o «pago reversado»);
    Pagos avisa que el pago concilia efectivo y deshabilita el reverso;
  - pruebas: `finanzas-efectivo-conciliado.test.js` (5) y `tests/erp-caja-dinero.e2e.mjs` (AUD-02, Chromium y Firefox).
  - **Hecho después (2026-10-08):** el aviso al reabrir (AUD-108, `ERP-PENDIENTES.md` §13.13).

**AUD-03 [M] · Costos de compra y bitácora de auditoría (DEC-5)**
- **Antes:**
  - Almacén veía costos de compra;
  - la bitácora de auditoría mostraba a Dirección y Administración los montos de nómina, los costos de artículos y los
    precios de compra (H-07, H-74).
- **Decidida por David (2026-10-06):**
  - **Almacén no ve costos de compra.** El precio de una OC lo captura quien tiene permiso de costos;
  - la bitácora muestra cada importe solo a quien ya lo ve en su módulo: los montos de nómina y destajo, con «Pagos y
    costos»; los costos y precios de compra, con permiso de costos;
  - quién, qué y cuándo siguen visibles con `auditoria.leer`.
- **Toca:** DEC-5 y D6 de Inventarios.
- **Construir:** etapa 3.

**AUD-04 [M] · Orden terminada que vuelve a producción**
- **Antes:** si un técnico regresaba una unidad lista, la orden dejaba de estar «Terminada» y se podía cancelar, contra
  R-192 (H-35).
- **Decidida por David (2026-10-06):**
  - una orden que llegó alguna vez a «Terminada» nunca se cancela, aunque vuelva a producción, y la base lo refuerza;
  - regresar una unidad lista o terminada exige supervisión de producción (`produccion.supervisar`) y motivo;
  - rehacerla es un retrabajo de Calidad (SPEC §9.6).
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/ordenes5`, migración 072):**
  - la 072 crea `order_terminations`, una fila por orden, solo de alta. La escribe un disparador de `production_units`
    cuando la orden queda terminada. La guarda `guard_order_terminated_cancel` rechaza fijar `cancelled_at` si hay marca.
    Las órdenes anteriores a la 072 se marcan según su estado actual;
  - `cancelarOrden` responde 409 `ORDEN_TERMINADA` aunque la orden haya vuelto a producción. El tablero expone
    `terminated_at` y la ficha ya no ofrece «Cancelar orden» (`terminatedAt` en `lib/operacion.js`, integrado en
    ed22093);
  - regresar una unidad lista exige `produccion.supervisar` (403 `NO_AUTORIZADO`), desde el tablero y desde el
    retrabajo de Calidad. El motivo es la causa, que ya era obligatoria;
  - pruebas: `ordenes-estados.test.js` (tres de AUD-04, una con la guarda de la base).
  - **Hecho después (2026-10-08):** el retrabajo de Calidad con su no conformidad no pide supervisión (AUD-103,
    `ERP-PENDIENTES.md` §13.13).

**AUD-05 [M] · Unidad empacada o en ruta**
- **Antes:** Producción regresaba una unidad que estaba en un bulto sellado o en ruta, sin avisar a Logística (H-36).
- **Decidida por David (2026-10-06):**
  - mientras la unidad esté empacada o en ruta, manda Logística: el regreso se rechaza, igual que ya hace la cancelación;
  - Logística abre el bulto o recibe la devolución antes.
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/ordenes5`, sin migración):**
  - no se regresa una unidad en un bulto sellado (409 `BULTO_SELLADO`) ni en un envío en ruta (409 `UNIDAD_EN_RUTA`),
    desde Producción ni desde el retrabajo de Calidad;
  - se bloquean primero los envíos de la unidad y después la unidad, como en la cancelación (`bloquearEnviosDe`,
    `partidasConBloqueo` y `rechazarSiLogistica` de `dominio/flujo.js`);
  - desde un bulto abierto el regreso procede, y la unidad se queda en el bulto y en el envío;
  - pruebas: `ordenes-estados.test.js` (AUD-05 y su carrera contra el sellado).
  - **Hecho después (2026-10-08):** la unidad sale del bulto abierto y del envío con el motivo del regreso (AUD-104,
    `ERP-PENDIENTES.md` §13.13).

**AUD-06 [M] · Orden devuelta**
- **Antes:** una orden devuelta se aprobaba sin corregir y se devolvía dos veces (H-37).
- **Decidida por David (2026-10-06):**
  - aprobar y devolver solo desde «En revisión»;
  - si el laboratorio devolvió por error, Administración la regresa a revisión, con motivo (T19 de la SPEC);
  - se ajusta la prueba que hoy da por bueno aprobar una devuelta (`flujo.test.js:202-213`).
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/ordenes5`, migración 072):**
  - `revisarOrden` y `aprobarOrden` solo actúan desde «En revisión»; si no, 409 `TRANSICION_INVALIDA` (`YA_APROBADA` se
    mantiene);
  - T19: `POST /api/v1/tablero/ordenes/:id/regreso-revision` (`regresarRevisionOrden`), con el permiso nuevo
    `ordenes.administrar` (072), motivo de 1 a 500 caracteres y revisión esperada. Pasa de «requiere corrección» a «en
    revisión», con el evento `estado_corregido` y la bitácora `orden_regresada_a_revision`;
  - pantalla: «Regresar a revisión» en la ficha de la orden devuelta, solo con el permiso. Una orden devuelta ya no
    ofrece «Revisar»;
  - en una instalación existente nadie tiene `ordenes.administrar` hasta que se asigne (`ERP-PRODUCCION.md` §4.21);
  - pruebas: `flujo.test.js` («revisión con observaciones…»), `ordenes-estados.test.js` y
    `tests/erp-ordenes-estados.e2e.mjs` (AUD-06, con la carrera de otra sesión; Chromium y Firefox). Se ajustaron
    `diferencias-consumo.test.js` (D26) y `erp-bloques.e2e.mjs`.
  - **Hecho después (2026-10-08):** el aviso de T19 (AUD-105, `ERP-PENDIENTES.md` §13.13).

**AUD-07 [M] · Anticipo en una orden cancelada antes de producción**
- **Antes:** el anticipo que el sistema aplicó al aprobar quedaba atado a la orden cancelada; no salía la nota automática
  de D28 y no había forma de desaplicarlo (H-38).
- **Decidida por David (2026-10-06):**
  - solo para el anticipo que aplicó el sistema: al cancelar se desaplica y vuelve a ser saldo a favor del cliente, y
    después sale la nota automática por el total del cargo;
  - un pago aplicado por una persona sigue como hoy: decide Finanzas (D28);
  - devolver dinero sigue siendo manual (FIN-04).
- **Nota:** con DEC-CAP-36 (cargo al pasar a producción) el caso desaparece, porque antes de producción no hay cargo.
- **Toca:** FIN-04 (parcial) y R-194 de la SPEC.
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/dinero5`, sin migración propia):**
  - al cancelar una orden sin unidades, lo que siga aplicado de las aplicaciones automáticas de `crearCargoDeOrden`
    (misma operación y misma persona que crearon el cargo) se anula con aplicaciones negativas. Nada se borra;
  - si después no queda nada aplicado, sale la nota de D28 por el saldo, con folio NCR-. El saldo es el total del cargo,
    salvo que hubiera una nota anterior;
  - lo aplicado por una persona no se toca: no sale nota y la orden queda «por decidir» (D28). En una orden en producción
    no se desaplica nada (D27);
  - la bitácora guarda `anticipos_desaplicados` y el aviso a Finanzas lo explica;
  - revisión (6ea8ddb): el acuse de la cancelación trae el importe de la nota en nulo para quien no ve la economía de las
    órdenes (DEC-5); el folio sí va;
  - pruebas: `finanzas-anticipo-cancelacion.test.js` (5, una de DEC-5).

**AUD-08 [M] · Correcciones de destajo y nómina**
- **Antes:** un periodo aprobado no se reabría ni se anulaba, un pago no se reversaba y un periodo abierto con fechas
  equivocadas no se cancelaba. Los adelantos y las correcciones de ubicación pagaban destajo. Que no se pague dos veces
  solo lo cuidaba el código (H-27).
- **Decidida por David (2026-10-06):**
  - bonos (retirados por CX-07) y penalizaciones se siguen sumando;
  - un periodo aprobado no se edita: se corrige con un ajuste, con motivo, en el periodo siguiente;
  - un pago equivocado se reversa con motivo y lo autoriza otra persona;
  - un periodo abierto sin pagos se puede cancelar;
  - los adelantos y las correcciones de ubicación no generan destajo;
  - una regla en la base impide liquidar dos veces la misma participación, con su prueba.
- **Toca:** DEC-3 (la repetición sigue abierta).
- **Construir:** etapa 3.

**AUD-09 [M] · Separación de funciones (cuatro ojos)**
- **Antes:**
  - quien tenía «Pagos y costos» ajustaba, aprobaba y pagaba la nómina, incluso a su favor;
  - Almacén contaba, aprobaba sus propios conteos y podía apagar el aprobador distinto;
  - el administrador se podía conceder la facultad de pago manual (H-41, H-42, H-101).
- **Decidida por David (2026-10-06):**
  - **nómina:** nadie registra un ajuste a su propia ficha; quien aprueba un periodo con ajustes no es quien los registró,
    y quien paga no es quien aprobó;
  - **conteos:** la política lleva un permiso propio, fuera de Almacén, como ya pasa en compras, y el ajuste de un conteo
    lo aprueba otra persona;
  - **facultades:** nadie se concede a sí mismo la facultad de pago manual, igual que con los roles;
  - cada regla viene encendida. Si el laboratorio no tiene dos personas, apagarla pide motivo y queda en la bitácora.
- **Toca:** DES-13, INV-09 (conteos) y DEC-INV-12.
- **Construir:** etapa 5.
- **Construida (2026-10-08, ramas `aud8/dinero5` y `aud8/inventario5`, migraciones 073 y 074).** La nómina ya estaba
  construida (062, H-41; `ERP-PENDIENTES.md` §13.4).
  - **Facultades (073):** la delegación responde 403 `AUTOCONCESION_NO_PERMITIDA` al concederse o retirarse la facultad
    propia, y la base lo repite (`guard_manual_grant_self`). La regla es la configuración versionada
    `facultades.pago_manual`; sin versión guardada cuenta como encendida. Se lee y cambia en
    `GET` y `POST /api/v1/configuracion/facultades/pago-manual` (`guardarReglaAutoconcesionPago`), con
    `configuracion.gestionar`, motivo y bitácora. Apagada, el cambio propio procede y queda como excepción
    (`autoconcesion_con_regla_apagada`). Pantalla: Configuración › Usuarios, roles y permisos › Concesión de pagos
    manuales.
  - **Conteos (074):** `inventario.conteos` se edita solo con el permiso nuevo «Política de conteos»
    (`inventario.politica_conteos`). Almacén, quien configura el inventario y quien gestiona Configuración la ven en solo
    lectura (403 al cambiarla). «Aprueba otra persona» (`aprobador_distinto`) viene encendida: quien contó recibe 409
    `APROBADOR_DISTINTO`. Apagarla pide el motivo de la versión, y aprobar el conteo propio con la regla apagada deja
    `excepcion_cuatro_ojos` en la auditoría.
  - En una instalación existente nadie tiene `inventario.politica_conteos` hasta que se asigne (`ERP-PRODUCCION.md`
    §4.21).
  - Pruebas: `finanzas-facultad-autoconcesion.test.js` (3), `conteos-politica.test.js` (4),
    `tests/erp-caja-dinero.e2e.mjs` (AUD-09) y `tests/configuracion-browser/f3-visibilidad.mjs`.
  - **Hecho después (2026-10-08):** el permiso propio para apagar la regla de facultades (AUD-107, 075) y el aviso de
    quien reúne los dos lados en conteos (AUD-111) (`ERP-PENDIENTES.md` §13.13).

**AUD-10 [O] · No conformidades de una orden cancelada**
- **Antes:** al cancelar, los retrabajos se cancelaban y las no conformidades seguían abiertas (H-98).
- **Decidida por David (2026-10-06):** se cierran solas con el motivo «orden cancelada», sin borrarse, y Calidad puede
  reabrir una.
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/inventario5`, migración 074):**
  - al cancelar una orden (D2 a y D27), un disparador sobre `order_admin.cancelled_at` cierra sus no conformidades
    abiertas o en revisión con la resolución «Orden cancelada», quien cancela y el instante de la cancelación. Deja evento
    en la orden y entrada en la bitácora por cada una. No se borran;
  - `POST /api/v1/calidad/no-conformidades/:id/reapertura` (`reabrirNoConformidad`), con `calidad.gestionar`, motivo y
    revisión esperada: de cerrada a abierta, sin resolución. La fila guarda la última reapertura y la bitácora, la
    resolución anterior;
  - pantalla: Producción › No conformidades muestra «Orden cancelada», «Reabrir con motivo…» y la línea de la reapertura;
  - pruebas: `calidad-folios-cancelacion.test.js` (dos de AUD-10) y `tests/erp-compras-calidad-etapa5.e2e.mjs` (AUD-10).

**AUD-11 [M] · Componentes de implante que manda la clínica**
- **Antes:** la receta de un trabajo de implante reservaba componentes del laboratorio aunque la clínica los mandara, y el
  menor consumo salía como diferencia (H-99).
- **Decidida por David (2026-10-06):**
  - se confirma el [I] de R-134: lo que manda la clínica no entra a Inventarios en ninguna forma;
  - una marca en la orden, por tipo de componente («la clínica envía los componentes»), hace que la receta no los
    reserve;
  - no se custodia nada.
- **Construir:** con la captura (elementos enviados, R-134).
- **Etapa 5 (2026-10-08):** no se construyó. Sigue con la captura (F4), porque necesita la marca en la orden.

**AUD-12 [M] · Estado de DEC-1, DEC-3 y TRV-04**
- **Antes:** la SPEC los daba por «ya creados, no son decisiones abiertas»; este registro y el código los tienen abiertos
  (H-40).
- **Decidida por David (2026-10-06):**
  - siguen abiertas, y la SPEC lleva una nota con la redacción correcta;
  - DEC-1 y DEC-3 se deciden antes de F4/F5;
  - TRV-04 queda resuelta con AUD-18.

**AUD-13 [O] · Permiso para cancelar**
- **Antes:** el ERP usaba `ordenes.cancelar` (Coordinación y Administración, D2 a); la SPEC proponía `ordenes.gestionar`,
  también para Recepción, como interpretación (H-94).
- **Decidida por David (2026-10-06):**
  - se queda `ordenes.cancelar`, propio, solo para Coordinación y Administración; Recepción no cancela;
  - **Cambió el 2026-12-08 (David, ACC-01): Recepción también cancela** (`ordenes.cancelar`); lo demás de esta decisión sigue.
  - se corrigen en la SPEC el permiso de L9, el «hoy» de R-191 y el código de una orden entregada (`ORDEN_ENTREGADA`).

**AUD-14 [M] · Devolución por excedente y facturas de proveedor**
- **Antes:**
  - una devolución por excedente no contaba en la reposición siguiente (H-95);
  - CxP aceptaba la factura de una OC sin recepción y por cualquier importe, y se podía cancelar una OC con factura
    (H-96, H-102).
- **Decidida por David (2026-10-06):**
  - **(a)** devolver como excedente registra en el mismo paso una diferencia aceptada «no fue necesario» (D20) por esa
    cantidad;
  - **(b)** conciliación a tres vías:
    - la factura se registra siempre y se compara con lo recibido y con la OC;
    - lo que exceda lo recibido o la OC, más la tolerancia, no se paga sin autorización de otra persona, con motivo;
    - la tolerancia es configurable y viene vacía: mientras no se fije, toda diferencia pide autorización;
    - una OC con factura vigente no se cancela.
- **Toca:** FIN-12 y el cuestionario del laboratorio (FIN-22).
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/inventario5`, migración 074):**
  - **(a)** devolver como excedente, por la UP o al resolver lo asignado, registra en el mismo paso una diferencia D20
    aceptada «no fue necesario» por lo devuelto, hasta el pendiente de la línea sin lo que está en revisión. Queda ligada
    a la entrada de custodia (`return_entry_id`) y en la bitácora. La reserva no se toca, salvo que la línea se cierre;
  - **(b)** la factura se registra siempre y guarda su comparación al registrarse: total neto de la OC, lo recibido que
    ampara, lo ya facturado de la OC, tolerancia y excedente. Lo que excede no se paga: 409
    `EXCEDENTE_SIN_AUTORIZACION`, y la base lo repite con una comprobación diferida;
  - lo autoriza otra persona con `finanzas.cxp` (sin permiso nuevo) y motivo:
    `POST /api/v1/finanzas/cxp/facturas/:id/autorizacion-excedente` (`autorizarExcedenteFactura`). Quien registró la
    factura recibe 409 `AUTORIZA_OTRA_PERSONA`, también en la base (`supplier_invoice_excess_authorizations`, solo de
    alta);
  - la tolerancia es un porcentaje, `tolerancia_factura_pct` del ámbito `finanzas.cxp`, vacía de fábrica, con su campo
    en Configuración › Finanzas (integrado en ed22093). Sin ella, toda diferencia excede;
  - una OC con factura vigente no se cancela: 409 `OC_CON_FACTURA`, con disparador en la base. La factura lee la OC
    `FOR SHARE`;
  - las facturas anteriores a la 074 no tienen comparación y se pagan como antes;
  - quien no ve precios de compra (AUD-40) solo ve que la factura pide autorización;
  - revisión (187baa1): la bitácora de la factura ya no guarda el total de la OC, lo recibido, lo facturado ni el
    excedente, porque salen de precios de compra y la bitácora la lee también Dirección. Anota si pide autorización y la
    tolerancia; la comparación queda en la factura, que solo se lee con permiso;
  - pruebas: `custodia-excedente.test.js` (3), `cxp-tres-vias.test.js` (5) y `tests/erp-compras-calidad-etapa5.e2e.mjs`
    (AUD-14 b).
  - **Hecho después (2026-10-08):** AUD-109 (consumo cero frente a D20) y AUD-110 (recalcular el excedente y apagar «lo
    autoriza otra persona», 075) (`ERP-PENDIENTES.md` §13.13). AUD-117 a AUD-119 los ajustan, construidas el 2026-10-08
    (077 y 078); AUD-126, AUD-127 y AUD-130, el excedente que sube (079) (`ERP-PENDIENTES.md` §13.15).

**AUD-15 [O] · Folios**
- **Antes:**
  - los folios internos dejaban huecos;
  - los de Calidad tomaban el año en UTC y no reiniciaban por año;
  - «NC-» se usaba en Calidad y en las notas de crédito (H-56, H-90).
- **Decidida por David (2026-10-06):**
  - se aceptan los huecos en folios internos, que no son fiscales, y se documenta;
  - en Calidad, el año se toma en la hora del laboratorio y la numeración reinicia cada año;
  - las notas de crédito de CxC llevan un prefijo propio.
- **Construir:** etapa 5.
- **Construida (2026-10-08, ramas `aud8/dinero5` y `aud8/inventario5`, migraciones 073 y 074):**
  - las notas de crédito de CxC llevan «NCR-» (`credit_folio`; la 073 lo cambia y la 074 lo repite igual). Las ya
    emitidas conservan su «NC-», que queda para Calidad. AUD-112 confirma el prefijo;
  - Calidad: `NC-AAAA-NNN` y `RT-AAAA-NNN`, con el año en la zona del laboratorio y un contador por laboratorio, tipo y
    año (`quality_folio_counters`), que arranca después del mayor folio ya emitido. La API fija la zona en cada comando
    (`innovatech.zona_laboratorio`; `commands.js`, integrado en ed22093);
  - los huecos se explican en las migraciones, en el código y en la ayuda de Notas de crédito y cargo;
  - pruebas: `finanzas-folios-aplicaciones.test.js` (AUD-15), `calidad-folios-cancelacion.test.js` (tres de AUD-15) y
    `tests/erp-caja-dinero.e2e.mjs` (AUD-15). Ninguna prueba de API cubre el año de un retrabajo; el disparador se prueba
    directo.

**AUD-16 [M] · Redondeo de destajo y rendimiento de un disco**
- **Antes:**
  - con «exacto», la nómina registraba pagos con fracciones de centavo;
  - el rendimiento tenía dos fuentes: la receta para reservar y el perfil del artículo para costo y capacidad (H-89,
    H-91).
- **Decidida por David (2026-10-06):**
  - el importe a pagar siempre va en centavos, y «Sin redondeo» deja de ofrecerse para pagar;
  - en el rendimiento manda la receta (como ya dice D7): el perfil del artículo es un valor sugerido al crear recetas y el
    sistema avisa si difieren.
- **Toca:** DES-04 (parcial) y D7 de Inventarios.
- **Construir:** etapa 5.
- **Construida (2026-10-08, rama `aud8/inventario5`, sin migración; Recetas, integrado en ed22093).** El redondeo ya
  estaba construido (062, H-89).
  - la ficha del artículo (Inventarios › Catálogo › detalle) avisa, sin bloquear, las recetas vigentes cuya línea del
    artículo declara otro rendimiento;
  - Recetas sugiere el rendimiento de la ficha al crear una línea y avisa al publicar si difiere, sin bloquear;
  - la capacidad y el costo de una unidad abierta siguen con el rendimiento de la ficha; AUD-113 lo confirma;
  - pruebas: `inventarios-rendimiento.test.js` (2) y `tests/erp-compras-calidad-etapa5.e2e.mjs` (AUD-16). El lado de
    Recetas no tiene prueba propia.

**AUD-17 [M] · Respaldos de producción**
- **Antes:** sin punto de recuperación, sin tiempo de restauración, sin restauración probada y sin responsable (H-31).
- **Decidida por David (2026-10-06):**
  - se pierden como máximo 15 minutos de datos, con recuperación a un instante (PITR) del servicio de base de datos;
  - respaldos diarios guardados 30 días y uno mensual guardado 12 meses, en otra región;
  - se restaura en 4 horas o menos, en horario laboral;
  - hay un procedimiento de desastre escrito y un simulacro antes de producción y luego cada 3 meses;
  - el responsable es David o quien designe;
  - el servicio de pago requiere la autorización de David (D9 y D10).
- **Construir:** etapa 4 (`ERP-PRODUCCION.md` §4 y §5).

**AUD-18 [M] · Identidad y accesos**
- **Antes:** una instalación real no podía dar de alta a más personal; el alta y el vínculo eran manuales; no había
  segundo factor ni bloqueo por intentos, y al recuperar el acceso la cuenta anterior seguía sirviendo (H-03, H-84, H-54).
- **Decidida por David (2026-10-06):**
  - **alta por invitación:** Administración invita desde Configuración, la persona entra con su cuenta del proveedor de
    identidad y el sistema la vincula al aceptar, con sus roles y en la bitácora. La API no guarda credenciales
    administrativas del proveedor;
  - segundo factor obligatorio para Administración y para quien vea dinero o costos;
  - bloqueo por intentos fallidos en el proveedor;
  - recuperar el acceso desactiva la cuenta anterior y queda en la bitácora;
  - el proveedor lo opera David hasta D9 y D10.
- **Toca:** TRV-04, E-11 y DEC-CAP-39 (que ya lo pedía en el portal).
- **Construir:** etapa 4.

**AUD-19 [O] · Recuadros de «datos que da el laboratorio»**
- **Antes:** la lista inicial tenía recuadro; unas 14 pantallas vacías de una instalación nueva no lo tenían (H-48).
- **Decidida por David (2026-10-06):**
  - regla general: toda pantalla que en una instalación nueva aparezca vacía y pida datos que solo da el laboratorio
    lleva el recuadro;
  - el aviso genérico «aún no ha configurado» se reemplaza;
  - una prueba con instalación nueva lo vigila.
- **Construir:** etapa 6.
- **Construida (2026-10-08, etapa 6, ramas `aud10/plandatos` y `aud10/uxnav`, con la integración 14ecafd):**
  - el recuadro de siempre, `AvisoDatosLaboratorio`, en 19 secciones más de Configuración (`datosLaboratorio` en
    `estructura.js`): sedes, personal, segmentos (retirados por C1, David 2026-11-09), listas de precios, estaciones, líneas, checklist y 12 catálogos técnicos;
  - el aviso genérico «aún no ha configurado» de un ámbito sin versión se reemplazó por el recuadro (`Ambitos.jsx`), sin
    repetirlo si la sección ya trae el suyo;
  - recuadro en los directorios vacíos de Clínicas, Doctores, Catálogo de artículos, Proveedores y, desde 14ecafd, el
    catálogo de Equipos. En el planificador, la frecuencia lo lleva (AUD-100);
  - Órdenes vacía (H-113) distingue tres casos: sin órdenes («Todavía no hay órdenes», el recuadro y el camino a
    Configuración), sin coincidencias con los filtros y sin órdenes en un estado (`lib/estadosVacios.js`);
  - pruebas con instalación nueva (`--instalar`): `tests/erp-instalacion-datos-laboratorio.e2e.mjs` (el recuadro en cada
    sección y en los directorios) y `tests/instalacion-navegacion.e2e.mjs` (Órdenes vacía), en Chromium y en Firefox;
  - abierto: la lista del tablero cubre lo abierto y lo cerrado en 60 días, así que un laboratorio con historial y sin
    movimiento en ese plazo ve el mensaje de laboratorio nuevo; el estado vacío del tablero de Producción no se revisó
    (`ERP-PENDIENTES.md` §13.14.6).

**AUD-20 [O] · «Tiempo de ciclo» oficial**
- **Antes:** el tablero lo calculaba por unidad, en el navegador; Inteligencia, por orden; mismo nombre y cifras
  distintas (H-122).
- **Decidida por David (2026-10-06):**
  - el oficial es por orden, del envío a la entrega completa;
  - el del tablero se llama «Tiempo de ciclo por unidad»;
  - los dos se calculan en el servidor, y los montos que suma el tablero también.
- **Construir:** mantenimiento.


**Revisión de la etapa 3 (2026-10-06, noche).** La revisión adversarial de la etapa 3 dejó ocho preguntas más. En las ocho
David aceptó la sugerencia. Se construyeron el 2026-10-07 en cuatro ramas, ya fusionadas en `dev`; el detalle, las pruebas
y lo que quedó abierto están en `ERP-PENDIENTES.md` §13.5.

**AUD-21 [M] · Compras con AUD-03: quién elige la cotización y quién ve el precio**
- **Antes:**
  - tras AUD-03, el precio de compra solo lo veía quien tiene el permiso de costos;
  - Almacén elegía la cotización y Administración aprobaba la solicitud y la OC sin ver el precio; la OC heredaba esa
    aprobación (R13);
  - con los roles de fábrica, quien puede capturar precios («Pagos y costos») no entraba a Inventarios, y una OC sin
    precio se detenía (R14, R26).
- **Decidida por David (2026-10-06):**
  - quien aprueba compras (de fábrica, Administración) ve el precio y el total de lo que aprueba;
  - la cotización la elige quien ve precios (permiso de costos o de aprobar compras), no Almacén;
  - «Pagos y costos» entra a Compras para capturar precios y registrar cotizaciones;
  - Almacén sigue pidiendo, recibiendo y armando la OC sin ver precios;
  - es una excepción acotada de DEC-5.
- **Toca:** AUD-03, DEC-5 y P5.
- **Construida (2026-10-07, rama `aud/compras`, sin migración):**
  - con `inventario.aprobar_compras` se ven precios, importes, totales y el orden por precio de solicitudes y órdenes de
    compra, en las listas, en el detalle y en los diálogos de aprobación;
  - esa excepción no abre la valuación, los costos de lotes, recepciones o kardex, la referencia de los artículos, la carga
    inicial ni la bitácora, ni permite registrar cotizaciones o capturar precios, que siguen con `inventario.costos`;
  - elegir la cotización exige `inventario.costos` o `inventario.aprobar_compras`: Almacén recibe 403;
  - «Pagos y costos» entra a Inventarios con Compras como única pestaña, sin `inventario.leer`, y lee las opciones de sus
    formularios en `GET /api/v1/inventario/compras/catalogos`;
  - el aviso «precios por capturar» (R14) ya estaba en `dev`.
- **Lo precisan:** AUD-33, AUD-34 y AUD-35 (2026-10-07), construidas el 2026-10-07 (rama `aud2/compras2`, migración
  067). Con «aprobador distinto», quien eligió la cotización ya no aprueba la solicitud; Inteligencia › Inventario da los
  totales de las OC solo con el permiso de costos, y «Pagos y costos» fija el costo de referencia. También AUD-50, AUD-53
  y AUD-54 (2026-10-07), construidas el mismo día (ramas `aud3/avisos` y `aud3/pantallas`, sin migración): crear una
  solicitud de compra avisa a quien tiene el permiso de costos; quien solo tiene «Pagos y costos» abre en Finanzas ›
  Nómina productiva, y sin `inventario.leer` no ve los botones de otros módulos hacia otras pestañas de Inventarios.

**AUD-22 [M] · Costo del inventario inicial**
- **Antes:** la carga inicial pedía solo `inventario.ajustar`, que Almacén tiene, y aceptaba el costo de cada lote, que
  entra a la valuación (R15).
- **Decidida por David (2026-10-06):**
  - Almacén carga cantidades, lotes y caducidades;
  - el costo de cada lote lo captura quien tiene el permiso de costos o sale del costo de referencia del artículo;
  - si Almacén envía costos, se rechazan con 403.
- **Toca:** AUD-03.
- **Construida (2026-10-07, rama `aud/compras`, sin migración):**
  - sin `inventario.costos`, un archivo con algún `costo_unitario` recibe 403 en la validación y en la carga; la columna es
    opcional y la plantilla de Almacén no la trae;
  - una línea sin costo toma el costo de referencia del artículo, que se guarda en la línea al registrar la carga y queda
    congelado;
  - sin referencia, o con referencia cero, el lote queda sin costo y la vista previa da el mismo aviso en los dos casos;
  - un costo capturado de más de 10 enteros es un error de su línea (422);
  - la vista previa muestra montos solo con el permiso, y la bitácora guarda de dónde salió el costo de cada línea, sin
    montos.
- **Lo precisan:** AUD-35 y AUD-36 (2026-10-07), construidas el 2026-10-07 (rama `aud2/compras2`, migración 067).
  «Pagos y costos» fija el costo de referencia sin configurar Inventarios, y la carga inicial de Almacén lo toma. Una
  referencia cero deja el lote «sin costo» también en la valuación.

**AUD-23 [M] · Cuatro ojos en nómina: quién apaga las reglas y la cancelación de un periodo**
- **Antes:**
  - las reglas de AUD-09 las podía apagar quien edita la política de nómina, incluso una persona sujeta a ellas (R22);
  - cancelar un periodo abierto descartaba los ajustes de otras personas, también un descuento en la ficha propia, sin
    otra persona y sin aviso (R23).
- **Decidida por David (2026-10-06):**
  - apagar una regla de cuatro ojos exige un permiso propio, «Política de nómina»;
  - de fábrica no lo tiene ningún rol que ajuste, apruebe o pague; lo asigna Administración;
  - cancelar un periodo abierto con ajustes de otra persona, o en la ficha propia, lo autoriza otra persona, y se avisa a
    quien registró los ajustes.
- **Toca:** AUD-08, AUD-09 y DES-13.
- **Construida (2026-10-07, rama `aud/nomina`, migración 065):**
  - permiso «Política de nómina» (`nomina.politica`): sin él, apagar una de las cinco reglas de cuatro ojos responde 403;
    encenderla o editar otro campo, no. Una regla que falta en la versión guardada cuenta como encendida;
  - en una instalación nueva lo trae solo Administración, que no ajusta, ni aprueba ni paga; en una existente nadie lo
    tiene hasta que Administración lo asigne a otra persona;
  - regla nueva, encendida de fábrica: «Cancelar un periodo con ajustes de otra persona (o en la ficha propia) lo autoriza
    otra persona» (`separar_cancelacion_con_ajustes`). Cancelar deja una solicitud y el periodo queda en pausa; la
    autoriza otra persona con `nomina.aprobar` y quien la pidió la puede retirar;
  - al cancelarse, cada persona que registró ajustes descartados recibe un aviso dirigido solo a ella, sin montos, salvo
    quien cancela.
- **Lo precisan:** AUD-29 a AUD-32 (2026-10-07), construidas el 2026-10-07 (rama `aud2/nomina2`, migración 066).

**AUD-24 [M] · Impresión del listado de órdenes**
- **Antes:** el CSV ya salía sin la columna Paciente a quien no tiene el permiso (H-06), pero «Imprimir / PDF» del mismo
  menú la sacaba a cualquier lector de órdenes (R6).
- **Decidida por David (2026-10-06):**
  - sin `ordenes.exportar_pacientes`, «Imprimir / PDF» del listado sale sin la columna Paciente, como el CSV;
  - la hoja de producción de una orden no cambia.
- **Toca:** TRV-05, CLI-05, y L22 y R-34 de la SPEC de captura.
- **Construida (2026-10-07, rama `aud/precio`, sin migración):**
  - el listado impreso (`htmlListado`, en `apps/web/src/components/ordenes/impresion.js`) lleva la columna Paciente solo
    con `ordenes.exportar_pacientes`;
  - sin el permiso, la opción dice «Imprimir / PDF (filtro actual, sin paciente)» y un aviso lo explica, como en el CSV;
  - la hoja de una orden no cambia.

**AUD-25 [M] · Ingreso neto entre módulos**
- **Antes:**
  - Inteligencia restaba cada nota de crédito en su propia fecha; Dentistas y Finanzas › Rentabilidad, en la fecha del
    cargo; el mismo cliente en el mismo periodo daba cifras distintas (R1);
  - una orden cancelada antes de producción que cruzaba de periodo seguía como venta en el periodo de su aprobación.
- **Decidida por David (2026-10-06):**
  - un solo cálculo, compartido por Inteligencia, Dentistas y Finanzas › Rentabilidad;
  - la nota de crédito cuenta en su propia fecha, sin reexpresar periodos ya informados;
  - excepción R-194: la orden cancelada sale de ventas, rentabilidad e indicadores en todos los periodos y se muestra
    aparte como «canceladas»;
  - lleva una prueba que aprueba en un periodo y cancela en el siguiente.
- **Toca:** H-15, D28 y R-194 de la SPEC de captura.
- **Construida (2026-10-07, rama `aud/ingreso`, sin migración):**
  - un solo cálculo, `apps/api/src/dominio/ingreso-neto.js`, para Inteligencia, Dentistas y Finanzas › Rentabilidad:
    cada cargo cuenta en su fecha de emisión y cada nota de crédito en la fecha del laboratorio en que se registró;
  - la orden cancelada no cuenta en ningún periodo, ni su cargo ni sus notas, y se informa aparte como «canceladas»
    (órdenes e importe del cargo) en el periodo de su cancelación;
  - en Rentabilidad, cada orden va en el periodo de su cargo con las notas de ese periodo; las notas posteriores y las
    notas de cargo son ajustes del periodo en que se registran, y órdenes + ajustes = ingreso neto;
  - saldos, antigüedad de saldos y estados de cuenta no cambian.
- **Lo precisan:** AUD-37 a AUD-39 (2026-10-07), construidas el 2026-10-07 (rama `aud2/ingreso2`, sin migración). La
  cancelada en producción cuenta como venta y se muestra aparte (AUD-37); el costo de las canceladas va aparte en
  Rentabilidad (AUD-38), y «Tipos de trabajo» del portal deja fuera las canceladas (AUD-39). También AUD-56 y AUD-59
  (2026-10-07), construidas el mismo día (rama `aud3/cartera`, sin migración): «Cargos del mes» del portal y del estado de
  cuenta de Dentistas es la cuenta del cliente, no el ingreso, y la cancelada antes de producción con saldo va aparte en
  la antigüedad de saldos («Orden cancelada · por decidir») y fuera del DSO.

**AUD-26 [M] · Redondeo del precio con descuento de segmento**
- **Sustituida por C1 (David, 2026-11-09):** el segmento ya no descuenta; el redondeo al centavo de la línea se conserva.
- **Antes:** la cotización redondeaba la línea completa (precio × cantidad × descuento). La SPEC y el oráculo redondean el
  precio unitario y lo multiplican por la cantidad. Con cantidad mayor que 1 diferían centavos (R4).
- **Decidida por David (2026-10-06):**
  - manda la SPEC (R-96, §7.0): el precio unitario con descuento se redondea al centavo, mitad hacia arriba, y se
    multiplica por la cantidad;
  - el total es la suma de las líneas;
  - cotización, cargo, prueba y oráculo coinciden.
- **Toca:** DEC-CAP-04 y DEC-CAP-51.
- **Construida (2026-10-07, rama `aud/precio`, sin migración):**
  - `cotizar` redondea al centavo, mitad hacia arriba, el precio unitario con el descuento del segmento y lo multiplica
    por la cantidad; con una cantidad con decimales (AUD-01), la línea también se redondea al centavo;
  - el total es la suma de las líneas: una lista de 350 al 7.25 % por 3 da 324.63 × 3 = 973.89 (antes, 973.88);
  - la cotización expone `discounted_unit_price`; `unit_price` sigue siendo el precio de la lista;
  - el oráculo no cambió, y la prueba toma de él el precio unitario esperado.

**AUD-27 [M] · Importe manual en cero**
- **Antes:** desde la etapa 3 el importe manual rechazaba 0, así que una orden con un precio faltante no se podía aprobar
  sin cargo (R5).
- **Decidida por David (2026-10-06):**
  - si falta un precio, el importe manual puede ser 0 con motivo, y la orden se aprueba sin cargo;
  - se rechazan los negativos y más de dos decimales.
- **Toca:** FIN-16 (d).
- **Construida (2026-10-07, rama `aud/precio`, sin migración):**
  - si falta un precio, un importe manual de 0 o 0.00 con motivo aprueba la orden sin cargo: importe 0.00, fuente manual,
    motivo en la revisión y en la bitácora;
  - con todos los precios, el importe manual, también el de 0, responde 409;
  - los negativos y los de más de dos decimales responden 422.
- **Lo precisa:** AUD-41 (2026-10-07): vale solo para el tablero actual y se retira cuando F3 sustituya su aprobación.

**AUD-28 [M] · Importe manual en producción (FIN-16 d)**
- **Antes:** FIN-16 (d) pedía decidir, antes del primer dato real, si el importe manual de toda la orden se retira o se
  conserva. El código no distinguía entorno (R7).
- **Decidida por David (2026-10-06):**
  - se conserva en producción con sus límites: solo cuando falta un precio, con motivo, con permiso de economía y en la
    bitácora;
  - la cotización dice qué concepto no tiene precio.
- **Toca:** FIN-16 (d). Vale para el tablero actual. La captura nueva de la SPEC no tiene importe manual de toda la orden
  (DEC-CAP-86, R-106). David decidió el cruce en AUD-41: en la captura nueva manda la SPEC, y AUD-27 y AUD-28 se retiran
  cuando F3 sustituya la aprobación del tablero.
- **Construida (2026-10-07, rama `aud/precio`, sin migración; el acuse, en d372749):**
  - no hay rama por entorno: el importe manual se acepta solo si falta un precio (si no, 409), con motivo (si no, 400) y
    con permiso de economía (si no, 403);
  - queda en la bitácora con el importe, el motivo y los conceptos sin precio;
  - la cotización, el rechazo `PRECIOS_PENDIENTES` y la revisión nombran cada concepto sin precio, también a quien no ve
    importes: «variante (trabajo N)» o «variante (trabajo N agregado al corregir)»;
  - ni el aviso ni el acuse de la aprobación traen el importe a quien no ve la economía de las órdenes (SPEC §3.3.1).
- **Lo precisan:** AUD-41 (2026-10-07): vale solo para el tablero actual (ver «Toca»). AUD-55 (2026-10-07), construida el
  mismo día (rama `aud3/pantallas`, sin migración): sin la economía de las órdenes, con un precio faltante «Aprobar orden»
  queda deshabilitado con la explicación, y el rechazo `PRECIOS_PENDIENTES` dice quién aprueba la orden.


**Al construir AUD-21 a AUD-28 (2026-10-07).** Los cuatro grupos y sus verificadores dejaron 16 preguntas más. David aceptó
las 16 sugerencias el mismo día. AUD-41 a AUD-43 solo cambian documentos. AUD-44 va en la etapa 6. Las demás, AUD-29 a
AUD-40, se construyeron el mismo día en tres ramas, ya fusionadas en `dev`; el detalle, las pruebas y lo que quedó abierto
están en `ERP-PENDIENTES.md` §13.6.

**AUD-29 [M] · Rechazar una solicitud de cancelación de nómina**
- **Antes:** mientras una solicitud de cancelación (AUD-23) esperaba, el periodo quedaba en pausa; solo salía si quien la
  pidió la retiraba u otra persona la autorizaba.
- **Decidida por David (2026-10-07):** otra persona con permiso de aprobar nómina puede rechazarla con motivo; el periodo
  sale de la pausa y se avisa a quien la pidió.
- **Toca:** AUD-23.
- **Construida (2026-10-07, rama `aud2/nomina2`, migración 066):**
  - `POST /api/v1/nomina/periodos/:id/cancelacion/rechazo` (`rechazarCancelacionNomina`), con motivo obligatorio. Lo hace
    otra persona con `nomina.aprobar`; quien la pidió recibe 409 `RECHAZO_NO_PERMITIDO` y la retira;
  - la solicitud queda rechazada con su motivo (`resolution_reason`); el periodo sale de la pausa y sigue abierto. La 066
    repite en la base que no la rechaza quien la pidió y que el motivo va solo, y siempre, en una rechazada;
  - la bitácora deja `cancelacion_rechazada`. Quien la pidió recibe el aviso dirigido `nomina.cancelacion_rechazada`, sin
    montos ni el motivo; Nómina productiva muestra en una franja quién la rechazó, cuándo y por qué;
  - pruebas: `nomina-cuatro-ojos.test.js` («AUD-29…» y la base de la 066) y `tests/erp-nomina-cuatro-ojos.e2e.mjs`
    («AUD-29 a AUD-31 en pantalla»).
- **Lo precisa:** AUD-48 (2026-10-07), construida el mismo día (rama `aud3/avisos`, migración 068). Al rechazar,
  autorizar o retirar la solicitud, su aviso queda leído para quienes hoy lo reciben y sale otro con la resolución. El
  aviso dirigido a quien la pidió sigue saliendo.

**AUD-30 [M] · Quién autoriza la cancelación de un periodo**
- **Antes:** autorizaba cualquier persona distinta de quien la pidió, aunque tuviera ajustes en su propia ficha.
- **Decidida por David (2026-10-07):** no autoriza quien tiene ajustes en su propia ficha en ese periodo (se beneficiaría de
  descartarlos); sí quien solo registró ajustes de otras personas. Con la regla apagada, la auditoría deja la excepción.
- **Toca:** AUD-23.
- **Construida (2026-10-07, rama `aud2/nomina2`, sin migración):**
  - quien tiene ajustes del periodo en su propia ficha recibe 409 `SEGREGACION_FUNCIONES` al autorizar, aunque no la haya
    pedido. Se mide con el mismo vínculo que «Nadie registra un ajuste a su propia ficha», los haya registrado quien sea;
  - en pantalla ve «Autorizar cancelación» deshabilitado, con la explicación a la vista, y sí puede rechazarla;
  - con la regla apagada autoriza, y la auditoría deja una sola excepción aunque además la haya pedido;
  - pruebas: `nomina-cuatro-ojos.test.js` (tres «AUD-30…», una con las dos causas a la vez) y
    `tests/erp-nomina-cuatro-ojos.e2e.mjs` («AUD-29 a AUD-31 en pantalla»).

**AUD-31 [O] · Aviso al pedir una cancelación**
- **Antes:** la solicitud solo se veía en la franja de Nómina productiva.
- **Decidida por David (2026-10-07):** aviso en el panel a quienes pueden autorizarla (aprobar nómina), configurable en
  Configuración › Avisos como los demás.
- **Toca:** AUD-23.
- **Construida (2026-10-07, rama `aud2/nomina2`, migración 066):**
  - aviso `nomina.cancelacion_solicitada` («Cancelación de nómina por autorizar») a quienes tienen `nomina.aprobar`, menos
    a quien la pidió, sin montos ni motivo. Le llega también a quien tiene ajustes en su ficha, que puede rechazarla;
  - para dejar fuera a quien la pidió, la 066 agrega `notifications.audience_except_user_id` y `notify` acepta
    `exceptUserId`: esa persona no lo ve, no lo cuenta ni lo marca, aunque Avisos cambie el destinatario;
  - es configurable en Configuración › Avisos (panel y destinatario), como los demás. Su regla la sembraba solo la
    semilla de desarrollo (`semillas/050_destajo.js`); en una instalación real Avisos no lo podía ajustar. Desde AUD-47
    (2026-10-07) la crean `npm run instalar` y la semilla `010_base_erp.js`, desde el catálogo de avisos
    (`src/avisos-catalogo.js`), con `nomina.aprobar` de fábrica;
  - pruebas: `nomina-cuatro-ojos.test.js` («AUD-31…» y la base de la 066), `tests/configuracion-formularios.test.mjs`
    (etiquetas y explicación de la regla) y `tests/erp-nomina-cuatro-ojos.e2e.mjs`, que comprueba en la respuesta y en
    pantalla que quien la pidió no recibe el aviso.
- **Lo precisan:** AUD-47 y AUD-48 (2026-10-07), construidas el mismo día (rama `aud3/avisos`, migración 068). La regla
  existe también en una instalación real. Al resolverse la solicitud, este aviso queda leído para quienes hoy lo reciben,
  y sale otro con la resolución, que deja fuera a quien la pidió y a quien la resolvió: la 068 admite dos personas fuera.

**AUD-32 [M] · «Quien calcula no aprueba» con «Política de nómina»**
- **Antes:** es una regla de separación anterior a AUD-09; quien editaba la política la apagaba sin «Política de nómina».
- **Decidida por David (2026-10-07):** apagarla exige «Política de nómina», como las demás reglas de cuatro ojos.
- **Toca:** AUD-09, AUD-23 y DES-13.
- **Construida (2026-10-07, rama `aud2/nomina2`, sin migración):**
  - apagar «Quien calcula no aprueba» sin «Política de nómina» responde 403 `APAGAR_REGLA_NO_AUTORIZADO` y no guarda nada;
    encenderla no lo exige. En Configuración queda fija, con candado y la explicación;
  - sigue sin valor de fábrica: sin versión guardada cuenta como apagada. La aprobación, el aviso de reglas de cuatro ojos
    apagadas y su auditoría no cambian;
  - pruebas: `nomina-cuatro-ojos.test.js` («AUD-32…»), `tests/configuracion-formularios.test.mjs` («AUD-32…») y el
    recorrido `f3-visibilidad` de `tests/configuracion-browser`.
- **Lo precisan:** AUD-45 y AUD-46 (2026-10-07). AUD-45 confirma que sigue sin valor de fábrica. AUD-46, construida el
  mismo día (rama `aud3/avisos`, sin migración): apagada, aprobar lo que uno calculó o envió a revisión deja la excepción
  en la auditoría, y Nómina productiva la lista entre las reglas de cuatro ojos apagadas.

**AUD-33 [M] · Quien elige la cotización no aprueba la solicitud**
- **Antes:** con AUD-21, quien aprueba compras podía elegir la cotización y aprobar él mismo la solicitud.
- **Decidida por David (2026-10-07):** con «aprobador distinto» encendido, no aprueba la solicitud ni quien la pidió ni
  quien eligió la cotización.
- **Toca:** AUD-21.
- **Construida (2026-10-07, rama `aud2/compras2`, migración 067):**
  - la solicitud guarda quién eligió la cotización (`selected_by`); devolverla a cotización lo borra, y la guarda de la
    base lo repite. Las solicitudes que ya esperaban aprobación lo toman de la bitácora;
  - con «aprobador distinto», aprobarla responde 409 `APROBADOR_DISTINTO` a quien la pidió o eligió su cotización;
    devolver y rechazar no cambian. Con la política apagada, nada cambia;
  - en Compras, «Aprobar» queda deshabilitado con la explicación (`approval_blocked`, calculado en el servidor) y la
    ficha dice quién eligió la cotización;
  - el aviso «por aprobar» sigue llegando a todos los que aprueban, también a quien eligió (AUD-33 no habla de avisos);
  - pruebas: `compras-eleccion.test.js` (4 de AUD-33, con la guarda de la base) y `tests/erp-compras-costos.e2e.mjs`
    («AUD-33…»).
- **Lo precisa:** AUD-51 (2026-10-07), construida el mismo día (rama `aud3/avisos`, migración 068). Con «aprobador
  distinto», el aviso «Solicitud … por aprobar» ya deja fuera a quien la pidió y a quien eligió la cotización.

**AUD-34 [M] · Alcance de «ve lo que aprueba»**
- **Antes:** quien aprueba compras veía precios y totales de todas las solicitudes y OC y también los totales de compras de
  Inteligencia › Inventario.
- **Decidida por David (2026-10-07):** precios y totales en Compras (listas, detalle y aprobación). Los totales de compras
  de Inteligencia siguen pidiendo el permiso de costos: la excepción de DEC-5 se queda en Compras.
- **Toca:** AUD-21 y DEC-5.
- **Construida (2026-10-07, rama `aud2/compras2`, sin migración):**
  - Inteligencia › Inventario recibe el total de cada OC solo con el permiso de costos (`inventarioOrdenes`,
    `dominio/inteligencia-modulos.js`); sin él, la pantalla dice «Restringido». En Compras, quien aprueba los sigue viendo;
  - pruebas: `compras-eleccion.test.js` («AUD-34…») y `tests/erp-compras-costos.e2e.mjs` («AUD-34 y AUD-40…»).

**AUD-35 [M] · Quién fija el costo de referencia**
- **Antes:** exigía configurar Inventarios y el permiso de costos a la vez; ningún rol de fábrica los junta, así que los
  lotes de la carga inicial de Almacén quedaban sin costo.
- **Decidida por David (2026-10-07):** «Pagos y costos» captura el costo de referencia de un artículo, solo ese dato, sin
  editar el resto del artículo.
- **Toca:** AUD-22 y P5.
- **Construida (2026-10-07, rama `aud2/compras2`; la 067 registra el comando):**
  - `POST /api/v1/inventario/articulos/:id/costo-referencia` (`fijarCostoReferencia`) exige `inventario.costos`, no
    configurar. Lleva la `expected_revision` del perfil, la misma de `guardarArticulo` (0 si el artículo no tiene perfil,
    y entonces lo crea), y cambia solo el costo de referencia;
  - deja la bitácora `costo_referencia_fijado`, con el monto solo para quien ve costos; el acuse no lleva el monto;
  - en la web: Inventarios › Compras › «Costos de referencia», y «Cambiar» en el catálogo y en el detalle del artículo;
  - pruebas: `costo-referencia.test.js` (3 de AUD-35), con la pedida: con solo «Pagos y costos» se fija la referencia y
    la carga inicial de Almacén la toma; `tests/erp-compras-costos.e2e.mjs` («AUD-35…»).

**AUD-36 [M] · Costo de referencia en cero**
- **Antes:** la carga inicial dejaba «desconocido» el lote de un artículo con referencia cero, pero la valuación lo valía
  en cero.
- **Decidida por David (2026-10-07):** una referencia cero cuenta como «sin referencia» también en la valuación: el lote
  sale «sin costo», nunca en cero.
- **Toca:** AUD-22.
- **Construida (2026-10-07, rama `aud2/compras2`, migración 067):**
  - el costo congelado de cada movimiento y el costo de cada lote toman la referencia cero como ausente, con los tres
    métodos;
  - el lote sale «Sin costo» en Inventarios, Finanzas, Inteligencia y la exportación del valor, con aviso en su detalle, y
    no suma: se cuenta aparte;
  - el diálogo del costo de referencia y el formulario del artículo dicen que vacío o en cero es «sin referencia»;
  - lo congelado antes de la 067 no se reescribe;
  - pruebas: `costo-referencia.test.js` (2 de AUD-36), `carga-inicial.test.js` y `lecturas-historia.test.js` ajustadas,
    y `tests/erp-compras-costos.e2e.mjs` («AUD-36…»).

**AUD-37 [M] · Orden cancelada en producción y el ingreso**
- **Antes:** con AUD-25, toda orden cancelada salía de ventas, también la cancelada en producción (D27), cuyo cargo sigue
  vigente hasta que Finanzas decide.
- **Decidida por David (2026-10-07):**
  - la excepción de AUD-25 vale para la orden cancelada antes de producción, cuyo cargo queda en cero (R-194, D28);
  - la cancelada en producción cuenta como venta por lo que no se acredite y se muestra aparte como «cancelada en
    producción».
- **Toca:** AUD-25, D27, D28 y R-194.
- **Construida (2026-10-07, rama `aud2/ingreso2`, sin migración):**
  - antes o en producción lo distingue el mismo dato con que la cancelación decide la nota de D28: si la orden tiene
    unidades de producción, dato que ya no cambia después de cancelar;
  - la cancelada antes de producción sigue fuera de ventas, rentabilidad e indicadores en todos los periodos. La cancelada
    en producción cuenta como venta: su cargo en su fecha y cada nota de crédito en la suya. Ventas, saldo y DSO cuentan
    el mismo cargo;
  - en Finanzas › Rentabilidad es una fila con la marca «cancelada en producción el …», y su desglose responde;
  - además se muestra aparte como «canceladas en producción» (cuántas, cargos, notas a la fecha y neto) en Inteligencia ›
    Rentabilidad, Finanzas › Rentabilidad y Dentistas; «canceladas» pasa a «canceladas antes de producción». El panel
    lateral de Dentistas nombra las dos (5c175de);
  - pruebas: `ingreso-canceladas.test.js`, `ingreso-neto-periodos.test.js` (la de D27, reescrita),
    `inteligencia-ingreso-neto.test.js`, `inteligencia-concentracion.test.js` y `tests/erp-ingreso-neto.e2e.mjs`.
- **Lo precisa:** AUD-59 (2026-10-07), construida el mismo día (rama `aud3/cartera`, sin migración). La cancelada antes
  de producción cuyo cargo conserva saldo (un pago aplicado por una persona) sigue fuera de ventas, va aparte en la
  antigüedad de saldos y no entra al DSO. La cancelada en producción no cambia: sigue en su tramo y en el DSO.

**AUD-38 [O] · Costo de las órdenes canceladas**
- **Antes:** el material consumido y el destajo pagado de una orden cancelada salían de Rentabilidad con la orden.
- **Decidida por David (2026-10-07):** Rentabilidad los muestra aparte, en el periodo de la cancelación, como «costo de
  órdenes canceladas».
- **Toca:** AUD-25.
- **Construida (2026-10-07, rama `aud2/ingreso2`, sin migración):**
  - Finanzas › Rentabilidad (recuadro con lista y la misma búsqueda) e Inteligencia › Rentabilidad (bajo «Costo directo y
    margen por orden») muestran aparte, en el periodo de la cancelación, el «costo de órdenes canceladas»;
  - suma el material cargado (consumido, perdido o dado de baja, con el método de costeo) y el destajo (la corrida que
    cuenta, como en la columna Mano de obra). Avisa el material aún en custodia, los movimientos sin costo y el destajo sin
    cálculo;
  - entran las canceladas que no son filas: las de antes de producción y las que no tienen cargo. La cancelada en
    producción con cargo lleva su costo en su fila;
  - cada parte se ve con su permiso (DEC-5), y no entra al costo directo ni al margen;
  - pruebas: `ingreso-canceladas.test.js` (3) y `tests/erp-ingreso-neto.e2e.mjs`;
  - preguntas que dejó: «destajo pagado» y el costo registrado después del periodo de la cancelación (`ERP-PENDIENTES.md`
    §13.6.4). Las decidió David el 2026-10-07 (AUD-58 y AUD-57).
- **Lo precisan:** AUD-57 y AUD-58 (2026-10-07). AUD-58 deja el destajo con la regla de la columna Mano de obra. AUD-57,
  construida el mismo día (rama `aud3/cartera`, sin migración): cada costo cuenta en la fecha en que se registra, y lo
  registrado antes de la cancelación, en la fecha de la cancelación.

**AUD-39 [O] · Órdenes canceladas en el portal de la clínica**
- **Antes:** «Tipos de trabajo» de la vista previa del portal sumaba también órdenes canceladas y no aprobadas.
- **Decidida por David (2026-10-07):** deja fuera las órdenes canceladas.
- **Toca:** AUD-25.
- **Construida (2026-10-07, rama `aud2/ingreso2`, sin migración):**
  - «Tipos de trabajo» de la vista previa del portal deja fuera toda orden cancelada, antes o en producción: sus trabajos,
    sus órdenes y su importe de lista. Las no aprobadas vigentes siguen contando, y la pestaña lo dice;
  - pruebas: `dentistas-portal-tipos.test.js` y `tests/erp-ingreso-neto.e2e.mjs` («Dentistas › portal de la clínica…»).
- **Lo precisa:** AUD-56 (2026-10-07), construida el mismo día (rama `aud3/cartera`, sin migración). «Estado de cuenta
  (resumen)» del portal muestra la cuenta de la clínica: cargos del mes, notas de crédito del mes aparte y saldo.

**AUD-40 [M] · Precios de compra en Cuentas por pagar (R18)**
- **Antes:** Finanzas › Compras y CxP mostraba precios de compra a quien lee Finanzas; la bitácora los ocultaba.
- **Decidida por David (2026-10-07):** quien tiene el permiso de cuentas por pagar ve el precio de lo que paga, en CxP y en
  la bitácora (excepción acotada de DEC-5, como AUD-21); quien solo lee Finanzas, no.
- **Toca:** AUD-03, AUD-21 y DEC-5.
- **Construida (2026-10-07, rama `aud2/compras2` e Inteligencia › Finanzas en 5c175de, sin migración):**
  - Finanzas › Compras y CxP da los precios de compra solo con `finanzas.cxp` o `inventario.costos`, y también lo que sale
    de ellos: valor pedido y recibido, comprometido, recibido sin factura y conciliación. A quien solo lee Finanzas le
    llegan `null` y la pantalla lo explica;
  - Inteligencia › Finanzas hace lo mismo con comprometido, recibido sin factura y por conciliar (5c175de);
  - facturas, pagos, saldos y antigüedad siguen con `finanzas.leer`;
  - la bitácora muestra los precios de compra de solicitudes y OC también con `finanzas.cxp`. La referencia, la carga
    inicial, los lotes, la valuación y el kardex siguen solo con `inventario.costos`;
  - pruebas: `cxp-precios.test.js` (4), `inteligencia-finanzas.test.js` («cuentas por pagar…», con un lector de
    Finanzas), `compras-costos.test.js` y `auditoria-importes.test.js` ajustadas, y `tests/erp-compras-costos.e2e.mjs`
    («AUD-34 y AUD-40…»);
  - pregunta que dejó: si el importe de la factura del proveedor cuenta como precio de compra (`ERP-PENDIENTES.md`
    §13.6.4). David la decidió el 2026-10-07 (AUD-52): no cambia nada.

**AUD-41 [M] · Importe manual en la captura nueva (F3)**
- **Antes:** AUD-27 y AUD-28 conservaban el importe manual de toda la orden en el tablero actual, y la SPEC lo retira.
- **Decidida por David (2026-10-07):** en la captura nueva manda la SPEC (R-102, R-103, R-106 y DEC-CAP-86). AUD-27 y
  AUD-28 valen solo para el tablero actual y se retiran cuando F3 sustituya su aprobación.
- **Construir:** nada ahora; F3.

**AUD-42 [O] · R19 confirmada**
- **Decidida por David (2026-10-07):** se confirma tal cual la interpretación del destajo tras una corrección de ubicación
  (`ERP-PENDIENTES.md` §13.4).

**AUD-43 [O] · R16 confirmada**
- **Decidida por David (2026-10-07):** se confirma tal cual: cambiar el proveedor de una OC deja pendientes sus precios, y
  solo vale el precio nuevo que mande en el mismo cambio quien tiene el permiso de costos.

**AUD-44 [O] · Los avisos abren su pantalla**
- **Antes:** el clic en un aviso solo lo marcaba leído.
- **Decidida por David (2026-10-07):** cada aviso que tiene una pantalla la abre al hacer clic.
- **Construir:** etapa 6.


**Al construir AUD-29 a AUD-40 (2026-10-07, tarde).** Las tandas AUD-21 a AUD-28 y AUD-29 a AUD-40 dejaron 16 preguntas
más (`ERP-PENDIENTES.md` §13.5.5 y §13.6.4). David aceptó las 16 sugerencias el mismo día. AUD-45, AUD-49, AUD-52, AUD-58 y
AUD-60 no cambian nada: confirman lo que hay. Las demás se construyeron el mismo día en tres ramas, ya fusionadas en `dev`
(`aud3/avisos`, con la migración 068; `aud3/cartera` y `aud3/pantallas`); el detalle, las pruebas y lo que quedó abierto
están en `ERP-PENDIENTES.md` §13.7.

**AUD-45 [O] · «Quien calcula no aprueba» sin valor de fábrica**
- **Decidida por David (2026-10-07):** sigue sin valor de fábrica, como en DES-13: el laboratorio la elige al configurar.
  Una vez encendida, apagarla exige «Política de nómina» (AUD-32).

**AUD-46 [M] · Rastro con «Quien calcula no aprueba» apagada**
- **Antes:** si la misma persona calculaba y aprobaba con la regla apagada, la auditoría no dejaba la excepción y Nómina
  productiva no la listaba entre las reglas apagadas.
- **Decidida por David (2026-10-07):** como las otras cinco reglas de cuatro ojos: la auditoría deja la excepción y Nómina
  productiva la lista, con quién, cuándo y por qué.
- **Toca:** AUD-09, AUD-32 y DES-13.
- **Construida (2026-10-07, rama `aud3/avisos`, sin migración):**
  - con la regla apagada, aprobar lo que uno calculó o envió a revisión deja `excepciones_cuatro_ojos` en la auditoría de
    «periodo_aprobado», con la versión de la política que la apagó: quién, cuándo y motivo. Encendida, sigue el 409
    `SEGREGACION_FUNCIONES`;
  - Nómina productiva la nombra en «Reglas de cuatro ojos apagadas», con quién, cuándo, por qué y en qué versión. Sin
    política guardada no se lista: no hay versión a quién atribuirla, y aprobar exige la política;
  - Configuración › Nómina por destajo lo explica en la nota de la política y en la regla;
  - pruebas: `nomina-cuatro-ojos.test.js` (dos «AUD-46…»; la segunda también con quien solo envió a revisión),
    `tests/configuracion-formularios.test.mjs` («AUD-46…») y `tests/erp-nomina-cuatro-ojos.e2e.mjs` («AUD-46 en Nómina
    productiva»). `destajo-correcciones.test.js` y `tests/erp-nomina-correcciones.e2e.mjs` cuentan ahora esta regla entre
    las apagadas de la semilla.

**AUD-47 [M] · Reglas de avisos en una instalación real**
- **Antes:** solo la semilla de desarrollo creaba las reglas de avisos (`notification_rules`); en una instalación real los
  avisos salían igual, pero Configuración › Avisos no podía ajustar ninguno.
- **Decidida por David (2026-10-07):** `npm run instalar` crea las reglas de todos los avisos que emite el código, con el
  comportamiento actual (panel encendido, correo apagado y su audiencia de fábrica). No es un dato del laboratorio: hace
  visible y ajustable lo que ya pasa.
- **Construida (2026-10-07, rama `aud3/avisos`, sin migración):**
  - catálogo `apps/api/src/avisos-catalogo.js`: los 55 tipos de aviso que emite el código, cada uno con su audiencia de
    fábrica, la misma que pasa `notify()`;
  - `npm run instalar` y la semilla `010_base_erp.js` crean con él una regla por tipo: panel encendido, correo apagado (la
    semilla lo enciende en cinco, de EJEMPLO) y la audiencia de fábrica. Los dos avisos dirigidos
    (`nomina.ajustes_descartados` y `nomina.cancelacion_rechazada`) e `inventario.compra`, que el código manda a dos
    permisos, quedan sin audiencia en su regla: cada aviso sigue yendo a la suya. La salida de `instalar` y su entrada
    «laboratorio_instalado» dicen cuántas reglas creó. Desde AUD-61, `inventario.compra` va solo a quien aprueba compras
    y «OC aprobada» tiene su propio tipo: el catálogo tiene 56;
  - Configuración › Notificaciones («Eventos que generan aviso») da nombre a todos los tipos. Los dirigidos y el aviso de
    cuarentena del destajo, que escribe la base, muestran su destinatario fijo en lugar del selector, e
    `inventario.compra` explicaba sus dos audiencias (desde AUD-61, ya no hay nota);
  - una instalación hecha antes no recibe las reglas: `instalar` corre una sola vez. Hoy no hay ninguna real. Desde
    AUD-64, cada `npm run migrar` crea las que falten;
  - pruebas: `tests/avisos-catalogo.test.mjs` (sin base: falla si un aviso no está en el catálogo o cambia de audiencia),
    `avisos-reglas.test.js`, `tests/instalacion-avisos.e2e.mjs` (instalación real; también en el CI),
    `tests/instalacion.e2e.mjs` («AUD-47…», en el navegador) y `tests/configuracion-formularios.test.mjs` («AUD-47…»);
  - las tres preguntas que dejó las decidió David el 2026-10-07: separar `inventario.compra` (AUD-61) y las reglas de una
    instalación anterior (AUD-64), construidas el 2026-10-08; el destinatario de la cuarentena sigue fijo (AUD-63).

**AUD-48 [O] · Aviso de una solicitud de cancelación ya resuelta**
- **Antes:** el aviso «Cancelación de la nómina … solicitada» seguía en los paneles después de resolverse.
- **Decidida por David (2026-10-07):** al autorizar, rechazar o retirar la solicitud, ese aviso queda como leído y sale un
  aviso a la misma audiencia con la resolución (autorizada, rechazada o retirada).
- **Toca:** AUD-29 y AUD-31.
- **Construida (2026-10-07, rama `aud3/avisos`, migración 068):**
  - los avisos «… solicitada» del periodo quedan leídos para quienes hoy los reciben. Es la marca de lectura de cada
    persona, sin tabla nueva: cada quien puede volver a dejarlo «no leído»;
  - sale «La cancelación de NOM-… se autorizó / se rechazó / se retiró» (`nomina.cancelacion_resuelta`) a quienes aprueban
    la nómina, sin quien la pidió ni quien la resolvió, y sin montos ni motivos. Tiene su propia regla, que de fábrica va
    al mismo permiso que la de la solicitud. La 068 permite dejar fuera a dos personas;
  - el aviso dirigido del rechazo (AUD-29) sigue saliendo;
  - pruebas: `nomina-cuatro-ojos.test.js` (tres «AUD-48…») y `tests/erp-nomina-cuatro-ojos.e2e.mjs` («AUD-29 a AUD-31 en
    pantalla», paso 4 bis);
  - sus dos preguntas (si la resolución debe seguir siempre al destinatario de la solicitud y si «leído» debe valer
    también para quien reciba el permiso después) las decidió David el 2026-10-08, sin cambios: AUD-78 y AUD-79. La
    segunda la cambió después AUD-96 (migración 071): el aviso resuelto sale leído también para quien recibe el permiso
    después.

**AUD-49 [O] · Lecturas de valuación para «Pagos y costos»**
- **Decidida por David (2026-10-07):** sin cambios. DEC-5 le da los costos a ese rol, y la valuación ya la ve en Finanzas ›
  Inventario.

**AUD-50 [O] · Aviso de una solicitud de compra por cotizar**
- **Antes:** crear una solicitud de compra no avisaba a nadie.
- **Decidida por David (2026-10-07):** aviso en el panel a quien tiene el permiso de costos: «SOL-… espera cotizaciones»,
  configurable en Configuración › Avisos.
- **Toca:** AUD-21.
- **Construida (2026-10-07, rama `aud3/avisos`, sin migración):**
  - crear una solicitud de compra, a mano o con «Sugerir compra» desde el reorden, avisa a `inventario.costos`: «SOL-…
    espera cotizaciones» (`inventario.solicitud_por_cotizar`). Nombra el artículo, sin precios ni cantidades;
  - se ajusta en Configuración › Notificaciones como los demás;
  - pruebas: `avisos-compras.test.js` (dos «AUD-50…»).

**AUD-51 [O] · Aviso «por aprobar» con «aprobador distinto»**
- **Antes:** el aviso «Solicitud … por aprobar» también le llegaba a quien la pidió y a quien eligió la cotización, que no
  pueden aprobarla.
- **Decidida por David (2026-10-07):** con «aprobador distinto» encendido, el aviso deja fuera a esas dos personas, con el
  mismo mecanismo de AUD-31.
- **Toca:** AUD-33.
- **Construida (2026-10-07, rama `aud3/avisos`, migración 068):**
  - con «aprobador distinto», «Solicitud … por aprobar» deja fuera a quien la pidió y a quien eligió la cotización; si es
    la misma persona, queda fuera una. Con la política apagada llega a todos los que aprueban compras;
  - la 068 agrega la segunda persona fuera (`notifications.audience_except_user_id_2`), y `notify()` acepta
    `exceptUserIds`, hasta dos;
  - los avisos «por aprobar» de una orden de compra no cambiaron con ella;
  - pruebas: `avisos-compras.test.js` (dos «AUD-51…» y la de la base de la 068);
  - la pregunta que dejó (si esos avisos de la orden de compra también dejan fuera a quien la creó o la editó) la resolvió
    AUD-62, construida el 2026-10-08.

**AUD-52 [O] · Importe de la factura del proveedor**
- **Decidida por David (2026-10-07):** importe, saldos, pagos y antigüedad de las facturas de proveedor siguen visibles con
  `finanzas.leer`, porque son la deuda del laboratorio. AUD-40 restringe el precio unitario de compra.

**AUD-53 [O] · Dónde entra «Pagos y costos»**
- **Antes:** quien solo tenía ese rol entraba por Inventarios › Compras, el primer módulo de la barra.
- **Decidida por David (2026-10-07):** abre en Finanzas › Nómina productiva. La barra no cambia de orden para nadie.
- **Construida (2026-10-07, rama `aud3/pantallas`, sin migración):**
  - `pantallaInicio` (`apps/web/src/lib/orderConfig.js`) decide la entrada con los permisos de la sesión, no con el nombre
    del rol. Si el primer módulo visible es Inventarios solo por el permiso de costos (sin `inventario.leer`) y la sesión
    tiene `nomina.leer`, abre Finanzas › Nómina productiva. Si no, abre el primer módulo visible, como antes;
  - es también adonde se vuelve cuando el módulo pedido no es visible («Mi cuenta › Volver» y, desde AUD-66, «← Inicio»);
  - pruebas: `tests/erp-pantallas-aud53-55.e2e.mjs` («AUD-53…»).

**AUD-54 [O] · Enlaces hacia pestañas de Inventarios**
- **Antes:** algunos botones de otros módulos llevaban a pestañas de Inventarios que «Pagos y costos» no ve, y caía en
  Compras sin explicación.
- **Decidida por David (2026-10-07):** esos botones se ocultan a quien no tiene «consultar inventario».
- **Construida (2026-10-07, rama `aud3/pantallas`, sin migración):**
  - sin `inventario.leer` ya no se muestran:
    - «Inventarios» en los materiales del detalle de una orden (Órdenes › Detalle completo y Producción › Detalle de
      orden) y «Ver kardex y lotes en Inventarios» en el detalle de partida, que llevan a Consumo por UP;
    - «Ver en Inventarios», «Ver reorden» y «Ver proveedores» en Inteligencia › Inventario/Compras;
    - «Ir a Inventarios» en las alertas de materiales faltantes y de SKU bajo reorden de Inteligencia › Hoy;
  - los botones hacia Compras no cambiaron con ella. Desde AUD-65 la regla es `puedeAbrir`
    (`apps/web/src/lib/orderConfig.js`), que sustituye a `mostrarEnlaceInventarios`, y los botones hacia Compras y Valor
    siguen también los permisos de su pestaña;
  - pruebas: `tests/erp-pantallas-aud53-55.e2e.mjs` («AUD-54…» y «AUD-54 y AUD-65 · Inteligencia…»);
  - la pregunta que dejó (si un enlace hacia una pestaña de Inventarios debe seguir también los permisos de esa pestaña)
    la resolvió AUD-65, construida el 2026-10-08.

**AUD-55 [O] · «Aprobar orden» con un precio faltante, sin la economía**
- **Antes:** el botón estaba habilitado y el rechazo sugería un importe manual que esa persona no puede capturar (AUD-28).
- **Decidida por David (2026-10-07):** el botón se deshabilita con la explicación «Falta el precio de <concepto>: lo aprueba
  quien ve la economía (importe manual) o se agrega a la lista». El rechazo del servidor dice lo mismo.
- **Toca:** AUD-28.
- **Construida (2026-10-07, rama `aud3/pantallas`, sin migración; corrección de la revisión, 7ea0bd6):**
  - en la revisión de la orden, «Aprobar orden» queda deshabilitado y la explicación se ve justo encima de los botones,
    también en `aria-describedby`. Si faltan varios precios, nombra todos los conceptos con su trabajo. «Requiere
    corrección» sigue disponible;
  - si el precio se retira mientras se revisa, el rechazo vuelve a leer la cotización y el botón queda deshabilitado en el
    mismo diálogo;
  - el rechazo `PRECIOS_PENDIENTES` da ese mismo texto a quien no ve la economía; quien la ve conserva «sin precio de
    lista para: …»;
  - pruebas: `orden-aprobar-sin-economia.test.js` (2) y `tests/erp-pantallas-aud53-55.e2e.mjs` («AUD-55…»).
    `tests/erp-precio-aprobacion.e2e.mjs` espera el texto nuevo y el botón deshabilitado para Coordinación.

**AUD-56 [M] · «Cargos del mes» en el portal de la clínica**
- **Antes:** desde AUD-25 era el ingreso neto del mes y podía salir negativo.
- **Decidida por David (2026-10-07):** la clínica ve su cuenta, no el ingreso del laboratorio: los cargos del mes, las notas
  de crédito del mes aparte y el saldo. Nunca un neto negativo.
- **Toca:** AUD-25 y AUD-39.
- **Construida (2026-10-07, rama `aud3/cartera`, sin migración):**
  - `cuentaDeCliente` (`modulos/dentistas.js`) da dos cifras: `cargos_mes`, los cargos emitidos al cliente en el mes, con
    los de órdenes canceladas y sin restar notas; y `notas_credito_mes`, las notas registradas en el mes (fecha del
    laboratorio);
  - en la vista previa del portal, «Estado de cuenta (resumen)» muestra Cargos del mes, Notas de crédito del mes, Saldo
    pendiente con el laboratorio y Límite de crédito. El detalle del estado de cuenta de Dentistas agrega «Notas de
    crédito del mes», con las mismas cifras;
  - la facturación del año y la histórica siguen con el ingreso neto (AUD-25);
  - pruebas: `dentistas-portal-cuenta.test.js` (2) y `tests/erp-ingreso-cartera.e2e.mjs` («Dentistas…», también en
    Firefox).

**AUD-57 [M] · Costo de una orden cancelada registrado después**
- **Antes:** se sumaba al periodo de la cancelación (AUD-38) y cambiaba una cifra ya informada.
- **Decidida por David (2026-10-07):** cuenta en la fecha en que se registra, en el «costo de órdenes canceladas» de ese
  periodo, como las notas de crédito (AUD-25).
- **Toca:** AUD-38.
- **Construida (2026-10-07, rama `aud3/cartera`, sin migración):**
  - en el «costo de órdenes canceladas», cada costo cuenta en la fecha en que se registra: el material, en la de su
    consumo, corrección, pérdida o baja; el destajo, en la del registro de la participación, con la regla de Mano de obra
    (AUD-58). Lo registrado antes de la cancelación cuenta en la fecha de la cancelación. Así un periodo ya informado no
    cambia;
  - una orden cancelada en un periodo anterior entra con lo que se le registró en el periodo (`cancelada_antes_del_periodo`
    en cada fila y `canceladas_antes_del_periodo` en el resumen);
  - Finanzas › Rentabilidad e Inteligencia › Rentabilidad lo explican (29c5fac);
  - pruebas: `ingreso-costo-registro.test.js` (2) y `tests/erp-ingreso-cartera.e2e.mjs` («Finanzas › Rentabilidad…»);
  - las dos preguntas que dejó (el destajo cuyo monto se conoce al calcular la nómina y lo que se le registra después a
    una cancelada en producción con cargo) las resolvió AUD-70, construida el 2026-10-08.

**AUD-58 [O] · Destajo en el costo de órdenes canceladas**
- **Decidida por David (2026-10-07):** sin cambios: la misma regla de mano de obra que Rentabilidad, para que las cifras
  cuadren.

**AUD-59 [M] · Cancelada antes de producción con un pago aplicado por una persona**
- **Antes:** D28 no pone la nota y cobranza decide (FIN-04). La orden salía de ventas, pero su saldo contaba en la
  antigüedad y en el DSO como cualquier otro.
- **Decidida por David (2026-10-07):** sigue fuera de ventas. En la antigüedad de saldos aparece aparte, como «orden
  cancelada · por decidir», y no entra al DSO hasta que cobranza resuelva.
- **Toca:** AUD-25, AUD-37, D28 y FIN-04.
- **Construida (2026-10-07, rama `aud3/cartera`, sin migración; prueba reforzada en la revisión, c964b36):**
  - la antigüedad de Finanzas (Aging por vencimiento, Resumen y panel lateral) y la de Inteligencia › Finanzas muestran
    aparte «Orden cancelada · por decidir»: el saldo de los cargos de órdenes canceladas antes de producción. Saldo total
    = tramos + por decidir, también por cliente;
  - el DSO de Inteligencia la deja fuera del numerador, evaluada a cada corte; su fórmula y sus hechos lo dicen (29c5fac);
  - sale de «por decidir» cuando su saldo llega a cero (nota de crédito o pago);
  - sigue fuera de ventas, y el saldo por cobrar la sigue contando; el vencido también, hasta AUD-68. La cancelada en
    producción no es «por decidir»: sigue en su tramo y en el DSO;
  - pruebas: `ingreso-por-decidir.test.js` (2), `ingreso-canceladas.test.js` (la cancelada en producción no queda por
    decidir) y `tests/erp-ingreso-cartera.e2e.mjs` («Finanzas e Inteligencia…»);
  - las preguntas que dejó las resolvieron AUD-67 (el DSO de cortes pasados), AUD-68 (los vencidos y la alerta «Cartera
    vencida») y AUD-69 («se cobra» o «se acredita»), construidas el 2026-10-08.

**AUD-60 [O] · Confirmaciones de AUD-21, AUD-22 y AUD-25**
- **Decidida por David (2026-10-07):** se confirman tal cual:
  - las lecturas de Compras no se abrieron a quien solo consulta el inventario;
  - en la carga inicial, una línea sin costo toma la referencia también si la carga quien tiene costos;
  - en el comparador de Inteligencia, las notas cuentan por día completo, como los cargos;
  - «canceladas» va en el periodo de la cancelación y solo cuenta órdenes con cargo;
  - el promedio por orden de Dentistas usa las órdenes del periodo.


**Al construir AUD-46 a AUD-59 (2026-10-07, noche).** La tercera tanda dejó preguntas nuevas (`ERP-PENDIENTES.md` §13.7.4).
David aceptó las 10 sugerencias el mismo día. AUD-63 no cambia nada. Las demás se construyeron el 2026-10-08 en tres ramas,
ya fusionadas en `dev` (`aud4/avisos2`; `aud4/cartera2`, con la migración 069; y `aud4/pantallas2`); el detalle, las
pruebas y lo que quedó abierto están en `ERP-PENDIENTES.md` §13.8.

**AUD-61 [O] · Dos avisos de compras con su propia regla**
- **Antes:** la regla «inventario.compra» controlaba a la vez «… por aprobar» (a quien aprueba compras) y «OC aprobada» (a
  quien compra); al elegirle un destinatario, los dos avisos iban a ese permiso.
- **Decidida por David (2026-10-07):** dos tipos de aviso, cada uno con su regla: «Compra por aprobar» a quien aprueba
  compras y «OC aprobada» a quien compra.
- **Toca:** AUD-47 y AUD-51.
- **Construida (2026-10-08, rama `aud4/avisos2`, sin migración):**
  - «Compra por aprobar» conserva el código `inventario.compra` (la solicitud y la orden de compra por aprobar) y su
    audiencia de fábrica es `inventario.aprobar_compras`. «OC aprobada» es el tipo nuevo `inventario.oc_aprobada`, para
    `inventario.comprar`. El catálogo tiene 56 tipos;
  - cada uno tiene su regla y su etiqueta en Configuración › Notificaciones: «Compra por aprobar (solicitud u orden de
    compra)» y «OC aprobada, lista para enviarse al proveedor». Ya no hay nota de las dos audiencias;
  - una regla de `inventario.compra` que el laboratorio ya ajustó sigue valiendo para «Compra por aprobar». La de una
    base anterior, sin destinatario («Predeterminado del módulo»), lo sigue mandando solo a quien aprueba compras. «OC
    aprobada» recibe su regla de fábrica al actualizar (AUD-64);
  - pruebas: `avisos-compras.test.js` (tres «AUD-61…», una «en una base anterior»), `compras-aprobacion.test.js`
    («AUD-61…»), `tests/avisos-catalogo.test.mjs`, `tests/instalacion-avisos.e2e.mjs`, `tests/instalacion.e2e.mjs` y
    `tests/configuracion-formularios.test.mjs`.

**AUD-62 [O] · «OC por aprobar» con «aprobador distinto»**
- **Antes:** el aviso de una orden de compra por aprobar le llegaba a quien la creó o la editó, aunque no pudiera aprobarla.
- **Decidida por David (2026-10-07):** igual que AUD-51: con «aprobador distinto», no le llega a quien creó o editó esa OC.
- **Toca:** AUD-33 y AUD-51.
- **Construida (2026-10-08, rama `aud4/avisos2`, sin migración):**
  - los tres avisos «OC-… por aprobar» salen de `avisarOcPorAprobar`: al crear la OC con precios, al editarla con un
    cambio relevante y al completar sus precios;
  - con «aprobador distinto», dejan fuera a quien creó la OC y a quien hizo su último cambio relevante (`edited_by`): las
    mismas personas que `aprobarOrdenCompra` rechaza con 409 `APROBADOR_DISTINTO`. Usa las dos personas fuera de la 068;
  - con la política apagada llega, como antes, a todos los que aprueban compras. Los avisos anteriores de la misma OC no
    cambiaban; desde AUD-77 (2026-10-08), cada «OC-… por aprobar» nuevo los deja leídos para todos;
  - pruebas: `avisos-compras.test.js` (dos «AUD-62…»).

**AUD-63 [O] · Destinatario del aviso de cuarentena del destajo**
- **Decidida por David (2026-10-07):** se queda fijo en «Destajo · Registrar», que es quien puede resolver la cuarentena;
  su regla solo lo enciende o lo apaga.

**AUD-64 [M] · Reglas de aviso que faltan al actualizar**
- **Antes:** solo `npm run instalar` creaba las reglas de fábrica (AUD-47); una instalación anterior, o una que se
  actualice después de que el código agregue un aviso, no recibía las que le faltan.
- **Decidida por David (2026-10-07):** cada actualización crea las reglas que falten según el catálogo, con el
  comportamiento de fábrica, y nunca toca las que el laboratorio ya ajustó.
- **Toca:** AUD-47.
- **Construida (2026-10-08, rama `aud4/avisos2`, sin migración):**
  - `npm run migrar` (y `npm run erp:migrate`) crea las reglas de aviso que falten según el catálogo, con el
    comportamiento de fábrica, y nunca toca las existentes, ajustadas o no. Lo hace en la misma transacción, después de
    aplicar las migraciones. Es idempotente. Una base sin laboratorio no recibe nada;
  - si crea alguna, lo dice en su salida y deja «reglas_aviso_creadas» en la bitácora, con los tipos. La entrada se
    atribuye al primer administrador (en una base de desarrollo sembrada, a quien administra accesos), con el dueño de la
    base como ejecutor. Si no hay a quién atribuirla, la actualización falla y no aplica nada;
  - pruebas: `avisos-reglas.test.js` («AUD-64…») y `tests/instalacion-avisos.e2e.mjs` («AUD-64 en una instalación
    real…»).

**AUD-65 [O] · Botones hacia pestañas que la persona no puede abrir**
- **Antes:** AUD-54 cubría solo los botones hacia pestañas de Inventarios para quien no consulta el inventario; quedaban
  botones hacia Compras o Valor que llevaban a otra pestaña.
- **Decidida por David (2026-10-07):** regla general: un botón que lleva a otra pestaña solo se muestra si la persona puede
  abrir esa pestaña.
- **Toca:** AUD-54.
- **Construida (2026-10-08, rama `aud4/pantallas2`, sin migración):**
  - regla central en `apps/web/src/lib/orderConfig.js`: `BASE_PESTANAS` y `PERMISO_PESTANA` (las reglas que cada página
    tenía copiadas: Inventarios, Finanzas, Producción › Destajo y Logística › Caja), `pestanaVisible` y
    `puedeAbrir(módulo, pestaña, can)`, que exige además ver el módulo (`canSeeModule`). Sustituye a
    `mostrarEnlaceInventarios` (AUD-54);
  - las barras de esas cuatro páginas se filtran con ella, y `navegarA` no abre un destino que no se puede abrir;
  - ya no se muestran a quien no puede abrir su destino, entre otros: «Ver compras» y «Ver en Inventarios» (Valor) de
    Inteligencia; «Compras en Inventarios» de Finanzas; «Ver tablero de producción» y «Ver en producción» de Órdenes;
    «Ir a Finanzas · Activos y reposición» de Equipos; el «Ir a …» de las alertas de Hoy («Ir a Finanzas» de la cartera
    vencida abre el Resumen); «Abrir Finanzas · Rentabilidad» y «Abrir Finanzas · Compras y CxP» de Inteligencia; y los
    botones internos hacia Valor, Compras, Recepción y Caja. La barra ejecutiva y la etiqueta del módulo afectado en
    Configuración quedan sin enlace;
  - pruebas: `tests/navegacion-pestanas.test.mjs` (8, sin base) y `tests/erp-pantallas-aud65-66.e2e.mjs` (tres
    «AUD-65…», también en Firefox).

**AUD-66 [O] · Botón «← Órdenes» para quien no ve Órdenes**
- **Anulada por David el 2026-12-05** (auditoría de UX, A5): ya no hay botón de volver; el logo lleva al inicio de cada perfil. Ver ERP-GUIA-MODULOS, «Navegación de la barra principal».
- **Decidida por David (2026-10-07):** para quien no ve Órdenes, el botón dice «← Inicio» y lleva a su pantalla de inicio;
  si ya está ahí, no aparece.
- **Toca:** AUD-53.
- **Construida (2026-10-08, rama `aud4/pantallas2`, sin migración):**
  - `botonVolver` (`apps/web/src/lib/orderConfig.js`) y la prop `volver(pestaña)` en cada módulo. Quien ve Órdenes ve
    «← Órdenes», como antes; quien no, «← Inicio» hacia su pantalla de inicio (la de AUD-53 o el primer módulo de su
    barra), y ningún botón en ella;
  - si la pantalla de inicio es una pestaña (Finanzas › Nómina productiva), desde otra pestaña de Finanzas el botón lleva
    a ella; si es un módulo, no aparece en ninguna de sus pestañas. «Mi cuenta › Volver» va a la pantalla de inicio y no
    aparece si la sesión no ve ningún módulo;
  - pruebas: `tests/navegacion-pestanas.test.mjs` (`botonVolver` y el botón dibujado en los ocho módulos) y
    `tests/erp-pantallas-aud65-66.e2e.mjs` («AUD-66…», solo «Pagos y costos», también en Firefox).

**AUD-67 [M] · DSO de cortes pasados**
- **Antes:** en el comparador y en periodos pasados, el saldo de una orden cancelada antes de producción después del corte
  contaba en el numerador, mientras su venta ya había salido del denominador (R-194): el DSO se inflaba.
- **Decidida por David (2026-10-07):** como AUD-25, en todos los periodos: en cualquier corte, esa orden queda fuera del
  saldo y de la venta del DSO.
- **Toca:** AUD-25, AUD-59 y R-194.
- **Construida (2026-10-08, rama `aud4/cartera2`, sin migración):**
  - el DSO de Inteligencia saca del saldo, en cualquier corte (el de hoy y el del comparador), los cargos de las órdenes
    que hoy están canceladas antes de producción, aunque se cancelaran después de ese corte (`fueraDelDso`). Su venta ya
    salía de todos los periodos (R-194, AUD-25);
  - vuelven al saldo desde que cobranza decide «se cobra» (AUD-69). La venta no volvía; desde AUD-71 (2026-10-08) entra
    al denominador desde el día de la decisión. La fórmula, los hechos y la cobertura del indicador lo explican;
  - pruebas: `ingreso-dso-cortes.test.js` (2: el caso del verificador y la cancelada con nota automática, D28).

**AUD-68 [M] · Vencidos y «por decidir»**
- **Antes:** con AUD-59, lo «por decidir» salía aparte en la antigüedad y del DSO, pero los vencidos lo seguían contando.
- **Decidida por David (2026-10-07):** sale de todos los vencidos (contadores, Resumen, Cuentas por cobrar, KPI «Saldo
  vencido» y alerta «Cartera vencida») y se muestra aparte.
- **Toca:** AUD-59.
- **Construida (2026-10-08, rama `aud4/cartera2`, sin migración):**
  - lo por decidir sale de los vencidos de Finanzas (contadores e insignia de Aging, Resumen, Cuentas por cobrar con su
    lista, su cuenta y el filtro de cargos, estado de cuenta «A hoy», cobranza y aviso «Saldo vencido») y de Inteligencia
    (indicador «Saldo vencido», alerta «Cartera vencida» con su hoja «Antigüedad de mora» y top de clientes);
  - se muestra aparte: «por decidir $…» por cliente, el filtro «Orden cancelada · por decidir» y su parte vencida en el
    Resumen, el indicador y la alerta; desde da46d98, también en el panel lateral de Finanzas, Cobranza y Estados de
    cuenta. Vencido de antes = vencido + parte vencida por decidir;
  - pruebas: `finanzas-vencidos-por-decidir.test.js` (2), `inteligencia.test.js` y `tests/erp-cartera-decision.e2e.mjs`
    (también en Firefox);
  - Dentistas y la política «Bloquear aprobación con saldo vencido» lo seguían contando. Los decidieron AUD-73 y AUD-72
    y se construyeron el 2026-10-08 (`ERP-PENDIENTES.md` §13.9).

**AUD-69 [M] · Decisión de cobranza sobre una cancelada «por decidir»**
- **Antes:** no había forma de registrar lo que cobranza decide sobre ese saldo.
- **Decidida por David (2026-10-07):** cobranza registra la decisión con motivo:
  - «se cobra»: el saldo vuelve a los tramos y al DSO desde ese día;
  - «se acredita»: nota de crédito por el saldo;
  - quién, cuándo y por qué quedan en la bitácora; la devolución de dinero sigue fuera (FIN-04).
- **Toca:** AUD-59, D28 y FIN-04.
- **Construida (2026-10-08, rama `aud4/cartera2`, migración 069):**
  - tabla `collection_decisions`, que no se edita ni se borra. La base repite las reglas: solo el comando, solo una orden
    cancelada antes de producción, «se cobra» por todo el saldo y una sola vez, y «se acredita» solo sobre un cargo que
    sigue por decidir y con su nota de crédito de la misma operación (estas dos últimas, desde la revisión, 645b382). En
    su rama era la 070; entró en `dev` como 069 (da46d98);
  - comando `POST /api/v1/finanzas/cargos/:id/decision` (`registrarDecisionCobranza`): `finanzas.cobranza`, idempotente,
    con la revisión de la cuenta y motivo obligatorio;
  - «se cobra»: el saldo vuelve a su tramo, a los vencidos y al DSO desde ese instante, sin cambiar el cargo. «Se
    acredita»: nota de crédito por todo el saldo. La devolución no se hace (FIN-04); un reverso posterior deja el saldo
    otra vez por decidir. La bitácora registra quién, cuándo y por qué;
  - «Decidir» está en Finanzas › Aging por vencimiento y en Cuentas por cobrar, solo para quien gestiona la cobranza;
  - pruebas: `finanzas-decision-cobranza.test.js` (4) y `tests/erp-cartera-decision.e2e.mjs` (también en Firefox);
  - sus preguntas (la venta con «se cobra», el permiso de «se acredita», corregir un «se cobra» y el aviso al decidir) las
    decidieron AUD-71, AUD-74, AUD-81 y AUD-80. Desde la 070 (AUD-81), «se cobra» admite una por cargo y ronda: después
    de revertirla, cobranza decide otra vez.

**AUD-70 [M] · Costos que se conocen después**
- **Antes:** el destajo de una cancelada calculado después de informado el periodo de la cancelación lo cambiaba, y lo
  registrado después a una cancelada en producción se sumaba a su fila del periodo de su cargo.
- **Decidida por David (2026-10-07):** regla única de AUD-57: todo costo de una orden cancelada cuenta en la fecha en que se
  conoce, como línea aparte de ese periodo. Ningún periodo informado cambia.
- **Toca:** AUD-37, AUD-38, AUD-57 y AUD-58.
- **Construida (2026-10-08, rama `aud4/cartera2`, sin migración):**
  - el destajo de una orden cancelada cuenta cuando se calcula la nómina, y un recálculo cuenta su diferencia en su propio
    periodo; el periodo de la cancelación sigue mostrando la participación como pendiente;
  - la cancelada en producción con cargo es una fila con el costo que se conocía al cancelarse. Lo de después va a «Costo
    posterior de órdenes canceladas en producción» del periodo en que se conoce, en Finanzas › Rentabilidad y en
    Inteligencia › Rentabilidad, y el desglose lo marca;
  - pruebas: `ingreso-costo-posterior.test.js` (2) y `tests/erp-ingreso-posterior.e2e.mjs` (1, también en Firefox).


**Al construir AUD-61 a AUD-70 (2026-10-08).** La cuarta tanda dejó preguntas nuevas (`ERP-PENDIENTES.md` §13.8). David
aceptó las 12 sugerencias el mismo día. AUD-78, AUD-79, AUD-80 y AUD-82 no cambian nada; las demás se construyeron el
2026-10-08 en una tanda propia (`ERP-PENDIENTES.md` §13.9).

**AUD-71 [M] · «Se cobra» y la venta**
- **Antes:** con «se cobra», el saldo volvía al DSO desde ese día, pero la venta de la orden seguía fuera en todos los
  periodos (R-194): el DSO contaba un saldo sin su venta.
- **Decidida por David (2026-10-08):** lo que se decide cobrar es venta desde el día de la decisión, en ese periodo y sin
  tocar los anteriores. El DSO cuenta saldo y venta juntos, como pide AUD-67.
- **Toca:** AUD-25, AUD-67, AUD-69 y R-194.
- **Construida (2026-10-08, rama `aud5/cobranza`, migración 070):**
  - `movimientosIngreso` (`dominio/ingreso-neto.js`) suma lo decidido «se cobra» (el saldo al decidir) en la fecha de la
    decisión, y la reversión (AUD-81) lo resta en la suya. Ningún periodo anterior cambia. El cargo y las notas de la
    cancelada siguen fuera de ventas (R-194);
  - va aparte de las ventas normales, como «Cancelada · se cobra (decisión de cobranza)», en Finanzas › Rentabilidad,
    Inteligencia › Rentabilidad y Dentistas › Estadísticas (este último, desde dba65ee). Los hechos lo nombran «Decisión
    «se cobra»» o «Reversión de «se cobra»», no «Nota de crédito»;
  - el DSO cuenta saldo y venta juntos desde la decisión. La frescura de Finanzas en Inteligencia cuenta las decisiones y
    sus reversiones (8664165);
  - pruebas: `ingreso-se-cobra.test.js` (2), `ingreso-dso-cortes.test.js`, `ingreso-neto-periodos.test.js` y
    `tests/erp-cartera-reversion.e2e.mjs` («AUD-71…», también en Firefox).
  - una nota de crédito o un reverso de pago posterior a la «se cobra» cambia el saldo, pero no la venta decidida. David
    decidió en AUD-83 que también mueva la venta, en su fecha (construida el 2026-10-08, rama `aud6/cobranza2`;
    `ERP-PENDIENTES.md` §13.10).

**AUD-72 [M] · «Bloquear con vencido» y «por decidir»**
- **Antes:** un cargo «por decidir» vencido contaba para la política de crédito que bloquea aprobaciones.
- **Decidida por David (2026-10-08):** lo «por decidir» no bloquea aprobaciones ni cuenta como vencido en la cotización,
  como en AUD-68.
- **Toca:** AUD-68.
- **Construida (2026-10-08, rama `aud5/vencidos`, sin migración):**
  - la política «Bloquear aprobación con saldo vencido» (409 `CLIENTE_CON_VENCIDO`) y los cargos vencidos de la cotización
    de aprobación (`overdue_charges`) usan `porDecidir`, el mismo criterio de Finanzas (`modulos/tablero-ordenes.js`): lo
    por decidir no cuenta ni bloquea;
  - cualquier otro cargo vencido sigue bloqueando, también una nota de cargo o una orden cancelada en producción. Con «se
    cobra», el cargo vuelve a contar y a bloquear desde la decisión;
  - Configuración › Finanzas › Política de crédito lo dice: «No cuenta el saldo de una orden cancelada que cobranza aún no
    decide» (dba65ee). La revisión de la orden no lo menciona aparte;
  - pruebas: `vencidos-aprobacion.test.js` (3).

**AUD-73 [M] · Dentistas y «por decidir»**
- **Antes:** Dentistas seguía contando lo «por decidir» como vencido (economía por clínica, alerta «Saldo vencido con el
  laboratorio», estado de cobro y estado de cuenta).
- **Decidida por David (2026-10-08):** sale de los vencidos y de la alerta de Dentistas y se muestra aparte. En el portal,
  la clínica lo ve dentro de su saldo como «en revisión», no como vencido.
- **Toca:** AUD-56 y AUD-68.
- **Construida (2026-10-08, rama `aud5/vencidos`, sin migración):**
  - `CARGOS_SQL` (`dominio/crm.js`) marca `por_decidir` con `porDecidir`. La ficha, el directorio y el estado de cuenta de
    cada clínica dan el vencido, los cargos vencidos y el estado de cobro sin lo por decidir, y lo informan aparte
    (`por_decidir`, todo su saldo, vencido o no). Un saldo que solo es por decidir queda «Pendiente»;
  - el Resumen, el panel lateral y el estado de cuenta del laboratorio dan aparte su parte vencida
    (`vencido_por_decidir`): vencido + vencido por decidir = el vencido de antes. El cargo tiene su propio estado, «Por
    decidir»;
  - en la vista previa del portal es `saldo_en_revision`: «incluye $… en revisión» en el saldo y en la alerta «Saldo
    pendiente con el laboratorio», y «en revisión» bajo el saldo de la orden cancelada. Ni el vencido ni la alerta «Saldo
    vencido con el laboratorio» lo cuentan. Solo con permiso de economía;
  - pruebas: `vencidos-dentistas.test.js` (2, también con lo por decidir que aún no vence) y
    `tests/erp-vencidos-dentistas.e2e.mjs` (2, también en Firefox).

**AUD-74 [O] · Quién puede acreditar**
- **Antes:** «se acredita» emitía la nota de crédito con solo el permiso de cobranza.
- **Decidida por David (2026-10-08):** «se acredita» exige cobranza y facturar; «se cobra» sigue solo con cobranza.
- **Toca:** AUD-69.
- **Construida (2026-10-08, rama `aud5/cobranza`, sin migración propia):**
  - `POST /api/v1/finanzas/cargos/:id/decision` con «se acredita» exige `finanzas.cobranza` y `finanzas.facturar`. Sin
    facturar responde 403 antes de reservar la clave, y no escribe nada;
  - `GET /finanzas/aging` da `puede_acreditar`. En el diálogo, «Se acredita» queda deshabilitada con la explicación a la
    vista; «Se cobra» sigue disponible;
  - pruebas: `finanzas-decision-acreditar.test.js` (2) y `tests/erp-cartera-reversion.e2e.mjs` («AUD-74…», también en
    Firefox).

**AUD-75 [O] · «Estado de cuenta» desde la ficha del doctor**
- **Antes:** el botón llevaba a Finanzas en su Resumen.
- **Decidida por David (2026-10-08):** abre Finanzas › Estados de cuenta filtrado por la clínica del doctor; si trabaja con
  varias, primero aparece la lista para elegir.
- **Construida (2026-10-08, rama `aud5/pantallas3`, sin migración):**
  - «Estado de cuenta» del pie de la ficha del doctor abre Finanzas › Estados de cuenta con el cliente ya seleccionado: su
    vínculo activo (la clínica o, si es independiente, su cuenta propia);
  - con varios vínculos activos aparece primero la lista («Elige la clínica», o «Elige la clínica o la cuenta propia»), y
    nada se abre hasta elegir;
  - sin vínculo activo el botón no aparece, y sin permiso para esa pestaña tampoco (AUD-65). «Ir a Finanzas» de la sección
    «Estado de cuenta (resumen)» no cambia;
  - Estados de cuenta muestra en su selector un cliente recibido sin movimientos, y lo conserva;
  - pruebas: `tests/erp-pantallas-aud75-76.e2e.mjs` (3 de AUD-75, también en Firefox);
  - por confirmar con David: que la cuenta propia cuente como cuenta del doctor y que, sin vínculo activo, el botón ya no
    aparezca (antes llevaba al Resumen).

**AUD-76 [O] · Solo «aprobar compras»**
- **Antes:** quien solo tenía el permiso de aprobar compras no veía Inventarios.
- **Decidida por David (2026-10-08):** con solo ese permiso abre Inventarios con la pestaña Compras, como «Pagos y
  costos» (regla de AUD-65). Hoy no afecta a ningún rol de fábrica.
- **Construida (2026-10-08, rama `aud5/pantallas3`, sin migración):**
  - `MODULES.read` de Inventarios (`apps/web/src/lib/orderConfig.js`) incluye los tres permisos de la pestaña Compras
    (comprar, costos y aprobar compras). Con solo aprobar compras, o solo comprar, Inventarios aparece con solo Compras y
    nada más se abre. Ningún rol de fábrica cambia;
  - incluye comprar porque la regla aprobada es «si la persona puede abrir la pestaña Compras». Deja sin efecto, para los
    dos permisos, la frase del 2026-10-07 de `ERP-PENDIENTES.md` §13.5.5;
  - el encabezado dice «Solo Compras: cotizaciones y precios» a quien ve los precios de compra, y «Solo Compras» a quien
    solo compra (AUD-03). La tarjeta lateral menciona la captura de precios solo con `inventario.costos` (dba65ee);
  - pruebas: `tests/navegacion-aud76.test.mjs` (5, sin pilas, en `npm test`) y `tests/erp-pantallas-aud75-76.e2e.mjs` (1,
    también en Firefox);
  - queda abierto: quien solo aprueba no ve las evidencias de la OC (regla de adjuntos de `modulos/inventarios.js`).

**AUD-77 [O] · Avisos viejos de la misma orden de compra**
- **Antes:** un «OC-… por aprobar» anterior seguía sin leer para quien después editaba la OC y ya no podía aprobarla.
- **Decidida por David (2026-10-08):** cada «OC-… por aprobar» nuevo marca leídos los anteriores de esa OC, para todos, como
  en AUD-48.
- **Toca:** AUD-48 y AUD-62.
- **Construida (2026-10-08, rama `aud5/pantallas3`, sin migración):**
  - `avisarOcPorAprobar` (`modulos/inventarios/abastecimiento.js`) llama a `marcarLeidoParaTodos` antes de registrar cada
    «OC-… por aprobar»: al crear la OC con precios, al editarla con un cambio relevante y al completar sus precios;
  - los anteriores de esa OC quedan leídos para quien hoy los recibe, y el nuevo nace sin leer. Como en AUD-48, también
    cuando la regla «Compra por aprobar» no registra el nuevo;
  - no se tocan: una edición sin cambio relevante, los avisos de otra OC, los de solicitudes ni «precios por capturar»;
  - pruebas: `avisos-oc-anteriores.test.js` (5);
  - queda abierto: el «por aprobar» anterior cuando una edición deja precios pendientes, y el último «por aprobar»
    después de aprobar o cancelar la OC. Lo cerró AUD-85 (construida el 2026-10-08, rama `aud6/compras3`).

**AUD-78 [O] · Destinatarios del aviso de resolución de nómina**
- **Decidida por David (2026-10-08):** se queda con su propia regla; de fábrica coincide con la de la solicitud.

**AUD-79 [O] · «Leído» para destinatarios futuros**
- **Decidida por David (2026-10-08):** sin cambios. Quien reciba el permiso después ve la solicitud y el aviso que dice cómo
  se resolvió.
- **Cambiada por AUD-96 (2026-10-08, migración 071):** quien recibe el permiso después ve leído el aviso de la solicitud
  ya resuelta. El aviso de la resolución sigue llegando como antes.

**AUD-80 [O] · Aviso de la decisión de cobranza**
- **Decidida por David (2026-10-08):** sin aviso nuevo. La decisión queda en la cuenta del cliente y en la bitácora.

**AUD-81 [O] · Revertir una decisión de cobranza equivocada**
- **Antes:** las decisiones no se editaban; un «se cobra» equivocado solo se corregía con una nota de crédito normal.
- **Decidida por David (2026-10-08):** «Revertir decisión», con motivo:
  - el saldo vuelve a «por decidir» y sale otra vez de vencidos y DSO;
  - la decisión original y la reversión quedan en la bitácora;
  - una «se acredita» no se revierte, porque ya emitió su nota.
- **Toca:** AUD-69.
- **Construida (2026-10-08, rama `aud5/cobranza`, migración 070):**
  - comando `POST /api/v1/finanzas/decisiones-cobranza/:id/reversion` (`revertirDecisionCobranza`): `finanzas.cobranza`,
    motivo obligatorio, revisión de la cuenta e idempotente. Una «se acredita» responde 409 `NO_REVERSIBLE`, y una
    decisión ya revertida, 409 `YA_REVERTIDA`;
  - el saldo vuelve a «por decidir»: sale otra vez de los tramos, de los vencidos y del DSO, y cobranza decide de nuevo.
    La venta de AUD-71 deja de contar desde la fecha de la reversión;
  - la 070 crea `collection_decision_reversals`, solo de alta, con su guarda; la decisión original no cambia. La bitácora
    guarda las dos: `por_decidir_se_cobra` y `decision_cobranza_revertida`;
  - «Revertir decisión» está en Finanzas › Aging por vencimiento (recuadro «Cancelada · se cobra») y en el cargo de
    Cuentas por cobrar, para quien gestiona la cobranza;
  - no exige saldo: si el cargo ya se pagó o se acreditó, la reversión resta igual toda la venta decidida. David lo
    decidió en AUD-84: solo sin pagos ni notas posteriores a la decisión (construida el 2026-10-08, rama
    `aud6/cobranza2`: 409 `MOVIMIENTOS_POSTERIORES`; `ERP-PENDIENTES.md` §13.10);
  - pruebas: `finanzas-decision-reversion.test.js` (4), `ingreso-se-cobra.test.js` («AUD-81…»),
    `finanzas-vencidos-por-decidir.test.js` y `tests/erp-cartera-reversion.e2e.mjs` (dos «AUD-81…», también en Firefox).

**AUD-82 [O] · Aviso de material sin resolver en periodos pasados**
- **Decidida por David (2026-10-08):** sin cambios. El aviso dice si hoy queda material sin resolver; las cifras del periodo
  pasado no cambian (AUD-57).


**Al construir AUD-71 a AUD-81 (2026-10-08).** La quinta tanda dejó preguntas nuevas (`ERP-PENDIENTES.md` §13.9.4), y
quedaban tres de §13.8.4. David aceptó las 12 sugerencias el mismo día. AUD-91 confirma lo construido; las demás se
construyen en la tanda siguiente.

**AUD-83 [M] · Nota de crédito o pago revertido después de una «se cobra»**
- **Antes:** lo decidido «se cobra» (el saldo al decidir) contaba como venta el día de la decisión y ya no se movía. Una
  nota de crédito posterior bajaba el saldo, pero no la venta; un pago revertido subía el saldo, pero no la venta.
- **Decidida por David (2026-10-08):** lo que mueve el saldo después de la decisión también mueve la venta, cada cosa en
  su fecha:
  - una nota de crédito posterior sobre un cargo decidido «se cobra» resta de la venta en la fecha de la nota;
  - un pago revertido posterior suma a la venta en la fecha del reverso;
  - los periodos anteriores no cambian;
  - Inteligencia, Dentistas y Finanzas lo muestran dentro de «Cancelada · se cobra».
- **Toca:** AUD-71.
- **Construida (2026-10-08, rama `aud6/cobranza2`, sin migración):**
  - `movimientosSeCobra` (`dominio/ingreso-neto.js`) es la única definición. Con la «se cobra» vigente, cada nota de
    crédito sobre el cargo resta en su fecha. Cada reverso de pago suma, en la suya, lo que ese pago había aplicado antes
    de la decisión;
  - un pago aplicado después de la decisión y luego reversado no suma: ya estaba dentro de lo decidido (David
    lo confirmó en AUD-97). Lo que pasa después de una reversión no cuenta;
  - se ve dentro de «Cancelada · se cobra» en Inteligencia (KPI, sede, línea, hechos y DSO), Dentistas y Finanzas ›
    Rentabilidad. Los hechos lo nombran «Nota de crédito posterior a «se cobra»» o «Reverso de pago posterior a «se
    cobra»»;
  - pruebas: `ingreso-se-cobra-posterior.test.js` (3) y `tests/erp-pagos-por-decidir.e2e.mjs` («AUD-83…», también en
    Firefox).

**AUD-84 [M] · Revertir una «se cobra» con pagos o notas posteriores**
- **Antes:** «Revertir decisión» se permitía siempre y restaba de la venta todo lo decidido, aunque el cargo ya estuviera
  pagado.
- **Decidida por David (2026-10-08):** solo se revierte si después de la decisión no hay pagos ni notas de crédito sobre
  ese cargo. Si ya los hay, el botón se ve deshabilitado con «Ya tiene pagos o notas después de la decisión; corrígelos
  primero», y el servidor responde 409.
- **Toca:** AUD-81.
- **Construida (2026-10-08, rama `aud6/cobranza2`, sin migración):**
  - `POST /api/v1/finanzas/decisiones-cobranza/:id/reversion` responde 409 `MOVIMIENTOS_POSTERIORES` si después de la
    decisión hay pagos aplicados, reversos o notas de crédito sobre el cargo. No escribe nada. Lo comprueba el comando
    con la cuenta del cliente bloqueada;
  - `/finanzas/aging`, `/finanzas/cargos` y `/finanzas/cuentas/:customerId` dan `revertible`. El botón se deshabilita y
    muestra el texto exacto a la vista;
  - pruebas: `finanzas-decision-movimientos.test.js` (3 de AUD-84), `finanzas-decision-reversion.test.js` («AUD-84…»)
    y `tests/erp-pagos-por-decidir.e2e.mjs` («AUD-84…», también en Firefox).

**AUD-85 [O] · Avisos «OC-… por aprobar» que ya no sirven**
- **Antes:** con AUD-77, solo un «por aprobar» nuevo dejaba leídos los anteriores de la OC.
- **Decidida por David (2026-10-08):** con el mismo mecanismo, los «por aprobar» de la OC quedan leídos para todos
  también cuando una edición la deja en «precios por capturar», y cuando la OC se aprueba o se cancela.
- **Toca:** AUD-77.
- **Construida (2026-10-08, rama `aud6/compras3`, sin migración):**
  - `leidosPorAprobarOc` (`modulos/inventarios/abastecimiento.js`) usa `marcarLeidoParaTodos`. Se llama en esos tres
    casos; una aprobación o cancelación rechazada no marca nada;
  - pruebas: `avisos-oc-por-aprobar.test.js` (3 de AUD-85) y `avisos-oc-anteriores.test.js` (la expectativa «sin aviso
    nuevo, el anterior no se toca» pasó a «queda leído»).

**AUD-86 [O] · Evidencias de la OC para quien solo aprueba compras**
- **Antes:** la lectura de adjuntos de la orden de compra admitía comprar, costos y recibir, no aprobar compras.
- **Decidida por David (2026-10-08):** quien aprueba compras puede ver y descargar las evidencias de la OC. Subir y borrar
  siguen con comprar o recibir.
- **Toca:** AUD-76.
- **Construida (2026-10-08, rama `aud6/compras3`, sin migración):**
  - en `modulos/inventarios.js`, leer adjuntos de `orden_compra` admite `inventario.aprobar_compras`. Subir sigue con
    comprar o recibir, y retirar, con comprar. La pantalla no cambió;
  - pruebas: `compras-evidencias.test.js` (2) y `tests/erp-compras-evidencias.e2e.mjs` (1, también en Firefox).

**AUD-87 [O] · Lo «por decidir» en Órdenes**
- **Antes:** el estado administrativo de la orden cancelada antes de producción con saldo por decidir salía en rojo como
  «vencido», en el filtro de vencidas y en el contador del panel lateral.
- **Decidida por David (2026-10-08):** estado administrativo «Por decidir» (ámbar), con su propio filtro, fuera del filtro y
  del contador de vencidas. Tras «se cobra» vuelve a su estado normal (vencido, si ya venció). Solo lo ve quien ve
  importes.
- **Toca:** AUD-68, AUD-72.
- **Construida (2026-10-08, rama `aud6/pordecidir`, sin migración):**
  - `POR_DECIDIR_SQL` (`dominio/ordenes.js`) aplica al cargo de la orden la regla `porDecidir`. `estadoCobro` da
    `por-decidir` antes de mirar el vencimiento;
  - «Por decidir» en ámbar, con su opción en el filtro de cobranza; fuera del filtro «Vencido» y del contador de vencidas.
    Sin economía no sale nada del servidor;
  - pruebas: `ordenes-por-decidir.test.js` (3 de AUD-87) y `tests/erp-por-decidir-ordenes.e2e.mjs` (también en
    Firefox).

**AUD-88 [O] · Revisión de la orden y saldo por decidir**
- **Antes:** la revisión ya no contaba lo por decidir como vencido, pero tampoco lo mencionaba.
- **Decidida por David (2026-10-08):** en el recuadro del cliente, para quien ve importes, una línea gris «· saldo por
  decidir $Y (orden cancelada; no bloquea)». Sin importes no se muestra nada. La política de crédito no cambia.
- **Toca:** AUD-72.
- **Construida (2026-10-08, rama `aud6/pordecidir`, sin migración):**
  - `GET /api/v1/tablero/ordenes/:id/cotizacion` da `customer.por_decidir` (todo el saldo por decidir del cliente) solo
    con economía. La línea gris sale si es mayor que 0;
  - pruebas: `ordenes-por-decidir.test.js` («AUD-88…») y `tests/erp-por-decidir-ordenes.e2e.mjs` (también en Firefox).

**AUD-89 [O] · Textos del portal para lo por decidir**
- **Antes:** el portal decía «incluye $Y en revisión», y «En revisión» ya era un estado de orden. El saldo por doctor lo
  incluía sin etiqueta.
- **Decidida por David (2026-10-08):** junto a importes, «incluye $Y de saldo en revisión», también en el saldo de cada
  doctor que lo incluya. El estado «En revisión» de las órdenes no cambia.
- **Toca:** AUD-73.
- **Construida (2026-10-08, rama `aud6/pordecidir`, sin migración):**
  - «incluye $Y de saldo en revisión» en el indicador, el saldo, el estado de cuenta, la alerta y cada doctor de «Por
    doctor» que lo tenga. La fila de la orden dice «saldo en revisión»;
  - la vista previa del portal da `saldos_en_revision_por_doctor` solo con la cuenta visible;
  - pruebas: `ordenes-por-decidir.test.js` («AUD-89…»), `tests/erp-por-decidir-ordenes.e2e.mjs` y
    `tests/erp-vencidos-dentistas.e2e.mjs` (también en Firefox).

**AUD-90 [O] · «Ir a Finanzas» de la ficha del doctor**
- **Antes:** el enlace de «Estado de cuenta (resumen)» abría el Resumen de Finanzas.
- **Decidida por David (2026-10-08):** se llama «Ver estado de cuenta» y hace lo mismo que el botón del pie (AUD-75), con
  las mismas reglas de permiso.
- **Toca:** AUD-75.
- **Construida (2026-10-08, rama `aud6/pordecidir`, sin migración):**
  - en `FichaDoctor.jsx`, el enlace y el botón del pie usan el mismo componente, `AccesoEstadoCuenta`. Sin permiso de la
    pestaña o sin vínculo activo, no aparece (antes «Ir a Finanzas» sí aparecía sin vínculo);
  - pruebas: `tests/erp-pantallas-aud75-76.e2e.mjs` («AUD-90…», también en Firefox).

**AUD-91 [O] · Confirmación de AUD-75 y AUD-76**
- **Decidida por David (2026-10-08):** se confirma lo construido:
  - la cuenta propia del doctor es una cuenta más en la lista de «Estado de cuenta»; sin vínculo activo no hay botón;
  - quien solo compra o solo aprueba compras entra a Inventarios con solo la pestaña Compras. Esto sustituye la frase del
    2026-10-07 «con comprar, sin leer, se queda como está» (`ERP-PENDIENTES.md` §13.5.5).
- Sin código nuevo.

**AUD-92 [O] · «Por aprobar» sin aprobación obligatoria**
- **Antes:** al crear la OC se revisaba «Aprobar solicitudes de compra», pero editarla o completar sus precios mandaba
  «OC-… por aprobar» aunque esa política estuviera apagada.
- **Decidida por David (2026-10-08):** con la política apagada, ni la edición ni completar precios mandan «por aprobar».
  Encendida, todo sigue igual.
- **Construida (2026-10-08, rama `aud6/compras3`, sin migración):**
  - `avisarOcPorAprobarSiExige` (`abastecimiento.js`) lee `requiere_aprobacion`. Con la política apagada no manda el
    aviso, pero deja leídos los «por aprobar» anteriores de esa OC (AUD-77 y AUD-85);
  - pruebas: `avisos-oc-por-aprobar.test.js` (3 de AUD-92).

**AUD-93 [O] · Texto de «aprobador distinto»**
- **Decidida por David (2026-10-08):** se agrega a «Quien aprueba no puede haber solicitado»: «También vale para la orden de
  compra: quien la creó o la modificó no la aprueba, y quien no puede aprobar no recibe el aviso “por aprobar”.»
- **Toca:** AUD-51, AUD-62.
- **Construida (2026-10-08, rama `aud6/compras3`, sin migración):**
  - texto de la opción `aprobador_distinto` en `configuracion/estructura.js`, con «por aprobar» entre comillas latinas.
    La etiqueta y el comportamiento no cambian;
  - prueba: `tests/configuracion-formularios.test.mjs` («AUD-93…»), aplicada en `dev` fuera de la rama (dcc16e9).

**AUD-94 [O] · «Distribuir automáticamente» y lo por decidir**
- **Antes:** la propuesta por vencimiento de Finanzas › Pagos aplicaba un pago nuevo primero al saldo por decidir si era
  el más antiguo.
- **Decidida por David (2026-10-08):** la distribución automática no propone importes para cargos por decidir. Siguen en la
  lista, marcados «por decidir», y se les puede aplicar a mano. Tras «se cobra» entran a la propuesta normal.
- **Toca:** AUD-68.
- **Construida (2026-10-08, rama `aud6/cobranza2`, sin migración):**
  - `distribuirFifo` (`finanzas/dinero.js`) salta los cargos con `por_decidir` del servidor (`/finanzas/cuentas/:customerId`,
    ya lo daba). En `Pagos.jsx` la fila dice «por decidir» y un aviso explica que la propuesta no los toma;
  - pruebas: `tests/dinero-distribuir.test.mjs` (3), `finanzas-decision-movimientos.test.js` («AUD-94…») y
    `tests/erp-pagos-por-decidir.e2e.mjs` («AUD-94…», también en Firefox).

**Al construir AUD-83 a AUD-94 (2026-10-08).** La sexta tanda dejó preguntas nuevas (`ERP-PENDIENTES.md` §13.10.5). David
aceptó las 5 sugerencias el mismo día. AUD-97 confirma lo construido; las otras cuatro se construyeron en la séptima tanda
(`ERP-PENDIENTES.md` §13.11).

**AUD-95 [O] · Enviar una OC con la aprobación apagada**
- **Antes:** con «Aprobar solicitudes de compra» apagada, enviar una OC que tenía un «OC-… por aprobar» de antes no lo
  dejaba leído.
- **Decidida por David (2026-10-08):** al enviarse la OC, sus «OC-… por aprobar» quedan leídos para todos, como al
  aprobarla o cancelarla. Con la política encendida no cambia nada.
- **Toca:** AUD-85, AUD-92.
- **Construida (2026-10-08, rama `aud7/avisos3`, con la migración 071):**
  - `enviarOrdenCompra` (`modulos/inventarios/abastecimiento.js`) llama a `leidosPorAprobarOc` (`marcarLeidoParaTodos`)
    solo si la política vigente tiene `requiere_aprobacion` apagada. Encendida, el envío no toca los avisos: sin
    aprobación vigente sigue fallando con 409 `APROBACION_REQUERIDA`;
  - desde AUD-96, marcar leído para todos también registra la resolución del aviso;
  - pruebas: `avisos-resueltos.test.js` (dos «AUD-95…»: política apagada, con un envío rechazado que no toca nada, y
    política encendida, que no cambia nada).

**AUD-96 [O] · «Por aprobar» viejos para quien recibe el permiso después**
- **Antes:** marcar «leído para todos» (AUD-48, AUD-77, AUD-85) solo alcanzaba a quien tenía el permiso en ese momento.
- **Decidida por David (2026-10-08):** al listar avisos, un «OC-… por aprobar» cuya OC ya no está por aprobar (aprobada,
  cancelada, enviada o en precios por capturar) sale leído para todos, también para quien recibió el permiso después.
  Igual para los avisos de solicitudes con el mismo mecanismo (AUD-48). No se borra ningún aviso.
- **Toca:** AUD-48, AUD-77, AUD-85.
- **Construida (2026-10-08, rama `aud7/avisos3`, con la migración 071):**
  - tabla `notification_resolutions`, solo de alta: `marcarLeidoParaTodos` (`comun.js`) registra ahí cada aviso del tipo y
    la entidad que ya no piden nada. Los avisos siguen inmutables y ninguno se borra;
  - `GET /api/v1/avisos` cuenta un aviso como leído si la persona lo marcó, o si está resuelto y ella no lo dejó «no
    leído». Vale para `read`, `solo_no_leidos` y los contadores `no_leidos` y `criticos`. La campana no cambió;
  - quien deja «no leído» un aviso resuelto registra su marca propia (`notification_unread_marks`). Marcarlo leído la
    retira, y una resolución nueva también;
  - la 071 marca los avisos anteriores ya resueltos según el estado actual de su OC o de su periodo (límite en
    `ERP-PRODUCCION.md` §4.20);
  - alcanza a los dos usos del mecanismo: los «OC-… por aprobar» (AUD-77, AUD-85, AUD-92 y AUD-95) y
    `nomina.cancelacion_solicitada` (AUD-48);
  - pruebas: `avisos-resueltos.test.js` (cuatro de AUD-96 y una de la 071).

**AUD-97 [O] · Pago posterior a «se cobra» y luego reversado**
- **Decidida por David (2026-10-08):** se confirma lo construido en AUD-83: solo el reverso de un pago aplicado antes de la
  decisión mueve la venta, en la fecha del reverso. Un pago aplicado después de la decisión, o su reverso, no la mueve,
  porque ya estaba dentro de lo decidido.
- Sin código nuevo.

**AUD-98 [O] · «Por decidir» de más de 60 días en Órdenes**
- **Antes:** Órdenes trae lo abierto y lo entregado o cancelado en los últimos 60 días, así que una «por decidir» más vieja
  no salía ni en su filtro.
- **Decidida por David (2026-10-08):** con el filtro Cobranza › Por decidir, Órdenes trae todas las canceladas que siguen
  por decidir, sin importar la fecha. Sin ese filtro, la lista sigue con sus 60 días. Solo para quien ve importes.
- **Toca:** AUD-87.
- **Construida (2026-10-08, rama `aud7/ordenes4`, sin migración):**
  - `GET /api/v1/tablero/ordenes` acepta `cobranza=por-decidir`. Con él da todas las canceladas por decidir del
    laboratorio (`POR_DECIDIR_SQL`, AUD-87), sin `dias_historial` y con el mismo tope de 3000. Sin `ordenes.economia` ni
    `finanzas.leer`, 403 `NO_AUTORIZADO`; con otro valor, 400;
  - `OrdenesPage.jsx` lo pide solo al elegir Cobranza › Por decidir y lo suma a la lista de 60 días. El encabezado avisa
    «· todas las por decidir, también las canceladas hace más de 60 días»;
  - pruebas: `ordenes-por-decidir-sin-ventana.test.js` (2) y `tests/erp-por-decidir-ordenes.e2e.mjs` (la quinta,
    «AUD-98…», también en Firefox).

**AUD-99 [O] · Color de «Por decidir» en Órdenes**
- **Antes:** el ámbar de «Por decidir» se parecía mucho al de «Por cobrar».
- **Decidida por David (2026-10-08):** ámbar con borde punteado y un icono de pausa delante, en la lista, el filtro y el
  detalle. «Por cobrar» no cambia.
- **Toca:** AUD-87.
- **Construida (2026-10-08, rama `aud7/ordenes4`, sin migración):**
  - borde punteado de 2 px e icono de pausa en lugar del punto (`ESTADOS_ADMIN` de `orderConfig.js`). El componente
    `ChipCobranza` (`OrdenesPage.jsx`) lo pone en la tabla, la lista de teléfono, la opción del filtro (y el selector
    cuando está elegida) y el detalle;
  - prueba: `tests/erp-por-decidir-ordenes.e2e.mjs` («AUD-98…», por estilo calculado, en Chromium y en Firefox).

**Triage de las etapas 5 y 6 (2026-10-08).** Se revisaron contra el código los 54 hallazgos de esas etapas: 4 resueltos,
9 a medias, 39 abiertos que se corrigen con lo ya decidido y 3 que pedían decisión. David aceptó las 3 sugerencias.

**AUD-100 [O] · Tareas periódicas (TRV-03)**
- **Antes:** nada corría solo. Los avisos de saldos vencidos y las alertas de Equipos y Logística salían solo al pulsar
  «Evaluar y avisar» o abrir la pantalla.
- **Decidida por David (2026-10-08):** autoriza construir un solo planificador dentro de la API, sin cron del sistema ni
  servicios externos o pagados:
  - apagado de fábrica; el laboratorio lo enciende en Configuración, con una frecuencia sin valor de fábrica;
  - corre lo que hoy hace «Evaluar y avisar»: saldos vencidos y alertas de Equipos y Logística;
  - cada ejecución queda registrada;
  - no se despliega nada: queda en el código.
- **Toca:** TRV-03, H-97.
- **Construida (2026-10-08, etapa 6, rama `aud10/plandatos`, migración 076):**
  - un temporizador del propio proceso (`createPlanificador`, `apps/api/src/planificador.js`), que `server.js` arranca
    junto al despachador y la API detiene al cerrar. Revisa cada minuto si le toca correr;
  - apagado de fábrica: sin ninguna versión en `scheduler_settings_versions` no corre. Se enciende en Configuración ›
    Notificaciones › Planificador de avisos, con una frecuencia en minutos sin valor de fábrica (límites técnicos de 5 a
    10080). Encendido sin frecuencia, tampoco corre;
  - se guarda con `POST /api/v1/configuracion/planificador` (`guardarPlanificador`, `configuracion.gestionar`, revisión
    esperada y motivo; bitácora `planificador_guardado`). Se lee con `configuracion.leer`: estado, tareas y las últimas 20
    ejecuciones;
  - corre `evaluarSaldosVencidos`, `notificarAlertasEquipos` y `evaluarAlertasLogistica` con la misma función de cada
    comando: mismo cálculo, misma deduplicación y la misma auditoría, con `origen: planificador`. Una tarea rechazada (p.
    ej., `CONFIGURACION_PENDIENTE`) queda omitida, sin avisos; un error inesperado revierte solo esa tarea;
  - una ejecución por ventana (bloqueo consultivo sin espera y clave única `(laboratory_id, window_start)`), registrada en
    `scheduler_runs` y visible en Configuración;
  - corre a nombre de quien guardó la revisión vigente; si esa persona se desactiva, se detiene (estado «Detenido»).
    AUD-121 decide un usuario «Sistema (planificador)»; AUD-122 suma «Órdenes sin avance» y el pronóstico semanal (las
    dos construidas en la undécima tanda, 078);
  - pruebas: `apps/api/test-erp/planificador.test.js` (7) y `tests/erp-instalacion-datos-laboratorio.e2e.mjs` (pantalla y
    tareas omitidas en una instalación nueva).

**AUD-101 [O] · Barra ejecutiva en pantallas de laptop**
- **Antes:** la barra de indicadores salía completa en todos los módulos y, a 1366×768, se cortaba sin aviso.
- **Decidida por David (2026-10-08):** completa en Producción y Órdenes; compacta y plegable en los demás módulos,
  recordando la preferencia de cada persona en su navegador. Siempre, flechas o degradado cuando hay más indicadores fuera
  de vista. Se revisa a 1366×768 y en Firefox.
- **Toca:** H-115.
- **Construida (2026-10-08, etapa 6, rama `aud10/uxnav`, sin migración):**
  - `modoBarra()` deja la barra completa en Producción y Órdenes. En Producción se conserva el modo compacto al bajar, que
    ya existía (AUD-124 lo confirma);
  - en los demás módulos queda compacta de fábrica, con el botón «Desplegar/Compactar» (`aria-expanded`). La preferencia
    se guarda por persona en su navegador, con `try/catch`: sin almacenamiento queda compacta;
  - la barra usa `BarraDesplazable` (H-44): flechas con «+N» y degradado cuando hay indicadores fuera de vista;
  - revisada a 1366×768 en Chromium y en Firefox (`tests/erp-navegacion-etapa6.e2e.mjs`);
  - la segunda parte de H-115 (las columnas de Órdenes en laptops) la decide AUD-125.

**AUD-102 [O] · Modo de incorporación «Por trabajos»**
- **Antes:** la base guarda el modo y los documentos lo daban por configurable y probado, pero no hay pantalla y nunca se
  probó.
- **Decidida por David (2026-10-08):** se corrigen ya los documentos: existe en la base, pero no se puede configurar ni está
  probado; el modo vigente es «orden completa». Queda la pregunta PRO-13 del cuestionario del laboratorio. Si responden
  «por trabajos», se construye la opción en Configuración con sus pruebas. No se construye ahora.
- **Toca:** H-39.

**Al construir la etapa 5 (2026-10-08).** La construcción y la revisión de las tres ramas de la etapa 5 (§13.12 de
`ERP-PENDIENTES.md`) dejaron 11 preguntas. En las 11 David aceptó la sugerencia. AUD-103 a AUD-111 piden código y esperan
su construcción. AUD-112 y AUD-113 confirman lo que hay y solo piden documentarlo.

**AUD-103 [M] · Rehacer una unidad lista desde Calidad**
- **Antes:** desde AUD-04, regresar una unidad lista exige `produccion.supervisar`, también en el retrabajo de Calidad, y
  Calidad no tiene ese permiso.
- **Decidida por David (2026-10-08):**
  - el retrabajo de Calidad, con su no conformidad y su motivo, no pide supervisión;
  - el regreso desde el tablero de Producción sí la pide;
  - una orden que llegó a «Terminada» sigue sin poder cancelarse.
- **Toca:** AUD-04, H-35.
- **Construida (2026-10-08, rama `aud9/ordenes6`, sin migración):**
  - `regresarUnidad` (`dominio/flujo.js`) no pide `produccion.supervisar` al retrabajo de Calidad que trae su
    `nonconformity_id`, de la misma unidad, y su motivo. Desde el tablero, y en el retrabajo sin no conformidad (origen
    inspección o solicitud de la clínica), sigue el 403 `NO_AUTORIZADO`, con lo que falta;
  - la marca de Terminada (072) no cambia: la orden sigue sin cancelarse (409 `ORDEN_TERMINADA`);
  - la bitácora del retrabajo guarda `nonconformity_id`. En una unidad lista sin no conformidad, el diálogo «Crear
    retrabajo» avisa que se rehace desde su no conformidad (Producción › No conformidades) y no deja enviar;
  - hoy sirve cualquier no conformidad de la misma unidad, aunque esté cerrada o ya tenga retrabajo. AUD-114 lo acota;
    AUD-120 confirma el caso sin no conformidad;
  - pruebas: `ordenes-seguimiento-etapa5.test.js` (dos de AUD-103) y `tests/erp-seguimiento-etapa5.e2e.mjs` (dos, en
    Chromium y en Firefox).

**AUD-104 [O] · Unidad regresada desde un bulto abierto**
- **Antes:** desde AUD-05, una unidad en un bulto sellado o en ruta no se regresa (409). Desde un bulto abierto se
  regresa, pero se queda en el bulto y en el envío.
- **Decidida por David (2026-10-08):**
  - al regresarla, sale del bulto abierto y del envío con el motivo del regreso, como en la cancelación;
  - Logística la ve salir;
  - sellado o en ruta sigue el 409.
- **Toca:** AUD-05, H-36.
- **Construida (2026-10-08, rama `aud9/ordenes6`, sin migración):**
  - al regresar una unidad que está en un envío abierto (en un bulto abierto o sin bulto), desde el tablero o desde el
    retrabajo de Calidad, su partida sale con la causa del regreso (`remove_reason`);
  - el bulto abierto registra `unidad_retirada` en su custodia («UP · regresada a <estación>: <causa>»), el envío sube de
    revisión y la orden anota `logistica_retirada`. Logística lo ve como «Partida retirada» en la cadena de custodia;
  - la cancelación (D27) y el regreso usan la misma función, `retirarDeEnvios` (`dominio/flujo.js`); la cancelación no
    cambia;
  - los acuses de `regresarUnidad` y `crearRetrabajo` traen `shipments` (unidad, envío y bulto). El diálogo de Calidad y,
    desde fadd5f6, el tablero dicen «sale del envío …»;
  - en un bulto sellado o un envío en ruta sigue el 409 y no cambia nada;
  - pruebas: `ordenes-seguimiento-etapa5.test.js` (tres de AUD-104), `ordenes-estados.test.js` (bulto abierto, al día) y
    `tests/erp-seguimiento-etapa5.e2e.mjs`.

**AUD-105 [O] · Aviso de «Regresar a revisión»**
- **Antes:** «Regresar a revisión» (T19, AUD-06) solo deja el evento en la orden y la entrada en la bitácora.
- **Decidida por David (2026-10-08):**
  - aviso interno «Orden … regresada a revisión», con el motivo, para quien revisa órdenes;
  - con su regla propia en el catálogo de avisos;
  - nada a la clínica ni fuera del laboratorio.
- **Toca:** AUD-06, AUD-47, SPEC §9.9.
- **Construida (2026-10-08, rama `aud9/ordenes6`, sin migración):**
  - «Regresar a revisión» emite `orden.regresada_revision`, «Orden <folio> regresada a revisión», con el motivo completo,
    para `ordenes.revisar`. También le llega a quien hizo el regreso, como `orden.corregida`;
  - su regla de fábrica va en el catálogo (`avisos-catalogo.js`): panel encendido, correo apagado. La crean la
    instalación, la semilla y el migrador (AUD-64). En Configuración › Notificaciones sale «Orden regresada a revisión»
    (etiqueta en fadd5f6);
  - un regreso rechazado no avisa; con la regla apagada no se registra el aviso. Nada va a la clínica;
  - el aviso no se resuelve solo al aprobar o devolver la orden: lo decide AUD-115;
  - pruebas: `ordenes-seguimiento-etapa5.test.js` (dos de AUD-105), `tests/avisos-catalogo.test.mjs`,
    `tests/instalacion-avisos.e2e.mjs` y `tests/erp-seguimiento-etapa5.e2e.mjs` (el panel de Coordinación).

**AUD-106 [O] · Estados que ve la clínica**
- **Antes:** desde H-34, la clínica ve el estado real de la orden, pero «Devuelta» y «Aceptada» salen como «En revisión»
  (`ESTADO_EXTERNO`).
- **Decidida por David (2026-10-08):**
  - se separan como dice la SPEC (R-188): «Devuelta», «Aceptada» (aprobada y sin producción) y «En revisión» solo mientras
    se revisa;
  - igual en el portal, en la captura y en Dentistas.
- **Toca:** H-34, R-188 de la SPEC.
- **Construida (2026-10-08, rama `aud9/ordenes6`, sin migración):**
  - `ESTADO_EXTERNO` da «aceptada» para una orden aprobada sin producción. `estadoParaClinica(estado_general,
    review_status)` (`dominio/crm.js`) separa «devuelta» dentro del «en-revision» del tablero; una devuelta que se
    cancela sale «cancelada»;
  - la usan `GET /api/v1/orders` (lista y detalle de la captura) y la vista previa del portal de Dentistas. En el portal,
    «Devuelta» y «Aceptada» cuentan como activas y tienen su mosaico;
  - etiquetas en `catalogos.js` (fadd5f6): «Devuelta» naranja y «Aceptada» violeta;
  - el tablero no cambia: sigue agrupando devuelta y en revisión;
  - pruebas: `ordenes-seguimiento-etapa5.test.js` (dos de AUD-106), `ordenes-estados.test.js` (H-34, al día) y
    `tests/erp-seguimiento-etapa5.e2e.mjs` (detalle de /ordenes y portal).

**AUD-107 [M] · Quién apaga la regla de la facultad de pago manual**
- **Antes:** desde AUD-09, la regla «nadie se concede ni se retira a sí mismo la facultad de pago manual» la apaga quien
  tiene `configuracion.gestionar`, que puede ser la misma persona sujeta a la regla.
- **Decidida por David (2026-10-08):**
  - permiso nuevo «Política de pagos manuales», como «Política de nómina» (AUD-23);
  - solo con él se apaga la regla, con motivo y bitácora;
  - de fábrica lo tiene el mismo rol que tiene «Política de nómina»;
  - dar a una segunda persona la facultad de delegar sigue siendo del propietario.
- **Toca:** AUD-09, AUD-23, H-101.
- **Construida (2026-10-08, rama `aud9/dinero6`, migración 075):**
  - la 075 crea el permiso `finanzas.politica_pagos_manuales` y no lo da a ningún rol. Una instalación nueva lo trae en
    Administración, como `nomina.politica`. En una existente, nadie lo tiene hasta que Administración lo asigne
    (`ERP-PRODUCCION.md` §4.22);
  - apagar la regla (`guardarReglaAutoconcesionPago`) lo exige además de `configuracion.gestionar`: sin él, 403
    `APAGAR_REGLA_NO_AUTORIZADO`, con el permiso que falta. Encenderla, no. Sigue con motivo, versión y bitácora;
  - `GET /api/v1/configuracion/facultades/pago-manual` informa `apagar_exige`. Sin el permiso, la sección no ofrece
    «Apagar regla» y dice qué permiso falta;
  - la facultad de delegar sigue siendo del propietario: el permiso nuevo no abre la concesión;
  - pruebas: `finanzas-facultad-autoconcesion.test.js` (tres de AUD-107) y `tests/erp-caja-dinero.e2e.mjs` («AUD-107…»,
    en Chromium y en Firefox).

**AUD-108 [O] · Aviso al reabrir una conciliación de efectivo**
- **Antes:** desde AUD-02, reabrir una conciliación solo queda en la bitácora.
- **Decidida por David (2026-10-08):**
  - aviso «Conciliación de CJ-… reabierta» para quien concilia efectivo en Caja, con el motivo y quién la reabrió;
  - con su regla propia en el catálogo de avisos;
  - sin montos para quien no los ve.
- **Toca:** AUD-02, AUD-47, H-16.
- **Construida (2026-10-08, rama `aud9/dinero6`, sin migración propia):**
  - `reabrirConciliacionEfectivo` emite `logistica.conciliacion_reabierta`, «Conciliación de CJ-… reabierta», para
    `finanzas.cobranza`, con severidad de advertencia;
  - el cuerpo dice quién la reabrió, el motivo, el pago desvinculado y el estado al que volvió el efectivo. Sin montos
    para nadie. No le llega a quien la reabrió;
  - su regla va en el catálogo («Conciliación de efectivo reabierta»). La crean la instalación, la semilla y el migrador
    (AUD-64). Con la regla apagada no se registra el aviso;
  - el aviso no se resuelve solo al volver a conciliar: lo decide AUD-115;
  - pruebas: `avisos-conciliacion-reabierta.test.js` (4, con la reapertura repetida que no avisa otra vez) y
    `tests/erp-caja-dinero.e2e.mjs` («AUD-108…», en Chromium y en Firefox).

**AUD-109 [M] · Excedente sin consumo frente a D20**
- **Antes:** desde AUD-14 (a), toda devolución como excedente registra una diferencia aceptada y puede cerrar la línea,
  aunque D20 mande a revisión técnica las diferencias con consumo cero y requisito técnico o material no medible.
- **Decidida por David (2026-10-08):**
  - con consumo mayor que cero, se acepta;
  - con consumo cero y requisito técnico o material no medible, va a revisión técnica antes de cerrar (D20);
  - con consumo cero y sin eso, se acepta.
- **Toca:** AUD-14 (a), D20 de Inventarios, H-95.
- **Construida (2026-10-08, rama `aud9/inventario6`, sin migración):**
  - con consumo registrado en la línea, la devolución por excedente se acepta y cierra lo devuelto, como en AUD-14 (a),
    aunque haya requisito técnico o el material no se pueda medir;
  - con consumo cero y un requisito técnico del artículo y el producto, o un material que el criterio de reutilización
    marca como no medible, la diferencia «no fue necesario» queda en revisión técnica, por el camino de D20: razones
    `consumo_cero` más `requisito_tecnico` o `no_medible`, aviso `inventario.diferencia_revision` a Calidad y bitácora
    con origen `devolucion_excedente`. Calidad la confirma (cierra) o no (la línea sigue pendiente);
  - con consumo cero sin eso, se acepta. Un requisito de otro artículo no cuenta;
  - lo hace `diferenciaPorExcedente` (`dominio/custodia.js`), con `razonesRevisionExcedente` y `revisionPorExcedente`.
    El acuse trae `difference.status`; Movimientos y Material entregado agregan «DIF-… «no fue necesario» en revisión
    técnica antes de cerrar»;
  - límites. La 074 solo liga a la devolución diferencias aceptadas: la de revisión cubre todo el pendiente y no lleva
    `return_entry_id` (consta en el motivo y en la bitácora). Una devolución parcial no registra diferencia (AUD-118).
    Con un requisito de tipo mínimo, Calidad solo puede no confirmarla (AUD-119);
  - pruebas: `custodia-excedente-revision.test.js` (5) y `tests/erp-excedente-conteos-aud109-111.e2e.mjs` («AUD-109…»,
    en Chromium y en Firefox).

**AUD-110 [M] · Tolerancia de la factura de proveedor**
- **Antes:** desde AUD-14 (b), la tolerancia es un porcentaje vacío de fábrica, el excedente queda fijo al registrar la
  factura y siempre lo autoriza otra persona. Un laboratorio con una sola persona en CxP no puede pagar un excedente.
- **Decidida por David (2026-10-08):**
  - porcentaje, vacío de fábrica, como hoy;
  - si llegan recepciones después, el excedente se recalcula y puede dejar de pedir autorización;
  - «lo autoriza otra persona» se puede apagar en Configuración con motivo y bitácora, como AUD-09.
- **Toca:** AUD-14 (b), FIN-12, FIN-22, H-96.
- **Construida (2026-10-08, rama `aud9/dinero6`, migración 075):**
  - la tolerancia sigue siendo un porcentaje vacío de fábrica;
  - comando nuevo «Amparar recepciones»: `POST /api/v1/finanzas/cxp/facturas/:id/recepciones`
    (`ampararRecepcionesFactura`, `finanzas.cxp`, revisión esperada del proveedor). Ampara en una factura vigente las
    recepciones de su OC que llegaron después. 422 `RECEPCION_AJENA`, 409 `RECEPCION_YA_FACTURADA` y 409 `YA_ANULADA`;
  - al amparar, el excedente se recalcula con lo recibido que ampara, neto de correcciones. Usa el total de la OC, lo
    facturado antes y la tolerancia guardados al registrar, y nunca sube. Puede quedar en cero y dejar de pedir
    autorización. La base lo repite (`guard_supplier_invoice`, 075). La bitácora dice si pedía y si sigue pidiendo
    autorización, sin importes;
  - interruptor nuevo «El excedente lo autoriza otra persona» (`finanzas.cxp.excedente_autoriza_otra_persona`). Viene
    encendido; sin la clave cuenta como encendido. Se apaga en Configuración › Finanzas y cobranza › Cuentas por pagar,
    con motivo y bitácora. Hoy lo apaga quien escribe `finanzas.cxp` (AUD-116 lo cambia);
  - apagado, quien registró la factura también autoriza su excedente y queda la excepción
    `excedente_autorizado_con_regla_apagada`. La base lo repite (`guard_supplier_invoice_excess_authorization`);
  - pantalla: Facturas de proveedor ofrece «Amparar recepciones» cuando la OC tiene recepciones sin factura. Finanzas ›
    Configuración ya no borra la tolerancia ni el interruptor al guardar;
  - pruebas: `cxp-excedente-recalculo.test.js` (5, con el amparo repetido que no duplica) y
    `tests/erp-compras-calidad-etapa5.e2e.mjs` (dos «AUD-110…», en Chromium y en Firefox).

**AUD-111 [M] · Administración con los dos lados en conteos**
- **Antes:** de fábrica, Administración tiene «Política de conteos» y también ajusta el inventario.
- **Decidida por David (2026-10-08):**
  - se documenta la matriz por rol de fábrica: quién compra, aprueba, recibe, ajusta y cambia la política de conteos;
  - en Configuración › Roles, un aviso visible si una persona reúne «Política de conteos» y «Ajustar inventario»;
  - no se bloquea;
  - va al cuestionario del laboratorio.
- **Toca:** AUD-09 (conteos), INV-09, H-42.
- **Construida (2026-10-08, rama `aud9/inventario6`, sin migración):**
  - Configuración › Usuarios, roles y permisos avisa, sin bloquear, a quien reúne «Política de conteos» y «Ajustar
    inventario»: recuadro en «Roles y permisos», con el rol o la concesión directa de donde le viene cada uno; marca en
    la fila de «Usuarios del laboratorio»; y aviso en vivo en «Gestionar roles…», sin desactivar «Aplicar»;
  - el cálculo vive en `components/configuracion/conteosDosLados.js`. Usa los roles y sus miembros de
    `GET /api/v1/configuracion/roles` y las concesiones directas de alcance laboratorio, que esa lectura informa en
    `directos` desde fadd5f6;
  - matriz por rol de fábrica (de `roles-propuestos.js` y la semilla; la fija `configuracion-conteos-dos-lados.test.js`):

    | Acción (permiso) | Roles de fábrica que la tienen |
    |---|---|
    | Comprar: solicitudes, OC sin precio, proveedores, enviar, cancelar y cerrar OC (`inventario.comprar`) | Administración del laboratorio, Almacén |
    | Capturar precios y registrar cotizaciones (`inventario.costos`; elegir la cotización: costos o aprobar compras) | Pagos y costos, Dirección y, desde el 2026-12-18, Administración del laboratorio (David) |
    | Aprobar solicitudes y órdenes de compra (`inventario.aprobar_compras`) | Administración del laboratorio |
    | Recibir (`inventario.recibir`) | Administración del laboratorio, Almacén |
    | Ajustar inventario: conteos, mermas, bajas, correcciones y carga inicial (`inventario.ajustar`). Desde el 2026-12-18 (David) toda diferencia la aprueba alguien distinto de quien contó o lo envió, sin interruptor; sin diferencias concilia el sistema | Administración del laboratorio, Almacén |
    | Cambiar la política de conteos (`inventario.politica_conteos`, 074) | Administración del laboratorio |
    | Cambiar la política de compras (`inventario.politica_compras`) | Administración del laboratorio |

  - Coordinación y Almacén surten (`inventario.surtir`). Técnico, Calidad, Logística, Finanzas, Dirección y Atención a
    clientes no tienen ninguna de estas acciones. En la instalación real, los roles distintos de Administración se llaman
    «<rol> · propuesta», con los mismos permisos;
  - consecuencia: de fábrica, Administración reúne los dos lados. Se avisa y no se bloquea. La pregunta va al
    cuestionario del laboratorio;
  - pruebas: `tests/conteos-dos-lados.test.mjs` (5, en `npm test`), `configuracion-conteos-dos-lados.test.js` (4, una
    con la concesión directa), `tests/erp-excedente-conteos-aud109-111.e2e.mjs` («AUD-111…», en Chromium y en Firefox) y
    `tests/configuracion-browser/run.mjs` (18/18 con el aviso).

**AUD-112 [O] · Prefijo de las notas de crédito**
- **Antes:** AUD-15 pidió un prefijo propio sin fijar el texto; la etapa 5 usó «NCR-».
- **Decidida por David (2026-10-08):** se confirma «NCR-» para las notas de crédito de clientes.
- **Toca:** AUD-15, H-56.
- Sin código nuevo.

**AUD-113 [O] · Disco compartido por recetas con rendimientos distintos**
- **Antes:** AUD-16 no decía qué rendimiento usan la capacidad y el costo de una unidad abierta (un disco) que comparten
  recetas con rendimientos distintos.
- **Decidida por David (2026-10-08):** se queda así y se documenta:
  - el consumo de cada trabajo lo da su receta;
  - la capacidad restante y el costo por unidad del disco abierto los da la ficha del artículo;
  - el aviso de AUD-16 muestra la diferencia;
  - pregunta al cuestionario del laboratorio: ¿usan un mismo disco para trabajos distintos?
- **Toca:** AUD-16, D7 de Inventarios, H-91.
- Sin código nuevo.

**Al construir AUD-103 a AUD-111 (2026-10-08).** La construcción y la revisión de las tres ramas de la novena tanda
(`ERP-PENDIENTES.md` §13.13) dejaron 7 preguntas. En las 7 David aceptó la sugerencia. AUD-114 a AUD-119 piden código y
se construyeron en la undécima tanda (`ERP-PENDIENTES.md` §13.15). AUD-120 confirma lo construido.

**AUD-114 [M] · Qué no conformidad exime de supervisión**
- **Antes:** desde AUD-103, por API sirve cualquier no conformidad de la misma unidad, aunque esté cerrada o ya tenga
  retrabajo. La pantalla solo ofrece «Crear retrabajo» en las no cerradas y sin retrabajo.
- **Decidida por David (2026-10-08):**
  - solo exime una no conformidad de la misma unidad, abierta y sin retrabajo, como la pantalla;
  - reusar una no conformidad cerrada o ya usada da 409, con explicación;
  - sin no conformidad (inspección o solicitud de la clínica), sigue pidiendo `produccion.supervisar`.
- **Toca:** AUD-103, AUD-04.
- **Construida (2026-10-08, rama `aud11/calidad7`, sin migración):**
  - `crearRetrabajo` (`modulos/calidad.js`) bloquea la no conformidad (`FOR UPDATE`) y exige que sea de la misma unidad
    (422, como antes), no cerrada (409 `NC_CERRADA`) y sin retrabajo (409 `NC_CON_RETRABAJO`);
  - «abierta» se tomó como «no cerrada» (abierta o en revisión), igual que la pantalla. Cuenta como usada cualquier
    retrabajo ligado, sin importar su estado. El 409 vale también para quien supervisa producción;
  - cada 409 dice qué hacer: reabrir la no conformidad, registrar una nueva o crear el retrabajo sin ella, con
    supervisión. Sin no conformidad, sigue el 403 sin `produccion.supervisar` (AUD-120);
  - no hay índice único en la base: el bloqueo de la fila evita que dos retrabajos simultáneos usen la misma;
  - pruebas: `ordenes-seguimiento-etapa5.test.js` (dos casos nuevos).

**AUD-115 [O] · Avisos que quedan resueltos**
- **Antes:** «Orden … regresada a revisión» (AUD-105) y «Conciliación de CJ-… reabierta» (AUD-108) quedan sin leer hasta
  que cada quien los abre.
- **Decidida por David (2026-10-08):** con el mecanismo de AUD-96:
  - «regresada a revisión» se resuelve al aprobar la orden o devolverla otra vez;
  - «conciliación reabierta» se resuelve al volver a conciliar ese efectivo;
  - se ven leídos para todos, también para quien llegue después;
  - no se borra nada.
- **Toca:** AUD-105, AUD-108, AUD-96.
- **Construida (2026-10-08, rama `aud11/avisoscxp`, sin migración propia):**
  - «Orden … regresada a revisión» queda leída para todos (`marcarLeidoParaTodos`) al aprobar la orden o devolverla otra
    vez (`tablero-ordenes.js`);
  - «Conciliación de CJ-… reabierta» queda leída para todos al volver a conciliar ese efectivo
    (`logistica/comandos-caja.js`);
  - los avisos de otra orden u otro efectivo no cambian; un comando rechazado no resuelve nada; no se borra nada;
  - pruebas: `avisos-resueltos-etapa6.test.js` (3) y `tests/erp-avisos-cxp-planificador.e2e.mjs`.

**AUD-116 [M] · Quién apaga «El excedente lo autoriza otra persona»**
- **Antes:** desde AUD-110, lo apaga quien escribe `finanzas.cxp` (`configuracion.gestionar` o `finanzas.configurar`). El
  rol propuesto Finanzas tiene `finanzas.configurar` y `finanzas.cxp`: quien registra la factura puede apagar la regla y
  autorizar su propio excedente.
- **Decidida por David (2026-10-08):**
  - apagarla exige «Política de pagos manuales» (`finanzas.politica_pagos_manuales`, AUD-107), con motivo y bitácora;
  - sin permiso nuevo;
  - el resto de la configuración de CxP, como hoy.
- **Toca:** AUD-110, AUD-107, AUD-23.
- **Construida (2026-10-08, rama `aud11/avisoscxp`, sin migración propia):**
  - `finanzas.cxp` declara `apagarExige` con «Política de pagos manuales» (`ajustes/finanzas.js`). Apagar la regla sin el
    permiso responde 403 `APAGAR_REGLA_NO_AUTORIZADO`. Pide motivo y queda en la bitácora (`configuracion_guardada`);
  - encenderla y el resto de CxP siguen con el permiso de escritura de siempre (AUD-129 lo confirma);
  - en Configuración, a quien no tiene el permiso el interruptor le aparece encendido y deshabilitado, con «Apagarla exige
    el permiso «Política de pagos manuales», que asigna Administración. Encenderla no lo exige.» (`Ambitos.jsx`);
  - pruebas: `cxp-excedente-recalculo.test.js` y `tests/erp-compras-calidad-etapa5.e2e.mjs`.

**AUD-117 [M] · Recálculo del excedente de una factura**
- **Antes:** desde AUD-110, el recálculo pasa por «Amparar recepciones», usa la tolerancia y lo facturado antes que se
  guardaron al registrar, y nunca sube. La base lo repite (`guard_supplier_invoice`, 075).
- **Decidida por David (2026-10-08):**
  - se confirma «Amparar recepciones»: quien concilia elige qué recepciones ampara;
  - se confirma la tolerancia guardada al registrar;
  - el excedente se recalcula con lo vigente (recepciones y facturas vigentes) y puede subir o bajar;
  - si sube por encima de lo autorizado, lo nuevo vuelve a pedir autorización.
- **Toca:** AUD-110, AUD-14 (b), FIN-12. La guarda de la 075 exige hoy que no suba: cambiarla pide una migración nueva.
- **Construida (2026-10-08, rama `aud11/avisoscxp`, migración 078):**
  - `recalcularExcedentes` (`finanzas-cxp.js`) recalcula con lo recibido que ampara la factura, neto de correcciones, y
    lo facturado antes de ella en facturas vigentes de su OC (número de factura menor). Usa el total de la OC y la
    tolerancia guardados al registrar. Puede subir o bajar;
  - se llama al amparar recepciones, al anular otra factura de la misma OC y al corregir una recepción contra OC
    (`inventarios/correcciones.js`). Cada recálculo deja `excedente_factura_recalculado` en la bitácora, sin importes;
  - cada autorización guarda `authorized_excess`, que fija la base: el excedente al autorizar. Lo cubierto es el mayor.
    Si el excedente sube por encima, lo nuevo vuelve a pedir autorización con las mismas reglas;
  - la 078 reescribe `guard_supplier_invoice`, `guard_supplier_invoice_excess_authorization` y
    `check_supplier_application_excess`, cambia la llave de las autorizaciones y da `UPDATE(invoiced_before)` al runtime;
  - las autorizaciones anteriores a la 078 se rellenan con el excedente que tenía la factura;
  - la lista de facturas devuelve `excess_authorized_amount` y `excess_pending` (vacíos sin precios de compra, AUD-40);
  - revisión: una factura anterior a la 074 (sin comparación) no se recalcula, y el aviso «Recepción … corregida» dice que
    no cambia;
  - pruebas: `cxp-excedente-vigente.test.js` y `tests/erp-avisos-cxp-planificador.e2e.mjs`. AUD-126, AUD-127 y AUD-130
    cubren lo que dejó abierto.

**AUD-118 [M] · Devolución parcial sin consumo con requisito técnico o no medible**
- **Antes:** desde AUD-109, si lo devuelto sin consumo es menor que el pendiente, no se registra nada. La línea sigue
  pendiente hasta una solicitud de D20, que también pasa por revisión.
- **Decidida por David (2026-10-08):**
  - se registra la diferencia por lo devuelto y va a revisión técnica (D20);
  - lo que sigue pendiente queda como hoy;
  - requiere una migración nueva: cambia la restricción `inventory_demand_differences_excedente` de la 074.
- **Toca:** AUD-109, AUD-14 (a), D20 de Inventarios.
- **Construida (2026-10-08, rama `aud11/calidad7`, migración 077):**
  - la 077 cambia `inventory_demand_differences_excedente`: una diferencia ligada a una devolución también puede ir a
    revisión técnica (y quedar confirmada o no), siempre con consumo cero, la razón `consumo_cero` y `requisito_tecnico`
    o `no_medible`;
  - `revisionPorExcedente` (`dominio/custodia.js`): si lo devuelto no cubre todo el pendiente (o parte del pendiente ya
    espera revisión), registra la diferencia «no fue necesario» por lo devuelto, ligada a la devolución
    (`return_entry_id`), en revisión, con aviso a Calidad y `partial: true` en la bitácora. La devolución total sigue sin
    ligar (AUD-109);
  - al confirmarla, `revisarDiferencia` no exige resolver el resto de la custodia, y solo libera la reserva si cubre todo
    el pendiente. Lo que sigue pendiente se cierra por D20;
  - el detalle de la línea expone `from_return`;
  - pruebas: `custodia-excedente-revision.test.js` (4 casos de AUD-118).

**AUD-119 [M] · Requisito técnico «mínimo» con consumo cero**
- **Antes:** desde AUD-109, la diferencia queda en revisión, pero Calidad no puede confirmarla: `revisarDiferencia`
  rechaza con `REQUISITO_TECNICO` porque el consumo (cero) queda debajo del mínimo. Solo puede no confirmarla.
- **Decidida por David (2026-10-08):**
  - Calidad la confirma con motivo obligatorio, aunque quede debajo del mínimo;
  - la bitácora y la diferencia guardan la marca «debajo del requisito técnico»;
  - sin motivo, el rechazo de hoy.
- **Toca:** AUD-109, D20 de Inventarios.
- **Construida (2026-10-08, rama `aud11/calidad7`, migración 077):**
  - columna nueva `below_requirement_reason`: es la marca «debajo del requisito técnico» (nula, sin marca). Su
    restricción `inventory_demand_differences_debajo_requisito` exige de 1 a 1000 caracteres, resultado confirmada, causa
    distinta de sustitución y que haya requisitos;
  - `revisarDiferencia` acepta el motivo solo al confirmar. Con el consumo debajo de un mínimo y sin motivo (o en blanco),
    409 `REQUISITO_TECNICO`, como antes. Con motivo, confirma y la bitácora lleva `below_requirement`,
    `below_requirement_codes` y `below_requirement_reason`. Con motivo y sin quedar debajo de ningún mínimo, 422;
  - el detalle de la línea y el CSV de diferencias («Debajo del requisito técnico (motivo)») muestran la marca;
  - pantalla: Inventarios › Diferencias › Revisión técnica muestra un recuadro ámbar y pide «Motivo para confirmar debajo
    del requisito técnico»; «Confirmar» queda deshabilitado hasta escribirlo;
  - pruebas: `custodia-excedente-revision.test.js` (dos casos, y la restricción de la base por su nombre) y
    `tests/erp-excedente-conteos-aud109-111.e2e.mjs` (Chromium y Firefox).

**AUD-120 [O] · Retrabajo de Calidad sin no conformidad**
- **Antes:** AUD-103 se construyó leyendo «con su no conformidad» como condición: sin ella, el retrabajo de Calidad sigue
  pidiendo `produccion.supervisar`.
- **Decidida por David (2026-10-08):** se confirma:
  - sin no conformidad, rehacer una unidad lista pide supervisar producción;
  - con una no conformidad abierta y sin retrabajo (AUD-114), no.
- **Toca:** AUD-103, AUD-114.
- Sin código nuevo.

**Al construir la etapa 6 (2026-10-08).** La construcción y la revisión de las tres ramas de la etapa 6
(`ERP-PENDIENTES.md` §13.14) dejaron 5 preguntas. En las 5 David aceptó la sugerencia. AUD-121, AUD-122, AUD-123 y
AUD-125 piden código y se construyeron en la undécima tanda (`ERP-PENDIENTES.md` §13.15). AUD-124 confirma lo
construido.

**AUD-121 [O] · A nombre de quién corre el planificador**
- **Antes:** desde AUD-100, cada ejecución corre a nombre de quien guardó la revisión vigente del ajuste (quien lo
  encendió), porque la bitácora y `operations` exigen un usuario real del laboratorio. Si esa persona se desactiva, el
  planificador se detiene («Detenido»). Si pierde `configuracion.gestionar` pero sigue activa, sigue corriendo a su nombre.
- **Decidida por David (2026-10-08):**
  - un usuario «Sistema (planificador)», creado al instalar;
  - no inicia sesión, no tiene roles visibles y no aparece en Usuarios ni en los selectores de personas;
  - la bitácora dice «Sistema» y quién encendió el planificador;
  - ya no se detiene si esa persona se va.
- **Toca:** AUD-100, TRV-03. Crearlo pide tocar la instalación (`npm run instalar`) o una migración nueva.
- **Construida (2026-10-08, rama `aud11/avisoscxp`, migración 078):**
  - cuenta «Sistema (planificador)» con `users.system_kind = 'planificador'`. Nace inactiva. La 078 pone un índice único
    por laboratorio, exige que esté inactiva y, con guardas, impide identidades, sesiones, roles, concesiones y vínculos con
    dentistas, y cambiar su nombre o su estado;
  - la crean `npm run instalar` (la bitácora `laboratorio_instalado` lleva `usuario_sistema`), la semilla 010 y el
    migrador en una instalación existente (`completarUsuarioSistema`, `src/migrate.js`), que deja `usuario_sistema_creado`
    atribuido al primer administrador (como AUD-64);
  - no aparece en Usuarios, en su resumen ni en las cuentas de Personal (`configuracion.js`, `system_kind IS NULL`);
    reactivarla o darle un rol responde 409 `USUARIO_SISTEMA`;
  - el planificador corre a su nombre. La bitácora de cada tarea lleva `origen`, `encendido_por`, `encendido_por_id` y
    `revision_planificador`, también la de Equipos desde el cierre (e728c5c). Ya no se detiene si quien lo encendió se va:
    el estado `actor_inactivo` se quitó y existe `sin_usuario_sistema`. La lectura muestra `corre_como`;
  - pruebas: `cuenta-sistema-planificador.test.js` (4), `planificador.test.js` y `tests/instalacion-usuario-sistema.e2e.mjs`
    (con `--instalar`).

**AUD-122 [O] · Qué más corre el planificador**
- **Antes:** desde AUD-100 corre saldos vencidos y alertas de Equipos y Logística. «Órdenes sin avance», que también
  tiene «Evaluar y avisar», y el pronóstico semanal siguen a mano.
- **Decidida por David (2026-10-08):**
  - «Órdenes sin avance» y el pronóstico semanal entran al planificador;
  - cada tarea lleva su propio interruptor, apagado de fábrica;
  - cada ejecución queda registrada igual que hoy.
- **Toca:** AUD-100, TRV-03, INT-11.
- **Construida (2026-10-08, rama `aud11/avisoscxp`, migración 078):**
  - tareas nuevas: «Órdenes sin avance» (`ordenes.sin_avance`) y «Pronóstico semanal» (`inteligencia.pronostico`). Con las
    tres de antes son cinco;
  - cada tarea con su interruptor, apagado de fábrica (`scheduler_settings_versions.tasks`, 078). Una tarea que no existe
    da 422. Encendido sin tareas, el estado es `sin_tareas` y no corre. Una revisión anterior a la 078 sigue corriendo las
    tres tareas de entonces;
  - el pronóstico registra la próxima semana si falta; si ya existe, termina «ok» sin registrar;
  - etapa 6: «Evaluar y avisar» de Finanzas, Logística, Órdenes sin avance y el pronóstico toman un bloqueo consultivo,
    como Equipos: el botón y el planificador ya no duplican el aviso del día;
  - pantalla: un interruptor por tarea y columnas «A nombre de» y «Lo encendió» en «Últimas ejecuciones»;
  - pruebas: `planificador.test.js` y `tests/erp-avisos-cxp-planificador.e2e.mjs`.

**AUD-123 [O] · Códigos técnicos en los mensajes de error**
- **Antes:**
  - los mensajes del servidor que empiezan con un código («PRECIOS_PENDIENTES: …», «CANTIDAD_INVALIDA: …») se ven tal
    cual en los avisos; `tests/erp-pantallas-aud53-55.e2e.mjs` exige ese prefijo;
  - desde H-51, el 400 `DATOS_INVALIDOS` nombra el campo con su identificador técnico en inglés (p. ej.,
    `purchase_date`), y la web lo muestra así.
- **Decidida por David (2026-10-08):**
  - la web quita el código del texto visible; el código sigue en la respuesta y en la bitácora, para soporte;
  - los nombres de campo se traducen con un diccionario («Referencia del paciente»); si un campo no está, dice «un dato
    del formulario»;
  - se ajustan las pruebas que miran el prefijo.
- **Toca:** H-110, H-51.
- **Construida (2026-10-08, rama `aud11/uxresto`, sin migración):**
  - `lib/mensajesError.js`: `ApiError.message` llega sin el código. Un rechazo que solo trae el código recibe un texto. El
    código sigue en `ApiError.code` y el texto original en `ApiError.body`;
  - el 400 `DATOS_INVALIDOS` nombra el campo con `NOMBRES_CAMPO` («Referencia del paciente», «Cantidad» (renglón 2)); si no
    está, «un dato del formulario»;
  - dejaron de mostrar el código los avisos de Configuración, Rutas, Inventarios, Finanzas, Dentistas, Recepción y Surtido.
    Los mensajes de soporte de la cuarentena sí lo muestran: son la proyección técnica del despachador;
  - pruebas: `tests/ux-resto-etapa6.test.mjs` y `tests/erp-uxresto-etapa6.e2e.mjs`; se ajustaron
    `erp-pantallas-aud53-55` y `logistica-cierre-browser`.

**AUD-124 [O] · Barra ejecutiva en Producción al desplazarse**
- **Antes:** AUD-101 se construyó con la barra completa en Producción y Órdenes, pero en Producción se sigue compactando
  al bajar, como antes. La decisión no hablaba del desplazamiento.
- **Decidida por David (2026-10-08):** se confirma:
  - Producción, completa al entrar; se compacta sola al bajar y vuelve al subir;
  - Órdenes, completa siempre;
  - los demás módulos, compacta y plegable.
- **Toca:** AUD-101, H-115.
- Sin código nuevo.

**AUD-125 [O] · Columnas de la tabla de Órdenes en laptops**
- **Antes:** la segunda parte de H-115 («priorizar Trabajo, Clínica e Ingreso en la tabla de Órdenes») no estaba en
  AUD-101 y no se construyó.
- **Decidida por David (2026-10-08):**
  - debajo de 1440 px, siempre visibles Folio, Trabajo, Clínica, Estado, Compromiso e Ingreso/Cobranza (si la sesión las
    ve);
  - las demás, ocultas, con un botón «Columnas» para mostrarlas, que recuerda la elección de cada persona;
  - a 1440 px o más, todas, como hoy.
- **Toca:** H-115, AUD-101.
- **Construida (2026-10-08, rama `aud11/uxresto`, sin migración):**
  - debajo de 1440 px, la tabla de Órdenes muestra siempre Folio, Trabajo, Clínica, Estado, Compromiso, Ingreso y, con
    economía, Cobranza (DEC-5). Compromiso no existía: es una columna nueva con la fecha compromiso. Ingreso es la fecha de
    ingreso;
  - las demás se ocultan con CSS (`min-[1440px]`) y el botón «Columnas» las muestra. La elección se guarda por persona en
    su navegador, con `try/catch` (`components/ordenes/columnas.js`);
  - sin economía no aparecen Cobranza, Monto ni Saldo, tampoco como opción; el «+N» del botón cuenta solo las columnas que
    la sesión puede ver (revisión, 43c4377);
  - a 1440 px o más se ven todas y el botón no aparece;
  - por confirmar con David: se leyó «Ingreso/Cobranza» como dos columnas. Si «Ingreso» quería decir un importe, sobra
    como columna fija;
  - pruebas: `tests/erp-uxresto-etapa6.e2e.mjs` (Chromium y Firefox).


**Al construir la undécima tanda (2026-10-08/09).** La construcción y la revisión de la undécima tanda y de su cierre
(`ERP-PENDIENTES.md` §13.15) dejaron 5 preguntas. David no las respondió: antes de dormir autorizó aceptar todas las
recomendaciones que surgieran. Se aceptó la sugerencia recomendada en las 5 y se le informa para que revierta lo que no le
guste. AUD-126, AUD-127, AUD-128 y AUD-130 piden código y están construidas en `dev` (migración 079 para AUD-127).
AUD-129 confirma lo construido.

**AUD-126 [O] · Aviso cuando sube el excedente de una factura**
- **Antes:** desde AUD-117, cuando el excedente sube, solo lo dicen el aviso «Recepción corregida» a CxP y la bitácora.
- **Aceptada por autorización previa de David (2026-10-08, noche):**
  - aviso propio «Excedente de FP-… subió» a quien autoriza excedentes, con su regla en el catálogo de avisos;
  - sin importes para quien no ve precios de compra (AUD-40).
- **Toca:** AUD-117, AUD-40.
- **Construida (2026-10-08/09, cierre en `dev`, 7585d54, sin migración):**
  - tipo de aviso nuevo `finanzas.excedente_subio`, con audiencia `finanzas.cxp` (`avisos-catalogo.js`). En Configuración
    › Notificaciones: «Excedente de una factura de proveedor subió (quien autoriza excedentes)»;
  - `recalcularExcedentes` lo emite solo cuando el excedente sube y lo nuevo pide autorización; no cuando sube dentro de lo
    ya autorizado;
  - ningún aviso lleva importes, porque la audiencia de la regla se puede cambiar en Configuración;
  - con «lo autoriza otra persona» encendida, no le llega a quien registró la factura;
  - queda leído para todos al autorizar, cuando deja de pedir autorización o al anular la factura;
  - la regla nueva la crea el migrador en una instalación existente (AUD-64); `tests/instalacion-avisos.e2e.mjs` la
    comprueba en la instalación real;
  - pruebas: `cxp-excedente-pagada.test.js` y `tests/erp-cierre-tanda11.e2e.mjs`.

**AUD-127 [M] · Factura ya pagada cuyo excedente subió después**
- **Antes:** desde AUD-117, el recálculo no revierte nada; solo bloquea los pagos nuevos hasta autorizar.
- **Aceptada por autorización previa de David (2026-10-08, noche):**
  - no se revierte ningún pago;
  - la factura queda marcada «pagada por encima de lo autorizado», visible en Facturas de proveedor y en la bitácora;
  - pide una autorización posterior de otra persona de CxP. Con la regla apagada, solo queda la marca.
- **Toca:** AUD-117, AUD-110, AUD-40.
- **Construida (2026-10-08/09, cierre en `dev`, 7585d54 y c8e43b2, migración 079):**
  - tabla nueva `supplier_invoice_overpayment_marks`, solo de alta. Una marca por excedente. La base fija el excedente, lo
    cubierto, lo aplicado y la regla vigente, y solo marca una factura vigente cuyo aplicado pasa de lo que se paga sin
    autorización;
  - bitácora `factura_pagada_por_encima_de_lo_autorizado`, sin importes;
  - la lista de facturas expone `pagada_sobre_autorizado`, `pagada_sobre_autorizado_at`, `pagada_sobre_autorizado_regla` y
    `autorizacion_posterior` (`pendiente`, `autorizada` o `ya_no_se_requiere`; nulo con la regla apagada);
  - «autorizada» exige una autorización registrada después de la marca. Si el excedente bajó sin que nadie autorizara, dice
    `ya_no_se_requiere` (revisión, c8e43b2);
  - la autorización posterior usa el comando de siempre; su bitácora agrega `autorizacion_posterior: true`;
  - con la regla apagada, una factura sin saldo deja de pedir autorización; con saldo, la sigue necesitando para pagar el
    resto, porque la base lo exige;
  - interpretación: la «otra persona» es distinta de quien registró la factura, con la regla vigente de siempre. No se
    excluye a quien aplicó el pago, porque no estaba decidido;
  - pantalla: `ComprasCxP.jsx` muestra la marca y el diálogo lo explica. Dirección ve la marca sin importes;
  - pruebas: `cxp-excedente-pagada.test.js` y `tests/erp-cierre-tanda11.e2e.mjs`.

**AUD-128 [O] · Barra ejecutiva en el teléfono** · **Superada (2026-12-06): DD, 2026-12-05 (`feat/ux-auditoria-f2`): la barra principal se rediseñó y AUD-66 se anuló.**
- **Antes:** desde AUD-101 y AUD-124, en Órdenes la barra sigue completa en el teléfono y ocupa el inicio de la pantalla.
- **Aceptada por autorización previa de David (2026-10-08, noche):**
  - en pantallas de teléfono (menos de 768 px de ancho), la barra va compacta en todos los módulos, también Órdenes y
    Producción;
  - en escritorio, como decidieron AUD-101 y AUD-124.
- **Toca:** AUD-101, AUD-124, H-114.
- **Construida (2026-10-08/09, cierre en `dev`, da830e2 y dd9153d, sin migración):**
  - por debajo de 768 px (`CONSULTA_TELEFONO`, `ExecutiveBar.jsx`), la barra va compacta y sin botón de desplegar en todos
    los módulos;
  - la barra sigue el ancho por sí misma (`usePantallaTelefono`, con `matchMedia`); así no se vuelve a dibujar el módulo
    abierto (dd9153d);
  - en escritorio no cambia nada. H-114 sigue ocultando la barra plegable por debajo de 640 px;
  - pruebas: `tests/navegacion-etapa6.test.mjs` y `tests/erp-cierre-tanda11.e2e.mjs` (Chromium y Firefox).

**AUD-129 [M] · Encender la regla «el excedente lo autoriza otra persona»**
- **Antes:** desde AUD-116, solo apagarla pide «Política de pagos manuales».
- **Aceptada por autorización previa de David (2026-10-08, noche):** se confirma:
  - encenderla no pide ese permiso: endurecer el control no es una excepción;
  - apagarla, sí.
- **Toca:** AUD-116, AUD-107.
- Sin código nuevo.

**AUD-130 [O] · Aviso de excedente en una factura ya pagada con la regla apagada**
- **Antes:** una factura ya pagada y sin saldo, con «el excedente lo autoriza otra persona» apagada, recibía igual el
  aviso «Excedente de FP-… subió», aunque no había nada que autorizar. Nadie podía resolverlo.
- **Aceptada por autorización previa de David (2026-10-08, noche):**
  - en ese caso no se emite el aviso;
  - la marca de AUD-127 queda;
  - con la regla encendida o con saldo pendiente, como antes.
- **Toca:** AUD-126, AUD-127.
- **Construida (2026-10-09, `dev`, d53f047, sin migración):**
  - `recalcularExcedentes` no emite el aviso si la regla está apagada y la factura no tiene saldo;
  - en el mismo commit, `registrarFacturaProveedor` vacía lo recibido, la diferencia, el total de la OC, lo ya facturado y
    el excedente cuando la sesión no ve precios de compra (AUD-40), como «Amparar recepciones» y la lista. Hoy esa rama no
    se alcanza: el comando exige `finanzas.cxp`, que ya ve esos precios;
  - pruebas: `cxp-excedente-pagada.test.js` (sin aviso con la regla apagada y sin saldo; con aviso con saldo o con la regla
    encendida; y la rama con precios de «Registrar factura»).

**Al corregir el volumen en CI (2026-10-09).** El job de volumen falló con el pool lleno en la ronda del tablero
(`ERP-PENDIENTES.md` §13.17). Entre las opciones que dejó la revisión, no calcular el estado de materiales de lo entregado
necesitaba la confirmación de David. Se aceptó por su autorización previa; David debe revisarla.

**AUD-131 [M] · Estado de materiales de lo entregado o cancelado en las listas**
- **Antes:** GET /tablero/ordenes y GET /produccion/unidades calculaban en cada lectura el estado de materiales de cada
  orden y de cada UP de la lista, también de lo entregado o cancelado en la ventana de historial (30 o 60 días): la mayor
  parte de las filas. Con PostgreSQL limitado a 1,5 CPU, la ronda del tablero con 20 usuarios quedaba entre 4,3 y 5,2 s,
  pegada a los 5 s de espera del pool.
- **Aceptada por autorización previa de David (2026-10-08, noche):**
  - en las listas GET /tablero/ordenes y GET /produccion/unidades no se calcula el estado de materiales de lo ya
    entregado o cancelado. La lista ya lo muestra como entregado o cancelado;
  - el detalle de la orden o de la UP lo sigue calculando al abrirla, con las correcciones posteriores incluidas;
  - nada cambia para lo abierto.
- **Toca:** D1, D20, H-12, H-13, AUD-98.
- **Construida (2026-10-09, `dev`, sin migración):**
  - la lista de órdenes da `materials_status: null` («no aplica») a la orden con `delivered_at` o `cancelled_at`, también
    con el filtro Cobranza › Por decidir (`baseSql({materiales: 'abiertas'})`, `tablero-ordenes.js`). La de Producción ›
    Unidades, a la UP `entregada` o `cancelada` (`produccion.js`);
  - el detalle de la orden (GET /tablero/ordenes/:id) y Consumo por UP de Inventarios (lista y detalle) lo siguen
    calculando con la misma definición (`estadoMaterialesSql`);
  - web: la columna Materiales de Órdenes muestra «—», con «No aplica: la orden está entregada o cancelada» en el `title`,
    en lugar de «Sin material». Las tarjetas de Órdenes y la tarjeta de la UP entregada dejan de mostrar el chip de
    materiales (sin estado no pintan nada). Calidad y los bloqueos por material de Producción no cambian, porque ya dejaban
    fuera lo entregado. No hay filtros ni contadores por estado de materiales que cambien para lo abierto;
  - junto con las conexiones calientes del pool (ajuste técnico, sin decisión), la ronda emulada bajó a entre 2,3 y 3,9 s,
    sin respuestas 503 (`ERP-PENDIENTES.md` §13.17);
  - pruebas: `materiales-listas.test.js`, y las suites de navegador de Órdenes y Producción en verde.
- **Revisión (2026-10-09):** el diff no cambia nada de lo abierto, el detalle sigue calculando y no se pierde ningún filtro
  por `laboratory_id` ni sale información económica. Repetida la emulación, 4 de 30 rondas pasaron de 4 s (hasta 4 972 ms,
  sin 503). Se agregó un ajuste técnico sin decisión: la lista de Producción › Unidades usa una sentencia preparada con el
  plan genérico forzado solo para ella (se ahorra unos 15 ms de planificación por petición). Con él, 30 rondas entre 2 314
  y 3 438 ms, mediana 2 755 ms, sin 503 (§13.17).

**AUD-132 [O] · Conexiones de la API a la base**
- **Antes:** la API abría como máximo 10 conexiones a PostgreSQL. En la prueba de volumen de GitHub (20 personas, 112
  lecturas en el mismo instante), 5 peticiones esperaban más de 5 s por una conexión libre y recibían 503, aun después de
  optimizar las lecturas (§13.17: de 21 a 5).
- **Decidida por David (2026-10-09):** 20 conexiones por defecto en desarrollo, pruebas, CI y producción, configurable por
  instalación con `DB_POOL_MAX` (en desarrollo, `ERP_DB_POOL_MAX`). La espera máxima por conexión sigue en 5 s y los
  presupuestos no cambian.
- **Construida (2026-10-09):** `apps/api/src/config.js`. En una rama de prueba con 20 conexiones, el job de volumen de
  GitHub pasó: 112/112 sin error, ronda de 5,6 s (presupuesto 8 s).

### 4.14 P7 · opción A: una versión compartida por módulo (2026-10-14)

El 2026-10-14, tras seis días de Claude y Codex sin cerrar la puerta de aceptación P6/P7 (cinco minutos, veinte actores,
copia anual sintética), David recibió el diagnóstico desde los principios y tres opciones, eligió la **opción A** («una
versión compartida por módulo, construida una vez fuera de la petición») y, entregado el plan por sprints, dijo «adelante
con el plan, impleméntalo». El plan vive en `ERP-P7-PLAN-OPCION-A.md` (esta carpeta); cada sprint cierra con su informe
(`ERP-P7-SPRINT-0-INFORME.md`, …). La evidencia del diagnóstico está fuera del repositorio, en
`../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/`. Aquí se registran las decisiones que el plan necesita de
David, con su «Hoy», su fecha límite y el valor por omisión que se aplica si no hay respuesta. Ninguna crea reglas
fiscales, comerciales ni clínicas: donde falta un dato del laboratorio (D-A6) se mide con dos supuestos y la pregunta entra
al cuestionario de levantamiento.

**Autorizaciones derivadas de «adelante con el plan, impleméntalo» (interpretación registrada por la sesión el
2026-10-14; David puede acotarla en cualquier momento):** commits locales por sprint y de resguardo en la rama
`feat/p7-version-compartida` (D-A5d); cuota de 4 vCPU durante las corridas que lo requieran y configuración del contenedor
PostgreSQL de pruebas existente, con poda de bases de prueba huérfanas marcadas «entorno-prueba» (D-A5a); refrescador en
proceso disparado por el commit, como opción de la API que se puede apagar (D-A5b, sprint 1). **No cubre** push, PR,
fusión en `dev`, despliegues, cambios en Railway, servicios pagados ni recursos de nube: cada uno sigue necesitando su
petición explícita (D-A5e y sprint 5).

**D-A1 [O] · Frescura tras una escritura confirmada**
- **Hoy:** estricta a nivel de instantánea: el lector cuya instantánea ve una marca nueva recalcula.
- **Resuelta para cuatro listas (LIS-30, David, 2026-11-20):** Órdenes, Tablero de producción, Consumo UP y Diferencias son
  **acotadas**: foto de hasta 30 s (`ERP_FRESCURA_LISTAS_S`, de 1 a 30) con «Actualizado hace…» visible, y quien escribió
  lee exacto en su sesión. Construido en `feat/lis-30` (2026-11-26); detalle en `ERP-P7-FRESCURA-PLAN.md`. Para lo demás
  sigue lo de arriba.
- **Por decidir:** **estricta** (todo lector posterior al commit ve el dato nuevo y espera al único productor en curso) o
  **acotada** (recibe la última versión completa con su hora visible; quien escribió sí espera a su propia escritura).
- **Afecta a:** sprints 1 y 3. **Fecha límite:** fin del sprint 0, con la cifra del productor único tras escritura medida
  en la corrida (c). **Valor por omisión:** estricta.
- **Cifra medida (sprint 0, 2026-10-14):** productor único tras escritura ≈1,25 s si la escritura no toca UP y ≈2,3–2,6 s
  si avanza una UP (la fuente de unidades también se invalida), con 20 lectores simultáneos; 1,4 s a concurrencia 1. Se
  aplica el valor por omisión (estricta) hasta que David decida; con el refrescador (D-A5b) la espera solo ocurre si la
  escritura cae dentro de ese intervalo antes de la lectura.

**D-A2 [O] · Frescura de la auditoría de inventario que calcula Salud** · **Aplicada por omisión, revisable (2026-12-06): valor por omisión aplicado y construido (`docs/ERP-P7-SPRINT-4A-INFORME.md`, `docs/ERP-P7-INFORME-FINAL.md`); sin respuesta de David. Confirmación en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Hoy:** se recalcula entera en el siguiente GET de Salud tras cualquier marca.
- **Por decidir:** estricta (un solo productor con espera) o acotada (último estado auditado con marca visible).
- **Afecta a:** sprints 1b y 4a. **Fecha límite:** fin del sprint 1. **Valor por omisión:** estricta.

**D-A3 [O] · Umbral de memoria de la API** · **SUSTITUIDA el 2026-11-18**
- **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. El arnés ya no reprueba por memoria: se retiró `dev/erp/volumen/memoria-api.mjs` y su umbral en las puertas de cinco minutos, cadencia fija, jornada, uso real y Railway; la memoria se sigue midiendo en los informes. Lo que sigue en esta ficha es historial.
- **Hoy:** 512 MiB en el arnés desde el 2026-10-12, «provisional, sin confirmación»; medido 624 MiB local y 702 MiB en
  Railway (`VmRSS`); la cifra local de macOS no es comparable con la de Linux.
- **Por decidir:** si 512 MiB es el límite del host real o una herencia del plan; se mide como `VmRSS` en Linux.
- **Afecta a:** sprints 2 y 4a. **Fecha límite:** fin del sprint 0. **Valor por omisión:** 512 MiB como objetivo; metas
  intermedias en meseta y transitorio; dos versiones compactas en memoria como tope.
- **Cifras medidas (sprint 0):** sonda local de macOS 558–820 MiB de RSS máximo y 833–919 MiB de heap máximo; meseta tras
  `gc()` 158–218 MB; transitorio por oleada 150–390 MB (solo Producción). Sin respuesta de David: se aplica el valor por
  omisión.
- **Decidida (David, 2026-10-15):** se mide `VmRSS` de la API en un contenedor Linux local con la imagen de
  `Dockerfile.api` antes de producción (preparación del sprint 5); si el margen frente a 512 MiB es justo, se acotan los
  calentadores de arranque o las versiones en memoria.
- **Medido (2026-10-15, 08:09–08:59, `ERP-P7-D-A3-INFORME.md`):** en Linux, con la imagen de `Dockerfile.api` y la puerta
  de siempre, `VmHWM` 913–1 233 MiB en la mixta y 789–1 410 MiB en solo Producción; el heap solo llega a 610–881 MB. La
  sonda del Mac subestima la memoria (macOS comprime y no cuenta lo comprimido: heap 836 MB con RSS 570 MiB), así que
  ninguna comprobación «≤ 512 MiB» del Mac acredita memoria. `MALLOC_ARENA_MAX=2` recorta lo retenido tras GC pero no el
  orden de magnitud. **512 MiB no es alcanzable con el diseño actual. Pendiente de David:** (a) aceptar la cifra (tope
  ≥ 1,5 GiB en el host, puerta con `VmHWM` en Linux ≤ 1,25 GiB); (b) sprint para bajar el heap; (c) cerrar antes la
  puerta diurna. Recomendación: (a) y luego (c).
- **Decidida (David, 2026-10-15, «1 a y c»):** (a) se acepta la memoria medida: tope del contenedor de la API ≥ 1,5 GiB
  en el host, la puerta mide `VmHWM` en Linux (`--api-contenedor`) con umbral de 1,25 GiB y la sonda RSS del Mac deja de
  acreditar memoria; (c) el siguiente sprint cierra la puerta diurna (corridas siempre en horario activo, ≥ 08:00 de los
  datos sintéticos). La agrupación por minuto de las salidas de la ventana de 30 días (D-A5c) **no** se eligió: la
  frontera sigue exacta.
- **Formateador ICU de las exportaciones CSV (David, 2026-10-15, «Si»):** autorizado el arreglo mecánico con paridad
  exacta (un `Intl.DateTimeFormat` por exportación en Diferencias, Órdenes e Inventarios). El filtro por fila de
  `tablero-produccion.js` (líneas 398 y 405) usa el mismo patrón y queda fuera de esa autorización.
- **Railway (David, 2026-10-15, «hazlo TODO tú por mí»):** autoriza a la sesión el acceso CLI al proyecto de pruebas
  12d066fd, el token de proyecto y la ampliación del volumen PostgreSQL de rendimiento. El inicio de sesión de la cuenta
  dueña lo aprueba David en su navegador (la sesión no introduce contraseñas ni concede OAuth).

**D-A4 [O] · Puerta de GO**
- **Hoy:** GO = ráfaga de cinco minutos, donde el «p95» es el máximo de 6–19 muestras y las rondas frías también deciden.
- **Por decidir:** mantener esa ráfaga como GO o adoptar la cadencia fija con ≥100 muestras por ruta, dejando la ráfaga
  como alarma de estrés.
- **Afecta a:** sprints 3–5. **Fecha límite:** fin del sprint 1. **Valor por omisión:** se reportan ambas; GO = cinco
  minutos.
- **Cifras al cierre de la noche (2026-10-15, código final 8d3dec6, dos repeticiones):** la puerta pasa en la ventana
  sostenida completa, en las rondas 2 y 3 y en toda la ronda fría salvo **Salud: 2 027 y 2 174 ms frente a 2 000** (el
  primer cálculo de Salud por perfil tras arrancar la API; no se puede precalcular al arrancar porque su clave depende de
  la visibilidad del perfil y de Equipos leído con la sesión). Es la única diferencia entre la puerta actual y el verde.
  Opciones: aceptar la ronda fría de Salud con ese margen, pedir la optimización de las consultas propias de Salud, o
  mantener la regla y seguir.
- **Decidida (David, 2026-10-15, «adelante» a la recomendación):** la ronda fría (primera lectura de cada módulo tras
  arrancar la API) se **reporta pero no bloquea el GO**; GO = ventana sostenida y rondas 2–3 de la puerta de cinco minutos.
  Además, un día con puerta de abandono para las consultas propias de Salud (salidas, coberturas, conflictos y brechas):
  si al final Salud en frío no queda bajo 1,8 s, se deja así.
- **Resultado del día de Salud (2026-10-15):** abandonado por su puerta. Las fases de Salud son secuenciales aunque solo
  dos dependen de otra; lanzarlas en paralelo (rama local `perf/salud-fases-concurrentes`, 77/77 pruebas) dejó Salud en
  frío en 2 409 / 2 385 ms, peor que sin el cambio (2 027–2 270): en la ronda fría la base de 2 vCPU ya está saturada
  por los demás módulos y Diferencias calcula 3,2–3,6 s a la vez. Antes se probó calentar Salud al arrancar (8,45 s de
  arranque, sin mejora; revertido). La rama queda sin fusionar como evidencia.
- **Margen de arranque (2026-10-15):** con el calentamiento en espera, el arranque varió 6,7–8,45 s en ocho corridas (regla
  del arnés: 8 s). Se probó dejar solo el tablero bloqueante y calentar lo demás tras escuchar: arranque 3,3–3,8 s, pero
  los calentadores compitieron con la ronda fría (Salud 8,9–10,3 s, Diferencias 6,5–7,5 s) y con la primera oleada
  (Órdenes 1 037, Consumo 1 115 ms en una corrida); descartado sin subir.
- **Regla de arranque decidida (David, 2026-10-15):** la regla del arnés sube de 8 a 10 s
  (`verificar-concurrencia.mjs`); los calentadores se quedan como están.

**D-A5a [T] · Capacidad y configuración del contenedor PostgreSQL de pruebas**
- **Hoy:** 2 vCPU, 3 GiB y valores de fábrica (`shared_buffers` 128 MB para 7,1 GB, `work_mem` 4 MB, `jit` on); 50 bases
  y 118 GB en el clúster al 2026-10-14 (podadas esa noche a 18 bases y 21 GB); disco del Mac al 96 % (71 % tras la poda).
- **Decidida (2026-10-14, derivada de «adelante con el plan»):** `docker update --cpus 4` solo durante las corridas (b);
  `ALTER SYSTEM` (`shared_buffers` 768 MB, `work_mem` 32 MB, `effective_cache_size` 2 GB, `jit` off) con reinicio del
  contenedor existente; poda de bases «entorno-prueba» huérfanas conservando las copias anuales y las de Codex; sin
  proyecto Compose nuevo. Se registra en el informe del sprint 0 con `pg_settings` y la lista podada.
- **Ejecutada (2026-10-14, 19:35 y 21:11):** 32 clones podados (118 GB → 21 GB); configuración aplicada y conservada;
  cuota a 4 vCPU solo durante las dos corridas (b) y restaurada a 2. Resultado: la puerta siguió fallida (ver informe).

**D-A5b [T] · Refrescador en proceso disparado por el commit**
- **Hoy:** no existe; el primer lector produce dentro de su petición; `registrarTrasConfirmacion` del candidato corre
  antes del COMMIT y no sirve.
- **Decidida (2026-10-14, derivada de «adelante con el plan»):** se construye en el sprint 1 como opción de la API
  (`options.refrescador`, apagada en pruebas que no la piden), con reserva sincrónica, coalescencia y conexión propia fuera
  del cupo de 20. Si David lo acota, el sprint 1 se limita a «el primer lector tras la marca es el único productor».
- **Extensión aplicada por omisión (2026-10-15, sprint 4a; revisable):** refrescador de lecturas para la auditoría de
  inventario de Salud, el consumo por UP, las diferencias y el corte de Órdenes (`refrescador-lecturas.js`). Tras un
  COMMIT con marca produce las claves que los lectores pidieron en los últimos diez minutos (dos por caché), con reserva y
  coalescencia como el del tablero, en serie y con una conexión propia. Motivo medido: en la puerta mixta la oleada
  posterior a la escritura falla porque cada módulo arranca su único productor cuando llega la oleada, todos a la vez
  (Salud 8,3 s con un solo lector, Diferencias 7,1 s, Consumo 5,6 s, corte de Órdenes 2,9 s; sprint 1, tanda 1). Costo:
  con escrituras continuas, un recálculo de cada módulo leído recientemente por cada tanda de commits agrupados (fuera de
  la petición); un módulo que nadie mira no se recalcula. Se apaga con `options.refrescador` (todo) o
  `options.refrescadorLecturas:false` (solo este). El plan (§3, 4a) preveía para esta falla volver a la decisión de host
  (C); se intenta antes esta palanca porque es la misma que resolvió Producción en el sprint 1.
- **Ampliada en el sprint 3 (2026-10-15, por omisión, revisable):** Salud también es refrescable (reutiliza las lecturas
  de otros módulos de la petición original y aborta sin guardar si falta alguna); el refrescador del tablero deja lista
  la versión del corte cuando hubo cortes en los últimos diez minutos y no hay otro refresco esperando; y con
  `calentarConexiones` la API prepara antes de escuchar el tablero, la auditoría de inventario y los cortes por defecto de
  Órdenes y Consumo (arranque ≈7 s; regla del arnés 8 s, 10 s desde el 2026-10-15).
- **Extensión confirmada (David, 2026-10-15):** el refrescador de lecturas (Salud, auditoría, consumo, diferencias y
  corte de Órdenes) y el arranque en caliente quedan como están.

**D-A5c [T] · Temporizador interno en fronteras temporales** · **Aplicada por omisión, revisable (2026-12-06): aplicada por omisión el 2026-10-15 (`docs/ERP-P7-SPRINT-3-INFORME.md`); sin respuesta de David. Confirmación en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Hoy (antes):** la caducidad en la hora en punto, el día y la ventana de 30 días la pagaba el primer lector.
- **Cifras medidas (tanda 2 del sprint 1, 2026-10-15):** en la copia anual un evento sale de la ventana móvil de 30 días cada ≈12 s en horario activo (≈289 por hora en el borde), así que la versión caduca entre oleadas aunque no haya escrituras; en 2 de 4 corridas con escritura en t=0 el Resumen de la oleada siguiente subió a 947–1 163 ms por `expired` (meta ≤ 500). Con el volumen real (≈100 órdenes/día) la frecuencia es del mismo orden.
- **Aplicada por omisión (2026-10-15, derivada de D-A5b; revisable):** el refrescador recibe la vigencia de cada versión producida y, al vencer, reserva y reconstruye como si hubiera una marca (`refrescador-tablero.js`, contadores `fronteras_programadas`; prueba «frontera de la ventana de 30 días»). Se apaga con el refrescador. Costo esperado en la copia anual: ≈1 refresco cada ≈12 s (≈1,4 s de productor en caliente), medido en la tanda 3. Alternativa si el costo resulta alto: cuantizar la frontera de la ventana al minuto (decisión de producto: una UP saldría de «últimos 30 días» hasta 59 s tarde).
- **Afecta a:** sprint 1 (construida) y 3. **Fecha límite:** cumplida.

**D-A5d [T] · Commits locales por sprint y de resguardo**
- **Hoy (antes):** 112 archivos sin commit en el worktree; nada del 13–14 de octubre en commit alguno.
- **Decidida (2026-10-14, derivada de «adelante con el plan»):** rama `feat/p7-version-compartida` sobre a99dd4b con los
  commits 2eb6a9e (correcciones de caché), bbf156b (trazas de diagnóstico), 39e00a2 (resguardo sin despliegue) y f7f7b65
  (sondas P6). Sin push.

**D-A5e [T] · Push de resguardo y PR de `feat/p7-railway-20261012`** · **Superada (2026-12-06): P7 está en `dev` (PR #36, #58 y #69).**
- **Hoy:** 25 commits solo en este Mac (a99dd4b).
- **Por decidir:** push de resguardo sin PR y PR a `dev` con esos 25 commits más el de correcciones de caché, para que A
  parta de `dev`.
- **Fecha límite:** fin del sprint 0. **Valor por omisión:** A sigue apilada y su PR final incluirá esos commits.
- **Estado al cierre del sprint 0 (2026-10-14):** sin respuesta; se aplica el valor por omisión. Sin push de nada.

**D-A6 [L] · Personas conectadas a la vez y frecuencia de escrituras en pico**
- **Hoy:** supuestos de prueba: 20 sesiones y 1 escritura cada 360 s en el arnés; «100 órdenes/día, 20 a la vez» del
  volumen real (ver `volumen-real-laboratorio`), sin cifra de escrituras por hora en pico.
- **Por decidir (laboratorio):** cuántas personas usan el ERP a la vez y cuántas capturas y eventos de estación por hora
  en el pico.
- **Afecta a:** coalescencia (sprint 1) y persistencia de versiones (sprint 2). **Fecha límite:** fin del sprint 1.
  **Valor por omisión:** se mide con dos supuestos (1 escritura cada 10 s y 1 por segundo) y la pregunta entra al
  cuestionario de levantamiento como bloqueante.

**D-A7 [T] · Marcas que invalidan Producción sin cambiar su fuente** · **Aplicada por omisión, revisable (2026-12-06): valor por omisión, no se hace (`docs/ERP-P7-SPRINT-0-INFORME.md`); sin respuesta de David. Confirmación en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Hoy:** cualquier transacción que deje marca en `health_changes` (comandos confirmados y rechazados, outbox,
  planificador, notificaciones) invalida el tablero; solo unidades e historial tienen marcas por alcance (100 y 101).
- **Por decidir:** migración nueva al estilo de la 096 que exima las marcas sin efecto sobre Producción.
- **Fecha límite:** día 1 del sprint 1, con el conteo de causas del día 3 del sprint 0. **Valor por omisión:** no se hace;
  el refrescador absorbe esas marcas.
- **Conteo del sprint 0:** en 300 s de carga con una escritura, 2–4 marcas: una por comando no exento y 0–1 del outbox;
  planificador apagado. Sin cola pendiente no hay marcas espurias que justifiquen una migración ahora; se aplica el valor
  por omisión.

**D-A8 [O] · Reloj del corte de Producción** · **Aplicada por omisión, revisable (2026-12-06): valor por omisión, el del POST (`docs/ERP-P7-SPRINT-1-INFORME.md`); sin respuesta de David. Confirmación en «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`.**
- **Hoy:** el del POST (`corte` = `transaction_timestamp` del POST; SLA y riesgo calculados con él).
- **Por decidir:** conservarlo o usar el de la versión por generación.
- **Afecta a:** sprint 2. **Fecha límite:** fin del sprint 1. **Valor por omisión:** el del POST.

**D-A9 [O] · Si tras el sprint 4a la puerta falla solo por los cortes de Órdenes o de Consumo**
- **Hoy:** Órdenes 465/243 ms en rondas calientes (cumple) y 639–640 ms en oleadas saturadas, 2 365 tras la escritura;
  Consumo 388/293 ms calientes (cumple), 1 458–1 823 junto a un corte de 3 967 ms, 6 688 tras la escritura.
- **Por decidir:** hacer 4b/4c (descriptor sobre versión por generación) o aceptar por módulos.
- **Fecha límite:** fin del sprint 4a. **Valor por omisión:** 4b.
- **Decidida (David, 2026-10-15, «4b de D-A9»):** para la puerta diurna no se acepta por módulos: se sigue la rama
  «descriptor sobre versión por generación». El 4b (Órdenes) ya está en `dev` desde P7 (informe del sprint 4b), así que
  lo pendiente de esa rama es el 4c (Consumo), precedido de un diagnóstico diurno por fases de Órdenes y Consumo; las
  metas se miden en horario activo.
- **Diagnóstico diurno y decisión (David, 2026-10-15, «vamos con la 1»):** con la evidencia de la mañana, Consumo falla
  de día porque su caché vence con la ventana de entregadas y el temporizador D-A5c solo cubría el tablero; Órdenes no
  es diurno (oleada posterior a la escritura en Linux). Opciones presentadas: (1) temporizador de fronteras para las
  lecturas refrescables, (2) agrupar por minuto, (3) aceptar como la ronda fría. Elegida la **(1)**, con puerta de
  abandono hacia la (2). Plan: `ERP-P7-PUERTA-DIURNA-PLAN.md`.

---


### 4.15 Respuestas del laboratorio (2026-11-09)

Las respuestas del laboratorio y las decisiones de David del 2026-11-09 están en
[`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`](../../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md) y
**prevalecen** sobre este documento: lo que las contradiga se modifica. Su §9 dice dónde cae cada punto en el código y
su §4, en qué orden se hace. Aquí se registra lo que queda abierto fuera de Captura:

- **Cobros (§6):** C3 y C4 (efectivo sin IVA, transferencia más IVA; cobro mensual y semanal por cliente), N2 (dónde se
  aplica el 10% y dónde se guarda el IVA, si el cargo ya está congelado) e I-2 («ingresado» = aceptado).
- **Cobro del mensajero (§6):** doble registro independiente del efectivo, con aviso a los directores. Espera N4 (cuenta
  del mensajero) y N5 (roles de director).
- **Pago a técnicos (§7):** esquema por técnico, salario de garantía, reparto 50/50 por enfermedad, retrabajo ligado al
  técnico, importación de tarifas (ARR-10). Choques abiertos: C7 (30% al trabajador) frente a DEC-3, C8, C9 (vacaciones),
  N8 (penalizaciones automáticas de la semilla) y N9 (turnos por técnico).
- **Accesos, archivos y respaldos (§8):** N5, permisos por puesto con las políticas laborales (ACC-01), carga de archivos
  históricos (ACC-02) y respaldos automáticos según AUD-17, que esperan autorización.

#### Roles · aceptar órdenes solo Producción · Decidida por David (2026-12-09), código pendiente
«Por aceptar y aceptar una orden que está en revisión debe ser tarea solo de Producción»: `ordenes.revisar` solo en
«Coordinación de producción». Aplicado en datos de Railway y del portal local el 2026-12-09; los roles de fábrica
(`roles-propuestos.js`) siguen dándolo a Administración y Dirección. Pendiente en `ERP-PENDIENTES.md` («Roles · «Por
aceptar» y aceptar órdenes solo para Producción»).

## 5. Alcance excluido

**Estados:**
- **Acordada:** consta en la conversación.
- **Respaldada por documento:** decisión documentada del usuario o regla del repositorio.
- **Condicionada:** la regla del repositorio exige autorización explícita.
- **Alcance por confirmar:** no se encontró evidencia de acuerdo; la razón que se dio fue técnica o del encargo a los
  agentes.

En todos los casos, mientras no se confirme, la función sigue fuera de esta fase, y la interfaz ya lo indica.

| ID | Exclusión | Dónde aparece | Evidencia de acuerdo (cita) | Estado | Pregunta para confirmar |
|---|---|---|---|---|---|
| E-01 | Chat con el dentista | Matriz :103 («fuera de alcance: sin mensajería externa») | Parcial. El portal es «solo vista interna del laboratorio (sin acceso externo)» (conversación), así que el dentista no tiene acceso. *(2026-10-04: E-10 se sustituyó para los pedidos desde el portal de la clínica; el chat sigue por confirmar.)* Restricción del encargo: «No añadas … servicios de pago sin necesidad demostrada». SPEC-03 §1 dejó fuera del primer corte notificaciones y portal, pero dice: «No se eliminan esas necesidades del ERP». No hay acuerdo explícito sobre el chat | **Alcance por confirmar** *(Captura de orden, 2026-10-05: Resuelta para la captura por decisión de David (2026-10-05, DEC-CAP-44): entra el chat de la orden (R-238 a R-240). Se pide al registro del ERP anotarla así; esta SPEC no lo edita. Fichas: DEC-CAP-44.)* | ¿Confirma que en esta fase no habrá chat con el dentista, ni dentro del sistema ni por canal externo, y que la comunicación sigue fuera del ERP? |
| E-02 | Reglas fiscales: IVA, CFDI, retenciones, ISR e IMSS de nómina, facturación electrónica | Matriz :177; reporte; informe Configuración f1 («Facturación y reglas fiscales»); Dentistas («Datos fiscales no se capturan»); `comercial.precios.mostrar_iva_incluido` sin efecto | AGENTS.md: «No crear reglas fiscales, comerciales, clínicas ni identificadores productivos sin información confirmada». `ERP-DISENO.md` §2.2: «Sin reglas fiscales (IVA, CFDI, retenciones) ni identificadores productivos inventados». `payroll.contract.md` §3: «Cualquier retención o cálculo fiscal: fuera de este módulo hasta definición legal confirmada». *Matiz:* es «fuera mientras no haya información confirmada», no un descarte; `ORIGEN_Y_SEPARACION.md` lista la facturación como pendiente P1 | **Respaldada por documento** | ¿Confirma que facturación (CFDI), IVA, retenciones e ISR/IMSS quedan fuera de esta fase y se especificarán con asesoría fiscal más adelante? |
| E-03 | Correo de acceso y segundo factor en «Mi cuenta» | Matriz :226 («proveedor de identidad») | Solo técnica. SPEC-03 §2 propone Keycloak para «separa[r] gestión de credenciales de reglas ERP» y deja pendiente «quién operará ese servicio». No hay acuerdo sobre la función | **Alcance por confirmar** | ¿Acepta que el correo de acceso y el segundo factor se administren solo en Keycloak, fuera de la app? ¿Exige segundo factor a algún rol? (TRV-04) |
| E-04 | Aprobación por la clínica | Matriz :272 («no definido») | El acceso externo **sí** está acordado fuera (conversación), así que la clínica no puede aprobar dentro del sistema. *(2026-10-04: E-10 se sustituyó; los pedidos desde el portal de la clínica ya están dentro del alcance de Captura de orden.)* La regla de negocio no está definida: `matriz_aprueba_ordenes` no tiene efecto (`estructura.js:215`) | **Alcance por confirmar** (la regla); el acceso externo para pedidos ya está dentro (E-10, 2026-10-04) *(Captura de orden, 2026-10-05: Quedan resueltas para la captura por la Decisión de David (2026-10-05, DEC-CAP-40): las casillas tienen efecto solo en clínicas, y la clínica aprueba sus pedidos y sus importes antes que el laboratorio si su política lo pide (R-229, R-230). Se pide al registro anotarlo; aquí no se editan sus fichas. Fichas: DEC-CAP-40.)* *(CAP-12, decisión de David, 2026-11-09: la clínica ya no aprueba pedidos; R-230 retirada.)* *(Segunda ronda, 2026-10-05: solo el laboratorio aprueba cargos; se retiran «Quién aprueba cargos» y el paso de importes de la clínica (R-230, V-309); la clínica acepta el costo al guardar o enviar la orden, y quien ve precios los ve al capturar; se conserva «La matriz aprueba órdenes». Fichas: DEC-CAP-40; DEN-01.)* | ¿Confirma que en esta fase la clínica no aprueba órdenes ni cargos dentro del sistema? (DEN-01) *(David, 2026-10-05: cargos, no; órdenes, sí, si la política de la clínica lo pide.)* |
| E-05 | Correo, WhatsApp, llamadas y push hacia afuera | Matriz :272, :299; reporte | `ERP-DISENO.md` §2.3 lo registra como decisión técnica reversible («Se guarda la preferencia; el entorno local no envía correo»; motivo: «Sin servicios externos»), no como acuerdo. Restricción del encargo sobre servicios de pago. SPEC-03 §1: «No se eliminan esas necesidades» | **Alcance por confirmar** | ¿Confirma que en esta fase el sistema no envía mensajes fuera del laboratorio? (TRV-02) |
| E-06 | GPS y mapas | Matriz :299; reporte | Solo la restricción del encargo sobre servicios de pago, que exige necesidad demostrada pero no excluye la función | **Alcance por confirmar** | ¿Necesita seguimiento GPS o mapas de mensajeros en esta fase? |
| E-07 | Modo sin conexión (mensajero) | Matriz :299 | Ninguna | **Alcance por confirmar** | ¿Los mensajeros necesitan registrar entregas sin conexión? |
| E-08 | Cobro con tarjeta, cheque o depósito | Matriz :320 («ACC-04»); reporte («pagos solo efectivo o transferencia») | ACC-04 (decisión vigente, 2026-09-25): «Administrador de Innovatech puede conceder/retirar a usuarios internos el permiso de registrar pagos manuales en efectivo o transferencia». ACC-05: pagos en línea futuros, «Proveedor pendiente». *Matiz:* ACC-04 regula los cobros a clientes; no cubre pagos a proveedores (`034_finanzas_cxp.sql:107`) ni nómina (`nomina.politica`) | **Respaldada por documento** (cobros). **Alcance por confirmar** (proveedores y nómina) | ¿Confirma que efectivo y transferencia son los únicos métodos en esta fase también para proveedores y nómina? (FIN-05, FIN-11) |
| E-09 | Escáner con cámara (códigos de barras o QR) | Matriz :355 («cámara: fuera de alcance»); reporte | Ninguna. No es un servicio de pago | **Alcance por confirmar** | ¿Necesita leer códigos con la cámara del celular en conteos o recepción? |
| E-10 | Acceso externo al portal | Matriz :270 («sin acceso externo, por decisión»); reporte | Conversación: «Portal de clínica: solo vista interna del laboratorio (sin acceso externo)»; `ERP-DISENO.md` §2.1 | **Sustituida el 2026-10-04 (David).** Antes: acordada sin acceso externo. Ahora el alcance de Captura de orden incluye los pedidos desde el portal de la clínica, con acceso externo *(Captura de orden, 2026-10-05: Ya sustituida el 2026-10-04; agregar la referencia. Fichas: DEC-CAP-01.)* | Ninguna sobre el acceso. El 2026-10-04 David decidió además que el portal también es para dentistas independientes (DEN-05). Sigue abierto lo que definirá `docs/specs/SPEC-CAPTURA-ORDEN.md`: identidad y roles de los usuarios de la clínica y qué ve cada uno |
| E-11 | Alta manual de la cuenta en Keycloak tras invitar | Matriz :207; reporte | Solo técnica: «Las identidades OIDC siguen fuera del runtime: una invitación registra la intención y queda pendiente de que la herramienta controlada del propietario cree y vincule la identidad» (`020_administracion_accesos.sql:10-11`) | **Alcance por confirmar** *(Captura de orden, 2026-10-05: Siguen abiertas; ahora hay usuarios externos. Mientras tanto, alta manual documentada en Keycloak y segundo factor para quien ve dinero (DEC-CAP-39, aprobada). Fichas: DEC-CAP-39; R-17.)* | ¿Acepta el alta manual documentada en esta fase? (TRV-04) |
| E-12 | Importar precios desde Excel | Matriz :222 | Motivo técnico: «falta librería» (informe Configuración §4). La regla de no instalar dependencias era del encargo a los agentes (`ENCARGO-COMUN.md:74`), no del usuario | **Decidido: no se construye** *(David, 2026-12-10: el laboratorio empieza desde cero y captura sus precios en Configuración › Precios; ver `docs/DECISIONES-DISCREPANCIAS-SPEC.md`)* | ¿Necesita importar precios desde archivo? ¿Le sirve CSV? (CFG-02) |
| E-13 | Envío de OC por correo y aviso externo de recall | Matriz :360 | Ninguna; la interfaz dice «no disponible en este entorno» | **Alcance por confirmar** | ¿Confirma que en esta fase la OC y el recall se comunican fuera del sistema? (TRV-02, INV-04, INV-05) |
| E-14 | Planificador automático de avisos (tareas programadas) | Informe Logística 2 §4 («fuera de alcance»); Equipos §6.4; Finanzas §6 | AGENTS.md: «No activar CI con escrituras, despliegues, cron, servicios pagados o recursos de infraestructura sin autorización explícita» | **Condicionada a autorización explícita** | ¿Autoriza un planificador interno? (TRV-03) |
| E-15 | Descontar del inventario las refacciones usadas en mantenimiento | Informe Equipos §4 («el consumo de stock queda fuera de alcance»); no figura en la matriz | Ninguna: exclusión declarada solo por el módulo | **Alcance por confirmar** | ¿Las refacciones que se usan al cerrar una orden de mantenimiento deben descontarse del inventario? |
| E-16 | Acciones de borrado masivo o «reiniciar datos» | Informe Configuración §4 («Acciones peligrosas … No disponibles por diseño») | Parcial. Regla textual del usuario en el encargo común: «No ejecutes operaciones que borren datos existentes sin mi autorización» (referida a las operaciones de los agentes). `ERP-DISENO.md` §2.3 retiró «Reiniciar demo» por la política de no borrar | **Respaldo parcial** | ¿Confirma que la aplicación no ofrecerá borrados masivos ni reinicio de datos, y que solo se restauran versiones y respaldos? |

---

## 6. Notas, discrepancias y límites

- **Cifra de ámbitos:** `ERP-DISENO.md` §6 y la matriz (:198) decían «37 ámbitos»; el código registra 47 (sección 1).
  *Corregido en la fase 3:* ambos documentos dicen ahora 47; la prueba `tests/configuracion-formularios.test.mjs` recorre
  el registro completo.
- **Ajustes guardados sin efecto en el código** (búsqueda en `apps/api/src`): `clientes.matriz.*`,
  `clientes.independientes.portal_independientes`, `comercial.precios.mostrar_iva_incluido`,
  `accesos.politica.verificacion_automatica` y `seguridad.privacidad.*`. Están cubiertos por DEN-01, DEN-05, E-02,
  TRV-04 y TRV-05. La interfaz de Configuración marca los primeros como «pendiente».
  *Fase 3:* había cuatro ajustes más sin efecto que la pantalla presentaba como activos: `produccion.tablero.mostrar_entregadas`,
  `produccion.tablero.medir_tiempo_estacion`, `calidad.no_conformidades.retrabajo_regresa_a_estacion` y
  `logistica.despacho.ventana_preferida`. Ahora llevan su marca «pendiente», y `tests/configuracion-formularios.test.mjs`
  «ajustes sin efecto…» falla si un campo cuya clave no lee ningún código queda sin esa marca. Si alguno debe tener
  efecto, es una decisión (p. ej., INT-21 para medir el tiempo por estación). *Bloque G (2026-10-03):* `mostrar_entregadas`
  y `ventana_preferida` ya tienen efecto (IMP-07), igual que el nombre, la identidad visual y «Aceptar doctores sin clínica».
- **Diseño frente a código, en la salida de Calidad:** `ERP-DISENO.md` §2.3 decía «excepción con permiso
  produccion.supervisar y motivo auditado», pero «Adelantar» nunca omite Calidad sin inspección aprobada
  (`dominio/flujo.js:83`). No es una decisión de negocio pendiente; es una diferencia documental. *Corregido en la fase
  3:* el diseño describe el comportamiento real y `apps/api/test-erp/flujo.test.js` «orden de punta a punta con
  compuertas del servidor» comprueba el 403 sin `produccion.supervisar` y el 409 `NO_SE_PUEDE_OMITIR_CALIDAD` sin mover
  la UP.
- **Texto de la interfaz sobre el detalle clínico:** remitía a «Órdenes → captura», donde el personal del laboratorio
  recibe `not_authorized` (sección 3.3). *Corregido en la fase 3:* el resumen de la orden dice ahora que hoy solo el
  dentista solicitante la consulta y que el personal del laboratorio no tiene esa lectura (la política sigue pendiente,
  CLI-01).
- **Regla de aviso sin emisor (fase 3):** «Saldo vencido» (`finanzas.vencido`) se puede configurar, pero ningún proceso
  la emite (TRV-03). La pantalla Configuración → Notificaciones ya lo advierte junto a la regla, y
  `tests/configuracion-formularios.test.mjs` «avisos: las reglas configurables que ningún código de la API emite…» exige
  que esa advertencia coincida con el código. No se creó ningún disparador: depende de TRV-03. *Bloque F (2026-10-03):*
  se evalúa bajo demanda en Cuentas por cobrar y ya no lleva la advertencia; el disparador periódico sigue en TRV-03.
- **Fecha compromiso al cambiar datos (fase 3):** la aprobación ya rechazaba una fecha compromiso anterior a hoy, pero
  «Cambiar datos» permitía fijarla justo después de aprobar. En la fase 3 el cambio de datos aplica la misma validación
  (422) para cerrar ese rodeo. Si el laboratorio necesita registrar fechas pasadas (p. ej., regularizaciones), debe
  pedirse como decisión explícita.
- **Estado mixto en la matriz:** las filas :222 y :360 decían «fuera de alcance / pendiente de decisión» y la matriz las
  cuenta entre las 6 pendientes. Aquí se separaron la parte de decisión (sección 2.1) y la de exclusión (E-12, E-13; E-12 quedó decidido el 2026-12-10: no se construye).
  *Fase 3:* la matriz usa ya esa misma separación y rotula «alcance por confirmar» las exclusiones sin acuerdo
  documentado (E-01, E-03 a E-07, E-13; E-12 ya está decidido).
- **Identificadores repetidos entre registros (H-57, 2026-10-09):** el mismo nombre se usa en registros distintos para
  temas distintos. Se cita siempre con su registro:
  - `D5`, `D6` y `D7` de Inventarios (`ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`) no son las decisiones D5 a D7 del plan de
    Git, que está fuera de este repositorio;
  - `INV-11` (este documento, conteo ciego en el móvil) no es `DEC-INV-11` (extensiones de Inventarios, en
    `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`);
  - `FIN-13` (este documento, mermas atribuibles a una orden) y `D13` de Inventarios (a quién se imputan la merma y el
    remanente de disco) tratan temas vecinos: se leen juntas;
  - no se renombraron: cambiar los nombres rompería las citas de los demás documentos y de la SPEC.
- **P7 en el código (H-57):** el 409 `CAMBIO_PRODUCTIVO_PENDIENTE` y su comentario (`modulos/tablero-ordenes.js`) aún
  dicen «pendiente de decisión: P7 y DEC-2». P7 está decidida (§2.3, DEC-CAP-67); lo que falta es DEC-2. Corregir ese texto
  es un cambio de código y queda anotado en `ERP-PENDIENTES.md` §13.15.
- **Límites de este análisis:**
  - No se ejecutaron pruebas ni se levantaron servicios; las pruebas se citan por nombre, con su archivo.
  - Las líneas citadas corresponden al árbol `production-board-v2` del 2026-10-03.
  - Los informes de las fases f2 y f3 de Finanzas, Inteligencia y Configuración no están en
    `_analisis/informes-modulos/`; sus pendientes se tomaron del resumen del encargo y se verificaron en el código.


**H-P7-01 · Diferencias con un evento de orden malformado en cuarentena** (hallazgo de P7, 2026-10-15)
- **Hoy:** la lista de Diferencias sin filtros toma el último evento `orden_enviada` de cada orden aunque esté en cuarentena;
  si ese evento trae un `sku_id` que no es uuid, la consulta falla (500) para todo el laboratorio.
- **Aprobada (David, 2026-10-15) y no aplicada tal cual:** «la demanda usa el último evento que no esté en cuarentena»
  contradice el diseño vigente de la 081 («poner en cuarentena el evento no cambia la demanda»), en el que se apoyan las
  reservas y el camino rápido de Diferencias; aplicarla solo al camino de respaldo haría que ambos caminos dieran
  resultados distintos.
- **Aplicado (rama `fix/diferencias-cuarentena`, PR #31):** el camino de respaldo descarta, como ya hace la proyección
  de la 099, las líneas cuyo artículo no es un uuid; la lista deja de responder 500 y no cambia qué evento cuenta como
  demanda.
- **«Que la cuarentena deje de contar como demanda en todo el sistema» (David pidió resolverlo, 2026-10-15): evaluado y
  no aplicado.** El barrido de lectores muestra que la regla vigente es parte de un flujo diseñado, no un descuido:
  · la cuarentena no solo atrapa eventos malformados: también errores técnicos repetidos o un almacén o artículo
    desactivado (056), con una demanda válida y real; quitarla dejaría el estimado D20 del trabajo en 0 mientras dura la
    cuarentena, y Diferencias, Salud de materiales y la conciliación mostrarían el consumo real como exceso;
  · H-13 (recorrido f, `demanda-cuarentena.test.js`) exige que una orden con la demanda en cuarentena se vea como
    «demanda pendiente», nunca «sin demanda», y que Calidad pida justificación; `reservarAlAprobar` usa el mismo evento
    para contarla «en curso»;
  · el bloqueo real (500 de Diferencias) ya lo corrige el PR #31 sin cambiar la regla.
  Cambiarla sería una regla de inventario nueva sin confirmación del laboratorio (AGENTS). Si el laboratorio la pide, el
  diseño es una migración nueva (104 o la siguiente libre): `inventory_work_demand_refresh` elige el último
  `orden_enviada` no en cuarentena, un disparador sobre el cambio de `quarantined_at` recalcula la demanda y la huella
  y el recuento de la 099 se actualizan; `inventory_work_demand_event` (reservas, consulta de un trabajo) no cambia.
