// Ingreso neto: UN SOLO cálculo, compartido por Inteligencia, Dentistas y Finanzas › Rentabilidad (AUD-25, decisión de David
// del 2026-10-06; R1 de la revisión de la etapa 3). Reglas:
//  · Cada cargo cuenta en su fecha de emisión (charges.issued_on) y cada nota de crédito en SU PROPIA fecha: la fecha del
//    laboratorio en que se registró (created_at en la zona del laboratorio). Una nota de un periodo posterior resta en ese
//    periodo; nunca reexpresa un periodo ya informado.
//  · Excepción R-194: la orden cancelada sale de ventas, rentabilidad e indicadores en TODOS los periodos: no cuentan ni su
//    cargo ni sus notas de crédito (tampoco la nota automática de D28). Se informa aparte, como «canceladas» (cuántas órdenes
//    y el importe de su cargo), en el periodo de la fecha de su cancelación.
//  · Las notas de cargo (cargos sin orden) cuentan como cualquier cargo, con sus notas de crédito.
//  · Saldos por cobrar, antigüedad de saldos y estados de cuenta NO usan este cálculo: siguen contando todos los cargos y todas
//    las notas, porque son la cuenta del cliente, no la venta.
// Las funciones devuelven SQL; sus argumentos son marcadores de parámetro ($n) o expresiones del código, nunca texto de la
// petición. `desde` y `hasta` son fechas del laboratorio (inclusive); 'NULL' deja ese lado sin límite. Dinero en numeric.

// Fecha de negocio de una nota de crédito (alias de charge_credits): la del laboratorio en que se registró.
export const fechaNota = (alias, tz) => `(${alias}.created_at AT TIME ZONE ${tz})::date`;

// La orden (expresión con su id; NULL en una nota de cargo) no está cancelada.
export const ordenVigente = (lab, orderId) => `NOT EXISTS(SELECT 1 FROM order_admin oa_c WHERE oa_c.laboratory_id=${lab} AND oa_c.order_id=${orderId}
  AND oa_c.cancelled_at IS NOT NULL)`;

// Movimientos de ingreso de la ventana: cada cargo en su fecha (+) y cada nota de crédito en la suya (−), sin las órdenes
// canceladas. Columnas: customer_id, order_id (NULL en notas de cargo), charge_id, kind ('orden' | 'nota_cargo' del cargo),
// folio (del documento: cargo o nota), fecha, emitido (fecha de emisión del cargo), importe (con signo), es_cargo (1 | 0).
export const movimientosIngreso = ({lab = '$1', tz, desde = 'NULL', hasta = 'NULL'}) => `SELECT m.* FROM (
    SELECT ch.customer_id,ch.order_id,ch.id AS charge_id,ch.kind,ch.folio,ch.issued_on AS fecha,ch.issued_on AS emitido,ch.amount AS importe,1 AS es_cargo
      FROM charges ch WHERE ch.laboratory_id=${lab}
    UNION ALL SELECT ch.customer_id,ch.order_id,ch.id,ch.kind,x.folio,${fechaNota('x', tz)},ch.issued_on,-x.amount,0
      FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE x.laboratory_id=${lab}) m
  WHERE (${desde}::date IS NULL OR m.fecha>=${desde}::date) AND (${hasta}::date IS NULL OR m.fecha<=${hasta}::date)
    AND ${ordenVigente(lab, 'm.order_id')}`;

// Ingreso neto de cada cliente en la ventana (base de la concentración top 5, del top de clientes y de su tabla de hechos).
export const netoPorCliente = p => `SELECT customer_id,sum(importe) AS s FROM (${movimientosIngreso(p)}) m GROUP BY customer_id`;

// Órdenes canceladas con cargo de orden, en la ventana de la FECHA DE SU CANCELACIÓN (zona del laboratorio): lo que salió de
// ventas por R-194. Columnas: customer_id, cliente, order_id, orden_folio, charge_id, cargo_folio, importe (el cargo), notas
// (Σ de sus notas de crédito, que tampoco cuentan), fecha (de cancelación) y cancelled_at.
export const ordenesCanceladas = ({lab = '$1', tz, desde = 'NULL', hasta = 'NULL'}) => `SELECT k.* FROM (
    SELECT ch.customer_id,cu.display_name AS cliente,ch.order_id,oa.folio AS orden_folio,ch.id AS charge_id,ch.folio AS cargo_folio,ch.amount AS importe,
      coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS notas,
      (oa.cancelled_at AT TIME ZONE ${tz})::date AS fecha,oa.cancelled_at
    FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    JOIN customers cu ON (cu.laboratory_id,cu.id)=(ch.laboratory_id,ch.customer_id)
    WHERE ch.laboratory_id=${lab} AND ch.kind='orden' AND oa.cancelled_at IS NOT NULL) k
  WHERE (${desde}::date IS NULL OR k.fecha>=${desde}::date) AND (${hasta}::date IS NULL OR k.fecha<=${hasta}::date)`;

// Resumen de las canceladas de una ventana: {ordenes, importe, notas_credito} (dinero como texto). `donde` es una condición
// extra sobre la fila `k` (cliente, doctor o búsqueda) cuyos marcadores empiezan en $5; `args`, sus valores.
export async function resumenCanceladas(c, {lab, tz, desde = null, hasta = null, donde = 'true', args = []}) {
  return (await c.query(`SELECT count(*)::int AS ordenes,coalesce(sum(k.importe),0)::numeric(14,2)::text AS importe,
      coalesce(sum(k.notas),0)::numeric(14,2)::text AS notas_credito
    FROM (${ordenesCanceladas({lab: '$1', tz: '$2', desde: '$3', hasta: '$4'})}) k WHERE ${donde}`, [lab, tz, desde, hasta, ...args])).rows[0];
}
