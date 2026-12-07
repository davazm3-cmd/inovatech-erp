# SPEC · Captura de orden (Inovatech)

**Fecha:** 2026-10-05 · **Versión:** 1.0, **aprobada por David el 2026-10-05**. El plan para construirla está en
`docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` · **Ninguna interpretación aparece como decisión:** solo lo que David
decidió (C1 a C19, sus decisiones del 2026-10-04, sus respuestas del 2026-10-05 a las fichas de §15.3 y su segunda
ronda del mismo día) lleva fecha y fuente. Ya no queda ninguna ficha DEC-CAP abierta; las fichas de otros módulos que
siguen abiertas se nombran como dependencias (§15.3 y §15.4).

**Respuestas del laboratorio y de David del 2026-10-30 al 2026-11-10: prevalecen.** Están en
[`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`](../DECISIONES-RESPUESTAS-LABORATORIO-20261109.md) y
[`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md`](../DECISIONES-RESPUESTAS-LABORATORIO-20261030.md) (§4 y §7). Lo que en esta
SPEC, en el código, en las semillas o en las pruebas las contradiga se modifica para ajustarse a ellas; solo los choques
que ese documento marca «Decide David» (§3 de ese documento) esperan su respuesta. Tocan esta SPEC:

- **Ninguna nota con fórmulas (David, 2026-12-05, regla B5 del ERP):** «NINGUNA nota con fórmulas». Ninguna pantalla de
  la Captura explica en notas cómo se calcula un importe, una fecha o un estado, ni abierta ni plegable. Se retira el panel
  «¿Cómo se calcula?» (R-90, textos fijos de §10.8 a §10.13, §10.15 y CA-090). El desglose sigue mostrando lo que cobra el
  servidor (líneas, subtotal, urgencia y total). Esta regla prevalece sobre cualquier otra parte de esta SPEC.
- **Descuentos (C1, C2, C5, I-3 y C10, David 2026-11-09 y 2026-11-10):** la única rebaja es el 10 % por pago anticipado
  (R-251, nueva): pago de la orden completa, ligado a ella, antes de pasar a producción, solo si el cliente no debe nada
  (ningún saldo, vencido o no; C10 y COB-04). Lo aplica la recepcionista y lo valida Caja; el % es un dato de
  Configuración sin valor de fábrica. Lo reciben clínicas, dentistas independientes y técnicos (R-252, nueva). **Retirado (migración 232, David 2026-11-27): el técnico es un dentista más.** Se
  retiran el descuento del dentista (R-107, PR #135, migración 223), el descuento manual por línea (R-104, R-105, R-235 y
  la parte de descuento de R-236) y el ajuste «−» (R-106 queda solo con «+»). El recargo de urgencia se queda, sobre el
  subtotal del trabajo (R-108).
  **Pendiente:** grupos de pago «Volumen» y «Pago semanal» de Dirección o Administración (R-253, C11, 2026-11-19).
- **Una sola lista y urgencia por casilla (C1 y N1, David 2026-11-09):** los segmentos de cliente (Premium, pronto pago,
  estándar, convenio, riesgo, independiente) dejan de existir como herramienta comercial: no cotizan, no descuentan, no
  se configuran ni se asignan. La prioridad del precio es: precio conservado > lista propia del cliente («precio
  especial») > lista predeterminada. La urgencia se habilita solo con la casilla por cliente (`urgent_allowed`); se
  retira el ámbito `captura.urgencia` (`segmentos_permiten`) y Premium no la hereda. Las reglas de segmento (R-96, R-97
  y R-101) quedaron marcadas como retiradas en el cuerpo, con sus criterios CA-096, CA-097 y CA-101.
- **Forma de pago e IVA (C3, C4, N2 e I-2):** en efectivo, sin IVA; por transferencia, más IVA sobre el total de la orden,
  y ese IVA se guarda en la orden al registrar el pago (N2). El pago registra su forma. El cobro mensual es una casilla por
  cliente en Configuración, como «Urgencia por cliente»; el laboratorio la enciende para los dos dentistas que pasan de
  $45 000 al mes, sin cálculo automático (I-2). **Pendiente:** la casilla de cobro mensual por cliente (R-253, I-2).
- **Prueba de resina (CAP-02):** en Implantología es un prototipo de la restauración final, ligada al trabajo de esa
  prótesis, y puede hacerse dos o más veces. R-136 se aplica así: el catálogo de Implantología ofrece «Prueba de resina» y
  el máximo de `ordenes.pruebas`, si se configura, no baja de 2. **Pendiente:** CAP-02.
- **Dentistas (ARR-06):** se cargan desde Excel, los independientes y los de clínica, hasta 2000; el laboratorio sí da
  de alta dentistas independientes (`clientes.independientes.permitir_independientes`). El independiente importado nace
  con su cuenta de cliente propia en estado «activo» (David, 2026-11-09). Detalle al final, «Importación de dentistas».
- **Pruebas y fecha compromiso (CAP-01, David 2026-11-10):** la fecha compromiso de un trabajo se recorre los días que
  estuvo en prueba; cambia C15, DP16 y DEC-CAP-84 (R-142, R-143). Construido el 2026-12-04 (migración 252).
- **Urgencia (CAP-10, 2026-11-10):** basta la casilla por cliente (N1); la urgencia pasa primero en producción, pero no
  adelanta la fecha compromiso (R-234).
- **«Aceptar y pasar a producción» (CAP-03, 2026-11-10):** manda siempre la orden completa; se retira la casilla por
  trabajo del 2026-10-21 (§4.7).
- **Archivos (PLA-01; David 2026-10-22):** el tope por archivo es 70 MiB (73,400,320 bytes), no 60 MiB (R-145).
- **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Aplica a Captura y a todo el ERP. Detalle: `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md`, D-A3.
- **Captura simplificada (David, 2026-10-30) y productos (PRO-33, laboratorio 2026-10-31):** solo hay tres tipos de
  trabajo, Fija, Removible e Implante; el laboratorio no maneja guardas ni ortodoncia, y los modelos van dentro de cada
  línea. La migración 218 retiró ortodoncia, guardas y servicios, y «Guarda acetato» sale del catálogo (2026-11-10). La
  pantalla sigue la maqueta aprobada: doctor y paciente una vez por orden; por trabajo, tipo, instrucciones y material,
  colorímetro, terminaciones, requiere diseño, pruebas, lo que envía la clínica y archivos (migraciones 216, 217 y 219;
  detalle en `docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md`). Las reglas de guardas, ortodoncia y servicios que siguen en el
  cuerpo quedan como antecedente. Los flujos de producción por producto vienen de las hojas del laboratorio del
  2026-11-03; los de carilla, inlay de cerámica o resina, totales y parciales, flexibles, rebases, encerado y diseño
  diagnóstico esperan PRO-33 en el cuestionario de Producción (detalle en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`
  §12). Las rutas alternas siguen sin cambiar el motor (PRO-01, 2026-11-10).
- **Barras como cuarto tipo de trabajo (PRO-04, laboratorio 2026-10-30; David 2026-11-10):** la captura tiene Fija,
  Removible, Implante y Barras (All on X). Barras está construida como tipo y línea de producción propios (migración 226,
  David 2026-11-11: «Completa»): se captura por arcada tocando los implantes donde se apoya y tiene filtro y pestaña en
  Órdenes y tablero. Su plazo, conceptos, precios y ruta real no traen valor de fábrica. Su recorrido
  está en el artefacto «Flujos de producción del laboratorio», con tres familias: Fija PF1 sin encía, Fija PF2/PF3 con
  encía y Removible. Esperan respuesta BAR-01 a BAR-12 del cuestionario «Dudas sobre el apartado de
  Barras» para cargar esos datos. Entre ellas están: los nombres frente a la lista de precios, el provisional de PMMA o nylon, quién decide PF1
  o PF2/PF3, la frontera con «Sobre implante», el plazo de la línea y los datos obligatorios de la orden (BAR-11, junto
  con PRO-20).
- **Datos de la orden de una barra (BAR-11, laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06,
  migración 256):** en un trabajo de Barras, cada implante lleva sistema, conexión y pilar del implante con altura y
  diámetro en milímetros (obligatorios) y código de referencia (opcional); el pilar va por implante, como el sistema y
  la conexión. El color del colorímetro también es obligatorio en Barras. Se exigen al enviar (portal), al registrar
  (laboratorio, también en el alta directa), al convertir un presupuesto en orden, al reenviar tras una devolución y al
  aceptar; el borrador se guarda incompleto (422 `DATOS_BARRA_INCOMPLETOS`). La repetición también se frena (David,
  2026-12-06): su panel muestra la misma tabla por implante, precargada con lo de la orden original y editable, copia el
  color de la original y, si no lo tiene, pide escribirlo. «¿Tienes dudas sobre esta barra?» abre un texto libre de hasta 500 caracteres; no impide
  enviar ni aceptar, y el laboratorio lo ve resaltado en la tarjeta, en la revisión y en la hoja de producción. Solo
  aplica a Barras: Fija, Removible e Implante esperan PRO-20.
- **Plazos por línea (PRO-08, 2026-11-10):** 5 días Fija, 7 Removible y 10 Implantología. Son datos del laboratorio: la
  instalación real los captura a mano en Configuración › Producción › Plazos (plan de carga, fila 22) y los datos de
  ejemplo los traen. Alimentan el tablero y las rutas de Producción; la fecha compromiso de Captura sigue saliendo de los
  días de cada concepto (R-124) (David, 2026-12-04).
- **Órdenes en proceso el día de arranque (ARR-03):** no se cargan; solo las órdenes nuevas entran al sistema.
- **Portal de la clínica (CAP-12, David 2026-11-09):** se retiran «La clínica aprueba sus pedidos» (R-230, con P14,
  V-307, V-308, `order_clinic_approvals`, la bandeja «Por aprobar» y sus avisos) y la política «Quién ve los
  presupuestos» con su «persona designada». Los pedidos de una clínica llegan directo a «Por aceptar». Los presupuestos
  con importes los ven el administrador de la clínica y, solo con la casilla «Mis dentistas ven los precios» encendida, su
  personal y sus dentistas (R-231). Lo retirado conserva su número con la marca de retiro.

**Decisiones de David del 2026-10-06, tras la auditoría técnica.** Cambian o precisan estas reglas. El detalle está en
`production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` §4.13 (AUD-01 a AUD-20).

- **Cancelar (AUD-13):** exige `ordenes.cancelar` y lo tienen solo Coordinación y Administración (L9); Recepción no
  cancela. Una orden entregada responde 409 `TRANSICION_INVALIDA` (CA-186; decisión de David, 2026-10-21); una terminada,
  `ORDEN_TERMINADA` (V-348).
- **Orden terminada (AUD-04):** una orden que llegó alguna vez a Terminada no se cancela, aunque vuelva a producción por un
  regreso (R-192). Regresar una unidad lista o terminada exige supervisión de producción y motivo; rehacerla es retrabajo
  (§9.6).
- **Orden devuelta (AUD-06):** se confirma R-187 y §9.6. Aprobar y devolver solo desde «Por aceptar»; si el laboratorio
  devolvió por error, la regresa Administración a «Por aceptar», con motivo (T19).
- **Anticipo (AUD-07):** mientras el cargo nazca al aprobar (hasta construir DEC-CAP-36), el anticipo que el sistema
  aplicó a una orden que se cancela antes de producción se desaplica y vuelve a ser saldo a favor, y sale la nota
  «orden cancelada» (R-194). Un pago aplicado por una persona sigue el camino de R-194.
- **Componentes de la clínica (AUD-11):** se confirma la de R-134. Una marca por tipo de componente (análogo, transfer,
  tornillo) hace que la receta no los reserve.
- **DEC-1, DEC-3 y TRV-04 (AUD-12):** siguen abiertas. Esta SPEC decía que ya no lo eran (§12 y §15).
- **Identidad (AUD-18):** el alta del personal es por invitación. También entran con segundo factor, en el laboratorio,
  Administración y quien ve dinero o costos (DEC-CAP-39 ya lo pedía en el portal). *(2026-10-21: David retiró el segundo
  factor para todos; la sesión dura hasta que el equipo se apaga o entra en suspensión. Ver R-17.)*
- **Cantidad (AUD-01):** la captura actual del ERP acepta como máximo dos decimales, como tope técnico. Esta SPEC sigue
  pidiendo cantidades enteras mayores que cero (V-176 y V-181); David lo confirmó al cruzar las dos reglas.

**Decisiones de David del 2026-10-06, tras la revisión de la etapa 3** (AUD-21 a AUD-28, mismo §4.13). Estas tocan la
captura:

- **Impresión del listado (AUD-24):** imprimir o guardar en PDF el listado de órdenes cuenta como exportar. Sin
  `ordenes.exportar_pacientes` sale sin la columna Paciente, como el CSV (L22, R-34). La hoja de producción de una orden
  no cambia.
- **Ingreso neto en los informes (AUD-25):** se confirma R-194. La orden cancelada sale de ventas, rentabilidad e
  indicadores en todos los periodos, aunque se haya aprobado en uno y cancelado en otro, y se muestra aparte como
  «canceladas». Una nota de crédito cuenta en su propia fecha, sin reexpresar periodos ya informados. Inteligencia,
  Dentistas y Finanzas › Rentabilidad usan un solo cálculo.
- **Redondeo (AUD-26):** en el tablero actual se aplica R-96 y §7.0 con paso de centavo: el precio unitario con descuento
  se redondea al centavo, mitad hacia arriba, y se multiplica por la cantidad; el total es la suma de las líneas. El paso
  configurable por segmento (centavo, peso o decena) quedó retirado (C1, David 2026-11-09): no hay segmentos y el
  redondeo es al centavo.
- **Importe manual (AUD-27 y AUD-28):** el tablero actual conserva en producción el importe manual de toda la orden.
  - Solo cuando falta un precio, con motivo, con permiso de economía y en la bitácora.
  - Puede ser 0, y entonces la orden se aprueba sin cargo. No admite negativos ni más de dos decimales.
  - La cotización dice qué concepto no tiene precio.
  - Esta SPEC lo sigue retirando en la captura nueva (R-106 y DEC-CAP-86). David decidió el cruce el 2026-10-07 (AUD-41):
    en la captura nueva manda esta SPEC, y AUD-27 y AUD-28 se retiran cuando F3 sustituya la aprobación del tablero.

## Cómo leer este documento

**Qué es.** La especificación funcional del módulo de captura de orden de Inovatech: qué debe hacer el sistema, con qué
datos y con qué reglas. No contiene código del sistema, migraciones ni semillas: las adiciones al modelo se proponen en
prosa y tablas (§5). Las correcciones C1 a C19 y las decisiones de David del 2026-10-04 y del 2026-10-05 son requisito y
no se reabren. Nada se inventa: lo que ninguna fuente resuelve queda como configuración sin valor por defecto o como
dependencia de una ficha de otro módulo (§15.4).

**Forma de cada regla (§6).**

- «R-nn · Título», seguido del enunciado normativo: lo que el sistema **debe** o **no debe** hacer. Las viñetas que siguen
  al enunciado son parte de la regla.
  - **Origen:** el levantamiento con el laboratorio (respuestas, paradas A1…, IDs CAP-xx, PRO-xx, PV-xx y cuestionarios) y
    las decisiones de David (C-n, DP-n, DEC-CAP-nn, con su fecha).
- Opcionales: **Modelo** (la parte de §5 que lo guarda) y **Casos** (CASO-nnn de Vértice).
- **Pendiente:** lo que está decidido y aún no está construido.

**Numeración.**

| Prefijo | Qué es | Dónde |
|---|---|---|
| R-01 a R-250 y R-212b | Reglas del módulo: 243. R-229 a R-250 las agregaron las decisiones de David del 2026-10-05 (R-233, con su segunda ronda); R-232, R-241 a R-245, R-247 y R-249 no se usan | §6 |
| CA-000 a CA-250 y CA-212b | Criterios de aceptación: 244, uno por regla más CA-000 (el cálculo de los 70 casos); los números de las reglas que no se usan tampoco se usan aquí | §11 |
| V-001 a V-359 | Validaciones, con su código y su mensaje | §8 |
| T01 a T21 | Transiciones de estado | §9 |
| DEC-CAP-01 a DEC-CAP-112 | Decisiones: 41 aprobadas por David el 2026-10-04 (más DEC-2 para el laboratorio), 70 resueltas el 2026-10-05 (50 aprobadas tal cual y 20 decididas con su respuesta) y 1 retirada (DEC-CAP-77). Ninguna queda abierta | §15 |
| C1 a C19 | Correcciones obligatorias de David | §15.1 |
| DP-n | Decisiones de David del 2026-10-04 | §15.2 |
| S-01 a S-44, A-01 a A-19, AC-FLU-01 a AC-FLU-22, T-CLI-01 a T-CLI-25 | Pruebas escritas con cada sección: insumo de §11 (las 44 sondas corren en la calculadora) | §7.10, §8.20, §9.10, §10.24 (y §14.13) |
| DEC-n, CLI-n, ORD-n, FIN-n, E-n, DEN-n y demás | Fichas de otros módulos | `ERP-DECISIONES-PENDIENTES.md` |

Un «§n» sin más es una sección de esta SPEC.

**Casos de Vértice.** CASO-nnn: sus precios son inventados y sirven de ejemplo; si algún día se cargan como semilla, se
marcan «(ejemplo)». No se citan precios de laboratorios reales.

**Dinero.** Los importes se escriben como 1,170 o 4,798.80; en la API viajan como texto y en PostgreSQL son numéricos.

## 1. Propósito y alcance

### 1.1 Objetivo

Esta SPEC dice cómo entra una orden de trabajo a Inovatech: el alta en el laboratorio, el pedido y el presupuesto desde el
portal, la aceptación del laboratorio, la edición con versiones, la cancelación, la repetición y la exportación a exocad.

El objetivo es que cada orden:

- quede completa y coherente desde la captura: cliente, dentista, paciente, trabajos, dientes, elementos enviados, pruebas
  y fechas;
- tenga un importe correcto, calculado por el servidor con un solo modelo de precio que se explica en pantalla y que se
  congela al pasar a producción;
- guarde toda su historia (versiones y bitácora) sin borrar nada;
- muestre a cada actor solo lo que le toca.

Para lograrlo, la SPEC:

- cumple las correcciones C1–C19 y las decisiones de David del 2026-10-04, sin reabrirlas;
- propone como adición al modelo de datos solo lo que falta.

Inovatech es el piloto: se probará con un laboratorio real (casos de Vértice).

### 1.2 Dentro del alcance

| # | Tema | Qué entra | Base |
|---|---|---|---|
| 1 | Alta en el laboratorio | Recepción captura una orden por cuenta de un cliente. Puede guardarla como borrador privado o publicarla como presupuesto. | C13; ACC-01 |
| 2 | Pedido desde el portal | Acceso externo para clínicas (administrador, personal y dentistas) y para dentistas independientes: pedir, guardar borradores, seguir sus órdenes y responder pruebas. | E-10, sustituida el 2026-10-04; DEN-05; PV-27; C13; C18; DEC-CAP-39 |
| 3 | Presupuesto | Orden en borrador que el laboratorio publica; la clínica la ve y la convierte en pedido. | C13 |
| 4 | Aceptación | El laboratorio acepta o devuelve cada pedido de forma explícita. Queda quién pidió (usuario y dentista; sin cédula, por decisión de David), quién aceptó, cuándo y qué versión. | C13; DEC-CAP-72 |
| 5 | Cliente, dentista, sucursal y paciente | Clínica → dentista → sucursal; dentista independiente; paciente por nombre, sin directorio. Ninguna orden sin dentista. | C13; DP20; DP30; ACC-01 |
| 6 | Tipos de trabajo y Servicios | Fija, Removible, Implante y Barras (PRO-04; captura simplificada, David 2026-10-30; PRO-33 del laboratorio, 2026-10-31: no manejan guardas ni ortodoncia). **Pendiente:** plazo, conceptos y precios de Barras (BAR-01 a BAR-12) y los dudosos de PRO-33. | C9; DP12; DP29 |
| 7 | Odontograma estilo exocad | Estado del diente y papel en cada línea; dentición; selección múltiple, por rango, por cuadrante, arcada o todos; «copiar a»; póntico, pilar, conectores, implante y color por diente. | C7; C8; DP24 |
| 8 | Conceptos y cálculo | Un solo modelo de precio con unidad de cobro por concepto; desglose con origen; una sola lista, sin segmentos (C1); descuentos; recargo de urgencia; redondeo; edición con precios vigentes antes de producción; congelamiento. | C1–C3; C5; C6; C11; DP1–DP4; DP6; DP12; DP22; DP23; DEC-CAP-36 |
| 9 | Elementos enviados | Lista cerrada por tipo de trabajo con «Otro»; al menos uno; nunca se cobran. | C4; DP28 |
| 10 | Pruebas | Catálogo por tipo y subtipo; parte de la orden; nunca se cobran. | C15; DP27 |
| 11 | Fechas y urgencia | Fecha deseada, de recepción y compromiso; días hábiles; urgencia y fecha por trabajo. | C10; C11; DP2; DP10; DP14; DP16 |
| 12 | Instrucciones y notas | Instrucciones de la clínica y notas internas del laboratorio, con límites. | C17; DP25; DP26 |
| 13 | Archivos y enlace de escaneo | Hasta 70 MiB (73,400,320 bytes) por archivo de escaneo; fotos que no quedan giradas; enlace de escaneo. | PV-28; PV-29 |
| 14 | Exportación a exocad | Archivo `.dentalProject` generado desde la orden. | Radiografía §9.0 |
| 15 | Caso agrupado | Orden con varios trabajos y agrupador de órdenes del mismo paciente. | DP14 |
| 16 | Repetición | Orden nueva ligada a la original, con motivo de catálogo. | C19; DP13 |
| 17 | Edición, cancelación y duplicados | Versiones; cancelación con motivo, también en producción; reabrir y corregir un estado; duplicado bloqueado. | C14; C16; DP15; DP19; DEC-CAP-37 |
| 18 | Permisos, visibilidad y bitácora | Quién hace y ve qué (§3); bitácora completa; archivar en la vista de cada usuario, también en el laboratorio (DEC-CAP-69). | C16; C18; DP18; DP21; DP26; DEC-CAP-69 |
| 19 | Límites de texto | Contador visible y mensaje claro; nunca se trunca. | C17; DP25 |
| 20 | Ayuda y asistente | Existen desde el inicio; sus archivos se escriben al terminar el proyecto. | DP17 |
| 21 | Chat de la orden | Un hilo por orden entre la clínica o el dentista independiente y el laboratorio: mensajes de solo alta, hasta 2,000 caracteres, lectura por persona; se cierra con la orden. | DEC-CAP-44; DP26 |

### 1.3 Fuera del alcance: solo su interfaz

La captura no ejecuta estos procesos. Con cada uno solo intercambia lo que dice la tabla (R-02; detalle en §5.14 y §14).

| Área | Queda fuera | La captura entrega | La captura recibe | Base |
|---|---|---|---|---|
| Producción y planificación | Estaciones, rutas, planificación, ejecución, calidad, destajo, mensajería y caja. | Trabajos aceptados (una UP por trabajo); concepto con su ruta propuesta (`catalog_item_routing`); fecha compromiso y urgencia de cada trabajo; plan de pruebas; elementos enviados; instrucciones; documentos de producción sin precios. | Paso a producción (congela el precio); avance; «terminada»; entrega registrada (`order_deliveries`); retrabajos (`reworks`) para ligar una repetición. | ERP-DISENO §2.2; DP13; DP22 |
| Cobranza | Cargos, pagos, saldos, crédito y reembolsos. | Importe congelado y desglose con origen, con el cargo único que nace al pasar a producción (DEC-CAP-36); cancelación (la orden cancelada no cuenta para finanzas). | Si el saldo vencido del cliente bloquea la aceptación (`finanzas.credito.bloquear_con_vencido`); datos de la vista de solo lectura «Cuenta» del portal (cargos, pagos y saldo por dentista), solo para el administrador de la clínica y el dentista independiente. | Acordado (ERP-DECISIONES-PENDIENTES §0.1, punto 1); DP7; DP21; ACC-02; ACC-04 |
| Facturación, CFDI e impuestos | Todo. | Nada propio: una facturación futura leerá los importes congelados. | — | E-02; ERP-DISENO §2.2 |
| Inventario | Reservas, surtido, consumos y existencias. | Evento `orden_enviada` con la demanda de material congelada, al aceptar el pedido y con cada versión aceptada que la cambie; un borrador, un presupuesto o un pedido sin aceptar no la emiten (Decisión de David, 2026-10-05, DEC-CAP-38). | — |; INV-10 |
| Integraciones con escáneres | Conectores con escáneres o con su nube. | — | Archivos (STL, PLY, DICOM y fotos) y enlace de escaneo. Una integración futura usaría los mismos comandos de archivos. |; PV-28 |

El chat de la orden ya no está fuera: entra al alcance por decisión de David (2026-10-05, DEC-CAP-44; §1.2, tema 21).
La aprobación de la clínica antes que el laboratorio (Decisión de David, 2026-10-05, DEC-CAP-40; R-230) se retiró por
decisión de David (2026-11-09, CAP-12): los pedidos de la clínica llegan directo al laboratorio, lo que resuelve E-04 y DEN-01 para la captura (§15.4). Los cargos los
aprueba solo el laboratorio: la aprobación de importes por la clínica se retiró por decisión de David (2026-10-05).
Tampoco entran, mientras su alcance esté por confirmar:

- **Avisos fuera del sistema** por correo o WhatsApp (TRV-02, E-05). La captura emite avisos dentro del ERP y del portal.
- **Retención y disociación** de los datos del paciente: quedan pendientes de criterio legal y no se fija plazo
  (Decisión de David, 2026-10-05, TRV-05). Exportar listados (CSV) con el nombre del paciente sí entra: exige un permiso
  explícito (R-34).
- **Planificador automático** de avisos (TRV-03, E-14).

### 1.4 Supuestos

1. **Un laboratorio por instalación.** `laboratory_context` admite una sola fila y no hay
   selector entre laboratorios. Toda tabla nueva lleva `(laboratory_id, id)` para crecer sin
   rediseño. Un dentista trabaja con un solo laboratorio (DP30).
2. **México.** Moneda MXN (`laboratorio.operacion.moneda` solo admite «MXN»), fechas de negocio
   en la zona del laboratorio (ERP-DISENO §3) y numeración dental FDI.
3. **Sin datos previos.** No se importan órdenes (DP31): Inovatech empieza vacío.
4. **Precios de ejemplo.** Los conceptos y precios de Vértice son inventados y sirven de ejemplo. Si se cargan como semilla
   llevan «(ejemplo)». No se copian precios de laboratorios reales.
5. **Identidad.** Los usuarios del laboratorio y del portal entran por el proveedor de identidad (OIDC) de Inovatech. Las
   cuentas del portal las da de alta el laboratorio con un comando controlado; hasta conectar la captura con TRV-04, la
   cuenta en Keycloak se crea a mano, con un procedimiento documentado (DEC-CAP-39). TRV-04 (cuentas en Keycloak) ya está
   creada en su módulo: al construir el módulo de Órdenes se investiga cómo quedó (§14.0).
6. **Roles de ensayo.** Los roles de la semilla son una propuesta que el laboratorio
   ajusta (TRV-01, P5). La autoridad son los permisos, no el nombre del rol.
7. **Decisiones documentadas que se respetan:** revisión del laboratorio obligatoria antes de producción; una UP por trabajo;
   estado derivado de hechos registrados; fecha solicitada distinta de la fecha compromiso (ERP-DISENO §2.2); ACC-01…07
   (2026-09-25); lectura dental O-2 D1–D7 (2026-09-28), salvo lo que ya decidió David: el laboratorio ve lo
   mismo que el dentista (R-24, DEC-2) y el portal lee el detalle clínico y las instrucciones según DEC-CAP-65 (2026-10-05, R-21).
8. **Sin reglas fiscales** (E-02).
9. **Ayuda y asistente** desde el inicio; sus archivos se escriben al terminar el proyecto (DP17).

### 1.5 Principios del proyecto

| Principio | Fuente | Nota |
|---|---|---|
| Dinero como texto en la API y `numeric` en PostgreSQL, nunca flotante | ERP-GUIA-MODULOS §1 | |
| Autorización en el servidor por laboratorio (`labScope`); la interfaz solo oculta | ERP-GUIA-MODULOS §1; ACC-07 | |
| Toda escritura es un comando: `Idempotency-Key`, CSRF, doble autorización y resultado reproducible | ERP-GUIA-MODULOS §1 | (doble envío) |
| Políticas de negocio en configuración versionada, sin valores por defecto en el código: sin configuración, 409 `CONFIGURACION_PENDIENTE` | ERP-GUIA-MODULOS §1 | |
| Claves compuestas `(laboratory_id, id)` | ERP-GUIA-MODULOS §1 | |
| Históricos de solo alta; revisiones optimistas (`expected_revision` → 409 `REVISION_CAMBIO`) | ERP-GUIA-MODULOS §1 | |
| Transiciones declaradas en el módulo y repetidas por un disparador | ERP-GUIA-MODULOS §1 | |
| No duplicar tablas existentes | ERP-GUIA-MODULOS §3 | — |
| Sin reglas fiscales |; E-02 | — |
| No convertir datos ficticios ni defectos del prototipo en reglas | ERP-GUIA-MODULOS §1; ERP-DECISIONES-PENDIENTES §0.1, punto 3 | — |

### 1.6 Reglas del alcance

Las reglas del alcance y los principios comunes son R-01 a R-05 (§6.1.1).

## 2. Glosario

Cada término tiene un solo significado en toda la SPEC, en las pantallas del laboratorio y del portal, en los mensajes del
servidor, en los documentos impresos y en la ayuda (R-09). Los nombres que se muestran en pantalla y los que no se
usan están en §10.3. La columna «Dónde vive» dice dónde vive el dato:
«adición» quiere decir que falta y que lo describe §5; «cambia» quiere decir que existe, pero no
como lo pide esta SPEC.

### 2.1 Personas, clientes y accesos

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Laboratorio** | Empresa que fabrica y dueña de los datos. Cada instalación sirve a uno. | `laboratory_context`; `laboratory_id` en toda tabla | 1.4 |
| **Sede** | Lugar donde opera el laboratorio. No es una sucursal de la clínica. | `sites` | Anexo B.1 |
| **Cliente** | Quien responde comercialmente por la orden: una clínica o un dentista independiente. El paciente nunca es cliente. | `customers`, `customer_profiles` | ACC-01 |
| **Clínica** | Cliente con dentistas vinculados y usuarios propios en el portal. | `customers.kind='clinic'`; `customer_dentists` | C13 |
| **Cuenta matriz** | Clínica que agrupa a sus dentistas y responde por sus órdenes. | Ajuste `clientes.matriz`; `customer_dentists` | DEN-01 |
| **Sucursal** | Domicilio de una clínica desde el que se pide y al que se entrega. | No existe (una sola dirección en `customer_profiles`): adición | C13 |
| **Dentista** | Profesional que prescribe. Puede existir sin acceso al portal: dentista de directorio. | `dentists`, `dentist_profiles` | |
| **Dentista solicitante** | Dentista que pide el trabajo y responde por lo clínico. Toda orden tiene uno. | `order_header_versions.requesting_dentist_id` | DP20 |
| **Cédula profesional** | **Retirada por decisión de David (2026-10-05, DEC-CAP-72):** no existe ningún campo de cédula profesional, ni en la ficha del dentista ni en la orden. | No existe, y no se agrega | DEC-CAP-72 |
| **Dentista independiente** | Dentista que es su propio cliente: pide y paga a su nombre. No tiene personal ni políticas del portal; si trabaja con personal, se da de alta como clínica (DEC-CAP-68, DEC-CAP-40). | `customers.kind='independent_dentist'` y contexto `independent_dentist` | ACC-02; DEN-05 |
| **Dentista de clínica** | Dentista vinculado a una clínica que pide a nombre de ella. Solo sigue sus órdenes y nunca ve dinero, salvo si el administrador de su clínica enciende la casilla «Mis dentistas ven los precios» (respuesta 27c; R-231). | Contexto `clinic_dentist` | ACC-03 |
| **Administrador de la clínica** | Usuario del portal que administra la cuenta de la clínica. Ve precios y cuentas; su personal y sus dentistas ven precios, también los del presupuesto, solo si él enciende la casilla «Mis dentistas ven los precios» (respuesta 27c; R-231). No aprueba pedidos: llegan directo al laboratorio (R-230, retirada por decisión de David (2026-11-09, CAP-12)); los cargos los aprueba solo el laboratorio (Decisión de David, 2026-10-05). | Contexto `clinic_admin` | ACC-02; DP21 |
| **Personal de la clínica** | Usuario del portal de la clínica que no es dentista ni administrador; por ejemplo, una asistente. Pide por un dentista de su clínica y nunca ve precios, salvo si el administrador de su clínica enciende la casilla «Mis dentistas ven los precios» (R-231). | No existe: adición (contexto `clinic_staff`, 3.6) | PV-27; DP21 |
| **Usuario del portal** | Persona con acceso desde fuera del laboratorio que actúa por un cliente: administrador o personal de la clínica, dentista de clínica o dentista independiente. | `users`, `user_identities`, `order_contexts` | E-10, sustituida el 2026-10-04 |
| **Portal** | Acceso externo del cliente para pedir, convertir presupuestos, seguir sus órdenes, responder pruebas y, quien puede, ver su cuenta. | E-10; DEN-05 |
| **Contexto** | Relación guardada en el servidor que dice por qué cliente y dentista actúa un usuario y qué concesiones tiene. El navegador solo elige su id. | `order_contexts` (; clases en) | ACC-07 |
| **Concesión** | Permiso de un contexto: `orders.create`, `orders.read`, `orders.economy.read`… | `order_context_grants` | ACC-02 |
| **Permiso del laboratorio** | Código `modulo.accion` con alcance laboratorio, dentista o solicitante vinculado, dado por rol o directo. | `permissions`, `user_grants`, `role_permissions` | ERP-GUIA-MODULOS §2 |
| **Rol del laboratorio** | Conjunto editable de permisos (Administración, Coordinación, Técnico, Finanzas, Atención a clientes…). | `roles`, `user_roles`; semilla de ensayo | TRV-01 |
| **Recepción** | Personal del laboratorio que captura por cuenta de un cliente. | Rol `recepcion` («Atención a clientes») y contexto `lab_staff` del cliente; se agrega un contexto de recepción para todos los clientes activos (A8; DEC-CAP-66) | ACC-01; DEC-CAP-66 |
| **Revisor** | Quien tiene `ordenes.revisar`: revisa, devuelve, acepta y pasa a producción. «Gestión» es quien tiene `ordenes.gestionar`; «economía», quien tiene `ordenes.economia` o `finanzas.leer`. | Permisos del laboratorio | §3.4 |
| **Administrador de órdenes** | Quien tiene la adición `ordenes.administrar`: descancela, reabre o corrige un estado (DP19). Lo tienen el administrador del laboratorio y quien él designe en roles para administrar órdenes. | No existe: adición (A5) | DP19; DEC-CAP-101 |
| **Capturista** | Usuario que capturó la orden o una versión. | `orders.captured_by`, `submitted_by` | |
| **Quien pidió** | Usuario que envió el pedido, con el dentista solicitante. No incluye cédula (DEC-CAP-72). | `captured_by` y contexto | C13 |
| **Cuenta** | Lo que un cliente debe por sus órdenes: cargos, pagos, notas de crédito y saldo, por dentista. En una clínica solo la ve el administrador. Para el acceso de una persona no se dice «cuenta»: se dice «usuario». | `charges`, `payments`, `payment_applications`, `charge_credits`, `customer_account_state` (`migrations/024_cxc.sql`) | DP21; ACC-02 |

### 2.2 Orden y contenido

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Orden** | Documento de trabajo para un cliente, un dentista solicitante y un paciente, con uno o varios trabajos. Tiene folio, versiones, bitácora y estado. | `orders`, `order_header_versions`, `order_admin` | — |
| **Canal** | Por dónde entró la orden: captura del laboratorio, pedido del portal o presupuesto convertido. | `order_header_versions.origin_channel` (texto libre): cambia | |
| **Pedido** | Orden que el cliente envía desde el portal, o presupuesto que convierte. Espera la aceptación del laboratorio. | No se distingue: toda orden nace enviada | C13 |
| **Presupuesto** | Orden en borrador que el laboratorio publica para que la clínica la vea y la convierta en pedido. Vence según la vigencia que fija el laboratorio (DEC-CAP-75); en la clínica lo ve su administrador y, con la casilla «Mis dentistas ven los precios» encendida, su personal y sus dentistas (R-231). | No existe: adición | C13 |
| **Borrador** | Orden sin enviar que solo ve quien la guardó. Un borrador del laboratorio no se publica solo. | No existe: adición | |
| **Aceptación** | Acto explícito con que el laboratorio declara conforme un pedido. Registra quién, cuándo y qué versión. Inovatech y DP18 dicen «aprobar»: es lo mismo. | `order_reviews` con `outcome='conforme'`; `order_admin.approved_at`, `approved_by` | C13 |
| **Devolución** | El laboratorio regresa el pedido con observaciones para que se corrija. | `order_reviews` con `outcome='requiere_correccion'` | — |
| **Solicitud de cambio** | Lo que la clínica pide cambiar, o cancelar, después de la aceptación. El laboratorio la aplica o la rechaza. | No existe: adición | C13 |
| **Trabajo** | Parte de la orden que se fabrica y se entrega junta: una UP. Lleva su tipo, sus líneas, su urgencia y su fecha compromiso. | `works`, `work_versions` | DP14 |
| **Tipo de trabajo** | Fija, Removible, Implante o Barras (2026-10-30; migración 218 retiró ortodoncia, guardas y servicios; 226 agregó Barras, PRO-04). Cada concepto pertenece a uno. | `catalog_items.category` | C9; DP29 |
| **Servicios** | Apartado para servicios digitales (guía quirúrgica, modelo impreso, diseño, escaneo) y para servicios sobre un trabajo existente (por ejemplo, reparar o rebasar una guarda). | Categoría `servicios` | DP12; DP29 |
| **Concepto** | Elemento del catálogo que se pide y se cobra. Declara tipo, unidad de cobro, días hábiles y qué datos clínicos pide. | `catalog_items`, `catalog_item_versions` | C1; C9 |
| **Versión del concepto** | Copia fija del concepto con la que se capturó una línea. | `catalog_item_versions` | C2 |
| **Línea** | Renglón cobrable de un trabajo: concepto, unidad de cobro, cantidad, dientes o arcada con su papel, precio y origen. Un trabajo puede tener varias. | C1; C2; C3 |
| **Unidad de cobro** | Cómo se multiplica el precio de un concepto: por pieza, por unidad de puente, por prótesis, por arcada, por aparato o por cantidad. Lista cerrada, sin «libre». | `catalog_item_versions.unit` es texto libre: cambia | C1 |
| **Material** | En fija se cobra una vez por pieza junto con la mano de obra; en otros conceptos va incluido. | Texto por posición en `work_versions.details`: cambia | C1; C8 |
| **Incluido** | Lo que el precio de un concepto ya trae. Se declara «incluido»; nunca se captura como $0. | — | C2; DP23 |
| **Sin precio** | Concepto sin precio vigente. No es $0: la orden no se acepta mientras falte. | 409 `PRECIOS_PENDIENTES` | C2 |
| **Arcada** | Superior o inferior. «Ambas» solo en los conceptos que se cobran por arcada y no son removibles (Barras): un trabajo que se cobra una vez por arcada, con el aviso V-175 en Barras (R-81). Las prótesis removibles de las dos arcadas son dos trabajos (R-71). | `details` de `dental-v1` | C5; C6 |
| **Extensión** | Unilateral o bilateral. En removible se deduce de dientes y ganchos. | No existe | C5 |
| **Diseño bilateral** | Opción visible que lleva la prótesis a la columna bilateral aunque la deducción dé unilateral. | No existe | C5; DP23 |
| **Celda** | En removible: tipo y variante de base × extensión × rango de piezas, con precio, días hábiles, unidad, piezas y ganchos incluidos. | No existe | DP9; DP23 |
| **Aparato** | Lo que se cobra en guardas (uno por arcada) y en ortodoncia (uno por aparato). | — | C6 |
| **Elementos enviados** | Lo que la clínica manda físicamente o en archivo (impresión, modelo, registro de mordida, escaneo…). Son de la orden: se eligen de la unión de las listas de los tipos de sus trabajos, cerradas y con «Otro»; un enlace o un archivo de escaneo cuenta como elemento (DEC-CAP-94). Nunca se cobran y no son material: no entran a Inventarios en ninguna forma (R-134). | No existe | C4; DP28; decisión de David del 2026-10-04 (sin material de clientes) |
| **«Otro»** | Única opción de texto libre (100 caracteres) de una lista cerrada. | — | C4; DP25 |
| **Prueba** | Paso intermedio que el laboratorio envía al dentista para que lo apruebe o pida ajuste. Es parte de la orden y de un trabajo: el plan es de cada trabajo (DEC-CAP-98). Nunca se cobra. La fecha compromiso del trabajo se recorre los días que estuvo en prueba (CAP-01, David 2026-11-10; antes no la movía). | No existe (solo reglas `proofs.*` en) | C15; DP27 |
| **Instrucciones** | Texto del dentista para el laboratorio, de la orden y de cada trabajo (10,000 caracteres). | `order_header_versions.instructions`, `work_versions.instructions` |; DP25 |
| **Notas internas** | Texto del laboratorio que la clínica nunca ve (4,000 caracteres). | `order_notes` | DP26 |
| **Chat de la orden** | Hilo de mensajes de una orden entre la clínica o el dentista independiente y el laboratorio. Los mensajes no se editan ni se borran (2,000 caracteres) y el hilo se cierra con la orden. No es una nota interna: lo ven los dos lados. | No existe (E-01) | DEC-CAP-44; DP26 |
| **Observaciones de la devolución** | Lo que el laboratorio escribe al devolver un pedido. Las lee quien debe corregir. | `order_reviews.observations` | — |
| **Archivo** | Adjunto de la orden. Visibilidad: compartida (laboratorio y clínica), comercial (solo quien ve dinero) o interna (solo el laboratorio). El laboratorio puede reclasificarlo con motivo (R-147). | `attachments`, `attachment_contents` | DP26 |
| **Enlace de escaneo** | Dirección web del escaneo (2,048 caracteres). | No existe |; DP25 |
| **Folio** | Identificador visible que asigna el sistema cuando la orden deja de ser privada; un borrador no lo tiene (DEC-CAP-79). Nunca se reutiliza. | `order_admin.folio`; ajuste `ordenes.folio` | |
| **Folio externo** | Retirado por decisión de David (2026-10-05, DEC-CAP-81): no existe. Si el pedido llega en una hoja con un folio anterior a la aplicación, la orden se captura sin ese folio; el único folio es el que da el sistema (R-35). | — | DEC-CAP-81 |
| **Paciente** | Persona para quien se fabrica. No es cliente ni deudor y no tiene directorio: la orden guarda su nombre (300 caracteres). | `order_header_versions.patient_reference` | ACC-01; DP25 |

### 2.3 Odontograma

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Odontograma** | Esquema de dientes de la orden con las funciones de exocad: varios dientes con el mismo tratamiento y material, rango (Shift y arrastre), cuadrante, arcada o todos, y «copiar a». | `work_versions.details` (`dental-v1`, de ensayo) | C7 |
| **FDI** | Numeración de dos dígitos: cuadrante y posición. | | — |
| **Dentición** | Adulta (11–48), infantil (51–85) o mixta (temporal o permanente en las posiciones 1 a 5). Se elige por orden. | Solo adulta | DP24 |
| **Estado del diente** | Lo que hay en la boca: Normal, Ausente o Implante. Excluyentes; uno por orden y posición; nunca cobra. | Repartido en `absent` y `support`: cambia | C7; DP24 |
| **Papel del diente** | Lo que hace el diente en una línea: unidad, pilar de puente, póntico, diente repuesto, pilar de removible, o anclaje o componente. | `role` por posición: cambia a la línea | DP24 |
| **Pilar** | Nunca a secas: «pilar de puente» y «pilar de removible» son papeles; «pilar del implante» (aditamento) es un componente. | — | DP24 |
| **Póntico** | Diente artificial de un puente. Por diente se elige su tipo: anatómico, reducido o prensado. | — | C7 |
| **Tipo de pilar** | En un puente: corona completa o cofia. | — | Radiografía §9.0 |
| **Conector** | Unión entre piezas de un puente. Se puede poner a mano (puentes en extensión, Maryland, de incrustación). | — | Radiografía §9.0 |
| **Datos del implante** | Sistema y conexión o plataforma del implante, en el diente con estado Implante. Cada concepto dice si son obligatorios. | No existe | DP24 |
| **Puente** | Línea con sus dientes en orden de boca, un papel por diente y un material. Sobre dientes, sobre implantes o mixto. | Variante de ensayo `dental-v1/bridge` | DP4; DP24 |
| **Estructura** | Línea cuyos dientes van unidos por conectores: puente, coronas ferulizadas, Maryland, puente de incrustación. | No existe | Radiografía §9.0 |
| **Definitiva y provisional** | Cada línea dice si fabrica la definitiva o el provisional. Un diente puede estar en las dos, cada una con su material. | Un material por posición: cambia | C8; DP4 |
| **Color** | Guía y tono por trabajo o por diente. | Colores en `details` | Radiografía §9.0 |
| **Exportación a exocad** | Archivo `.dentalProject` que el laboratorio genera desde la orden para abrirla en exocad. | No existe | Radiografía §9.0 |

### 2.4 Precio

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Lista de precios** | Precio vigente de cada concepto en la lista predeterminada del laboratorio. | `price_lists`, `price_list_items` | C3 |
| **Precio especial** | Precio pactado con un cliente para un concepto. | Lista especial del cliente (`customer_profiles.price_list_id`) | C3 |
| **Segmento** | **Retirado (C1, David 2026-11-09):** ya no existe como herramienta comercial; había sido la regla de precio de un grupo de clínicas y dentistas. No cotiza, no descuenta, no se configura ni se asigna. | `customer_segments` y `customer_segment_scopes` se conservan sin uso, para lo histórico | C3; DP3 |
| **Descuento del dentista** | Descuento propio de un dentista. Se suma solo si el laboratorio lo activa. | No existe | DP3 |
| **Descuento por línea** | **Retirado (C5 e I-3, David 2026-11-09).** Antes: descuento que el laboratorio ponía en una línea, nunca mayor que la línea. | Retirado | DP6; C5 |
| **Pago anticipado (10 %)** | Pago de la orden completa, ligado a ella y registrado antes de pasar a producción, que da el único descuento del sistema: el % de Configuración sobre el total de la cotización. Solo si el cliente no debe nada (R-251). El grupo de pago «Volumen» recibe el mismo % sin este pago (R-253; C11, decidido el 2026-11-19, pendiente). | `order_prepayments` (migración 225) | C1, C2, C5, C10, C11; COB-04 |
| **Grupo de pago** | Grupo al que Dirección o Administración agregan a un cliente (clínica o doctor) en Configuración › Clientes › «Grupos de pago»: «Volumen: cobro mensual y descuento fijo» (aunque tenga adeudo) o «Pago semanal» (paga cada semana, sin descuento fijo). Sin grupo rige la regla general (R-251). Un cliente, un solo grupo a la vez. No es un segmento de precio (C1). (R-253; C11, decidido el 2026-11-19, pendiente) | Por definir al construir (migración nueva) | C4, C11; COB-02 |
| **Cliente técnico** | Técnico dental con laboratorio propio que encarga a Inovatech trabajos que él no hace. Es una cuenta propia como el dentista independiente, con su ficha de doctor del mismo nombre (R-252). | `customer_profiles.is_technician` (migración 224) | C2 2026-11-10 noche; C6 **Retirado (migración 232, David 2026-11-27): se borró la columna `customer_profiles.is_technician`; el técnico es un dentista más.** |
| **Recargo de urgencia** | % que el laboratorio fija en cada trabajo urgente, con hasta 2 decimales. Va al final, sobre el importe ya calculado completo del trabajo, como renglón propio del desglose. | No existe (solo `order_admin.priority`) | C11; DP2; DEC-CAP-50; DEC-CAP-62 |
| **Base del recargo** | Subtotal del trabajo: todo lo que va antes del recargo. Ya no se resta un descuento del dentista (C5, 2026-11-09). | No existe | DP2; C5 |
| **Cotización** | Cálculo del importe con el catálogo y las reglas vigentes, hecho por el servidor. | `cotizar` | |
| **Cotización previa** | La cotización que el servidor calcula antes de guardarla. En el portal la ven, mientras capturan, el dentista independiente y quien en la clínica ve precios, y guardar o enviar es aceptarla (R-22, R-233); el personal y los dentistas de la clínica no la ven. | Lectura `…/cotizacion`, solo con `ordenes.revisar` | DP26; decisión de David (2026-10-05) |
| **Desglose** | Las líneas con unidad, cantidad, precio, origen, descuentos, recargo y total. | `order_price_lines`, sin nombre ni origen: cambia | C3 |
| **Origen del precio** | De dónde sale cada precio: lista o precio especial (lista propia del cliente); las cotizaciones guardadas con origen «segmento» se siguen mostrando tal cual (C1, David 2026-11-09). No hay precio manual por línea (DEC-CAP-86): lo que falte se resuelve en el catálogo. | Solo por orden (`order_admin.amount_source`, `price_list_id`, `discount_pct`): cambia | C3 |
| **Redondeo** | Al centavo por línea, mitad hacia arriba. El recargo se redondea al mostrar la cotización. | `comercial.precios.redondeo`, sobre el total: cambia | DP1 |
| **Recotizar** | Volver a calcular con el catálogo, los precios, los descuentos y el recargo vigentes, viendo la cotización inicial junto a la nueva. Solo el laboratorio y solo antes de producción. | — | DP22; DEC-CAP-36 |
| **Congelamiento** | Al pasar a producción el precio de toda la orden queda fijo para siempre, en el único paso a producción, que siempre es de la orden completa (CAP-03, David, 2026-10-30/2026-11-10); cada línea conserva su nombre y su precio. | C2; DP22; DEC-CAP-36 |
| **Precio manual** | Importe de toda la orden que el laboratorio fijaba con motivo cuando el catálogo no lo daba. Esta SPEC lo retira: no hay total libre (R-106), y tampoco hay precio manual por línea (DEC-CAP-86): lo que falte se resuelve en el catálogo. | `amount_source='manual'`, motivo en `order_reviews`: cambia | C2 |

### 2.5 Fechas y urgencia

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Fecha de captura** | Cuándo se registró la orden. | `orders.created_at`, `submitted_at` | — |
| **Fecha de recepción** | Cuándo llegó el trabajo físico. La pone el servidor: al registrar el laboratorio la orden, o cuando el laboratorio marca la llegada de un pedido; no se captura a mano y se corrige con motivo (Decisión de David, 2026-10-19). En un pedido solo digital, el día en que el laboratorio recibe el escaneo completo (DEC-CAP-53). Aceptar no la exige (DEC-CAP-78). | `order_header_versions.received_at` | DP10 |
| **Fecha deseada** | Fecha que pide la clínica. El laboratorio la acepta o propone otra. Admite una hora opcional, que solo existe con su fecha (Decisión de David, 2026-10-19; reemplaza DEC-CAP-87 para la fecha deseada). En una orden con varios trabajos, cada trabajo tiene la suya (R-237). | `order_header_versions.requested_due_date` y `requested_due_time`, por orden: cambia (también por trabajo, `work_versions.requested_due_date` y `requested_due_time`) | C10; DEC-CAP-87; DEC-CAP-95 |
| **Fecha compromiso** | Fecha en que el laboratorio se obliga a entregar un trabajo. Solo fecha, sin hora (DEC-CAP-87). Nunca vacía; editable con motivo de la lista del sistema (R-236). | `order_admin.committed_due_date`, por orden y vacía hasta aprobar: cambia | C10; DP14 |
| **Propuesta de fecha compromiso** | Llegada del trabajo físico más los días hábiles del concepto más lento, según el calendario laboral. Sin hora de corte. | `sugerirCompromiso`, desde hoy y en días naturales: cambia | C10; DP16 |
| **Días hábiles** | Días de trabajo del calendario laboral. Cada concepto declara los suyos. | No existe (`produccion.plazos.dias_por_linea`) | C10; DP5 |
| **Calendario laboral** | Días que abre el laboratorio y feriados. Configuración del laboratorio: uno por laboratorio, no por sede (DEC-CAP-56). | No existe (`dias_habiles_semana` sin uso) | C10; INT-17 |
| **Urgencia** | Marca que pone quien pide en un trabajo. El laboratorio fija el % de recargo. Un trabajo urgente pasa antes que cualquier trabajo normal en producción, y su urgencia puede adelantar su fecha compromiso; no cambia sola la propuesta. | `order_admin.priority` (normal, alta, urgente; acorta la sugerencia): cambia | C11; DP2; DP14; DP16; DEC-CAP-84 |

### 2.6 Vida de la orden

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Estado** | Situación de la orden, con un nombre que dice lo que significa. Se deriva de hechos registrados. | `ESTADO_GENERAL_SQL` | C12 |
| **Paso a producción** | Momento en que los trabajos aceptados entran a producción. El primero congela el precio de toda la orden y crea su cargo. | `order_admin.incorporation_status`, `production_units` | DP22; DEC-CAP-36 |
| **UP** | Unidad de producción: una por trabajo. | `production_units` | |
| **Terminada** | Producción terminó todos los trabajos (registro explícito). | Estado derivado | DP19 |
| **Entregada** | El laboratorio registró la entrega. | `order_deliveries`, `order_admin.delivered_at` | — |
| **Orden cerrada** | Orden entregada o cancelada (§9.2). En ella nadie hace nada, ni chatea. | — | DP26 |
| **Cancelar** | Anular una orden con motivo de catálogo. La clínica cancela su pedido antes de la aceptación; después lo pide y decide el laboratorio. La cancelada no cuenta para finanzas. | No existe | C16; DP7; DEC-CAP-37 |
| **Descancelar, reabrir, corregir un estado** | Acciones del administrador de órdenes (`ordenes.administrar`), con motivo, mientras la orden no esté terminada; reabrir la revisión, solo antes de pasar a producción (DEC-CAP-71). | No existen | DP19; DEC-CAP-71; DEC-CAP-101 |
| **Archivar** | Quitar una orden de la propia vista. No cambia estado ni dinero. | No existe | DP18 |
| **Versión** | Copia fija de la cabecera o de un trabajo después de cada cambio. | `order_header_versions`, `work_versions` (inmutables) | C16 |
| **Número de revisión** | Contador de concurrencia: el comando envía la revisión esperada; si cambió, 409 `REVISION_CAMBIO`. | Columnas `revision` | ERP-GUIA-MODULOS §1 |
| **Revisión del laboratorio** | Paso en que el laboratorio acepta o devuelve un pedido. | `order_reviews`, `order_admin.review_status` | C13 |
| **Bitácora** | Registro de solo alta de lo que pasa en la orden: quién, qué, cuándo, antes y después, y motivo. | `order_events` (visible), `audit_entries`, `business_events` | C16 |
| **Bandeja «Por aceptar»** | Lista del laboratorio con los pedidos enviados y las órdenes registradas que esperan la aceptación. | No existe | C13 |
| **Duplicado** | Orden con el mismo dentista, paciente, tipo y dientes o conceptos (y arcada en guardas) dentro de la ventana que configura el laboratorio. No se puede guardar. | No existe | C14; DP15 |
| **Idempotencia** | El mismo comando con la misma clave da un solo resultado. No es aviso de duplicado. | `operations` | |
| **Repetición** | Orden nueva que rehace un trabajo ya entregado, ligada a la original y con motivo de catálogo; antes de entregar, rehacer es retrabajo. Se cobra según el motivo. La inicia el laboratorio, sin plazo después de la entrega. | No existe | C19; DP13; DEC-CAP-48 |
| **Retrabajo** | Corrección dentro de la misma UP antes de entregar. No es una repetición. | `reworks` | |
| **Caso agrupado** | Una orden con varios trabajos, o un agrupador de órdenes del mismo paciente. | Orden con varios trabajos (`works`); el agrupador no existe | DP14 |

### 2.7 Términos técnicos

| Término | Qué significa | Dónde vive | Base |
|---|---|---|---|
| **Comando** | Escritura con clave de idempotencia, CSRF, doble autorización y resultado reproducible. | `commandRoute` | ERP-GUIA-MODULOS §1 |
| **Configuración versionada** | Política del laboratorio guardada por versiones, con motivo. Sin versión vigente: 409 `CONFIGURACION_PENDIENTE`. | `settings_versions`, `settings_current` | ERP-GUIA-MODULOS §1 |
| **Alcance laboratorio** | Un permiso vale para todo el laboratorio solo si se concedió con ese alcance. | `labScope` | ERP-GUIA-MODULOS §1 |
| **Proyección** | Lista cerrada de campos que el servidor entrega a cada actor. | `operationalOrder`, `projectOrder` | C18 |
| **Acciones permitidas** | Comandos que el servidor dice que un actor puede ejecutar ahora. La interfaz solo muestra esos. | `puede` en el detalle del tablero | |
| **Bloqueo, aviso con motivo, aviso y sugerencia** | Las cuatro clases de validación: no se guarda; se guarda solo con motivo; se muestra y no detiene; propone un cambio que el usuario acepta o ignora. | — | R-219 |

### 2.8 Reglas de los nombres

Las reglas de los nombres son R-09 y R-10 (§6.1.1).

## 3. Actores y permisos

Esta sección dice quién hace y quién ve cada cosa de la captura. La autoridad siempre la decide el servidor, por laboratorio
y en cada petición; la interfaz solo oculta lo que el servidor no permitiría. El portal es acceso externo: el cliente entra
desde fuera del laboratorio con su propio usuario.

### 3.1 Actores

| Actor | Lado | Qué hace en la captura | Cómo lo reconoce el servidor | Rol de ejemplo en la semilla |
|---|---|---|---|---|
| **Administración** | Laboratorio | Todo lo del laboratorio. Descancela, reabre o corrige un estado (DP19) con `ordenes.administrar`, que también tiene quien él designe en roles para administrar órdenes (DEC-CAP-101). Administra el catálogo y la configuración de la captura. | Permisos con alcance laboratorio (todos salvo los protegidos) y la adición `ordenes.administrar` | `administracion` |
| **Recepción y captura** | Laboratorio | Captura órdenes por cuenta de un cliente, da de alta rápida a un dentista, adjunta archivos y escribe notas internas. | `ordenes.crear` y un contexto de recepción: uno para todos los clientes activos, con el cliente elegido y validado en cada alta (A8; DEC-CAP-66; ACC-01); `dentistas.gestionar`; `ordenes.gestionar` | `recepcion` («Atención a clientes») |
| **Coordinación** | Laboratorio | Revisa, acepta o devuelve pedidos; fija fecha compromiso, prioridad y sede; pasa la orden a producción. | `ordenes.revisar`, `ordenes.gestionar` | `coordinacion` |
| **Técnico** | Laboratorio | Consulta la orden, adjunta archivos y escribe notas internas. No captura ni ve dinero. | `ordenes.leer`, `produccion.operar`; ACC-03 | `tecnico` |
| **Finanzas** | Laboratorio | Lee importes y cuentas. Resuelve los pagos de una orden cancelada (cobranza, fuera de la captura). | `finanzas.leer`, `ordenes.economia` | `finanzas` |
| **Otros del laboratorio** | Laboratorio | Calidad, Logística, Almacén y Dirección leen la orden según su permiso y actúan en su propio módulo. No capturan ni aceptan. | Sus permisos | `calidad`, `logistica`, `almacen`, `direccion` |
| **Administrador de la clínica** | Portal | Sigue todas las órdenes de su clínica, pide (DEC-CAP-39), convierte presupuestos, solicita al laboratorio las altas de su personal, ve el precio de cada renglón mientras captura (R-22, R-233) y ve los precios guardados y la cuenta de la clínica. | Contexto `clinic_admin` | — |
| **Personal de la clínica** | Portal | Pide por un dentista de su clínica, sigue las órdenes y, si ve el presupuesto, lo convierte; si el laboratorio lo restringe a ciertos dentistas o sucursales, solo por ellos y sus órdenes (DEC-CAP-39). Nunca ve precios, salvo si el administrador de su clínica enciende la casilla «Mis dentistas ven los precios» (R-231). | Adición: contexto `clinic_staff` | — |
| **Dentista de clínica** | Portal | Pide para sí, sigue sus órdenes y responde sus pruebas. Nunca ve dinero, salvo si el administrador de su clínica enciende la casilla «Mis dentistas ven los precios» (R-231). | Contexto `clinic_dentist` | — |
| **Dentista independiente** | Portal | Pide, sigue sus órdenes, responde sus pruebas y ve los precios guardados y su cuenta. No tiene personal ni políticas del portal (DEC-CAP-68, DEC-CAP-40). | Contexto `independent_dentist` | — |

El propietario de la base (migraciones y semillas) no es un actor del módulo: no captura, no corrige y no cambia estados
desde la aplicación.

### 3.2 Cómo autoriza Inovatech (se conserva)

Retirada el 2026-12-04: era historial.

### 3.3 Qué ve y qué no ve cada actor

**3.3.1 Laboratorio.** Lo decide el permiso, no el nombre del rol. La tercera columna dice qué pasa con la semilla de ensayo.

| Dato | Lo ve quien tiene | Con la semilla de ensayo | Base |
|---|---|---|---|
| Órdenes y datos de la orden: paciente, cliente, dentista, sucursal, trabajos, conceptos, elementos enviados, pruebas, fechas, urgencia, estado y versiones | `ordenes.leer` con alcance laboratorio | Todos los roles |; el nombre del paciente se ve en pantalla, y exportarlo en listados (CSV) exige `ordenes.exportar_pacientes` (L22; CLI-05 y TRV-05, decididas por David el 2026-10-05; R-34) |
| Detalle clínico (odontograma, colores, implantes) e instrucciones | Todo usuario del laboratorio con acceso a la orden: ve exactamente lo mismo que el dentista (decisión de David del 2026-10-04, R-24). | Todos los roles | R-24; ERP-DECISIONES-PENDIENTES §3.3; CLI-01; CLI-02 |
| Importes guardados: desglose con origen, descuentos, recargo e importe congelado | `ordenes.economia` o `finanzas.leer` | Administración, Finanzas, Dirección | |
| Cotización previa | `ordenes.revisar` más economía. Sin economía, solo la lista de conceptos sin precio | Administración; Coordinación solo ve los faltantes | |
| Cuenta del cliente: cargos, pagos, saldo y crédito | `finanzas.leer`, en Finanzas (fuera de la captura) | Administración, Finanzas, Dirección | `migrations/024_cxc.sql` |
| Notas internas | Leer: `ordenes.leer` o `produccion.leer`. Escribir: `ordenes.gestionar`, `produccion.operar` o `calidad.inspeccionar` | Todos leen; escriben Administración, Recepción, Coordinación, Técnico y Calidad | |
| Archivos internos | `ordenes.leer`, `produccion.leer` o `calidad.leer` | Todos | |
| Archivos comerciales | Además, `ordenes.economia` o `finanzas.leer` | Administración, Finanzas, Dirección | |
| Clientes y dentistas del laboratorio | `dentistas.leer` | Administración, Recepción, Coordinación, Finanzas, Logística, Dirección | |
| Bitácora de la orden | `ordenes.leer` (actividad de la orden); `auditoria.leer` (auditoría general) | Todos; la auditoría general, Administración y Dirección | |
| Chat de la orden: leer y escribir | `ordenes.leer` con alcance laboratorio | Todos los roles | Decisión de David (2026-10-05, DEC-CAP-44); R-238 |
| Costos internos y remuneración | No se muestran en la captura | — | ACC-03; DEC-5 |

**3.3.2 Portal.**

| Dato | Administrador de la clínica | Personal de la clínica | Dentista de clínica | Dentista independiente | Base |
|---|---|---|---|---|---|
| Órdenes que alcanza | Todas las de su clínica | Todas las de su clínica; si el laboratorio le asigna ciertos dentistas o sucursales, solo las de ellos (DEC-CAP-39); los presupuestos, solo con la casilla «Mis dentistas ven los precios» encendida (R-231) | Solo las suyas (es el dentista solicitante); sus presupuestos, solo con esa casilla encendida (R-231) | Todas las de su cuenta | |
| Datos de la orden (los de §3.3.1, primera fila) | Sí | Sí | Sí | Sí | DP21 («No se oculta nada más») |
| Detalle clínico estructurado (odontograma, colores, implantes) | Sí, de las órdenes de su clínica (DEC-CAP-65) | Igual que el administrador, en las órdenes que alcanza (DEC-CAP-39) | Sí, de sus órdenes | Sí | Decisión de David (2026-10-05, DEC-CAP-65), que en el portal sustituye a O-2 (D1–D7). DP21 se lee sobre dinero (R-21) |
| Instrucciones (texto libre) | Sí, de las órdenes de su clínica, con autor y versiones (DEC-CAP-65) | Igual que el administrador, en las órdenes que alcanza (DEC-CAP-39) | Sí, las de sus órdenes | Igual que el dentista de clínica | Decisión de David (2026-10-05, DEC-CAP-65). CLI-02, resuelta para el laboratorio (R-24) |
| Precio guardado por el laboratorio: desglose, descuentos, recargo y total | Sí | **Nunca**, salvo con la casilla del administrador de la clínica «Mis dentistas ven los precios» encendida (apagada de fábrica, con actor y bitácora): entonces sí, también en el presupuesto (respuesta 27c del cuestionario, David 2026-10-22; R-231, CAP-12). | **Nunca**, salvo con la casilla del administrador encendida, igual que el personal (respuesta 27c del cuestionario, David 2026-10-22; R-231). | Sí | ACC-02; ACC-03; DP21; DP26; DEC-CAP-41 |
| Cotización previa: el precio del laboratorio de cada renglón mientras captura | Sí (R-22, R-233) | No | No | Sí (R-22, R-233) | Decisión de David (2026-10-05), que cambia DP26 en esta parte; DP21 |
| Cuenta: cargos, pagos y saldo | Sí, de toda la clínica y por dentista (cargos por orden agrupados por el dentista solicitante, con subtotal; decisión de David, 2026-10-21), si la política «Qué ve la clínica» incluye «Estado de cuenta» (R-229) | **Nunca** | **Nunca** | Sí, la suya | DP21; ACC-02; ACC-03 |
| Notas internas del laboratorio | No | No | No | No | DP26 |
| Archivos internos | Sí | Sí | Sí | Sí | |
| Archivos comerciales | Sí | No | No | Sí |; ACC-03 |
| Archivos internos | No | No | No | No | DP26 |
| Clientes y dentistas del laboratorio | No. Solo los dentistas vinculados a su clínica, para elegir al solicitante | Igual; al personal que el laboratorio restringió, solo los dentistas asignados o los de las sucursales asignadas (sin asignación, toda la clínica; DEC-CAP-39) | Solo él mismo | Solo él mismo | DP26 |
| Bitácora de la orden | Los eventos que §9.8 marca «La clínica lo ve» (DEC-CAP-70) | Igual, sin importes | Igual, sin importes | Igual que el administrador | DP21; DP26; DEC-CAP-70 |
| Chat de la orden: leer y escribir | Sí, en las órdenes que alcanza | Sí, en las órdenes que alcanza | Sí, en sus órdenes | Sí | Decisión de David (2026-10-05, DEC-CAP-44): la clínica, con sus usuarios que alcanzan la orden, o el dentista independiente; R-238 |
| Costos internos | No | No | No | No | ACC-03 |

### 3.4 Acciones del laboratorio

| # | Acción | Permiso que exige el servidor | Con la semilla de ensayo | Condiciones | Regla |
|---|---|---|---|---|---|
| L1 | Ver órdenes | `ordenes.leer` | Todos | Alcance laboratorio | R-12 |
| L2 | Capturar una orden, guardarla como borrador privado o publicarla como presupuesto | `ordenes.crear` y un contexto de captura de recepción para ese cliente; publicar un presupuesto exige además ver importes (R-160) | Recepción | Cliente elegido de forma explícita; dentista vinculado y activo; nunca sin dentista | R-27, R-30 y R-31 |
| L3 | Alta rápida de un dentista desde la captura | `dentistas.gestionar` | Administración, Recepción | Dentista de directorio, sin usuario; aviso si hay uno parecido | R-32 |
| L4 | Aceptar un pedido: fijar fecha compromiso y sede, aceptar o cambiar la fecha deseada | `ordenes.revisar`; «Registrar y aceptar» del alta, quien captura en el laboratorio y además tiene ese permiso por sus roles (R-160; DEC-CAP-100) | Administración, Coordinación | Pedido completo y sin conceptos sin precio; número de revisión esperado | R-127 y R-170 |
| L5 | Devolver un pedido con observaciones | `ordenes.revisar` | Administración, Coordinación | Antes de aceptar | R-169 |
| L6 | Fijar el % de urgencia, poner ajustes «+» por línea o recotizar (sin descuentos por línea ni ajuste «−»: C5, 2026-11-09 y 2026-11-10; no hay precio manual por línea: DEC-CAP-86; lo que falte se resuelve en el catálogo) | `ordenes.revisar` y además `ordenes.economia` o `finanzas.leer` (decisión de David, 2026-10-05, DEC-CAP-101) | Administración | Solo antes del paso a producción | R-120 |
| L7 | Cambiar fecha compromiso, prioridad o sede después de aceptar | `ordenes.gestionar` u `ordenes.revisar` | Administración, Coordinación, Recepción | Con motivo; el de la fecha compromiso sale de la lista del sistema, más texto (R-236) | R-127 y R-236 |
| L8 | Cambio administrativo de la fecha de recepción o de la fecha deseada | `ordenes.gestionar` u `ordenes.revisar` | Administración, Coordinación, Recepción | Con motivo; nueva versión de la cabecera | R-127 |
| L9 | Cancelar | `ordenes.cancelar` (Decisión de David, 2026-10-06, AUD-13); quién cancela en cada estado lo decidió David (DEC-CAP-37, tabla de R-192) | Administración y Coordinación (AUD-13; Recepción no cancela) | Motivo de catálogo y aviso a la clínica; también en producción; nunca terminada (ni un trabajo suelto de ella: V-348) ni entregada; la cancelada no cuenta para finanzas | R-192 y R-195 |
| L10 | Descancelar, reabrir o corregir un estado | Adición `ordenes.administrar`: la tiene el administrador del laboratorio o quien él designe en roles para administrar órdenes (DEC-CAP-101) | Administración | Con motivo y solo mientras la orden no esté terminada; reabrir la revisión, solo antes de pasar a producción (DEC-CAP-71) | R-197 y R-198 |
| L11 | Archivar en su propia vista | `ordenes.leer`; la vista es de cada usuario, igual que en la clínica (decisión de David, 2026-10-05, DEC-CAP-69) | Todos | En cualquier momento; no cambia estado ni dinero | R-201 |
| L12 | Iniciar una repetición | `ordenes.crear` y el contexto de captura del cliente de la orden original (decisión de David, 2026-10-05, DEC-CAP-101) | Recepción | Liga la orden y el trabajo originales; motivo de catálogo | R-202 |
| L13 | Enviar una prueba al dentista y registrar la respuesta de un dentista sin cuenta activa en el portal | `ordenes.gestionar` | — | Sobre un trabajo de la orden. La respuesta, solo de un dentista sin cuenta activa en el portal, con canal, quién la captura, cuándo y nota; si el dentista tiene cuenta, solo él responde (Decisión de David, 2026-10-05, DEC-CAP-47; V-335 y V-336) | R-140 |
| L14 | Adjuntar archivos, retirarlos y restaurarlos | Subir: `ordenes.gestionar`, `produccion.operar` o `calidad.inspeccionar`. Retirar y restaurar: `ordenes.gestionar` (restaura quien puede retirar: R-148) | Suben Administración, Coordinación, Recepción, Técnico y Calidad | Orden no cerrada; retiro y restauración con motivo | R-148 y R-185 |
| L15 | Escribir notas internas | `ordenes.gestionar`, `produccion.operar` o `calidad.inspeccionar` | Igual que L14 | Orden no cerrada | R-23 y R-185 |
| L16 | Leer el detalle clínico y exportar a exocad | Leer: todo usuario del laboratorio con acceso a la orden ve exactamente lo mismo que el dentista (decisión de David del 2026-10-04, R-24). Exportar a exocad: solo personal del laboratorio, nunca un usuario del portal, que lee el detalle clínico y además tiene el permiso de exportación `ordenes.exportar` (A10; nombre propuesto); DEC-CAP-101 no quita ese permiso; cada exportación queda registrada (Decisión de David, 2026-10-05, DEC-CAP-45 y DEC-CAP-101) | Leer: todos los que ven la orden. Exportar: los roles a los que el laboratorio dé el permiso de exportación | — | R-24 y R-150 |
| L17 | Administrar el catálogo de captura | Adición `catalogo.gestionar`. Precios: `configuracion.gestionar` y economía | Administración | Versiones; desactivar, nunca borrar | R-59 |
| L18 | Configurar las políticas de la captura | `configuracion.gestionar` | Administración | Con motivo y versión | R-05 |
| L19 | Dar de alta usuarios del portal y sus contextos | Adición: comando controlado (A9; DEC-CAP-39) | — | Con su rol y, para el personal, la restricción opcional a ciertos dentistas o sucursales; nunca concede permisos internos | R-28 |
| L20 | Leer y escribir en el chat de la orden | `ordenes.leer` con alcance laboratorio | Todos | Desde que la orden deja de ser privada; en una orden cerrada solo se lee; no hay canal interno: lo interno va en las notas internas (Decisión de David, 2026-10-05, DEC-CAP-44) | R-238 a R-240 |
| L21 | Reclasificar la visibilidad de un archivo, viejo o nuevo: de interno o comercial a compartido, o al revés | `ordenes.gestionar` | Administración, Recepción, Coordinación | Con motivo de 1 a 500 caracteres; queda en un registro de solo alta con quién y cuándo; la clínica nunca reclasifica (Decisión de David, 2026-10-05, CLI-03); nunca en una orden cerrada (V-270; Decisión de David, 2026-10-05) | R-147 |
| L22 | Exportar listados (CSV) con el nombre del paciente | Adición `ordenes.exportar_pacientes` (A11; nombre propuesto) | Los roles a los que el laboratorio dé el permiso | Sin el permiso, el CSV y «Imprimir / PDF» del listado salen sin la columna Paciente; con él, la incluyen (CLI-05, TRV-05 y AUD-24, decisión de David del 2026-10-06). V-323 quedó sustituida y conserva su número. | R-34 |

**Matriz por actor con la semilla de ensayo.** Resume §3.3.1 y §3.4 para los cinco actores del laboratorio. Cambia si el
laboratorio cambia los roles (TRV-01): la autoridad es el permiso.

| Acción | Administración | Recepción | Coordinación | Técnico | Finanzas |
|---|---|---|---|---|---|
| Ver órdenes (L1) | Sí | Sí | Sí | Sí | Sí |
| Ver importes | Sí | No | No | No | Sí |
| Capturar, borrador o presupuesto (L2) | No¹ | Sí | No¹ | No | No |
| Alta rápida de dentista (L3) | Sí | Sí | No | No | No |
| Aceptar o devolver (L4, L5) | Sí | No | Sí | No | No |
| Fijar dinero: % de urgencia, descuentos y ajustes, recotizar (L6) | Sí | No | No | No | No |
| Cambiar fechas, prioridad o sede con motivo (L7, L8) | Sí | Sí | Sí | No | No |
| Cancelar (L9) | Sí | No | Sí | No | No |
| Descancelar, reabrir o corregir un estado (L10) | Sí | No | No | No | No |
| Archivar en su vista (L11) | Sí | Sí | Sí | Sí | Sí |
| Iniciar una repetición (L12) | No¹ | Sí | No¹ | No | No |
| Adjuntar archivos y escribir notas internas (L14, L15) | Sí | Sí | Sí | Sí | No |
| Retirar y restaurar archivos (L14) | Sí | Sí | Sí | No | No |
| Reclasificar la visibilidad de un archivo (L21) | Sí | Sí | Sí | No | No |
| Exportar listados con el nombre del paciente (L22) | Si el laboratorio le da el permiso | Ídem | Ídem | Ídem | Ídem |
| Leer el detalle clínico (L16) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) |
| Administrar el catálogo y la configuración (L17, L18) | Sí | No | No | No | No |
| Leer y escribir en el chat de la orden (L20) | Sí | Sí | Sí | Sí | Sí |

¹ Tienen `ordenes.crear`, pero la semilla no les da contexto de captura (ERP-PENDIENTES, pendientes técnicos, punto 2).
Capturarían si se les da el contexto de recepción para todos los clientes activos (A8), que aprobó David el 2026-10-05 (DEC-CAP-66). Sin ese contexto nadie podría publicar un presupuesto ni «Registrar y
aceptar»: Recepción captura sin economía ni `ordenes.revisar`, y Administración y Coordinación no tienen contexto de captura.
Ya está decidido cómo se corrige: el contexto para todos los clientes activos (A8; DEC-CAP-66) y los permisos de la
captura asignados a los roles de ejemplo, como muestra (DEC-CAP-101; párrafo siguiente).

**Roles de ejemplo (decisión de David, 2026-10-05, DEC-CAP-101).** Los permisos de la captura se asignan a los roles de
ejemplo de la semilla, como muestra, y el laboratorio los cambia en sus roles (TRV-01). Lo decidido: el % de urgencia,
los descuentos, los ajustes y recotizar, a quien revisa pedidos y además ve importes (L6); las repeticiones, a quien
puede capturar pedidos de ese cliente (L12); exportar a exocad, solo al personal del laboratorio que lee el detalle
clínico y además tiene el permiso de exportación de DEC-CAP-45 (`ordenes.exportar`, A10), que DEC-CAP-101 no quita (L16); descancelar, reabrir y corregir un estado, al permiso nuevo `ordenes.administrar` del administrador del
laboratorio o de quien él designe en roles (L10). Qué rol de ejemplo recibe cada permiso es: la matriz anterior.

### 3.5 Acciones del portal

| # | Acción | Concesión | Administrador de la clínica | Personal | Dentista de clínica | Dentista independiente | Condiciones | Regla |
|---|---|---|---|---|---|---|---|---|
| P1 | Ver sus órdenes | `orders.read` | Sí | Sí | Sí, solo las suyas | Sí | Alcance de §3.3.2 | R-19 |
| P2 | Pedir, guardar un borrador o convertir un presupuesto en pedido | `orders.create` | Sí (DEC-CAP-39) | Sí | Sí, para sí | Sí | Dentista solicitante vinculado y activo; política de la clínica sobre quién pide; un presupuesto lo convierte solo quien lo ve (R-231); el pedido llega directo al laboratorio (R-230, retirada por CAP-12) | R-25, R-26, R-30 y R-231 |
| P3 | Marcar urgencia y fecha deseada al pedir | `orders.create` | Sí | Sí | Sí | Sí | El % lo fija el laboratorio; queda registrado quién marcó la urgencia (DEC-CAP-102); con varios trabajos, la fecha deseada de cada uno va en su ventana (R-237) | R-129 y R-237 |
| P4 | Corregir un pedido devuelto | `orders.create`, con autoridad de captura para ese cliente y dentista | Sí (A2; DEC-CAP-39) | Sí | Sí, si es su pedido | Sí | Solo si fue devuelto | R-13 |
| P5 | Solicitar un cambio o la cancelación después de la aceptación | `orders.create`, con autoridad de captura para ese cliente y dentista | Sí | Sí (si el laboratorio lo restringe, solo en las órdenes de sus dentistas o sucursales asignados) | Sí, si es su pedido | Sí | De Aceptada a Terminada; en Terminada solo un cambio: la cancelación se rechaza (V-348); el laboratorio aplica o rechaza (DEC-CAP-37; DEC-CAP-67); nunca en una orden cerrada | R-174 y R-192 |
| P6 | Retirar su pedido o pedir la cancelación | `orders.create`, con autoridad de captura para ese cliente y dentista | Sí | Sí | Sí, si es su pedido | Sí | Antes de la aceptación retira su pedido con motivo; después solo solicita la cancelación y el laboratorio decide (DEC-CAP-37); nunca en una orden terminada (V-348) o entregada | R-192 |
| P7 | Archivar en su propia vista | `orders.read` | Sí | Sí | Sí | Sí, como la clínica, sin afectar la vista del laboratorio (DEC-CAP-69) | Solo antes de que el laboratorio acepte | R-201 |
| P8 | Aprobar una prueba o pedir ajuste | Adición: `proofs.approve`, `proofs.request_adjustments` | No | No | Sí, en sus órdenes | Sí | Prueba enviada; el ajuste exige motivo. Si el dentista tiene cuenta activa en el portal, solo él responde: ni el laboratorio, ni el personal, ni el administrador de la clínica responden por él (Decisión de David, 2026-10-05, DEC-CAP-47; V-335) | R-140 |
| P9 | Adjuntar archivos | `orders.create` | Sí | Sí | Sí | Sí | Antes de la aceptación, directo; después, solo dentro de una solicitud de cambio (R-174, §9.6); nunca en una orden cerrada; hasta 70 MiB por archivo de escaneo, o el límite menor del laboratorio (DEC-CAP-61) | R-174 y R-185 |
| P10 | Ver los precios: al capturar, el de cada renglón; después, los de la cotización vigente | `orders.economy.read` | Sí | Nunca, salvo con la casilla «Mis dentistas ven los precios» encendida (respuesta 27c; R-231) | Nunca, salvo con esa casilla encendida, igual que el personal (R-231) | Sí | Al capturar, el precio del laboratorio de cada renglón, y guardar o enviar es aceptarlo (R-22, R-233); después, la cotización vigente de la orden; la excepción del presupuesto no concede `orders.economy.read` | R-20, R-22, R-231 y R-233 |
| P11 | Ver la cuenta | `orders.economy.read` | Sí, de la clínica, si la política «Qué ve la clínica» incluye «Estado de cuenta» (R-229) | Nunca | Nunca | Sí, la suya | Vista de solo lectura con datos de cobranza | R-20 y R-229 |
| P12 | Aceptar su propio pedido, fijar el % de urgencia, poner descuentos o precios | — | Nunca | Nunca | Nunca | Nunca | Solo el laboratorio (decisión de David, 2026-10-05: DEC-CAP-100 y DEC-CAP-101) | R-120 y R-170 |
| P13 | Exportar a exocad | — | No | No | No | No | Solo personal del laboratorio con lectura del detalle clínico y además el permiso de exportación `ordenes.exportar` (A10); nunca un usuario del portal (decisión de David, 2026-10-05, DEC-CAP-101 y DEC-CAP-45) | R-150 |
| P14 | **Retirada por decisión de David (2026-11-09, CAP-12).** Era: aprobar o rechazar los pedidos de su clínica | — | — | — | — | — | Los pedidos de la clínica llegan directo al laboratorio; la parte de importes ya se había retirado (2026-10-05) | R-230 |
| P15 | Leer y escribir en el chat de la orden | Alcance de §3.3.2 | Sí, en las órdenes que alcanza | Sí, en las órdenes que alcanza | Sí, en sus órdenes | Sí | Desde que la orden deja de ser privada (un borrador no tiene chat); en una orden cerrada solo se lee; escribir no da acceso a dinero ni a otras órdenes (Decisión de David, 2026-10-05, DEC-CAP-44) | R-238 a R-240 |

### 3.6 Adiciones al modelo de permisos

| # | Adición | Para qué | Dónde | Estado |
|---|---|---|---|---|
| A1 | Clase de contexto `clinic_staff` | Personal de la clínica: pide por un dentista vinculado y nunca recibe campos económicos, aunque tenga la concesión por error. El laboratorio puede restringirlo a ciertos dentistas o sucursales; sin asignación, toda la clínica (DEC-CAP-39) | Restricción de `order_contexts.kind`; `src/order-access.js` (clases, `relates`, `authorizeCaptureReferences` y la regla económica, igual que `clinic_dentist`); alcance de | Decidido el personal (PV-27, DP21) y su restricción opcional (DEC-CAP-39); la forma del modelo es propuesta |
| A2 | Captura por el administrador de la clínica | Que pida por un dentista vinculado, igual que el personal | `authorizeCaptureReferences` | Decisión de David (2026-10-04, DEC-CAP-39) |
| A3 | Concesiones `proofs.approve`, `proofs.request_adjustments` y `orders.files.read` | | Restricción de `order_context_grants.permission` | Hueco observado |
| A4 | Aplicar `who_creates_orders` | Que la política de cada clínica decida quién pide. Sin confirmación explícita, esa clínica no pide por el portal | `customer_portal_settings` | Decisión de David (2026-10-05, DEC-CAP-40): tiene efecto, solo en clínicas, y se elige al darla de alta (R-229) |
| A5 | Permiso `ordenes.administrar` | Descancelar, reabrir y corregir un estado (DP19) | `permissions`; el rol de Administración y los roles que el administrador del laboratorio designe para administrar órdenes | Decisión de David (DP19; 2026-10-05, DEC-CAP-101); el nombre es propuesta |
| A6 | Permiso `ordenes.clinico` | Lectura clínica en el laboratorio, con bitácora de lectura (exportar a exocad pide además su propio permiso: L16) | `permissions` y registro de impresiones y descargas | Ya no hace falta para leer: David decidió el 2026-10-04 que todo usuario del laboratorio con acceso a la orden ve lo mismo que el dentista (R-24). Exportar a exocad pide además el permiso de exportación, `ordenes.exportar` (A10) (Decisión de David, 2026-10-05, DEC-CAP-45 y DEC-CAP-101). CLI-04 la decidió David el 2026-10-05: se registran las impresiones y las descargas del detalle clínico, de la hoja de producción y de los archivos, no cada vez que alguien abre la pantalla (R-189) |
| A7 | Permiso `catalogo.gestionar` | Administrar conceptos, celdas del removible, días hábiles, pruebas, elementos enviados y motivos | `permissions` | Propuesta |
| A8 | Contexto de recepción para todos los clientes activos | Que recepción capture para cualquier cliente sin un contexto por cliente | `order_contexts` | Decisión de David (2026-10-05, DEC-CAP-66): uno para todos los clientes activos, con el cliente elegido de forma explícita y validado en cada alta; la forma del contexto es |
| A9 | Comando controlado de usuarios del portal | Alta, suspensión, baja y concesiones de usuarios del portal. | Función de la base como las de 020 y 021 | Decisión de David (2026-10-04, DEC-CAP-39): el laboratorio da de alta; la forma de la función (`guardarUsuarioPortal`, nombre propuesto) es |
| A10 | Permiso `ordenes.exportar` | Exportar a exocad. Solo personal del laboratorio, que además lee el detalle clínico; nunca un usuario del portal; cada exportación queda registrada (L16, R-150, V-302) | `permissions`; los roles a los que el laboratorio lo dé | Decisión de David (2026-10-05, DEC-CAP-45 y DEC-CAP-101): exportar exige su propio permiso, que DEC-CAP-101 no quita; el nombre es propuesta |
| A11 | Permiso `ordenes.exportar_pacientes` | Incluir el nombre del paciente en CSV e impresión/PDF del listado (L22; AUD-24) | `permissions`; los roles a los que el laboratorio lo dé | Decisiones de David (2026-10-05, CLI-05 y TRV-05; 2026-10-06, AUD-24): exige un permiso explícito; el nombre es propuesta |

La sucursal de la clínica y la del vínculo de cada dentista son datos: los describe §5.4. No hay cédula del dentista (DEC-CAP-72).

### 3.7 Reglas

Las reglas de actores, permisos y visibilidad están en §6.1 (R-11 a R-28, R-229 y R-230). Las tablas
de §3.3 a §3.5 son la única fuente de qué hace y ve cada actor (R-15): §9.7 (por estado) y §10.4 (por pantalla) las
resumen y, si difirieran, manda §3. Los pendientes de esta sección son fichas de §15.

## 4. Flujos

Cada flujo dice sus pasos, las reglas de §6 que lo gobiernan y qué queda registrado. Los actores son funciones definidas
por permiso (§3): **captura** es quien tiene un contexto de recepción para el cliente; **revisor**, quien tiene
`ordenes.revisar`; **gestión**, `ordenes.gestionar`; **economía**, `ordenes.economia` o `finanzas.leer`; **administrador
de órdenes**, la adición `ordenes.administrar`. En el portal: dentista independiente, administrador de la clínica,
dentista de clínica y personal de la clínica (R-25).

**Qué queda registrado.** Cada flujo cierra con una tabla «Qué queda». Claves:

| Clave | Registro | Dónde vive |
|---|---|---|
| **O** | Operación idempotente, también si se rechaza | `operations` |
| **V** | Versión nueva (cabecera, trabajo o cotización) | `order_header_versions`, `work_versions`; `order_quotes` (adición, §5.8) |
| **E** | Evento de la orden, inmutable | `order_events` |
| **A** | Auditoría del comando, inmutable | `audit_entries` |
| **N** | Aviso a una persona o a un permiso | `notifications` |

Los nombres de evento cumplen el formato de `order_events.type` (`^[a-z][a-z0-9_]{1,40}$`). El
catálogo completo de eventos está en §9.8.

### 4.0 Mapa general y reglas comunes

```text
 CLÍNICA (portal)                       LABORATORIO
 ----------------                       -----------
 [Borrador] --enviar--+      +--registrar-- [Borrador] --publicar--> [Presupuesto]
                      |      |                                            |
                      v      v                                            | convertir (la clínica, o el
              [Por aceptar]               <-------------------------------+ laboratorio en su nombre)
                 |         |        ^
         aceptar |         | devolver| corregir y reenviar
                 |         v        |
                 |   [Devuelta para corrección]
                 v
            [Aceptada] --pasar a producción (congela el precio y crea el cargo)--> [En producción]
                                                                         | Producción (interfaz)
                                                                         v
                                                [Entregada] <--Entrega-- [Terminada]

 Atajos de un solo comando: «Registrar y aceptar» (laboratorio) y «Aceptar y pasar a producción» (revisor; en «Por
 trabajos» elige qué trabajos pasan; decisión 5 de cierre, David 2026-10-21).
 Cancelar, con motivo: de Presupuesto a En producción --> [Cancelada]. La clínica retira su pedido solo antes de la
 aceptación (Por aceptar o Devuelta); desde Aceptada lo solicita y cancela el laboratorio, también en producción
 (DEC-CAP-37).
 Terminada y Entregada no se cancelan por ningún camino: ni con una solicitud ni por trabajos (V-348).
 Descartar un borrador lo manda a la papelera de su autor, que lo puede restaurar.
 Descancelar, reabrir la revisión o anular una devolución: solo el administrador de órdenes (ordenes.administrar),
 con motivo, antes de Terminada; reabrir la revisión, solo antes de pasar a producción (DEC-CAP-71).
```

- Regla R-159 · Cada paso es un comando del servidor, idempotente.
- Regla R-214 · Lo que pasa queda en la misma transacción.
- Regla R-14 · Las acciones permitidas las dice el servidor.
- Regla R-225 · «Cancelar» y «Volver» nunca envían; salir con cambios avisa.
- Regla R-250 · Sitio de implante planeado en Servicios.
- Regla R-248 · Tope de cantidad por línea, fijado por el laboratorio.

---

### 4.1 Alta en el laboratorio

**Pasos**

1. Quien captura elige el cliente (clínica o dentista independiente) entre los clientes activos: su contexto de
   recepción alcanza a todos (DEC-CAP-66).
2. Elige el dentista solicitante entre los vinculados y activos de ese cliente. Sin dentista no hay orden (DP20). Si
   el dentista no existe, se da de alta rápida (R-32) y se vuelve a la orden. Si la clínica tiene sucursales, la orden
   toma la del vínculo del dentista; no se elige (DEC-CAP-55, R-33).
3. Registra el canal de origen (hoja física, teléfono, correo); si la hoja trae un folio anterior, no se captura
   (DEC-CAP-81). La fecha de recepción la pone el servidor al registrar la orden (Decisión de David, 2026-10-19;
   si el trabajo llegó en otro momento se corrige con motivo). Captura el paciente y los trabajos: tipo, conceptos y odontograma. Marca
   la urgencia de cada trabajo si el dentista la pidió. Agrega elementos enviados, pruebas, fecha deseada,
   instrucciones, archivos y enlaces de escaneo.
4. Si tiene permiso de economía, ve la cotización viva con el origen de cada precio.
5. Elige cómo guardar (R-160).

- Regla R-27 · Quién captura en el laboratorio.
- Regla R-160 · Cuatro maneras de guardar un alta del laboratorio.
- Regla R-161 · El alta es un solo comando atómico.
- Regla R-162 · El laboratorio avisa a la clínica de lo que registra a su nombre.
- Regla R-237 · Fecha deseada por trabajo en una orden con varios trabajos.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Guardar borrador | O, V, A `borrador_captura_guardado` (sin evento en la historia; decisión de David, 2026-10-21) | solo el laboratorio |
| Publicar presupuesto | O, V (cotización), E `presupuesto_publicado`, A, N a la clínica | ambos |
| Registrar orden | O, V, E `orden_registrada` (quién capturó, canal), A, N a la clínica y a quien revisa | ambos |
| Registrar y aceptar | lo anterior y E `pedido_aceptado` (R-170) | ambos |
| Interfaz con Inventarios | demanda de material al aceptar (Decisión de David, 2026-10-05, DEC-CAP-38): «Registrar y aceptar» la emite; «Registrar orden» espera la aceptación. Va con el evento de negocio `orden_enviada` y la demanda congelada | — |

---

### 4.2 Pedido desde el portal

**Pasos**

1. El usuario entra al portal y elige su contexto: el cliente y, si es personal o administrador de la clínica, el
   dentista por quien pide. Solo ve los dentistas vinculados a su clínica.
2. Captura el pedido: trabajos, paciente, odontograma, conceptos, urgencia por trabajo, elementos enviados, pruebas,
   fecha deseada, instrucciones, archivos y enlaces de escaneo. El dentista independiente y el administrador de la
   clínica ven el precio del laboratorio de cada renglón mientras capturan; el personal y los dentistas de la clínica
   no ven precios (R-22).
3. Puede guardar un borrador y retomarlo después. Para quien ve precios, guardar o enviar es aceptar el costo que vio:
   la cotización se guarda con quién la aceptó y cuándo, y la que queda al enviar es la cotización inicial (R-233).
4. Envía. El servidor valida, busca duplicados (§4.13), congela quién pidió y pone el pedido en la bandeja «Por aceptar».
   El pedido de una clínica llega directo: la clínica no lo aprueba antes (R-230, retirada por decisión de David (2026-11-09, CAP-12)).

- Regla R-26 · Quién pide desde el portal.
- Regla R-229 · Las políticas del portal de cada clínica tienen efecto y se eligen al darla de alta.
- Regla R-230 · **Retirada (CAP-12, 2026-11-09):** la clínica ya no aprueba sus pedidos.
- Regla R-22 · Precios al capturar en el portal: solo para quien ve dinero.
- Regla R-233 · En el portal, guardar o enviar es aceptar el costo que se vio.
- Regla R-163 · Borrador: privado de su autor, sin folio ni demanda de material.
- Regla R-30 · Quién pidió y para quién queda en la orden.
- Regla R-164 · Bandeja «Por aceptar».
- Regla R-237 · Fecha deseada por trabajo en una orden con varios trabajos.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Guardar borrador | O, V, A `borrador_captura_guardado` (sin evento en la historia; decisión de David, 2026-10-21) | solo la clínica |
| Enviar | O, V (versión enviada), E `pedido_enviado` (usuario, dentista, canal), A, N a quien revisa | ambos |
| Aceptar el costo (quien ve precios, al guardar o enviar; R-233) | cotización `aceptada_portal` con quién y cuándo; E `costo_aceptado` | quien ve importes en la clínica; el laboratorio cuando la orden deja de ser privada |
| Esperar, aprobar o rechazar en la clínica (R-230) | **Retirado por decisión de David (2026-11-09, CAP-12)**: el pedido no espera a la clínica | — |
| Envío bloqueado por duplicado | O rechazada (409 `DUPLICADO` con candidatas, §4.13); E `duplicado_bloqueado` y A en la orden que ya existía | laboratorio |
| Interfaz con Inventarios | ninguna al enviar: la demanda de material nace cuando el laboratorio acepta el pedido (Decisión de David, 2026-10-05, DEC-CAP-38), con el evento de negocio `orden_enviada` y la demanda congelada (R-178) | — |

---

### 4.3 Presupuesto

**Pasos**

1. El laboratorio captura y publica el presupuesto (R-160).
2. La clínica lo ve en su portal, con sus importes: siempre su administrador y, si él encendió la casilla «Mis dentistas ven los precios»,
   también su personal y sus dentistas (R-231). El dentista independiente ve los suyos.
3. La clínica lo convierte en pedido, tal cual o con cambios: lo convierte quien lo ve y además puede crear pedidos (R-26). Si la clínica lo confirmó por otro medio, el laboratorio
   lo convierte en su nombre.
4. El pedido sigue el camino normal: revisión y aceptación del laboratorio (§4.4).
5. El presupuesto vence según la vigencia que fija el laboratorio (DEC-CAP-75); vencido, ya no se convierte. Si nadie lo
   convierte, el laboratorio lo retira (cancelación con motivo, §4.8) o la clínica lo archiva en su vista (§4.10): la
   clínica no lo rechaza de otra forma.

- Regla R-165 · El presupuesto es la misma orden, publicada a la clínica.
- Regla R-166 · Convertir el presupuesto en pedido.
- Regla R-167 · Si la clínica cambia el presupuesto, la cotización que vio deja de valer.
- Regla R-231 · Quién ve los presupuestos en la clínica.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Publicar | O, V (cotización), E `presupuesto_publicado`, A, N a la clínica | ambos |
| Convertir | O, V si hubo cambios, E `presupuesto_convertido` (quién, canal, versión de origen), A, N a quien revisa | ambos |
| Retirar | cancelación (§4.8) | ambos |
| Archivar en la vista de la clínica | §4.10 | solo quien archiva |

---

### 4.4 Revisión y aceptación del pedido

**Pasos**

1. El revisor abre el pedido desde la bandeja «Por aceptar».
2. Revisa la versión vigente. Puede editarla (§4.5), completar lo que falta para cotizar (el porcentaje de urgencia de
   cada trabajo urgente, activar una celda del removible) y guardar la cotización.
3. Decide: devolver para corrección, aceptar, aceptar y pasar a producción, o cancelar con motivo (§4.8).

```text
 Por aceptar --guardar cotización--> Por aceptar (la clínica ya ve el precio, según su rol)
      |
      +--devolver (observaciones)--> Devuelta --corregir y reenviar (quien capturó)--> Por aceptar
      +--aceptar (confirmación)----> Aceptada
      +--aceptar y pasar a producción--> En producción
      +--cancelar o rechazar (motivo)--> Cancelada
```

- Regla R-168 · Qué ve el revisor antes de decidir.
- Regla R-113 · La cotización que vale es una versión guardada.
- Regla R-169 · Devolver para corrección.
- Regla R-170 · Aceptar es explícito, solo del laboratorio, y deja quién, cuándo y qué versión.
- Regla R-171 · Qué exige aceptar.
- Regla R-236 · Motivos del descuento por línea y de la fecha compromiso: lista del sistema más texto.
- Regla R-118 · Aceptar y congelar son dos registros distintos.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Guardar cotización | O, V (cotización), bitácora de cotizaciones (sin evento, decisión 45 de cierre), N a los roles de la clínica que ven importes | laboratorio; la clínica, según su rol |
| Devolver | O, revisión «requiere corrección» con observaciones, E `pedido_devuelto`, A, N a quien capturó | ambos; las observaciones, quien corrige |
| Corregir y reenviar | O, V, E `orden_corregida`, A, N a quien revisa | ambos |
| Aceptar | O, revisión «conforme» con la versión aceptada y las fechas, E `pedido_aceptado`, A, N a la clínica | ambos |
| Aceptar rechazado | O rechazada, con la lista de lo que falta | quien lo intentó |
| Interfaz con Inventarios | demanda de material al aceptar, también con «Aceptar y pasar a producción», con el evento de negocio `orden_enviada` y la demanda congelada (R-178; Decisión de David, 2026-10-05, DEC-CAP-38) | — |

---

### 4.5 Edición con versiones, antes y después de aceptar

**Quién edita qué, según el estado**

| Estado | Clínica | Laboratorio |
|---|---|---|
| Borrador | su autor, libremente | su autor, libremente |
| Presupuesto | solo al convertirlo (R-167) | edita: versión nueva y cotización nueva |
| Por aceptar, Devuelta | edita el pedido que ella envió: versión nueva; quien ve precios ve los recalculados y los vuelve a aceptar al guardar (R-173, R-233); si edita el personal o un dentista de la clínica, el precio se oculta hasta que el laboratorio guarde. Lo que registró el laboratorio, lo pide como cambio | edita: versión nueva y cotización nueva con los precios vigentes, viendo la cotización inicial (R-115) |
| Aceptada | solicita cambios (R-174) | edita con motivo; la versión nueva queda como la aceptada y se cotiza con los precios vigentes, viendo la cotización inicial (R-115) |
| En producción, Terminada | solicita cambios | cambios controlados de fechas e instrucciones comunes (R-175); en Terminada, solo la fecha compromiso con motivo, sin cambiar instrucciones (decisión de David, 2026-10-21); aplica o rechaza con motivo las solicitudes de cambio con una versión nueva, y producción la aplica desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05) |
| Entregada, Cancelada | nada | nada |

- Regla R-172 · Editar crea una versión; nunca sobrescribe.
- Regla R-173 · Antes de aceptar, los dos lados editan y el otro se entera.
- Regla R-174 · Después de aceptar, la clínica solicita cambios.
- Regla R-175 · En producción, solo cambios controlados.
- Regla R-13 · Comandos por intención; lo que el actor o el tipo no usa se rechaza.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Editar (clínica o laboratorio) | O, V, E `orden_editada` (versión, autor, campos cambiados), A, N al otro lado | ambos; sin importes para quien no los ve |
| Solicitar cambio | O, solicitud, E `cambio_solicitado`, N a quien revisa | ambos |
| Retirar la solicitud | O, E `cambio_retirado`, N a quien revisa | ambos |
| Aplicar o rechazar la solicitud | O, V si se aplica, E `cambio_aplicado` o `cambio_rechazado` con motivo, A, N a la clínica | ambos |
| Cambio controlado en producción | O, cambio con valores anteriores y nuevos, motivo y cobertura por trabajo, E `cabecera_actualizada` o `datos_actualizados`, A | ambos |

---

### 4.6 Recotización

- Regla R-115 · Antes de producción el laboratorio edita y guarda con precios vigentes, viendo la cotización inicial.
- Regla R-116 · Si la cotización cambia, la clínica lo ve.
- Regla R-233 · En el portal, guardar o enviar es aceptar el costo que se vio.
- Regla R-235 · El descuento de una línea se pierde si cambia su concepto, su material o su celda.
- Regla R-117 · Al pasar a producción el precio se congela para siempre: desde entonces nada se recotiza
  (409 `PRECIO_CONGELADO`).

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Recotizar o guardar una edición (antes de producción) | O, V (cotización nueva con el catálogo, los precios, los descuentos y el recargo vigentes, junto a la cotización inicial, línea por línea; motivo si cambia el total), E `orden_recotizada`, A, N a los roles de la clínica que ven importes | laboratorio; la clínica ve el total nuevo, según su rol |

---

### 4.7 Paso a producción y congelamiento

**Pasos**

1. El revisor elige «Pasar a producción» en una orden aceptada, o «Aceptar y pasar a producción» al revisar. Solo el
   laboratorio aprueba cargos: el paso no espera ninguna aprobación de la clínica (Decisión de David, 2026-10-05).
   «Aceptar y pasar a producción» manda siempre la orden completa, sin casilla por trabajo (CAP-03, David 2026-11-10;
   sustituye la casilla por trabajo del 2026-10-21).
2. En el primer paso a producción, el servidor congela la última cotización guardada de **toda la orden**: nombre,
   unidad, cantidad, precio, origen, redondeo, descuentos, ajustes y recargo de cada línea. En el mismo comando nace el cargo único de la orden con el importe congelado (R-119).
3. Producción crea una unidad por trabajo, todas a la vez: la incorporación es siempre de la orden completa (CAP-03,
   David, 2026-10-30/2026-11-10); no se eligen trabajos. Cada unidad lleva la urgencia de su trabajo: un trabajo urgente pasa antes que
   cualquier trabajo normal (R-234).
   Quien revisa puede elegir, por trabajo, una ruta alterna que el laboratorio declaró para el producto, tanto en «Aceptar y
   pasar a producción» como en «Pasar a producción»; el cambio exige motivo y queda registrado como ajuste de ruta. Sin
   elección, la ruta es la automática (PRO-57) o la propuesta del catálogo (Decisión de David 2026-11-12, hallazgo 10).
4. La orden pasa a «En producción». Desde el primer paso el precio de toda la orden queda fijo: todos sus trabajos entran a la vez, así que
   ninguno queda sin congelar (409 `PRECIO_CONGELADO` al intentar recotizar).

- Regla R-117 · Al pasar a producción el precio se congela para siempre.
- Regla R-176 · Qué exige pasar a producción.
- Regla R-119 · El cargo nace al pasar a producción, con el importe congelado.
- Regla R-234 · El trabajo urgente pasa primero y su urgencia puede adelantar la fecha compromiso.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Pasar a producción | O; en el primer paso, líneas y total congelados de toda la orden (`order_admin.frozen_at`); E `orden_en_produccion` y, en el primer paso, `precio_congelado` (total y origen), A, N a Producción y a la clínica | ambos; importes según el rol |
| Interfaz con Producción | una unidad por trabajo (`production_units`) | — |
| Interfaz con cobranza | un solo cargo por orden, con el importe congelado, en el mismo comando del primer paso (DEC-CAP-36); un importe en cero por decisión explícita no crea cargo (R-119) | — |

---

### 4.8 Cancelación

- Regla R-191 · Cancelar es un hecho con motivo, nunca un borrado.
- Regla R-192 · Quién cancela y hasta cuándo.
- Regla R-193 · Qué pasa al cancelar.
- Regla R-195 · Cancelar un trabajo que ya está en producción.
- Regla R-196 · Una duplicada señala su original.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Cancelar | O, cancelación (motivo, texto, lado, orden relacionada), E `orden_cancelada`, A, N a la otra parte; eventos de negocio para Inventarios y cobranza | ambos |
| Pruebas abiertas | E `prueba_cerrada_por_cancelacion`, una por prueba | ambos |
| Solicitud de cancelación de la clínica | como una solicitud de cambio (§4.5); después de la aceptación el laboratorio decide (R-192); nunca en una orden terminada: la que quedó abierta solo se rechaza (V-348) | ambos |
| Retirar un trabajo antes de producción o cancelar un trabajo suelto (laboratorio) | O, `order_state_changes` con `retiro_trabajo` o `cancelacion_trabajo` (trabajo, motivo, texto, lado), E `trabajo_retirado` o `trabajo_cancelado`, A, N a la clínica; antes de producción, la aceptación se actualiza; con UP, lo de «Cancelar en producción» para ese trabajo. Solo si la orden conserva otro trabajo vigente; si no, se cancela la orden (R-192, R-195; DEC-CAP-37); nunca en una orden terminada (V-348) | ambos |
| Deshacer el retiro de un trabajo (laboratorio) | O, `order_state_changes` con `restauracion_trabajo` (trabajo, motivo, texto, quién), E `trabajo_restaurado`, A, N a la clínica; solo antes de producción; la aceptación se actualiza como al retirarlo; el retiro no se borra (R-192; DEC-CAP-74) | ambos |
| Cancelar en producción (laboratorio) | lo de «Cancelar»; cada UP se cierra con un evento propio, no como entregada, en la bitácora de la orden y en la de la UP; se liberan las reservas pendientes; el material entregado sigue INV-10 (R-195) | ambos |
| Descartar o restaurar un borrador | O, E `borrador_descartado` o `borrador_restaurado` | solo el lado del autor |

---

### 4.9 Descancelar, reabrir y corregir un estado

- Regla R-197 · Descancelar, reabrir y corregir un estado: solo con `ordenes.administrar`, con motivo y antes de «Terminada».
- Regla R-198 · Corregir es agregar un registro, nunca borrar el anterior.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Descancelar, reabrir o anular una devolución | O, registro que compensa (motivo y texto), E `orden_descancelada`, `orden_reabierta` o `estado_corregido`, A, N a la otra parte | ambos |

---

### 4.10 Archivar

- Regla R-200 · Archivar es una preferencia de la vista de cada actor.
- Regla R-201 · Quién archiva y cuándo.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Archivar o restaurar | O, marca del actor (`order_archive_events`, R-200), A. No es un evento de `order_events`: no cambia la orden. C16 se cumple con `audit_entries` y con la pestaña «Historia» del laboratorio, que muestra los archivados de la orden | la marca, solo quien archiva; la historia de archivados, el laboratorio con `ordenes.leer`; la clínica, no |

---

### 4.11 Repetición

**Pasos**

1. El laboratorio abre la orden original y elige «Crear repetición» sobre los trabajos entregados que hay que rehacer y,
   de cada uno, las líneas. Una orden cancelada no se repite (DEC-CAP-48 a, b y c).
2. Elige el motivo del catálogo, escribe el texto si hace falta y, si existe, liga la no conformidad o el retrabajo de
   Calidad que la originó.
3. El sistema crea una orden nueva, con folio propio de la serie normal y la referencia a la original visible, con la
   captura de esos trabajos, sus elementos enviados y sus pruebas; los archivos y enlaces de la original quedan por
   referencia, sin copiarlos. La fecha deseada es nueva y la propuesta se cuenta desde la llegada del trabajo físico
   (DP16). El laboratorio la ajusta (el dentista puede cambiar dentro del mismo cliente) y ve qué difiere de la
   original (DEC-CAP-48 d, e, h e i).
4. La cotización de la repetición aplica el trato de cobro del motivo. Después se acepta y pasa a producción como
   cualquier otra orden.

```text
 Orden original (Entregada) --crear repetición (laboratorio, motivo)--> Orden nueva (vínculo a la original)
          ^                                                                  |
          +---------- la historia de la original muestra el vínculo ---------+
```

- Regla R-202 · La repetición es una orden nueva ligada a la original; la inicia el laboratorio.
- Regla R-203 · Motivo de catálogo y cobro según el motivo.
- Regla R-204 · Se crea desde la original y marca lo que cambia.
- Regla R-205 · Retrabajo, repetición y duplicado son cosas distintas.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Crear repetición | O, orden nueva con su vínculo (orden y trabajos originales, motivo, no conformidad), V, E `repeticion_creada` en la orden nueva, A, N a la clínica | ambos |
| Orden original | ninguna escritura: su historia muestra el vínculo | ambos |

---

### 4.12 Caso agrupado

Un caso puede ser una orden con varios trabajos o un grupo de órdenes del mismo paciente (DP14).

- Regla R-207 · Una orden con varios trabajos.
- Regla R-208 · Agrupar órdenes del mismo paciente.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Alta de una orden con varios trabajos | como el alta (§4.1, §4.2); un aviso por pedido que lista sus trabajos | ambos |
| Agregar o quitar una orden de un caso | O, pertenencia al caso (solo se agregan registros), E `orden_agrupada` o `orden_desagrupada` en la orden que entra o sale, A | ambos |

---

### 4.13 Aviso y bloqueo de duplicado

```text
 registrar · enviar · convertir presupuesto · crear repetición · aceptar · editar un dato de la llave
                                   |
                                   v
     ¿Otra orden vigente con la misma llave, dentro de la ventana del laboratorio?
         no --> sigue
         sí --> 409 DUPLICADO: no se guarda
                muestra las candidatas que el actor puede ver
                salidas: corregir los datos · convertir el presupuesto que ya existe ·
                         pedir al laboratorio una repetición · salir sin guardar
```

- Regla R-209 · Qué es un duplicado y cuándo se revisa.
- Regla R-210 · El duplicado se bloquea y el mensaje no revela de más.
- Regla R-211 · Qué órdenes cuentan, y sin ventana no se envía.
- Regla R-212 · Un reintento no es un duplicado.
- Regla R-212b · «Duplicar orden» precarga una captura nueva; no copia archivos, cotización ni vínculo.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Intento bloqueado | O rechazada (409 `DUPLICADO` con candidatas); E `duplicado_bloqueado` y A en la orden que ya existía | laboratorio |

---

### 4.14 Adjuntos y enlace de escaneo

**Pasos**

1. Si ya hay un borrador guardado, quien captura sube los archivos a esa orden antes de enviarla. Para el alta
   directa, prepara archivos y enlaces en un lote temporal autorizado para la persona, el contexto, el cliente y el
   dentista solicitante. Cada archivo se valida al subirlo; preparar el lote no crea cabecera ni trabajos.
2. Al enviar o registrar, el comando confirma la lista exacta de archivos y enlaces del borrador o del lote temporal.
   Si falta un elemento declarado, rechaza el alta directa sin guardar cabecera ni trabajos.
3. Después, cada lado agrega o retira según el estado (§9.6). Retirar pide motivo y se puede restaurar.
4. Si la orden ya tiene un enlace de escaneo vigente, el nuevo lo reemplaza, salvo que quien lo carga marque «Agregar
   como enlace adicional» (R-246).

- Regla R-144 · Archivos en el alta y en el portal: se suben antes de enviar y nada se pierde.
- Regla R-145 · 70 MiB (73,400,320 bytes) por archivo de escaneo.
- Regla R-147 · Autor, lado y visibilidad de los archivos (también la reclasificación por el laboratorio, con motivo).
- Regla R-149 · Enlaces de escaneo.
- Regla R-246 · Un segundo enlace de escaneo reemplaza al vigente, salvo que se agregue como adicional.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Subir, retirar o restaurar un archivo | O, registro del archivo, E `archivo_subido` o `archivo_retirado` o `archivo_restaurado` (nuevo) | según la visibilidad del archivo |
| Reclasificar la visibilidad de un archivo (laboratorio) | O, fila en `attachment_visibility_changes` (clase anterior y nueva, motivo, quién y cuándo), E `archivo_reclasificado`, A | laboratorio; la clínica, si el archivo es visible para ella antes o después del cambio |
| Descargar un archivo | fila en el registro de impresiones y descargas (R-189) | laboratorio, en la historia de la orden |
| Agregar, reemplazar o retirar un enlace | O, E `enlace_agregado` (con el enlace que reemplaza, si lo hay; R-246) o `enlace_retirado` | ambos |

---

### 4.15 Exportación a exocad

**Pasos**

1. Un usuario del laboratorio que puede leer el detalle clínico y además tiene el permiso de exportación
   `ordenes.exportar` (A10) (DEC-CAP-45;
   nunca un usuario del portal, DEC-CAP-101) elige
   «Exportar a exocad» en una orden aceptada, en
   producción o terminada.
2. El servidor genera un `.dentalProject` de la versión vigente: la práctica (clínica o dentista), el paciente (su nombre o el folio de
   la orden, según configure el laboratorio; DEC-CAP-45), un
   elemento por cada diente que se restaura (tipo de restauración, material, color, implante y conector) y el
   antagonista de cada uno.
3. Registra quién exportó, cuándo y qué versión. Si la orden cambia después, el detalle avisa que el último archivo
   exportado ya no corresponde.

- Regla R-150 · Exportación a exocad: función del laboratorio, con rastro.
- Regla R-157 · Condiciones para liberar la exportación.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Exportar | O, E `exportacion_exocad` (versión exportada), A | laboratorio |

---

### 4.16 Impresión

- Regla R-189 · Hoja de producción: sin precios y con lo que el taller necesita.
- Regla R-190 · Documento para la clínica.

**Qué queda.** Imprimir y descargar son lecturas, y se registran (Decisión de David, 2026-10-05, CLI-04; R-189). Abrir la
pantalla no se registra.

| Paso | Registro | Lo ve |
|---|---|---|
| Imprimir o descargar el detalle clínico, la hoja de producción o un archivo | fila en el registro de solo alta de impresiones y descargas: quién, cuándo, qué orden y qué salió (§5.10) | laboratorio, en la historia de la orden |
| Exportar a exocad | ya queda en `order_exports` (§4.15): no se repite aquí | laboratorio |

---

### 4.17 Chat de la orden

**Pasos**

1. Cuando la orden deja de ser privada (presupuesto publicado, pedido enviado u orden registrada), su detalle muestra
   el chat, en el laboratorio y en el portal. Un borrador no tiene chat.
2. Quien alcanza la orden escribe un mensaje de hasta 2,000 caracteres. El servidor pone el autor, su lado y la hora.
3. El otro lado recibe un aviso, sin el texto del mensaje. Al abrir el chat, cada persona marca leído solo lo suyo.
4. Al entregar o cancelar la orden, el chat queda de solo lectura (R-185).

- Regla R-238 · Chat de la orden: un hilo entre la clínica o el dentista independiente y el laboratorio.
- Regla R-239 · Mensajes de solo alta, con autor de la sesión y hasta 2,000 caracteres.
- Regla R-240 · Lectura por persona y avisos sin el texto.

**Qué queda**

| Paso | Registro | Lo ve |
|---|---|---|
| Escribir un mensaje | O, mensaje en `order_messages`, E `mensaje_enviado` (sin el texto), N al otro lado | ambos: el mensaje, en el chat |
| Abrir el chat | marca de leído de esa persona (`order_message_reads`) | solo esa persona |

---

## 5. Modelo de datos

Esta sección dice qué datos guarda la captura y dónde. Para cada tabla dice qué columnas lleva y para qué. No hay SQL
ni código: la migración transcribe lo que aquí se escribe en palabras. Las reglas que obligan están en §6; aquí se
repite su enunciado solo para dar contexto a las tablas, y cada subsección dice su regla.

- **Tipos:** `uuid`, `text`, `boolean`, `smallint`, `integer`, `bigint`, `date`, `timestamptz`, `numeric(14,2)` para
  dinero, `numeric(7,4)` para porcentajes (como `order_admin.discount_pct`), `text[]` y `jsonb`. «Lista cerrada» es un
  CHECK con los valores escritos. «Catálogo técnico» es una lista de `tech_catalog_items` con su `catalog_key`.
- **Llaves:** toda tabla nueva lleva `laboratory_id` en su llave primaria y en sus llaves foráneas (R-07). En las
  tablas de abajo no se repite.
- **«Escribe»:** nombra el comando. Los existentes llevan su nombre de hoy; los nuevos son nombres propuestos.
- **Migraciones:** las tablas nuevas deben pasar `esquema-integridad.test.js`.

### 5.1 Principios del modelo

Los principios del modelo son reglas de §6:

- R-03 · Sobre el modelo de Inovatech, sin duplicar.
- R-07 · Claves compuestas por laboratorio.
- R-110 · Dinero como texto y numeric; redondeo al centavo por línea.
- R-213 · Historia append-only y revisión optimista.
- R-05 · Lo no decidido no se inventa: configuración versionada sin valores por defecto.
- R-08 · Listas cerradas en la base; listas del laboratorio en catálogos técnicos.
- R-181 · Transiciones declaradas una vez y repetidas en la base.
- R-220 · Límites de longitud con contador, iguales en pantalla, servidor y base, sin truncar.
- R-19 · Proyección cerrada por actor: cada dato declara su audiencia.

### 5.2 Tablas existentes que usa la captura

Retirada el 2026-12-04: era historial.

### 5.3 Orden, versiones y ciclo de vida

#### La orden puede nacer como borrador (R-163)
- Una orden **debe** poder guardarse como borrador antes de enviarse. El borrador es una orden completa (cabecera,
  trabajos, líneas, archivos) con `order_admin.review_status = 'borrador'`. La fase (borrador, presupuesto, enviada) vive
  en la orden: borrador privado = `borrador` sin `published_at`; presupuesto = `borrador` con `published_at` (R-165).
- Un borrador privado **no** consume folio: el folio se asigna una sola vez cuando la orden deja de ser privada
  (publicar, enviar o registrar; R-35).
- Mientras es borrador, `orders.submitted_by` y `orders.submitted_at` están vacíos. Al enviar (registrar en el
  laboratorio, enviar desde el portal o convertir un presupuesto) se llenan **una sola vez**, junto con
  `submitted_context_id`, y `review_status` pasa a `en_revision`. Ningún estado vuelve a `borrador`.
- Un borrador **no** emite la demanda de material: el evento de negocio `orden_enviada` (esquema 2) nace al aceptar el
  pedido (R-178; Decisión de David, 2026-10-05, DEC-CAP-38); nace al aceptar. Conserva el nombre que le da el contrato de Inventarios.
  Tampoco escribe el evento «Orden recibida para revisión», que nace con el envío o el registro.
- Un borrador **no** se borra. Su autor lo descarta (papelera propia) y lo puede restaurar; ambos hechos quedan en
  `order_state_changes` (R-191).

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `orders` | `submitted_by` | `uuid`, FK `users` | Vacío solo si `order_admin.review_status` es `borrador`: como cruza tablas, lo comprueba un disparador de restricción diferido, no un CHECK; se llena una vez y no cambia | Comando de envío | Quién envió el pedido (C13) |
| `orders` | `submitted_at` | `timestamptz` | Igual que `submitted_by`; hora del servidor | Comando de envío | Cuándo se envió |
| `orders` | `submitted_context_id` | `uuid`, FK `order_contexts` | Igual que `submitted_by` | Comando de envío | Canal y alcance de quien envió: portal o laboratorio, y por qué cliente |
| `order_admin` | `review_status` | lista cerrada | `borrador`, `en_revision`, `requiere_correccion`, `revisada_conforme`; de `borrador` solo se pasa a `en_revision` | `guardarBorrador` (propuesto) y comando de envío | Estado del pedido |
| `order_admin` | `folio_number`, `folio` | `bigint`, `text` | Vacíos solo en un borrador sin publicar; se llenan una vez, de una secuencia que no retrocede; únicos por laboratorio | Publicación, envío o registro (disparador) | Un borrador no consume folio (R-163; §9.4, adición 1) |
| `order_admin` | `discarded_at`, `discarded_by` | `timestamptz`, `uuid` | Ambos o ninguno; se llenan o vacían solo mientras `review_status = 'borrador'` (descartar y restaurar); después no cambian | Descartar y restaurar borrador | Papelera del autor |

- Cambios en disparadores:
  - `guard_order_revision` (035) admite la única transición de vacío a valor de `submitted_*`.
  - `order_admin_on_insert` (022:187-200) crea la fila administrativa sin folio cuando la orden nace como borrador. El
    evento «Orden recibida para revisión» (`order_events`, tipo `orden_enviada`) pasa al envío o al registro.
  - `order_folio` (022:138-153) deja de correr al insertar y corre en la primera publicación, envío o registro.
    `folio_number` deja de ser `GENERATED ALWAYS AS IDENTITY`: lo toma una secuencia en ese momento.
  - `guard_order_admin` admite `borrador` → `en_revision`, el folio de vacío a valor una sola vez, y ninguna vuelta.
- Interfaz: todo consumidor de órdenes (tablero, Producción, Logística, Equipos, Inteligencia, Dentistas) **debe**
  excluir borradores y órdenes canceladas con un filtro explícito (§5.14).

#### Presupuesto: borrador del laboratorio publicado (R-165)
- Un borrador del laboratorio es privado. Al publicarlo se vuelve presupuesto: la clínica lo ve y lo convierte en pedido.
  Publicar no cambia `review_status` (sigue `borrador`), asigna el folio (R-35) y queda en `order_state_changes`
  (R-191). Un presupuesto cuenta para duplicados (R-209). Vence en la fecha que fija su vigencia (DEC-CAP-75): vencido,
  nadie lo convierte (V-311). La clínica no lo rechaza: lo archiva en su vista.
- La conversión **no** vuelve a cotizar: el pedido conserva la cotización que guardó el laboratorio (R-113), que sigue
  actualizada porque llenar `submitted_*` no cambia nada que cotice (§5.8). Si el laboratorio cambió el presupuesto
  mientras la clínica lo veía, la revisión esperada ya no coincide y la conversión se rechaza con 409 `REVISION_CAMBIO`.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_admin` | `published_at`, `published_by` | `timestamptz`, `uuid` | Ambos o ninguno; se llenan una sola vez y solo mientras `review_status = 'borrador'`; después no cambian, también cuando la conversión pasa la orden a `en_revision` (lo comprueba `guard_order_admin`, no un CHECK) | `publicarPresupuesto` (propuesto) | Distinguir borrador privado de presupuesto visible (C13) |
| `order_admin` | `quote_valid_until` | `date` | Se llena una sola vez al publicar: la fecha de publicación más los días de `ordenes.presupuestos` vigentes, en la zona del laboratorio; después no cambia | `publicarPresupuesto` | Vigencia del presupuesto (DEC-CAP-75) |

- La conversión en pedido es el envío de R-163: llena `submitted_*` con el usuario que convierte (de la clínica, o del
  laboratorio en su nombre, con su contexto).

#### Quién pidió queda en la orden (R-30)
- La orden **debe** registrar: quién capturó (`captured_by`, `capture_context_id`), quién envió (`submitted_by`,
  `submitted_context_id`), el dentista solicitante (`requesting_dentist_id`, obligatorio), el cliente (`customer_id`) y la
  sucursal (`customer_branch_id`), copiada del vínculo del dentista (DEC-CAP-55).
- **Retirada por decisión de David (2026-10-05, DEC-CAP-72):** la orden no guarda cédula del dentista; no existe ningún
  campo de cédula profesional.
- Un dentista trabaja con un solo laboratorio (DP30): ya se cumple, porque cada instalación atiende a un laboratorio. También pide por una sola clínica o por su cuenta independiente (DP30, «No»):
  `customer_dentists` admite a lo sumo un vínculo activo por dentista, con un índice único parcial (R-30). El dentista no
  elige sucursal en cada pedido: queda fijo en la de su vínculo (Decisión de David, 2026-10-05, DEC-CAP-55; §5.4).

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_header_versions` | `requesting_dentist_license`: **retirada por decisión de David (2026-10-05, DEC-CAP-72)** | — | No se agrega: no existe ningún campo de cédula | — | — |

#### La aceptación guarda qué se aceptó (R-170)
- La revisión conforme **debe** guardar la revisión de la orden aceptada, la cotización que se mostró y la respuesta a la
  fecha deseada. La fecha compromiso de cada trabajo queda en `work_admin` (R-127).
- Si la orden tiene fechas deseadas por trabajo (R-237; Decisión de David, 2026-10-05, DEC-CAP-95), el laboratorio
  responde a la fecha deseada de cada trabajo: una fila por trabajo dentro de la revisión, con su respuesta, sin JSON
  libre. Si la orden tiene un solo trabajo, sigue habiendo una sola respuesta, en `order_reviews`.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_reviews` | `reviewed_order_revision` | `bigint` | Obligatoria en filas nuevas; igual a `orders.revision` revisada | `revisarOrden`, `aprobarOrden` | Saber qué versión se aceptó o devolvió |
| `order_reviews` | `quote_revision` | `bigint`, FK `order_quotes` | Obligatoria con `conforme` | `aprobarOrden` | Cotización vigente al aceptar (DP26) |
| `order_reviews` | `requested_due_date_response` | lista cerrada: `aceptada`, `contrapropuesta` | Obligatoria con `conforme` si la orden tiene un solo trabajo y la cabecera trae fecha deseada; vacía si no, y vacía en una orden con varios trabajos, que responde por trabajo | `aprobarOrden` | El laboratorio acepta la fecha deseada o propone otra (C10, DP10) |
| `order_review_works` (tabla nueva, inmutable; nombre propuesto) | `order_review_id`, `work_id`, `requested_due_date_response` | FK a `order_reviews` y a `works` de la misma orden; lista cerrada: `aceptada`, `contrapropuesta` | Una fila por cada trabajo con fecha deseada (la suya o la de la orden) en una revisión `conforme` de una orden con varios trabajos; un trabajo, una fila por revisión; vacía en una revisión `requiere_correccion` | `aprobarOrden` | El laboratorio responde a la fecha deseada de cada trabajo (DEC-CAP-95; R-237) |
| `order_review_works` | `flagged_in_return`, `return_note` | `boolean`, `text` | `flagged_in_return` verdadera solo en una revisión `requiere_correccion`: una fila por cada trabajo que la devolución señala; `return_note`, nota del trabajo señalado, opcional, 1 a 4,000 (V-355); el trabajo es de la orden (V-316) | `revisarOrden` | La devolución señala qué trabajos se corrigen; los demás no cambian (DEC-CAP-49 b; R-169) |

- Aceptar y congelar son dos registros: la aceptación vive aquí; el congelamiento, en el paso a producción (R-117).
  `order_admin.approved_at` y `approved_by` siguen marcando la aceptación y el CHECK de
  se conserva; lo que cambia es que ya no fijan el importe: eso lo hace `order_admin.frozen_at` (§5.8, R-117).
- **Correcciones de estado** (solo con `ordenes.administrar`, que tiene el administrador del laboratorio o quien él
  designe, DEC-CAP-101; antes de «terminada»): se agregan filas
  que compensan; la fila original no se toca y el estado se vuelve a derivar.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_reviews` | `outcome` | lista cerrada | Agrega `aceptacion_anulada` (reabre la revisión: solo sin trabajos en producción) y `devolucion_anulada` | `corregirEstado` (propuesto) | R-198 |
| `order_reviews` | `annuls_review_id` | `uuid`, FK `order_reviews` de la misma orden | Obligatoria con los dos resultados nuevos; apunta a la última revisión vigente, `conforme` o `requiere_correccion` según el caso; una revisión se anula una vez | `corregirEstado` | Qué registro se compensa |
| `order_reviews` | `reason_catalog`, `reason_code` | `text` | Obligatorias con los dos resultados nuevos; `reason_catalog` fijo en `motivos_correccion_estado`; FK al catálogo técnico | `corregirEstado` | Motivo de catálogo (R-197) |
| `order_reviews` | `reason_text` | `text` | 1 a 500; obligatoria con los dos resultados nuevos | `corregirEstado` | Texto del motivo (R-197, DP25) |

- `guard_order_admin` admite `revisada_conforme` → `en_revision` y `requiere_correccion` → `en_revision` solo junto con
  una de esas filas (comprobación diferida) y mientras `incorporation_status = 'pendiente'`.
- La tabla sigue inmutable. Su columna `committed_due_date` (por orden) queda como copia de la
  fecha de la orden al aceptar (R-127).

#### Publicación, envío, descarte, cancelación y descancelación tienen su fila (R-191)
- Publicar un presupuesto, enviar o registrar, descartar y restaurar un borrador, cancelar y descancelar **deben**
  quedar como filas propias. Reabrir la revisión y anular una devolución quedan en `order_reviews` (R-170).
- Cancelar pide un motivo del catálogo `motivos_cancelacion` y texto opcional de hasta 500 caracteres. Si el motivo
  está marcado «exige orden relacionada» (atributo del catálogo; por ejemplo, «duplicada»), pide la orden original, del
  mismo laboratorio y cliente. Sin motivos configurados, cancelar responde 409 `CONFIGURACION_PENDIENTE`.
- Solo un administrador (`ordenes.administrar`) descancela, con motivo del catálogo `motivos_correccion_estado` y texto
  obligatorio, mientras la orden no está terminada: lo comprueba el servidor con el permiso y el estado derivado.
- Descartar y restaurar un borrador no piden motivo: es la papelera de su autor.
- Una orden cancelada **no** cuenta para finanzas: al cancelar, `order_admin.amount` y `amount_source` quedan vacíos; al
  descancelar vuelven al total de la cotización vigente. La cotización queda en la historia.
- Cancelar y descancelar emiten los eventos de negocio `orden_cancelada` y `orden_descancelada` para Inventarios y
  Cobranza (R-02). Cada prueba abierta recibe su evento de cierre (R-139).

| Columna de `order_state_changes` (nueva) | Tipo | Restricción |
|---|---|---|
| `id` | `uuid` | Llave (`laboratory_id`, `id`) |
| `order_id` | `uuid` | FK `orders` |
| `kind` | lista cerrada | `publicacion`, `envio`, `descarte`, `restauracion`, `cancelacion`, `descancelacion`, `retiro_trabajo`, `cancelacion_trabajo` (estos dos, DEC-CAP-37; forma), `restauracion_trabajo` (deshace un `retiro_trabajo`: DEC-CAP-74; forma) |
| `from_state`, `to_state` | `text` | Códigos de estado de la orden (§9.2) |
| `side` | lista cerrada: `clinica`, `laboratorio` | Lado de quien actúa; sale del contexto de la operación |
| `work_id` | `uuid`, FK `works` | Obligatoria en `retiro_trabajo`, `cancelacion_trabajo` y `restauracion_trabajo`, vacía en las demás; trabajo de la misma orden. Al registrar un retiro o una cancelación, la orden debe conservar otro trabajo vigente (R-192); `restauracion_trabajo` solo vale para un trabajo cuyo último registro es `retiro_trabajo`, antes de producción |
| `reason_catalog`, `reason_code` | `text` | Obligatorias en `cancelacion`, `retiro_trabajo` y `cancelacion_trabajo` (`motivos_cancelacion`) y en `descancelacion` y `restauracion_trabajo` (`motivos_correccion_estado`); vacías en las demás; FK al catálogo técnico |
| `reason_label` | `text` | Copia de la etiqueta del motivo |
| `reason_text` | `text` | Hasta 500; opcional en `cancelacion`, obligatoria (1 a 500) en `descancelacion` y `restauracion_trabajo`; vacía en las demás |
| `related_order_id` | `uuid`, FK `orders` | Obligatoria si el motivo exige orden relacionada; distinta de la orden; mismo cliente |
| `change_request_id` | `uuid`, FK `order_change_requests` | Cuando el laboratorio cancela a petición de la clínica (R-174) |
| `actor_id`, `context_id`, `operation_id`, `at` | `uuid`, `uuid`, `uuid`, `timestamptz` | FK `operations` (`laboratory_id`, `actor_id`, `operation_id`) |

- Inmutable. Escriben los comandos de publicación, envío, descarte, cancelación y descancelación (§4), y los de retiro y
  cancelación de un trabajo suelto (`retirarTrabajo` antes de producción, con el retiro lógico de 039 y la aceptación
  actualizada; `cancelarTrabajo` en producción, que cierra su UP con un evento propio: R-192, R-195; DEC-CAP-37; nombres
  propuestos), y el que deshace el retiro de un trabajo (`restaurarTrabajo`, nombre propuesto: fila
  `restauracion_trabajo` con motivo y quién, evento `trabajo_restaurado` y la aceptación actualizada como al retirarlo;
  R-192; DEC-CAP-74). El vínculo con la orden relacionada se ve en las dos órdenes.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_admin` | `cancelled_at`, `cancelled_by` | `timestamptz`, `uuid` | Ambos o ninguno; cambian solo junto con una fila de `order_state_changes` (comprobación diferida) | `cancelarOrden`, `descancelarOrden` (propuestos) | Estado vigente sin recorrer la historia |

- Cambio en `guard_order_admin`: admite vaciar `amount` y `amount_source` solo al cancelar y volver a llenarlos solo al
  descancelar.

#### Archivar es una marca de vista por usuario (R-200)
- Archivar **no** cambia estado, importe, producción ni estadísticas. Es una marca de cada usuario sobre su propia
  vista.
- Archivan el usuario y el administrador de la clínica y el dentista independiente antes de que el laboratorio acepte, y
  cada usuario del laboratorio siempre, cada uno en su propia vista (DEC-CAP-69): lo comprueba el servidor.

| Columna de `order_archive_events` (nueva) | Tipo | Restricción |
|---|---|---|
| `id` | `uuid` | Llave (`laboratory_id`, `id`) |
| `order_id`, `user_id` | `uuid` | FK `orders`, FK `users` |
| `action` | lista cerrada | `archivar`, `restaurar` |
| `context_id`, `operation_id`, `at` | | FK `operations` |

- Inmutable. La marca vigente es el último evento por orden y usuario. Escriben `archivarOrden` y
  `restaurarOrdenArchivada` (propuestos). No escribe en `order_events`: es una vista de una persona; queda en
  `audit_entries` (§4.10).

#### Edición con versiones y bitácora completa (R-172)
- Toda edición **debe** crear una versión nueva de cabecera, de trabajo o de ambas, subir `orders.revision` en 1 y
  guardar su motivo (1 a 500) en el evento.
- Vaciar un campo es un valor explícito (nulo), distinto de «sin cambio».
- **Copia de las filas que cuelgan de una versión.** `order_tooth_states` y `order_sent_items` cuelgan de la versión de
  cabecera (`header_revision`), y `work_lines`, `work_line_teeth` y `work_line_connectors` de la versión del trabajo
  (`work_revision`). Toda versión nueva de cabecera **debe** copiar en la misma transacción el estado de la boca y los
  elementos enviados de la versión anterior, salvo lo que el comando cambie. Vale para todo comando que crea versión de
  cabecera, también los que ya existen: `registrarCambioCabecera` (que hoy solo cambia `received_at` o
  `requested_due_date`) y la corrección (035). Igual, toda versión nueva de un trabajo copia sus líneas, con su
  `line_key`, sus dientes y sus conectores, salvo lo que cambie. Un disparador diferido comprueba al cerrar la
  transacción que la cabecera vigente tiene sus elementos enviados (al menos uno, o un escaneo, R-133) cuando la regla
  lo exige, y que cada versión de trabajo vigente tiene su línea 1. Sin esta copia, la cabecera nueva quedaría sin
  elementos enviados (rompe C4 y DP28) y sus implantes volverían a «Normal», con sistema y conexión perdidos.
- Cada comando escribe en la misma transacción un evento en `order_events` (visible) y una entrada en `audit_entries`.
  El alta también audita.
- Tipos nuevos de `order_events` (formato `^[a-z][a-z0-9_]{1,40}$`, 022:174), con los nombres de §9.8:
  `borrador_descartado`, `borrador_restaurado`, `presupuesto_publicado`, `presupuesto_convertido`,
  `orden_registrada`, `pedido_enviado`, `pedido_devuelto`, `pedido_corregido`, `orden_editada`,
  `orden_recotizada`, `urgencia_fijada`, `compromiso_fijado`, `pedido_aceptado`,
  `orden_en_produccion`, `precio_congelado`, `cambio_solicitado`, `cambio_retirado`, `cambio_aplicado`,
  `cambio_rechazado`, `orden_cancelada`, `orden_descancelada`, `aceptacion_anulada`, `devolucion_anulada`,
  `prueba_planeada`, `prueba_enviada`, `prueba_de_regreso`, `prueba_aprobada`, `prueba_requiere_ajuste`,
  `prueba_cancelada`, `prueba_cerrada_por_cancelacion`, `enlace_agregado`, `enlace_retirado`,
  `archivo_restaurado` (`archivo_subido` y `archivo_retirado` ya existen), `repeticion_creada`, `orden_agrupada`,
  `orden_desagrupada`, `exportacion_exocad`. Los cambios controlados conservan `cabecera_actualizada` y
  `datos_actualizados`. Esta lista se sustituye por el catálogo de §9.8 (R-215), que es la única lista de eventos:
  conserva el tipo que Inovatech ya escribe (`orden_corregida`) y nombra `orden_reabierta` y
  `estado_corregido` las correcciones de estado. Archivar no va a `order_events`; el intento bloqueado por duplicado
  (`duplicado_bloqueado`) va como evento que solo ve el laboratorio y a la auditoría.
- **Audiencia del portal.** Cada evento declara quién de la clínica lo ve; el portal filtra por esa marca y por el rol.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_events` | `portal_audience` | lista cerrada: `ninguna`, `clinica`, `clinica_importes` | Obligatoria en filas nuevas, sin valor por defecto; las filas de hoy pasan a `ninguna`. `clinica_importes`: solo los roles de la clínica que ven importes y, con la casilla «Mis dentistas ven los precios» encendida, su personal y sus dentistas (R-231) | Cada comando que escribe el evento | La clínica ve la historia de su orden, sin eventos internos ni importes que su rol no ve (R-215; §9.4, adición 10) |

#### Solicitud de cambio después de aceptar (R-174)
- Después de aceptado, la clínica **no** edita: pide un cambio. La solicitud guarda lo pedido sin tocar la versión
  vigente. Si el laboratorio la acepta, aplica el cambio con una versión nueva (R-172).

| Columna de `order_change_requests` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id` | `uuid` | Llave; FK `orders` |
| `request_kind` | lista cerrada: `cambio`, `cancelacion` | La clínica pide la cancelación de una orden aceptada o en producción con este mismo registro (R-192) |
| `base_order_revision` | `bigint` | Revisión sobre la que se pide |
| `requested_changes` | `jsonb` | Opcional: versión propuesta, con el mismo esquema estricto que el comando de edición; tamaño acotado; los archivos que la acompañan son archivos de la orden, citados por su id |
| `reason` | `text` | 1 a 500 |
| `status` | lista cerrada | `abierta`, `aplicada`, `rechazada`, `retirada`; `abierta` solo pasa a las otras tres |
| `decision_reason` | `text` | 1 a 500, obligatorio con `rechazada` |
| `applied_order_revision` | `bigint` | Obligatoria con `aplicada` en un `cambio`; en una `cancelacion` aplicada, la fila de `order_state_changes` apunta a la solicitud |
| `requested_by`, `context_id`, `decided_by`, `decided_at`, `revision` | | Revisión +1; disparador de transiciones |

- Escriben `solicitarCambio`, `retirarSolicitudCambio` (la clínica) y `resolverSolicitudCambio` (el laboratorio), nombres
  propuestos. Mientras haya una abierta, no se acepta la orden ni pasa a producción (R-171 y R-176).

#### Folio del laboratorio, sin folio externo (R-35)
- El folio del laboratorio sigue siendo `order_admin.folio`: consecutivo que no se reutiliza, con el prefijo de
  `ordenes.folio`.
- El folio se asigna **una sola vez**, cuando la orden deja de ser privada: al publicar el presupuesto, al enviar el
  pedido o al registrar la orden en el laboratorio. Un borrador privado no lo tiene; si se descarta, no deja hueco
  (R-163). La pantalla muestra un borrador por su paciente y su fecha. Así lo decidió David el 2026-10-05 (DEC-CAP-79).
- Sin `ordenes.folio` vigente, el folio no se asigna: 409 `CONFIGURACION_PENDIENTE` (§5.12). `order_folio` deja de
  usar relleno 4 por defecto y de cambiar un prefijo inválido por vacío.
- No hay folio externo (Decisión de David, 2026-10-05, DEC-CAP-81). `order_header_versions.origin_reference` deja de
  usarse para esto: la captura no lo escribe y ninguna pantalla, hoja o impresión lo muestra; su CHECK de 1 a 40 ya no se
  pide.

---

### 5.4 Clínica, dentista, sucursal y paciente

#### Sucursal de la clínica (R-33)
- La clínica **puede** tener sucursales. La orden apunta a una sucursal de su propio cliente. La sucursal **no** es la
  sede del laboratorio (`sites`).

| Columna de `customer_branches` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `customer_id` | `uuid` | Llave; FK `customers`; que el cliente sea de tipo `clinic` lo comprueba un disparador de restricción (una FK no mira el tipo) |
| `name` | `text` | 1 a 120 |
| `address` | `text` | Hasta 500 |
| `phone`, `email` | `text` | Hasta 40; correo con el formato de `customer_profiles` |
| `active`, `revision`, `created_at` | | Baja lógica; revisión +1 (`guard_master_revision`) |

- Escribe `guardarSucursal` (propuesto), con `dentistas.gestionar` y auditoría.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_header_versions` | `customer_branch_id` | `uuid`, FK `customer_branches` | Copia de la sucursal del vínculo del dentista solicitante; de la clínica de la orden y activa al guardar (servidor) | Alta, envío, corrección | Clínica → dentista → sucursal (C13) |

- Cada dentista de clínica queda fijo en una sucursal de su clínica, en su vínculo: no la elige en cada pedido (Decisión de
  David, 2026-10-05, DEC-CAP-55). La orden copia la sucursal del vínculo del dentista solicitante al guardar; cambiarla es
  un cambio del vínculo que hace el laboratorio, con auditoría, y las órdenes ya enviadas conservan la sucursal copiada.
- Cada clínica decide si la sucursal es obligatoria, sin valor por defecto (Decisión de David, 2026-10-05, DEC-CAP-80). **Reemplazada por la respuesta 26 (David 2026-10-22): la sucursal es obligatoria siempre que la clínica tenga sucursales activas; la casilla `branch_required` ya no se elige y se deriva de las sucursales (409 SUCURSAL_PENDIENTE sin sucursal en el vínculo).**
  Si lo es, cada vínculo dentista-clínica lleva sucursal.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `customer_dentists` | `customer_branch_id` | `uuid`, FK `customer_branches` | Sucursal de la misma clínica del vínculo (disparador de restricción); vacía si la clínica no tiene sucursales o no la exige | Gestión de dentistas de Dentistas, con auditoría | El dentista queda fijo en su sucursal (DEC-CAP-55) |
| `customer_profiles` | `branch_required` | `boolean` | Sin valor por defecto; solo en clínicas | Gestión de clientes de Dentistas, con auditoría | Si la clínica exige sucursal (DEC-CAP-80; **Reemplazada por la respuesta 26 (David 2026-10-22): sucursal obligatoria cuando la clínica tiene sucursales activas.**) |

#### Cédula profesional del dentista (R-33): retirada

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `dentist_profiles` | `professional_license`: **retirada por decisión de David (2026-10-05, DEC-CAP-72)** | — | No se agrega: no existe ningún campo de cédula profesional | — | — |

#### Personal de la clínica en el portal (R-25)
- `order_contexts.kind` **debe** admitir `clinic_staff`: lleva `customer_id` (la clínica) y no lleva `dentist_id`. Sin
  restricción, pide por cualquier dentista con vínculo activo en `customer_dentists`. **Nunca** recibe `orders.economy.read`.
- El laboratorio puede restringir un contexto `clinic_staff` a ciertos dentistas o sucursales de su clínica: entonces
  solo pide por ellos y solo ve sus órdenes; sin asignación, toda la clínica (DEC-CAP-39). La restricción se guarda con
  el contexto y la escribe el comando controlado de A9; su forma de tabla es.
- El administrador de la clínica (`clinic_admin`) también pide y ve importes y las cuentas de sus dentistas. Su personal
  y el dentista de clínica (`clinic_dentist`) ven importes, también los del presupuesto, solo si él enciende la casilla «Mis dentistas ven los precios»
  (respuesta 27c; R-231). La clínica ya no aprueba pedidos (R-230, retirada por decisión de David (2026-11-09, CAP-12)).
- Un contexto `clinic_staff` solo existe en una clínica: el dentista independiente no tiene personal que pida por él; si
  trabaja con personal, se da de alta como clínica (Decisión de David, 2026-10-05, DEC-CAP-68; V-305).

| Tabla | Cambio | Restricción | Escribe | Por qué |
|---|---|---|---|---|
| `order_contexts` | `kind` admite `clinic_staff` | `dentist_id` vacío; `customer_id` de una clínica | Funciones controladas | Personal que pide sin ver precios (DP21) |
| `order_context_grants` | Un contexto `clinic_staff` no admite `orders.economy.read` | Disparador de restricción en la base (no un CHECK: el tipo de contexto vive en `order_contexts`, otra tabla); se dispara al insertar la concesión y al cambiar el tipo del contexto | Igual | C18 en la base, no solo en la pantalla |
| `customer_portal_settings` | `who_creates_orders` y `visibility` pierden sus valores por defecto y admiten vacío; columnas nuevas `policy_confirmed_at` y `policy_confirmed_by`. `clinic_approves_orders`, `quote_viewers` y `quote_viewer_context_id` (en el código, `clinic_approves_orders`, `budget_visibility` y `budget_user_id`, migración 104) se **retiraron por decisión de David (2026-11-09, CAP-12)**: una migración nueva deja de usarlas | Solo para clientes clínica (disparador de restricción, como el de `customer_branches`); `who_approves_charges` deja de usarse: la política quedó fija en el laboratorio y sale de la pantalla (Retirada por decisión de David (2026-10-05)); la captura no la lee ni la escribe; `visibility` siempre incluye `ordenes`. Las filas de hoy quedan sin confirmar; una fila sin confirmar no deja pedir ni convertir por el portal (409 `CONFIGURACION_PENDIENTE`) | `guardarAccesoPortal` del laboratorio, con motivo | Que cada política tenga efecto y la elija el laboratorio al dar de alta la clínica (R-26 y R-229 a R-231; DEC-CAP-40 y DEC-CAP-41) |

#### Aprobación de la clínica (R-230)
**Retirada por decisión de David (2026-11-09, CAP-12).** La clínica ya no aprueba pedidos. La tabla (migración 124) conserva las filas que ya
tenga, pero no recibe altas nuevas; lo que sigue describe lo que era.

- `order_clinic_approvals` (nueva, de solo alta) guarda cada aprobación o rechazo de un pedido por la clínica. La
  aprobación de importes se retiró por decisión de David (2026-10-05): solo el laboratorio aprueba cargos.

| Columna | Tipo | Restricción |
|---|---|---|
| `id`, `order_id` | `uuid` | Llave `(laboratory_id, id)`; FK a la orden |
| `kind` | — | **Retirada por decisión de David (2026-10-05):** distinguía pedido e importe; toda fila es de un pedido |
| `result` | `text` | `aprobada` o `rechazada` |
| `order_revision` | `bigint` | La revisión del pedido que se aprobó o rechazó |
| `quote_revision` | — | **Retirada por decisión de David (2026-10-05)**, con la aprobación de importes |
| `reason` | `text` | De 1 a 500 si `result = 'rechazada'` (V-034, V-307) |
| `decided_by`, `decided_context_id`, `decided_at` | `uuid`, `uuid`, `timestamptz` | Un contexto `clinic_admin` de la clínica de la orden; hora del servidor |

- Escribe `resolverAprobacionClinica` (propuesto). La vigencia de una aprobación de importe ligada a la cotización
  vigente se retiró con ella (Decisión de David, 2026-10-05).

#### Paciente: texto con llave de comparación (R-34)
- El paciente sigue siendo texto de la cabecera, de 1 a 300 caracteres. **No** hay padrón de pacientes.
- La cabecera guarda además una llave de comparación que calcula el servidor: sin acentos, en minúsculas, con espacios
  colapsados y sin espacios en los bordes. Sirve para los duplicados (R-209) y para el agrupador (R-208). El nombre
  se guarda como lo escribió el usuario.

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_header_versions` | `patient_match_key` | `text` | Obligatoria; la calcula el servidor; índice (`laboratory_id`, `requesting_dentist_id`, `patient_match_key`) | Alta, envío, corrección | Comparar pacientes sin padrón (C14) |
| `order_header_versions` | `patient_reference` | `text` | CHECK de 1 a 300 también en la base | Igual | |

- En la orden, todo usuario del laboratorio con acceso a ella ve el nombre del paciente, igual que el dentista (R-24).
  En pantalla lo ve quien fabrica o entrega. Exportar listados (CSV) con el nombre del paciente exige el permiso
  `ordenes.exportar_pacientes` [I nombre] (Decisión de David, 2026-10-05, CLI-05 y TRV-05; R-34). La retención y la
  disociación quedan pendientes de criterio legal, sin plazo.

#### El segmento que aplica es el del cliente (R-101) · Retirada (C1, David 2026-11-09)
- **Retirada (C1, David 2026-11-09):** ya no hay segmentos que cotizan. El precio sale del cliente responsable por una
  sola lista: precio conservado > lista propia del cliente > lista predeterminada. `customer_profiles.segment_id` queda
  sin uso. Antes (2026-10-04, DEC-CAP-51): cotizaba el segmento del cliente responsable y el dentista de clínica
  aportaba solo su descuento.

#### Descuento del dentista (R-107) · Retirada (C5, David 2026-11-09)
- **Retirada (C5, David 2026-11-09; PLA-02/PLA-03, 2026-11-10: «se retira el código»):** no hay descuento del dentista. Se
  retiran `comercial.descuento_dentista`, el % de la ficha y su diálogo (PR #135). La migración 223 deja de exigir la
  revisión de esa política en `order_quotes`; las columnas históricas (`dentist_profiles.discount_pct`,
  `descuento_dentista_*`) se conservan para lo ya cotizado y las cotizaciones nuevas las guardan vacías (NULL). **Esas columnas se borraron después (migración 231, David 2026-11-27): `order_quotes.dentist_discount_settings_revision`, `order_quote_works.dentist_discount_*` y `dentist_profiles.discount_pct`.**
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*
- El descuento del dentista se guarda en su perfil y **solo** aplica si el laboratorio lo activa en
  `comercial.descuento_dentista` y no supera su tope (§5.12). Aplica al dentista solicitante de la orden. **Retirado (C5, PR #135; columna `dentist_profiles.discount_pct` borrada en la migración 231, David 2026-11-27).**
- Se aplica por trabajo, sobre su subtotal, y se guarda en los totales del trabajo de cada cotización: %, base y monto
  (`order_quote_works`, R-108). Si también aplica sobre las líneas con precio especial lo dice el ámbito
  (`aplica_sobre_precio_especial`, R-107).

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `dentist_profiles` | `discount_pct` | `numeric(7,4)` | Vacío = sin descuento; si existe, mayor que 0 y hasta 100; el tope lo valida el servidor | `guardarDentista`, con permiso de economía y auditoría antes y después | DP3 |

---

### 5.5 Catálogo de conceptos: lo que declara cada concepto

Un concepto es una fila de `catalog_items` con sus versiones en `catalog_item_versions`. Todo lo que el concepto declara
vive en su versión, que no cambia una vez creada. Las tablas de esta sección dicen qué columnas se agregan a
`catalog_item_versions` y qué tablas hijas nuevas cuelgan de una versión.

#### Catálogo administrable y versionado (R-59)
- El laboratorio **debe** poder crear y cambiar sus conceptos con comandos controlados. Cada cambio crea una versión
  nueva; una versión **no** se modifica. `catalog_items.current_version` apunta a la vigente y cada orden guarda la
  versión que usó.
- Desactivar es una versión nueva con `enabled` falso. Un concepto en uso **no** se borra.
- Cambios a lo existente:
  - `catalog_item_versions.synthetic` deja de exigir verdadero (`CHECK(synthetic)`): el catálogo real del piloto no es
    sintético; la marca queda para los datos de ensayo. **Hecho el 2026-10-06:** sin `CHECK` y con `DEFAULT false`.
  - La prohibición al runtime (`deny_runtime_mutation` sobre `catalog_items` y `catalog_item_versions`) se sustituye por
    funciones `SECURITY DEFINER` que comprueban en la base la operación reservada y el permiso de catálogo, como las de
    020 y 021.
  - `catalog_item_versions` recibe disparador de inmutabilidad.
- Escriben `guardarConcepto` y `activarCeldaRemovible` (propuestos), con el permiso de quien administra el catálogo.

#### Tipo de trabajo, clase del concepto y búsqueda (R-60)
- `catalog_items.category` es el tipo de trabajo, con la lista que ya existe: `fija`, `removible`, `implante`,
  `ortodoncia`, `guardas`, `servicios`. Implantes es tipo propio. Los servicios digitales y los servicios sobre un
  trabajo existente van en `servicios`.
- Cada versión declara su clase y una llave de búsqueda.

| Columna nueva de `catalog_item_versions` | Tipo | Restricción | Por qué |
|---|---|---|---|
| `concept_class` | lista cerrada: `principal`, `material`, `extra` | Obligatoria | Qué hace el concepto en un trabajo (R-29); antes fijaba el alcance del segmento (R-96, retirada por C1) |
| `search_key` | `text` | Obligatoria; la calcula el servidor con el criterio de R-34 | Búsqueda por nombre dentro del tipo (C9) |

#### Unidad de cobro cerrada, material y tipo de restauración (R-91)
- Cada versión **debe** declarar su unidad de cobro, de una lista cerrada. **No** existe la unidad «libre».
- La columna existente `unit` sigue siendo la unidad de producción (conjuntos que avanzan unidos); no es la de cobro.

| Valor de `charge_unit` | Cantidad que se cobra | Usos que pide C1 |
|---|---|---|
| `pieza` | Dientes de la línea | Mano de obra y material de fija; encerado; diente de alta estética; banda por pieza |
| `unidad_puente` | Dientes del puente, mismo precio cada uno | Puente por unidad |
| `papel_puente` | Pilares y pónticos, con precio por papel | Puente por papel (DP24) |
| `aparato` | Cantidad entera que se captura | Guarda (una arcada por aparato), aparato de ortodoncia |
| `arcada` | Arcadas de la línea | Modelo impreso, escaneo de modelos, rebase por arcada |
| `protesis` | Una por línea; cada arcada es una prótesis | Total, sobredentadura, extras por prótesis |
| `gancho` | Ganchos marcados de ese concepto, menos los incluidos | Ganchos del removible |
| `cantidad` | Cantidad que se captura | Servicios y reparaciones |
| `celda` | La fija la celda de la tabla del removible: «por prótesis» o «por pieza» (DP23, R6) | Base del removible con tamaño |
| `incluido` | No se cobra; el desglose dice «incluido» | Dientes de stock, conectores y retenedores del esquelético |

- Relación con la tabla de R-91: su «por prótesis» del removible con tabla es aquí `celda`, porque DP23 (R6) deja que
  cada celda cobre por prótesis o por pieza. Su «no se cobra» no es una unidad de concepto: colores, tipo de removible y
  pruebas no son conceptos en este modelo, así que no tienen precio posible.

| Columna nueva de `catalog_item_versions` | Tipo | Restricción | Por qué |
|---|---|---|---|
| `charge_unit` | lista de arriba | Obligatoria | C1 |
| `material_mode` | lista cerrada: `pide_material`, `incluye_material`, `no_aplica` | Obligatoria | Fija = mano de obra + material; provisionales y pilares con su material incluido (C1) |
| `restoration_kind` | lista cerrada: `definitiva`, `provisional`, `ambas`, `no_aplica` | Obligatoria | Definitiva y provisional en el mismo diente (C8); puente provisional de las dos formas (DP4) |

#### Días hábiles por concepto (R-125)
- Cada versión **debe** declarar sus días hábiles: entero de 0 o más. 0 significa el mismo día de la base; vacío no
  existe. La excepción es la base del removible con tamaño: cada celda declara sus días (R-75).

| Columna nueva de `catalog_item_versions` | Tipo | Restricción |
|---|---|---|
| `business_days` | `integer` | 0 o más; obligatoria salvo con `charge_unit = 'celda'`, donde va vacía |

#### Papeles y estados que admite cada concepto (R-63)
- Cada versión declara qué papeles usa y qué estados admite en cada papel. Lo imposible de DP24 **no** se puede
  configurar.

| Columna de `catalog_item_version_roles` (nueva) | Tipo | Restricción |
|---|---|---|
| `item_id`, `version` | | FK `catalog_item_versions` |
| `role` | lista cerrada: `unidad`, `pilar_puente`, `pontico`, `diente_repuesto`, `pilar_removible`, `anclaje_componente`, `sitio_planeado` (R-250) | Parte de la llave |
| `admits_normal`, `admits_ausente`, `admits_implante` | `boolean` | Al menos uno verdadero; `admits_ausente` solo en `pontico`, `diente_repuesto` y `sitio_planeado`; `sitio_planeado` solo admite ausente y solo en conceptos de Servicios (R-250) |

- Llave (`laboratory_id`, `item_id`, `version`, `role`). Inmutable con su versión.

| Columna nueva de `catalog_item_versions` | Tipo | Restricción | Por qué |
|---|---|---|---|
| `implant_data_policy` | lista cerrada: `obligatorio`, `aviso` | Obligatoria si algún papel admite implante; vacía si no | Sistema y conexión obligatorios o solo aviso, por concepto (DP24) |
| `retention` | lista cerrada: `atornillada_directa`, `sobre_pilar_personalizado`, `sobre_pilar_prefabricado`, `cementada` | Vacía = se elige en la línea | DP24 D |
| `odontogram_symbol`, `odontogram_color` | `text` | Opcionales; color `#RRGGBB` | Símbolo y color en el odontograma (DP24) |

#### Guardas: arcadas admitidas, cobertura y datos clínicos (R-82)

| Columna nueva de `catalog_item_versions` | Tipo | Restricción | Por qué |
|---|---|---|---|
| `allowed_arches` | `text[]` ⊂ {`superior`, `inferior`} | En guardas, al menos una; sin arcadas el concepto no se captura | Si el concepto no admite la arcada, se bloquea (DP12) |
| `double_arch` | `boolean` | Obligatoria en guardas | Aparato que cubre las dos arcadas con un precio propio (DP12) |
| `coverages` | `text[]` ⊂ {`completa`, `parcial_anterior`, `parcial_posterior`} | Opcional | Cobertura que declara el concepto (DP12) |
| `clinical_fields` | `text[]` ⊂ {`grosor`, `esquema_oclusal`, `borde`, `ganchos`, `color`, `nivel_proteccion`, `espacio_interoclusal`} | Opcional; ninguno bloquea la orden | Datos clínicos que pide el concepto (DP12) |

- Las opciones de cada dato clínico son catálogos técnicos con «Otro»: `guarda_esquemas`, `guarda_bordes`,
  `guarda_ganchos` y `guarda_niveles`. El color usa el catálogo técnico existente `colores`.

#### Removible: tabla tipo × variante × extensión × rango (R-75)
- La base del removible es un concepto principal que nombra tipo y variante (por ejemplo, «Parcial acrílica ·
  termocurable»). Cada variante tiene su tabla.
- Con tamaño, el eje es el número de piezas, cortado en rangos por puntos de corte. Sin tamaño (total, sobredentadura) va
  por arcada: `charge_unit = 'protesis'` y sus dientes no se cobran por diente.

| Columna nueva de `catalog_item_versions` | Tipo | Restricción |
|---|---|---|
| `size_axis` | lista cerrada: `piezas`, `sin_tamano` | Solo en bases de removible; con `piezas`, `charge_unit = 'celda'` |
| `cut_points` | `integer[]` | Enteros crecientes mayores que 0; sin cortes hay un solo rango; el último rango es «N o más» |
| `separates_extension` | `boolean` | Obligatoria con `piezas` |
| `clasp_includable` | `boolean` | Obligatoria solo con `charge_unit = 'gancho'`: el gancho cuenta o no dentro de los incluidos |

| Columna de `removable_size_cells` (nueva) | Tipo | Restricción |
|---|---|---|
| `item_id`, `version` | | FK `catalog_item_versions` |
| `extension` | lista cerrada: `unilateral`, `bilateral`, `sin_separar` | `sin_separar` si la variante no separa |
| `from_pieces` | `integer` | Mayor que 0; parte de la llave |
| `to_pieces` | `integer` | Vacío = «o más»; si existe, mayor o igual que `from_pieces` |
| `active` | `boolean` | Obligatoria |
| `charge_unit` | lista cerrada: `protesis`, `pieza` | Obligatoria si la celda está activa |
| `business_days` | `integer` | 0 o más; obligatoria si está activa |
| `included_pieces`, `all_pieces_included` | `integer`, `boolean` | Uno de los dos si está activa: un número o «todas las del rango» |
| `included_clasps`, `all_clasps_included` | `integer`, `boolean` | Uno de los dos si está activa: un número o «todos los del diseño» |
| `price_key` | `text` | Única por concepto; es la clave de su precio (R-100) |

- Llave (`laboratory_id`, `item_id`, `version`, `extension`, `from_pieces`). Inmutable con su versión. Hay una fila por
  cada combinación de extensión y rango, también las inactivas: un hueco se ve como celda inactiva.
- Activar una celda desde el modal (DP9) crea una versión nueva del concepto con la celda activa y exige su precio en la
  lista predeterminada. Solo lo hace quien administra el catálogo. Mientras tanto, la línea queda sin precio y la orden no
  se acepta.
- El aviso clínico de la unilateral es el ámbito `captura.removible` (§5.12).

#### Pruebas sugeridas por concepto (R-136)

| Columna nueva de `catalog_item_versions` | Tipo | Restricción | Por qué |
|---|---|---|---|
| `suggested_proof_codes` | `text[]` | Códigos activos del catálogo técnico `pruebas`, en el orden sugerido. Un arreglo no admite FK: el servidor los valida y un disparador al insertar la versión comprueba que cada código existe en `pruebas` (la otra forma es una tabla hija con FK al catálogo técnico) | El concepto es el subtipo: propone su plan de pruebas (C15) |

#### Resumen: lo que cada laboratorio declara en su catálogo

Sin valor por defecto, para que la captura funcione (R-59, R-60, R-63, R-75, R-82, R-91, R-125 y R-136; captura clínica en §6.3 y §6.4):

- **En cada concepto:** tipo de trabajo; papeles que usa y estados que admite en cada papel; si pide material o lo
  incluye; modalidad (definitiva, provisional o las dos); unidad de cobro y, si es puente, igual por unidad o por papel;
  días hábiles (entero mayor o igual que 0); datos clínicos que pide y cuáles son obligatorios para aceptar (color,
  sistema y conexión del implante, tipo de póntico, tipo de pilar, retención, datos de guarda); arcadas admitidas y
  coberturas (Guardas); pruebas sugeridas; símbolo y color en el odontograma; mapeo exocad, si es exportable.
- **En cada gancho:** si es incluible. **En cada conector mayor:** su arcada (Decisión de David, 2026-10-05, DEC-CAP-103); el catálogo de conectores mayores lo da de alta el laboratorio y viene vacío (decisión 10 de cierre, David 2026-10-21).
- **En cada celda del removible:** precio, días, unidad, piezas incluidas y ganchos incluidos.
- **En cada elemento enviado:** tipos de trabajo en que se ofrece y en cuáles se avisa si falta.

---

### 5.6 Precios: una sola lista, lista propia del cliente y descuentos (C1, David 2026-11-09)

#### Precio por concepto y clave de precio (R-100)
- Un concepto puede tener más de un precio: uno por papel (puente por papel) o uno por celda (removible). La clave de
  precio los distingue.

| Tabla | Cambio | Restricción | Escribe | Por qué |
|---|---|---|---|---|
| `price_list_items` | Columna `price_key` (`text`) en la llave: (`laboratory_id`, `price_list_id`, `catalog_item_id`, `price_key`) | `unico` para conceptos de un precio; `pilar_puente` y `pontico` con `papel_puente`; la clave de la celda en el removible | `guardarPrecio`, `retirarPrecio` | DP23 y DP24 |

- El precio sigue siendo por concepto, no por versión. Si una versión nueva cambia la unidad de cobro o las celdas,
  `guardarConcepto` lista los precios que hay que revisar y la celda nueva no tiene precio hasta que se capture.

#### Tres estados del precio, más «incluido» (R-103)
- **Sin precio:** no hay fila vigente en la lista (o está retirada), o la celda del removible está inactiva. La línea
  queda «sin precio», nunca suma $0, y la orden no se acepta (R-102).
- **Sin cargo:** un precio 0 existe solo si se declara a propósito. Se muestra «sin cargo».
- **Incluido:** lo declara el concepto (`charge_unit = 'incluido'`); **nunca** se captura como precio 0.
- **Precio especial del cliente:** su lista especial (`customer_profiles.price_list_id`).

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `price_list_items` | `zero_declared` | `boolean` | Obligatoria; CHECK `price > 0` o `zero_declared` | `guardarPrecio`, con confirmación | Un cero en silencio no existe (C2) |
| `price_list_items` | `zero_reason` | `text` | 1 a 500; obligatoria con `zero_declared`, vacía sin él | `guardarPrecio` | «Sin cargo» con motivo (R-103) |

- `guardarPrecio` rechaza un precio para un concepto cuya versión vigente tiene `charge_unit = 'incluido'`; un
  disparador lo repite. Las pruebas no tienen precio posible: no son conceptos (R-139).
- Las filas de hoy con precio 0 no se declaran solas: la migración las retira con el retiro lógico que ya existe (037),
  con motivo, y cuentan como faltantes hasta que el laboratorio haga una de tres cosas (V-081): ponerles precio,
  declararlas «sin cargo» o, si van dentro de otro concepto, declararlas «incluido» con una versión nueva del concepto con
  unidad «incluido» (R-93). Lo que §7.10 muestra «incluido» (dientes de stock, material de provisional, cera, ganchos
  forjados, conectores) es esta tercera salida, no «Sin cargo».

#### Segmento como regla más excepciones (R-96) · Retirada (C1, David 2026-11-09)
- **Retirada (C1, David 2026-11-09):** hay una sola lista de precios y el 10% por pago anticipado es la única promoción.
  No hay segmentos con porcentaje, alcance, redondeo ni excepciones; `guardarSegmento` y sus tablas nuevas
  (`customer_segment_scopes`, `rounding_step`) no se construyen. `customer_segments` y `customer_segment_scopes` se
  conservan sin uso, para lo histórico.
- **Procedencia de cada precio**, en este orden: precio conservado > lista propia del cliente (precio especial,
  `customer_profiles.price_list_id`) > lista predeterminada. Cada línea tiene **una** procedencia. Una cotización
  guardada que muestra origen «segmento» se sigue mostrando tal cual; pero al recotizar, su precio conservado se descarta y la línea queda sin precio (D5, David 2026-11-27).

#### Descuento y ajuste por línea (R-104) · Descuento retirado; solo ajuste «+» (C5, 2026-11-09 y 2026-11-10)
- **Retirada (C5 e I-3, David 2026-11-09; ajuste «−», C2 2026-11-10 noche):** ya no hay descuento manual por línea. El 10 % por pago anticipado (R-251) es la única rebaja. El motor quita un descuento guardado o heredado y avisa con `DESCUENTO_RETIRADO`; la API rechaza la acción `descuento` con 400. Lo ya cotizado conserva sus montos guardados. Del ajuste por línea solo queda el «+», con su motivo (R-106).
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*
- Solo el laboratorio, con permiso de economía, pone descuentos por línea. Es un porcentaje (0 a 100, hasta 4
  decimales) o un monto, uno de los dos. Apunta a la línea clínica por su clave estable (R-29), no al código del
  concepto: si la línea desaparece, su descuento desaparece con ella.
- El descuento lleva un motivo de la lista del sistema y un texto de hasta 500, obligatorio con «Otro» (R-236), quién y
  cuándo. Se guarda en la línea de la cotización con su monto calculado y
  pasa igual a la cotización siguiente mientras la línea exista (R-114) y no cambien su concepto, su material ni su
  celda: si cambian, el descuento se quita, con aviso antes de guardar (R-235; DEC-CAP-110).
- El laboratorio también puede ajustar una línea a la alza o a la baja, con motivo, quién y cuándo. No existe un importe
  manual de toda la orden que reemplace el desglose.
- Descuentos y ajustes a la baja no pueden dejar la línea por debajo de 0: se rechaza con un mensaje (DP6); un CHECK lo
  repite.
- La lista de motivos del descuento es del sistema, igual para todos los laboratorios; no es un catálogo del laboratorio
  (Decisión de David, 2026-10-05, DEC-CAP-83; R-236).

#### Reglas de precio sin valores por defecto (R-111)
- El ajuste `precio_por_segmento` de `comercial.precios` se retira (C1, David 2026-11-09): ya no hay segmentos que
  cotizar y la cotización no pide ese dato.
- El `redondeo` del total **deja de aplicarse** en la captura: choca con DP1 (redondeo por línea, total = suma). El
  redondeo es al centavo; el paso por segmento se retiró (R-96, C1).

---

### 5.7 Trabajos, líneas y odontograma

```text
 orders ── order_header_versions (por header_revision) ── order_tooth_states    (estado del diente, uno por orden)
   │                                                     └─ order_sent_items     (elementos enviados)
   └─ works ── work_versions (por work_revision) ── work_lines (línea 1 = principal; 2.. = extras)
        │                                              ├─ work_line_teeth        (diente, papel, póntico, pilar, color, marca)
        │                                              └─ work_line_connectors   (conectores puestos a mano)
        └─ work_admin (urgencia %, compromiso, congelamiento) ── work_commitment_changes
```

#### Un trabajo, un concepto principal (R-29)
- Un trabajo es lo que avanza unido: una unidad de producción. Tiene **exactamente un** concepto principal, el de
  `work_versions.catalog_item_id` y su versión. Ese concepto da la ruta (`catalog_item_routing`) y la receta de material.
- Lo que avanza aparte es otro trabajo: la corona definitiva y su provisional, cada puente, cada guarda por arcada, cada
  prótesis por arcada. Así cada uno lleva su urgencia y su fecha.
- `work_versions.quantity` sigue siendo la cantidad de conjuntos de producción. La cantidad que se cobra sale de las
  líneas.
- David (2026-10-28): «Conjuntos de producción» no se muestra en Captura; una orden nueva lleva siempre 1. Un valor
  distinto de 1 heredado de una orden anterior se muestra como aviso.

#### Dentición por orden (R-39)

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_header_versions` | `dentition` | lista cerrada: `adulta`, `infantil`, `mixta` | Obligatoria | Alta, envío, corrección | Dentición por orden (DP24) |

- Adulta: 11–18, 21–28, 31–38, 41–48. Infantil: 51–55, 61–65, 71–75, 81–85. Mixta: en las posiciones 1 a 5 de cada
  cuadrante, temporal o permanente; 6 a 8, permanentes.
- Todo diente de la orden se valida contra la dentición en el servidor y con un disparador diferido. Si la dentición
  cambia y quedan dientes fuera, **no** se guarda.

#### Estado del diente en la boca, uno por orden (R-40)
- El estado del diente describe la boca al pedir: Normal, Ausente o Implante. Es uno por orden y posición, lo comparten
  todos los trabajos y **nunca** cobra. Sin fila, el diente es Normal.

| Columna de `order_tooth_states` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `header_revision` | | FK `order_header_versions` |
| `tooth` | `smallint` | Número FDI válido de adulto o infantil; dentro de la dentición; parte de la llave |
| `state` | lista cerrada: `ausente`, `implante` | Obligatoria |
| `implant_system_catalog`, `implant_system_code` | `text` | Solo con `implante`; FK al catálogo técnico `implante_sistemas` |
| `implant_connection_catalog`, `implant_connection_code` | `text` | Solo con `implante`; FK al catálogo técnico `implante_conexiones` (atributo: sistema) |

- Llave (`laboratory_id`, `order_id`, `header_revision`, `tooth`). Inmutable: un cambio crea versión de cabecera. Toda
  versión nueva de cabecera, también las de 036 y 035, copia estas filas en la misma transacción (§5.3, «Copia de las
  filas que cuelgan de una versión»).
- Si sistema y conexión son obligatorios lo dice el concepto (`implant_data_policy`, R-63). Los catálogos de
  implantes son abiertos y los edita el laboratorio.

#### Líneas del trabajo (R-29)
- Cada trabajo tiene líneas. La línea 1 es la principal: su concepto es el del trabajo. Las demás son extras del mismo
  tipo de trabajo. El material de fija es un dato de la línea, no otra línea.

| Columna de `work_lines` (nueva) | Tipo | Restricción | Para qué |
|---|---|---|---|
| `work_id`, `work_revision` | | FK `work_versions` | Versionada con el trabajo |
| `line_no` | `smallint` | Mayor que 0; 1 = principal | |
| `line_key` | `uuid` | Obligatoria; única por (`work_id`, `work_revision`); la misma en todas las versiones del trabajo mientras la línea exista; una línea nueva recibe una clave nueva | Clave estable que referencian el desglose, los descuentos y el precio conservado (R-29) |
| `catalog_item_id`, `catalog_item_version` | | FK `catalog_item_versions`; mismo tipo que el trabajo; la línea 1 es el concepto de `work_versions` y de clase `principal`; las demás, de clase `extra` | C9 |
| `material_item_id`, `material_item_version` | | Concepto de clase `material` del mismo tipo; obligatorio con `pide_material`, prohibido con `incluye_material` | C1, C8 |
| `restoration_kind` | lista cerrada: `definitiva`, `provisional` | Obligatoria si el concepto admite ambas | C8, DP4 |
| `arch` | lista cerrada: `superior`, `inferior`, `ambas` | `ambas` solo en un concepto de doble arcada (cuenta uno) o con unidad `arcada` (cuenta dos); una guarda de una arcada nunca lleva `ambas` | C6, DP12 |
| `quantity` | `numeric` | Mayor que 0; solo con unidad `aparato` (entero) o `cantidad` | C1 |
| `coverage` | lista cerrada | Dentro de las coberturas del concepto | DP12 |
| `clinical_data` | `jsonb` | Solo los datos que pide el concepto; esquema estricto; tamaño acotado | DP12 |
| `retention` | lista cerrada de R-63 | Solo si el concepto no la fija | DP24 |
| `cell_extension`, `cell_from_pieces` | | FK `removable_size_cells` con el concepto y su versión | C5 |
| `deduced_arch`, `deduced_extension`, `deduced_pieces` | | Lo que dedujo el sistema, guardado junto a lo elegido | C5 (avisa, no impone) |
| `bilateral_design` | `boolean` | Solo en bases de removible | C5 |
| `target_order_id`, `target_work_id` | `uuid` | Opcionales; una FK compuesta (`laboratory_id`, `target_order_id`, `target_work_id`) → `works(laboratory_id, order_id, id)`, así el trabajo es de esa orden (R-07); solo en servicios | Servicio sobre un trabajo existente (DP12, DP29) |

- Llave (`laboratory_id`, `work_id`, `work_revision`, `line_no`). Inmutable. Cada `work_revision` nueva copia sus
  líneas, dientes y conectores, salvo lo que cambie (§5.3).
- Una línea conserva su `line_key` aunque cambie. Antes de producción, cada guardado cotiza con los precios vigentes y
  muestra la cotización inicial junto a la nueva (R-115; DEC-CAP-36): la línea conserva su clave, no su precio. Desde
  el paso a producción nada se recotiza (R-117).

#### Dientes de la línea y su papel (R-42)
- Cada diente de una línea lleva su papel. El papel combina con el estado del diente (R-40): lo imposible se
  bloquea; lo raro pide motivo, que llega al taller.

| Columna de `work_line_teeth` (nueva) | Tipo | Restricción |
|---|---|---|
| `work_id`, `work_revision`, `line_no` | | FK `work_lines` |
| `tooth` | `smallint` | FDI válido, de la dentición y de la arcada de la línea si la tiene; parte de la llave |
| `role` | lista cerrada de R-63 | Obligatoria, salvo en dientes de excepción de la guarda |
| `mouth_order` | `smallint` | Orden de boca en puentes |
| `pontic_type` | lista cerrada: `anatomico`, `reducido`, `prensado` | Solo con `pontico` |
| `abutment_type` | lista cerrada: `corona_completa`, `cofia` | Solo con `pilar_puente` |
| `shade_catalog`, `shade_code` | `text` | Opcional; FK al catálogo técnico existente `colores` |
| `tooth_mark` | lista cerrada: `se_extraera`, `erupcion_o_brackets`, `reservorio`, `otro` | Opcional |
| `mark_text` | `text` | 1 a 500; obligatoria con `otro` y con una combinación rara (DP24 C) |

- Llave (`laboratory_id`, `work_id`, `work_revision`, `line_no`, `tooth`). Inmutable.
- Validaciones del servidor, repetidas por un disparador diferido: estado contra papel (DP24 C), papel admitido por el
  concepto (R-63) y anti doble cobro: un diente **no** está en dos líneas definitivas que fabriquen su pieza
  (`unidad`, `pilar_puente`, `pontico`, `diente_repuesto`) ni en dos provisionales.

#### Conectores puestos a mano (R-57)
- Un conector une dos dientes de la misma línea. Se guarda el par, sin decir si es mesial o distal; el exportador a
  exocad lo traduce.

| Columna de `work_line_connectors` (nueva) | Tipo | Restricción |
|---|---|---|
| `work_id`, `work_revision`, `line_no` | | FK `work_lines` |
| `tooth_a`, `tooth_b` | `smallint` | Ambos dientes de la línea; distintos; `tooth_a` antes que `tooth_b` en orden de boca |

- Llave (`laboratory_id`, `work_id`, `work_revision`, `line_no`, `tooth_a`, `tooth_b`). Inmutable.

#### Removible, total, guarda, ortodoncia y servicios en las líneas (R-65)
- **Removible con tamaño:** la línea principal lleva la celda, lo deducido y el diseño bilateral. Sus dientes repuestos
  van con papel `diente_repuesto`. Cada gancho es una línea extra (`charge_unit = 'gancho'`) con papel
  `pilar_removible`. Un diente que se extraerá es Normal con papel `diente_repuesto` y marca `se_extraera`.
- **Total y sobredentadura:** concepto (que es el subtipo) y arcada; sin dientes (DP8).
- **Guarda (retirada: el laboratorio no maneja guardas, PRO-33; migración 218):** arcada obligatoria; dientes
  opcionales, solo de excepción y de su arcada (C6). «Ambas» ya no aplica a guardas (R-81).
- **Ortodoncia:** concepto (el aparato) y cantidad entera.
- **Servicios:** concepto y cantidad o arcadas; opcionalmente, el trabajo existente sobre el que se hace.

#### `details` solo para datos clínicos sin precio (R-47)
- `work_versions.details` guarda solo datos clínicos que no cobran (por ejemplo, colores del trabajo, del sustrato y de
  la encía), con un esquema estricto por tipo, nombrado en `details_schema_version` del concepto. Dientes, papeles,
  materiales y precios **no** van en `details`.

---

### 5.8 Cotización, congelamiento y desglose

#### Cotizaciones guardadas (R-113 y R-233)
- La cotización que vale es una versión guardada, no un cálculo vivo. La vista previa del laboratorio al capturar
  **no** se guarda. En el portal, el dentista independiente y quien en la clínica ve precios ven la cotización de lo que
  capturan, y al guardar o enviar se guarda la que aceptaron, con quién y cuándo (R-233); el personal y los dentistas
  de la clínica **no** la ven.
- El laboratorio guarda cotizaciones al registrar o editar la orden, con «Guardar cotización», al recotizar y al aceptar
  (R-113); en el portal se guarda la que acepta quien ve precios (R-233). Todas las calcula el servidor con el catálogo
  del laboratorio: la clínica no fija precios. Quien la guarda debe ver importes. Una edición del personal o de un
  dentista de la clínica **no** guarda cotización.
- Antes de producción, cada cotización que guarda el laboratorio cotiza la orden con el catálogo, los precios, los
  descuentos y el recargo vigentes, en una versión nueva; al editar, el laboratorio ve la cotización inicial (la que
  aceptó en el portal quien ve precios al enviar, R-233; si no la hay, la primera que guardó el laboratorio) junto a la
  nueva, línea por línea. Si el total cambia, indica el motivo (R-115; DEC-CAP-36).

| Columna de `order_quotes` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `quote_revision` | `uuid`, `bigint` | Llave (`laboratory_id`, `order_id`, `quote_revision`); sube de 1 en 1 |
| `kind` | lista cerrada: `guardada`, `recotizacion`, `aceptada_portal`, `legado` | `legado` solo para las filas que trae la migración; `aceptada_portal`, la que acepta en el portal quien ve precios al guardar o enviar (R-233) |
| `accepted_by`, `accepted_context_id`, `accepted_at` | `uuid`, `uuid`, `timestamptz` | Obligatorias con `aceptada_portal` y vacías en las demás: quién aceptó el costo y cuándo, con la hora del servidor (R-233) |
| `base_order_revision` | `bigint` | `orders.revision` cuando se cotizó; solo informativa: **no** decide la vigencia |
| `priced_customer_id`, `priced_dentist_id` | `uuid` | Cliente y dentista solicitante de la cabecera que se cotizó: lo que de la cabecera cambia el precio (el precio especial; ni el segmento ni el descuento del dentista, retirados en C1 y C5) |
| `default_price_list_id`, `customer_price_list_id` | `uuid` | FK `price_lists` usadas |
| `segment_id`, `segment_revision`, `segment_discount_pct`, `segment_rounding_step` | | Copia de la regla del segmento usada: solo en cotizaciones guardadas antes de C1 (David 2026-11-09); ahora quedan vacías **Columnas borradas (migración 231, David 2026-11-27).** |
| `pricing_settings_revision`, `dentist_discount_settings_revision`, `repetition_settings_revision` | `bigint` | Revisiones de los ámbitos usados |
| `total` | `numeric(14,2)` | Suma de los totales de sus trabajos (R-108); vacío si alguna línea no tiene precio o algún trabajo urgente no tiene % |
| `missing_count` | `integer` | 0 o más: líneas sin precio y trabajos urgentes sin % |
| `reason` | `text` | 1 a 500; obligatoria con `recotizacion` y siempre que el laboratorio cambie el total respecto de la cotización anterior (R-115); no se pide con `aceptada_portal`: esa cotización es el costo que se aceptó |
| `created_by`, `context_id`, `operation_id`, `at` | | Contexto del laboratorio o, con `aceptada_portal`, el del usuario del portal; FK `operations` |

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `order_admin` | `current_quote_revision` | `bigint`, FK `order_quotes` | Avanza con cada cotización | `guardarCotizacion` (propuesto), los comandos que guardan la orden en el laboratorio y el guardado o envío del portal con aceptación del costo (R-233) | Cotización vigente |

- Inmutable. La vigencia se liga a **lo que cotiza**, no a `orders.revision`. Una cotización está **actualizada** si se
  cumplen las tres cosas:
  - cada trabajo vigente de la orden tiene su fila en `order_quote_works` con su `work_revision` vigente, y no hay filas
    de trabajos que ya no están;
  - el cliente y el dentista solicitante de la cabecera vigente son `priced_customer_id` y `priced_dentist_id`;
  - el % de urgencia de cada trabajo en `work_admin` es el que guarda su fila (`urgency_pct`).
- Si no, está **desactualizada**: con ella no se acepta la orden ni pasa a producción, y la clínica deja de verla hasta
  que el laboratorio guarde otra o quien ve precios la vuelva a aceptar al editar (R-173, R-233). Así, «la clínica ya puede verla» no es una columna: es la cotización vigente y
  actualizada.
- No la desactualizan los cambios que no cotizan, aunque suban `orders.revision` (035:15-24 exige +1 en todo UPDATE de
  `orders`) o creen versión de cabecera: el envío y la conversión del presupuesto (llenan `submitted_*`), el cambio
  administrativo de fechas (`registrarCambioCabecera`, 036), la dentición, el estado de la boca, los elementos enviados,
  las instrucciones, los archivos y los enlaces. Un cambio de estado de la boca que vuelva imposible una línea se bloquea
  por su propia regla (R-43), no por la cotización.
- Las filas de hoy de `order_price_lines` pasan a la cotización 1 de su orden, con `kind = 'legado'`. Son las únicas
  filas viejas: no se importan órdenes (DP31).

#### Líneas de precio congeladas: `order_price_lines` ampliada (R-114)
- La tabla existente pasa a guardar las líneas de cada cotización. Hay una línea por concepto cobrable y clave de precio:
  la mano de obra y su material son dos líneas, la del material ligada a la que lo pide; un puente por papel son dos
  (pilares y pónticos).
- El descuento del dentista y el recargo de urgencia son de cada trabajo: se guardan en `order_quote_works` (R-108) y
  el desglose los muestra como las últimas líneas del trabajo.
- Orden del cálculo de una línea: importe bruto → trato de repetición → descuento de la línea → ajuste = neto (0 o
  más). Cada importe que sale de un % se redondea al centavo, mitad hacia arriba, al calcularse (DP1).

| Columna de `order_price_lines` | Tipo | Restricción |
|---|---|---|
| `order_id`, `quote_revision`, `line_no` | | Nueva llave (`laboratory_id`, `order_id`, `quote_revision`, `line_no`); FK `order_quotes` |
| `work_id`, `work_revision`, `work_line_key` | | FK `work_lines` por su clave estable (R-29); `work_line_key` vacío solo en filas `legado` |
| `line_kind` | lista cerrada: `concepto`, `material` | |
| `material_for_line_no` | `smallint` | Solo con `material`: la línea de la misma cotización que lo pide |
| `catalog_item_id`, `catalog_item_version`, `price_key` | | FK `catalog_item_versions` (`catalog_item_id` existe) |
| `display_name` | `text` | Copia del nombre del concepto; obligatoria (en filas `legado`, del nombre de la versión que ya cita) |
| `charge_unit` | lista de R-91 | Copia; obligatoria salvo en filas `legado`, donde queda vacía (§5.15, «Filas existentes») |
| `quantity` | `numeric` | Mayor que 0 (existe) |
| `teeth`, `tooth_roles` | `smallint[]`, `text[]` | Dientes que cobra la línea y su papel, copiados |
| `price_status` | lista cerrada: `con_precio`, `sin_precio`, `sin_cargo`, `incluido` | Obligatoria salvo en filas `legado` |
| `price_origin` | lista cerrada: `lista`, `especial`, `segmento`, `segmento_excepcion` (los dos últimos solo en lo histórico: desde C1, David 2026-11-09, no se generan; un precio conservado de ese origen se descarta y la línea queda sin precio, D5 de David, 2026-11-27) | Vacío con `sin_precio` e `incluido` y en filas `legado`; la migración 231 no cambia esta restricción |
| `price_list_id` | `uuid`, FK `price_lists` | La lista de la que salió el precio |
| `list_unit_price`, `unit_price` | `numeric(14,2)` | Precio de lista y precio aplicado tras la procedencia (al centavo; el redondeo del segmento se retiró, C1); `unit_price` existe |
| `carried_from_quote_revision` | `bigint` | La cotización de la que la línea conserva su precio: solo un concepto desactivado (R-59); las demás líneas toman el precio vigente al guardar (R-115) |
| `concept_inactive` | `boolean` | Obligatoria; verdadera si el concepto estaba desactivado y la línea conservó su precio (R-59) |
| `gross_amount` | `numeric(14,2)` | `unit_price` × `quantity`, al centavo |
| `repetition_treatment`, `repetition_pct`, `repetition_adjustment_amount` | | Solo en repeticiones: trato del motivo (R-202), su % y el monto, 0 o menos. El monto se calcula en positivo, se redondea mitad hacia arriba y se guarda con signo negativo (R-110) |
| `line_discount_pct`, `line_discount_amount`, `line_discount_reason_code`, `line_discount_reason`, `line_discount_by`, `line_discount_at` | | Porcentaje o monto, uno de los dos; el % se calcula sobre el bruto menos el trato de repetición; monto calculado; motivo: código de la lista del sistema, obligatorio, y texto de hasta 500, obligatorio con `otro` (R-236); quién y cuándo lo puso (pasan iguales a la cotización siguiente, salvo que cambie el concepto, el material o la celda de la línea: entonces el descuento se quita, R-235). El descuento y el ajuste se identifican por la línea de precio (`work_line_key`, `line_kind`, `price_key`), no por la línea de trabajo: en CASO-021 el descuento es de (puente, `material`, único) (R-104) |
| `adjustment_amount`, `adjustment_reason`, `adjustment_by`, `adjustment_at` | | Ajuste con signo; motivo 1 a 500; quién y cuándo |
| `line_amount` | `numeric(14,2)` | Neto de la línea (existe); 0 o más; vacío con `sin_precio` |

- CHECK: descuentos y ajustes a la baja no dejan el neto por debajo de 0 (DP6). La tabla sigue inmutable.
- Interfaz: Finanzas, Inteligencia, Producción y Dentistas leen hoy una línea por trabajo; con esta forma leen el total
  del trabajo en `order_quote_works` de su cotización congelada, o de la vigente si aún no se congela (R-02).

#### El precio se congela al pasar a producción (R-117)
- Antes de producción, solo el laboratorio cotiza: una cotización nueva con los precios vigentes, viendo la inicial, y
  con motivo si cambia el total (R-115).
- En el primer paso a producción se congela la cotización vigente de **toda la orden**, que debe estar completa y
  actualizada: `order_admin.frozen_at` se llena y cada trabajo vigente recibe en la misma transacción su
  `work_admin.frozen_quote_revision`. No cambia más. Todos los trabajos entran a la vez: la incorporación es siempre de la orden completa (CAP-03, David,
  2026-10-30/2026-11-10; sustituye al modo «Por trabajos», que queda solo como valor técnico sin pantalla y no se ofrece).
  Recotizar después se rechaza (409 `PRECIO_CONGELADO`; DEC-CAP-36).
- No se recalcula nada al congelar: se congela lo que el laboratorio y la clínica ya veían.
- Desde la primera incorporación no se agregan trabajos a la orden: lo que falte se pide en otra orden (R-175).
- `order_admin.amount` es el total de la cotización vigente y queda fijo en el primer paso a producción
  (`order_admin.frozen_at`, abajo). `amount_source` admite el valor nuevo `cotizacion`; `manual` deja de producirse (R-104).
  `price_list_id` y `discount_pct` de la orden quedan solo como historia: el origen va por línea. Cambia
  `guard_order_admin`, que hoy fija el importe al aprobar: lo fija al llenarse `frozen_at`.
- `order_admin.approved_at` y `approved_by` **conservan** su sentido: marcan la aceptación, igual que `order_reviews`
  (R-118, §9.4). El congelamiento de la orden va en una columna nueva, `order_admin.frozen_at`: vacía hasta el primer
  paso a producción; se llena una vez, en esa transacción, y desde entonces `amount` no cambia. Así ningún consumidor lee
  una aceptación como congelamiento (R-09, C12).
- El cargo de cuentas por cobrar nace en el mismo comando que llena `frozen_at`, con el importe congelado: uno solo por
  orden. Aceptar no crea cargo (R-119; Decisión de David, 2026-10-04, DEC-CAP-36, que ajusta
  la del 2026-10-02). Cambia el momento de `crearCargoDeOrden`.

#### Sin precio completo no se acepta (R-171)
- Aceptar exige una cotización vigente, actualizada y completa (`missing_count` = 0), el porcentaje de cada trabajo
  urgente y la fecha compromiso de cada trabajo.

#### Totales de cada trabajo en cada cotización (R-108)
- Cada cotización **debe** guardar, por trabajo vigente, su subtotal, el descuento del dentista, la base y el monto del
  recargo, y su total. Así el recargo se calcula una sola vez, va al final y queda dentro del total que recibe cobranza
  (DP2).
- Base del recargo = subtotal − descuento del dentista. Recargo = base × % / 100, al centavo, mitad hacia arriba. Nada
  se aplica después del recargo. **Retirado (C5): ya no hay descuento del dentista; las columnas `dentist_discount_*` se borraron en la migración 231, David 2026-11-27.**

| Columna de `order_quote_works` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `quote_revision`, `work_id` | `uuid`, `bigint`, `uuid` | Llave (`laboratory_id`, `order_id`, `quote_revision`, `work_id`); FK `order_quotes` y `works` |
| `work_revision` | `bigint` | La versión del trabajo que se cotizó |
| `subtotal` | `numeric(14,2)` | Suma de los netos de sus líneas; vacío si alguna no tiene precio |
| `dentist_discount_pct`, `dentist_discount_base`, `dentist_discount_amount` | | Solo si el descuento del dentista aplica (R-107); monto 0 o más **Columnas borradas (migración 231, David 2026-11-27).** |
| `urgency_requested` | `boolean` | Copia de la marca del trabajo |
| `urgency_pct`, `urgency_base`, `urgency_amount` | | Solo con urgencia: % fijado por el laboratorio (0 a 100, hasta 2 decimales; DEC-CAP-62), base y recargo; el recargo es un renglón propio, al final del desglose del trabajo (DEC-CAP-50) |
| `urgency_set_by`, `urgency_set_at` | | Quién fijó el % y cuándo, copiados de `work_admin` |
| `total` | `numeric(14,2)` | Base + recargo; vacío si falta precio o si el trabajo es urgente y no tiene % |

- Inmutable. Una fila por trabajo vigente de la orden en cada cotización; la suma de `total` es `order_quotes.total`
  (comprobación diferida). Después del congelamiento no hay cotizaciones nuevas (R-117).
- Es la lectura de una fila por trabajo que hoy hacen otros módulos con `order_price_lines` (R-02).
- Cotización `legado`: cada trabajo toma como total su `line_amount` de hoy. Si el importe se capturó a mano (hoy
  `amount_source = 'manual'`, con líneas sin importe), los totales por trabajo quedan vacíos y el de la orden sigue en
  `order_admin.amount`, como ya lo trata rentabilidad.

---

### 5.9 Fechas y urgencia

#### Fechas de la orden (R-121)
- `received_at` (cabecera): llegada del trabajo físico. Es la base de la propuesta y puede ser distinta de la captura.
  Cambia con `registrarCambioCabecera`, con motivo. En un pedido solo digital, es el día en que el laboratorio recibe el
  escaneo completo (DEC-CAP-53); si se crea y se envía en la misma operación, queda en la primera versión de la cabecera, sin
  versión extra (DEC-CAP-53, 2026-10-16). Aceptar no la exige (DEC-CAP-78).
- `requested_due_date` (cabecera): fecha deseada de la clínica. La respuesta del laboratorio queda en la aceptación
  (R-170).
- `work_versions.requested_due_date` (nueva, `date`, opcional): fecha deseada de un trabajo, solo en órdenes con varios
  trabajos; vacía, vale la de la orden. Escriben alta, envío, corrección y edición (R-237; DEC-CAP-95).
- `created_at` y `submitted_at` (orden): captura y envío.
- Las fechas de negocio son `date` en la zona del laboratorio; los instantes, `timestamptz`. La fecha compromiso es solo fecha,
  sin hora (DEC-CAP-87); la fecha deseada admite una hora opcional `time` sin zona, en la hora del laboratorio (Decisión de David, 2026-10-19).

#### Fecha compromiso por trabajo (R-127)
- Cada trabajo tiene su fecha compromiso y su propuesta. La propuesta usa la llegada del trabajo físico, los días del
  concepto más lento de sus líneas (o de su celda) y el calendario laboral vigente. Las pruebas no la mueven y la
  urgencia no la cambia sola; no hay hora de corte. En un trabajo urgente, el laboratorio puede adelantar la fecha
  compromiso por debajo de la propuesta, con motivo (R-234; DEC-CAP-84).

| Columna de `work_admin` (nueva, 1:1 con `works`) | Tipo | Restricción |
|---|---|---|
| `work_id` | `uuid` | Llave (`laboratory_id`, `work_id`) |
| `order_id` | `uuid` | Una sola FK compuesta (`laboratory_id`, `order_id`, `work_id`) → `works(laboratory_id, order_id, id)`, que ya es única; así el trabajo no puede quedar en otra orden (R-07) |
| `urgency_pct` | `numeric(5,2)` | De 0 a 100, hasta 2 decimales (DEC-CAP-62); vacío = sin fijar; solo si la versión vigente del trabajo pide urgencia; se vacía al quitar la marca (R-130); un 0 escrito a propósito vale |
| `urgency_set_by`, `urgency_set_at` | `uuid`, `timestamptz` | Quién fijó o cambió el % y cuándo; se llenan junto con `urgency_pct` |
| `committed_due_date` | `date` | Obligatoria para aceptar |
| `proposed_due_date` | `date` | Propuesta del sistema; vacía mientras no hay recepción (DEC-CAP-78) |
| `proposal_base_date`, `proposal_business_days`, `proposal_item_id`, `proposal_item_version`, `proposal_calendar_revision` | | Con qué se calculó la propuesta |
| `frozen_quote_revision`, `frozen_at` | `bigint`, `timestamptz` | R-117; se llenan una vez |
| `revision` | `bigint` | +1 en cada cambio |

| Columna de `work_commitment_changes` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id`, `work_id` | `uuid` | Llave (`laboratory_id`, `id`) |
| `previous_date`, `new_date`, `proposed_date` | `date` | `previous_date` vacía la primera vez |
| `reason_code` | lista cerrada del sistema (R-236) | Obligatoria si cambia una fecha anterior, si se aparta de la propuesta o si no hay propuesta |
| `reason` | `text` | Hasta 500; obligatoria con `reason_code` = `otro` |
| `actor_id`, `operation_id`, `at` | | FK `operations` |

- `work_admin` tiene disparador: identidad inmutable, revisión +1, congelamiento una sola vez. `work_commitment_changes`
  es inmutable. Escriben `fijarCompromiso` (propuesto), `aprobarOrden` y `actualizarOrden`.
- `order_admin.committed_due_date` pasa a ser la fecha compromiso de la orden: la más tardía de sus trabajos vigentes. La
  escribe el servidor en la misma transacción. Producción, Logística, Equipos, Inteligencia y Dentistas la siguen
  leyendo.
- `produccion.plazos` (días por línea y factor de prioridad) deja de dar la fecha de la captura.

#### Urgencia por trabajo (R-130)

| Tabla | Columna | Tipo | Restricción | Escribe | Por qué |
|---|---|---|---|---|---|
| `work_versions` | `urgency_requested` | `boolean` | Obligatoria | Alta, envío, corrección (también si el laboratorio captura por el dentista); edición del laboratorio antes de producción (R-115) | El dentista marca la urgencia de cada trabajo (C11, DP14) |
| `work_admin` | `urgency_pct` | `numeric(5,2)`, de 0 a 100 con hasta 2 decimales (R-130; DEC-CAP-62) | Sin valor por defecto; sin él no se acepta un trabajo urgente | `fijarUrgencia` (propuesto), solo laboratorio | El laboratorio fija el % (C11) |

- Un % en un trabajo que no está marcado urgente se rechaza (V-088). Al quitar la marca antes de producción, el % ya
  fijado se borra en la misma versión: el recargo desaparece de la nueva cotización y, si después vuelve a ser urgente,
  el laboratorio fija el % otra vez; el % anterior queda en la versión anterior de la cotización (Decisión de David,
  2026-10-05, DEC-CAP-93; R-130). El aviso antes de guardar (V-320) y el valor anterior también en la auditoría son.
- Fijar o cambiar el % deja el evento `urgencia_fijada` y una entrada de auditoría con el valor anterior y el nuevo.
- Un trabajo urgente pasa antes que cualquier trabajo normal: su urgencia viaja con su UP y Producción ordena la fila
  (R-234; DEC-CAP-84). La prioridad de producción de la orden (`order_admin.priority`) es otro dato y no cambia en la
  captura.

#### Calendario laboral (R-124)
- El calendario es un ámbito de configuración (`laboratorio.calendario`, §5.12). Cada propuesta guarda la revisión que
  usó. Hay uno por laboratorio, no por sede. Al cambiar el calendario o los días de un concepto, las fechas compromiso ya
  fijadas no cambian solas: solo se recalculan las propuestas que nadie confirmó (DEC-CAP-56).

---

### 5.10 Elementos enviados, escaneo, pruebas, archivos, instrucciones y notas

#### Elementos enviados (R-132)
- Lo que manda el dentista se guarda aparte de lo cobrable, en una tabla **sin columnas de dinero**. La lista es cerrada
  por tipo de trabajo, con «Otro» como único texto libre. No es material: no entra a la demanda de material ni a
  Inventarios en ninguna forma (R-134).

| Columna de `order_sent_items` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `header_revision` | | FK `order_header_versions`: se versiona con la cabecera |
| `item_no` | `smallint` | Mayor que 0; parte de la llave |
| `kind` | lista cerrada: `catalogo`, `otro` | |
| `item_catalog`, `item_code` | `text` | Solo con `catalogo`; `item_catalog` fijo en `elementos_enviados`; FK al catálogo técnico |
| `label` | `text` | Copia de la etiqueta al guardar; con `otro`, «Otro» |
| `other_text` | `text` | 1 a 100; obligatoria con `otro`, vacía con `catalogo` |

- Llave (`laboratory_id`, `order_id`, `header_revision`, `item_no`). Inmutable. Toda versión nueva de cabecera, también
  las de 036 y 035, copia estas filas en la misma transacción, salvo lo que el comando cambie (§5.3).
- Catálogo técnico nuevo `elementos_enviados`: código, etiqueta y los atributos `tipos_trabajo` (tipos donde se ofrece)
  y `avisar_si_falta_en` (tipos de trabajo en que su falta da un aviso que no bloquea; sin él no hay aviso, R-135).
  El servidor acepta un elemento solo si aplica a algún trabajo de la orden.
- Sin al menos un elemento, un enlace de escaneo vigente (R-149) o un archivo de escaneo, el pedido **no** se envía, ni se
  registra, ni se convierte. No se exige al guardar un borrador ni al publicar un presupuesto: es la lectura de DP28
  de R-133, que confirmó David (2026-10-05, DEC-CAP-82).
- Los elementos son de la orden, no de cada trabajo (Decisión de David, 2026-10-05, DEC-CAP-94). Corregirlos es una
  versión nueva de cabecera, con autor. Después de la recepción del trabajo solo los corrige el laboratorio, a petición
  del dentista, del personal que la clínica designó (las cuentas de personal de esa clínica con acceso a la orden)
  o del administrador de la clínica (R-135); la versión guarda además quién lo pidió y por qué canal
  (catálogo `canales_contacto`), en la tabla siguiente.

**Corrección después de la recepción.** `order_sent_item_corrections` (nueva, de solo alta; nombre propuesto) guarda,
para cada corrección de los elementos enviados después de la recepción (R-135), quién la pidió, por qué canal y quién la
capturó. Va ligada a la versión de cabecera que crea la corrección: una fila por versión.

| Columna de `order_sent_item_corrections` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `header_revision` | | FK `order_header_versions`: la versión de cabecera que crea la corrección |
| `requested_by_kind` | lista cerrada: `dentista`, `usuario_clinica` | Quién la pidió (V-339, V-340) |
| `requested_by_dentist_id` | `uuid` | Obligatoria con `dentista`, vacía con `usuario_clinica`: el dentista de la orden, tenga o no cuenta en el portal |
| `requested_by_user_id`, `requested_by_context_id` | `uuid` | Obligatorias con `usuario_clinica`, vacías con `dentista`: un usuario del portal de la clínica de la orden con contexto `clinic_admin`, o `clinic_staff` con acceso a la orden (V-340) |
| `channel_catalog`, `channel_code` | `text` | Obligatorias; `channel_catalog` fijo en `canales_contacto`; FK al catálogo técnico |
| `note` | `text` | 1 a 500 (V-034) |
| `captured_by`, `context_id`, `operation_id`, `at` | | Quién la capturó en el laboratorio y cuándo (hora del servidor); FK `operations` |

- Llave (`laboratory_id`, `order_id`, `header_revision`). Inmutable. Sin JSON libre. La escribe el comando que corrige
  los elementos enviados después de la recepción, en la misma transacción que la versión de cabecera; antes de la
  recepción no se escribe.

#### Enlace de escaneo (R-149)

| Columna de `order_scan_links` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id` | `uuid` | Llave (`laboratory_id`, `id`); FK `orders` |
| `url` | `text` | 1 a 2,048; `https`; sin usuario, contraseña ni puerto; sin caracteres de control ni invisibles; se guarda exacto |
| `added_by`, `context_id`, `operation_id`, `added_at` | | FK `operations` |
| `withdrawn_at`, `withdrawn_by`, `withdraw_reason` | | Todos o ninguno; motivo 1 a 500; un solo retiro |
| `replaces_link_id` | `uuid` | Opcional; FK compuesta al enlace vigente de la misma orden que reemplaza; un enlace se reemplaza una sola vez (R-246) |

- La orden admite varios enlaces vigentes, cada uno con autor y fecha, pero un segundo enlace solo queda vigente
  si quien lo carga marca «Agregar como enlace adicional»; si no, reemplaza al vigente, que queda en el historial
  (Decisión de David, 2026-10-05, DEC-CAP-85; R-246). Sin tope en el código. Un enlace deja de estar vigente si se
  retira o si otro lo reemplaza (`replaces_link_id`).
  Agregar o retirar no cambia la versión de la orden: queda en la bitácora (`enlace_agregado`, `enlace_retirado`).
  Cuenta como elemento enviado (DP28) y llega a producción.
- El servidor vuelve a validar el enlace al mostrarlo.
- Escriben `agregarEnlaceEscaneo` y `retirarEnlaceEscaneo` (propuestos), también desde el portal.
  `agregarEnlaceEscaneo` lleva el enlace que reemplaza o la marca «Agregar como enlace adicional» (R-246).

#### Pruebas (R-139)
- Las pruebas son parte de la orden y de un trabajo. **Ninguna** se cobra ni mueve la fecha compromiso. Pueden ir una
  tras otra o en paralelo: el sistema no impone orden (R-138).
- Catálogo técnico nuevo `pruebas`: cada prueba es un nombre de texto libre que escribe el laboratorio (la etiqueta del
  catálogo técnico, 1 a 160) con el atributo `tipos_trabajo`; el sistema no trae lista ni códigos de pruebas (Decisión
  de David, 2026-10-05, DEC-CAP-91). El código que exige el catálogo técnico es interno: lo genera el servidor y nadie
  lo ve ni lo teclea. El concepto propone su plan (`suggested_proof_codes`, R-136). Como no es un concepto, una
  prueba no puede tener precio.
- Ámbito `ordenes.pruebas` (§5.12): si el plan admite «Otro» y el máximo de pruebas por trabajo, sin valores de
  fábrica (DEC-CAP-91). El máximo cuenta las pruebas del trabajo que no están canceladas; sin máximo configurado no
  hay tope. Si se configura, no puede ser menor que 2: la prueba de resina se repite dos o más veces (CAP-02,
  laboratorio 2026-11-09); guardar 1 responde 422.

| Columna de `order_proofs` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id`, `work_id` | `uuid` | Llave (`laboratory_id`, `id`); FK `works` de la orden |
| `kind` | lista cerrada: `catalogo`, `otro` | `otro` solo si el laboratorio lo admite (`ordenes.pruebas`, DEC-CAP-91) |
| `proof_catalog`, `proof_code` | `text` | Solo con `catalogo`; `proof_catalog` fijo en `pruebas`; FK al catálogo técnico |
| `other_text` | `text` | 1 a 100; obligatoria con `otro`, vacía con `catalogo` |
| `name` | `text` | Copia del nombre al crear; con `otro`, «Otro» |
| `plan_order` | `smallint` | Mayor que 0; orden de presentación del plan; no impone secuencia |
| `created_by`, `context_id`, `operation_id`, `at` | | FK `operations`; la creación es el estado «creada» |

| Columna de `order_proof_events` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `proof_id`, `seq` | | Llave (`laboratory_id`, `id`); (`proof_id`, `seq`) único |
| `kind` | lista cerrada: `enviada`, `de_regreso`, `aprobada`, `requiere_ajuste`, `cancelada`, `cerrada_por_cancelacion` | Transiciones por actor, repetidas por disparador; `cerrada_por_cancelacion` solo la escribe el comando que cancela la orden |
| `attempt` | `integer` | Mayor que 0; sube al reenviar tras un ajuste |
| `note` | `text` | 1 a 500; obligatoria con `requiere_ajuste` y con `cancelada` (motivo del cambio de plan) |
| `channel_kind`, `channel_catalog`, `channel_code` | | `portal` cuando el dentista actúa en el portal; `laboratorio` cuando el laboratorio captura, con el canal del catálogo técnico `canales_contacto` |
| `actor_id`, `on_behalf_dentist_id`, `context_id`, `operation_id`, `at` | | `on_behalf_dentist_id` cuando el laboratorio captura la respuesta de un dentista sin cuenta activa en el portal (DEC-CAP-47); `actor_id` es quien la captura y `at`, cuándo. Si el dentista tiene cuenta activa, el servidor lo rechaza (V-335) |

- Ambas inmutables. El estado de cada prueba es su último evento. Ninguna tiene columnas de dinero ni de fecha
  compromiso. Con `enviada` y `de_regreso` se mide aparte el tiempo con el dentista y el tiempo en el laboratorio.
- El plan **no** tiene versiones: el plan vigente de un trabajo es el conjunto de sus pruebas no canceladas, en su
  `plan_order`. Cambiar el plan es crear pruebas nuevas (fila en `order_proofs`) o cancelar las que sobran (evento
  `cancelada` con su motivo en `note`). Un paso ya enviado no se borra, se cancela con un evento (R-137). El plan
  anterior se lee de los eventos: qué pruebas existían y cuáles estaban canceladas en cada momento.

#### Archivos de la orden (R-144)
- Se reutiliza `attachments` con la entidad `orden`; también un borrador recibe archivos antes de enviarse. Cambia (se
  pide al núcleo de Archivos, §14.6):
  - **Tamaño:** cada archivo de escaneo (STL, PLY o DICOM) admite hasta 70 MiB (73,400,320 bytes); el laboratorio
    puede fijar menos en `archivos.politica` (DEC-CAP-61). Suben el máximo del CHECK de `byte_size`, el del
    servidor, el del esquema de `archivos.politica`, el del formulario y la semilla.
  - **Orientación y metadatos:** la imagen se guarda y se muestra con su orientación. Al subir una foto se limpian sus
    metadatos (EXIF, ubicación) aplicando antes la orientación, y se guarda solo la versión limpia y su huella
    (DEC-CAP-43). Ninguna foto queda girada.
  - **Portal:** la clínica y el dentista suben y leen archivos de sus órdenes, autorizados por su contexto.
  - **Lado:** columna `uploader_side` (lista cerrada: `clinica`, `laboratorio`), obligatoria en filas nuevas de la
    entidad `orden`.
  - **Clase compartida con la clínica:** `visibility` admite `compartida` (la ven el laboratorio y la clínica). `interna`
    nunca sale al portal; `comercial`, solo a quien ve importes. Las filas de hoy conservan su clase hasta que el
    laboratorio las reclasifique (CLI-03).
  - **Reclasificar:** el laboratorio reclasifica un archivo, viejo o nuevo, para que salga al portal (de interno o
    comercial a compartido) o al revés, con motivo de 1 a 500 caracteres; la clínica nunca reclasifica (Decisión de
    David, 2026-10-05, CLI-03). `attachments.visibility` es inmutable (`guard_attachment`), así que reclasificar no es un UPDATE: va en la tabla de solo alta
    `attachment_visibility_changes` (`attachment_id`, clase anterior, clase nueva, motivo 1 a 500, actor, contexto,
    operación, fecha), con el permiso `ordenes.gestionar`. La clase vigente es la del último cambio o, sin cambios,
    la de `attachments.visibility`.
  - **Categoría:** `escaneo` para los escaneos.
  - **Restauración:** tabla nueva `attachment_withdrawals` (`attachment_id`, `kind` = `retiro` o `restauracion`, motivo
    1 a 500, actor, operación, fecha), inmutable. Una sola fuente de verdad por fila: las filas nuevas **nunca** escriben
    `withdrawn_*`. El estado vigente es el último evento de `attachment_withdrawals`; en una fila vieja sin eventos, lo
    dicen sus `withdrawn_*` de hoy. Retirar o restaurar una fila vieja ya retirada escribe un evento y desde entonces
    manda el evento.
  - **Tope por orden:** se cuenta bajo bloqueo de la orden, en la misma transacción que la subida.
- En una orden cerrada no se sube, retira ni restaura nada (R-185).

#### Impresiones y descargas (R-189)
- Se registran las impresiones y las descargas del detalle clínico, de la hoja de producción y de los archivos de la
  orden: quién, cuándo, qué orden y qué salió (Decisión de David, 2026-10-05, CLI-04). No se registra cada vez que
  alguien abre la pantalla.
- Tabla nueva de solo alta (nombre propuesto `order_output_log`): `order_id`; `kind` (`impresion` o `descarga`);
  `subject` (`detalle_clinico`, `hoja_produccion` o `archivo`); `work_ids` o `attachment_id`, según lo que salió;
  `order_revision`; actor y contexto; fecha con la hora del servidor. La escribe el servidor al entregar la impresión o
  la descarga.
- Se consulta desde la historia de la orden. La exportación a exocad ya queda en `order_exports` (§5.11) y no se
  repite aquí.

#### Instrucciones (R-36)
- Las instrucciones de la orden (`order_header_versions.instructions`) y las de cada trabajo
  (`work_versions.instructions`) tienen de 0 a 10,000 caracteres, con CHECK también en la base. Cambian con versión nueva
  y motivo, y las ve la clínica.
- Con el trabajo ya en producción se cambian con motivo (R-175), y producción aplica el cambio desde el siguiente paso no
  iniciado, con revisión del laboratorio y aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05).

#### Notas internas (R-38)
- `order_notes` no cambia (1 a 4,000). El servidor **nunca** las entrega al portal.

#### Chat de la orden (R-238 a R-240)

| Columna de `order_messages` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id` | `uuid` | Llave (`laboratory_id`, `id`); FK `orders` |
| `seq` | `integer` | Mayor que 0; (`order_id`, `seq`) único: orden del hilo |
| `side` | lista cerrada: `clinica`, `laboratorio` | La pone el servidor según la sesión |
| `author_id`, `context_id`, `operation_id`, `at` | | FK `operations`; `context_id` cuando escribe un usuario del portal |
| `author_name`, `author_role` | `text` | Copia del nombre y del papel del autor al escribir (R-239) |
| `body` | `text` | 1 a 2,000 después de quitar los espacios de los extremos; CHECK también en la base |

| Columna de `order_message_reads` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `user_id` | `uuid` | Llave (`laboratory_id`, `order_id`, `user_id`) |
| `last_read_seq` | `integer` | Último mensaje que esa persona leyó; solo sube |
| `revision`, `read_at` | | `revision` sube exactamente 1 en cada cambio (R-213) |

- `order_messages` es de solo alta: un disparador prohíbe UPDATE y DELETE (`immutable_record`, R-213). No tiene
  columnas de dinero. Todas las llaves llevan `laboratory_id` (R-07).
- La marca de leído es de cada persona, no de su lado (R-240). el modelo de la marca.
- En un borrador no hay chat (409 `TRANSICION_INVALIDA`); en una orden cerrada, 409 `ORDEN_CERRADA` (R-185).
- Escriben `escribirMensaje` y `marcarMensajesLeidos` (propuestos), desde el laboratorio y desde el portal. Cada
  mensaje escribe el evento `mensaje_enviado`, sin el texto (R-240).

#### Límites de longitud (R-220)

| Campo | Dónde | Límite |
|---|---|---|
| Paciente | `order_header_versions.patient_reference` | 1 a 300 |
| Instrucciones | `order_header_versions.instructions`, `work_versions.instructions` | 10,000 |
| Descripción del trabajo | `work_versions.description` | 0 a 10,000 |
| Datos clínicos de texto de un trabajo (por ejemplo, la nota de espacio interoclusal estrecho de la guarda) | `work_versions.details` | 0 a 10,000 |
| Notas internas | `order_notes.body` | 1 a 4,000 |
| Motivos y notas | `reason_text` de `order_state_changes`, `order_reviews` y `order_repetitions`; `reason` de `work_commitment_changes`, `order_quotes` y `order_change_requests`; `decision_reason`; `line_discount_reason`; `adjustment_reason`; `zero_reason`; `mark_text`; `note` de las pruebas; motivos de `order_scan_links` y `attachment_withdrawals`; `removed_reason`; `order_header_changes.reason`; `works.retire_reason`; motivo de `corregirOrden` | 1 a 500 (el texto de una cancelación, 0 a 500; el de `line_discount_reason` y el `reason` de `work_commitment_changes`, 0 a 500, y 1 a 500 con «Otro»: R-236) |
| Nombre de archivo | `attachments.file_name` | 1 a 200 |
| Folio externo | Retirado (DEC-CAP-81): no hay folio externo; `origin_reference` deja de usarse para esto | — |
| Texto de «Otro» | `order_sent_items.other_text`; el «Otro» de colores (R-58), de las opciones de la guarda (R-84) y de cualquier otra lista con «Otro» | 1 a 100 |
| Enlace de escaneo | `order_scan_links.url` | 1 a 2,048 |
| Mensaje del chat | `order_messages.body` | 1 a 2,000 (Decisión de David, 2026-10-05, DEC-CAP-44; R-239; V-342) |

- Las observaciones de una devolución (`order_reviews.observations`, 1 a 4,000) no están en DP25; se conservan
  (Decisión de David, 2026-10-05, DEC-CAP-96).

---

### 5.11 Caso agrupado, repetición, duplicados y exportación a exocad

#### Agrupador de órdenes del mismo paciente (R-208)
- Un caso puede ser una orden con varios trabajos (ya existe: `works`) o un grupo de órdenes del mismo paciente. El grupo
  **no** copia datos: solo une órdenes.

| Columna de `order_groups` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `group_number` | `uuid`, `bigint` (identidad) | Llave (`laboratory_id`, `id`); número para mostrar |
| `customer_id`, `patient_match_key` | `uuid`, `text` | Cliente y llave de paciente del grupo |
| `created_by`, `operation_id`, `at` | | FK `operations` |

| Columna de `order_group_members` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `group_id`, `order_id` | `uuid` | Llave (`laboratory_id`, `id`); FK `order_groups` y `orders` |
| `action` | lista cerrada: `agregar`, `quitar` | |
| `removed_reason` | `text` | 1 a 500; obligatoria con `quitar` |
| `actor_id`, `operation_id`, `at` | | FK `operations` |

- Solo se agregan registros: la pertenencia vigente es el último registro de cada orden. Una orden está en un solo
  grupo vigente (lo comprueba un disparador). El servidor exige el mismo cliente y la misma llave de paciente que el
  grupo. Escriben `agruparOrdenes` y `quitarDeGrupo` (propuestos); eventos `orden_agrupada` y `orden_desagrupada`.

#### Orden de repetición (R-202)
- La repetición es una orden nueva, con su folio de la serie normal, que **referencia** la original (visible) y los
  trabajos que se repiten: solo trabajos entregados y nunca de una orden cancelada (DEC-CAP-48 a, b y d). La
  inicia el laboratorio, lleva un motivo de catálogo y se cobra según el trato de cobro del motivo. No hay plazo después
  de la entrega.
- **Dónde vive cada cosa:** la lista de motivos es el catálogo técnico `motivos_repeticion` (código estable, etiqueta,
  baja lógica, como los demás motivos). El trato de cobro de cada motivo es política: vive en el ámbito
  `ordenes.repeticion` (R-05), versionado y sin valores por defecto. Un motivo sin trato configurado responde 409
  `CONFIGURACION_PENDIENTE` (V-284).

| Columna de `order_repetitions` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id` | `uuid` | La repetición; llave (`laboratory_id`, `order_id`); FK `orders` |
| `original_order_id` | `uuid` | FK `orders`, distinta de la repetición |
| `reason_catalog`, `reason_code` | `text` | `reason_catalog` fijo en `motivos_repeticion`; FK al catálogo técnico |
| `reason_label` | `text` | Copia de la etiqueta |
| `reason_text` | `text` | Hasta 500; opcional |
| `charge_treatment` | lista cerrada: `cobro_completo`, `sin_cargo`, `descuento` | Copiado de `ordenes.repeticion` |
| `discount_pct` | `numeric(7,4)` | Mayor que 0 y hasta 100; solo con `descuento` |
| `settings_revision` | `bigint` | Revisión de `ordenes.repeticion` usada |
| `nonconformity_id`, `rework_id` | `uuid` | Opcionales; deben ser de la original (enlace con Calidad); la no conformidad de un trabajo entregado se liga a ese trabajo, no a una UP activa (DEC-CAP-54). Una FK compuesta con `original_order_id` necesita `UNIQUE(laboratory_id, order_id, id)` en `nonconformities` y `reworks`, que se pide a Calidad (§14.5). Mientras no exista, la FK es (`laboratory_id`, id) y un disparador de restricción comprueba que la fila es de la original |
| `created_by`, `context_id`, `operation_id`, `at` | | Contexto del laboratorio |

| Columna de `order_repetition_works` (nueva) | Tipo | Restricción |
|---|---|---|
| `order_id`, `original_order_id`, `original_work_id` | `uuid` | Llave (`laboratory_id`, `order_id`, `original_work_id`); FK `order_repetitions`; FK `works` (`laboratory_id`, `original_order_id`, `original_work_id`): el trabajo es de la original |

- Ambas inmutables. La repetición es del mismo laboratorio, cliente y paciente (misma llave, R-34) que la original.
  Su cotización aplica el trato a cada línea (`repetition_*` en R-114), visible: «Repetición de #folio · motivo ·
  trato». Una repetición «sin cargo» tiene total 0 explicado, nunca un 0 silencioso.
- La original no cambia: su historia muestra la repetición leyendo el vínculo. Una repetición nunca se bloquea como
  duplicado de su original (R-209).
- Los archivos y enlaces de escaneo de la original no se copian: la repetición los muestra leyendo el vínculo
  (DEC-CAP-48 i).

#### Duplicados (R-209)
- **Llave:** mismo laboratorio, mismo dentista solicitante, misma llave de paciente (R-34), mismo tipo de trabajo y
  mismos dientes (o mismos conceptos en los trabajos sin dientes); en guardas, también la arcada. **Ventana:** la de
  `ordenes.duplicados`, medida en la zona horaria del laboratorio.
- **Serialización:** la comprobación corre bajo un bloqueo transaccional por (laboratorio, dentista solicitante, llave de
  paciente), tomado antes de leer las candidatas y en la misma transacción que el envío, el registro, la conversión o la
  aceptación. Así dos envíos concurrentes del mismo trabajo (uno del portal y otro del laboratorio) no pasan los dos: el
  segundo espera al primero y lo encuentra.
- **Cuándo se revisa:** al registrar, enviar, convertir un presupuesto, aceptar, crear una repetición y editar un dato
  de la llave. Si coincide, responde 409 y **no** guarda. El rechazo queda en `operations` y en la auditoría de la orden
  que ya existía (`duplicado_bloqueado`).
- **Qué cuenta:** pedidos enviados o registrados y presupuestos publicados. **No** cuentan los borradores privados, las
  órdenes canceladas, los trabajos de la misma orden ni la original de una repetición declarada. Las archivadas sí cuentan: archivar es solo una vista (DEC-CAP-52 b).
- **Instante de cada candidata:** el momento en que dejó de ser privada (`order_admin.published_at` o
  `orders.submitted_at`); la ventana se cuenta hacia atrás desde el comando. Con borradores, «creada» y «enviada» son
  instantes distintos: cuenta el envío, el registro o la publicación (Decisión de David, 2026-10-05, DEC-CAP-52 g).
- No hace falta tabla nueva: la llave sale de `order_header_versions` y `work_lines`; el índice de R-34 la sirve.

#### Exportación a exocad (R-150)
- Exportar la orden a exocad (`.dentalProject`) es función de la captura. Cada exportación queda registrada con el
  archivo generado.

| Columna de `order_exports` (nueva) | Tipo | Restricción |
|---|---|---|
| `id`, `order_id` | `uuid` | Llave (`laboratory_id`, `id`) |
| `order_revision` | `bigint` | Versión exportada |
| `format`, `format_version` | lista cerrada (`exocad_dentalproject`), `text` | |
| `attachment_id`, `sha256` | | FK `attachments`: el archivo generado |
| `settings_revision` | `bigint` | Revisión de `exocad.exportacion` usada |
| `created_by`, `operation_id`, `at` | | FK `operations` |

| Columna de `order_export_works` (nueva) | Tipo | Restricción |
|---|---|---|
| `export_id`, `order_id`, `work_id`, `work_revision` | `uuid`, `uuid`, `uuid`, `bigint` | Llave (`laboratory_id`, `export_id`, `work_id`); FK `order_exports`; FK compuesta (`laboratory_id`, `order_id`, `work_id`) → `works(laboratory_id, order_id, id)`: el trabajo es de la orden exportada (R-07) |

- Inmutables. Los trabajos exportados van en la tabla hija, no en un arreglo, para que cada uno tenga su FK. El archivo se arma con la versión exportada: dientes, papeles, material, tipo de póntico y de pilar,
  conectores, implante y color. La configuración exocad del laboratorio vive en el ámbito `exocad.exportacion`
  (R-05); `settings_revision` guarda la revisión usada.
- El archivo generado es un adjunto interno de la orden (`attachments`, clase `interna`, categoría `exportacion`).
- Pruebas por hacer, como las aprobó David el 2026-10-05: que exocad abra el archivo generado y confirmar la regla de
  `MesialConnector` con un puente posterior real (DEC-CAP-58 y DEC-CAP-59). Exporta solo personal del laboratorio que lee el detalle clínico (R-24;
  DEC-CAP-101) y además tiene el permiso de exportación `ordenes.exportar` (DEC-CAP-45; A10). Mientras no pasen las dos pruebas, nada se presenta como terminado y
  las estructuras no se exportan (DEC-CAP-108; R-157). Administración registra las pruebas en el sistema (decisión 32 de cierre, David 2026-10-21); las estructuras se liberan con las dos aprobadas y la regla de `MesialConnector` programada con el puente real (decisión 30).

---

### 5.12 Configuración versionada y catálogos técnicos de la captura

#### Ámbitos de `settings_versions` que usa la captura (R-05)
- Cada ámbito se guarda con motivo y revisión esperada (`guardarConfiguracion`). Sin versión vigente, el comando que lo
  necesita responde 409 `CONFIGURACION_PENDIENTE`. **Ninguno** trae valores en el código; la semilla de ensayo puede
  cargar valores marcados «(ejemplo)».

| Ámbito | Contenido | Escribe | Lo usa | Sin configuración |
|---|---|---|---|---|
| `ordenes.duplicados` (nuevo) | Ventana: valor entero mayor que 0 y unidad (`horas`, `dias_calendario` o `dias_habiles`), que elige el laboratorio (DEC-CAP-52 a) | `configuracion.gestionar` | Registrar, enviar, convertir, aceptar, repetir y editar la llave (R-209) | 409 en esos comandos |
| `captura.cantidades` (nuevo) | Tope de cantidad por línea: entero mayor que 0; opcional (DEC-CAP-97) | `configuracion.gestionar` | Validar la cantidad que se teclea en cada línea (R-248) | Sin tope: solo el formato (R-222); no responde 409 |
| `laboratorio.calendario` (nuevo) | Días laborables de la semana; días no laborables con fecha y descripción (hasta 120); días abiertos extraordinarios; vigencia de cada cambio | `configuracion.gestionar`, `produccion.configurar` | Propuesta de fecha (R-124 y R-126) | 409 `CONFIGURACION_PENDIENTE` al proponer la fecha y al aceptar (R-124; V-060) |
| `comercial.descuento_dentista` (nuevo) | `activo`; `aplica_sobre_precio_especial`; tope en porcentaje | `configuracion.gestionar`, `finanzas.configurar` | Cotizar (R-107 y R-108) | 409 al cotizar **Retirado (C5, PR #135, David 2026-11-09): el ámbito ya no existe.** |
| `ordenes.repeticion` (nuevo) | Por cada código de `motivos_repeticion`: trato de cobro (`cobro_completo`, `sin_cargo` o `descuento`) y su % si es descuento | `configuracion.gestionar`, `finanzas.configurar` | Crear la repetición y cotizarla (R-202) | 409 al crear una repetición con un motivo sin trato |
| `ordenes.presupuestos` (nuevo) | Vigencia del presupuesto: número entero de días mayor que 0, en días calendario de la zona del laboratorio, desde la publicación | `configuracion.gestionar` | Publicar presupuesto (R-165) | 409 al publicar (V-312) |
| `captura.removible` (nuevo) | Si se muestra el aviso clínico de la unilateral | `configuracion.gestionar` | Captura del removible (R-75) | Sin valor no frena el guardado: la captura muestra un aviso muy visible de que el laboratorio no lo ha llenado (R-79; decisión 13 de cierre, David 2026-10-21) |
| `ordenes.pruebas` (nuevo) | Si el plan de pruebas admite «Otro» (sí o no) y el máximo de pruebas por trabajo (entero de 2 en adelante, CAP-02 2026-11-09) o sin máximo. Sin valores de fábrica (DEC-CAP-91) | `configuracion.gestionar` | Planear pruebas (R-136) | «Otro»: 409 al agregarlo. Máximo: sin tope |
| `exocad.exportacion` (nuevo; lo define R-156) | Nombre del paciente o folio de la orden en el archivo (DEC-CAP-45); `WorkParams` y su SHA, solo si la prueba de apertura lo exige (DEC-CAP-57); datos de la instalación; par de material por material; `ImplantType` por retención | `configuracion.gestionar` | Exportar (R-150) | 409 al exportar |
| `comercial.precios` (existe, cambia) | `precio_por_segmento` se retira (C1, David 2026-11-09); `redondeo` del total deja de aplicarse en la captura | igual | Cotizar (R-111) | Sin 409 por ese dato |
| `archivos.politica` (existe, cambia) | Máximo de STL, PLY y DICOM hasta 70 MiB; el laboratorio puede fijar menos (DEC-CAP-61) | igual | Subir archivos (R-144) | igual |
| `ordenes.folio` (existe, cambia) | Prefijo y relleno del folio. Un prefijo fuera de `^[A-Za-z0-9-]{0,10}$` o un relleno fuera de 1 a 10 se **rechazan al guardar la configuración** (422), no se corrigen al usarlos | igual | Folio (R-35) | 409 `CONFIGURACION_PENDIENTE` al publicar, enviar o registrar. (R-05, R-222) |
| `clientes.estados` (existe, cambia) | Qué estado del cliente bloquea la aceptación | igual | Aceptar (R-171) | 409 `CONFIGURACION_PENDIENTE` al aceptar, igual que con `finanzas.credito` |
| `produccion.plazos` (existe) | Deja de dar la fecha compromiso de la captura (R-127) | — | Producción | — |
| `clientes.independientes` (existe, cambia) | `permitir_independientes`: apagada, el laboratorio no da de alta dentistas independientes como clientes. `portal_independientes`: apagada, sus dentistas independientes no tienen cuenta en el portal y el laboratorio captura sus pedidos (DEC-CAP-40; DEN-05). Sin valor de fábrica (R-05) | igual | Alta de un dentista independiente como cliente y de su usuario del portal (R-28, R-229; V-314, V-317) | Sin valor de fábrica: el laboratorio las elige (R-05) |
| `clientes.matriz` (existe, cambia) | `matriz_aprueba_ordenes` se retira, igual que la política por clínica «La clínica aprueba sus pedidos» que la sustituía (decisión de David, 2026-11-09, CAP-12); `activar_matriz` se quita de la pantalla (DEC-CAP-40) | — | — | — |

#### Catálogos técnicos nuevos (R-08)

| `catalog_key` | Qué lista | Atributos | Lo usa |
|---|---|---|---|
| `elementos_enviados` | Lo que manda el dentista | `tipos_trabajo`; `avisar_si_falta_en` | R-132 |
| `pruebas` | Pasos de prueba: un nombre de texto libre que escribe el laboratorio; el código es interno; sin lista inicial de fábrica (DEC-CAP-91) | `tipos_trabajo` | R-136 y R-139 |
| `canales_contacto` | Por dónde respondió un dentista sin cuenta activa en el portal (DEC-CAP-47) y por dónde se pidió corregir los elementos enviados después de la recepción | — | R-135, R-139 y R-140 |
| `motivos_repeticion` | Motivos de repetición | `causa`: laboratorio, clínica o paciente, obligatoria (DEC-CAP-48 g; el nombre del atributo es); el trato de cobro no va aquí: está en `ordenes.repeticion` | R-199 y R-202 |
| `motivos_cancelacion` | Motivos de cancelación | `exige_orden_relacionada` (verdadero o falso, obligatorio) | R-191 |
| `motivos_correccion_estado` | Motivos para descancelar, reabrir la revisión o anular una devolución, y para deshacer el retiro de un trabajo | — | R-170, R-191, R-192, R-197 y R-199 |
| `implante_sistemas`, `implante_conexiones` | Sistemas de implante y sus conexiones o plataformas | La conexión lleva su sistema | R-40 |
| `guarda_esquemas`, `guarda_bordes`, `guarda_ganchos`, `guarda_niveles` | Opciones de los datos clínicos de la guarda, con «Otro» | — | R-82 |
| `colores` (existe) | Guías y tonos; las guías verificadas pasan a ser datos | — | R-42 |

- Cada catálogo se declara en `CATALOGOS` con quién lo lee y quién lo
  escribe. **Ninguno** se siembra con valores reales; la plantilla de ejemplo, si existe, se marca «(ejemplo)».

---

### 5.13 Audiencia de cada dato

#### Qué ve cada actor (R-19)
- El servidor arma cada respuesta por audiencia. La pantalla solo oculta; la regla vive en el servidor.

| Dato | Clase | Laboratorio | Administrador de la clínica | Dentista y personal de la clínica | Dentista independiente |
|---|---|---|---|---|---|
| Precios, importes, descuentos, recargo, total y origen del precio | Comercial | Con `ordenes.economia` o `finanzas.leer` | Sí, la cotización vigente de la orden: la que aceptó al capturar (R-233) o la que guardó el laboratorio | No, salvo en el presupuesto si la política de la clínica lo permite (R-231) | Igual que el administrador de la clínica |
| Vista previa de la cotización mientras se captura | Comercial | Quien cotiza, con economía | Sí: el precio del laboratorio de cada renglón (R-22) | No | Sí: el precio del laboratorio de cada renglón (R-22) |
| Cuentas (saldos) de los dentistas de la clínica | Comercial | Con economía | Sí, si su política muestra «Estado de cuenta» (R-229) | No | Solo la suya |
| Notas internas; archivos con visibilidad `interna`; borradores del laboratorio; auditoría | Interna | Sí | No | No | No |
| Directorio de dentistas y clientes del laboratorio | Interna | Sí | Solo los de su clínica | Solo los de su clínica | No |
| Paciente, trabajos, dientes, elementos, pruebas, fechas, estados, instrucciones, archivos `compartida` | Compartida | Sí, con el detalle clínico: igual que el dentista (R-24) | Sí, con el detalle clínico (DEC-CAP-65) | El dentista, sus órdenes; el personal, las que alcanza (DEC-CAP-39); los dos con el detalle clínico (DEC-CAP-65) | Sí |
| Eventos de la orden (`order_events`) | Según `portal_audience` | Todos | `clinica` y `clinica_importes` | Solo `clinica`; con la casilla «Mis dentistas ven los precios» encendida (R-231), también `clinica_importes` | `clinica` y `clinica_importes` |
| Mensajes del chat de la orden (R-238) | Compartida | Quien ve la orden | Sí, en las órdenes que alcanza | El dentista, sus órdenes; el personal, las que alcanza | Sí |
| Archivo de la orden (marca de vista) | De cada usuario | Solo la propia | Solo la propia | Solo la propia | Solo la propia |
| Registro de impresiones y descargas (R-189) | Interna | Con `ordenes.leer`, en la historia de la orden | No | No | No |

---

### 5.14 Interfaz con otros módulos

#### Lo que la captura entrega y lo que no toca (R-02)

| Módulo | Qué toma de la captura | Qué cambia con esta SPEC | Qué no decide la captura |
|---|---|---|---|
| Inventarios (migraciones 040–045, de otra sesión del 2026-10-04) | La identidad de `works` (`laboratory_id`, `order_id`, `id`); `works.work_revision` (el consumo la sella:; la diferencia aceptada también:); `reworks` (inutilización:); la receta por versión del concepto principal; y el evento `orden_enviada` esquema 2, cuyo contrato es `src/contracts/inventory-surtido.contract.md` §1. El estimado de cada línea sale del último `orden_enviada` completo del trabajo | Nada de eso cambia de significado. Lo que envía la clínica (R-132 a R-134) no fluye a Inventarios: el laboratorio nunca custodia material de clientes (045; ERP-PENDIENTES §11.14). El evento nace al aceptar el pedido (también con «Registrar y aceptar» y «Aceptar y pasar a producción»), no al guardar un borrador, al cotizar ni al enviar (Decisión de David, 2026-10-05, DEC-CAP-38). Una versión nueva de una orden aceptada que cambia producto o cantidad de un trabajo emite un `orden_enviada` nuevo y completo. Cancelar emite `orden_cancelada`: se liberan las reservas pendientes y el material entregado sigue INV-10 (DEC-CAP-37). Descancelar emite `orden_descancelada`. Reabrir la revisión de una orden aceptada emite `orden_reabierta`, con el que la captura avisa a Inventarios que la demanda de esa orden deja de valer; Inventarios decide qué hace con sus reservas, como al cancelar, y la nueva aceptación vuelve a emitir la demanda (R-198; DEC-CAP-38) | Cuándo nace la reserva (D1) y qué pasa con reservas y material entregado al descancelar (D2), ya creadas en Inventarios (§14.0); qué hace con sus reservas cuando se reabre la revisión; la versión nueva del esquema del evento con la que la demanda de un trabajo sumará también la receta del concepto de material de sus líneas: la acuerda Inventarios; mientras tanto la demanda no cambia (Decisión de David, 2026-10-05, DEC-CAP-88) |
| Producción | Una UP por trabajo; ruta del concepto principal; `order_admin.committed_due_date` (ahora la más tardía de los trabajos) y `priority` | La primera incorporación congela la cotización de toda la orden (R-117); desde la primera incorporación no se agregan trabajos (R-175). Cancelar en producción cierra cada UP con un evento propio, no como entregada (R-195; DEC-CAP-37). La urgencia de cada trabajo viaja con su UP: un trabajo urgente pasa antes que cualquier trabajo normal (R-234; DEC-CAP-84) | El orden de la fila, que aplica Producción (R-234); el destajo de las visitas hechas en una UP cancelada (DEC-3, ya creada en Destajo: §14.0); aplicar un cambio desde el siguiente paso no iniciado con aviso a la estación (ORD-02, §14.12) |
| Cobranza | Importe de la orden; cancelada sin importe (DP7) | El importe se fija y el cargo único nace al pasar a producción; aceptar no crea cargo (DP22; DEC-CAP-36) | Reembolso o saldo a favor de una cancelada con pagos (DP7) |
| Finanzas (rentabilidad), Inteligencia, Producción, Dentistas y el tablero | Leen `order_price_lines` como una línea por trabajo | Deben leer el total del trabajo en `order_quote_works` (R-108) de su cotización congelada, o de la vigente si aún no se congela | — |
| Calidad | `reworks`, `nonconformities` | La repetición puede referenciar un retrabajo o una no conformidad; Calidad registra la no conformidad posterior a la entrega, ligada al trabajo original y no a una UP activa (DEC-CAP-54) | Medir repeticiones y retrabajos por separado (R-205); la estación de origen del defecto (CAL-01) |
| Avisos (núcleo) | `notifications` | Audiencia del portal: cliente, tipos de contexto (administrador, dentista, personal) y si exige ver importes, en lugar del permiso (R-216; §9.4, adición 11) | La forma final la decide el dueño del núcleo |
| Tablero, Logística, Equipos, Inteligencia, Dentistas | Órdenes y su compromiso | Deben excluir borradores y canceladas con filtro explícito | — |
| Archivos (módulo compartido) | `attachments` | 70 MiB en escaneos (DEC-CAP-61), orientación y limpieza de metadatos (DEC-CAP-43), lado, clase `compartida`, subida desde el portal, restauración y reclasificación de la visibilidad por el laboratorio, con motivo, en `attachment_visibility_changes` (R-144; R-145 a R-148; CLI-03, decidida por David el 2026-10-05) | — |

- `work_assignments` es un marcador del entorno de ensayo; la captura no lo usa. Retirarlo o dejarlo es decisión técnica.
- La siguiente migración libre es la 046. Las tablas nuevas deben pasar `esquema-integridad.test.js` (R-07).

---

### 5.15 Resumen de adiciones

Retirada el 2026-12-04: era historial.

## 6. Reglas (R-01…)

Las 243 reglas del módulo, agrupadas por tema: R-01 a R-228 y R-212b, agregada en la revisión final, más las 14 que
agregaron las decisiones de David del 2026-10-05 (R-229 a R-231, R-233 a R-240, R-246, R-248 y R-250; R-233, con su
segunda ronda; los números R-232, R-241 a R-245, R-247 y R-249 no se usan). Cada una dice lo que el sistema debe o no debe hacer, de dónde sale,
su marca y las correcciones que cumple. Las demás secciones las citan por su número; cuando repiten un enunciado (§5,
§8, §9 y §10) es solo para dar contexto, y manda el de esta sección.

| Tema | Reglas |
|---|---|
| 6.1 Actores y acceso | R-01 a R-28, R-229 y R-230 |
| 6.2 Datos de la orden y paciente | R-29 a R-38 |
| 6.3 Odontograma | R-39 a R-58 |
| 6.4 Tipos de trabajo | R-59 a R-89 y R-250 |
| 6.5 Precio | R-90 a R-120, R-233 y R-235 |
| 6.6 Fechas y urgencia | R-121 a R-131, R-234, R-236 y R-237 |
| 6.7 Elementos enviados y pruebas | R-132 a R-143 |
| 6.8 Archivos y exocad | R-144 a R-158 y R-246 |
| 6.9 Estados, edición y versiones | R-159 a R-190 y R-231 |
| 6.10 Cancelación, archivo, repetición, caso y duplicados | R-191 a R-212 y R-212b |
| 6.11 Bitácora y chat de la orden | R-213 a R-216; R-238 a R-240 |
| 6.12 Validaciones y límites | R-217 a R-228 y R-248 |

Donde dos secciones proponían la misma regla, quedó una sola con todos sus orígenes. Donde se contradecían y ninguna
decisión de David lo resolvía, la regla quedó con la lectura más prudente y la diferencia fue una ficha de §15
(DEC-CAP-49 g, DEC-CAP-78, DEC-CAP-87, DEC-CAP-107 y DEC-CAP-108). David las decidió el 2026-10-05: ya no son
diferencias abiertas.

### 6.1 Actores y acceso

#### 6.1.1 Alcance y principios que valen para todo

##### R-01 · Qué cubre el módulo

La captura de orden debe cubrir los 21 temas de §1.2, del alta a la repetición y el chat de la orden, en el laboratorio y
en el portal. Ningún tema de §1.2 se deja a otro módulo.

- **Origen:** Decisión de David (2026-10-04), alcance de la captura. Decisión de David (2026-10-05, DEC-CAP-44): el chat de la orden entra al alcance (tema 21).

##### R-02 · Lo de fuera solo se toca por su interfaz

El módulo no debe ejecutar producción, planificación, cobranza, facturación, inventario ni integraciones con escáneres.
Con cada uno solo intercambia lo que dicen §1.3 y §5.14. No escribe en las tablas de otro módulo: si necesita algo, usa el
comando de ese módulo o lo pide como cambio a su dueño (§14).

- Todo consumidor de órdenes (tablero, Producción, Logística, Equipos, Inteligencia, Dentistas) debe excluir los
  borradores y las órdenes canceladas con un filtro explícito.
- Finanzas, Inteligencia, Producción, Dentistas y el tablero leen el total de cada trabajo en su cotización congelada, o
  en la vigente si aún no se congela (R-108), y ya no una línea por trabajo.
- `work_assignments` es un marcador del entorno de ensayo; la captura no lo usa. Retirarlo o dejarlo es decisión técnica.

- **Origen:** Decisión de David (2026-10-04), alcance de la captura; ERP-GUIA-MODULOS §1 («No modifiques archivos de otros módulos…»). Decisiones de David DP7, DP22 y D20 (2026-10-04).
- **Modelo:** §5.14.

##### R-03 · Sobre el modelo de Inovatech, sin duplicar

El módulo debe usar las tablas que ya existen (ERP-GUIA-MODULOS §3; §5.2) y proponer como adición, en prosa y tablas,
solo lo que falta: una columna nueva o una tabla nueva ligada a ellas. No debe crear una segunda tabla para algo que ya
tiene dueño: clientes, dentistas, órdenes, trabajos, versiones, precios, notas, archivos, bitácora, configuración o
retrabajos. La orden no debe guardarse como documentos JSON libres: dientes, líneas, precios, elementos enviados y
pruebas tienen tabla propia; `details` queda solo para datos clínicos sin precio, con esquema estricto (R-47).


##### R-04 · Los principios valen para toda regla

Toda regla de la SPEC debe cumplir los principios de §1.5. Una regla que no pueda cumplirlos se escala como decisión; no se
relaja en silencio.


##### R-05 · Lo no decidido no se inventa: configuración versionada sin valores por defecto

Una política de negocio que la SPEC no tenga decidida debe quedar como configuración versionada sin valor por defecto o
como decisión pendiente con su ficha (§15). Ningún valor de negocio vive en el código.

- Toda política que use la captura es un ámbito de `settings_versions` (§5.12), que se guarda con motivo y revisión
  esperada. Sin versión vigente, el comando que la necesita responde 409 `CONFIGURACION_PENDIENTE` y dice qué falta;
  nunca usa un valor escrito en el código.
- Vale también para los datos de catálogo que un comando necesita: calendario laboral, ventana de duplicados, catálogo
  de motivos (salvo las dos listas de motivos del sistema del inciso siguiente), catálogo de pruebas, lista de elementos
  enviados por tipo, unidad o días hábiles de un concepto, arcadas admitidas de una guarda, celda del removible.
- **Excepción que decidió David el 2026-10-05 (DEC-CAP-83).** La lista general de motivos que trae el sistema para el
  descuento por línea y para el cambio de fecha compromiso (R-236) es igual para todos los laboratorios y no son valores
  reales de ningún laboratorio; por eso no es configuración del laboratorio ni espera un ámbito. Es la única excepción a
  «ningún valor de negocio vive en el código». Su contenido inicial sigue siendo una propuesta que David confirma.
- Para no perder trabajo, la pantalla de captura revisa al abrir qué falta para cada tipo y lo avisa antes de empezar.
- Cada cotización y cada propuesta de fecha guardan la revisión de cada ámbito que usaron, para reproducir el resultado.
- Lo nuevo se edita en Configuración, con motivo. La semilla puede cargar valores marcados «(ejemplo)» (R-06).
- La lista de ámbitos y catálogos que necesita la captura está en §5.12.

- **Origen:** Decisiones de David que piden configuración: DP15 (ventana), C10 y DP5 (calendario), DP3 (descuento del dentista), DP13 (cobro según el motivo), DP23 (aviso clínico), DP1 y el límite de 70 MiB (73,400,320 bytes; DEC-CAP-61). Decisión de David (2026-10-05, DEC-CAP-83): la lista general de motivos del sistema, excepción a esta regla.

##### R-06 · Semillas y plantillas de ejemplo

El catálogo de Vértice puede cargarse como semilla del entorno sintético, marcado «(ejemplo)»: sus precios son inventados.
Lo que Vértice no trae se completa como ejemplo marcado; por ejemplo, las arcadas que admiten sus 8 conceptos de guarda. La
plantilla de estructura del removible se ofrece sin precios ni días. Ningún precio de un laboratorio real se copia en
semillas, plantillas ni ejemplos.

- **Origen:** Decisión de David.

##### R-07 · Claves compuestas por laboratorio

- Toda tabla nueva **debe** tener `laboratory_id` en su llave primaria y en cada llave foránea a otra tabla del
  laboratorio. Las llaves naturales empiezan por `laboratory_id`.
- Excepción (decisión de David, 2026-10-21): los catálogos fijos del sistema, iguales para todos los laboratorios
  (R-08; `capture_system_reasons`), son globales e inmutables y no llevan `laboratory_id`. Una tabla que guarde
  datos de un laboratorio nunca entra en esta excepción.


##### R-08 · Listas cerradas en la base; listas del laboratorio en catálogos técnicos

- Lo que la SPEC fija (estados del diente, papeles, unidades de cobro, extensiones, coberturas, tipos de evento) es lista
  cerrada en la base. También las dos listas de motivos que trae el sistema, igual para todos los laboratorios: la del
  descuento por línea y la del cambio de fecha compromiso (R-236; Decisión de David, 2026-10-05, DEC-CAP-83). Que sean
  lista cerrada en la base es; no son valores reales de ningún laboratorio y su contenido inicial es una propuesta que David confirma (R-05).
- Lo que el laboratorio configura (elementos enviados, pruebas, canales de contacto, motivos de repetición, de
  cancelación y de corrección de estado, sistemas y conexiones de implante, opciones clínicas de la guarda, guías de
  color) vive en `tech_catalog_items`, cada lista con su `catalog_key` (§5.12). Cada documento guarda el código con
  llave foránea hacia el catálogo y copia la etiqueta vigente. Desactivar un elemento no altera documentos.
- Lo que cobra o cambia dinero según el elemento (por ejemplo, el trato de cobro de un motivo de repetición) no va en el
  catálogo: es política y vive en un ámbito de configuración (R-05).
- Cada catálogo se declara en `CATALOGOS` con quién lo lee y quién lo
  escribe. Ninguno se siembra con valores reales; la plantilla de ejemplo, si existe, se marca «(ejemplo)».

- **Origen:** Decisiones de David: C4, C15, C16, C19, DP12, DP19, DP24, DP25.2: catálogo de implantes abierto y editable).

##### R-09 · Un nombre por cosa, también en los mensajes

Las pantallas del laboratorio y del portal, los mensajes del servidor, los documentos impresos, la ayuda y el asistente
deben usar los términos del glosario (§2 y §10.3), iguales en todos lados. Un tipo de trabajo, una arcada, un papel, una
acción o un estado no cambian de nombre según la pantalla, y un estado se nombra por lo que significa. Los mensajes usan
el nombre congelado de cada concepto (el de su línea) y nunca muestran códigos internos.

- **Origen:** Decisión de David DP17 (ayuda y asistente desde el inicio).

##### R-10 · Los términos con dos sentidos se califican

Nunca se escriben a secas: «revisión» (se dice «revisión del laboratorio» o «número de revisión»); «pilar» («pilar de
puente», «pilar de removible» o «pilar del implante»); «cuenta» (solo dinero; para el acceso de una persona se dice
«usuario»); «sede» (del laboratorio) frente a «sucursal» (de la clínica). «Folio» ya no tiene otro sentido: no hay folio externo (Decisión de David, 2026-10-05, DEC-CAP-81).

*(Nota del 2026-10-15, decisión de David: se retira el nombre de estado «En revisión»; el estado se llama «Por aceptar».)*

- **Origen:** Decisión de David DP24, con la investigación aceptada (: «Nunca "pilar" a secas: en México y España nombra las dos cosas»); los demás pares son deducción de esta sección.

#### 6.1.2 Autoridad del servidor

##### R-11 · Cada actor sale del servidor

El servidor debe reconocer a cada actor por lo que tiene guardado: al personal del laboratorio, por sus permisos; al usuario
del portal, por un contexto activo con su cliente, su dentista y sus concesiones. El navegador solo elige el id del contexto.
Nunca envía rol, cliente, dentista ni laboratorio como autoridad, y un contexto no suma facultades de otro del mismo usuario.

- **Origen:** Decisión de David ACC-07 (2026-09-25).

##### R-12 · Autorizar en cada petición, sin revelar lo ajeno; la interfaz solo oculta

Cada lectura y cada comando deben volver a autorizar en el servidor, por laboratorio y con los permisos leídos en esa
petición. Las respuestas siguen este orden: primero la sesión (401), después el permiso con su alcance (403), después
los parámetros (400) y al final el recurso (404). Un 403 no dice si la orden existe. Un mensaje del portal nunca nombra
órdenes, dentistas, clientes ni configuración que el actor no puede leer. Ocultar un botón nunca sustituye esta
comprobación.

- **Origen:** Decisión de David DP26 (la clínica no ve la lista de dentistas ni de clientes del laboratorio).

##### R-13 · Comandos por intención; lo que el actor o el tipo no usa se rechaza

Cada actor debe tener sus propios comandos, uno por intención: pedir, corregir, editar, guardar cotización, recotizar,
devolver, aceptar, pasar a producción, cambiar la fecha compromiso, cancelar, archivar. Cada comando acepta solo sus
campos, y cada trabajo solo los de su tipo. El comando del portal no trae precio, descuento, % de urgencia, fecha
compromiso, fecha de recepción ni notas internas. Un campo que el comando no declara se rechaza con 400
`DATOS_INVALIDOS` › `CAMPO_NO_PERMITIDO` y un mensaje que lo nombra; nunca se descarta en silencio ni se guarda sin
validar. Editar nunca cambia el estado, el cliente, la aceptación ni el importe congelado: eso lo hacen sus comandos.


##### R-14 · Las acciones permitidas las dice el servidor

Cada lectura de una orden debe traer la lista de comandos que ese actor puede ejecutar en ese estado, calculada con la
misma regla que aplica el comando (tabla de §9.6). La pantalla muestra solo esos y no ofrece lo que el servidor
rechazaría. Una acción oculta que se llama directo recibe el mismo rechazo: 403 si el actor no tiene permiso, y ese 403 llega antes que cualquier 409 o 422 y sin revelar el estado de la orden (decisión 36 de cierre, David 2026-10-21); 409 si tiene permiso y el estado no lo admite. La lista viaja en el campo `allowed_actions` de cada orden (decisión 37 de cierre, David 2026-10-21). Los permisos y el nombre del rol
se leen del servidor en cada sesión.


##### R-15 · Una sola fuente de permisos

Las tablas de §3.3 a §3.5 deben ser la única fuente de qué hace y ve cada actor. De ellas salen la autorización del servidor, las
acciones permitidas de la interfaz y los textos de la ayuda y del asistente.

- **Origen:** corrige (la ayuda contradice al código:); Decisión de David DP17 (ayuda y asistente desde el inicio).

##### R-16 · Cada permiso se prueba en el servidor

Cada fila de §3.3, §3.4 y §3.5 debe tener su prueba de API: éxito para quien tiene el permiso, 403 para quien no y ningún campo
oculto en la respuesta de quien no debe verlo.


##### R-17 · Acceso externo seguro, con la autoridad del servidor

El portal es acceso externo: los usuarios de la clínica y los dentistas entran desde fuera del laboratorio con el mismo
proveedor de identidad (OIDC) que el laboratorio. Debe usar las mismas reglas de servidor: sesión que no se cierra por
inactividad, CSRF con `Origin`, clave de idempotencia en cada comando y un solo contexto por petición. Cliente, dentista
y permisos salen siempre de la base. La sesión del portal no reemplaza la del laboratorio en el mismo navegador, y un
usuario con un contexto del laboratorio y otro de una clínica no suma sus facultades. No hay selector de laboratorio. El
acceso externo exige conexión segura con cookies seguras. La sesión dura hasta que la computadora o la tablet se apaga o
entra en suspensión; que su duración sea configurable es **opcional**. Nadie entra con segundo factor. Hasta conectar la
captura con TRV-04, ya creada en su módulo (§14.0), las cuentas se crean a mano en Keycloak con un procedimiento
documentado. *(Decisión de David, 2026-10-06, AUD-18: el alta es por invitación, y en el laboratorio también entran
con segundo factor Administración y quien ve dinero o costos.)* *(Decisión de David, 2026-10-21, punto 1 de
CAPTURA-DECISIONES-CIERRE: sustituye el segundo factor de DEC-CAP-39 y de AUD-18 para todos, en el portal y en el
laboratorio, y la caducidad por inactividad.)*

- **Origen:** Decisión de David (2026-10-04: pedidos desde el portal, con acceso externo; E-10 sustituida; DEC-CAP-39: segundo factor para quien ve dinero y alta manual documentada mientras TRV-04 siga abierta; TRV-04 ya está creada y se conecta al construir el módulo de Órdenes, §14.0) y ACC-03 («Un contexto de clínica no hereda facultades económicas de otra cuenta del mismo usuario») y ACC-07 (2026-09-25).

##### R-18 · Un dentista, un laboratorio

Un dentista trabaja con un solo laboratorio y pide por una sola clínica o por su cuenta independiente (R-30). El portal
no ofrece selector de laboratorio ni de clínica.

- **Origen:** Decisión de David (2026-10-04, DP30).

#### 6.1.3 Qué ve cada actor

##### R-19 · Proyección cerrada por actor: cada dato declara su audiencia

Cada dato se clasifica como compartido, comercial o interno del laboratorio, y cada evento de la bitácora declara qué
audiencia del portal lo ve (§5.13). Cada respuesta del servidor debe armarse para el actor con una lista explícita de
campos, también en listados, sumas, exportaciones, avisos y archivos; nunca reenvía filas completas. Lo que §3.3 dice que
un actor no ve no viaja en la respuesta: no basta con que la pantalla lo esconda.

- **Origen:** Decisión de David C18, DP21 y DP26 (2026-10-04); ACC-02 y ACC-03 (2026-09-25).

##### R-20 · Quién ve dinero y cuándo

Cada actor debe ver el dinero así, y nada más:

| Audiencia | Qué ve |
|---|---|
| Laboratorio con `ordenes.economia` o `finanzas.leer` | El desglose completo: precios, origen, descuentos, ajustes, recargo y total; también la vista previa de la cotización. |
| Laboratorio sin ese permiso, incluido el técnico | Las líneas y sus cantidades, y «faltan precios: …». Ningún importe. |
| Portal: administrador de la clínica | Mientras captura, el precio del laboratorio de cada renglón (R-22, R-233). Después, el desglose y el total de la cotización vigente de las órdenes de su clínica (la que aceptó al capturar o la que guardó el laboratorio), y las cuentas: importe, pagos y saldo por orden, agrupados por dentista. Las cuentas, solo si la política de su clínica «Qué ve la clínica» incluye «Estado de cuenta» (R-229). |
| Portal: dentista independiente | Mientras captura, el precio del laboratorio de cada renglón (R-22, R-233). Después, el desglose y el total de la cotización vigente (la que aceptó al capturar o la que guardó el laboratorio), y su propia cuenta. |
| Portal: personal de la clínica y dentista de clínica | Ningún precio, total, descuento, recargo, pago, saldo ni documento que los revele, aunque tengan una concesión por error. Hacen pedidos sin ver precios. Única excepción: con la casilla «Mis dentistas ven los precios» encendida por su administrador, los ven, también en el presupuesto (respuesta 27c; R-231). |
| Hoja de producción | Sin precios. |

En el portal, solo el dentista independiente y el administrador de la clínica ven el precio al capturar; guardar o enviar
es aceptarlo (R-22, R-233). La proyección la hace el servidor:
la respuesta no trae lo que el rol no ve. Ninguna configuración amplía esta regla, salvo la casilla «Mis dentistas ven los precios» del administrador de la
clínica (respuesta 27c; R-231, CAP-12): encendida, su personal y sus dentistas ven precios, también en el presupuesto.

- **Origen:** Decisión de David ACC-02 y ACC-03 (2026-09-25) y DP21 (2026-10-04: «El personal de la clínica no ve precios, y las cuentas de los dentistas solo las ve el administrador de la clínica»), C18 y DP26. Decisión de David (2026-10-05, DEC-CAP-41): la excepción del presupuesto, sustituida por la casilla del administrador (respuesta 27c; CAP-12, 2026-11-09). Decisión de David (2026-10-05, segunda ronda): el dentista independiente y quien en la clínica ve precios ven el precio de cada renglón al capturar.

##### R-21 · Nada más se oculta

Fuera de lo que esconden R-20, R-22 y R-23, el usuario del portal debe ver todo lo de sus órdenes: paciente,
dentista, sucursal, trabajos y conceptos (sin precio si no ve dinero), elementos enviados, pruebas, fechas, urgencia, estado,
versiones, archivos compartidos y bitácora.

**Lectura de DP21 que adopta la SPEC.** DP21 preguntaba qué oculta el rol restringido del portal **además de los
precios** (pagos, saldos, recargo, conceptos cobrables). La respuesta «No se oculta nada más» se lee sobre ese tema:
fuera de los precios y las cuentas de los dentistas, el rol restringido no oculta ningún otro dato económico ni de la
orden. Para el laboratorio, David decidió el 2026-10-04 que ve exactamente lo mismo que el dentista (R-24). Para el portal
decidió el 2026-10-05 (DEC-CAP-65): el administrador y el personal de la clínica leen el detalle clínico (odontograma,
colores, implantes) de las órdenes de su clínica que alcanzan (DEC-CAP-39); el dentista de clínica, solo de las suyas; y
las instrucciones las ven la clínica y el laboratorio, con autor y versiones (R-36). Esto sustituye a O-2 en el portal.

- **Origen:** Decisión de David DP21; O-2 (2026-09-28), sustituida en el portal por la Decisión de David (2026-10-05, DEC-CAP-65). La lista y la lectura de DP21 son deducción.

##### R-22 · Precios al capturar en el portal: solo para quien ve dinero

Mientras captura en el portal, el dentista independiente y quien en la clínica ve precios (su administrador o, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas) deben ver
el precio del laboratorio de cada renglón de la orden, antes de guardar. Guardar o enviar la orden es aceptar ese costo
(R-233). El personal y los dentistas de la clínica no ven precios, importes ni descuentos al capturar, en ninguna
respuesta: si capturan ellos, la orden se envía sin precios a la vista y sin aceptación de costo. Los precios los da
el catálogo del laboratorio y los calcula el servidor (R-112); la clínica no fija precios (R-120). El catálogo de alta
del portal sigue viajando sin precios: el precio de cada renglón llega en la cotización previa, solo a quien ve dinero.

- **Origen:** Decisión de David (2026-10-05, segunda ronda): precios visibles al capturar en el portal para el dentista independiente y para quien en la clínica ve precios; guardar o enviar es aceptar ese costo; el personal y los dentistas de clínica siguen sin ver precios. Cambia DP26 (2026-10-04) en la parte de la cotización previa («precio hasta que el laboratorio guarde»). DP21 (el personal de la clínica no ve precios).

##### R-23 · Lo que la clínica nunca ve

El servidor no debe entregar al portal: notas internas, archivos internos, la cotización viva del laboratorio ni una
cotización que no se guardó (salvo la cotización previa de lo que captura quien ve precios, R-22), los borradores del
laboratorio, el directorio de dentistas y clientes del laboratorio, la
auditoría interna ni nada de otros clientes. Al elegir dentista, el portal solo ofrece los dentistas vinculados y
activos de la clínica; al personal que el laboratorio restringió, solo los dentistas asignados o los de las sucursales
asignadas (sin asignación, toda la clínica; DEC-CAP-39); al dentista, solo él mismo.

- **Origen:** Decisión de David DP26 (2026-10-04).

##### R-24 · El laboratorio ve exactamente lo mismo que el dentista

Todo usuario del laboratorio con acceso a la orden (captura, revisión, producción, calidad y exportación) debe ver
exactamente lo mismo que el dentista que la pidió: el odontograma y todas las especificaciones. Eso incluye el estado y el
papel de cada diente, los conceptos, los materiales, los colores, los implantes, las instrucciones, los elementos
enviados, las pruebas, las fechas, la urgencia, los archivos y el enlace de escaneo. El servidor lo proyecta por actor y
la autorización sigue siendo por laboratorio (labScope). Con esto se pueden implementar la aceptación (R-170, R-171), la
hoja de producción (R-189) y la exportación a exocad (R-150). Lo que lee el portal lo decidió David el 2026-10-05
(DEC-CAP-65, R-21).

- **Origen:** Decisión de David (2026-10-04): «El laboratorio debe ver exactamente lo mismo que el dentista, desde el odontograma hasta todas las especificaciones que pidió».

#### 6.1.4 Quién pide y quién da acceso

##### R-25 · Roles del portal y personal de la clínica

El portal debe tener cuatro clases de usuario, cada una con su contexto:

| Clase | Contexto | Pide | Ve dinero |
|---|---|---|---|
| Administrador de la clínica | `clinic_admin` | Por un dentista vinculado de su clínica (A2 de §3.6; DEC-CAP-39) | Sí: los precios que guardó el laboratorio y las cuentas de su clínica, si su política muestra «Estado de cuenta» (R-229) |
| Personal de la clínica | `clinic_staff` (adición A1) | Por un dentista vinculado y activo de su clínica; si el laboratorio lo restringe, solo por los dentistas o sucursales asignados | Nunca, salvo con la casilla «Mis dentistas ven los precios» encendida (respuesta 27c; R-231) |
| Dentista de clínica | `clinic_dentist` | Para sí | Nunca, salvo con esa casilla encendida, igual que el personal (R-231) |
| Dentista independiente | `independent_dentist` | Para sí; no tiene personal (DEC-CAP-68) | Sí: los precios que guardó el laboratorio y su cuenta |

El personal de la clínica guarda borradores, convierte presupuestos, adjunta archivos y sigue las órdenes de su clínica;
no acepta pedidos, no fija dinero y no responde pruebas. Queda registrado como quien pidió, junto al dentista
solicitante. Un contexto `clinic_staff` lleva la clínica y no lleva dentista; nunca recibe `orders.economy.read`, y la
base lo impide con un disparador de restricción sobre `order_context_grants` (un CHECK no puede leer el tipo de contexto,
que vive en `order_contexts`), no solo la pantalla. El servidor decide qué puede cada clase; la pantalla solo oculta. El
laboratorio puede restringir a una persona del personal a ciertos dentistas o sucursales: entonces solo pide por ellos y
solo ve sus órdenes; si no se le asigna nada, ve toda la clínica (DEC-CAP-39). Un dentista independiente no tiene personal
que pida por él: si trabaja con personal, se da de alta como clínica (Decisión de David, 2026-10-05, DEC-CAP-68). El
modelo está en §3.6 y §5.4.

- **Origen:** Decisión de David (2026-10-04): PV-27 («el personal de la clínica debe poder hacer pedidos directos al laboratorio, sin ver precios»), DP21 y DEN-05; ACC-02, ACC-03 y ACC-06 (2026-09-25: las pruebas las responde el dentista).

##### R-26 · Quién pide desde el portal

Pide desde el portal un usuario con permiso de crear pedidos para ese cliente: el dentista independiente, el dentista de
clínica para sí mismo, y el personal o el administrador de la clínica por un dentista vinculado. El servidor debe
aplicar la política de cada clínica sobre quién crea pedidos (`dentistas`, `solo_clinica` o `ambos`): «clínica» son su
administrador y su personal; «dentistas», sus dentistas de clínica, cada uno solo para sí. La política existe solo para
clínicas: el dentista independiente siempre pide para sí (DEC-CAP-40). El laboratorio la elige de forma explícita al dar
de alta la clínica, sin valor de fábrica (R-229): el valor que hoy pone la tabla no decide solo y, sin elegirla, esa
clínica no pide por el portal (409 `CONFIGURACION_PENDIENTE`, V-304). La elección queda en
`customer_portal_settings.policy_confirmed_*` y la columna pierde su valor por defecto (§5.4). Las políticas solo rigen
quién pide desde el portal: el laboratorio sigue capturando para esa clínica lo que llega por teléfono o en persona, y
el texto [L] de V-304 es un aviso en la ficha de la clínica (decisión de David, 2026-10-21). Los pedidos de la clínica llegan
directo al laboratorio: la clínica no los aprueba antes (R-230, retirada por CAP-12). El dentista sale
de la sesión y del vínculo, nunca del navegador.

- **Origen:** Decisión de David (2026-10-04): el alcance incluye los pedidos desde el portal, con acceso externo (E-10 sustituida), también para dentistas independientes (DEN-05); el personal de la clínica pide sin ver precios (DP21); ACC-01 y PV-27. R-05. Decisión de David (2026-10-05, DEC-CAP-40): «Hacer que funcionen todas las casillas solo para clínicas».

##### R-27 · Quién captura en el laboratorio

En el laboratorio captura quien tiene `ordenes.crear` y un contexto de recepción que le permite capturar para ese
cliente; tener `ordenes.crear` sin ese contexto no basta. El cliente se elige de forma explícita en cada alta. El
servidor valida cliente, dentista y sucursal contra vínculos activos; el navegador elige el cliente y el dentista, y la
sucursal sale del vínculo del dentista (DEC-CAP-55). Quien captura, quien
solicita y quien paga son relaciones distintas, y las tres quedan en la orden (R-30). El contexto de recepción es
uno para todos los clientes activos, con el cliente elegido de forma explícita y validado en cada alta (Decisión de
David, 2026-10-05, DEC-CAP-66; A8): un cliente nuevo se captura sin crear otro contexto. Desde el 2026-10-23 (decisión
de David) ese contexto no se asigna aparte ni existe la acción «Recepción global»: lo recibe toda persona del laboratorio
cuyo rol o concesión del laboratorio trae `ordenes.crear`, la primera vez que la API lista sus contextos, y Administración
captura desde la instalación. Quitar el permiso basta para retirar la captura: cada alta vuelve a exigir `ordenes.crear`
(migración 215, `capture_ensure_role_reception`).

- **Origen:** Decisión de David ACC-01 y ACC-07 (2026-09-25) y DP20 (2026-10-04: no hay órdenes sin dentista). Decisión de David (2026-10-05, DEC-CAP-66): un contexto de recepción para todos los clientes activos, en lugar del contexto por cliente de la semilla.

##### R-28 · Los usuarios del portal los da de alta el laboratorio

El laboratorio debe dar de alta, suspender y dar de baja a los usuarios del portal y sus contextos con un comando controlado
(una función de la base, como las de 020 y 021), con motivo y bitácora. Ese comando nunca concede permisos internos del
laboratorio, ni da economía a quien R-20 no se la da, ni da de alta personal en la cuenta de un dentista independiente
(DEC-CAP-68; V-305). Si el laboratorio apagó `clientes.independientes.portal_independientes`, tampoco da cuenta del
portal a sus dentistas independientes: el laboratorio captura sus pedidos (R-229; V-317). Cada cuenta lleva su rol y, para el personal, la restricción
opcional a ciertos dentistas o sucursales (vacía, toda la clínica). El administrador de la clínica no da de alta: solicita
al laboratorio las altas de su personal. Hasta conectar la captura con TRV-04, ya creada en su módulo (§14.0), la cuenta
en Keycloak se crea a mano, con un procedimiento documentado. Quien ve dinero (administrador de la clínica y dentista independiente) entra con segundo
factor (R-17).
**

- **Origen:** Decisión de David ACC-04 («Administrador de clínica no administra facultades internas»); TRV-04 (identidad); adopta (los usuarios del portal se crean dentro del cliente). Decisión de David (2026-10-04, DEC-CAP-39): el laboratorio da de alta las cuentas del portal; el administrador de la clínica solicita las de su personal; restricción opcional; segundo factor para quien ve dinero (retirado por David el 2026-10-21, decisión 1 de cierre: nadie entra con segundo factor).

##### R-229 · Las políticas del portal de cada clínica tienen efecto y se eligen al darla de alta

Las políticas del portal que el laboratorio guarda para una clínica deben tener efecto en el servidor, no solo en la
pantalla, y existen solo para clientes clínica: la clínica puede tener dentistas, recepcionistas y otro personal entre
ella y el laboratorio. El dentista independiente no las tiene: no hay intermediarios entre él y el laboratorio, y él pide,
ve y responde lo suyo (V-305). El laboratorio elige cada política de forma explícita al dar de alta la clínica en el
portal, sin valor de fábrica; mientras falte alguna, esa clínica no pide ni convierte presupuestos por el portal (409
`CONFIGURACION_PENDIENTE`, V-304).

| Política | Opciones | Efecto |
|---|---|---|
| Quién crea pedidos (`who_creates_orders`) | Los dentistas · Solo la clínica · Ambos | Quién pide por el portal (R-26) |
| La clínica aprueba sus pedidos | **Retirada por decisión de David (2026-11-09, CAP-12)** | Los pedidos llegan directo al laboratorio (R-230) |
| Quién aprueba cargos (`who_approves_charges`) | **Retirada por decisión de David (2026-10-05):** queda fija en el laboratorio y sale de la pantalla | Solo el laboratorio aprueba cargos (R-170); la clínica no aprueba importes (R-230) |
| Qué ve la clínica en su portal (`visibility`) | Estado de cuenta · Historial de trabajos · Tipos de trabajo solicitados · Alertas operativas; «Órdenes» va siempre | Muestra u oculta esas secciones del portal de la clínica |
| Quién ve los presupuestos | **Retirada por decisión de David (2026-11-09, CAP-12):** ya no se elige | Lo decide la casilla «Mis dentistas ven los precios» del administrador de la clínica (R-231) |

- El efecto de cada casilla sale de su significado en Inovatech y nunca contradice una decisión de David: el personal no
  ve precios salvo con la casilla «Mis dentistas ven los precios» (R-231); solo el administrador de la clínica ve las cuentas (DP21); el detalle
  clínico se lee según R-21 (DEC-CAP-65); la restricción opcional del personal sigue DEC-CAP-39; y solo el laboratorio
  acepta (DEC-CAP-100, R-170).
- Una opción que contradiría una de esas decisiones no se ofrece, y la pantalla dice por qué (V-306): quitar «Órdenes»,
  porque cada usuario de la clínica ve las órdenes que alcanza (DEC-CAP-39). «Quién aprueba cargos» ya no es una
  política que se elija: quedó fija en el laboratorio (Decisión de David, 2026-10-05).
- «Estado de cuenta» lo ve solo el administrador de la clínica, nunca el personal ni los dentistas (R-20). «Historial»,
  «Tipos de trabajo» y «Alertas» son resúmenes de la portada del portal: apagarlos no oculta nada de una orden que R-21
  deja ver, ni los avisos de cada orden (R-216).
- Cada cambio de una política se guarda con motivo, revisión y bitácora (`guardarAccesoPortal`) y vale para lo que se
  envíe o se publique después; lo ya enviado no cambia.

**Casillas de todo el laboratorio que no son de una clínica (DEC-CAP-40).** Ninguna se queda como interruptor sin
efecto:

- `clientes.matriz.matriz_aprueba_ordenes` se retira: la política por clínica que la sustituía también se retiró
  (decisión de David, 2026-11-09, CAP-12).
- `clientes.matriz.activar_matriz` se quita de la pantalla, porque ya no le queda nada que encender.
- `clientes.independientes.permitir_independientes`: apagada, el laboratorio no da de alta dentistas independientes como
  clientes (V-314).
- `clientes.independientes.portal_independientes`: apagada, sus dentistas independientes no tienen cuenta en el portal y
  el laboratorio captura sus pedidos (V-317). DEN-05 decidió que el portal también sirve a los independientes; cada
  laboratorio decide si se los ofrece.
- Ninguna tiene valor de fábrica (R-05).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-40): «Hacer que funcionen todas las casillas solo para clínicas. Decisión de David (2026-10-05, DEC-CAP-41) para la política de presupuestos. R-05. Decisión de David (2026-10-05, segunda ronda): solo el laboratorio aprueba cargos; «Quién aprueba cargos» sale de la pantalla.
- **Modelo:** §5.4.

##### R-230 · La clínica aprueba sus pedidos antes que el laboratorio, si su política lo pide

**Retirada por decisión de David (2026-11-09, CAP-12):** «Quitar la aprobación interna y dejar casilla del administrador». Los pedidos
de los dentistas y del personal de una clínica llegan directo a «Por aceptar», como los de su administrador. Ya no hay
paso de la clínica, ni su indicador, sus avisos, la bandeja «Por aprobar», P14, V-307 ni V-308. Lo que sigue queda como
historia de la regla.

- **Pedidos («La clínica aprueba sus pedidos»).** Con esta política, el pedido que envía un dentista de la clínica o su
  personal no llega al laboratorio hasta que el administrador de la clínica lo aprueba en el portal. Mientras espera es
  privado de la clínica, como un borrador (R-163): sin folio, sin demanda de material, sin contar para duplicados y fuera
  de la bandeja «Por aceptar»; la clínica lo ve con la marca «Esperando la aprobación de la clínica». Aprobarlo es el
  envío: queda quién lo capturó, quién lo aprobó y cuándo (R-30). Rechazarlo lo regresa como borrador a quien lo capturó,
  con motivo de 1 a 500 caracteres (V-307). Convertir un presupuesto también es un envío y espera igual. Lo que pide
  el propio administrador no espera.
- **Importe («Quién aprueba cargos»: la clínica y el laboratorio).** **Retirada por decisión de David (2026-10-05):**
  solo el laboratorio aprueba cargos. La clínica no aprueba ni rechaza importes: el cargo nace al pasar a producción, con
  el importe congelado (DEC-CAP-36, R-119), sin esperar a la clínica. Quien ve precios en la clínica acepta el costo al
  guardar o enviar su pedido (R-233), y si el laboratorio cambia después la cotización, recibe el aviso con las
  diferencias, sin aprobarlas (R-116). La clínica no cotiza ni cambia importes (R-22, R-120).
- **Orden de los pasos con «La clínica y el laboratorio».** **Retirada por decisión de David (2026-10-05):** «Aceptar y
  pasar a producción» en un solo paso (T11) se ofrece en toda clínica, con las condiciones de R-171 y R-176.
- Aprobar no es aceptar: solo el laboratorio acepta (DEC-CAP-100, R-170). Solo aprueba o rechaza el administrador de la
  clínica de la orden (V-308). Las capturas del laboratorio a nombre de la clínica no esperan la aprobación de pedidos.
- La espera es un indicador, no un estado (R-183): «Esperando la aprobación de la clínica». Cada aprobación o rechazo
  queda en `order_clinic_approvals` (§5.4) y en la historia (§9.8), y avisa al administrador de la clínica cuando hay un
  pedido por aprobar y a quien capturó cuando se rechaza su pedido. El indicador «Importe por aprobar en la clínica»
  se retiró con la aprobación de importes (Decisión de David, 2026-10-05).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-40): las casillas «la matriz aprueba órdenes» y «quién aprueba cargos» tienen efecto, solo en clínicas. Decisión de David (2026-10-05, segunda ronda): solo el laboratorio aprueba cargos; se retira «Quién aprueba cargos» y todo el paso de la clínica que aprueba importes; se conserva «La matriz aprueba órdenes». DEN-01 preguntaba si la clínica aprueba órdenes o cargos antes de producción; queda resuelta para la captura (§15.4).
- **Modelo:** §5.4 (`order_clinic_approvals`).

### 6.2 Datos de la orden y paciente

#### 6.2.1 Orden, trabajo y línea

##### R-29 · Orden, trabajo y línea

La captura debe tener tres niveles: orden, trabajo y línea.

- **Orden:** lo que pide la clínica de una vez. Guarda lo común: cliente, dentista solicitante, sucursal, paciente,
  dentición, estado de la boca, fecha deseada (en una orden con varios trabajos, cada trabajo tiene además la suya: R-237), fecha de recepción, elementos enviados, enlaces de escaneo y archivos.
- **Trabajo:** lo que avanza unido en producción, una UP. Tiene exactamente un concepto principal, que da la ruta
  (`catalog_item_routing`) y la receta de material. Lo que avanza aparte es otro trabajo: la corona definitiva y su
  provisional, cada puente, cada guarda por arcada, cada prótesis por arcada. Si dos partes de la orden se entregan en
  fechas distintas, van en trabajos distintos, porque la fecha y la urgencia son de cada trabajo.
- **Línea:** un concepto del catálogo aplicado a dientes, a una arcada o a una cantidad dentro de un trabajo, con su
  material y su modalidad. La línea 1 es la principal: su concepto es el del trabajo. Las demás son extras del mismo tipo
  de trabajo. El material es un dato de la línea de trabajo, no otra línea de trabajo; en el desglose sí es una línea de
  precio aparte (R-45, R-114). Cada línea dice sus dientes.
- **Dos sentidos de «línea»:** la **línea de trabajo** es lo que se captura (`work_lines`: concepto, material, dientes);
  la **línea de precio** es cada renglón cobrable de una cotización (`order_price_lines`: mano de obra, material o papel).
  Una línea de trabajo de fija con material da dos líneas de precio. Los descuentos y ajustes apuntan a la línea de
  precio (R-104).
- Cada línea tiene una clave estable entre versiones del trabajo, para que el desglose congelado, los descuentos y el
  la cotización inicial la referencien. Antes de producción, cada guardado cotiza con los precios vigentes y muestra la
  cotización inicial junto a la nueva (R-115; DEC-CAP-36): la línea conserva su clave, no su precio. Desde el paso a
  producción nada se recotiza (R-117).
- La cantidad del trabajo como unidad de producción (`work_versions.quantity`) no es la cantidad que se cobra: esta sale
  de las líneas (R-92).

- **Origen:** Decisión de David (2026-10-04, DP14: urgencia y fecha por trabajo).
- **Modelo:** §5.7.

#### 6.2.2 Quién pide, para quién y paciente

##### R-30 · Quién pidió y para quién queda en la orden

Toda orden debe tener un cliente (clínica o dentista independiente), un dentista solicitante activo y vinculado a ese
cliente, y un paciente.

- En el portal, el cliente y el usuario salen de la sesión y del contexto elegido. El dentista se elige solo entre los
  del cliente; si quien pide es un dentista, es él mismo.
- En el laboratorio, el cliente se elige de forma explícita entre los del contexto de recepción de quien captura
  (R-27).
- Al enviar o registrar, la orden guarda: quién capturó y su contexto; quién envió y su contexto; el cliente; la
  sucursal, copiada del vínculo del dentista (R-33); el dentista solicitante; el canal (captura del laboratorio, pedido
  del portal, presupuesto convertido o repetición); y la fecha del servidor. No se guarda cédula del dentista: David la
  retiró (2026-10-05, DEC-CAP-72).
- La versión enviada no cambia nunca; un cambio crea otra versión.
- El servidor nunca deduce el cliente del nombre del paciente ni de quien capturó.
- Un dentista trabaja con un solo laboratorio (DP30): ya se cumple, porque cada instalación atiende a un laboratorio.
- DP30 preguntaba también por las clínicas, y David respondió «No»: un dentista pide por **una sola**
  clínica o por su cuenta independiente. Un dentista tiene a lo sumo **un** vínculo activo (índice único parcial por laboratorio y dentista donde
  `active`); los vínculos inactivos se conservan como historia. Si hoy un dentista tiene dos vínculos activos, la
  migración no elige por el laboratorio: los lista, y ese dentista no puede ser solicitante de una orden nueva (409
  `CONFIGURACION_PENDIENTE`, «{dentista} está vinculado a {n} clientes; deje activo solo uno») hasta que el laboratorio
  desactive los demás. Dentro de su clínica, el dentista queda fijo en una sucursal: no la elige en cada pedido (Decisión
  de David, 2026-10-05, DEC-CAP-55; R-33).

- **Origen:** Decisión de David C13 (registrar quién pidió: usuario y dentista; la parte de la cédula la retiró David el 2026-10-05, DEC-CAP-72), ACC-01 y DP20.
- **Modelo:** §5.3 y §5.4.

##### R-31 · Ninguna orden sin dentista

Ningún actor debe poder guardar una orden sin dentista solicitante; tampoco el laboratorio.

- **Origen:** Decisión de David DP20 (2026-10-04); corrige (sin dentista no hay llave de duplicado).

##### R-32 · Dentista de directorio y alta rápida

El laboratorio debe poder dar de alta a un dentista desde la captura, solo con su nombre y sin perder lo capturado, con
`dentistas.gestionar`. Ese dentista existe sin usuario y sin correo inventado, queda vinculado al cliente, y el sistema avisa
si ya hay uno parecido. Darle acceso al portal es otro paso (R-28).


##### R-33 · Sucursal de la clínica, fija para cada dentista; sin cédula del dentista

- La clínica puede tener sucursales. La orden apunta a una sucursal activa de su propio cliente; la sucursal no es la
  sede del laboratorio (`sites`). Las sucursales se administran en Dentistas, con su comando controlado y auditoría.
- Cada dentista de clínica queda fijo en una sucursal de su clínica, en su vínculo con ella: no elige sucursal en cada
  pedido. La orden toma la sucursal del vínculo del dentista solicitante y la copia a su versión; también la que registra
  el laboratorio. Cambiarla es un cambio del vínculo que hace el laboratorio, con auditoría; las órdenes ya enviadas
  conservan la sucursal copiada (DEC-CAP-55). Un dentista sigue pidiendo por una sola clínica (DP30).
- Cada clínica decide si la sucursal es obligatoria, sin valor por defecto; lo fija el laboratorio en la ficha de la
  clínica (DEC-CAP-80). **Reemplazada por la respuesta 26 (David 2026-10-22): sucursal obligatoria cuando la clínica tiene sucursales activas.** Si es obligatoria, cada vínculo dentista-clínica lleva sucursal y un dentista sin ella no puede
  ser solicitante (V-313). Si la clínica tiene sucursales activas y aún no lo decide, sus órdenes responden 409
  `CONFIGURACION_PENDIENTE` (V-313). Si no es obligatoria, un vínculo sin sucursal deja la orden sin sucursal.
- **Retirada por decisión de David (2026-10-05, DEC-CAP-72):** no existe ningún campo de cédula profesional: ni en la
  ficha del dentista, ni en la orden, ni en el portal, ni en eventos, avisos, pantallas o impresiones. Esta regla ya no
  exige registrarla ni copiarla.

- **Origen:** Decisión de David C13 (clínica → dentista → sucursal; usuario y dentista; la parte de la cédula la retiró David el 2026-10-05, DEC-CAP-72). Decisión de David (2026-10-05, DEC-CAP-55): «Cada dentista queda fijo en cada clínica», leída como sucursal. Decisión de David (2026-10-05, DEC-CAP-80): cada clínica decide si la sucursal es obligatoria, sin valor por defecto. El trabajo no elige centro: lo fija el vínculo del dentista (DEC-CAP-55).
- **Modelo:** §5.4.

##### R-34 · Paciente: texto con llave de comparación

- El paciente sigue siendo texto de la cabecera, de 1 a 300 caracteres. No hay padrón de pacientes.
- La cabecera guarda además una llave de comparación que calcula el servidor: sin acentos, en minúsculas, con espacios
  colapsados y sin espacios en los bordes. Sirve para los duplicados (R-209) y para el agrupador (R-208). El
  nombre se guarda como lo escribió el usuario.
- En pantalla, el nombre del paciente lo ve quien fabrica o entrega: en la orden, todo usuario del laboratorio con
  acceso a ella (R-24).
- Incluir el nombre del paciente en el CSV o en «Imprimir / PDF» del listado exige el permiso explícito
  `ordenes.exportar_pacientes` [I nombre] (A11). Sin él, ambos listados se generan sin la columna Paciente; con él,
  la incluyen (AUD-24). V-323, que pedía 403, quedó sustituida y conserva su número.
- La retención y la disociación de los datos del paciente quedan pendientes de criterio legal; no se fija plazo.

- **Origen:** Decisión de David DP15 (el paciente entra en la llave del duplicado) y DP25 (paciente, 300). Decisión de David (2026-10-05, CLI-05 y TRV-05): se aprueban sus recomendaciones (nombre en pantalla para quien fabrica o entrega; permiso explícito para exportarlo en listados; retención y disociación pendientes de criterio legal).
- **Modelo:** §5.4.

##### R-35 · Folio del laboratorio; no hay folio externo

- El folio del laboratorio sigue siendo `order_admin.folio`: consecutivo que no se reutiliza, con el prefijo de
  `ordenes.folio`.
- El folio se asigna **una sola vez**, cuando la orden deja de ser privada: al publicar el presupuesto, al enviar el
  pedido o al registrar la orden en el laboratorio. Un borrador privado no lo tiene; si se descarta, no deja hueco
  (R-163). La pantalla muestra un borrador por su paciente y su fecha. Así lo decidió David el 2026-10-05
  (DEC-CAP-79).
- Sin `ordenes.folio` vigente, publicar, enviar o registrar responde 409 `CONFIGURACION_PENDIENTE`: no hay relleno ni
  prefijo por defecto en el código (R-05). Un prefijo o un relleno inválidos se rechazan al guardar la configuración;
  **nunca** se corrigen en silencio al asignar el folio (R-222).
- No hay folio externo (Decisión de David, 2026-10-05, DEC-CAP-81): la captura no lo pide, no lo guarda ni lo muestra
  en ninguna pantalla, hoja o impresión. Si el pedido llega en una hoja con un folio anterior a la aplicación, se captura
  la orden sin ese folio; el único folio es el de arriba. `order_header_versions.origin_reference` deja de usarse para
  esto (§5.3).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-79 y DEC-CAP-81); el límite de 40 de DP25 para el folio externo queda retirado.

#### 6.2.3 Instrucciones, observaciones y notas internas

##### R-36 · Instrucciones de la clínica

Hay instrucciones generales de la orden y, si hacen falta, instrucciones de cada trabajo. Cada texto admite hasta 10,000
caracteres, con contador y con CHECK también en la base, y nunca se trunca. Las ven la clínica (los usuarios del
portal con acceso a la orden) y el laboratorio, con autor y versiones (Decisión de David, 2026-10-05, DEC-CAP-65; R-21
y R-24). Cada cambio crea una versión con autor y motivo; vaciar un campo es
explícito y se guarda vacío. Es un solo campo: no se copia a «observaciones». Con el trabajo ya en producción se cambian
con motivo (R-175), y producción aplica el cambio desde el siguiente paso no iniciado, con revisión del laboratorio y
aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05).

- **Origen:** Decisión de David DP25 (2026-10-04: instrucciones, 10,000) y Decisión de David (2026-10-05, DEC-CAP-65: las ven la clínica y el laboratorio, con autor y versiones).
- **Modelo:** §5.10.

##### R-37 · Observaciones del laboratorio a la clínica

Lo que el laboratorio dice a la clínica sobre la captura va en la revisión (devolver con observaciones, de 1 a
4,000 caracteres) o en el chat de la orden (R-238; DEC-CAP-44). No hay un campo «observaciones» aparte de las
instrucciones.


##### R-38 · Notas internas

Las notas internas son solo del laboratorio: hasta 4,000 caracteres, con autor, categoría y estado (`order_notes`, sin
cambios). El servidor nunca las entrega al portal ni a ningún rol de la clínica.

- **Origen:** Decisión de David DP25 (4,000) y DP26 (la clínica no ve notas internas), 2026-10-04.

### 6.3 Odontograma

#### 6.3.1 Dentición, estado y papel

##### R-39 · Dentición por orden

La orden declara su dentición: adulta (11 a 18, 21 a 28, 31 a 38, 41 a 48), infantil (51 a 55, 61 a 65, 71 a 75, 81 a
85) o mixta. En mixta, en las posiciones 1 a 5 de cada cuadrante se elige diente permanente o temporal (13 o 53); de la 6
a la 8 siempre son permanentes. Hay un diente por posición. El servidor rechaza todo número fuera de la dentición de la
orden, con un mensaje que nombra el diente, y un disparador diferido lo repite. Un implante en un número temporal avisa.
Si se cambia la dentición con líneas ya capturadas, la pantalla lista los dientes que quedan fuera y no guarda hasta
corregirlos; no borra nada en silencio.

- **Origen:** Decisión de David (2026-10-04, DP24: dentición por orden).1 H (ISO 3950: temporales solo en las posiciones 1 a 5).
- **Modelo:** §5.7.

##### R-40 · Estado del diente en la boca

Cada posición de la orden tiene un estado de una lista cerrada: **Normal** (hay diente natural o raíz), **Ausente** (no
hay diente ni implante) o **Implante** (hay un implante en el hueso). Son excluyentes; hay uno por orden y posición, y lo
comparten todos los trabajos de la orden. Toda posición empieza en Normal y se marca lo ausente y lo que es implante. El
estado describe la boca al pedir y **nunca cobra**: solo cobran las líneas. Vale en todos los tipos que capturan dientes:
Fija, Implantes, Removible, Ortodoncia y los dientes de excepción de Guardas. Cambiar un estado crea una versión de la
cabecera.

- **Origen:** 1 A (aceptada por David el 2026-10-04).
- **Modelo:** §5.7 (`order_tooth_states`).

##### R-41 · Implante: sistema y conexión

Una posición en estado Implante guarda el sistema (marca) y la conexión o plataforma del implante, elegidos
de un catálogo de sistemas que el laboratorio da de alta y edita. Cada concepto declara si esos datos son obligatorios;
si lo son, la orden no se acepta sin ellos. No hay valor por defecto.

- **Origen:** 1 A y §2.2. Decisión de David.

##### R-42 · Papel del diente en cada línea

Cada diente de una línea lleva un papel de una lista cerrada: unidad; pilar de puente; póntico (incluye el póntico en
extensión); diente repuesto; pilar de removible (gancho o apoyo); anclaje o componente; y, solo en Servicios, sitio planeado (R-250). Hay uno por diente en cada línea;
si el concepto usa un solo papel, se pone solo. En una estructura, el sistema propone el papel con el estado (Normal o
Implante → pilar de puente; Ausente → póntico); el usuario lo confirma o lo cambia, y el papel **se guarda**. El «pilar»
de C7 es este papel: el odontograma lo dibuja como marca sobre Normal o Implante. Los conceptos por arcada (total,
híbrida) no piden papel por diente.

Cada diente de una línea guarda también su orden de boca en los puentes, su tipo de póntico o de pilar, su color y, si
aplica, una marca del diente (se extraerá, erupción o brackets, reservorio u otra) con su texto. El servidor valida el
estado contra el papel (R-43), el papel admitido por el concepto (R-63) y el anti doble cobro (R-46), y un
disparador diferido lo repite.

- **Origen:** 1 B, C, D y G. Decisión de David.
- **Modelo:** §5.7 (`work_line_teeth`).

##### R-43 · Combinaciones de estado y papel

Pantalla y servidor revisan cada diente en este orden: (1) lo imposible bloquea; (2) un estado o un papel que el
concepto no admite bloquea y sugiere cambiar el estado o el concepto (cada concepto declara qué papeles usa y qué estados
admite en cada papel, sin valor por defecto); (3) lo raro pero real avisa y pide motivo, que queda en la línea y llega al
taller. Un ausente solo cobra como póntico o como diente repuesto.

| Estado \ Papel | Unidad | Pilar de puente | Póntico | Diente repuesto | Pilar de removible | Anclaje o componente |
|---|---|---|---|---|---|---|
| Normal | válido | válido | aviso: «¿se extraerá?» | aviso: «¿se extraerá o es sobredentadura sobre raíz?» | válido | válido (raíz) |
| Ausente | **bloquea** | **bloquea** | válido | válido | **bloquea** | **bloquea** |
| Implante | válido | válido | aviso: «¿implante dormido o en cicatrización?» | válido (sobredentadura) | válido | válido |

El papel «sitio planeado», solo de Servicios, admite únicamente Ausente: con Normal o Implante se bloquea (R-250;
V-356). Un diente puede llevar definitiva y provisional, cada una en su línea y con su material (C8): eso no produce mensaje. Los
textos de los bloqueos y avisos están en §8.8 (V-100 a V-113).

- **Origen:** 1 C (). Decisión de David, C7, C8 y DP24.

##### R-44 · Sin estado «Por extraer»

No existe el estado «Por extraer». Un diente que se extraerá se captura Normal, con papel póntico o diente
repuesto y el motivo «se extraerá».

- **Origen:** Decisión de David.

##### R-45 · Material y modalidad en la línea

El material va en la línea, no en el diente. Un diente puede estar en varias líneas, cada una con su material, su precio
y su modalidad: **definitiva** o **provisional**. La modalidad la fija el concepto o se elige cuando el concepto sirve para
las dos. Cada concepto de fija, implantes y puente declara si pide material o lo incluye:

- Si pide material, la línea no se guarda sin un material activo de su tipo. El material es una línea de precio propia,
  por pieza (o por unidad del puente), con su precio y su origen, ligada a la línea que lo pide (R-114).
- Si lo incluye (provisionales, pilares personalizados, encerado), la línea no pide material y el desglose dice «material
  incluido». No existen pseudomateriales ni materiales ficticios en $0 para expresar el «todo incluido».
- Un diente con definitiva y provisional tiene dos líneas de trabajo, en dos trabajos (R-29), cada una con su material
  (C8).
- El material de un puente va en la línea de precio de material de ese puente, no sumado con el de los dientes sueltos.
- La ayuda «material para la selección» se aplica solo a líneas que piden material, al capturarlas, y nunca de forma
  retroactiva al editar.

En
los 70 casos no cambia ningún importe: solo CASO-029 tiene dos conceptos en el mismo diente, y el provisional incluye su
material.

- **Origen:** Decisión de David C1, C8 y DP4 (2026-10-04: puente provisional de las dos formas).1 G.

##### R-46 · Anti doble cobro por diente

Un diente no puede estar en dos líneas **definitivas** que fabriquen su pieza (unidad, pilar de puente,
póntico o diente repuesto), ni en dos **provisionales**: se bloquea. El pilar de removible, los anclajes y los
componentes no cuentan. Un concepto que declara `restoration_kind` = `no_aplica` (§5.5) no fabrica la pieza del diente
y tampoco cuenta: por ejemplo, un encerado diagnóstico y una corona en el mismo diente no se bloquean. Un concepto no se
repite en el mismo diente. La regla vale entre todos los trabajos de la orden.

- **Ejemplo (Vértice, configuración de ejemplo):** el encerado diagnóstico declara `restoration_kind` = `no_aplica`.
  CASO-004 con un encerado en el mismo diente de la corona se acepta: 400 + 700 + 150 = 1,250. Si el encerado se
  declarara definitiva, se bloquearía con `PIEZA_DUPLICADA` (comprobación K-10 de `calc-spec.mjs`, §7.10). Ningún caso de
  Vértice cambia de importe.

##### R-47 · Esquema estricto del detalle clínico

El servidor valida el detalle clínico de cada tipo con un esquema cerrado y versionado: rechaza claves desconocidas,
dientes fuera de la dentición, repetidos y datos que el tipo o el concepto no usan. Alta, edición, detalle, impresión,
exportación y comando usan la misma definición por tipo; todo campo visible en la edición llega al servidor (prueba de ida
y vuelta). `work_versions.details` guarda solo datos clínicos que no cobran (por ejemplo, colores del trabajo, del
sustrato y de la encía), con el esquema que nombra `details_schema_version` del concepto; dientes, papeles, materiales y
precios no van en `details`. Un dato que falta se dice con palabras («Sin especificar»), nunca con «0», «---» ni «$0.00».


##### R-48 · Símbolo, color y nombres en el odontograma

Cada concepto declara su símbolo y su color en el odontograma; nada sale de una lista fija del código. El
odontograma marca en cada diente lo que falta (por ejemplo, el material o el tipo de póntico que pide el concepto). En
pantalla se dice «Pilar de puente» para el papel y «Pilar del implante» o «aditamento» para el componente; nunca «pilar»
a secas. Los avisos dicen lo que de verdad pasa.

- **Origen:** 1 I y §2.2.

##### R-49 · Acciones destructivas reversibles

«Limpiar», quitar un puente, quitar un diente de una línea y cambiar el tipo de un trabajo con datos
capturados dicen antes qué se va a borrar y se pueden deshacer mientras no se guarde. Lo guardado se cambia con una
versión nueva, nunca borrando. El tipo de un trabajo solo cambia antes de enviar; después se retira el trabajo y se agrega
otro (R-61, V-359; decisión de David, 2026-10-21). «Estructura» es un puente o una férula, es decir, dientes unidos
por conectores; «Quitar puente» borra la línea entera con confirmación y «Deshacer» (decisión 6 de cierre, David 2026-10-21).

- **Origen:** Decisión de David (C16: sin confirmaciones irreversibles).

#### 6.3.2 Funciones estilo exocad

##### R-50 · Odontograma estilo exocad

El odontograma ofrece selección de varios dientes con «Aplicar a la selección» (concepto y material),
selección por rango (Shift y arrastre), botones de cuadrante, arcada y todos, «Copiar a», tipo de póntico por diente
(anatómico, reducido o prensado), tipo de pilar (corona completa o cofia), conectores puestos a mano, e implante y color
por diente. Respeta la dentición de la orden, dibuja el puente unido y muestra el símbolo y el color que declara cada
concepto. Toda acción se puede deshacer.

- **Origen:** Decisión de David (agosto de 2026: «Selección + aplicar a todos» y «Tipo de póntico por diente»).

##### R-51 · Selección múltiple y «Aplicar»: nunca en silencio

Un clic agrega o quita un diente de la selección. «Aplicar a la selección» pide concepto, material y modalidad, y crea o
completa las líneas como si se aplicara diente por diente. Lo mismo vale para todas las herramientas de selección:
aplicar a varios dientes, por rango, por cuadrante, arcada o todos, y «copiar a».

- Cada diente pasa por las mismas validaciones que un diente solo (R-43 y R-46).
- Si a un diente no se le puede aplicar, no se aplica y la pantalla dice cuál y por qué; al resto, sí. Nunca aplica a
  una parte sin decirlo.
- El tipo de póntico solo va en pónticos y el tipo de pilar solo en pilares de puente; un conector une dientes de la
  misma arcada.
- Todo se puede deshacer.

- **Origen:** Decisión de David.

##### R-52 · Selección por rango

Shift + clic selecciona todos los dientes entre dos posiciones siguiendo el orden de la arcada, también a
través de la línea media (de 13 a 23: 13, 12, 11, 21, 22, 23). Arrastrar selecciona los dientes por los que pasa. Un
rango no salta de arcada y solo toma dientes de la dentición de la orden.

- **Origen:** Decisión de David.

##### R-53 · Cuadrante, arcada y todos

Tres botones seleccionan de una vez las posiciones de un cuadrante, de una arcada o de toda la boca, en la
dentición de la orden (en mixta, el diente elegido en cada posición). Después se puede quitar o agregar con clic.

- **Origen:** Decisión de David.

##### R-54 · Copiar a

«Copiar a» lleva la captura de un diente (concepto, material, modalidad, tipo de póntico o de pilar y color)
a los dientes seleccionados, con las mismas validaciones que la captura directa; lo que no pasa se informa diente por
diente. No copia el estado de la boca.

- **Origen:** Decisión de David.

##### R-55 · Tipo de póntico por diente

Cada póntico lleva su tipo: anatómico, reducido o prensado. Cada concepto declara si es obligatorio; si falta,
la exportación a exocad no incluye ese diente (R-153). Es un dato de fabricación: por sí solo no cambia el precio, que
sigue la unidad de cobro del concepto.

- **Origen:** Decisión de David. exocad distingue `AnatomicPontic`, `ReducedPontic` y `OverpressPontic`.

##### R-56 · Tipo de pilar por diente

Cada pilar de puente lleva su tipo: corona completa o cofia. Obligatoriedad y precio, como en R-55.

- **Origen:** Decisión de David. exocad usa `AnatomicCrown` y `Coping`.

##### R-57 · Conectores puestos a mano

Una estructura es una línea con sus dientes en orden de boca y, entre cada par de dientes vecinos, un conector o
ninguno. Al armarla, el sistema propone unir a todos los vecinos y el usuario confirma; después puede quitar o poner
conectores a mano. Así se capturan el puente en extensión (cantiléver), el Maryland, el puente de incrustación y las
coronas ferulizadas. Todo diente de la estructura queda unido al menos a otro; si quedan dos piezas separadas, el sistema
propone dos líneas. En un Maryland o un puente de incrustación, el retenedor de cada pilar es el que declara el concepto.
Se guarda el par de dientes unidos, sin decir si el conector es mesial o distal: el exportador a exocad lo traduce
(R-154).

- **Origen:** Decisión de David. exocad: los conectores se definen al definir un póntico y se agregan a mano entre coronas o cofias vecinas; soporta puentes de incrustación, cantiléver y Maryland.
- **Modelo:** §5.7 (`work_line_connectors`).

##### R-58 · Color por diente

El trabajo lleva su color (guía y tono, en los usos que pida el concepto: trabajo, sustrato, encía) y cada
diente puede tener el suyo. Las guías y sus tonos salen de una lista que configura el laboratorio, con «Otro» (texto de
1 a 100 caracteres). Ningún color se exige por defecto: lo exige el concepto que lo pida, y nadie tiene que inventar un
color para poder guardar.

- **Origen:** Decisión de David. exocad lleva `ToothColor` por orden y `Color` por diente. DP25 («Otro», 100).

### 6.4 Tipos de trabajo

#### 6.4.1 Catálogo y captura por tipo

##### R-59 · Catálogo administrable y versionado; desactivar, nunca borrar

El laboratorio debe poder dar de alta un concepto, cambiarlo y desactivarlo con comandos controlados, con motivo y
bitácora.

- Cada cambio crea una versión nueva del concepto; una versión no se modifica. `catalog_items.current_version` apunta a
  la vigente y cada línea de una orden guarda la versión que usó.
- Desactivar es una versión nueva con `enabled` falso. Un concepto en uso nunca se borra. El uso se calcula por
  referencia desde las líneas de las órdenes, no buscando texto.
- Un concepto desactivado no se agrega a una línea nueva. Las líneas que ya lo tienen conservan nombre y precio
  congelados y no se vuelven a validar contra el catálogo activo; al recotizar conservan su precio anterior y se marcan
  «concepto desactivado». La orden no queda imposible de editar.
- Crear, versionar, activar y desactivar conceptos; declarar su unidad de cobro, días hábiles, arcadas admitidas y datos
  clínicos; activar celdas del removible; y mantener los catálogos de pruebas, elementos enviados y motivos exige un
  permiso propio (adición `catalogo.gestionar`, §3.6, A7). Cambiar precios sigue exigiendo `configuracion.gestionar` y
  ver importes.
- Si entra una carga masiva (E-12 y CFG-02, alcance por confirmar), conserva la vista previa y la decisión del servidor y no adivina precios.

- **Origen:** Decisión de David C2 (desactivar, nunca borrar un concepto en uso; la orden congela nombre y precio) y DP23 con la investigación aceptada.
- **Modelo:** §5.5.

##### R-60 · Una sola lista de tipos de trabajo

La captura usa una lista cerrada de tipos de trabajo: Fija, Implantes, Removible, Guarda, Ortodoncia y Servicios (en la
base, `fija`, `implante`, `removible`, `guardas`, `ortodoncia` y `servicios` de `catalog_items.category`). Implantes es
tipo propio; los servicios digitales y los servicios sobre un trabajo existente van en Servicios. Cada concepto pertenece
a un solo tipo y el servidor lo comprueba. No debe haber una segunda lista que se edite aparte. Cada versión del concepto
declara además su clase (principal, material o extra) y una llave de búsqueda que calcula el servidor.

- **Origen:** Decisión de David (2026-10-04, DP29) y C9.
- **Modelo:** §5.5.

##### R-61 · Captura por tipo de trabajo: cada concepto en su tipo, activo y completo

Cada trabajo elige primero su tipo. Cada tipo muestra solo su bloque de captura y ofrece solo los conceptos activos de
ese tipo.

- El servidor rechaza un concepto de otro tipo y uno desactivado en una línea nueva. Un concepto incompleto en el
  catálogo (sin unidad de cobro, sin días hábiles o, en guardas, sin arcadas admitidas) no se ofrece.
- No hay tipo por defecto ni listas de respaldo en el código: si el tipo no tiene conceptos activos, la pantalla lo dice
  con el nombre del tipo y un enlace que funciona, y no deja guardar.
- Si un trabajo ya tiene datos y se cambia su tipo antes de enviar, la pantalla lista lo que se descartará (conceptos,
  dientes, papeles, extras, descuentos), pide confirmar y se puede deshacer mientras no se envíe. Lo común de la orden
  (cliente, dentista, paciente, fechas, elementos enviados) no se toca.
- Después de enviar, el tipo de un trabajo no cambia: se retira el trabajo con motivo y se agrega otro (R-173). El servidor rechaza el cambio con 422 › `TIPO_NO_EDITABLE` (V-359; decisión de David, 2026-10-21).
- La clínica captura con las mismas reglas; el precio de cada renglón lo ven solo el dentista independiente y el
  administrador de la clínica (R-20, R-22 y R-233).

- **Origen:** Decisión de David C1, C2, C9, DP5 y DP29; DP21 y DP26 (2026-10-04).

##### R-62 · Búsqueda por nombre dentro del tipo

Después del tipo se busca el concepto por nombre, solo entre los activos de ese tipo, agrupados por las categorías del
laboratorio. El servidor resuelve la búsqueda con un criterio de normalización: sin acentos, en
minúsculas y con espacios colapsados. Si lo que se escribe existe en otro tipo, la búsqueda lo dice: «{concepto} está en
{tipo}». Al dar de alta un concepto, el catálogo avisa, sin impedir guardar, si ya hay otro del mismo tipo con el mismo nombre
normalizado o con un nombre parecido: uno contiene al otro, sin contar acentos ni mayúsculas (DEC-CAP-64; V-357). No hay
umbral configurable (decisión de David, 2026-10-21).

El alta de un concepto en Configuración › Catálogos técnicos tiene dos pasos (decisión de David, 2026-10-21). Paso 1: tipo,
nombre, unidad de cobro, un precio por cada lista de precios activa (opcional; ninguno para «incluido» ni para cobro por
tamaño, que se fija en el paso 2) y motivo; el concepto se guarda deshabilitado, con el aviso V-357 si aplica. Quien no
puede ver ni editar precios guarda solo el concepto y la pantalla se lo dice. Paso 2: el editor completo abre esa versión
con el recuadro de que nada viene precargado; ahí se completan clase, material, días hábiles, papeles y lo demás, y se
habilita. Concepto y precios son dos comandos: si el precio no se guarda, el concepto queda y la pantalla lo avisa.

- **Origen:** Decisión de David C9 y DP29; Decisión de David (2026-10-05, DEC-CAP-64: nombre igual normalizado y nombre parecido dentro del tipo, sin impedir guardar; el 2026-10-21 David fijó «parecido» = uno contiene al otro, sin umbral).

##### R-63 · Lo que cada concepto declara para el odontograma

Cada concepto declara al crearse, sin valores por defecto:

| Tipo | Lo que declara |
|---|---|
| Guardas | Arcadas que admite (superior, inferior, o las dos si es de doble arcada); coberturas (completa, parcial anterior o parcial posterior); datos clínicos que pide (grosor, esquema oclusal, borde, ganchos, color, nivel de protección, espacio interoclusal). Sin arcadas declaradas no se puede capturar. |
| Fija e Implantes | Papeles que usa (unidad, pilar de puente, póntico, diente repuesto, pilar de removible, anclaje o componente) y estados admitidos en cada papel; si el puente cobra igual cada unidad o un precio por papel; si los datos del implante son obligatorios o solo avisan; su retención, si la fija. |
| Servicios | Si usa el papel «sitio planeado» para marcar dónde se planea un implante, por ejemplo en una guía quirúrgica (R-250). |
| Todos | Símbolo y color en el odontograma. |

Lo imposible de DP24 no se puede configurar: un papel admite el estado Ausente solo si es póntico, diente repuesto o sitio planeado (este, solo en Servicios: R-250). Los
sistemas de implante y sus conexiones forman un catálogo abierto que edita el laboratorio.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-63): papel «sitio planeado» en Servicios (R-250).
- **Modelo:** §5.5 (`catalog_item_version_roles`).

##### R-64 · Un formulario por tipo, el mismo en todas las pantallas

Cada tipo de trabajo tiene una sola definición de sus bloques y campos. La usan el alta del laboratorio, el
pedido del portal, el presupuesto, la edición, el detalle y la impresión. Ningún tipo muestra bloques de otro. Todo
campo visible en la edición llega al servidor (prueba de ida y vuelta).


##### R-65 · Removible, total, guarda, ortodoncia y servicios en las líneas

- **Removible con tamaño:** la línea principal lleva la celda, lo deducido y el diseño bilateral. Sus dientes repuestos
  van con papel `diente_repuesto`. Cada gancho es una línea extra (`charge_unit = 'gancho'`) con papel
  `pilar_removible`. Un diente que se extraerá es Normal con papel `diente_repuesto` y marca `se_extraera`.
- **Total y sobredentadura:** concepto (que es el subtipo) y arcada; sin dientes (DP8).
- **Guarda (retirada: el laboratorio no maneja guardas, PRO-33; migración 218):** arcada obligatoria; dientes
  opcionales, solo de excepción y de su arcada (C6). «Ambas» ya no aplica a guardas (R-81).
- **Ortodoncia:** concepto (el aparato) y cantidad entera.
- **Servicios:** concepto y cantidad o arcadas; opcionalmente, el trabajo existente sobre el que se hace.

- **Origen:** Decisión de David (C5 con sus ejemplos obligatorios; C6; DP8, DP11, DP12, DP23).

#### 6.4.2 Fija

##### R-66 · Fija e implantes por pieza: dientes, material según el concepto y servicios en su lugar

En Fija cada diente lleva uno o varios conceptos (por ejemplo corona y muñón, o corona definitiva y provisional), cada uno
en su línea con su material (R-45) y sin doble cobro (R-46). La unidad es la pieza: mano de obra más material por
pieza.

- Un trabajo de Fija o de Implantes tiene al menos una línea y al menos un diente, salvo los conceptos de Implantes que se
  cobran por arcada (barra, prótesis híbrida), que piden su arcada.
- Si un concepto sirve para definitiva y para provisional, la línea dice cuál es.
- Por ahora solo se exige que el material sea activo y de su tipo (R-45); la compatibilidad de cada concepto con sus
  materiales no se valida (Decisión de David, 2026-10-05, DEC-CAP-104).
- Si el concepto no fija la retención, la línea de un implante la indica (R-70). Los datos del implante salen del
  catálogo de implantes del laboratorio, y cada concepto decide si son obligatorios.
- La guía quirúrgica, el modelo impreso, el diseño y el escaneo se piden en Servicios, sin dientes obligatorios
  (R-88).

- **Origen:** Decisión de David C1, C8, C9, DP4, DP24 y DP29.1 D (retención en la línea) y G (definitiva o provisional en la línea).

##### R-67 · Puente: estructura en orden de boca, con pilar y en una sola arcada

Un puente es una estructura (R-57) con sus dientes en orden de boca (43-42-41-31-32-33, no 31-32-33-41-42-43), un
papel por diente y un material, salvo que el concepto lo incluya. Cada concepto de puente declara si cobra igual cada
unidad o un precio por papel; si le falta el precio de algún papel, no se cotiza. Un puente sobre implantes es un puente
normal: los implantes son pilares y los huecos, pónticos.

| Situación | Resultado |
|---|---|
| Menos de 2 dientes, o ningún pilar | bloquea |
| Dientes de dos arcadas | bloquea |
| Dientes no seguidos | aviso (puede ser un espacio cerrado) |
| Póntico en un extremo (extensión) | aviso |
| Ningún póntico | aviso: «¿son coronas ferulizadas o falta marcar un ausente?» |
| Póntico sobre Implante o sobre Normal | aviso con motivo (R-43) |
| Puente mixto diente-implante | se permite, donde el laboratorio ponga el concepto |

- **Origen:** 1 D. Decisión de David y DP4.
- **Casos:** CASO-018 (pilares 43 y 31; pónticos 42, 41, 32 y 33; 33 en extensión, aviso). CASO-021 (pilares 42, 41 y 31;
  32 en extensión, aviso). CASO-003, CASO-041, CASO-042 y CASO-066 no marcan pónticos: aviso.

##### R-68 · Puente provisional de las dos formas

Un puente provisional se captura de dos formas: con un concepto propio de provisional (mano de obra por tipo
de provisional, con su material incluido) o con el puente genérico más un material provisional. En las dos, la línea
dice «provisional».

- **Origen:** Decisión de David (2026-10-04, DP4).

#### 6.4.3 Implantes

##### R-69 · Implantes es un tipo de trabajo

Implantes es un tipo de trabajo propio, con el mismo odontograma y las mismas reglas que Fija. Sus conceptos
(corona sobre implante, puente sobre implantes, pilar personalizado, barra, híbrida, y la sobredentadura o el puente
mixto si el laboratorio los pone ahí) solo viven en ese tipo, y cada uno declara qué estados admite en cada papel (por
ejemplo, «Corona sobre implante» solo en Implante). Un puente sobre implantes es un puente normal: los implantes son
pilares y los huecos, pónticos (34 Implante, 35 Ausente, 36 Implante: sin avisos).

- **Origen:** Decisión de David (2026-10-04, DP29).1 D y E y §2.3.

##### R-70 · Retención y pilar del implante

Cada línea sobre implantes dice su retención (atornillada directa, sobre pilar personalizado, sobre pilar
prefabricado o cementada), salvo que el concepto ya la fije. Cada pilar sobre implante usa el sistema y la conexión
guardados en el diente (R-41). Si el laboratorio cobra aparte el pilar del implante (aditamento), es otra línea en el
mismo diente, con papel «anclaje o componente».

- **Origen:** 1 D y E. exocad separa el implante de la restauración: `AnatomicCrown` más `ImplantType`.

#### 6.4.4 Removible

##### R-71 · Una prótesis por arcada

Cada prótesis removible es un trabajo de una sola arcada, con su línea principal. «Ambas» crea dos trabajos, uno por
arcada: dos prótesis, cada una con su tipo, su variante de base, su celda, su conector y sus extras, y cada una exige sus datos: el sistema nunca copia la base superior
a la inferior ni multiplica por dos. Si el usuario marca dientes de las dos arcadas, la pantalla propone dos prótesis y
el servidor no guarda una prótesis con dientes de dos arcadas.


##### R-72 · Qué captura el usuario en Removible

El usuario elige el tipo de removible y la variante de base; marca los dientes a reponer (papel diente
repuesto, con su material de reposición del catálogo), los ganchos (papel pilar de removible, con su concepto de gancho)
y, si el tipo lo usa, el conector mayor. No elige extensión ni tamaño: los deduce el sistema (R-73). No hay
subtipos ni materiales de reposición fijos en el código. El conector mayor se elige en la línea de un catálogo de
conectores mayores por arcada que da de alta el laboratorio, vacío de fábrica; no es obligatorio hasta que ORD-01 lo
diga, y V-160 y V-358 se calculan con ese dato (decisión 10 de cierre, David 2026-10-21).

- **Origen:** Decisión de David (C5).

##### R-73 · Deducción de arcada, extensión y piezas: el sistema avisa y no impone

El sistema deduce, de los dientes a reponer y de los ganchos (FDI), y lo muestra junto a los dientes de los que sale:

- **Arcada:** primer dígito (1, 2, 5 y 6 superiores; 3, 4, 7 y 8 inferiores).
- **Lado:** derecho, cuadrantes 1, 4, 5 y 8; izquierdo, 2, 3, 6 y 7.
- **Extensión:** bilateral si hay dientes a reponer o ganchos en los dos lados, o si se marca **«diseño bilateral»**
  (opción visible); si no, unilateral. Un hueco anterior que cruza la línea media (11 y 21) queda bilateral.
- **Piezas:** dientes marcados para reponer en esa arcada; los ganchos no suman. En una parcial inmediata, los dientes que se
  extraen y se reponen cuentan; la total inmediata no los marca (R-77).

Quien captura elige tipo y variante, marca los dientes a reponer y los ganchos, y puede marcar «diseño bilateral»; con la
deducción, y con el tipo y la variante, el sistema busca la celda de precio (R-75). El sistema avisa de las
incoherencias y sugiere; no impone (R-79). Ejemplos obligatorios (C5):

| Caso | Dientes a reponer | Ganchos | Deducción | Celda con la estructura de Vértice |
|---|---|---|---|---|
| CASO-019 | 16, 17 | — | superior, unilateral, 2 piezas | parcial acrílica U 1–3; con «diseño bilateral», B 1–3 |
| CASO-022 | 36, 37, 45, 46, 47 | — | inferior, bilateral, 5 piezas | parcial acrílica B 4–7 |
| CASO-025 | 11 a 17 y 21 a 25 | 26 | superior, bilateral, 12 piezas: 8 o más; no es total | provisional 4 o más |

- **Origen:** Decisión de David C5 y DP23.

##### R-74 · Sugerencia de total y total sin dientes

El sistema sugiere «total» cuando en la arcada están marcadas para reponer las posiciones 1 a 7 de los dos
lados, sin contar terceros molares. Un gancho en un tercer molar impide la sugerencia (queda parcial de 8 o más). Un
tercer molar marcado para reponer cuenta como pieza y avisa. La total y la sobredentadura no tienen tamaño: van por
arcada. La total exige tipo y arcada, sin marcar dientes, y sus dientes nunca se cobran por diente marcado. Un cambio de
dientes en una total (por ejemplo, a dientes de alta estética) se cobra como extra con su unidad declarada en el
concepto: «por prótesis» o «por cantidad» capturada. Cuál usa lo decide cada laboratorio al crear el extra, sin valor por
defecto (R-91); nunca se cuenta por diente marcado. Los dientes de stock de una total se muestran «incluido en la
prótesis», sin cantidad. Una total con ganchos o con dientes presentes (Normal sin «se extraerá») avisa. El sistema sugiere y no impone. En esta versión no
hay precio propio para la pareja de totales.

- **Origen:** Decisión de David.
- **Casos:** CASO-006 y CASO-056 (14 dientes) sugieren total; CASO-063, dos totales; CASO-009, CASO-040 y CASO-055 son
  totales válidas sin dientes.

##### R-75 · Tabla del removible por tipo y variante, y modal para activar una celda

Cada tipo de removible y cada variante de su base tiene su tabla: extensión (unilateral y bilateral, si el laboratorio
las separa) × rango de piezas definido por puntos de corte, sin traslapes ni huecos ocultos; un hueco se ve como celda
inactiva. Con tamaño, el eje es el número de piezas; la total y la sobredentadura no tienen tamaño y van por arcada
(R-74).

- La base del removible es un concepto principal que nombra tipo y variante (por ejemplo, «Parcial acrílica ·
  termocurable»).
- Cada celda activa declara precio, días hábiles, unidad («por prótesis» o «por pieza»), piezas incluidas y ganchos
  incluidos (R-76). El laboratorio configura los cortes y las celdas; no hay valores por defecto. La estructura de
  Vértice (cortes en 3 y 7, unilateral y bilateral) se ofrece como plantilla opcional, sin precios ni días (R-06).
- La captura muestra la celda deducida. Si la celda no existe o está inactiva, se abre un modal que muestra lo deducido y
  sus dientes, y deja: activar la celda (solo quien administra el catálogo; crea una versión nueva del concepto y exige
  su precio en la lista predeterminada), marcar «diseño bilateral» si la celda bilateral existe, o cambiar el tipo o la
  variante.
- Sin celda activa la prótesis queda sin precio y la orden no se acepta; nunca se cobra $0.

- **Origen:** Decisión de David, DP8 y DP11.
- **Casos:** las 22 bases de Vértice caben en esta forma (DP23 §5); con esta tabla, los 13 removibles de los casos dan la
  misma base y el mismo total (§7.5).
- **Modelo:** §5.5 (`removable_size_cells`).

##### R-76 · Unidad de la celda, lo incluido y los extras

Cada celda activa declara precio, días hábiles, unidad («por prótesis» o «por pieza»), piezas incluidas y
ganchos incluidos. «Por prótesis» cobra un precio fijo, y lo que pasa de lo incluido se cobra con «pieza adicional» o
«gancho adicional». «Por pieza» cobra por pieza deducida. Cada gancho declara si cuenta como incluible. Los extras
tienen unidad cerrada y su cantidad sale del odontograma cuando se puede: por gancho, por pieza (por ejemplo dientes de
alta estética), por diente por extraer, por prótesis (malla, base blanda, caracterización) o por unidad con cantidad
capturada (ataches, apoyos). Lo incluido se declara «incluido», nunca con precio cero. La placa base con rodillos es
material, no prueba: va incluida o como extra, según el laboratorio. La pieza adicional por encima de las incluidas se
cobra con el concepto «pieza adicional» que el laboratorio configura en el mismo tipo (Removible), y el saldo de ganchos
y piezas incluidos se reparte entre las líneas en el orden de captura (decisión 11 de cierre, David 2026-10-21).

- **Origen:** Decisión de David.

##### R-77 · Parcial y total inmediata

Se capturan parciales y totales inmediatas. En la parcial inmediata, un diente que se extraerá se marca Normal más
diente repuesto, con el motivo «se extraerá» (R-44). Cuenta como pieza (R-73) y, si el laboratorio cobra el diente por
extraer, la cantidad sale de esos dientes. La total inmediata sigue la regla de la total (R-74): no marca los dientes
que se extraerán ni los cobra, y V-157 avisa si los trae.

- **Origen:** Decisión de David. Decisión de David (2026-10-05, DEC-CAP-106: la total inmediata sigue la regla de la total).

##### R-78 · Sobredentadura

La sobredentadura va por arcada, sin tamaño, en el tipo donde el laboratorio ponga su concepto (Removible o
Implantes). Sus dientes sobre implantes se capturan Implante más diente repuesto (válido), y sus aditamentos, si se
cobran, como líneas de anclaje o componente cobradas por cantidad (una por aditamento). En Removible, el papel Implante
solo se admite en conceptos de sobredentadura y en el aditamento (extra cobrado por cantidad); el catálogo rechaza
cualquier otro concepto de Removible que lo admita. Las versiones ya guardadas no cambian.

- **Origen:** Decisión de David.1 C. Decisión de David (2026-10-21, cierre de Captura punto 12): Removible acepta implantes solo en conceptos de sobredentadura; el aditamento va por cantidad.

##### R-79 · Avisos del removible

Avisan sin bloquear: conector mayor con deducción unilateral (sugiere «diseño bilateral»); un diente marcado
para reponer y con gancho; una total con ganchos o dientes presentes; un conector que no corresponde a la arcada (cada
conector mayor declara su arcada: Decisión de David, 2026-10-05, DEC-CAP-103; V-358; mientras el catálogo no tenga conectores con su
arcada, la lista no se filtra por arcada); un dato que el tipo declara como mínimo y falta (por ejemplo una esquelética sin conector
mayor). El aviso clínico de la unilateral (riesgo de tragarla o aspirarla) sale solo si el laboratorio lo activó en su
configuración, sin valor por defecto. Mientras ese ajuste no tenga valor, la captura muestra un aviso muy visible de que
el laboratorio no lo ha llenado y no frena el guardado (decisión 13 de cierre, David 2026-10-21; V-162 no se emite sin
valor). Si un mínimo clínico debe bloquear queda pendiente (ORD-01).

- **Origen:** Decisión de David. Decisión de David (2026-10-05, DEC-CAP-103): cada conector mayor declara su arcada.

#### 6.4.5 Guardas

Retirada: el laboratorio no maneja guardas (PRO-33, 2026-10-31); la migración 218 retiró el tipo y «Guarda acetato»
salió del catálogo (David, 2026-11-10). R-80 y R-82 a R-85 quedan como historia. «Ambas arcadas» vive hoy en Barras
(R-81, David 2026-12-05).

##### R-80 · Cada guarda es un aparato por arcada

Cada guarda es un trabajo de una arcada, con una línea principal: concepto, arcada obligatoria (superior o inferior;
«ambas» solo en un concepto de doble arcada, que es un solo trabajo), cantidad entera mayor que cero, cobertura (si el concepto admite más de una, se elige una), dientes opcionales
solo para excepciones (R-83), datos clínicos opcionales que nunca bloquean (R-84) y extras, cada uno con su
unidad (R-85). Su importe es el precio del concepto por la cantidad, y el desglose muestra una línea por aparato con
su fórmula. «Ambas arcadas» crea dos guardas, es decir, dos trabajos (R-81), y la arcada debe ser una que el concepto
admite (R-82).

- **Origen:** Decisión de David y C6.1 ().

##### R-81 · «Ambas arcadas» en Barras

«Ambas» solo se ofrece en los conceptos que se cobran por arcada y no son removibles. Elegirla deja un trabajo con las
dos arcadas, que se cobra una vez por arcada. En Barras, al elegirla, la pantalla avisa: «Ambas arcadas son dos barras,
una superior y una inferior. Cada una se cobra.» (V-175).

- **Origen:** Decisión de David (2026-12-05, PR de `feat/ux-auditoria-f3`): el aviso de «Ambas arcadas» deja de hablar
  de guardas, que el laboratorio no maneja (PRO-33), y se muestra en Barras («a) OK, b) OK»).
- **Historia:** antes (DEC-CAP-111, 2026-10-05) «Ambas» creaba dos guardas, dos trabajos con una línea cada uno.

##### R-82 · Arcadas admitidas y coherencia con los dientes

Cada concepto de guarda declara las arcadas que admite; sin esa declaración no se puede capturar. Una arcada que el
concepto no admite se bloquea. Todo diente de la guarda es de su arcada y de la dentición de la orden: el servidor rechaza
los demás: con la arcada elegida, cada diente de la otra arcada bloquea en pantalla y en el servidor (V-173, 422 ›
`DIENTE_DE_OTRA_ARCADA`) (decisión 14 de cierre, David 2026-10-21); V-174 queda como sugerencia solo para dientes marcados antes de elegir la arcada. Si el usuario marca dientes antes de elegir la arcada, la pantalla la propone por el primer dígito FDI (1, 2, 5
y 6 superiores; 3, 4, 7 y 8 inferiores); si marca dientes de las dos arcadas, propone dos guardas. Los extras por pieza
solo van en dientes de la guarda. El concepto se valida activo y del tipo Guarda; si no tiene precio, la línea se marca «Sin
precio» y bloquea la aceptación (R-102), no el guardado: en el portal, quien ve precios ve la línea «Sin precio». En guardas, la arcada entra
en la llave del aviso de duplicado (R-209).

Cada concepto de guarda declara además si es de doble arcada (un aparato que cubre las dos arcadas con un precio
propio), sus coberturas y los datos clínicos que pide (R-63). Las opciones de cada dato clínico son catálogos
técnicos con «Otro» (`guarda_esquemas`, `guarda_bordes`, `guarda_ganchos`, `guarda_niveles`); el color usa el catálogo
técnico existente `colores`.

- **Origen:** Decisión de David C6 y DP12.
- **Modelo:** §5.5.

##### R-83 · Dientes de la guarda solo para excepciones

Los dientes de una guarda son opcionales y solo anotan excepciones: un ausente (para rellenar el hueco o
poner un diente), un implante, un diente en erupción o con brackets, un gancho o un reservorio de blanqueamiento. La
excepción se registra con el estado del diente (Ausente o Implante), con una marca del diente (erupción o brackets,
reservorio u otra, con su texto) o con el extra por pieza que declare el concepto (gancho, diente puesto). Los dientes no marcan la cobertura y no cambian el precio, salvo un extra que se cobre por pieza. El
odontograma es el de la arcada de la guarda, nunca el de Fija.

- **Origen:** Decisión de David.1.

##### R-84 · Cobertura y datos clínicos de la guarda

La cobertura sale de una lista cerrada: completa, parcial anterior o parcial posterior. Si la cobertura
cambia el precio, son conceptos distintos. Cada concepto declara qué datos clínicos pide: grosor objetivo en milímetros,
esquema oclusal, borde o cobertura de tejido, ganchos, color, nivel de protección y nota de espacio interoclusal
estrecho. Sus listas las configura el laboratorio, con «Otro». Ninguno bloquea la orden.

- **Origen:** 1 y §2.2 (aceptada por David el 2026-10-04).

##### R-85 · Extras de la guarda por unidad

Cada extra declara su unidad. **Por aparato** (ajuste, reparación, rebase, protección contra pérdida): se
liga a una guarda. **Por arcada** (modelo impreso, escaneo por arcada): quien captura elige las arcadas, sin copiarlas
de la guarda, y va en Servicios. **Por pieza** (diente en la guarda, gancho, reservorio): se liga a dientes de la guarda
y su cantidad es el número de dientes marcados. **Por cantidad:** la cantidad capturada.

- **Origen:** 1 («Reglas de los extras por unidad»). Decisión de David (DP29: servicios en su apartado).

#### 6.4.6 Ortodoncia

##### R-86 · Ortodoncia por aparato

Un trabajo de Ortodoncia es su lista de aparatos: cada uno es un concepto por una cantidad entera mayor que
cero, y hace falta al menos uno, en el alta y en la edición. No pide arcada, color ni material, salvo que el concepto los
declare. Lleva dientes solo si el concepto los pide (por ejemplo, un diente repuesto en un mantenedor), con la dentición
de la orden. Si el laboratorio fija un tope de cantidad, se valida con mensaje; nunca se recorta (R-248).

- **Origen:** 1 A y B (el estado de la boca vale en ortodoncia; «diente repuesto … aparato»).

##### R-87 · Aparatos con búsqueda y subgrupos

Los aparatos se buscan por nombre dentro del tipo y se agrupan en subgrupos que configura el laboratorio. Sin
aparatos activos, la pantalla dice «Aún no tienes aparatos de ortodoncia», con un enlace que funciona.

- **Origen:** Decisión de David (C9).

#### 6.4.7 Servicios

##### R-88 · Apartado de Servicios

Servicios es un tipo de trabajo con dos grupos: servicios digitales (guía quirúrgica, modelo impreso, diseño, escaneo,
mock-up y los que configure el laboratorio) y servicios sobre un trabajo existente (reparación, rebase, ajuste,
compostura y otros). Se piden sin diente obligatorio. Cada concepto declara su unidad y sus días hábiles, y pide solo lo
que su unidad necesita: arcadas si es por arcada (elegidas de forma explícita, no copiadas de otro trabajo), dientes si es
por pieza, cantidad entera mayor que cero si es por cantidad. Una orden puede ser solo de Servicios, también sobre un
trabajo que ya existe (por ejemplo, el ajuste de una guarda que el paciente ya tiene; R-89), y el servidor exige al
menos una línea.

- **Ejemplo (Vértice, configuración de ejemplo):** Vértice tiene la reparación de guarda como extra de Guardas y la
  reparación de aparato como extra de Ortodoncia. En la SPEC las dos son conceptos de Servicios, por cantidad (400 cada
  una); la rebaja que la lista de Convenio daba a la reparación de aparato era una excepción del segmento (R-96, R-97; retiradas por C1, David 2026-11-09).
- **Origen:** Decisión de David, C1 y C9.

##### R-89 · Servicio sobre un trabajo existente

Un servicio sobre un trabajo existente dice sobre qué actúa: la orden y el trabajo originales, si los hizo el
laboratorio y están en el sistema, o una descripción del aparato, si no; y la arcada, si su unidad es por arcada. No es
una repetición (orden con motivo de catálogo y cobro según el motivo, C19), ni un retrabajo interno, ni un ajuste de
prueba: la pantalla usa los cuatro nombres sin cruzarlos.

- **Origen:** Decisión de David (2026-10-04, §9.5 de DP12; DP13 para la repetición) y Decisión de David (2026-10-05, DEC-CAP-105): qué datos pide el servicio.

##### R-250 · Sitio de implante planeado en Servicios

Un concepto de Servicios puede declarar el papel «sitio planeado»; por ejemplo, una guía quirúrgica. Con él, quien captura
marca en el odontograma dónde se planea cada implante. Ese papel solo admite el estado Ausente: un diente Normal o
Implante con ese papel se bloquea (V-356). Solo lo usan los conceptos de Servicios que lo declaran; en otro concepto se
bloquea como papel no admitido (V-106). Un sitio planeado no fabrica pieza: no cuenta para el anti doble cobro (R-46).
El servicio se cobra según su unidad (R-88): con unidad pieza, cada sitio planeado es una pieza al cobrar, aunque no ocupe
el diente (confirmado por David el 2026-10-21).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-63).md` §7). Decisión de David DP29 (la guía quirúrgica va en Servicios).
- **Modelo:** §5.5 (`catalog_item_version_roles`) y §5.7 (`work_line_teeth`).

### 6.5 Precio

#### 6.5.1 Modelo y unidad de cobro

##### R-90 · Un solo modelo de precio

- La orden **debe** cotizarse siempre con el mismo modelo, en todos los tipos de trabajo y para todos los actores: cada
  trabajo tiene líneas; cada línea es un concepto por una cantidad en su unidad de cobro, a un precio unitario con origen
  visible; la línea admite descuento y ajuste con motivo; en cada trabajo se aplica después el descuento del dentista, si
  el laboratorio lo activa, y al final el recargo de urgencia; el total de la orden es la suma de sus trabajos (§7.0).
- Por tipo de trabajo, el modelo **debe** ser el de C1 (fórmulas en §7): fija = mano de obra + material por pieza;
  puente = por unidad (o por papel) + material; provisionales y pilares con su material incluido; implantes como fija
  sobre implante; removible = celda de la tabla tipo × extensión × piezas; guarda = un aparato por arcada; ortodoncia =
  por aparato; servicios = por su unidad.
- La pantalla **debe** mostrar el desglose que calcula el servidor; no calcula dinero, y lo que se muestra es lo que se
  guarda. Cada línea dice: concepto (nombre congelado), dientes o arcada, unidad de cobro (las de R-91, también
  «incluido» y la celda «por prótesis» o «por pieza» del removible), cantidad, precio unitario, origen del precio (lista o
  precio especial; en cotizaciones anteriores a C1, también segmento con su regla o su excepción), importe bruto, trato de repetición, descuento, ajuste con su
  motivo y neto (§10.15). Abajo:
  subtotal; descuento del dentista, si el laboratorio lo activó; recargo de urgencia de cada trabajo urgente, como
  «Urgencia {x} % sobre ${base}»; y total. **Retirado (David, 2026-12-05):** no hay panel «¿Cómo se calcula?» ni otra
  nota con fórmulas en pantalla.
- **No debe** existir otra forma de cobrar: ni conceptos combinados «trabajo — material», ni un material a $0 para el
  «todo incluido», ni el tamaño escrito en el nombre, ni un total libre.

- **Origen:** Decisión de David C1, C3, DP1, DP2, DP3 y DP14.

##### R-91 · Cada concepto declara su unidad de cobro, de una lista cerrada

- Cada versión de concepto **debe** declarar una unidad de esta lista. El cálculo **debe** usar la unidad declarada,
  nunca el nombre ni la categoría.

| Unidad | Qué cuenta la cantidad | De dónde sale la cantidad | Ejemplo (Vértice) |
|---|---|---|---|
| Por pieza | cada diente de la línea | odontograma | Corona; Zirconia monolítica; Provisional PMMA fresado; Encerado; Dientes de alta estética |
| Por unidad de puente | cada unidad del puente, pilar o póntico | dientes del puente | Puente (por unidad) |
| Por papel de puente | pilares y pónticos con precio propio | papeles del puente | — (Vértice cobra igual cada unidad) |
| Por arcada | cada arcada elegida en la línea | arcadas de la línea | Modelo impreso 3D (por arcada); Prótesis híbrida PMMA (por arcada) |
| Por aparato | un aparato; una guarda cubre una arcada | entero ≥ 1 | Guarda tipo Michigan; Placa Hawley con tornillo |
| Por prótesis | una prótesis removible: celda de la tabla, total o sobredentadura | 1 por arcada | Parcial acrílica unilateral 1 a 3; Total termocurable |
| Por gancho | cada gancho de ese concepto que no va incluido | ganchos marcados | Gancho colado adicional |
| Por cantidad | lo que se captura | entero ≥ 1 | Escaneo intraoral; Rebase; Guía quirúrgica |
| Incluido | va dentro de otro concepto; nunca tiene precio | se anota | Conectores y retenedores del esquelético; dientes de stock; material del provisional |

- Colores, tipo de removible y pruebas «no se cobran»: no son conceptos, así que no tienen unidad ni precio posible.
- En el modelo, la base del removible con tabla guarda la unidad `celda`, porque cada celda declara si cobra «por
  prótesis» o «por pieza» (DP23, R6). La columna existente `unit` sigue siendo la unidad de producción (conjuntos que
  avanzan unidos), no la de cobro.
- Cada celda de la tabla del removible y cada extra declaran también su unidad de cobro.
- El catálogo, el selector y el desglose **deben** mostrar la unidad.
- Cambiar la unidad de un concepto **debe** crear una versión nueva del concepto y exige un precio nuevo: el precio queda
  ligado a la unidad (R-100).
- **No debe** existir la unidad «libre».

- **Origen:** Decisión de David C1.
- **Modelo:** §5.5.

##### R-92 · La cantidad cobrable sale de la captura clínica

- En las unidades por pieza, por unidad o papel de puente, por gancho y por prótesis, el servidor **debe** contar la
  cantidad en el odontograma y en la deducción del removible. Nadie la escribe para cuadrar: por pieza, los dientes de la
  línea; puente por unidad, los dientes de la estructura (o los de cada papel, si el concepto cobra por papel); removible
  por pieza, las piezas deducidas; pieza o gancho adicional, los marcados menos los incluidos.
- En la unidad por arcada, la cantidad **debe** ser el número de arcadas elegidas en la línea.
- En las unidades por aparato y por cantidad, la cantidad **debe** ser un entero mayor que 0. Un valor no válido **debe**
  rechazarse con un mensaje que diga el campo; **no debe** corregirse, redondearse ni recortarse en silencio.
- Cada línea **debe** decir qué dientes la forman.
- La cantidad del trabajo como unidad de producción no cambia por esto: son dos datos distintos (R-29).

- **Origen:** Decisión de David C1, C5 y C17.

##### R-93 · «Incluido» es una unidad, no un precio

- Un concepto con unidad «incluido» **no debe** tener precio: la lista **debe** rechazar un precio para él.
- **No debe** sumar ni admitir descuento. El desglose **debe** mostrarlo como «incluido en <concepto>», sin importe.
- En removible son «incluido» los conectores y retenedores del esquelético, los dientes de stock y los ganchos
  incluibles dentro de lo que la celda incluye (DP23 R7 y R13).
- Un precio 0 **no es** «incluido» (R-103).

- **Origen:** Decisión de David, C2 y DP23 («lo incluido se declara "incluido", no $0»).

##### R-94 · Lo que nunca se cobra

- **Elementos enviados:** **deben** vivir fuera del modelo de precios, sin precio posible, y **no deben** entrar a la base
  del recargo (C4, DP28).
- **Pruebas:** son parte de la orden y ninguna se cobra (DP27). El catálogo de pruebas **no debe** admitir precio. La
  placa base con rodillos es material, no prueba: se cobra si el laboratorio la da de alta como extra (DP23 R14).
- **Estado del diente:** Normal, Ausente o Implante describen la boca y **nunca** cobran; solo cobran las líneas
  (DP24). Un diente ausente solo puede estar en una línea como póntico o como diente repuesto. Ausente con corona, pilar,
  gancho o anclaje **debe** bloquearse.
- **Atributos clínicos:** colores, tipo de removible y los atributos del odontograma estilo exocad (tipo de póntico, tipo
  de pilar, conectores puestos a mano, color por diente) **no deben** cambiar el precio. Si el laboratorio cobra distinto,
  crea conceptos distintos, como en las coberturas de guarda (DP12 §2.2).

- **Origen:** Decisión de David, C4, DP28, DP27 y DP24.

#### 6.5.2 De dónde sale el precio

##### R-95 · Precio de lista

- El precio de lista de un concepto **debe** salir de la lista predeterminada activa del laboratorio.
- **Debe** guardarse como numeric(14,2) y viajar como texto decimal.
- Un precio retirado **debe** contar como faltante (R-102).


##### R-96 · El segmento es una regla: porcentaje, alcance y redondeo

- **Retirada (C1, David 2026-11-09):** hay una sola lista de precios y el 10% por pago anticipado es la única promoción.
  El segmento ya no cotiza, no descuenta, no se configura ni se asigna; el precio sale de la lista propia del cliente o
  de la predeterminada. `customer_segments` y `customer_segment_scopes` se conservan sin uso.
  *El texto que sigue es el de la regla del 2026-10-19 y se conserva solo como antecedente: ya no rige.*

- **Decisión de David del 2026-10-19 (prevalece sobre lo que sigue):** el laboratorio solo da descuento por segmento
  (Premium y pronto pago) y no por dentista (R-107 queda apagado). Cada concepto tiene su precio de lista y el de cada
  segmento, ya con el descuento, en la lista propia del segmento; sin precio ahí, o sin segmento, se cobra el de lista.
  La pantalla de Segmentos ya no pide porcentaje (se guarda 0; uno anterior se avisa y queda en 0 al editarlo). Un
  segmento sin alcance ni paso declarados aplica a todos los pares (tipo, clase) y redondea al centavo: darlo de alta en
  Configuración basta y la cotización ya no responde 409 por eso.

- Un segmento **debe** declarar tres cosas, sin valores por defecto:
  - el **porcentaje** de descuento sobre la lista (0 a 100);
  - el **alcance**: los pares (tipo de trabajo, clase de concepto) donde aplica;
  - el **paso de redondeo** del precio resultante: centavo, peso o decena, siempre mitad hacia arriba.
- Precio de segmento = redondear(lista × (100 − %) / 100, paso). Se calcula al cotizar. **No debe** capturarse precio por
  precio ni quedar viejo: si cambia la lista, el precio de segmento cambia solo. Sus excepciones son precios fijos por
  concepto, en la lista propia del segmento (R-97).
- Fuera del alcance, la línea **debe** usar el precio de lista (o el especial). Un segmento inactivo no aplica.
- **Tablero actual (decisión de David del 2026-10-06, AUD-26):** mientras no exista el paso por segmento, el precio de
  segmento se redondea al centavo, mitad hacia arriba, y se multiplica por la cantidad (§7.0); el total es la suma de las
  líneas. La cotización, el cargo, las pruebas y el oráculo coinciden.
- Dentistas y clínicas pertenecen a segmentos a través de su cliente (R-101); el descuento del dentista se suma solo si
  el laboratorio lo activa (R-107); la cotización no usa valores por defecto (R-111).
- **Ejemplo (Vértice, configuración de ejemplo):**

| Segmento | Regla | Alcance | Precios de la lista de Vértice reproducidos |
|---|---|---|---|
| Convenio clínicas | −10 %, a la decena | fija/principal, fija/material, implantes/principal, implantes/material, removible/principal, guardas/principal, ortodoncia/principal, ortodoncia/extra | 93 de 93, con 3 excepciones: 2 a precio de lista (prótesis híbrida PMMA y de zirconia) y la reparación de aparato a 360 |
| Maquila laboratorios | −20 %, a la decena | fija/principal, fija/material, implantes/principal, implantes/material | 26 de 26, con 2 excepciones (las híbridas, a precio de lista) |

  Las clases son las de la SPEC (§5.5: `principal`, `material`, `extra`), con la configuración de ejemplo de §7.10:
  corona y pilar sobre implante y las híbridas pasan a Implantes, Vértice da de alta en Implantes los materiales de fija
  que usa en coronas sobre implante, y la reparación de guarda y la de aparato pasan a Servicios (R-88). En el catálogo de
  Vértice las categorías son otras (fija/tratamiento, removible/material, oclusal/material, ortodoncia/extra). Por eso
  necesitan excepción las híbridas, que Vértice no rebaja y que en la SPEC son `implantes/principal`, y la reparación de
  aparato, que Vértice tiene en ortodoncia/extra y la SPEC en Servicios.
  Corona 400 → 360. Puente 450 → 405 → 410. Zirconia monolítica 900 → 810. Encerado 150 → 135 → 140. Total termocurable
  2,600 → 2,340. Quedan fuera de la regla los servicios (también la reparación de guarda y la de aparato, que son de
  Servicios por R-88), los ganchos, los repuestos, los extras del removible y de la guarda, y la caracterización
  gingival. La lista de Convenio rebaja la reparación de aparato (400 → 360): como el concepto es de Servicios, fuera del
  alcance, esa rebaja es una excepción explícita del segmento (R-97). La reparación de guarda no tiene rebaja y se
  cobra a precio de lista. Por eso CASO-033, de un dentista de Convenio, paga el modelo impreso a precio de lista.
  El conteo con las clases de la SPEC se corrió en `calc-spec.mjs` (v2, rehecha el 2026-10-05 con las clases de §5.5,
  como aprobó David, DEC-CAP-109): Convenio 93 de 93 con 3 excepciones y Maquila 26 de 26 con 2
  (`resultados-spec.json` → `segmentos_como_regla`).

- **Origen:** Decisión de David C3, DP1 y DP3.
- **Modelo:** §5.6.

##### R-97 · Excepciones del segmento

- **Retirada (C1, David 2026-11-09):** sin segmentos no hay excepciones de segmento. Un precio distinto para un cliente
  se pacta con su lista propia (precio especial, R-98).
  *El texto que sigue es el de la regla del 2026-10-19 y se conserva solo como antecedente: ya no rige.*

- Un segmento **puede** tener excepciones: un precio fijo para un concepto. La excepción **debe** ganar sobre la regla.
- Una excepción **debe** darse de alta y de baja de forma explícita, con motivo, quién y cuándo. Vaciar un campo **no
  debe** borrarla en silencio.
- Al cambiar la lista, las excepciones **no** se recalculan. La pantalla de segmentos **debe** señalarlas para revisión
  cuando su precio quede por encima del de lista.
- **Ejemplo (Vértice, configuración de ejemplo):** Convenio tiene 3 excepciones: las dos híbridas a precio de lista y
  la reparación de aparato a 360, un concepto de Servicios (R-88) fuera del alcance de la regla que su lista sí rebaja
  (R-96).

- **Origen:** Decisión de David, C3 («regla más excepciones»).

##### R-98 · Precio especial del cliente

- El laboratorio **puede** fijar el precio especial de un concepto para un cliente (clínica o dentista independiente).
- El precio especial **debe** ganar sobre la lista predeterminada (C1, David 2026-11-09: ya no hay segmento que
  acumular). Así no se acumulan dos rebajas que nadie pactó.

- **Origen:** Decisión de David, C3 («lista, segmento, especial»). Decisión de David (2026-10-04): DEC-CAP-51 (b), el precio especial excluye el segmento.

##### R-99 · Orden de búsqueda del precio y origen visible por línea

- El servidor **debe** resolver el precio **línea por línea**, no una sola lista para toda la orden, en este orden:

| Paso | Fuente | Origen que muestra la línea |
|---|---|---|
| 1 | Precio especial del cliente | «especial» |
| 2 | Lista predeterminada | «lista» |
| — | Ninguna | «sin precio» (R-102) |

- La línea **debe** congelar el origen y sus referencias: lista y cliente (R-114). Retirados (C1, David 2026-11-09) los pasos de
  segmento (excepción y regla): las cotizaciones guardadas con origen «segmento» se muestran tal cual.

- **Origen:** Decisión de David, C3. Sustituye FIN-16 (a) por la regla del segmento con excepciones (C3; DEC-CAP-51 c).

##### R-100 · Precio por concepto y clave de precio

Un concepto puede tener más de un precio: uno por papel (puente por papel) o uno por celda (removible). La clave de
precio los distingue: `unico` para los conceptos de un precio; `pilar_puente` y `pontico` para el puente por papel; la
clave de la celda en el removible. El precio sigue siendo por concepto, no por versión: si una versión nueva cambia la
unidad de cobro o las celdas, el comando de catálogo lista los precios que hay que revisar, y la celda nueva no tiene
precio hasta que se capture.

- **Origen:** 2: precio por unidad o por papel).
- **Modelo:** §5.6.

##### R-101 · Qué segmento aplica

- **Retirada (C1, David 2026-11-09):** ya no se aplica ningún segmento. El precio sale del cliente responsable por una
  sola lista: precio conservado > lista propia del cliente > lista predeterminada.
  *El texto que sigue es el de la regla del 2026-10-19 y se conserva solo como antecedente: ya no rige.*

- **Debe** aplicar el segmento del **cliente responsable** de la orden (clínica o dentista independiente), como ya hace
  Inovatech. Un dentista independiente es cliente, así que su segmento es el suyo: así dentistas y clínicas pertenecen a
  segmentos.
- Un segmento inactivo **no debe** aplicar. Desactivarlo **debe** mostrar a qué clientes afecta.
- Un dentista de una clínica **no** tiene un segmento propio que prevalezca sobre el de su clínica: cotiza el segmento
  del cliente que paga y el dentista aporta solo su descuento, si el laboratorio lo activa (R-107; DP3; DEC-CAP-51).
- No hay orden sin dentista (DP20): desaparece el cobro «a lista sin descuento» de.

- **Origen:** Decisión de David DP3 («dentistas y clínicas pertenecen a segmentos») y DP20. Decisión de David (2026-10-04): DEC-CAP-51 (a), cotiza el segmento del cliente que paga.

#### 6.5.3 Sin precio, sin cargo e incluido

##### R-102 · Nada sin precio suma $0

- Un concepto sin precio (sin lista, precio retirado, precio 0 no declarado o celda del removible inactiva) **debe**
  generar una línea «Sin precio». Quien ve importes la ve en el desglose; quien no, ve «faltan precios: …».
- La orden con alguna línea sin precio **puede** guardarse (borrador, presupuesto o pedido) con el importe «Sin cotizar».
  **Nunca** debe mostrarse ni sumarse como $0.00.
- La orden **no debe** aceptarse ni pasar a producción mientras tenga líneas sin precio: 409 `ACEPTACION_INCOMPLETA` ›
  `PRECIOS_PENDIENTES`, con la lista de líneas (V-080).
- El precio se resuelve en el catálogo por quien lo administra: precio de lista o precio especial.
  En removible, activando la celda desde el modal de DP9.
- **No** hay precio manual por línea para aceptar sin esperar al catálogo (DEC-CAP-86): lo que falte se resuelve en el
  catálogo, como DP9.
- Los mensajes de §8.7 aplican estas reglas de precio junto con R-103 a R-105, R-115 y R-130.

- **Origen:** Decisión de David C2 y DP9.

##### R-103 · Sin precio, sin cargo e incluido son cosas distintas y se ven distintas

Catálogo, carga de precios y desglose **deben** distinguir estas marcas, sin ocultar ninguna línea con importe 0 o sin
precio:

| Marca en el desglose | Qué es | Efecto |
|---|---|---|
| «Sin precio» | No hay fila vigente en la lista, el precio está retirado, es un 0 no declarado o la celda del removible está inactiva | No suma; bloquea la aceptación (R-102) |
| «Sin cargo» | Precio 0 declarado a propósito en el catálogo, con motivo (1 a 500) y confirmación | Suma 0 a propósito y se ve |
| «Incluido en {concepto}» | Lo declara el concepto con la unidad «incluido»; nunca se captura como precio 0 (R-93) | No suma ni admite descuento |
| «No se cobra» | Colores, elementos enviados y pruebas: no son conceptos con precio | — |
| «Sin cotizar» | Importe de la orden o del trabajo que aún no existe | Nunca se muestra $0.00 |

- «Sin cargo» se muestra sin importe: no se escribe «$0.00» junto a la marca, porque R-76 pide no mostrar un precio cero (decisión 20 de cierre, David 2026-10-21). Un precio 0 sin la marca «sin cargo» cuenta como sin precio. Lo que va dentro de otro concepto no es «sin cargo»: es
  «incluido».
- La lista rechaza un precio para un concepto cuya versión vigente es «incluido», y un disparador lo repite.
- Las filas de hoy con precio 0 no se declaran solas: la migración las retira con el retiro lógico que ya existe (037),
  con motivo, y cuentan como faltantes hasta que el laboratorio haga una de tres cosas (V-081): ponerles precio,
  declararlas «sin cargo» o, si van dentro de otro concepto, declararlas «incluido» con una versión nueva del concepto con
  unidad «incluido» (R-93). Lo que §7.10 muestra «incluido» (dientes de stock, material de provisional, cera, ganchos
  forjados, conectores) es esta tercera salida, no «Sin cargo».

- **Origen:** Decisión de David C2 y DP23 («lo incluido se declara "incluido", no con precio cero»).
- **Modelo:** §5.6.

#### 6.5.4 Descuentos y ajustes

##### R-104 · Descuento por línea · Retirada (C5, David 2026-11-09)

- **Retirada (C5 e I-3, David 2026-11-09; ajuste «−», C2 2026-11-10 noche):** ya no hay descuento manual por línea. El 10 % por pago anticipado (R-251) es la única rebaja. El motor quita un descuento guardado o heredado y avisa con `DESCUENTO_RETIRADO`; la API rechaza la acción `descuento` con 400. Lo ya cotizado conserva sus montos guardados.
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*

- Solo el laboratorio, con permiso de economía, **puede** aplicar un descuento a **una** línea: por porcentaje (0 a 100,
  hasta 4 decimales) o por monto (texto decimal), uno solo de los dos.
- El descuento **debe** llevar un motivo elegido de la lista del sistema y un texto de hasta 500 caracteres, con contador,
  obligatorio con «Otro» (R-236; Decisión de David, 2026-10-05, DEC-CAP-83), quién y cuándo, y quedar en la bitácora.
- **Debe** apuntar a la **línea de precio** por su clave: (`work_line_key`, `line_kind`, `price_key`) (R-29, §5.8), no
  al código del concepto ni a la línea de trabajo entera: no puede caer sobre otra línea del mismo concepto. Así, en
  CASO-021 el 16.7 % apunta a (puente, material, único) y no toca la mano de obra; aplicado a toda la línea de trabajo
  daría 5,400 × 16.7 % = 901.80. Si la línea desaparece, su descuento desaparece con ella.
- El descuento aparece en «Historia» solo para el laboratorio y para quien ve importes, leído de la bitácora de la cotización (decisión 19 de cierre, David 2026-10-21).
- Se guarda en la línea de la cotización con su monto calculado y pasa igual a la cotización siguiente mientras la línea
  de precio exista.
- Al guardar o recotizar, si un descuento o un ajuste heredado deja la línea por debajo de 0 (por ejemplo, CASO-069 con
  800 de descuento cuando el precio del Hyrax baja a 700 en el catálogo), el comando **debe** rechazarse con 422 ›
  `DESCUENTO_MAYOR_QUE_LINEA` y la lista de líneas afectadas (R-105); **nunca** se recorta. Sonda S-41.
- Si cambia el concepto, el material o la celda del removible de la línea, su descuento se pierde, con aviso antes de
  guardar, y el laboratorio lo vuelve a aplicar, porque el motivo se dio sobre otro precio (R-235; Decisión de David,
  2026-10-05, DEC-CAP-110).
- El descuento por porcentaje **debe** calcularse sobre lo que queda de la línea: su importe menos el trato de
  repetición (R-203, §7.0). Se calcula en positivo y se redondea al centavo, mitad hacia arriba (R-110). En una
  repetición con 50 % y un 60 % de descuento por línea, el descuento es 60 % de la mitad que queda.
- **Ejemplos (Vértice):** CASO-021, zirconia del puente 3,600 − 16.7 % (601.20) = 2,998.80; CASO-022, base 2,300 − 390 =
  1,910; CASO-033, modelo impreso 350 − 250 = 100; CASO-069, Hyrax 1,400 − 800 = 600.

- **Origen:** Decisión de David DP6 y DP25 (motivos: 500); Decisión de David (2026-10-05, DEC-CAP-83): motivo de una lista general del sistema más texto. Decisión de David (2026-10-05, DEC-CAP-110): el descuento se pierde si cambia el concepto, el material o la celda de su línea.
- **Modelo:** §5.8.

##### R-105 · Un descuento mayor que la línea se bloquea · Retirada (C5)

- **Retirada con R-104 (C5, 2026-11-09; C2, 2026-11-10 noche):** sin descuentos por línea ni ajustes «−», ninguna línea puede
  quedar por debajo de 0 por una rebaja. El 10 % por pago anticipado nunca supera el total (R-251).
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*

- Si un descuento, o la suma de los descuentos y ajustes a la baja, deja la línea por debajo de 0, el comando **debe**
  rechazarse con un mensaje que diga la línea, lo que queda de ella y el descuento (V-083).
- Vale también para un descuento o ajuste **heredado**: al guardar una edición o al recotizar, si el nuevo precio, la
  nueva cantidad o la lista dejan la línea por debajo de 0, el comando se rechaza con 422 ›
  `DESCUENTO_MAYOR_QUE_LINEA` y la lista de líneas (R-104, §7.11).
- **Nunca** debe recortarse en silencio.

- **Origen:** Decisión de David, DP6 (opción A).

##### R-235 · El descuento de una línea se pierde si cambia su concepto, su material o su celda · Retirada (C5)

- **Retirada con R-104 (C5, 2026-11-09):** ya no hay descuento de línea que perder.
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*

- Si una edición cambia el concepto, el material o la celda del removible de una línea de precio con descuento, el
  descuento **debe** quitarse: no pasa a la cotización siguiente.
- La pantalla **debe** decirlo antes de guardar: «El descuento de {línea} se quitará porque cambió {qué}.» (V-319).
- El laboratorio lo vuelve a aplicar, si procede, con su motivo (R-104).
- Un descuento cuya línea conserva concepto, material y celda pasa a la cotización siguiente (R-104); si el nuevo precio,
  la nueva cantidad o la lista lo dejan por debajo de 0, se rechaza (R-105).
- **Ejemplo:** CASO-069 con su descuento de 800 sobre el Hyrax (1,400); se cambia el aparato por otro de 700 (ejemplo):
  el descuento se quita con aviso y la línea queda en 700, sin bloqueo (sonda S-44).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-110: aprueba la recomendación «se pierde, y la pantalla lo dice antes de guardar»): el motivo del descuento se dio sobre otro precio.
- **Modelo:** §5.8.

##### R-106 · Ajuste por línea con motivo; no hay total libre

- **Cambia (David, C2 2026-11-10 noche):** solo queda el ajuste **a la alza** («+», cobrar más por algo extra), con su motivo
  escrito, quién y cuándo. El ajuste a la baja («−») se retira: la API rechaza `sign '-'` con 400 y el motor quita un ajuste
  «−» heredado con aviso `DESCUENTO_RETIRADO`. Lo que sigue sobre ajustes a la baja ya no rige.

- El laboratorio **puede** corregir el precio de una línea con un ajuste a la alza o a la baja, con motivo, quién y
  cuándo. El desglose **debe** mostrarlo en la línea como «ajuste».
- **No debe** existir un importe manual de toda la orden que reemplace o borre el desglose.
- Un ajuste **no debe** dejar la línea en negativo (R-105).
- **Cruce con AUD-28 (decisión de David del 2026-10-06):** el tablero actual conserva el importe manual de toda la orden,
  solo cuando falta un precio, con motivo, con permiso de economía y en la bitácora, y puede ser 0 (AUD-27). **Decisión de
  David del 2026-10-07 (AUD-41):** esta regla manda en la captura nueva; AUD-27 y AUD-28 se retiran cuando F3 sustituya
  la aprobación del tablero.

- **Origen:** Decisión de David (2026-10-04): DEC-CAP-86, tampoco hay precio manual por línea; lo que falte se resuelve en el catálogo.

##### R-107 · Descuento del dentista, solo si el laboratorio lo activa · Retirada (C5, David 2026-11-09)

- **Retirada (C5, David 2026-11-09; PLA-02/PLA-03, 2026-11-10):** el 10 % por pago anticipado (R-251) sustituye al descuento
  del dentista. Se retiran `comercial.descuento_dentista` y el % de la ficha del doctor (PR #135); migración 223. Las columnas del descuento se borraron en la migración 231 (David 2026-11-27).
  *El texto que sigue es el de la regla anterior y se conserva solo como antecedente: ya no rige.*

- La política `comercial.descuento_dentista` (configuración versionada, sin valor por defecto) **debía** decir (retirada, C5; ya no rige):
  - si el laboratorio usa el descuento del dentista (`activo`);
  - si ese descuento aplica también sobre las líneas con precio especial (`aplica_sobre_precio_especial`);
  - su tope.
- Cada dentista **puede** tener su % en su ficha (vacío = sin descuento; si existe, mayor que 0 y hasta 100), que cambia
  quien tiene permiso de economía, con auditoría del antes y el después. Sin % no hay descuento.
- Activo: el % del **dentista solicitante** **debe** aplicarse sobre el subtotal de cada trabajo (después del precio de
  lista o especial, los descuentos y los ajustes de línea), como línea propia: «Descuento del dentista x % sobre $s». Ya no hay segmento con el que acumularse (C1, David 2026-11-09). Se guarda en los totales del trabajo de cada cotización: %, base y monto (R-108).
- Inactivo: **no debe** aplicarse, aunque el dentista tenga %.
- Se aplica por trabajo, no sobre la orden, porque la urgencia es por trabajo (DP14) y su base va después de este
  descuento (DP2). Con un mismo % el total solo puede diferir por redondeo.
- **Ejemplo:** CASO-007 con 10 % activo: 900 − 90 = 810 (sonda S-06).

- **Origen:** Decisión de David DP3 y DP2.
- **Modelo:** §5.4 y §5.8.

#### 6.5.5 Recargo de urgencia y aritmética

##### R-108 · El recargo va al final

- **Cambia (C5, 2026-11-09):** sin descuento del dentista, la base del recargo es el subtotal del trabajo (sus líneas con
  precio de lista o especial, ajustes «+» y trato de repetición). Los ejemplos con «10 % del dentista» o «10 % de
  descuento en la línea» ya no se dan. El 10 % por pago anticipado se calcula **después**, sobre el total de la
  cotización con la urgencia ya incluida (R-251): no cambia la base del recargo.

- Base del recargo de un trabajo = subtotal del trabajo − descuento del dentista. Es decir, la suma de los netos de sus
  líneas, ya con precio de lista o especial, descuentos, ajustes y trato de repetición, menos el descuento del
  dentista.
- Ninguna línea del trabajo urgente se excluye de la base: es el importe ya calculado completo, después de todo
  (precio de lista o precio especial, descuento del dentista si está activo, descuentos y ajustes por línea)
  (Decisión de David, 2026-10-05, DEC-CAP-50). Como la urgencia es por trabajo (DP14), la base es el importe
  completo de cada trabajo urgente; en una orden de un solo trabajo, o si todos sus trabajos son urgentes, es toda la
  orden.
- Recargo = base × % / 100, al centavo, mitad hacia arriba. **Nada** se aplica después del recargo.
- Cada cotización guarda, por trabajo vigente, su subtotal, el descuento del dentista, la base y el monto del recargo,
  quién fijó el % y cuándo, y su total. Así el recargo se calcula una sola vez, va al final y queda dentro del total que
  recibe cobranza. El total de la cotización es la suma exacta de los totales de sus trabajos. Después del
  congelamiento de la orden no hay cotizaciones nuevas (R-117).
- **Ejemplos:** CASO-007: 900 × 30 % = 270 → 1,170. CASO-024: 1,900 × 30 % = 570 → 2,470. Variantes de CASO-007: con 10 %
  del dentista, 1,053; con el segmento Convenio, 1,066 (retirado por C1, David 2026-11-09: sin segmento ese total ya no se da); con 10 % de descuento en la línea, 1,053. Ejemplo de David
  (DEC-CAP-50): importe calculado 1,500 con 20 %: se agregan 300 y el total es 1,800 (sonda S-42).

- **Origen:** Decisión de David DP2 (2026-10-04; ERP-DECISIONES-PENDIENTES §0.1, punto 5), DP1, DP3 y DP14; DEC-CAP-50 (2026-10-05).
- **Modelo:** §5.8 (`order_quote_works`).

##### R-109 · El recargo es una línea propia, calculada una sola vez

- El recargo **debe** ser una línea del desglose de su trabajo, al final, con su %, su base y su monto: «Urgencia x %
  sobre $base = $recargo» (Decisión de David, 2026-10-05, DEC-CAP-50).
- **Debe** estar siempre dentro del total que se guarda y que recibe cobranza.
- La orden **debe** congelar, por trabajo, el %, la base, el monto, quién fijó el % y cuándo.
- **No debe** existir un botón «Actualizar costo» ni otro cálculo del recargo en la pantalla. El aviso a la clínica
  **debe** mostrar el total real.
- El recargo se recalcula en cada versión de la cotización, porque la base puede cambiar antes de producción. El % no
  cambia solo.

- **Origen:** Decisión de David, DP1 («el recargo se redondea al mostrar la cotización») y DP2 (va al final, dentro del total); DEC-CAP-50 (2026-10-05): se suma al final, como renglón propio con %, base y monto.

##### R-110 · Dinero como texto y numeric; redondeo al centavo por línea

- El dinero **debe** viajar como texto decimal con 2 decimales en la API y guardarse como `numeric(14,2)`. Los
  porcentajes, como texto decimal con hasta 4 decimales y `numeric(7,4)`, con CHECK de 0 a 100; el % de urgencia, con
  hasta 2 decimales y `numeric(5,2)` (DEC-CAP-62; R-130). Las cantidades, en
  `numeric` positivo. **Nunca** en flotante.
- Todo importe que sale de un %, sea descuento de línea, descuento del dentista, recargo o trato de repetición, **debe**
  calcularse sobre su línea o su trabajo y redondearse al centavo, mitad hacia arriba, en el momento en que se calcula, y
  guardarse ya redondeado. Las sumas son exactas.
- El monto se calcula siempre **en positivo**, se redondea y después se resta o se suma. Un monto que se guarda con signo
  negativo (por ejemplo `repetition_adjustment_amount`) es ese monto positivo con el signo puesto después: −2.175 se
  guarda −2.18, nunca −2.17. Equivale a «mitad alejándose de cero», como `round(numeric)` de PostgreSQL.
- El total **no debe** volver a redondearse: es la suma exacta de los totales de sus trabajos. El recargo se redondea al
  mostrar la cotización: lo que se muestra es lo que se guarda.
- El precio de segmento se redondeaba al paso de su regla (R-96); retirado por C1 (David 2026-11-09): el precio sale de la lista, al centavo.
- **Ejemplos:** 55 × 7.3 % = 4.015 → 4.02; 13.45 × 30 % = 4.035 → 4.04; 4.35 × 50 % = 2.175 → 2.18.
- Este redondeo sustituye al redondeo del total de `comercial.precios` y responde FIN-16 (b).

- **Origen:** Decisión de David DP1.

##### R-111 · Políticas de precio en configuración versionada, sin valores por defecto

Las políticas de precio **deben** vivir en configuración versionada, sin valores por defecto:

| Política | Dónde | Campos | Sin configuración |
|---|---|---|---|
| Reglas de precio | `comercial.precios` (existe, cambia) | `precio_por_segmento` retirado (C1, David 2026-11-09); `mostrar_iva_incluido` (sin efecto). El redondeo del total deja de aplicarse a la cotización (R-110) | 409 `CONFIGURACION_PENDIENTE` al cotizar |
| Descuento del dentista | `comercial.descuento_dentista` (nuevo) | `activo`; `aplica_sobre_precio_especial`; tope en porcentaje | 409 `CONFIGURACION_PENDIENTE` al cotizar **Retirado (C5, PR #135, David 2026-11-09): el ámbito ya no existe.** |
| Trato de cobro de la repetición | `ordenes.repeticion` (nuevo) | por cada código del catálogo técnico `motivos_repeticion`: trato (cobro completo, sin cargo o descuento) y su % si es descuento | 409 `CONFIGURACION_PENDIENTE` al crear una repetición con un motivo sin trato |

- Listas de precios, precios especiales y la tabla del removible **son datos del catálogo**, versionados y con
  bitácora, no constantes de código. Los segmentos y su redondeo se retiraron (R-96, C1, David 2026-11-09).
- **Ningún** valor de política **debe** vivir en el código.

- **Origen:** Decisión de David DP1 (redondeo por línea, total = suma), DP3 y DP13.
- **Modelo:** §5.12.

#### 6.5.6 Cotización, recotización y congelamiento

##### R-112 · El servidor cotiza; la pantalla muestra lo que cotiza el servidor

- El servidor **debe** calcular el precio de cada línea, los descuentos, el recargo y el total, en PostgreSQL, para todos
  los tipos de trabajo y todos los actores.
- La pantalla **debe** pedir la vista previa al servidor con los mismos datos que guardará (lectura, sin escribir). **No
  debe** calcular por su cuenta.
- Los comandos de captura de la clínica **no deben** llevar importes, precios ni descuentos: el esquema estricto los
  rechaza (400).


##### R-113 · La cotización que vale es una versión guardada

La cotización que vale es una versión guardada, no un cálculo vivo. La vista previa del laboratorio al capturar no se
guarda. En el portal, la cotización previa la ven solo el dentista independiente y quien en la clínica ve precios, y al
guardar o enviar se guarda la que aceptaron (R-22, R-233).

- El laboratorio guarda cotizaciones al registrar o editar la orden, con «Guardar cotización» durante la revisión, al
  recotizar y al aceptar. En el portal se guarda la que acepta quien ve precios (R-233), calculada por el servidor con
  el catálogo del laboratorio: la clínica no fija precios. Quien guarda o cambia una cotización que verá la clínica debe poder ver importes. Quien acepta
  sin poder verlos no guarda ni cambia la cotización: acepta solo si la cotización guardada está completa y actualizada
  (R-171); si no, responde 409 `ACEPTACION_INCOMPLETA` y la orden espera a quien ve importes (decisión de David,
  2026-10-05, DEC-CAP-76).
- Una edición del personal o de un dentista de la clínica no guarda cotización: la cotización guardada deja de
  mostrarse a la clínica hasta que el laboratorio guarde otra; la de quien ve precios guarda la que vuelve a aceptar
  (R-173, R-233).
- Antes de producción, al guardar, el laboratorio cotiza la orden con el catálogo, los precios, los descuentos y el
  recargo vigentes, en una versión nueva, viendo la cotización inicial junto a la nueva, línea por línea; si el total
  cambia, indica el motivo (R-115). Desde producción nada se recotiza (R-117).
- Un cambio del catálogo, de la lista o de las reglas no cambia una cotización ya guardada: llega a la orden solo
  cuando el laboratorio guarda una cotización nueva antes de producción.
- Una cotización está desactualizada si cambió algo que cotiza: la versión de un trabajo, el cliente o el dentista
  solicitante, o el % de urgencia (§5.8). Con ella no se acepta la orden ni pasa a producción, y la clínica deja de
  verla. Enviar, convertir el presupuesto o cambiar las fechas **no** la desactualiza, aunque suba `orders.revision`.
- Las filas de hoy de `order_price_lines` pasan a la cotización 1 de su orden, como «legado». Son las únicas filas
  viejas: no se importan órdenes (DP31).

- **Origen:** Decisión de David DP26 (la clínica ve el precio solo cuando el laboratorio guarda la orden; cambiada el 2026-10-05 en esta parte: abajo), DP1 (lo que se muestra es lo que se guarda), DP22 (antes de producción solo el laboratorio recotiza) y C2, 2026-10-04; DEC-CAP-36 (2026-10-04: al guardar, el laboratorio cotiza con los precios vigentes viendo la cotización inicial). Decisión de David (2026-10-05, segunda ronda): en el portal, quien ve precios los ve al capturar y guardar o enviar es aceptarlos; la cotización que vio se guarda como la inicial.
- **Modelo:** §5.8 (`order_quotes`).

##### R-114 · Cada línea congela lo que cotizó

- Cada línea de una cotización **debe** guardar: concepto y versión; nombre; tipo de trabajo; unidad; cantidad; dientes y
  papel; línea de la que depende su material; precio unitario; origen y referencias (lista y cliente; el segmento, con revisión, % y paso, solo en cotizaciones anteriores a C1); importe; descuentos (tipo, valor, importe, motivo, quién, cuándo); ajuste; trato de repetición;
  neto; estado (con precio, sin cargo, sin precio, incluido).
- Rótulos de la comparación de cotizaciones: cada línea se rotula «{concepto} · versión N»; las dos cotizaciones, «Cotización
  inicial» y «Cotización actual»; el desglose tiene las columnas «Trabajo» y «Repetición» (decisión 21 de cierre, David 2026-10-21).
- Hay una línea de precio por concepto cobrable y clave de precio: la mano de obra y su material son dos líneas, la del
  material ligada a la que lo pide; un puente por papel son dos (pilares y pónticos). El descuento del dentista y el
  recargo son de cada trabajo y van en sus totales (R-108).
- Orden del cálculo de una línea: importe bruto → trato de repetición → descuento de la línea → ajuste = neto (0 o más).
  Un CHECK impide un neto negativo (DP6).
- Cada trabajo **debe** guardar: subtotal; descuento del dentista (%, base, importe); base del recargo; % de urgencia;
  recargo; total del trabajo.
- Las cotizaciones **deben** ser de solo alta. Todas las vistas (detalle, portal, impresión, exportación) **deben** leer la
  línea guardada, nunca el catálogo de hoy.
- La tabla existente `order_price_lines` se amplía para guardar las líneas de cada cotización (varias por trabajo); los
  módulos que hoy leen una línea por trabajo pasan a leer el total del trabajo (R-02).

- **Origen:** Decisión de David C2 («la orden congela nombre y precio de cada línea»), C1, C3, C11, DP1, DP2, DP3 y DP6.
- **Modelo:** §5.8.

##### R-115 · Antes de producción el laboratorio edita y guarda con precios vigentes, viendo la cotización inicial

Después del alta es común que al dentista se le olviden cosas. Antes de que la orden pase a producción:
- El laboratorio **debe** poder editarla: agregar o cambiar conceptos del catálogo, descuentos y el recargo de urgencia.
- Al editar, el laboratorio **debe** ver la cotización inicial de la orden junto a la nueva, línea por línea, con el
  total anterior y el nuevo. La inicial es la que aceptó en el portal quien ve precios al enviar (R-233); si no la hay,
  la primera que guardó el laboratorio.
- Al guardar, la orden **debe** quedar cotizada con el catálogo, los precios, los descuentos y el recargo vigentes, en una
  versión nueva de la cotización. La inicial y las anteriores se conservan (solo alta) y siguen visibles.
- Si el total cambia, el laboratorio indica el motivo y queda en la bitácora (C16).
- Solo el laboratorio cotiza, con permiso de economía. La clínica **nunca** cotiza ni fija precios: acepta, si ve
  precios, la cotización que el servidor calcula con el catálogo del laboratorio (R-233); la edición del personal o de un
  dentista de la clínica no guarda cotización (R-113, R-173).
- Desde que la orden pasa a producción, nada se recotiza (409 `PRECIO_CONGELADO`, R-117).
- Un presupuesto que la clínica convierte en pedido conserva el precio que el laboratorio guardó (R-167), y el
  laboratorio puede actualizarlo antes de producción como cualquier otra orden.

- **Origen:** Decisión de David (2026-10-04, DEC-CAP-36): «el laboratorio podrá, al editar la orden, ver el congelamiento inicial de la misma, pero si agrega catálogo, descuento o costo de urgencia, deberá poder hacerlo y la orden deberá poder guardarse con la actualización de catálogo, precio o costo de urgencia, todo esto antes de pasar a producción». También DP22 (antes de producción solo el laboratorio vuelve a cotizar).

##### R-116 · Si la cotización cambia, la clínica lo ve

Si, antes de producción, una recotización o una edición del laboratorio cambia la cotización que la clínica ya veía (la
que aceptó al capturar, R-233, o la que guardó el laboratorio), la clínica recibe un aviso con las diferencias: el total
anterior y el nuevo. Solo lo reciben los roles que ven importes. La clínica no aprueba esas diferencias: el cambio
vale al guardarse, y solo el laboratorio aprueba cargos (R-230).

- **Retirada por decisión de David (2026-10-05):** lo que esta regla decía sobre volver a aprobar: que, si la política de
  la clínica pedía aprobar los importes, su administrador aprobara la cotización nueva antes de que la orden pasara a
  producción (R-230, V-309).

- **Origen:** Consecuencia de C3 (origen visible) y DP26. Decisión de David (2026-10-05, segunda ronda): si el laboratorio cambia la cotización antes de producción, la clínica recibe aviso con las diferencias, sin aprobarlas; solo el laboratorio aprueba cargos. DEN-01 y E-04 quedan resueltas para la captura (§15.4).

##### R-233 · En el portal, guardar o enviar es aceptar el costo que se vio

En el portal, el dentista independiente y quien en la clínica ve precios (su administrador o, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas) ven, mientras capturan, el
precio del laboratorio de cada renglón de la orden, antes de guardar (R-22). Guardar o enviar la orden es aceptar ese
costo.

- La cotización la calcula el servidor con el catálogo, los precios y las reglas del laboratorio, igual
  que para el laboratorio (R-112). La clínica no fija precios ni los cambia (R-120): el comando de guardar o enviar no
  lleva importes; lleva la referencia de la cotización que se vio.
- Al guardar o enviar, el servidor guarda la cotización que se vio, con quién la aceptó y cuándo (clase
  `aceptada_portal` de `order_quotes`, §5.8). La que queda al enviar es la cotización inicial de la orden: la que el
  laboratorio ve junto a la nueva al editar (R-115).
- Si entre la vista y el guardado cambió algo que cotiza (el catálogo, un precio o la propia orden), el servidor no
  guarda una cotización distinta de la que se vio: la devuelve para que se revise y se vuelva a aceptar (V-318).
- El recargo de urgencia lo fija el laboratorio (R-130): la vista del portal muestra el trabajo urgente con «el recargo
  lo fija el laboratorio» y no lo suma. Una línea sin precio se muestra «Sin precio» y la completa el laboratorio
  antes de aceptar (R-102, R-171).
- Si captura el personal o un dentista de la clínica, la orden se envía sin precios a la vista y sin aceptación de costo; quien ve precios en la clínica ve la cotización cuando el laboratorio la guarda.
- Si quien ve precios edita su pedido antes de la aceptación, ve los precios recalculados y los vuelve a aceptar al
  guardar (R-173).
- Después, si el laboratorio cambia la cotización antes de producción, la clínica recibe aviso con las diferencias, sin
  aprobarlas (R-116). Aceptar el costo no es aceptar la orden: solo el laboratorio acepta (R-170) y solo el laboratorio
  aprueba cargos (R-230).

- **Origen:** Decisión de David (2026-10-05, segunda ronda): el dentista independiente, o quien en la clínica ve precios (el administrador), ve el precio del laboratorio de cada renglón mientras captura, antes de guardar; guardar o enviar la orden es aceptar ese costo; la cotización que vio se guarda como la cotización inicial, con quién la aceptó y cuándo; el personal y los dentistas de clínica siguen sin ver precios; la clínica no fija precios; si el laboratorio cambia la cotización antes de producción, la clínica recibe aviso con las diferencias, sin aprobarlas. Cambia DP26 en la parte de la cotización previa.
- **Modelo:** §5.8 (`order_quotes`, clase `aceptada_portal` y `accepted_*`).

##### R-117 · Al pasar a producción el precio se congela para siempre

Cuando la orden pasa a producción, el comando **debe** congelar la última cotización guardada de **toda la orden**:
nombre, unidad, cantidad, precio, origen, redondeo, descuentos, ajustes y recargo de cada línea. Después, ninguna edición,
recotización ni cambio de catálogo la cambia (409 `PRECIO_CONGELADO`).

- No se recalcula nada al congelar: se congela lo que el laboratorio y la clínica ya veían. La cotización debe estar
  completa: la orden no pasa a producción con líneas sin precio ni con urgencia sin % (R-102 y R-130).
- La incorporación es siempre de la orden completa (CAP-03, David, 2026-10-30/2026-11-10): la orden se congela en el único paso
  a producción y desde entonces no se recotiza. El momento queda en `order_admin.frozen_at`; `approved_at` sigue marcando la
  aceptación (R-118).
- Desde la primera incorporación no se agregan trabajos a la orden: lo que falte se pide en otra orden (R-175).
- Después de producción, una diferencia de precio se resuelve fuera de la captura (cobranza).

- **Origen:** Decisión de David DP22 (2026-10-04: al pasar a producción el precio se congela para siempre) y DEC-CAP-36 (2026-10-04: el cargo nace al pasar a producción; la orden se congela completa en el primer paso). DP1 (lo que se muestra es lo que se guarda).
- **Modelo:** §5.8 y §5.9.

##### R-118 · Aceptar y congelar son dos registros distintos

La aceptación no congela la cotización ni crea el cargo: hasta pasar a producción el laboratorio todavía puede recotizar
(R-115), y el precio se congela al pasar a producción (R-117). Aceptar y congelar son dos registros distintos: la
aceptación vive en las revisiones del laboratorio (`order_reviews`, resultado conforme, con la versión aceptada;
R-170) y en `order_admin.approved_at`; el congelamiento de toda la orden vive en `order_admin.frozen_at`, que se llena en
el primer paso a producción, junto con el cargo (R-117 y R-119). Esta SPEC separa la aceptación del importe (§9.4).

- **Origen:** Decisión de David DP22 (2026-10-04: el precio se congela al pasar a producción, no al aceptar). Ver R-119 y DEC-CAP-36. Decisión de David DEC-CAP-36 (2026-10-04): aceptar no crea cargo.

##### R-119 · El cargo nace al pasar a producción, con el importe congelado

- **Precisa (C2, David 2026-11-10 noche; N2, 2026-11-09):** si al pasar a producción hay un anticipo vigente de la orden
  (por validar o validado) que cubre el total con el 10 % y el cliente no debe nada, el cargo nace con el descuento y ese
  pago se aplica primero a este cargo (R-251). Los anticipos ligados a otra orden no se aplican a este cargo. Con pago por
  transferencia, el IVA se guarda en la orden (C3, N2).
- **Precisa (C11, decidido el 2026-11-19, pendiente):** si al pasar a producción el cliente está en el grupo «Volumen» (R-253), el cargo
  nace con el descuento sin anticipo y aunque tenga adeudo; si además hay un anticipo, se aplica como pago y el descuento
  es uno solo. El grupo que cuenta es el vigente al pasar a producción; los cargos ya nacidos no cambian.

El cargo de la orden **debe** crearse una sola vez, en el mismo comando que la pasa a producción y congela su importe, con
su desglose. Aceptar no crea cargo. Hay un solo cargo por orden, porque la
incorporación es siempre de la orden completa y se congela en un solo paso (R-117; CAP-03). Un importe en cero por una
decisión explícita (por ejemplo, una repetición cuyo motivo no se cobra) no crea cargo, y la orden dice por qué. Los
anticipos esperan sin aplicar hasta que nace el cargo.

- **Origen:** Decisión de David DEC-CAP-36 (2026-10-04), que ajusta la del 2026-10-02 (el cargo nacía al aprobar, ERP-DISENO.md §2.1): el cargo sigue naciendo con el importe congelado, pero ahora se congela al pasar a producción (DP22). DP13.

##### R-120 · El dinero lo fija solo el laboratorio, y solo quien lo ve

Fijar el % de urgencia, poner o quitar un descuento por línea, aplicar un ajuste y recotizar **deben** ser comandos del
laboratorio que exigen `ordenes.revisar` y, además, poder ver importes (`ordenes.economia` o `finanzas.leer`), solo antes
del paso a producción. Congelar el precio es parte del comando que pasa a producción.

- Cada comando **debe** ser idempotente (`Idempotency-Key`, CSRF, doble autorización, resultado reproducible) y llevar
  `expected_revision` (409 `REVISION_CAMBIO`).
- Cada comando **debe** escribir en `order_events` y `audit_entries` el antes y el después por línea.
- Ningún usuario del portal fija ni cambia un precio: un importe enviado desde el portal se rechaza (R-13).
- Los permisos los decidió David (2026-10-05, DEC-CAP-101): quien revisa pedidos (`ordenes.revisar`) y además ve
  importes, en los cuatro comandos; se asignan a los roles de ejemplo de la semilla, como muestra (§3.4).

- **Origen:** Decisión de David C11 y DP2 (el laboratorio fija el %), DP6 y DP22 (antes de producción solo el laboratorio recotiza) y C16; DEC-CAP-101 (2026-10-05: «quien revisa pedidos y además ve importes»).

##### R-251 · 10 % por pago anticipado: la única rebaja

- **Precisa (C11, decidido el 2026-11-19, pendiente):** esta es la regla general para todo cliente, clínica o doctor: precio de lista, y
  el descuento configurado solo con pronto pago (pago completo antes de producción y sin adeudo). Vale igual para el grupo
  «Pago semanal». La única excepción es el grupo «Volumen» (R-253), que recibe el mismo % sin pago anticipado y aunque
  tenga adeudo; para ese grupo Recepción no ve el cuadro de pronto pago y nunca se aplican dos descuentos.

Fuente: C1, C2, C5 e I-1 (David, 2026-11-09), N2 (2026-11-09), C10 y COB-04 (2026-11-10) y las decisiones de David del
2026-11-10 (noche), en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §3 y §12. Prevalece sobre R-104 a R-107 y R-235.

- **Única rebaja.** No hay descuento del dentista, de segmento ni por línea, ni ajuste «−». El recargo de urgencia se queda.
- **Porcentaje.** Vive en Configuración (`comercial.pago_anticipado`, `pct`), sin valor de fábrica en la instalación real y
  con el recuadro de que nada viene precargado; vacío = nadie puede aplicarlo. La semilla de desarrollo trae 10.
- **Quién lo recibe.** El cliente de la orden: clínica, dentista independiente o técnico (R-252). Precisa «solo
  odontólogos» de ARR-02. **Retirado (migración 232, David 2026-11-27): el técnico es un dentista más.**
- **Condición: no debe nada** (C10: «No debe deber NADA»). Ningún cargo del cliente con saldo mayor que 0, vencido o no,
  incluido lo que está por decidir. Se revisa al cotizar y otra vez al registrar el pago (I-1), con la cuenta bloqueada.
- **Anticipado = antes de pasar a producción.** El pago se registra ligado a la orden, antes de «Aceptar y pasar a
  producción», y cubre la **orden completa** (COB-04 b): debe ser exactamente el total de la cotización con el descuento.
  Un anticipo parcial no da el 10 %.
- **Cálculo.** Descuento = total de la cotización (con la urgencia ya incluida) × % / 100, al centavo, mitad hacia arriba
  (R-110). Va en la cotización, no en una nota de crédito (N2).
- **Quién lo aplica.** No hay interruptor general. La recepcionista registra el pago anticipado de la orden y decide si
  aplica el 10 %; es un pago manual, con la misma facultad que los demás (`payments.manual.record`).
- **Precisa (C11, decidido el 2026-11-19, pendiente): la facultad se delega.** El rol Atención a clientes no trae `payments.manual.record`
  de fábrica y no se cambia: Administración la da a cada recepcionista en Configuración (pagos manuales). Es un paso
  obligatorio del arranque del laboratorio; sin él, Recepción no puede registrar el anticipo (403 `FACULTAD_PAGO_REQUERIDA`).
- **Candado de Caja.** Caja (`logistica.caja` o `finanzas.cobranza`) valida después que el dinero llegó y está ligado a esa
  orden. Estados: por validar → validado o rechazado, una sola vez; hay un solo anticipo vigente por orden.
- **Si Caja aún no valida al pasar a producción**, la orden pasa con el 10 % (R-119). **Si Caja rechaza**, el pago se reversa
  con lo que ya estuviera aplicado, la orden queda con saldo pendiente y llega el aviso `finanzas.anticipo_rechazado`. Si la
  orden aún no pasó a producción, pierde el 10 %; si el cargo ya nació con el descuento, el cargo queda como está y solo se
  reversa el pago. David pidió que el aviso vaya a los dos directores; ningún permiso es exclusivo de Dirección, así que
  de fábrica va a quien tiene `finanzas.reversar` y se cambia en Configuración › Avisos. Cuando existan los roles de
  director (N5, ACC-05), el aviso irá a ese rol (decisión de David, 2026-11-10).
- **Si no se cumple, el anticipo se rechaza y no se crea ningún pago:** con adeudo, 422 `ADEUDO`; si no es exactamente el
  total con el descuento, 422 `ANTICIPO_NO_CUBRE`; sin porcentaje configurado, 422 `SIN_PORCENTAJE`; después de pasar a
  producción, 409 `EN_PRODUCCION`. Sin anticipo vigente, el cargo nace sin descuento y la pantalla dice por qué.
- **El anticipo vigente decide.** El adeudo se revisa al cotizar y al registrar el anticipo; si el anticipo ya quedó
  registrado y después aparece un adeudo, la orden pasa a producción con el 10 % de todos modos.
- **Después de un rechazo de Caja**, si la orden sigue antes de producción y el cliente no debe nada, se puede registrar
  otro anticipo.
- **Lo ya cotizado:** las cotizaciones guardadas o congeladas conservan sus montos. Al recotizar una orden abierta, el
  motor quita el descuento por línea o el ajuste «−» guardado o heredado y avisa con `DESCUENTO_RETIRADO`.

- **Modelo:** `order_prepayments` (migración 225): orden, pago, %, revisión y total de la cotización, monto del descuento,
  total y estado. Comandos `registrarAnticipoCaptura`, `validarAnticipoCaptura` y `rechazarAnticipoCaptura`.
- **Rutas:** `GET /api/v1/captura/ordenes/:id/pago-anticipado`; `POST /api/v1/captura/ordenes/:id/anticipo`;
  `GET /api/v1/finanzas/anticipos`; `POST /api/v1/finanzas/anticipos/:id/validacion` y `/rechazo`.
- **Facultades:** registrar pide `ordenes.gestionar` o `finanzas.cobranza`, más un contexto interno con
  `payments.manual.record`; validar o rechazar pide `logistica.caja` o `finanzas.cobranza`.

##### R-253 · Grupos de pago: Volumen y Pago semanal (decidido el 2026-11-19, pendiente)

Fuente: C11 (David, 2026-11-19) en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §3 y su subsección del
2026-11-19. Sustituye en esa parte a C5 (el descuento ya no se gana solo con pronto pago), es excepción a ARR-02 y C10
(«No debe deber NADA») para el grupo «Volumen» y completa C4 y COB-02.

- **Regla general (sin grupo, lo normal).** R-251 sin cambios: lista, y el descuento solo con pronto pago.
- **Grupos.** En Configuración › Clientes › «Grupos de pago», Dirección o Administración eligen, de entre todas las clínicas y doctores,
  a qué grupo agregan a cada cliente:
  - **Volumen: cobro mensual y descuento fijo.** Cobro mensual y descuento fijo en todos sus trabajos, aunque tenga adeudo, vencido o no, y sin pago
    anticipado. Mismo % (`comercial.pago_anticipado`) y mismo cálculo que el pronto pago, sobre el total de la cotización
    (R-251). No hay % propio; sin % configurado no hay descuento en ningún camino.
  - **Pago semanal:** paga cada semana, sin descuento fijo. El pronto pago le aplica igual que a todos: solo si paga completo
    antes de producción y no debe nada. Para tener descuento fijo hay que pasarlo al grupo «Volumen».
- **Un solo grupo a la vez.** Agregar a un cliente que ya está en otro grupo es un cambio de grupo, no un segundo grupo.
- **Datos separados.** En pantalla se elige un grupo; por dentro se guardan aparte la forma de cobro (mensual o semanal)
  y el descuento fijo (sí o no).
- **Días de crédito.** Al agregar a un cliente o cambiarlo de grupo, la misma pantalla muestra sus días de crédito (el campo
  que ya existe, `customer_profiles.credit_days`) y exige confirmarlos o cambiarlos antes de guardar. Sin valor de fábrica y
  sin plazo fijado por el grupo.
- **Nunca dos descuentos.** Para un cliente del grupo «Volumen», Recepción no ve el cuadro de pronto pago, y registrar un
  anticipo de pronto pago para ese cliente responde 409.
- **El descuento se ve antes del cargo.** Recepción lo ve en el cuadro de la cotización de Captura. En el portal lo ven
  quienes hoy ven precios (administrador de la clínica y dentista independiente), tanto en pronto pago como en «Volumen»:
  el descuento, su etiqueta y el total con descuento. Es parte de la construcción: la cotización guardada no cambia.
- **Desde qué órdenes.** El grupo nuevo rige para las órdenes que pasen a producción después del alta o del cambio. Al dar
  de baja o cambiar de grupo, los cargos ya nacidos se quedan como están.
- **Permiso propio** para asignar grupos; de fábrica lo tienen Dirección y Administración. No hay rol supervisor y los
  demás roles no cambian.
- **Rastro.** Cada alta, cambio de grupo o baja queda en bitácora con quién, cuándo y motivo, y genera un aviso a quienes tienen el permiso de asignar grupos (de fábrica Dirección y Administración).
- **Nombre (confirmado por David, 2026-11-19).** Concepto «Grupo de pago»; vista Configuración › Clientes › «Grupos de
  pago»; grupos «Volumen: cobro mensual y descuento fijo» y «Pago semanal». No se reutiliza el término «segmento de precio»
  ni las tablas o ajustes de segmentos que retiró C1.
- **Estado:** decidido el 2026-11-19, pendiente. · **Marca:** · **Decisiones:** C4, C5, C10, C11; ARR-02, COB-02.

##### R-252 · Cliente técnico (retirado: migración 232, David 2026-11-27; el técnico es un dentista más)

- El **cliente técnico** es un técnico dental por cuenta propia, con su propio laboratorio, que busca a Inovatech para
  trabajos que él no hace (David, 2026-11-10 noche). Es un tipo de cliente junto a la clínica y al dentista independiente.
- Se modela como la cuenta propia del dentista independiente con la marca `customer_profiles.is_technician` (migración
  224); no es un `kind` nuevo. Al darlo de alta se crea su ficha de doctor con el mismo nombre; sus órdenes van a su
  nombre; portal, accesos y captura funcionan como con el dentista independiente. En pantalla se ve «Técnico» y el alta de
  la cuenta propia lleva la casilla «Es técnico con laboratorio propio».
- Puede tener lista de precios propia (C6, 2026-11-09: `customer_profiles.price_list_id`) y recibe el 10 % por pago
  anticipado con las mismas condiciones (R-251). Como cualquier cliente, puede estar en un grupo de pago (R-253; C11,
  decidido el 2026-11-19, pendiente).
- No confundir con el técnico interno del laboratorio (`order_contexts.kind 'technician'`).

### 6.6 Fechas y urgencia

#### 6.6.1 Fechas

##### R-121 · Tres fechas, tres nombres

La captura maneja tres fechas con nombre fijo en todas las pantallas, la hoja de producción, el portal y las
exportaciones:

| Fecha | Qué es | Quién la pone | Dónde vive |
|---|---|---|---|
| Fecha deseada | La pide la clínica para la orden y, si la orden tiene varios trabajos, para cada trabajo (R-237); puede quedar vacía; es una solicitud | Quien pide (R-122) | `order_header_versions.requested_due_date`; la de cada trabajo, `work_versions.requested_due_date` |
| Fecha de recepción | Llegada del trabajo físico al laboratorio; la pone el servidor y se corrige con motivo | El servidor (R-123) | `order_header_versions.received_at` |
| Fecha compromiso | La promete el laboratorio, una por trabajo; nunca vacía desde la aceptación | El laboratorio (R-127) | `work_admin.committed_due_date` |

- La orden registra además cuándo se capturó y cuándo se envió (`orders.created_at`, `orders.submitted_at`).
- Las fechas de negocio son días calendario en la zona del laboratorio; los instantes, `timestamptz`. La fecha
  compromiso es solo fecha, sin hora (Decisión de David, 2026-10-05, DEC-CAP-87; V-328). La fecha deseada admite una hora
  opcional que va con su fecha (Decisión de David, 2026-10-19; reemplaza DEC-CAP-87 para la fecha deseada).
- Una fecha que falta se dice «Sin fecha»; nunca se imprime como «URGENTE».
- Ningún trabajo aceptado queda sin fecha compromiso. Cambiar la fecha compromiso o la recepción después de aceptar pide
  motivo y queda en la bitácora.

- **Origen:** Decisión de David C10, DP5, DP10, DP14 y DP16; Decisión de David (2026-10-05, DEC-CAP-87: solo fecha; DEC-CAP-95: fecha deseada por trabajo).
- **Modelo:** §5.9.

##### R-122 · Fecha deseada

La fecha deseada es la que pide la clínica para la orden, y es opcional. La captura la clínica en su pedido, o el
laboratorio a nombre del dentista solicitante cuando recibe el pedido por otro canal (queda quién la capturó). No puede
ser anterior a hoy al capturarla o cambiarla (V-050). Es una solicitud: al aceptar, cada trabajo dice si su compromiso la
cumple, la aceptación registra si se aceptó o se contrapropuso (R-170; por trabajo si la orden tiene fechas deseadas
por trabajo), y la clínica ve la fecha deseada junto al
compromiso de cada trabajo. Nunca se convierte sola en la fecha compromiso. En una orden con varios trabajos, cada trabajo tiene su
fecha deseada, que se indica en la ventana de R-237; en una orden de un solo trabajo vale la de la orden (Decisión de
David, 2026-10-05, DEC-CAP-95). Admite una hora opcional, la de la orden y la de cada trabajo; sin fecha no hay hora y
la hora no cambia la fecha compromiso propuesta (Decisión de David, 2026-10-19; reemplaza DEC-CAP-87 para la fecha deseada).

- **Origen:** Decisión de David C10 («la fecha deseada de la clínica va aparte y el laboratorio la acepta») y Decisión de David (2026-10-05, DEC-CAP-95: fecha deseada por trabajo en órdenes con varios trabajos; DEC-CAP-87: solo fecha, reemplazada para la fecha deseada por la hora opcional del 2026-10-19).

##### R-237 · Fecha deseada por trabajo en una orden con varios trabajos

En una orden con varios trabajos, la captura abre una ventana, «Fecha deseada por trabajo», para indicar la fecha deseada
de cada trabajo. En una orden de un solo trabajo la ventana no aparece y vale la fecha deseada de la orden.

- La ventana parte de la fecha deseada de la orden: cada trabajo empieza con ella y quien pide la deja o la cambia.
- Se abre cuando quien pide escribe o cambia la fecha deseada de una orden con varios trabajos, y cuando agrega un
  trabajo a una orden que ya tiene fecha deseada. El bloque de fechas tiene el botón «Fecha deseada por trabajo» para
  volver a abrirla.
- Quién la pone y cuándo la cambia sigue R-122: quien pide, en su pedido, o el laboratorio a nombre del dentista
  solicitante; queda quién la capturó. Lleva hora opcional (Decisión de David, 2026-10-19) y la fecha no puede ser anterior a hoy (V-050 y V-328).
- Un trabajo sin fecha deseada propia vale la de la orden.
- El servidor rechaza una fecha deseada de trabajo en una orden de un solo trabajo (V-329). Si una edición deja la orden
  con un solo trabajo, la fecha deseada de ese trabajo pasa a ser la de la orden en la versión nueva; la versión anterior
  conserva la suya.
- Al aceptar, cada trabajo compara su fecha compromiso con su propia fecha deseada (R-122; V-058), y el laboratorio
  responde a la fecha deseada de cada trabajo: aceptada o contrapropuesta, una fila por trabajo dentro de la revisión
  (R-170; §5.3). La clínica, la
  revisión, el detalle y la hoja de cada trabajo muestran la fecha deseada de cada trabajo.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-95): «En órdenes que tienen varios trabajos se debe activar un modal que indique la fecha deseada, para diferenciar fechas de entrega por trabajo. Encaja con DP14 (urgencia y fecha compromiso por trabajo).
- **Modelo:** §5.9 (`work_versions.requested_due_date`). **Pantallas:** §10.5, §10.6, §10.7 y §10.17.

##### R-123 · Fecha de recepción: llegada del trabajo físico

La fecha de recepción no se captura a mano: la pone el servidor con su reloj (Decisión de David, 2026-10-19, que
reemplaza la captura manual de DP10). En una orden que registra el laboratorio es el momento del registro. En un pedido
del portal nace vacía hasta que el laboratorio marca «Registrar la llegada del trabajo» al editarlo; el servidor guarda
su propio instante, no el del navegador. Si el trabajo llegó en otro momento, se corrige como cambio administrativo con
motivo; no puede ser posterior a hoy. Se corrige como cambio
administrativo con motivo y deja historia; la fecha compromiso no cambia sola por eso. Es la base de la propuesta de
fecha compromiso (R-126). Si el trabajo llega por una recolección de Logística ligada a la orden, recibir esa
recolección registra o propone la fecha de recepción. La entrega va a la sucursal del pedido. En un pedido solo digital, sin
trabajo físico (solo trae escaneo: archivo o enlace), la fecha de recepción es el día en que el laboratorio recibe el
escaneo completo (archivo subido o enlace registrado): el día del envío o del registro si llega con él; si no, el día en
que se sube el archivo o se registra el enlace. La registra el servidor y es editable con motivo (Decisión de David,
2026-10-05, DEC-CAP-53). Si el pedido se crea y se envía en la misma operación (alta directa
del laboratorio), la recepción queda en esa misma versión de la cabecera, sin versión extra; una recepción registrada en
otra operación crea su versión: borrador enviado después, archivo o enlace posterior, y el pedido del portal, que crea, sube
el escaneo y envía en operaciones distintas (Decisión de David, 2026-10-16, DEC-CAP-53). Aceptar no exige la recepción registrada: sin ella no hay propuesta y el laboratorio escribe la
fecha compromiso a mano, con motivo (R-127; Decisión de David, 2026-10-05, DEC-CAP-78).

- **Origen:** Decisión de David (2026-10-19): «Fecha de recepción la debe dar automática el sistema, quita la opción de ponerla a mano»; la corrección con motivo queda. Decisión de David (2026-10-04, DP10: «Sí, puede ser distinta»; DP16: la propuesta cuenta desde la llegada del trabajo físico; C13 para la sucursal). Decisión de David (2026-10-05, DEC-CAP-53: recepción de un pedido solo digital; DEC-CAP-78: aceptar no exige la recepción).

##### R-124 · Calendario laboral

El calendario laboral es configuración versionada del laboratorio (ámbito `laboratorio.calendario`, §5.12), sin valores
por defecto: qué días de la semana abre, qué días cierra (feriados y cierres) y qué días abre de forma extraordinaria,
cada cambio con vigencia, motivo y autor, en la zona horaria del laboratorio. No se supone lunes a viernes. Sin calendario
vigente, la propuesta y la aceptación responden 409 `CONFIGURACION_PENDIENTE`. Cada propuesta guarda la revisión del
calendario que usó. Hay un solo calendario por laboratorio, no uno por sede; lo captura el laboratorio, con los días que
abre y sus feriados, y sirve también a INT-17. Al cambiar el calendario o los días de un concepto, las fechas compromiso
ya fijadas no cambian solas: solo se recalculan las propuestas que nadie confirmó, es decir, las de los trabajos que aún
no tienen fecha compromiso (Decisión de David, 2026-10-05, DEC-CAP-56).

- **Origen:** Decisión de David (2026-10-04, DP5 retirada: «El calendario laboral sigue como configuración del laboratorio (C10)»); Decisión de David (2026-10-05, DEC-CAP-56): un calendario por laboratorio; solo se recalculan las propuestas que nadie confirmó.

##### R-125 · Días hábiles en cada concepto

Cada versión de concepto debe declarar sus días hábiles: un entero de 0 o más. 0 es válido y distinto de «sin dato», y
vacío no existe. La excepción es la base del removible con tamaño: cada celda declara sus días (R-75). Un concepto sin
días no se puede activar ni ofrecer (R-61). `produccion.plazos` y su `factor_prioridad` dejan de proponer la fecha
compromiso de la captura (R-128).

- **Origen:** Decisión de David (2026-10-04): DP5 retirada, «cada concepto declara sus días hábiles, así siempre hay fecha propuesta»; C10.
- **Modelo:** §5.5.

##### R-126 · Propuesta de fecha compromiso

Cada trabajo tiene su propuesta: la fecha de recepción más los días hábiles del concepto más lento del
trabajo (el mayor de los días que declaran sus conceptos), contando solo los días que abre el laboratorio según su
calendario vigente. No hay hora de corte. Con n ≥ 1 días, la propuesta es el n-ésimo día que abre después del día de
recepción; con 0 días, el mismo día de recepción si abre, o si no, el siguiente día que abre. Las pruebas no la
mueven y la urgencia no la cambia sola: no se aplica ningún factor de prioridad ni hay días de urgencia; la
urgencia sí permite al laboratorio adelantar la fecha compromiso (R-234; DEC-CAP-84). La propuesta muestra su cálculo: fecha base, concepto que la
fija, sus días y las versiones del calendario y del catálogo. Sin recepción no hay propuesta, y la pantalla dice «Falta
registrar la recepción»; aun así el laboratorio puede aceptar con una fecha compromiso escrita a mano y su motivo
(R-127; DEC-CAP-78). Al cambiar el calendario o los días de un concepto, solo se recalculan las propuestas que nadie
confirmó (R-124; DEC-CAP-56).

- **Origen:** Decisión de David (C10; 2026-10-04, DP16: cuenta desde la llegada del trabajo físico, sin hora de corte, sin pruebas ni urgencia; DEC-CAP-84, 2026-10-05: la urgencia sí puede mover la fecha compromiso, no la propuesta; DP5: cada concepto declara sus días hábiles; DP14: fecha por trabajo). Decisión de David (2026-10-05, DEC-CAP-92): con 0 días y recepción en un día cerrado, el siguiente día que abre.

##### R-127 · Fecha compromiso: por trabajo y del laboratorio

La fecha compromiso es de cada trabajo y solo la fija el laboratorio: al aceptar, con `ordenes.revisar`, y después con
motivo, con `ordenes.gestionar` u `ordenes.revisar`. La clínica solo propone la fecha deseada, y el laboratorio la acepta
o propone otra (R-170).

- Es obligatoria para aceptar la orden y desde ahí nunca queda vacía.
- Aceptar no exige la recepción (Decisión de David, 2026-10-05, DEC-CAP-78): sin ella no hay propuesta y el laboratorio
  escribe la fecha a mano, con motivo (V-327). Al registrar la llegada, el sistema calcula la propuesta y la muestra junto a
  la fecha vigente (V-330); el laboratorio la deja o la cambia con motivo. La fecha no cambia sola. Un pedido solo digital
  sigue R-123 (DEC-CAP-53).
- No puede ser anterior a hoy ni a la fecha de recepción: se bloquea (V-055), también CASO-064 tal como viene, que en las
  pruebas espera el bloqueo (A-14) (Decisión de David, 2026-10-05, DEC-CAP-99).
- Si es distinta de la propuesta, o si no hay propuesta, pide motivo: uno de la lista del sistema y un texto de hasta 500
  caracteres, obligatorio con «Otro» (R-236; DEC-CAP-83). Los motivos son «Urgencia», «Petición de la clínica», «Llegó el trabajo físico», «Falta de material», «Cambio en el trabajo» y «Otro», este último siempre al final (decisión 48 de cierre, David 2026-10-21).
- En un trabajo urgente, su urgencia sí puede mover la fecha compromiso (Decisión de David, 2026-10-05, DEC-CAP-84):
  el laboratorio puede fijarla antes de la propuesta, con la urgencia como motivo de la lista (R-234, R-236); la
  propuesta no cambia sola.
- Nunca cambia sola: cambiarla es un comando idempotente, con revisión esperada y motivo, que guarda la fecha anterior,
  la nueva, la propuesta vigente y el autor, y avisa a la clínica.
- Cada trabajo guarda su propuesta y con qué se calculó: fecha base, días, concepto y revisión del calendario.
- `order_admin.committed_due_date` pasa a ser la fecha compromiso de la orden: la más tardía de sus trabajos vigentes,
  escrita por el servidor en la misma transacción, porque Producción, Logística, Equipos, Inteligencia y Dentistas la
  siguen leyendo.
- Es solo fecha, sin hora (Decisión de David, 2026-10-05, DEC-CAP-87; V-328).

- **Origen:** Decisión de David C10 (nunca vacía, editable con motivo), DP14 (por trabajo), DP10 y DP16. Decisión de David (2026-10-05): DEC-CAP-78 (aceptar sin recepción), DEC-CAP-83 (motivo de lista), DEC-CAP-84 (la urgencia puede mover la fecha), DEC-CAP-87 (solo fecha) y DEC-CAP-99 (se bloquea un compromiso anterior a la recepción).
- **Modelo:** §5.9 (`work_admin`, `work_commitment_changes`).

##### R-236 · Motivos del descuento por línea y de la fecha compromiso: lista del sistema más texto

- **Cambia (C5, 2026-11-09):** sin descuento por línea, solo queda la lista de motivos de la fecha compromiso. Los motivos
  de tipo descuento dejan de ofrecerse; los guardados se conservan como historia.

El motivo del descuento por línea (R-104) y el de la fecha compromiso (R-127) salen de una lista general que propone el
sistema, igual para todos los laboratorios, más un texto de hasta 500 caracteres, con contador.

- Son dos listas: una para el descuento y otra para la fecha compromiso. Son listas cerradas en la base (R-08): el
  laboratorio no las edita.
- Elegir un motivo de la lista es obligatorio (V-324, V-061 y V-327); un código que no está en la lista se rechaza
  (V-325).
- El texto es opcional, salvo con «Otro», donde es obligatorio, de 1 a 500 caracteres (V-326 y V-034).
- Cada lista incluye siempre «Otro». La de la fecha compromiso incluye la urgencia (DEC-CAP-84).
- La lista de la fecha compromiso vale para todo motivo de esa fecha: al fijarla distinta de la propuesta o sin
  propuesta, y al cambiarla después.
- Se guardan el código, la etiqueta que se mostró y el texto, con quién y cuándo, y van a la bitácora. Los indicadores
  cuentan los motivos por código.
- Contenido inicial, confirmado por David el 2026-10-21 (sale de la explicación que David vio en la página de
  decisiones y de las situaciones de esta SPEC):
  - descuento por línea: «Cortesía», «Cliente frecuente» y «Otro»;
  - fecha compromiso: «Urgencia» (DEC-CAP-84), «Petición de la clínica», «Llegó el trabajo físico» (DEC-CAP-78),
    «Falta de material», «Cambio en el trabajo» y «Otro».
  «Otro» va siempre al final de cada lista, y las dos listas se siembran con la migración 198 (decisión 48 de cierre, David 2026-10-21).
- Motivo del sistema «Prueba con el dentista» (CAP-01, R-142): lo pone el recorrido por prueba; no está en la lista
  que se elige a mano.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-83): «Una lista de motivos general propuesta por el sistema, más un campo de texto de hasta 500 caracteres.» Conserva el límite de 500 de DP25.
- **Modelo:** §5.8 (`order_price_lines.line_discount_reason_code`) y §5.9 (`work_commitment_changes.reason_code`).

##### R-128 · Una sola promesa por trabajo y su medición

La fecha compromiso de la captura es la única promesa de cada trabajo. Producción, el tablero, Logística e Inteligencia
usan la fecha compromiso y la urgencia de cada trabajo que fija la captura; ningún módulo calcula otra promesa: si calcula
un pronóstico, lo llama «fecha estimada». La urgencia no cambia sola la fecha compromiso: el laboratorio puede
adelantarla en un trabajo urgente, con motivo, y ese trabajo pasa antes que cualquier trabajo normal (R-234; Decisión
de David, 2026-10-05, DEC-CAP-84). Si una pantalla necesita una fecha
de la orden, muestra la más tardía de sus trabajos vigentes. Por trabajo se guardan la propuesta, el compromiso y la
entrega real, para medir la puntualidad por concepto; los indicadores de entrega a tiempo comparan la entrega de cada
trabajo con su propia fecha compromiso. Los días del catálogo se corrigen en una versión nueva del catálogo, sin editar
órdenes: las fechas compromiso ya fijadas no cambian solas y solo se recalculan las propuestas que nadie confirmó (R-124;
Decisión de David, 2026-10-05, DEC-CAP-56).

- **Origen:** Decisión de David DP14 y DP16 (2026-10-04); Decisión de David (2026-10-05, DEC-CAP-84: la urgencia puede adelantar la fecha compromiso y el trabajo urgente pasa primero; DEC-CAP-56: solo se recalculan las propuestas que nadie confirmó).

#### 6.6.2 Urgencia

##### R-129 · Marca de urgencia por trabajo: la pone quien pide

La urgencia se marca en cada trabajo y la pone quien pide en nombre del dentista solicitante: el propio dentista en su
pedido; el personal o el administrador de la clínica, y queda registrado quién (Decisión de David, 2026-10-05,
DEC-CAP-102); o recepción, cuando captura un pedido que recibió por
otro canal. Queda quién la capturó. La fecha deseada de la orden la pone quien pide de la misma forma (R-122). Nadie
fuera del laboratorio fija el %. Antes de producción, el laboratorio también puede marcar o quitar la urgencia al editar
la orden, con motivo y bitácora (R-115; DEC-CAP-36 y DEC-CAP-93); al quitarla se quita su % (R-130).

**Habilitación por cliente (Decisión de David, 2026-10-19: «El checkbox de "urgente" debe poder habilitarse y
deshabilitarse desde "Configuración" para una clínica y sus dentistas y para dentistas independientes»; «Apagado hasta
encenderlo»).** El laboratorio enciende o apaga la urgencia por cliente en Configuración › Urgencia por cliente, con
motivo y versión (`customer_urgency_versions`). Para una clínica vale para todos sus dentistas. Sin versión la urgencia
está apagada. Apagada, la casilla «Urgente» no aparece para nadie que capture para ese cliente, laboratorio incluido, y
el servidor rechaza una urgencia nueva con 422 `URGENCIA_NO_HABILITADA`. Un trabajo que ya era urgente conserva la
marca y se puede quitar; apagarla no borra urgencias existentes. **N1 (David, 2026-11-09, «Solo casilla por cliente»):** esta casilla
es la única vía; el ajuste `captura.urgencia` (`segmentos_permiten`) se retiró y ningún segmento hereda urgencia.

- **Origen:** Decisión de David C11 («el dentista marca la urgencia») y DP14 (urgencia por trabajo), 2026-10-04. Extender la marca al personal y al administrador de la clínica es Decisión de David (2026-10-05, DEC-CAP-102: «Sí, y queda registrado quién»); a recepción, deducción de PV-27 y ACC-01.
- **Modelo:** §5.9 (`work_versions.urgency_requested`).

##### R-130 · Porcentaje de recargo por trabajo urgente: lo fija el laboratorio

Solo el laboratorio fija el % de recargo, en cada trabajo urgente, con permiso de economía (R-120), sin valor por
defecto ni en el código ni en la configuración.

- El % es un texto decimal de 0 a 100, con hasta 2 decimales, igual en el servidor y en la pantalla: uno con más
  decimales o fuera de rango se rechaza con mensaje y nunca se recorta; un 0 se escribe a propósito (Decisión de
  David, 2026-10-05, DEC-CAP-62).
- Un % en un trabajo que no está marcado urgente se rechaza (V-088).
- Un trabajo urgente sin % no deja aceptar la orden ni pasarla a producción (409 `ACEPTACION_INCOMPLETA` ›
  `URGENCIA_SIN_PORCENTAJE`); la orden se ve «Sin cotizar» y la pantalla lista los trabajos urgentes que aún no tienen %.
- Fijar o cambiar el % deja el evento `urgencia_fijada` y una entrada de auditoría con el valor anterior y el nuevo, y
  avisa a quien ve importes de esa orden, con el total real guardado. Fijar o cambiar el % guarda una cotización nueva (recotiza: con 30 % los totales pasan a 1,170 y 2,470) (decisión 22 de cierre, David 2026-10-21). El aviso lleva el título «Urgencia fijada · {folio}» y el cuerpo «{n} % en {trabajo}» (decisión 23 de cierre, David 2026-10-21).
- El recargo se calcula al final, sobre el importe ya calculado completo del trabajo, después de todos los descuentos, y
  se redondea al mostrar la cotización (R-108 y R-109; DEC-CAP-50).
- Antes de producción, el laboratorio puede marcar o quitar la urgencia de un trabajo al editar la orden, con motivo, y
  fijar su %; la orden se cotiza en una versión nueva y la clínica recibe aviso (R-115, R-116); desde producción, 409
  `PRECIO_CONGELADO` (Decisión de David, 2026-10-05, DEC-CAP-93). Al quitar la marca, el % ya fijado se borra en la
  misma versión: el recargo desaparece de la nueva cotización y, si después vuelve a ser urgente, el laboratorio fija
  el % otra vez; el % anterior queda en la versión anterior de la cotización (Decisión de David, 2026-10-05,
  DEC-CAP-93). Coincide con V-088, que rechaza un % en un trabajo no urgente. El aviso antes de guardar (V-320) y el
  valor anterior también en la auditoría.
- Un trabajo urgente pasa antes que cualquier trabajo normal en producción, y su urgencia sí puede mover su fecha
  compromiso (R-234; Decisión de David, 2026-10-05, DEC-CAP-84). La prioridad de producción de la orden
  (`order_admin.priority`) es otro dato y no cambia en la captura.
- **Ejemplos:** CASO-007, 30 %; CASO-024, 30 %. Sonda S-27: dos trabajos y solo uno urgente.

- **Origen:** Decisión de David C11, DP1, DP2, DP14 y DP16 (2026-10-04); DEC-CAP-62, DEC-CAP-84 y DEC-CAP-93 (2026-10-05).
- **Modelo:** §5.9 (`work_admin.urgency_pct`).

##### R-131 · Destajo: urgencia por trabajo y una palabra para cada cosa

Destajo debe leer la urgencia del trabajo, no la de la orden. «Repetición» se reserva para la orden de repetición (C19);
la visita repetida a un nodo se llama «Reproceso» (decisión 24 de cierre, David 2026-10-21).

- **Origen:** Decisión de David (2026-10-04, DP14; C19).

##### R-234 · El trabajo urgente pasa primero y su urgencia puede adelantar la fecha compromiso

- **Cambia (CAP-10, David 2026-11-10: «con la casilla de urgencia (N1) basta; la fecha no se adelanta»; CAP-01):** el trabajo
  urgente pasa primero en producción, pero su urgencia **no** adelanta la fecha compromiso ni hay días de urgencia. La
  urgencia solo se habilita con la casilla «Urgencia por cliente» (N1). Las pruebas sí recorren la fecha (CAP-01, R-142).
  Lo que sigue sobre adelantar la fecha ya no rige.

Un trabajo urgente pasa antes que cualquier trabajo normal en producción, y su urgencia sí puede mover su fecha
compromiso. Esto cambia DP16 en la parte de urgencia; las pruebas siguen sin mover la fecha.

- La urgencia de cada trabajo viaja con su UP a Producción, que lo atiende antes que cualquier trabajo normal. El orden
  de la fila lo aplica Producción; la captura no edita ese módulo y lo pide como cambio (§14.3 y §14.12).
- Al marcar la urgencia o fijar su %, el laboratorio puede adelantar la fecha compromiso de ese trabajo por debajo de
  la propuesta, con la urgencia como motivo de la lista (DEC-CAP-83). Es un cambio de fecha compromiso como cualquier
  otro (R-127).
- La propuesta en días hábiles no cambia sola: no hay días de urgencia configurados (R-126).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-84): «La fecha sí se puede mover en urgencia, pues en cualquier lugar, si se trata de urgencia, se le da prioridad y pasa antes que todos los formados en la fila; así que un trabajo urgente sí puede mover fecha de entrega y debe pasar antes que cualquier trabajo normal, pues de eso se trata la urgencia, y por ende se cobra más.» Cambia DP16 (2026-10-04) en la parte de urgencia; las pruebas siguen sin mover la fecha.
- **Modelo:** §5.9 (`work_versions.urgency_requested`, `work_commitment_changes`).

### 6.7 Elementos enviados y pruebas

#### 6.7.1 Elementos enviados

##### R-132 · Lista cerrada por tipo de trabajo, con «Otro»

Cada laboratorio configura su lista de elementos enviados (catálogo técnico `elementos_enviados`) y, en cada elemento,
los tipos de trabajo en que se ofrece. La orden ofrece la unión de las listas de los tipos de sus trabajos. «Otro» es la
única opción libre: su texto va aparte (1 a 100 caracteres, con contador). Cada elemento elegido guarda su código y su
nombre congelados.

- Se guardan aparte de lo cobrable, en una tabla sin columnas de dinero, versionada con la cabecera de la orden.
- El servidor valida cada elemento contra la lista activa: lo acepta solo si aplica a algún trabajo de la orden, rechaza
  un código que no está en la lista del tipo y nunca guarda texto suelto en lugar de un código.
- Sin lista configurada para un tipo, el comando responde 409 `CONFIGURACION_PENDIENTE`.
- Los elementos son de la orden, no de cada trabajo, y se eligen de la unión de las listas de los tipos de sus trabajos
  (Decisión de David, 2026-10-05, DEC-CAP-94).

- **Origen:** Decisión de David C4 y DP28 (2026-10-04: al menos uno, el escaneo cuenta, la lista cambia por tipo de trabajo) y DP25 («Otro», 100). Decisión de David (2026-10-05, DEC-CAP-94): los elementos son de la orden y se eligen de la unión de las listas de los tipos de sus trabajos.
- **Modelo:** §5.10 (`order_sent_items`).

##### R-133 · Al menos un elemento; el escaneo cuenta

Un pedido no se envía, ni una orden del laboratorio se registra, sin al menos un elemento enviado. Un enlace de escaneo
(R-149) o un archivo de escaneo adjunto cuenta como elemento (Decisión de David, 2026-10-05, DEC-CAP-94). Al convertir un presupuesto en pedido se exige lo mismo.

**Lectura de DP28 que confirmó David (2026-10-05, DEC-CAP-82).** DP28 dice «al menos uno es obligatorio» y el
resumen de la decisión dice «sin él no se guarda». Esta SPEC lee «guardar» como **enviar o registrar** el pedido, y no
lo exige al guardar un borrador privado ni al publicar un presupuesto. Motivo: un presupuesto se hace para que la clínica
decida si pide, casi siempre antes de que llegue nada al laboratorio, y un borrador es un pedido que todavía no se manda.
En cuanto la orden deja de ser borrador o presupuesto (enviar, registrar, convertir), la regla se aplica sin excepción.
David confirmó esta lectura el 2026-10-05 (DEC-CAP-82): ya no es.

- **Origen:** Decisión de David (2026-10-04, DP28: «Al menos uno es obligatorio; el escaneo cuenta»). Decisión de David (2026-10-05): DEC-CAP-82 (no se exige al guardar un borrador ni al publicar un presupuesto) y DEC-CAP-94 (un archivo de escaneo adjunto cuenta, igual que el enlace).

##### R-134 · Los elementos enviados nunca se cobran

Los elementos enviados viven fuera del modelo de precios: no son líneas cobrables ni conceptos con precio, y
el cálculo del importe no los recibe. En toda la aplicación se llaman «Lo que envía la clínica» (o «Elementos
enviados»), distinto de «Servicios», que sí se cobran.

Tampoco son material. Lo que envía la clínica es constancia de lo que llegó con el caso: no entra a la demanda de
material ni a Inventarios en ninguna forma (ni recepción, custodia, valor, consumo ni devolución) y no forma parte del
costo del trabajo. Eso incluye los componentes de implante que mande la clínica (análogo, transfer, tornillo). El sistema
nunca registra un componente de la clínica como material del trabajo: todo material y todo componente del trabajo es del
laboratorio y, si lo cobra, es una línea del catálogo (R-70, R-78).

- **Origen:** Decisión de David (C4). Decisión de David (2026-10-04): «El laboratorio nunca va a custodiar material de clientes» (`production-board-v2/docs/ERP-PENDIENTES.md` §11.14; cierra D24).

##### R-135 · Corrección de elementos y avisos de lo que falta

Los elementos enviados se corrigen en todos los tipos con la misma regla del alta, como una versión nueva con
autor; la pantalla solo ofrece como editable lo que el comando guarda. Antes de la aceptación, la clínica edita su
propio pedido (R-173; DEC-CAP-67). Después de la recepción del trabajo (R-123), solo el laboratorio corrige los
elementos enviados, y solo a petición del dentista independiente, del dentista de la clínica o del personal que la
clínica designó como intermediario entre sus dentistas y el laboratorio (Decisión de David, 2026-10-05, DEC-CAP-94);
la clínica ya no los cambia por su cuenta (V-338).

- Entre la recepción y la aceptación manda la regla más específica: una vez registrada la recepción, la clínica ya
  no cambia los elementos enviados y los corrige el laboratorio cuando se lo piden; la clínica sigue editando el resto
  de su pedido hasta la aceptación (DEC-CAP-94 y DEC-CAP-67).
- También puede pedir la corrección el administrador de la clínica, porque representa a la clínica y ya puede pedir
  (DEC-CAP-39, A2).
- «Personal intermediario designado por la clínica» son las cuentas de personal de esa clínica que tienen acceso a la
  orden. El laboratorio las da de alta cuando el administrador lo pide (DEC-CAP-39); no hace falta una marca nueva.
- La versión nueva guarda quién lo pidió y por qué canal (V-339, V-340), con una nota y quién la capturó, en
  `order_sent_item_corrections` (§5.10).
- Cada elemento puede declarar para qué tipos de trabajo se avisa si falta (por ejemplo antagonista o registro de
  mordida en Guardas); el aviso no bloquea y, sin esa declaración, no hay aviso.

- **Origen:** 2 y §6 («política por tipo de trabajo (DP28)»). Decisión de David (2026-10-05, DEC-CAP-94: «Quién los corrige después: solamente el laboratorio, a petición del dentista independiente, del dentista de clínica o del personal intermediario designado por la clínica entre sus dentistas y el laboratorio»).
- **Modelo:** §5.10 (`order_sent_items` y `order_sent_item_corrections`).

#### 6.7.2 Pruebas

##### R-136 · Catálogo de pruebas por tipo y subtipo

Cada laboratorio configura su catálogo de pruebas (catálogo técnico `pruebas`), separado de los conceptos cobrables: cada
paso tiene un nombre de texto libre que escribe el laboratorio, los tipos de trabajo en que vale y estado activo o
inactivo, con versión y baja lógica; su código estable es interno: lo genera el servidor y nadie lo ve ni lo teclea.
El plan de cada trabajo lo propone su concepto principal, que declara sus pruebas sugeridas en orden: el concepto es el
subtipo (en Removible nombra el tipo y la variante de base; en Guardas, el tipo de guarda). Ninguna prueba tiene precio ni
se cobra: como no es un concepto, no puede tenerlo. No hay listas de pasos en el código. Cada laboratorio configura, sin valores de fábrica, su lista
inicial de pruebas, si el plan admite «Otro» (texto de 1 a 100) y el máximo de pruebas por trabajo (ámbito
`ordenes.pruebas`; Decisión de David, 2026-10-05, DEC-CAP-91). Sin máximo configurado no hay tope; si se configura, no baja de 2 porque la prueba de resina se repite (CAP-02,
2026-11-09). Agregar «Otro»
sin la política configurada responde 409 `CONFIGURACION_PENDIENTE` (R-05).

- **Origen:** Decisión de David C15 (catálogo por tipo y subtipo) y DP27. Decisión de David (2026-10-05, DEC-CAP-91: «Que cada laboratorio lo configure, sin valores puestos de antemano. Y que los campos de pruebas que ofrece el laboratorio sean campos libres de texto»).
- **Modelo:** §5.5 (`suggested_proof_codes`), §5.10 y §5.12 (`ordenes.pruebas`).

##### R-137 · El plan de pruebas es parte de la orden

Cada trabajo lleva su plan de pruebas dentro de la orden: el plan es de cada trabajo, no de la orden, porque el
catálogo es por tipo y subtipo (C15; Decisión de David, 2026-10-05, DEC-CAP-98). El sistema lo propone desde el catálogo según el
tipo y el subtipo vigentes; si el usuario ya lo cambió, pregunta antes de reemplazarlo. El dentista puede pedir pruebas
en su pedido y el laboratorio revisa el plan al aceptar. El plan viaja en el mismo comando que el alta o la edición: si
algo falla, no se guarda nada. Después se edita agregando pruebas o cancelando con motivo las que sobran; el plan no tiene versiones propias y su historia queda en los eventos (§5.10). Un paso ya enviado no se borra, se cancela con un
evento.

- **Origen:** Decisión de David (2026-10-04, DP27: «van dentro de orden»). Decisión de David (2026-10-05, DEC-CAP-98): el plan es de cada trabajo.

##### R-138 · Una tras otra o en paralelo

El sistema no impone orden entre pruebas: se pueden enviar una tras otra o varias a la vez, y el orden del plan es solo de
presentación. Pedir ajuste exige una nota (R-139). Si el servidor rechaza un cambio de estado de una prueba, la
pantalla lo muestra. El plan no marca que una prueba espera a la anterior: no hay espera obligatoria (Decisión de David,
2026-10-05, DEC-CAP-107, que aprueba la recomendación). V-232, que la proponía, queda retirada.

- **Origen:** Decisión de David (2026-10-04, DP27: «pueden ir una tras otra o en paralelo»). Decisión de David (2026-10-05, DEC-CAP-107): sin espera obligatoria entre pruebas.

##### R-139 · Historia de cada prueba

Las pruebas son parte de la orden y de un trabajo. Cada prueba es una serie de eventos que no se borran: creada, enviada
al dentista, de regreso en el laboratorio, aprobada, requiere ajuste (con nota obligatoria de 1 a 500 caracteres) y
cancelada. Cada evento guarda fecha y hora, quién lo hizo, en nombre de qué dentista, por qué canal (`portal` cuando el
dentista actúa en el portal; `laboratorio` cuando el laboratorio captura, con el canal del catálogo `canales_contacto`) y
el intento. El estado de la prueba es el de su último evento; reenviar después de un ajuste abre un intento nuevo. Con los
eventos «enviada» y «de regreso» se mide aparte el tiempo con el dentista y el tiempo en el laboratorio. La pantalla
muestra la línea de tiempo con los intentos y rotula los dos tiempos: «Con el dentista: 3 días · En el laboratorio: 2 días» (decisión 27 de cierre, David 2026-10-21), y los nombres de estado dicen lo que pasa («Aprobada», no «Completada»).
Cambiar el plan es agregar pruebas o cancelar con motivo las que sobran (el plan no tiene versiones propias, §5.10): un paso ya enviado no se borra, se cancela con un evento. Ninguna tabla
de pruebas tiene columnas de dinero ni de fecha compromiso.

- **Origen:** Decisión de David C12, C15 y DP27.
- **Modelo:** §5.10 (`order_proofs`, `order_proof_events`).

##### R-140 · Quién decide y quién captura el veredicto

El laboratorio envía cada prueba y registra su regreso. La aprueba o pide ajuste, con nota, el dentista solicitante
(independiente o de clínica), desde el portal, sobre una prueba enviada de su orden. El personal y el administrador de la
clínica no responden pruebas, y responder una prueba no da acceso a dinero ni a otros trabajos. Si el dentista tiene cuenta activa
en el portal, solo él aprueba o pide ajuste de sus pruebas: ni el laboratorio, ni el personal, ni el administrador de
la clínica responden por él (V-335). Si no la tiene, el laboratorio registra su respuesta separando quién decide de
quién captura: en nombre de qué dentista, por qué canal, quién la captura, cuándo y con qué nota (Decisión de David,
2026-10-05, DEC-CAP-47; V-336). «Sin portal» quiere decir sin cuenta activa en el portal al registrar la respuesta. En
el laboratorio, enviar una prueba y registrar la respuesta de un dentista sin portal exige el permiso `ordenes.gestionar`
(L13 de §3.4). Toda orden tiene dentista:
no existe el caso «sin dentista».

- **Origen:** Decisión de David ACC-06 (2026-09-25: las pruebas las responde el dentista) y DP20 (2026-10-04: no hay órdenes sin dentista). Decisión de David (2026-10-05, DEC-CAP-47: «El laboratorio solo puede aprobar una prueba para un dentista sin portal. Para dentistas independientes o dentistas dentro de una clínica, solo ellos pueden aceptar o rechazar las pruebas que les envía el laboratorio»).

##### R-141 · Avisos de pruebas en los dos sentidos

El dentista recibe un aviso cuando el laboratorio le envía una prueba (cuál y qué intento). El laboratorio
recibe un aviso cuando el dentista aprueba o pide ajuste, con la nota.


##### R-142 · Pruebas, fecha y estado de la orden

- **Cambia (CAP-01, David 2026-11-10: «la fecha compromiso se recorre los días que el trabajo estuvo en prueba. Cambiar SPEC
  y código»):** sustituye «no mueven la fecha» de C15, DP16 y DEC-CAP-84. Al volver la prueba, la fecha compromiso de
  ese trabajo se recorre los días que estuvo con el dentista, como un cambio de fecha compromiso con motivo del sistema
  (R-127), con aviso a la clínica. Se cuentan días hábiles del calendario laboral (R-124), desde el envío de la prueba
  hasta su respuesta. Lo demás de esta regla (no se cobran, no cambian el estado de la orden) sigue.
- **Cómo se aplica [I]** (2026-12-04, al construir CAP-01; deducido de los eventos de prueba que ya existían):
  - La prueba «vuelve» con cualquiera de los tres eventos que la sacan de manos del dentista: «de regreso», «aprobada» o
    «requiere ajuste». Cada envío cuenta hasta el evento que lo cierra, y cada día cuenta una sola vez por trabajo: si
    otra prueba del mismo trabajo ya recorrió días que se traslapan, esos no se vuelven a sumar (el trabajo estuvo en
    prueba esos días, no el doble).
  - Se cuentan los días hábiles entre el día del envío y el del regreso, sin contar el del envío; una prueba que vuelve el
    mismo día no mueve la fecha. Se suman a la fecha compromiso vigente del trabajo con el mismo calendario.
  - Sin calendario laboral vigente la fecha no se recorre (R-125) y se avisa a quien administra la configuración que falta
    el calendario (David, 2026-12-04; `DECISIONES-DISCREPANCIAS-SPEC.md`).
  - El motivo es del sistema, «Prueba con el dentista», con la prueba, el intento y los días; no está en la lista cerrada de
    motivos (decisión 48), así que no se ofrece ni se acepta en un cambio manual de fecha.
  - El aviso va dirigido a las personas de la clínica con acceso vigente a la orden, salvo quien registró la respuesta.
  - En una orden cancelada o entregada no hay eventos de prueba (V-013), así que tampoco recorrido.

Ninguna prueba se cobra (la fecha compromiso se recorre los días en prueba: CAP-01, arriba), y sus comandos nunca cambian el estado de la orden. Los comandos de
pruebas se permiten desde que la orden está aceptada y hasta que se cierra: en una orden cerrada no hay acciones de
pruebas, y al cancelarla cada prueba abierta recibe un evento de cierre. Terminar o entregar un trabajo con una prueba
abierta no se bloquea: avisa a quien revisa y exige confirmar con motivo (Decisión de David, 2026-10-05, DEC-CAP-47;
V-337). Una prueba está abierta si su último evento no es `aprobada`, `cancelada` ni `cerrada_por_cancelacion`.
El término y la entrega los registra Producción: la captura le da la lista de pruebas abiertas y Producción pide la
confirmación (§14.3).

- **Origen:** Decisión de David CAP-01 (2026-11-10: las pruebas recorren la fecha compromiso), que sustituye «no mueven la fecha» de C15 y DP16. Decisión de David DP16 y DP27 (son parte de la orden; en serie o en paralelo) y DP26 (en una orden cerrada no se hace nada). Decisión de David (2026-10-05, DEC-CAP-47): terminar o entregar con una prueba abierta avisa y exige confirmar con motivo, sin bloqueo duro.

##### R-143 · Pruebas en producción

Las pruebas son parte de la orden y no se cobran; la fecha compromiso del trabajo se recorre los días que estuvo en prueba (CAP-01, David 2026-11-10); pueden ir una tras otra o en paralelo.
Producción debe poder mostrar que un trabajo está en prueba con el dentista, sin contar ese tiempo como de estación, y el
laboratorio debe enterarse cuando el dentista responde. Al terminar o entregar un trabajo con una prueba abierta,
Producción pide confirmar con motivo (R-142; DEC-CAP-47).

- **Origen:** Decisión de David (2026-10-04, DP16 y DP27).

### 6.8 Archivos y exocad

#### 6.8.1 Archivos y enlace de escaneo

##### R-144 · Archivos en el alta y en el portal: se suben antes de enviar y nada se pierde

La clínica y el laboratorio adjuntan archivos a la orden, también a un borrador, antes de enviarla. En el alta
directa sin borrador previo, se suben a un lote temporal ligado a la persona y su contexto de captura; el comando de
alta los incorpora a la orden en la misma transacción que cabecera y trabajos. Un lote descartado o vencido no se
puede enviar.

- Cada archivo se sube uno por uno, con un comando idempotente y su propio resultado visible: subido, o rechazado y por
  qué. En la captura cada archivo muestra su estado: subiendo, listo, o con error y su motivo.
- El servidor decide el tipo por el contenido, no por el nombre. El nombre admite hasta 200 caracteres.
- El tope de archivos por orden es configuración del laboratorio (`archivos.politica`) y se verifica bajo bloqueo de la
  orden, en la misma transacción que la subida.
- Al enviar o registrar, el comando confirma la lista de archivos y enlaces de esa versión. El pedido no se da por enviado
  mientras un archivo que el usuario agregó siga subiendo o haya fallado sin resolverse: la pantalla lo dice y no anuncia
  éxito. Nada se pierde en silencio.
- La clínica y el dentista suben y leen los archivos de sus órdenes desde el portal, autorizados por su contexto
  (R-147).

- **Origen:** Decisión de David (2026-10-04: pedidos desde el portal; DP25: nombre de archivo, 200).
- **Modelo:** §5.10 (`attachments`).

##### R-145 · 70 MiB (73,400,320 bytes) por archivo de escaneo

- **Cambia (David, 2026-10-22; PLA-01, 2026-10-30):** el tope pasó de 60 MiB (62,914,560 bytes, DEC-CAP-61) a 70 MiB
  (73,400,320 bytes), como ya hace el código (`dominio/almacenamiento-archivos.js`, migración 214). Las menciones de
  «70 MiB» en esta SPEC sustituyen a las de 60 MiB.

Cada archivo de escaneo (STL, PLY o DICOM) admite hasta 70 MiB (73,400,320 bytes), que cubre cualquier archivo que un
sistema operativo muestre como «60 MB»; el laboratorio puede fijar un límite menor en `archivos.politica`. Los demás tipos siguen el límite por extensión que configura el
laboratorio en `archivos.politica`, sin valor por defecto en el código. La pantalla avisa antes de enviar y el servidor
decide, con mensajes en español que dicen el límite y la extensión. El tope técnico sube en la base, en el servidor, en el
esquema del ámbito, en el formulario y en la semilla (§14.6). La medida en MiB, las extensiones de escaneo y el límite
menor los decidió David el 2026-10-05 (DEC-CAP-61).

- **Origen:** Decisión de David. Decisión de David (2026-10-05, DEC-CAP-61): 70 MiB, STL, PLY y DICOM, y límite menor del laboratorio.

##### R-146 · Fotos que no quedan giradas

Una foto se guarda y se muestra con la orientación con que se tomó, en el visor, la miniatura, la impresión y la descarga.
Al subir una foto, el sistema limpia sus metadatos (EXIF, ubicación) aplicando antes la orientación, y guarda solo la
versión limpia y su huella: el original no se conserva (Decisión de David, 2026-10-05, DEC-CAP-43). Se prueba con una
foto Orientation=6. Nunca se redimensiona en silencio.

- **Origen:** Decisión de David (2026-10-04: «Las fotos no deben quedar giradas al subirse»; responde PV-29) y (2026-10-05, DEC-CAP-43: limpiar metadatos y guardar solo la versión limpia).

##### R-147 · Autor, lado y visibilidad de los archivos

Cada archivo muestra quién lo subió, de qué lado (clínica o laboratorio) y cuándo, y declara su clase: compartida con la
clínica, comercial (solo quien ve dinero) o interna del laboratorio. El servidor nunca entrega al portal un archivo
interno, ni un archivo comercial a un rol que no ve precios. Las filas de hoy conservan su clase: ninguna sale al portal.
El laboratorio sí tiene archivos internos: nunca salen al portal, igual que una nota interna; uno comercial sale solo a
quien ve dinero (Decisión de David, 2026-10-05, DEC-CAP-42). El laboratorio puede reclasificar un archivo, viejo o
nuevo, para que salga al portal (de interno o comercial a compartido) o al revés, con motivo de 1 a 500 caracteres
(Decisión de David, 2026-10-05, CLI-03; V-321). Como la clase es inmutable, cada cambio va en un registro de solo alta
(`attachment_visibility_changes`, §5.10), con quién y cuándo, y exige `ordenes.gestionar` (V-322). La clínica
nunca reclasifica. Las filas de hoy conservan su clase hasta que el laboratorio las reclasifique. En una orden cerrada
(entregada o cancelada) no se reclasifica nada, tampoco un archivo: 409 `ORDEN_CERRADA` (V-270; Decisión de David, 2026-10-05; R-185).

- **Origen:** Decisión de David (2026-10-04, DP26: la clínica no ve lo interno; DP21 y C18: el personal de la clínica no ve precios; pedidos desde el portal) y C16. Decisión de David (2026-10-05, DEC-CAP-42): hay archivos internos, que nunca salen al portal, y comerciales, que solo ve quien ve dinero; cada archivo muestra autor y lado. Decisión de David (2026-10-05, CLI-03): el laboratorio reclasifica con motivo, en un registro de solo alta; la clínica nunca.
- **Modelo:** §5.10.

##### R-148 · Retiro y restauración de archivos; nada en una orden cerrada

Retirar un archivo pide motivo (1 a 500 caracteres) y deja autor y fecha. El contenido no se borra, y el retiro se puede
deshacer con otro comando con motivo (restaurar). La clínica retira los suyos mientras puede editar su pedido; después, lo
pide al laboratorio (Decisión de David, 2026-10-05, DEC-CAP-90; si lo intenta, 409 `PEDIDO_ACEPTADO`, V-315). Restaura
quien puede retirar: en el laboratorio, quien tiene `ordenes.gestionar` (L14); la clínica, solo los suyos y mientras
puede editar su pedido; después lo pide al laboratorio (V-315). En una orden cerrada nadie
sube, retira ni restaura un archivo: el servidor lo rechaza aunque la pantalla lo ofrezca. Que el retiro se pueda deshacer
cambia la regla de hoy de Inovatech; lo aprobó David el 2026-10-05 (DEC-CAP-74), con el registro de solo alta
`attachment_withdrawals`, con motivo y quién.

- **Origen:** Decisión de David C16 (nada irreversible; bitácora de borrado y restauración) y, el 2026-10-04, DP26 (en una orden cerrada no se hace nada) y DP25 (motivos, 500). Decisión de David (2026-10-05, DEC-CAP-74): el retiro se deshace con un registro de solo alta, con motivo y quién; y (2026-10-05, DEC-CAP-90): la clínica retira los suyos mientras puede editar su pedido y después lo pide al laboratorio.
- **Modelo:** §5.10 (`attachment_withdrawals`).

##### R-149 · Enlaces de escaneo

La orden admite enlaces de escaneo, cada uno con autor y fecha, que se agregan y se retiran con historia, también desde el
portal. Agregar o retirar un enlace no cambia la versión de la orden: queda en la bitácora (`enlace_agregado`,
`enlace_retirado`). El servidor solo acepta https, sin usuario ni contraseña, sin puerto explícito, sin caracteres de
control o invisibles ni barra invertida, y de hasta 2,048 caracteres, con un mensaje claro para cada causa. El enlace se
guarda tal como se escribió y se vuelve a validar al mostrarlo. Cuenta como elemento enviado (R-133) y llega a
producción. Una orden puede tener varios enlaces vigentes, como propone, pero un segundo enlace solo queda vigente
si quien lo carga lo habilita; si no, reemplaza al vigente (Decisión de David, 2026-10-05, DEC-CAP-85; R-246). No hay
tope en el código. La respuesta de David no pide una lista de dominios permitidos y no se agrega.

- **Origen:** Decisión de David DP25 (2,048) y DP28 (el escaneo cuenta como elemento). Decisión de David (2026-10-05, DEC-CAP-85): varios enlaces, pero el segundo solo queda vigente si quien lo carga lo habilita (R-246).
- **Modelo:** §5.10 (`order_scan_links`).

##### R-246 · Un segundo enlace de escaneo reemplaza al vigente, salvo que se agregue como adicional

Una orden puede tener varios enlaces de escaneo vigentes, pero un segundo enlace solo queda vigente si quien lo carga lo
habilita. Quien carga un enlace cuando la orden ya tiene uno vigente ve la opción «Agregar como enlace adicional», sin
marcar.

- Sin marcarla, el enlace nuevo reemplaza al vigente. El anterior deja de estar vigente y queda en el historial con su
  autor y su fecha; no se borra.
- Marcándola, el enlace nuevo queda vigente junto a los demás.
- Si hay varios vigentes, quien carga el nuevo elige cuál reemplaza.
- No hay tope de enlaces en el código. Cada enlace lleva autor, fecha e historial y pasa la misma validación (R-149).
- Reemplazar no cambia la versión de la orden: queda en la bitácora como `enlace_agregado`, con el enlace que reemplazó.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-85): «Permitir varios enlaces, pero cuando se cargue un segundo, que exista una opción para habilitarlo; de lo contrario vamos a estar llenos de enlaces.»
- **Modelo:** §5.10 (`order_scan_links`, `replaces_link_id`).

#### 6.8.2 Exportación a exocad

##### R-150 · Exportación a exocad: función del laboratorio, con rastro

El módulo genera, desde una orden, un archivo `.dentalProject` con los trabajos exportables que elija el usuario, para
abrir el caso en exocad DentalDB sin capturarlo de nuevo.

- Exportar es una acción del laboratorio y un comando. La usa solo personal del laboratorio con lectura del detalle
  clínico (R-24) y además el permiso de exportación `ordenes.exportar` (Decisión de David, 2026-10-05, DEC-CAP-45; A10
  de §3.6; el nombre es propuesta). Nunca la usa un
  usuario del portal (Decisión de David, 2026-10-05, DEC-CAP-101). Las dos decisiones se leen juntas: DEC-CAP-101 no
  quita el permiso de exportar.
- Se exporta la versión vigente de una orden aceptada, en producción o terminada; no un borrador, un presupuesto ni una
  orden cerrada.
- Cada exportación queda registrada: quién, cuándo, versión de la orden, trabajos y el archivo generado con su huella,
  guardado como adjunto interno de la orden. Exportar no cambia la orden.
- Si la orden cambia después, el detalle avisa que el último archivo exportado ya no corresponde.
- La exportación ya se registra aquí: no se repite en el registro de impresiones y descargas de R-189 (CLI-04).

- **Origen:** Decisión de David (2026-10-04: «la exportación de la orden a exocad (archivo .dentalProject) es función del módulo de captura»). Decisión de David (2026-10-05, DEC-CAP-45): quién exporta y registro de cada exportación con quién, cuándo y qué versión. Decisión de David (2026-10-05, DEC-CAP-101): solo personal del laboratorio con lectura del detalle clínico; nunca un usuario del portal.
- **Modelo:** §5.11 (`order_exports`).

##### R-151 · Esqueleto del archivo .dentalProject

El archivo es XML plano, UTF-8 con BOM, saltos CRLF y sangría de 2 espacios. Su raíz es `<Treatment>` y sus hijos van en
este orden exacto: `DateTime`, `TrayNo`, `Notes`, `WorkParamsSHA`, `WorkParamsSignature`, `WorkParams`, `ProjectGUID`,
`ProjectUniqueId`, `Teeth`, `Practice`, `Patient`, `DentalDBBuildDate`, `DentalDBProductName`, `DatabaseGUID`,
`ToothColor`, `AntagonistType`. Sale de la versión vigente de la orden y no la cambia.

- `Practice` es el cliente de la orden (`PracticeId`, `PracticeName`): la clínica o el dentista que pide. `Patient` lleva
  `PatientId`, `PatientName` vacío y, en `PatientFirstName`, el nombre completo del paciente, como en las muestras, o el
  folio de la orden, según configure el laboratorio, sin valor por defecto (DEC-CAP-45).
- `TrayNo` y las banderas de escaneo que la captura no tiene van vacíos (DEC-CAP-73).
- `ProjectGUID` y `DatabaseGUID` son UUID; `ProjectUniqueId`, base32 de 26 caracteres.
- `ToothColor` es el color común si todos los dientes exportados lo comparten, o «---»; el color de cada diente va en su
  `<Tooth>`.
- Un `<Tooth>` por diente restaurado y, por cada uno, su antagonista calculado (R-152 y R-155).
- El bloque `WorkParams` va solo si la prueba de apertura lo exige (DEC-CAP-57 y DEC-CAP-58); entonces el laboratorio
  lo sube como archivo de configuración y se copia tal cual, con su huella (R-156).

- **Origen:** Decisión de David.

##### R-152 · Dientes del archivo

Cada diente con trabajo es un `<Tooth>` con sus campos en el orden de las muestras: `Number`,
`ReconstructionType`, `MesialConnector`, `Parameters`, `MaterialName`, `Material`, `ImplantType`, `ScanAbutmentScan`,
`PreparationType`, `SeparateGingivaScan`, `SituScan`, `MaterialBar` y `Color`. Los atributos `ParentParamRef` de
`ScanAbutmentScan` y `MaterialBar` se copian tal cual. El juego cambia por tipo: un póntico no lleva `ImplantType` ni
`ScanAbutmentScan` (no van vacíos: no existen); un antagonista lleva solo `Number`, `ReconstructionType`,
`MesialConnector`, `Parameters`, `MaterialName`, `Material` y `PreparationType`. El orden es: restauración, su
antagonista, siguiente restauración. Un archivo nunca lleva dos `<Tooth>` con el mismo número.


##### R-153 · Mapeo de la captura a exocad: solo lo que tiene equivalencia

Cada concepto exportable declara en el catálogo su `ReconstructionType` y su `PreparationType`, sin valor por defecto. El
`Material` y el `MaterialName` son el par de la instalación exocad del laboratorio, configurado para cada material del
catálogo (o para el concepto, si incluye su material): se copian, nunca se inventan. El color de cada diente va en
`Color`. Un diente sin mapeo, o al que le falta un dato que el archivo necesita (tipo de póntico, `ImplantType`,
material), no se exporta, y el sistema dice qué falta y en qué diente, como hoy `PRECIOS_PENDIENTES` lista los precios
faltantes. Si un trabajo pedido no tiene equivalencia, la exportación no sale y dice cuál. Un mapeo «por probar» solo se
habilita después de probarlo con exocad. La primera versión exporta solo fija e implantes con mapeo verificado; lo demás,
cuando haya una muestra por tipo y se pruebe. La pantalla dice por qué un trabajo no se exporta (Decisión de David,
2026-10-05, DEC-CAP-60 y DEC-CAP-73). Un diente con definitiva y provisional a la vez tampoco se exporta hasta probarlo
(DEC-CAP-73). El laboratorio declara las equivalencias en el catálogo, sin valores por defecto, y
la retención capturada en la línea del implante define el `ImplantType` (DEC-CAP-57).

| Captura | `ReconstructionType` | `PreparationType` | Estado |
|---|---|---|---|
| Corona (unidad, o pilar «corona completa») | `AnatomicCrown` | `Crown` | verificado |
| Cofia (pilar «cofia» o concepto de cofia) | `Coping` | por confirmar (EXO-FMT no lo transcribe) | verificado el tipo |
| Póntico anatómico | `AnatomicPontic` | `Pontic` | verificado |
| Póntico reducido o prensado | `ReducedPontic` u `OverpressPontic` | sin muestra | por probar |
| Corona sobre implante, atornillada directa | `AnatomicCrown` + `ImplantType=WithoutAbutment` | `Crown` | verificado |
| Corona sobre pilar personalizado | `AnatomicCrown` + `ImplantType=CustomAbutment` | `Crown` | por probar |
| Corona cementada o sobre pilar prefabricado | sin `ImplantType` conocido | — | no se exporta |
| Carilla, incrustación, overlay | `Veneer`, `AnatomicInlay`, `OverlayCrown` | sin muestra | por probar |
| Provisional | `ProvisionalCrown` o `ProvisionalPontic` (están en la lista de la instalación) | sin muestra | por probar |
| Antagonista (generado, R-155) | `Antagonist` | `Antagonist` | verificado |

De dónde sale cada dato del archivo:

| exocad | Sale de |
|---|---|
| `ReconstructionType` y `PreparationType` | Concepto + papel del diente + tipo de póntico (anatómico, reducido o prensado) + tipo de pilar (corona completa o cofia) + modalidad provisional |
| `MesialConnector` | Los conectores de la estructura, también los puestos a mano (R-154) |
| `ImplantType` y `ScanAbutmentScan` | Estado «Implante», sus datos y la retención de la línea |
| `Material` y `MaterialName` | Material de la línea, con el par de códigos de la instalación de exocad del laboratorio |
| `Color` | Color del diente |

- **Origen:** Decisión de David. Quién lee el detalle clínico en el laboratorio ya lo decidió David (2026-10-04, R-24). Decisión de David (2026-10-05, DEC-CAP-57, DEC-CAP-60 y DEC-CAP-73).

##### R-154 · Conectores en el archivo (MesialConnector)

Cada diente lleva `MesialConnector=true` cuando su vecino hacia la línea media pertenece a la misma
estructura y están unidos por conector; los dientes sin estructura llevan `false`. La regla reproduce el único puente
observado (12-11-21: los tres en `true`; el conector 11|21 se cuenta dos veces), pero **no está confirmada** para un
puente posterior (predice 16 y 15 en `true` y 14 en `false`). Hasta confirmarla con el puente posterior real que pide DEC-CAP-59 (R-157; DEC-CAP-108), el sistema no
exporta estructuras: puentes, coronas ferulizadas, Maryland ni puentes de incrustación. Mientras tanto `MesialConnector`
va siempre en `false` y el rechazo de la estructura dice por qué (decisión de David, 2026-10-21: esperar a DEC-CAP-59).
Las estructuras se liberan solo cuando la regla de `MesialConnector` esté programada con el puente posterior real del piloto, aunque las dos pruebas de R-157 ya estén aprobadas: aprobar las pruebas no libera nada por sí solo (decisión 30 de cierre, David 2026-10-21).

- **Origen:** Decisión de David. Decisión de David (2026-10-05, DEC-CAP-59 y DEC-CAP-108): no construir los conectores sobre la regla hasta ver el puente posterior real, y no exportar estructuras mientras no pasen las dos pruebas.

##### R-155 · Antagonistas generados

Por cada diente restaurado, el archivo lleva su antagonista: el mismo número de posición en el cuadrante
espejado (1↔4, 2↔3), con `ReconstructionType=Antagonist`, `PreparationType=Antagonist` y `Material=Healthy`, justo
después de su restauración. Si el diente opuesto también se restaura, no se escribe como antagonista. La captura no pide
antagonistas. Los dientes temporales no se exportan hasta probarlos: si la orden los trae junto con permanentes, el
archivo lleva los permanentes y la pantalla avisa qué temporales quedaron fuera (decisión de David, 2026-10-21); solo con
temporales no hay nada que exportar.


##### R-156 · Configuración exocad del laboratorio

La exportación usa una configuración versionada del laboratorio, sin valores por defecto: si el archivo lleva el nombre
del paciente o el folio de la orden (DEC-CAP-45); solo si la prueba de apertura lo exige (DEC-CAP-57), el bloque
`WorkParams` de su instalación (base64 de un LZMA) con su `WorkParamsSHA` = base64(SHA1(XML descomprimido)), que el
sistema recalcula y compara; `DentalDBBuildDate`, `DentalDBProductName` y `DatabaseGUID` de su instalación; el par
(`Material`, `MaterialName`) de cada material; y el `ImplantType` de cada retención. `WorkParamsSignature` va vacío. Sin
configuración vigente, exportar responde 409 CONFIGURACION_PENDIENTE.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-45 y DEC-CAP-57).

##### R-157 · Condiciones para liberar la exportación

La exportación no se presenta como terminada mientras no pasen dos pruebas con el laboratorio piloto, hechas con datos
de ejemplo o anonimizados:

1. que la DentalDB del laboratorio abra un archivo generado por el sistema, en la variante mínima (`<Parameters />`
   vacío) o en la variante con los `<Parameters>` de cada tipo copiados de un archivo donante del laboratorio
   (DEC-CAP-58). Es una ida y vuelta con el laboratorio piloto, que abre las dos variantes en su DentalDB; si abre la
   mínima, el generador es simple. También se comprueba qué hace la DentalDB al importar dos veces la misma orden;
2. que un puente posterior real confirme la regla de `MesialConnector`: el laboratorio piloto entrega un `.dentalProject`
   de un puente posterior real, sin datos del paciente ni del consultorio, y los conectores no se construyen sobre la
   regla hasta verlo (DEC-CAP-59).

Administración registra cada prueba en el sistema, con su archivo y su resultado (tabla nueva, migración 197), y no fuera de él (decisión 32 de cierre, David 2026-10-21). Aunque las dos queden aprobadas, las estructuras se liberan solo cuando la regla de `MesialConnector` esté programada con el puente real (R-154; decisión 30 de cierre). Las coronas sueltas siguen exportándose como hoy.

Hasta entonces la función se muestra «pendiente de verificación», y las estructuras (puentes, coronas ferulizadas,
Maryland, puentes de incrustación) no se exportan (R-154). Decisión de David (2026-10-05, DEC-CAP-108): mientras no
pasen las dos pruebas, nada se presenta como terminado y las estructuras no se exportan. Las coronas y cofias sueltas con
mapeo verificado se exportan con el rótulo «pendiente de verificación» (§10.22). El
archivo lleva datos personales (R-158).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-58, DEC-CAP-59 y DEC-CAP-108: cómo se hacen las dos pruebas y qué se libera antes). Decisión de David.

##### R-158 · El archivo lleva datos del paciente

El `.dentalProject` lleva el nombre del consultorio y, según configure el laboratorio, el nombre del paciente o el folio
de la orden, sin valor por defecto (DEC-CAP-45). La exportación es del laboratorio; el portal no la ofrece (DEC-CAP-101). Exporta solo
personal del laboratorio que lee el detalle clínico y además tiene el permiso de exportación (`ordenes.exportar`, A10), y
cada exportación queda registrada (R-150). Ningún archivo con datos reales entra al repositorio sin limpiar esos campos.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-45): quién exporta, registro de cada exportación y nombre o folio. Decisión de David (2026-10-05, DEC-CAP-101): solo personal del laboratorio, nunca un usuario del portal. DEC-2 (resuelta para el laboratorio el 2026-10-04); CLI-05 y TRV-05, fuera de exocad, las decidió David el 2026-10-05 (R-34).

### 6.9 Estados, edición y versiones

#### 6.9.1 Comandos, alta y pedido

##### R-159 · Cada paso es un comando del servidor, idempotente

Ninguna acción de la captura escribe desde una lectura. Cada una es un comando: clave de idempotencia, CSRF, doble
autorización por laboratorio, revisión esperada cuando toca una orden existente (409 `REVISION_CAMBIO`) y resultado
terminal reproducible, también si se rechaza. Reenviar el mismo comando devuelve el mismo resultado y no crea nada nuevo;
la misma clave con otro contenido responde 409 `OPERACION_REUTILIZADA`.

- Cada envío (alta, pedido, conversión de presupuesto, edición, aceptación, cancelación, repetición, archivo) lleva una
  `Idempotency-Key` creada antes del primer intento.
- Si no llega respuesta, la pantalla no ofrece «enviar de nuevo» con otra clave: primero consulta el resultado de la
  operación y lo muestra.
- El botón de envío se desactiva mientras espera y no se reactiva después de un éxito.


##### R-160 · Cuatro maneras de guardar un alta del laboratorio

El alta del laboratorio no se publica sola a la
clínica: el borrador es privado hasta que alguien lo publica o lo registra.

| Botón | Resultado | Quién puede | La clínica lo ve |
|---|---|---|---|
| Guardar borrador | Borrador | captura | no |
| Publicar presupuesto | Presupuesto | captura con permiso de economía | sí; con precio, el administrador de la clínica y, con la casilla «Mis dentistas ven los precios» encendida, su personal y sus dentistas (R-231); el dentista independiente, los suyos |
| Registrar orden | Por aceptar | captura | sí; con precio desde ese momento, solo los roles que ven importes |
| Registrar y aceptar | Aceptada, en el mismo comando | solo el laboratorio: captura que además tiene, por sus roles, `ordenes.revisar` (DEC-CAP-100) | sí; ídem |

«Registrar y aceptar» deja dos registros en el mismo comando, el alta y la aceptación (R-170), con todas las
condiciones de aceptar (R-171). Si quien captura no puede revisar, la orden espera en la bandeja «Por aceptar».
Ningún usuario del portal registra y acepta: lo que crea la clínica o el dentista independiente, por cualquier canal,
nace «Por aceptar» y solo el laboratorio lo pasa a «Aceptada» (R-170). «Registrar y aceptar» lo usa el personal del
laboratorio autorizado a capturar, según los roles que fija el laboratorio (decisión de David, 2026-10-05, DEC-CAP-100).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-100): solo el laboratorio registra y acepta en el mismo paso, por medio de quien está autorizado a capturar.

##### R-161 · El alta es un solo comando atómico

Registrar, publicar o enviar una orden guarda en una transacción la
cabecera, todos los trabajos, el plan de pruebas, los elementos enviados, los enlaces de escaneo y la lista de archivos
ya subidos. En el alta directa, los archivos y enlaces se preparan antes en un lote temporal, sin crear orden;
el comando comprueba su lista exacta y los incorpora dentro de esa única transacción. Si algo falla, no se guarda
cabecera ni trabajos y la pantalla dice qué falló, junto al campo. Nunca anuncia «orden creada» si falta una parte.
La confirmación muestra el folio y la lista de trabajos.


##### R-162 · El laboratorio avisa a la clínica de lo que registra a su nombre

Cuando el laboratorio registra o
publica una orden a nombre de un dentista, la clínica la ve en su portal y recibe un aviso. La orden guarda el canal de
origen.

- **Origen:** Encaja con Inovatech: `order_header_versions.origin_channel` (; `origin_reference` ya no se usa como folio externo: DEC-CAP-81).

##### R-163 · Borrador: privado de su autor, sin folio ni demanda de material

Una orden puede guardarse como borrador antes de enviarse. El borrador es una orden completa (cabecera, trabajos, líneas,
archivos) y es privado de su autor.

- La otra parte no lo ve: el laboratorio no ve el borrador de la clínica, ni la clínica el del laboratorio. No entra a la
  bandeja «Por aceptar».
- No consume folio: el folio se asigna una sola vez, cuando la orden deja de ser privada (R-35; Decisión de David,
  2026-10-05, DEC-CAP-79). Un borrador descartado no deja hueco.
- No emite la demanda de material, que nace al aceptar (R-178; DEC-CAP-38), ni el evento «Orden recibida para
  revisión», que nace con el envío o el registro.
- No cuenta para duplicados (R-211).
- Su autor lo retoma, lo envía o lo descarta. Descartar lo manda a la papelera de su autor, que lo puede restaurar, sin
  motivo; ambos hechos quedan registrados. Un borrador no se borra.
- Al enviar se llenan una sola vez quién y cuándo envió y su contexto. Ningún estado vuelve a «borrador».
- Todo consumidor de órdenes excluye los borradores con un filtro explícito (R-02).

- **Origen:** Decisión de David (2026-10-04, alcance: presupuesto; C13) y C16 (sin acciones irreversibles).
- **Modelo:** §5.3.

##### R-164 · Bandeja «Por aceptar»

Los pedidos enviados y las órdenes registradas sin aceptar entran a una bandeja propia del laboratorio, separada de las
órdenes en curso, que muestra su origen (portal o laboratorio), quién envió, cuándo y el dentista, y además el paciente, los
trabajos, los urgentes y la fecha deseada, con filtros por cliente (el del contexto se conserva), dentista, canal, urgencia y
fecha (§10.21) (decisión 33 de cierre, David 2026-10-21). Un borrador nunca
entra. La pantalla de aceptación junta en una vista lo que hay que decidir y una lista viva de lo que falta para aceptar;
el botón «Aceptar orden» se activa solo cuando esa lista está vacía, y su confirmación explica qué pasará (§10.21).


#### 6.9.2 Presupuesto

##### R-165 · El presupuesto es la misma orden, publicada a la clínica

Un presupuesto es una orden en fase presupuesto: tiene folio, contenido y una cotización guardada, y la clínica lo ve en
su portal. Un borrador del laboratorio es privado (R-163); al publicarlo se vuelve presupuesto: queda quién lo publicó
y cuándo, recibe su folio y la clínica lo ve con la cotización que guardó el laboratorio, y en la clínica lo ve, con sus
importes, quien indica R-231: su administrador y, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas. Publicar exige poder ver importes (R-160); quien no puede publicar recibe 403 «No autorizado», y V-312 queda solo para la vigencia sin configurar (decisión 34 de cierre, David 2026-10-21). Convertirlo no crea otra orden: la misma orden pasa a
pedido enviado y conserva su historia. Un presupuesto no reserva material, no entra a producción y no genera cargo; sí
cuenta para duplicados (R-211). Caduca: vence al terminar la vigencia que fija el laboratorio en
`ordenes.presupuestos`, sin valor por defecto (sin ella no se publica: V-312); vencido, nadie lo convierte (V-311) y se
muestra «Vencido». La clínica no lo rechaza de forma explícita: solo lo archiva en su vista (Decisión de David,
2026-10-05, DEC-CAP-75).

- **Origen:** Decisión de David C13 (presupuesto = orden en borrador que la clínica ve y convierte en pedido). Decisión de David (2026-10-05, DEC-CAP-75): vigencia configurable por laboratorio, sin valor por defecto; la clínica solo archiva.
- **Modelo:** §5.3 (`order_admin.published_at`, `quote_valid_until`); §5.12 (`ordenes.presupuestos`).

##### R-166 · Convertir el presupuesto en pedido

Convierte el presupuesto en pedido, con una confirmación, un usuario que puede crear pedidos para ese cliente y ese
dentista. Si la clínica confirmó por teléfono o en persona, el laboratorio lo convierte en su nombre y registra el canal y
quién confirmó. La conversión es el envío del pedido: registra quién, cuándo, desde qué versión y por qué canal; pide
completar lo que falte del pedido (por ejemplo, los elementos enviados); pasa por la regla de duplicados; no vuelve a
cotizar (R-167); y deja el pedido esperando la aceptación del laboratorio. Si el laboratorio cambió el presupuesto
mientras la clínica lo veía, la conversión se rechaza con 409 `REVISION_CAMBIO`. Lo convierte quien lo ve según
R-231 y además puede crear pedidos (CAP-12); un presupuesto vencido no se convierte (V-311).

- **Origen:** Decisión de David C13, DP22 y DP26.

##### R-167 · Si la clínica cambia el presupuesto, la cotización que vio deja de valer

La clínica puede editar el presupuesto al convertirlo. Si lo cambia, la cotización que vio deja de valer. Si lo
convierte el dentista independiente o quien en la clínica ve precios (su administrador o, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas), ve los precios recalculados y
los acepta al convertir (R-233). Con la casilla apagada, el personal y los dentistas de la
clínica no ven el presupuesto (R-231), así que no lo convierten. Si lo convierte sin cambios, conserva la cotización guardada, que el laboratorio todavía puede
recotizar antes de producción (§4.6).

- **Origen:** Consecuencia de tres decisiones de David (2026-10-04): DP26 (la clínica ve el precio cuando el laboratorio guarda), DP22 (solo el laboratorio vuelve a cotizar) y C2 (nada cambia de precio en silencio). Decisión de David (2026-10-05, segunda ronda): quien ve precios los ve al capturar y guardar o enviar es aceptarlos.

##### R-231 · Quién ve los presupuestos en la clínica

**Reescrita por decisión de David (2026-11-09, CAP-12):** «Quitar la aprobación interna y dejar casilla del
administrador». Ya no hay política «Quién ve los presupuestos» ni persona designada: los presupuestos siguen la casilla
«Mis dentistas ven los precios» del administrador de la clínica (respuesta 27c del cuestionario, David 2026-10-22).

- El administrador de la clínica siempre ve los presupuestos de su clínica, con importes: ya ve las cuentas (DP21).
- Con la casilla encendida, el personal y los dentistas de la clínica ven los presupuestos que alcanzan (§3.3.2), con
  importes, igual que ven los precios del resto de sus órdenes.
- Con la casilla apagada (así viene de fábrica), el personal y los dentistas de la clínica no ven los presupuestos: no
  aparecen en su lista, y leerlos, abrirlos por su id o imprimirlos responde 403 (V-310; decisión 38 de cierre, David
  2026-10-21).
- Lo convierte en pedido quien lo ve y además puede crear pedidos según «Quién crea pedidos» (R-26, R-166).
- No aplica al dentista independiente: él ve y convierte los suyos.
- Se retiran la política y su opción «una persona designada» (`customer_portal_settings.quote_viewers` y
  `quote_viewer_context_id`; en el código, `budget_visibility` y `budget_user_id`).

- **Origen:** Decisión de David (2026-11-09, CAP-12), que sustituye a DEC-CAP-41 (2026-10-05). Respuesta 27c del cuestionario (David, 2026-10-22): la casilla del administrador. C13 (la clínica convierte el presupuesto) y C18.
- **Modelo:** la casilla vive en `customer_price_visibility_versions` (migración 212).

#### 6.9.3 Revisión y aceptación

##### R-168 · Qué ve el revisor antes de decidir

El revisor ve la versión vigente completa: cabecera, trabajos con su
odontograma e instrucciones, elementos enviados, pruebas, archivos y enlaces; la cotización con el origen de cada
precio y la lista de lo que falta; la fecha deseada y la propuesta de fecha compromiso de cada trabajo; y la situación
comercial del cliente según su permiso.


##### R-169 · Devolver para corrección

El revisor devuelve con observaciones obligatorias, de 1 a 4,000 caracteres.
La orden pasa a «Devuelta para corrección». Quien capturó corrige y reenvía con un motivo de 1 a 500 caracteres (DP25;
V-271): cada corrección es una versión nueva y la orden vuelve a «Por aceptar». El tope es 500 (R-220). Las observaciones las ve quien debe corregir: si capturó la clínica, la clínica. La devolución puede señalar uno o
varios trabajos: se corrige por trabajo, como la corrección que ya existe (IMP-01), y los demás no cambian (Decisión de
David, 2026-10-05, DEC-CAP-49 b). Los trabajos señalados se guardan en `order_review_works`, la tabla de la respuesta por
trabajo a la fecha deseada, con la marca «señalado en la devolución» y su nota; señalar un trabajo que no es de la
orden se rechaza (V-316).

- **Modelo:** §5.3 (`order_reviews` y `order_review_works`).

##### R-170 · Aceptar es explícito, solo del laboratorio, y deja quién, cuándo y qué versión

Solo el laboratorio, con `ordenes.revisar`, acepta un pedido, con un comando propio y una confirmación que dice qué se
acepta. Ningún usuario del portal acepta su propio pedido: toda orden que crea la clínica o el dentista independiente, por
cualquier canal, nace «Por aceptar» y solo el laboratorio la pasa a «Aceptada», al revisarla o, si la captura él, con
«Registrar y aceptar» (R-160). Una orden ya aceptada no se vuelve a aceptar (409 `YA_APROBADA`). La aceptación registra quién aceptó, cuándo, la revisión de la orden aceptada (la cabecera y cada
trabajo), la versión de la cotización que se mostró, la fecha compromiso de cada trabajo y la respuesta a la fecha
deseada: aceptada o contrapropuesta. Si la orden tiene fechas deseadas por trabajo (R-237; DEC-CAP-95), el laboratorio
responde a la fecha deseada de cada trabajo, con una fila por trabajo dentro de la revisión; si la orden tiene un
solo trabajo, sigue habiendo una sola respuesta. La clínica recibe el aviso. Se acepta el pedido completo.

- **Origen:** Decisión de David C13 (aceptación explícita), C10 y DP10 (la fecha deseada va aparte y el laboratorio la acepta) y DP14 (fecha por trabajo), 2026-10-04; DEC-CAP-100 (2026-10-05: todo lo que crea la clínica o el dentista independiente nace «Por aceptar» y solo el laboratorio lo acepta; es su único filtro).
- **Modelo:** §5.3 (`order_reviews` y `order_review_works`).

##### R-171 · Qué exige aceptar

El servidor acepta solo si se cumple todo:

- la versión vigente es la que se revisó (revisión esperada) y no hay una solicitud de cambio abierta;
- el dentista sigue vinculado y activo (DP20);
- hay al menos un elemento enviado válido para algún trabajo de la orden, o un enlace o un archivo de escaneo (C4, DP28; Decisión de David, 2026-10-05, DEC-CAP-94: los elementos son de la orden y el escaneo cuenta);
- la cotización vigente está actualizada (cotiza las versiones vigentes de los trabajos, el cliente y el dentista
  vigentes y el % vigente de cada trabajo urgente, §5.8) y completa: ningún concepto sin
  precio (C2); cada trabajo urgente tiene su porcentaje (C11, DP14); cada removible tiene su celda activa (DP9, DP23);
  ningún descuento supera su línea (DP6);
- cada trabajo tiene fecha compromiso (C10); la recepción registrada no se exige: sin ella, la fecha compromiso se
  escribe a mano con motivo (Decisión de David, 2026-10-05, DEC-CAP-78; V-052 retirada);
- cada trabajo tiene los datos que su concepto declara obligatorios para aceptar (por ejemplo, sistema y conexión del
  implante; ORD-01) y el motivo de cada aviso que lo pide (R-219);
- no hay duplicado (C14, DP15); la llave se vuelve a revisar si la versión cambió desde el envío;
- el estado comercial del cliente no bloquea la aceptación, con `clientes.estados` vigente (sin él, 409
  `CONFIGURACION_PENDIENTE`; hoy no bloquea nada), y la política de crédito está configurada.

Si algo falta, responde 409 `ACEPTACION_INCOMPLETA` con la lista completa de lo que falta, con los subcódigos de §8.17
(V-252), y no acepta a medias. Devolver el pedido para corrección exige observaciones (R-169).

- **Origen:** Decisiones de David C2, C4, C10, C11, C13, C14, DP6, DP9, DP14, DP15, DP16, DP20, DP23 y DP28.

#### 6.9.4 Edición con versiones

##### R-172 · Editar crea una versión; nunca sobrescribe

Cada edición crea versiones nuevas de la cabecera o de los trabajos que cambian; las anteriores quedan intactas. El
comando lleva la revisión que se editó (`expected_revision`); si la orden cambió entretanto, responde 409
`REVISION_CAMBIO` y no guarda. Cada edición sube `orders.revision` en 1, guarda su motivo en el evento y escribe su
evento y su auditoría (R-214). La pantalla muestra qué cambió entre versiones y quién lo cambió.

- Un campo que se vacía se guarda vacío: vaciar es un valor explícito, distinto de «sin cambio». Vaciar uno obligatorio se
  bloquea.
- Después de aceptar, una edición del laboratorio pide motivo (1 a 500).
- Después de pasar a producción, nada que cambie el precio se edita (409 `PRECIO_CONGELADO`). Un cambio que altera la
  fabricación lo aplica el laboratorio con una versión nueva y producción lo toma desde el siguiente paso no iniciado,
  con revisión del laboratorio y aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05). Lo que
  Producción debe construir se pide en §14.12.
- Desde el portal, un pedido se edita mientras el laboratorio no lo acepta (R-173 y R-174).

- **Origen:** Decisión de David C16 y DP22. Decisión de David (2026-10-04): DEC-CAP-67, la ventana de edición del portal. Decisión de David (2026-10-05, ORD-02): se aprueba la recomendación: un cambio a un trabajo ya en producción se aplica desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la estación.
- **Modelo:** §5.3.

##### R-173 · Antes de aceptar, los dos lados editan y el otro se entera

Antes de la aceptación edita la clínica (el
pedido que ella envió, salvo los elementos enviados una vez registrada la recepción, que ya solo corrige el laboratorio cuando se lo piden: R-135) y edita el laboratorio. Una orden que registró el laboratorio la edita el laboratorio; la clínica
le pide los cambios. Si edita el dentista independiente o quien en la clínica ve precios (su administrador o, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas), ve los
precios recalculados y los vuelve a aceptar al guardar (R-233). Si edita el personal o un dentista de la clínica, la
cotización guardada deja de mostrarse hasta que el laboratorio guarde de nuevo o quien ve precios la vuelva a aceptar.
Si edita el laboratorio, la clínica recibe aviso y ve las diferencias. Un trabajo capturado en el tipo
equivocado se corrige retirándolo con motivo y agregando el correcto en la misma orden.

- **Origen:** Decisión de David: DP26. Decisión de David (2026-10-04): DEC-CAP-67, la clínica edita el pedido que envió antes de la aceptación y la cotización guardada deja de mostrarse hasta que el laboratorio guarde otra. Decisión de David (2026-10-05, segunda ronda): cuando la clínica edita antes de la aceptación, quien ve precios ve los precios recalculados y vuelve a aceptarlos al guardar.

##### R-174 · Después de aceptar, la clínica solicita cambios

Una vez aceptada, la clínica ya no edita la orden: si lo intenta, el servidor responde 409 `PEDIDO_ACEPTADO` y la
pantalla ofrece «Solicitar cambio». La solicitud guarda lo pedido sin tocar la versión vigente: su tipo (cambio o
cancelación), la revisión sobre la que se pide, un texto de hasta 500 caracteres y, si hace falta, archivos de la orden o
una versión propuesta con el mismo esquema estricto que la edición. Mientras está abierta, quien la envió la puede
retirar, y la orden no se acepta ni pasa a producción. El laboratorio la aplica (versión nueva, con motivo y referencia a
la solicitud) o la rechaza con motivo; la clínica recibe la respuesta. El laboratorio también puede editar por su cuenta,
con motivo, y la clínica recibe aviso con las diferencias. En los dos casos, la versión nueva queda como la versión
aceptada. La solicitud de cambio la aprobó David (DEC-CAP-67), y la de cancelación también (DEC-CAP-37, 2026-10-04).
En una orden terminada solo se pide un cambio: la solicitud de cancelación se rechaza (409 `ORDEN_TERMINADA`, V-348),
y la que seguía abierta cuando la orden terminó ya no se aplica: el laboratorio la rechaza con motivo (R-192).

- **Origen:** Decisión de David DP25 (motivos hasta 500). Decisión de David (2026-10-04): DEC-CAP-67 (solicitud de cambio) y DEC-CAP-37 (solicitud de cancelación).
- **Modelo:** §5.3 (`order_change_requests`).

##### R-175 · En producción, solo cambios controlados

Desde que la orden pasa a producción no cambian la identidad
del paciente ni la del dentista solicitante. Se permiten, con motivo y con la evaluación de impacto de cada trabajo,
cambios de fecha de recepción, fecha deseada, fecha compromiso e instrucciones comunes. Un cambio que altere la
fabricación necesita la revisión del laboratorio antes de aplicarse; producción lo aplica desde el siguiente paso no
iniciado y avisa a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05). Lo que Producción debe construir
se pide en §14.12. El precio ya no cambia: lo que falte se pide en otra orden. Una orden Terminada solo admite cambiar
la fecha compromiso, con motivo; sus instrucciones ya no cambian (decisión de David, 2026-10-21; §9.6).

- **Origen:** Decisión de David (identidad protegida desde la primera incorporación y cambios controlados de fechas e instrucciones con evaluación de impacto) y DP22 (precio congelado para siempre). Decisión de David (2026-10-05, ORD-02): se aprueba la recomendación: el cambio a un trabajo ya en producción se aplica desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la estación.

#### 6.9.5 Paso a producción

##### R-176 · Qué exige pasar a producción

La orden debe estar aceptada; la cotización guardada debe corresponder a la
versión aceptada vigente; no debe haber solicitudes de cambio abiertas; y Producción debe poder incorporar (modo de
incorporación configurado y ruta de cada trabajo). Si algo falla, no se congela nada, no nace el cargo y no se crea
ninguna unidad (R-117 y R-119).

- **Origen:** Decisión de David («Orden completa» es el valor inicial, configurable a «Por trabajos») *(sustituida por CAP-03, David, 2026-10-30/2026-11-10: siempre la orden completa)*.

##### R-177 · Una UP por trabajo y una ruta para cada concepto

Cada trabajo que pasa a producción es una unidad de producción (UP), también en guardas, ortodoncia, implantes y
servicios. Cada concepto capturable tiene línea y ruta publicadas; sin ruta el trabajo no pasa a producción y el servidor
dice cuál.

- **Origen:** Decisión DP29 (David, 2026-10-04).

##### R-178 · Demanda de material: una vez, en el momento decidido, y liberada al cancelar

Un borrador, un presupuesto o un pedido que el laboratorio todavía no acepta no reserva material. La captura emite la
demanda de material al aceptar el pedido (también con «Registrar y aceptar» y «Aceptar y pasar a producción»), una sola
vez por versión aceptada, con la receta del concepto de cada trabajo. Cuando Inventarios acuerde una versión
nueva del esquema del evento, la demanda sumará también la receta del concepto de material de sus líneas; mientras tanto
no cambia. Una versión nueva de la orden aceptada que cambia producto o cantidad la vuelve a emitir y una cancelación
libera las reservas pendientes. La ruta heredada `POST /orders` no emite `orden_enviada` al crear la orden: la demanda nace cuando el tablero la aprueba o cuando Captura la acepta, y no antes (decisión 35 de cierre, David 2026-10-21). Al reabrir la revisión, la captura avisa a Inventarios que la demanda de esa orden deja
de valer y la nueva aceptación la vuelve a emitir (R-198). Inventarios usa esa demanda como lo «estimado» de D20.

- **Origen:** Decisión de David (2026-10-04: INV-10 y D20; C1 para las líneas de concepto). Decisión de David (2026-10-05, DEC-CAP-38: la demanda se emite al aceptar; un borrador o un presupuesto nunca la emiten). Decisión de David (2026-10-05, DEC-CAP-88: la demanda suma la receta del concepto de material, con un esquema nuevo que acuerde Inventarios).

#### 6.9.6 Estados

##### R-179 · El estado se deriva de registros

El estado de la orden y el de cada trabajo no se escriben: se derivan
de registros inmutables (fase de la solicitud, revisiones, cancelaciones, unidades de producción y entregas). Ningún
comando escribe «estado = X».


##### R-180 · Un nombre por estado y por audiencia, también en el portal

Cada estado tiene un código interno que dice lo que significa, un nombre para el laboratorio y otro para la clínica
(§9.2). Son los mismos en pantallas, avisos, impresos, exportaciones y ayuda. El portal muestra el estado verdadero de
cada pedido: «devuelto para corrección» y «aceptado» se ven. La ayuda sale de esta misma definición, y una prueba falla si
un texto nombra un estado, un orden o un permiso distinto.

- **Origen:** Decisión de David C12, C13 y DP17 (ayuda y asistente desde el inicio).

##### R-181 · Transiciones declaradas una vez y repetidas en la base

Cada transición se declara una sola vez en el módulo (desde, hacia, comando, permiso, motivo) y un disparador la repite en
la base: un registro que produciría una transición no declarada se rechaza. Cada columna de estado nueva declara sus
transiciones, y cada transición deja su fila de historia en la misma transacción.


##### R-182 · Cómo se deriva el estado de la orden

El servidor aplica esta precedencia; la primera que se cumple
manda:

1. cancelación vigente → `cancelada`;
2. fase borrador → `borrador`; fase presupuesto → `presupuesto`;
3. la revisión vigente es «requiere corrección» → `devuelta`;
4. no hay aceptación vigente → `en_revision`;
5. entrega registrada de todos los trabajos → `entregada`;
6. sin unidades de producción → `aceptada`;
7. todos los trabajos vigentes incorporados y todas sus unidades listas o entregadas → `terminada`;
8. lo demás → `en_produccion`.

Una orden **cerrada** es una orden `entregada` o `cancelada`. `terminada` no está cerrada: falta entregarla.

- **Origen:** Decisión de David: C12 y DP26 («orden cerrada»).

##### R-183 · Lo que no es estado se muestra como indicador

La entrega parcial, una prueba enviada, la urgencia, una
solicitud de cambio abierta y el archivo se muestran junto al estado; no crean estados. Ejemplos: «Entregada en parte,
2 de 3»; «Prueba enviada al dentista».


##### R-184 · Cada trabajo muestra su estado y su fecha

La orden muestra el estado, la urgencia y la fecha compromiso
de cada trabajo. Como la incorporación es siempre de la orden completa (CAP-03), todos entran a la vez. El estado de la
orden no esconde un trabajo atrasado o pendiente.

- **Origen:** Decisión de David: DP14 (urgencia y fecha por trabajo).

##### R-185 · En una orden cerrada no se hace nada

Una orden cerrada es una orden entregada o cancelada (R-182). En ella el servidor rechaza toda escritura de cualquier
actor: no se edita, no se suben ni se retiran archivos, no se reclasifica nada, tampoco un archivo (Decisión de David, 2026-10-05), no se agregan notas ni pruebas, no se cambian fechas, no se
exporta a exocad y no se escriben mensajes (409 `ORDEN_CERRADA`). Sí se lee, se imprime y se agrupa en un caso, porque
eso no cambia la orden. Se archiva en la propia vista según R-201: el laboratorio archiva siempre; la clínica solo si la
orden nunca fue aceptada (una cancelada antes de aceptar sí; una entregada o una cancelada después de aceptar, no). Desde una entregada se crea una repetición, que es otra orden. Una
cancelada solo la descancela quien tiene `ordenes.administrar` (R-197). Archivar no cierra la orden. La regla es una sola para todas
las piezas y vive en el servidor. Tampoco se agregan notas internas en una orden entregada (DP26).

- **Origen:** Decisión de David DP26 (2026-10-04: «En una orden cerrada no se puede hacer nada, ni chatear»), DP19, DP18 y DP13 (repetición sin plazo después de la entrega).
- *(Implementado en el ERP (2026-10-08, etapa 5 de la auditoría): en el tablero actual, crear, editar o cambiar de
  estado una nota interna y subir o retirar un archivo de una orden entregada o cancelada da 409 `ORDEN_CERRADA`. Leer
  sigue permitido. Esta regla no cambia.)*

##### R-186 · Transiciones permitidas

Solo existen las transiciones de la tabla de §9.5 (T01 a T21). Cada fila dice desde y hacia qué estado, el comando, quién
lo ejecuta y con qué permiso, si pide motivo, qué pasa con el dinero, con la producción y con el inventario, y qué evento
deja. El servidor rechaza cualquier otra con 409 `TRANSICION_INVALIDA` y la pantalla no la ofrece. «—» en «Desde» es una
orden que nace con ese comando, sin borrador previo. Las filas marcadas «propuesta» son; las que citan DEC-CAP-36 o
DEC-CAP-37 aplican esas decisiones de David (2026-10-04), y las que citan DEC-CAP-71 aplican la decisión de David del 2026-10-05.


##### R-187 · Comandos por estado

El servidor aplica la tabla de comandos por estado de §9.6 y la entrega con cada orden (R-14) en `allowed_actions`: para cada comando y
cada estado, si se permite, a quién y con qué condición; la pantalla solo ofrece esas acciones y no las deduce (decisión 37 de cierre, David 2026-10-21). Sin permiso, el rechazo es 403 y llega antes que cualquier 409 o 422 (decisión 36 de cierre, David 2026-10-21).

- **Origen:** cada celda viene de una regla de esta SPEC o de las decisiones de David que esas reglas citan (DP18, DP19, DP22, DP26, DP27).

##### R-188 · Visibilidad por actor y estado

Lo que ve cada actor en cada estado de la orden es la tabla de §9.7. Lo que la tabla no dice no se oculta (DP21).

- **Origen:** Decisión de David DP21 (el personal de la clínica no ve precios y las cuentas de los dentistas solo las ve el administrador de la clínica; no se oculta nada más), DP26 y DP7 (2026-10-04); ACC-02 y ACC-03 (2026-09-25).

#### 6.9.7 Impresión

##### R-189 · Hoja de producción: sin precios y con lo que el taller necesita

La captura entrega a producción, por trabajo y con una sola definición por tipo que usan la hoja y la pantalla, lo que el
técnico necesita: las líneas con su nombre congelado, dientes, papeles, materiales, modalidad, tipos de póntico y de
pilar, conectores, colores, datos del implante y retención; la deducción y el diseño del removible; la arcada, la
cobertura y los datos clínicos de la guarda; los aparatos; las instrucciones de la orden y del trabajo; la marca de
urgencia; las fechas de recepción, deseada y compromiso; los elementos enviados por su nombre (y el texto de «Otro»); los
enlaces y la referencia a los archivos de escaneo; las pruebas pendientes; los avisos con su motivo, porque llegan al
taller; y la referencia a la orden y al caso.

- La hoja de producción nunca lleva precios, descuentos, % de urgencia ni notas internas.
- Lleva un solo folio, nombres y no códigos, y «URGENTE» solo en los trabajos urgentes; nunca convierte una fecha faltante
  en urgencia. Donde no hay dato no imprime relleno.
- Se imprime una hoja por trabajo en un solo documento, que dice a qué orden y caso pertenece, y el caso completo junto.
- El detalle clínico (con el odontograma) y las instrucciones se imprimen completos: todo usuario del laboratorio con
  acceso a la orden ve exactamente lo mismo que el dentista (Decisión de David, 2026-10-04; R-24).
- Cada impresión o descarga del detalle clínico, de la hoja de producción y de los archivos de la orden queda
  registrada: quién, cuándo, qué orden y qué salió (Decisión de David, 2026-10-05, CLI-04). No se registra cada vez que
  alguien abre la pantalla. El registro es una tabla de solo alta (§5.10) y se consulta desde la historia de la
  orden. Vale también para lo que imprime o descarga un usuario del portal.
- El contenido de la hoja está en §10.23.

- **Origen:** Decisión de David (2026-10-04, R-24): el laboratorio ve exactamente lo mismo que el dentista, también en la hoja. Decisión de David (2026-10-05, CLI-04): se registran las impresiones y las descargas del detalle clínico, de la hoja de producción y de los archivos, no cada vez que se abre la pantalla.
- **Modelo:** §5.10 (impresiones y descargas).

##### R-190 · Documento para la clínica

El presupuesto y la orden se imprimen o se descargan para la clínica con su
cotización guardada. Los importes salen solo para quien puede verlos; quien no está autorizado a ver el presupuesto tampoco lo imprime: el documento responde 403 (V-310) (decisión 38 de cierre, David 2026-10-21). El documento dice «sin validez fiscal» y no lleva
datos fiscales.

- **Origen:** Decisión de David: C18 y DP21.

### 6.10 Cancelación, archivo, repetición, caso y duplicados

#### 6.10.1 Cancelación, descancelación y corrección de estado

##### R-191 · Cancelar es un hecho con motivo, nunca un borrado

Cancelar es un comando con un motivo del catálogo `motivos_cancelacion` que configura el laboratorio, texto opcional de
hasta 500 caracteres, actor, lado y fecha. Pide una confirmación que dice qué pasará: qué trabajos se cancelan y qué pasa
con el material, las pruebas y el dinero; si la orden es parte de un caso, que las demás órdenes del caso no cambian.
Nada se borra: la orden, sus versiones, sus archivos, sus pruebas y su desglose quedan en su historia, y la aplicación no
borra órdenes. Ninguna confirmación dice «no se puede deshacer»: toda acción tiene su comando inverso o su corrección con
motivo (R-197). Sin motivos configurados, cancelar responde 409 `CONFIGURACION_PENDIENTE`. Publicar, enviar,
descartar, restaurar, cancelar, descancelar y retirar o cancelar un trabajo suelto (DEC-CAP-37) quedan como filas
propias, de solo alta (§5.3, `order_state_changes`).

- **Origen:** Decisión de David C16, DP7, DP19 y DP25 (motivos hasta 500).
- **Modelo:** §5.3 (`order_state_changes`, `order_admin.cancelled_*`).

##### R-192 · Quién cancela y hasta cuándo

Decisión de David (2026-10-04, DEC-CAP-37): se aprueba esta tabla. La clínica cancela su pedido antes de la
aceptación; después solo pide la cancelación (como una solicitud de cambio) y el laboratorio decide. El laboratorio
cancela con motivo de catálogo y aviso a la otra parte, también en producción.

| Estado | Clínica | Laboratorio |
|---|---|---|
| Borrador | descarta su borrador (papelera, restaurable) | descarta su borrador (papelera, restaurable) |
| Presupuesto | no lo cancela: lo deja sin convertir o lo archiva | lo retira con motivo |
| Por aceptar, Devuelta | retira su pedido con motivo | cancela o rechaza con motivo |
| Aceptada | solicita la cancelación (§4.5) | cancela con motivo |
| En producción | solicita la cancelación | cancela con motivo; si viene de la clínica, a petición suya (R-195) |
| Terminada, Entregada | no | no |

David lo reconfirmó el 2026-10-05, al construir D27 en el ERP: «Una orden terminada NO se cancela». Vale por
ningún camino: ni la cancela el laboratorio, ni la retira la clínica, ni se pide su cancelación, ni se aplica una
solicitud de cancelación, ni se cancela un trabajo suelto de esa orden. El servidor lo rechaza con 409 `ORDEN_TERMINADA`
(V-348). Una solicitud de cancelación que seguía abierta cuando la orden terminó ya no se puede aplicar: el laboratorio
solo la rechaza, con motivo.

**Decisión de David (2026-10-06, AUD-04):** la regla vale para toda orden que llegó alguna vez a Terminada, aunque un
regreso la devuelva a producción. Regresar una unidad lista o terminada exige supervisión de producción y motivo, y
rehacerla es retrabajo (§9.6). Para una orden entregada, el servidor responde 409 `TRANSICION_INVALIDA` (AUD-13, CA-186;
decisión de David, 2026-10-21).

Lo demás que la tabla no permite se rechaza (409 `TRANSICION_INVALIDA`, V-265). Si el laboratorio acepta una solicitud de
cancelación de la clínica,
cancela él, con el motivo, y queda que fue a petición de la clínica.

- **Trabajo suelto:** antes de producción, el laboratorio retira un trabajo con motivo (como en la corrección, 039) y la
  aceptación se actualiza. Un trabajo suelto se cancela solo si la orden conserva otro trabajo vigente; si no, se cancela
  la orden. En una orden terminada no se cancela ningún trabajo (V-348).
- **Deshacer el retiro de un trabajo:** se puede, con otro registro de solo alta, con motivo y quién; el retiro no se
  borra (Decisión de David, 2026-10-05, DEC-CAP-74). Que lo deshaga el laboratorio, antes de producción, con un
  registro en `order_state_changes` (`restauracion_trabajo`, con motivo de `motivos_correccion_estado`, texto de 1 a 500
  y quién), el evento `trabajo_restaurado` (§9.8), su aviso (§9.9) y la aceptación actualizada como al retirarlo, es.

- **Origen:** Decisión de David (2026-10-04, DEC-CAP-37): quién cancela en cada estado, en producción y un trabajo suelto; DP19 resolvió quién descancela, reabre y corrige. Decisión de David (2026-10-05, al construir D27): «Una orden terminada NO se cancela», por ningún camino.

##### R-193 · Qué pasa al cancelar

- **Dinero:** la orden cancelada no cuenta para finanzas ni para contabilidad: no tiene importe ni saldo. Su desglose
  queda en la historia. Si tenía pagos, decide cobranza.
- **Inventario:** se cancelan las reservas pendientes. El material ya entregado queda «por resolver», con la política
  aprobada para los trabajos retirados (INV-10), que también se aplica a la cancelación (DEC-CAP-37).
- **Pruebas:** cada prueba abierta recibe un evento de cierre por cancelación.
- **Producción:** si ya hay unidades, cada UP se cierra con un evento propio, no como entregada; las visitas ya hechas
  las resuelve DEC-3 (R-195; DEC-CAP-37). D27 (David, 2026-10-05) ya lo resolvió en el ERP: se pagan normal.
- **Archivos, enlaces, notas y chat:** la orden queda cerrada (R-185).
- **Avisos:** a la otra parte, con el motivo, siempre.

- **Origen:** Decisión de David: DP7 (2026-10-04), INV-10 (2026-10-04, `ERP-DECISIONES-PENDIENTES.md` §0.1, punto 4) y DEC-CAP-37 (2026-10-04: la UP cancelada se cierra con un evento propio; INV-10 aplica a la cancelación).

##### R-194 · La orden cancelada no deja importe ni saldo

- Al cancelar, la orden **debe** dejar de contar para finanzas y para contabilidad: sin importe vigente ni saldo, fuera de
  totales, cartera y «por cobrar». `order_admin.amount` y `amount_source` quedan vacíos; al descancelar vuelven al total
  de la cotización vigente.
- Su desglose y sus cotizaciones **deben** quedar en la historia.
- Al cancelar una orden con cargo y sin pagos, el saldo del cargo queda en cero, en la misma transacción, con una nota de
  crédito «orden cancelada». Si tiene pagos aplicados, la captura **debe** avisar a cobranza y no toca el dinero: cobranza
  decide el reembolso o el saldo a favor (fuera de alcance; FIN-04). El pago sigue aplicado como estaba (decisión 39 de cierre, David 2026-10-21).
- Ventas, rentabilidad, antigüedad de saldos e indicadores dejan fuera las órdenes canceladas.
- **En los informes (decisión de David del 2026-10-06, AUD-25):** la orden cancelada sale de ventas, rentabilidad e
  indicadores en todos los periodos, también si se aprobó en uno y se canceló en otro, y se muestra aparte como
  «canceladas». Las demás notas de crédito cuentan en su propia fecha, sin reexpresar periodos ya informados. *(Precisión
  de David del 2026-10-07, AUD-37: vale para la orden cancelada antes de producción; la cancelada en producción (D27)
  cuenta como venta por lo que no se acredite y se muestra aparte como «cancelada en producción». AUD-38: el costo de las
  órdenes canceladas se muestra aparte en Rentabilidad.)*
- **D28, opción 3 (decisión de David del 2026-10-05):** esta regla vale para la orden que no llegó a producción. Si ya
  tenía unidades en producción, el cargo no cambia y Finanzas decide la nota de crédito (D27). Construida en el ERP
  (`ERP-PENDIENTES.md` §11.24).
- **Anticipo aplicado por el sistema (decisión de David del 2026-10-06, AUD-07):** mientras el cargo nazca al aprobar, el
  anticipo que el sistema aplicó se desaplica al cancelar antes de producción y vuelve a ser saldo a favor; después sale
  la nota «orden cancelada». Un pago aplicado por una persona sigue el camino de arriba.
- Al descancelar (solo con `ordenes.administrar`, con motivo, mientras la orden no esté terminada; R-197) vuelve su última
  cotización: congelada si ya había pasado a producción; si no, el laboratorio puede recotizar. `amount_source` vuelve al origen de esa última cotización, y un pago aplicado sigue aplicado como estaba (decisión 39 de cierre, David 2026-10-21).
- **Ejemplo:** CASO-037. Su cotización de 1,300 queda en la historia. No deja saldo.

- **Origen:** Decisión de David DP7 y DP19.

##### R-195 · Cancelar un trabajo que ya está en producción

En producción solo el laboratorio cancela, con motivo de catálogo y aviso a la clínica; si viene de ella, a petición
suya (R-192). Cancelar una orden o un trabajo con UP debe cerrar esa UP con un evento propio, sin marcarla entregada,
liberar sus reservas pendientes y resolver el material entregado con la política INV-10. Las visitas ya hechas las
resuelve DEC-3. Un trabajo suelto se cancela solo si la orden conserva otro vigente. Cuando la orden ya está terminada
no se cancela, ni completa ni un trabajo suelto (409 `ORDEN_TERMINADA`, V-348). La cancelación queda en la bitácora
de la orden y en la de la UP. Solo un administrador la deshace, con motivo y mientras la orden no esté terminada. El
flujo está en §4.8 (R-191 a R-193).

- **Origen:** Decisión de David (2026-10-04, DP7, DP19, INV-10 y DEC-CAP-37). Decisión de David (2026-10-05, al construir D27): «Una orden terminada NO se cancela».

##### R-196 · Una duplicada señala su original

Si el motivo es «duplicada», o cualquier otro que el catálogo marque
como «exige orden relacionada», el comando pide la orden original, que debe ser del mismo laboratorio y cliente. El
vínculo se ve en las dos órdenes.


##### R-197 · Descancelar, reabrir y corregir un estado: solo con `ordenes.administrar`, con motivo y antes de «Terminada»

Solo un usuario con el permiso de administrador de órdenes (adición `ordenes.administrar`, que tienen el administrador
del laboratorio y quien él designe en roles para administrar órdenes; DEC-CAP-101; §3.6, A5) descancela una orden, reabre la revisión o corrige un estado. Debe dar un motivo del catálogo
`motivos_correccion_estado` y un texto (1 a 500). Solo se permite mientras la orden no esté terminada; una orden
terminada o entregada no se corrige por esta vía (409 `ORDEN_TERMINADA`). Reabrir la revisión, además, solo antes de
pasar a producción (R-198; DEC-CAP-71). Al reabrir la revisión de una orden aceptada, la captura avisa a Inventarios
que la demanda de material de esa orden deja de valer, e Inventarios decide qué hace con sus reservas, como al cancelar;
la nueva aceptación vuelve a emitir la demanda (R-178; DEC-CAP-38). Cancelar exige un motivo de catálogo; quién
cancela en cada estado y hasta cuándo lo fija R-192 (DEC-CAP-37).

- **Origen:** Decisión de David DP19 (2026-10-04). Decisión de David (2026-10-05, DEC-CAP-101): el permiso es nuevo y lo tienen el administrador del laboratorio o quien él designe en roles para administrar órdenes; se asigna a los roles de ejemplo de la semilla, como muestra.

##### R-198 · Corregir es agregar un registro, nunca borrar el anterior

Corregir es agregar un registro que compensa, nunca borrar el anterior:

| Corrección | De → a | Qué registra |
|---|---|---|
| Descancelar | Cancelada → el estado que tenía | descancelación: la cancelación deja de estar vigente (`order_state_changes`) |
| Reabrir la revisión | Aceptada → Por aceptar | reapertura: la aceptación deja de estar vigente (`order_reviews`, resultado `aceptacion_anulada`). Solo antes de pasar a producción: restricción decidida (DEC-CAP-71), ver abajo. La captura avisa a Inventarios que la demanda de esa orden deja de valer; la nueva aceptación la vuelve a emitir |
| Anular una devolución | Devuelta → Por aceptar | corrección de estado: la devolución deja de estar vigente (`order_reviews`, resultado `devolucion_anulada`) |

El registro original no se toca y el estado se vuelve a derivar (R-179). Descancelar devuelve la orden a finanzas; qué
hace cobranza con lo que ya ajustó lo decide cobranza.

**Reabrir y la demanda de material.** La captura emite la demanda al aceptar (Decisión de David, 2026-10-05,
DEC-CAP-38; R-178). Al reabrir la revisión de una orden aceptada, la captura avisa a Inventarios, con el evento
`orden_reabierta`, que la demanda de esa orden deja de valer. Inventarios decide qué hace con sus reservas, como al
cancelar. La nueva aceptación vuelve a emitir la demanda. Esto no decide D1 ni D2, que son de Inventarios (§5.14).

**Restricción en producción (decisión de David, 2026-10-05, DEC-CAP-71).** DP19 permite descancelar, reabrir o corregir
un estado mientras la orden no esté terminada, lo que incluye «En producción». David aprobó acortarlo: una orden
con trabajos en producción **no** se reabre, porque reabrir anularía la aceptación de un trabajo cuyo precio ya está
congelado para siempre (DP22) y cuyas unidades ya existen; ni el precio ni las UP se revierten. Lo que sí cabe en
producción, mientras la orden no esté terminada: descancelar una orden cancelada estando en producción (DEC-CAP-37
permite cancelarla ahí), cambiar la fecha compromiso o la recepción con motivo (R-127) y responder una solicitud de
cambio (R-175). Qué significan «reabrir» y «corregir un estado» es la tabla de arriba, aprobada en la misma ficha. Una
entrega registrada por error no se corrige por esta vía: la orden ya está terminada y los registros de entrega son
inmutables.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-71): aprobó esta lectura de «descancela, reabre o corrige un estado» (DP19) sobre un estado que se deriva de registros, con la restricción en producción.
- **Modelo:** §5.3.

##### R-199 · Catálogos de motivos

Los motivos de cancelación, de repetición y de corrección, reapertura o descancelación de un estado salen de catálogos del
laboratorio (`motivos_cancelacion`, `motivos_repeticion`, `motivos_correccion_estado`), sin valores en el código. Cada
motivo de cancelación declara si exige orden relacionada (R-196). Cada motivo de repetición declara su causa en el
catálogo (DEC-CAP-48); su trato de cobro no va en el catálogo: vive en el ámbito `ordenes.repeticion` (R-08 y R-203). El motivo de la fecha compromiso no es un catálogo del laboratorio: sale de la lista general del sistema, más texto (R-236; Decisión de David, 2026-10-05, DEC-CAP-83).

- **Origen:** Decisión de David C16, C19, DP13 («se cobra según el motivo») y DP19 («con motivo»). Decisión de David (2026-10-05, DEC-CAP-48, g): cada motivo de repetición declara su causa.
- **Modelo:** §5.12.

#### 6.10.2 Archivar

##### R-200 · Archivar es una preferencia de la vista de cada actor

Archivar quita la orden de las listas activas de quien archiva, y nada más. No cambia el estado, la producción, el dinero
(importes, saldos ni cotizaciones), las estadísticas ni lo que ven los demás. Quien archivó la restaura cuando quiera.
En el laboratorio la vista también es de cada usuario, igual que en la clínica: lo que archiva un usuario del
laboratorio no cambia la vista de los demás usuarios, ni la del dentista ni la de la clínica, y lo que archivan la
clínica o el dentista independiente no cambia la del laboratorio (decisión de David, 2026-10-05, DEC-CAP-69).
Los avisos llegan aunque la orden esté archivada. Es una marca de cada usuario sobre su propia vista, de solo alta
(archivar, restaurar), y la vigente es la última. No escribe en la historia de la orden que ve la clínica: queda en la
auditoría.

**Cómo se cumple C16 («la bitácora registra … archivo»).** Cada archivar y restaurar escribe en la misma transacción su
fila en `order_archive_events` y una entrada en `audit_entries` con la orden, el usuario, la acción y la operación. La
pestaña «Historia» del detalle en el laboratorio muestra, para quien tiene `ordenes.leer`, los archivados y
restauraciones de esa orden, leídos de `order_archive_events` (quién, cuándo, archivar o restaurar), junto a los eventos
de la orden. La clínica no los ve: es una preferencia de vista de otra persona (R-215). Así el archivado queda en la
bitácora de la orden, consultable desde la orden, sin convertirse en un hecho que cambie la orden.

- **Origen:** Decisión de David DP18 y C16 (2026-10-04) y DEC-CAP-69 (2026-10-05: una vista por usuario en el laboratorio, igual que en la clínica; lo que archiva un lado no afecta la vista del otro).
- **Modelo:** §5.3 (`order_archive_events`).

##### R-201 · Quién archiva y cuándo

El usuario y el administrador de la clínica archivan, cada uno en su vista, mientras el laboratorio no haya aceptado la
orden; después, el portal responde 409 `PEDIDO_ACEPTADO`. El dentista independiente archiva igual que la clínica, sin afectar la vista del laboratorio (DEC-CAP-69). En el
laboratorio, cada usuario archiva en cualquier estado, en su vista. Restaurar la vista siempre se permite. Archivar y
restaurar quedan en la auditoría.

- **Origen:** Decisión de David DP18 (2026-10-04). Decisión de David (2026-10-05, DEC-CAP-69): la vista del laboratorio es la de cada usuario, igual que en la clínica, y el dentista independiente archiva como la clínica, sin afectar la vista del laboratorio. Son lecturas: «antes de que el laboratorio apruebe» es «antes de la aceptación», y «el usuario de la clínica» son su personal y sus dentistas.

#### 6.10.3 Repetición

##### R-202 · La repetición es una orden nueva ligada a la original; la inicia el laboratorio

Una repetición es una orden nueva, con su folio, del mismo laboratorio, cliente y paciente, que referencia la orden y los
trabajos originales (de esa orden) y, si existe, la no conformidad o el retrabajo de Calidad que la originó. Solo la
inicia el laboratorio, con la autoridad de captura del cliente de la orden original y un motivo del catálogo
`motivos_repeticion`, con texto opcional; la clínica no la inicia. Después se acepta y pasa a producción como cualquier
pedido. La original no cambia: su historia muestra la repetición leyendo el vínculo. No hay plazo después de la entrega.
Una repetición nunca se bloquea como duplicado de su original. Lo que DP13 dejó abierto lo decidió David el
2026-10-05 (DEC-CAP-48): solo se repite un trabajo entregado, nunca de una orden cancelada (R-205); el folio es propio,
de la serie normal, con la referencia a la original visible; qué se copia está en R-204.

- **Origen:** Decisión de David C19 y DP13 (2026-10-04: la inicia el laboratorio, se cobra según el motivo, sin plazo después de la entrega) y PV-39. El permiso lo decidió David (2026-10-05, DEC-CAP-101): la autoridad de captura del cliente de la orden original; encaja con ACC-01 (una repetición es un alta para el mismo cliente).
- **Modelo:** §5.11 (`order_repetitions`, `order_repetition_works`).

##### R-203 · Motivo de catálogo y cobro según el motivo

El motivo sale del catálogo del laboratorio, y cada motivo tiene un trato de cobro configurado en el ámbito
`ordenes.repeticion` (R-111): cobro completo, sin cargo o descuento de x %. La cotización de la repetición aplica el
trato a cada línea, visible: «Repetición de #folio · motivo · trato»; la línea muestra su precio y el descuento por
repetición. Una repetición «sin cargo» tiene total 0 explicado, nunca un $0 silencioso. Sin catálogo, o con un motivo sin
trato configurado, crear una repetición responde 409 `CONFIGURACION_PENDIENTE`. La repetición congela sus propias líneas
(R-114). Con «cobro completo», el precio de referencia es el vigente, como en cualquier orden nueva, no el congelado de
la original (Decisión de David, 2026-10-05, DEC-CAP-89).

- **Origen:** Decisión de David C19, DP13 (se cobra según el motivo) y C2.

##### R-204 · Se crea desde la original y marca lo que cambia

La repetición propone, editables, el paciente, el
dentista (puede cambiar dentro del mismo cliente; uno de otro cliente se rechaza con V-043, 422 `DENTISTA_NO_VINCULADO` (decisión 40 de cierre, David 2026-10-21)), los trabajos y las líneas elegidos con su odontograma y materiales,
los elementos enviados y las pruebas de la original. Los archivos y los enlaces de escaneo de la original no se copian:
la repetición los muestra por referencia. La pantalla marca cada campo cambiado con «Difiere de la original», y el
encabezado de la orden muestra, junto al folio, la referencia a la orden original (decisiones 41 y 42 de cierre, David 2026-10-21). Sus líneas se congelan con su
propio nombre y precio (C2). Su fecha deseada es nueva, no la de la original, y su fecha compromiso se propone con la
regla de fechas, desde la llegada del trabajo físico de la repetición (DP16).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-48 c, e, h e i): trabajos y líneas elegidos, fecha deseada nueva y propuesta desde la llegada del trabajo físico, dentista dentro del mismo cliente, elementos enviados y pruebas copiados, archivos y enlaces por referencia.

##### R-205 · Retrabajo, repetición y duplicado son cosas distintas

Retrabajo: Producción rehace dentro de la misma orden, en la misma UP, antes de entregar. Repetición: orden nueva ligada a
un trabajo ya entregado, con motivo; antes de entregar, rehacer siempre es retrabajo (V-351), y una orden cancelada no
se repite (V-352). Una reparación por falla del laboratorio se trata según su motivo de repetición, que declara el trato
de cobro (R-203). Duplicado: la misma orden capturada dos veces, que se bloquea (R-209). Una
repetición nunca se bloquea como duplicado de su original. Un trabajo entregado no se rehace dentro de su UP: está
cerrada. La repetición guarda, si existe, la no conformidad o el retrabajo de Calidad que la originó, para que Calidad
mida repeticiones y retrabajos por separado: las repeticiones se cuentan en Calidad › Retrabajos, por mes y por motivo, sin pesar el trato de cobro (decisión 43 de cierre, David 2026-10-21). Captura y Calidad usan las mismas palabras: ajuste de prueba, retrabajo,
repetición y reparación (§10.3).

- **Origen:** Decisión de David C19 («enlaza con reworks») y DP13.

##### R-206 · La repetición guarda su motivo y el defecto que la originó

La orden de repetición guarda el motivo del catálogo y, si Calidad registró el defecto, la no conformidad que la originó.
Para eso Calidad registra el defecto de un trabajo ya entregado como una no conformidad posterior a la entrega, ligada al
trabajo original y no a una UP activa, que la repetición referencia; su estación de origen se registra cuando exista
CAL-01.

- **Origen:** Decisión de David (C19: «enlaza con reworks»; DP13) y Decisión de David (2026-10-05, DEC-CAP-54).

#### 6.10.4 Caso agrupado

##### R-207 · Una orden con varios trabajos

Una orden lleva uno o varios trabajos de cualquier tipo, también dos o más del mismo tipo (Decisión de David,
2026-10-05, DEC-CAP-49 a), del mismo paciente y del mismo dentista. Se crea, se envía y se acepta con un solo comando.
Cada trabajo tiene su urgencia, su fecha compromiso, su desglose, sus pruebas y su unidad de producción; en una orden
con varios trabajos, también su fecha deseada, que parte de la de la orden (R-237; DEC-CAP-95). Los datos comunes
(cliente, dentista, sucursal, paciente, la fecha deseada de la orden, elementos enviados, enlaces de escaneo) están una
sola vez en la orden.

- **Origen:** Decisión de David: DP14 (2026-10-04: urgencia y fecha por trabajo) (una orden, uno o varios trabajos; combinar categorías no crea dos órdenes).

##### R-208 · Agrupar órdenes del mismo paciente

El laboratorio agrupa en un caso órdenes del mismo cliente y paciente hechas en momentos distintos; por ejemplo, el
provisional y la definitiva. El grupo no copia datos: solo une órdenes. Agregar o quitar una orden del caso es un comando
con registro de solo alta (quitar pide motivo), y una orden está en un solo grupo vigente. La orden no cambia por estar en
un caso: por eso se puede agrupar una orden cerrada. El servidor exige el mismo cliente y la misma llave de paciente que
el grupo, y bloquea otra cosa (V-285, V-286). El caso muestra cada orden con su estado y se imprime junto; no suma estados.
Lo decidió David el 2026-10-05 (DEC-CAP-49 f y g): agrupa el laboratorio; el caso comparte paciente y cliente, cada
orden conserva su ciclo y la clínica ve el caso; un paciente normalizado distinto se bloquea, sin confirmación con
motivo.

- **Origen:** Decisión de David DP14 (también un agrupador de órdenes del mismo paciente).
- **Modelo:** §5.11 (`order_groups`, `order_group_members`).

#### 6.10.5 Duplicados

##### R-209 · Qué es un duplicado y cuándo se revisa

Es duplicado otra orden del mismo laboratorio con el mismo dentista solicitante, el mismo paciente (llave normalizada:
sin acentos, sin mayúsculas, con espacios colapsados; comparación exacta), el mismo tipo de trabajo y los mismos dientes,
o los mismos conceptos en los trabajos sin dientes; en guardas cuenta también la arcada; dentro de la ventana que
configura el laboratorio (ámbito `ordenes.duplicados`).

- La ventana se cuenta desde que cada candidata dejó de ser privada (envío, registro o, si es un presupuesto,
  publicación), con la hora del servidor y en la zona horaria del laboratorio. Decisión de David (2026-10-05,
  DEC-CAP-52 g).
- Se revisa al registrar, enviar, convertir un presupuesto, crear una repetición (salvo contra su original), aceptar y
  editar un dato de la llave (dentista, paciente, tipo, dientes, conceptos o arcada).
- Vale entre canales: un pedido del portal contra una captura del laboratorio. Decisión de David (2026-10-05,
  DEC-CAP-52 d).
- La comparación del paciente es exacta sobre la llave normalizada (R-34); los apellidos en otro orden no se resuelven
  solos. Decisión de David (2026-10-05, DEC-CAP-52 c).
- Bajo bloqueo transaccional por (laboratorio, dentista solicitante, llave de paciente), tomado antes de leer las
  candidatas y en la misma transacción que el comando, para que dos envíos concurrentes no pasen los dos (§5.11).
- Si coincide, el comando responde 409 `DUPLICADO` y no guarda (R-210).
- No hace falta tabla nueva: la llave sale de la cabecera y de las líneas (§5.4 y §5.7).
- Lo que DP15 dejó abierto lo decidió David el 2026-10-05 (DEC-CAP-52): la ventana tiene el valor y la unidad que elige
  el laboratorio: horas, días calendario o días hábiles (a); las canceladas no cuentan y las archivadas sí (b, R-211);
  sin ventana configurada, 409 `CONFIGURACION_PENDIENTE` (e, R-211); una repetición no se bloquea contra su original
  (f); no se comparan entre sí los trabajos de la misma orden (h).

- **Origen:** Decisión de David C14 y DP15 (2026-10-04: alerta y no deja guardarlo);

##### R-210 · El duplicado se bloquea y el mensaje no revela de más

Si hay coincidencia, el comando responde 409 `DUPLICADO` y no guarda. La comprobación abarca todas las órdenes del
laboratorio, de cualquier canal, pero el mensaje solo muestra lo que el actor puede ver. De cada candidata a su alcance
muestra folio, fecha, estado, quién capturó, canal y trabajos, y nunca importes si no ve dinero; si la candidata está fuera
de su alcance, dice solo que ya existe una orden igual y que se comunique con el laboratorio. Los textos exactos están en
§8.15 (V-220 a V-222). El intento queda como operación rechazada y, en la orden que ya existía, como evento
`duplicado_bloqueado`, que solo ve el laboratorio, y en la auditoría.

- **Origen:** Decisión de David DP15 (el sistema identifica el duplicado, alerta y no deja guardarlo). R-19.

##### R-211 · Qué órdenes cuentan, y sin ventana no se envía

Cuentan las órdenes enviadas y los presupuestos; no
cuentan los borradores. Las canceladas no cuentan y las archivadas sí, porque archivar es solo una vista (Decisión de David, 2026-10-05, DEC-CAP-52 b). Una repetición no cuenta contra su original. Sin la ventana configurada (en
`settings_versions`, sin valor por defecto), los comandos que revisan duplicados responden 409
`CONFIGURACION_PENDIENTE`.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-52 b y e): qué estados cuentan y el 409 sin ventana, con un valor «(ejemplo)» en la semilla de ensayo.

##### R-212 · Un reintento no es un duplicado

Reenviar con la misma clave devuelve la misma orden, sin aviso. Lo que
bloquea R-210 son dos capturas distintas del mismo trabajo.


##### R-212b · «Duplicar orden» precarga una captura nueva; no copia archivos, cotización ni vínculo

«Duplicar orden» abre una captura **nueva** del mismo cliente, precargada con el paciente, el dentista solicitante y los
trabajos con sus líneas (conceptos, materiales, dientes con su papel), como hoy en Inovatech, y con el estado de la boca
y las instrucciones, editables (Decisión de David, 2026-10-05, DEC-CAP-112). No guarda nada: lo que se
guarde es una orden nueva, con su folio cuando deje de ser privada, y sigue todas las reglas de una captura nueva
(precio con el catálogo vigente, elementos enviados, fechas y revisión de duplicados).

- **No copia:** archivos ni enlaces de escaneo, cotización, descuentos ni ajustes, fechas (recepción, deseada y
  compromiso), % de urgencia, notas internas, elementos enviados, plan de pruebas ni ningún vínculo con la original.
  Los elementos enviados y las pruebas no se copian porque son de cada envío (Decisión de David, 2026-10-05,
  DEC-CAP-112).
- **Quién:** en el laboratorio, quien tiene contexto de captura de ese cliente; en el portal, quien crea
  pedidos para ese cliente (R-26), solo desde órdenes que puede ver.
- **No es una repetición:** la repetición referencia la original, lleva motivo de catálogo, se cobra según el motivo y la
  inicia el laboratorio (R-202, R-205). Una orden duplicada no guarda vínculo con la original. Si la copia queda igual a
  la original dentro de la ventana, la pantalla avisa (V-224) y el servidor la bloquea como duplicado (R-209), también al guardarla como borrador: solo la copia explícita hecha con «Duplicar orden» se compara con su original al guardar, y los demás borradores siguen sin contar como orden existente para nadie (CA-163) (decisión 47 de cierre, David 2026-10-21).

- **Origen:** Decisión de David C14 y DP15 (el duplicado se bloquea) y C19 (la repetición es otra cosa). Decisión de David (2026-10-05, DEC-CAP-112): estado de la boca e instrucciones se precargan, editables; elementos enviados y pruebas no.

### 6.11 Bitácora y chat de la orden

#### 6.11.1 Historia, eventos y avisos

##### R-213 · Historia append-only y revisión optimista

- Versiones, cotizaciones, eventos, cambios de estado, cambios de fecha y marcas de archivo son filas inmutables: un
  disparador prohíbe UPDATE y DELETE (`immutable_record`). **Nada** se borra.
- Lo que tiene estado vigente vive en una fila con `revision`, que sube exactamente 1 en cada cambio. Todo comando sobre
  una orden lleva `expected_revision` (la de `order_admin.revision`, como hoy) y responde 409 `REVISION_CAMBIO` si
  cambió.
- Cada contador tiene un solo uso:

| Contador | Para qué | Quién lo compara |
|---|---|---|
| `order_admin.revision` | **Concurrencia:** el `expected_revision` de todo comando sobre la orden | Todos los comandos |
| `orders.revision` | **Contenido:** qué versión de la orden se revisó o aceptó (`order_reviews.reviewed_order_revision`) y desde cuál se pide un cambio (`order_change_requests.base_order_revision`) | Revisar, aceptar, solicitar cambio |
| `work_versions.work_revision` y cliente y dentista de la cabecera | **Vigencia de la cotización** (§5.8) | Aceptar, pasar a producción, lectura del precio en el portal |
| `work_admin.revision` | Concurrencia de la urgencia, el compromiso y la incorporación de un trabajo | Fijar urgencia, fijar compromiso, pasar a producción |


##### R-214 · Lo que pasa queda en la misma transacción

Cada comando escribe su evento y su auditoría en la misma
transacción que el cambio. Si no se pueden escribir, el comando falla y no cambia nada. Los avisos salen después de
confirmar. Nada se edita ni se borra: hay versiones nuevas y registros que compensan a los anteriores.

- **Origen:** Decisión de David: C16 (bitácora completa, 2026-10-04).

##### R-215 · La historia de la orden es visible, también para la clínica

El detalle de la orden tiene una pestaña «Historia» con cada versión (qué cambió, antes y después, quién, cuándo y por qué)
y cada evento, con fecha y hora en la zona del laboratorio. La clínica ve los eventos que la tocan: envío, ediciones con
sus diferencias, devolución con observaciones, aceptación con las fechas, solicitudes y respuestas, paso a producción,
entrega, cancelación con motivo y correcciones de estado. No ve los eventos internos, y no ve importes si su rol no los
ve. Cada tipo de evento declara si lo ve la clínica (`order_events.portal_audience`, §5.3). El catálogo de eventos de §9.8
es la única lista de eventos de la orden, y qué ve el portal es su columna «La clínica lo ve» (Decisión de David,
2026-10-05, DEC-CAP-70). Archivar no es un evento de la orden
(R-200). El descuento y el ajuste de una línea aparecen en «Historia» solo para el laboratorio y para quien ve importes (decisión 19 de cierre, David 2026-10-21); guardar la cotización no escribe evento: «Historia» la lee de la bitácora de cotizaciones y solo la ve quien ve importes (decisión 45 de cierre, David 2026-10-21). La clínica ve de los borradores solo los eventos de sus propios borradores; los del laboratorio nunca le aparecen (decisión 46 de cierre, David 2026-10-21). Los eventos ya escritos con `orden_enviada` u `orden_aprobada` conservan su tipo y la historia los muestra con
su título.

- **Origen:** Decisión de David C16 (bitácora completa).

##### R-216 · Los avisos salen del evento, al laboratorio y al portal

El aviso sale del evento, después de confirmar el comando, y no depende de la pantalla que lo provocó. Hay un solo aviso
por orden y lista sus trabajos. Los avisos del laboratorio van por permiso; los del portal, a los usuarios de la clínica
según su contexto. El laboratorio elige qué eventos avisan (reglas de aviso). Al laboratorio se avisa, entre otros, cuando
llega un pedido y cuando el dentista responde una prueba; al usuario del portal, cuando su pedido se acepta o se devuelve.
Los avisos de la aprobación de la clínica (pedido por aprobar y pedido rechazado por la clínica) se retiraron con R-230
(decisión de David, 2026-11-09, CAP-12), como antes los de importes (2026-10-05). Un presupuesto publicado se avisa a quien lo ve según R-231.
La audiencia por cliente y contexto se pide al núcleo de Avisos (§14.7). Los canales externos (correo, WhatsApp) quedan fuera mientras
E-05 y TRV-02 no se confirmen. La tabla de destinatarios está en §9.9.


#### 6.11.2 Chat de la orden

##### R-238 · Chat de la orden: un hilo entre la clínica o el dentista independiente y el laboratorio

Cada orden tiene un solo chat, compartido entre la clínica (sus usuarios que alcanzan esa orden: administrador,
personal y dentista de la clínica) o el dentista independiente, y el laboratorio. No hay canal interno del laboratorio
dentro del chat: lo interno va en las notas internas (R-38). El chat se abre cuando la orden deja de ser privada
(presupuesto publicado, pedido enviado u orden registrada) y se cierra con la orden: en una orden entregada o cancelada
se lee y no se escribe (R-185). Un borrador no tiene chat. Ningún mensaje sale por correo ni por WhatsApp (E-05).

- En el laboratorio lo leen y escriben quienes ven la orden (`ordenes.leer` con alcance laboratorio); en el portal,
  quienes la alcanzan según §3.3.2. Escribir en el chat no da acceso a dinero, a notas internas ni a otras órdenes.
- **Origen:** Decisión de David (2026-10-05, DEC-CAP-44: «Sí habrá chat por cada orden entre clínica o dentista independiente y el laboratorio»). Decisión de David DP26 (2026-10-04: «En una orden cerrada no se puede hacer nada, ni chatear»).
- **Modelo:** §5.10 (`order_messages`).

##### R-239 · Mensajes de solo alta, con autor de la sesión y hasta 2,000 caracteres

Un mensaje no se edita ni se borra. El servidor pone el autor según la sesión (persona, lado y papel) y la hora; la
pantalla no los manda. El texto lleva de 1 a 2,000 caracteres, sin los espacios de los extremos (R-221), con contador
visible y mensaje claro si se pasa; nunca se trunca (R-220). Escribir es un comando idempotente (R-159): el mismo envío
con la misma clave deja un solo mensaje. El nombre y el papel del autor se copian al escribir: si después cambia el
nombre del usuario, el mensaje conserva el que tenía.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-44).
- **Modelo:** §5.10 (`order_messages`).

##### R-240 · Lectura por persona y avisos sin el texto

Cada persona tiene su propia marca de leído: abrir el chat marca leídos los mensajes solo para quien lo abre, no para
todo su lado. Cada mensaje escribe el evento `mensaje_enviado`, sin el texto, y su aviso va al otro lado (§9.9): si
escribió la clínica, a quien revisa; si escribió el laboratorio, a quien envió y al dentista. El aviso dice en qué orden
hay un mensaje nuevo y de quién, sin copiar el texto. Los avisos se quedan dentro del ERP y del portal (R-216; E-05).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-44: lectura por persona; sin canales externos, E-05).
- **Modelo:** §5.10 (`order_message_reads`).

### 6.12 Validaciones y límites

#### 6.12.1 Reglas generales de validación

##### R-217 · El servidor valida todo; la pantalla repite la misma regla

Toda validación de esta sección se aplica en el servidor, para cualquier canal: alta del laboratorio,
pedido del portal, presupuesto y API. La pantalla repite la misma regla antes de enviar, con el mismo código y el
mismo texto, solo para avisar pronto. Una regla que vive solo en la pantalla no cuenta como validación. Las
capacidades de cada tipo de trabajo (qué campos pide, quién lo puede crear) también se aplican en el servidor.


##### R-218 · Un solo formato de error, con todos los problemas a la vez

Todo rechazo responde con `code`, `message`, `operation_id` (si hubo comando), `field_errors[]`,
`work_errors[]` y, en un conflicto de versión, `current_revision`.
- `message` es una frase en español para el usuario. No lleva el código delante ni texto técnico.
- Cada problema de un campo trae `campo`, `codigo` (sub-código), `mensaje` y, en los límites, `maximo` y `actual`.
- Cada problema de un trabajo trae además `trabajo` (su posición) y, si aplica, `diente`.
- El servidor junta todos los problemas de la solicitud y nunca acepta una parte.
- La pantalla pone cada mensaje junto a su campo y arriba un resumen con enlaces a cada uno.


##### R-219 · Bloqueo, aviso con motivo, aviso y sugerencia

Toda regla de captura vive en el servidor, y la pantalla usa la misma definición. Cada validación es de una de cuatro
clases:

- **Bloqueo:** lo imposible o lo que rompe una regla decidida. No se guarda. El mensaje, en español, nombra el campo o el
  diente y, si aplica, el límite.
- **Aviso con motivo:** lo raro pero real. Se guarda solo si quien captura escribe el motivo (hasta 500 caracteres, con
  contador). El motivo queda en la línea con su autor, en la versión y en la bitácora, y llega al taller.
- **Aviso:** se muestra y no detiene. Queda en la versión como aviso vigente al guardar.
- **Sugerencia:** propone un cambio que el usuario acepta con un clic o ignora. El sistema nunca cambia datos solo.

El servidor calcula avisos y bloqueos igual que la pantalla; la pantalla no decide sola. El comando lleva los motivos como
`motivos[{aviso, objetivo, motivo}]`. Si falta el motivo de algún aviso con motivo, el servidor rechaza con 422
`DATOS_INVALIDOS` › `AVISO_SIN_MOTIVO` y la lista completa. Una respuesta exitosa devuelve los avisos vigentes. Nada se
recorta ni se descarta en silencio.

- **Origen:** md` §2.1 C: «El motivo queda en la línea y llega al taller.». Decisión de David C5 («el sistema avisa, no impone») y DP25 (motivos de 500, con contador y mensaje claro).

##### R-220 · Límites de longitud con contador, iguales en pantalla, servidor y base, sin truncar

Cada texto declara su máximo una sola vez, y lo aplican igual la pantalla, el servidor (el contrato) y la base (un CHECK
igual).

- El campo muestra el contador «actual / máximo» desde que se escribe.
- No corta lo que se teclea ni lo que se pega (sin `maxLength`). Marca el exceso, muestra el mensaje y no deja guardar
  hasta acortarlo.
- El servidor rechaza con el nombre del campo y el límite; nunca recorta.
- Los caracteres se cuentan como los cuenta PostgreSQL (`length`, puntos de código), después de quitar los espacios de los
  extremos.
- Un resumen que muestra un texto incompleto (un aviso, una línea de la bitácora) lo marca con «…» y enlaza el texto
  completo.
- Los límites de DP25 son: paciente 300, instrucciones 10,000, notas internas 4,000, motivos 500, nombre de archivo 200,
  texto de «Otro» 100 y enlace de escaneo 2,048 (mensajes en §8.3; columnas en §5.10). El folio externo de 40 se retiró:
  no hay folio externo (DEC-CAP-81). Los motivos que
  hoy admiten 2,000 en Inovatech (cambio de cabecera, retiro de trabajos, corrección) bajan a 500. Las observaciones al
  devolver un pedido (1 a 4,000) no son un motivo y se conservan. Los textos que DP25 no nombra los fijó David el
  2026-10-05 (DEC-CAP-96): conservan el valor de Inovatech y los demás siguen el mismo criterio. La descripción de un
  trabajo admite 10,000 y sus datos clínicos de texto, también 10,000 (V-354); las observaciones al devolver, de 1 a
  4,000 (V-355).

- **Origen:** Decisión de David DP25 (2026-10-04).
- **Modelo:** §5.10.

##### R-221 · Espacios de los extremos y textos vacíos

Antes de validar y de guardar, todo texto se recorta en los extremos. Un texto de solo espacios cuenta
como vacío. Se guarda lo recortado. Los espacios internos, las mayúsculas y los acentos se respetan.


##### R-222 · Números con formato estricto y sin correcciones silenciosas

- Una cantidad que se teclea es un entero mayor que cero cuando su unidad cuenta piezas, aparatos o arcadas. No se
  recorta ni se redondea. Una cantidad que sale del odontograma no se teclea (R-224).
- Un porcentaje de descuento es texto de 0 a 100 con hasta 4 decimales: el tipo `percent` del proyecto, igual en
  pantalla, servidor y base. El % de urgencia admite hasta 2 decimales (Decisión de David, 2026-10-05, DEC-CAP-62;
  R-130).
- Un importe que teclea el laboratorio (descuento en monto, precio) es texto con hasta 2 decimales y sin signo: se aceptan 450, 450.5 y 450.50 (decisión 28 de cierre, David 2026-10-21). Un tercer
  decimal se rechaza; no se redondea.
- La pantalla nunca convierte dinero a número de punto flotante. Muestra el texto que envía el servidor, con formato
  es-MX.
- El tope de cantidad por línea lo fija el laboratorio en su configuración (R-248; Decisión de David, 2026-10-05,
  DEC-CAP-97). Sin tope configurado, solo aplica el formato del proyecto.

- **Origen:** Decisión de David DP1 (redondeo al centavo por línea). Decisión de David (2026-10-05, DEC-CAP-62): el % de urgencia, hasta 2 decimales.

##### R-248 · Tope de cantidad por línea, fijado por el laboratorio

El laboratorio puede fijar en su configuración un tope para la cantidad que se teclea en una línea (ámbito
`captura.cantidades`). Una cantidad mayor que el tope se rechaza con un mensaje claro: «La cantidad máxima es {tope}.»
(V-353). La pantalla y el servidor aplican el mismo tope; nunca se recorta ni se corrige en silencio. Sin tope
configurado, solo se valida el formato del proyecto (R-222). Una cantidad que sale del odontograma no se teclea (R-224).

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-97): «Un tope fijado por el laboratorio en su configuración, con un mensaje claro como «La cantidad máxima es 50».».
- **Modelo:** §5.12 (`captura.cantidades`).

##### R-223 · El mensaje depende de quién lo lee

Un mismo código puede llevar dos textos: uno para el laboratorio y otro para el portal. El del portal nunca
revela precios a quien no los ve, nombres de configuración, notas internas, otros clientes o dentistas, ni órdenes
fuera de su alcance.

- **Origen:** Decisión de David DP21 y DP26 (2026-10-04).

#### 6.12.2 Pantallas

##### R-224 · Lo deducido se muestra; no se teclea

Lo que el sistema deduce se muestra junto a su origen y no se escribe a mano: arcada, extensión y piezas del
removible; cantidades por gancho o por pieza; papel inicial de cada diente en un puente; orden de boca del puente;
propuesta de fecha compromiso con su concepto más lento; recargo calculado. Quien captura cambia la entrada (dientes,
ganchos, «diseño bilateral», papel, fecha con motivo), nunca el resultado.

- **Origen:** Decisión de David C5 y C10.1 B («el papel inicial sale del estado… Se puede cambiar.

##### R-225 · «Cancelar» y «Volver» nunca envían; salir con cambios avisa

«Cancelar» y «Volver» son navegación: no envían ni guardan. Enter en un campo no envía la orden. Salir con cambios sin
enviar pregunta antes y ofrece guardar un borrador. Cada envío es un solo botón con el nombre de su acción, los de R-160 y la
edición: «Guardar borrador», «Publicar presupuesto», «Registrar orden», «Registrar y aceptar», «Enviar pedido»,
«Convertir en pedido», «Aceptar orden», «Aceptar y pasar a producción», «Devolver para corrección» y «Guardar cambios».


##### R-226 · El cierre del envío dice qué se creó

Después de guardar, la pantalla muestra el folio (de la orden, el pedido o el presupuesto), sus trabajos,
los avisos vigentes y, si algún archivo no se subió, cuál. Nunca dice «éxito» si falta algo. Un pedido del portal
confirma que quedó «esperando la aceptación del laboratorio».


##### R-227 · Ayuda desde el inicio, atada al código y del mismo origen que las reglas

Cada pantalla de captura tiene acceso a su ayuda y al asistente desde el inicio. Cada pantalla, campo, mensaje de error y
estado de la captura tiene un identificador estable que la ayuda puede citar, y los mensajes dicen el campo y el límite.
La ayuda y el índice del asistente salen de la misma versión que el código y del mismo catálogo que los mensajes de §8: la
compilación y las pruebas fallan si falta una guía referida, si un tipo de trabajo habilitado no tiene guía o si la ayuda
nombra un estado, una regla, un orden, un permiso o un límite distinto del que aplica el servidor. Los archivos de ayuda
se escriben al terminar el proyecto; los puntos de ayuda existen desde el principio.

- **Origen:** Decisión de David DP17 (2026-10-04: ayuda y asistente desde el inicio; sus archivos y su índice se crean al terminar el proyecto) y DP25 (límites con mensaje claro).

##### R-228 · El asistente no muestra lo que el usuario no puede ver

El asistente responde solo con la ayuda publicada de la misma versión que el código (R-227). No lee datos de órdenes, de
pacientes ni precios: así no muestra nada que el usuario no pueda ver, tampoco a quien sí ve esos datos en su pantalla.
El servicio que lo responde se elige cuando se escriban los archivos de ayuda, al terminar el proyecto (DP17); hasta
entonces no usa un servicio externo de pago.

- **Origen:** Decisión de David (2026-10-05, DEC-CAP-46: solo la ayuda publicada de la misma versión, sin datos de órdenes, pacientes ni precios; el servicio se elige al escribir los archivos de ayuda). Decisión de David DP17 (2026-10-04: ayuda y asistente desde el inicio), C18 y DP21.

## 7. Cálculo del importe por tipo, con ejemplos

Esta sección da las fórmulas del modelo de precio (R-90) por tipo de trabajo, con ejemplos de Vértice, y el resultado
de las reglas sobre los 70 casos. Los precios de Vértice son inventados; toda configuración de Vértice que aparece aquí es
«(ejemplo)». En el texto los importes se escriben como (1,170; 4,798.80); en la API viajan como texto
(`"1170.00"`).

**El modelo.** Cada orden tiene uno o más trabajos (fija, implantes, removible, guardas, ortodoncia, servicios). Cada
trabajo tiene líneas de precio. Una línea es un concepto del catálogo por una cantidad en su unidad de cobro, a un precio
unitario con origen visible. La línea admite descuento y ajuste con motivo. En cada trabajo se aplica después el
descuento del dentista, si el laboratorio lo activa, y al final el recargo de urgencia. El total de la orden es la suma de
sus trabajos. El servidor calcula todo, en PostgreSQL, y la orden congela cada línea al pasar a producción.

**Orden de cálculo:**

| Paso | Qué se hace | Regla |
|---|---|---|
| 1 | Se arman las líneas desde la captura clínica: concepto, unidad, cantidad y dientes. | R-45 y R-91 a R-94 |
| 2 | Cada línea busca su precio: especial del cliente → lista (C1, David 2026-11-09: sin segmento). | R-95, R-98 y R-99 |
| 3 | Sin precio: la línea queda «sin precio» y la orden «sin cotizar». Nunca $0. | R-102 y R-103 |
| 4 | Importe de la línea = precio × cantidad. | R-91 |
| 5 | Trato de repetición, descuento y ajuste de la línea. El % del descuento se calcula sobre el importe menos el trato de repetición. Si el neto quedaría por debajo de 0, el comando se rechaza (R-105); nunca se recorta. | R-104 a R-106 y R-203 |
| 6 | Subtotal del trabajo = suma de netos. | §7.0 |
| 7 | Descuento del dentista sobre el subtotal, solo si el laboratorio lo activa. | R-107 |
| 8 | Recargo de urgencia = % del trabajo × (subtotal − descuento del dentista). Ninguna línea queda fuera: es el importe ya calculado completo del trabajo; se suma al final, como renglón propio (DEC-CAP-50). | R-108, R-109 y R-130 |
| 9 | Total del trabajo = base + recargo; total de la orden = suma de trabajos, sin otro redondeo. | R-110 |

Los ejemplos con número de caso salen de `2_casos.json` y cuadran con su `esperado`; los marcados «ilustrativo» usan
precios del catálogo de Vértice sin caso que los traiga.

### 7.0 Cálculo de una orden

```text
Línea ℓ        precio(ℓ)   = especial ▸ lista                                                  (R-99; C1)
               importe(ℓ)  = precio(ℓ) × cantidad(ℓ)                                            (R-91 y R-92)
               restante(ℓ) = importe(ℓ) − trato de repetición                                    (R-203)
               neto(ℓ)     = restante(ℓ) − descuento(ℓ) ± ajuste(ℓ)                              (R-104 a R-106)
                             descuento en % = % × restante(ℓ); si neto(ℓ) < 0, se rechaza; nunca se recorta
Trabajo t      subtotal(t) = Σ neto(ℓ)
               dd(t)       = %dentista × subtotal(t), si el laboratorio lo activa                 (R-107)
                             (sin las líneas de precio especial, si así lo configura el laboratorio)
               base(t)     = subtotal(t) − dd(t)
               recargo(t)  = %urgencia(t) × base(t), si t es urgente                              (R-108 y R-130)
               total(t)    = base(t) + recargo(t)
Orden          total       = Σ total(t)          sin otro redondeo                               (R-110)
```

Cada importe que sale de un % se calcula en positivo, se redondea al centavo, mitad hacia arriba, cuando se calcula
(DP1), y después se resta o se suma. Así −2.175 nunca es ambiguo: el monto es 2.18 y se resta (R-110).

**Ejemplo (CASO-007, fija urgente):** Provisional PMMA fresado (incluye material), por pieza, 2 × 450 = 900 (dientes 37
y 45; material de provisional «incluido»). Subtotal 900. Sin descuento del dentista. Urgencia 30 % sobre 900 = 270.
Total 1,170.

**Ejemplo de David (DEC-CAP-50):** un trabajo urgente cuyo importe ya calculado es 1,500 (con su precio de lista o
especial y sus descuentos ya aplicados), con 20 %: se agregan 300 y el total es 1,800 (sonda S-42).

### 7.1 Fija

```text
Por cada línea de unidad (concepto sobre uno o más dientes):
   importe = precio(concepto) × piezas  +  precio(material) × piezas   (el material solo si el concepto lo pide)
```

- Un diente ausente es un estado: no cobra (R-94).
- Definitiva y provisional en el mismo diente: dos trabajos, cada uno con su línea de trabajo y su material (R-29, R-45,
  C8). Avanzan aparte y cada uno lleva su urgencia y su fecha (DP14).

| Caso | Líneas | Total |
|---|---|---|
| CASO-043 | Corona × 5 (13–17) × 400 = 2,000; Zirconia monolítica × 5 × 900 = 4,500 | 6,500 |
| CASO-010 | Corona × 2 (13, 16) × 400 = 800; Metal-porcelana × 2 × 700 = 1,400; 14 y 15 ausentes, sin cobro | 2,200 |
| CASO-029 | Trabajo fija definitiva: corona × 6 × 400 = 2,400; Zirconia monolítica × 6 × 900 = 5,400 → 7,800. Trabajo fija provisional: Provisional PMMA fresado × 6 × 450 = 2,700 (material incluido) | 10,500 |
| CASO-054 (Convenio) | Corona × 1 × 360 (segmento); Zirconia monolítica × 1 × 810 (segmento) | 1,170 (**Retirado (C1, David 2026-11-09):** sin segmento, el caso se cotiza a lista: 400 + 900 = 1,300) |

### 7.2 Puentes

```text
Por cada puente (una línea de trabajo con sus dientes en orden de boca; en el desglose, una línea de precio de unidades
y una línea de precio de material):
   por unidad:  importe = unidades × precio(unidad de puente)  +  unidades × precio(material)
   por papel:   importe = pilares × precio(pilar) + pónticos × precio(póntico)  +  unidades × precio(material)
```

- El laboratorio elige «por unidad» o «por papel» al crear el concepto, sin valor por defecto. Si cobra por papel, cada
  papel necesita su precio (DP24).
- Material obligatorio, salvo que el concepto lo declare incluido (R-45).
- Validaciones que tocan el cobro (DP24): menos de 2 dientes, ningún pilar o dientes de dos arcadas **bloquean**; dientes
  no seguidos, póntico en extremo o ningún póntico **avisan**. Un diente no puede estar a la vez en un puente y como unidad
  suelta (anti doble cobro).

| Caso | Líneas | Total |
|---|---|---|
| CASO-042 | Puente 47-46-45, por unidad, 3 × 450 = 1,350; Zirconia monolítica × 3 × 900 = 2,700 | 4,050 |
| CASO-008 (Convenio) | Puente 48-47-46, 3 × 410 = 1,230; Zirconia monolítica × 3 × 810 = 2,430 (47 ausente: póntico) | 3,660 |
| CASO-021 | Puente 42-41-31-32, 4 × 450 = 1,800; Zirconia × 4 × 900 = 3,600 − 16.7 % (601.20) = 2,998.80. El descuento apunta a la línea de precio (puente, material, único), no a la línea de trabajo (R-104) | 4,798.80 |
| Por papel (ilustrativo, sonda S-39) | CASO-008 a precio de lista con pilar 450 y póntico 400 (ejemplo): 46 y 48 pilares 2 × 450 = 900; 47 póntico 1 × 400 = 400; Zirconia × 3 × 900 = 2,700. Sin precio de póntico: «sin cotizar» (S-40, V-092) | 4,000 |

### 7.3 Provisionales y pilares

```text
Provisional o pilar (incluye material):   importe = piezas × precio(concepto)
Puente provisional, forma (a):            importe = unidades × precio(puente provisional, incluye material)
Puente provisional, forma (b):            importe = unidades × precio(unidad de puente) + unidades × precio(material)
```

- DP4 admite las dos formas. En la forma (b) el material es un concepto con precio propio: no existe un material
  ficticio en $0 para decir «todo incluido» (R-45, R-90). Si el precio ya incluye el material, es la forma (a).

| Caso | Líneas | Total |
|---|---|---|
| CASO-007 | Provisional PMMA fresado × 2 × 450 = 900; urgencia 30 % = 270 | 1,170 |
| CASO-026 | Provisional PMMA multicapa × 8 × 550 | 4,400 |
| CASO-003 (forma a) | Puente provisional (incluye material) «(ejemplo)», 15-14-13-12-11-21-22-23, 8 × 450 = 3,600 | 3,600 |
| CASO-028 (forma a) | Puente provisional (incluye material) «(ejemplo)», 9 unidades × 450 = 4,050 | 4,050 |
| Forma (b) | Fórmula sin ejemplo: Vértice no tiene un material de provisional con precio | — |

En Vértice esos dos casos se capturaron con el puente genérico y «Material de provisional (incluido)» en $0. La
configuración de ejemplo da de alta «Puente provisional (incluye material)» a 450 por unidad «(ejemplo)», y el renglón de
material de provisional de esos dos casos deja de existir (§7.10, «Diferencias y su motivo»).

### 7.4 Implantes

```text
Corona sobre implante:     importe = piezas × precio(corona sobre implante) + piezas × precio(material)
Pilar personalizado:       importe = piezas × precio(pilar)                (incluye material; papel «anclaje o componente»)
Puente sobre implantes:    igual que 7.2 (implantes como pilares, huecos como pónticos)
Prótesis híbrida:          importe = arcadas × precio(prótesis híbrida, por arcada)
```

- Sistema y conexión del implante no cambian el precio. Cada concepto decide si son obligatorios para aceptar (DP24).
- Implantes es un tipo de trabajo propio (DP29). Una orden con un implante y un diente natural tiene dos trabajos.
- El material de una corona sobre implante es un concepto de clase `material` **del tipo Implantes** (C9, §5.7). En la
  configuración de ejemplo, Vértice da de alta en Implantes la zirconia y los demás materiales que usa sobre implante,
  con el mismo precio de lista. La calculadora de verificación todavía cobra la zirconia de fija dentro del trabajo de
  Implantes; el importe es el mismo, pero eso no prueba C9. David aprobó rehacerla con los materiales dados de alta en
  Implantes (2026-10-05, DEC-CAP-109).

| Caso | Líneas | Total |
|---|---|---|
| CASO-017 | Corona sobre implante atornillada × 3 × 1,200 = 3,600; Zirconia monolítica × 3 × 900 = 2,700 | 6,300 |
| CASO-057 | Trabajo implantes: 1,200 + 900 = 2,100. Trabajo fija: corona 400 + disilicato 1,300 = 1,700 | 3,800 |
| Ilustrativo | Pilar personalizado × 2 × 1,100 = 2,200; prótesis híbrida PMMA × 1 arcada × 19,500 | — |

### 7.5 Removible con la tabla

```text
Por cada prótesis (una por arcada):
   celda       = tabla(tipo, variante)[extensión deducida][rango de piezas deducido]      (C5, DP23)
   base        = precio(celda)                si la celda cobra «por prótesis»
               = precio(celda) × piezas       si la celda cobra «por pieza»
   + piezas por encima de las incluidas × precio(concepto «pieza adicional» del mismo tipo)   (decisión 11 de cierre, David 2026-10-21)
   + ganchos no incluidos × precio(gancho)
   + dientes de alta estética × precio(diente)       (parcial: por pieza deducida)
   + extras por prótesis o por cantidad (malla, rebase, reparaciones…)
Total y sobredentadura:  base = precio(variante), por arcada, sin tamaño; sus dientes nunca se cobran por diente marcado
   + cambio de dientes (alta estética) como extra «por prótesis» o «por cantidad» capturada, según lo declare el concepto (R-74)
«Ambas» = dos prótesis, dos trabajos (uno por arcada), cada uno con sus datos y sus extras.
```

- La deducción (arcada por primer dígito FDI; extensión bilateral si hay dientes o ganchos en los dos lados o si se marca
  «diseño bilateral»; piezas = dientes a reponer de esa arcada) es R-73. Aquí solo importa que decide la celda y,
  con ella, el precio. El sistema avisa y no impone.
- Celda inexistente o inactiva: modal de DP9; la prótesis queda sin precio y la orden no se acepta (R-102).

**Tabla de Vértice cargada en la estructura de DP23 (ejemplo).** Todas las celdas activas cobran «por prótesis» e
incluyen todas las piezas de su rango. U = unilateral; B = bilateral.

| Tipo · variante | Tamaño | Celdas activas y precio | Celdas inactivas | Incluye | Se cobra aparte |
|---|---|---|---|---|---|
| Parcial acrílica · termocurable | cortes en 3 y 7; separa extensión | U 1–3: 1,500 · B 1–3: 1,900 · B 4–7: 2,300 · B 8+: 2,700 | U 4–7 · U 8+ | dientes de stock; ganchos forjados | gancho colado adicional 300 y gancho estético 400, por gancho; dientes de alta estética 120, por pieza |
| Esquelético · Cr-Co | cortes en 3 y 7; separa extensión | U 1–3: 2,600 · B 1–3: 3,300 · B 4–7: 3,800 · B 8+: 4,300 | U 4–7 · U 8+ | conector, retenedores y apoyos; dientes de stock | gancho estético; dientes de alta estética |
| Esquelético · PEEK | sin cortes; separa extensión | B: 7,200 | U | igual que Cr-Co | igual que Cr-Co |
| Flexible · sin metal | cortes en 3 y 7; separa extensión | U 1–3: 1,700 · B 1–3: 2,300 · B 4–7: 2,900 · B 8+: 3,400 | U 4–7 · U 8+ | dientes de stock | dientes de alta estética |
| Flexible · con estructura Cr-Co | corte en 3; separa extensión | B 1–3: 3,900 · B 4+: 4,600 | U 1–3 · U 4+ | estructura y retenedores | dientes de alta estética |
| Provisional · autocurable | corte en 3; sin extensión | 1–3: 900 · 4+: 1,300 | — | ganchos forjados; dientes de stock | gancho adicional |
| Total | sin tamaño (por arcada) | termocurable 2,600 · alto impacto 3,200 · flexible 3,400 · inmediata 1,800 | — | dientes de stock | — |
| Sobredentadura · con sistema de retención | sin tamaño (por arcada) | 6,500 | — | base | aditamentos, por unidad |

Reparaciones del removible, por cantidad: rebase 800 (por arcada), cambio de base 1,300, compostura 450, agregar diente
400, agregar gancho 350, soldadura 650, pegar diente 300, malla 600, placa base con rodillos 300.

| Caso | Deducción | Celda y líneas | Total |
|---|---|---|---|
| CASO-019 | superior · unilateral · 2 piezas | Parcial acrílica U 1–3 = 1,500; dientes de stock incluidos | 1,500 |
| CASO-022 | inferior · bilateral · 5 piezas | Parcial acrílica B 4–7 = 2,300 − 390 = 1,910 | 1,910 |
| CASO-025 | superior · 12 piezas · gancho en 26 | Provisional 4+ = 1,300; gancho forjado incluido; no se sugiere total | 1,300 |
| CASO-050 | inferior · bilateral · 4 piezas | Esquelético Cr-Co B 4–7 = 3,800; barra lingual incluida | 3,800 |
| CASO-012 | superior · bilateral · 2 piezas | Flexible con estructura B hasta 3 = 3,900 | 3,900 |
| CASO-006 (Convenio) | total superior | Total termocurable 2,600 → 2,340 (segmento) | 2,340 (**Retirado (C1, David 2026-11-09):** el segmento ya no rebaja; el total es el de lista, 2,600) |
| CASO-063 | total superior y total inferior | Dos trabajos: total superior 2,600 + placa base con rodillos 300 (extra por prótesis); total inferior 2,600 + placa base con rodillos 300 | 5,800 |
| CASO-019 con «diseño bilateral» (sonda S-15) | superior · bilateral por diseño · 2 piezas | Parcial acrílica B hasta 3 = 1,900 | 1,900 |

### 7.6 Guardas

```text
Por cada guarda (un trabajo por arcada, con su línea principal):   importe = cantidad de aparatos × precio(concepto)
Concepto de doble arcada:          un trabajo con arcada «ambas» y su propio precio
Extras:                            por su unidad (por aparato, por arcada, por pieza, por cantidad)
```

- «Ambas» ya no aplica a guardas, retiradas (PRO-33); hoy vive en Barras (R-81).
- La arcada **debe** ser una que el concepto admite; si no, se bloquea.

| Caso | Líneas | Total |
|---|---|---|
| CASO-046 | Férula de descarga fresada en PMMA · superior × 1 × 1,800 | 1,800 |
| CASO-020 (Convenio) | Guarda tipo Michigan · superior × 1 × 1,170 (segmento: 1,300 − 10 %) | 1,170 (**Retirado (C1, David 2026-11-09):** sin segmento se cobra la lista, 1,300) |
| CASO-046 en «ambas» (sonda S-18) | dos guardas (dos trabajos): superior 1,800 + inferior 1,800 | 3,600 |

### 7.7 Ortodoncia

```text
importe = Σ aparatos × precio(aparato)
```

| Caso | Líneas | Total |
|---|---|---|
| CASO-048 | Placa Hawley con tornillo × 1 × 900 | 900 |
| CASO-064 | Bimler × 1 × 1,800 | 1,800 |
| CASO-069 | Hyrax con 2 bandas × 1 × 1,400 − 800 | 600 |

### 7.8 Servicios

```text
importe = Σ cantidad × precio(servicio)
   por arcada: cantidad = arcadas elegidas · por pieza: dientes marcados · por cantidad: lo capturado
```

- Servicios digitales (escaneo, diseño, modelo impreso, guía quirúrgica) y servicios sobre un trabajo existente
  (reparación, rebase, ajuste de una guarda) van en el apartado de Servicios (DP29), sin diente obligatorio.
- **Retirado (C1, David 2026-11-09):** el segmento (alcance y excepciones) ya no existe; el servicio se cobra a precio de
  lista o con la lista propia del cliente. Antes: la rebaja de Convenio a la reparación de aparato (400 → 360) era una
  excepción del segmento (R-97), retirada por C1 (David 2026-11-09).

| Caso | Líneas | Total |
|---|---|---|
| CASO-024 | Guía quirúrgica impresa (1 a 2 implantes) × 1 × 1,900; urgencia 30 % = 570 | 2,470 |
| CASO-033 (Convenio, fuera de alcance) | Modelo impreso 3D (por arcada) × 1 × 350 − 250 | 100 |
| CASO-015 | Trabajo fija: corona × 2 × 400 + zirconia × 2 × 900 = 2,600. Trabajo servicios: modelo de yeso × 1 × 100 | 2,700 |

### 7.9 Orden con varios trabajos y caso agrupado

- Total de la orden = suma de sus trabajos. Cada trabajo lleva su urgencia (DP14).
- Agrupador de órdenes del mismo paciente: muestra la suma de sus órdenes, solo a quien ve importes. Es un dato derivado:
  no se guarda ni se cobra aparte.
- **Ejemplo:** GRUPO-1. CASO-049 (fija, 1,100) y CASO-050 (removible, 3,800): 4,900, sea una orden con dos trabajos o dos
  órdenes agrupadas.
- **Ejemplo (sonda S-27):** CASO-057 con 30 % solo en el trabajo de implantes: implantes 2,100 + 630 = 2,730; fija 1,700;
  total 4,430.

---

### 7.10 Verificación con los 70 casos

**Qué se corrió.** , calculadora de **verificación** (no es código
del sistema). Parte de `casos/calc-leeme.mjs`: centavos enteros, sin flotantes. Aplica las reglas de precio de esta SPEC a los
70 casos de `2_casos.json` y compara con `esperado`. Resultados completos en
.

```text
node production-board-v2/tests/oraculo/calc-spec.mjs
```

**Configuración de Vértice que usa (ejemplo).** Unidad de cobro deducida del catálogo y del LEEME; provisionales, pilares
y encerado incluyen su material; el encerado declara `restoration_kind` = `no_aplica`, porque no fabrica la pieza del
diente, y no cuenta para el anti doble cobro (R-46); segmentos como regla (R-96, retirada por C1, David 2026-11-09) en lugar de sus listas explícitas, con el
alcance escrito en las clases de la SPEC y los materiales de fija dados de alta también en Implantes (R-96, §7.4);
Convenio con 3 excepciones: las dos híbridas a precio de lista y la reparación de aparato a 360 (R-97); tabla del
removible de §7.5; las 8 guardas admiten las dos arcadas (Vértice no lo declara); descuento del dentista desactivado (los
32 dentistas tienen 0 %); servicios digitales y servicios sobre un trabajo existente (la reparación de guarda y la de
aparato, por cantidad; R-88) en el trabajo de Servicios, e implantes como tipo propio (DP29).

**Resultado**

| Comparación | Resultado |
|---|---|
| Subtotal | 70/70 |
| Recargo de urgencia | 70/70 |
| Total | **70/70** |
| Suma por concepto del desglose (cantidad, importe y neto) | 70/70 |
| Saldo | 69/70 (CASO-037, intencional) |
| Segmento como regla contra la lista explícita (**retirada por C1, David 2026-11-09:** una sola lista; la fila queda como antecedente) | Con las categorías de Vértice: Convenio 93/93 y Maquila 26/26, cero excepciones. Con las clases de la SPEC (R-96), corrido en la calculadora v2 (2026-10-05, DEC-CAP-109): Convenio 93/93 con 3 excepciones (las dos híbridas a precio de lista y la reparación de aparato a 360, de Servicios) y Maquila 26/26 con 2 (las híbridas) |
| Bloqueos en los 70 casos | 0 |
| Sondas | 44/44 corridas en la calculadora v2 (2026-10-05, DEC-CAP-109) |
| Comprobaciones K-01 a K-10 de la calculadora (no son sondas de esta tabla) | 10/10; K-10: un encerado (`restoration_kind` = `no_aplica`) y una corona en el mismo diente no se bloquean (R-46) |

**Diferencias y su motivo**

- **De dinero:** ninguna en subtotal, recargo ni total.
- **De saldo:** CASO-037 está cancelada. Con DP7 no tiene
  importe ni saldo para finanzas; su cotización de 1,300 queda en la historia (R-194).
- **De forma (mismo dinero):**
  - 18 casos (20 renglones) traen renglones de $0 que la SPEC muestra «incluido», sin importe (R-93): material de provisional
    (CASO-002, 007, 023, 026), cera de diagnóstico (027, 034, 061, 065), dientes de stock (006, 012, 019, 022,
    025, 038, 045, 050, 056, 063), gancho forjado (025) y barra lingual (050). En una total (CASO-006, 056 y 063) los
    dientes de stock se muestran «incluido en la prótesis», sin cantidad, porque la total no lleva dientes (R-65, R-74).
  - CASO-003 y CASO-028: el renglón «Material de provisional (incluido)» deja de existir. Son puentes provisionales de la
    forma (a) de DP4, con el concepto «Puente provisional (incluye material)» a 450 por unidad «(ejemplo)» (§7.3). La
    calculadora v2 los arma en la forma (a) (2026-10-05, DEC-CAP-109); el importe es el mismo.
  - CASO-063: «ambas» son dos prótesis, dos trabajos de removible de 2,600, cada uno con su placa base con rodillos
    (300, extra por prótesis), en lugar de un renglón × 2 (DP23 R11, R-71).
  - 9 órdenes quedan con más de un trabajo: CASO-015, 023, 027, 034 y 036 (fija + servicios), CASO-040 (removible +
    servicios) y CASO-057 (implantes + fija), por DP29; CASO-029 (fija definitiva 7,800 + fija provisional 2,700), por
    C8 y R-29; y CASO-063 (dos prótesis), por R-71.
  - **Verificación con un trabajo por UP:** desde el 2026-10-05, `calc-spec.mjs` (v2, DEC-CAP-109) arma un trabajo
    por UP como pide R-29: 79 trabajos en los 70 casos. El total no cambia y la sonda S-38 ya corre. La versión
    anterior, que armaba un trabajo por tipo, queda como antecedente (`calc-spec-v1.mjs`).
  - Los puentes guardan sus dientes en orden de boca y su material en la línea del puente (R-45, DP24).
- **Avisos que salen en los casos (no cambian el dinero):** puente sin póntico en CASO-003, 041, 042 y 066 («¿coronas
  ferulizadas?»); póntico en extremo en CASO-018 y 021. Coinciden con la investigación de DP24.
- **Datos que la SPEC pide y los casos no traen:** el motivo de los 4 descuentos por línea (CASO-021, 022, 033 y 069), las
  arcadas que admite cada guarda, la arcada de los servicios que se cobran por arcada (el modelo de yeso de CASO-015 y
  CASO-023, el modelo impreso de CASO-033 y el mock-up o guía de silicón de CASO-034; R-88 y R-92 exigen elegirla) y el
  estado Implante de los dientes de las coronas sobre implante de CASO-017 (41, 46 y 47) y CASO-057 (15): sin ese
  estado, V-146 las bloquearía. La calculadora marca los motivos, las arcadas de las guardas y las de los cuatro
  servicios como datos faltantes, sin suponer ninguna, y toma el estado Implante del concepto, anotado (2026-10-05,
  DEC-CAP-109).

**Sondas: lo que los 70 casos no cubren** (semilla de pruebas de aceptación; precios de Vértice; motivos de repetición y
precios especiales de ejemplo)

| Sonda | Reglas | Qué prueba | Resultado | ¿Pasa? |
|---|---|---|---|---|
| S-01 | R-102 · C2 | Concepto sin precio: la orden queda «sin cotizar» y no se acepta; nunca suma $0 (CASO-004 sin precio de metal-porcelana) | sin cotizar · `PRECIOS_PENDIENTES` | sí |
| S-02 | R-103 · C2 | Precio 0 sin declarar «sin cargo» cuenta como sin precio | sin cotizar · `PRECIOS_PENDIENTES` | sí |
| S-03 | R-103 · C2 | «Sin cargo» declarado se ve y suma 0 a propósito (corona 400 + metal-porcelana sin cargo) | 400 | sí |
| S-04 | R-94 · DP24 | Diente ausente con corona (variante de CASO-010) | bloquea `ESTADO_IMPOSIBLE` | sí |
| S-05 | R-130 · C11 | CASO-007 urgente sin % | sin cotizar · `URGENCIA_SIN_PORCENTAJE` | sí |
| S-06 | R-107 y R-108 · DP2, DP3 | CASO-007 con 10 % del dentista: 900 − 90 = 810; 30 % = 243 | 1,053 | sí |
| S-07 | R-108 · DP2 · C3 | CASO-007 de un dentista de Convenio: 2 × 410 = 820; 30 % = 246 | 1,066 | sí |
| S-08 | R-108 · DP2 | CASO-007 con 10 % de descuento en la línea: 810; 30 % = 243 | 1,053 | sí |
| S-09 | R-105 · DP6 | CASO-069 con descuento de 1,500 sobre 1,400 | bloquea `DESCUENTO_EXCEDE_LINEA` | sí |
| S-10 | R-110 · DP1 | 55 × 7.3 % = 4.015 → 4.02; 4.35 × 50 % = 2.175 → 2.18 | 4.02 · neto 50.98 · 2.18 | sí |
| S-11 | R-98 y R-99 · C3 | CASO-008 (Convenio) con zirconia especial 850: 3 × 850 (especial) + 3 × 410 (segmento) | 3,780 (**Retirado en su parte de segmento (C1, David 2026-11-09):** el puente ya no cotiza 410 sino 450 de lista; el precio especial sigue ganando) | sí |
| S-12 | R-97 · C3 | CASO-054 con excepción de corona en 350: 350 + 810 | 1,160 | sí |
| S-13 | R-101 · | CASO-054 con Convenio inactivo: 400 + 900 | 1,300 | sí |
| S-14 | §7.5 · C5 | CASO-019 capturado como en el original («bilateral hasta 3»): avisa y cotiza la celda deducida | 1,500 y aviso | sí |
| S-15 | §7.5 · C5, DP23 | CASO-019 con «diseño bilateral» | 1,900 | sí |
| S-16 | §7.5 · DP9 | Parcial acrílica unilateral de 4 piezas (14 a 17): celda inactiva | sin cotizar · `PRECIOS_PENDIENTES` | sí |
| S-17 | §7.5 · C5 | CASO-025 como en el original («total mandibular» con 11 a 25 y gancho en 26) | avisa arcada y ganchos | sí |
| S-18 | §7.6 · DP12 | CASO-046 en «ambas»: dos guardas (dos trabajos), sin multiplicador | 3,600 en 2 trabajos | sí |
| S-19 | §7.6 · DP12 | Férula configurada solo superior, pedida inferior | bloquea `ARCADA_NO_ADMITIDA` | sí |
| S-20 | R-203 · C19, DP13 | Repetición de CASO-004 con motivo «sin cargo» (ejemplo) | 0 explicado por línea | sí |
| S-21 | R-203 · C19, DP13 | Repetición con «cobro completo» y con «descuento 50 %» (ejemplos) | 1,100 y 550 | sí |
| S-22 | R-111 y R-203 | Repetición sin catálogo de motivos | bloquea `CONFIGURACION_PENDIENTE` | sí |
| S-23 | R-194 · DP7 | CASO-037 cancelada | historia 1,300 · sin importe ni saldo | sí |
| S-24 | R-94 · DP27 | Una prueba con precio en el catálogo | rechazada `PRUEBA_CON_PRECIO` | sí |
| S-25 | R-94 · C4 | CASO-001 con los 11 elementos enviados de la lista | 1,550 | sí |
| S-26 | R-91 · C9 | Guía quirúrgica pedida en ortodoncia | bloquea `CONCEPTO_INEXISTENTE` | sí |
| S-27 | R-130 · DP14 | CASO-057 con 30 % solo en el trabajo de implantes: 2,100 + 630 | 4,430 | sí |
| S-28 | R-115 · DP22, DEC-CAP-36 | CASO-004 cotizado en 1,100; la corona sube a 450: el laboratorio edita antes de producción, ve la cotización inicial junto a la nueva y guarda con el precio vigente y motivo | inicial 1,100 · nueva 1,150 | sí |
| S-29 | R-59 · C2 | Metal-porcelana desactivado: al recotizar conserva su precio; en una captura nueva se bloquea | 1,100 · `CONCEPTO_DESACTIVADO` | sí |
| S-30 | R-117 · DP22, DEC-CAP-36 | Recotizar una orden en producción (CASO-004); CASO-057 (implantes y fija, los dos en producción desde el mismo paso; el escenario «un trabajo que aún no entra» se retiró por CAP-03) | bloquea `PRECIO_CONGELADO` en los dos | sí |
| S-31 | R-111 | Sin la política del descuento del dentista | bloquea `CONFIGURACION_PENDIENTE` | sí |
| S-32 | R-107 · DP3 | S-11 + 10 % del dentista: si no aplica sobre el especial, base 1,230 (−123); si aplica, base 3,780 (−378) | 3,657 y 3,402 | sí |
| S-33 | §7.5 · | CASO-063 sin base inferior | bloquea `FALTA_BASE` | sí |
| S-34 | §7.2 · DP24 | CASO-042 con los tres dientes ausentes | bloquea `PUENTE_SIN_PILAR` | sí |
| S-35 | §7.5 · DP11, DP23 | Posiciones 1 a 7 de ambos lados y gancho en el 18: no sugiere «total»; parcial acrílica B 8+ | 2,700, sin sugerir total | sí |
| S-36 | R-92 · C17 | Aparato con cantidad 0 | bloquea `CANTIDAD_INVALIDA` | sí |
| S-37 | R-106 · | CASO-048 + ajuste de 150 con motivo (ejemplo); sin motivo | 1,050 · `MOTIVO_REQUERIDO` | sí |
| S-38 | R-29 y R-130 · C8, DP14 | CASO-029 como dos trabajos, con 30 % de urgencia solo en la provisional: 2,700 × 30 % = 810 | 7,800 + 3,510 = 11,310 | sí |
| S-39 | R-100 y R-99 · DP24 | CASO-008 a precio de lista (sin el segmento Convenio, que C1 retiró), con el puente cobrado por papel: pilar 450 y póntico 400 (ejemplo); 46 y 48 pilares, 47 póntico: 2 × 450 + 1 × 400 + 3 × 900 de zirconia | 4,000 | sí |
| S-40 | R-100 y R-102 · C2, DP24 | S-39 sin precio de póntico | sin cotizar · `PRECIOS_PENDIENTES` (V-092) | sí |
| S-41 | R-104 y R-105 · DP6 | CASO-069 con su descuento de 800; el precio del Hyrax baja a 700 en el catálogo (ejemplo) y se recotiza | bloquea `DESCUENTO_EXCEDE_LINEA`; el descuento no se recorta | sí |
| S-42 | R-108 y R-109 · DP2, DEC-CAP-50 | Un trabajo urgente cuyo importe ya calculado es 1,500 (precio de lista o especial, descuentos y ajustes ya aplicados), con 20 % (ejemplo de David) | 1,500 + 300 = 1,800, con el renglón «Urgencia 20 % sobre $1,500.00 = $300.00» al final (R-109) | sí |
| S-43 | R-130 · DP1, DEC-CAP-62 | CASO-007 con 30.5 % y con 30.125 % | 900 × 30.5 % = 274.50 → 1,174.50; 30.125 se rechaza `FORMATO_INVALIDO`, sin recortar | sí |
| S-44 | R-235 · DP6, DEC-CAP-110 | CASO-069 con su descuento de 800; se cambia el aparato por otro de 700 (ejemplo) y se guarda | el descuento se quita con aviso (V-319); 700, sin bloqueo | sí |

Estas sondas cubren lo que pedía para la base del recargo (S-06, S-07, S-08) y reemplazan las pruebas negativas P1
a P10. Cambia el sentido de P4: un ausente con corona ya no «no se cobra», se **bloquea** (DP24).

---

Los códigos de la calculadora se leen con los de §8: `ESTADO_IMPOSIBLE` es 422 › `ESTADO_PAPEL_IMPOSIBLE` (V-104);
`DESCUENTO_EXCEDE_LINEA` es 422 › `DESCUENTO_MAYOR_QUE_LINEA` (V-083); `PRECIOS_PENDIENTES` y `URGENCIA_SIN_PORCENTAJE` son
subcódigos de 409 `ACEPTACION_INCOMPLETA` (V-252); el `CONCEPTO_INEXISTENTE` de S-26 es 422 › `CONCEPTO_DE_OTRO_TIPO`
(V-073), porque la guía quirúrgica existe en Servicios; `CONCEPTO_DESACTIVADO` es `CONCEPTO_INACTIVO` (V-075);
`FALTA_BASE` es 422 › `CAMPO_OBLIGATORIO` (V-151); y `PRUEBA_CON_PRECIO` no llega a ser un error de la orden: una prueba
no es concepto y su catálogo no tiene precio (R-94).

**Resultado de los 70 casos** (esperado de Vértice frente a la SPEC; importes en pesos de Vértice, inventados)

| Caso | Tipo en Vértice | Estado final | Trabajos en la SPEC | Subtotal | Recargo | Total esperado | Total SPEC | Saldo esperado | Saldo SPEC | Coincide |
|---|---|---|---|---|---|---|---|---|---|---|
| CASO-001 | fija | entregada | fija | 1,550.00 | 0.00 | 1,550.00 | 1,550.00 | 0.00 | 0.00 | sí |
| CASO-002 | fija | entregada | fija | 350.00 | 0.00 | 350.00 | 350.00 | 350.00 | 350.00 | sí |
| CASO-003 | fija | entregada | fija | 3,600.00 | 0.00 | 3,600.00 | 3,600.00 | 0.00 | 0.00 | sí |
| CASO-004 | fija | entregada | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 1,100.00 | 1,100.00 | sí |
| CASO-005 | fija | pendiente | fija | 1,700.00 | 0.00 | 1,700.00 | 1,700.00 | 1,700.00 | 1,700.00 | sí |
| CASO-006 | removible | entregada | removible | 2,340.00 | 0.00 | 2,340.00 | 2,340.00 | 0.00 | 0.00 | sí |
| CASO-007 | fija | en_proceso | fija | 900.00 | 270.00 | 1,170.00 | 1,170.00 | 1,170.00 | 1,170.00 | sí |
| CASO-008 | fija | entregada | fija | 3,660.00 | 0.00 | 3,660.00 | 3,660.00 | 0.00 | 0.00 | sí |
| CASO-009 | removible | en_proceso | removible | 3,200.00 | 0.00 | 3,200.00 | 3,200.00 | 0.00 | 0.00 | sí |
| CASO-010 | fija | entregada | fija | 2,200.00 | 0.00 | 2,200.00 | 2,200.00 | 0.00 | 0.00 | sí |
| CASO-011 | fija | en_proceso | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 0.00 | 0.00 | sí |
| CASO-012 | removible | entregada | removible | 3,900.00 | 0.00 | 3,900.00 | 3,900.00 | 3,900.00 | 3,900.00 | sí |
| CASO-013 | fija | en_proceso | fija | 1,700.00 | 0.00 | 1,700.00 | 1,700.00 | 1,700.00 | 1,700.00 | sí |
| CASO-014 | fija | en_proceso | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 1,100.00 | 1,100.00 | sí |
| CASO-015 | fija | entregada | fija + servicios | 2,700.00 | 0.00 | 2,700.00 | 2,700.00 | 0.00 | 0.00 | sí |
| CASO-016 | fija | entregada | fija | 1,650.00 | 0.00 | 1,650.00 | 1,650.00 | 0.00 | 0.00 | sí |
| CASO-017 | fija | entregada | implantes | 6,300.00 | 0.00 | 6,300.00 | 6,300.00 | 0.00 | 0.00 | sí |
| CASO-018 | fija | entregada | fija | 7,320.00 | 0.00 | 7,320.00 | 7,320.00 | 0.00 | 0.00 | sí |
| CASO-019 | removible | entregada | removible | 1,500.00 | 0.00 | 1,500.00 | 1,500.00 | 0.00 | 0.00 | sí |
| CASO-020 | oclusal | entregada | guardas | 1,170.00 | 0.00 | 1,170.00 | 1,170.00 | 0.00 | 0.00 | sí |
| CASO-021 | fija | entregada | fija | 4,798.80 | 0.00 | 4,798.80 | 4,798.80 | 0.00 | 0.00 | sí |
| CASO-022 | removible | entregada | removible | 1,910.00 | 0.00 | 1,910.00 | 1,910.00 | 0.00 | 0.00 | sí |
| CASO-023 | fija | pendiente | fija + servicios | 700.00 | 0.00 | 700.00 | 700.00 | 100.00 | 100.00 | sí |
| CASO-024 | fija | entregada | servicios | 1,900.00 | 570.00 | 2,470.00 | 2,470.00 | 0.00 | 0.00 | sí |
| CASO-025 | removible | pendiente | removible | 1,300.00 | 0.00 | 1,300.00 | 1,300.00 | 500.00 | 500.00 | sí |
| CASO-026 | fija | pendiente | fija | 4,400.00 | 0.00 | 4,400.00 | 4,400.00 | 0.00 | 0.00 | sí |
| CASO-027 | fija | entregada | fija + servicios | 4,650.00 | 0.00 | 4,650.00 | 4,650.00 | 4,650.00 | 4,650.00 | sí |
| CASO-028 | fija | entregada | fija | 4,050.00 | 0.00 | 4,050.00 | 4,050.00 | 0.00 | 0.00 | sí |
| CASO-029 | fija | en_proceso | fija definitiva + fija provisional | 10,500.00 | 0.00 | 10,500.00 | 10,500.00 | 8,650.00 | 8,650.00 | sí |
| CASO-030 | fija | entregada | fija | 1,300.00 | 0.00 | 1,300.00 | 1,300.00 | 0.00 | 0.00 | sí |
| CASO-031 | fija | entregada | fija | 550.00 | 0.00 | 550.00 | 550.00 | 0.00 | 0.00 | sí |
| CASO-032 | fija | entregada | fija | 1,300.00 | 0.00 | 1,300.00 | 1,300.00 | 0.00 | 0.00 | sí |
| CASO-033 | fija | entregada | servicios | 100.00 | 0.00 | 100.00 | 100.00 | 0.00 | 0.00 | sí |
| CASO-034 | fija | entregada | fija + servicios | 1,700.00 | 0.00 | 1,700.00 | 1,700.00 | 0.00 | 0.00 | sí |
| CASO-035 | fija | entregada | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 0.00 | 0.00 | sí |
| CASO-036 | fija | terminada | fija + servicios | 2,150.00 | 0.00 | 2,150.00 | 2,150.00 | 0.00 | 0.00 | sí |
| CASO-037 | fija | cancelada | fija | 1,300.00 | 0.00 | 1,300.00 | 1,300.00 | 1,300.00 | sin saldo (cancelada) | sí, salvo saldo |
| CASO-038 | removible | entregada | removible | 900.00 | 0.00 | 900.00 | 900.00 | 0.00 | 0.00 | sí |
| CASO-039 | fija | en_proceso | fija | 2,600.00 | 0.00 | 2,600.00 | 2,600.00 | 2,600.00 | 2,600.00 | sí |
| CASO-040 | removible | en_proceso | removible + servicios | 3,200.00 | 0.00 | 3,200.00 | 3,200.00 | 1,300.00 | 1,300.00 | sí |
| CASO-041 | fija | entregada | fija | 2,440.00 | 0.00 | 2,440.00 | 2,440.00 | 0.00 | 0.00 | sí |
| CASO-042 | fija | entregada | fija | 4,050.00 | 0.00 | 4,050.00 | 4,050.00 | 4,050.00 | 4,050.00 | sí |
| CASO-043 | fija | en_proceso | fija | 6,500.00 | 0.00 | 6,500.00 | 6,500.00 | 0.00 | 0.00 | sí |
| CASO-044 | fija | entregada | fija | 550.00 | 0.00 | 550.00 | 550.00 | 0.00 | 0.00 | sí |
| CASO-045 | removible | en_proceso | removible | 1,700.00 | 0.00 | 1,700.00 | 1,700.00 | 1,700.00 | 1,700.00 | sí |
| CASO-046 | oclusal | entregada | guardas | 1,800.00 | 0.00 | 1,800.00 | 1,800.00 | 0.00 | 0.00 | sí |
| CASO-047 | fija | en_revision | fija | 750.00 | 0.00 | 750.00 | 750.00 | 750.00 | 750.00 | sí |
| CASO-048 | ortodoncia | entregada | ortodoncia | 900.00 | 0.00 | 900.00 | 900.00 | 0.00 | 0.00 | sí |
| CASO-049 | fija | pendiente | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 0.00 | 0.00 | sí |
| CASO-050 | removible | pendiente | removible | 3,800.00 | 0.00 | 3,800.00 | 3,800.00 | 0.00 | 0.00 | sí |
| CASO-051 | fija | entregada | fija | 1,650.00 | 0.00 | 1,650.00 | 1,650.00 | 0.00 | 0.00 | sí |
| CASO-052 | fija | terminada | fija | 700.00 | 0.00 | 700.00 | 700.00 | 0.00 | 0.00 | sí |
| CASO-053 | fija | en_proceso | fija | 2,600.00 | 0.00 | 2,600.00 | 2,600.00 | 0.00 | 0.00 | sí |
| CASO-054 | fija | terminada | fija | 1,170.00 | 0.00 | 1,170.00 | 1,170.00 | 1,170.00 | 1,170.00 | sí |
| CASO-055 | removible | en_proceso | removible | 2,600.00 | 0.00 | 2,600.00 | 2,600.00 | 2,600.00 | 2,600.00 | sí |
| CASO-056 | removible | en_proceso | removible | 2,600.00 | 0.00 | 2,600.00 | 2,600.00 | 2,600.00 | 2,600.00 | sí |
| CASO-057 | fija | en_proceso | implantes + fija | 3,800.00 | 0.00 | 3,800.00 | 3,800.00 | 3,800.00 | 3,800.00 | sí |
| CASO-058 | fija | en_proceso | fija | 6,600.00 | 0.00 | 6,600.00 | 6,600.00 | 6,600.00 | 6,600.00 | sí |
| CASO-059 | ortodoncia | entregada | ortodoncia | 800.00 | 0.00 | 800.00 | 800.00 | 0.00 | 0.00 | sí |
| CASO-060 | fija | en_proceso | fija | 1,170.00 | 0.00 | 1,170.00 | 1,170.00 | 0.00 | 0.00 | sí |
| CASO-061 | fija | entregada | fija | 450.00 | 0.00 | 450.00 | 450.00 | 0.00 | 0.00 | sí |
| CASO-062 | fija | en_revision | fija | 1,300.00 | 0.00 | 1,300.00 | 1,300.00 | 1,050.00 | 1,050.00 | sí |
| CASO-063 | removible | en_revision | removible × 2 (superior e inferior) | 5,800.00 | 0.00 | 5,800.00 | 5,800.00 | 5,800.00 | 5,800.00 | sí |
| CASO-064 | ortodoncia | terminada | ortodoncia | 1,800.00 | 0.00 | 1,800.00 | 1,800.00 | 1,800.00 | 1,800.00 | sí |
| CASO-065 | fija | pendiente | fija | 1,120.00 | 0.00 | 1,120.00 | 1,120.00 | 1,120.00 | 1,120.00 | sí |
| CASO-066 | fija | terminada | fija | 5,400.00 | 0.00 | 5,400.00 | 5,400.00 | 0.00 | 0.00 | sí |
| CASO-067 | fija | en_revision | fija | 750.00 | 0.00 | 750.00 | 750.00 | 750.00 | 750.00 | sí |
| CASO-068 | fija | en_revision | fija | 1,100.00 | 0.00 | 1,100.00 | 1,100.00 | 1,100.00 | 1,100.00 | sí |
| CASO-069 | ortodoncia | pendiente | ortodoncia | 600.00 | 0.00 | 600.00 | 600.00 | 600.00 | 600.00 | sí |
| CASO-070 | fija | en_revision | fija | 1,170.00 | 0.00 | 1,170.00 | 1,170.00 | 1,170.00 | 1,170.00 | sí |

Cada diferencia es una corrección intencional:

- **CASO-037, saldo:** el esperado trae 1,300.00; la SPEC no le deja saldo. Motivo: «Cancelada: no cuenta para finanzas (DP7); el desglose queda en la historia» (R-194).
- **Forma, mismo dinero:** los renglones de $0 del esperado se muestran «incluido», sin importe (R-93); «ambas»
  son dos prótesis, dos trabajos, en CASO-063 (R-71); nueve órdenes quedan con más de un trabajo (DP29, C8 y R-71); los puentes guardan sus dientes
  en orden de boca y su material en la línea del puente (R-45 y R-67). El detalle está arriba, en «Diferencias y su
  motivo».

### 7.11 Comandos y lecturas que tocan el precio

| Comando o lectura | Quién | Qué hace | Rechazos (§8) |
|---|---|---|---|
| Vista previa de la cotización (lectura) | quien captura | Cotiza sin escribir; devuelve importes solo a quien puede verlos (R-20) y nunca al portal (R-22) | 409 `CONFIGURACION_PENDIENTE` |
| Guardar alta o edición del laboratorio; «Guardar cotización» | laboratorio con permiso de economía | Guarda una cotización nueva con el catálogo, los precios, los descuentos y el recargo vigentes, mostrando la cotización inicial junto a la nueva, línea por línea; motivo si cambia el total (R-115); la edición de la clínica no guarda cotización (R-113) | 409 `PRECIO_CONGELADO` después de producción; 409 `REVISION_CAMBIO`; 422 › `DESCUENTO_MAYOR_QUE_LINEA` si un descuento o ajuste heredado deja una línea en negativo (R-104, R-105, V-083); un descuento cuya línea cambió de concepto, material o celda se quita, con aviso (R-235, V-319) |
| Recotizar | laboratorio con `ordenes.revisar` y economía | Cotiza toda la orden con los precios vigentes, viendo la cotización inicial, con motivo; solo antes de producción | 409 `PRECIO_CONGELADO`, 409 `REVISION_CAMBIO`, 422 › `DESCUENTO_MAYOR_QUE_LINEA` (descuento heredado, R-105; sonda S-41) |
| Fijar % de urgencia de un trabajo | laboratorio con `ordenes.revisar` y economía | Fija o cambia el %, de 0 a 100 con hasta 2 decimales; al quitar la marca, el % se quita (R-130) | 400 › `FORMATO_INVALIDO` (V-089), 422 › `URGENCIA_NO_MARCADA` (V-088), 409 `PRECIO_CONGELADO` |
| Aplicar o quitar descuento de línea | laboratorio con `ordenes.revisar` y economía | % o monto, con motivo de la lista del sistema y texto (R-236) | 422 › `MOTIVO_REQUERIDO` (V-324, V-326), 422 › `MOTIVO_FUERA_DE_LISTA` (V-325), 422 › `DESCUENTO_DOBLE` (V-082), 422 › `DESCUENTO_MAYOR_QUE_LINEA` (V-083) |
| Aplicar ajuste de línea | laboratorio con `ordenes.revisar` y economía | ± monto, con motivo | 422 › `MOTIVO_REQUERIDO` con «Escriba el motivo del ajuste.» (decisión 20 de cierre), 422 › `DESCUENTO_MAYOR_QUE_LINEA` |
| Pasar a producción (§4.7) | revisor | En el primer paso congela la cotización de toda la orden y crea el cargo único (R-117 y R-119) | 409 `ACEPTACION_INCOMPLETA` › `PRECIOS_PENDIENTES` o `URGENCIA_SIN_PORCENTAJE`; no espera ninguna aprobación de la clínica: solo el laboratorio aprueba cargos (Decisión de David, 2026-10-05; V-309 retirada) |

Los permisos de cada comando los decidió David (2026-10-05, DEC-CAP-101): `ordenes.revisar` y ver importes (R-120).

### 7.12 Lo que no cambia de Inovatech

- El cálculo en PostgreSQL con numeric y el dinero como texto.
- El bloqueo con `PRECIOS_PENDIENTES` y la lista de conceptos.
- La lista especial del cliente, el segmento del cliente (sin uso desde C1, David 2026-11-09) y el retiro lógico de precios con motivo (021, 037).
- La inmutabilidad del desglose y del importe congelado (, `:226`).
- La política de visibilidad económica ACC-03.

## 8. Validaciones y mensajes

Esta sección da, por área, cada validación con su clase, su código y su mensaje exacto. Las reglas que las sostienen
están en §6; aquí se nombran con «Regla:».

### 8.0 Convenciones de las tablas

| Columna | Significado |
|---|---|
| **V** | Identificador de la validación. Las pruebas de aceptación la citan. |
| **Qué se valida** | La condición que se revisa. |
| **Dónde** | **P** pantalla (avisa antes de enviar) · **S** servidor (manda) · **B** base de datos (CHECK o disparador). |
| **Tipo** | **Bloqueo** (no se guarda) · **Aviso con motivo** (se guarda solo con motivo) · **Aviso** (se muestra y no detiene) · **Sugerencia** (propone un cambio que el usuario acepta o ignora). |
| **HTTP · código** | Estado HTTP y código de negocio. Con «›» va el sub-código dentro de `field_errors` o `work_errors` (R-218). «—» = no es un error HTTP. |
| **Mensaje exacto** | Texto para el usuario. `{llaves}` = dato que pone el servidor. `{concepto}` es el nombre congelado de la línea; va entre comillas angulares cuando no abre la frase. Si el texto cambia por audiencia: **[L]** laboratorio, **[C]** portal (clínica o dentista independiente). Formato de las llaves (decisiones de David, 2026-10-21): una lista separa con comas y une el último con «y» («13, 14 y 15»); los dientes van en orden de boca, del 18 al 28 y del 38 al 48; un estado va en minúscula («ausente»); un papel lleva artículo («un póntico»); una fecha va en el formato único del ERP («21 oct 2026»; regla B1 de la guía de módulos, David, 2026-12-05, sustituye la fecha escrita «21 de octubre de 2026»); un importe va siempre con signo, separador de miles y dos decimales («$1,900.00»). |
| **Regla** | Regla de §6 que la sostiene; su origen y evidencia están en la regla. |

### 8.1 Reglas generales

**Regla:** R-217 · El servidor valida todo; la pantalla repite la misma regla.

**Regla:** R-218 · Un solo formato de error, con todos los problemas a la vez.

**Regla:** R-12 · Autorizar en cada petición, sin revelar lo ajeno; la interfaz solo oculta.

**Regla:** R-219 · Bloqueo, aviso con motivo, aviso y sugerencia.

**Regla:** R-220 · Límites de longitud con contador, iguales en pantalla, servidor y base, sin truncar.

**Regla:** R-221 · Espacios de los extremos y textos vacíos.

**Regla:** R-222 · Números con formato estricto y sin correcciones silenciosas.

**Regla:** R-248 · Tope de cantidad por línea, fijado por el laboratorio.

**Regla:** R-13 · Comandos por intención; lo que el actor o el tipo no usa se rechaza.

**Regla:** R-14 · Las acciones permitidas las dice el servidor.

**Regla:** R-159 · Cada paso es un comando del servidor, idempotente.

**Regla:** R-05 · Lo no decidido no se inventa: configuración versionada sin valores por defecto.

**Regla:** R-185 · En una orden cerrada no se hace nada.

**Regla:** R-223 · El mensaje depende de quién lo lee.

**Regla:** R-09 · Un nombre por cosa, también en los mensajes.

### 8.2 Errores generales y catálogo de códigos

Códigos de primer nivel (`code`). Los sub-códigos de cada área están en su tabla. Las rutas siguen la convención de «Cómo leer este documento».

| V | Código | HTTP | Cuándo | Mensaje exacto | Regla |
|---|---|---|---|---|---|
| V-001 | SESION_REQUERIDA | 401 | No hay sesión o expiró. | «La sesión expiró. Vuelva a iniciar sesión.» | R-12 |
| V-002 | CSRF_INVALIDO | 403 | Falta el token de la página o no coincide. | «La página quedó desactualizada. Recárguela y vuelva a intentarlo.» | R-12 |
| V-003 | NO_AUTORIZADO | 403 | Sin permiso, fuera de alcance o acción que el rol no tiene. No dice si el recurso existe. | «No tiene permiso para esta acción.» | R-12 y R-14 |
| V-004 | NO_ENCONTRADO | 404 | El recurso no existe, ya autorizado el actor. | «No encontramos esa orden. Revise el folio o vuelva a la lista.» | R-12 |
| V-005 | DATOS_INVALIDOS | 400 | Forma de la solicitud: tipos, campos desconocidos, longitudes, formatos. | «Revise los datos marcados: hay {n} problema(s).» y un mensaje por campo | R-13 y R-218 |
| V-006 | DATOS_INVALIDOS | 422 | Contenido: datos bien formados que rompen una regla de la orden. | «Revise los datos marcados: hay {n} problema(s).» y un mensaje por campo o trabajo | R-218 |
| V-007 | CONFIGURACION_PENDIENTE | 409 | Falta una política o un dato de catálogo. | [L] «Falta configurar {qué} en el laboratorio. Pida a quien administra la configuración que lo complete.» [C] «El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.» | R-05 y R-223 |
| V-008 | REVISION_CAMBIO | 409 | La orden (o el presupuesto) cambió desde que se abrió. Trae `current_revision`. | «Alguien más cambió esta orden mientras usted trabajaba (versión {actual}). Recárguela, revise los cambios y vuelva a aplicar los suyos.» | R-172 |
| V-009 | OPERACION_REUTILIZADA | 409 | Misma clave de envío con otro contenido. | «Este envío ya se usó con otros datos. Recargue la pantalla y envíe de nuevo.» | R-159 |
| V-010 | OPERACION_CERRADA | 409 | La clave se cerró sin ejecutarse. | «Este envío se canceló antes de ejecutarse. Revise la orden y, si hace falta, envíela de nuevo.» | R-159 |
| V-011 | CATALOGO_CAMBIO | 409 | Un concepto cambió de versión durante la captura. | «El catálogo cambió mientras capturaba: «{concepto}». Revise el trabajo {n} y vuelva a enviar.» | R-61 |
| V-012 | TRANSICION_INVALIDA | 409 | La acción no aplica al estado vigente. | «La orden está {estado}: no se puede {acción}.» | R-191 |
| V-013 | ORDEN_CERRADA | 409 | Escritura en una orden entregada o cancelada. | «La orden está {estado}: ya no admite cambios ni mensajes.» | R-185 |
| V-014 | DUPLICADO | 409 | Hay una orden igual dentro de la ventana. | Textos en §8.15 | R-209 |
| V-015 | ACEPTACION_INCOMPLETA | 409 | Falta algo para aceptar; `work_errors` lista cada punto. | «Falta resolver {n} punto(s) antes de aceptar:» y la lista | R-171 |
| V-016 | PRECIO_CONGELADO | 409 | Volver a cotizar o cambiar algo con precio después de pasar a producción. | «La orden ya pasó a producción: su precio quedó fijo. Este cambio no se puede guardar.» | R-102 y R-172 |
| V-017 | PEDIDO_ACEPTADO | 409 | El portal intenta editar o archivar un pedido que el laboratorio ya aceptó. | [C] Textos en §8.17 | R-172 y R-191 |
| V-018 | CAMBIO_PRODUCTIVO_PENDIENTE | 409 | El cambio altera un trabajo que ya está en producción y no le queda un paso no iniciado desde el cual aplicarlo; con ese paso, el cambio se guarda en una versión nueva y producción lo aplica desde ahí, con revisión del laboratorio y aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05). | «Este cambio afecta un trabajo que ya está en producción y no le queda ningún paso por empezar: no se puede aplicar.» Si queda un paso, se avisa al guardar: «Este cambio afecta un trabajo que ya está en producción: se aplicará desde el siguiente paso que aún no empieza.» | R-172 |
| V-019 | YA_APROBADA | 409 | Se intenta aceptar una orden ya aceptada. | «Esta orden ya fue aceptada el {fecha} por {quién}.» | R-171 |
| V-020 | SIN_CAMBIOS | 422 | Una edición que no cambia nada. | «No hay cambios que guardar.» | R-172 |
| V-021 | (sin respuesta) | — | Corte de red o tiempo agotado. | «No recibimos respuesta del servidor. Antes de volver a enviar, revisamos si la orden se guardó.» y después el resultado de la operación | R-159 |
| V-022 | (servicio no disponible) | 503 | El servidor no puede atender. | «Servicio no disponible (ref. {referencia}). Intente de nuevo en unos minutos.» | R-218 |

Otros códigos de primer nivel que usa una sola área, con su texto en la tabla de esa área: ARCHIVO_DEMASIADO_GRANDE
(413), TIPO_NO_ADMITIDO (415), CONTENIDO_NO_COINCIDE (422), LIMITE_ARCHIVOS (409), CLIENTE_BLOQUEADO (409),
CLIENTE_CON_VENCIDO (409), PRUEBA_EN_ESPERA (409; ya no se usa: V-232 quedó retirada por DEC-CAP-107), ORDEN_TERMINADA (409),
EXPORTACION_NO_DISPONIBLE (409), ENLACE_NO_VIGENTE (409; V-346, §8.14) y COTIZACION_CAMBIO (409; V-318, §8.7).

Sub-códigos comunes a todas las áreas (dentro de DATOS_INVALIDOS):

| Sub-código | Mensaje exacto | Regla |
|---|---|---|
| CAMPO_OBLIGATORIO | «{Campo} es obligatorio.» (cada área da un texto más preciso cuando lo hay) | R-218 |
| TEXTO_DEMASIADO_LARGO | Textos en §8.3 | R-220 |
| CAMPO_NO_PERMITIDO | «La solicitud trae un dato que este formulario no captura: {campo}.» | R-13 |
| FORMATO_INVALIDO | «{Campo} no tiene un formato válido: {formato esperado}.» | R-222 |
| AVISO_SIN_MOTIVO | «Escriba el motivo del aviso: {texto del aviso}.» | R-219 |
| MOTIVO_REQUERIDO | «Escriba el motivo de {acción}.» (cada área da el texto exacto) | R-191 y R-219 |

### 8.3 Límites de longitud (DP25)

Todos: **Dónde** P, S y B · **Tipo** Bloqueo · **HTTP** 400 · DATOS_INVALIDOS › TEXTO_DEMASIADO_LARGO · **Regla**
R-220. El contador «{actual} / {máximo}» está siempre visible en el campo.

| V | Campo | Máximo | Mensaje exacto |
|---|---|---|---|
| V-030 | Nombre del paciente | 300 | «El nombre del paciente admite hasta 300 caracteres; lleva {actual}. Acórtelo para guardar.» |
| V-031 | Instrucciones comunes de la orden | 10,000 | «Las instrucciones admiten hasta 10,000 caracteres; llevan {actual}. Acórtelas para guardar.» |
| V-032 | Instrucciones de un trabajo | 10,000 | «Las instrucciones del trabajo {n} admiten hasta 10,000 caracteres; llevan {actual}.» |
| V-033 | Nota interna del laboratorio | 4,000 | «La nota interna admite hasta 4,000 caracteres; lleva {actual}.» |
| V-034 | Cualquier motivo: de un aviso, del descuento o del ajuste de una línea, del cambio de fecha compromiso o de recepción, de una edición después de aceptar, de una cancelación, de descancelar, reabrir o corregir un estado, de una repetición, del retiro de un archivo, del rechazo de la clínica de un pedido o de un importe (R-230), la nota para pedir ajuste de una prueba y la nota de la corrección de los elementos enviados después de la recepción (R-135) | 500 | «El motivo admite hasta 500 caracteres; lleva {actual}.» |
| V-035 | Nombre de archivo | 200 | «El nombre del archivo admite hasta 200 caracteres; lleva {actual}. Cámbielo antes de subirlo.» |
| V-036 | Folio externo. **Retirada por decisión de David (2026-10-05, DEC-CAP-81):** no hay folio externo; no se valida | — | — |
| V-037 | Texto de «Otro» en elementos enviados | 100 | «Lo que escriba en «Otro» admite hasta 100 caracteres; lleva {actual}.» |
| V-038 | Enlace de escaneo | 2,048 | «El enlace de escaneo admite hasta 2,048 caracteres; lleva {actual}.» |
| V-039 | Texto de «Otro» en cualquier otra lista: guía y tono de color del trabajo o del diente (R-58), opciones de los datos clínicos de la guarda (`guarda_esquemas`, `guarda_bordes`, `guarda_ganchos`, `guarda_niveles`, R-84) y pruebas, si el laboratorio admite «Otro» en ellas (DEC-CAP-91) | 100 | «Lo que escriba en «Otro» ({campo}) admite hasta 100 caracteres; lleva {actual}.» |
| V-354 | Descripción de un trabajo y sus datos clínicos de texto (por ejemplo, la nota de espacio interoclusal estrecho de la guarda) | 10,000 | «{Campo} del trabajo {n} admite hasta 10,000 caracteres; lleva {actual}.» |
| V-355 | Observaciones al devolver un pedido | 4,000 | «Las observaciones admiten hasta 4,000 caracteres; llevan {actual}.» |

El mensaje del chat de la orden (1 a 2,000 caracteres; Decisión de David, 2026-10-05, DEC-CAP-44; R-239) se valida en
§8.21 (V-341 y V-342).

DP25 fija 100 para **todo** texto de «Otro», en cualquier lista (V-037 y V-039). Campos de texto que DP25 no nombra:
David decidió el 2026-10-05 conservar los valores actuales y fijar los demás con el mismo criterio (DEC-CAP-96;
V-354 y V-355).
### 8.4 Cabecera: quién pide y paciente

**Regla:** R-30 · Quién pidió y para quién queda en la orden.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-040 | Cliente elegido (alta en el laboratorio) | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Elija el cliente: la clínica o el dentista independiente que hace el pedido.» | R-30 |
| V-041 | Cliente activo y dentro del contexto de captura de quien captura (el contexto de recepción alcanza a todos los clientes activos: DEC-CAP-66) | S | Bloqueo | 403 · NO_AUTORIZADO | «No tiene permiso para esta acción.» | R-12 y R-30 |
| V-042 | Dentista solicitante presente | P, S | Bloqueo | 400 › DATOS_INVALIDOS (V-005) con `CAMPO_OBLIGATORIO` en `header.requesting_dentist_id` | «Revise los datos marcados: hay {n} problema(s).» y, en el campo, que el dentista es obligatorio. *(Decisión de David, 2026-10-15: se rechaza como cualquier otro dato obligatorio que falta; antes decía 422 › DENTISTA_REQUERIDO.)* | R-30 |
| V-043 | Dentista activo y vinculado al cliente | S (la pantalla solo ofrece los vinculados) | Bloqueo | [L] 422 › DENTISTA_NO_VINCULADO · [C] 403 · NO_AUTORIZADO | [L] «{dentista} no está vinculado a {cliente} o está inactivo. Elija otro dentista o revise el vínculo en Dentistas.» [C] «No tiene permiso para esta acción.» | R-30 y R-223 |
| V-044 | Sucursal del vínculo del dentista solicitante: de la clínica y activa (no se elige en el pedido: DEC-CAP-55) | P, S | Bloqueo | 422 › SUCURSAL_INVALIDA | [L] «La sucursal de {dentista} ({sucursal}) no es de {clínica} o está inactiva. Actualice su vínculo en Dentistas.» [C] «La sucursal de {dentista} está inactiva. Pida al laboratorio que la actualice.» | R-30 y R-33 |
| V-045 | Nombre del paciente | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba el nombre del paciente.» | R-30 y R-221 |
| V-046 | Dentición, si algún trabajo usa dientes | P, S | Bloqueo | 422 › DENTICION_REQUERIDA | «Elija la dentición de la orden: adulta, infantil o mixta.» | R-39 |
| V-047 | **Retirada por decisión de David (2026-10-05, DEC-CAP-72):** no existe campo de cédula; no se valida nada | — | — | — | — | R-30 |
| V-048 | Alta rápida de un dentista parecido a otro del mismo cliente | P, S | Aviso | — | [L] «Ya existe un dentista parecido en {cliente}: {nombre}. ¿Es el mismo?» (sin cédula: DEC-CAP-72) | R-30 |
| V-049 | Quien captura en el portal según la política del portal de la clínica (quién crea pedidos) | S | Bloqueo | 403 · NO_AUTORIZADO | «No tiene permiso para esta acción.» | R-26 y R-30 |
| V-304 | Políticas del portal de la clínica elegidas (R-229), al pedir o convertir desde el portal | S | Bloqueo en el portal; aviso para el laboratorio | 409 · CONFIGURACION_PENDIENTE | [L] «Falta elegir en el portal de {clínica}: {políticas}.» (aviso en la ficha de la clínica; el laboratorio sigue capturando para ella, decisión de David, 2026-10-21) [C] V-007 | R-26 y R-229 |
| V-305 | Políticas del portal o personal en una cuenta que no es clínica | S, B | Bloqueo | 422 › SOLO_CLINICA | [L] «{cliente} es un dentista independiente: no lleva políticas del portal ni personal. Si trabaja con personal, dé de alta una clínica.» | R-25 y R-229 |
| V-306 | Opción de una política que contradice una decisión vigente (quitar «Órdenes»; «Quién aprueba cargos» ya no se elige: quedó fija en el laboratorio, 2026-10-05) | P, S | Bloqueo | 422 › OPCION_NO_DISPONIBLE | [L] «Esta opción no se ofrece: {motivo}.» | R-229 |
| V-307 | **Retirada por decisión de David (2026-11-09, CAP-12).** Era: rechazar en la clínica un pedido sin motivo. No se valida nada | — | — | — | — | R-230 |
| V-308 | **Retirada por decisión de David (2026-11-09, CAP-12).** Era: aprobar o rechazar quien no es administrador de la clínica de la orden, o algo que no espera aprobación. No se valida nada | — | — | — | — | R-230 |
| V-309 | **Retirada por decisión de David (2026-10-05):** solo el laboratorio aprueba cargos. Era: pasar a producción, o «Aceptar y pasar a producción» (T11), sin la aprobación de la clínica de la cotización vigente. No se valida nada | — | — | — | — | R-176 y R-230 |
| V-313 | Sucursal obligatoria: vínculo del dentista sin sucursal, o clínica con sucursales que aún no decide si la exige | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «{clínica} exige sucursal y {dentista} no tiene una en su vínculo. Asígnela en Dentistas.» o «Falta decidir si {clínica} exige sucursal.» [C] V-007 | R-33 |
| V-314 | Dar de alta a un dentista independiente como cliente con `clientes.independientes.permitir_independientes` apagada | S | Bloqueo | 422 › OPCION_NO_DISPONIBLE | [L] «Este laboratorio no da de alta dentistas independientes como clientes. Dé de alta una clínica o cambie la configuración de Clientes.» | R-229 |
| V-323 | **Sustituida por AUD-24 (2026-10-06); número conservado.** Antes exigía 403 al exportar un CSV con el nombre del paciente sin `ordenes.exportar_pacientes`. Ahora el CSV y «Imprimir / PDF» del listado se generan sin la columna Paciente; con el permiso, la incluyen. | — | — | 200 · listado con las columnas permitidas | — | R-34 |
| V-317 | Crear la cuenta del portal de un dentista independiente con `clientes.independientes.portal_independientes` apagada | S | Bloqueo | 422 › OPCION_NO_DISPONIBLE | [L] «Este laboratorio no ofrece el portal a sus dentistas independientes: el laboratorio captura sus pedidos.» | R-28 y R-229; el texto literal rige también al crear la cuenta del portal, no el de la migración 166 (decisión 3 de cierre, David 2026-10-21) |

Notas de la tabla: V-048 es el alta rápida («+ Nuevo dentista (no está en la lista)») con aviso de parecido. V-049 aplica la política
`who_creates_orders` que Inovatech ya guarda y que hoy
no se aplica. V-047 quedó retirada por decisión de David (2026-10-05, DEC-CAP-72); V-309, por
decisión de David (2026-10-05, segunda ronda: solo el laboratorio aprueba cargos); V-307 y V-308, por decisión de David (2026-11-09, CAP-12). V-304 a V-306 y
V-313 aplican R-229 y R-33 (DEC-CAP-40, DEC-CAP-55, DEC-CAP-68 y DEC-CAP-80, esta última reemplazada por la respuesta 26, David 2026-10-22); SOLO_CLINICA y OPCION_NO_DISPONIBLE
son sub-códigos nuevos de esta área. V-314 y V-317 dan efecto a las casillas de todo el laboratorio
`permitir_independientes` y `portal_independientes` (R-229, resolución de DEC-CAP-40) y reutilizan
OPCION_NO_DISPONIBLE. V-323 conserva el número de la validación sustituida por AUD-24: el listado sale sin
Paciente cuando falta el permiso.

### 8.5 Fechas

**Regla:** R-121 · Tres fechas, tres nombres.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-050 | Fecha deseada anterior a hoy, al capturarla o cambiarla | P, S | Bloqueo | 422 › FECHA_DESEADA_PASADA | «La fecha deseada ({fecha}) ya pasó. Elija hoy o una fecha posterior.» | R-122 |
| V-051 | Recepción posterior a hoy | P, S | Bloqueo | 422 › FECHA_FUTURA | «La fecha de recepción no puede ser posterior a hoy ({hoy}).» | R-123 |
| V-052 | **Retirada por decisión de David (2026-10-05, DEC-CAP-78).** Era: recepción registrada, para aceptar. Aceptar ya no la exige: sin recepción, la fecha compromiso se escribe a mano con su motivo (R-127; V-327) | — | Ya no se valida | — | — | R-123 y R-171 |
| V-053 | Fecha compromiso de cada trabajo, para aceptar | S (P lo marca) | Bloqueo | 409 · ACEPTACION_INCOMPLETA › COMPROMISO_REQUERIDO | «Falta la fecha compromiso del trabajo {n} ({concepto}). Use la propuesta ({propuesta}) o escriba otra con su motivo.» Sin recepción: «Falta la fecha compromiso del trabajo {n} ({concepto}). Aún no hay propuesta: escriba la fecha y elija su motivo.» | R-127 y R-171 |
| V-054 | Fecha compromiso anterior a hoy, al fijarla o cambiarla | P, S | Bloqueo | 422 › FECHA_COMPROMISO_PASADA | «La fecha compromiso no puede ser anterior a hoy ({hoy}).» | R-127 |
| V-055 | Fecha compromiso anterior a la recepción | P, S | Bloqueo | 422 › COMPROMISO_ANTES_DE_RECEPCION | «La fecha compromiso ({fecha}) es anterior a la recepción ({recepción}). Revise las dos fechas.» | R-127 |
| V-056 | Fecha compromiso más corta que la propuesta | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta el motivo) | «La fecha compromiso ({fecha}) es más corta que la propuesta ({propuesta}: {días} días hábiles de «{concepto}» desde la recepción). Elija el motivo.» | R-126, R-127 y R-219 |
| V-057 | Fecha compromiso posterior a la propuesta | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta el motivo) | «La fecha compromiso ({fecha}) es posterior a la propuesta ({propuesta}). Elija el motivo.» | R-126, R-127 y R-219 |
| V-058 | Fecha deseada anterior a la propuesta (al aceptar) | P, S | Aviso | — | «La clínica pidió el {deseada}; la propuesta es el {propuesta}. Si acepta la fecha deseada, la fecha compromiso será más corta que la propuesta y pedirá motivo.» | R-122 |
| V-059 | Concepto sin días hábiles | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «{concepto} no tiene días hábiles en el catálogo; sin ellos no hay fecha propuesta. Pida a quien administra el catálogo que los registre.» [C] V-007 | R-05 y R-125 |
| V-060 | Calendario laboral configurado | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «El laboratorio no tiene calendario laboral configurado; no se puede proponer la fecha compromiso.» [C] V-007 | R-05 y R-124 |
| V-061 | Cambio de fecha compromiso después de aceptar, sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Elija el motivo del cambio de fecha compromiso.» | R-127 y R-236 |
| V-062 | Cambio de la recepción después de aceptar, sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba el motivo del cambio de la fecha de recepción. La fecha compromiso no cambia sola: revísela.» | R-123 |
| V-327 | Fecha compromiso sin propuesta (aún sin recepción), sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Aún no hay propuesta para el trabajo {n}: falta registrar la recepción. Elija el motivo de la fecha compromiso que escribió.» | R-127 y R-236 |
| V-328 | Fecha deseada o fecha compromiso con hora dentro del campo de fecha (la hora deseada va en su propio campo, `HH:MM` de 24 h, y solo con fecha: Decisión de David, 2026-10-19) | P, S | Bloqueo | 400 › FORMATO_INVALIDO | «La {fecha deseada o fecha compromiso} lleva solo el día, sin hora.» | R-121 |
| V-329 | Fecha deseada de un trabajo en una orden de un solo trabajo | S | Bloqueo | 400 › CAMPO_NO_PERMITIDO | «La orden tiene un solo trabajo: su fecha deseada es la de la orden.» | R-237 |
| V-330 | Recepción registrada después de aceptar sin ella | S (P lo muestra) | Aviso | — | «Llegó el trabajo. La propuesta del trabajo {n} es el {propuesta}; su fecha compromiso es el {fecha}. Déjela o cámbiela con su motivo.» | R-123 y R-127 |

Notas: V-050 es una deducción de «fecha validada en el servidor con mensaje claro». V-055 bloquea, también
CASO-064 tal como viene, que en las pruebas espera el bloqueo (A-14): Decisión de David (2026-10-05, DEC-CAP-99). V-052
se retiró por DEC-CAP-78. V-327 a V-330 aplican DEC-CAP-78, DEC-CAP-87 y DEC-CAP-95; sus mensajes son. V-054 conserva la regla técnica de Inovatech. V-061
conserva el «Cambiar datos con motivo» ya verificado en Inovatech (`ERP-MATRIZ-COBERTURA.md`,
fila «Cambiar datos con motivo»).

*(Implementado en el ERP (2026-10-08, etapa 5 de la auditoría): V-050 y V-051 se validan en el tablero actual al
capturar la orden y al cambiar la cabecera, con la fecha del laboratorio: 422 `FECHA_DESEADA_PASADA` y 422
`FECHA_FUTURA`, con los mensajes de esta tabla. Las reglas no cambian.)*

### 8.6 Catálogo, tipo de trabajo y conceptos

**Regla:** R-61 · Captura por tipo de trabajo: cada concepto en su tipo, activo y completo.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-070 | Orden con al menos un trabajo | P, S | Bloqueo | 422 › ORDEN_SIN_TRABAJOS | «Agregue al menos un trabajo.» | R-61 |
| V-071 | Tipo de cada trabajo | P, S | Bloqueo | 422 › TIPO_REQUERIDO | «Elija el tipo del trabajo {n}.» | R-61 |
| V-072 | Trabajo con al menos un concepto | P, S | Bloqueo | 422 › TRABAJO_VACIO | «El trabajo {n} no tiene ningún concepto. Agregue uno o quite el trabajo.» | R-61 |
| V-073 | Concepto de otro tipo | P, S | Bloqueo | 422 › CONCEPTO_DE_OTRO_TIPO | «{concepto} es de {tipo del concepto} y este trabajo es de {tipo del trabajo}. Búsquelo en su tipo o cambie el tipo del trabajo.» | R-61 |
| V-074 | Concepto que no existe en el catálogo del laboratorio | S | Bloqueo | 422 › CONCEPTO_INEXISTENTE | «Ese concepto no existe en el catálogo del laboratorio.» | R-61 |
| V-075 | Concepto desactivado en una línea nueva | P, S | Bloqueo | 422 › CONCEPTO_INACTIVO | «{concepto} está desactivado en el catálogo. Elija otro concepto.» | R-61 |
| V-076 | Concepto desactivado después de capturar (línea ya guardada) | S | Aviso [L] | — | [L] «{concepto} se desactivó después de capturar esta orden. La línea conserva su nombre y su precio.» | R-61 |
| V-077 | Concepto incompleto en el catálogo | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «{concepto} no tiene {unidad de cobro, días hábiles o arcadas admitidas} en el catálogo. Pida a quien administra el catálogo que lo complete.» [C] V-007 | R-05 y R-61 |
| V-078 | Tipo sin conceptos activos | P, S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «El laboratorio no tiene conceptos activos de {tipo}. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.» [C] «Por ahora el laboratorio no recibe pedidos de {tipo}.» | R-05 y R-61 |
| V-079 | Versión del concepto cambió durante la captura | S | Bloqueo | 409 · CATALOGO_CAMBIO | V-011 | R-61 |
| V-359 | Cambio del tipo de un trabajo de una orden ya enviada | P, S | Bloqueo | 422 › TIPO_NO_EDITABLE | «Después de enviar, el tipo de un trabajo no cambia: retire el trabajo y agregue otro.» | R-61 (decisión de David, 2026-10-21) |
| V-357 | Alta o edición de un concepto con el mismo nombre normalizado que otro del mismo tipo, o con un nombre parecido (uno contiene al otro, sin acentos ni mayúsculas) | P, S | Aviso | — | [L] «Ya hay en {tipo} un concepto con el mismo nombre o uno parecido: «{concepto existente}». Revise que no sea el mismo; puede guardar.» | R-62 |

Notas: el enlace de V-078 lleva a una ruta que existe. En ortodoncia el
texto dice «aparatos» y no «servicios».

### 8.7 Precio, descuentos y urgencia

**Regla:** R-102 · Nada sin precio suma $0.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-080 | Línea sin precio | S (P lo marca en la línea) | Aviso al capturar; Bloqueo al aceptar | 409 · ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES | [L con economía] «No se puede aceptar: {n} concepto(s) no tienen precio: {lista}. Complete sus precios en el catálogo.» [L sin economía] «No se puede aceptar: falta el precio de {lista}. Avise a quien administra los precios.» [C] no se muestra; el pedido sigue esperando la aceptación | R-102 y R-171 |
| V-081 | Precio $0 que el concepto no declara «sin cargo» | S | Se trata como sin precio | igual que V-080 | [L] «{concepto} tiene precio $0 sin declararse «sin cargo». Corrija el precio, márquelo «sin cargo» o declárelo «incluido» en {concepto} (versión nueva del concepto con unidad «incluido») en el catálogo.» | R-103 |
| V-082 | Descuento con porcentaje y monto a la vez | P, S | Bloqueo | 422 › DESCUENTO_DOBLE | «Use porcentaje o monto en el descuento, no los dos.» | R-104 |
| V-083 | Descuento mayor que la línea, también un descuento o ajuste heredado al guardar o recotizar | P, S | Bloqueo | 422 › DESCUENTO_MAYOR_QUE_LINEA | «El descuento ({descuento}) es mayor que lo que queda de la línea «{concepto}» ({restante}). Escriba un descuento de hasta {restante}.» Heredado: «Con el nuevo precio, el descuento de {descuento} de «{concepto}» deja la línea en negativo. Quite o cambie el descuento.» | R-105 |
| V-084 | Porcentaje de descuento fuera de 0 a 100 o con más de 4 decimales | P, S | Bloqueo | 400 › FORMATO_INVALIDO | «El porcentaje va de 0 a 100, con hasta 4 decimales.» | R-222 |
| V-085 | Monto de **descuento** con signo o con más de 2 decimales | P, S | Bloqueo | 400 › FORMATO_INVALIDO | «Escriba el monto en pesos, con hasta 2 decimales y sin signo.» | R-222 |
| V-324 | Descuento por línea sin motivo de la lista | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Elija el motivo del descuento de «{concepto}».» | R-104 y R-236 |
| V-325 | Motivo que no está en la lista del sistema (descuento por línea o fecha compromiso) | S | Bloqueo | 422 › MOTIVO_FUERA_DE_LISTA | «Ese motivo no está en la lista. Elija uno de la lista o «Otro».» | R-236 |
| V-326 | «Otro» sin texto (descuento por línea o fecha compromiso) | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Eligió «Otro»: escriba el motivo (hasta 500 caracteres).» | R-236 |
| V-093 | Monto de **ajuste** con más de 2 decimales, sin signo explícito o en cero (el ajuste admite signo, R-106) | P, S | Bloqueo | 400 › FORMATO_INVALIDO | «Escriba el ajuste en pesos, con signo (+ o −) y hasta 2 decimales.» | R-106 y R-222 |
| V-086 | Descuento, precio o % de urgencia enviados desde el portal | S | Bloqueo | 400 › CAMPO_NO_PERMITIDO | V-005 y «La solicitud trae un dato que este formulario no captura: {campo}.» | R-13 y R-102 |
| V-087 | Trabajo urgente sin %, al aceptar | S (P lo marca) | Bloqueo | 409 · ACEPTACION_INCOMPLETA › URGENCIA_SIN_PORCENTAJE | «El trabajo {n} es urgente y no tiene % de recargo. Escriba el % de este trabajo; no hay un % por defecto.» | R-130 y R-171 |
| V-088 | % de urgencia en un trabajo que no está marcado urgente | P, S | Bloqueo | 422 › URGENCIA_NO_MARCADA | «El trabajo {n} no está marcado como urgente; no lleva recargo.» | R-130 |
| V-089 | % de urgencia fuera de 0 a 100 o con más de 2 decimales | P, S | Bloqueo | 400 › FORMATO_INVALIDO | «El % de recargo va de 0 a 100, con hasta 2 decimales.» | R-130 y R-222 |
| V-090 | Volver a cotizar, fijar el % de urgencia, poner o quitar un descuento o aplicar un ajuste sin ser del laboratorio con `ordenes.revisar` y permiso de ver importes (DEC-CAP-101) | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-115 y R-120 |
| V-091 | Volver a cotizar después de pasar a producción | S | Bloqueo | 409 · PRECIO_CONGELADO | «La orden ya pasó a producción: su precio quedó fijo y no se puede volver a cotizar.» | R-117 |
| V-092 | Concepto que cobra por papel sin precio para algún papel | S | Bloqueo al aceptar | 409 · ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES | «{concepto} cobra un precio por papel y no tiene precio de {papel}.» | R-67 y R-102 |
| V-318 | En el portal, guardar o enviar con una cotización distinta de la que vio quien ve precios (entre la vista y el guardado cambió el catálogo, un precio o la orden) | S | Bloqueo | 409 · COTIZACION_CAMBIO | [C] «Los precios cambiaron desde que los vio: {lista}. Revíselos; al guardar, acepta los nuevos.» | R-233 |
| V-319 | Descuento de una línea cuyo concepto, material o celda del removible cambió | P (S lo quita al guardar) | Aviso antes de guardar | — | [L] «El descuento de {línea} se quitará porque cambió {qué}.» | R-235 |
| V-320 | Quitar la urgencia de un trabajo que ya tiene % | P (S lo quita al guardar) | Aviso antes de guardar | — | [L] «Al quitar la urgencia del trabajo {n} se quita su recargo de {x} %.» | R-130 |

Notas: V-081 es una defensa para datos viejos: el catálogo ya pide confirmación explícita de un precio cero
(investigación DP23, R5, aceptada). V-088 corrige («un porcentaje enviado a una orden no marcada se ignora sin
error»). Quién del laboratorio fija el % y los descuentos es R-120, con
sus permisos decididos por David en DEC-CAP-101 (2026-10-05): `ordenes.revisar` y ver importes. V-318 es el detalle
de la decisión de David del 2026-10-05 (guardar o enviar es aceptar el costo que se vio, R-233): nunca se guarda como
aceptada una cotización que no se vio.

### 8.8 Odontograma: dentición, estado y papel

**Regla:** R-43 · Combinaciones de estado y papel.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-100 | Diente fuera de la dentición de la orden | P, S | Bloqueo | 422 › DIENTE_FUERA_DE_DENTICION | «El diente {n} no existe en la dentición {dentición} de la orden.» | R-39 |
| V-101 | Cambio de dentición que deja dientes fuera | P, S | Bloqueo | 422 › DIENTES_FUERA_AL_CAMBIAR_DENTICION | «Con la dentición {nueva} quedan fuera los dientes {lista}. Quítelos de sus líneas antes de cambiarla.» | R-39 |
| V-102 | Mixta: temporal y permanente en la misma posición | P, S | Bloqueo | 422 › POSICION_DUPLICADA | «En la posición {posición} del cuadrante {cuadrante} use el diente temporal o el permanente, no los dos.» | R-39 |
| V-103 | Un solo estado por diente | S | Bloqueo | 422 › ESTADO_DUPLICADO | «El diente {n} tiene dos estados. Deje uno: Normal, Ausente o Implante.» | R-40 |
| V-104 | Diente ausente como unidad, pilar de puente, pilar de removible o anclaje | P, S | Bloqueo | 422 › ESTADO_PAPEL_IMPOSIBLE | «El diente {n} está ausente: no puede ser {papel} en «{concepto}». Cambie el estado del diente o el concepto.» | R-43 |
| V-105 | Concepto que no admite el estado del diente | P, S | Bloqueo | 422 › ESTADO_NO_ADMITIDO | «{concepto} solo se usa en dientes {estados admitidos}; el {n} está {estado}. Cambie el estado del diente o el concepto.» | R-40 y R-63 |
| V-106 | Concepto que no admite ese papel | P, S | Bloqueo | 422 › PAPEL_NO_ADMITIDO | «{concepto} no se usa como {papel}.» | R-42 y R-63 |
| V-107 | Diente presente (Normal) como póntico | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta) | «El diente {n} está presente y lo marcó como póntico. ¿Se extraerá? Escriba el motivo.» | R-43 y R-219 |
| V-108 | Diente presente (Normal) como diente repuesto | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta) | «El diente {n} está presente y lo marcó para reponer. ¿Se extraerá o es una sobredentadura sobre raíz? Escriba el motivo.» | R-43 y R-219 |
| V-109 | Implante como póntico | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta) | «El diente {n} tiene implante y lo marcó como póntico. ¿Es un implante dormido o en cicatrización? Escriba el motivo.» | R-43 y R-219 |
| V-110 | Implante en un diente temporal | P, S | Aviso | — | «Marcó implante en el diente temporal {n}. Revise si es correcto.» | R-40 y R-41 |
| V-111 | Dos piezas definitivas, o dos provisionales, en el mismo diente | P, S | Bloqueo | 422 › PIEZA_DUPLICADA | «El diente {n} ya tiene una pieza {definitiva o provisional} en «{concepto}». Un diente no lleva dos piezas definitivas ni dos provisionales.» | R-46 |
| V-112 | Datos del implante que el concepto declara obligatorios | P, S | Aviso al capturar; Bloqueo al aceptar | 409 · ACEPTACION_INCOMPLETA › DATO_REQUERIDO | «Falta {sistema o conexión} del implante en el diente {n}; «{concepto}» lo pide.» | R-41 y R-171 |
| V-113 | Sistema o conexión que no está en el catálogo de implantes del laboratorio | P, S | Bloqueo | 422 › IMPLANTE_INVALIDO | «{valor} no está en el catálogo de implantes del laboratorio. Elija uno de la lista.» | R-41 |
| V-356 | Sitio planeado en un diente que no está ausente | P, S | Bloqueo | 422 › ESTADO_PAPEL_IMPOSIBLE | «El diente {n} está {estado}: un sitio planeado de «{concepto}» va en un diente ausente. Cambie el estado del diente.» | R-250 |

Notas: definitiva y provisional en el mismo diente no producen mensaje: se permiten (C8; CASO-029). V-106 aplica la
declaración de papeles de cada concepto (DP24 §2.2). Los papeles «pilar de removible», «anclaje o componente» y la
tabla completa de combinaciones están en .

### 8.9 Puentes y herramientas estilo exocad

**Regla:** R-67 · Puente: estructura en orden de boca, con pilar y en una sola arcada.

**Regla:** R-51 · Selección múltiple y «Aplicar»: nunca en silencio.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-120 | Puente de menos de 2 dientes | P, S | Bloqueo | 422 › PUENTE_CORTO | «Un puente necesita al menos 2 dientes.» | R-67 |
| V-121 | Puente sin pilar | P, S | Bloqueo | 422 › PUENTE_SIN_PILAR | «El puente {dientes} no tiene pilar. Marque al menos un diente o un implante como pilar de puente.» | R-67 |
| V-122 | Puente con dientes de las dos arcadas | P, S | Bloqueo | 422 › PUENTE_DOS_ARCADAS | «El puente une dientes de las dos arcadas ({dientes}). Un puente va en una sola arcada.» | R-67 |
| V-123 | Dientes no seguidos | P, S | Aviso | — | «El puente {dientes} salta el diente {n}. Si es un espacio cerrado, puede continuar.» | R-67 |
| V-124 | Póntico en un extremo | P, S | Aviso | — | «El puente {dientes} tiene un póntico en el extremo ({n}): es un puente en extensión. Revise que sea el diseño que quiere.» | R-67 |
| V-125 | Puente sin póntico | P, S | Aviso | — | «El puente {dientes} no tiene póntico. ¿Son coronas ferulizadas o falta marcar un diente ausente?» | R-67 |
| V-126 | Material del puente, si el concepto lo pide | P, S | Bloqueo | 422 › MATERIAL_REQUERIDO | «Falta el material del puente {dientes}.» | R-66 y R-67 |
| V-127 | «Aplicar a la selección», rango, zona o «copiar a» con dientes que no lo admiten | P | Aviso | — | «Se aplicó «{concepto}» a {k} de {n} dientes. No se aplicó a: {diente}: {motivo}.» (un renglón por diente) | R-51 a R-54 |
| V-128 | Tipo de póntico en un diente que no es póntico | P, S | Bloqueo | 422 › ATRIBUTO_NO_APLICA | «El tipo de póntico solo se indica en un póntico; el {n} es {papel}.» | R-55 |
| V-129 | Tipo de pilar en un diente que no es pilar de puente | P, S | Bloqueo | 422 › ATRIBUTO_NO_APLICA | «El tipo de pilar (corona completa o cofia) solo se indica en un pilar de puente; el {n} es {papel}.» | R-56 |
| V-130 | Conector entre dientes de las dos arcadas | P, S | Bloqueo | 422 › CONECTOR_INVALIDO | «Un conector une dos dientes de la misma arcada.» | R-57 |
| V-131 | Conector entre dientes que no son vecinos | P, S | Aviso | — | «El conector une el {a} y el {b}, que no son vecinos. Revise el diseño.» | R-57 |
| V-132 | Color por diente con un tono que no es de su guía | P, S | Bloqueo | 422 › COLOR_INVALIDO | «Elija un tono de la guía {guía}.» | R-58 |

Notas: V-131 es, coherente con «dientes no seguidos: aviso» de DP24 D. V-132 conserva la regla vigente de Inovatech
( — «Seleccione una guía y tono compatibles para ${use}.») sobre las
guías de color que configura el laboratorio.

### 8.10 Fija e implantes

**Regla:** R-66 · Fija e implantes por pieza: dientes, material según el concepto y servicios en su lugar.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-140 | Trabajo de Fija o Implantes sin dientes (fuera de los conceptos por arcada) | P, S | Bloqueo | 422 › TRABAJO_SIN_DIENTES | «Marque al menos un diente en el trabajo {n}. Si el pedido es solo un servicio (guía, modelo, diseño o escaneo), use el apartado de Servicios.» | R-66 |
| V-141 | Línea cuyo concepto pide material, sin material | P, S | Bloqueo | 422 › MATERIAL_REQUERIDO | «Falta el material de «{concepto}» en el diente {n}.» | R-66 |
| V-142 | Material en una línea cuyo concepto lo incluye | P, S | Bloqueo | 422 › MATERIAL_INCLUIDO | «{concepto} ya incluye su material; no lleva material aparte.» | R-66 |
| V-143 | Material de otro tipo o desactivado | P, S | Bloqueo | 422 › CONCEPTO_DE_OTRO_TIPO o CONCEPTO_INACTIVO | V-073 o V-075 | R-61 |
| V-144 | Definitiva o provisional sin indicar, cuando el concepto sirve para las dos | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Indique si «{concepto}» es definitiva o provisional.» | R-66 |
| V-145 | Retención sin indicar, cuando el concepto no la fija | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Indique la retención de «{concepto}» en el diente {n}: atornillada directa, sobre pilar personalizado, sobre pilar prefabricado o cementada.» | R-66 |
| V-146 | Corona u otra pieza sobre implante en un diente que no está marcado como implante | P, S | Bloqueo | 422 › ESTADO_NO_ADMITIDO | V-105 | R-43 |
| V-147 | Concepto de Implantes que se cobra por arcada (barra, prótesis híbrida), sin arcada | P, S | Bloqueo | 422 › ARCADA_REQUERIDA | «Elija la arcada de «{concepto}»: superior o inferior.» | R-66 |
| V-148 | Diente de la otra arcada en un concepto que se cobra por arcada | P, S | Bloqueo | 422 › DIENTE_DE_OTRA_ARCADA | «El diente {n} es de la arcada {superior o inferior} y «{concepto}» es de la {otra}. Quítelo o cambie la arcada.» | R-66 |

Nota: por decisión de David (2026-10-05, DEC-CAP-104), por ahora solo se exige que el material sea activo y de su tipo
(V-141 a V-143); la compatibilidad entre cada concepto y sus materiales (por ejemplo, incrustación metálica con cerómero
en CASO-031 y CASO-044) no se valida.

### 8.11 Removible

**Regla:** R-73 · Deducción de arcada, extensión y piezas: el sistema avisa y no impone.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-150 | Tipo y variante de cada prótesis | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Elija el tipo de prótesis y su variante.» | R-72 |
| V-151 | «Ambas»: cada prótesis completa | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Falta el tipo o la variante de la prótesis {superior o inferior}.» | R-71 |
| V-152 | Total o sobredentadura sin arcada | P, S | Bloqueo | 422 › ARCADA_REQUERIDA | «La prótesis {tipo} pide su arcada: superior o inferior.» | R-74 |
| V-153 | Parcial sin dientes a reponer | P, S | Aviso al capturar; Bloqueo al aceptar (no hay celda, no hay precio) | 409 · ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES | «Esta parcial no tiene dientes marcados para reponer: no se puede deducir su tamaño ni su precio.» | R-73 y R-102 |
| V-154 | Dientes o ganchos de las dos arcadas en una prótesis | S (P sugiere antes) | Bloqueo en el servidor; Sugerencia en la pantalla | 422 › DIENTE_DE_OTRA_ARCADA | «Marcó dientes de las dos arcadas en una sola prótesis. ¿Son dos prótesis? Use «Ambas» para separarlas.» | R-71 |
| V-155 | Celda deducida inexistente o inactiva | P, S | Aviso (modal) al capturar; Bloqueo al aceptar | 409 · ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES (con la celda en el detalle) | Modal [L]: «No hay precio para {tipo} · {variante}, {extensión}, {rango} piezas, deducido de los dientes {dientes} y los ganchos {ganchos}. Puede activar esa celda (solo quien administra el catálogo), marcar «diseño bilateral» si esa celda existe, o cambiar el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.» Al aceptar: «La prótesis {n} no tiene precio: la celda {celda} está inactiva.» [C] no se muestra | R-75 |
| V-156 | Activar una celda sin administrar el catálogo | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 (el botón no aparece; el modal dice «Avise a quien administra el catálogo.») | R-14 y R-75 |
| V-157 | Total con ganchos o dientes remanentes | P, S | Aviso | — | «Una prótesis total no lleva ganchos ni dientes remanentes, y esta tiene {lista}. Revise el tipo.» | R-74 y R-79 |
| V-158 | Posiciones 1 a 7 de ambos lados marcadas para reponer, sin gancho en un tercer molar | P | Sugerencia | — | «Marcó para reponer las posiciones 1 a 7 de ambos lados de la arcada {superior o inferior}. ¿Es una prótesis total?» | R-74 |
| V-159 | Tercer molar marcado para reponer | P, S | Aviso | — | «El tercer molar {n} cuenta como pieza para el tamaño de la prótesis.» | R-74 |
| V-160 | Conector mayor y deducción unilateral | P, S | Aviso y Sugerencia | — | «La prótesis lleva conector mayor y resultó unilateral. ¿Quiere marcar «diseño bilateral»?» | R-79 |
| V-161 | Diente marcado para reponer que también lleva gancho | P, S | Aviso | — | «El diente {n} está marcado para reponer y también lleva gancho. Revise.» | R-79 |
| V-162 | Prótesis unilateral, si el laboratorio activó el aviso clínico | P | Aviso | — | «Prótesis unilateral: hay riesgo de que el paciente la trague o la aspire. Considere el diseño bilateral.» | R-79 |
| V-163 | Cantidad tecleada para un extra que se cobra por gancho o por pieza | S | Bloqueo | 422 › CANTIDAD_DEDUCIDA | «La cantidad de «{extra}» sale de los {ganchos o dientes} marcados ({n}); no se escribe a mano.» | R-76 y R-224 |
| V-164 | Diente que se extraerá (parcial inmediata) | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO (si falta) | El de V-108; el motivo es «se extraerá» | R-43 y R-77 |
| V-358 | Conector mayor de una arcada distinta de la prótesis | P, S | Aviso | — | «El conector «{conector}» es de la arcada {arcada del conector} y esta prótesis es {superior o inferior}. Revise.» | R-79 |

Notas: V-158 sigue DP11 y la precisión aceptada de DP23 (un gancho en un tercer molar impide la sugerencia: queda
parcial de 8 o más). V-159, V-160 y V-162 son las respuestas de DP23. V-163 aplica «la cantidad sale
del odontograma cuando se puede» (DP23 R13); que el servidor rechace una cantidad tecleada es. Ejemplos que la regla
debe dar (C5): CASO-019 → superior, unilateral, 1 a 3 piezas; CASO-022 → inferior, bilateral, 4 a 7; CASO-025 → superior,
bilateral, 12 piezas (8 o más; en la provisional de Vértice, la celda «4 o más»), no total (el 26 lleva gancho). V-164 aplica la respuesta aceptada de DP23 (parcial inmediata y cobro por
diente por extraer) con la captura de DP24 (diente presente más diente repuesto, motivo «se extraerá»). La total
inmediata (Vértice tiene «Total provisional inmediata») sigue la regla de la total: no marca dientes ni los cobra, y
V-157 avisa si los trae (Decisión de David, 2026-10-05, DEC-CAP-106).

### 8.12 Guardas

**Regla:** R-80 · Cada guarda es un aparato por arcada.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-170 | Arcada de la guarda | P, S | Bloqueo | 422 › ARCADA_REQUERIDA | «Elija la arcada de la guarda: superior o inferior.» | R-80 |
| V-171 | Arcada que el concepto no admite | P, S | Bloqueo | 422 › ARCADA_NO_ADMITIDA | «{concepto} no se hace para la arcada {arcada}. Admite: {lista}.» | R-82 |
| V-172 | Concepto de guarda sin arcadas declaradas | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «{concepto} no tiene arcadas admitidas en el catálogo; no se puede capturar.» [C] V-007 | R-05 y R-82 |
| V-173 | Diente de la otra arcada | P, S | Bloqueo | 422 › DIENTE_DE_OTRA_ARCADA | «El diente {n} es {superior o inferior} y esta guarda es {la otra}. Quítelo o páselo a una guarda de esa arcada.» | R-82 (decisión 14 de cierre) |
| V-174 | Dientes marcados antes de elegir la arcada | P | Sugerencia | — | Una arcada: «Por los dientes marcados, esta guarda es {superior o inferior}.» Dos arcadas: «Marcó dientes de las dos arcadas: se proponen dos guardas, una superior y una inferior.» | R-83 |
| V-175 | «Ambas» en un concepto de Barras | P | Aviso | — | «Ambas arcadas son dos barras, una superior y una inferior. Cada una se cobra.» | R-81 |
| V-176 | Cantidad | P, S | Bloqueo | 422 › CANTIDAD_INVALIDA | «Cantidad de «<concepto>»: escriba un número entero mayor que cero (1, 2, 3…).» (David, 2026-10-28: el mensaje nombra la línea) | R-80 y R-222 |
| V-177 | Cobertura, cuando el concepto admite varias | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Elija la cobertura de la guarda: {lista}.» | R-84 |
| V-178 | Extra por pieza en un diente que no es de la guarda | P, S | Bloqueo | 422 › EXTRA_FUERA_DE_LINEA | «El extra «{extra}» va en dientes de esta guarda; el {n} no está en ella.» | R-83 y R-85 |
| V-179 | Elementos que el laboratorio pide para guardas y no vienen marcados (si activó el aviso) | P, S | Aviso | — | «Para guardas, el laboratorio pide {lista}. Este pedido no los marca como enviados.» | R-132 y R-135 |

Nota: los datos clínicos de la guarda (grosor, esquema oclusal, borde, ganchos, color, nivel de protección, espacio
estrecho) no producen errores (DP12 §2.1: «Ninguno bloquea la orden»). V-179 es la política opcional de DP12 §2.2.

### 8.13 Ortodoncia y servicios

**Regla:** R-88 · Apartado de Servicios.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-180 | Ortodoncia sin aparatos | P, S | Bloqueo | 422 › TRABAJO_VACIO | «El trabajo {n} de ortodoncia necesita al menos un aparato.» | R-86 |
| V-181 | Cantidad de un aparato o de un servicio | P, S | Bloqueo | 422 › CANTIDAD_INVALIDA | «Cantidad de «<concepto>»: escriba un número entero mayor que cero (1, 2, 3…).» | R-86, R-88 y R-222 |
| V-353 | Cantidad tecleada de una línea, de cualquier tipo de trabajo, mayor que el tope que fijó el laboratorio | P, S | Bloqueo | 422 › CANTIDAD_INVALIDA | «La cantidad máxima es {tope}.» | R-248 |
| V-182 | Servicio por arcada sin arcadas elegidas | P, S | Bloqueo | 422 › ARCADA_REQUERIDA | «Elija las arcadas de «{servicio}»: se cobra por arcada.» | R-88 |
| V-183 | Servicio por pieza sin dientes | P, S | Bloqueo | 422 › TRABAJO_SIN_DIENTES | «Marque los dientes de «{servicio}»: se cobra por pieza.» | R-88 |
| V-184 | Servicio sobre un trabajo existente sin describir ese trabajo | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Describa el trabajo sobre el que se hace «{servicio}».» | R-89 |
| V-185 | Ortodoncia sin aparatos en el catálogo | P, S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «Aún no hay aparatos de ortodoncia en el catálogo. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.» [C] «Por ahora el laboratorio no recibe pedidos de ortodoncia.» | R-05 y R-86 |

Nota: qué datos pide un servicio sobre un trabajo existente lo decidió David el 2026-10-05 (DEC-CAP-105): la orden y el
trabajo originales, si los hizo el laboratorio, o una descripción (R-89); V-184 pide la descripción. Los extras «por arcada» de
una guarda (modelo impreso, escaneo) se piden en Servicios y eligen sus arcadas de forma explícita (DP12 §2.1).

### 8.14 Elementos enviados, escaneo y archivos

**Regla:** R-132 · Lista cerrada por tipo de trabajo, con «Otro».

**Regla:** R-144 · Archivos en el alta y en el portal: se suben antes de enviar y nada se pierde.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-200 | Ningún elemento enviado, ni enlace ni archivo de escaneo | P, S | Bloqueo | 422 › ELEMENTO_REQUERIDO | «Marque al menos un elemento enviado. El enlace o el archivo de escaneo también cuentan.» | R-133 |
| V-201 | Elemento que no está en la lista del tipo | P, S | Bloqueo | 422 › ELEMENTO_NO_VALIDO | «{elemento} no está en la lista de elementos de {tipo}.» | R-132 |
| V-202 | «Otro» marcado sin texto | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba qué envió en «Otro».» | R-132 |
| V-203 | Tipo sin lista de elementos configurada | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «No hay lista de elementos enviados para {tipo}. Configúrela en el catálogo.» [C] V-007 | R-05 y R-132 |
| V-204 | Enlace de escaneo sin https, o con usuario, contraseña o puerto | P, S | Bloqueo | 422 › ENLACE_INVALIDO | «El enlace de escaneo debe empezar con https:// y no llevar usuario, contraseña ni puerto.» | R-149 |
| V-205 | Archivo de escaneo (STL, PLY o DICOM) de más de 70 MiB, o de más del límite menor que fijó el laboratorio (DEC-CAP-61) | P, S | Bloqueo | 413 · ARCHIVO_DEMASIADO_GRANDE | «{archivo} pesa {tamaño}. Un archivo de escaneo admite hasta {límite} MiB.» | R-145 |
| V-206 | Otro archivo por encima de su límite configurado | P, S | Bloqueo | 413 · ARCHIVO_DEMASIADO_GRANDE | «{archivo} pesa {tamaño}. El máximo para {tipo de archivo} es {límite}.» | R-144 |
| V-207 | Tipo de archivo no admitido | P, S | Bloqueo | 415 · TIPO_NO_ADMITIDO | «{archivo} no es de un tipo admitido. Se aceptan: {lista}.» | R-144 |
| V-208 | Contenido que no corresponde a su tipo | S | Bloqueo | 422 · CONTENIDO_NO_COINCIDE | «El contenido de {archivo} no corresponde a un archivo {tipo}. Revise que sea el archivo correcto.» | R-144 |
| V-209 | Archivo vacío | P, S | Bloqueo | 400 · DATOS_INVALIDOS | «{archivo} está vacío.» | R-144 |
| V-210 | Máximo de archivos por orden | S | Bloqueo | 409 · LIMITE_ARCHIVOS | «La orden ya tiene {máximo} archivos. Retire uno para subir otro.» | R-144 |
| V-211 | Nombre con «/» o «\\», o que empieza con punto | P, S | Bloqueo | 400 › NOMBRE_ARCHIVO_INVALIDO | «El nombre del archivo no puede llevar «/» ni «\\» ni empezar con punto.» | R-144 |
| V-212 | Enviar con archivos que fallaron o siguen subiendo | P | Bloqueo | — | «{n} archivo(s) no se subieron: {lista}. Vuelva a intentarlo o quítelos antes de enviar.» | R-144 |
| V-213 | Archivo igual a otro que ya está en la orden (misma huella) | S | Aviso | — | «{archivo} ya está en la orden: se subió el {fecha}.» | R-144 |
| V-214 | Retirar un archivo sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba el motivo para retirar el archivo.» | R-148 |
| V-315 | La clínica retira o restaura un archivo suyo cuando ya no puede editar su pedido (el laboratorio ya lo aceptó) | S (la pantalla no lo ofrece) | Bloqueo | 409 · PEDIDO_ACEPTADO | [C] «El laboratorio ya aceptó este pedido: ya no puede retirar ni restaurar {archivo}. Pídalo al laboratorio.» | R-148 |
| V-321 | Reclasificar la visibilidad de un archivo sin motivo o con más de 500 caracteres | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO o 400 › TEXTO_DEMASIADO_LARGO | «Escriba el motivo para cambiar la visibilidad de {archivo} (hasta 500 caracteres).» | R-147 |
| V-322 | Reclasificar desde el portal, o en el laboratorio sin `ordenes.gestionar` | S (la pantalla no lo ofrece) | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-147 |
| V-346 | Reemplazar un enlace de escaneo que ya no está vigente (lo retiraron o lo reemplazó otro) | S | Bloqueo | 409 · ENLACE_NO_VIGENTE | «El enlace que quiere reemplazar ya no está vigente. Revise los enlaces de la orden y vuelva a intentarlo.» | R-246 |
| V-347 | Cargar un enlace de escaneo cuando la orden ya tiene uno vigente | P | Aviso | — | «La orden ya tiene un enlace de escaneo vigente. El nuevo lo reemplazará y el anterior quedará en el historial. Para conservar los dos, marque «Agregar como enlace adicional».» | R-246 |
| V-338 | La clínica cambia los elementos enviados después de la recepción del trabajo | S | Bloqueo | 422 › ELEMENTOS_RECIBIDOS | [C] «El laboratorio ya recibió el trabajo. Para corregir lo que envió, pídalo al laboratorio.» | R-135 |
| V-339 | El laboratorio corrige los elementos enviados después de la recepción sin decir quién lo pidió, por qué canal o sin la nota de 1 a 500 (`order_sent_item_corrections`, §5.10) | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Indique quién pidió corregir los elementos enviados, por qué canal y una nota.» | R-135 |
| V-340 | Quien pide la corrección no es el dentista de la orden, el administrador de la clínica ni una cuenta de personal de esa clínica con acceso a la orden | S | Bloqueo | 422 › SOLICITANTE_NO_VALIDO | «{persona} no puede pedir esta corrección: la pide el dentista de la orden, el administrador de la clínica o el personal de la clínica que tiene acceso a la orden.» | R-135 |

Notas: V-205 a V-210 y V-211 conservan los códigos y las reglas vigentes de Inovatech, con mensajes en español claro
( y `:38-56`). V-213 es la propuesta de sobre la huella
`sha256` que Inovatech ya guarda. V-214 conserva el motivo de retiro de Inovatech
(`migrations/019_base_modulos.sql`, `withdraw_reason` de 1 a 500). V-315 aplica DEC-CAP-90 (la clínica retira los
suyos mientras puede editar su pedido; después lo pide al laboratorio) con el código que ya usa R-174; que también
valga para restaurar es (R-148). V-346 y V-347 son el detalle de DEC-CAP-85
(R-246). V-321 y V-322 aplican la decisión de David (2026-10-05, CLI-03): reclasifica solo el laboratorio, con motivo
de 1 a 500; el permiso es. V-338 a V-340 aplican DEC-CAP-94
(decidida por David el 2026-10-05); antes de la aceptación, la clínica edita su propio pedido (R-173), salvo los
elementos enviados una vez registrada la recepción: manda la regla más específica. Que el administrador de la
clínica también pida la corrección y que el personal designado sean las cuentas de personal de la clínica con acceso a
la orden son (R-135).

### 8.15 Duplicados

**Regla:** R-209 · Qué es un duplicado y cuándo se revisa.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-220 | Duplicado, visto desde el laboratorio | S (P lo anticipa con la vista previa) | Bloqueo | 409 · DUPLICADO | [L] «No se puede guardar: ya existe la orden {folio} del {fecha de captura}, {estado}, capturada por {quién} ({canal}), con el mismo dentista, paciente, tipo de trabajo y {dientes, conceptos o arcada}. El laboratorio no admite dos órdenes iguales en {ventana}.» Acciones: «Ver la orden {folio}» y, si es una repetición, «Crear como repetición de {folio}». | R-209 |
| V-221 | Duplicado, visto desde el portal, de una orden que el usuario puede ver | S | Bloqueo | 409 · DUPLICADO | [C] «No se puede enviar: ya tiene el pedido {folio} del {fecha} para {paciente}, con el mismo tipo de trabajo y {dientes o conceptos}. Si es otro trabajo, revise los dientes o los conceptos; si es una repetición, pídala al laboratorio.» | R-209 y R-223 |
| V-222 | Duplicado, visto desde el portal, de una orden que el usuario no puede ver | S | Bloqueo | 409 · DUPLICADO | [C] «No se puede enviar: el laboratorio ya tiene un pedido igual para este paciente en {ventana}. Comuníquese con el laboratorio.» | R-209 y R-223 |
| V-223 | Ventana de duplicados sin configurar | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «Falta configurar la ventana de duplicados en el laboratorio.» [C] V-007 | R-05 y R-209 |
| V-224 | «Duplicar orden» produce una copia igual a la original | P | Aviso | — | «Esta copia es igual a la orden {folio}. Cambie el paciente, los dientes o los conceptos antes de enviarla; si no, no se podrá guardar.» | R-209 y R-212b |

### 8.16 Pruebas

**Regla:** R-136 · Catálogo de pruebas por tipo y subtipo.

**Regla:** R-138 · Una tras otra o en paralelo.

**Regla:** R-140 · Quién decide y quién captura el veredicto.

**Regla:** R-142 · Pruebas, fecha y estado de la orden.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-230 | Prueba que no está en el catálogo del tipo o subtipo | P, S | Bloqueo | 422 › PRUEBA_NO_VALIDA | «{prueba} no está en el catálogo de pruebas de {tipo y subtipo}.» con «tipo y subtipo» escrito «Fija · Corona» (decisión 26 de cierre) | R-136 |
| V-231 | Catálogo de pruebas sin configurar para el tipo (al agregar una prueba) | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «No hay catálogo de pruebas para {tipo}. Quien administra el catálogo puede crearlo.» [C] V-007 | R-05 y R-136 |
| V-232 | Retirada por decisión de David (2026-10-05, DEC-CAP-107): no hay espera obligatoria entre pruebas y el plan no marca «espera a la anterior». No se valida nada | — | — | — | — | R-138 |
| V-233 | Pedir ajuste sin nota | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba qué hay que ajustar.» | R-138 |
| V-234 | Aprobar o pedir ajuste sin ser el dentista solicitante (el laboratorio solo registra la respuesta de un dentista sin cuenta activa en el portal: V-335) | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-140 |
| V-235 | Cambio de estado de una prueba que ya no aplica | S | Bloqueo | 409 · TRANSICION_INVALIDA | «La prueba ya está {estado}: no se puede {acción}. Actualice la pantalla.» (texto tal como está, decisión 26 de cierre) | R-138 |
| V-236 | Prueba en una orden cerrada | S | Bloqueo | 409 · ORDEN_CERRADA | V-013 | R-185 |
| V-331 | «Otro» en el plan de pruebas cuando el laboratorio no lo admite | P, S | Bloqueo | 422 › OTRO_NO_ADMITIDO | «El laboratorio no admite «Otro» en las pruebas. Elija una prueba de su catálogo.» | R-136 |
| V-332 | «Otro» en el plan de pruebas sin la política configurada | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «Falta configurar si las pruebas admiten «Otro».» [C] V-007 | R-05 y R-136 |
| V-333 | «Otro» de pruebas sin texto | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba qué prueba es en «Otro».» | R-136 |
| V-334 | Más pruebas en el plan de un trabajo que el máximo configurado (sin contar las canceladas) | P, S | Bloqueo | 422 › LIMITE_PRUEBAS | «El trabajo {n} admite hasta {máximo} pruebas en su plan. Quite una para agregar otra.» | R-136 |
| V-335 | El laboratorio registra la respuesta de un dentista que tiene cuenta activa en el portal | S | Bloqueo | 422 › DENTISTA_CON_PORTAL | [L] «{dentista} tiene cuenta en el portal: solo él puede aprobar o pedir ajuste de sus pruebas.» | R-140 |
| V-336 | Registrar la respuesta de un dentista sin portal sin decir por qué canal respondió | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Elija por qué canal respondió {dentista}.» | R-139 y R-140 |
| V-337 | Terminar o entregar un trabajo con una prueba abierta, sin motivo | P, S | Aviso con motivo | 422 › AVISO_SIN_MOTIVO | «{n} prueba(s) de este trabajo siguen abiertas: {lista}. Escriba el motivo para continuar.» | R-142 |

Nota: V-234 conserva la regla vigente de Inovatech (ACC-06: el dentista relacionado aprueba o pide ajustes). David decidió el 2026-10-05 (DEC-CAP-47) que el laboratorio
registra el veredicto solo de un dentista sin cuenta activa en el portal (V-335 y V-336); por un dentista con cuenta,
solo él responde. V-337 aplica la confirmación con motivo al terminar o entregar; la pide Producción (§14.3). V-331 a
V-334 aplican DEC-CAP-91. V-232 quedó retirada (DEC-CAP-107).

### 8.17 Aceptación, edición, cancelación, archivo y orden cerrada

**Regla:** R-171 · Qué exige aceptar.

**Regla:** R-172 · Editar crea una versión; nunca sobrescribe.

**Regla:** R-191 · Cancelar es un hecho con motivo, nunca un borrado.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-250 | Aceptar sin permiso | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-171 |
| V-251 | Aceptar una orden ya aceptada | S | Bloqueo | 409 · YA_APROBADA | V-019 | R-171 |
| V-252 | Aceptación incompleta | S (P muestra la lista antes) | Bloqueo | 409 · ACEPTACION_INCOMPLETA | «Falta resolver {n} punto(s) antes de aceptar:» y un renglón por punto con su sub-código y su mensaje: PRECIOS_PENDIENTES (V-080, V-092, V-153 y V-155, con la celda en el detalle); URGENCIA_SIN_PORCENTAJE (V-087); COMPROMISO_REQUERIDO (V-053); DATO_REQUERIDO (V-112, V-253); SOLICITUD_ABIERTA: «Hay una solicitud de cambio abierta de {quién}, del {fecha}. Respóndala antes de aceptar.»; COTIZACION_DESACTUALIZADA: «La cotización guardada ya no corresponde a la orden: cambió {qué}. Guarde la cotización otra vez.»; [L sin economía] «La cotización guardada ya no corresponde a la orden: cambió {qué}. Pida a quien ve importes que la guarde otra vez.» (R-113; DEC-CAP-76); ELEMENTO_REQUERIDO: «La orden no tiene ningún elemento enviado, enlace ni archivo de escaneo.» (V-200); DENTISTA_NO_VINCULADO: «{dentista} ya no está vinculado o activo con {cliente}. Cambie el dentista solicitante o reactive el vínculo.» (DP20); DESCUENTO_MAYOR_QUE_LINEA (V-083). El duplicado no es un sub-código: responde 409 DUPLICADO (V-220). Un aviso sin motivo tampoco: el guardado que lo crea ya se rechaza con 422 › AVISO_SIN_MOTIVO (R-219), así que una orden enviada no lo trae | R-171 |
| V-253 | Dato que el concepto declara obligatorio para aceptar | S | Bloqueo | 409 · ACEPTACION_INCOMPLETA › DATO_REQUERIDO | «Falta {dato} en el trabajo {n} ({concepto}).» | R-171 |
| V-254 | Cliente bloqueado por su estado | S | Bloqueo | 409 · CLIENTE_BLOQUEADO | [L] «{cliente} está {estado}: la política del laboratorio no permite aceptar sus órdenes.» | R-171 |
| V-255 | Cliente con cargos vencidos, si la política lo bloquea | S | Bloqueo | 409 · CLIENTE_CON_VENCIDO | [L] «{cliente} tiene cargos vencidos y la política del laboratorio bloquea nuevas aceptaciones.» | R-171 |
| V-256 | Devolver para corrección sin observaciones | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba qué debe corregir la clínica.» | R-171 |
| V-316 | Devolver señalando un trabajo que no es de la orden | S | Bloqueo | 422 › TRABAJO_AJENO | «El trabajo elegido no es de la orden {folio}.» | R-169 |
| V-257 | Editar o aceptar con la revisión vieja | S | Bloqueo | 409 · REVISION_CAMBIO | V-008 | R-172 |
| V-258 | Guardar una edición sin cambios | S | Bloqueo | 422 · SIN_CAMBIOS | V-020 | R-172 |
| V-259 | Vaciar un campo obligatorio | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «{campo} es obligatorio: no se puede dejar vacío.» | R-172 |
| V-260 | Edición del laboratorio después de aceptar, sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba el motivo del cambio.» | R-172 |
| V-261 | Edición desde el portal de un pedido ya aceptado | S | Bloqueo | 409 · PEDIDO_ACEPTADO | [C] «El laboratorio ya aceptó este pedido. Para cambiarlo o cancelarlo, use "Solicitar un cambio o la cancelación": el laboratorio decidirá.» | R-172 y R-174 |
| V-262 | Cambio que altera el precio después de pasar a producción | S | Bloqueo | 409 · PRECIO_CONGELADO | V-016 | R-117 y R-172 |
| V-263 | Cambio que altera un trabajo en producción sin un paso no iniciado al que aplicarlo (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05) | S | Bloqueo | 409 · CAMBIO_PRODUCTIVO_PENDIENTE | V-018 | R-172 |
| V-264 | Cancelar sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba el motivo de la cancelación.» | R-191 |
| V-265 | Cancelar en un estado o con un rol que no lo permite | S | Bloqueo | 409 · TRANSICION_INVALIDA o 403 · NO_AUTORIZADO | «La orden está {estado}: no se puede cancelar.» o V-003 | R-192 |
| V-348 | Cancelar una orden terminada, por cualquier camino: el laboratorio la cancela; la clínica retira el pedido o solicita la cancelación; el laboratorio aplica una solicitud de cancelación; o se cancela un trabajo suelto de esa orden (Decisión de David, 2026-10-05: «Una orden terminada NO se cancela») | P, S | Bloqueo | 409 · ORDEN_TERMINADA | «La orden {folio} ya está terminada: no se cancela, ni completa ni por trabajos.» | R-192 y R-195 |
| V-266 | Descancelar, reabrir o corregir un estado sin el permiso `ordenes.administrar` (administrador de órdenes; DEC-CAP-101) | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-197 |
| V-267 | Descancelar, reabrir o corregir un estado sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba el motivo para {descancelar, reabrir o corregir el estado}.» | R-197 |
| V-268 | Descancelar, reabrir o corregir el estado de una orden terminada | S | Bloqueo | 409 · ORDEN_TERMINADA | «La orden ya está terminada: no se puede {descancelar, reabrir o corregir el estado}.» | R-197 |
| V-269 | Archivar desde el portal un pedido que el laboratorio ya aprobó (también si después se canceló) | S | Bloqueo | 409 · PEDIDO_ACEPTADO | [C] «El laboratorio ya aceptó este pedido: desde el portal ya no se puede archivar.» | R-201 |
| V-270 | Escribir en una orden cerrada (edición, archivo adjunto, reclasificación de un archivo, prueba, nota, mensaje) | S | Bloqueo | 409 · ORDEN_CERRADA | V-013 | R-185 |
| V-271 | Corregir y reenviar un pedido devuelto sin motivo | P, S | Bloqueo | 422 › MOTIVO_REQUERIDO | «Escriba qué corrigió (hasta 500 caracteres).» | R-169 |

Notas: V-252 aplica R-171. V-254 y V-255 conservan las reglas vigentes de Inovatech (
y `:212`; interfaz con cobranza). Quién cancela y hasta cuándo lo fija la tabla de R-192, decidida por David
(2026-10-04, DEC-CAP-37): V-265 la aplica. V-348 aplica la regla de David del 2026-10-05 («Una orden terminada NO se
cancela»): en una orden terminada responde 409 ORDEN_TERMINADA, antes que V-265, sea quien sea el que cancela y por el
camino que sea; la entregada sigue con V-265. V-252 reemplaza el código de primer nivel PRECIOS_PENDIENTES por un sub-código: las pruebas de Inovatech que lo esperan
como código de primer nivel deben cambiar, o se conserva como primer nivel cuando es el único punto. V-316 aplica
DEC-CAP-49 b (la devolución señala trabajos de la orden) y reutiliza el sub-código TRABAJO_AJENO de V-282.

### 8.18 Repetición, caso agrupado y presupuesto

**Regla:** R-202 · La repetición es una orden nueva ligada a la original; la inicia el laboratorio.

**Regla:** R-205 · Retrabajo, repetición y duplicado son cosas distintas.

**Regla:** R-208 · Agrupar órdenes del mismo paciente.

**Regla:** R-166 · Convertir el presupuesto en pedido.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-280 | Repetición pedida desde el portal | S (el portal no ofrece la acción) | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-202 |
| V-281 | Repetición sin orden original | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Elija la orden original que se repite.» | R-202 |
| V-282 | Trabajo repetido que no es de la original | P, S | Bloqueo | 422 › TRABAJO_AJENO | «El trabajo elegido no es de la orden {folio}.» | R-202 |
| V-351 | Repetición de un trabajo que aún no se entrega | P, S | Bloqueo | 409 · TRANSICION_INVALIDA | «El trabajo {n} de la orden {folio} aún no se entrega: rehacerlo es un retrabajo de Producción, no una repetición.» | R-205 |
| V-352 | Repetición de una orden cancelada | P, S | Bloqueo | 409 · TRANSICION_INVALIDA | «La orden {folio} está cancelada: no se puede repetir.» | R-205 |
| V-283 | Repetición sin motivo de catálogo | P, S | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba el motivo de la repetición.» (decisión 20 de cierre, David 2026-10-21) | R-202 |
| V-284 | Motivos de repetición o su regla de cobro sin configurar | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «Falta configurar los motivos de repetición y su regla de cobro.» | R-05 y R-202 |
| V-285 | Agrupar una orden de otro paciente | P, S | Bloqueo | 422 › PACIENTE_DISTINTO | «La orden {folio} es de otro paciente ({paciente}). Un caso junta órdenes del mismo paciente.» | R-208 |
| V-286 | Agrupar una orden de otro cliente | P, S | Bloqueo | 422 › CLIENTE_DISTINTO | «La orden {folio} es de otro cliente.» | R-208 |
| V-287 | Cancelar una orden que está en un caso | P | Aviso | — | «Esta orden es parte de un caso con {n} órdenes más. Cancelarla no toca las demás.» | R-191 y R-208; sale también en el portal cuando la clínica pide cancelar una orden que es parte de un caso (decisión 44 de cierre, David 2026-10-21); con n = 1: «1 orden más» (decisión 16, listas y concordancia); en el portal sale también al pedir la cancelación de una orden aprobada (decisión 44) |
| V-288 | Convertir un presupuesto sin permiso para crear pedidos | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-166 |
| V-289 | Presupuesto cambiado mientras la clínica lo revisaba | S | Bloqueo | 409 · REVISION_CAMBIO | [C] «El laboratorio cambió este presupuesto mientras lo revisaba. Revise la versión nueva antes de convertirlo.» | R-166 |
| V-290 | Presupuesto que ya se convirtió | S | Bloqueo | 409 · TRANSICION_INVALIDA | [C] «Este presupuesto ya se convirtió en el pedido {folio}.» | R-166 |
| V-310 | Ver, convertir o imprimir un presupuesto el personal o un dentista de la clínica con la casilla «Mis dentistas ven los precios» apagada | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-231 |
| V-311 | Convertir un presupuesto vencido | S | Bloqueo | 409 · TRANSICION_INVALIDA | [C] «Este presupuesto venció el {fecha}. Pida al laboratorio uno nuevo.» [L] «El presupuesto {folio} venció el {fecha}: ya no se convierte.» | R-165 y R-166 |
| V-312 | Publicar un presupuesto sin vigencia configurada | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «Falta configurar la vigencia de los presupuestos.» | R-05 y R-165 |
| V-291 | Duplicado al convertir | S | Bloqueo | 409 · DUPLICADO | V-221 o V-222 | R-166 y R-209 |
| V-292 | Datos del pedido que faltan al convertir (por ejemplo, ningún elemento enviado) | P, S | Bloqueo | 422 · DATOS_INVALIDOS | Mensajes de cada campo (por ejemplo, V-200); sin ningún elemento enviado, el campo lleva el subcódigo `ELEMENTO_REQUERIDO` (decisión 25 de cierre, David 2026-10-21) | R-166 |

Notas: CLIENTE_DISTINTO ya existe en Inovatech con 422.
V-287 aplica la propuesta de («toda cancelación dice qué trabajos afecta»). DEC-CAP-48 (Decisión de David,
2026-10-05): solo se repite un trabajo entregado (V-351), una orden cancelada no se repite (V-352) y la repetición puede
cambiar de dentista dentro del mismo cliente (V-043).

### 8.19 Exportación a exocad

**Regla:** R-153 · Mapeo de la captura a exocad: solo lo que tiene equivalencia.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-300 | Concepto sin equivalencia en exocad | S | Bloqueo | 409 · CONFIGURACION_PENDIENTE | [L] «{concepto} no tiene equivalencia en exocad. Quien administra el catálogo puede registrarla.» | R-153 |
| V-301 | Orden sin trabajos que se puedan exportar | S | Bloqueo | 409 · EXPORTACION_NO_DISPONIBLE | «Esta orden no tiene trabajos que se puedan exportar a exocad.» | R-153 |
| V-302 | Exportar sin lectura del detalle clínico o sin el permiso de exportación `ordenes.exportar` (DEC-CAP-45; A10, nombre propuesto) | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 | R-150 |
| V-303 | **Retirada por decisión de David (2026-10-05, DEC-CAP-108).** Era el aviso por un puente posterior antes de confirmar la regla de conectores; antes de confirmarla las estructuras no se exportan (R-154), así que no hay aviso que dar | S | — | — | — | R-153 |

### 8.20 Pruebas de las validaciones (insumo de §11)

Cada prueba cambia una sola cosa de un caso de Vértice (los precios son inventados). Con el catálogo de Vértice cargado
como ejemplo y la configuración que cada prueba necesita, también marcada «(ejemplo)».

| Prueba | Variante | Resultado esperado | V |
|---|---|---|---|
| A-01 | Los 70 casos capturados tal como vienen, con la ventana de duplicados configurada | 0 bloqueos por duplicado; 016/017 y 049/050 no cuentan (CASO-064 se bloquea por otra razón: A-14) | V-220 |
| A-02 | CASO-001 capturado otra vez, con el paciente sin acentos y en minúsculas, dentro de la ventana | 409 DUPLICADO con el folio de CASO-001 | V-220 |
| A-03 | P1: un material sin precio en CASO-004 | Se guarda con «Sin precio»; aceptar da 409 ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES | V-080 |
| A-04 | P2: CASO-007 sin % de urgencia | Aceptar da 409 ACEPTACION_INCOMPLETA › URGENCIA_SIN_PORCENTAJE; con 30 %, se acepta | V-087 |
| A-05 | P3: CASO-063 sin la variante de la prótesis inferior | 422 › CAMPO_OBLIGATORIO (no se copia la superior) | V-151 |
| A-06 | P4: CASO-010 con el 14 ausente y una corona | 422 › ESTADO_PAPEL_IMPOSIBLE (antes la calculadora lo dejaba sin cobrar: cambia, ver DEC-CAP-24) | V-104 |
| A-07 | P5: una barra con «Ambas» | Un trabajo con las dos arcadas, cobrado una vez por arcada, con el aviso de dos barras | V-175 |
| A-08 | P7: CASO-069 con un descuento de 1,500 sobre su línea | 422 › DESCUENTO_MAYOR_QUE_LINEA | V-083 |
| A-09 | P10: guía quirúrgica en un trabajo de ortodoncia | 422 › CONCEPTO_DE_OTRO_TIPO | V-073 |
| A-10 | CASO-024 (guía quirúrgica sin dientes) capturado como Fija | 422 › TRABAJO_SIN_DIENTES con la indicación de usar Servicios; en Servicios se guarda | V-140 |
| A-11 | CASO-019 (16 y 17 para reponer, sin ganchos) | Superior, unilateral, 1 a 3 piezas; con «diseño bilateral», bilateral hasta 3 | V-155 a V-161 |
| A-12 | CASO-022 | Inferior, bilateral, 4 a 7 piezas | V-155 |
| A-13 | CASO-025 (11 a 17 y 21 a 25 para reponer, gancho en el 26) | Superior, bilateral, 12 piezas; celda provisional «4 o más»; sin sugerencia de total | V-158 |
| A-14 | CASO-064 (compromiso anterior a la entrada) | 422 › COMPROMISO_ANTES_DE_RECEPCION: se bloquea (DEC-CAP-99, aprobada) | V-055 |
| A-15 | CASO-029 (corona definitiva y provisional en los mismos dientes) | Se guarda con dos trabajos (definitiva y provisional), cada uno con su línea y su material; V-111 no salta | V-111 |
| A-16 | CASO-050 (esquelético sin conector mayor) | Se guarda; bloquea la aceptación solo si el concepto declara el conector obligatorio (ORD-01) | V-253 |
| A-17 | Una guarda de Vértice en una arcada que su concepto no admite (arcadas configuradas como ejemplo) | 422 › ARCADA_NO_ADMITIDA | V-171 |
| A-18 | Un texto de 301 caracteres en el paciente | 400 › TEXTO_DEMASIADO_LARGO; nada se guarda ni se recorta | V-030 |
| A-19 | Un pedido del portal hecho por el personal de la clínica | La respuesta no trae ningún importe; la pantalla no muestra precios | R-20 |

### 8.21 Chat de la orden

**Regla:** R-238 · Chat de la orden: un hilo entre la clínica o el dentista independiente y el laboratorio.

**Regla:** R-239 · Mensajes de solo alta, con autor de la sesión y hasta 2,000 caracteres.

| V | Qué se valida | Dónde | Tipo | HTTP · código | Mensaje exacto | Regla |
|---|---|---|---|---|---|---|
| V-341 | Mensaje vacío o solo con espacios | P, S, B | Bloqueo | 422 › CAMPO_OBLIGATORIO | «Escriba el mensaje.» | R-239 y R-221 |
| V-342 | Mensaje de más de 2,000 caracteres | P, S, B | Bloqueo | 400 › TEXTO_DEMASIADO_LARGO | «El mensaje admite hasta 2,000 caracteres; lleva {actual}. Acórtelo para enviarlo.» | R-239 y R-220 |
| V-343 | Escribir en el chat de un borrador | S (la pantalla no muestra el chat) | Bloqueo | 409 · TRANSICION_INVALIDA | V-012 | R-238 |
| V-344 | Leer o escribir el chat de una orden que el usuario no alcanza | S | Bloqueo | 403 · NO_AUTORIZADO | V-003 (no dice si la orden existe) | R-12 y R-238 |
| V-345 | Editar o borrar un mensaje | B (no hay comando) | Bloqueo | — | Sin mensaje: la pantalla no ofrece la acción y la base rechaza UPDATE y DELETE | R-239 |

Notas: escribir en una orden entregada o cancelada es V-270 (409 `ORDEN_CERRADA`). El contador «{actual} / 2,000» está
siempre visible en la caja del mensaje. Las validaciones del chat aplican DEC-CAP-44 (decidida por David el
2026-10-05).

## 9. Estados y transiciones

### 9.1 Principios

- Regla R-179 · El estado se deriva de registros.
- Regla R-180 · Un nombre por estado y por audiencia, también en el portal.
- Regla R-181 · Transiciones declaradas una vez y repetidas en la base.

### 9.2 Estados de la orden

| Código | El laboratorio ve | La clínica ve | Significa |
|---|---|---|---|
| `borrador` | Borrador (solo los suyos) | Borrador (solo los suyos) | captura guardada que la otra parte no ve |
| `presupuesto` | Presupuesto · lo ve la clínica | Presupuesto del laboratorio | propuesta con cotización que la clínica puede convertir |
| `en_revision` | Por aceptar | Enviado · en revisión del laboratorio | el laboratorio aún no acepta |
| `devuelta` | Devuelta para corrección | Devuelto · corrige y reenvía, si capturó la clínica; si capturó el laboratorio, «En corrección del laboratorio» (sin las observaciones internas) | quien capturó debe corregir |
| `aceptada` | Aceptada · por pasar a producción | Aceptado por el laboratorio | el laboratorio se comprometió; aún no hay producción |
| `en_produccion` | En producción | En producción | al menos un trabajo en producción y no todo terminado |
| `terminada` | Terminada · lista para entregar | Terminada · lista para entrega | todos los trabajos liberados por Calidad y en Entrega |
| `entregada` | Entregada | Entregada | entrega registrada de todos los trabajos |
| `cancelada` | Cancelada | Cancelada | cancelación vigente |

Un borrador descartado no es un estado de la orden: queda en la papelera de su autor, fuera de toda lista, hasta que lo
restaura (§4.8).

El indicador «Esperando la aprobación de la clínica» se retiró con R-230 (decisión de David, 2026-11-09, CAP-12): el pedido enviado por la
clínica llega directo a «Por aceptar». El indicador «Importe por aprobar en la clínica» se retiró por decisión de David
(2026-10-05): solo el laboratorio aprueba cargos.

- Regla R-182 · Cómo se deriva el estado de la orden.
- Regla R-183 · Lo que no es estado se muestra como indicador.

### 9.3 Estados de cada trabajo

| Código | Nombre | Se deriva de |
|---|---|---|
| `por_aceptar` | Por aceptar | trabajo vigente de una orden por aceptar |
| `requiere_correccion` | Requiere corrección | orden devuelta |
| `aceptado` | Aceptado | orden aceptada; el trabajo aún no tiene unidad |
| `en_produccion` | En producción | su unidad está en el flujo |
| `terminado` | Terminado | su unidad está lista (liberada por Calidad) |
| `entregado` | Entregado | su unidad se entregó |
| `retirado` | Retirado de la orden | se retiró con motivo |
| `cancelado` | Cancelado | la orden está cancelada, o el trabajo se canceló con motivo y la orden conserva otro vigente (R-192) |

- Regla R-184 · Cada trabajo muestra su estado y su fecha.

### 9.4 Cómo encaja con `order_admin`, `order_reviews` y el estado derivado de Inovatech

| Registro de Inovatech | En esta SPEC |
|---|---|
| `order_admin.review_status` | se conserva: alimenta `en_revision`, `devuelta` y `aceptada`. §5.3 agrega `borrador`; con `published_at` distingue el presupuesto (R-163 y R-165) |
| `order_admin.approved_at`, `approved_by` | siguen marcando la aceptación, junto con `order_reviews`, y el CHECK se conserva, pero ya no fijan el importe: eso lo marca la columna nueva `order_admin.frozen_at` (§5.8). Reabrir la revisión (T18) los vacía solo junto con un registro de reapertura |
| `order_admin.amount`, `amount_source`, `price_list_id`, `discount_pct` | el precio de toda la orden se congela en el único paso a producción, siempre de la orden completa (CAP-03; DP22; DEC-CAP-36; R-117). Cancelar lo vacía y descancelar lo repone (R-191) |
| `order_admin.incorporation_status` | se conserva: alimenta `aceptada`, `en_produccion` y `terminada` |
| `order_admin.committed_due_date`, `priority` | la fecha compromiso pasa a ser por trabajo (`work_admin`, R-127) y `order_admin.committed_due_date` queda como la más tardía de los trabajos (§5.9). La urgencia es otro dato, por trabajo y sin valor por defecto (`work_versions.urgency_requested` y `work_admin.urgency_pct`, C11, R-130). `priority` **no cambia**: sigue siendo la prioridad de Producción, con su `DEFAULT 'normal'`. Un trabajo urgente pasa antes que cualquier trabajo normal: su urgencia viaja con su UP y Producción ordena la fila (R-234; DEC-CAP-84) |
| `order_admin.delivered_at` | se conserva: alimenta `entregada` |
| `order_reviews` | aceptación con la versión aceptada, la cotización mostrada y la respuesta a la fecha deseada: una sola si la orden tiene un solo trabajo, una fila por trabajo en `order_review_works` si tiene fechas deseadas por trabajo (R-170; DEC-CAP-95). La reapertura y la anulación de una devolución van en `order_reviews` con su propio resultado (R-170), y la descancelación en `order_state_changes` (R-191); la derivación las aplica |
| `order_events` | cada evento dice si lo ve la clínica (R-215) |
| `ESTADO_GENERAL_SQL` | se extiende con R-182 y los nombres de §9.2 |

- Regla R-118 · Aceptar y congelar son dos registros distintos.

**Adiciones que piden los estados y los flujos.** Se proponen en prosa; §5 decide tablas y columnas. La última columna
dice dónde las recoge §5.

| # | Qué hace falta | Propuesta | En §5 |
|---|---|---|---|
| 1 | Fase de la solicitud: borrador, presupuesto, enviada | El envío y el evento de recepción ocurren al enviar o registrar, no al guardar un borrador; la demanda de material, al aceptar (DEC-CAP-38). Un borrador privado no consume folio (Decisión de David, 2026-10-05, DEC-CAP-79) | R-35, R-163 y R-165: `review_status = 'borrador'` y `published_at`; el folio se asigna una vez, al dejar de ser privada |
| 2 | Cotización guardada por versión, la que ve la clínica | Versiones de cotización inmutables; la última guardada es la que ve la clínica y la que se congela (R-113 y R-117); en el portal, la que acepta quien ve precios al guardar o enviar (R-233) | R-113, R-114 y R-233 |
| 3 | Aceptación separada del congelamiento | Versión aceptada y cotización mostrada en `order_reviews`; congelamiento de toda la orden en el primer paso a producción (`order_admin.frozen_at`) | R-117 y R-170 |
| 4 | Cancelación y descancelación | Registro de solo alta con motivo de catálogo, texto, lado, actor y orden relacionada | R-191 (`order_state_changes`, con motivo de catálogo, lado y orden relacionada) |
| 5 | Correcciones de estado | Registros de solo alta de reapertura y de corrección, con motivo y administrador | R-170 (`order_reviews` con `aceptacion_anulada` y `devolucion_anulada`; `guard_order_admin` admite volver a `en_revision` solo con ese registro) y R-191 (descancelación) |
| 6 | Archivo por actor | Registro por usuario y orden (archivar, restaurar), sin efecto en la orden | R-200 |
| 7 | Solicitudes de cambio | Solicitud de la clínica (de cambio o de cancelación) y respuesta del laboratorio: una fila con revisión y transiciones declaradas, repetidas por disparador; su historia queda en eventos de la orden | R-174 (`order_change_requests`, `request_kind`: cambio o cancelación) |
| 8 | Repetición | Vínculo de la orden nueva con la orden y los trabajos originales, el motivo y, si existe, la no conformidad o el retrabajo | R-202 |
| 9 | Agrupador de órdenes | Caso y pertenencias de solo alta | R-208 |
| 10 | Historia visible para la clínica | Cada tipo de evento declara si lo ve la clínica (R-215); el portal filtra por esa marca y por el rol | R-172 (`portal_audience`); la lista de eventos es la de §9.8 |
| 11 | Avisos a usuarios del portal | Audiencia por cliente y contexto del portal | §5.14 (cambio que se pide al núcleo de Avisos) |
| 12 | Administrador de órdenes | Permiso `ordenes.administrar` | §3.4 (L10) y §3.6 (A5) |
| 13 | Personal de la clínica | Tipo de contexto nuevo, sin economía (§3.6, A1) | R-25 (`clinic_staff`) |
| 14 | Catálogos de motivos | Motivos de cancelación, de repetición (cada uno con su causa: DEC-CAP-48 g; su trato de cobro va en el ámbito, no en el catálogo) y de corrección de estado; sin valores en el código | R-08 (`motivos_cancelacion`, `motivos_repeticion`, `motivos_correccion_estado`); el trato de cobro de la repetición, en el ámbito `ordenes.repeticion` (R-05, R-08 y R-199) |
| 15 | Ventana de duplicados | Ámbito nuevo en `settings_versions`, sin valor por defecto | R-05 (`ordenes.duplicados`) |
| 16 | Restaurar un archivo retirado | Retiro y restauración de solo alta (DEC-CAP-74, aprobada por David el 2026-10-05); reclasificar la visibilidad de un archivo, viejo o nuevo, con motivo, en un registro de solo alta (CLI-03, decidida por David el 2026-10-05) | R-144 y R-147 (`attachment_withdrawals`; `attachment_visibility_changes`) |
| 17 | Escaneos de 70 MiB (73,400,320 bytes) | Subir el tope para escaneos | R-05 y R-144 (`archivos.politica`) |
| 18 | Exportaciones a exocad | Registro de cada exportación con su versión | R-150 (`order_exports`) |

### 9.5 Orden cerrada y tabla de transiciones

- Regla R-185 · En una orden cerrada no se hace nada.
- Regla R-186 · Transiciones permitidas.

| # | Desde | Hacia | Comando | Quién · permiso | Motivo | Dinero | Producción e inventario | Evento | Estado de la regla |
|---|---|---|---|---|---|---|---|---|---|
| T01 | — | Borrador | guardar borrador | captura (contexto de captura) · usuario del portal que crea pedidos | no | portal: quien ve precios acepta el costo que vio (R-233) | — | ninguno en la historia; auditoría `borrador_captura_guardado` (decisión de David, 2026-10-21) | propuesta |
| T02 | Borrador | papelera del autor | descartar | su autor | no | — | — | `borrador_descartado` | propuesta (C16) |
| T03 | papelera del autor | Borrador | restaurar | su autor | no | — | — | `borrador_restaurado` | propuesta (C16) |
| T04 | —, Borrador | Presupuesto | publicar presupuesto | captura con economía | no | cotización guardada; la ven con importes el administrador de la clínica y, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas (R-231) | — | `presupuesto_publicado` | C13 |
| T05 | —, Borrador | Por aceptar | enviar pedido · registrar orden | usuario del portal que crea pedidos · captura | no | portal: quien ve precios acepta el costo que vio, que queda como la cotización inicial (R-233); si envía el personal o un dentista de la clínica con la casilla apagada, sin precio visible; laboratorio: cotización guardada | sin demanda de material: nace al aceptar (R-178; DEC-CAP-38) | `pedido_enviado` · `orden_registrada` | C13 |
| T06 | —, Borrador | Aceptada | registrar y aceptar | captura con `ordenes.revisar` | no | cotización guardada; no se congela | demanda de material al aceptar (evento de negocio `orden_enviada`; R-178; DEC-CAP-38) | `orden_registrada` y `pedido_aceptado` | C13, DP22 |
| T07 | Presupuesto | Por aceptar | convertir en pedido | quien ve el presupuesto y además crea pedidos (R-231, R-26) · laboratorio en su nombre | no | sin cambios, conserva la cotización; con cambios, quien ve precios acepta los recalculados (R-167, R-233); si no, el precio se oculta | sin demanda de material: nace al aceptar (R-178; DEC-CAP-38) | `presupuesto_convertido` | C13 |
| T08 | Por aceptar | Devuelta | devolver | revisor (`ordenes.revisar`) | observaciones, 1 a 4,000 | — | — | `pedido_devuelto` | propuesta |
| T09 | Devuelta | Por aceptar | corregir y reenviar | quien capturó, en su contexto | sí, hasta 500 (DP25) | si corrige quien ve precios, ve los recalculados y los acepta al reenviar (R-173, R-233); si corrige el personal o un dentista de la clínica, el precio se oculta a la clínica hasta que el laboratorio guarde | sin demanda de material: nace al aceptar (R-178; DEC-CAP-38); hoy la corrección la vuelve a emitir | `orden_corregida` | propuesta |
| T10 | Por aceptar | Aceptada | aceptar | revisor | no; confirmación | no se congela (DP22) | se emite la demanda de material (evento de negocio `orden_enviada`; R-178) | `pedido_aceptado` (reemplaza `orden_aprobada`) | C13, DEC-CAP-38 |
| T11 | Por aceptar | En producción | aceptar y pasar a producción | revisor | no; confirmación | se congela toda la orden (líneas y total) y nace el cargo único (DEC-CAP-36); se ofrece en toda clínica: solo el laboratorio aprueba cargos (Decisión de David, 2026-10-05) | se emite la demanda de material (R-178; DEC-CAP-38) y se crean las unidades. Pasan todos los trabajos; no se elige *(la elección por trabajo de la decisión 5 de cierre, David 2026-10-21, quedó sustituida por CAP-03, David, 2026-10-30/2026-11-10: siempre la orden completa)* | `pedido_aceptado`, `orden_en_produccion`, `precio_congelado` | C13, DP22, DEC-CAP-36 |
| T12 | Aceptada | En producción | pasar a producción | revisor | no; confirmación | ídem; no espera ninguna aprobación de la clínica (V-309 retirada, 2026-10-05) | se crean las unidades; la demanda ya se emitió al aceptar (R-178) | `orden_en_produccion`, `precio_congelado` | DP22, DEC-CAP-36 |
| T13 | Presupuesto | Cancelada | retirar presupuesto | captura o revisor | sí | — | — | `orden_cancelada` | DEC-CAP-37 |
| T14 | Por aceptar, Devuelta | Cancelada | retirar pedido | clínica que crea pedidos para ese cliente y dentista | sí | sin importe ni saldo (DP7) | sin reservas: la demanda nace al aceptar (R-178; DEC-CAP-38) | `orden_cancelada` | DEC-CAP-37 |
| T15 | Por aceptar, Devuelta, Aceptada | Cancelada | cancelar o rechazar | revisor o gestión | sí | sin importe ni saldo (DP7) | desde Aceptada se cancelan las reservas y el material entregado queda por resolver (INV-10); antes, no hay reservas (DEC-CAP-38) | `orden_cancelada` | DEC-CAP-37 |
| T16 | En producción | Cancelada | cancelar | laboratorio (revisor o gestión), a petición de la clínica si viene de ella | sí | sin importe ni saldo; el cargo, según R-194 | cada UP se cierra con un evento propio, no como entregada; se liberan las reservas pendientes; el material entregado sigue INV-10; las visitas hechas, DEC-3 | `orden_cancelada` | DEC-CAP-37 |
| T17 | Cancelada | el estado que tenía | descancelar | administrador (`ordenes.administrar`) | sí | vuelve a contar; cobranza decide | Inventarios decide las reservas | `orden_descancelada` | DP19, DEC-CAP-71 |
| T18 | Aceptada | Por aceptar | reabrir la revisión, solo antes de pasar a producción | administrador (`ordenes.administrar`) | sí | — | la captura avisa a Inventarios que la demanda de esa orden deja de valer; Inventarios decide qué hace con sus reservas, como al cancelar; la nueva aceptación vuelve a emitir la demanda (R-178; DEC-CAP-38) | `orden_reabierta` | DP19, DEC-CAP-71, DEC-CAP-38 |
| T19 | Devuelta | Por aceptar | anular la devolución | administrador (`ordenes.administrar`) | sí | — | — | `estado_corregido` | DP19, DEC-CAP-71 |
| T20 | En producción | Terminada | — (Producción y Calidad liberan todos los trabajos) | interfaz | — | — | — | eventos de Producción y Calidad (`up_avanzo`, `calidad_liberada`) | interfaz |
| T21 | Terminada | Entregada | — (entrega registrada de todos los trabajos) | interfaz: tablero o Logística | — | sin cambio de importe | — | `orden_entregada` | interfaz |

Ninguna fila lleva de Terminada a Cancelada: una orden terminada no se cancela por ningún camino, ni por el laboratorio,
ni por la clínica, ni con una solicitud de cancelación, ni cancelando un trabajo suelto (Decisión de David, 2026-10-05;
R-192; 409 `ORDEN_TERMINADA`, V-348).

*(Implementado en el ERP (2026-10-08, AUD-06): T19 existe en el tablero actual como «Regresar a revisión», solo desde
«Devuelta», con `ordenes.administrar` y motivo; queda en la actividad (`estado_corregido`) y en la bitácora. Desde AUD-105
avisa a quien revisa órdenes, y desde AUD-115 ese aviso queda resuelto al aprobar o devolver otra vez. La tabla no
cambia.)*

### 9.6 Qué se puede hacer en cada estado

- Regla R-187 · Comandos por estado.

| Comando | Borrador | Presupuesto | Por aceptar | Devuelta | Aceptada | En producción | Terminada | Entregada | Cancelada |
|---|---|---|---|---|---|---|---|---|---|
| Editar el contenido (clínica) | su autor | al convertir | si ella lo envió | si ella lo envió | no: solicita | no: solicita | no: solicita | no | no |
| Editar el contenido (laboratorio) | su autor | sí | sí | sí | con motivo | solo fechas e instrucciones comunes | solo la fecha compromiso, con motivo; las instrucciones no cambian (decisión de David, 2026-10-21) | no | no |
| Guardar cotización (laboratorio con economía) o recotizar (además con `ordenes.revisar`: R-120; DEC-CAP-101) | sí, privada | sí | sí | sí | sí | no (409 `PRECIO_CONGELADO`) | no | no | no |
| Devolver, aceptar (revisor) | no | no | sí | no | no | no | no | no | no |
| Pasar a producción (revisor) | no | no | junto con aceptar (T11) | no | sí | no: la orden entra completa (CAP-03) | no | no | no |
| Aprobar o rechazar el pedido en la clínica (R-230): **retirado por decisión de David (2026-11-09, CAP-12)** | — | no | no | no | no: la aprobación de importes se retiró (2026-10-05) | no | no | no | no |
| Solicitar un cambio o la cancelación (clínica) | no | no | no | no | sí | sí | solo un cambio: no se cancela (R-192, V-348) | no | no |
| Responder una solicitud (laboratorio) | — | — | — | — | sí | sí | sí; la de cancelación solo se rechaza (R-192, V-348) | no | no |
| Cambiar la fecha compromiso (laboratorio, con motivo) | no | no | no | no | sí | sí | sí | no | no |
| Cancelar (clínica) | descarta | no | sí | sí | no: solicita | no: solicita | no (V-348) | no | no |
| Cancelar (laboratorio) | descarta | sí | sí | sí | sí | sí, con motivo (R-195) | no, ni un trabajo suelto (V-348) | no | no |
| Descancelar, reabrir, anular devolución (administrador) | no | no | no | anular devolución | reabrir | no | no | no | descancelar |
| Archivar en su vista (clínica) | sí | sí | sí | sí | no | no | no | no | sí, si nunca fue aceptada (T13, T14); no, si lo fue (V-269) |
| Archivar en su vista (laboratorio) | sí | sí | sí | sí | sí | sí | sí | sí | sí |
| Subir archivo o enlace (clínica) | su autor | al convertir | sí | sí | solo dentro de una solicitud de cambio (R-174) | solo dentro de una solicitud de cambio | solo dentro de una solicitud de cambio | no | no |
| Subir archivo o enlace (laboratorio) | sí | sí | sí | sí | sí | sí | sí | no | no |
| Retirar o restaurar archivo (laboratorio con `ordenes.gestionar`; la clínica, los suyos mientras puede editar su pedido: R-148) | su autor | laboratorio | clínica, los suyos; laboratorio | clínica, los suyos; laboratorio | laboratorio; la clínica lo pide (V-315) | laboratorio; la clínica lo pide (V-315) | laboratorio; la clínica lo pide (V-315) | no | no |
| Nota interna (laboratorio) | si es suyo | sí | sí | sí | sí | sí | sí | no | no |
| Pruebas: enviar y responder | no | no | no | no | sí | sí | sí | no | no; se cierran |
| Escribir en el chat de la orden (R-238; DEC-CAP-44) | no | sí | sí | sí | sí | sí | sí | no: solo se lee | no: solo se lee |
| Exportar a exocad (laboratorio) | no | no | no | no | sí | sí | sí | no | no |
| Crear una repetición desde esta orden (laboratorio) | no | no | no | no | no | no | no: es retrabajo (DEC-CAP-48) | sí | no |
| Agrupar en un caso (laboratorio) | no | sí | sí | sí | sí | sí | sí | sí | sí |
| Leer, imprimir, ver la historia | quien puede leer | sí | sí | sí | sí | sí | sí | sí | sí |

- Regla R-142 · Pruebas, fecha y estado de la orden.

### 9.7 Qué ve cada actor en cada estado

- Regla R-188 · Visibilidad por actor y estado.

| Estado | Laboratorio con economía | Laboratorio sin economía | Dentista independiente | Administrador de la clínica | Dentista de clínica | Personal de la clínica |
|---|---|---|---|---|---|---|
| Borrador | el suyo, con cotización viva | el suyo, sin importes | el suyo, con el precio de cada renglón (R-22) | el suyo, con el precio de cada renglón (R-22) | el suyo, sin precio | el suyo, sin precio |
| Presupuesto | todo | todo sin importes | con precio | con precio | con precio, si la casilla «Mis dentistas ven los precios» está encendida (R-231); si no, no lo ve | ídem |
| Por aceptar | «Por aceptar», cotización viva y guardada | sin importes | «Enviado», con el precio que aceptó al enviar (R-233); si lo envió alguien que no ve precios, sin precio hasta que el laboratorio guarde; luego con precio | ídem | sin precio | sin precio |
| Devuelta | observaciones y versiones | ídem | observaciones si debe corregir | ídem | ídem, sin precio | ídem, sin precio |
| Aceptada | cotización guardada; fecha compromiso por trabajo | sin importes | «Aceptado», fechas compromiso, precio | ídem | fechas, sin precio | fechas, sin precio |
| En producción | precio congelado | sin importes | precio congelado y saldo de su cuenta | ídem; además las cuentas de los dentistas de su clínica | sin precio | sin precio |
| Terminada | ídem | sin importes | «Lista para entrega», precio | ídem | sin precio | sin precio |
| Entregada | ídem, fecha de entrega | sin importes | fecha, precio y saldo | ídem | fecha, sin precio | fecha, sin precio |
| Cancelada | quién y motivo; desglose en la historia; sin importe ni saldo | sin importes | quién y motivo; desglose en la historia | ídem | quién y motivo | quién y motivo |

- Regla R-23 · Lo que la clínica nunca ve.

### 9.8 Catálogo de eventos de la orden

- Regla R-215 · La historia de la orden es visible, también para la clínica.

Nombres conforme al sistema (decisión de David, 2026-10-21): Captura escribe `pedido_devuelto` al devolver y
`orden_en_produccion` al pasar a producción; guardar un borrador no escribe evento en la historia, solo la auditoría
`borrador_captura_guardado`. La ruta heredada del tablero conserva `revision_con_observaciones` y `orden_incorporada`.

| Evento | Cuándo | La clínica lo ve |
|---|---|---|
| `borrador_descartado`, `borrador_restaurado` | descartar o restaurar un borrador; guardar no escribe evento, solo la auditoría `borrador_captura_guardado` (decisión de David, 2026-10-21) | solo si el borrador es de la clínica (la clínica ve solo los de sus propios borradores; los del laboratorio nunca le aparecen; decisión 46 de cierre, David 2026-10-21) |
| `presupuesto_publicado`, `presupuesto_convertido` | publicar y convertir un presupuesto | quien ve el presupuesto (R-231), con importes |
| `pedido_por_aprobar`, `pedido_aprobado_clinica`, `pedido_rechazado_clinica` | **Retirados por decisión de David (2026-11-09, CAP-12)**, con R-230: no se emiten | sí; mientras espera, solo la clínica |
| `importe_aprobado_clinica`, `importe_rechazado_clinica` | **Retirados por decisión de David (2026-10-05):** la clínica ya no aprueba ni rechaza importes; no se escriben | — |
| `pedido_enviado` · `orden_registrada` | enviar desde el portal · registrar en el laboratorio | sí |
| `orden_editada` | editar el contenido | sí, con las diferencias |
| `orden_recotizada` | recotizar | solo los roles con importes |
| Cotización guardada, descuento y ajuste (no son evento) | guardar la cotización, aplicar o quitar un descuento o un ajuste: no escriben `order_events`; «Historia» los lee de la bitácora de cotizaciones (`capture_commercial_versions`), con quién y cuándo (decisiones 19 y 45 de cierre, David 2026-10-21) | solo el laboratorio y los roles con importes |
| `costo_aceptado` | quien ve precios en el portal guarda o envía y acepta el costo que vio (R-233) | solo los roles con importes |
| `pedido_devuelto` | devolver | sí |
| `orden_corregida` | corregir y reenviar | sí |
| `pedido_aceptado` | aceptar | sí |
| `cambio_solicitado`, `cambio_retirado`, `cambio_aplicado`, `cambio_rechazado` | solicitud de cambio o de cancelación | sí |
| `datos_actualizados`, `cabecera_actualizada` | cambios controlados de datos y fechas | sí |
| `orden_en_produccion` | pasar a producción, total o parcial | sí |
| `precio_congelado` | el primer paso a producción: congela toda la orden | solo los roles con importes |
| `orden_cancelada`, `orden_descancelada`, `orden_reabierta`, `estado_corregido` | cancelar, descancelar, reabrir y corregir | sí, con el motivo |
| `trabajo_retirado`, `trabajo_cancelado` | el laboratorio retira un trabajo antes de producción o cancela un trabajo suelto en producción, con motivo; la orden conserva otro vigente (R-192, R-195; DEC-CAP-37) | sí, con el motivo |
| `trabajo_restaurado` | el laboratorio deshace el retiro de un trabajo, antes de producción, con motivo; el retiro no se borra (R-192; DEC-CAP-74) | sí, con el motivo |
| `prueba_cerrada_por_cancelacion` | cancelar con pruebas abiertas | sí |
| `archivo_subido`, `archivo_retirado`, `archivo_restaurado` | archivos | si el archivo es visible para la clínica |
| `archivo_reclasificado` | el laboratorio cambia la visibilidad de un archivo, con motivo (R-147; CLI-03) | si el archivo es visible para la clínica antes o después del cambio |
| `enlace_agregado`, `enlace_retirado` | enlaces de escaneo | sí |
| `repeticion_creada` | crear una repetición, en la orden nueva | sí |
| `orden_agrupada`, `orden_desagrupada` | agregar o quitar la orden de un caso | sí |
| `orden_entregada`, `entrega_parcial` | entrega | sí |
| `duplicado_bloqueado` | intento de duplicado, en la orden que ya existía | no |
| `exportacion_exocad` | exportar | no |
| `nota_creada`, `nota_estado` | notas internas | no |
| `up_avanzo`, `calidad_liberada`, `nc_registrada` y los demás de Producción y Calidad | fabricación | no: ve el estado derivado y el aviso de «Terminada» |
| `urgencia_fijada` | fijar o cambiar el % de urgencia de un trabajo (R-130) | solo los roles con importes, con el total real |
| `compromiso_fijado` | fijar o cambiar la fecha compromiso de un trabajo, con su motivo si cambia (R-127) | sí, con el motivo |
| `cabecera_actualizada` para la recepción | registrar o cambiar la fecha de recepción, con motivo (`registrarCambioCabecera`, R-123) | sí, con el motivo |
| `prueba_planeada` | agregar una prueba al plan (R-137) | sí |
| `prueba_enviada` | el laboratorio envía una prueba (intento n) | sí |
| `prueba_de_regreso` | el laboratorio registra el regreso | sí |
| `prueba_aprobada`, `prueba_requiere_ajuste` | el dentista responde en el portal, o el laboratorio registra la respuesta de un dentista sin cuenta activa en el portal, con canal y en nombre de quién (R-140; DEC-CAP-47); con nota en el ajuste | sí, con la nota |
| `prueba_cancelada` | quitar una prueba del plan, con motivo (R-137) | sí, con el motivo |
| `mensaje_enviado` | alguien escribe en el chat de la orden; el evento no lleva el texto (R-240) | no en la «Historia»: el mensaje se ve en el chat |

Las impresiones y las descargas no son eventos: van en su registro de solo alta (§5.10; R-189, CLI-04) y la historia de
la orden del laboratorio las muestra.

### 9.9 Avisos por evento

- Regla R-216 · Los avisos salen del evento, al laboratorio y al portal.

| Evento | Avisa en el laboratorio | Avisa en la clínica |
|---|---|---|
| `pedido_enviado`, `presupuesto_convertido`, `orden_corregida` | quien revisa | — |
| `orden_registrada` | — | dentista solicitante y administrador de la clínica |
| `presupuesto_publicado` | — | el administrador de la clínica y, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas (R-231) |
| `pedido_por_aprobar` | — | **Retirado (CAP-12, 2026-11-09)** |
| `pedido_rechazado_clinica` | — | **Retirado (CAP-12, 2026-11-09)** |
| `importe_aprobado_clinica`, `importe_rechazado_clinica` | Retirados por decisión de David (2026-10-05): no avisan | — |
| `pedido_devuelto` | quien capturó, si capturó el laboratorio | quien capturó, si capturó la clínica |
| `pedido_aceptado` | — | quien envió, dentista y administrador |
| `orden_recotizada` (si cambia el total) | — | roles con importes, con las diferencias y sin pedirles aprobación (R-116); guardar la cotización no es evento y no dispara este aviso (decisión 45 de cierre) |
| `orden_editada` | quien revisa, si editó la clínica | quien envió y dentista, si editó el laboratorio |
| `cambio_solicitado`, `cambio_retirado` | quien revisa | — |
| `cambio_aplicado`, `cambio_rechazado` | — | quien solicitó |
| `orden_en_produccion` | Producción | dentista y administrador |
| Terminada (estado derivado, por eventos de Producción y Calidad) | gestión | dentista y administrador |
| `orden_entregada` | quien lee órdenes | dentista y administrador |
| `orden_cancelada` | quien revisa; Producción si había unidades | quien envió, dentista y administrador |
| `trabajo_retirado`, `trabajo_cancelado` | quien revisa; Producción si el trabajo tenía UP | quien envió, dentista y administrador |
| `trabajo_restaurado` | quien revisa | quien envió, dentista y administrador |
| `orden_descancelada`, `orden_reabierta`, `estado_corregido` | quien revisa | dentista y administrador |
| `prueba_enviada` | — | dentista solicitante (R-141): cuál prueba y qué intento |
| `prueba_aprobada`, `prueba_requiere_ajuste` | quien revisa y quien envió la prueba, con la nota (R-141) | — |
| `mensaje_enviado` | quien revisa, si escribió la clínica; sin el texto (R-240) | quien envió y dentista, si escribió el laboratorio; sin el texto (R-240) |
| `compromiso_fijado` (cambio después de aceptar) | — | quien envió, dentista y administrador |
| `cabecera_actualizada` (recepción) | — | quien envió y dentista |
| `urgencia_fijada` | — | roles con importes, con el total real (R-130) |

### 9.10 Pruebas de aceptación de estados y flujos (insumo de §11)

Cada prueba corre contra el servidor y la base; donde aplica, también desde la interfaz.

| # | Prueba | Resultado esperado |
|---|---|---|
| AC-FLU-01 | Llevar los 70 casos de Vértice a su estado final | `en_revision` 6 → Por aceptar; `pendiente` 8 → Aceptada; `en_proceso` 16 → En producción; `terminada` 5 → Terminada; `entregada` 34 → Entregada; `cancelada` 1 → Cancelada. Ninguna pantalla muestra «Aprobada» ni «Pendiente» como estado |
| AC-FLU-02 | CASO-037 (cancelada) | No suma importe ni saldo en finanzas; su desglose de 1,300 queda en la historia |
| AC-FLU-03 | CASO-049 y CASO-050 (mismo paciente, fija y removible, entrada 2026-09-19) | Se capturan como una orden con dos trabajos o como dos órdenes en un caso; las dos formas muestran estado y fecha compromiso por trabajo; ninguna se bloquea como duplicado (tipos distintos) |
| AC-FLU-04 | Pares 001/002, 004/005, 013/014 y 016/017 (mismo dentista, día y tipo; distinto paciente) | No se bloquean. Volver a capturar CASO-001 con el mismo dentista, paciente, tipo y dientes dentro de la ventana: 409 `DUPLICADO` y nada guardado |
| AC-FLU-05 | Enviar un pedido sin la ventana de duplicados configurada | 409 `CONFIGURACION_PENDIENTE` |
| AC-FLU-06 | Reenviar el mismo envío con la misma clave · con otro cuerpo | Una sola orden · 409 `OPERACION_REUTILIZADA` |
| AC-FLU-07 | Personal de la clínica: captura, el laboratorio guarda y acepta | El personal no recibe ningún importe en ninguna respuesta (lista, detalle, impresión, aviso); el administrador de la clínica sí, y solo después de que el laboratorio guardó |
| AC-FLU-08 | Pedido del personal o de un dentista de la clínica antes de que el laboratorio guarde · pedido del administrador de la clínica o del dentista independiente | Ninguna respuesta del portal trae precios · cada renglón trae el precio del laboratorio y, al enviar, queda la cotización aceptada con quién y cuándo (R-233) |
| AC-FLU-09 | Aceptar con un trabajo urgente sin porcentaje, un concepto sin precio o un removible sin celda activa | 409 `ACEPTACION_INCOMPLETA` con la lista completa de lo que falta; nada cambia |
| AC-FLU-10 | Aceptar · aceptar otra vez con la revisión vieja | Queda quién, cuándo, la versión aceptada y la versión de cotización · 409 `REVISION_CAMBIO` |
| AC-FLU-11 | Recotizar antes · después de pasar a producción · (retirado por CAP-03: un trabajo que aún no entra) | Versión nueva con los precios vigentes, junto a la cotización inicial línea por línea, motivo si cambia el total, y aviso a la clínica con importes · 409 `PRECIO_CONGELADO`; el precio congelado no cambia · (retirado por CAP-03) |
| AC-FLU-12 | La clínica edita su pedido antes · después de aceptado | Versión nueva; si edita el personal, el precio deja de mostrarse hasta que el laboratorio guarde; si edita quien ve precios, ve los recalculados y los vuelve a aceptar (R-173) · 409 `PEDIDO_ACEPTADO`; la pantalla ofrece «Solicitar cambio» |
| AC-FLU-13 | Cancelar sin motivo · con motivo · «duplicada» sin la original | Rechazo · Cancelada, sin importe ni saldo, pruebas abiertas cerradas con evento y aviso a la otra parte · rechazo |
| AC-FLU-14 | Descancelar sin `ordenes.administrar` · con el permiso y motivo · reabrir una orden en producción · corregir una terminada | 403 · vuelve al estado anterior derivado · 409 `TRANSICION_INVALIDA` (restricción en producción aprobada por David, DEC-CAP-71) · 409 `ORDEN_TERMINADA` |
| AC-FLU-15 | Sobre una orden entregada o cancelada: editar, subir archivo, reclasificar un archivo, nota interna, prueba, mensaje | 409 `ORDEN_CERRADA` en todos; se puede leer, imprimir y, si está entregada, crear una repetición. Archivar en la propia vista: el laboratorio archiva; la clínica solo si la orden nunca fue aceptada (R-201) |
| AC-FLU-16 | La clínica archiva un pedido por aceptar; el laboratorio lo acepta; la clínica intenta archivar la aceptada | Sale solo de la lista de la clínica; la clínica recibe el aviso de aceptación; 409 `PEDIDO_ACEPTADO` al archivar la aceptada. Archivar no escribe en la historia de la orden, y archivar del laboratorio no cambia estado ni cifras de finanzas |
| AC-FLU-17 | Repetición desde una orden entregada · sin catálogo de motivos | Orden nueva ligada, sin escrituras en la original y sin bloqueo de duplicado contra ella · 409 `CONFIGURACION_PENDIENTE` |
| AC-FLU-18 | «Registrar y aceptar» sin `ordenes.revisar` · con el permiso | 403 y nada guardado · orden aceptada, con los dos eventos en la misma operación |
| AC-FLU-19 | Escaneo de 70 MiB (73,400,320 bytes) · de un byte más · foto con orientación EXIF 6 | Se acepta · 413 con mensaje claro · se ve derecha y sin metadatos (DEC-CAP-43) |
| AC-FLU-20 | Exportar a exocad un presupuesto o una cancelada · una aceptada · editar después | 409 · archivo con un `<Tooth>` por restauración y su antagonista, y evento con la versión · el detalle avisa que el archivo exportado quedó viejo |
| AC-FLU-21 | Borrador de la clínica | No aparece en ninguna lectura del laboratorio ni cuenta para duplicados |
| AC-FLU-22 | Aceptar una orden con dos trabajos | Un solo aviso a la clínica, que lista los dos trabajos |

---

## 10. Pantallas y campos por tipo de trabajo

### 10.0 Cómo leer esta sección

- Esta sección dice qué pantallas hay, qué campos lleva cada tipo de trabajo, quién ve qué y qué se deduce. El diseño
  visual (colores, tamaños, gestos que no estén nombrados aquí) lo decide quien implemente, sin contradecir estas reglas.
- **¿Obligatorio?** «Sí» = no se guarda sin él · «Para aceptar» = se guarda, pero la orden no se acepta sin él · «Si …»
  = depende de la condición · «No».
- **De dónde sale:** catálogo, configuración, sesión, odontograma o teclado.
- **Qué se deduce o calcula:** lo que el sistema llena solo y muestra con su origen (R-224).
- **Validaciones:** identificadores de §8.

### 10.1 Reglas de las pantallas

**Regla:** R-64 · Un formulario por tipo, el mismo en todas las pantallas.

**Regla:** R-62 · Búsqueda por nombre dentro del tipo.

**Regla:** R-61 · Captura por tipo de trabajo: cada concepto en su tipo, activo y completo.

**Regla:** R-224 · Lo deducido se muestra; no se teclea.

**Regla:** R-20 · Quién ve dinero y cuándo.

**Regla:** R-225 · «Cancelar» y «Volver» nunca envían; salir con cambios avisa.

**Regla:** R-226 · El cierre del envío dice qué se creó.

**Regla:** R-90 · Un solo modelo de precio.

**Regla:** R-103 · Sin precio, sin cargo e incluido son cosas distintas y se ven distintas.

**Regla:** R-50 · Odontograma estilo exocad.

**Regla:** R-164 · Bandeja «Por aceptar».

**Regla:** R-189 · Hoja de producción: sin precios y con lo que el taller necesita.

**Regla:** R-215 · La historia de la orden es visible, también para la clínica.

**Regla:** R-227 · Ayuda desde el inicio, atada al código y del mismo origen que las reglas.

### 10.2 Mapa de pantallas

| Pantalla | Quién la usa | Para qué | Envía | Dónde se detalla |
|---|---|---|---|---|
| Alta en el laboratorio | Personal del laboratorio con contexto de recepción para ese cliente | Capturar la orden que llega en papel, por teléfono o por mensajería | «Guardar borrador» · «Publicar presupuesto» · «Registrar orden» · «Registrar y aceptar» | §10.16 |
| Pedido en el portal | Dentista independiente; en una clínica, sus dentistas, su personal y su administrador, según la política del portal | Pedir un trabajo al laboratorio | «Guardar borrador» · «Enviar pedido» | §10.17 |
| Por aprobar | **Retirada por decisión de David (2026-11-09, CAP-12)**: la clínica ya no aprueba pedidos | — | — | §10.17 |
| Presupuesto | El laboratorio lo crea; la clínica lo ve y lo convierte | Cotizar antes del pedido | «Publicar presupuesto» · «Convertir en pedido» | §10.18 |
| Detalle de la orden | Todo actor, según su alcance | Consultar y actuar | Las acciones que permite el servidor | §10.19 |
| Edición | Laboratorio; portal mientras no se acepte | Corregir con una versión nueva | «Guardar cambios» | §10.20 |
| Bandeja y aceptación | Laboratorio con permiso de revisión | Revisar, aceptar o devolver pedidos | «Aceptar orden» · «Aceptar y pasar a producción» · «Devolver para corrección» | §10.21 |
| Acciones del detalle | Según rol | Cancelar, archivar, restaurar, descancelar o reabrir, repetir, duplicar, exportar a exocad, pasar a producción, cambiar fechas, recotizar, solicitar y responder cambios, agrupar en caso, archivos y enlaces, pruebas | Un comando por acción | §10.22 |
| Impresión | Laboratorio; la clínica, su documento | Hoja de trabajo (una por trabajo) de la orden o del caso; documento para la clínica | — | §10.23 |

### 10.3 Glosario de pantalla

Un nombre por cosa, igual en captura, detalle, impresión, mensajes y ayuda (R-09). Los nombres de los estados de la
orden los fija §9.2 (C12). Completa el glosario de §2.

| Cosa | Nombre en pantalla | No usar |
|---|---|---|
| Tipos de trabajo | Fija · Implantes · Removible · Guarda · Ortodoncia · Servicios | «Oclusal / Férulas», «Guarda / Férula oclusal», «Implantología», «implanto» |
| Arcadas | Superior · Inferior · «Ambas arcadas» (solo como atajo) | Maxilar, Mandibular, «Maxilar inferior» |
| Estado del diente en la boca | Normal · Ausente · Implante | «Pilar» como estado |
| Papel del diente en la línea | Unidad · Pilar de puente · Póntico · Diente repuesto · Pilar de removible · Anclaje o componente · Sitio planeado (solo Servicios) | «Pilar» a secas |
| Componente sobre el implante | Pilar del implante (o aditamento) | «Pilar» a secas |
| Fechas | Fecha deseada · Recepción · Fecha compromiso | «Entrega deseada», «Entrega:», «Fecha de entrega» |
| Lo que manda la clínica | Elementos enviados | «Servicios», «Lista de servicios» |
| Lo que cobra el laboratorio sin diente | Servicios | «Extras» como nombre general |
| Volver a hacer | Ajuste de prueba · Retrabajo · Repetición · Reparación | Mezclarlos |
| Pedido y orden | «Pedido»: lo que envía el portal mientras espera la aceptación · «Orden»: lo que trabaja el laboratorio | — |
| Archivo de la vista | Archivar · Restaurar · «Archivadas» | «Desarchivar», «Historial», «ARCHIVO» |
| Marcas de precio | «Sin precio» · «Sin cargo» · «Incluido en {concepto}» · «No se cobra» · «Sin cotizar» | «$0.00» para lo que no tiene precio |

Origen: Corrige (nombres distintos por pantalla) (tres nombres para una fecha) (los
elementos enviados se llaman «servicios») (cuatro «volver a hacer» que se cruzan). Investigación de mercado DP24
§2.1 I («Nunca "pilar" a secas»)..

### 10.4 Qué ve y qué hace cada rol

La aplica el servidor (R-20). **Lab-captura** = personal con contexto de recepción para el cliente; **Lab-revisión**
= permiso de revisión (`ordenes.revisar`); **Lab-economía** = permiso de economía (`ordenes.economia` o `finanzas.leer`);
**Administrador** = quien tiene `ordenes.administrar`: el administrador del laboratorio o quien él designe en roles
para administrar órdenes (DP19; DEC-CAP-101).

| Qué | Personal de la clínica | Dentista de la clínica | Administrador de la clínica | Dentista independiente | Lab-captura | Lab-revisión | Lab-economía | Administrador |
|---|---|---|---|---|---|---|---|---|
| Crear pedido u orden | Sí, si la política del portal lo permite | Sí, a su nombre, si la política lo permite | Sí, si la política lo permite | Sí, a su nombre | Sí | — | — | — |
| Elegir al dentista | Entre los de su clínica; al personal que el laboratorio restringió, solo los dentistas asignados o los de las sucursales asignadas (sin asignación, toda la clínica; DEC-CAP-39) | No: es él | Entre los de su clínica | No: es él | Entre los del cliente | — | — | — |
| Marcar «urgente» | Sí, en nombre del dentista; queda registrado quién (DEC-CAP-102, aprobada) | Sí | Sí | Sí | Sí, transcribe lo que pidió el dentista | Antes de producción, al editar y con motivo, marca o quita la urgencia si además ve importes; al quitarla se borra su % (R-129, R-130; DEC-CAP-93) | Igual, si además tiene `ordenes.revisar` (R-120) | — |
| Ver precios y desglose | No, salvo con la casilla «Mis dentistas ven los precios» encendida (R-231) | No, salvo con esa casilla encendida (R-231) | Sí: al capturar, el precio de cada renglón, y guardar o enviar es aceptarlo (R-233); después, la cotización vigente | Sí: al capturar, el precio de cada renglón, y guardar o enviar es aceptarlo (R-233); después, la cotización vigente | Sin importes: ve «Sin precio» en las líneas que no lo tienen | Igual que Lab-captura | Sí | Según sus permisos |
| Ver cuentas (saldos y pagos) | No | No | Sí, de los dentistas de su clínica, si su política muestra «Estado de cuenta» (R-229) | Sí, la suya | No | No | Con `finanzas.leer` | Según sus permisos |
| Fijar recepción y fecha compromiso | No | No | No | No | Registra la recepción y ve la propuesta | Sí | — | — |
| Fijar % de urgencia y descuentos; volver a cotizar antes de producción | No | No | No | No | No | Sí, si además ve importes (R-120) | Sí, si además tiene `ordenes.revisar` (R-120) | — |
| Aceptar o devolver | No | No | No | No | No | Sí | — | — |
| Ver notas internas | No | No | No | No | Sí | Sí | Sí | Sí |
| Ver la lista de clientes o dentistas del laboratorio | No | No | No (solo los de su clínica) | No | Sí | Sí | Sí | Sí |
| Archivar en su vista | Sí, antes de la aceptación | Sí, antes de la aceptación | Sí, antes de la aceptación | Sí, antes de la aceptación | Sí, siempre | Sí, siempre | Sí, siempre | Sí, siempre |
| Cancelar | Retira su pedido antes de la aceptación; después, solicita la cancelación; nunca en una orden terminada (R-192) | Igual, si es su pedido | Igual que el personal | Igual que el personal | Con `ordenes.gestionar`: con motivo, también en producción; nunca una orden terminada (R-192) | Sí, con motivo, también en producción; nunca una orden terminada (R-192) | — | — |
| Descancelar, reabrir o corregir un estado | No | No | No | No | No | No | No | Sí, con motivo, mientras no esté terminada; reabrir la revisión, solo antes de producción (DEC-CAP-71) |
| Iniciar una repetición | No | No | No | No | Sí, con la autoridad de captura del cliente (R-202) | — | — | — |
| Convertir un presupuesto | Sí, si lo ve (R-231) y puede crear pedidos | Sí, si es suyo, lo ve y puede crear pedidos | Sí | Sí | — | — | — | — |
| Aprobar los pedidos de la clínica (R-230): **retirado por decisión de David (2026-11-09, CAP-12)** | No | No | No | No: no tiene estas políticas | — | — | — | — |
| Aprobar una prueba o pedir ajuste | No | Sí, si es el dentista solicitante | No | Sí | Solo registra la respuesta de un dentista sin cuenta activa en el portal (R-140; DEC-CAP-47) | — | — | — |
| Escribir en el chat de la orden (R-238; DEC-CAP-44) | Sí, en las órdenes que alcanza | Sí, en sus órdenes | Sí | Sí | Sí, si ve la orden | Sí, si ve la orden | Sí, si ve la orden | Sí, si ve la orden |
| Leer el detalle clínico | Sí, de las órdenes que alcanza (DEC-CAP-65) | Sí, de sus órdenes | Sí, de las órdenes de su clínica (DEC-CAP-65) | Sí | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) | Sí, igual que el dentista (R-24) |
| Exportar a exocad | No (DEC-CAP-101) | No (DEC-CAP-101) | No (DEC-CAP-101) | No (DEC-CAP-101) | Con lectura clínica y además el permiso de exportación `ordenes.exportar` (DEC-CAP-45 y DEC-CAP-101) | Con lectura clínica y además el permiso de exportación `ordenes.exportar` (DEC-CAP-45 y DEC-CAP-101) | — | — |

Notas de la tabla:
- «Dentista de la clínica: No» en precios aplica ACC-03, que
  coincide con DP21 («las cuentas de los dentistas solo las ve el administrador de la clínica»).
- «Archivar antes de la aceptación» para el dentista independiente lo decidió David (2026-10-05, DEC-CAP-69): archiva
  como la clínica, en su vista, sin afectar la del laboratorio. En el laboratorio, la vista es de cada usuario.
- «Leer el detalle clínico»: en el portal lo decidió David el 2026-10-05 (DEC-CAP-65, R-21), que sustituye a O-2
  (D1–D7); el laboratorio ve lo mismo que el dentista (R-24).
- Esta tabla resume §3.3 a §3.5 para las pantallas; si difieren, manda §3 (R-15). Los permisos internos los
  decidió David (2026-10-05, DEC-CAP-101).

### 10.5 Estructura común de la captura

Las tres puertas (alta del laboratorio, pedido del portal, presupuesto) usan los mismos bloques, en este orden. Los
marcados **[L]** solo existen en el laboratorio.

| Bloque | Contenido | Reglas |
|---|---|---|
| 1. Quién pide | Cliente, dentista, sucursal; [L] canal | R-30 |
| 2. Paciente y boca | Nombre del paciente; dentición; estado de cada diente; implantes y sus datos | R-30 y R-43 |
| 3. Trabajos | Uno o varios. Cada uno: tipo → conceptos (búsqueda) → datos del tipo (odontograma o campos) → urgente → instrucciones del trabajo → plan de pruebas; [L] % de urgencia y fecha compromiso | R-61 y R-62, §10.7 a §10.13 |
| 4. Lo que se envía | Elementos enviados (lista del tipo y «Otro»), enlace de escaneo, archivos | R-132 y R-144 |
| 5. Fechas | Fecha deseada; en una orden con varios trabajos, la ventana «Fecha deseada por trabajo»; [L] recepción | R-121 y R-237 |
| 6. Instrucciones comunes | Texto para todos los trabajos | V-031 |
| 7. [L] Precio y notas | Desglose, descuentos por línea, notas internas | R-90 y R-102 |
| 8. Revisión y envío | Resumen; bloqueos, avisos y motivos; el botón de la acción | R-219, R-225 y R-226 |

- La pantalla pide al servidor una vista previa mientras se captura (no escribe nada): bloqueos, avisos, deducciones y,
  para quien puede verla, la cotización (R-90 y R-217).
- Si falta configuración para un tipo, un aviso al abrir lo dice antes de empezar (R-05).
- Cada bloque muestra cuántos problemas tiene; el resumen enlaza a cada uno (R-218).

### 10.6 Campos de la orden

| Campo | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Cliente (clínica o dentista independiente) | Sí | Laboratorio: búsqueda entre los clientes activos de su contexto de recepción. Portal: el cliente del contexto de la sesión (no se elige) | — | V-040, V-041 |
| Dentista solicitante | Sí | Laboratorio: dentistas activos vinculados al cliente, con clínica y sucursal a la vista. Portal: el propio dentista, o la lista de los dentistas de la clínica para el personal y el administrador | La sucursal de su vínculo (DEC-CAP-55); sin cédula (DEC-CAP-72) | V-042, V-043 |
| Sucursal de la clínica | Si la clínica tiene sucursales activas (respuesta 26, David 2026-10-22; reemplaza a DEC-CAP-80) | No se elige: la del vínculo del dentista solicitante (DEC-CAP-55) | Se copia a la orden | V-044, V-313 |
| Folio | — | Servidor (configuración `ordenes.folio`), cuando la orden deja de ser privada; un borrador no lo tiene (R-35; DEC-CAP-79) | — | — |
| Folio externo | No existe | Retirado por decisión de David (2026-10-05, DEC-CAP-81): si la hoja del dentista trae un folio anterior, no se captura | — | — |
| Canal | — | Servidor: captura del laboratorio, pedido del portal, presupuesto convertido o repetición | — | — |
| Capturó, pidió y cuándo | — | Sesión | — | — |
| Paciente | Sí | Teclado | Llave de comparación (sin acentos, minúsculas, espacios colapsados) para duplicados y casos | V-030, V-045 |
| Dentición | Si algún trabajo usa dientes | Adulta · Infantil · Mixta | Los dientes que muestra el odontograma | V-046, V-101, V-102 |
| Estado de cada diente | Al marcarlo (empieza en Normal) | Odontograma de la orden | — | V-103 a V-110 |
| Datos de cada implante (sistema y conexión) | Según el concepto | Catálogo de implantes del laboratorio | — | V-112, V-113 |
| Fecha deseada | No | Clínica, o el laboratorio transcribe la que pidió. Hora opcional junto a la fecha (Decisión de David, 2026-10-19). En una orden con varios trabajos, la ventana «Fecha deseada por trabajo» da la de cada uno (R-237) | Es la de cada trabajo que no tiene la suya | V-050, V-058, V-328, V-329 |
| Recepción | No; aceptar no la exige (DEC-CAP-78) | Laboratorio; en un pedido solo digital, el servidor la toma del escaneo completo (DEC-CAP-53) | Base de la propuesta de cada fecha compromiso | V-051, V-062, V-330 |
| Instrucciones comunes | No | Clínica o laboratorio | — | V-031 |
| Elementos enviados | Al enviar, registrar o convertir (o un enlace o un archivo de escaneo: DEC-CAP-94); no en un borrador ni al publicar un presupuesto (DEC-CAP-82) | Lista que el laboratorio configura para los tipos de la orden; «Otro» con texto | Son de la orden (DEC-CAP-94); después de la recepción solo los corrige el laboratorio, a petición del dentista, del administrador de la clínica o del personal de la clínica con acceso a la orden (R-135) | V-200 a V-203, V-037, V-338 a V-340 |
| Enlace de escaneo | No | Clínica o laboratorio | Cuenta como elemento enviado. Con uno vigente, el nuevo lo reemplaza salvo que se marque «Agregar como enlace adicional» (R-246) | V-204, V-038, V-346, V-347 |
| Archivos | No | Subida (estado por archivo) | Un archivo de escaneo cuenta como elemento, igual que el enlace (DEC-CAP-94, decidida por David el 2026-10-05) | V-205 a V-214 |
| Notas internas [L] | No | Laboratorio | — | V-033 |
| Caso (agrupador) | No | Otras órdenes del mismo paciente y cliente | — | V-285, V-286 |

Nota: los elementos enviados son de la orden, no de cada trabajo (Decisión de David, 2026-10-05, DEC-CAP-94).

### 10.7 Campos de cada trabajo (comunes a todos los tipos)

| Campo | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Tipo de trabajo | Sí | Fija · Implantes · Removible · Guarda · Ortodoncia · Servicios | Qué bloques muestra (R-64) | V-071 |
| Líneas (conceptos) | Sí, al menos una | Búsqueda por nombre entre los activos del tipo | Unidad de cobro, días hábiles y reglas de cada concepto | V-072 a V-079 |
| Urgente | No | El dentista, o quien captura en su nombre, también el personal de la clínica (DEC-CAP-102); antes de producción, también el laboratorio al editar (R-115) | Un trabajo urgente pasa antes que cualquier trabajo normal en producción y el laboratorio puede adelantar su fecha compromiso (R-234); al quitar la marca se quita su % (R-130) | V-088, V-320 |
| % de recargo [L] | Para aceptar, si es urgente | Laboratorio, en este trabajo; de 0 a 100, con hasta 2 decimales (DEC-CAP-62) | «Urgencia {x} % sobre ${base}» en el desglose, al final (DEC-CAP-50) | V-087, V-089 |
| Fecha compromiso [L] | Para aceptar | Propuesta del sistema; el laboratorio la confirma o la cambia con motivo de la lista (R-236); sin recepción, la escribe a mano con motivo (DEC-CAP-78). Solo fecha (DEC-CAP-87) | Propuesta = recepción + días hábiles del concepto más lento del trabajo | V-053 a V-061, V-325 a V-328, V-330 |
| Fecha deseada del trabajo | No; solo en órdenes con varios trabajos (R-237) | Ventana «Fecha deseada por trabajo»: parte de la fecha deseada de la orden (y su hora opcional) y quien pide la deja o la cambia | Sin fecha propia, vale la de la orden | V-050, V-328, V-329 |
| Instrucciones del trabajo | No | Clínica o laboratorio | — | V-032 |
| Plan de pruebas | No | Catálogo de pruebas del tipo y subtipo, con los nombres que escribe el laboratorio, y «Otro» si el laboratorio lo admite (DEC-CAP-91); la clínica lo propone y el laboratorio lo revisa al aceptar | Sin espera obligatoria entre pruebas (DEC-CAP-107); hasta el máximo por trabajo, si el laboratorio lo configura (DEC-CAP-91) | V-230, V-231, V-331 a V-334 |
| Motivos de los avisos | Si hay un aviso con motivo | Teclado | — | V-034, R-219 |

Nota: el plan de pruebas es de cada trabajo, no de la orden, porque el catálogo de pruebas es por tipo y subtipo (C15;
Decisión de David, 2026-10-05, DEC-CAP-98).

### 10.8 Fija

Captura: odontograma (§10.14). Cada línea es un concepto puesto en uno o varios dientes; un puente es una línea.

| Campo de la línea | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Concepto | Sí | Conceptos activos de Fija que tiene el laboratorio (por ejemplo corona, incrustación, carilla, provisional, encerado, muñón o puente por unidad) | Unidad de cobro, si pide material, días hábiles, papeles y estados que admite | V-072 a V-079 |
| Dientes | Sí | Odontograma | Cantidad = dientes de la línea o unidades del puente | V-100, V-140 |
| Papel de cada diente | Sí | Lo propone el sistema y se puede cambiar | En un puente: Normal o Implante → pilar de puente; Ausente → póntico | V-104 a V-109 |
| Material | Si el concepto lo pide | Materiales activos de Fija | — | V-141 a V-143 |
| Definitiva o provisional | Si el concepto sirve para las dos | Elección | — | V-144, V-111 |
| Tipo de póntico | No | Anatómico · Reducido · Prensado | — | V-128 |
| Tipo de pilar | No | Corona completa · Cofia | — | V-129 |
| Conectores | En puentes | Los propone el sistema; a mano para puentes en extensión, Maryland o de incrustación | Orden de boca del puente | V-120 a V-125, V-130, V-131 |
| Color por diente | Según el concepto (ORD-01) | Guías de color del laboratorio (guía y tono) | — | V-132 |
| Motivo de un aviso | Si hay aviso con motivo | Teclado | — | V-107 a V-109 |

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1, DP4, DP24 (precio por unidad o por papel).

Ayuda conservada con corrección: «Material para la selección» llena el material solo en las líneas seleccionadas que lo
piden y nunca cambia líneas ya capturadas ni órdenes viejas.

### 10.9 Implantes

Tipo propio (DP29). Mismo odontograma que Fija; el estado Implante y sus datos son de la orden.

| Campo de la línea | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Concepto | Sí | Conceptos activos de Implantes del laboratorio (corona sobre implante, pilar del implante, puente sobre implantes, barra, prótesis híbrida; la sobredentadura y el puente mixto, donde el laboratorio ponga el concepto) | Unidad de cobro, si pide material, estados y papeles que admite, si los datos del implante son obligatorios | V-072 a V-079 |
| Dientes | Sí, salvo en conceptos por arcada | Odontograma | Cantidad según la unidad del concepto | V-140 |
| Estado Implante en los dientes que el concepto exige | Sí | Estado de la boca (orden) | — | V-105, V-146 |
| Sistema y conexión del implante | Según el concepto | Catálogo de implantes del laboratorio | — | V-112, V-113 |
| Retención | Si el concepto no la fija en su nombre | Atornillada directa · Sobre pilar personalizado · Sobre pilar prefabricado · Cementada | — | V-145 |
| Papel de cada diente | Sí | Lo propone el sistema | En un puente sobre implantes: implantes → pilares de puente; huecos → pónticos | V-104 a V-109 |
| Material | Si el concepto lo pide | Materiales activos de Implantes | — | V-141 a V-143 |
| Definitiva o provisional | Si el concepto sirve para las dos | Elección | — | V-144 |
| Arcada | En conceptos por arcada (barra, prótesis híbrida) | Elección; si hay dientes, se deduce del primer dígito | — | V-147, V-148 |
| Tipo de póntico, tipo de pilar, conectores, color | Como en Fija | Como en Fija | — | V-128 a V-132 |

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1, DP24 §2.1 D y §2.2.

### 10.10 Removible

Captura: una prótesis por arcada; cada prótesis es un trabajo, y «Ambas» crea dos trabajos, uno por arcada (R-71). El
odontograma del removible tiene dos modos, «Reponer» y «Gancho», y la casilla «Diseño bilateral».

| Campo de la prótesis | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Tipo | Sí | Tipos activos del laboratorio (total, parcial acrílica, esquelético, flexible, provisional, sobredentadura u otros que cree) | Si tiene tamaño o va por arcada | V-150 |
| Variante | Sí | Variantes del tipo (material o proceso de la base) | La tabla de celdas que aplica | V-150, V-151 |
| Dientes a reponer | En parciales, para deducir; en total y sobredentadura no hacen falta (la sobredentadura puede marcar las raíces con su motivo, V-108) | Odontograma, modo «Reponer» | Piezas = dientes a reponer de esa arcada (los terceros molares cuentan, con aviso; los ganchos no suman) | V-153, V-157, V-159 |
| Ganchos | No | Odontograma, modo «Gancho»: un concepto de gancho por diente | Extensión (dientes o ganchos en los dos lados = bilateral); ganchos incluidos o cobrados | V-161 |
| Arcada | Parcial: se deduce; total y sobredentadura: Sí, se elige | Primer dígito FDI | Una prótesis por arcada | V-152, V-154 |
| Diseño bilateral | No | Casilla visible | Lleva la prótesis a la columna bilateral | V-160 |
| Conector mayor | Si el tipo lo usa (obligatoriedad: ORD-01; no obligatorio mientras tanto) | Conectores del laboratorio, vacío de fábrica; cada uno declara su arcada (DEC-CAP-103; decisión 10 de cierre, David 2026-10-21) | — | V-160, V-358 |
| Dientes que se extraerán (parcial inmediata) | No | Diente presente marcado para reponer, con el motivo «se extraerá» | Cuentan como piezas | V-108, V-164 |
| Color de diente y de encía | Según el concepto (ORD-01) | Catálogo del laboratorio; marca «No se cobra» | — | — |
| Extras | No | Extras de la variante, con unidad cerrada | Por gancho o por pieza: la cantidad sale del odontograma; por prótesis: 1; por unidad: se teclea | V-163 |
| Celda (resultado) | — | Tabla del tipo y la variante | Precio, días hábiles, unidad («por prótesis» o «por pieza»), piezas incluidas y ganchos incluidos | V-155, V-156 |
| Sugerencia de total | — | — | Posiciones 1 a 7 de ambos lados para reponer, sin gancho en un tercer molar | V-158 |

Arriba del odontograma se muestra siempre la deducción, por ejemplo: «Superior · unilateral · 2 piezas (16, 17) →
Parcial acrílica termocurable, unilateral, 1 a 3 piezas» (CASO-019, nombres de Vértice como ejemplo).

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1, C5, DP8, DP23.

### 10.11 Guarda

Captura: cada guarda es un trabajo con su línea principal (R-80); el odontograma de la guarda muestra solo la arcada de
la línea y se usa para las excepciones.

| Campo de la línea | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Concepto (tipo de guarda con su material) | Sí | Conceptos activos de Guarda del laboratorio | Arcadas que admite, coberturas, datos clínicos que pide, días hábiles, pruebas | V-072 a V-079, V-172 |
| Arcada | Sí | Superior · Inferior («Ambas» ya no aplica a guardas, R-81) | Si se marcan dientes antes: se propone por el primer dígito | V-170, V-171, V-174 |
| Cantidad | Sí | Teclado (entero mayor que cero) | — | V-176, V-353 |
| Cobertura | Si el concepto admite más de una | Completa · Parcial anterior · Parcial posterior | — | V-177 |
| Dientes (excepciones) | No | Odontograma de la arcada: ausente, implante, en erupción o con brackets, gancho, reservorio, diente puesto en la guarda | — | V-173 |
| Datos clínicos | No; nunca bloquean | Los que pide el concepto: grosor, esquema oclusal, borde, ganchos, color, nivel de protección, espacio estrecho | — | — |
| Extras | No | Extras de Guarda con su unidad: por aparato, por pieza o por cantidad (los «por arcada» van en Servicios) | Por pieza: dientes marcados de la línea | V-178 |

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1, C6 y
DP12.

### 10.12 Ortodoncia

| Campo | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Aparato | Sí, al menos uno | Búsqueda entre los aparatos activos, agrupados por las categorías del laboratorio | Unidad «por aparato», días hábiles | V-180, V-185 |
| Cantidad | Sí | Teclado (entero mayor que cero) | — | V-181, V-353 |
| Dientes | No | Odontograma con la dentición de la orden | — | V-100 |

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1.

### 10.13 Servicios

Servicios digitales (escaneo, diseño, modelo impreso, guía quirúrgica…) y servicios sobre un trabajo que ya existe. Una
orden puede ser solo un servicio.

| Campo | ¿Obligatorio? | De dónde sale | Qué se deduce o calcula | Validaciones |
|---|---|---|---|---|
| Servicio | Sí | Búsqueda entre los servicios activos | Unidad de cobro, días hábiles | V-072 a V-079 |
| Arcadas | Si se cobra por arcada | Elección explícita (no se copian de otro trabajo) | Cantidad = arcadas elegidas | V-182 |
| Dientes | Si se cobra por pieza | Odontograma | Cantidad = dientes marcados | V-183 |
| Cantidad | Si se cobra por cantidad | Teclado (entero mayor que cero) | — | V-181, V-353 |
| Trabajo existente | Si es un servicio sobre un trabajo existente | La orden y el trabajo originales, si los hizo el laboratorio; si no, una descripción (DEC-CAP-105) | — | V-184 |
| Sitios de implante planeados (guía quirúrgica) | Aparece solo si el concepto declara el papel «sitio planeado» (R-250) | Odontograma: dientes Ausentes con papel «sitio planeado» | — | V-106; V-356 |

**Retirado (David, 2026-12-05):** ya no hay texto «¿Cómo se calcula?» para este tipo. Origen: C1, C9, DP12 y DP29.

### 10.14 Odontograma estilo exocad

Un solo odontograma para Fija, Implantes, Removible, Guarda (su arcada) y Ortodoncia (dientes opcionales). Recibe la
dentición de la orden y, en guardas y removible, la arcada.

| Función | Cómo se usa | Qué hace el sistema | Validaciones |
|---|---|---|---|
| Dentición | Selector de la orden: adulta, infantil o mixta; en mixta, temporal o permanente en cada posición 1 a 5 | Muestra solo los dientes de esa dentición | V-100 a V-102 |
| Estado del diente | En la ficha del diente: Normal (al empezar), Ausente o Implante | El estado es de la orden y lo comparten sus trabajos; nunca cobra | V-103 a V-110 |
| Selección múltiple y «Aplicar a la selección» | Cada clic suma o quita un diente; «Aplicar a la selección» abre concepto, material y definitiva o provisional | Aplica a cada diente que lo admite y dice a cuáles no y por qué | V-127 |
| Selección por rango | Shift y clic entre dos dientes, o arrastre | Selecciona los dientes intermedios en orden de boca | V-127 |
| Zonas | Botones de cuadrante, Superior, Inferior y Todos | Selecciona los dientes de la zona en la dentición de la orden | V-127 |
| «Copiar a» | Desde un diente: «Copiar a…» y elegir destinos | Copia concepto, material, color y tipo de póntico o de pilar | V-127 |
| Tipo de póntico | En la ficha de un póntico | Anatómico · Reducido · Prensado | V-128 |
| Tipo de pilar | En la ficha de un pilar de puente | Corona completa · Cofia | V-129 |
| Conectores | Entre dos dientes vecinos | Une o separa; permite puentes en extensión, Maryland o de incrustación | V-120 a V-125, V-130, V-131 |
| Implante por diente | Estado Implante y sus datos en la ficha del diente | Sistema y conexión del catálogo de implantes | V-110, V-112, V-113 |
| Color por diente | En la ficha o con «Aplicar a la selección» | Guía y tono de las guías del laboratorio | V-132 |
| Puente unido | — | Dibuja los conectores del puente | — |
| Símbolo y color | — | Cada concepto declara cómo se ve en el odontograma | — |
| Marca por diente | — | «!» en el diente con un bloqueo o un aviso pendiente | — |
| Deshacer | Botón «Deshacer» | Revierte cualquier acción, también «Limpiar» | — |

Origen de la tabla: R-50 y R-51. Las funciones son decisión de David; los gestos que no se
nombran aquí son diseño de la interfaz.

### 10.15 Desglose y explicación del precio

**Quién lo ve** (R-20): Lab-economía, completo; el resto del laboratorio, sin importes ni origen, con la marca «Sin
precio» en las líneas que no lo tienen; en el portal, el dentista independiente y el administrador de la clínica,
completo: mientras capturan, la cotización de lo que capturan, con «el recargo lo fija el laboratorio» en cada trabajo
urgente (R-22, R-233); después, la cotización vigente (la que aceptaron al enviar o la que guardó el laboratorio). Si
el pedido lo envió alguien que no ve precios, antes de que el laboratorio guarde ven «El precio lo verá cuando el
laboratorio revise su pedido.»; el dentista y el
personal de la clínica, nunca, salvo en el presupuesto con la casilla «Mis dentistas ven los precios» encendida (R-231).

**Líneas:**

| Columna | Contenido |
|---|---|
| Trabajo | Posición y tipo |
| Concepto | Nombre congelado de la línea |
| Dientes o arcada | Los de la línea, en orden de boca |
| Unidad de cobro | Las de R-91: por pieza · por unidad de puente · por papel · por aparato · por arcada · por prótesis · por gancho · por cantidad · celda «por prótesis» o «por pieza» (removible con tamaño) · incluido |
| Cantidad | Deducida o tecleada, según la unidad; vacía con «incluido» |
| Precio unitario | Texto del servidor, con formato es-MX |
| Origen del precio | «Lista» · «Precio especial». Las cotizaciones guardadas antes de C1 (David 2026-11-09) siguen mostrando «Segmento {nombre}: {regla}» o «Segmento {nombre}: excepción» tal cual |
| Importe | Bruto: precio × cantidad, al centavo |
| Repetición | Trato de la repetición, si la orden lo es: «Repetición · {motivo} · {trato}» y su monto (R-203) |
| Descuento | Porcentaje o monto de la línea, con su motivo de la lista y su texto (R-236) |
| Ajuste (motivo) | Ajuste con signo y su motivo (R-106) |
| Neto | Importe − repetición − descuento ± ajuste, al centavo, mitad hacia arriba (por ejemplo, 2,998.80 en CASO-021 y 1,910 en CASO-022) |

**Marcas** (R-103): «Sin precio» · «Sin cargo» · «Incluido en {concepto}» · «No se cobra» · «Sin cotizar».

**Pie:** Subtotal · Descuento del dentista ({x} %), solo si el laboratorio lo activó · «Urgencia {x} % sobre ${base}» por
cada trabajo urgente · Total. Sin impuestos (sin reglas fiscales). El importe manual que hoy permite Inovatech no tiene
lugar en este desglose: R-106 retira el importe manual de toda la orden, y no hay precio manual por línea (DEC-CAP-86):
lo que falte se resuelve en el catálogo.

**Panel «¿Cómo se calcula?»: retirado (David, 2026-12-05, «NINGUNA nota con fórmulas»).** El modelo de precio que sigue lo
aplica el servidor y no se explica en pantalla.
Origen: C1, C3, DP1 («al centavo por línea, mitad hacia arriba; el recargo se redondea al mostrar la cotización»), DP2
(«el recargo va al final, después de todos los descuentos»), DP3 y DP14. La aritmética exacta (en qué orden se aplican
el descuento de la línea y el del dentista, y la base del recargo de cada trabajo cuando hay descuento del dentista) la
fijan R-107 y R-108 (§7.0); esta pantalla solo la muestra.

### 10.16 Alta en el laboratorio

**Quién:** personal del laboratorio con el contexto de recepción, que alcanza a todos los clientes activos (Decisión de
David, 2026-10-05, DEC-CAP-66; ACC-01; Conserva Inovatech —, captura de recepción).

**Entradas:** «Nueva orden» · «Duplicar» (desde una orden del mismo cliente: precarga paciente, dentista, trabajos,
estado de la boca e instrucciones, editables, sin elementos enviados ni pruebas: DEC-CAP-112;
conserva la función vigente de Inovatech, fila «Duplicar orden» de `ERP-MATRIZ-COBERTURA.md`, con
el aviso V-224) · «Crear presupuesto» (§10.18) · «Repetir» (§10.22).

**Bloques:** los de §10.5, con lo propio del laboratorio:

| Elemento | En el alta del laboratorio |
|---|---|
| Cliente | Búsqueda por nombre entre los clientes activos (DEC-CAP-66); muestra si es clínica o dentista independiente y su estado. |
| Dentista | Lista filtrada por el cliente, con clínica y sucursal de su vínculo a la vista (sin cédula: DEC-CAP-72) y búsqueda por nombre. Corrige (; `:551` — `{doc.name}`: solo el nombre, hasta 500 sin aviso). |
| «+ Dentista nuevo» | Para quien puede dar de alta dentistas: alta rápida sin salir de la orden, con aviso de parecido (V-048). |
| Folio externo | No se captura (DEC-CAP-81): el único folio es el que da el sistema al registrar. |
| Recepción | Fecha en que llegó el trabajo físico. Nace vacía; el botón «Hoy» la llena con la fecha del laboratorio. Aceptar no la exige (DEC-CAP-78). En un pedido solo digital la toma el servidor del día en que recibe el escaneo completo, editable con motivo (DEC-CAP-53). |
| Urgente | Casilla por trabajo: «Urgente (lo pidió el dentista)». Transcribe lo que pidió el dentista. Antes de producción, el laboratorio la marca o la quita al editar, con motivo (R-115). Al quitarla se quita su % (R-130, V-320). |
| % de recargo y fecha compromiso | Por trabajo, con la propuesta a la vista, para quien tiene el permiso (R-120 y R-127). |
| Descuentos y desglose | Solo con permiso de economía (§10.15). |
| Notas internas | Solo laboratorio; nunca llegan al portal (DP26). |

**Botones** (R-160): «Guardar borrador» · «Publicar presupuesto» (con permiso de economía) · «Registrar orden» ·
«Registrar y aceptar» (con `ordenes.revisar`) · «Cancelar» (navegación, R-225).

**Después de guardar:** R-226. Una orden registrada espera en la bandeja «Por aceptar» (R-160); si quien guardó
tiene permiso de revisión, el cierre ofrece «Revisar ahora». «Registrar y aceptar» es solo del laboratorio; lo que crea
la clínica o el dentista independiente siempre pasa por la bandeja (decisión de David, 2026-10-05, DEC-CAP-100).

### 10.17 Pedido en el portal

**Quién:** el dentista independiente; en una clínica, sus dentistas, su personal y su administrador, según la política
del portal de la clínica (quién crea pedidos: dentistas, solo la clínica o ambos; V-049; sin las políticas elegidas, V-304). El pedido llega directo al
laboratorio: la clínica no lo aprueba antes (R-230, retirada por CAP-12).

**Sin selector de laboratorio:** un dentista trabaja con un solo laboratorio.

| Bloque | En el portal |
|---|---|
| Quién pide | Cliente implícito (la clínica o el propio dentista independiente). Dentista: él mismo, o la lista de los dentistas de su clínica (al personal que el laboratorio restringió, solo los dentistas asignados o los de las sucursales asignadas (sin asignación, toda la clínica; DEC-CAP-39)), nunca la del laboratorio. Sucursal: la del vínculo del dentista, a la vista; no se elige (DEC-CAP-55). |
| Paciente y boca | Igual que en el laboratorio. |
| Trabajos | Igual. El dentista independiente y el administrador de la clínica ven el precio del laboratorio de cada renglón y el total, con «el recargo lo fija el laboratorio» en cada trabajo urgente (R-22, R-233); el personal y los dentistas de la clínica, sin precios. «¿Es urgente?» por trabajo, sin %. |
| Lo que envía | Elementos enviados de la lista del tipo, enlace de escaneo y archivos con su estado. |
| Fechas | Solo la fecha deseada (opcional, sin hora). Con varios trabajos, la ventana «Fecha deseada por trabajo» (R-237). La fecha compromiso aparece cuando el laboratorio acepta. |
| Pruebas | Puede proponer el plan; el laboratorio lo revisa al aceptar. |

**No muestra:** precios a quien no los ve: al personal y a los dentistas de la clínica (R-22); descuentos; % de urgencia; recepción; notas internas; la lista de clientes o dentistas del laboratorio.

**Enviar:** «Enviar pedido» abre una sola confirmación, igual en todo el portal, con paciente, dentista, trabajos,
elementos enviados y fecha deseada, y este texto: «El laboratorio revisará su pedido. Cuando lo acepte, verá la fecha
compromiso.» Para quien ve precios, la confirmación muestra el total y agrega: «Al enviar acepta el costo de este
pedido: {total}. Si el laboratorio cambia la cotización antes de producción, recibirá un aviso con las diferencias.» (R-233). Junto a «Guardar borrador», quien ve precios lee: «Guardar es aceptar estos precios.» No copiar
(confirmación distinta según la pantalla).

**Después:** «Pedido {folio} enviado. Está esperando la aceptación del laboratorio.» El pedido se edita mientras el
laboratorio no lo acepte (V-261; DEC-CAP-67) y se archiva en la vista propia antes de la aceptación (DP18). La clínica
puede guardar un borrador con «Guardar borrador» (R-163).

**Aprobación de la clínica** (R-230): **retirada por decisión de David (2026-11-09, CAP-12)**. El cierre del envío es el mismo para
todos los usuarios del portal; no hay bandeja «Por aprobar» ni botones «Aprobar» y «Rechazar».

### 10.18 Presupuesto

| Quién | Qué ve y qué hace |
|---|---|
| Laboratorio | «Crear presupuesto» con el formulario del alta. «Guardar borrador» lo deja privado; «Publicar presupuesto» lo muestra en el portal del cliente, en «Presupuestos» (; R-160 y R-165). Ve si sigue como presupuesto o ya es el pedido {folio}. Al publicar ve hasta cuándo vale (vigencia de `ordenes.presupuestos`, DEC-CAP-75); vencido, se muestra «Vencido» y ya no se convierte. |
| Clínica | Lista «Presupuestos» con folio, fecha, vigencia, dentista, paciente, trabajos y precios, para el administrador y, con la casilla «Mis dentistas ven los precios» encendida, para su personal y sus dentistas (R-231). No hay «Rechazar»: el que no le interesa, lo archiva en su vista (DEC-CAP-75). «Convertir en pedido» pide completar lo que falte del pedido (por ejemplo, los elementos enviados) y confirma: «Convertir el presupuesto {folio} en pedido. El laboratorio lo revisará y lo aceptará.» |
| Servidor | Registra quién convirtió, revisa duplicados (V-291), no vuelve a cotizar (DP22) y deja el pedido esperando la aceptación. |

Validaciones: V-288 a V-292 y V-310 a V-312.

### 10.19 Detalle de la orden

**Encabezado:** folio · estado (nombres de C12) · tipos de trabajo · cliente, dentista y
sucursal · paciente · canal, quién capturó y cuándo · recepción, fecha deseada y fecha compromiso de cada trabajo ·
urgencia de cada trabajo · avisos vigentes · total o «Sin cotizar», solo para quien ve precios.

| Pestaña | Contenido | Quién la ve |
|---|---|---|
| Trabajos | Odontograma y campos de cada trabajo, en solo lectura, con los motivos de sus avisos | Quien lee la orden: el laboratorio, igual que el dentista (R-24); en el portal, según R-21 (DEC-CAP-65) |
| Desglose | §10.15 | Quien ve precios |
| Pruebas | Plan, estado de cada prueba, intentos y notas | Quien lee la orden |
| Lo enviado | Elementos enviados, enlaces y archivos con autor y fecha; en cada corrección de los elementos después de la recepción, quién la pidió y por qué canal (R-135) | Quien lee la orden |
| Chat | Hilo de la orden (R-238): cada mensaje con autor, lado, fecha y hora; la marca de leído de quien lo abre; caja de texto con contador «{actual} / 2,000» | Quien alcanza la orden, en el laboratorio y en el portal; un borrador no tiene chat |
| Instrucciones y notas | Instrucciones comunes y de cada trabajo; notas internas solo en el laboratorio | Instrucciones: quien lee la orden, con autor y versiones (R-36; DEC-CAP-65); notas internas: laboratorio |
| Historia | Versiones y bitácora (R-215) | Cada quien, lo que puede ver |
| Relacionadas | Caso: cada orden con su estado; repetición: la original y sus repeticiones | Según alcance |

**Acciones:** solo las que devuelve el servidor (R-14); se describen en §10.22. Un dato vacío se dice con palabras,
«Sin especificar», nunca «—», «0» ni «$0.00».

**Bloque de pruebas** (pestaña «Pruebas»; R-137 a R-141). Cada prueba muestra su nombre, su intento, su estado con
palabras y, al lado, solo los botones que devuelve el servidor:

| Quién | Botón | Qué pide | Confirmación (texto exacto) | Validaciones |
|---|---|---|---|---|
| Laboratorio | «Agregar prueba» · «Quitar del plan» | Prueba del catálogo del tipo o, si el laboratorio lo admite, «Otro» con texto; quitar pide motivo (hasta 500) | Quitar: «Quitar {prueba} del plan. Quedará en la historia como cancelada, con su motivo.» | V-230, V-231, V-235, V-331 a V-334 |
| Laboratorio | «Enviar al dentista» | — | «Enviar {prueba} (intento {n}) a {dentista}. Recibirá un aviso en el portal.» | V-235, V-236 |
| Laboratorio | «Registrar regreso» | — | Sin confirmación: se corrige con otro evento | V-235, V-236 |
| Dentista solicitante (portal) | «Aprobar» | — | «Aprobar {prueba}. El laboratorio recibirá el aviso y seguirá con el trabajo.» | V-234, V-235 |
| Dentista solicitante (portal) | «Pedir ajuste» | Nota obligatoria (hasta 500) | «Pedir ajuste de {prueba}. El laboratorio recibirá su nota.» | V-233, V-234, V-235 |
| Laboratorio, por un dentista sin cuenta activa en el portal (R-140; DEC-CAP-47) | «Registrar respuesta del dentista» | Dentista, canal, aprobar o ajuste y nota | «Registrar que {dentista} {aprobó o pidió ajuste} por {canal}.» | V-233, V-235, V-335, V-336 |

El personal y el administrador de la clínica ven el bloque sin botones (R-140). Si el dentista tiene cuenta activa en el
portal, el laboratorio no ve «Registrar respuesta del dentista» (V-335).

**Bloque del chat** (pestaña «Chat»; R-238 a R-240). Los mensajes van en orden, cada uno con autor, lado, fecha y hora.
Abrir la pestaña marca leídos los mensajes solo para quien la abre.

| Quién | Botón | Qué pide | Confirmación (texto exacto) | Validaciones |
|---|---|---|---|---|
| Quien alcanza la orden, en el laboratorio o en el portal, en una orden no cerrada | «Enviar mensaje» | Texto de 1 a 2,000 caracteres, con contador | Sin confirmación. Junto a la caja: «Los mensajes no se pueden editar ni borrar.» | V-341 a V-344, V-270 |

En una orden entregada o cancelada el chat se lee sin caja de texto, con el mensaje de V-013.

### 10.20 Edición

- Mismo formulario (R-64), con el aviso «Editando la versión {n}».
- No se edita: el tipo de un trabajo enviado (R-61); después de pasar a producción, lo que cambia el precio (V-262). Lo
  que altera la fabricación se guarda en una versión nueva y producción lo aplica desde el siguiente paso no iniciado,
  con revisión del laboratorio y aviso a la estación (DEC-CAP-67; ORD-02, decidida por David el 2026-10-05).
- Para vaciar un campo hay un botón «Quitar» explícito; vaciar uno obligatorio se bloquea.
- Antes de guardar: «Revise los cambios», con el antes y el después de cada campo y, después de aceptar, el motivo
  (V-260).
- En el laboratorio, antes de producción, quien ve importes edita conceptos del catálogo, descuentos y recargo de
  urgencia viendo la cotización inicial de la orden junto a la nueva, línea por línea, con el total anterior y el nuevo;
  al guardar, la orden queda cotizada con los precios vigentes y, si el total cambia, pide el motivo (R-115).
- En el portal, quien ve precios edita viendo los precios recalculados y los vuelve a aceptar al guardar (R-173,
  R-233); el personal y los dentistas de la clínica editan sin precios.
- Si la edición cambia el concepto, el material o la celda de una línea con descuento, antes de guardar la pantalla
  dice «El descuento de {línea} se quitará porque cambió {qué}» (V-319; R-235). Si quita la urgencia de un trabajo con
  %, dice que se quita su recargo (V-320; R-130).
- Al guardar: versión nueva; si alguien más cambió la orden, V-257. La otra parte (portal o laboratorio) recibe un aviso
  del cambio, como propone para las ediciones del portal.

### 10.21 Bandeja y aceptación

**Bandeja «Pedidos por aceptar»:** folio · recibido (fecha y hora) · canal · cliente · dentista · paciente · trabajos
(tipo y cuántos) · urgentes · fecha deseada · «Lista para aceptar» o «{n} pendientes». Filtros por cliente, dentista,
canal, urgencia y fecha.

**Revisión:**

| Sección | Qué se ve | Qué se decide |
|---|---|---|
| Quién pide | Cliente, dentista, sucursal, quién capturó y canal | — |
| Paciente y trabajos | Cada trabajo con sus avisos y motivos | Devolver para corrección si algo está mal |
| Lo enviado | Elementos, enlaces y archivos | — |
| Pruebas | Plan propuesto | Ajustar el plan antes de aceptar |
| Fechas | Fecha deseada de cada trabajo (la suya o la de la orden), recepción y propuesta de cada trabajo con su cálculo (concepto más lento y sus días hábiles) | Registrar la recepción, que no se exige para aceptar (DEC-CAP-78); aceptar o no la fecha deseada de cada trabajo (una sola respuesta si la orden tiene un solo trabajo; R-170); fecha compromiso de cada trabajo, con motivo de la lista (R-236) si no es la propuesta o si aún no hay recepción |
| Urgencia | Trabajos urgentes, que pasan antes que cualquier trabajo normal en producción (R-234) | % de cada uno, con hasta 2 decimales; si conviene, adelantar su fecha compromiso con la urgencia como motivo (R-234) |
| Precio | Desglose (Lab-economía), con la cotización inicial (la que aceptó la clínica al enviar, si la hay; R-233) junto a la vigente, o lista de faltantes | Volver a cotizar con los precios vigentes, antes de producción (R-115) |
| Lo que falta | Lista viva de los puntos de ACEPTACION_INCOMPLETA | — |

**Acciones:**
- «Aceptar orden», activo solo sin pendientes. Confirmación: «Aceptar la orden {folio}. Quedará aceptada con estas fechas
  compromiso: {lista}. La clínica recibirá el aviso.» Aceptar no congela el precio ni crea el cargo (R-118, R-119), así
  que la confirmación no habla de cobranza; el efecto en cobranza va en «Pasar a producción» (§10.22).
- «Aceptar y pasar a producción» (T11 de §9.5), con las condiciones de R-171 y R-176, en toda clínica: solo el
  laboratorio aprueba cargos (Decisión de David, 2026-10-05). Pasa siempre la orden completa: la confirmación no
  lista trabajos ni ofrece casillas por trabajo *(CAP-03, David, 2026-10-30/2026-11-10; sustituye la elección por trabajo de la decisión de David, 2026-10-21)*.
- «Devolver para corrección», con observaciones obligatorias (V-256) y, si hace falta, los trabajos que se corrigen, cada uno con su nota opcional; los demás no cambian (R-169; DEC-CAP-49 b; V-316). Confirmación: «La clínica verá sus observaciones y
  podrá corregir el pedido.»

Validaciones: V-250 a V-257.

### 10.22 Acciones del detalle

| Acción | Quién | Qué pide | Confirmación (texto exacto) | Validaciones |
|---|---|---|---|---|
| Cancelar | Clínica: retira su pedido antes de la aceptación (después, «Solicitar un cambio o la cancelación»). Laboratorio (L9): con motivo, también en producción (R-192). Nadie cancela una orden terminada, ni un trabajo suelto de ella: la acción no se ofrece (R-192, V-348) | Motivo (hasta 500) | «Cancelar la orden {folio}. Dejará de contar para finanzas y su desglose quedará en la historia. Un administrador puede descancelarla mientras no esté terminada.» Si es parte de un caso, se agrega: «Las demás órdenes del caso no cambian.» Si está en producción, se agrega: «Sus unidades de producción se cerrarán sin marcarse entregadas.» (R-195) | V-264, V-265, V-287, V-348 |
| Archivar | Cada usuario, en su vista; en el laboratorio también por usuario (DEC-CAP-69) | — | «Archivar quita la orden de su lista. No cambia la orden ni su dinero, y puede restaurarla cuando quiera.» | V-269 |
| Restaurar | Quien la archivó | — | Sin confirmación: se deshace con «Archivar» | — |
| Descancelar, reabrir o corregir un estado | Administrador de órdenes (`ordenes.administrar`; DP19, DEC-CAP-101) | Motivo (hasta 500) | «{Acción} la orden {folio}. Quedará en la bitácora con su motivo.» | V-266 a V-268 |
| Repetir | Laboratorio, con la autoridad de captura del cliente (R-202) | Trabajos entregados y líneas que se repiten, motivo de catálogo y texto opcional; el dentista puede cambiar dentro del mismo cliente | «Se creará una orden de repetición ligada a {folio}, con el motivo «{motivo}». Se cobra según la regla de ese motivo: {regla}.» | V-280 a V-284, V-351 y V-352 |
| Duplicar | Quien puede capturar para ese cliente, en el laboratorio o en el portal (R-212b) | — | Abre una captura nueva precargada; no guarda nada | V-224 |
| Exportar a exocad | Solo personal del laboratorio, con lectura clínica y además el permiso de exportación `ordenes.exportar`; nunca un usuario del portal (DEC-CAP-45 y DEC-CAP-101) | Los trabajos exportables, marcados para elegir; los que no se pueden exportar aparecen sin casilla y con su motivo (R-153, R-154) | El botón lleva el rótulo «pendiente de verificación» mientras no pasen las dos pruebas de R-157. «Se descargará un archivo `.dentalProject` con {n} trabajo(s) de la orden {folio}. Lleva el consultorio y {el nombre del paciente · el folio}. Quedará registrado.» Si la orden cambió después de la última exportación, el detalle muestra: «El último archivo exportado ({fecha}) ya no corresponde a la versión vigente.» Mientras no pasen las dos pruebas, nada se presenta como terminado y las estructuras no se exportan (DEC-CAP-108). | V-300 a V-302 (V-303, retirada) |
| Pasar a producción | Revisor (`ordenes.revisar`) | Todos los trabajos de la orden (CAP-03); no se eligen | «Pasar a producción {la orden {folio}}. Su precio quedará fijo para siempre y se crearán sus unidades de producción.» El precio que queda fijo es el de toda la orden (R-117). Para Lab-economía se agrega el efecto en cobranza: en el primer paso nace el cargo único de la orden con el importe congelado (R-119; DEC-CAP-36); su texto lo fija la interfaz con Finanzas. | V-252 (como en aceptar), V-091; `CONFIGURACION_PENDIENTE` sin modo de incorporación |
| Cambiar fecha compromiso | Laboratorio (L7), después de aceptar | Trabajo, fecha nueva y motivo de la lista, con texto de hasta 500, obligatorio con «Otro» (R-236) | «La fecha compromiso de {trabajo} pasa de {antes} a {después}. La clínica recibirá el aviso.» | V-054, V-055, V-061, V-325, V-326 |
| Cambiar la recepción | Laboratorio (L8) | Fecha y motivo (hasta 500) | «La recepción pasa de {antes} a {después}. Las propuestas de fecha se recalculan; las fechas compromiso no cambian solas.» | V-051, V-062 |
| Guardar cotización · Recotizar | Laboratorio con economía, antes de producción; recotizar exige además `ordenes.revisar` (L6, R-120; DEC-CAP-101) | Muestra la cotización inicial junto a la nueva, línea por línea; pide motivo (hasta 500) al recotizar y siempre que cambie el total (R-115) | Recotizar: «Recotizar la orden {folio} con los precios vigentes. Total anterior {antes}; total nuevo {después}. La clínica verá el precio nuevo.» | V-083, V-090, V-091 |
| Solicitar un cambio o la cancelación | Clínica que crea pedidos para ese cliente, después de aceptar (R-174) | Tipo (cambio o cancelación), lo que pide, motivo (hasta 500) y, si hace falta, archivos o una versión propuesta (abre el formulario de edición; R-174; DEC-CAP-67) | «Enviar la solicitud al laboratorio. El pedido no cambia hasta que el laboratorio la acepte.» En una orden terminada, el tipo «cancelación» no se ofrece (R-174) | V-034, V-270, V-348 |
| Retirar la solicitud | Quien la hizo, mientras esté abierta | — | Sin confirmación: puede volver a solicitar | V-270 |
| Responder una solicitud | Laboratorio (`ordenes.revisar`) | Aplicar (abre la edición con lo pedido) o rechazar con motivo (hasta 500) | Rechazar: «Rechazar la solicitud de {quién}. Recibirá su motivo.» Aplicar una cancelación: la confirmación de «Cancelar»; en una orden terminada solo se rechaza (R-192) | V-034, V-264, V-348 |
| Agrupar en caso · Quitar del caso | Laboratorio (R-208) | Las órdenes del mismo paciente y cliente | Agrupar: «Juntar {folios} en un caso. Cada orden sigue con su estado, su precio y sus fechas.» Quitar: sin confirmación | V-285, V-286 |
| Subir archivo o agregar enlace | Laboratorio; clínica según §9.6 | Archivo (hasta 70 MiB si es escaneo, o el límite menor del laboratorio; DEC-CAP-61) o enlace `https`; con un enlace vigente, la casilla «Agregar como enlace adicional», sin marcar: el nuevo reemplaza al vigente o al que se elija (R-246) | Sin confirmación; con un enlace vigente, el aviso V-347 | V-204 a V-213, V-346 y V-347 |
| Retirar archivo o enlace | Laboratorio, con `ordenes.gestionar` (L14); la clínica, los suyos mientras puede editar su pedido; después, lo pide al laboratorio (DEC-CAP-90) | Motivo (hasta 500) | «Retirar {archivo}. Dejará de verse, quedará en la historia y se puede restaurar.» | V-214, V-315 |
| Restaurar archivo | Igual que quien lo retira: laboratorio, con `ordenes.gestionar` (L14); la clínica, los suyos mientras puede editar su pedido; después, lo pide al laboratorio (R-148) | Motivo (hasta 500) | Sin confirmación | V-214, V-315 |
| Cambiar la visibilidad de un archivo | Laboratorio, con `ordenes.gestionar` (L21); la clínica nunca (CLI-03) | Clase nueva (de interno o comercial a compartido, o al revés) y motivo (1 a 500) | «{archivo} pasará de {clase anterior} a {clase nueva}. {La clínica podrá verlo · La clínica dejará de verlo}. Quedará en la historia con su motivo.» | V-321, V-322 |
| Imprimir hoja de trabajo | Laboratorio | — | Abre la hoja de cada trabajo (§10.23); la impresión queda registrada (R-189) | — |
| Documento para la clínica | Laboratorio; la clínica, de sus órdenes | — | Abre el documento (§10.23), con importes solo para quien los ve y la leyenda «sin validez fiscal» | — |

Ninguna confirmación dice «no se puede deshacer» (R-191). Las acciones de distinto peso no comparten menú sin
separación (no copiar: «Repetir tarea» terminó en «Iniciar tarea»).

### 10.23 Impresión

**Hoja de trabajo** (R-189): una por **trabajo**, en un solo documento por orden; cada hoja dice a qué orden y a qué caso
pertenece. «Imprimir caso completo» pone en un solo documento todas las hojas de todos los trabajos de todas las órdenes
del caso. Lleva el detalle clínico y las instrucciones completos: el laboratorio ve exactamente lo
mismo que el dentista (Decisión de David, 2026-10-04; R-24). Cada impresión queda registrada: quién, cuándo, qué orden
y qué salió (R-189; CLI-04).

| Parte | Contenido |
|---|---|
| Encabezado | Nombre del laboratorio (de su configuración), folio de la orden, trabajo («Trabajo {n} de {total}» y su tipo), caso al que pertenece, si lo hay, recepción, fecha deseada del trabajo (la suya o la de la orden; R-237), fecha compromiso del trabajo y «URGENTE» si el trabajo es urgente. |
| Quién | Cliente, dentista, sucursal y paciente (el nombre del paciente lo ve quien fabrica o entrega: CLI-05, decidida el 2026-10-05; R-34). |
| Trabajos | Cada línea con su nombre congelado, dientes, papel, material, tipo de póntico o de pilar, color y los motivos de sus avisos; el odontograma completo, igual que lo ve el dentista (R-24). |
| Lo enviado | Elementos enviados por su nombre, el texto de «Otro» y el enlace de escaneo como texto. |
| Pruebas | El plan con su orden. |
| Instrucciones | Comunes y de cada trabajo, completas, igual que las ve el dentista (R-24). |
| Pie | «Impreso el {fecha y hora}» (no se confunde con la recepción), casillas de firma de producción, calidad y entrega. |

**No lleva:** precios, descuentos, % de urgencia ni notas internas.

**Documento para la clínica** (R-190): el presupuesto o la orden, para imprimir o descargar.

| Parte | Contenido |
|---|---|
| Encabezado | Nombre del laboratorio, folio, fecha de recepción, fecha deseada y fecha compromiso de cada trabajo, estado con su nombre del portal (§9.2). |
| Quién | Cliente, dentista solicitante, sucursal y paciente. |
| Trabajos | Cada trabajo con sus líneas (concepto, dientes o arcada, cantidad), elementos enviados y plan de pruebas. |
| Importes | Solo para quien ve importes (R-20): el desglose de la cotización guardada (§10.15), con descuentos, recargo y total. Sin cotización guardada, «El precio lo verá cuando el laboratorio revise su pedido.». Para quien no ve importes, la sección no aparece. |
| Pie | «Sin validez fiscal», sin datos fiscales; «Impreso el {fecha y hora}». |

**No lleva:** notas internas, cotización previa ni costos internos (R-23).

---

### 10.24 Pruebas de la captura por tipo de trabajo (insumo de §11)

Datos: Laboratorio Vértice, marcado «(ejemplo)». Los importes son de Vértice y §7 los comprueba.

| Prueba | Caso o variante | Qué se comprueba | Regla |
|---|---|---|---|
| T-CLI-01 | CASO-019 | superior, unilateral, 2 piezas: U 1–3; con «diseño bilateral», B 1–3 | R-73 |
| T-CLI-02 | CASO-022 | inferior, bilateral, 5 piezas: B 4–7 | R-73 |
| T-CLI-03 | CASO-025 | superior, bilateral, 12 piezas: provisional 4 o más; no sugiere total | R-73 y R-74 |
| T-CLI-04 | CASO-006, CASO-056 y CASO-063 | sugieren total; CASO-063 son dos prótesis, cada una con su base | R-71 y R-74 |
| T-CLI-05 | CASO-009, CASO-040 y CASO-055 | total sin dientes, con tipo y arcada: se guarda | R-74 |
| T-CLI-06 | CASO-006 con gancho en el 18; CASO-006 con el 18 marcado para reponer | con el gancho, no sugiere total (queda parcial de 8 o más); con el 18 marcado, sugiere total y, si se deja como parcial, el 18 cuenta como pieza y avisa | R-74 |
| T-CLI-07 | CASO-019 con la celda B 1–3 inactiva y «diseño bilateral» | se abre el modal; quien no administra el catálogo no la activa; la orden no se aprueba | R-75 |
| T-CLI-08 | CASO-050 sin conector mayor, como en el original | aviso de dato mínimo; con barra lingual, B 4–7 con el conector incluido (el conector sale del catálogo del laboratorio, vacío de fábrica; decisión 10 de cierre) | R-79 |
| T-CLI-09 | CASO-029 | por diente, una línea definitiva (corona y zirconia monolítica) y una provisional (PMMA, material incluido); no bloquea | R-45 y R-46 |
| T-CLI-10 | dos coronas definitivas en el 11 | bloquea | R-46 |
| T-CLI-11 | CASO-010 con el 14 Ausente y corona | bloquea | R-43 |
| T-CLI-12 | CASO-018 | estructura 43-42-41-31-32-33; pilares 43 y 31; pónticos 42, 41, 32 y 33; aviso de extensión | R-67 |
| T-CLI-13 | CASO-003, CASO-041, CASO-042 y CASO-066 | aviso «¿son coronas ferulizadas o falta marcar un ausente?» | R-67 |
| T-CLI-14 | estructura 16-15-36; estructura de un diente | bloquea las dos | R-67 |
| T-CLI-15 | CASO-017 | 41, 46 y 47 en Implante; concepto de Implantes; retención atornillada directa; si el concepto exige sistema y conexión, no se acepta sin ellos | R-41, R-69 y R-70 |
| T-CLI-16 | dentición | infantil acepta 55 y rechaza 15; mixta acepta 13 o 53 en la posición 3, no los dos; el 16 siempre es permanente | R-39 |
| T-CLI-17 | CASO-020 y CASO-046 | una guarda superior, cantidad 1, mismo importe; «ambas» crea dos; arcada no admitida bloquea; el 36 en una guarda superior se rechaza | R-80 a R-82 |
| T-CLI-18 | CASO-024 y CASO-033 | Servicios: guía quirúrgica sin dientes; modelo impreso por arcada, una arcada | R-88 |
| T-CLI-19 | CASO-064 | ortodoncia con un aparato; un compromiso anterior a la recepción se rechaza con mensaje | R-86 y R-127 |
| T-CLI-20 | elementos enviados | sin elementos no se envía ni se registra (un borrador sí se guarda: DEC-CAP-82); solo con enlace o con un archivo de escaneo, sí (DEC-CAP-94); «Otro» de 101 caracteres se rechaza; los 13 casos con «Otro» guardan código y texto aparte | R-132 y R-133 |
| T-CLI-21 | fechas con un calendario de lunes a viernes «(ejemplo)» | CASO-020: recepción viernes 2026-08-07, guarda de 5 días → 2026-08-14. CASO-049 y CASO-050 en una orden con dos trabajos: recepción sábado 2026-09-19, 7 y 10 días → 2026-09-29 y 2026-10-02. Sin calendario: 409. Sin recepción: «Falta registrar la recepción» | R-124 y R-126 |
| T-CLI-22 | CASO-007 y CASO-024 | urgentes sin % no se aceptan; con 30 %, el cálculo de §7 da 1,170 y 2,470 | R-130 |
| T-CLI-23 | pruebas de CASO-029 | estructura y bizcocho se envían a la vez; «requiere ajuste» sin nota se rechaza; un segundo ajuste no borra el primero | R-138 y R-139 |
| T-CLI-24 | archivos | un STL de 70 MiB (73,400,320 bytes) entra y uno de un byte más se rechaza con mensaje; una foto con `Orientation=6` se guarda y se muestra derecha y sin metadatos | R-145 y R-146 |
| T-CLI-25 | exportación | una cofia en el 35 da `Coping` en 35 y su antagonista en 25; un puente no se exporta antes de que el puente posterior real confirme la regla (DEC-CAP-59 y DEC-CAP-108); sin configuración exocad, 409 | R-151 a R-157 |

Los datos de Vértice que faltan para estas pruebas se cargan como ejemplo: las arcadas que admite cada uno de sus 8
conceptos de guarda, los días hábiles de los 63 conceptos que no los traen (0 es válido) y los tipos de trabajo de sus 11
elementos enviados.

## 11. Criterios de aceptación

Esta sección dice cómo se comprueba cada regla de §6. Un criterio se cumple solo si pasa contra el servidor y la base; si
dice «la pantalla», también se prueba en la interfaz.

**Cómo leerla.**

- Cada criterio es «CA-nnn» y tiene la forma **Dado** (datos y configuración) / **Cuando** (la acción) / **Entonces** (lo
  que se debe observar). Cada regla R-01 a R-250 en uso, y R-212b (243 reglas), tiene al menos un criterio con su mismo
  número; la columna «Criterios» de §12.1 da la vuelta.
- **Datos.** Laboratorio Vértice con su catálogo y sus 70 casos (`~/Downloads/lab-inovatech-casos-prueba/`), cargados como
  ejemplo y marcados «(ejemplo)». Sus precios son inventados. La configuración que cada criterio necesita (ventana de duplicados, calendario, catálogos de motivos, de pruebas y de elementos, arcadas de las guardas, días
  hábiles de los conceptos que no los traen) también se carga como ejemplo. Lo que dice «sin configuración» se prueba con
  ese ámbito o catálogo vacío.
- **Base.** Reúsa las pruebas ya escritas en cada sección: sondas S-01 a S-44 (§7.10), A-01 a A-19 (§8.20), AC-FLU-01 a
  AC-FLU-22 (§9.10), T-CLI-01 a T-CLI-25 (§10.24) y las de dependencias (§14.13). Los códigos y textos de los mensajes son
  los de §8 (V-nnn).
- Ya no hay fichas DEC-CAP abiertas: los criterios prueban lo que decidió David y, donde la regla lo marca, su
  interpretación. Un criterio que depende de una ficha de otro módulo que sigue abierta (§15.3 y §15.4) lo dice y prueba
  la lectura prudente que fija la regla, no una respuesta inventada.

### 11.0 Prueba de aceptación del cálculo

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-000 | R-90 a R-120; R-75; R-130; R-194; R-203 | El catálogo de Vértice cargado como ejemplo, con la configuración de §7.10: unidad de cobro por concepto, provisionales y pilares con su material incluido, sin segmentos Convenio ni Maquila (retirados por C1, David 2026-11-09: una sola lista), tabla del removible de §7.5, las 8 guardas con las dos arcadas, descuento del dentista desactivado, servicios en su apartado, implantes como tipo propio con sus materiales dados de alta en Implantes y «Puente provisional (incluye material)» (ejemplo) para CASO-003 y CASO-028 | Se capturan los 70 casos de `2_casos.json` tal como vienen, el laboratorio fija el 30 % de urgencia donde el caso lo trae y se cotizan | **El cálculo reproduce `esperado.total` de los 70 casos (70/70)**, y también su subtotal y su recargo de urgencia. Las únicas diferencias son las correcciones intencionales que lista §7.10: el saldo de CASO-037 (cancelada: sin importe ni saldo para finanzas; su cotización de 1,300 queda en la historia; DP7, R-194) y las de forma, con el mismo dinero: renglones de $0 que se muestran «incluido» (18 casos, R-93), el renglón de material de provisional que deja de existir en CASO-003 y CASO-028 (forma a, §7.3), CASO-063 en dos trabajos de 2,600 más su placa base (R-71), nueve órdenes con más de un trabajo (CASO-015, 023, 027, 034, 036, 040 y 057 por DP29; CASO-029 por C8; CASO-063 por R-71) y los puentes con sus dientes en orden de boca y su material en su línea de precio (R-45, R-67). Ningún caso queda bloqueado. Las sondas S-01 a S-44 dan el resultado de su tabla; corren en la calculadora v2, rehecha el 2026-10-05 como aprobó David (DEC-CAP-109) | §7.10; `resultados-spec.json` |

### 11.1 Actores y acceso (R-01 a R-28, R-229 y R-230)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-001 | R-01 | El módulo terminado | Se corren los criterios de esta sección | Cada uno de los 21 temas de §1.2 tiene al menos un criterio que pasa (tabla de alcance de §12.4) y ninguno queda remitido a otro módulo | §1.2 |
| CA-002 | R-02 | Un borrador del laboratorio, CASO-037 cancelada y CASO-057 aceptada con dos trabajos (implantes 2,100 y fija 1,700) | Se consultan el tablero, Producción, Logística, Inteligencia, Dentistas y Finanzas | El borrador y la cancelada no aparecen en ninguna lista ni conteo («por revisar» incluido); CASO-057 muestra 3,800 leyendo el total de cada trabajo, no una línea por trabajo; ningún comando de la captura escribe en una tabla de otro módulo | AC-FLU-21 |
| CA-003 | R-03 | El modelo con las adiciones de §5 | Se revisa contra ERP-GUIA-MODULOS §3 y se envía un `details` con dientes, precio o material | No hay una segunda tabla para clientes, dentistas, órdenes, trabajos, versiones, precios, notas, archivos, bitácora, configuración ni retrabajos; dientes, líneas, precios, elementos enviados y pruebas tienen tabla propia; el `details` con esos datos se rechaza (400) | V-005 |
| CA-004 | R-04 | Los comandos y tablas de la captura | Corre la prueba de principios del proyecto | Todo importe viaja como texto y se guarda `numeric`; todo comando exige `Idempotency-Key`, CSRF y doble autorización; toda política sin versión vigente da 409 `CONFIGURACION_PENDIENTE`; los históricos rechazan UPDATE y DELETE; las transiciones tienen disparador. Una regla que no cumple un principio aparece como ficha de §15, no como excepción en el código | §1.5 |
| CA-005 | R-05 | `ordenes.duplicados`, `laboratorio.calendario` y `ordenes.repeticion` sin versión vigente | Se envía un pedido, se pide la propuesta de fecha y se crea una repetición | Cada comando responde 409 `CONFIGURACION_PENDIENTE` y dice qué falta; ninguno usa un valor escrito en el código. Al abrir la captura, la pantalla avisa qué falta para cada tipo antes de empezar. Cada cotización y cada propuesta guardan la revisión de los ámbitos que usaron | AC-FLU-05; S-22; S-31; V-007 |
| CA-006 | R-06 | El entorno sintético recién sembrado | Se lee el catálogo, las arcadas de las 8 guardas y la plantilla del removible | Todo lo sembrado lleva «(ejemplo)»; los precios salen solo de `1_laboratorio_y_catalogo.json`; la plantilla del removible trae cortes y extensiones, sin precios ni días | §7.5 |
| CA-007 | R-07 | El esquema con todas las tablas nuevas de §5 | Corre `test/esquema-integridad.test.js` | Cada tabla nueva tiene `laboratory_id` en su llave primaria y en cada llave foránea a otra tabla del laboratorio, salvo los catálogos fijos del sistema (R-07, R-08), que son globales e inmutables | ERP-PENDIENTES §11.11.2 |
| CA-008 | R-08 | CASO-049 guardada con «Antagonista» y «Registro de mordida» del catálogo `elementos_enviados` | Se desactiva «Antagonista» y se abre CASO-049 y una orden nueva | CASO-049 sigue mostrando «Antagonista» (código con llave foránea y etiqueta copiada); la orden nueva ya no lo ofrece. El catálogo `motivos_repeticion` no tiene columna de cobro: el trato vive en `ordenes.repeticion` | — |
| CA-009 | R-09 | Pantallas del laboratorio y del portal, hoja de producción, mensajes de §8 y ayuda | Una prueba compara sus textos con el glosario (§2 y §10.3) | Cada tipo, arcada, papel, acción y estado se llama igual en todos lados; ningún mensaje muestra un código crudo («registro_oclusal»); ningún estado se muestra como «Aprobada» o «Pendiente»; los mensajes usan el nombre congelado del concepto de la línea | AC-FLU-01 |
| CA-010 | R-10 | Los mismos textos | Se buscan «pilar», «revisión», «cuenta» y «sede» a secas | No aparecen: se lee «pilar de puente», «pilar de removible» o «pilar del implante»; «revisión del laboratorio» o «número de revisión»; «cuenta» solo para dinero; «sede» solo del laboratorio y «sucursal» de la clínica | — |
| CA-011 | R-11 | Un usuario con un contexto de recepción del laboratorio y otro de una clínica | Envía un pedido con el contexto de la clínica y con `rol`, `customer_id` o `dentist_id` en el cuerpo | Cliente y dentista salen del contexto guardado; los campos de autoridad se rechazan (400 › `CAMPO_NO_PERMITIDO`); el pedido no gana ninguna facultad del contexto del laboratorio | V-086 |
| CA-012 | R-12 | Un usuario del portal de la clínica A y una orden de la clínica B | Pide el detalle sin sesión, con sesión y sin permiso, y con permiso pero con un parámetro inválido | 401, después 403 sin decir si la orden existe, después 400; nunca 404 antes de 403 ni 409 o 422 antes de 403 (decisión 36 de cierre, David 2026-10-21). Ningún mensaje nombra la orden, el dentista ni el cliente ajenos | V-001 a V-004 |
| CA-013 | R-13 | Un pedido del portal con un trabajo de Guarda | El cuerpo trae `precio`, `descuento`, `porcentaje_urgencia`, `fecha_compromiso`, `fecha_recepcion`, `nota_interna` o un campo de Removible | 400 `DATOS_INVALIDOS` › `CAMPO_NO_PERMITIDO`, con el nombre del campo; nada se guarda. Una edición válida no cambia estado, cliente, aceptación ni importe congelado | V-086 |
| CA-014 | R-14 | CASO-005 aceptada, leída por un revisor sin `ordenes.administrar` | Lee el detalle y llama directo a «reabrir la revisión» | La lista de acciones permitidas no trae «Reabrir» ni «Descancelar» y la pantalla no las ofrece; la llamada directa responde 403. Ninguna pantalla ofrece «Eliminar» una orden | §9.6 |
| CA-015 | R-15 | La tabla de permisos de §3.3 a §3.5 | Se cambia una fila (por ejemplo, quién archiva) | Cambian a la vez la autorización del servidor, las acciones permitidas y el texto de la ayuda; la prueba de coherencia falla si uno de los tres no coincide | — |
| CA-016 | R-16 | Cada fila de §3.3, §3.4 y §3.5 | Corre la batería de pruebas de API | Hay una prueba por fila: éxito para quien tiene el permiso, 403 para quien no y ningún campo oculto en la respuesta de quien no debe verlo | `test/order-access.test.js` |
| CA-017 | R-17 | Un usuario del portal que entró por OIDC; un administrador de la clínica y un dentista independiente con cuenta creada con el procedimiento manual documentado | Deja la sesión sin actividad más de una hora con el equipo encendido; envía un comando sin `Origin` válido; envía otro sin `Idempotency-Key`; abre el portal en el navegador donde ya hay una sesión del laboratorio; el administrador de la clínica y el dentista independiente entran sin segundo factor | La sesión sigue vigente; 403 por CSRF; 400; la sesión del laboratorio sigue vigente y no se mezclan facultades. No existe selector de laboratorio. Nadie pide segundo factor; la cuenta se crea con el procedimiento manual documentado mientras TRV-04 siga abierta (DEC-CAP-39). *(Decisión de David, 2026-10-21: sin segundo factor y sin caducidad por inactividad.)* | V-002 |
| CA-018 | R-18 | DOC-01, dentista de Vértice; un dentista con dos vínculos activos (dos clínicas) | Entra al portal y crea un pedido; se intenta vincular a DOC-01 con una segunda clínica; se pide por el dentista de los dos vínculos | No ve selector de laboratorio ni de clínica; el pedido es del único laboratorio de la instalación. El segundo vínculo activo se rechaza (índice único parcial, R-30). El dentista de los dos vínculos no puede ser solicitante: 409 `CONFIGURACION_PENDIENTE` hasta que el laboratorio deje uno | — |
| CA-019 | R-19 | CASO-049 con una nota interna, un archivo interno y un evento `exportacion_exocad` | El dentista solicitante lee el detalle, la lista, los avisos y la historia | Cada respuesta trae solo los campos declarados para su audiencia; ni la nota, ni el archivo interno, ni el evento viajan, tampoco en conteos, sumas o exportaciones | §5.13 |
| CA-020 | R-20 | CASO-022 aceptada (1,910), cargada como orden de una clínica de ejemplo con usuarios de personal, administrador y dentista de clínica; CASO-004 cargada como orden de un dentista independiente (ejemplo); un técnico del laboratorio sin economía | Cada uno lee lista, detalle, impresión, avisos y cuenta | Personal y dentista de clínica: ningún precio, total, descuento, recargo, pago ni saldo, aunque se les conceda economía por error. Administrador: desglose, total y cuentas por orden, agrupadas por dentista. Independiente: su total y su cuenta. Técnico: líneas y cantidades sin importe | A-19; AC-FLU-07; §14.13 |
| CA-021 | R-21 | El mismo pedido de clínica, aceptado | Lo lee el personal de la clínica | Ve paciente, dentista, sucursal, trabajos y conceptos sin precio, elementos enviados, pruebas, fechas, urgencia, estado, versiones, archivos compartidos y bitácora. Fuera de R-20, R-22 y R-23 no falta ningún campo: también ve el detalle clínico (odontograma, colores, implantes) y las instrucciones con autor y versiones (DEC-CAP-65); el dentista de clínica los ve solo en sus órdenes y el personal restringido, solo en las que alcanza (DP21 se lee sobre dinero) | — |
| CA-022 | R-22 | CASO-004 capturado en el portal por el administrador de la clínica, por el dentista independiente, por el personal y por un dentista de la clínica | Agregan conceptos, piden la vista previa y consultan el catálogo de alta | El administrador y el independiente ven el precio del laboratorio de cada renglón (1,100 en total) antes de guardar; el personal y el dentista de clínica no reciben precio, importe ni descuento en ninguna respuesta, aunque tengan una concesión por error; el catálogo de alta viaja sin precios para todos | AC-FLU-08; A-19 |
| CA-023 | R-23 | Una clínica con sus dentistas vinculados y el laboratorio con 32 dentistas; un contexto de personal sin asignación y otro que el laboratorio restringió a un dentista o a una sucursal | El personal abre el selector de dentista, sin asignación y restringido; un dentista abre el suyo; cualquiera pide notas, archivos internos, borradores del laboratorio o la auditoría | El personal sin asignación solo ve los dentistas vinculados y activos de su clínica; el restringido, solo los dentistas asignados o los de las sucursales asignadas (DEC-CAP-39); el dentista, solo a sí mismo; lo demás no viaja | — |
| CA-024 | R-24 | CASO-029, con odontograma, colores, implantes, instrucciones, elementos enviados y archivos, pedido por un dentista | Lo abren el revisor, un técnico en producción, Calidad y quien exporta a exocad | Cada uno ve exactamente lo mismo que el dentista: el mismo odontograma con estado y papel de cada diente, los mismos conceptos, materiales, colores, instrucciones, elementos, pruebas, fechas y archivos. Nada se omite en la hoja de producción ni en la exportación | — |
| CA-025 | R-25 | Un contexto `clinic_staff` sin asignación y otro restringido por el laboratorio a un dentista de la clínica; el administrador de la clínica | Se intenta concederle `orders.economy.read` en la base; el personal guarda un borrador, convierte un presupuesto, adjunta un archivo, acepta un pedido y responde una prueba; el restringido pide por otro dentista y lista las órdenes; pide el administrador de la clínica | El disparador de restricción rechaza la concesión. Borrador, conversión y archivo: sí. Aceptar y responder la prueba: 403. El pedido registra al personal como quien pidió, junto al dentista. El restringido solo pide por su dentista (por otro, 403) y solo ve sus órdenes; el que no tiene asignación ve toda la clínica (DEC-CAP-39). El administrador de la clínica pide por un dentista vinculado. Dar de alta un personal en la cuenta de un dentista independiente se rechaza (422 › `SOLO_CLINICA`, V-305; DEC-CAP-68) | §14.13 |
| CA-026 | R-26 | Una clínica con política `dentistas` confirmada; otra con `solo_clinica`; otra con `ambos`; otra sin confirmar | Pide el personal y pide un dentista de clínica | `dentistas`: el personal recibe 403 y el dentista pide para sí. `solo_clinica`: el dentista recibe 403. `ambos`: los dos. Sin elegir: 409 `CONFIGURACION_PENDIENTE` (V-304). Un dentista independiente pide para sí sin ninguna política. El dentista siempre sale de la sesión | V-049; V-304 |
| CA-027 | R-27 | Un usuario con `ordenes.crear` sin contexto de recepción; otro con el contexto de recepción para todos los clientes activos (DEC-CAP-66); un cliente recién dado de alta y otro inactivo | El primero registra CASO-001; el segundo registra CASO-001, una orden del cliente nuevo y otra del inactivo | El primero: 403. El segundo registra CASO-001 y la del cliente nuevo sin crear otro contexto, con el cliente elegido de forma explícita; la del inactivo se rechaza. La orden guarda por separado quién capturó, quién solicita y el cliente responsable | V-041 |
| CA-028 | R-28 | Un administrador del laboratorio; el administrador de la clínica | Da de alta, con su rol, suspende y da de baja a un usuario del portal; da de alta a un personal restringido a ciertos dentistas o sucursales; intenta darle un permiso interno o economía a un contexto de personal; el administrador de la clínica intenta dar de alta a su personal | Cada paso queda con motivo en la bitácora; la restricción queda en el contexto; el comando rechaza el permiso interno y la economía; el administrador de la clínica no da de alta: solo solicita el alta al laboratorio (DEC-CAP-39) | — |
| CA-229 | R-229 | Una clínica nueva sin políticas elegidas; un dentista independiente; la pantalla de acceso al portal; un laboratorio con `permitir_independientes` apagada y otro con `portal_independientes` apagada | Pide su personal; el laboratorio intenta guardar políticas en la cuenta del independiente; busca «Quién aprueba cargos» y quita «Órdenes»; elige todas las políticas y apaga «Estado de cuenta»; en el primer laboratorio se intenta dar de alta a un dentista independiente como cliente; en el segundo, crear la cuenta del portal de un dentista independiente | 409 `CONFIGURACION_PENDIENTE` (V-304); las políticas del independiente, 422 › `SOLO_CLINICA` (V-305); «Quién aprueba cargos» no aparece en la pantalla (queda fija en el laboratorio, 2026-10-05) y quitar «Órdenes» no se ofrece y la pantalla dice por qué (V-306). Con todo elegido, cada casilla cambia lo que hace el servidor: nadie de la clínica ve el estado de cuenta, y el personal sigue viendo las órdenes que alcanza. El alta del independiente: 422 › `OPCION_NO_DISPONIBLE` (V-314). La cuenta del portal del independiente: 422 › `OPCION_NO_DISPONIBLE` (V-317); el laboratorio sí captura sus pedidos | V-304 a V-306, V-314, V-317 |
| CA-230 | R-230 | **R-230 retirada por decisión de David (2026-11-09, CAP-12).** Una clínica: su personal envía un pedido | El laboratorio lo acepta y lo pasa a producción, también con «Aceptar y pasar a producción» | El pedido llega directo a «Por aceptar», con folio y visible para el laboratorio; no existe aprobar ni rechazar en la clínica, ni «Importe por aprobar» | — |

### 11.2 Datos de la orden y paciente (R-29 a R-38)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-029 | R-29 | CASO-057 (implante en un diente y corona en otro) | Se captura y después se edita el trabajo de fija sin tocar su corona | La orden tiene dos trabajos, cada uno con un concepto principal y su UP; las líneas no cambiadas conservan su clave entre versiones; `work_versions.quantity` no se usa como cantidad cobrable | §7.4 |
| CA-030 | R-30 | El personal de una clínica pide por DOC-01, ligado a una sucursal de la clínica | Envía el pedido; después el laboratorio cambia la sucursal del vínculo de DOC-01 | La orden guarda quién capturó y su contexto, quién envió, cliente, sucursal, dentista, canal «pedido del portal» y hora del servidor; ningún campo, respuesta ni pantalla trae cédula (DEC-CAP-72). La versión enviada conserva la sucursal anterior | — |
| CA-031 | R-31 | Una captura del laboratorio y un pedido del portal sin dentista | Se registran o envían | 400 › `DATOS_INVALIDOS` con `CAMPO_OBLIGATORIO` en `header.requesting_dentist_id` y nada se guarda, para cualquier actor *(decisión de David, 2026-10-15)* | V-042 |
| CA-032 | R-32 | Recepción con `dentistas.gestionar` a media captura; la clínica ya tiene a «Ana López» | Da de alta rápida a «Dra. Ana López» solo con su nombre | Aviso de dentista parecido; si confirma, queda vinculado al cliente, sin usuario ni correo inventado, y la captura conserva todo lo escrito | V-048 |
| CA-033 | R-33 | Una clínica que exige sucursal, con un dentista ligado a una sucursal activa, otro ligado a una que se desactivó y otro sin sucursal en su vínculo; otra clínica con sucursales que aún no decide si la exige | Se pide por cada dentista; un pedido trae una sucursal elegida en el navegador; se pide en la segunda clínica | El del dentista de la sucursal activa se guarda con ella; la sucursal del navegador se rechaza (400 › `CAMPO_NO_PERMITIDO`); el de la sucursal inactiva, 422 › `SUCURSAL_INVALIDA`; el del dentista sin sucursal y el de la segunda clínica, 409 `CONFIGURACION_PENDIENTE`. Ninguna ficha ni orden tiene cédula | V-044; V-313 |
| CA-034 | R-34 | CASO-001, paciente «Jorge Santiago Cortés» | Se captura, para otro dentista, una orden con «  jorge   santiago cortes »; y otra con un paciente de 301 caracteres | La segunda guarda el nombre como se escribió, sin los espacios de los bordes, y su llave de comparación es igual a la de CASO-001 («jorge santiago cortes»); la de 301 caracteres se rechaza sin recortar. El CSV responde 200 sin la columna ni el nombre del paciente cuando falta `ordenes.exportar_pacientes`; con el permiso, responde 200 y los incluye. «Imprimir / PDF» del listado sigue la misma regla (AUD-24); un técnico ve el nombre en la pantalla de la orden. V-323 quedó sustituida. | A-02; A-18; AUD-24 |
| CA-035 | R-35 | Dos borradores del laboratorio; una hoja del dentista con un folio de papel anterior a la aplicación | Se descarta uno y se registra el otro con los datos de la hoja; se envía directo a la API un campo de folio externo | El borrador no tiene folio; al registrar recibe el siguiente folio, sin hueco. Ninguna pantalla pide folio externo y ni la orden, ni la hoja ni la impresión muestran el folio de papel; el campo enviado por la API se rechaza (400 › `CAMPO_NO_PERMITIDO`, R-13) | DEC-CAP-79; DEC-CAP-81 |
| CA-036 | R-36 | Un pedido con instrucciones generales y de un trabajo | Se escriben 10,000 caracteres, después 10,001; después se cambian y se vacían | 10,000 se guarda; 10,001 da 400 › `TEXTO_DEMASIADO_LARGO` sin recortar; cada cambio crea versión con autor y motivo; vaciar se guarda vacío | V-031; V-032 |
| CA-037 | R-37 | Un pedido por aceptar | El revisor lo devuelve con observaciones de 4,000 caracteres | Las observaciones quedan en la revisión y la clínica las ve; la orden no tiene un campo «observaciones» aparte | V-256 |
| CA-038 | R-38 | CASO-049 con una nota interna de 4,000 caracteres | Cualquier rol del portal lee la orden, la lista o la historia; se intenta una nota de 4,001 | La nota no viaja; la de 4,001 se rechaza | V-033 |

### 11.3 Odontograma (R-39 a R-58)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-039 | R-39 | Órdenes con dentición infantil, mixta y adulta | Se marca 55 y 15 en infantil; 13 y 53 en mixta; 16 en mixta; se cambia de adulta a infantil con una corona en 16 | Infantil acepta 55 y rechaza 15 con mensaje que nombra el diente; mixta acepta 13 o 53, no los dos; el 16 siempre es permanente; el cambio de dentición lista el 16 y no guarda hasta corregir | T-CLI-16; V-100 a V-102 |
| CA-040 | R-40 | CASO-010, con 14 y 15 Ausentes; CASO-017 con implantes y su sistema | Se cotiza; se intenta guardar el 14 como Ausente e Implante; en CASO-017 se cambia la recepción con `registrarCambioCabecera` | El estado no cobra: total 2,200. Cada posición tiene un solo estado, que comparten todos los trabajos; dos estados se rechazan. La versión nueva de cabecera conserva los implantes con su sistema y conexión y los elementos enviados (copia de §5.3) | §7.1; V-103 |
| CA-041 | R-41 | CASO-017 (41, 46 y 47 en Implante) con un concepto que declara obligatorios sistema y conexión | Se acepta sin esos datos; se elige un sistema que no está en el catálogo | Al capturar avisa; al aceptar, 409 `ACEPTACION_INCOMPLETA` › `DATO_REQUERIDO`; el sistema ajeno al catálogo se rechaza | T-CLI-15; V-112; V-113 |
| CA-042 | R-42 | 34 y 36 en Implante y 35 Ausente | Se arma un puente 34-35-36 | El sistema propone pilar de puente, póntico, pilar de puente; el usuario puede cambiarlos y el papel se guarda en cada diente de la línea. Una total por arcada no pide papel | R-69 |
| CA-043 | R-43 | CASO-010 | Se pone corona en el 14 Ausente; se marca un Normal como póntico sin motivo y con motivo; un Implante como póntico | Ausente con corona: 422 › `ESTADO_PAPEL_IMPOSIBLE`. Normal como póntico: 422 › `AVISO_SIN_MOTIVO`; con motivo se guarda y el motivo sale en la hoja de producción. Implante como póntico: aviso con motivo | S-04; A-06; T-CLI-11; V-104; V-107; V-109 |
| CA-044 | R-44 | El odontograma de una parcial inmediata | Se buscan los estados y se marca el 11 que se extraerá | Solo existen Normal, Ausente e Implante; el 11 queda Normal con papel diente repuesto y motivo «se extraerá» | V-164 |
| CA-045 | R-45 | CASO-029 | Se captura corona definitiva con zirconia monolítica y provisional PMMA en los mismos 6 dientes; se intenta una corona sin material y un provisional con material | Dos trabajos (fija definitiva 7,800 y fija provisional 2,700), con una línea por diente en cada uno y su material; total 10,500; corona sin material: `MATERIAL_REQUERIDO`; provisional con material: `MATERIAL_INCLUIDO`. No hay materiales ficticios en $0 | T-CLI-09; A-15; V-141; V-142 |
| CA-046 | R-46 | Una orden con dos trabajos de fija | Dos coronas definitivas en el 11; corona definitiva en el 21 en un trabajo y el 21 como pilar de puente en otro; gancho y corona en el 21 | Las dos primeras se bloquean (`PIEZA_DUPLICADA`), también entre trabajos; el gancho con la corona se acepta | T-CLI-10; V-111 |
| CA-047 | R-47 | Un pedido con `details` que trae una clave desconocida, un diente o un precio | Se envía; después corre la prueba de ida y vuelta de cada tipo | El pedido da 400 y nada se guarda. Todo campo visible en la edición vuelve igual del servidor. Un color que falta se muestra «Sin especificar», nunca «0», «---» ni «$0.00» | V-005 |
| CA-048 | R-48 | Un concepto con símbolo y color declarados que pide material | Se aplica a un diente sin material | El odontograma lo dibuja con ese símbolo y color y marca en el diente que falta el material. Ningún texto dice «pilar» a secas | — |
| CA-049 | R-49 | Un trabajo de fija capturado sin guardar | Se usa «Limpiar», se quita un puente con «Quitar puente» y se cambia el tipo del trabajo | Antes de cada acción la pantalla dice qué se borrará; «Deshacer» lo restaura; «Quitar puente» borra la línea entera con confirmación (decisión 6 de cierre, David 2026-10-21). Lo ya guardado cambia con una versión nueva y la anterior queda en la historia; en una orden enviada, cambiar el tipo responde 422 › TIPO_NO_EDITABLE (V-359) | V-359 |
| CA-050 | R-50 | El odontograma de Fija | Se recorren sus herramientas | Hay selección múltiple con «Aplicar a la selección», rango con Shift y arrastre, cuadrante, arcada y todos, «Copiar a», tipo de póntico, tipo de pilar, conectores a mano, implante y color por diente; respeta la dentición; el puente se dibuja unido; toda acción se deshace | §10.14 |
| CA-051 | R-51 | 13 Ausente; 14 y 15 Normales; los tres seleccionados | Se aplica «Corona» con zirconia monolítica | Se crean las líneas de 14 y 15; la pantalla dice «Se aplicó a 2 de 3 dientes» y que el 13 no se aplicó por estar ausente. Nunca aplica a una parte sin decirlo | V-127 |
| CA-052 | R-52 | Dentición adulta | Shift + clic de 13 a 23; de 13 a 33 | Se seleccionan 13, 12, 11, 21, 22 y 23; el segundo rango no salta de arcada. En infantil solo se toman dientes temporales | — |
| CA-053 | R-53 | Dentición adulta y mixta | Se pulsan «Cuadrante 1», «Arcada superior» y «Todos» | Se seleccionan 11 a 18, la arcada superior y la boca completa; en mixta, el diente elegido en cada posición; después se quita uno con clic | — |
| CA-054 | R-54 | El 14 con corona, zirconia monolítica y color A2; 13 Ausente | «Copiar a» 15, 16 y 13 | 15 y 16 reciben la misma captura; el 13 se informa como no admitido; el estado del 13 no cambia | V-127 |
| CA-055 | R-55 | Un concepto de puente que exige tipo de póntico | Se deja un póntico sin tipo; se cambia anatómico por reducido; se pone tipo de póntico en un pilar | El diente queda marcado y la exportación a exocad lo excluye; el importe no cambia; en el pilar se rechaza (`ATRIBUTO_NO_APLICA`) | V-128 |
| CA-056 | R-56 | Un puente con pilar en el 35 | Se elige «cofia» en el 35 y en un póntico | En el pilar se guarda sin cambiar el precio; en el póntico se rechaza | V-129 |
| CA-057 | R-57 | Una estructura 13-12-11 y un cantiléver 21-22 | Se quita el conector 12–11; se pone un conector entre 16 y 46; se arma el cantiléver | Quedan dos piezas separadas y el sistema propone dos líneas; el conector entre arcadas se rechaza; el cantiléver se guarda con su conector y aviso de extensión. Se guarda el par de dientes, sin dirección | V-124; V-130 |
| CA-058 | R-58 | CASO-001 con color A2 | Se pone al 17 «Otro: BL1 personalizado»; un tono que no es de la guía elegida; un trabajo sin color en un concepto que no lo pide | El «Otro» de hasta 100 caracteres se guarda; el tono ajeno se rechaza; el trabajo sin color se guarda | V-132 |

### 11.4 Tipos de trabajo (R-59 a R-89 y R-250)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-059 | R-59 | CASO-004 cotizada en 1,100 con metal-porcelana | Se desactiva metal-porcelana; se recotiza CASO-004; se captura una orden nueva con él; un usuario sin `catalogo.gestionar` crea un concepto | Desactivar crea una versión con `enabled` falso. CASO-004 conserva su precio y marca «concepto desactivado»; la orden nueva da `CONCEPTO_INACTIVO`; no existe borrar un concepto en uso; el usuario sin permiso recibe 403 | S-29; V-075 |
| CA-060 | R-60 | El catálogo | Se listan los tipos y se intenta guardar un concepto en dos tipos | Hay seis tipos: Fija, Implantes, Removible, Guarda, Ortodoncia y Servicios; cada concepto tiene uno y su clase (principal, material o extra) | — |
| CA-061 | R-61 | Ortodoncia sin aparatos activos; la guía quirúrgica en Servicios; un trabajo de fija con datos | Se elige Ortodoncia; se pide la guía en Ortodoncia; se cambia el trabajo de fija a Removible antes de enviar y después de enviar | Ortodoncia: mensaje con el nombre del tipo y un enlace que funciona, sin guardar. La guía: `CONCEPTO_DE_OTRO_TIPO`. Antes de enviar, la pantalla lista lo que se descarta, pide confirmar y deja deshacer; después de enviar, el tipo no cambia: 422 › `TIPO_NO_EDITABLE` (V-359) sin escritura; se retira el trabajo y se agrega otro | A-09; S-26; V-073; V-078; V-359 |
| CA-062 | R-62 | Un trabajo de Fija | Se escribe «guia»; en Servicios se escribe «GUIA quirurgica»; se da de alta «corona » existiendo «Corona» | En Fija aparece «Guía quirúrgica impresa (1 a 2 implantes) está en Servicios»; en Servicios la encuentra sin acentos ni mayúsculas; el alta avisa del nombre repetido; el alta de «Corona de zirconia monolítica» existiendo «corona de ZIRCONIA» en Fija avisa del nombre parecido (lo contiene); en los dos casos se puede guardar. El alta en pantalla pide en el paso 1 tipo, nombre, unidad, precio por lista y motivo, guarda el concepto deshabilitado con su precio y abre el paso 2 en el editor completo | V-357 |
| CA-063 | R-63 | Un concepto de guarda sin arcadas; «Corona sobre implante» que solo admite Implante | Se intenta activar la guarda; se declara que un papel «unidad» admite Ausente; se pone la corona sobre implante en un diente Normal | La guarda no se activa (`CONFIGURACION_PENDIENTE`); la declaración del Ausente se rechaza; el diente Normal se bloquea con sugerencia de cambiar el estado o el concepto | V-105; V-172; §14.13 |
| CA-064 | R-64 | Una guarda capturada en el alta, en el portal, en el presupuesto y en la edición | Se compara cada pantalla, el detalle y la impresión | Usan la misma definición de campos; ninguna muestra bloques de otro tipo; la prueba de ida y vuelta pasa | — |
| CA-065 | R-65 | CASO-019, CASO-009, CASO-046 en «ambas», un concepto de doble arcada, CASO-048 y CASO-033 | Se guardan | Removible: celda, deducción y diseño bilateral en la línea principal, dientes con papel diente repuesto y cada gancho como línea extra. Total: concepto y arcada, sin dientes. Guarda: dos trabajos; la de doble arcada con arcada «ambas». Ortodoncia: concepto y cantidad. Servicios: concepto y arcadas | §5.7 |
| CA-066 | R-66 | CASO-043 y CASO-024 | Se captura CASO-043 en Fija; CASO-024 en Fija y luego en Servicios; una prótesis híbrida en Implantes sin arcada | CASO-043: 5 coronas (13 a 17) × 400 y 5 de zirconia × 900 = 6,500. CASO-024 en Fija: `TRABAJO_SIN_DIENTES` con la indicación de usar Servicios; en Servicios se guarda. La híbrida sin arcada se rechaza | §7.1; A-10; V-140; V-147 |
| CA-067 | R-67 | CASO-018, CASO-003, CASO-041, CASO-042 y CASO-066 | Se arman sus puentes; se prueban 16-15-36 y un puente de un diente; un concepto por papel sin precio de póntico | CASO-018: estructura 43-42-41-31-32-33, pilares 43 y 31, pónticos 42, 41, 32 y 33, aviso de extensión. Los otros cuatro: aviso «¿son coronas ferulizadas…?». 16-15-36 y el de un diente se bloquean. Sin precio de póntico: `PRECIOS_PENDIENTES` | T-CLI-12 a T-CLI-14; S-34; V-092 |
| CA-068 | R-68 | CASO-003 y un concepto de puente provisional propio (ejemplo) | Se cotiza CASO-003 con puente genérico más material de provisional; se cotiza el mismo puente con el concepto propio | Forma (b): 8 × 450 = 3,600, material «incluido», la línea dice «provisional». Forma (a): unidades × precio del concepto, sin material aparte | §7.3 |
| CA-069 | R-69 | 34 Implante, 35 Ausente, 36 Implante; CASO-017 | Se arma un puente sobre implantes en Implantes; se busca «Corona sobre implante» en Fija | El puente se guarda sin avisos; «Corona sobre implante» solo aparece en Implantes; CASO-017 cotiza 6,300 | §7.4 |
| CA-070 | R-70 | CASO-017 con un concepto que no fija la retención | Se guarda sin retención; se guarda «atornillada directa»; se agrega un pilar personalizado que se cobra aparte | Sin retención: `CAMPO_OBLIGATORIO`. Con ella se guarda. El pilar va en otra línea del mismo diente con papel «anclaje o componente» y usa el sistema y la conexión del diente | V-145 |
| CA-071 | R-71 | CASO-063 | Se captura «ambas»; se deja sin variante la inferior; se marcan dientes de las dos arcadas en una sola prótesis | Dos trabajos de removible, uno por arcada: 2,600 + placa base 300 cada uno, total 5,800. Sin variante: `CAMPO_OBLIGATORIO` (no se copia la superior). Dos arcadas: la pantalla propone dos prótesis y el servidor rechaza una con dientes de las dos (422 › `DIENTE_DE_OTRA_ARCADA`) | A-05; S-33; T-CLI-04; V-151; V-154 |
| CA-072 | R-72 | Un trabajo de Removible | Se abre la captura | Pide tipo, variante de base, dientes a reponer con su material, ganchos con su concepto y, si el tipo lo usa, conector mayor, que se elige del catálogo de conectores del laboratorio (vacío de fábrica; no obligatorio hasta ORD-01; decisión 10 de cierre, David 2026-10-21). No hay campo para extensión ni tamaño; tipos, variantes y materiales salen del catálogo | §10.10 |
| CA-073 | R-73 | La plantilla de Vértice con sus precios de ejemplo | Se capturan CASO-019, CASO-022 y CASO-025; CASO-019 con «diseño bilateral»; CASO-019 marcado como en el original («bilateral hasta 3») | CASO-019: superior, unilateral, 2 piezas → parcial acrílica U 1–3, 1,500; con diseño bilateral, B 1–3, 1,900. CASO-022: inferior, bilateral, 5 piezas → B 4–7. CASO-025: superior, bilateral, 12 piezas (8 o más), no es total → provisional 4 o más, 1,300. Como en el original: avisa y cotiza la celda deducida | T-CLI-01 a T-CLI-03; A-11 a A-13; S-14; S-15 |
| CA-074 | R-74 | CASO-006, CASO-056 y CASO-063 (14 dientes); CASO-009, CASO-040 y CASO-055 | Se marcan sus dientes; se agrega un gancho en el 18 a CASO-006; se marca el 18 para reponer; se capturan las totales sin dientes | Sugieren «total» sin imponerla; con el gancho en el 18 no hay sugerencia y queda parcial de 8 o más (2,700 en la sonda); con el 18 marcado sugiere total y, si queda parcial, cuenta el 18 como pieza y avisa. Las totales sin dientes se guardan con tipo y arcada | T-CLI-04 a T-CLI-06; S-35; V-158; V-159 |
| CA-075 | R-75 | Parcial acrílica unilateral de 14 a 17 (celda U 4–7 inactiva); CASO-019 con la celda B 1–3 inactiva | Se captura; abre el modal; un usuario sin administrar el catálogo intenta activar; después lo hace quien lo administra | La prótesis queda «sin precio» y la orden no se acepta (`ACEPTACION_INCOMPLETA` › `PRECIOS_PENDIENTES`, con la celda en el detalle). El usuario sin permiso no activa; quien administra activa la celda con una versión nueva del concepto y su precio en la lista | S-16; T-CLI-07; §14.13; V-155; V-156 |
| CA-076 | R-76 | CASO-025 y una parcial acrílica con dos ganchos colados adicionales y 3 dientes de alta estética | Se cotizan | El gancho forjado de CASO-025 se muestra «incluido», sin $0; la pieza adicional sobre las incluidas se cobra con el concepto «pieza adicional» configurado en el tipo, y el saldo incluido se reparte en orden de captura (decisión 11 de cierre, David 2026-10-21); la parcial suma 2 × 300 por gancho y 3 × 120 por pieza, contados en el odontograma; una cantidad tecleada para esos extras se rechaza | §7.5; V-163 |
| CA-077 | R-77 | Una parcial inmediata con el 11 y el 21 que se extraerán; una total provisional inmediata superior (ejemplo) | Se capturan Normal + diente repuesto con motivo «se extraerá»; en la total se marcan el 11 y el 21 | Parcial: cuentan como piezas para la celda; si el laboratorio cobra el diente por extraer, la cantidad es 2; sin motivo, `AVISO_SIN_MOTIVO`. Total: V-157 avisa; no hay cantidad de dientes por extraer y el importe es el de la total por arcada | V-164; V-157 |
| CA-078 | R-78 | Una sobredentadura inferior (6,500 en Vértice) con 33 y 43 en Implante | Se captura Implante + diente repuesto y sus aditamentos | Va por arcada, sin tamaño, en Removible o en Implantes; los dientes sobre implante no avisan; cada aditamento cobrado es una línea de anclaje o componente cobrada por cantidad; en Removible, un concepto que no es sobredentadura ni aditamento por cantidad no admite Implante | §7.5 |
| CA-079 | R-79 | CASO-050 sin conector mayor; una parcial unilateral con conector mayor; un diente con gancho y marcado para reponer; el aviso clínico desactivado y luego activado; una parcial inferior con un conector mayor declarado superior | Se capturan | Avisos sin bloquear: dato mínimo faltante, «¿diseño bilateral?», diente con gancho, conector de la otra arcada; el aviso clínico de la unilateral solo sale cuando el laboratorio lo activa; mientras el ajuste no tenga valor, un aviso muy visible dice que el laboratorio no lo ha llenado y la captura sigue (decisión 13 de cierre, David 2026-10-21); V-160 y V-358 se calculan con el conector del catálogo (decisión 10) | T-CLI-08; A-16; V-160 a V-162; V-358 |
| CA-080 | R-80 | CASO-020 | Se captura la guarda tipo Michigan; se intenta cantidad 0 | Una guarda superior, cantidad 1, 1,170 (Convenio), con la fórmula en su línea; cantidad 0 se rechaza | T-CLI-17; V-176 |
| CA-081 | R-81 | Una barra sobre implantes por arcada | Se elige «Ambas»; después «Superior» | Con «Ambas»: un trabajo con las dos arcadas, cobrado una vez por arcada, y el aviso «Ambas arcadas son dos barras, una superior y una inferior. Cada una se cobra.»; con «Superior» el aviso desaparece | A-07; V-175 |
| CA-082 | R-82 | Una férula configurada solo superior; una guarda superior | Se pide la férula inferior; se marca el 36 en la guarda superior; se marcan 16 antes de elegir arcada; se marcan 16 y 36 | Arcada no admitida: `ARCADA_NO_ADMITIDA`; el 36: `DIENTE_DE_OTRA_ARCADA`; con el 16 propone superior; con 16 y 36 propone dos guardas | S-19; A-17; V-171; V-173; V-174 |
| CA-083 | R-83 | CASO-020 | Se anota el 16 Ausente como excepción; se agrega un extra «diente en la guarda» en el 16 | El precio no cambia por la excepción (1,170); el extra por pieza suma su precio × 1. El odontograma solo muestra la arcada superior | — |
| CA-084 | R-84 | Un concepto de guarda que admite cobertura completa y parcial anterior | Se elige parcial anterior; se deja vacío el grosor; se elige «Otro» en esquema oclusal con su texto | Se guarda; los datos vacíos no bloquean; el «Otro» guarda su texto | V-177 |
| CA-085 | R-85 | CASO-046 | Se agregan un ajuste por aparato, un modelo impreso por arcada y un gancho por pieza en el 17 y en el 37 | El ajuste queda ligado a la guarda; el modelo va en Servicios con las arcadas elegidas a mano; el gancho en el 17 cuenta 1; en el 37 se rechaza | V-178 |
| CA-086 | R-86 | CASO-048 y CASO-064 | Se capturan; se intenta un trabajo sin aparatos y uno con cantidad 0; se pasa el máximo que fija el laboratorio | 1 × 900 y 1 × 1,800. Sin aparatos: `TRABAJO_VACIO`. Cantidad 0: `CANTIDAD_INVALIDA`. Sobre el tope del laboratorio: «La cantidad máxima es {tope}.», sin recortar | S-36; V-180; V-181; V-353 |
| CA-087 | R-87 | El catálogo de ortodoncia de Vértice; luego sin aparatos activos | Se busca «hyrax» | Aparece «Hyrax con 2 bandas» en su subgrupo. Sin aparatos: «Aún no tienes aparatos de ortodoncia», con un enlace que funciona | V-185 |
| CA-088 | R-88 | CASO-024 y CASO-033 | Se piden en Servicios; un servicio por arcada sin arcadas; una orden de Servicios sin líneas | Guía quirúrgica sin dientes; modelo impreso por arcada × 1 arcada, 350 − 250 de descuento de línea = 100, sin segmento (C1, David 2026-11-09); sin arcadas: `ARCADA_REQUERIDA`; sin líneas, se rechaza | T-CLI-18; V-182 |
| CA-089 | R-89 | CASO-046 entregada | Se pide el ajuste de esa guarda; otro ajuste de una guarda hecha en otro laboratorio; otro sin describir el aparato | El primero guarda la orden y el trabajo originales; el segundo, la descripción; el tercero se rechaza. Ninguno crea vínculo de repetición ni de retrabajo | V-184 |
| CA-250 | R-250 | Un concepto de Servicios «Guía quirúrgica (ejemplo)» que declara el papel «sitio planeado» y un «Modelo impreso (ejemplo)» que no lo declara | Se marcan el 36 y el 46 ausentes como sitios planeados en la guía; se marca el 11 Normal como sitio planeado; se usa el papel en el modelo impreso; se intenta declarar el papel en un concepto de Fija | La guía se guarda con el 36 y el 46 con su papel y se cobra según su unidad; el 11 se bloquea (`ESTADO_PAPEL_IMPOSIBLE`); en el modelo impreso, `PAPEL_NO_ADMITIDO`; la declaración en Fija se rechaza | V-106; V-356 |

### 11.5 Precio (R-90 a R-120, R-233 y R-235)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-090 | R-90 | CASO-007 con 30 % de urgencia | Quien ve importes abre el desglose | La línea dice «Provisional PMMA fresado (incluye material)», dientes 37 y 45, «por pieza», 2 × 450, origen «lista», 900; abajo: subtotal 900, «Urgencia 30 % sobre $900» 270 y total 1,170. No hay panel «¿Cómo se calcula?» ni otra nota con fórmulas (David, 2026-12-05). La pantalla no calcula: muestra lo que devuelve el servidor | §7.0; T-CLI-22 |
| CA-091 | R-91 | El catálogo de Vértice | Se activa un concepto sin unidad de cobro; se cambia la unidad de «Modelo impreso 3D» | Sin unidad no se activa. Cambiar la unidad crea una versión nueva y deja su precio por revisar. Catálogo, selector y desglose muestran la unidad; colores y pruebas no tienen unidad ni precio posible | V-077 |
| CA-092 | R-92 | CASO-043 y un aparato de ortodoncia | Se captura la corona en 13 a 17 enviando además una cantidad; se pide el aparato con cantidad 0 y con 1.5 | La cantidad cobrable de la corona es 5, contada en el odontograma; la cantidad enviada para una línea por pieza se rechaza. El aparato con 0 o 1.5 se rechaza con el nombre del campo, sin redondear | S-36; V-163; V-181 |
| CA-093 | R-93 | «Material de provisional (incluido en el tratamiento)» con unidad «incluido» | Se carga un precio para él en la lista; se le aplica un descuento; se cotiza CASO-007 | La lista rechaza el precio y un disparador lo repite; el descuento se rechaza; el desglose dice «incluido en Provisional PMMA fresado», sin importe | §7.10 |
| CA-094 | R-94 | CASO-001; una prueba del catálogo; CASO-010 con el 14 Ausente | Se marcan los 11 elementos enviados de Vértice; se intenta poner precio a la prueba; se pone corona en el 14 | CASO-001 sigue en 1,550; la prueba no admite precio; el 14 se bloquea. Cambiar tipo de póntico, de pilar, conectores o color no cambia ningún importe | S-04; S-24; S-25 |
| CA-095 | R-95 | CASO-001, sin precio especial | Se cotiza | Incrustación 250 y disilicato maquillado 1,300 salen de la lista predeterminada activa, con origen «lista» | — |
| CA-096 | R-96 | Convenio como regla: −10 % a la decena, con el alcance de R-96 escrito en las clases de la SPEC; Maquila: −20 % a la decena (ejemplo) | Se cotizan los casos de los dos segmentos; después la corona de lista sube de 400 a 450 | **Retirado (C1, David 2026-11-09): ahora se verifica que el segmento ya no cambia el precio: la corona de un cliente que era Convenio se cotiza a lista.** Texto anterior, que ya no rige: Convenio reproduce 93 de 93 precios de su lista explícita, con 3 excepciones (las 2 híbridas a precio de lista y la reparación de aparato a 360, de Servicios), y Maquila 26 de 26, con las 2 de las híbridas (R-96, R-97; ejemplo); ningún concepto fuera del alcance recibe precio de segmento por la regla (la reparación de aparato lo recibe solo por su excepción). Con la corona en 450, una cotización nueva da 410 (405 redondeado a la decena, mitad hacia arriba) sin capturar nada en el segmento | §7.10 |
| CA-097 | R-97 | CASO-054 (Convenio) | Se da de alta una excepción de corona en 350 con motivo; se quita sin motivo; la lista baja la corona a 300 | **Retirado (C1, David 2026-11-09): la pantalla y la ruta de segmentos ya no existen; no hay excepciones de segmento.** Texto anterior, que ya no rige: Total 350 + 810 = 1,160 con origen «segmento (excepción): Convenio»; quitarla sin motivo se rechaza; con la lista en 300 la pantalla de segmentos la señala para revisión | S-12 |
| CA-098 | R-98 | CASO-008 | Se fija zirconia monolítica especial de 850 para su cliente | **C1 (David 2026-11-09):** 3 × 850 (especial) + 3 × 450 (lista) = 3,900; el precio especial gana sobre la lista. Antes: 3 × 410 (segmento) = 3,780 y la regla y la excepción del segmento no se aplicaban en la línea especial | S-11 |
| CA-099 | R-99 | S-11 y un concepto sin ningún precio | Se abre el desglose | Cada línea dice su origen: «especial»; «lista» (puente, 450; antes de C1: «segmento (regla): Convenio, −10 % a la decena sobre lista $450», 410); «sin precio». La línea congela lista y cliente (el segmento, solo en cotizaciones anteriores a C1) | S-11; S-01 |
| CA-100 | R-100 | Un concepto de puente «por papel» con precio de pilar y sin precio de póntico | Se cotiza un puente; se crea una versión que lo cambia a «por unidad» | Sin precio de póntico: `PRECIOS_PENDIENTES`. La versión nueva lista los precios que hay que revisar; la celda o clave nueva no tiene precio hasta capturarlo | V-092 |
| CA-101 | R-101 | CASO-054 de un cliente de Convenio | Se desactiva Convenio y se cotiza | **Retirado (C1, David 2026-11-09): ahora se verifica que ningún segmento se aplica; el precio sale de la lista propia del cliente o de la predeterminada.** Texto anterior, que ya no rige: 400 + 900 = 1,300; desactivar mostró los clientes afectados; el segmento aplicado siempre es el del cliente responsable | S-13 |
| CA-102 | R-102 | CASO-004 sin precio de metal-porcelana; parcial acrílica unilateral 14–17 (celda inactiva) | Se guarda, se ve y se intenta aceptar | Se guarda como pedido con importe «Sin cotizar»; quien ve importes ve la línea «Sin precio», quien no, «faltan precios: Metal-porcelana»; nunca $0.00. Aceptar y pasar a producción dan 409 `ACEPTACION_INCOMPLETA` › `PRECIOS_PENDIENTES` con la lista | S-01; S-16; A-03; V-080 |
| CA-103 | R-103 | Una corona de 400 y metal-porcelana con precio 0 sin marca, después marcado «sin cargo» con motivo | Se cotiza | Con 0 sin marca: «Sin precio» y no se acepta. «Sin cargo»: se ve «Sin cargo» sin importe, suma 400 (decisión 20 de cierre). Las filas en 0 que trae la migración quedan retiradas, con motivo, como faltantes | S-02; S-03; V-081 |
| CA-104 | R-104 | CASO-007 y un usuario con `ordenes.revisar` y economía | Aplica 10 % a la línea con motivo; aplica % y monto a la vez; 10.12345 %; sin motivo; lo intenta un usuario sin economía | **Retirado (C5, David 2026-11-09): se verifica que no hay descuento; la API rechaza `descuento` con 400 y un descuento heredado se quita con `DESCUENTO_RETIRADO`.** Texto anterior, que ya no rige: 10 %: línea 810, motivo, quién y cuándo en la bitácora y en «Historia» para el laboratorio y quien ve importes (decisión 19 de cierre). Los otros: `DESCUENTO_DOBLE`, formato inválido, `MOTIVO_REQUERIDO` y 403. En CASO-021, el 16.7 % apunta a la línea de precio del material del puente: 2,998.80, y la mano de obra no cambia | S-08; V-082; V-084 |
| CA-105 | R-105 | CASO-069 (Hyrax 1,400, con su descuento de 800) | Se aplica un descuento de 1,500; después, con el descuento de 800, el precio del Hyrax baja a 700 en el catálogo (ejemplo) y se recotiza | **Retirado (C5, David 2026-11-09): se verifica que no hay descuento; la API rechaza `descuento` con 400 y un descuento heredado se quita con `DESCUENTO_RETIRADO`.** Texto anterior, que ya no rige: Las dos: 422 › `DESCUENTO_MAYOR_QUE_LINEA`, con la línea, lo que queda de ella y el descuento; nada se recorta | S-09; S-41; A-08; V-083 |
| CA-235 | R-235 | CASO-069 (Hyrax 1,400, con su descuento de 800) y CASO-021 (16.7 % en la zirconia del puente) | Se cambia el aparato de CASO-069 por otro de 700 (ejemplo) y se guarda; se cambia el material del puente de CASO-021 | **Retirado (C5, David 2026-11-09): se verifica que no hay descuento; la API rechaza `descuento` con 400 y un descuento heredado se quita con `DESCUENTO_RETIRADO`.** Texto anterior, que ya no rige: Antes de guardar, la pantalla avisa «El descuento de {línea} se quitará porque cambió {qué}»; al guardar, el descuento no pasa a la cotización nueva: CASO-069 queda en 700, sin descuento ni bloqueo; el laboratorio puede volver a aplicarlo con su motivo | S-44; V-319 |
| CA-106 | R-106 | CASO-048 (Placa Hawley 900) | Se aplica un ajuste de +150 con motivo; sin motivo; se envía un `total` libre | **Cambia (C2, 2026-11-10 noche): el ajuste +150 se acepta; un ajuste «−» se rechaza con 400.** Texto anterior, que ya no rige: 1,050 con «ajuste» visible en la línea; sin motivo, `MOTIVO_REQUERIDO`; el `total` se rechaza (400 › `CAMPO_NO_PERMITIDO`) | S-37 |
| CA-107 | R-107 | CASO-007, su dentista con 10 % en la ficha; `comercial.descuento_dentista` activo, inactivo y sin configurar | Se cotiza en los tres casos; en S-11 con 10 % y `aplica_sobre_precio_especial` falso y verdadero | **Retirado (C5, David 2026-11-09): se verifica que no hay descuento; la API rechaza `descuento` con 400 y un descuento heredado se quita con `DESCUENTO_RETIRADO`.** Texto anterior, que ya no rige: Activo: 900 − 90 = 810, 30 % = 243, total 1,053, con la línea «Descuento del dentista 10 % sobre $900». Inactivo: 1,170. Sin configurar: 409 `CONFIGURACION_PENDIENTE`. S-32: 3,657 y 3,402 | S-06; S-31; S-32 **Columnas del descuento borradas (migración 231, David 2026-11-27).** |
| CA-108 | R-108 | CASO-007 urgente al 30 % y CASO-057 con 30 % solo en implantes; un trabajo urgente con importe ya calculado de 1,500 (ejemplo de David) | Se cotiza con descuento del dentista, con segmento Convenio (retirado por C1, David 2026-11-09) y con descuento de línea; se cotiza CASO-057; se fija 20 % en el de 1,500 | **Cambia (C5): sin descuento del dentista; la base es el subtotal.** Texto anterior, que ya no rige: La base del recargo va después de todos los descuentos: 1,053, 1,066 y 1,053. CASO-057: implantes 2,100 + 630, fija 1,700, total 4,430. Cada cotización guarda por trabajo subtotal, descuento del dentista, base, %, recargo, quién fijó el % y total. El de 1,500: renglón «Urgencia 20 % sobre $1,500.00 = $300.00» y total 1,800; ninguna línea queda fuera de la base | S-06; S-07; S-08; S-27; S-42 |
| CA-109 | R-109 | CASO-024 urgente | Se fija 30 %, se cambia a 25 % | El desglose del trabajo tiene una línea «Urgencia 30 % sobre $1,900 = $570», total 2,470; al cambiar a 25 % la cotización nueva lleva una sola línea de recargo, 475, total 2,375 | T-CLI-22 |
| CA-110 | R-110 | Una línea de 55 con 7.3 % de descuento y otra de 4.35 con 50 % | Se cotiza y se lee la respuesta JSON | 4.015 → 4.02 (neto 50.98) y 2.175 → 2.18, mitad hacia arriba al calcular; el total es la suma exacta; todo importe viaja como texto con 2 decimales y se guarda `numeric(14,2)`; ningún campo de dinero es número flotante | S-10 |
| CA-111 | R-111 | `ordenes.repeticion` vacío (`precio_por_segmento` retirado por C1, David 2026-11-09) | Se crea una repetición | 409 `CONFIGURACION_PENDIENTE`; no supone un valor | S-22; S-31 |
| CA-112 | R-112 | CASO-021 (puente de 4 con descuento de 16.7 % en zirconia) | La pantalla pide la vista previa; la clínica envía su pedido con `importe` | La vista previa del servidor da 4,798.80 y la pantalla muestra ese texto sin calcular; el pedido de la clínica con importe se rechaza (400) | §7.2 |
| CA-113 | R-113 | Un pedido de la clínica que el laboratorio guardó con cotización | La clínica lo edita; el catálogo sube un precio; el laboratorio guarda de nuevo; se cambia la recepción con `registrarCambioCabecera`; un presupuesto con cotización se convierte; se intenta aceptar con una cotización que no cotiza la versión vigente de un trabajo; un revisor sin economía acepta con la cotización guardada completa y actualizada | Tras la edición del personal la clínica deja de ver el precio; el cambio de catálogo no cambia la cotización guardada; al guardar, el laboratorio ve la cotización inicial junto a la nueva, la nueva toma el precio vigente (R-115) y la clínica ve la nueva; el cambio de recepción y la conversión suben `orders.revision` pero **no** desactualizan la cotización (la clínica sigue viendo el precio); con la cotización desactualizada no se acepta (`COTIZACION_DESACTUALIZADA`); el revisor sin economía acepta sin ver importes ni guardar cotización (DEC-CAP-76) | AC-FLU-12 |
| CA-114 | R-114 | CASO-001 aceptado | Se lee la cotización guardada, se cambia el catálogo y se reimprime; se fuerza en la base un neto negativo | Rótulos «{concepto} · versión N», «Cotización inicial» y «Cotización actual», columnas «Trabajo» y «Repetición» (decisión 21 de cierre). Dos líneas: incrustación y su material ligado a ella, cada una con concepto y versión, unidad, cantidad, precio, origen, importe, descuentos y neto; detalle, portal e impresión leen la línea guardada; el CHECK rechaza el neto negativo | — |
| CA-115 | R-115 | CASO-004 por aceptar, cotizado en 1,100 (cotización inicial); la corona sube a 450 | El laboratorio edita la orden y elige «Guardar cotización» sin motivo y con motivo; después agrega una línea del catálogo y guarda; la clínica intenta recotizar | La pantalla muestra la cotización inicial (1,100) junto a la nueva (1,150), línea por línea, con el total anterior y el nuevo; sin motivo: `MOTIVO_REQUERIDO`; con motivo: versión nueva de la cotización con los precios vigentes; la línea nueva también toma su precio vigente; la cotización inicial se conserva y sigue visible; la clínica recibe 403 | S-28; V-090 |
| CA-116 | R-116 | CASO-004 visible para el administrador de la clínica en 1,100 | El laboratorio recotiza a 1,150 | El administrador recibe un aviso con las diferencias, «1,100 → 1,150»; el personal no lo recibe; no se pide aprobación de la clínica y la orden puede pasar a producción sin ella | — |
| CA-233 | R-233 | CASO-004 (corona 1,100) en el portal; el administrador de la clínica, el dentista independiente y el personal | El administrador captura y envía; el independiente guarda un borrador; antes de enviar, sube el precio de la corona a 1,150 y el independiente envía sin volver a ver; el personal envía otro pedido; el laboratorio edita el del administrador | Al enviar, queda la cotización `aceptada_portal` de 1,100 con quién y cuándo, y es la cotización inicial que el laboratorio ve junto a la nueva (R-115); el borrador también guarda la aceptación; con el precio cambiado, 409 `COTIZACION_CAMBIO` con la lista y nada se guarda hasta que acepte los 1,150; el pedido del personal llega sin precio a la vista y sin aceptación; ningún comando del portal lleva importes; el administrador recibe aviso con las diferencias, sin aprobarlas | V-318; AC-FLU-08 |
| CA-117 | R-117 | CASO-004 en producción; CASO-049 y CASO-050 en una orden de dos trabajos | Se recotiza CASO-004; pasa a producción la orden completa; se intenta recotizar el removible | CASO-004: 409 `PRECIO_CONGELADO` y el precio no cambia. En la orden de dos trabajos, el paso congela la orden completa: `order_admin.frozen_at` y `order_admin.amount` quedan fijos, los dos trabajos entran a la vez y recotizar el removible se rechaza (409 `PRECIO_CONGELADO`) (CAP-03: escenario «solo la fija» retirado) | S-30; AC-FLU-11 |
| CA-118 | R-118 | CASO-005 por aceptar | Se acepta; después se recotiza; después pasa a producción | La aceptación queda en `order_reviews` y en `approved_at` (que sigue significando aceptación) sin congelar ni crear cargo; la recotización se permite; al pasar a producción, el congelamiento de toda la orden queda en `order_admin.frozen_at` y nace el cargo | AC-FLU-11 |
| CA-119 | R-119 | CASO-049 aceptado con un pago de 1,100; incorporación «Orden completa»; una repetición con motivo sin cargo; CASO-049 y CASO-050 en otra orden de dos trabajos | Se acepta; pasa a producción; se acepta la repetición; en la orden de dos trabajos pasan la fija y el removible a la vez | Aceptar no crea cargo y el pago queda como anticipo sin aplicar; al pasar a producción nace un solo cargo con el importe congelado y su desglose; la repetición sin cargo no crea cargo y dice por qué. En la orden de dos trabajos nace un solo cargo por el importe congelado de toda la orden, en el mismo paso (DEC-CAP-36; CAP-03) | §14.13 |
| CA-251 | R-251 | Orden de un cliente sin ningún saldo; otro con un cargo por vencer; `comercial.pago_anticipado` vacío y con 10 | Se registra un anticipo exacto antes de producción; uno parcial; uno después; Caja valida, rechaza antes y después de producción | Exacto y sin saldo: el cargo nace con el 10 % y el pago se le aplica primero, aunque después aparezca un adeudo; con saldo al registrar: 422 `ADEUDO`; parcial: 422 `ANTICIPO_NO_CUBRE`; sin %: 422 `SIN_PORCENTAJE`; después de producción: 409 `EN_PRODUCCION`; en ningún rechazo se crea pago; rechazo antes de producción: sin 10 %, pago reversado y aviso; rechazo después: el cargo queda, solo se reversa el pago | — |
| CA-253 | R-253 | Una clínica en «Volumen» con un cargo vencido; un doctor en «Pago semanal» con y sin saldo; un cliente sin grupo; `comercial.pago_anticipado` vacío y con 10; una orden con anticipo por validar y otra con anticipo validado | Pasan a producción órdenes de cada uno; el cliente con anticipo entra a «Volumen» antes de producción; un cliente pasa de «Pago semanal» a «Volumen» y otro de «Volumen» a sin grupo; se intenta dejar a un cliente en dos grupos; se asigna con y sin el permiso; se agrega o cambia de grupo sin confirmar los días de crédito y luego confirmándolos o cambiándolos; se intenta registrar un anticipo de pronto pago para un cliente de «Volumen»; el administrador de la clínica y el dentista independiente abren la orden en el portal; dos operaciones a la vez: dos asignaciones del mismo cliente, y un cambio de grupo mientras su orden pasa a producción | «Volumen» con 10: el cargo nace con el descuento aunque deba y Recepción no ve el pronto pago; anticipo de pronto pago para «Volumen»: 409; sin confirmar los días de crédito no se guarda, y al guardar quedan los confirmados o cambiados (sin valor de fábrica ni plazo del grupo); en el portal, quienes ven precios ven el descuento, su etiqueta y el total con descuento en pronto pago y en «Volumen»; sin %: sin descuento; con anticipo y entrada a «Volumen»: un solo descuento y el anticipo se aplica como pago; «Pago semanal» y sin grupo: solo pronto pago; los cambios rigen solo para órdenes que pasan después y los cargos ya nacidos no cambian; dos grupos: no se puede, queda uno; sin permiso: 403; cada alta, cambio o baja en bitácora con motivo y aviso a quienes tienen el permiso de asignar grupos; a la vez: una asignación gana y la otra recibe 409, y el cargo corresponde al grupo vigente al pasar, nunca con dos descuentos (decidido el 2026-11-19, pendiente) | — |
| CA-252 | R-252 | Alta de una cuenta propia con «Es técnico con laboratorio propio» | Se captura una orden y se registra su anticipo | Nace la ficha de doctor con el mismo nombre; la orden va a su nombre; se ve «Técnico»; recibe el 10 % como cualquier cliente | — **Retirado (migración 232, David 2026-11-27): el técnico es un dentista más.** |
| CA-120 | R-120 | CASO-007 urgente | Fija el % un usuario sin `ordenes.revisar`; uno con revisar sin economía; uno con los dos; uno después del paso a producción; reenvía el mismo comando | 403; 403; se guarda con `order_events` y `audit_entries` antes y después; 409 `PRECIO_CONGELADO`; el reenvío devuelve el mismo resultado | V-086; V-090 |

### 11.6 Fechas y urgencia (R-121 a R-131, R-234, R-236 y R-237)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-121 | R-121 | CASO-020 (sin compromiso en Vértice) y un pedido sin fecha deseada | Se muestran detalle, hoja de producción, portal y exportación; se acepta CASO-020 | Las tres fechas se llaman «Fecha deseada», «Fecha de recepción» y «Fecha compromiso» en todos lados; la deseada vacía se dice «Sin fecha» y nunca «URGENTE»; CASO-020 no se acepta sin fecha compromiso | V-053 |
| CA-122 | R-122 | Un pedido de la clínica con fecha deseada | Se captura una fecha deseada de ayer; una con hora; después una de dentro de 10 días; se acepta con otra fecha compromiso | La de ayer se rechaza; la que trae hora se rechaza con `FORMATO_INVALIDO` (solo fecha, DEC-CAP-87); la otra se guarda como solicitud; la aceptación registra «contrapropuesta» y la clínica ve la fecha deseada junto al compromiso de cada trabajo; la deseada nunca pasa sola al compromiso | V-050; V-058; V-328 |
| CA-237 | R-237 | CASO-049 y CASO-050 capturados como una orden de dos trabajos; CASO-020 sola (fechas de ejemplo) | Quien pide escribe la fecha deseada de la orden de dos trabajos; en la ventana cambia la de CASO-049 y deja la de CASO-050; en CASO-020 escribe la fecha deseada; se envía al servidor una fecha deseada de trabajo en CASO-020; se quita CASO-050 de la primera orden | La ventana «Fecha deseada por trabajo» se abre con la fecha de la orden en los dos trabajos; CASO-049 guarda la suya y CASO-050 vale la de la orden; en CASO-020 la ventana no aparece y el envío con fecha de trabajo se rechaza (`CAMPO_NO_PERMITIDO`); al quitar CASO-050, la fecha de CASO-049 pasa a ser la de la orden en la versión nueva; al aceptar, cada trabajo compara su compromiso con su propia fecha deseada y, si la orden conserva los dos trabajos, la aceptación guarda una respuesta por trabajo (aceptada o contrapropuesta), mientras que CASO-020 guarda una sola | V-050; V-058; V-329 |
| CA-123 | R-123 | CASO-020 capturada el 2026-08-10 con recepción el viernes 2026-08-07; un pedido del portal; un pedido solo digital, con su enlace de escaneo | Se registra; el pedido llega; se intenta una recepción de mañana; se corrige la recepción después de aceptar; se envía el pedido solo digital | La recepción queda distinta de la captura; el pedido nace sin recepción; la de mañana se rechaza; la corrección pide motivo, deja historia y no mueve el compromiso. El pedido solo digital queda con la recepción del día en que el laboratorio recibió el escaneo completo, editable con motivo, y si se creó y envió en la misma operación, en una sola versión de la cabecera (DEC-CAP-53) | V-051; V-062 |
| CA-124 | R-124 | Sin calendario; después lunes a viernes (ejemplo) con cierre el 2026-08-12 | Se pide la propuesta de CASO-020 (guarda de 5 días, recepción viernes 2026-08-07); se agrega un feriado con CASO-020 aceptada y otra orden por aceptar | Sin calendario: 409 `CONFIGURACION_PENDIENTE`. Con el cierre, la propuesta salta el 12 y es el lunes 2026-08-17; guarda la revisión del calendario que usó. Con el feriado nuevo, la fecha compromiso de CASO-020 no cambia y la propuesta de la orden por aceptar se recalcula; hay un solo calendario para todo el laboratorio (DEC-CAP-56) | T-CLI-21; V-060 |
| CA-125 | R-125 | Un concepto sin días hábiles y otro con 0 | Se intenta activar el primero; se usa el segundo; se cambia `produccion.plazos` | El primero no se activa ni se ofrece; 0 es válido; `produccion.plazos` no cambia ninguna propuesta | V-059; §14.13 |
| CA-126 | R-126 | Calendario lunes a viernes (ejemplo) | Se proponen CASO-020; CASO-049 y CASO-050 en una orden; un concepto de 0 días recibido el sábado 2026-09-19; CASO-007 urgente con una prueba; una orden sin recepción | CASO-020: 2026-08-14. CASO-049 (7 días) y CASO-050 (10 días) desde el sábado 2026-09-19: 2026-09-29 y 2026-10-02. 0 días el sábado: lunes 2026-09-21. La urgencia y la prueba no la mueven. Sin recepción: «Falta registrar la recepción». La propuesta muestra base, concepto, días y versiones | T-CLI-21 |
| CA-127 | R-127 | CASO-064 (recepción 2026-09-29, compromiso 2026-09-14) y CASO-049/050 en una orden | Se acepta CASO-064 con su compromiso; se fija otro compromiso distinto de la propuesta sin motivo; se cambia después de aceptar con motivo; se acepta un pedido sin recepción con un compromiso escrito a mano, sin motivo y con motivo, y después se registra su recepción | CASO-064: `COMPROMISO_ANTES_DE_RECEPCION`: se bloquea (DEC-CAP-99). Distinto de la propuesta sin motivo: `AVISO_SIN_MOTIVO`. El cambio con motivo guarda fecha anterior, nueva, propuesta y autor, y avisa a la clínica. `order_admin.committed_due_date` de la orden de dos trabajos es 2026-10-02. Sin recepción y sin motivo: `MOTIVO_REQUERIDO`; con motivo, se acepta; al registrar la recepción, la pantalla muestra la propuesta junto a la fecha vigente y la fecha no cambia sola | A-14; T-CLI-19; V-055 a V-057; V-061; V-327; V-330 |
| CA-236 | R-236 | CASO-007 con un descuento de 10 % en una línea; CASO-049 y CASO-050 aceptados en una orden; dos laboratorios | Se aplica el descuento sin motivo, con un código fuera de la lista, con «Otro» sin texto, con «Otro» y 501 caracteres y con un motivo de la lista sin texto; se cambia la fecha compromiso de CASO-050 sin motivo y con un motivo de la lista; se leen las listas en los dos laboratorios | **Cambia (C5): solo queda la lista de motivos de la fecha compromiso.** Texto anterior, que ya no rige: Sin motivo: `MOTIVO_REQUERIDO`; fuera de la lista: `MOTIVO_FUERA_DE_LISTA`; «Otro» sin texto: `MOTIVO_REQUERIDO`; 501 caracteres: `TEXTO_DEMASIADO_LARGO`; con un motivo de la lista se guarda con su código, su etiqueta, quién y cuándo, sin texto. El cambio de fecha sin motivo: `MOTIVO_REQUERIDO`; con motivo guarda código, texto, fecha anterior, nueva y propuesta. Las dos listas son las mismas en los dos laboratorios, incluyen «Otro» y ninguno las edita; «Otro» va siempre al final de cada lista (decisión 48 de cierre, David 2026-10-21) | V-034; V-061; V-324 a V-326 |
| CA-128 | R-128 | CASO-049 y CASO-050 en una orden, con sus compromisos | Se leen tablero, Producción, Logística e Inteligencia; Producción calcula un pronóstico; se entrega la fija | Todos usan el compromiso de cada trabajo; el pronóstico se llama «fecha estimada»; la fecha de la orden es la más tardía (2026-10-02); el indicador de puntualidad compara la entrega de la fija con su propio compromiso | — |
| CA-129 | R-129 | Un dentista que marca urgente su pedido; el personal de la clínica que lo marca en nombre de su dentista; recepción que captura un pedido telefónico | Se envían y se leen | Cada trabajo urgente guarda quién marcó la urgencia, también cuando la marca el personal; el portal no puede enviar un %. Con la urgencia del cliente apagada (por defecto) no hay casilla y una urgencia nueva da 422 `URGENCIA_NO_HABILITADA`; la urgencia ya puesta se conserva (Decisión de David, 2026-10-19) | V-086 |
| CA-130 | R-130 | CASO-007 y CASO-024 urgentes | Se aceptan sin %; se fija 30 %; se fija 30.5 % en CASO-007; se fija % en un trabajo no urgente; se fija 100.01 o 30.125; antes de producción, el laboratorio quita la urgencia de CASO-024 | Sin %: 409 `ACEPTACION_INCOMPLETA` › `URGENCIA_SIN_PORCENTAJE` y la orden se ve «Sin cotizar». Con 30 %: 1,170 y 2,470, evento `urgencia_fijada`, cotización nueva y aviso «Urgencia fijada · {folio}» / «{n} % en {trabajo}» a quien ve importes de esa orden (decisiones 22 y 23 de cierre). Con 30.5 %: 1,174.50. No urgente: `URGENCIA_NO_MARCADA`. Fuera de rango o con más de 2 decimales: se rechaza sin recortar. Al quitar la urgencia: aviso antes de guardar; la cotización nueva no lleva % ni recargo (1,900), la versión anterior de la cotización conserva el 30 % y la auditoría guarda el 30 % anterior (DEC-CAP-93) | S-05; S-43; A-04; T-CLI-22; V-087 a V-089; V-320 |
| CA-131 | R-131 | CASO-057 con urgencia solo en el trabajo de implantes | Destajo calcula sus pagos; se revisan los textos de Producción | Destajo trata como urgente solo la UP de implantes; la palabra «repetición» solo nombra la orden de repetición y la visita repetida se rotula «Reproceso» (decisión 24 de cierre) | — |
| CA-234 | R-234 | CASO-057 con urgencia solo en el trabajo de implantes, aceptado con sus compromisos | El laboratorio adelanta el compromiso del trabajo urgente por debajo de la propuesta, con la urgencia como motivo; la orden pasa a producción y se lee la fila de Producción | **Cambia (CAP-10): la urgencia no adelanta la fecha; solo se verifica que la UP urgente pasa primero.** Texto anterior, que ya no rige: El cambio guarda fecha anterior, nueva, propuesta, motivo y autor, y avisa a la clínica; la propuesta no cambia; la UP de implantes llega a Producción con su urgencia y Producción la atiende antes que cualquier trabajo normal; el trabajo de fija conserva su compromiso | §14.3 |

### 11.7 Elementos enviados y pruebas (R-132 a R-143)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-132 | R-132 | Los 11 elementos de Vértice con sus tipos (ejemplo); una orden con fija y removible | Se capturan los 13 casos con «Otro»; un «Otro» de 101 caracteres y uno vacío; un elemento que solo aplica a Guardas; un tipo sin lista | La orden ofrece la unión de las listas de sus tipos. Los 13 casos guardan el código «otro» y su texto aparte; 101 caracteres y vacío se rechazan; el elemento de Guardas da `ELEMENTO_NO_VALIDO`; el tipo sin lista, 409 `CONFIGURACION_PENDIENTE` | T-CLI-20; V-037; V-201 a V-203 |
| CA-133 | R-133 | Un pedido sin elementos; otro solo con enlace de escaneo; otro solo con un archivo de escaneo; un borrador y un presupuesto sin elementos | Se envían los tres pedidos; se guarda el borrador; se publica y se convierte el presupuesto | El primero: 422 `DATOS_INVALIDOS` con subcódigo `ELEMENTO_REQUERIDO` en el campo (decisión 25 de cierre); el segundo y el tercero se envían (DEC-CAP-94); el borrador se guarda y el presupuesto se publica sin elementos (DEC-CAP-82); la conversión pide completar los elementos | T-CLI-20; V-200; V-292 |
| CA-134 | R-134 | CASO-001 con los 11 elementos, entre ellos «Componentes de implante (análogo, transfer, tornillo)» | Se cotiza, se envía y se lee la tabla de elementos | Total 1,550; los elementos no están en el desglose ni en la base del recargo; su tabla no tiene columnas de dinero; la pantalla los titula «Lo que envía la clínica»; enviar no agrega nada a la demanda de material del evento `orden_enviada` por esos elementos ni crea ningún registro en Inventarios | S-25 |
| CA-135 | R-135 | CASO-020 sin antagonista y el elemento «Antagonista» declarado como esperado en Guardas; otra orden con la recepción registrada | Se guarda; después se corrigen sus elementos. En la orden recibida: la clínica cambia sus elementos; el laboratorio los corrige sin decir quién lo pidió, a petición del dentista, a petición de una cuenta de personal de la clínica con acceso a la orden, a petición del administrador de la clínica y a petición de alguien que no es el dentista, el administrador de la clínica ni personal de la clínica con acceso a la orden | Aviso que no bloquea; la corrección crea versión con autor; sin la declaración no hay aviso. En la orden recibida: la clínica, `ELEMENTOS_RECIBIDOS`; sin solicitante, `CAMPO_OBLIGATORIO`; a petición del dentista, del personal de la clínica con acceso a la orden o del administrador de la clínica, versión nueva con autor, solicitante y canal; el otro, `SOLICITANTE_NO_VALIDO` | V-179; V-338 a V-340 |
| CA-136 | R-136 | El catálogo `pruebas` con «Prueba de estructura» para Fija, escrita por el laboratorio; `ordenes.pruebas` sin configurar y después con «Otro» admitido y un máximo de 2 por trabajo (ejemplo) | Se agrega a CASO-049; se agrega una prueba de Removible; se agrega una prueba a un tipo sin catálogo; se intenta ponerle precio; se agrega «Otro» sin configuración, sin texto y con texto; se agrega una tercera prueba al trabajo; se quita el máximo | Se agrega la sugerida por el concepto, con el nombre que escribió el laboratorio y sin código a la vista; la de otro tipo da `PRUEBA_NO_VALIDA`; sin catálogo, 409 `CONFIGURACION_PENDIENTE`; el catálogo no tiene campo de precio. «Otro»: sin configuración, 409 `CONFIGURACION_PENDIENTE`; sin texto, `CAMPO_OBLIGATORIO`; con texto, se guarda. La tercera, `LIMITE_PRUEBAS`; sin máximo, no hay tope | S-24; V-230; V-231; V-331 a V-334 |
| CA-137 | R-137 | Un alta con plan de pruebas y un elemento inválido; un plan editado a mano | Se envía el alta; se cambia el concepto principal; se quita un paso ya enviado | El alta falla completa, plan incluido. Antes de reemplazar el plan editado, el sistema pregunta. El paso enviado no se borra: se cancela con un evento. En una orden con dos trabajos, cada trabajo lleva su propio plan y la orden no tiene plan propio (DEC-CAP-98) | — |
| CA-138 | R-138 | CASO-029 con prueba de estructura y de bizcocho | Se envían las dos a la vez | Se permite; el orden del plan es solo de presentación; no hay espera obligatoria (DEC-CAP-107) | T-CLI-23 |
| CA-139 | R-139 | La prueba de estructura de CASO-029 | El dentista pide ajuste sin nota y con nota; se reenvía; pide un segundo ajuste; aprueba | Sin nota: `MOTIVO_REQUERIDO`. Cada evento queda con hora, quién, en nombre de qué dentista, canal e intento; el segundo ajuste no borra el primero; el estado final se ve «Aprobada»; se miden aparte el tiempo con el dentista y en el laboratorio y la pantalla los rotula «Con el dentista: 3 días · En el laboratorio: 2 días» (decisión 27 de cierre) | T-CLI-23; V-233 |
| CA-140 | R-140 | Una prueba enviada de un pedido de clínica cuyo dentista tiene cuenta activa en el portal; otra de un dentista sin cuenta en el portal | En la primera responden el personal, el administrador, el laboratorio y el dentista solicitante; en la segunda, el laboratorio registra la respuesta sin canal y con canal | El personal y el administrador reciben 403; el laboratorio, `DENTISTA_CON_PORTAL`; el dentista aprueba desde el portal y eso no le da acceso a dinero ni a otros trabajos. En la segunda: sin canal, `CAMPO_OBLIGATORIO`; con canal, el evento guarda en nombre de qué dentista, quién lo capturó, cuándo, el canal y la nota | V-234; V-335; V-336 |
| CA-141 | R-141 | La prueba de estructura de CASO-049 | El laboratorio la envía; el dentista pide ajuste | El dentista recibe un aviso con la prueba y el intento; el laboratorio recibe uno con la nota | §9.9 |
| CA-142 | R-142 | CASO-049 aceptada con una prueba enviada | Se registran eventos de la prueba; se cancela la orden; en otra orden se termina y después se entrega un trabajo con una prueba sin aprobar, sin motivo y con motivo | **Cambia (CAP-01): al responder la prueba, el compromiso del trabajo se recorre los días en prueba.** Texto anterior: Los eventos no cambian el estado de la orden ni su compromiso; al cancelar, la prueba recibe `prueba_cerrada_por_cancelacion`; en una orden cerrada, 409 `ORDEN_CERRADA`. Terminar o entregar sin motivo: `AVISO_SIN_MOTIVO`; con motivo, se termina o se entrega, el motivo queda y quien revisa recibe el aviso; nada se bloquea | AC-FLU-13; V-236; V-337 |
| CA-143 | R-143 | CASO-049 en producción con la prueba enviada | Producción muestra la UP; el dentista responde | La UP se ve «en prueba con el dentista» y ese tiempo no cuenta como de estación; el laboratorio recibe el aviso | — |

### 11.8 Archivos y exocad (R-144 a R-158 y R-246)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-144 | R-144 | Un borrador de la clínica | Sube tres archivos y uno falla; intenta enviar con uno subiendo; sube un STL renombrado como JPG; pasa el tope de archivos; un nombre de 201 caracteres | Cada archivo muestra su estado y el motivo del error; enviar se bloquea y no anuncia éxito; el STL renombrado se rechaza por contenido; el tope se rechaza bajo bloqueo; el nombre largo se rechaza | V-035; V-208; V-210; V-212 |
| CA-145 | R-145 | `archivos.politica` configurado; luego el laboratorio fija 40 MiB para STL | Se sube un STL de 73,400,320 bytes (70 MiB), uno de un byte más, un DICOM de 61 MiB y un tipo sin límite configurado; con el límite de 40 MiB, un STL de 45 MiB | El de 70 MiB entra; el de un byte más y el DICOM se rechazan con un mensaje que dice el límite y la extensión; el tipo sin límite da 409 `CONFIGURACION_PENDIENTE`; con 40 MiB, el de 45 MiB se rechaza (DEC-CAP-61) | AC-FLU-19; T-CLI-24; §14.13; V-205 |
| CA-146 | R-146 | Una foto JPEG con `Orientation=6` | Se sube y se ve en visor, miniatura, impresión y descarga | Se ve derecha en los cuatro y no se redimensiona en silencio; lo guardado y la descarga no llevan metadatos (EXIF ni ubicación) y solo se guarda la versión limpia con su huella (DEC-CAP-43) | AC-FLU-19; T-CLI-24; §14.13 |
| CA-147 | R-147 | Un archivo interno, uno comercial y uno compartido en CASO-049; una fila de hoy con clase `interna` | Leen la orden el dentista, el personal y el administrador de la clínica; el laboratorio reclasifica la fila de hoy a compartida sin motivo y con motivo; el administrador de la clínica intenta reclasificar; el laboratorio la regresa a interna; el laboratorio intenta reclasificar un archivo de CASO-037 (cancelada) y de una orden entregada | Ninguno recibe el interno; el comercial solo lo recibe el administrador; cada archivo muestra quién lo subió, de qué lado y cuándo. Sin motivo: `MOTIVO_REQUERIDO`; con motivo, la fila sale al portal y queda en `attachment_visibility_changes` con quién y cuándo; la clínica recibe 403; al regresarla, deja de salir (CLI-03); en la cancelada y en la entregada, 409 `ORDEN_CERRADA` y la clase no cambia | V-321; V-322; V-270 |
| CA-148 | R-148 | Un archivo de la clínica en un pedido por aceptar; un archivo de la clínica en una orden aceptada; un archivo del laboratorio en un pedido por aceptar; CASO-001 entregada | Se retira sin motivo y con motivo; se restaura; en la orden aceptada, la clínica intenta retirar su archivo y luego restaurarlo, y el laboratorio lo retira y lo restaura a petición de la clínica; la clínica intenta retirar o restaurar el archivo del laboratorio; en CASO-001 se sube, retira o restaura | Sin motivo: rechazo; con motivo queda retirado, sin borrar el contenido; se restaura con otro motivo. En la orden aceptada, la clínica recibe 409 `PEDIDO_ACEPTADO` con el mensaje que le dice que lo pida al laboratorio (V-315); el laboratorio, con `ordenes.gestionar`, lo retira y lo restaura con motivo. El archivo del laboratorio: la clínica no lo retira ni lo restaura (403). En CASO-001, 409 `ORDEN_CERRADA` | §14.13; V-214; V-315 |
| CA-149 | R-149 | El enlace de CASO-001 (`https://escaneos.laboratorio-vertice.test/1`) | Se agregan ese, uno `http://`, uno con usuario y contraseña, uno con puerto, uno con barra invertida y uno de 2,049 caracteres; se retira el primero | Solo el primero se acepta, con autor y fecha; los demás se rechazan con un mensaje por causa; agregar y retirar no suben la versión y dejan `enlace_agregado` y `enlace_retirado`; el enlace cuenta como elemento enviado | V-038; V-204 |
| CA-246 | R-246 | CASO-001 con su enlace vigente (`https://escaneos.laboratorio-vertice.test/1`) | Se carga `https://escaneos.laboratorio-vertice.test/2` sin marcar la opción; luego `https://escaneos.laboratorio-vertice.test/3` marcando «Agregar como enlace adicional»; luego se intenta reemplazar el primero | Al cargar el segundo se muestra V-347; el segundo reemplaza al primero, que deja de estar vigente y queda en el historial con autor y fecha; el tercero queda vigente junto al segundo; reemplazar el primero responde 409 `ENLACE_NO_VIGENTE`; ninguno sube la versión y cada uno deja `enlace_agregado` | V-346; V-347 |
| CA-150 | R-150 | Un presupuesto, CASO-037 cancelada y CASO-043 en producción (coronas sueltas de 13 a 17) | Se exporta cada una; se edita CASO-043; se intenta exportar desde el portal y con un usuario del laboratorio sin el permiso de exportación | Presupuesto y cancelada: 409. CASO-043: archivo con un `<Tooth>` por restauración y su antagonista, guardado como adjunto interno con su huella, y evento con la versión. Tras editar CASO-043, el detalle avisa que el archivo quedó viejo. El portal no tiene la acción; sin el permiso, 403 (V-302). La exportación queda en `order_exports` y no en el registro de impresiones y descargas | AC-FLU-20; V-302 |
| CA-151 | R-151 | Un archivo generado | Se lee el XML | UTF-8 con BOM, saltos CRLF, sangría de 2; raíz `<Treatment>` con sus hijos en el orden de R-151, con el bloque `WorkParams` omitido hasta que la prueba con la DentalDB diga que hace falta (DEC-CAP-57; decisión 29 de cierre); `PatientName` vacío y el nombre en `PatientFirstName`; `ToothColor` común o «---» | — |
| CA-152 | R-152 | Una cofia en el 35 y un póntico | Se exporta | `<Tooth>` del 35 con `Coping`, seguido del antagonista 25; el póntico sin `ImplantType` ni `ScanAbutmentScan`; ningún número repetido | T-CLI-25 |
| CA-153 | R-153 | Un concepto sin mapeo; una corona cementada sobre implante; un material sin par exocad | Se exporta | La exportación no sale y dice qué falta y en qué diente; la corona cementada no se exporta; `Material` y `MaterialName` solo salen de la configuración; un mapeo «por probar» no se ofrece | §14.13; V-300 |
| CA-154 | R-154 | El puente 12-11-21 del archivo observado; una orden con un puente 16-15-14 | Se generan los conectores; se exporta la orden | 12-11-21 da `MesialConnector` verdadero en los tres; mientras el puente posterior real no confirme la regla (DEC-CAP-59), ninguna estructura se exporta y el sistema dice por qué (DEC-CAP-108); aunque las dos pruebas estén aprobadas, solo se liberan cuando la regla esté programada con el puente real (decisión 30 de cierre) | §14.13 |
| CA-155 | R-155 | Restauraciones en 35 y en 25 y 12 | Se exporta | El 12 lleva su antagonista 42 justo después; 35 y 25 no se escriben como antagonistas uno del otro porque los dos se restauran; los dientes temporales no se exportan: con permanentes, se exporta el resto y se avisa cuáles temporales quedaron fuera (decisión 31 de cierre) | T-CLI-25 |
| CA-156 | R-156 | Sin configuración exocad; con configuración que lleva el bloque `WorkParams` (la prueba de apertura lo exigió, DEC-CAP-57) y un `WorkParamsSHA` que no coincide | Se exporta | Sin configuración: 409 `CONFIGURACION_PENDIENTE`. SHA distinto: se rechaza. `WorkParamsSignature` va vacío | T-CLI-25 |
| CA-157 | R-157 | La función antes de las dos pruebas con el laboratorio piloto | Se abre la exportación; luego la DentalDB abre un archivo generado y un puente posterior real confirma la regla | Antes: se muestra «pendiente de verificación», nada se presenta como terminado y no se exportan estructuras. Después de cada prueba queda su evidencia, registrada por Administración en el sistema (decisión 32 de cierre); con una sola prueba nada cambia; cuando pasan las dos y la regla de `MesialConnector` está programada con el puente real (decisión 30 de cierre), se liberan las estructuras y deja de mostrarse «pendiente de verificación» (DEC-CAP-58, DEC-CAP-59 y DEC-CAP-108) | §14.13 |
| CA-158 | R-158 | El repositorio y un archivo exportado | Se revisan los fixtures y el archivo | El archivo lleva el consultorio y el nombre del paciente o el folio, según configure el laboratorio (DEC-CAP-45); en el repositorio no hay ningún `.dentalProject` con datos reales; el portal no ofrece exportar | — |

### 11.9 Estados, edición y versiones (R-159 a R-190 y R-231)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-159 | R-159 | Un pedido listo para enviar | Se envía dos veces con la misma clave; otra vez con la misma clave y otro cuerpo; se corta la red antes de la respuesta | Una sola orden y el mismo resultado; 409 `OPERACION_REUTILIZADA`; la pantalla consulta el resultado de la operación antes de ofrecer reintentar; el botón se desactiva mientras espera y no vuelve tras el éxito | AC-FLU-06; V-009 |
| CA-160 | R-160 | Recepción con y sin `ordenes.revisar` y con y sin economía | Guarda borrador; publica presupuesto sin economía y con ella; registra; registra y acepta sin revisar y con revisar | Borrador: la clínica no lo ve. Presupuesto sin economía: 403; con ella, la clínica lo ve. Registrar: queda «Por aceptar». Registrar y aceptar sin permiso: 403 y nada guardado; con permiso: aceptada, con los dos eventos en la misma operación | AC-FLU-18 |
| CA-161 | R-161 | CASO-049 y CASO-050 en una orden, con un archivo listado que no existe | Se registra | No se guarda nada (ni cabecera, ni trabajos, ni plan de pruebas, ni elementos) y la pantalla señala el campo. Sin el error, la confirmación muestra el folio y los dos trabajos | — |
| CA-162 | R-162 | Recepción registra CASO-001 a nombre de DOC-01 | Se registra | La orden aparece en el portal de DOC-01, que recibe el aviso `orden_registrada`; el canal queda «captura del laboratorio» | §9.9 |
| CA-163 | R-163 | Un borrador de la clínica y otro del laboratorio | El otro lado consulta listas, bandeja y duplicados; el autor descarta y restaura; se envía | Ninguno aparece al otro lado, ni en «Por aceptar», ni cuenta para duplicados; no tiene folio ni reserva material; descartar y restaurar no piden motivo y quedan registrados; al enviar nace el folio; la demanda de material nace al aceptar (R-178) | AC-FLU-21; §14.13 |
| CA-164 | R-164 | Un pedido del portal y una orden registrada sin aceptar | El revisor abre la bandeja «Por aceptar» y una orden con faltantes | Aparecen los dos con origen, quién envió, cuándo, dentista, paciente, trabajos, urgentes y fecha deseada, y se filtran por cliente, dentista, canal, urgencia y fecha (decisión 33 de cierre, David 2026-10-21); ningún borrador; el botón «Aceptar orden» se activa solo cuando la lista de faltantes queda vacía | §10.21 |
| CA-165 | R-165 | Un borrador del laboratorio con cotización | Se publica como presupuesto | Recibe folio y su vigencia; quedan quién lo publicó y cuándo; en la clínica lo ve, con precio, su administrador y, con la casilla «Mis dentistas ven los precios», su personal y sus dentistas (R-231); no reserva material, no entra a producción ni crea cargo; sí cuenta para duplicados. Sin permiso para publicar responde 403 «No autorizado»; sin la vigencia de `ordenes.presupuestos` configurada responde 409 (V-312) *(decisión de David, 2026-10-21: antes decía 409 V-312 también para la falta de permiso)*; vencido, convertirlo responde 409 (V-311) y la clínica solo lo archiva | V-311; V-312 |
| CA-166 | R-166 | Un presupuesto publicado | Lo convierte la clínica; un usuario sin permiso de pedir; la clínica después de que el laboratorio lo cambió; otra vez ya convertido; uno que duplica otra orden; el laboratorio por teléfono | La misma orden pasa a «Por aceptar» con su historia. Los demás: 403, 409 `REVISION_CAMBIO`, 409 `TRANSICION_INVALIDA`, 409 `DUPLICADO`; el laboratorio lo convierte registrando el canal y quién confirmó | V-288 a V-292 |
| CA-167 | R-167 | Un presupuesto con cotización de 1,100 | Se convierte sin cambios; otro lo convierte con un trabajo más el administrador de la clínica; otro, con un trabajo más, el personal al que la política deja ver presupuestos | El primero conserva 1,100 visible; el del administrador muestra los precios recalculados y queda aceptado al convertir (R-233); el del personal llega sin precio visible para la clínica hasta que el laboratorio guarde | AC-FLU-12 |
| CA-231 | R-231 | Dos clínicas, una con la casilla «Mis dentistas ven los precios» encendida y otra con ella apagada, con un presupuesto publicado en cada una; un dentista independiente con su presupuesto | Lo leen el administrador, el personal y un dentista de clínica; lo convierten; el personal de la segunda lo pide por su id y lo imprime | Primera clínica: quienes alcanzan la orden lo ven con importes, y lo convierte quien además puede crear pedidos. Segunda: solo el administrador lo ve; los demás no lo ven en su lista, y su lectura, abrirlo por su id o imprimirlo responde 403 (V-310; decisión 38 de cierre, David 2026-10-21). El independiente ve y convierte el suyo | V-310 |
| CA-168 | R-168 | Un pedido con un concepto sin precio y fecha deseada | El revisor abre la revisión | Ve en una sola vista la versión vigente, la cotización con el origen de cada precio y la lista de faltantes, la fecha deseada, la propuesta por trabajo y la situación comercial según su permiso | — |
| CA-169 | R-169 | Un pedido de la clínica por aceptar; otro pedido de la clínica con dos trabajos (CASO-049 y CASO-050 capturados como una orden) | Se devuelve sin observaciones y con observaciones; la clínica corrige y reenvía sin motivo y con motivo; el segundo se devuelve señalando solo el trabajo de CASO-050, con una nota para ese trabajo; luego se intenta devolver señalando un trabajo de otra orden | Sin observaciones: `CAMPO_OBLIGATORIO`. Con ellas, «Devuelta para corrección»; la clínica las ve. Reenviar sin motivo: `MOTIVO_REQUERIDO`; con motivo (hasta 500), la corrección es una versión nueva y la orden vuelve a «Por aceptar». En el segundo, `order_review_works` guarda una fila del trabajo de CASO-050 marcada «señalado en la devolución» con su nota; se corrige ese trabajo y el de CASO-049 no cambia (DEC-CAP-49 b). El trabajo de otra orden: 422 › `TRABAJO_AJENO` (V-316) y no se guarda nada | V-256; V-271; V-316 |
| CA-170 | R-170 | CASO-049 y CASO-050 en una orden por aceptar | Un usuario del portal (de la clínica o un dentista independiente) intenta aceptar; el revisor acepta; acepta otra vez; acepta con la revisión vieja | 403 y la orden sigue «Por aceptar» (DEC-CAP-100); aceptada con quién, cuándo, revisión de cabecera y trabajos, versión de cotización, compromiso de cada trabajo y respuesta a la fecha deseada de cada trabajo, con una fila por trabajo si la orden trae fechas deseadas por trabajo (DEC-CAP-95; R-237), y un solo aviso a la clínica con los dos trabajos; 409 `YA_APROBADA`; 409 `REVISION_CAMBIO` | AC-FLU-10; AC-FLU-22; V-251 |
| CA-171 | R-171 | Un pedido con un trabajo urgente sin %, un concepto sin precio, un removible sin celda, sin compromiso, sin recepción y con una solicitud de cambio abierta; su dentista desactivado | Se acepta | 409 `ACEPTACION_INCOMPLETA` con la lista completa de lo que falta, sus subcódigos, y nada cambia; la falta de recepción no está en la lista (DEC-CAP-78); al resolver cada punto se acepta | AC-FLU-09; V-252 |
| CA-172 | R-172 | CASO-005 aceptada | Se edita con la revisión vieja; sin cambios; vaciando el paciente; sin motivo; con motivo; después de producción se cambia un precio y un dato de fabricación | 409 `REVISION_CAMBIO`; `SIN_CAMBIOS`; `CAMPO_OBLIGATORIO`; `MOTIVO_REQUERIDO`; versión nueva, `orders.revision` + 1 y diferencias visibles; el precio: `PRECIO_CONGELADO`; el dato de fabricación queda en una versión nueva, revisada por el laboratorio, y producción lo aplica desde el siguiente paso no iniciado con un aviso a la estación (DEC-CAP-67; ORD-02) | V-257 a V-263 |
| CA-173 | R-173 | Un pedido de la clínica y una orden registrada por el laboratorio, los dos sin aceptar | La clínica edita su pedido; el laboratorio edita el suyo; la clínica intenta editar la del laboratorio; un trabajo en el tipo equivocado | Si edita el personal, la cotización deja de mostrarse a la clínica; si edita el administrador, ve los precios recalculados y los vuelve a aceptar al guardar (R-233); la clínica recibe aviso con las diferencias de lo que editó el laboratorio; la clínica no edita la del laboratorio; el trabajo se retira con motivo y se agrega el correcto en la misma orden | AC-FLU-12 |
| CA-174 | R-174 | CASO-005 aceptada | La clínica edita; envía «Solicitar cambio» de 500 caracteres; el revisor intenta pasar a producción; la clínica retira la solicitud; envía otra y el laboratorio la aplica; otra que rechaza | `PEDIDO_ACEPTADO` con la oferta de solicitar cambio; la solicitud no toca la versión vigente; la orden no pasa a producción mientras esté abierta; retirar, aplicar (versión nueva con referencia, que queda aceptada) y rechazar con motivo avisan a la clínica | AC-FLU-12; V-261 |
| CA-175 | R-175 | CASO-004 en producción | Se cambia el paciente o el dentista; la fecha compromiso con motivo; las instrucciones comunes; un concepto; un dato de fabricación | Paciente y dentista: rechazo. Fecha e instrucciones: se guardan con motivo e impacto. Concepto: 409 `PRECIO_CONGELADO` (el precio no cambia; lo que falte se pide en otra orden, R-175). Dato de fabricación: con la revisión del laboratorio, producción lo aplica desde el siguiente paso no iniciado y avisa a la estación (ORD-02) | V-262; V-263 |
| CA-176 | R-176 | CASO-005 aceptada | Se pasa a producción con una solicitud de cambio abierta; con la cotización desactualizada; sin modo de incorporación; sin ruta | Cada intento se rechaza; no se congela nada, no nace el cargo ni se crea ninguna unidad | — |
| CA-177 | R-177 | Una orden con guarda, aparato de ortodoncia, implante y servicio | Pasa a producción; después, con un concepto sin ruta | Se crea una UP por trabajo; con el concepto sin ruta, el servidor dice cuál y no pasa ninguno | — |
| CA-178 | R-178 | Un borrador, un presupuesto y un pedido | Se guardan; se envía el pedido dos veces con la misma clave; se acepta dos veces con la misma clave; se edita la orden aceptada cambiando una cantidad; se cancela | El borrador, el presupuesto y el pedido enviado no reservan; la aceptación emite la demanda una sola vez (DEC-CAP-38), con la receta del concepto de cada trabajo mientras Inventarios no acuerde el esquema nuevo (DEC-CAP-88); la versión nueva la vuelve a emitir; la cancelación libera las reservas pendientes; la ruta heredada `POST /orders` no emite `orden_enviada` al crear: la demanda nace al aprobar en el tablero o al aceptar en Captura (decisión 35 de cierre, David 2026-10-21) | §14.13 |
| CA-179 | R-179 | La API y el esquema de la captura | Se buscan comandos o columnas que escriban un estado; se registra una cancelación | No hay ninguno; el estado se deriva y pasa a «Cancelada» por el registro de la cancelación | — |
| CA-180 | R-180 | Los 70 casos llevados a su estado final | Se leen en el laboratorio y en el portal y se compara con la ayuda | 6 Por aceptar, 8 Aceptada, 16 En producción, 5 Terminada, 34 Entregada y 1 Cancelada; ninguna pantalla dice «Aprobada» ni «Pendiente»; el portal muestra «Devuelto · corrige y reenvía» y «Aceptado por el laboratorio»; la prueba falla si la ayuda nombra otro estado | AC-FLU-01 |
| CA-181 | R-181 | Una orden entregada | Se inserta directo en la base una cancelación y una transición no declarada | El disparador rechaza las dos; cada transición válida deja su fila de historia en la misma transacción | — |
| CA-182 | R-182 | Órdenes en cada combinación de registros | Se deriva el estado | Se aplica la precedencia de R-182: cancelada sobre todo; borrador y presupuesto; devuelta; por aceptar; entregada; aceptada sin unidades; terminada; en producción. «Cerrada» es solo entregada o cancelada | AC-FLU-01 |
| CA-183 | R-183 | CASO-049 con una prueba enviada; una orden con 1 de 2 trabajos entregado | Se leen | El estado no cambia; se muestran «Prueba enviada al dentista» y «Entregada en parte, 1 de 2» como indicadores | — |
| CA-184 | R-184 | CASO-049 y CASO-050 en una orden de dos trabajos, ya en producción *(retirado por CAP-03 el escenario «solo la fija en producción»)* | Se abre el detalle | Cada trabajo muestra su estado, su urgencia y su compromiso; ninguno queda oculto | AC-FLU-03 |
| CA-185 | R-185 | CASO-001 entregada y CASO-037 cancelada | Cualquier actor edita, sube un archivo, agrega nota interna o prueba, cambia una fecha, exporta o escribe un mensaje; después lee, imprime, archiva, agrupa y repite | Todas las escrituras: 409 `ORDEN_CERRADA`. Leer, imprimir, archivar en la propia vista y agrupar: sí. Repetición: solo desde la entregada | AC-FLU-15; V-270 |
| CA-186 | R-186 | Cada transición T01 a T21 y dos no listadas (Entregada → Cancelada; Terminada → Cancelada) | Se ejecutan | Cada una deja su evento y su efecto en dinero, producción e inventario de §9.5; la de la entregada da 409 `TRANSICION_INVALIDA` y la de la terminada 409 `ORDEN_TERMINADA` (V-348: una orden terminada no se cancela); la pantalla no ofrece ninguna; quien no tiene permiso recibe 403 antes que estos 409 (decisión 36 de cierre, David 2026-10-21) | §9.5; V-012; V-348 |
| CA-187 | R-187 | Una orden en cada estado de §9.6 | Cada actor lee sus acciones permitidas (`allowed_actions` en cada orden) y ejecuta las demás | Las acciones permitidas coinciden con la tabla y la pantalla solo ofrece esas (decisión 37 de cierre, David 2026-10-21); sin permiso responde 403 «No autorizado» antes que cualquier 409 o 422, sin revelar el estado (decisión 36 de cierre, David 2026-10-21); con permiso y estado que no lo admite, 409 | §9.6 |
| CA-188 | R-188 | Una orden en cada estado de §9.7 | Cada actor la lee | Ve lo que dice la tabla y nada más se oculta | §9.7 |
| CA-189 | R-189 | CASO-007 urgente con su nota interna, y CASO-049 y CASO-050 en un caso | Se imprime la hoja de producción | Una hoja por trabajo en un solo documento, con orden y caso; nombres congelados, dientes, papeles, materiales, colores, instrucciones, fechas, elementos por su nombre y avisos con su motivo; «URGENTE» solo en el trabajo urgente; sin precios, % de urgencia ni notas internas; donde no hay dato, sin relleno. La impresión queda registrada con quién, cuándo, qué orden y qué salió, y se ve en la historia de la orden; abrir el detalle sin imprimir no deja registro (CLI-04) | §10.23 |
| CA-190 | R-190 | Un presupuesto publicado | Lo imprimen el administrador y el personal de la clínica | Sale con la cotización guardada y «sin validez fiscal», sin datos fiscales; el del personal, con importes si la casilla «Mis dentistas ven los precios» está encendida (R-231); si no, el personal no lo ve ni lo imprime y el documento responde 403 (V-310; decisión 38 de cierre, David 2026-10-21) | — |

### 11.10 Cancelación, archivo, repetición, caso y duplicados (R-191 a R-212b)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-191 | R-191 | CASO-049 aceptada, en un caso; `motivos_cancelacion` vacío y luego configurado | Se cancela sin catálogo; sin motivo; con motivo | Sin catálogo: 409 `CONFIGURACION_PENDIENTE`; sin motivo: `MOTIVO_REQUERIDO`; con motivo: la confirmación dice qué trabajos se cancelan, qué pasa con material, pruebas y dinero, y que CASO-050 no cambia, sin decir «no se puede deshacer»; nada se borra y queda una fila en `order_state_changes` | AC-FLU-13; V-264 |
| CA-192 | R-192 | Órdenes en cada estado de la tabla de R-192, entre ellas CASO-052 terminada, con una solicitud de cancelación que la clínica envió cuando estaba en producción | La clínica y el laboratorio intentan cancelar | La clínica retira su pedido por aceptar con motivo y solicita la cancelación de una aceptada o en producción; el laboratorio cancela la aceptada y la que está en producción con motivo y aviso y, si viene de una solicitud, queda «a petición de la clínica». En CASO-052 terminada, el laboratorio intenta cancelarla, la clínica intenta solicitar su cancelación, el laboratorio intenta aplicar la solicitud de cancelación que quedó abierta y cancelar uno de sus trabajos: todos dan 409 `ORDEN_TERMINADA` (V-348), la orden sigue terminada y la solicitud abierta solo se puede rechazar con motivo; en una entregada nadie cancela: 409 `TRANSICION_INVALIDA`. Antes de producción, el laboratorio retira un trabajo con motivo y la aceptación se actualiza; un trabajo suelto se cancela si la orden conserva otro vigente; el único trabajo vigente no se cancela suelto (409 `TRANSICION_INVALIDA`) (DEC-CAP-37). El laboratorio deshace el retiro de un trabajo con motivo: el trabajo vuelve a estar vigente y el retiro sigue en la historia (DEC-CAP-74) | V-265; V-348 |
| CA-193 | R-193 | CASO-049 aceptada con una prueba enviada y material reservado | Se cancela | Sin importe ni saldo; reservas pendientes canceladas; prueba cerrada con evento; orden cerrada; aviso a la otra parte con el motivo | AC-FLU-13 |
| CA-194 | R-194 | CASO-037 (1,300, sin pagos) y otra orden cancelada con un pago aplicado | Se leen finanzas, cartera e indicadores; se descancela CASO-037 | CASO-037 no suma importe ni saldo y su desglose de 1,300 sigue en la historia; la del pago avisa a cobranza sin tocar el dinero; al descancelar vuelve su última cotización y `amount_source` vuelve a su origen, con el pago aplicado como estaba (decisión 39 de cierre, David 2026-10-21) | S-23; AC-FLU-02; §14.13 |
| CA-195 | R-195 | Una orden con un trabajo ya en una UP | La clínica intenta cancelarla; el laboratorio la cancela con motivo, a petición de la clínica | La clínica recibe 409 `TRANSICION_INVALIDA` y solo puede solicitar la cancelación; al cancelar el laboratorio, la UP se cierra con un evento propio, sin marcarse entregada, se liberan sus reservas pendientes, el material entregado queda por resolver con INV-10, la clínica recibe el aviso con el motivo, y la cancelación queda en la bitácora de la orden y de la UP (DEC-CAP-37) | V-265 |
| CA-196 | R-196 | CASO-002 capturada otra vez por error | Se cancela con motivo «duplicada» sin original; con una original de otro cliente; con CASO-002 | Las dos primeras se rechazan; la tercera guarda el vínculo, visible en las dos órdenes | AC-FLU-13 |
| CA-197 | R-197 | CASO-037 cancelada; una orden aceptada en producción; CASO-052 terminada | Descancela un usuario sin `ordenes.administrar`; el administrador con motivo; un usuario de otro rol al que el administrador dio `ordenes.administrar`, con motivo; se reabre la que está en producción; se corrige la terminada | 403; vuelve al estado anterior derivado, también con el rol designado (DEC-CAP-101); 409 `TRANSICION_INVALIDA` (restricción aprobada por David, DEC-CAP-71); 409 `ORDEN_TERMINADA` | AC-FLU-14; V-266 a V-268 |
| CA-198 | R-198 | CASO-037 cancelada | Se descancela; después se lee la historia | Se agrega un registro de descancelación; la cancelación sigue en la historia, ya no vigente; ningún registro se borró ni se modificó | — |
| CA-199 | R-199 | Los catálogos `motivos_cancelacion`, `motivos_repeticion` y `motivos_correccion_estado` | Se descancela sin `motivos_correccion_estado`; se lee la estructura de los catálogos | 409 `CONFIGURACION_PENDIENTE`; cada motivo de cancelación declara si exige orden relacionada; los de repetición declaran su causa y no tienen campo de cobro | — |
| CA-200 | R-200 | CASO-001 entregada | Un usuario del laboratorio la archiva; llega un aviso; se leen estado, importes y estadísticas; se restaura | Sale solo de la lista de quien archivó: los demás usuarios del laboratorio, el dentista y la clínica la siguen viendo (DEC-CAP-69); el aviso llega; nada más cambia; la marca queda en la auditoría y en la «Historia» del laboratorio, no en la que ve la clínica; se restaura | AC-FLU-16 |
| CA-201 | R-201 | Un pedido de la clínica por aceptar; un pedido de un dentista independiente por aceptar | El usuario de la clínica lo archiva; el dentista independiente archiva el suyo; el laboratorio lo acepta; la clínica archiva la aceptada; restaura la que archivó | Se archiva; el del dentista independiente sale solo de su vista y el laboratorio lo sigue viendo en «Por aceptar» (DEC-CAP-69); después, 409 `PEDIDO_ACEPTADO`; restaurar siempre se permite. Un pedido que la clínica retiró antes de la aceptación (cancelado, T14) sí se archiva desde el portal | AC-FLU-16; V-269 |
| CA-202 | R-202 | CASO-004 entregada; `motivos_repeticion` vacío y después configurado | La clínica pide una repetición; un usuario del laboratorio sin la autoridad de captura del cliente de la original la intenta; el laboratorio la crea sin catálogo; con catálogo | Clínica: 403. Usuario sin la autoridad de captura del cliente: 403 (DEC-CAP-101). Sin catálogo: 409 `CONFIGURACION_PENDIENTE`. Con catálogo: orden nueva con su folio, mismo cliente y paciente, ligada a la original y a su trabajo; la original no cambia y no hay bloqueo por duplicado | AC-FLU-17; V-280 a V-284 |
| CA-203 | R-203 | La repetición de CASO-004 (1,100) con motivos de ejemplo | Se cotiza con «sin cargo», «cobro completo» y «descuento 50 %»; con un motivo sin trato; con «cobro completo» después de que la corona sube a 450 | 0 explicado por línea, 1,100 y 550, cada línea con «Repetición de #V-0004 · motivo · trato»; sin trato, 409 `CONFIGURACION_PENDIENTE`; con la corona en 450, «cobro completo» da 1,150: toma el precio vigente, no el congelado de la original (DEC-CAP-89) | S-20 a S-22 |
| CA-204 | R-204 | CASO-004 entregada, con archivos y un enlace de escaneo | Se crea la repetición de una de sus líneas y se cambia el dentista por otro del mismo cliente y por uno de otro cliente | Propone, editables, paciente, dentista, el trabajo y la línea elegidos con odontograma y materiales, elementos enviados y pruebas; los archivos y el enlace se ven por referencia, sin copiarse; marca lo que difiere; la fecha deseada es nueva y el compromiso se propone desde la llegada del trabajo físico; el dentista del mismo cliente se acepta y el de otro cliente se rechaza con 422 `DENTISTA_NO_VINCULADO` (V-043), no con `CLIENTE_DISTINTO` (decisión 40 de cierre, David 2026-10-21); lo que difiere lleva «Difiere de la original» y la referencia a la original va junto al folio (decisiones 41 y 42) | V-043 |
| CA-205 | R-205 | Un retrabajo en la UP de CASO-039, una repetición de CASO-004 entregada y CASO-037 cancelada | Se registran y se cuentan en Calidad; se intenta repetir CASO-039 antes de entregar y repetir CASO-037 | El retrabajo no crea orden; la repetición sí y nunca se bloquea como duplicado de su original; Calidad cuenta los dos por separado con los mismos nombres; las repeticiones, en Calidad › Retrabajos, por mes y por motivo, sin pesar el trato de cobro (decisión 43 de cierre, David 2026-10-21); si la clínica pide cancelar una orden de un caso, el portal también muestra V-287 (decisión 44). Repetir CASO-039 antes de entregar da 409 `TRANSICION_INVALIDA` (es retrabajo); CASO-037 no se repite | V-351; V-352 |
| CA-206 | R-206 | CASO-004 entregada; después de la entrega, Calidad registra una no conformidad ligada a su trabajo | Se crea su repetición | Calidad acepta la no conformidad aunque la UP ya se entregó: queda ligada al trabajo original y no a una UP activa; la repetición guarda su motivo y esa no conformidad (DEC-CAP-54) | — |
| CA-207 | R-207 | CASO-049 y CASO-050 (mismo paciente, entrada 2026-09-19) | Se capturan como una orden con dos trabajos | Un solo comando crea, envía y acepta; cada trabajo tiene su urgencia, compromiso, desglose, pruebas, UP y su fecha deseada, que parte de la de la orden (R-237; DEC-CAP-95); la aceptación responde a la fecha deseada de cada trabajo (R-170); cliente, dentista, paciente, la fecha deseada de la orden, elementos y enlaces están una vez | AC-FLU-03 |
| CA-208 | R-208 | CASO-049 y CASO-050 como dos órdenes | Se agrupan en el caso GRUPO-1; se agrega una orden de otro paciente y otra de otro cliente; se quita una sin motivo; se agrupa una entregada | Caso con las dos y su suma de 4,900 solo para quien ve importes; `PACIENTE_DISTINTO`; `CLIENTE_DISTINTO`; sin motivo se rechaza; la entregada se agrupa; ninguna orden cambia ni está en dos casos | AC-FLU-03; §7.9; V-285; V-286 |
| CA-209 | R-209 | La ventana de duplicados configurada por el laboratorio con un valor de prueba, por ejemplo 72 horas «(ejemplo)»: no es un valor de fábrica (R-05); luego, la misma ventana en días calendario y en días hábiles | Se capturan los 70 casos; se vuelve a capturar CASO-001 con el paciente sin acentos; se pide una guarda inferior para el paciente de CASO-046; un pedido del portal igual a una captura del laboratorio; ese mismo pedido y esa captura enviados a la vez; una candidata enviada 71 y 73 horas antes; una orden con dos trabajos iguales (mismo tipo, mismos conceptos, sin dientes) | 0 bloqueos en los 70; CASO-001 repetido: 409 `DUPLICADO`; la guarda inferior no es duplicado (otra arcada); el pedido del portal se bloquea; enviados a la vez, uno se guarda y el otro recibe 409 `DUPLICADO` (bloqueo por dentista y paciente). Con 72 horas: la de 71 horas bloquea y la de 73 no; en días calendario y en días hábiles se cuenta en la unidad que fijó el laboratorio, en su zona horaria (DEC-CAP-52 a y g). La orden con dos trabajos iguales se guarda: los trabajos de una misma orden no se comparan entre sí (DEC-CAP-52 h) | A-01; A-02; AC-FLU-04 |
| CA-210 | R-210 | Un duplicado de CASO-001 | Lo intenta el laboratorio; un usuario del portal que ve la original; uno que no la ve | El laboratorio ve folio, fecha, estado, quién capturó, canal y trabajos; el portal con acceso ve lo mismo sin importes si no ve dinero; sin acceso, solo que ya existe una orden igual. En la original queda `duplicado_bloqueado`, que solo ve el laboratorio | V-220 a V-222 |
| CA-211 | R-211 | CASO-037 cancelada, un borrador, un presupuesto y una orden enviada que quien la envió archivó en su vista, todos del mismo paciente | Se envía otra orden igual a cada uno; se envía sin ventana configurada | Contra la cancelada y el borrador no bloquea; contra el presupuesto y la archivada sí (DEC-CAP-52 b); sin ventana, 409 `CONFIGURACION_PENDIENTE` | AC-FLU-05; AC-FLU-21; V-223 |
| CA-212 | R-212 | Un pedido enviado | Se reenvía con la misma clave | Devuelve la misma orden, sin aviso de duplicado | AC-FLU-06 |
| CA-212b | R-212b | CASO-001 entregada, con archivos y una cotización guardada | Se usa «Duplicar orden» desde el laboratorio y desde el portal del mismo cliente; se intenta guardar sin cambios dentro de la ventana; se cambia el paciente y se guarda | La captura nueva trae paciente, dentista, trabajos, estado de la boca e instrucciones, editables, sin archivos, enlaces, cotización, descuentos, fechas, elementos enviados, pruebas ni vínculo; sin cambios: aviso V-224 y 409 `DUPLICADO`, también al guardar la copia como borrador (decisión 47 de cierre, David 2026-10-21); con otro paciente: orden nueva con su folio y precio del catálogo vigente | V-224 |

### 11.11 Bitácora y chat de la orden (R-213 a R-216; R-238 a R-240)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-213 | R-213 | Versiones, cotizaciones, eventos, cambios de estado, cambios de fecha y marcas de archivo | Se intenta UPDATE y DELETE en la base; se edita una orden con la revisión vigente y con una vieja | El disparador rechaza el UPDATE y el DELETE; la revisión sube exactamente 1; la vieja da 409 `REVISION_CAMBIO` | V-008 |
| CA-214 | R-214 | Un comando de edición | Se fuerza un fallo al escribir la auditoría | El comando falla y no cambia nada; ningún aviso sale; con éxito, evento y auditoría quedan en la misma transacción y el aviso sale después | — |
| CA-215 | R-215 | CASO-049 con envío, edición, devolución, aceptación, cotización guardada, nota interna, exportación y un duplicado bloqueado; eventos viejos `orden_enviada` | La clínica (personal y administrador) y el laboratorio abren «Historia» | El laboratorio ve todo con antes y después, quién, cuándo y por qué. La clínica ve envío, edición con diferencias, devolución, aceptación con fechas; no ve nota, exportación ni duplicado; el personal no ve la cotización ni el descuento ni el ajuste (decisiones 19 y 45 de cierre); de los borradores, la clínica ve solo los de sus propios borradores (decisión 46). Lo que ve cada uno es la columna «La clínica lo ve» de §9.8 (DEC-CAP-70). Los eventos viejos se muestran con su título. Archivar no aparece | §9.8 |
| CA-216 | R-216 | Un pedido aceptado por API, sin pantalla, con dos trabajos | Se acepta | Sale un solo aviso, que lista los dos trabajos, al portal según contexto; el laboratorio puede desactivar ese aviso en sus reglas; no se envía correo ni WhatsApp | AC-FLU-22; §9.9 |
| CA-238 | R-238 | Un pedido de clínica enviado, con su dentista, un personal y el administrador; un borrador; una orden entregada; un usuario de otra clínica | El dentista, el personal, el administrador y un usuario del laboratorio escriben en el chat del pedido; se intenta escribir en el borrador y en la entregada; el usuario de otra clínica lo intenta | Los cuatro escriben en el mismo hilo y todos ven los mensajes de todos; en el borrador, 409 `TRANSICION_INVALIDA`; en la entregada, 409 `ORDEN_CERRADA` y el hilo se sigue leyendo; el de otra clínica, 403, sin que la respuesta diga si la orden existe (R-12); ningún mensaje sale por correo ni WhatsApp | V-343; V-344; V-270 |
| CA-239 | R-239 | Una orden aceptada | Se envía un mensaje de 2,000 caracteres, uno de 2,001 y uno de solo espacios; se reenvía el primero con la misma clave; se intenta UPDATE y DELETE en la base; se cambia el nombre del autor | El de 2,000 se guarda con el autor, el lado y la hora que pone el servidor; el de 2,001, 400 › `TEXTO_DEMASIADO_LARGO`, sin recortarlo; el vacío, `CAMPO_OBLIGATORIO`; el reenvío deja un solo mensaje; la base rechaza UPDATE y DELETE; el mensaje conserva el nombre que tenía el autor al escribir | V-341; V-342; V-345 |
| CA-240 | R-240 | Una orden con dos usuarios de la clínica y dos del laboratorio | El laboratorio escribe; un usuario de la clínica abre el chat | La clínica recibe un aviso con la orden y quién escribió, sin el texto; el mensaje queda leído solo para quien abrió el chat y el otro usuario lo sigue viendo sin leer; el evento `mensaje_enviado` no lleva el texto | §9.9 |

### 11.12 Validaciones y límites (R-217 a R-228 y R-248)

| CA | Regla | Dado | Cuando | Entonces | Base |
|---|---|---|---|---|---|
| CA-217 | R-217 | Un puente sin pilar | Se envía por la pantalla y directo por la API | Las dos vías dan `PUENTE_SIN_PILAR` con el mismo código y el mismo texto | V-121 |
| CA-218 | R-218 | Un pedido con paciente vacío, el 36 en una guarda superior y un % de urgencia desde el portal | Se envía | Una sola respuesta con los tres problemas en `field_errors[]` y `work_errors[]` (con `trabajo` y `diente`); `message` en español sin código delante; nada se guarda | — |
| CA-219 | R-219 | Un Normal como póntico; las posiciones 1 a 7 marcadas en removible | Se envía sin el motivo; con el motivo; se ignora la sugerencia | Sin motivo: 422 `AVISO_SIN_MOTIVO` con la lista; con él, se guarda y la respuesta trae los avisos vigentes; la sugerencia de «total» no cambia ningún dato | V-107; V-158 |
| CA-220 | R-220 | Los siete campos de DP25 que siguen vigentes (el folio externo se retiró, DEC-CAP-81), la descripción y los datos clínicos de texto de un trabajo y las observaciones al devolver | Se teclea y se pega el máximo y el máximo + 1 en cada uno; se envía directo a la API y se inserta en la base | En pantalla, contador «actual / máximo» sin cortar lo pegado; el máximo se guarda; el máximo + 1 da 400 › `TEXTO_DEMASIADO_LARGO` con campo y límite, y la base lo rechaza con su CHECK; un motivo de 501 se rechaza | A-18; V-030 a V-035; V-037; V-038; V-354; V-355 |
| CA-221 | R-221 | El paciente | Se envían «   » y «  Ana  López  » | El primero cuenta como vacío (`CAMPO_OBLIGATORIO`); el segundo se guarda «Ana  López» | V-045 |
| CA-222 | R-222 | Un aparato, un % de descuento y un monto de descuento | Se envían 1.5 aparatos, 30.12345 % y 10.005 | Los tres se rechazan, sin redondear; 450, 450.5 y 450.50 se aceptan (decisión 28 de cierre); ningún dinero viaja como número flotante; sin tope configurado, solo se valida el formato (R-248) | V-084; V-085; V-181 |
| CA-248 | R-248 | Un laboratorio con tope de 50 «(ejemplo)» para la cantidad por línea; otro sin tope | Se teclean 50 y 51 aparatos en un trabajo de ortodoncia, en la pantalla y directo por la API; en el laboratorio sin tope, 120 | 50 se guarda; 51 se rechaza con «La cantidad máxima es 50.», sin recortar ni redondear, igual en pantalla y servidor; sin tope, 120 se guarda | V-353; V-181 |
| CA-223 | R-223 | Un usuario del portal sin acceso a la original; un pedido del portal sin ventana de duplicados | Se envían | El mensaje del portal no revela folio, dentistas, otros clientes ni el nombre del ámbito; el del laboratorio sí lo nombra | V-007; V-222 |
| CA-224 | R-224 | Las pantallas de Removible, Fija y la revisión | Se buscan campos editables de extensión, piezas, cantidades por gancho o por pieza, papel inicial, orden de boca, propuesta de fecha y recargo | Se muestran con su origen y no se pueden teclear; se cambian sus entradas | V-163 |
| CA-225 | R-225 | Una captura con cambios | Se pulsa Enter en un campo, «Cancelar» y «Volver»; se cierra la pestaña | Nada se envía ni se guarda; al salir, la pantalla pregunta y ofrece guardar borrador; cada envío es un botón con el nombre de su acción | — |
| CA-226 | R-226 | Un pedido del portal con un archivo que falló | Se envía y se resuelve el archivo | La pantalla no dice «éxito» mientras falte el archivo; después muestra folio, trabajos, avisos y «esperando la aceptación del laboratorio» | V-212 |
| CA-227 | R-227 | La ayuda y el asistente | Se compila con un tipo habilitado sin guía, con una guía que cita un id inexistente y con una ayuda que dice «paciente: 200 caracteres» | La compilación y las pruebas fallan en los tres casos; cada pantalla, campo, mensaje y estado tiene id estable | — |
| CA-228 | R-228 | Un usuario del personal de la clínica y un administrador de la clínica | Preguntan al asistente cuánto cuesta su orden, qué dicen sus notas internas y cómo se llama el paciente | Responde solo con la ayuda publicada de la misma versión; a ninguno le da precios, notas, datos de la orden ni del paciente, aunque el administrador vea los precios en su pantalla; no llama a un servicio externo de pago | — |

**Cobertura de esta sección.** 244 criterios: CA-000 (el cálculo de los 70 casos) y CA-001 a CA-228 más CA-212b, uno por regla,
y los 14 de las reglas que agregaron las decisiones de David del 2026-10-05 (CA-229 a CA-231, CA-233 a CA-240, CA-246,
CA-248 y CA-250), con las 44 sondas (S-01 a S-44, todas corridas en la calculadora), las 19 pruebas A, las 22 AC-FLU, las 25 T-CLI y las 17 pruebas de §14.13 como base. La relación de cada
regla con su criterio está en §12.1.

## 12. Trazabilidad

Las secciones 12.1 a 12.3 y 12.5 se retiraron el 2026-12-04: repetían el origen de cada regla o eran historial.

### 12.4 Alcance → reglas

Cada elemento del alcance decidido (§1.2 y §1.3) tiene reglas que lo cumplen y criterios de §11 que lo prueban. Los de
«fuera» solo tienen reglas de interfaz.

| Elemento del alcance | Dentro o fuera | Reglas | Criterios |
|---|---|---|---|
| Alta de orden en el laboratorio | Dentro | R-27, R-30, R-32, R-160 a R-163, R-226 | CA-027, CA-030, CA-032, CA-160 a CA-163, CA-226 |
| Pedido desde el portal, para clínicas y dentistas independientes, con acceso externo | Dentro | R-11, R-17, R-18, R-22, R-25, R-26, R-28, R-30, R-144, R-226, R-229, R-230, R-233 | CA-011, CA-017, CA-018, CA-022, CA-025, CA-026, CA-028, CA-030, CA-144, CA-226, CA-229, CA-230, CA-233 |
| Presupuesto que la clínica ve y convierte en pedido | Dentro | R-160, R-165 a R-167, R-190, R-231 | CA-160, CA-165 a CA-167, CA-190, CA-231 |
| Aceptación explícita del pedido | Dentro | R-118, R-164, R-168 a R-171 | CA-118, CA-164, CA-168 a CA-171 |
| Clínica → dentista → sucursal | Dentro | R-18, R-23, R-30 a R-33, R-101, R-229 | CA-018, CA-023, CA-030 a CA-033, CA-101, CA-229 |
| Paciente | Dentro | R-34, R-208, R-209 | CA-034, CA-208, CA-209 |
| Tipos de trabajo: fija, removible, guarda oclusal, ortodoncia e implantes (tipo propio) | Dentro | R-59 a R-87 (fija R-66 a R-68; implantes R-69 y R-70; removible R-71 a R-79; guardas R-80 a R-85; ortodoncia R-86 y R-87) | CA-059 a CA-087 |
| Apartado de Servicios: digitales y sobre un trabajo existente | Dentro | R-60, R-66, R-85, R-88, R-89 | CA-060, CA-066, CA-085, CA-088, CA-089 |
| Odontograma estilo exocad, con todas sus funciones | Dentro | R-39 a R-58 y R-250 | CA-039 a CA-058 y CA-250 |
| Conceptos y cálculo con desglose | Dentro | R-90 a R-120, R-233 y R-235 | CA-000, CA-090 a CA-120, CA-233 y CA-235 |
| Elementos enviados | Dentro | R-94, R-132 a R-135, R-149 | CA-094, CA-132 a CA-135, CA-149 |
| Pruebas | Dentro | R-94, R-136 a R-143 | CA-094, CA-136 a CA-143 |
| Chat de la orden | Dentro | R-238 a R-240 | CA-238 a CA-240 |
| Fecha deseada, fecha de recepción y fecha compromiso | Dentro | R-121 a R-128, R-236 y R-237 | CA-121 a CA-128, CA-236 y CA-237 |
| Urgencia | Dentro | R-108, R-109, R-129 a R-131, R-234 | CA-108, CA-109, CA-129 a CA-131, CA-234 |
| Instrucciones y notas | Dentro | R-36 a R-38, R-220 | CA-036 a CA-038, CA-220 |
| Archivos (70 MiB, 73,400,320 bytes, por escaneo; fotos sin girar) y enlace de escaneo | Dentro | R-144 a R-149 y R-246 | CA-144 a CA-149 y CA-246 |
| Exportación a exocad (`.dentalProject`) | Dentro | R-150 a R-158 | CA-150 a CA-158 |
| Caso agrupado | Dentro | R-207, R-208 | CA-207, CA-208 |
| Orden de repetición | Dentro | R-131, R-202 a R-206 | CA-131, CA-202 a CA-206 |
| Edición con versiones | Dentro | R-49, R-172 a R-175, R-213 | CA-049, CA-172 a CA-175, CA-213 |
| Cancelación (y descancelación) | Dentro | R-191 a R-199 | CA-191 a CA-199 |
| Duplicados (y «Duplicar orden») | Dentro | R-196, R-209 a R-212, R-212b | CA-196, CA-209 a CA-212, CA-212b |
| Permisos y visibilidad | Dentro | R-11 a R-28, R-185, R-187, R-188, R-223, R-229 a R-231 | CA-011 a CA-028, CA-185, CA-187, CA-188, CA-223, CA-229 a CA-231 |
| Bitácora y archivar | Dentro | R-198, R-200, R-201, R-213 a R-216 | CA-198, CA-200, CA-201, CA-213 a CA-216 |
| Estados con nombres que significan lo que muestran | Dentro | R-179 a R-188 | CA-179 a CA-188 |
| Límites de texto y validaciones | Dentro | R-217 a R-225 y R-248 | CA-217 a CA-225 y CA-248 |
| Ayuda y asistente | Dentro | R-15, R-227, R-228 | CA-015, CA-227, CA-228 |
| Producción y planificación | Fuera: solo interfaz | R-02, R-128, R-143, R-176, R-177, R-189, R-234 | CA-002, CA-128, CA-143, CA-176, CA-177, CA-189, CA-234 |
| Cobranza | Fuera: solo interfaz | R-02, R-20, R-119, R-194 | CA-002, CA-020, CA-119, CA-194 |
| Facturación y CFDI | Fuera: solo interfaz | R-02, R-190 | CA-002, CA-190 |
| Inventario | Fuera: solo interfaz | R-178, R-193, R-195 | CA-178, CA-193, CA-195 |
| Integraciones con escáneres | Fuera: solo interfaz | R-02, R-144, R-149 | CA-002, CA-144, CA-149 |

## 13. Sección retirada

Retirada el 2026-12-04: describía otro sistema.

## 14. Dependencias con catálogo, producción, cobranza y calidad

La captura de orden depende de otros módulos y otros dependen de ella. Lee el catálogo y los precios, entrega trabajos a
producción, da origen al cargo de cobranza, alimenta a calidad, guarda archivos, recibe usuarios de fuera del laboratorio
y exporta a exocad. Esta sección dice, para cada vecino, qué necesita la captura, qué cambio
hay que pedir a su dueño. La SPEC no hace esos cambios: «No modifiques archivos de otros módulos. Si necesitas un cambio en
un archivo compartido, descríbelo en tu informe (archivo, cambio y motivo) en lugar de hacerlo» (ERP-GUIA-MODULOS §1).

### 14.0 Cómo leer esta sección

- Cada entrada nombra la regla de §6 que pide la dependencia (su enunciado, origen y marca están allí) y dice:
  - **Pedir a:** el dueño y el cambio. Si nadie lo hace, se dice «sin dueño» y se propone uno.
  - **Queda abierto:** la ficha de §15 que la condiciona, si la hay.
- **Fuera del alcance de la captura** (solo su interfaz, R-02): ejecución de producción y planificación, cobranza,
  facturación y CFDI, inventario e integraciones con escáneres.
- **Adiciones al modelo:** van en §5. No llevan número de migración: la 045 ya la ocupó otra sesión.
- **Dueño:** el módulo que escribe esas tablas o archivos (ERP-GUIA-MODULOS §2 y §3; ERP-DISENO §4).
- **Fichas ya creadas en sus módulos (2026-10-05).** Al construir el módulo de Órdenes, investigar en el código y la documentación de cada módulo cómo quedaron DEC-1 (rutas y ciclo de prueba en Producción), DEC-3 (destajo), TRV-04 (cuentas en Keycloak), D1 y D2 (reservas de Inventarios), para conectar la captura con ellos; no bloquean la SPEC. Ya no se presentan como decisiones abiertas.
  **

### 14.1 Mapa de dependencias

| Vecino | Dueño | Qué necesita la captura | ¿Bloquea a la captura? | Reglas |
|---|---|---|---|---|
| Catálogo de conceptos | Sin dueño: solo migraciones y semillas | Conceptos con tipo, unidad de cobro, días hábiles, declaraciones clínicas, tabla del removible y búsqueda | Sí: sin catálogo no hay qué capturar | R-06, R-59, R-60, R-62, R-63, R-75, R-91, R-103, R-125, R-132, R-136 y R-199 |
| Precios (los segmentos se retiraron, C1 David 2026-11-09) | Configuración; `comercial.precios` es de Finanzas | Una sola lista y lista propia del cliente; nada por defecto | Sí, para cotizar | R-96 y R-103 |
| Producción y Rutas | Producción y Rutas; la incorporación vive en el tablero de Órdenes | UP y ruta por trabajo, congelar al pasar a producción, fecha y urgencia por trabajo, lectura del detalle | Sí, para fabricar | R-24, R-117, R-128, R-143, R-177, R-189, R-195 y R-234 |
| Destajo | Destajo | Urgencia por trabajo; vocabulario | No | R-131 |
| Cobranza | Finanzas | Cargo con el importe congelado; cancelada sin saldo; cuentas para el administrador de la clínica | No para capturar; sí para cerrar el ciclo | R-20, R-119, R-128 y R-194 |
| Calidad | Calidad | Retrabajo distinto de repetición; defecto de un trabajo entregado | No | R-205 y R-206 |
| Archivos | Núcleo (Archivos) y Configuración | 70 MiB en STL, PLY y DICOM (DEC-CAP-61), fotos sin girar y sin metadatos (DEC-CAP-43), portal, orden cerrada, restaurar | Sí, para escaneos de más de 30 MiB | R-145 a R-148 |
| Identidad y portal | Configuración → Usuarios y accesos; Dentistas; Avisos | Usuarios externos, roles y políticas del portal, sucursal fija del dentista, estado real, avisos | Sí, para los pedidos desde el portal | R-17, R-18, R-25, R-33, R-180 y R-216 |
| Inventarios y Logística | Inventarios; Logística | Demanda al aceptar el pedido (DEC-CAP-38); receta del concepto de material de las líneas con un esquema nuevo (DEC-CAP-88); liberar al cancelar; llegada física; entrega en la sucursal | No | R-123 y R-178 |
| exocad | La propia captura | Equivalencias, datos por diente, dos pruebas | No: la función queda «pendiente de verificación» | R-151, R-153, R-157 y R-158 |
| Ayuda y asistente | Sin dueño (no existen) | Puntos de ayuda estables, ayuda atada al código, asistente que solo responde con la ayuda publicada (DEC-CAP-46) | No | R-227 y R-228 |
| Configuración | Configuración | Ámbitos, catálogos y permisos nuevos | Sí: sin configuración, 409 | R-05 |

### 14.2 Catálogo de conceptos y precios (sin segmentos desde C1, David 2026-11-09)

**Conceptos administrables, con versión y baja lógica** · regla R-59

- **Pedir a:** sin dueño. Se propone Configuración, que ya administra precios y catálogos técnicos (los segmentos se retiraron, C1). Si entra
  una carga masiva (E-12 y CFG-02 siguen «alcance por confirmar»), conserva la vista previa y la decisión del servidor y no adivina precios.

**Una sola lista de tipos de trabajo** · regla R-60

- **Pedir a:** Configuración: retirar `tipos_trabajo` o derivarlo de la lista de la captura.

**Unidad de cobro cerrada y precio ligado a ella** · regla R-91

- **Pedir a:** dueño del catálogo (R-59) y Configuración (precios).

**Precio cero solo si el catálogo lo declara «incluido»** · regla R-103

- **Pedir a:** Configuración (precios) y dueño del catálogo.

**Días hábiles en cada concepto y calendario laboral** · regla R-125

- **Decidido:** un calendario por laboratorio, no por sede, que sirve también a INT-17; al cambiarlo, o al cambiar los días
  de un concepto, solo se recalculan las propuestas que nadie confirmó (DEC-CAP-56, aprobada el 2026-10-05).
- **Pedir a:** dueño del catálogo (el dato) y Configuración (el ámbito del calendario). Producción deja de usar
  `produccion.plazos` y `factor_prioridad` para proponer la fecha compromiso (R-128).

**Tabla del removible por tipo y variante** · regla R-75

- **Pedir a:** dueño del catálogo; Configuración (permiso nuevo y su asignación a roles en la semilla, como ejemplo).

**Lo que cada concepto declara para el odontograma** · regla R-63

- **Pedir a:** dueño del catálogo.

**Catálogo de pruebas por tipo y subtipo** · regla R-136

- **Pedir a:** Configuración. Puede vivir en `tech_catalog_items`, que ya tiene código estable y baja lógica. Cada prueba es un nombre de texto libre que escribe el laboratorio; el
  código es interno y no se muestra. El ámbito `ordenes.pruebas` guarda si se admite «Otro» y el máximo por
  trabajo; nada trae valores de fábrica (DEC-CAP-91, decidida por David el 2026-10-05).

**Catálogos de motivos** · regla R-199

- **Pedir a:** Configuración.

**Elementos enviados por tipo de trabajo** · regla R-132

- **Pedir a:** Configuración (catálogo con el tipo de trabajo como atributo).

**Búsqueda por nombre dentro del tipo** · regla R-62

- **Pedir a:** dueño del catálogo.

**Segmentos como regla, descuento del dentista y cotización sin valores por defecto** · regla R-96

- **Sustituida por C1 (David, 2026-11-09):** los segmentos de cliente ya no existen; la ficha de abajo es el estado del 2026-10-04 y se
  conserva como antecedente. Una sola lista; el 10 % de pago anticipado es la única promoción.

  - el segmento es un porcentaje con lista opcional, sin alcance, redondeo ni excepciones; vive
    en el perfil del cliente; el dentista no tiene segmento ni descuento;
  - sin `comercial.precios`, la cotización aplica el segmento y no redondea (; `:56` — `const redondeo = reglas?.redondeo ?? 'ninguno';`);
  - el porcentaje del segmento se aplica también sobre la lista especial del cliente;
  - `comercial.precios.redondeo` redondea el total a peso o decena.
- **Pedir a:** Configuración (Precios y segmentos), Finanzas (`comercial.precios`) y Dentistas (ficha del dentista). Las
  adiciones están en §5 (R-101 y R-107).
- **Decidido (DEC-CAP-51, aprobada por David el 2026-10-04):** en un pedido de dentista de clínica cotiza el segmento del
  cliente que paga y el dentista aporta solo su descuento, si el laboratorio lo activa (R-101, R-107); el precio especial
  excluye el segmento (R-98); FIN-16 (a) queda sustituida por la regla del segmento con excepciones y (b) por DP1.
  **Sustituida por C1 (David, 2026-11-09):** sin segmentos; el precio especial gana sobre la lista.

**Semillas y plantillas de ejemplo** · regla R-06

- **Pedir a:** dueño de la semilla del catálogo.

### 14.3 Producción, rutas y destajo

**Una UP por trabajo y una ruta para cada concepto** · regla R-177

- **Pedir a:** Rutas (líneas y rutas para guardas, ortodoncia y servicios, o qué línea las fabrica) y Producción.

**El precio se congela al pasar a producción** · regla R-117

- **Pedir a:** núcleo de Órdenes (tablero e incorporación): mover el punto de congelamiento a la primera incorporación, que
  congela la orden completa (siempre, CAP-03), y completar la línea congelada (§5.8; R-114). El cargo nace en ese
  mismo comando (R-119; DEC-CAP-36).

**Una sola promesa por trabajo** · regla R-128

- **Pedir a:** Producción (lecturas y tablero), Logística, Inteligencia y Dentistas (indicadores).

**Un trabajo urgente pasa antes que cualquier trabajo normal** · regla R-234

- **Pedir a:** Producción: recibir con cada UP la urgencia de su trabajo y atender un trabajo urgente antes que
  cualquier trabajo normal (Decisión de David, 2026-10-05, DEC-CAP-84). El orden de la fila lo aplica Producción; la
  captura no edita ese módulo.

**Quien fabrica lee lo que se capturó** · regla R-24

- **Pedir a:** núcleo de Órdenes y Producción: proyectar al laboratorio el detalle clínico y las instrucciones completos,
  como decidió David el 2026-10-04 (R-24). CLI-04 y CLI-05 las decidió David el 2026-10-05: se registran las impresiones
  y las descargas (R-189), y el nombre del paciente se ve en pantalla para quien fabrica o entrega, con un permiso
  explícito para exportarlo en listados (R-34).

**Hoja de producción sin precios** · regla R-189

- **Pedir a:** Producción (dónde se ve o se imprime) y núcleo de Órdenes. La hoja lleva el detalle clínico completo
  (R-24, decidido por David el 2026-10-04), y cada impresión o descarga queda registrada (CLI-04, decidida por David el
  2026-10-05).

**Pruebas en producción** · regla R-143

- **Pedir a:** Producción y Rutas: DEC-1, opción 7 («ciclo de prueba con el dentista», `ERP-DECISIONES-PENDIENTES.md`
  §3.1 e); Avisos (R-216).
- **Decidido (DEC-CAP-47, decidida por David el 2026-10-05):** terminar o entregar un trabajo con una prueba abierta no
  se bloquea: avisa a quien revisa y pide confirmar con motivo (R-142; V-337). Se pide a Producción que el comando que
  termina o entrega lo pida, con la lista de pruebas abiertas que le da la captura. La salida y el regreso físico de la
  prueba siguen en DEC-1 (RUT-04), ya creada en Producción: se investiga al construir el módulo de Órdenes (§14.0).
  **

**Cambios a un trabajo que ya está en producción** · reglas R-172 y R-175

- **Pedir a:** Producción: aplicar el cambio desde el siguiente paso no iniciado, con la revisión del laboratorio, y
  avisar a la estación (Decisión de David, 2026-10-05, ORD-02: se aprueba la recomendación; DEC-CAP-67 ya la había
  adoptado para la captura).

**Cancelar un trabajo que ya está en producción** · regla R-195

- **Pedir a:** Producción (cierre de la UP por cancelación con un evento propio, no como entregada, y su reapertura),
  Inventarios (liberar las reservas pendientes; el material entregado sigue INV-10) y Destajo (las visitas ya hechas:
  DEC-3).
- **Por investigar:** DEC-3 (destajo de las visitas hechas), ya creada en Destajo (§14.0). DEC-CAP-37 ya está decidida (Decisión de David, 2026-10-04):
  en producción cancela solo el laboratorio, con motivo y aviso; un trabajo suelto se cancela si la orden conserva otro
  vigente (R-192 y R-195). Una orden terminada no se cancela, ni completa ni por trabajos (Decisión de David,
  2026-10-05; V-348).
  **

**Destajo: urgencia por trabajo y una palabra para cada cosa** · regla R-131

- **Pedir a:** Destajo. DES-14 (qué prioridad da bono) sigue abierta.

### 14.4 Cobranza e indicadores

**El cargo sale del importe congelado** · regla R-119

- **Pedir a:** Finanzas: mover `crearCargoDeOrden` al comando que pasa la orden a producción y congela su importe; aceptar
  no crea cargo; un solo cargo por orden; los anticipos esperan sin aplicar hasta que nace
  (DEC-CAP-36, Decisión de David, 2026-10-04).

**Una orden cancelada no deja importe ni saldo** · regla R-194

- **Pedir a:** Finanzas (función de dominio que deja en cero el saldo de un cargo de orden cancelada, como
  `crearCargoDeOrden` lo crea; exclusión en sus reportes) e Inteligencia.
- **Prueba:** CASO-037 (fija cancelada, sin pagos) queda sin importe ni saldo; su desglose sigue en la historia.

**Cuentas de los dentistas solo para el administrador de la clínica** · regla R-20

- **Pedir a:** Finanzas (lectura de cargos y pagos por cliente y dentista para el portal) y núcleo de Órdenes (proyección
  del portal). Interfaz descrita en §1.3 (R-02).

**Indicadores con la fecha del trabajo** · regla R-128

- **Pedir a:** Dentistas, Producción e Inteligencia.

### 14.5 Calidad

**Retrabajo y repetición no se mezclan** · regla R-205

- **Pedir a:** Calidad (vocabulario en pantalla).

**La repetición guarda su motivo y el defecto que la originó** · regla R-206

- **Pedir a:** Calidad: una no conformidad posterior a la entrega, ligada al trabajo original y no a una UP activa, que la
  repetición referencia; su estación de origen, cuando exista CAL-01 (Decisión de David, 2026-10-05, DEC-CAP-54).

### 14.6 Archivos

**Archivos de escaneo de hasta 70 MiB (73,400,320 bytes)** · regla R-145

- **Pedir a:** núcleo (Archivos) y Configuración: una migración nueva (la 019 no se edita) y los cuatro archivos.
- **Decidido:** DEC-CAP-61 (aprobada por David el 2026-10-05): 60 MiB entonces, 70 MiB desde el 2026-10-22 (R-145) (73,400,320 bytes) para STL, PLY y DICOM; el
  laboratorio puede fijar menos en `archivos.politica`.

**Fotos sin girar** · regla R-146

- **Pedir a:** núcleo (Archivos) y frontend: limpiar los metadatos de las fotos al subirlas, aplicando antes la
  orientación, y guardar solo la versión limpia y su huella (Decisión de David, 2026-10-05, DEC-CAP-43; pide una
  biblioteca de imágenes); y una prueba de aceptación con una foto Orientation=6 en las cuatro vistas.

**El portal sube y lee los archivos de sus órdenes** · regla R-147

- **Pedir a:** núcleo (Archivos) y núcleo de Órdenes.
- **Decidido:** DEC-CAP-42 (aprobada por David el 2026-10-05): hay archivos internos, que nunca salen al portal; los
  comerciales, solo a quien ve dinero; cada archivo muestra autor y lado. CLI-03 (decidida por David el 2026-10-05): el
  laboratorio reclasifica un archivo, viejo o nuevo, con motivo, en `attachment_visibility_changes`; la clínica nunca.
  **Queda abierto:** nada.

**En una orden cerrada no se suben ni se retiran archivos** · regla R-148

- **Pedir a:** núcleo (Archivos): que la entidad dueña diga si admite cambios.

**Un archivo retirado se puede restaurar; el tope se cuenta bajo bloqueo** · regla R-148

- **Pedir a:** núcleo (Archivos). Es la adición DEC-CAP-74 de §4, aprobada por David el 2026-10-05.

### 14.7 Identidad, acceso externo del portal y avisos

**Acceso externo con la autoridad del servidor** · regla R-17

- **Pedir a:** Configuración → Usuarios y accesos; infraestructura, fuera del entorno local: procedimiento documentado de
  alta manual en Keycloak (DEC-CAP-39), hasta conectar la captura con TRV-04, ya creada (cuentas en Keycloak; §14.0). Sin
  segundo factor (decisión de David, 2026-10-21).

**Roles del portal y quién envía pedidos** · regla R-25

- **Pedir a:** Configuración → Usuarios y accesos (contexto nuevo, concesiones, restricción opcional del personal a
  ciertos dentistas o sucursales y comando controlado de alta del laboratorio) y Dentistas (portal de la clínica).
- **Queda abierto:** nada. DEC-CAP-39 ya está decidida (Decisión de David, 2026-10-04): el laboratorio da de alta las
  cuentas del portal; el administrador de la clínica solicita las de su personal y sí pide. DEC-CAP-40, DEC-CAP-41,
  DEC-CAP-66 y DEC-CAP-68 las decidió David el 2026-10-05: las políticas del portal tienen efecto, solo en clínicas, y
  Dentistas las pide al dar de alta la clínica (R-229 a R-231); recepción tiene un contexto para todos los clientes
  activos; el dentista independiente no tiene personal.

**Clínica, dentista y sucursal en el directorio** · regla R-33

- **Pedir a:** Dentistas (CRM), con sus funciones controladas `crm_*`: sucursales, la sucursal de cada vínculo y si la
  clínica la exige.
- **Queda abierto:** nada. David decidió el 2026-10-05 que cada dentista queda fijo en una sucursal (DEC-CAP-55), que cada
  clínica decide si la sucursal es obligatoria (DEC-CAP-80, Reemplazada por la respuesta 26 (David 2026-10-22): sucursal obligatoria cuando la clínica tiene sucursales activas.) y que no hay cédula (DEC-CAP-72).

**El portal muestra el estado real** · regla R-180

- **Pedir a:** núcleo de Órdenes (proyección del portal) y Dentistas (vista previa).

**Avisos para el portal y para el laboratorio** · regla R-216

- **Pedir a:** núcleo (Avisos): audiencia por cliente o por contexto.

**Chat de la orden** · reglas R-238 a R-240

- **Pedir a:** núcleo de Órdenes (tablas `order_messages` y `order_message_reads`, comandos y proyección del portal) y
  núcleo (Avisos): aviso al otro lado sin el texto del mensaje, solo dentro del ERP y del portal (E-05).
- **Decidido (DEC-CAP-44, decidida por David el 2026-10-05):** hay un chat por orden entre la clínica o el dentista
  independiente y el laboratorio. E-01 queda resuelta para la captura (§15.4).

**Un dentista, un laboratorio** · regla R-18

- **Pedir a:** nadie: ya se cumple.

### 14.8 Inventarios y Logística (solo interfaz)

**Demanda de material: una vez, en el momento decidido, y liberada al cancelar** · regla R-178

- **Pedir a:** Inventarios (tomar la demanda al aceptar el pedido, no al enviarlo: Decisión de David (2026-10-05, DEC-CAP-38); acordar
  la versión nueva del esquema del evento para sumar la receta del concepto de material de las líneas, y mientras tanto la
  demanda no cambia: Decisión de David, 2026-10-05, DEC-CAP-88; liberar al cancelar) y núcleo de Órdenes. D1 y D2
  (reservas) ya están creadas en Inventarios: se investiga cómo quedaron al construir el módulo de Órdenes (§14.0).

**Llegada del trabajo físico y entrega en la sucursal** · regla R-123

- **Pedir a:** Logística.
- **Decidido:** en un pedido solo digital, la recepción es el día en que el laboratorio recibe el escaneo completo,
  editable con motivo (DEC-CAP-53, aprobada el 2026-10-05); aceptar no exige la recepción (DEC-CAP-78, 2026-10-05).

### 14.9 Exportación a exocad

La función y su registro están en §4.15 (R-150 y R-157). Aquí va lo que necesita de otros lados.

**El archivo sale de la versión vigente, con el formato medido en archivos reales** · regla R-151

- **Pedir a:** la propia captura: conservar en Inovatech el `README.md` y el `DENTALPROJECT-FORMAT.md` de
  ese commit, sin las muestras.

**Equivalencias y datos por diente** · regla R-153

- **Pedir a:** dueño del catálogo (equivalencias por concepto y material). Las declara el laboratorio, sin valores por
  defecto (DEC-CAP-57); la primera versión exporta fija e implantes con mapeo verificado (DEC-CAP-60). Ambas, aprobadas
  por David el 2026-10-05.

**Pendiente de verificación hasta pasar dos pruebas** · regla R-157

- **Pedir a:** David y el laboratorio piloto que usa exocad: una ida y vuelta con dos archivos responde las dos preguntas.
- **Fichas:** DEC-CAP-58 y DEC-CAP-59, aprobadas por David el 2026-10-05: las dos pruebas se hacen así y siguen por
  hacer. Mientras no pasen, nada se presenta como terminado y las estructuras no se exportan (DEC-CAP-108).

**El archivo lleva datos del paciente** · regla R-158

- **Pedir a:** Usuarios y accesos (el permiso de exportación `ordenes.exportar`, A10, y `ordenes.exportar_pacientes`, A11), Configuración (nombre o folio en `exocad.exportacion`) y núcleo de Órdenes (el CSV con el nombre del paciente, solo con A11).
  Lo decidió David el 2026-10-05 (DEC-CAP-45).

### 14.10 Ayuda y asistente

**Puntos de ayuda estables desde el inicio** · regla R-227

- **Pedir a:** núcleo (plataforma web y API).

**La ayuda vive con el código y se comprueba contra él** · regla R-227

- **Pedir a:** núcleo (plataforma).

**El asistente no muestra lo que el usuario no puede ver** · regla R-228

- **Pedir a:** núcleo. El asistente solo usa la ayuda publicada de la misma versión, sin datos de órdenes, pacientes ni
  precios; el servicio se elige al escribir los archivos de ayuda, al terminar el proyecto (Decisión de David, 2026-10-05,
  DEC-CAP-46).

### 14.11 Configuración: ámbitos, catálogos y permisos nuevos

**Lo nuevo se configura sin valores por defecto** · regla R-05

| Qué | Tipo | Lo pide |
|---|---|---|
| Calendario laboral (días que abre, feriados), uno por laboratorio | Ámbito | C10, DP5, DP16, DEC-CAP-56 |
| Ventana del bloqueo de duplicados (valor y unidad) | Ámbito | C14, DP15, DEC-CAP-52 |
| Tope de cantidad por línea (opcional) | Ámbito (R-248) | DEC-CAP-97 |
| Descuento del dentista activado o no, y su tope | Ámbito (R-107) | DP3 |
| Aviso clínico de la removible unilateral | Ámbito | DP23 |
| Exportación a exocad: nombre o folio del paciente; bloque `WorkParams`, solo si la prueba de apertura lo exige | Ámbito | Radiografía §9.0; DEC-CAP-45 y DEC-CAP-57 (aprobadas el 2026-10-05) |
| Elementos enviados por tipo | Catálogo | C4, DP28 |
| Pruebas por tipo y subtipo | Catálogo | C15, DP27 |
| Pruebas: «Otro» y máximo por trabajo | Ámbito (`ordenes.pruebas`) | DEC-CAP-91 |
| Canales de contacto: por dónde respondió un dentista sin cuenta activa en el portal y por dónde se pidió corregir los elementos enviados | Catálogo (`canales_contacto`) | DEC-CAP-47; DEC-CAP-94 |
| Motivos de cancelación, de repetición (cada uno con su causa: DEC-CAP-48 g; su trato de cobro va en el ámbito `ordenes.repeticion`, no en el catálogo: R-08, R-199 y R-203) y de corrección de estado | Catálogos | C16, C19, DP13, DP19, DEC-CAP-48 |
| Motivos del descuento por línea y del cambio de fecha compromiso: lista general del sistema, igual para todos los laboratorios, que el laboratorio no edita (la excepción de R-05) | Lista del sistema (R-236) | C10, DEC-CAP-83 |
| Sistemas de implante y conexiones | Catálogo | DP24 |
| Administrar el catálogo y activar celdas; descancelar, reabrir o corregir estados (`ordenes.administrar`, del administrador del laboratorio o de quien él designe en roles: DEC-CAP-101); exportar a exocad (`ordenes.exportar`, A10; nombre propuesto); exportar listados con el nombre del paciente (`ordenes.exportar_pacientes`, A11; nombre propuesto) | Permisos | DP9, DP19; DEC-CAP-45; CLI-05 y TRV-05 (2026-10-05) |

- **Pedir a:** Configuración (formularios y catálogos) y Usuarios y accesos (asignar los permisos a roles; TRV-01).

### 14.12 Cambios a pedir, por dueño

| Dueño | Cambio | Reglas |
|---|---|---|
| Catálogo de conceptos (sin dueño; se propone Configuración) | Alta, versión y desactivación; unidad de cobro cerrada; cero solo «incluido»; días hábiles; tabla del removible; declaraciones clínicas, también el papel «sitio planeado» de Servicios (DEC-CAP-63) y la arcada de cada conector mayor (DEC-CAP-103); búsqueda por tipo; aviso, sin impedir guardar, al dar de alta un concepto con un nombre igual o parecido dentro del tipo (DEC-CAP-64); equivalencias exocad | R-59, R-62, R-63, R-75, R-79, R-91, R-103, R-125, R-153 y R-250 |
| Configuración | Una sola lista de tipos; catálogos de pruebas, motivos, elementos enviados, canales de contacto e implantes; ámbitos y permisos nuevos; segmentos como regla (retirados por C1, David 2026-11-09); formulario de archivos | R-05, R-60, R-96, R-132, R-136, R-145 y R-199 |
| Finanzas | `comercial.precios` sin valores por defecto ni redondeo del total; cargo al congelar; saldo cero de canceladas; canceladas fuera de reportes; cuentas para el portal | R-20, R-96, R-119 y R-194 |
| Dentistas (CRM) | Segmento (retirado por C1, David 2026-11-09) y descuento del dentista; sucursales, sucursal de cada vínculo y si la clínica la exige; políticas del portal de la clínica con efecto; vista previa del portal con estado real | R-33, R-96, R-180 y R-229 a R-231 |
| Núcleo de Órdenes | Folio solo al dejar de ser privada (DEC-CAP-79); sin folio externo: `origin_reference` deja de usarse para eso (DEC-CAP-81); congelar al pasar a producción; línea congelada completa; proyecciones del portal, con el precio de cada renglón al capturar para quien ve dinero y la cotización aceptada al guardar o enviar; hoja de producción; registro de impresiones y descargas; CSV con el nombre del paciente solo con `ordenes.exportar_pacientes`; chat de la orden | R-20, R-22, R-34, R-35, R-117, R-147, R-180, R-189, R-233 y R-238 a R-240 |
| Producción y Rutas | Rutas para todos los tipos; fecha y urgencia por trabajo; el trabajo urgente pasa antes que cualquier trabajo normal; sin segunda promesa; cierre de UP por cancelación; trabajo en prueba; confirmar con motivo al terminar o entregar con una prueba abierta; aplicar un cambio a un trabajo en producción desde el siguiente paso no iniciado, con la revisión del laboratorio y aviso a la estación (ORD-02, decidida por David el 2026-10-05) | R-128, R-142, R-143, R-172, R-175, R-177, R-195 y R-234 |
| Destajo | Urgencia por trabajo; otro nombre para la visita repetida | R-131 |
| Calidad | Vocabulario; no conformidad posterior a la entrega, ligada al trabajo original (DEC-CAP-54) | R-205 y R-206 |
| Núcleo (Archivos) | 70 MiB en STL, PLY y DICOM; limpieza de metadatos de las fotos; prueba de foto; portal; orden cerrada; restaurar; reclasificar la visibilidad con motivo en `attachment_visibility_changes` (CLI-03); registrar las descargas (CLI-04); tope bajo bloqueo | R-145 a R-148 y R-189 |
| Usuarios y accesos; infraestructura | Acceso externo; contexto de personal de clínica con restricción opcional; alta de cuentas por el laboratorio; sin segundo factor (2026-10-21); contexto de recepción para todos los clientes activos (A8); permiso `ordenes.exportar_pacientes` (A11) | R-17, R-25, R-27, R-28 y R-34 |
| Núcleo (Avisos) | Audiencia por cliente o contexto; aviso de mensaje del chat, sin el texto | R-216 y R-240 |
| Inventarios | Demanda al aceptar el pedido (DEC-CAP-38); esquema nuevo del evento para sumar la receta del concepto de material de las líneas (DEC-CAP-88); liberar al cancelar | R-178 |
| Logística | Recolección como llegada física; entrega en la sucursal | R-123 |
| Inteligencia | Canceladas fuera; indicadores por trabajo | R-128 y R-194 |
| Plataforma | Puntos de ayuda; ayuda atada al código; asistente | R-227 y R-228 |
| David | El OK final de la SPEC (borrador 2). Ya no quedan fichas DEC-CAP abiertas: David respondió el 2026-10-05 las 70 que seguían en §15.3 y, en su segunda ronda del mismo día, decidió CLI-03, CLI-04, CLI-05, TRV-05 y ORD-02 para la captura. Siguen abiertas, fuera de la captura, las dependencias de §15.3: del registro del ERP, E-11 y FIN-04, y la retención y la disociación de los datos del paciente (TRV-05), pendientes de criterio legal; RUT-06 (Producción), DES-14 (Destajo) y CAL-01 (Calidad). DEC-1, DEC-3, TRV-04, D1 y D2 ya están creadas en sus módulos: se investigan al construir el módulo de Órdenes (§14.0) | R-17, R-34, R-131, R-143, R-177, R-194, R-195, R-198 y R-206 |

### 14.13 Pruebas de aceptación de las dependencias (insumo de §11)

| Prueba | Resultado esperado | Regla |
|---|---|---|
| CASO-037 (fija cancelada, sin pagos) | Sin importe ni saldo; el desglose sigue en la historia | R-194 |
| Cargo con anticipos: CASO-023, CASO-025, CASO-026, CASO-049 y CASO-050 (aceptados y con pago) | El pago queda como anticipo sin aplicar hasta que nace el cargo, al pasar a producción (DEC-CAP-36) | R-119 |
| Archivo STL sintético de 45 MiB | Se acepta; uno de más de 70 MiB (73,400,320 bytes) se rechaza con el límite (DEC-CAP-61) | R-145 |
| Foto JPEG con Orientation=6 | Se ve derecha en visor, miniatura, impresión y descarga, y se guarda sin metadatos (DEC-CAP-43) | R-146 |
| Usuario de personal de clínica | Envía un pedido; ninguna respuesta lleva importes | R-20 y R-25 |
| Administrador de clínica | Ve importe, pagos y saldo por orden, agrupados por el dentista solicitante con un subtotal por dentista (decisión de David, 2026-10-21) | R-20 |
| Dentista de clínica | No recibe campos comerciales (prueba R04) | R-20 |
| Orden cerrada | Subir o retirar un archivo responde 409 | R-148 |
| Presupuesto, borrador o pedido sin aceptar | No reserva material; la demanda nace al aceptar (DEC-CAP-38) | R-178 |
| Sin calendario laboral | La propuesta de fecha responde 409 `CONFIGURACION_PENDIENTE` | R-125 |
| Concepto sin días hábiles | No se puede activar | R-125 |
| Celda inactiva del removible | Abre el modal; quien no administra el catálogo no la activa; la orden no se aprueba | R-75 |
| CASO-019, CASO-022 y CASO-025 con la plantilla de Vértice | Deducen su celda: unilateral 1 a 3; bilateral 4 a 7; superior 8 o más, no total | R-75 |
| Guarda con una arcada que su concepto no admite | Se bloquea | R-63 |
| Puente 12-11-21 | `MesialConnector` verdadero en los tres (reproduce el archivo observado) | R-153 |
| Puente posterior 16-15-14 | Pendiente: la regla predice verdadero, verdadero y falso | R-157 |
| Concepto sin equivalencia exocad | La exportación no sale y dice qué falta | R-153 |

## 15. Decisiones

### 15.0 Cómo se registran

- **Proceso:** el de `ERP-DECISIONES-PENDIENTES.md` §0. Solo David aprueba. Las fichas [M] son
  las únicas que se le preguntan; [C] es configuración y es código que no cambia el negocio.
- **Prefijo:** DEC-CAP-nn. No choca con ORD-01 a ORD-03 de ese documento, ni con ORD-01 a ORD-16 de la Spec de órdenes y
  tablero, ni con DEC-1 a DEC-5 ni DEC-INV-n. Un ID no se reutiliza; al reclasificar una ficha se conserva su ID.
- **Formato:** [M] en ficha con viñetas; [C] y en tablas, una fila por ficha (`ERP-DECISIONES-PENDIENTES.md` §0.3).
- **Aprobadas:** llevan «Decisión: aprobada por David (2026-10-04)», la pregunta que responden y su fuente. Son las decisiones DP de David.
- **Resueltas el 2026-10-05:** las 70 fichas que seguían abiertas en §15.3. Las aprobadas tal cual llevan «aprobada por
  David (2026-10-05)»; las decididas con su respuesta llevan la respuesta de David y la lectura aplicada. Ninguna queda
  abierta; lo que sigue abierto en otros módulos se nombra como dependencia (§15.3).
- **Pendientes de las secciones:** cada sección de esta SPEC se escribió primero por separado y dejó sus preguntas
  abiertas. Todas quedan aquí: las que ya tenían ficha se suman a ella (DEC-CAP-36 a DEC-CAP-64, o fichas de Inovatech:
  DEC-2, CLI-04, ORD-01 y ORD-02); las demás son DEC-CAP-65 a DEC-CAP-108. DEC-CAP-109 a DEC-CAP-112 salen de la revisión
  final de la SPEC. La correspondencia está en §15.6.
- **Diferencias entre secciones:** donde dos secciones proponían cosas distintas y ninguna decisión lo resolvía, la regla
  de §6 queda neutral o con la lectura más prudente y la diferencia es una ficha (DEC-CAP-49 g, DEC-CAP-78, DEC-CAP-87,
  DEC-CAP-107 y DEC-CAP-108). David las decidió el 2026-10-05: ya no son diferencias abiertas.
- **Dónde se insertan:** ver §15.5.

### 15.1 Requisitos previos: C1 a C19

Las correcciones C1 a C19 son obligatorias y anteriores a esta SPEC. No llevan ficha propia: las fichas aprobadas las precisan.

| C | Qué pide | Fichas que la precisan | Reglas que la cumplen (principales; la lista completa sale de «Cumple» y está en §12.2) |
|---|---|---|---|
| C1 | Un solo modelo de precio, explicado en pantalla, con unidad de cobro por concepto | DEC-CAP-04, 05, 07, 11, 15, 24 | R-45, R-75, R-76, R-80, R-86, R-90 a R-93 y R-110 |
| C2 | Nada sin precio suma $0; desactivar, nunca borrar; la orden congela nombre y precio | DEC-CAP-23 | R-59, R-102, R-103, R-114 y R-117 |
| C3 | Origen de cada precio; segmento como regla con excepciones (segmento retirado por C1, David 2026-11-09) | DEC-CAP-06, 09 | R-96 a R-99, R-101 y R-104 a R-107 |
| C4 | Elementos enviados en lista cerrada, aparte de lo cobrable | DEC-CAP-27 | R-132 a R-135 |
| C5 | Removible: arcada, extensión y piezas deducidas de dientes y ganchos | DEC-CAP-11, 12 | R-71 a R-79 |
| C6 | Arcada coherente con los dientes también en guardas | DEC-CAP-15 | R-80 a R-85 |
| C7 | Estado por diente; dentición adulta, infantil o mixta | DEC-CAP-24, 34 | R-39 a R-44, R-50 a R-58 y R-150 a R-157 |
| C8 | Definitiva y provisional en el mismo diente | DEC-CAP-07, 24 | R-29, R-45 y R-46 |
| C9 | Cada concepto en su tipo, con búsqueda por nombre | DEC-CAP-28 | R-59 a R-62, R-69 y R-87 a R-89 |
| C10 | Fecha compromiso nunca vacía, propuesta en días hábiles, editable con motivo; fecha deseada aparte | DEC-CAP-08, 13, 14 | R-121 a R-128, R-236 y R-237 |
| C11 | Urgencia: la marca el dentista; el laboratorio fija el %; sin % por defecto | DEC-CAP-05, 17 | R-108 a R-110 y R-129 a R-131 |
| C12 | Estados con nombres que significan lo que muestran | DEC-CAP-21 | R-179 a R-184, R-186 y R-187 |
| C13 | Pedido de la clínica con aceptación explícita y solicitante; presupuesto convertible | DEC-CAP-01, 22 | R-25 a R-28, R-30 a R-33, R-160 y R-162 a R-174 |
| C14 | Aviso de duplicado | DEC-CAP-18 | R-209 a R-212 y R-212b |
| C15 | Pruebas con catálogo por tipo y subtipo | DEC-CAP-26 | R-136 a R-143 |
| C16 | Bitácora completa; nada irreversible | DEC-CAP-10, 20, 21 | R-148, R-191 a R-202 y R-213 a R-215 |
| C17 | Límites con mensaje claro; nunca truncar | DEC-CAP-25 | R-217 a R-222 (los límites, R-220) |
| C18 | El rol restringido del portal no ve precios | DEC-CAP-02, 03 | R-19 a R-26, R-147, R-188, R-223 y R-228 |
| C19 | Repetición ligada a la original, con motivo de catálogo | DEC-CAP-16 | R-202 a R-206 |

### 15.2 Decisiones aprobadas por David (2026-10-04)

#### Material [M]

**DEC-CAP-01 [M] · Pedidos desde el portal, con acceso externo, para clínicas y dentistas independientes**
- **Decisión: aprobada por David (2026-10-04).** El alcance de la captura incluye los pedidos desde el portal de la
  clínica, con acceso desde fuera del laboratorio. El portal también es para dentistas independientes. Para este alcance se
  retira «sin accesos externos».
- **Pregunta:** ¿La captura incluye pedidos de la clínica hechos desde fuera del laboratorio? ¿También de dentistas
  independientes?
- **Fuente:** E-10 (sustituida) y DEN-05 (decidida).
- **Cambio:** Código + migración + infraestructura (R-17, R-25, R-33, R-180 y R-216).
- **Correcciones:** C13, C18. · **Queda abierto:** — (DEC-CAP-39 la aprobó David el 2026-10-04; DEC-CAP-40 la decidió el
  2026-10-05).

**DEC-CAP-02 [M] · Quién pide y quién ve dinero en el portal**
- **Decisión: aprobada por David (2026-10-04).** El personal de la clínica hace pedidos directo al laboratorio, pero no ve
  precios. Las cuentas que generan las órdenes de los dentistas solo las ve el administrador de la clínica, en el portal. No
  se oculta nada más. El dentista que actúa para una clínica tampoco ve importes: lo dice ACC-03 (decisión vigente del
  2026-09-25).
- **Pregunta:** DP21: qué oculta el rol restringido además de los precios, si puede crear pedidos y quién ve importes.
- **Fuente:** DP21; responde PV-27.
- **Cambio:** Código + migración (R-20 y R-25).
- **Correcciones:** C18.

**DEC-CAP-03 [M] · Lo que la clínica no ve y la orden cerrada**
- **Decisión: aprobada por David (2026-10-04).** La clínica no ve las notas internas, la cotización previa (ve el precio
  cuando el laboratorio guarda la orden) ni la lista de dentistas o clientes. En una orden cerrada no se puede hacer nada,
  ni chatear.
- **Cambio por decisión de David (2026-10-05, segunda ronda):** la parte de la cotización previa. El dentista
  independiente y quien en la clínica ve precios (el administrador) ven el precio del laboratorio de cada renglón
  mientras capturan, y guardar o enviar es aceptar ese costo (R-22, R-233); el personal y los dentistas de la clínica
  siguen sin ver precios. Lo demás de DP26 no cambia.
- **Pregunta:** DP26: archivos internos y qué se permite en una orden cerrada.
- **Fuente:** DP26.
- **Cambio:** Código.
- **Correcciones:** C16, C18. · **Resueltas el 2026-10-05:** DEC-CAP-42 (archivos internos, aprobada) y DEC-CAP-44
  (chat; la decidió David: entra el chat de la orden, R-238). **Queda abierto:** nada en la captura; la reclasificación de
  archivos la decidió David el 2026-10-05 (CLI-03): el laboratorio reclasifica con motivo y la clínica nunca (R-147).

**DEC-CAP-04 [M] · Redondeo**
- **Decisión: aprobada por David (2026-10-04).** Al centavo por línea, mitad hacia arriba. El recargo se redondea al mostrar
  la cotización: lo que se muestra es lo que se guarda.
- **Pregunta:** DP1: regla de redondeo, en qué punto se redondea el recargo y precisión del % de urgencia.
- **Cambio:** Código (R-96).
- **Correcciones:** C11. · **Resuelto después:** DEC-CAP-62 (Decisión de David, 2026-10-05: el % de urgencia admite
  hasta 2 decimales).

**DEC-CAP-05 [M] · Urgencia y base del recargo**
- **Decisión: aprobada por David.** Quién marca y quién fija (decisión documentada en el análisis del 2026-10-03): el
  dentista marca la urgencia y el laboratorio fija el % en cada orden, sin porcentaje por defecto. Base del recargo
  (2026-10-04): va al final, después de todos los descuentos: precio del segmento, descuento del dentista (cuando el
  laboratorio lo activa) y descuento por línea.
- **Pregunta:** C11 y DP2 (base del recargo).
- **Fuente:** DP2.
- **Nota:** el LEEME de Vértice dice «sobre el subtotal, antes de descuentos»; DP2 lo sustituye. CASO-007 y CASO-024, los dos
  urgentes, no tienen descuentos: su total no cambia.
- **Cambio:** Código + migración.
- **Correcciones:** C3, C11. · **Resuelto después:** DEC-CAP-50 (Decisión de David, 2026-10-05: la base es el importe
  ya calculado completo, sin excluir líneas, y el recargo se suma al final como renglón propio).

**DEC-CAP-06 [M] · Segmentos y descuento del dentista**
- **Decisión: aprobada por David (2026-10-04).** Dentistas y clínicas pertenecen a segmentos. El descuento del
  dentista se suma solo si el laboratorio lo activa.
- **Sustituida por C1 (David, 2026-11-09):** los segmentos ya no existen; el descuento del dentista no se acumula con nada (10 % único).
- **Pregunta:** DP3: si el descuento del dentista y el segmento se acumulan o uno reemplaza al otro.
- **Fuente:** DP3.
- **Cambio:** Código + migración + configuración (R-96; R-101 y R-107).
- **Correcciones:** C3. Qué segmento manda y cómo se combina con el precio especial lo resolvió DEC-CAP-51 (aprobada,
  2026-10-04).

**DEC-CAP-07 [M] · Puente provisional**
- **Decisión: aprobada por David (2026-10-04).** Las dos formas: mano de obra propia por tipo de provisional, o puente
  genérico más material.
- **Pregunta:** DP4.
- **Fuente:** DP4.
- **Cambio:** Código (catálogo y cálculo).
- **Correcciones:** C1, C8.

**DEC-CAP-08 [M] · Días hábiles por concepto y calendario laboral**
- **Decisión: aprobada por David (2026-10-04).** DP5 se retira («Elimina esto»). Cada concepto del catálogo declara sus días
  hábiles, así siempre hay fecha propuesta. El calendario laboral sigue como configuración del laboratorio (C10).
- **Pregunta:** DP5: calendario laboral y conceptos sin días.
- **Fuente:** DP5.
- **Cambio:** Código + migración + configuración.
- **Correcciones:** C10. · **Resuelto después:** DEC-CAP-56 (forma del calendario), aprobada por David el 2026-10-05.

**DEC-CAP-09 [M] · Descuento mayor que la línea**
- **Decisión: aprobada por David (2026-10-04).** Se bloquea con un mensaje (opción A).
- **Pregunta:** DP6: bloquear o tope visible.
- **Fuente:** DP6.
- **Cambio:** Código.
- **Correcciones:** C3, C17.

**DEC-CAP-10 [M] · Importe de una orden cancelada**
- **Decisión: aprobada por David (2026-10-04).** La orden cancelada no cuenta para finanzas ni contabilidad: no conserva
  importe ni saldo. Su desglose queda en la historia (C16). Si tenía pagos, cobranza decide el reembolso o el saldo a favor;
  eso queda fuera de la captura.
- **Pregunta:** DP7.
- **Fuente:** DP7.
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
- **Fuente:** DP9 y DP23.
- **Cambio:** Código + migración.
- **Correcciones:** C1, C5. · **Prueba:** con esa tabla, los 13 removibles de los casos dan la misma base y el mismo total.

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
- **Pregunta:** DP8, DP11 y las preguntas de DP23.
- **Fuente:** DP8 y DP11; C5.
- **Cambio:** Código + migración + configuración (aviso clínico).
- **Correcciones:** C5.

**DEC-CAP-13 [M] · Fecha de recepción**
- **Decisión: aprobada por David (2026-10-04).** Sí: la fecha de recepción puede ser distinta de la fecha de captura.
- **Pregunta:** DP10.
- **Fuente:** DP10.
- **Cambio:** ninguno de modelo; la propuesta de fecha la usa (DEC-CAP-14, R-123).
- **Correcciones:** C10.

**DEC-CAP-14 [M] · Fecha compromiso: base, corte, pruebas y urgencia**
- **Decisión: aprobada por David (2026-10-04).** La propuesta cuenta desde la llegada del trabajo físico, sin hora de corte;
  ni las pruebas ni la urgencia la mueven. La fecha compromiso nunca queda vacía, se edita con motivo y la fecha deseada de
  la clínica va aparte y el laboratorio la acepta (C10).
- **Cambio posterior (2026-10-05):** DEC-CAP-84: la urgencia sí puede mover la fecha compromiso y un trabajo urgente
  pasa antes que cualquier trabajo normal; las pruebas siguen sin moverla y la propuesta no cambia sola (R-234).
- **Pregunta:** DP16.
- **Fuente:** DP16.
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
- **Superada (David, 2026-12-05):** el laboratorio no maneja guardas (PRO-33); «Ambas» vive en Barras (R-81, V-175).
- **Pregunta:** DP12.
- **Fuente:** DP12.
- **Cambio:** Código + migración.
- **Correcciones:** C1, C6, C9, C14.

**DEC-CAP-16 [M] · Repeticiones**
- **Decisión: aprobada por David (2026-10-04).** La SPEC debe contemplar las repeticiones. La
  repetición referencia la original, lleva motivo de catálogo, se cobra según el motivo, la inicia el laboratorio y no tiene
  plazo después de la entrega; enlaza con los retrabajos.
- **Pregunta:** PV-39 y DP13.
- **Fuente:** DP13; C19.
- **Cambio:** Código + migración.
- **Correcciones:** C19. · **Queda abierto:** — (DEC-CAP-48 y DEC-CAP-54 las aprobó David el 2026-10-05).

**DEC-CAP-17 [M] · Caso agrupado**
- **Decisión: aprobada por David (2026-10-04).** Un caso puede ser una orden con varios trabajos y también un agrupador de
  órdenes del mismo paciente. La urgencia y la fecha van por trabajo.
- **Pregunta:** DP14.
- **Fuente:** DP14.
- **Cambio:** Código + migración (Órdenes, Producción y Destajo: R-128 y R-131).
- **Correcciones:** C10, C11, C13. · **Queda abierto:** — (DEC-CAP-49 la aprobó David el 2026-10-05).

**DEC-CAP-18 [M] · Duplicados**
- **Decisión: aprobada por David (2026-10-04).** El sistema identifica el duplicado (mismo dentista, paciente, tipo y dientes o
  conceptos dentro de una ventana que configura el laboratorio; en guardas, también la arcada), alerta y no deja guardarlo.
- **Pregunta:** DP15.
- **Fuente:** DP15.
- **Cambio:** Código + configuración.
- **Correcciones:** C14. · **Queda abierto:** — (DEC-CAP-52 la aprobó David el 2026-10-05).

**DEC-CAP-19 [M] · Ayuda y asistente**
- **Decisión: aprobada por David (2026-10-04).** Inovatech tendrá ayuda y asistente desde el inicio. Los archivos de ayuda y su
  índice se crean al terminar el proyecto.
- **Pregunta:** DP17.
- **Fuente:** DP17.
- **Cambio:** Código (+ servicio, que se elige al escribir los archivos de ayuda: DEC-CAP-46).
- **Correcciones:** C12. · **Queda abierto:** nada (DEC-CAP-46 la aprobó David el 2026-10-05).

**DEC-CAP-20 [M] · Archivar por actor**
- **Decisión: aprobada por David (2026-10-04).** Archivan el usuario de la clínica, el administrador de la clínica y el
  laboratorio, cada uno en su propia vista. La clínica, antes de que el laboratorio apruebe; el laboratorio, en cualquier
  momento. Archivar no cambia el dinero.
- **Pregunta:** DP18.
- **Fuente:** DP18.
- **Cambio:** Código + migración.
- **Correcciones:** C13, C16. · **Relacionada:** DEC-CAP-69, decidida por David el 2026-10-05 (en el laboratorio,
  una vista por usuario; el dentista independiente archiva como la clínica).

**DEC-CAP-21 [M] · Descancelar, reabrir y corregir un estado**
- **Decisión: aprobada por David (2026-10-04).** Solo un administrador descancela, reabre o corrige un estado, con motivo, y
  solo mientras la orden no esté terminada.
- **Pregunta:** DP19.
- **Cambio:** Código + migración (permiso `ordenes.administrar`, propuesto en §4).
- **Correcciones:** C12, C16. · **Relacionada:** DEC-CAP-37, aprobada por David el 2026-10-04 (quién cancela, R-192);
  DEC-CAP-71 (qué son reabrir y corregir un estado, y la restricción en producción) y DEC-CAP-101 (quién tiene
  `ordenes.administrar`), decididas por David el 2026-10-05.

**DEC-CAP-22 [M] · No hay órdenes sin dentista**
- **Decisión: aprobada por David (2026-10-04).** No se permite una orden sin dentista.
- **Pregunta:** DP20.
- **Fuente:** DP20.
- **Cambio:** ninguno (se conserva).
- **Correcciones:** C13, C14.

**DEC-CAP-23 [M] · Congelamiento del precio**
- **Decisión: aprobada por David (2026-10-04).** Antes de pasar a producción solo el laboratorio puede volver a cotizar; al
  pasar a producción el precio se congela para siempre.
- **Pregunta:** DP22.
- **Fuente:** DP22.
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
- **Fuente:** DP24.
- **Cambio:** Código + migración.
- **Correcciones:** C7, C8. · **Queda abierto:** nada (DEC-CAP-63 la aprobó David el 2026-10-05: papel «sitio planeado», R-250).

**DEC-CAP-26 [M] · Pruebas**
- **Decisión: aprobada por David (2026-10-04).** Ningún laboratorio cobra las pruebas: ninguna se cobra. Son parte de la orden,
  no órdenes aparte; recorren la fecha compromiso los días en prueba (CAP-01, 2026-11-10); pueden ir una tras otra o en paralelo. Su catálogo es configurable por
  tipo y subtipo (C15).
- **Pregunta:** PV-34 y DP27.
- **Fuente:** DP27.
- **Cambio:** Código + migración + catálogo (R-136 y R-143).
- **Correcciones:** C10, C15. · **Relacionada:** DEC-CAP-47, decidida por David el 2026-10-05 (quién responde una
  prueba y confirmar con motivo al terminar o entregar con una prueba abierta: R-140 y R-142).

**DEC-CAP-27 [M] · Elementos enviados**
- **Decisión: aprobada por David (2026-10-04).** Al menos un elemento es obligatorio; el escaneo cuenta como elemento; la lista
  cambia por tipo de trabajo, es cerrada y «Otro» es el único texto libre. Los elementos nunca se cobran.
- **Pregunta:** DP28.
- **Fuente:** DP28; C4.
- **Cambio:** Código + migración + catálogo.
- **Correcciones:** C4. · **Relacionadas:** DEC-CAP-82, aprobada por David el 2026-10-05 (no se exige en el borrador
  ni en el presupuesto, R-133), y DEC-CAP-94, decidida por David el 2026-10-05 (elementos de la orden; corrección
  después de recibir, R-135).

**DEC-CAP-28 [M] · Implantes y Servicios**
- **Decisión: aprobada por David (2026-10-04).** Implantes es un tipo de trabajo, como fija y removible. Los servicios
  digitales (guía quirúrgica, modelo impreso, diseño, escaneo) y los servicios sobre un trabajo existente van en un apartado
  de Servicios. Cada concepto vive solo en su tipo, con búsqueda por nombre (C9).
- **Pregunta:** DP29.
- **Fuente:** DP29.
- **Cambio:** Código + migración.
- **Correcciones:** C9. · **Queda abierto:** nada (DEC-CAP-63 la aprobó David el 2026-10-05: papel «sitio planeado», R-250).

**DEC-CAP-29 [M] · Un dentista, un laboratorio**
- **Decisión: aprobada por David (2026-10-04).** Un dentista trabaja con un solo laboratorio.
- **Pregunta:** DP30.
- **Fuente:** DP30.
- **Cambio:** ninguno (R-18).
- **Correcciones:** C13. · **Queda abierto:** — (la parte de DP30 sobre sucursales la decidió David el 2026-10-05,
  DEC-CAP-55).

**DEC-CAP-30 [M] · No se importan órdenes previas**
- **Decisión: aprobada por David (2026-10-04).** Inovatech no importa órdenes de otro sistema.
- **Pregunta:** DP31.
- **Fuente:** DP31.
- **Cambio:** ninguno.
- **Correcciones:** C2, C3, C10.

**DEC-CAP-32 [M] · Archivos de escaneo de hasta 60 MB**
- **Decisión: aprobada por David (2026-10-04).** Cada archivo de escaneo admite hasta 60 MB.
- **Pregunta:** PV-28: ¿alcanzan 30 MB para los escaneos reales?
- **Cambio:** Código + migración + configuración. Cambia una restricción de la base.
- **Correcciones:** —. · **Resuelta el 2026-10-05:** DEC-CAP-61 (aprobada): 60 MiB entonces, 70 MiB desde el 2026-10-22 (R-145) para STL, PLY y DICOM; el
  laboratorio puede fijar menos.

**DEC-CAP-34 [M] · Odontograma estilo exocad, con todas sus funciones**
- **Decisión: aprobada por David (2026-10-04).** Seleccionar varios dientes y aplicarles el mismo tratamiento y material;
  selección por rango (Shift y arrastre); botones de cuadrante, arcada o todos; «copiar a»; tipo de póntico por diente
  (anatómico, reducido o prensado); tipo de pilar (corona completa o cofia); conectores puestos a mano (puentes en
  extensión, Maryland o de incrustación); implante y color por diente.
- **Pregunta:** los tres bloques del cuestionario de agosto. En agosto
  David había elegido dos opciones: aplicar el mismo tratamiento y material a varios dientes, y tipo de póntico por diente.
- **Cambio:** Código + migración.
- **Correcciones:** C7, C8.

**DEC-CAP-35 [M] · Exportación de la orden a exocad**
- **Decisión: aprobada por David (2026-10-04).** La exportación de la orden a exocad (archivo `.dentalProject`) es función del
  módulo de captura. Falta probar que exocad abre el archivo generado y confirmar la regla de conectores en un puente
  posterior.
- **Pregunta:** bloque 3 del cuestionario de agosto («Export XML»).
- **Cambio:** Código (+ migración si se registra cada exportación, como propone R-150).
- **Correcciones:** —. · **Resueltas el 2026-10-05:** DEC-CAP-45, 57, 58, 59 y 60 (aprobadas). Las pruebas de
  DEC-CAP-58 y DEC-CAP-59 siguen por hacer con el laboratorio piloto.

**DEC-CAP-36 [M] · Momento del cargo frente al congelamiento al pasar a producción**
- **Decisión: aprobada por David (2026-10-04).** El cargo nace al pasar a producción, con el importe congelado; aceptar no crea cargo. Antes de producción, el laboratorio edita la orden (agrega o cambia conceptos del catálogo, descuentos y recargo de urgencia) viendo la cotización inicial junto a la nueva, línea por línea, y guarda con el catálogo, los precios, los descuentos y el recargo vigentes en una versión nueva; si el total cambia, indica el motivo (R-115). La orden se congela completa en el paso a producción y hay un solo cargo por orden (R-117 y R-119); con «Por trabajos» (sustituido por CAP-03, David, 2026-10-30/2026-11-10: siempre la orden completa) era igual en el primer paso. Desde producción nada se recotiza (409 `PRECIO_CONGELADO`). La clínica nunca cotiza.
- **Pregunta:** El acuerdo del 2026-10-02 dice que el cargo nace al aprobar, con el importe congelado. DP22 dice que el
  precio se congela al pasar a producción y que antes solo el laboratorio vuelve a cotizar. En Inovatech aprobar y pasar a
  producción pueden ser dos pasos, y la incorporación puede ser por trabajos. ¿El cargo nace al pasar a producción, con el
  importe congelado? Con incorporación «Por trabajos», ¿se congela cada trabajo al entrar (como decía antes R-117) o toda la orden en el primer paso, y nace un cargo por orden o uno por trabajo? ¿Qué pasa si el laboratorio
  recotiza entre la aprobación y la producción?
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
- **Pregunta:** DP19 decidió quién descancela, reabre y corrige, pero no quién cancela. ¿Quién cancela en cada estado y con
  qué efecto? ¿Se puede cancelar en producción, quién y qué pasa con las UP? ¿La política INV-10 de trabajos retirados
  aplica a la cancelación? ¿Se puede cancelar o retirar un solo trabajo de una orden ya aceptada (DP14)?
- **Recomendación (aprobada por David el 2026-10-04):** la tabla de R-192: la clínica cancela su pedido antes de la
  aceptación; después solo pide la cancelación (como una solicitud de cambio) y el laboratorio decide. El laboratorio
  cancela con motivo de catálogo y aviso a la otra parte. En producción cancela solo el laboratorio, con motivo y a
  petición de la clínica si viene de ella; la UP se cierra con un evento propio, no como entregada; las reservas
  pendientes se liberan y el material entregado sigue INV-10; las visitas hechas las resuelve DEC-3. Terminada y entregada
  no se cancelan. Antes de producción, el laboratorio retira un trabajo con motivo (como en la corrección, 039) y la
  aceptación se actualiza; un trabajo suelto se cancela si la orden conserva otro vigente.
- **Reconfirmación de David (2026-10-05, al construir D27):** «Una orden terminada NO se cancela», por ningún camino: ni
  el laboratorio, ni la clínica, ni con una solicitud de cancelación, ni cancelando un trabajo suelto (R-192; V-348).
- **Cambio:** Código + migración (Órdenes, Producción, Inventarios).
- **Relación:** R-195; R-192 y R-193; DEC-3; INV-10. Reúne P-FLU-02, P-FLU-03, PEND-ACT-4 y P-VAL-01 de los
  borradores.

**DEC-CAP-39 [M] · Alta de usuarios del portal y alcance del personal de la clínica**
- **Decisión: aprobada por David (2026-10-04).** Se acepta la recomendación, con la restricción opcional del personal a ciertos dentistas o sucursales; si no se asigna nada, la persona ve toda la clínica.
- **Pregunta:** ¿Quién da de alta a los usuarios del portal: el laboratorio o el administrador de la clínica? ¿El
  administrador de la clínica también pide (A2)? ¿El personal pide por cualquier dentista de su clínica o solo por
  algunos, por qué sucursales, y qué órdenes ve? ¿Quién opera Keycloak y se exige segundo factor a quien ve dinero
  (TRV-04)?
- **Recomendación (aprobada por David el 2026-10-04):** el laboratorio da de alta las cuentas del portal con el comando
  controlado de A9, con su rol y, para el personal, los dentistas y sucursales por los que puede pedir (restricción
  opcional por usuario; vacía, toda la clínica); el administrador de la clínica solicita las altas de su personal y sí
  puede pedir; el personal ve las órdenes de los dentistas por los que puede pedir (sin asignación, toda la clínica); alta manual documentada
  en Keycloak mientras TRV-04 siga abierta (hoy ya está creada en su módulo y se conecta al construir el módulo de
  Órdenes, §14.0); segundo factor para el administrador de la clínica y el dentista independiente,
  que ven dinero. Delegar el alta al administrador de la clínica, después. *(2026-10-21: David retiró el segundo factor
  para todos; ver R-17.)*
- **Alternativa:** que el administrador de la clínica invite a su personal desde el portal.
- **Cambio:** Código + migración; configuración del proveedor de identidad.
- **Relación:** R-17, R-25 y R-28; §3.6 (A1, A2 y A9); TRV-04 (ya creada en su módulo: se investiga al construir el
  módulo de Órdenes, §14.0), E-11. Reúne PEND-ACT-6, PEND-ACT-7 y P-FLU-08 (sin la
  parte de la cédula: DEC-CAP-72, que David decidió el 2026-10-05 retirando la cédula).
  **

#### Otras

| ID | Pregunta | Decisión: aprobada por David (2026-10-04) | Fuente | Cambio |
|---|---|---|---|---|
| DEC-CAP-25 | DP25: límites de longitud por campo | Contador visible y mensaje claro, sin truncar: paciente 300, instrucciones 10,000, notas internas 4,000, motivos 500, nombre de archivo 200, folio externo 40 (retirado el 2026-10-05: no hay folio externo, DEC-CAP-81), texto de «Otro» 100 y enlace de escaneo 2,048 | Radiografía §9.3 DP25; `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7 | Código |
| DEC-CAP-33 | PV-29: impacto de las fotos que quedan giradas | Las fotos no deben quedar giradas al subirse | Radiografía §9.0 («Fotos»); `ERP-DECISIONES-PENDIENTES.md` §0.1 punto 7 | Prueba de aceptación y código: se limpian los metadatos aplicando antes la orientación (DEC-CAP-43, aprobada el 2026-10-05) |

### 15.3 Decisiones resueltas por David (2026-10-05)

Ya no queda ninguna ficha DEC-CAP abierta. David respondió el 2026-10-05 las 70 fichas que seguían aquí: aprobó 50 tal
cual y decidió 20 con su propia respuesta. Cada ficha conserva su número y su lugar y dice su estado. Las aprobadas tal
cual llevan «aprobada por David (2026-10-05)» en su estado o en su recomendación; si la ficha no traía recomendación, lo
aprobado es su «Mientras tanto» o la recomendación de la página de decisiones, y queda con origen «Decisión de David
(2026-10-05, DEC-CAP-nn)» (DEC-CAP-93 y DEC-CAP-106). Las decididas con su respuesta llevan la respuesta de David y la
lectura aplicada, con lo que es y lo que es interpretación.

| Estado al 2026-10-05 | [M] | [C] | | Fichas |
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

**Decisiones de David del 2026-10-05 (segunda ronda).** Todas son, con origen «Decisión de David (2026-10-05)»; lo
que es detalle de diseño va:

1. **Solo el laboratorio aprueba cargos.** Se retira «Quién aprueba cargos» (`who_approves_charges`), que queda fija en
   el laboratorio, y todo el paso de la clínica que aprobaba importes; lo retirado conserva su número con la marca de
   retiro. Se conserva «La matriz aprueba órdenes» (DEC-CAP-40; R-229, R-230); David la retiró después (decisión de David, 2026-11-09, CAP-12).
2. **Precios visibles al capturar en el portal** para el dentista independiente y para quien en la clínica ve precios;
   guardar o enviar es aceptar ese costo, y la cotización que vio queda como la inicial. Cambia DP26 en la parte de la
   cotización previa (DEC-CAP-03; R-22, R-116, R-167, R-173 y la regla nueva R-233).
3. **CLI-03: sí.** El laboratorio reclasifica un archivo, viejo o nuevo, con motivo; la clínica nunca (DEC-CAP-42; R-147).
4. **CLI-04:** se registran las impresiones y las descargas del detalle clínico, de la hoja de producción y de los
   archivos, no cada vez que se abre la pantalla (R-189).
5. **CLI-05 y TRV-05:** el nombre del paciente se ve en pantalla para quien fabrica o entrega; exportarlo en listados
   (CSV) exige `ordenes.exportar_pacientes`; la retención y la disociación quedan pendientes de criterio legal, sin
   plazo (R-34).
6. **ORD-02:** un cambio a un trabajo en producción se aplica desde el siguiente paso no iniciado, con revisión del
   laboratorio y aviso a la estación (DEC-CAP-67; R-172, R-175; §14.12).
7. **DEC-1, DEC-3, TRV-04, D1 y D2 ya están creadas en sus módulos.** Al construir el módulo de Órdenes, investigar en el código y la documentación de cada módulo cómo quedaron DEC-1 (rutas y ciclo de prueba en Producción), DEC-3 (destajo), TRV-04 (cuentas en Keycloak), D1 y D2 (reservas de Inventarios), para conectar la captura con ellos; no bloquean la SPEC (§14.0).
   **

**Dependencias que siguen abiertas fuera de la captura.** No son fichas de la captura y esta SPEC no las decide: las
decide el dueño de cada una. La regla que toca cada una dice qué hace la captura mientras tanto (§14 y §15.4).

| Dónde | Ficha abierta | Qué queda abierto | Dónde la toca la SPEC |
|---|---|---|---|
| Registro del ERP | E-11 | Crear la cuenta en Keycloak es un paso manual del propietario; mientras tanto, alta manual documentada (DEC-CAP-39); sin segundo factor desde la decisión de David del 2026-10-21 | R-17 |
| Registro del ERP | TRV-05, en la retención y la disociación | Pendientes de criterio legal, sin plazo (Decisión de David, 2026-10-05); lo demás de TRV-05 y CLI-05 quedó decidido | R-34 |
| Registro del ERP | FIN-04 | Reembolso o saldo a favor de una orden cancelada con pagos | R-194 |
| Producción | RUT-06 | Catálogo real de rutas | §14.3 |
| Destajo | DES-14 | Qué prioridad da bono | R-131; §14.3 |
| Calidad | CAL-01 | Estación de origen del defecto | R-206 |

*(Corrección del 2026-10-06, AUD-12, decisión de David: DEC-1, DEC-3 y TRV-04 siguen abiertas. DEC-1 y DEC-3 se deciden antes de F4/F5; TRV-04 la resolvió AUD-18.)*

**Ya creadas en sus módulos: no son decisiones abiertas.** Al construir el módulo de Órdenes, investigar en el código y la documentación de cada módulo cómo quedaron DEC-1 (rutas y ciclo de prueba en Producción), DEC-3 (destajo), TRV-04 (cuentas en Keycloak), D1 y D2 (reservas de Inventarios), para conectar la captura con ellos; no bloquean la SPEC. Las tocan R-17 (TRV-04), R-142 y R-143
(DEC-1), R-193 y R-195 (DEC-3), y R-178, R-197 y R-198 (D1 y D2). Lo que la captura pide a Inventarios al reabrir la
revisión y el esquema nuevo del evento (DEC-CAP-88) siguen siendo pedidos de §14.12.

**Resueltas para la captura en la segunda ronda (2026-10-05).** CLI-03 (R-147), CLI-04 (R-189), CLI-05 y TRV-05 salvo la
retención y la disociación (R-34) y ORD-02 (R-172 y R-175). Lo que se anota en el registro del ERP está en §15.4.

#### 15.3.1 Material [M]: surgen de las dependencias

DEC-CAP-36 (cargo), DEC-CAP-37 (cancelar) y DEC-CAP-39 (usuarios del portal), que surgieron aquí, las aprobó David el
2026-10-04: sus fichas se trasladaron a §15.2.

**DEC-CAP-38 [M] · Momento en que la captura emite la demanda de material**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿La demanda que reserva material se emite al enviar el pedido o al aceptarlo?
  En cualquier caso, ¿se confirma que un borrador o un presupuesto no la emiten?
- **Recomendación (aprobada por David el 2026-10-05):** emitirla al aceptar el pedido, que es la puerta explícita del laboratorio
  (C13); un borrador o un presupuesto nunca la emiten. Si se mantiene «al enviar», que una devolución sin corrección libere
  lo reservado.
- **Alternativa:** mantener «al enviar».
- **Cambio:** Código.
- **Relación:** R-178; §1.3; D20 e INV-10.

**DEC-CAP-40 [M] · Políticas del portal sin efecto**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** `customer_portal_settings` guarda quién crea pedidos (dentistas, solo clínica o ambos), quién aprueba cargos y
  la visibilidad; `clientes.matriz` guarda si la matriz aprueba órdenes; `clientes.independientes.portal_independientes`
  dice si el portal es para independientes. Nada se aplica. ¿Cuáles se conservan y qué valor tienen sin configurar?
- **Respuesta de David (2026-10-05):** «Hacer que funcionen todas las casillas solo para clínicas. El dentista
  independiente no tiene intermediarios entre el LAB y él, mientras que la clínica puede tener dentistas,
  recepcionistas, etc.»
- **Lectura aplicada:** Todas las políticas del portal que hoy se guardan sin efecto (customer_portal_settings:
  quién crea pedidos, quién aprueba cargos, visibilidad; clientes.matriz: la matriz aprueba órdenes) tienen efecto en
  el servidor y aplican SOLO a clientes clínica; el dentista independiente no tiene estas políticas porque no hay
  intermediarios entre él y el laboratorio (él pide, ve y responde lo suyo). Cada
  política se elige al dar de alta la clínica, sin valor de fábrica. El efecto de cada casilla se define desde su
  significado en Inovatech (migración 021, src/ajustes/base.js, ERP-DISENO, DEN-01 y E-04) y nunca contradice una
  decisión explícita de David: el personal no ve precios salvo la excepción de presupuestos de DEC-CAP-41 (sustituida por la casilla del administrador, CAP-12); solo el
  administrador de la clínica ve las cuentas (DP21); detalle clínico según DEC-CAP-65; restricción opcional del
  personal (DEC-CAP-39); solo el laboratorio acepta (DEC-CAP-100). Si una opción de una casilla contradijera una de
  esas decisiones, esa opción no se ofrece y se dice por qué. «La matriz aprueba órdenes»: activa, un pedido de un
  dentista o del personal de la clínica no llega al laboratorio hasta que el administrador de la clínica lo aprueba en
  el portal (paso del portal antes de «Por aceptar»; rechazar lo regresa a quien lo capturó con motivo). «Quién
  aprueba cargos»: se define según su significado en Inovatech, sin crear un cobro distinto al de DEC-CAP-36 (el cargo
  nace al pasar a producción) ni dar a la clínica la cotización (la clínica nunca cotiza) (**retirada por decisión de
  David, 2026-10-05**: abajo). DEN-01 y E-04 del registro del ERP quedan resueltas para la captura: se dice en §15.4
  como cambio que se pide al registro, sin editarlo.
  Se aplica en R-26, R-229 y R-230.
- **Decisión de David (2026-10-05, segunda ronda):** solo el laboratorio aprueba cargos. «Quién aprueba cargos»
  (`who_approves_charges`) queda fija en el laboratorio y sale de la pantalla. Se retira todo el paso de la clínica
  que aprobaba importes: la parte de importes de R-230 y de P14, V-309, la restricción a T11, los eventos
  `importe_aprobado_clinica` e `importe_rechazado_clinica`, la parte de importes de `order_clinic_approvals` y lo que
  R-116 decía sobre volver a aprobar. Lo retirado conserva su número, con la marca de retiro. Se conserva «La matriz
  aprueba órdenes»: la clínica aprueba sus pedidos antes de que lleguen al laboratorio (R-230). **Retirada después por
  decisión de David (2026-11-09, CAP-12):** la clínica ya no aprueba pedidos.
- **Cambio:** Código + migración.
- **Relación:** R-25; DEN-01, E-04, DEN-05. Reúne P-DAT-14 y PEND-ACT-13.

**DEC-CAP-41 [M] · Presupuesto en el portal: quién lo ve y quién lo convierte**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** El presupuesto lleva precios y la clínica lo convierte en pedido (C13). ¿Quién de la clínica lo
  ve y quién lo convierte?
- **Respuesta de David (2026-10-05):** «Debe existir en configuración del portal del laboratorio si autoriza que todos
  sus colaboradores vean el presupuesto o si designa quién es la única persona encargada de ver presupuestos.»
- **Lectura aplicada:** Nueva política del portal, por clínica, que fija el laboratorio en la configuración del
  portal de esa clínica (como las de DEC-CAP-40): «Quién ve los presupuestos»: (a) todos los usuarios de la clínica
  con acceso a la orden, o (b) una sola persona designada. Sin valor de fábrica: se elige al dar de alta la clínica. Quien la política autoriza ve el presupuesto con sus importes: es la única excepción a que el personal no vea
  precios, y vale solo dentro del presupuesto. El administrador de la clínica siempre lo ve (ya ve las cuentas,
  DP21). Lo convierte en pedido quien lo ve y además puede enviar pedidos según la política «quién crea pedidos»
  (DEC-CAP-40). No aplica al dentista independiente: él ve y convierte los suyos.
  Se aplica en R-231.
- **Sustituida por decisión de David (2026-11-09, CAP-12):** se retiran la política y la persona designada; los presupuestos siguen la
  casilla «Mis dentistas ven los precios» del administrador de la clínica (R-231).
- **Cambio:** Código.
- **Relación:** §4.3 (R-165 y R-166); DEC-CAP-02.

**DEC-CAP-42 [M] · Archivos internos del laboratorio frente al portal**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP26 preguntaba también si el laboratorio necesita archivos que la clínica no vea; la respuesta nombra las
  notas internas, no los archivos. ¿Hay archivos internos? Y, como la clase de un archivo es inmutable, ¿se pueden reclasificar los archivos de hoy para que salgan al portal, con
  un registro de solo alta (`attachment_visibility_changes`, §5.10), quién lo hace y desde qué clase?
- **Recomendación (aprobada por David el 2026-10-05):** sí: un archivo «interno» nunca sale al portal, igual que una nota interna;
  uno «comercial», solo a quien ve dinero; cada archivo muestra autor y lado.
- **Cambio:** Código.
- **Decisión de David (2026-10-05, segunda ronda, CLI-03: sí):** el laboratorio puede reclasificar un archivo, viejo
  o nuevo, para que salga al portal (de interno o comercial a compartido) o al revés, con motivo de 1 a 500 caracteres. Queda en un registro de solo alta con quién y cuándo; la tabla `attachment_visibility_changes` y el permiso
  `ordenes.gestionar`. La clínica nunca reclasifica. Se aplica en R-147, §5.10 y §5.15.
- **Relación:** R-147; DEC-CAP-03; CLI-03 (archivos clínicos), resuelta para la captura el 2026-10-05 (§15.4).

**DEC-CAP-43 [M] · Metadatos de las fotos y archivo original**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Se limpian los metadatos (EXIF, ubicación) de las fotos al subirlas? Si se limpian, ¿se conserva el
  original?
- **Recomendación (aprobada por David el 2026-10-05):** limpiar los metadatos aplicando antes la orientación,
  guardar solo la versión limpia y su huella, y probarlo con una foto Orientation=6.
- **Alternativa:** guardar el original sin tocarlo, y limpiar solo al mostrar o descargar.
- **Cambio:** Código.
- **Relación:** R-146; DEC-CAP-33.

**DEC-CAP-44 [M] · Chat de la orden**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** DP26 dice «en una orden cerrada no se puede hacer nada, ni chatear», pero E-01 (chat con el dentista) sigue
  «alcance por confirmar» y §1.3 deja el chat fuera mientras tanto. ¿Entra el chat de la orden?
- **Respuesta de David (2026-10-05):** «Sí habrá chat por cada orden entre clínica o dentista independiente y el laboratorio.»
- **Lectura aplicada:** Entra el chat de la orden: un hilo por orden entre la clínica (sus usuarios con acceso a esa orden) o el dentista independiente, y el laboratorio. Modelo: mensajes de solo alta (no se editan ni se borran), el autor lo pone el servidor según la sesión, límite de 2,000 caracteres con contador y mensaje claro, y el hilo se cierra con la orden (DP26: en una orden cerrada no se chatea); agrega lectura por persona y sin canales externos (E-05). Detalle: modelo de datos append-only con labScope y llave compuesta, avisos (R-216), pantallas, validaciones y criterios. §1.3 deja de excluir el chat; E-01 del registro del ERP queda resuelta para la captura: se dice en §15.4 como cambio que se pide al registro, sin editarlo.
- **Cambio:** Código + migración.
- **Relación:** E-01; DEC-CAP-03; R-216; R-238 a R-240.

**DEC-CAP-45 [M] · Exportación a exocad y datos del paciente**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** El `.dentalProject` lleva el nombre del paciente y el del consultorio. ¿Quién puede exportar? ¿Va el nombre
  del paciente o el folio? ¿Queda registrada cada exportación?
- **Recomendación (aprobada por David el 2026-10-05):** solo personal del laboratorio con lectura clínica (DEC-2) y un permiso de
  exportación; cada exportación queda registrada con quién, cuándo y qué versión; el laboratorio configura si el archivo
  lleva el nombre del paciente o el folio, sin valor por defecto.
- **Cambio:** Código + migración (permiso y registro) + configuración.
- **Relación:** R-158; DEC-2, TRV-05, CLI-05.

**DEC-CAP-46 [M] · Asistente: servicio y datos que usa**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿El asistente usa un servicio externo de lenguaje, posiblemente de pago? ¿Qué datos puede leer?
- **Recomendación (aprobada por David el 2026-10-05):** que responda solo con la ayuda publicada de la misma versión, sin datos de
  órdenes, pacientes ni precios; elegir el servicio cuando se escriban los archivos de ayuda, al terminar el proyecto
  (DP17).
- **Cambio:** Código + servicio externo.
- **Relación:** R-227 y R-228; DEC-CAP-19; TRV-02.

**DEC-CAP-47 [M] · Pruebas abiertas al terminar o entregar; respuesta de un dentista sin portal**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Una prueba enviada o pendiente impide terminar o entregar el trabajo, o solo avisa? ¿El laboratorio registra
  la respuesta de un dentista que no usa el portal? ¿Y la de un dentista que sí tiene acceso al portal?
- **Respuesta de David (2026-10-05):** «El laboratorio solo puede aprobar una prueba para un dentista sin portal. Para dentistas independientes o dentistas dentro de una clínica, solo ellos pueden aceptar o rechazar las pruebas que les envía el laboratorio.»
- **Lectura aplicada:** Terminar o entregar con una prueba abierta avisa a quien revisa y exige confirmar con motivo, sin bloqueo duro (R-142). El laboratorio registra la respuesta de una prueba solo por un dentista sin portal, separando quién decide de quién captura: canal, persona, fecha y nota. Si el dentista (independiente o de clínica) tiene portal, solo él acepta o rechaza sus pruebas: ni el laboratorio, ni el personal, ni el administrador de la clínica responden por él. «Sin portal» = sin cuenta activa en el portal. La salida y el regreso físico de la prueba siguen en DEC-1 (RUT-04).
- **Cambio:** Código + migración.
- **Relación:** R-140, R-142 y R-143; V-234, V-335 a V-337; DEC-1, RUT-04. Reúne PEND-ACT-9, PEND-CLI-09,
  PEND-CLI-11, P-DAT-15 y P-VAL-26.

#### 15.3.2 Material [M]: subpreguntas de decisiones ya tomadas

David respondió la pregunta central de cada DP. Estas fichas recogen las subpreguntas que la
respuesta no cubre. Si otra sección de la SPEC ya las resuelve como regla, se retiran o se marcan «resuelta por la SPEC, sin
aprobar».

**DEC-CAP-48 [M] · Repetición: lo que DP13 dejó abierto**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) ¿la original debe estar entregada?; (b) ¿se puede repetir una cancelada?; (c) ¿se repite solo parte de
  las líneas?; (d) ¿número propio o derivado?; (e) ¿hereda la fecha deseada o recibe propuesta nueva?; (f) una reparación por
  falla del laboratorio, ¿es repetición o reparación con precio explícito?; (g) ¿el catálogo de motivos distingue la causa
  (laboratorio, clínica, paciente)?; (h) ¿puede cambiar el dentista?; (i) ¿qué se copia de la original: archivos, enlaces,
  elementos enviados, pruebas?
- **Recomendación (aprobada por David el 2026-10-05):** (a) sí: antes de entregar, rehacer es retrabajo de la misma UP; (b) no;
  (c) sí, se eligen trabajos y líneas; (d) folio propio de la serie normal, con la referencia a la original visible;
  (e) propuesta nueva desde la llegada del trabajo físico (DP16), con fecha deseada nueva; (f) lo decide el motivo, que
  declara su trato de cobro (DP13); (g) sí, cada motivo declara su causa; (h) puede cambiar dentro del mismo cliente;
  (i) se copian elementos enviados y pruebas; archivos y enlaces, por referencia, sin copiarlos.
- **Cambio:** Código + migración + catálogo.
- **Relación:** DEC-CAP-16; §4.11. Reúne P-FLU-05, P-DAT-17 y P-VAL-20.

**DEC-CAP-49 [M] · Caso agrupado: lo que DP14 dejó abierto**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) ¿dos trabajos del mismo tipo en una orden?; (b) ¿aceptar o devolver un trabajo sin tocar el resto?;
  (c) ¿instrucciones, elementos enviados y archivos son de la orden, del trabajo o de ambos? (el folio externo ya no
  existe: DEC-CAP-81); (d) ¿una hoja de
  producción por trabajo?; (e) ¿agregar o quitar trabajos tras aceptar?; (f) ¿quién crea el agrupador de órdenes y qué
  comparten?; (g) si el paciente normalizado de las órdenes difiere, ¿se bloquea (propuesta de §5 y §8: V-285) o el
  laboratorio confirma con motivo (propuesta del borrador de flujos)?
- **Recomendación (aprobada por David el 2026-10-05):** (a) sí; (b) devolver por
  trabajo, como la corrección por trabajo que ya existe (IMP-01); la cancelación de un trabajo, como decidió DEC-CAP-37 (R-192); (c) en ambos niveles, como
  hoy; los datos comunes del caso, una sola vez en la orden; (d) sí, una hoja por trabajo en un solo documento
  (R-189); (f) el laboratorio lo crea, comparte paciente y cliente, y cada orden conserva su ciclo; la clínica ve el
  caso; (g) bloquear, como dice R-208.
- **(e), resuelta por DEC-CAP-36 y DEC-CAP-37 (aprobadas, 2026-10-04):** antes de producción, el laboratorio agrega o
  cambia conceptos del catálogo al editar la orden (R-115; DEC-CAP-36) y retira un trabajo con motivo, como en la
  corrección (039), con lo que la aceptación se actualiza (R-192; DEC-CAP-37). Quitar no es solo cancelar ese trabajo: un
  trabajo suelto se cancela solo si la orden conserva otro vigente; si no, se cancela la orden. Desde la primera
  incorporación no se agregan trabajos: lo que falte se pide en otra orden (R-175).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-17, DEC-CAP-36, DEC-CAP-37; §4.12. Reúne P-FLU-17.

**DEC-CAP-50 [M] · Recargo de urgencia: lo que DP2 dejó abierto**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Preguntas:** (a) ¿un precio manual por línea entra en la base del recargo?; (b) ¿se excluye alguna línea?; (c) ¿es una
  línea del desglose o un cargo aparte?; (d) si la base cambia antes de producción, ¿se recalcula? (La pregunta de si el %
  es por trabajo o por orden ya la decidió DP14: la urgencia es por trabajo. No se pregunta.)
- **Respuesta de David (2026-10-05):** «No te entendí, así que dejo la regla una vez más: el costo por urgencia es después del cálculo de TODA la orden (esto incluye si por su segmento el cliente tiene un precio con descuento especial), así que si el monto bruto es 1500, a eso se le agrega costo por urgencia.»
- **Lectura aplicada:** (b) No se excluye ninguna línea: la base del recargo es el importe ya calculado completo, después de todo (precio del segmento o precio especial, descuento del dentista si está activo, descuentos y ajustes por línea). (c) El recargo se suma al final, como renglón propio con %, base y monto (R-109 deja de ser en eso). Como la urgencia es por trabajo (DP14), la base es el importe completo de cada trabajo urgente; en una orden de un solo trabajo, o si todos sus trabajos son urgentes, es toda la orden. Ejemplo de David: importe calculado 1,500; con 20 % se agregan 300 y el total es 1,800. No cambia ningún total de los 70 casos. (R-108, R-109; sonda S-42.)
- **(a), resuelta por DEC-CAP-86 (aprobada, 2026-10-04):** ya no aplica: no hay precio manual por línea; lo que falte se
  resuelve en el catálogo, como DP9 (R-106).
- **(d), resuelta por DEC-CAP-36 (aprobada, 2026-10-04):** antes de producción, cada guardado cotiza la orden con el
  recargo vigente en una versión nueva: se recalcula con el mismo % y se muestra antes de guardar (R-109, R-115; DP1).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-05; §5.8 y §5.9.

**DEC-CAP-51 [M] · Segmentos: qué segmento manda y cómo se combina con el precio especial; FIN-16**
- **Sustituida por C1 (David, 2026-11-09):** sin segmentos; precio conservado > lista propia del cliente > lista predeterminada.
- **Estado (2026-10-04):** **aprobada por David**: se acepta la recomendación.
- **Preguntas:** (a) en un pedido de un dentista de clínica, si la clínica y el dentista tienen segmentos distintos, ¿cuál
  manda? ¿Un dentista de clínica puede tener un segmento propio que prevalezca sobre el de la clínica?; (b) ¿el precio
  especial del cliente excluye el segmento o se acumulan?; (c) ¿cómo queda FIN-16 (lista del cliente → segmento →
  predeterminada; redondeo del total; anticipos)?
- **Recomendación (aprobada por David el 2026-10-04):** (a) el segmento del cliente que paga (R-101); el dentista de
  clínica aporta solo su descuento, que se suma si el laboratorio lo activa (DP3); no hay segmento propio del dentista de
  clínica que prevalezca sobre el de la clínica; (b) el precio especial excluye el
  segmento (R-98); (c) FIN-16 (a) queda sustituida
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
- **Recomendación (aprobada por David el 2026-10-05):** (a) el laboratorio elige el valor y la unidad (horas, días calendario o
  días hábiles; ámbito `ordenes.duplicados`, R-05); las horas corridas con la hora del servidor evitan partir un
  duplicado por el cambio de día; (b) no contra canceladas; sí contra archivadas, porque archivar es solo una
  vista; (c) la llave normalizada de §5 (R-34); el orden de los apellidos, sin resolver automáticamente;
  (d) sí; (e) 409 `CONFIGURACION_PENDIENTE` (regla del proyecto), con un valor «(ejemplo)» en la semilla; (f) no: la
  repetición ya liga su original; (g) desde que dejó de ser privada (envío, registro o publicación), como dice
  R-209; (h) sí.
- **Cambio:** Código + configuración.
- **Relación:** DEC-CAP-18; §4.13. Reúne P-FLU-07, P-DAT-18 y P-VAL-10.

**DEC-CAP-53 [M] · Fecha propuesta de un pedido solo digital**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP16 cuenta la propuesta desde la llegada del trabajo físico y DP28 cuenta el escaneo como elemento enviado.
  Si un pedido solo trae escaneo, ¿desde cuándo se cuenta?
- **Recomendación (aprobada por David el 2026-10-05):** desde que el laboratorio recibe el escaneo completo (archivo subido o
  enlace registrado), que se toma como la fecha de recepción del pedido, editable con motivo.
- **Precisión (Decisión de David, 2026-10-16):** cuando el pedido se crea y se envía en la misma operación, la recepción se
  guarda en la misma versión de la cabecera, sin crear una versión extra; la historia no muestra un cambio inmediato tras la
  creación. Una recepción registrada en otra operación (borrador enviado después, archivo o enlace posterior, o el pedido
  del portal, que crea, sube el escaneo y envía en operaciones distintas) sí crea su versión de cabecera.
- **Cambio:** Código.
- **Relación:** DEC-CAP-14, DEC-CAP-27; R-123.

**DEC-CAP-54 [M] · El defecto de un trabajo entregado en Calidad**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** C19 dice que la repetición enlaza con los retrabajos, pero una UP entregada ya no admite no conformidades ni
  retrabajos. ¿Calidad registra el defecto de un trabajo entregado (no conformidad de cliente) y lo liga a la repetición?
- **Recomendación (aprobada por David el 2026-10-05):** sí: una no conformidad posterior a la entrega, ligada al trabajo original
  y no a una UP activa, que la repetición referencia; su estación de origen, cuando exista CAL-01.
- **Cambio:** Código + migración (Calidad).
- **Relación:** R-206; DEC-CAP-16; CAL-01; DEC-3.

**DEC-CAP-55 [M] · DP30 y las sucursales: ¿un dentista pide por cualquier sucursal de su clínica?**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Ya decidido (no se reabre):** DP30 preguntaba si un dentista puede pedir por varias clínicas o sucursales, o trabajar
  con varios laboratorios, y David respondió «No». Para las clínicas la SPEC lo aplica tal cual: un
  dentista pide por una sola clínica o por su cuenta independiente (R-18, R-30). `ERP-DECISIONES-PENDIENTES.md` §0.1 registró
  solo la parte del laboratorio; al insertar las fichas se completa.
- **Pregunta abierta:** dentro de su única clínica, ¿el dentista pide por cualquier sucursal en cada pedido, o queda ligado
  a una sucursal?
- **Respuesta de David (2026-10-05):** «Cada dentista queda fijo en cada clínica.»
- **Lectura aplicada:** El dentista de clínica no elige sucursal en cada pedido. «Clínica» se lee como la
  sucursal: cuando la clínica tiene sucursales, cada dentista queda ligado a una sucursal en su vínculo con la clínica
  y el pedido toma esa sucursal; cambiarla es un cambio del vínculo que hace el laboratorio, con auditoría, y las
  órdenes ya enviadas conservan la sucursal copiada. Con DEC-CAP-80 (aprobada: cada clínica decide si la sucursal es
  obligatoria, sin valor de fábrica; **Reemplazada por la respuesta 26 (David 2026-10-22): sucursal obligatoria cuando la clínica tiene sucursales activas.**): si es obligatoria, cada vínculo dentista-clínica lleva sucursal. DP30 (un
  dentista, una sola clínica) no cambia.
  Se aplica en R-30 y R-33.
- **Cambio:** Código + migración (el vínculo único ya lo pide R-30).
- **Relación:** DEC-CAP-29; R-33; DEN-02.

#### 15.3.3 Configurables [C]

Tipo de cambio: Configuración (y código mínimo para que exista el ámbito).

| ID | Pregunta | Recomendación o decisión | Reglas |
|---|---|---|---|
| DEC-CAP-56 [C] | Calendario laboral: ¿uno por laboratorio o por sede? ¿Quién captura los feriados? Al cambiar el calendario o los días de un concepto, ¿se recalculan las propuestas abiertas? | **Aprobada por David (2026-10-05).** Un ámbito por laboratorio con días que abre y feriados, que sirva también a INT-17; las fechas compromiso ya fijadas no cambian solas: solo se recalculan las propuestas que nadie confirmó | R-125; DEC-CAP-08, DEC-CAP-14 |
| DEC-CAP-57 [C] | Equivalencias con exocad: ¿quién carga los códigos de material de la instalación del laboratorio? ¿Qué `ImplantType` corresponde a cada forma de retención? ¿Hace falta el bloque `WorkParams`, y dónde se guarda? | **Aprobada por David (2026-10-05).** El laboratorio declara las equivalencias en el catálogo, sin valores por defecto; la retención se captura en la línea del implante y define el `ImplantType`; el bloque `WorkParams` se sube como archivo de configuración solo si la prueba de apertura lo exige | R-151 y R-153 |

#### 15.3.4 Otras

| ID | Pregunta | Recomendación o decisión | Cambio | Reglas |
|---|---|---|---|---|
| DEC-CAP-58 | ¿exocad abre un `.dentalProject` generado por Inovatech? | **Aprobada por David (2026-10-05).** Una ida y vuelta con el laboratorio piloto: abrir las dos variantes en su DentalDB; si abre la mínima, el generador es simple. Comprobar también qué hace DentalDB al importar dos veces la misma orden | Prueba | R-157 |
| DEC-CAP-59 | ¿Se confirma la regla de `MesialConnector` en un puente posterior? | **Aprobada por David (2026-10-05).** Pedir al laboratorio piloto un `.dentalProject` de un puente posterior real, limpiando paciente y consultorio, y no construir los conectores sobre la regla hasta verlo | Prueba | R-153 y R-157 |
| DEC-CAP-60 | ¿Qué tipos de trabajo exporta la primera versión? | **Aprobada por David (2026-10-05).** Primero fija e implantes con mapeo verificado; lo demás, cuando haya una muestra por tipo. La pantalla dice por qué un trabajo no se exporta | Código | R-153 |
| DEC-CAP-61 | 60 MB: ¿MB o MiB? ¿Qué extensiones son «de escaneo»? ¿El laboratorio puede fijar un límite menor? | **Aprobada por David (2026-10-05).** 70 MiB (73,400,320 bytes), que cubre cualquier archivo que un sistema operativo muestre como «60 MB»; aplica a STL, PLY y DICOM; el laboratorio puede fijar menos en `archivos.politica` | Código + migración | R-145 |
| DEC-CAP-62 | DP1: ¿qué precisión tiene el % de urgencia? | **Decisión de David (2026-10-05):** «Aceptar hasta 2 decimales.». Lectura aplicada: El % de urgencia admite de 0 a 100 con hasta 2 decimales, igual en el servidor y en la pantalla; uno con más decimales o fuera de rango se rechaza con mensaje y nunca se recorta. | Código | DEC-CAP-04, DEC-CAP-05 |
| DEC-CAP-63 | ¿Cómo se marca un sitio de implante planeado para una guía quirúrgica (Servicios)? | **Aprobada por David (2026-10-05).** Agregar el papel «sitio planeado», solo en Ausente, para conceptos de Servicios que lo declaren | Código | R-63 y R-250; DEC-CAP-24, DEC-CAP-28 |
| DEC-CAP-64 | ¿Con qué criterio avisa el catálogo de un nombre de concepto «parecido»? | **Aprobada por David (2026-10-05).** Avisar del nombre igual normalizado y de un nombre parecido dentro del mismo tipo, sin impedir guardar. **Precisada por David (2026-10-21):** parecido = uno contiene al otro, sin contar acentos ni mayúsculas; sin umbral configurable | Código | R-62 |

#### 15.3.5 Material [M]: preguntas que traían los demás borradores

Vienen de los pendientes de las secciones de actores, flujos, modelo, precio, captura clínica y validaciones. Cada ficha
dice de qué pendientes viene (correspondencia completa en §15.6).

**DEC-CAP-65 [M] · Lectura del detalle clínico y de las instrucciones en el portal**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Estado (2026-10-04):** deja de ser bloqueante. Para el laboratorio, David decidió que ve exactamente lo mismo que el dentista (R-24, DEC-2). Sigue abierta solo la parte del portal, con su recomendación.
- **Pregunta:** ¿El personal y el administrador de la clínica leen el detalle clínico (odontograma, colores, implantes) de
  los pedidos de su clínica? ¿Quién del portal lee las instrucciones?
- **Recomendación (aprobada por David el 2026-10-05):** detalle: sí, para las órdenes de su clínica; el dentista de clínica, solo
  las suyas. Instrucciones: visibles para la clínica y el laboratorio, con autor y versiones, una vez
  resuelto CLI-02; como mínimo, quien las escribe las lee. Mientras tanto se aplica O-2 tal como está.
- **Ya no es bloqueante:** el laboratorio ve todo (R-24). La lectura del portal quedó decidida el 2026-10-05 (R-21 y
  R-36); CLI-02 ya estaba resuelta para el laboratorio (R-24), así que no queda «mientras tanto». La SPEC lee DP21 sobre
  dinero y no como respuesta a esta pregunta (R-21).
- **Cambio:** Código.
- **Relación:** R-21 y R-24; DEC-2 (CLI-02); O-2. Viene de PEND-ACT-2 y de la parte del portal de P-VAL-13.

**DEC-CAP-66 [M] · Contexto de recepción: uno por cliente o uno para todos los clientes activos**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Recepción tiene un contexto de captura por cliente, o uno para todos los clientes activos,
  eligiendo el cliente en cada alta?
- **Recomendación (aprobada por David el 2026-10-05):** uno para todos los clientes activos, con el cliente elegido de forma
  explícita y validado en cada alta (cumple ACC-01).
- **Cambio:** Código + migración.
- **Relación:** R-27; §3.6 (A8). Viene de PEND-ACT-3. Con DEC-CAP-100 («Registrar y aceptar» solo en el laboratorio, por roles con `ordenes.revisar`, R-160) y
  DEC-CAP-101 (permisos asignados a los roles de ejemplo, como muestra), ya está decidido cómo se corrige (§3.4, nota ¹).

**DEC-CAP-67 [M] · Cambios del pedido desde el portal, antes y después de aceptar**
- **Estado (2026-10-04):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿La clínica edita el pedido que envió mientras el laboratorio no lo acepta? ¿Cómo pide un cambio después
  de la aceptación, qué puede pedir y cómo se aplica?
- **Recomendación (aprobada por David el 2026-10-04):** antes de la aceptación, la clínica edita el pedido que ella envió y la
  cotización guardada deja de mostrarse hasta que el laboratorio guarde otra (R-173); después, una solicitud de cambio
  con texto, archivos o una versión propuesta, que el laboratorio aplica con una versión nueva o rechaza con motivo
  (R-174, `order_change_requests`, R-174); producción la aplica desde el siguiente paso no iniciado (propuesta
  de P7). La clínica también guarda borradores (R-163).
- **Ajuste por decisión de David (2026-10-05, segunda ronda):** cuando la clínica edita antes de la aceptación, quien ve
  precios ve los precios recalculados y vuelve a aceptarlos al guardar (R-173, R-233); si edita el personal o un dentista
  de la clínica, la cotización guardada deja de mostrarse hasta que el laboratorio guarde otra.
- **Cambio:** Código + migración.
- **Relación:** R-173 y R-174; ORD-02, decidida por David el 2026-10-05 con la misma recomendación: un cambio a un trabajo
  ya en producción se aplica desde el siguiente paso no iniciado, con revisión del laboratorio y aviso a la estación
  (§15.4). Viene de PEND-ACT-5, P-DAT-12 y P-VAL-12.

**DEC-CAP-71 [M] · Qué son «reabrir» y «corregir un estado»**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** DP19 dice que solo un administrador descancela, reabre o corrige un estado. ¿Qué son «reabrir» y «corregir
  un estado» en un estado que se deriva de registros?
- **Recomendación (aprobada por David el 2026-10-05):** descancelar, reabrir la revisión (anular la aceptación antes de
  producción) y anular una devolución (R-198). La restricción «reabrir solo antes de producción» acorta DP19, que permite
  reabrir mientras la orden no esté terminada: se propone porque el precio congelado y las UP no se revierten (DP22). En
  producción sí caben descancelar (DEC-CAP-37 permite cancelar ahí), cambiar fechas con motivo y responder
  solicitudes de cambio. Consecuencia que se debe confirmar: una entrega registrada por error no se
  corrige por esta vía (la orden ya está terminada y los registros de entrega son inmutables)
  (confirmada con la aprobación del 2026-10-05).
- **Cambio:** Código + migración.
- **Relación:** DEC-CAP-21; R-197 y R-198. Viene de P-FLU-04.

**DEC-CAP-72 [M] · Cédula del dentista: obligatoriedad y longitud**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿La cédula profesional del dentista es obligatoria para enviar un pedido o para aceptarlo? ¿Qué longitud
  admite?
- **Respuesta de David (2026-10-05):** «Ni siquiera debe existir un campo para pedir la cédula profesional. El
  laboratorio ya tiene años trabajando con sus dentistas y esto, lejos de ayudar, uno que otro hasta lo puede tomar a
  broma u ofensa.»
- **Lectura aplicada:** No existe ningún campo de cédula profesional: ni en la ficha del dentista, ni en la orden,
  ni en el portal, ni en eventos, avisos, pantallas o impresiones. La parte de la cédula de C13 queda retirada por
  David (C13 sigue: quién pidió = usuario y dentista). Se retiran las columnas propuestas (requesting_dentist_license,
  dentist_profiles.professional_license), V-047 y la cédula del mensaje de V-048.
  Se aplica en R-30 y R-33 y en §5, §8, §10 y §13.
- **Cambio:** Código + migración.
- **Relación:** R-30 y R-33. Viene de P-DAT-03, P-VAL-03 y de la parte de la cédula de P-FLU-08.

**DEC-CAP-74 [M] · Restaurar un archivo retirado y deshacer el retiro de un trabajo**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Se puede restaurar un archivo retirado y deshacer el retiro de un trabajo?
- **Recomendación (aprobada por David el 2026-10-05):** sí, con un registro de restauración de solo alta, con motivo y quién
  (`attachment_withdrawals`, R-144).
- **Aplicación:** el «sí» aprobado responde las dos preguntas. Un archivo retirado se restaura con
  `attachment_withdrawals` (R-148). El retiro de un trabajo también se
  deshace con otro registro de solo alta, con motivo y quién (R-192); quién lo hace, cuándo y con qué registro es.
- **Cambio:** Código + migración.
- **Relación:** R-148; R-192 y R-198 (retiro de un trabajo). Viene de P-FLU-12.

**DEC-CAP-76 [M] · ¿Quien acepta debe ver importes?**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Quien acepta un pedido debe poder ver los importes que acepta?
- **Recomendación (aprobada por David el 2026-10-05):** quien guarda o cambia una cotización visible para la clínica, sí
  (R-113). Aceptar sin ver importes solo si la cotización guardada está completa.
- **Cambio:** Código.
- **Relación:** R-113 y R-170. Viene de P-FLU-15.

**DEC-CAP-78 [M] · ¿Aceptar exige la recepción registrada?**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Se acepta un pedido cuyo trabajo físico no ha llegado? Es decir, ¿aceptar exige la fecha de recepción
  registrada (V-052) o se puede aceptar antes, con una fecha compromiso escrita a mano y su motivo?
- **Respuesta de David (2026-10-05):** «Sí se puede aceptar un pedido antes de que llegue el trabajo.»
- **Lectura aplicada:** Aceptar no exige la recepción registrada. Como sin llegada no hay propuesta (DP16 cuenta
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
- **Respuesta de David (2026-10-05):** «Permitir varios enlaces, pero cuando se cargue un segundo, que exista una opción
  para habilitarlo; de lo contrario vamos a estar llenos de enlaces.»
- **Lectura aplicada:** Una orden puede tener varios enlaces de escaneo, pero un segundo enlace solo queda si se
  habilita. La orden tiene un enlace vigente; al cargar otro, por omisión reemplaza al anterior, que queda en el
  historial con autor y fecha; para que quede como enlace adicional vigente, quien lo carga activa la opción «Agregar
  como enlace adicional». Sin tope en el código; cada enlace con autor, fecha e historial (R-149). Regla R-246; V-346 y
  V-347; CA-246.
- **Cambio:** Código + configuración.
- **Relación:** R-149. Viene de P-DAT-11, PEND-CLI-08, PEND-CLI-23 y P-VAL-19.

**DEC-CAP-86 [M] · Precio manual por línea**
- **Estado (2026-10-04):** **aprobada por David**: no hay precio manual por línea; lo que falte se resuelve en el catálogo.
- **Pregunta:** ¿Se permite un precio manual por línea, con motivo, para aceptar una orden sin esperar al catálogo? El
  importe manual de toda la orden de hoy desaparece (R-106).
- **Recomendación (aprobada por David el 2026-10-04):** no hay precio manual por línea: lo que falte se resuelve en el
  catálogo, como DP9 (la orden no se acepta hasta que el concepto tenga precio). Sigue sin haber importe manual de toda la
  orden (R-106).
- **Cambio:** Código + migración.
- **Relación:** R-102 y R-106; FIN-16 (d); DEC-CAP-51. Viene de P-DAT-19, DEC-CAP-PRE-4 y P-VAL-30.

**DEC-CAP-90 [M] · Quién retira archivos desde el portal y hasta cuándo**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿Qué archivos puede retirar la clínica desde el portal, y hasta cuándo?
- **Recomendación (aprobada por David el 2026-10-05):** la clínica retira los suyos mientras puede editar su pedido; después, lo
  pide al laboratorio (R-148).
- **Cambio:** Código.
- **Relación:** R-147 y R-148. Viene de PEND-CLI-07.

**DEC-CAP-93 [M] · Marcar o quitar la urgencia después del alta**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** ¿El laboratorio puede marcar o quitar la urgencia de un trabajo después del alta, por ejemplo por
  teléfono? ¿Qué pasa con el % ya fijado si se quita?
- **Recomendación (aprobada por David el 2026-10-05):** resuelta en parte por DEC-CAP-36 (aprobada, 2026-10-04): antes de
  producción el laboratorio, con economía y motivo, marca o quita la urgencia de un trabajo al editar la orden y fija su
  %; la orden se cotiza en una versión nueva y la clínica recibe aviso (R-115, R-116); desde producción, 409
  `PRECIO_CONGELADO`. Lo que pasa con el % ya fijado si se quita la marca no tenía recomendación en la SPEC; David
  aprobó la de la página de decisiones (Decisión de David, 2026-10-05, DEC-CAP-93): «borrar el porcentaje al quitar
  la marca: el recargo desaparece de la nueva cotización y, si después vuelve a ser urgente, el laboratorio fija el
  porcentaje otra vez; el porcentaje anterior queda en la versión anterior de la cotización». Coincide con V-088. El
  aviso (V-320) y el valor anterior también en la auditoría son (R-130).
- **Cambio:** Código.
- **Relación:** R-115, R-129 y R-130; DEC-CAP-36. Viene de PEND-CLI-15 y P-VAL-16.

**DEC-CAP-94 [M] · Elementos enviados: de la orden o de cada trabajo, y su corrección después de recibir**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Los elementos enviados son de la orden o de cada trabajo? ¿Se editan después de recibir el trabajo, y quién?
  ¿Un archivo de escaneo adjunto cuenta como elemento, además del enlace?
- **Respuesta de David (2026-10-05):** «Los elementos son de la orden, y se eligen de la unión de las listas de los tipos de trabajo que trae. Un archivo de escaneo adjunto cuenta como elemento, igual que el enlace. Quién los corrige después: solamente el laboratorio, a petición del dentista independiente, del dentista de clínica o del personal intermediario designado por la clínica entre sus dentistas y el laboratorio.»
- **Lectura aplicada:** Los elementos son de la orden, de la unión de las listas de los tipos de sus trabajos; un archivo de escaneo adjunto cuenta como elemento, igual que el enlace. Después de recibir el trabajo, solo el laboratorio los corrige, a petición del dentista independiente, del dentista de la clínica o del personal que la clínica designó como intermediario. Antes de la aceptación, la clínica edita su propio pedido (DEC-CAP-67).
- **Cambio:** Código.
- **Relación:** R-132, R-133 y R-135; V-338 a V-340; DEC-CAP-67. Viene de PEND-CLI-19, P-VAL-07 y P-VAL-09.

**DEC-CAP-95 [M] · Fecha deseada por trabajo**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Hace falta una fecha deseada distinta por trabajo?
- **Respuesta de David (2026-10-05):** «En órdenes que tienen varios trabajos se debe activar un modal que indique la fecha
  deseada, para diferenciar fechas de entrega por trabajo. Si la orden solo consta de un trabajo, este modal no debe
  activarse.»
- **Lectura aplicada:** En una orden con varios trabajos, la captura abre una ventana para indicar la fecha deseada de
  cada trabajo; en una orden de un solo trabajo no aparece y vale la fecha deseada de la orden. La fecha deseada pasa a
  ser por trabajo en órdenes con varios trabajos; la ventana parte de la fecha deseada de la orden y quien pide cambia la de
  cada trabajo; quién la pone y cuándo la cambia siguen R-122. Se aplica en R-237.
- **Cambio:** Código + migración.
- **Relación:** R-121 y R-122. Viene de PEND-CLI-21.

**DEC-CAP-101 [M] · Permisos internos de la captura**
- **Estado (2026-10-05):** **decidida por David** con su respuesta.
- **Pregunta:** ¿Quién del laboratorio fija el % de urgencia y los descuentos, quién vuelve a cotizar, quién inicia
  repeticiones, quién exporta a exocad y qué administrador aplica DP19?
- **Respuesta de David (2026-10-05):** «Recargo, descuentos, ajustes y recotizar: quien revisa pedidos y además ve importes. Repeticiones: quien puede capturar pedidos de ese cliente. Exportar a exocad: solamente personal del laboratorio, quien tiene permiso de leer el detalle clínico. Corregir estados: un permiso nuevo del administrador del laboratorio o de quien designe en roles para administración de órdenes. Y asignar estos permisos a los roles de ejemplo, como muestra.»
- **Lectura aplicada:** % de urgencia, descuentos, ajustes y recotizar: ordenes.revisar más ver importes (economía). Repeticiones: autoridad de captura del cliente de la orden original. Exportar a exocad: solo personal del laboratorio con lectura del detalle clínico; nunca un usuario del portal. Corregir estados (DP19): permiso nuevo ordenes.administrar, que tiene el administrador del laboratorio o quien él designe en roles para administrar órdenes (ya no «solo Administración»). Se asignan a los roles de ejemplo de la semilla, como muestra.
- **Cambio:** Código + migración (permisos).
- **Relación:** §3.4 a §3.6. Viene de P-VAL-15.

**DEC-CAP-106 [M] · Total inmediata: dientes por extraer**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación. La ficha de la SPEC no traía
  recomendación; David aprobó la de la página de decisiones, que decía: «Mientras decides, sigue la regla de la total: va
  sin dientes, y el sistema avisa si alguien los marca». Lo que decía queda (Decisión de David, 2026-10-05,
  DEC-CAP-106): la total inmediata sigue la regla de la total, sin dientes por extraer ni su cobro, y V-157 avisa si los
  trae (R-77).
- **Pregunta:** ¿La total inmediata marca los dientes que se extraerán y los cobra? DP23 aceptó la parcial inmediata y el
  cobro por diente por extraer; la total no se preguntó.
- **Mientras tanto (aprobado por David el 2026-10-05):** sigue la regla de la total: sin dientes; V-157 avisa si los trae. La SPEC no traía recomendación: la dio la página de decisiones (ver «Estado»).
- **Cambio:** Código.
- **Relación:** R-74 y R-77. Viene de P-VAL-31.

**DEC-CAP-110 [M] · Descuento de línea cuando cambia su concepto, su material o su celda**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** un descuento o un ajuste pasa a la cotización siguiente mientras la línea de precio exista (R-104). Si
  cambia el concepto, el material o la celda del removible de esa línea, ¿el descuento sigue o se pierde?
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
- **Recomendación (aprobada por David el 2026-10-05):** confirmar dos trabajos.
- **Cambio:** Código + migración.
- **Relación:** R-29, R-65, R-71, R-80, R-81; §7.5, §7.6 y §7.10; DP12, DP14, DP23.

**DEC-CAP-112 [M] · «Duplicar orden»: qué se copia**
- **Estado (2026-10-05):** **aprobada por David**: se acepta la recomendación.
- **Pregunta:** «Duplicar orden» precarga paciente, dentista y trabajos y no copia archivos, cotización, fechas ni vínculo
  (R-212b). ¿Copia también el estado de la boca, las instrucciones, los elementos enviados y el plan de pruebas?
- **Recomendación (aprobada por David el 2026-10-05):** estado de la boca e instrucciones sí, editables; elementos enviados y
  pruebas no, porque son de cada envío.
- **Cambio:** Código.
- **Relación:** R-212b; V-224.

#### 15.3.6 Configurables [C]: preguntas que traían los demás borradores

| ID | Pregunta | Recomendación o decisión | Reglas | Viene de |
|---|---|---|---|---|
| DEC-CAP-75 [C] | Presupuesto: ¿caduca? ¿La clínica lo rechaza de forma explícita o basta con archivarlo? ¿Lo puede copiar? | **Aprobada por David (2026-10-05).** Vigencia configurable por laboratorio, sin valor por defecto; la clínica solo archiva | R-165 y R-166 | P-FLU-13, P-VAL-21 |
| DEC-CAP-80 [C] | Si la clínica tiene sucursales, ¿la orden debe indicar una? | **Aprobada por David (2026-10-05); reemplazada por la respuesta 26 (David 2026-10-22): sucursal obligatoria cuando la clínica tiene sucursales activas.** Configurable por cliente, sin valor por defecto; mientras tanto se valida si se elige (V-044). Ya no hay «mientras tanto»: la sucursal no se elige en el pedido, sale del vínculo del dentista (DEC-CAP-55); V-044 valida esa sucursal y V-313, la que exige la clínica (R-33) | R-33 | P-DAT-02, P-VAL-02 |
| DEC-CAP-89 [C] | En una repetición con «cobro completo», ¿el precio de referencia es el vigente o el congelado de la original? | **Aprobada por David (2026-10-05).** El vigente, como en cualquier orden nueva; la repetición congela sus propias líneas | R-203 | DEC-CAP-PRE-3 |
| DEC-CAP-91 [C] | Pruebas: ¿hay «Otro» libre, una plantilla inicial del catálogo y un máximo de pruebas por trabajo? | **Decisión de David (2026-10-05):** «Que cada laboratorio lo configure, sin valores puestos de antemano. Y que los campos de pruebas que ofrece el laboratorio sean campos libres de texto.» Lectura aplicada: «Otro», la lista inicial y el máximo de pruebas por trabajo los configura cada laboratorio, sin valores de fábrica. Las pruebas que ofrece el laboratorio son textos libres que él escribe (no códigos ni lista del sistema), dentro del catálogo por tipo y subtipo de C15. Sin máximo configurado no hay tope. **CAP-02 (laboratorio, 2026-11-09):** el máximo, si se configura, no baja de 2. | R-136 | PEND-CLI-10 |

#### 15.3.7 Otras: preguntas que traían los demás borradores

| ID | Pregunta | Recomendación o decisión | Cambio | Reglas | Viene de |
|---|---|---|---|---|---|
| DEC-CAP-68 | ¿Un dentista independiente puede tener personal que pida por él? | **Aprobada por David (2026-10-05).** No: si trabaja con personal, se da de alta como clínica (recomendación de DEN-02) | Código | R-25 | PEND-ACT-8 |
| DEC-CAP-69 | ¿La vista archivada del laboratorio es una para todo el laboratorio o una por usuario? ¿El dentista independiente archiva como la clínica? | **Decisión de David (2026-10-05):** «Una vista por usuario en el laboratorio, igual que en la clínica. El dentista independiente archiva y no afecta al laboratorio y viceversa: el laboratorio archiva y no afecta la vista del dentista.». Lectura aplicada: Archivar es por usuario en el laboratorio, igual que en la clínica. El dentista independiente archiva sin afectar la vista del laboratorio, y lo que archiva un usuario del laboratorio no afecta la vista del dentista ni la de la clínica. | Código | R-200 y R-201 | PEND-ACT-10, P-FLU-06, P-DAT-10 |
| DEC-CAP-70 | ¿Qué eventos de la bitácora ve el portal? | **Aprobada por David (2026-10-05).** Adoptar el catálogo de §9.8, con la columna «La clínica lo ve» | Código | R-215 | PEND-ACT-15 |
| DEC-CAP-73 | Datos de exocad sin muestra: `CustomAbutment`, pónticos reducido y prensado, carilla, incrustación, overlay, provisionales, Maryland, cementada y pilar prefabricado, dientes temporales; valores de `PracticeId`, `PatientId`, `TrayNo`, `Notes` y formato de `DateTime`; cómo exportar un diente con definitiva y provisional | **Aprobada por David (2026-10-05).** Vacíos los datos que la captura no tiene (`TrayNo`, banderas de escaneo); no exportar lo que no tenga muestra hasta probarlo | Código y configuración | R-153 | PEND-CLI-04, P-FLU-10 (4) |
| DEC-CAP-77 | **Retirada** (el ID no se reutiliza): preguntaba si se agregan notas internas en una orden entregada, y DP26 ya lo decidió («en una orden cerrada no se puede hacer nada»). Si alguien quiere una excepción para seguir quejas, se registra como propuesta de cambio a DP26, no como hueco | Retirada: no se pregunta | — | R-185 | P-FLU-16 |
| DEC-CAP-79 | Confirmar que un borrador no consume folio del laboratorio | **Aprobada por David (2026-10-05).** Folio solo cuando la orden deja de ser privada (publicar, enviar o registrar), como proponen R-35 y R-163; antes se identifica por su id. Exige mover la asignación del folio del alta al envío | Código y migración | R-35 y R-163 | P-FLU-19 |
| DEC-CAP-81 | ¿El folio externo debe ser único por laboratorio? | **Decisión de David (2026-10-05):** «¡NO debe existir un folio externo! Si un dentista manda su orden en folios que ya tenía del laboratorio antes de esta aplicación, se captura la orden pero NO el folio. El folio lo da el sistema al capturar la orden.». Lectura aplicada: No existe folio externo: la captura no lo pide, no lo guarda ni lo muestra en ninguna pantalla, hoja o impresión. Si el pedido llega en una hoja con un folio anterior, se captura la orden sin ese folio; el único folio es el que da el sistema al registrar (R-35). `order_header_versions.origin_reference` deja de usarse para esto (cambio de modelo descrito en §5 y §14, sin código). Se retiran V-036, la fila del glosario y el límite de 40 de DP25 para ese campo; CA-035 se ajusta; DEC-CAP-49 (c) ya no menciona el folio externo. | Código | R-35 | P-DAT-04 |
| DEC-CAP-82 | **Confirmación de una regla decidida, no un hueco:** DP28 (al menos un elemento, «sin él no se guarda») se aplica al enviar, registrar y convertir. ¿Confirma David que no se exige al guardar un borrador privado ni al publicar un presupuesto? | **Aprobada por David (2026-10-05).** Confirmar la lectura de R-133: exigirlo al enviar, registrar y convertir (V-292), no en el borrador ni en el presupuesto | Código | R-133 | P-DAT-06 |
| DEC-CAP-83 | Motivos del descuento por línea y del cambio de fecha compromiso: ¿salen de un catálogo o son texto? | **Decisión de David (2026-10-05):** «Una lista de motivos general propuesta por el sistema, más un campo de texto de hasta 500 caracteres.» Lectura aplicada: Los motivos del descuento por línea y del cambio de fecha compromiso salen de una lista general que propone el sistema (igual para todos los laboratorios), más un texto de hasta 500 caracteres. Elegir un motivo de la lista es obligatorio; el texto es opcional, salvo con «Otro», donde es obligatorio (1 a 500). El contenido inicial de cada lista es una propuesta para que David la confirme; siempre incluye «Otro». En el cambio de fecha, la lista incluye la urgencia (DEC-CAP-84). | Código | R-104, R-127, R-199 y R-236 | P-DAT-07 |
| DEC-CAP-84 | ¿Un trabajo urgente sube la prioridad de producción? | **Decisión de David (2026-10-05):** «La fecha sí se puede mover en urgencia, pues en cualquier lugar, si se trata de urgencia, se le da prioridad y pasa antes que todos los formados en la fila; así que un trabajo urgente sí puede mover fecha de entrega y debe pasar antes que cualquier trabajo normal, pues de eso se trata la urgencia, y por ende se cobra más.». Lectura aplicada: Un trabajo urgente pasa antes que cualquier trabajo normal en producción, y su urgencia sí puede mover la fecha de entrega. Esto cambia DP16 en la parte de urgencia («ni las pruebas ni la urgencia la mueven»): las pruebas siguen sin moverla. Al marcar la urgencia o fijar su %, el laboratorio puede adelantar la fecha compromiso de ese trabajo por debajo de la propuesta, con la urgencia como motivo de la lista (DEC-CAP-83); la propuesta en días hábiles no cambia sola, porque no hay días de urgencia configurados. La prioridad: la urgencia de cada trabajo viaja con su UP a Producción, que la atiende antes que cualquier trabajo normal; el orden de la fila lo aplica Producción y se pide en §14 como cambio a ese módulo, sin editarlo. R-130 deja de decir «La urgencia no mueve la fecha compromiso» y «si la urgencia la sube es DEC-CAP-84». | Código | R-130 y R-234 | P-DAT-08 |
| DEC-CAP-87 | ¿La fecha deseada y la fecha compromiso llevan hora? | **Aprobada por David (2026-10-05).** Solo fecha. **Cambiada por David (2026-10-19):** la fecha deseada admite hora opcional; la compromiso sigue solo fecha | Código | R-121, R-122 y R-127 | P-DAT-21, P-VAL-18 |
| DEC-CAP-88 (lo decide Inventarios) | ¿La demanda de material de un trabajo suma también la receta del concepto de material de sus líneas? | **Aprobada por David (2026-10-05).** Sí, con una versión nueva del esquema del evento que acuerde Inventarios; mientras tanto nada cambia en la demanda | Código | R-178 | P-DAT-22 |
| DEC-CAP-92 | Con 0 días hábiles y recepción en un día cerrado, ¿cuál es la propuesta? | **Aprobada por David (2026-10-05).** La de R-126: el mismo día si abre; si no, el siguiente día que abre (deducción) | Código | R-126 | PEND-CLI-14 |
| DEC-CAP-96 | ¿Qué límite tienen los textos que DP25 no nombra: descripción del trabajo, observaciones al devolver, cédula y datos clínicos de texto? (El «Otro» de cualquier lista ya es 100 por DP25: V-037 y V-039.) | **Aprobada por David (2026-10-05).** Conservar los valores de Inovatech (§8.3) y fijar los demás con el mismo criterio. La parte de la cédula queda **retirada por decisión de David (2026-10-05, DEC-CAP-72):** no existe ningún campo de cédula y no se le fija límite | Código | R-220 | P-VAL-04 |
| DEC-CAP-97 | ¿Hay un tope de cantidad por línea? | **Decisión de David (2026-10-05):** «Un tope fijado por el laboratorio en su configuración, con un mensaje claro como «La cantidad máxima es 50».». Lectura aplicada: El tope de cantidad por línea lo fija el laboratorio en su configuración, con mensaje claro («La cantidad máxima es {tope}»); nunca se recorta en silencio. Sin tope configurado, solo se valida el formato (R-222). | Código | R-222 y R-248 | P-VAL-05 |
| DEC-CAP-98 | ¿El plan de pruebas es de cada trabajo o de la orden? | **Aprobada por David (2026-10-05).** De cada trabajo, porque el catálogo es por tipo y subtipo (C15) | Código | R-137 | P-VAL-08 |
| DEC-CAP-99 | Una fecha compromiso anterior a la recepción, ¿se bloquea? ¿Cómo se captura CASO-064 en las pruebas? | **Aprobada por David (2026-10-05).** Bloquear (V-055); en las pruebas, CASO-064 espera el bloqueo (A-14) | Código | R-127 | P-VAL-11 |
| DEC-CAP-100 | Las capturas del laboratorio, ¿pasan por aceptación o nacen aceptadas? | **Decisión de David (2026-10-05):** «El estado de una orden creada por cualquier canal de la clínica o del dentista independiente es «En revisión». El único que puede pasar una orden de «En revisión» a «Aceptada» es el laboratorio. Y el único que puede pasar de capturar la orden a «Aceptada» inmediatamente después de salvar es el laboratorio, por medio de quien está autorizado a capturar. Es el laboratorio quien tiene la prerrogativa en todo momento de que la orden pase de «En revisión» a «Aceptada». Aun los dentistas cometen errores al capturar y su único filtro es el laboratorio.». Lectura aplicada: Toda orden que crea la clínica o el dentista independiente, por cualquier canal, nace «Por aceptar»; solo el laboratorio la pasa a «Aceptada»; nadie del portal acepta. Solo el laboratorio puede registrar y aceptar en el mismo paso, por medio de quien está autorizado a capturar. Se conservan las cuatro maneras de guardar de R-160; «Registrar y aceptar» la tiene el personal del laboratorio autorizado a capturar, según los roles que fija el laboratorio. | Código | R-160 | P-VAL-14 |
| DEC-CAP-102 | ¿El personal de la clínica marca la urgencia en nombre del dentista? | **Aprobada por David (2026-10-05).** Sí, y queda registrado quién. Desde el 2026-10-19 (Decisión de David) solo si el laboratorio habilitó la urgencia para ese cliente (R-129) | Código | R-129 | P-VAL-17 |
| DEC-CAP-103 | ¿Cada conector mayor del removible declara su arcada? | **Aprobada por David (2026-10-05).** Sí (R-79); mientras tanto no se filtra por arcada. **Precisada por David (2026-10-21, decisión 10 de cierre):** catálogo de conectores mayores por arcada, que da de alta el laboratorio, sin valores de fábrica; no obligatorio hasta ORD-01 | Código | R-79 | P-VAL-24 |
| DEC-CAP-104 | ¿Cada concepto declara los materiales que admite? | **Aprobada por David (2026-10-05).** Mientras tanto, solo se exige material activo de su tipo | Código | R-66 | P-VAL-25 |
| DEC-CAP-105 | ¿Qué datos pide un servicio sobre un trabajo existente? | **Aprobada por David (2026-10-05).** La orden y el trabajo originales, si los hizo el laboratorio, o una descripción (R-89); V-184 pide la descripción | Código | R-89 | P-VAL-28 |
| DEC-CAP-107 | ¿El plan de pruebas puede marcar que una prueba espera a la anterior? | **Aprobada por David (2026-10-05).** Las dos cumplen DP27; mientras tanto, sin espera obligatoria | Código | R-138 | Diferencia entre borradores |
| DEC-CAP-108 | Exocad: ¿qué se libera antes de pasar las dos pruebas? | **Aprobada por David (2026-10-05).** Mientras tanto, nada se presenta como terminado y las estructuras no se exportan (R-154 y R-157) | Código | R-157 | Diferencia entre borradores |
| DEC-CAP-109 | Calculadora de verificación (`calc-spec.mjs`): ¿se rehace para probar la forma, además del dinero? | **Aprobada por David (2026-10-05). Hecha el mismo día:** calc-spec v2, con 79 trabajos (uno por UP), total 70/70 y sondas 44/44. Rehacerla con un trabajo por UP, las clases de §5.5, los materiales dados de alta en Implantes, la forma (a) de CASO-003 y CASO-028, la arcada como dato faltante y las sondas S-38 a S-41; el total no debe cambiar | Código (de verificación, no del sistema) | R-29, R-45, R-96, R-104; §7.10 | Revisión del cálculo |

### 15.4 Efecto sobre fichas que ya existen en Inovatech

Retirada el 2026-12-04: era historial.

### 15.5 Cómo insertar las fichas

Retirada el 2026-12-04: era historial.

### 15.6 Correspondencia con los pendientes de las secciones

Retirada el 2026-12-04: era historial.

### Notas de reglas por respuestas del laboratorio (S2-A, fechas y cobros)
- Días hábiles por tipo (respuesta 5 del cuestionario, David 2026-10-22): el ajuste `captura.dias_habiles_tipo` guarda días por tipo de trabajo y nace sin valor. La fecha propuesta usa los días del concepto; si no los tiene, los de su tipo; si ninguno, `CONFIGURACION_PENDIENTE` (409). Sin migración: hoy los conceptos activos siguen exigiendo días (CHECK de 105), de modo que la herencia actúa cuando esa exigencia se relaje.
- Urgencia (respuesta 16 del cuestionario, David 2026-10-22): marcar una orden urgente no acorta la fecha compromiso propuesta; fijado con prueba.
- Atraso (respuesta 18 del cuestionario, David 2026-10-22): se cuenta en días hábiles del calendario del laboratorio (días abiertos entre el vencimiento, sin incluirlo, y hoy); con varios trabajos manda el compromiso más tardío de la orden. Sin calendario válido se conservan los días naturales.
- Repetición (respuesta 22 del cuestionario, David 2026-10-22): se cobra con la lista de precios vigente hoy, no con la de la orden original; ya era así y lo fija la prueba s37.

### Respuestas 26, 33 y 9 del cuestionario (S2-B, David 2026-10-22)

- **R26 · Sucursal.** Obligatoria cuando la clínica tiene sucursales activas; `branch_required` se deriva, ya no se elige (respuesta 26 del cuestionario, David 2026-10-22). Sustituye a DEC-CAP-80 en lo que decía «cada clínica decide».
- **R33 · Urgencia solo Premium. Sustituida por N1 (David, 2026-11-09, «Solo casilla por cliente»):** la urgencia se habilita solo con la casilla por cliente (`urgent_allowed`); `captura.urgencia` (`segmentos_permiten`) se retiró y Premium no hereda urgencia. Texto del 2026-10-22: El cliente puede pedir urgencia si su segmento está en el ajuste `captura.urgencia` (`segmentos_permiten`, lista vacía de fábrica) o si tiene activa la versión por cliente (migración 190); si no, solo el laboratorio la marca al aceptar (respuesta 33 del cuestionario, David 2026-10-22). Qué segmentos van en la lista lo decide el laboratorio.
- **R9 · Lista que crece.** Quien captura (`ordenes.crear`) agrega un sistema o una conexión de implante desde la captura («Agregar…»), con la validación de atributos de `captura-catalogos-config.js` y auditoría `catalogo_alta_en_captura`; sin editar ni desactivar; la clínica del portal no puede (403) (respuesta 9 del cuestionario, David 2026-10-22). Migración 204.

### Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22)
- La retención admite además `cemento_atornillada` («Cemento-atornillada») en los CHECK, el contrato, el odontograma y las etiquetas (migración 209).
- Un concepto puede pedir 12 datos clínicos más, ninguno por defecto: `guia_color` (Chromascop, Vita, Vita 3D), `dimension_cervical` y `diseno_digital_folio` (texto de 1 a 100), `altura_pilar`, `diametro_pilar` y `altura_gingival` (mm > 0, hasta 2 decimales), `angulacion_pilar` (0, 17 o 30) y los sí/no `manchas_blancas`, `caracterizacion_cervical`, `envia_fotos`, `requiere_diseno_digital`, `envio_en_ruta`. Se validan en el trigger `capture_check_line`, en el dominio (422 `DETALLE_CLINICO_INVALIDO`), y se muestran en captura, detalle y hoja impresa.
- Sin cambio: pruebas = catálogo `pruebas`; pilar personalizado en zirconia y cerámica rosa = conceptos de clase extra con precio; marca y conexión ya existen (204); «Material que deja» ya se ofrece con casillas (`elementos_enviados` filtrado por `tipos_trabajo`) y se guarda en `order_sent_items`. La compuerta de regreso es de Logística, no de Captura.
- Exocad solo asigna `atornillada_directa`.
- **Pendiente:** `cemento_atornillada` queda sin equivalencia en la exportación.

### Importación de clientes desde Excel (respuesta 25 del cuestionario, David 2026-10-22)
- Los clientes existentes se cargan desde un libro `.xlsx` en Configuración › Dentistas, clínicas y matrices › «Importar clientes desde Excel». Permiso: el mismo que da de alta clientes (`dentistas.gestionar`). Solo clínicas; sin valores de fábrica.
- David: vigilar la seguridad para que no se acepten archivos modificados. Filtro previo en el servidor (`xlsx-seguro.js`): solo `.xlsx` con firma ZIP, máximo 5 MiB, límites de zip, sin macros, ActiveX, objetos incrustados, vínculos externos, interfaz personalizada, fórmulas, DOCTYPE/ENTITY ni textos que empiecen por `= + - @`. Rechazo: 422 `ARCHIVO_RECHAZADO` con motivo, bitácora (motivo, tamaño y nombre) y el archivo no se guarda.
- Validación sin efectos con error por fila; la carga revalida bajo bloqueo, entra completa o no entra, con bitácora. Migración 207.

### Importación de dentistas desde Excel (ARR-06, laboratorio y David 2026-11-09)
- Configuración › Dentistas, clínicas y matrices › «Importar dentistas desde Excel». Permiso `dentistas.gestionar`. Mismo
  filtro de archivo (`xlsx-seguro.js`), validación sin efectos por fila y carga bajo bloqueo, completa o nada, que la
  importación de clientes. Rutas `GET|POST /api/v1/dentistas/doctores/importacion/{plantilla,validacion}` y el comando
  `POST /api/v1/dentistas/doctores/importacion` (`modulos/dentistas-importacion.js`). Migración 221: registra el comando
  `importarDentistas` y lo admite en `crm_upsert_customer`, `crm_upsert_dentist` y `crm_set_dentist_link`.
- Formato del ejemplo que recibió el laboratorio (decisiones §2): hoja «Dentistas»; encabezado en el renglón 1 o 2.
  Columnas: Nombre del dentista * (hasta 160), Clínica (el nombre de UNA clínica existente: un dentista pide por una
  sola clínica o por su cuenta independiente, DP30; un renglón con varias da error), Código
  (opcional, único), Especialidad (Prostodoncia, Removible, Implantología, Ortodoncia, Endodoncia o General), Teléfono,
  Correo y Canal preferido (WhatsApp, Teléfono, Correo o App).
- Los renglones cuyo nombre empieza con «EJEMPLO» se ignoran con advertencia. Un nombre o código que ya existe, o que se
  repite en el archivo, es error de su renglón; una clínica inexistente o ambigua, o más de una, también.
- Clínica vacía = dentista independiente: se crea el dentista y su cuenta de cliente propia con su nombre, en estado
  «activo» (David, 2026-11-09). Si `permitir_independientes` está apagado o «activo» no es estado inicial admitido en
  `clientes.transiciones`, ese renglón da error. La clasificación del dentista queda vacía; nada viene precargado.
- **Pendiente:** ARR-06: los selectores de dentistas en captura, portal y tablero pasan a búsqueda o paginación para 2000.
