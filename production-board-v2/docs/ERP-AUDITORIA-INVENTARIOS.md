# Auditoría del módulo de Inventarios (perfil `erp`)

Fecha: 2026-10-04 (America/Mexico_City). Tipo: auditoría de extremo a extremo con comprobaciones ejecutadas en una base
desechable. **No implementa correcciones ni aprueba decisiones.** Todo lo que este documento llama «recomendación» está
pendiente de su aprobación.

Objeto: `lab-inovatech-mancilla/production-board-v2`, que contiene el backend y la base de datos del tablero LABDEN 2.0
para el laboratorio Innovatech, perfil `erp`. Se evaluó dentro del alcance de un ERP de **un solo laboratorio**: no se
añadieron requisitos SaaS, multiempresa ni de plataforma.

---

## 0. Identificación, método y límites

### 0.1 Identificación del objeto

- **Raíz auditada:** `production-board-v2`.
- **No es un repositorio git.** `git status` responde «no es un repositorio git» en la raíz y en `production-board-v2`,
  y no hay ningún `.git` hasta tres niveles. Por eso no hay rama, commit ni diferencias locales que reportar. La versión se
  identifica así:
  - migraciones `001` a `039`; la última es `039_altas_retiros_trabajos.sql`, del 2026-10-04 a las 06:10;
  - estado declarado en `_analisis/ESTADO.md`, del 2026-10-04 a las 06:18: bloques A a G y pendientes técnicos terminados,
    con el bloque D detenido;
  - respaldos previos en `_respaldos/` (no se tocaron).
- **Contradicción registrada.** `AGENTS.md`, en la raíz de `lab-inovatech-mancilla`, exige «mínimo rama master y dev» y que
  los cambios vayan a `dev`. El espacio de trabajo no tiene git, así que esa regla no puede cumplirse ni verificarse aquí.
  No se resolvió: no se creó ningún repositorio.
- **Reglas aplicables leídas:**
  - `lab-inovatech-mancilla/AGENTS.md`;
  - `lab-inovatech/AGENTS.md`, el repositorio de origen, con las reglas de seguridad, dominio y verificación que citan los
    documentos ERP;
  - `docs/ERP-DISENO.md`, `docs/ERP-MATRIZ-COBERTURA.md`, `docs/ERP-PENDIENTES.md`, `docs/ERP-DECISIONES-PENDIENTES.md` y
    `docs/ERP-LOCAL-MAC.md`;
  - `_analisis/informes-modulos/inventarios.md`;
  - `lab-inovatech/docs/auditoria/piloto-inventario/registro-decisiones.md`;
  - los contratos `apps/api/src/contracts/inventory-*.contract.md`.
- **Naturaleza del sistema: backend real con persistencia; no es un prototipo.** Lo componen:
  - Fastify 5 y PostgreSQL 18;
  - un libro mayor append-only con saldo mantenido por disparador;
  - comandos idempotentes;
  - permisos validados en el servidor;
  - una interfaz React conectada a la API.

  Los datos son **sintéticos** y el uso es solo local. No hay producción ni datos reales.

### 0.2 Grados de evidencia

| Marca | Significado |
|---|---|
| **A:E*n*** | **Probado** en esta auditoría: comprobación ejecutada contra PostgreSQL real en una base desechable (§8.2). |
| **T#*n*** | **Probado** en esta auditoría con la suite existente `apps/api/test-erp/inventarios.test.js` (prueba número *n*); se ejecutó entera, 18/18. |
| **Obs** | **Observado** en el código, citado con `archivo:línea`. No se ejecutó en esta auditoría. |
| **Doc** | **Documentado** en las especificaciones o documentos del repositorio. |
| **Inf** | **Inferido**: deducción explícita sin confirmación ejecutada. |

Abreviaturas de rutas (relativas a `apps/api/`):
- `ops` = `src/modulos/inventarios/operaciones.js`
- `abast` = `…/abastecimiento.js`
- `abast-sql` = `…/abastecimiento-sql.js`
- `lect` = `…/lecturas.js`
- `maes` = `…/maestros.js`
- `cont` = `…/conteos.js`
- `recall` = `…/recall.js`
- `surt` = `src/surtido.js`
- `inv` = `src/inventory.js`
- `disp` = `src/stock-availability.js`
- `dom` = `src/dominio/inventarios.js`
- `rec` = `src/recepcion.js`
- `mig0NN` = `migrations/0NN_*.sql`
- `s055` = `src/semillas/055_inventarios.js`
- `s010` = `src/semillas/010_base_erp.js`

### 0.3 Qué cuenta como requisito aprobado

Se usó la regla de `docs/ERP-DECISIONES-PENDIENTES.md` §0.1. Para inventarios solo hay **una** decisión aprobada por el
usuario:

- **016 (2026-09-27): recepción de material.** Solo lotes vigentes con vencimiento conocido, referencia obligatoria y no
  única, `inventario.recibir` para registrar e `inventario.leer` para consultar, y alta de lote dentro de la recepción.
  Fuente: `mig016:2-5` y `registro-decisiones.md`.

Hay además un **contrato** que el código declara autorizado, pero que no figura en el registro de decisiones:

- **Contrato H1 del surtido** (`surt:16`, `contracts/inventory-surtido.contract.md:100`). Incluye la regla «E < C rechaza
  por déficit sin reasignar».

Todo lo demás es diseño técnico reversible, una recomendación o una decisión pendiente. Ningún requisito aprobado de
inventario resultó incumplido (§4.2).

### 0.4 Límites de esta evaluación

- **No se ejecutaron pruebas de navegador.** La interfaz se revisó en el código, rastreando de cada pantalla a su API. Las
  pruebas E2E de fases anteriores (t9, t13, cierre y bloque A) se citan, pero no se repitieron.
- **No se reinició PostgreSQL.** La persistencia se comprobó reiniciando la API y releyendo desde otra conexión (A:E12). La
  persistencia tras recrear los contenedores consta de la fase de verificación final (`_analisis/ESTADO.md`), no de esta
  auditoría.
- **No se repitieron las suites heredadas** de surtido y recepción (h021: S11–S15, P03, R10–R12). Ahí consta la
  concurrencia del surtido y la recepción heredados.
- **No se simuló el paso del tiempo.** La caducidad se evaluó en el código; su efecto en las reservas se infirió de la misma
  regla que se probó con una retención (A:E6).
- **Revisión solo estática** de lo siguiente: compras y reorden (salvo la suite T#11–#12), recall, Finanzas e Inteligencia.
  Lo marco **Obs** o **Inf**.
- **Sin datos reales ni volumen.** No se midió el rendimiento. Los costos se calculan recorriendo todo el libro mayor en cada
  consulta (`mig026:675-738`), y con volumen real ese costo crecerá. **No evaluable sin datos.**

---

## 1. Dictamen ejecutivo

**Estado real.** El módulo de Inventarios es un **motor transaccional real y bien construido en su núcleo**:
- libro mayor append-only como única fuente del saldo;
- saldo que nunca queda negativo;
- bloqueos ordenados por almacén y artículo;
- comandos idempotentes y atómicos;
- permisos validados en el servidor;
- lotes con vencimiento obligatorio;
- retenciones que la base de datos hace cumplir.

Se comprobó ejecutando:
- carreras por la última unidad: 13 de 13 resueltas sin sobregiro;
- un fallo a mitad de una transferencia: sin escrituras parciales;
- el reenvío con la misma clave: un solo efecto;
- la conciliación global libro↔saldo: 0 descuadres;
- la suite existente: 18 de 18.

**Capacidades utilizables hoy, con las salvedades de §4:**
- maestros de artículos y almacenes;
- recepción general y contra orden de compra;
- traspasos;
- mermas y bajas con motivo;
- retenciones y recall de lote;
- conteos con aprobación;
- reorden y compras;
- consumo por trabajo y UP;
- unidades abiertas (discos fraccionados);
- kardex y valuación configurable.

**Riesgos que hoy impiden confiar en las cifras**, en orden de gravedad:

1. **Una devolución puede crear existencia inexistente.** Dos devoluciones simultáneas del mismo trabajo y lote hacia
   almacenes distintos se aceptan las dos y superan lo entregado (A:E8: 3 de 3). El saldo y el valor suben sin material
   físico.
2. **Las reservas nunca se liberan solas**:
   - nacen al dar de alta la orden, antes de la revisión (A:E14);
   - siguen comprometidas después de entregar la UP (Obs `dominio/flujo.js:147-171`);
   - no existe cancelación de orden;
   - el pendiente sin consumir de un disco atribuido por piezas queda reservado para siempre (A:E15: 0.875 disco por cada
     corona).

   Con el tiempo esto baja la existencia libre, provoca faltantes falsos y compras de más.
3. **El mismo material puede cargarse dos veces a un trabajo.** El surtido ya es una salida definitiva y el consumo es otra.
   Registrar ambos para la misma pieza duplica el descuento y el costo, sin aviso (A:E1: demanda 1, neto 2).
4. **Un reintento puede duplicar movimientos.** Los comandos nuevos del módulo generan una clave de idempotencia por intento
   en la interfaz. Si se pierde una respuesta y se vuelve a pulsar, se duplica el consumo, la merma o el traspaso (A:E2; los
   flujos heredados sí conservan la clave).
5. **El costo histórico no está congelado.** Editar el costo de referencia cambia el costo de consumos ya registrados
   (A:E13: de 10.00 a 20.00 en el mismo movimiento). Los márgenes de Finanzas e Inteligencia de periodos pasados cambian sin
   rastro.
6. **Un déficit bloquea todo el artículo.** Si una retención, una caducidad o una merma deja la existencia por debajo de lo
   reservado, ninguna reserva de ese artículo y almacén puede surtirse ni consumirse, aunque haya material bueno. Así lo
   exige el contrato H1, pero no hay salida salvo cancelar reservas a mano (A:E6).

**Lo que falta con justificación operativa:**
- reversión controlada de entradas y salidas;
- evaluación de aptitud en las devoluciones;
- devolución a proveedor;
- carga inicial con costo;
- gestión de recetas desde el sistema (hoy solo por semilla);
- consultas de valor y saldo a una fecha;
- exportación.

Las extensiones dentales de remanentes, atributos técnicos y material del cliente están ausentes y dependen de decisiones
(§6).

**Uso confiable.** No se recomienda operar con existencias reales mientras sigan abiertos los riesgos 1, 2 y 4 de la lista
anterior, que se corrigen sin decisiones de negocio (etapas 1 y 2 de §7), y mientras no se decida el ciclo de vida de las
reservas (DEC-INV-2).

---

## 2. Matriz completa

**Estados:** Implementada y comprobada · Implementada sin verificar · Parcial · Simulada · Ausente · No aplica justificado.

**Prioridad:**
- **P0:** compromete la integridad del saldo o de la reserva.
- **P1:** necesaria antes de operar con datos reales.
- **P2:** mejora operativa importante.
- **P3:** opcional o condicional.

Los defectos se detallan aparte en §4.1. Una capacidad puede estar implementada y tener un defecto.

### Bloque 1 · Artículos y materiales

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C1.01 | Identidad única: código único e inmutable | Base necesaria | Rec.: conservar | Implementada y comprobada | `mig006:24-32`; `mig026:636-644`; T#3 | — | Conservar | — | No |
| C1.02 | Categorías | Base necesaria | — | Implementada y comprobada | `mig026:118-139` (catálogo `categorias_inventario`); T#3 | — | Conservar | — | No |
| C1.03 | Variantes de un material (tono, espesor) | Condicional | — | Ausente | Sin campo en `maes:232-241` ni en `mig026:118-139` | Cada combinación es un SKU distinto: manejable con un catálogo corto | Resolver con atributos técnicos (C14.01) si se necesita | P3 | Sí (DEC-INV-11) |
| C1.04 | Unidad base | Base necesaria | — | Implementada y comprobada | FK (sku, unit) en movimientos y recetas `mig006:24-32,77,95`; `UNIDAD_INMUTABLE` `mig026:644` | — | Conservar | — | No |
| C1.05 | Precisión por unidad | Base necesaria | Rec.: unidades discretas enteras salvo unidad abierta | Parcial | `numeric(14,4)` global; 5 decimales → 400 y consumo de 0.3 «disco» aceptado (A:E5) | Un disco o un tornillo se fracciona fuera del flujo de unidades abiertas; quedan saldos sin significado físico (1.7 discos) | Indivisibilidad o precisión por unidad o artículo | P2 | Sí (DEC-INV-7) |
| C1.06 | Presentaciones de compra | Base necesaria | — | Parcial | `purchase_unit`/`purchase_factor` en `mig026:124-125`; solo redondean la sugerencia (`abast:106`, `abast-sql:45`) | La OC y la recepción van en la unidad de existencia; la conversión se hace de memoria | Capturar OC y recepción en presentación con el factor fijo | P2 | No |
| C1.07 | Conversiones de unidad | Condicional | — | Parcial | Solo el factor fijo de compra a existencia, sin efecto en movimientos | Igual que C1.06 | Igual que C1.06 | P3 | No |
| C1.08 | Lotes | Base necesaria | **Aprobado 016** | Implementada y comprobada | `mig006:33-41`; `mig016:2-5,41-50`; T#4–#7; A:E1 | — | Conservar | — | No |
| C1.09 | Series | Condicional | — | Ausente | INV-02 (`ERP-DECISIONES-PENDIENTES.md:992`) | Sin trazabilidad unitaria (p. ej., componentes de implante) | Solo si hay obligación de trazabilidad | P3 | Sí (INV-02) |
| C1.10 | Artículos sin caducidad | Condicional | **Aprobado 016** exige vencimiento | Ausente (por decisión) | `mig016:2-5`; la semilla pone 900 días a una fresa (`s055:162`) | No perecederos registrados con fechas inventadas | Tipo «sin caducidad» explícito si se reabre 016 | P2 | Sí (INV-02) |
| C1.11 | Códigos alternativos o de barras | Condicional | — | Ausente | Sin campo (`maes`, `mig026`) | No se busca por el código del fabricante o proveedor | Tabla de códigos alternos, junto con el escaneo | P3 | Sí (E-09) |
| C1.12 | Fichas técnicas y adjuntos del artículo | Condicional | — | Ausente | Entidades de archivo: merma, conteo, recall y orden_compra (`modulos/inventarios.js:15-21`) | Hojas de seguridad e instructivos fuera del sistema | Registrar `articulo` como entidad de archivos (patrón existente) | P3 | No |
| C1.13 | Desactivación sin perder historial | Base necesaria | — | Implementada y comprobada | `mig026:645-656`; T#3 (desactivar y reactivar) | No revisa solicitudes abiertas; una OC creada desde solicitudes no revisa que el SKU esté activo (Obs `abast:342-359`) | Validar el SKU activo en esos dos puntos | P3 | No |

### Bloque 2 · Almacenes y custodia

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C2.01 | Almacenes (alta, edición, tipo, desactivación con reglas) | Base necesaria | — | Implementada y comprobada | `mig026:56-68,595-624`; `maes:62-140`; T#2 | — | Conservar | — | No |
| C2.02 | Ubicaciones internas | Condicional | — | Parcial | Puntero informativo (lote, almacén) → ubicación (`mig026:82-93`) | No hay saldo por ubicación | Suficiente para un laboratorio; ampliar si hay varias zonas físicas | P3 | Sí (DEC-INV-11) |
| C2.03 | Saldos por ubicación | Condicional | — | Ausente | `stock_balances` sin ubicación (`mig006:110-118`) | — | Posponer | P3 | Sí (DEC-INV-11) |
| C2.04 | Almacén o zona de producción | Base necesaria | — | Implementada y comprobada | Tipo `produccion`; PRODUCCION sembrado; A:E4, A:E5 | — | Conservar | — | No |
| C2.05 | Tránsito | Condicional | — | Ausente (justificable) | Traspaso atómico de dos movimientos (`ops:707-726`; A:E4) | Correcto con una sede; con varias sedes faltaría el estado «en tránsito» | Solo si hay multisede | P3 | Sí (DEC-INV-11) |
| C2.06 | Cuarentena | Base necesaria | — | Parcial | Retenciones (`mig026:176-220`; T#4, A:E6). El tipo de almacén `cuarentena` no tiene efecto (`dom:46-51`). Un lote retenido no se puede trasladar (`ops:714`; T#4) | La cuarentena es un estado, no un lugar: no se registra el traslado físico de lo retenido a la zona de cuarentena | Permitir el traslado de un lote retenido a un almacén `cuarentena`, conservando la retención | P2 | No |
| C2.07 | Transferencias parciales | Base necesaria | — | Implementada y comprobada | `ops:112-133,707-726`; T#4; A:E4 | Usa el tipo `ajuste` en el libro; el sentido lo da `inventory_transfers` | Conservar | — | No |
| C2.08 | Material en terceros (fresado externo, maquila) | Condicional | — | Ausente | Sin tabla ni campo (búsqueda en 006, 016, 026 y `src`) | El material enviado fuera no deja custodia | Solo si la operación lo usa | P3 | Sí (DEC-INV-10) |
| C2.09 | Propiedad propia, del cliente o en consignación | Condicional | — | Ausente | Igual que C2.08 | El material aportado por la clínica se mezclaría con el propio y se valuaría | Igual que C2.08 | P2 | Sí (DEC-INV-10) |
| C2.10 | Restricción de permisos por almacén | Condicional | — | Ausente | Permisos con alcance laboratorio (`mig026:25-39`; `comun.js` `labScope`) | Quien tiene el permiso opera todos los almacenes | No hace falta con un almacén principal | P3 | Sí (DEC-INV-11) |

### Bloque 3 · Entradas

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C3.01 | Inventario inicial | Base necesaria | — | Parcial | Solo la recepción general, sin costo (`rec:30-33`); existencia de migración (`mig006:233-237`) | La carga de arranque entra sin costo (cae al de referencia o al promedio) y sin documento propio | Comando o importación de saldo inicial con costo y evidencia | P1 | Sí (DEC-INV-9) |
| C3.02 | Recepción general | Base necesaria | **Aprobado 016** | Implementada y comprobada | `rec:90-164`; usada en T y en A:E1–E15 | No lleva costo, proveedor ni OC | Conservar; orientar a la recepción contra OC | — | No |
| C3.03 | Vínculo con compras (recepción contra OC) | Base necesaria | — | Implementada y comprobada | `abast:441-526`; T#12 | Si una mercancía de OC se recibe por la vía general, la OC sigue abierta y se pierde el costo de compra (Obs) | Advertir o impedir esa vía | P2 | No |
| C3.04 | Recepciones parciales | Base necesaria | — | Implementada y comprobada | `abast:519-520`; T#12 | — | — | — | No |
| C3.05 | Diferencias en la recepción | Base necesaria | — | Parcial | Tolerancia de sobre-recepción (`abast:486-495`); cierre con faltante y motivo (`abast:423-438`) | No hay registro de la diferencia (faltante, sobrante, dañado al llegar) ligado a la recepción | Línea de diferencia con motivo y evidencia | P2 | No |
| C3.06 | Lote y vencimiento en la recepción | Base necesaria | **Aprobado 016** | Implementada y comprobada | `abast:460-483`; `rec:115-137`; T#12 | — | — | — | No |
| C3.07 | Fechas del laboratorio | Base necesaria | — | Implementada y comprobada | `disp:8-22`; `dom:25-27` | No admite movimientos con fecha pasada (correcto) | — | — | No |
| C3.08 | Estado inicial (recibir retenido o en inspección) | Condicional | — | Ausente | Sin campo; la semilla retiene después de recibir (`s055:258-260`) | El material sin inspeccionar queda disponible al instante | Opción «recibir retenido» por artículo o categoría | P2 | Sí (DEC-INV-8) |
| C3.09 | Evidencias de la recepción | Condicional | — | Parcial | Solo se adjuntan a la OC (`modulos/inventarios.js:19`) | La recepción general no admite evidencia | Registrar la entidad `recepcion` | P3 | No |
| C3.10 | Entrada de productos fabricados | Responsabilidad de otro módulo (Producción) | — | No aplica justificado | El producto es a medida y se sigue como UP (`ERP-DISENO.md` §2.2) | — | — | — | Confirmar (DEC-INV-11) |
| C3.11 | Reversión controlada de una entrada | Base necesaria | — | Ausente | No existe la ruta (A:E10: la única candidata es `/devoluciones`); `stock_receptions` es inmutable (`mig016:31`) | Una recepción errónea solo se compensa con merma o conteo, sin vínculo al documento ni reversión del costo | Contramovimiento ligado, solo con saldo suficiente; si ya hubo consumo, nota de corrección | P1 | Sí (DEC-INV-6) |

### Bloque 4 · Salidas y consumos

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C4.01 | Salidas justificadas | Base necesaria | — | Implementada y comprobada | Merma con catálogo de motivos (`ops:201-217,730-753`); T#5 | El motivo del traspaso es opcional | — | — | No |
| C4.02 | Entrega a producción separada del consumo | Base necesaria | — | Parcial, con defecto de diseño | El surtido es una salida definitiva cargada al trabajo (`surt:138-146`); el consumo es otra salida (`ops:36-98`). A:E1: surtido 1 + consumo 1 del mismo material → neto 2 con demanda 1 | No hay custodia de producción por trabajo; el mismo material se puede cargar dos veces sin aviso | Ver DEC-INV-1 | **P0** | Sí (DEC-INV-1) |
| C4.03 | Consumo real por trabajo o UP | Base necesaria | — | Implementada y comprobada | `ops:260-285`; T#6; A:E1 | — | — | — | No |
| C4.04 | Consumo por estación y persona | Base necesaria | — | Implementada y comprobada | `station_id`/`staff_id` (`mig026:324`); T#6 | — | — | — | No |
| C4.05 | Consumo parcial | Base necesaria | — | Implementada y comprobada | A:E5 | Ver C1.05 | — | — | No |
| C4.06 | Despachos al cliente | Responsabilidad de otro módulo (Logística) | — | No aplica justificado | Logística mueve UP, no existencias (`mig028:11,21`) | — | — | — | No |
| C4.07 | Material enviado a terceros | Condicional | — | Ausente | — | — | — | P3 | Sí (DEC-INV-10) |
| C4.08 | Merma | Base necesaria | — | Implementada y comprobada | T#5; A:E3 | No se imputa a ninguna orden (`dominio/rentabilidad.js:13`) | Ver DEC-INV-5 | P2 | Sí (DEC-INV-5) |
| C4.09 | Pérdida o baja | Base necesaria | — | Implementada y comprobada | T#5 (baja de un lote vencido) | «Baja solo de material no apto» es una regla solo de pantalla (`MovimientoSheet.jsx:17`; `PorCaducar.jsx:164`) | Aceptable: exige `inventario.ajustar` | P3 | No |
| C4.10 | Reversión de salidas | Base necesaria | — | Parcial | Solo la devolución desde un trabajo (`ops:287-311`) | Una merma o un traspaso erróneos se compensan con otro movimiento sin vínculo | Contramovimiento ligado | P2 | Sí (DEC-INV-6) |
| C4.11 | Consumo estimado frente a observado | Base necesaria | — | Parcial | Demanda congelada (`inv:17-33`) frente al neto (`ops:400-424`) | El «observado» mezcla surtido y consumo. La receta de ejemplo pide 1 disco por corona con rendimiento de 8 (`semillas/015_catalogo_flujo.js:53`; `s055:72`) | Corregir al resolver DEC-INV-1 y DEC-INV-4 | P1 | Sí |
| C4.12 | Consumo de refacciones de mantenimiento | Condicional | Alcance por confirmar (E-15) | Ausente | `mig027:10-11` | — | — | P3 | Sí (E-15) |
| C4.13 | Registro del consumo al completar una estación | Base necesaria | Decisión técnica reversible (`ERP-DISENO.md` §2.3) | Implementada (opcional) | `ConsumoAlCompletar.jsx`; completar nunca descuenta | Se puede completar sin registrar; Calidad pide justificación (`modulos/calidad.js:91-94`) | Mantener o exigir, según la política | P2 | Sí (DEC-INV-1) |

### Bloque 5 · Reservas

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C5.01 | Existencia física | Base necesaria | — | Implementada y comprobada | Disparador del libro (`mig006:110-134`, `mig010`); A:E12: 0 descuadres | — | — | — | No |
| C5.02 | Existencia apta (E) | Base necesaria | — | Implementada y comprobada | `disp:25-36`; A:E6 | — | — | — | No |
| C5.03 | Reservado (C) | Base necesaria | Contrato H1 | Implementada y comprobada | `disp:32-33`; A:E3 | — | — | — | No |
| C5.04 | Disponible (L) | Base necesaria | Contrato H1 | Implementada y comprobada | A:E3: con L = 1, una reserva `reservada` y otra `faltante` | — | — | — | No |
| C5.05 | Reserva total o parcial | Base necesaria | Contrato H1 | Implementada y comprobada (solo total) | `inv:96-104` | No hay protección parcial: con 0.9 libre, toda la reserva queda `faltante` | Conservar, o permitir protección parcial | P3 | Sí (DEC-INV-3) |
| C5.06 | Asignación de la reserva a lotes | Condicional | — | Ausente (por diseño) | La reserva es por SKU y almacén (`mig006:138-147`); la asignación FEFO solo es informativa en la valuación (`dom:76-83`) | Aceptable | — | — | No |
| C5.07 | Liberación al surtir o consumir | Base necesaria | — | Implementada y comprobada | `surt:157-159`; `ops:89-96`; A:E1 | — | — | — | No |
| C5.08 | Modificación de la cantidad reservada | Base necesaria | — | Ausente | Identidad inmutable (`mig006:157-162`); solo cambia con la corrección de una orden devuelta (`correccion-ordenes.js:145-174`) | Cambiar la demanda de un trabajo en curso exige cancelar | Comando de ajuste con motivo | P2 | Sí (DEC-INV-3) |
| C5.09 | Reasignación de una reserva | Condicional | — | Ausente | — | — | — | P3 | Sí (DEC-INV-3) |
| C5.10 | Cancelación manual | Base necesaria | — | Implementada y comprobada | `ops:528-545`; A:E7 | Cancelar una reserva con surtido parcial deja el material cargado al trabajo, sin aviso (A:E7) | Avisar y proponer la devolución | P2 | No |
| C5.11 | Liberación al entregar o abandonar | Base necesaria | — | Ausente (defecto DEF-INV-03) | `dominio/flujo.js:147-171` no toca reservas; no hay cancelación de orden (Obs) | El pendiente queda comprometido para siempre: baja L, provoca faltantes falsos y compras de más, e impide desactivar | DEF-INV-03 | **P0** | Parcial (DEC-INV-2) |
| C5.12 | Reservas ante bloqueo, caducidad o merma | Base necesaria | Contrato H1: «E < C rechaza por déficit» | Implementada, sin mecanismo de salida | A:E6: las reservas siguen `reservada` con E < C; con 1 unidad buena no pasa ni el surtido ni el consumo; «proteger reservas» evalúa 0 | Bloqueo cruzado del SKU en ese almacén hasta cancelar a mano | Ver DEC-INV-2 | P1 | Sí (DEC-INV-2) |
| C5.13 | Compromisos futuros separados del físico | Base necesaria | — | Parcial | `faltante` no protege; la protección es manual (`ops:549-573`) | El reorden no considera los faltantes (`abast-sql:29-30`) | Incluir los faltantes en la sugerencia | P2 | No |
| C5.14 | Momento en que nace la reserva | Base necesaria | **Contradicción documental**: SPEC-02:360 (no aprobada) dice que el alta no crea reservas | Implementada (en el alta) | `orders.js:61-62`; A:E14: reservas creadas con la revisión en `en_revision` | Compromete existencia de órdenes no aprobadas o devueltas | Ver DEC-INV-2 | P1 | Sí (DEC-INV-2) |
| C5.15 | Reserva frente a rendimiento (discos) | Extensión específica | — | Defecto (DEF-INV-08) | A:E15: atribuir 1 pieza aplica 0.125; quedan 0.875 reservados; Producción ve «reservado» | Sobrerreserva de ×8 con la receta de ejemplo; Calidad siempre ve «materiales incompletos» | Ver DEC-INV-4 | P1 | Sí (DEC-INV-4) |
| C5.16 | La devolución reabre la demanda | Base necesaria | — | Defecto (DEF-INV-09) | A:E15: devuelto todo, la reserva sigue `surtida` con neto 0; el disparador impide bajar `fulfilled` (`mig006:157-161`) | La demanda aparece cubierta sin material; la corrección queda bloqueada con `MATERIAL_SURTIDO` | Ver DEC-INV-6 | P2 | Sí (DEC-INV-6) |

### Bloque 6 · Devoluciones

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C6.01 | Desde producción | Base necesaria | — | Implementada y comprobada | `ops:287-311`; T#6; A:E1 | — | — | — | No |
| C6.02 | De clientes | Condicional | — | Ausente | — | El producto devuelto se trata como retrabajo en Calidad | Solo aplica si hay material del cliente | P3 | Sí (DEC-INV-10) |
| C6.03 | Hacia proveedores | Base necesaria | — | Ausente | Sin comando; el contrato de recepción lo excluye (`contracts/inventory-recepcion.contract.md:69`) | Un lote devuelto al proveedor se registra como merma y pierde el vínculo con la OC y la CxP | Comando de devolución a proveedor ligado a la OC o recepción | P2 | Sí (DEC-INV-6) |
| C6.04 | Vínculo con la operación original | Base necesaria | — | Parcial | Neto por (trabajo, lote) (`ops:298-300`) | No se liga a una salida concreta ni hereda su costo | Ligar al movimiento de origen | P2 | No |
| C6.05 | Cantidades parciales | Base necesaria | — | Implementada y comprobada | A:E1 | — | — | — | No |
| C6.06 | Evaluación de aptitud | Base necesaria | — | Ausente (texto solo en pantalla) | `MovimientoSheet.jsx:165`; el esquema no tiene condición (`ops:289`) | Lo devuelto entra disponible aunque esté dañado o abierto | Condición: apto, cuarentena o dañado | P1 | Sí (DEC-INV-6) |
| C6.07 | Prevención de duplicados y excesos | Base necesaria | — | Defecto (DEF-INV-01) | A:E8: 3 de 3 devoluciones dobles simultáneas a almacenes distintos aceptadas (neto −1); hacia el mismo almacén, correcto | Crea existencia y valor inexistentes | DEF-INV-01 | **P0** | No |
| C6.08 | Devolución de una fracción de unidad abierta | Extensión específica | — | Defecto (DEF-INV-06) | A:E5: 0.3333 de «disco» vuelve como existencia elegible; la unidad abierta no se repone | Existencia sin significado físico | Ver DEC-INV-4 | P2 | Sí (DEC-INV-4) |

### Bloque 7 · Trazabilidad y estado

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C7.01 | Historial (kardex) | Base necesaria | Doc: libro append-only (`ERP-DISENO.md` §2.2) | Implementada y comprobada | `lect:108-134`; T#16; A:E12 | El kardex general no muestra saldo acumulado | — | — | No |
| C7.02 | Lotes | Base necesaria | **Aprobado 016** | Implementada y comprobada | — | — | — | — | No |
| C7.03 | Series | Condicional | — | Ausente | INV-02 | — | — | P3 | Sí (INV-02) |
| C7.04 | Origen y destino de cada movimiento | Base necesaria | — | Implementada y comprobada | `dom:239-251`; T#4 | — | — | — | No |
| C7.05 | Relación material–trabajo | Base necesaria | — | Implementada y comprobada | `order_id`/`work_id` en los movimientos (`mig006:92`); A:E1 | La merma no lleva trabajo | Ver DEC-INV-5 | — | Sí (DEC-INV-5) |
| C7.06 | Bloqueo y liberación | Base necesaria | — | Implementada y comprobada | T#4, T#7; A:E6 | — | — | — | No |
| C7.07 | Caducidad | Base necesaria | **Aprobado 016** | Implementada y comprobada | `disp:29-31`; T#6 (vencido rechazado) | — | — | — | No |
| C7.08 | Selección por vencimiento (FEFO) | Base necesaria | — | Parcial | Orden por vencimiento en el surtido heredado (`surtido-queries.js:109`); el consumo ordena por código (`lect:97`); `/lotes-elegibles` (FEFO) no lo usa ninguna pantalla | Sin sugerencia ni regla FEFO en consumos ni traspasos | Sugerir FEFO en `ConsumoSheet` y `MovimientoSheet` | P2 | No |
| C7.09 | Vida útil tras la apertura | Condicional | — | Ausente | La unidad abierta no tiene caducidad propia | Resinas y líquidos abiertos | Solo si aplica | P3 | Sí (DEC-INV-11) |
| C7.10 | Genealogía | Condicional | — | Parcial (un nivel) | lote → orden, trabajo o UP (`lect:393-416`) | Suficiente para el recall de material directo | — | P3 | No |
| C7.11 | Localización del material afectado (recall) | Base necesaria | — | Implementada y comprobada | `recall:33-98`; T#13 | — | — | — | No |
| C7.12 | Aviso externo de recall | Condicional | Alcance por confirmar (E-13) | Ausente | `ERP-DECISIONES-PENDIENTES.md:1014` | — | — | P2 | Sí (INV-04) |

### Bloque 8 · Conteos

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C8.01 | Conteo físico | Base necesaria | — | Implementada y comprobada | `cont:129-169`; T#10; A:E9 | — | — | — | No |
| C8.02 | Diferencias | Base necesaria | — | Implementada y comprobada | `cont:20-26` | — | — | — | No |
| C8.03 | Ajustes justificados | Base necesaria | — | Implementada y comprobada | Nota de decisión obligatoria (`cont:214-238`) | La nota por línea es opcional | — | — | No |
| C8.04 | Movimientos durante el conteo | Base necesaria | — | Implementada y comprobada | Saldo al contar (`cont:186-190`); ajuste por diferencia (`cont:41-60`); A:E9: 9 contados de 10, merma posterior de 3 → saldo final 6, correcto | No congela posiciones (aceptable) | — | — | No |
| C8.05 | Conteos cíclicos programados | Condicional | — | Parcial | Conteo bajo demanda; INV-07 | Sin calendario | — | P3 | Sí (INV-07) |
| C8.06 | Conteo ciego | Condicional | Configurable (`inventario.conteos.conteo_ciego`) | Defecto (DEF-INV-04) | A:E9: la lista devuelve `differences=1` y Existencias muestra el saldo a quien cuenta | La opción no oculta lo que promete | DEF-INV-04 | P2 | No |
| C8.07 | Reconteos | Condicional | — | Parcial | Se rechaza el conteo y se crea otro | — | — | P3 | No |
| C8.08 | Aprobaciones y segregación | Base necesaria | Configurable (INV-09) | Implementada y comprobada | `cont:224-228`; T#10 | Los valores son de ejemplo | Confirmar los valores | — | Sí (INV-09) |
| C8.09 | Conteo móvil | Condicional | — | Implementada y comprobada | `cont:257-286`; T#10 | Sin escáner | — | — | Sí (E-09) |

### Bloque 9 · Valoración

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C9.01 | Costo de entrada | Base necesaria | — | Implementada y comprobada | `unit_cost` de la línea de recepción (`mig026:563-575`); T#12 | La recepción general no lleva costo | — | — | No |
| C9.02 | Método de valoración | Base necesaria | Pendiente (INV-01) | Implementada y comprobada (configurable) | `mig026:668-738`; T#15; A:E13 | — | — | — | Sí (INV-01) |
| C9.03 | Costo de los consumos | Base necesaria | — | Implementada (se calcula al consultar) | A:E13 | Ver C9.11 | — | — | No |
| C9.04 | Costo de devoluciones y reversiones | Base necesaria | — | Parcial | La devolución entra al promedio vigente (`mig026:696-701`) | No hereda el costo de la salida original | Ligar al costo del movimiento original | P2 | No |
| C9.05 | Gastos adicionales (flete, importación) | Condicional | — | Ausente | — | — | — | P3 | Sí (DEC-INV-5) |
| C9.06 | Correcciones de valor | Condicional | — | Ausente | Editar el costo de referencia reescribe la historia (A:E13), no corrige | — | — | P2 | Sí (DEC-INV-5) |
| C9.07 | Consultas históricas de valor | Base necesaria | — | Ausente | El valor siempre es al día (`lect:280-304`); los reportes usan la fecha de hoy (`lect:344-352`) | No se reconstruye el valor a fin de mes | Valor a una fecha desde el libro | P2 | No |
| C9.08 | Periodos y cierre | Condicional | — | Ausente | — | Las cifras pasadas cambian | — | P2 | Sí (DEC-INV-5) |
| C9.09 | Conciliación contable | Responsabilidad de otro módulo | Fuera (E-02) | Ausente | No hay contabilidad | — | — | — | Sí (E-02) |
| C9.10 | Costo de material separado del costo completo | Base necesaria | Decisión técnica reversible (`ERP-DISENO.md` §2.3) | Implementada sin verificar | `dominio/rentabilidad.js:11-42` (material + destajo, sin indirectos) | La merma no se imputa | — | — | Sí (DEC-INV-5) |
| C9.11 | Costo histórico inmutable | Base necesaria | — | Defecto (DEF-INV-05) | A:E13: el mismo consumo pasa de 10.00 a 20.00 al editar el costo de referencia; el promedio también usa la referencia vigente para entradas sin costo | Márgenes y reportes de periodos pasados cambian sin rastro | DEF-INV-05 | P1 | Parcial (INV-01) |

### Bloque 10 · Reposición

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C10.01 | Mínimos y máximos | Base necesaria | Configurable (INV-08) | Implementada y comprobada | `mig026:418-432`; T#11 | Los valores son de ejemplo | Cargar los reales | — | Sí (INV-08) |
| C10.02 | Faltantes | Base necesaria | — | Implementada y comprobada | Reservas en estado `faltante`; A:E3 | El reorden no los considera | Ver C5.13 | P2 | No |
| C10.03 | Sugerencias de compra | Base necesaria | — | Implementada y comprobada, con brechas | `abast-sql:3-50`; T#11 | Ignora faltantes, tiempo de entrega y OC en borrador; una solicitud convertida con su OC en borrador permite volver a sugerir (Obs `abast:104`, `abast-sql:20,33`) | Ver DEF-INV-10 | P2 | No |
| C10.04 | Solicitudes de compra | Base necesaria | — | Implementada y comprobada | T#11–#12 | — | — | — | No |
| C10.05 | Abastecimiento interno (traspasos sugeridos) | Condicional | — | Ausente | — | Con un almacén de proceso, el traspaso es manual | — | P3 | No |
| C10.06 | Criticidad | Base necesaria | Configurable | Implementada y comprobada | `abast-sql:42-43`; T#11 | «Crítico» y «reorden» usan bases distintas (L frente a L + en pedido) | — | P3 | Sí (INV-08) |
| C10.07 | Separación de la planificación de materiales (MRP) | — | — | No aplica justificado | No hay MRP; la demanda nace de la receta del trabajo | Correcto para un laboratorio que produce a medida | — | — | No |
| C10.08 | Aprobación y segregación de compras | Base necesaria | Configurable (`inventario.compras`) | Parcial (defecto DEF-INV-07) | La OC manual omite solicitud y aprobación (`abast:360-370`); `inventario.comprar` puede editar su propia política (`ajustes/inventarios.js:29-31`) | El control configurado se puede eludir | DEF-INV-07 | P1 | Sí (DEC-INV-12) |

### Bloque 11 · Consultas

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C11.01 | Existencias | Base necesaria | — | Implementada y comprobada | `lect:84-105`; T#17 | — | — | — | No |
| C11.02 | Kardex | Base necesaria | — | Implementada y comprobada | T#16 | — | — | — | No |
| C11.03 | Saldos históricos | Base necesaria | — | Ausente | Solo hay saldo acumulado en el detalle del lote, sin separar por almacén (`lect:173-178`) | — | Saldo a una fecha por posición | P2 | No |
| C11.04 | Reservas | Base necesaria | — | Implementada y comprobada | `ops:498-526`; T#14 | — | — | — | No |
| C11.05 | Faltantes | Base necesaria | — | Implementada y comprobada | Filtro por estado en `/reservas` | — | — | — | No |
| C11.06 | Consumos por trabajo y área | Base necesaria | — | Implementada y comprobada | `ops:314-381`; T#6 | — | — | — | No |
| C11.07 | Material bloqueado | Base necesaria | — | Implementada y comprobada | `ops:147-158`; T#4 | — | — | — | No |
| C11.08 | Caducidades | Base necesaria | — | Implementada sin verificar | `lect:255-277` | Hay dos ventanas distintas (INV-06) | — | P3 | Sí (INV-06) |
| C11.09 | Transferencias pendientes | Condicional | — | No aplica justificado | No hay tránsito | — | — | — | No |
| C11.10 | Devoluciones | Base necesaria | — | Parcial | Filtro por tipo en `/surtido-consumo` (`ops:451-480`) | Sin informe propio | — | P3 | No |
| C11.11 | Mermas | Base necesaria | — | Implementada y comprobada | `ops:219-257`; T#5 | — | — | — | No |
| C11.12 | Ajustes | Base necesaria | — | Parcial | Kardex por tipo | Sin informe de ajustes de conteo | — | P3 | No |
| C11.13 | Rotación | Condicional | — | Parcial (estimación) | `dominio/inteligencia-kpis.js:123-125` | El denominador es el valor actual | — | P3 | No |
| C11.14 | Valoración | Base necesaria | — | Implementada y comprobada | `lect:280-304`; T#15 | Solo al día de hoy | Ver C9.07 | — | No |
| C11.15 | Exportaciones | Base necesaria | — | Ausente | No hay endpoint CSV de inventario; el único CSV es de órdenes (`tablero-ordenes.js:474`) | Conteos y valuación se transcriben a mano | CSV de existencias, kardex y valor | P2 | No |

### Bloque 12 · Integridad y seguridad

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C12.01 | Permisos efectivos | Base necesaria | — | Implementada y comprobada | A:E11 (matriz por rol, §8.2); T#1 | Coordinación (`inventario.surtir`) puede traspasar y devolver; el técnico consume para cualquier UP del laboratorio | Confirmar la matriz de roles | P2 | Sí (DEC-INV-12) |
| C12.02 | Restricción por almacén | Condicional | — | Ausente | — | — | — | P3 | Sí (DEC-INV-11) |
| C12.03 | Bitácora | Base necesaria | — | Implementada sin verificar | `audit()` en cada comando del módulo (p. ej., `ops:128,176,212`); tabla `operations` | — | — | — | No |
| C12.04 | Idempotencia | Base necesaria | — | Comprobada en el servidor; defecto en el cliente (DEF-INV-02) | A:E2: el replay devuelve lo mismo con 1 movimiento; misma clave con otro cuerpo → `OPERACION_REUTILIZADA`; una clave nueva duplica. Cliente: `apps/web/src/lib/api.js:40`, `useInventario.js:29-40` | Un reintento tras perder la respuesta duplica consumos, mermas y traspasos | DEF-INV-02 | P1 | No |
| C12.05 | Atomicidad | Base necesaria | — | Implementada y comprobada | A:E4: fallo en la pierna de entrada → 503, 0 movimientos, 0 operación; el reintento con la misma clave aplica una vez | — | — | — | No |
| C12.06 | Concurrencia | Base necesaria | — | Implementada y comprobada, salvo devoluciones | A:E3: última unidad 5 de 5; merma contra consumo 3 de 3; dos despachadores. A:E8: defecto en devoluciones | — | DEF-INV-01 | P0 | No |
| C12.07 | Validaciones centrales | Base necesaria | — | Implementada y comprobada | Reglas en la API y en la base (§3.6) | Reglas solo de pantalla (§4.5) | — | — | No |
| C12.08 | Política de negativos | Base necesaria | — | Implementada y comprobada | `CHECK on_hand>=0` (`mig006:112`); A:E12: 0 negativos | No es configurable (correcto para la trazabilidad) | — | — | No |
| C12.09 | Historial protegido | Base necesaria | — | Implementada y comprobada | `immutable_record` en el libro, los hechos y las recepciones; T#7 (INSERT directo rechazado) | — | — | — | No |
| C12.10 | Integridad referencial | Base necesaria | — | Implementada sin verificar | FK compuestas `(laboratory_id, …)` en todo el esquema 006–026 (Obs) | — | — | — | No |
| C12.11 | Conciliación de saldos | Base necesaria | — | Implementada y comprobada (sin rutina) | A:E12: 0 descuadres libro↔saldo | No hay una comprobación periódica a la vista | Agregarla a «Salud del dato» | P3 | No |
| C12.12 | Retroactividad | Base necesaria | — | Comprobada en movimientos; defecto en costos | Instante del servidor (`dom:185`); A:E13 | — | DEF-INV-05 | — | No |
| C12.13 | Aprobaciones | Base necesaria | Configurable | Parcial | En conteos y compras | La OC manual las elude | DEF-INV-07 | — | Sí (DEC-INV-12) |
| C12.14 | Importaciones seguras | Condicional | — | Ausente | No hay importación | Ver C3.01 | — | P2 | Sí (DEC-INV-9) |
| C12.15 | Reglas que solo existen en pantalla | Base necesaria | — | Parcial | §4.5 | Baja solo de no aptos, devolución sin «dañado», FEFO | — | P3 | No |

### Bloque 13 · Captura e integración

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C13.01 | Búsqueda y filtros | Base necesaria | — | Implementada y comprobada (API) | Parámetros `q` y filtros en las lecturas; T#17 | — | — | — | No |
| C13.02 | Escaneo | Condicional | Alcance por confirmar (E-09) | Ausente | `MovilAlmacen.jsx:78-97`: la cámara aparece «no disponible» | — | — | P3 | Sí (E-09) |
| C13.03 | Etiquetas | Condicional | — | Ausente | — | — | — | P3 | Sí (E-09) |
| C13.04 | Captura móvil | Condicional | — | Parcial | Conteo móvil con captura manual | — | — | P3 | No |
| C13.05 | Integración con Compras | Base necesaria | — | Implementada y comprobada | T#12 | El envío de la OC es solo un registro interno (E-13) | — | — | Sí (INV-05) |
| C13.06 | Integración con Producción | Base necesaria | — | Implementada y comprobada | A:E1; E2E t9 de fases anteriores | Ver C4.13 | — | — | No |
| C13.07 | Integración con Calidad | Base necesaria | — | Implementada sin verificar | Compuerta de materiales (`modulos/calidad.js:21-25,91-94`); retrabajo con `rework_id` (`ops:272-279`) | La compuerta exige que todas las reservas estén `surtida`, y eso falla con unidades abiertas (C5.15) | — | — | No |
| C13.08 | Ventas y Logística | — | — | No aplica justificado | Logística no mueve existencias | — | — | — | No |
| C13.09 | Contabilidad | Responsabilidad de otro módulo | Fuera (E-02) | Ausente | — | — | — | — | Sí (E-02) |
| C13.10 | Integración con Equipos | Condicional | E-15 | Parcial | El repuesto genera una solicitud de compra (`SolicitarRepuestoDialog.jsx:33`); no hay consumo | — | — | P3 | Sí (E-15) |
| C13.11 | Básculas y equipos de medición | Condicional | — | No evaluable | Ningún requisito ni evidencia de uso | — | Preguntar si se pesan aleaciones o porcelanas | — | Sí (DEC-INV-11) |
| C13.12 | Operación sin conexión | Condicional | — | No aplica justificado | Laboratorio en sitio; E-07 se refiere a mensajería | — | — | — | No |
| C13.13 | Integración con Finanzas (CxP y valuación) | Base necesaria | — | Implementada sin verificar | Misma valuación (`finanzas-analisis.js:90-125`); la conciliación de tres vías solo compara totales y no bloquea (`finanzas-cxp.js:265-267`) | — | — | — | No |

### Bloque 14 · Extensiones dentales

| ID | Capacidad | Aplicabilidad | Requisito aprobado o recomendación | Estado actual | Evidencia | Brecha e impacto | Acción propuesta | Prioridad | Decisión humana |
|---|---|---|---|---|---|---|---|---|---|
| C14.01 | Atributos técnicos (tono, translucidez, espesor) | Extensión específica | — | Ausente | El perfil no tiene atributos (`mig026:118-139`) | Elegir un disco por tono o espesor depende del nombre | Atributos por categoría | P2 | Sí (DEC-INV-11) |
| C14.02 | Compatibilidad material–máquina–variante | Extensión específica | — | Ausente | No hay catálogo; análogo a la brecha BRE-01 de rutas | — | — | P3 | Sí (DEC-INV-11) |
| C14.03 | Demanda por trabajo (receta) | Extensión específica | — | Parcial | Recetas solo por semilla o migración (`semillas/015_catalogo_flujo.js:53-66`; `inv:17-33`); la API no tiene comandos de recetas (las tablas son de solo lectura para la API, `mig006:192-203`) | El laboratorio no puede mantener sus recetas desde el sistema | Gestión de recetas versionadas | P1 | Sí (DEC-INV-4) |
| C14.04 | Reserva por partida | Extensión específica | — | Implementada y comprobada | A:E1 | — | — | — | No |
| C14.05 | Discos identificados | Extensión específica | — | Parcial | El disco es una unidad del lote; la unidad abierta tiene folio UA | No hay identidad individual antes de abrirlo | — | P3 | Sí (DEC-INV-4) |
| C14.06 | Consumo parcial de un disco | Extensión específica | — | Implementada y comprobada, con defectos | A:E5, A:E15 | Residuo de redondeo y desajuste con la reserva | DEF-INV-06, DEF-INV-08 | P2 | No |
| C14.07 | Remanentes y geometría aprovechable | Extensión específica | — | Ausente | El cierre convierte el remanente en merma (`ops:668-702`) | No distingue la cantidad remanente de la posibilidad real de fabricar otra pieza | Ver DEC-INV-4 | P2 | Sí (DEC-INV-4) |
| C14.08 | Fabricación compartida | Extensión específica | — | Implementada y comprobada | Atribución a cualquier UP; A:E5 (tres UP con un disco) | — | — | — | No |
| C14.09 | Material del cliente | Extensión específica | — | Ausente | — | — | — | P2 | Sí (DEC-INV-10) |
| C14.10 | Retrabajos | Extensión específica | — | Implementada sin verificar | `rework_id` (`ops:263,272-279`); costo de retrabajo (`ops:345-348`) | El retrabajo no genera demanda | — | P3 | No |
| C14.11 | Herramientas reutilizables (fresas) | Extensión específica | — | Ausente | Se tratan como consumibles con vencimiento (`s055:162`) | No hay vida útil por uso | — | P3 | Sí (DEC-INV-11) |

**Cobertura:** los 14 bloques del catálogo están evaluados. Los únicos puntos no evaluables son C13.11 (básculas), por
falta de información, y el rendimiento con volumen real (§0.4).

---

## 3. Mapa del motor

### 3.1 Entidades y fuentes de verdad

```
skus ─┬─ inventory_sku_profiles (categoría, presentación+factor, costo de referencia, rendimiento)
      └─ stock_lots (código, vencimiento) ── inventory_lot_holds (cuarentena|bloqueo|dañado; recall)
warehouses ─┬─ inventory_warehouse_profiles (tipo)   inventory_locations ── inventory_lot_locations (puntero)
            │
stock_movements  ← ÚNICA fuente del saldo (append-only; tipos recepcion|surtido|consumo|devolucion|merma|ajuste)
   │  disparador apply_stock_movement (SECURITY DEFINER, bloqueo por (almacén, sku))
   ▼
stock_balances (on_hand ≥ 0 por sku × lote × almacén; derivado, el runtime no lo edita)

Hechos que dan sentido a cada movimiento (1:1 con el movimiento):
  stock_receptions (+ inventory_purchase_receipts/_lines con costo)   → 'recepcion'
  inventory_transfers (par de 'ajuste')                               → traspaso / apertura de unidad
  inventory_losses (motivo del catálogo)                              → 'merma' (merma o baja)
  inventory_consumptions (consumo|devolucion; UP, estación, persona, retrabajo, unidad abierta)
  inventory_count_lines.adjustment_movement_id                        → 'ajuste' de conteo
  (surtido heredado: operación + evento material_surtido)             → 'surtido'

Demanda y compromiso:
  recipes/recipe_versions/recipe_lines (por versión de variante; solo semilla)
  business_events 'orden_enviada' (instantánea de demanda) ─dispatcher→ stock_reservations
  stock_reservations (trabajo × sku × almacén; quantity, fulfilled; reservada|faltante|surtida|cancelada)
  inventory_reservation_actions (cancelada|protegida, con motivo)
Unidades abiertas: inventory_open_units (capacidad = rendimiento; atribuciones = consumos; cierre = merma)
Compras: solicitudes → cotizaciones → OC/líneas → recepciones contra OC
Configuración versionada: inventario.costeo | caducidad | reorden | conteos | compras
```

**Fuentes de verdad:**
- **Saldo físico:** solo `stock_movements`.
- **Compromiso:** solo `stock_reservations`.
- **Estado del lote:** se deriva de la fecha y de las retenciones activas.
- **Costo:** se deriva al consultar, recorriendo el libro mayor con el método vigente. **No se persiste.**

### 3.2 Tipos de movimiento y efecto exacto en los saldos

| Operación (comando) | Movimiento | Físico | E (apto) | C (reservado) | `fulfilled` | Momento |
|---|---|---|---|---|---|---|
| Recepción general o contra OC | `recepcion` + | + | + si es vigente y no está retenido | — | — | En la transacción del comando |
| Alta de orden (`enviarOrden`) | — (evento) | — | — | + (`reservada`) o nada (`faltante`) | — | Cuando el despachador procesa el evento (cada 5 s), **antes de la revisión** (A:E14) |
| Aprobación o incorporación | — | — | — | — | — | Nada en inventario |
| Surtido heredado | `surtido` − | − | − | − (baja el pendiente) | + | En la transacción; evento `material_surtido` diferido, sin consumidor |
| Consumo por UP | `consumo` − | − | − | − hasta el pendiente de la reserva del trabajo | + | En la transacción; el exceso sale de la existencia libre |
| Devolución desde un trabajo | `devolucion` + | + (en el almacén que se elija) | + | — | **no cambia** | En la transacción |
| Merma o baja | `merma` − | − | − | — (no se revisa la cobertura) | — | En la transacción |
| Traspaso | `ajuste` − y + | origen −, destino + | igual | — (el origen exige cantidad ≤ L) | — | Atómico; sin tránsito |
| Retención | — | — | − (excluye el lote) | — | — | Inmediato |
| Liberación | — | — | + | — | — | Inmediato |
| Paso del tiempo (caducidad) | — | — | − al vencer | — | — | Implícito |
| Conteo aprobado | `ajuste` ± (contado − saldo al contar) | ± | ± | — | — | Al enviar (si no requiere aprobación) o al aprobar |
| Apertura de unidad | traspaso de 1 unidad | origen −, proceso + | igual | — | — | En la transacción |
| Atribución de unidad abierta | `consumo` − (piezas ÷ rendimiento) | − | − | − por la fracción | + fracción | En la transacción |
| Cierre de unidad abierta | `merma` − (remanente) | − | − | — | — | Con remanente exige `inventario.ajustar` |
| Cancelar reserva | — | — | — | − (si estaba `reservada`) | — | Manual o por corrección de orden |
| Proteger faltantes | — | — | — | + (`faltante` → `reservada` si el pendiente ≤ L) | — | Manual |
| Entrega de la UP | — | — | — | **no cambia** | — | — |

### 3.3 Fórmulas reales

- **Físico** `on_hand(sku, lote, almacén)` = Σ `quantity` de los movimientos de esa posición (disparador; A:E12, 0
  descuadres).
- **E(almacén, sku, fecha)** = Σ `on_hand` de los lotes con `expires_at ≥ fecha del laboratorio` y sin retención activa en
  ese almacén ni global (`disp:29-31`, `dom:133-145`).
- **C(almacén, sku)** = Σ (`quantity − fulfilled`) de las reservas en estado `reservada`. **`faltante` no cuenta** (`disp:32-33`).
- **L (disponible)** = max(0, E − C).
- **Reglas de salida** (contrato H1), por petición: R = lo solicitado contra reservas protegidas del mismo almacén y
  F = lo solicitado contra existencia libre.
  - **Se exige** F ≤ L **y** E − R − F ≥ C − R.
  - Consecuencia: con E < C se rechaza **toda** salida de esa clave (`surt:23`, `ops:21-32`).
- **Surtido de un trabajo** = −Σ `surtido`. **Consumido** = −Σ `consumo`. **Devuelto** = Σ `devolucion`.
- **Neto cargado al trabajo** = surtido + consumido − devuelto (`ops:341-344,416-419`). El surtido ya se cuenta como
  material cargado: no hay un saldo de «entregado sin consumir».
- **Pendiente de la reserva** = `quantity − fulfilled`. `fulfilled` = Σ surtido aplicado + Σ `applied_to_reservation`; nunca
  baja.
- **Estado de una posición** (presentación): caducado > bloqueado > dañado > cuarentena > disponible. «Reservado» en la
  valuación es una asignación FEFO informativa de C (`dom:46-83`).
- **Valor** = round(`on_hand` × costo unitario según el método, 2), con estos métodos:
  - estándar: costo de referencia **vigente**;
  - promedio móvil por SKU: recorre todo el libro, todos los almacenes;
  - identificado por lote: promedio de sus compras.

  Sin costo conocido el valor queda en NULL (`mig026:668-738`).
- **Reorden:**
  - `reorden` si L + en pedido ≤ mínimo;
  - `crítico` si L ≤ mínimo × crítico % ÷ 100;
  - sugerencia = max(0, máximo − (L + en pedido)), redondeada al factor de compra;
  - «en pedido» solo incluye OC enviadas o parciales (`abast-sql:29-46`).
- **Unidad abierta:** fracción = round(piezas ÷ rendimiento, 4); remanente = 1 − Σ atribuido − Σ mermas (`ops:652-657`).

### 3.4 Ciclo de vida de la reserva

```
                (evento orden_enviada procesado; cantidad completa ≤ L)
  [alta de orden] ──────────────► reservada ──surtido/consumo hasta quantity──► surtida (final)
                 └──(no cabe)───► faltante ──proteger (pendiente ≤ L)──► reservada
  reservada|faltante ──cancelación manual (inventario.ajustar) o corrección de orden devuelta──► cancelada (final)
  Sin transición por: aprobación, entrega, devolución de material, retención, caducidad, merma, retrabajo.
  fulfilled solo crece (disparador protect_reservation); identidad y cantidad inmutables.
```

### 3.5 Reversión, cancelación y corrección

**No existe reversión de ningún movimiento** (A:E10). Las formas de corregir son:
- la devolución desde un trabajo, que solo sube el saldo y no reabre la reserva;
- la merma o baja;
- el ajuste por conteo;
- la cancelación de reservas;
- la corrección de una orden devuelta, que cancela las reservas de los trabajos reemplazados y emite una demanda nueva. La
  rechaza con `MATERIAL_SURTIDO` si ya hubo surtido (`correccion-ordenes.js:145-174`).

Las recepciones, mermas, traspasos y consumos son inmutables.

### 3.6 Concurrencia, duplicados y fallos parciales

- **Bloqueo por clave (laboratorio, almacén, SKU).** Se toma con un advisory lock en orden global y después se bloquean las
  filas de saldo con `FOR UPDATE` (`inv:45-55`, `dom:116-131`). El disparador del libro y el de reservas repiten el bloqueo
  como defensa (`mig010`). Los comandos corren en READ COMMITTED, así que cada sentencia ve lo confirmado después del
  bloqueo. Un deadlock o un fallo de serialización se reintentan hasta 3 veces (`commands.js:8-9,29`).
- **Resultado comprobado** (A:E3): sin sobregiro ni doble reserva.
- **Hueco: la devolución.** Bloquea solo la clave del almacén **destino**, pero valida un neto que depende de **todos** los
  almacenes del trabajo. Dos devoluciones hacia almacenes distintos no se excluyen (A:E8).
- **Idempotencia.** La identidad es (laboratorio, actor, clave), con un hash del cuerpo. El replay devuelve el resultado
  guardado y una clave reutilizada con otro cuerpo da 409 (A:E2). **No hay deduplicación de negocio**: dos claves distintas
  son dos operaciones.
- **Atomicidad.** Cada comando es una transacción. Un error de negocio se guarda como rechazo terminal; un error técnico
  revierte todo, incluida la reserva de la clave (A:E4).
- **Outbox de reservas.** Toma los eventos con `SKIP LOCKED`; si falla, aplica backoff y, tras 5 intentos, cuarentena. Antes
  de confirmar verifica que las reservas creadas coincidan exactamente con la demanda (`inv:106-116`).

### 3.7 Límites con otros módulos

- **Órdenes:**
  - el alta emite la demanda (`orders.js:61-62`);
  - la corrección cancela y reemite;
  - no hay cancelación de orden.
- **Producción:**
  - completar una estación nunca descuenta;
  - el diálogo de consumo es una segunda llamada, no atómica con el avance.
- **Calidad:**
  - la compuerta de materiales exige que todas las reservas estén `surtida`;
  - las retenciones y el recall pueden gestionarse con `calidad.gestionar`.
- **Finanzas:**
  - reutiliza la valuación;
  - la rentabilidad toma surtido, consumo y devolución, pero no la merma;
  - la CxP concilia solo el total.
- **Inteligencia:**
  - lee inventario por SQL directo y por la API del propio proceso;
  - la rotación es una estimación.
- **Logística y Equipos:** no mueven existencias.

---

## 4. Hallazgos priorizados

### 4.1 Defectos (contradicen las reglas del propio sistema; no necesitan una decisión de negocio)

**DEF-INV-01 · P0 · Una devolución concurrente supera lo entregado y crea existencia.**
- **Esperado:** no se devuelve más de lo entregado al trabajo, que es la regla `DEVOLUCION_EXCEDE` del propio comando
  (`ops:298-300`).
- **Observado:** dos devoluciones simultáneas de 1 unidad (neto entregado 1) hacia PRINCIPAL y PRODUCCION se aceptan las dos;
  el neto queda en −1 y aparece 1 unidad sin origen. Ocurrió 3 de 3 veces (A:E8). Hacia el mismo almacén la exclusión
  funciona.
- **Causa:** `bloquearClaves` solo toma la clave (SKU, almacén destino) (`ops:297`).
- **Impacto:** existencia y valor ficticios; el libro sigue cuadrado, pero con una entrada falsa.
- **Corrección mínima:** antes de calcular el neto, tomar un bloqueo por (trabajo, lote), por ejemplo un advisory lock con un
  espacio de nombres propio. Opción equivalente: bloquear las claves de todos los almacenes del lote en orden global.
- **Cierre:** repetir A:E8 al menos 20 veces con 0 excesos.

**DEF-INV-02 · P1 · Los comandos del módulo no conservan la clave de idempotencia al reintentar.**
- **Esperado:** el contrato del cliente dice que «la clave se genera antes del primer intento y se conserva en reintentos
  explícitos» (`apps/web/src/lib/api.js:39`). Los flujos heredados de surtido y recepción, y `CorreccionOrden`, ya lo hacen.
- **Observado:** `useInvCommand` crea una clave nueva en cada llamada (`useInventario.js:29-40`, `useApi.js:28-31`). En el
  servidor (A:E2), una clave nueva con el mismo cuerpo aplica otra vez y dos envíos simultáneos aplican los dos (de 10 a 6).
- **Impacto:** si la respuesta se pierde (5xx o red) y el usuario vuelve a pulsar, se duplican consumos, mermas, traspasos o
  devoluciones.
- **Corrección mínima:** conservar la clave por formulario hasta tener un resultado definitivo, con el mismo patrón que
  `SurtidoPanel` y `CorreccionOrden`.
- **Cierre:** una prueba de navegador con la respuesta perdida y reintento: 1 solo movimiento.

**DEF-INV-03 · P0 · Las reservas no se liberan al entregar ni existe la cancelación de orden.**
- **Esperado:** la reserva protege el pendiente de un trabajo vigente (definición de C, `disp:1-6`). Entregado el trabajo, la
  protección ya no tiene objeto.
- **Observado:** `entregarUnidades` no toca las reservas (Obs `dominio/flujo.js:147-171`) y no existe un comando para cancelar
  una orden (búsqueda en `tablero-ordenes.js`, `orders.js`, `correccion-ordenes.js` y `dentistas.js`). **No se reprodujo
  ejecutando**: el recorrido completo hasta la entrega no se corrió en esta auditoría. La semilla no tenía casos (A:E12).
- **Impacto:**
  - C crece indefinidamente: faltantes falsos, compras de más y `COBERTURA_INSUFICIENTE` en traspasos;
  - impide desactivar almacenes o artículos;
  - Inteligencia cuenta las «reservas abiertas» sin filtrar lo entregado.
- **Corrección mínima:** al entregar la última UP de un trabajo, cancelar sus reservas abiertas con la acción registrada «por
  entrega». Las órdenes que nunca se aprueban dependen de DEC-INV-2.
- **Cierre:** una prueba de API que entregue con una reserva abierta y verifique que C baja.

**DEF-INV-04 · P2 · El conteo ciego no oculta las diferencias.**
- **Esperado:** con `conteo_ciego=true`, quien cuenta no conoce el saldo hasta enviar. El detalle sí lo oculta (`cont:105-122`).
- **Observado:** la lista de conteos devuelve `differences=1` en cuanto se registra (`cont:88`), y Existencias muestra el
  saldo del mismo lote a quien cuenta (A:E9).
- **Corrección mínima:** ocultar las diferencias en la lista mientras el conteo esté abierto. Separar la lectura de
  existencias del contador, si se quiere un conteo ciego real, es tema de DEC-INV-12.

**DEF-INV-05 · P1 · El costo histórico cambia al editar el costo de referencia.**
- **Esperado:** el costo de un consumo ya registrado no cambia sin una corrección explícita. `ERP-DECISIONES` INV-01 solo
  advierte del cambio de **método**.
- **Observado:**
  - con el método estándar, el consumo pasó de 10.00 a 20.00 al editar la referencia (A:E13);
  - con promedio ponderado, las entradas sin costo de compra también toman la referencia vigente (`mig026:697`);
  - la valuación se recalcula entera en cada consulta (`mig026:675-738`).
- **Impacto:** el margen por orden en Finanzas e Inteligencia y los reportes de periodos pasados cambian sin rastro.
- **Corrección mínima:** guardar el costo unitario de cada salida al registrarla (tabla de costos por movimiento, con el
  método vigente), o versionar el costo de referencia con su vigencia. El método sigue siendo INV-01.

**DEF-INV-06 · P2 · Unidades abiertas: residuo de redondeo y fracciones que vuelven a la existencia.**
- **Observado** (A:E5):
  - con un rendimiento de 3 piezas, tres atribuciones de una pieza dejan 0.0001 de remanente;
  - cerrar la unidad registra esa merma y exige `inventario.ajustar`, así que el técnico no puede cerrar un disco que usó
    entero;
  - una devolución de 0.3333 de lo atribuido vuelve a PRINCIPAL como «0.3333 disco» elegible;
  - la unidad abierta no se repone.
- **Corrección mínima:**
  - calcular la fracción con las piezas acumuladas, para que la suma de todas las piezas sea exactamente 1;
  - impedir devolver al almacén una fracción que proviene de una unidad abierta, o reponerla a la unidad. Qué hacer con el
    remanente es tema de DEC-INV-4.

**DEF-INV-07 · P1 · Los controles de compra se pueden eludir.**
- **Observado:**
  - una OC manual con líneas libres (`abast:360-370`) no pasa por solicitud, cotización ni aprobación, aunque
    `requiere_aprobacion=true`;
  - `inventario.comprar` puede editar `inventario.compras` (`ajustes/inventarios.js:29-31`), es decir, desactivar su propia
    aprobación o tolerancia;
  - aprobar usa el mismo permiso que solicitar.

  Revisado estáticamente y confirmado leyendo el código.
- **Corrección mínima:** con `requiere_aprobacion`, que la OC manual nazca pendiente de aprobación, o restringirla, y quitar
  `inventario.comprar` de los editores de su política. El reparto de roles es DEC-INV-12.

**DEF-INV-08 · P1 · El consumo por rendimiento nunca completa la reserva de una unidad entera.**
- **Observado:** la receta de ejemplo pide 1 disco por corona (`semillas/015_catalogo_flujo.js:53`) y el disco rinde 8
  (`s055:72`). La atribución de una pieza aplica 0.125 y deja 0.875 reservado para siempre (A:E15).
- **Impacto:**
  - C inflado ×8 por cada corona;
  - Producción muestra «reservado»;
  - la compuerta de Calidad (`calidad.js:21-25`) exige justificación o bloquea en cada inspección.
- **Corrección mínima:** depende de cómo se exprese la demanda (DEC-INV-4). Sin decisión, como mínimo:
  - al cerrar la UP o al liberarla en Calidad, el pendiente no consumido de una reserva atendida por una unidad abierta se
    libera con una acción registrada;
  - la compuerta reconoce una reserva atendida.

**DEF-INV-09 · P2 · La devolución no reabre la demanda.**
- **Observado:** surtido 1 y devuelto 1: la reserva sigue `surtida` con `fulfilled=1` y el neto es 0 (A:E15). El disparador
  impide bajar `fulfilled` (`mig006:157-161`).
- **Impacto:**
  - la UP aparece con su material completo sin tenerlo;
  - la corrección de la orden queda bloqueada para siempre con `MATERIAL_SURTIDO` (`correccion-ordenes.js:162-165`), lo que
    anula la opción (a) de `ERP-PENDIENTES.md` §8.
- **Corrección:** requiere decidir la semántica (DEC-INV-6). El cambio tocaría el disparador `protect_reservation` con una
  migración.

**DEF-INV-10 · P2 · Inconsistencias del reorden** (estático).
- Una solicitud `convertida` con su OC en borrador deja de contar como abierta y la OC en borrador no cuenta como «en
  pedido», así que se puede volver a sugerir (`abast:104`; `abast-sql:20,33`).
- Ignora los faltantes y el tiempo de entrega.
- `avisarReorden` usa L ≤ mínimo sin considerar lo que está en pedido (`dom:271-285`).
- La cobertura solo cuenta el consumo del mismo almacén (`abast-sql:35-37`).
- **Corrección mínima:** contar las OC en borrador y las solicitudes convertidas no recibidas, sumar los faltantes a la
  demanda y unificar la base del aviso.

**DEF-INV-11 · P2 · El surtido heredado no valida el estado de la orden ni de la UP** (estático e inferencia).
- `surt:71-110` no consulta si la UP está entregada ni si la orden está devuelta; el consumo sí lo hace (`ops:268`).
- **Corrección mínima:** rechazar con 409 si todas las UP del trabajo están entregadas.

**DEF-INV-12 · P3 · Menores** (estático).
- `/reportes` informa el valor de hoy aunque se pida otro periodo (`lect:344-352`).
- El saldo acumulado del detalle del lote no separa por almacén (`lect:173-178`).
- Al desactivar un SKU no se revisan las solicitudes abiertas, y una OC creada desde solicitudes no revisa que el SKU esté
  activo (`abast:342-359`).

**Observaciones no confirmadas** (inferencia, no se clasifican como defecto):
- El cierre de un recall con baja lee los saldos antes de bloquear (`recall:76-78`). Una recepción simultánea a otro almacén
  quedaría fuera de la baja.
- La recepción contra OC crea los lotes nuevos en el orden del cuerpo y no ordenados como la recepción general. Podría causar
  un deadlock, pero el reintento automático de `commands.js` lo absorbe.

### 4.2 Requisitos aprobados incumplidos

**Ninguno.** La única decisión aprobada de inventario, 016, se cumple:
- la API exige vencimiento conocido y vigente (`rec:135-137`, `abast:481-483`);
- un disparador de la base impide al runtime crear lotes sin vencimiento (`mig016:40-50`);
- la referencia es obligatoria y el permiso es `inventario.recibir`.

El contrato H1 del surtido también se cumple, incluida su consecuencia de bloqueo por déficit (A:E6).

**Contradicciones documentales registradas, sin resolver:**
1. **Momento de la reserva.**
   - `SPEC-02-ALTA-ORDENES-LEGACY.md:360`: «`enviarOrden` … no crea ejecuciones, cargos, **reservas**…». Es la alta
     objetivo, no ejecutada ni aprobada.
   - Código: el alta emite la demanda y el despachador reserva (A:E14).
   - Lo decide DEC-INV-2.
2. **Reserva síncrona.** `REPORTE_ARQUITECTURA_ERP.md:249` recomendaba que la reserva hiciera fallar la orden si no había
   material; el contrato vigente dice «Nunca se rechaza la orden» (`contracts/inventory-surtido.contract.md:58`). Ninguno de
   los dos consta como aprobado.
3. **Cobertura y defectos.** `ERP-MATRIZ-COBERTURA.md` declara «0 defectos» y marca como verificadas las filas de surtido,
   consumo, devolución, reservas, unidades abiertas, conteos y valor. Esta auditoría encontró defectos en esas mismas filas.
   La verificación anterior cubría los recorridos normales y los rechazos, no la concurrencia de devoluciones, los reintentos
   con clave nueva, la congelación de costos ni el ciclo de vida de las reservas.
4. **Número de pruebas.** La matriz y el informe del módulo dicen que `inventarios.test.js` tiene 17 pruebas; hoy tiene 18
   (T#9 se añadió en el bloque A). Es una diferencia documental menor.
5. **Ramas obligatorias.** `AGENTS.md` (mancilla) exige las ramas master y dev, y el espacio no es un repositorio git (§0.1).

### 4.3 Mejoras opcionales (sin requisito)

- Exportar CSV de existencias, kardex y valor (C11.15).
- Saldos y consultas a una fecha (C9.07, C11.03).
- FEFO sugerido en consumos y traspasos (C7.08).
- Adjuntos del artículo y de la recepción general (C1.12, C3.09).
- Registro de diferencias en la recepción (C3.05).
- Traslado físico de lotes retenidos a un almacén de cuarentena (C2.06).
- Conciliación libro↔saldo visible en «Salud del dato» (C12.11).
- Validar el SKU activo en las OC (DEF-INV-12).

### 4.4 Decisiones pendientes

Están consolidadas en §6.

### 4.5 Reglas que solo existen en la pantalla y se pueden eludir por la API

| Regla en la interfaz | Dónde | En la API |
|---|---|---|
| «Baja» solo para material no apto | `MovimientoSheet.jsx:17`; `PorCaducar.jsx:164` | No se aplica: cualquier lote con saldo (`ops:730-744`) |
| «El material dañado no se devuelve» | `MovimientoSheet.jsx:165` (solo texto) | No existe el campo de condición (`ops:289`) |
| FEFO (etiqueta «por caducar») | `PosicionSelect.jsx:16` | No se impone; `/lotes-elegibles` no se usa |
| Cantidad de consumo = pendiente de la reserva | `ConsumoSheet.jsx:44-55` | Se acepta consumo adicional sin motivo (`ops:64-67`; A:E1) |
| Exclusión de UP entregadas en la devolución | No existe en ninguno de los dos lados | La devolución acepta UP entregadas (`ops:292`) |

Todas las demás reglas que la interfaz muestra (permisos, lotes elegibles, cobertura, tolerancias, formato de cantidades)
**se repiten en la API**, y las comprobaciones A:E11 y T#1 confirman los permisos.

---

## 5. Reutilización

**Conservar sin cambios.** Tienen causa demostrada para quedarse:
- libro mayor append-only con saldo por disparador, `CHECK ≥ 0` y bloqueo en orden global (A:E3, A:E12);
- `runCommand`, con idempotencia, CSRF, autorización doble y rechazo terminal reproducible (A:E2, A:E4);
- retenciones con defensa en la base (T#7);
- conteos con saldo al contar y ajuste por diferencia (A:E9);
- recall de un nivel;
- recepciones que cumplen 016;
- compras con recepción parcial y costo de compra;
- configuración versionada de políticas;
- outbox de reservas con postcondición.

**Configurar** (ya existe; solo faltan valores reales):
- método de costeo (INV-01);
- ventanas de caducidad (INV-06 e INV-09);
- conteos: aprobación, aprobador distinto, tolerancia y conteo ciego (INV-09);
- compras: aprobación y tolerancia (INV-09);
- mínimos y máximos (INV-08);
- catálogo de motivos de merma y de categorías;
- rendimiento por artículo;
- matriz de roles (DEC-INV-12).

**Extender** (necesita código nuevo, sin reescribir):
- ciclo de vida de las reservas (DEF-INV-03, DEC-INV-2);
- costo por movimiento (DEF-INV-05);
- condición en las devoluciones y contramovimientos ligados (DEC-INV-6);
- gestión de recetas (C14.03);
- carga inicial con costo (DEC-INV-9);
- exportaciones;
- tipo «sin caducidad» (si se reabre 016).

**Refactorizar solo donde hay causa demostrada:**
- bloqueo de la devolución (DEF-INV-01, A:E8);
- conservación de la clave en `useInvCommand` (DEF-INV-02, A:E2);
- cálculo de fracciones por piezas acumuladas (DEF-INV-06, A:E5).

**No se proponen** reescrituras, microservicios ni sustituir el motor: el núcleo resistió todas las pruebas de concurrencia y
atomicidad.

**El informe previo** (`LABDEN-2.0/docs/INFORME-INVENTARIO-INGENIERIA-INVERSA.md`, otro checkout del prototipo sin backend)
quedó **superado** en lo esencial. Afirmaciones contrastadas con el estado actual:

| Afirmación del informe previo | Estado actual |
|---|---|
| «No hay API, base de datos, transacciones ni ledger reconstruible» | Superada: hay un libro persistente y transaccional (A:E4, A:E12) |
| «El motor puede generar saldo negativo» | Superada: `CHECK on_hand>=0` y 0 negativos (A:E12); los sobregiros se rechazan (A:E3) |
| «La transferencia crea stock sin origen» | Superada: exige existencia en el origen (T#4) |
| «Las reservas no se reducen al consumir» | Superada: el consumo aplica a la reserva (A:E1). **Persiste un problema distinto**: la devolución no la reabre (DEF-INV-09) |
| «La devolución no comprueba una salida previa» | Superada en parte: comprueba el neto, pero la carrera entre almacenes la elude (DEF-INV-01) |
| «La condición “dañado” se ignora» | Sigue vigente en otra forma: ya no hay campo de condición (C6.06) |
| «El selector bloquea la liberación de cuarentena» | Superada: la liberación funciona (T#4) |
| «Mermas y consumos no alimentan sus colecciones» | Superada: `inventory_losses` y `inventory_consumptions` (T#5, T#6) |
| «Reservar, surtir y consumir es aprovechable conceptualmente» | Vigente, con la salvedad de DEC-INV-1: el surtido es una salida definitiva, no un traslado a WIP |

El informe de `lab-inovatech-vevi` describe otro producto (Vevi Dental) sin código. Se usó solo como referencia funcional y no
se le atribuye nada de este sistema.

---

## 6. Decisiones para David

Ninguna está aprobada. Se consolidan las preguntas que se repiten.

### Decisiones nuevas

**DEC-INV-1 · ¿Qué significa «surtir» frente a «consumir»?**
- **Hoy:** el surtido es una salida definitiva cargada al trabajo, y el consumo es otra salida. Se pueden registrar ambos para
  el mismo material (A:E1).
- **Opciones:**
  - **(A)** El surtido es el consumo. Se mantiene la mecánica actual, pero un consumo por encima de la demanda exige motivo y
    permiso, y la interfaz ofrece consumir solo lo no surtido.
  - **(B)** El surtido traslada a la custodia de producción (un almacén de proceso por trabajo) y solo el consumo descarga.
    Así se sabe qué material está en las mesas; cuesta más capturas y cambia la rentabilidad.
  - **(C)** Se elimina el surtido como salida y solo existe el consumo con lote.
- **Recomendación:** (A) a corto plazo, porque elimina el doble cargo con un cambio mínimo. (B) solo si el laboratorio
  necesita controlar el material que está en producción.
- **Depende de esta decisión:** C4.02, C4.11, C4.13 y C13.06, y si completar una estación exige registrar el consumo.

**DEC-INV-2 · Ciclo de vida de la reserva.**
- **(a) Cuándo nace:**
  - en el alta (hoy);
  - en la aprobación (alineado con SPEC-02:360 y con la revisión obligatoria);
  - en la incorporación.
- **(b) Cuándo se libera:**
  - al entregar, que es la parte de defecto (DEF-INV-03);
  - en las órdenes devueltas que nadie corrige: ¿tras cuántos días?;
  - y si debe existir la cancelación de orden, que hoy no existe.
- **(c) Qué hacer cuando E < C** por retención, caducidad o merma:
  - mantener el bloqueo total y avisar (hoy, sin aviso);
  - pasar a `faltante` automáticamente las reservas con fecha compromiso más lejana;
  - pedir una decisión manual con aviso.
- **Recomendación:** nacer en la aprobación, liberar al entregar y degradar automáticamente por la fecha compromiso más
  lejana, con aviso a Almacén.
- **Depende de esta decisión:** C5.11–C5.14 y la etapa 2.

**DEC-INV-3 · ¿Se pueden modificar las reservas?** Opciones: ajustar la cantidad con motivo, reasignar a otro trabajo o
almacén, y proteger parcialmente.
- **Recomendación:** solo el ajuste de cantidad con motivo; la protección parcial no.

**DEC-INV-4 · Discos y rendimiento.**
- **(a) Cómo se expresa la demanda:**
  - en fracción de disco (1 ÷ rendimiento por pieza);
  - en piezas, con conversión por rendimiento;
  - en discos enteros (hoy, que sobrerreserva ×8).
- **(b) El remanente al cerrar:**
  - merma (hoy);
  - un remanente reutilizable registrado en la propia unidad abierta, con las piezas que aún son posibles según el técnico,
    nunca como existencia genérica.
- **(c) Identidad del disco:** ¿cada disco necesita un identificador antes de abrirse?
- **(d) Recetas:** ¿quién mantiene las recetas y con qué versión? Hoy solo existen por semilla.
- **Recomendación:** demanda en fracción, remanente como estado de la unidad abierta y recetas editables y versionadas por
  Producción o Almacén.
- **Depende de esta decisión:** C5.15, C14.03, C14.05, C14.07 y DEF-INV-08.

**DEC-INV-5 · Valoración e imputación.**
- **(a)** El método (INV-01, ya registrada).
- **(b)** ¿Se congela el costo de cada salida al registrarla? Es la corrección de DEF-INV-05, que se recomienda en cualquier
  caso.
- **(c)** ¿Hay cierre mensual que impida alterar periodos pasados?
- **(d)** ¿A quién se imputa la merma, en especial el remanente de un disco?
  - a las UP que usaron el disco, prorrateada;
  - a la estación;
  - a un gasto general (hoy, implícitamente).
- **(e)** ¿Se capitalizan los fletes en el costo?
- **Recomendación:** congelar el costo; promedio ponderado si no hay costos estándar confiables; prorratear el remanente del
  disco entre las UP que lo usaron.

**DEC-INV-6 · Correcciones y devoluciones.**
- **(a)** Reversión de recepciones, mermas y traspasos mediante un contramovimiento ligado: ¿quién la autoriza y con qué
  límite si ya hubo consumo?
- **(b)** Condición de la devolución: apto pasa a disponible, dudoso a cuarentena y dañado a merma.
- **(c)** ¿Devolver material reabre la demanda? Implica cambiar el disparador.
- **(d)** ¿Hace falta la devolución a proveedor ligada a la OC y la CxP?
- **(e)** El material ya surtido al corregir una orden devuelta, que es la decisión abierta en `ERP-PENDIENTES.md` §8 y
  depende de (c).
- **Recomendación:**
  - (a) sí, con `inventario.ajustar` y solo con saldo suficiente;
  - (b) sí;
  - (c) sí;
  - (d) sí, si hay devoluciones reales a proveedores.

**DEC-INV-7 · Precisión de las unidades discretas.** ¿Se fraccionan los discos, tornillos o pilares fuera de las unidades
abiertas?
- **Recomendación:** no; solo mediante unidad abierta.

**DEC-INV-8 · Inspección al recibir.** ¿Qué categorías entran retenidas hasta la inspección?

**DEC-INV-9 · Carga inicial de inventario.** ¿Cómo se cargan las existencias de arranque: captura, importación CSV o recepción
general? ¿Con costo? ¿Con qué evidencia? Se necesita antes de operar.

**DEC-INV-10 · Material que no es del laboratorio.** ¿Existen material aportado por clínicas (p. ej., componentes de implante),
consignación de proveedores o fresado externo? Si no existen, C2.08, C2.09, C4.07, C6.02 y C14.09 pasan a «No aplica
justificado».

**DEC-INV-11 · Alcance de las extensiones.**
- **Extensiones dentales:**
  - atributos técnicos (tono, espesor);
  - compatibilidad material–máquina;
  - vida útil tras la apertura;
  - herramientas con vida útil por uso.
- **Almacenamiento y operación:**
  - ubicaciones con saldo;
  - multisede y tránsito;
  - básculas;
  - confirmar que los productos fabricados no se almacenan (C3.10).
- **Recomendación:** solo atributos técnicos y vida útil tras la apertura, si hay resinas o líquidos sensibles. El resto, a
  posponer.

**DEC-INV-12 · Roles y segregación.**
- ¿Quién compra, quién aprueba y quién recibe? Hoy Almacén tiene todo y `aprobador_distinto=false`.
- ¿Puede quien compra editar la política de compras?
- ¿Se permite la OC manual sin aprobación?
- ¿Debe Coordinación (`inventario.surtir`) traspasar y devolver?
- ¿Puede el técnico consumir para cualquier UP o solo para las de su estación?
- ¿Quien cuenta debe dejar de ver las existencias (conteo ciego real)?

### Decisiones ya registradas que siguen abiertas

| ID | Tema | Documento |
|---|---|---|
| INV-01 | Método de costeo | `ERP-DECISIONES-PENDIENTES.md:978` (se integra en DEC-INV-5) |
| INV-02 | Artículos sin caducidad y series (reabre 016) | `:992` |
| INV-03 | ¿Puede el técnico cerrar una unidad con merma? (regla vigente desde el bloque A) | `:1003` |
| INV-04 / E-13 | Aviso externo de recall; envío de la OC | `:1014`, `:1410` |
| INV-05 a INV-09 | Envío de la OC, ventanas de caducidad, calendario de conteos, SKU crítico y valores | `:1029-1038` |
| E-09 | Escáner con cámara (y etiquetas) | `:1406` |
| E-15 | Descontar refacciones de mantenimiento | `:1412` |
| Material surtido al corregir | (a) devolver primero, (b) conservar, (c) otra | `ERP-PENDIENTES.md` §8 (se integra en DEC-INV-6 e) |

---

## 7. Hoja de ruta

Las etapas están ordenadas por dependencias y riesgo. Las etapas 1 y 2a se pueden hacer **sin decisiones nuevas**.

**Etapa 1 · Integridad inmediata. No requiere decisiones.**
- **Objetivo:** cerrar los defectos que crean o duplican existencia y los controles que fallan.
- **Alcance:**
  - DEF-INV-01: bloqueo por (trabajo, lote) en la devolución;
  - DEF-INV-02: conservar la clave en los comandos del módulo;
  - DEF-INV-04: ocultar las diferencias en la lista del conteo ciego;
  - DEF-INV-06 (parte técnica): fracción por piezas acumuladas y bloqueo de la devolución de fracciones de unidad abierta;
  - DEF-INV-11: estado de la UP en el surtido heredado;
  - DEF-INV-10 (conteo de OC en borrador y faltantes en el reorden);
  - DEF-INV-12.
- **Criterio de cierre:**
  - A:E8 repetido ≥ 20 veces con 0 excesos;
  - prueba de navegador con la respuesta perdida y reintento: 1 movimiento;
  - A:E9 sin `differences` mientras el conteo esté abierto;
  - tres atribuciones de 1/3 que suman 1.0000 y cierran sin merma;
  - suite `inventarios.test.js` y `correccion.test.js` en verde.

**Etapa 2a · Liberación de reservas al entregar. Parte de defecto.**
- **Alcance:** DEF-INV-03.
- **Criterio de cierre:** la entrega cancela las reservas abiertas con una acción registrada; C baja; las lecturas de
  Inteligencia coinciden.

**Etapa 2b · Ciclo de vida de la reserva.** Bloqueada por DEC-INV-2 y DEC-INV-3.
- **Alcance:** momento de nacimiento, degradación por déficit con aviso, liberación de órdenes abandonadas o canceladas y
  ajuste de cantidad.
- **Criterio de cierre:**
  - A:E6 con la degradación configurada: el surtido de la reserva que conserva protección pasa;
  - A:E14 conforme a la decisión.

**Etapa 3 · Valoración confiable.** El paso 1 no requiere decisión; los pasos 2 y 3 están bloqueados por DEC-INV-5 e INV-01.
- **Alcance:**
  1. costo congelado por movimiento (DEF-INV-05);
  2. valor y saldo a una fecha (C9.07, C11.03);
  3. cierre de periodo e imputación de la merma (si se decide).
- **Criterio de cierre:**
  - A:E13 con el costo del consumo sin cambios tras editar la referencia;
  - el valor a fin de mes reproducible;
  - Finanzas e Inteligencia muestran las mismas cifras antes y después.

**Etapa 4 · Discos, recetas y consumo.** Bloqueada por DEC-INV-1, DEC-INV-4 y DEC-INV-7.
- **Alcance:**
  - modelo de surtido y consumo;
  - demanda por rendimiento;
  - remanentes;
  - gestión de recetas versionadas;
  - precisión de las unidades discretas;
  - la parte de decisión de DEF-INV-08.
- **Criterio de cierre:**
  - A:E1 sin doble cargo;
  - A:E15 con la reserva completa al atribuir la fracción decidida;
  - Calidad sin justificación con el material completo.

**Etapa 5 · Correcciones y devoluciones.** Bloqueada por DEC-INV-6.
- **Alcance:**
  - contramovimientos ligados;
  - condición de la devolución;
  - reapertura de la demanda (migración del disparador);
  - devolución a proveedor;
  - material surtido al corregir.
- **Criterio de cierre:**
  - revertir una recepción sin consumo deja el saldo y el costo como antes;
  - con consumo, se rechaza o se registra según lo decidido;
  - una devolución «dañado» no aumenta E.

**Etapa 6 · Arranque operativo.** Bloqueada por DEC-INV-8, DEC-INV-9 y DEC-INV-12, más los valores de INV-08 e INV-09.
- **Alcance:**
  - carga inicial con costo y evidencia;
  - recepción retenida por categoría;
  - matriz de roles y segregación (DEF-INV-07);
  - CSV de existencias, kardex y valor;
  - valores reales de configuración.
- **Criterio de cierre:**
  - un conteo de arranque concilia con la carga;
  - las OC manuales respetan la aprobación;
  - las exportaciones coinciden con la API.

**Etapa 7 · Condicionales.** Solo si se aprueban: INV-02 (sin caducidad o series), E-09 (escáner y etiquetas), E-15
(refacciones), DEC-INV-10 (material de terceros o del cliente), DEC-INV-11 (atributos técnicos y vida útil tras la apertura) e
INV-04 (aviso de recall).

**Pendientes técnicos ya definidos** (sin decisión): todo lo de la etapa 1, DEF-INV-03 y DEF-INV-05 (paso 1 de la etapa 3).
**Bloqueados por decisiones:** las etapas 2b, 4, 5, 6 y 7 y el resto de la etapa 3.

---

## 8. Evidencia

### 8.1 Archivos inspeccionados

- **Motor:**
  - migraciones `006`, `007`, `009`, `010`, `015`, `016`, `026`, `035` y `039`;
  - `src/inventory.js`, `stock-availability.js`, `surtido.js`, `surtido-queries.js`, `recepcion.js`, `commands.js` y
    `comun.js`;
  - `src/dominio/inventarios.js`;
  - `src/modulos/inventarios.js` y `src/modulos/inventarios/*.js` (los siete archivos);
  - `src/ajustes/inventarios.js`;
  - semillas `010`, `015` y `055`.
- **Integraciones:**
  - `orders.js` y `modulos/tablero-ordenes.js`;
  - `modulos/correccion-ordenes.js` y `dominio/flujo.js`;
  - `modulos/calidad.js`, `modulos/produccion.js` y `dominio/rentabilidad.js`;
  - `modulos/finanzas-analisis.js` y `modulos/finanzas-cxp.js`;
  - `dominio/inteligencia*.js`, `modulos/equipos.js` y `modulos/logistica/*`.

  Las tres últimas líneas se revisaron con apoyo de subagentes de solo lectura; sus citas se verificaron por muestreo.
- **Interfaz:**
  - `apps/web/src/components/inventarios/*.jsx`, `surtido/SurtidoPanel.jsx` y `produccion/ConsumoAlCompletar.jsx`;
  - `lib/api.js` y `lib/useApi.js`.
- **Documentos:** los citados en §0.1, más `SPEC-02`, `SPEC-03` y `REPORTE_ARQUITECTURA_ERP.md` del repositorio de origen, y
  los dos informes previos de ingeniería inversa.

### 8.2 Comandos ejecutados y resultados

Entorno de las ejecuciones:
- pila de pruebas `inovatech-erp-dev` (PostgreSQL 55442 y Keycloak 58092), arrancada para esta auditoría y **detenida al
  terminar**, igual que estaba;
- Node 22.23.3 (`.nvmrc`);
- arnés aislado `dev/erp/entorno-prueba.mjs`, que crea una base nueva, migra, siembra, ejecuta y la **elimina**;
- `--sin-servidores`, de modo que no hubo ninguna API en marcha.

No se tocaron la pila de trabajo `inovatech-erp-local` ni su base `innovatech_erp_local`, ni la pila
`innovatech-backend-modulos-h021-*` de otra sesión.

```sh
ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/compose.mjs up -d --wait
# 1) Suite existente del módulo (línea base del árbol actual)
… node dev/erp/entorno-prueba.mjs --caso auditoria_base --sin-servidores -- node --test --test-concurrency=1 apps/api/test-erp/inventarios.test.js
#    → tests 18 · pass 18 · fail 0
# 2) Comprobaciones de la auditoría (E1–E13)
… node dev/erp/entorno-prueba.mjs --caso auditoria --sin-servidores -- node --test --test-concurrency=1 <evidencia>/auditoria-inventario.test.mjs
#    → tests 13 · pass 13 (registran observaciones; no imponen el comportamiento esperado)
# 3) Comprobaciones E14–E15
… node dev/erp/entorno-prueba.mjs --caso auditoria2 --sin-servidores -- node --test --test-concurrency=1 <evidencia>/auditoria-inventario-2.test.mjs
#    → tests 2 · pass 2
ERP_COMPOSE_PROJECT=inovatech-erp-dev … node dev/erp/compose.mjs stop
```

**Evidencia completa:** `_analisis/auditoria-inventarios-20261004/`, que contiene los dos archivos de comprobación, los JSON
de resultados y los tres registros de ejecución.

**E4 usó un fixture temporal:** un disparador que falla la pierna de entrada del traspaso. Se creó y eliminó dentro de la base
desechable, que después se borró. No modifica el producto.

Resultados observados:

| Escenario | Resultado |
|---|---|
| E1 · Recepción → reserva → surtido → consumo → devolución | La reserva pasa a `surtida` con 1. El consumo del mismo material se acepta como adicional (`aplicado_a_reserva=0`). Neto 2 con demanda 1. Se devuelven 2 y una devolución extra da `DEVOLUCION_EXCEDE`. |
| E2 · Doble clic y reintento | El replay con la misma clave da el mismo resultado y 1 movimiento. Misma clave con otro cuerpo → 409 `OPERACION_REUTILIZADA`. Una clave nueva duplica. Dos envíos simultáneos con claves distintas → 201 los dos. El saldo baja de 10 a 6. |
| E3 · Última existencia | Dos consumos por la última unidad: 1 gana en 5 de 5, con saldo 0. Merma contra consumo: 1 gana en 3 de 3. Dos despachadores con L = 1: `reservada` + `faltante`, y C = 1 al final. |
| E4 · Fallo a mitad del traspaso | 503 `SERVICIO_NO_DISPONIBLE`. 0 movimientos, 0 operación y 0 traspaso; saldos intactos. El reintento con la misma clave da 201 y aplica una vez. |
| E5 · Fracciones | Consumo de 0.3 disco → 201 (queda 1.7). 5 decimales → 400. Tres piezas con rendimiento 3: 0.3333 × 3, queda 0.0001, que al cerrar es merma. Devolver 0.3333 atribuido deja «0.3333 disco» elegible en PRINCIPAL. |
| E6 · Reservado y luego bloqueado | Las reservas siguen `reservada` con E = 0 y C = 2. Con un lote nuevo de 1: el surtido y el consumo de la reserva A → 409 `COBERTURA_INSUFICIENTE`; «proteger» evalúa 0. Al cancelar B, el surtido de A pasa. Con merma sobre la existencia protegida, el mismo bloqueo. |
| E7 · Cancelación con material entregado | Cancelar con 1 surtido de 3 da `cancelada` (`fulfilled` 1); el material sigue cargado al trabajo (neto 1). Cancelar una `surtida` → 409. |
| E8 · Devolución duplicada | Hacia almacenes distintos y de forma simultánea: 201 + 201 en 3 de 3, neto −1. Hacia el mismo almacén: 201 + 409 en 3 de 3. |
| E9 · Conteo con movimientos | 9 contados de 10, merma posterior de 3, envío `en_revision`, aprobación con 1 ajuste → saldo 6 (correcto). Ciego: el detalle oculta, pero la lista muestra `differences=1` y Existencias el saldo. |
| E10 · Reversión | 41 rutas de inventario; ninguna revierte (la única candidata es `/devoluciones`). La baja de la entrada completa tras un consumo → 409 `EXISTENCIA_INSUFICIENTE`. |
| E11 · Permisos | Ver la tabla siguiente. El técnico consume para cualquier UP: 201. |
| E12 · Persistencia y conciliación | Kardex del lote E1: 4 filas antes y 4 después de reiniciar la API. 0 posiciones descuadradas libro↔saldo, 0 negativos. 0 reservas creadas en la corrida con `fulfilled` sin conciliar. 0 reservas abiertas de UP entregadas en la semilla. |
| E13 · Costo histórico | Estándar: consumo a 10.00; tras editar la referencia a 20, el mismo consumo vale 20.00; con promedio, 20.00. Se restauró el método. |
| E14 · Momento de la reserva | El evento se emite en el alta. Con la revisión en `en_revision`, las reservas ZIR 1 y COLORANTE 0.2 quedan `reservada`. |
| E15 · Rendimiento y devolución | Atribuir 1 pieza aplica 0.125; la reserva queda `reservada` con 0.875 pendiente y Producción ve «reservado». Surtido 1 y devuelto 1: la reserva sigue `surtida` con neto 0. |

Matriz de permisos ejecutada (A:E11). Las celdas dan el código HTTP; 403 es `NO_AUTORIZADO`.

| Rol | GET existencias | GET valor | POST mermas | POST transferencias | POST consumos | POST devoluciones | POST retenciones | POST recepciones |
|---|---|---|---|---|---|---|---|---|
| técnico | 200 | 403 | 403 | 403 | 201 | 403 | 403 | 403 |
| recepción | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| dirección | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 |
| coordinación | 200 | 403 | 403 | 201 | 201 | 201 | 403 | 403 |
| calidad | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| logística | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| finanzas | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 |

### 8.3 Comprobaciones no realizadas y causa

- **Navegador:** no se ejecutó en esta auditoría. Se citan las pruebas t9, t13, cierre y bloque A de fases anteriores.
- **Reinicio de PostgreSQL:** no se hizo; consta en la fase de verificación final.
- **Suites heredadas h021:** no se repitieron. Contienen la concurrencia del surtido y la recepción heredados.
- **Caducidad por paso del tiempo:** no se ejecutó; se infiere de la regla común probada con la retención.
- **Entrega real de una UP con reserva abierta (DEF-INV-03):** no se ejecutó. Requiere el recorrido completo de Calidad y
  entrega; se dejó como evidencia de código.
- **Reorden, compras y recall más allá de T#11–#13:** solo se revisaron en el código. Esto incluye DEF-INV-07, DEF-INV-10 y
  las observaciones no confirmadas.
- **Rendimiento con volumen real:** no evaluable sin datos.
- **Básculas:** no evaluable por falta de información.

No se calcularon porcentajes de cobertura ni de reutilización.

### 8.4 Limitaciones

- No hay identificación por commit porque el espacio no es un repositorio git.
- Las citas de los subagentes en Finanzas, Inteligencia y Logística se verificaron por muestreo, no una por una.
- Los datos son sintéticos: valores de configuración, recetas y rendimientos son de ejemplo. Los hallazgos que dependen de
  ellos (p. ej., la sobrerreserva ×8) muestran el **mecanismo**, no una cifra real del laboratorio.
