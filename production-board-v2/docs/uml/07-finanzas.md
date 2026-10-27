# 07 · Finanzas — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

Rutas relativas a `production-board-v2/apps/api/src/` salvo que se indique otra. Lenguaje de notación y orden de
secciones: [README.md](README.md).

## 1. Propósito y alcance

Finanzas lleva la cuenta del cliente (cuentas por cobrar, CxC), la cuenta con proveedores (cuentas por pagar, CxP), la
cobranza y la rentabilidad directa. **No es facturación fiscal**: no hay CFDI, IVA ni timbrado; `finanzas.facturar`
solo autoriza notas internas de crédito y de cargo.

Dentro: cargo de la orden, pagos manuales (efectivo o transferencia) y su concesión por persona, aplicaciones, reversos,
notas de crédito y de cargo, decisión de cobranza sobre cancelaciones, casos y gestiones de cobranza, estado de cuenta,
antigüedad de saldos (aging), CxP (facturas de proveedor, pagos, conciliación a tres vías), rentabilidad por orden y por
unidad, valuación de inventario y activos. Fuera: la creación de la orden y su aprobación (Órdenes y Captura), la caja
de efectivo del mensajero (Logística, que solo vincula un `payment_id` ya existente) y la nómina (solo se lee).

Fórmulas derivadas (nunca almacenadas): saldo del cargo = importe − Σ aplicaciones (con signo) − Σ notas de crédito;
remanente del pago = importe − aplicaciones (0 si está reversado); saldo neto de la cuenta = Σ cargos − Σ notas − Σ pagos
+ Σ reversos. Dinero como texto, `numeric(14,2)`.

## 2. Casos de uso

```mermaid
flowchart LR
  Adm((Administrador del laboratorio))
  Fin((Finanzas))
  Cob((Cobranza))
  Cxp((Cuentas por pagar))
  Staff((Personal con concesión))
  Dir((Dirección, lectura))
  Adm --> U1[Conceder o retirar pago manual]
  Staff --> U2[Registrar pago]
  Cob --> U3[Aplicar pago a cargos]
  Cob --> U4[Decidir cancelada: se cobra o se acredita]
  Cob --> U5[Caso y gestiones de cobranza]
  Fin --> U6[Reversar pago]
  Fin --> U7[Nota de crédito o de cargo]
  Cxp --> U8[Factura de proveedor y excedente]
  Cxp --> U9[Pago a proveedor y reverso]
  Dir --> U10[Estado de cuenta, aging, rentabilidad]
```

## 3. Componentes

| Archivo | Responsabilidad |
|---|---|
| `modulos/finanzas.js` | Rutas de CxC: lecturas, pagos, notas, decisión de cobranza, casos, tarea `finanzas.vencidos` |
| `modulos/finanzas-cxp.js` | Rutas de CxP bajo `/api/v1/finanzas/cxp/` |
| `modulos/finanzas-analisis.js` | Lecturas de rentabilidad, valuación de inventario y activos |
| `manual-payment-grants.js` | Concesión de `payments.manual.record` por contexto |
| `dominio/finanzas.js` | CTE de saldos y pagos, bloqueo y revisión de la cuenta, validación e inserción de aplicaciones |
| `dominio/finanzas-cxp.js` | Equivalente para proveedores, estados de factura y pago, `resumenCxp` |
| `dominio/ingreso-neto.js` | Cálculo único de ingreso neto (también lo usa Inteligencia y Dentistas) |
| `dominio/rentabilidad.js` | Ingreso, material y mano de obra por orden y por unidad |
| `dominio/ordenes.js` (`crearCargoDeOrden`) | Origen del cargo (módulo ajeno) |
| `apps/web/src/components/finanzas/` | FinanzasPage, Resumen, CuentasPorCobrar, EstadosCuenta, Pagos, Notas, Aging, Cobranza, ComprasCxP, Rentabilidad, InventarioValuacion, ActivosReposicion, NominaProductiva, FlowEconomics, Configuracion |

Permisos: `finanzas.leer`, `finanzas.cobranza`, `finanzas.reversar`, `finanzas.facturar`, `finanzas.configurar`,
`finanzas.cxp`; costos de inventario con `inventario.costos`.

```mermaid
flowchart TB
  Ord[Órdenes y Captura] -->|crearCargoDeOrden| CxC
  subgraph Fin[Finanzas]
    CxC[finanzas.js]
    CxP[finanzas-cxp.js]
    An[finanzas-analisis.js]
    Gr[manual-payment-grants.js]
    Dom[dominio: finanzas, ingreso-neto, rentabilidad]
  end
  Gr -->|payments.manual.record| CxC
  CxC --> Dom
  An --> Dom
  Inv[Inventarios: OC y recepciones] --> CxP
  Log[Logística: caja de efectivo] -->|vincula payment_id| CxC
  Nom[Nómina de destajo] --> An
  Dom --> Intel[Inteligencia y Dentistas]
```

Comandos de CxC (ruta bajo `/api/v1/finanzas`):

| Comando | Ruta | Permiso | Errores propios |
|---|---|---|---|
| `registrarPago` | POST `/pagos` | `finanzas.leer` y concesión `payments.manual.record` | 403 `FACULTAD_PAGO_REQUERIDA`, 403 `CLIENTE_FUERA_DE_CONTEXTO`, 422 `FECHA_FUTURA` |
| `aplicarPago` | POST `/pagos/:id/aplicacion` | cobranza | 409 `PAGO_REVERSADO`, 422 `APLICACION_EXCEDE_*` |
| `reversarPago` | POST `/pagos/:id/reverso` | reversar, con motivo | 409 `YA_REVERSADO`, 409 `EFECTIVO_CONCILIADO` |
| `registrarNotaCredito` | POST `/notas-credito` | facturar | 422 `NOTA_EXCEDE_SALDO` |
| `registrarNotaCargo` | POST `/notas-cargo` | facturar | cargo sin orden; vencimiento = hoy + días de crédito |
| `registrarDecisionCobranza` | POST `/cargos/:id/decision` | cobranza (y facturar si «se_acredita») | 409 `NO_POR_DECIDIR` |
| `revertirDecisionCobranza` | por decisión | cobranza | 409 `NO_REVERSIBLE`, `YA_REVERTIDA`, `MOVIMIENTOS_POSTERIORES` |
| `guardarCasoCobranza` | POST `/cobranza/casos` | cobranza | 422 `RESPONSABLE_INVALIDO`, 409 `REVISION_CAMBIO` |
| `registrarGestionCobranza` | POST `/cobranza/casos/:id/gestiones` | cobranza | 422 `TIPO_GESTION_INVALIDO`, `FECHA_INVALIDA` |

Lecturas (GET): contadores, resumen, cuentas, cuentas/:customerId, cargos, aging, estados-cuenta/:customerId, pagos,
pagos/:id, notas, cobranza, gestiones y responsables; en CxP: resumen, compras, facturas, proveedores, pagos, aging;
en análisis: `rentabilidad/ordenes`, `rentabilidad/ordenes/:orderId`, `rentabilidad/unidades`, `inventario/valuacion`,
`activos`.

Comandos de CxP (`/api/v1/finanzas/cxp`, permiso `finanzas.cxp`; reversar con `finanzas.reversar`):
`registrarFacturaProveedor` (POST `/facturas`), `autorizarExcedenteFactura`, `ampararRecepcionesFactura`,
`anularFacturaProveedor`, `registrarPagoProveedor`, `aplicarPagoProveedor`, `reversarPagoProveedor`.

Concesión (`manual-payment-grants.js`, `/api/v1/manual-payment-grants`): GET lista, GET `/:contextId` con historial,
POST `/:contextId` con `{contract_version:'1', permission, enabled, expected_revision}` y GET de operación por clave.
Solo un contexto `lab_admin` con `payments.manual.delegate`; el destinatario es de contexto `lab_staff`, `technician` o
`lab_admin`.

## 4. Modelo de datos

```mermaid
classDiagram
  class customer_account_state { revision }
  class charges { folio CAR o NCA; kind orden o nota_cargo; amount; issued_on; due_date; order_id }
  class charge_credits { folio NCR; amount }
  class payments { folio PAG; method efectivo o transferencia; reference; paid_on; reversed_at; reversal_reason }
  class payment_applications { amount con signo, distinto de 0 }
  class collection_decisions { decision se_cobra o se_acredita; credit_id }
  class collection_cases { prioridad; responsable; revision }
  class collection_activities { resultado pendiente, promesa o incobrable }
  class manual_payment_grant_state { revision }
  class manual_payment_grant_events
  class supplier_account_state { revision }
  class supplier_invoices { folio FP; amount; due_date; excess; cancelled_at }
  class supplier_invoice_receipts
  class supplier_invoice_excess_authorizations { reason; authorized_by }
  class supplier_payments { folio PP; method; reference; reversed_at }
  class supplier_payment_applications { amount con signo }
  customer_account_state "1" -- "*" charges
  charges "1" -- "*" charge_credits
  charges "1" -- "*" payment_applications
  payments "1" -- "*" payment_applications
  charges "1" -- "*" collection_decisions
  collection_cases "1" -- "*" collection_activities
  manual_payment_grant_state "1" -- "*" manual_payment_grant_events
  supplier_account_state "1" -- "*" supplier_invoices
  supplier_invoices "1" -- "*" supplier_invoice_receipts
  supplier_invoices "1" -- "0..1" supplier_invoice_excess_authorizations
  supplier_invoices "1" -- "*" supplier_payment_applications
  supplier_payments "1" -- "*" supplier_payment_applications
```

Claves compuestas `(laboratory_id, id)` en todas. Son inmutables (disparador `immutable_record`) las aplicaciones,
notas de crédito, gestiones, decisiones, recepciones de factura y autorizaciones. Pagos y facturas admiten una sola
modificación: el reverso o la anulación con motivo. Un cargo de orden es único por orden. Una factura de proveedor no
se anula con pagos aplicados (`FACTURA_CON_PAGOS`) y una recepción se ampara en una sola factura vigente.

Folios: CAR- (cargo de orden), NCA- (nota de cargo), NCR- (nota de crédito; NC- en la 024, NCR- desde la 073), PAG-,
COB- (caso de cobranza), FP-, PP-. No son fiscales y pueden saltarse números.

## 5. Estados

```mermaid
stateDiagram-v2
  state "Cargo" as C {
    [*] --> corriente
    corriente --> vencido: vencimiento menor que hoy
    corriente --> pagado: saldo menor o igual a 0
    vencido --> pagado: saldo menor o igual a 0
    corriente --> por_decidir: orden cancelada antes de producción con saldo
    vencido --> por_decidir: igual
    por_decidir --> corriente: se_cobra
    por_decidir --> pagado: se_acredita (nota por todo el saldo)
  }
```

```mermaid
stateDiagram-v2
  [*] --> sin_aplicar
  sin_aplicar --> parcial: aplicar parte
  parcial --> aplicado: aplicar el resto
  sin_aplicar --> aplicado: aplicar todo
  sin_aplicar --> reversado: reversar
  parcial --> reversado: reversar
  aplicado --> reversado: reversar
  reversado --> [*]
```

Factura de proveedor: vigente (con saldo), pagada (saldo menor o igual a 0), vencida (`DIAS_VENCIDA_SQL`) o anulada.
Pago a proveedor: aplicado, parcial, sin_aplicar o reversado (`ESTADO_PAGO_PROVEEDOR_SQL`).

## 6. Secuencias

Nacimiento del cargo.

```mermaid
sequenceDiagram
  participant O as Órdenes o Captura
  participant D as crearCargoDeOrden
  participant DB as Base
  O->>D: aprobación heredada o paso a producción
  D->>DB: lee finanzas.credito y credit_days del perfil
  D->>DB: INSERT charges kind orden, vence hoy + días
  D->>DB: aplica anticipos sin aplicar, por fecha (FIFO)
  D->>DB: avanza revisión de la cuenta
  D-->>O: cargo congelado
```

Registro de un pago manual.

```mermaid
sequenceDiagram
  actor U as Persona con concesión
  participant API as registrarPago
  participant DB as Base
  U->>API: POST /pagos con Idempotency-Key y expected_account_revision
  API->>DB: verifica concesión del contexto y cliente en contexto
  API->>DB: bloquea cuenta, compara revisión (409 SALDO_CAMBIO)
  API->>DB: INSERT payments y aplicaciones opcionales
  API->>DB: SET CONSTRAINTS check_application_balances IMMEDIATE
  API->>DB: avanza revisión
  API-->>U: 201 recibo, lo no aplicado queda como anticipo
```

Concesión.

```mermaid
sequenceDiagram
  actor A as Admin con payments.manual.delegate
  participant G as manual-payment-grants
  A->>G: POST /:contextId enabled, expected_revision
  G->>G: destinatario permitido y no es autoconcesión (AUD-09)
  G->>G: revisión (409 REVISION_CAMBIO)
  G-->>A: estado y evento de historial
```

Decisión de cobranza sobre cancelada.

```mermaid
sequenceDiagram
  actor C as Cobranza
  participant API as registrarDecisionCobranza
  participant DB as Base
  C->>API: se_cobra o se_acredita
  API->>DB: verifica por decidir (409 NO_POR_DECIDIR)
  alt se_cobra
    API->>DB: el saldo vuelve a tramos, vencidos y DSO
  else se_acredita
    API->>DB: nota de crédito NCR por todo el saldo
  end
```

Aviso diario de vencidos: la tarea `finanzas.vencidos` (`evaluarSaldosVencidos`) emite un aviso `finanzas.vencido` por
cliente y día, con bloqueo consultivo, sin contar lo por decidir.

## 7. Decisiones y pendientes

- El cargo nace en dos rutas de código: aprobación heredada del tablero (`tablero-ordenes.js`, si el importe es mayor
  que 0) y paso a producción de Captura (`captura-incorporacion.js`, congela la cotización; 409
  `CARGO_PREVIO_INCOMPATIBLE` si ya hay cargo). `ERP-DISENO.md` §2.1 dice «al aprobar»; DEC-CAP-36 lo mueve al paso a
  producción.
- Ingreso neto único (AUD-25): cargo en su fecha, nota en la suya. La cancelada antes de producción sale de ventas
  (R-194); la cancelada en producción cuenta como venta salvo lo que Finanzas acredite (AUD-37). Aging y estados de
  cuenta no usan ese cálculo.
- Sin facturación fiscal. Sin autoconcesión del pago manual (regla `facultades.pago_manual.prohibir_autoconcesion`,
  encendida por omisión; apagada se anota en bitácora).
- Tolerancia de factura (`tolerancia_factura_pct`) vacía de fábrica; el excedente exige autorización de otra persona,
  apagable en Configuración (AUD-110). Precios de compra solo con `finanzas.cxp` o `inventario.costos` (AUD-40).
- No confirmado: lecturas de estados de cuenta, aging y resumen leídas solo por nombre; tablas de CxP descritas desde
  la 034, 074 y las migraciones posteriores no revisadas una a una.

## 8. Fuentes

`modulos/finanzas.js`, `modulos/finanzas-cxp.js`, `modulos/finanzas-analisis.js`, `manual-payment-grants.js`,
`dominio/finanzas.js`, `dominio/finanzas-cxp.js`, `dominio/rentabilidad.js`, `dominio/ingreso-neto.js`,
`dominio/ordenes.js`; migraciones 004, 024, 029, 034, 069, 073, 074; `apps/web/src/components/finanzas/`;
`docs/ERP-DISENO.md` §2.
