// Ingreso neto: UN SOLO cálculo, compartido por Inteligencia, Dentistas y Finanzas › Rentabilidad (AUD-25, decisión de David
// del 2026-10-06; R1 de la revisión de la etapa 3). Reglas:
//  · Cada cargo cuenta en su fecha de emisión (charges.issued_on) y cada nota de crédito en SU PROPIA fecha: la fecha del
//    laboratorio en que se registró (created_at en la zona del laboratorio). Una nota de un periodo posterior resta en ese
//    periodo; nunca reexpresa un periodo ya informado.
//  · Excepción R-194: la orden cancelada ANTES de producción sale de ventas, rentabilidad e indicadores en TODOS los periodos:
//    no cuentan ni su cargo ni sus notas de crédito (tampoco la nota automática de D28). Se informa aparte, como «canceladas»
//    (cuántas órdenes y el importe de su cargo), en el periodo de la fecha de su cancelación.
//  · AUD-37 (David, 2026-10-07; alinea R-194 y D28 de la SPEC): la orden cancelada EN producción (D27) cuenta como venta por lo
//    que Finanzas no acredite: su cargo en su fecha y cada nota de crédito en la suya, como cualquier orden. Además se informa
//    aparte, como «canceladas en producción» (cuántas y su importe neto: cargo − notas de crédito a la fecha), en el periodo de
//    su cancelación. Así ventas, saldo y DSO cuadran: su cargo sigue en la cuenta del cliente hasta que Finanzas decida.
//  · Antes o en producción lo dice el mismo dato con que la cancelación decidió la nota (D28): si la orden tiene unidades de
//    producción (llegoAProduccion). Ese dato ya no cambia al cancelar: las unidades no se borran (el runtime no tiene DELETE) y
//    una orden cancelada no incorpora unidades (incorporar cambia order_admin y guard_order_admin cierra la orden cancelada).
//  · Las notas de cargo (cargos sin orden) cuentan como cualquier cargo, con sus notas de crédito.
//  · Saldos por cobrar, antigüedad de saldos y estados de cuenta NO usan este cálculo: siguen contando todos los cargos y todas
//    las notas, porque son la cuenta del cliente, no la venta. AUD-56: los «cargos del mes» del portal y del estado de cuenta de
//    Dentistas también son la cuenta (cargos emitidos y, aparte, notas de crédito del mes), no este cálculo.
//  · AUD-59 (David, 2026-10-07): la cancelada antes de producción cuyo cargo conserva saldo (D28 no puso la nota porque había un
//    pago aplicado; cobranza decide, FIN-04) sigue fuera de ventas; en la antigüedad de saldos va aparte, como «orden cancelada ·
//    por decidir», y no entra al DSO mientras tenga saldo (porDecidir). AUD-68: tampoco en los vencidos. AUD-69: deja de estar
//    por decidir cuando cobranza decide «se cobra» (vuelve a los tramos, a los vencidos y al DSO desde ese instante) o «se
//    acredita» (nota de crédito por el saldo). AUD-67: en cualquier corte del DSO, la cancelada antes de producción queda fuera
//    del saldo y de la venta (fueraDelDso).
//  · AUD-71 (David, 2026-10-08): con «se cobra», lo que se decidió cobrar (el importe de la decisión: el saldo vigente al decidir)
//    es venta desde el día de la decisión (fecha del laboratorio), en ese periodo y sin tocar los anteriores: el cargo y las notas
//    de la cancelada siguen fuera de ventas (R-194) y la venta es la decisión. Así el DSO cuenta saldo y venta juntos desde ese
//    día, como pide AUD-67. Se muestra aparte, como «cancelada · se cobra (decisión de cobranza)» (ETIQUETA_SE_COBRA), sin
//    mezclarlo con las ventas normales: sus movimientos son de tipo 'se_cobra' (KIND_SE_COBRA).
//  · AUD-81 (David, 2026-10-08): «Revertir decisión» de una «se cobra»: el saldo vuelve a por decidir (otra vez fuera de los
//    tramos, de los vencidos y del DSO) y la venta de AUD-71 deja de contar desde la fecha de la reversión, sin reexpresar: la
//    reversión resta lo decidido en su propia fecha, como una nota de crédito en la suya.
//  · AUD-83 (David, 2026-10-08): con una «se cobra» vigente, una nota de crédito posterior sobre ese cargo resta de la venta en la
//    fecha de la nota (como cualquier nota) y un pago revertido posterior suma en la fecha del reverso (la clínica vuelve a deber
//    eso y ya estaba decidido cobrarlo); los periodos anteriores no cambian. Se muestran dentro de «cancelada · se cobra», no como
//    notas de crédito normales (movimientosSeCobra). AUD-84 impide revertir una decisión con pagos o notas posteriores, así que la
//    reversión resta siempre lo decidido completo y nunca borra venta cobrada.
// Las funciones devuelven SQL; sus argumentos son marcadores de parámetro ($n) o expresiones del código, nunca texto de la
// petición. `desde` y `hasta` son fechas del laboratorio (inclusive); 'NULL' deja ese lado sin límite. Dinero en numeric.

// Fecha de negocio de una nota de crédito (alias de charge_credits): la del laboratorio en que se registró.
export const fechaNota = (alias, tz) => `(${alias}.created_at AT TIME ZONE ${tz})::date`;

// La orden (expresión con su id) llegó a producción: tiene unidades de producción, de cualquier estado (D28, AUD-37).
export const llegoAProduccion = (lab, orderId) => `EXISTS(SELECT 1 FROM production_units pu_p WHERE pu_p.laboratory_id=${lab} AND pu_p.order_id=${orderId})`;

// La orden (expresión con su id; NULL en una nota de cargo) cuenta en ventas: no es una orden cancelada antes de producción
// (R-194). La cancelada en producción sí cuenta (AUD-37).
export const cuentaEnVentas = (lab, orderId) => `NOT EXISTS(SELECT 1 FROM order_admin oa_c WHERE oa_c.laboratory_id=${lab} AND oa_c.order_id=${orderId}
  AND oa_c.cancelled_at IS NOT NULL AND NOT ${llegoAProduccion('oa_c.laboratory_id', 'oa_c.order_id')})`;

// AUD-59 (David, 2026-10-07): la orden del cargo (expresión con su id; NULL en una nota de cargo, que nunca lo cumple) es una
// cancelada antes de producción, la que sale de ventas (lo contrario de cuentaEnVentas para un cargo de orden). Un cargo así con
// saldo pendiente es «orden cancelada · por decidir» mientras cobranza no decida (porDecidir, abajo): D28 no puso la nota porque
// había un pago aplicado y cobranza decide (FIN-04). La antigüedad de saldos lo muestra aparte, no en sus tramos, y el DSO no lo
// cuenta (ni en el numerador ni en el denominador); con saldo cero (nota de crédito o pago) ya no está en la cuenta por cobrar.
// `al` (opcional): instante en que se evalúa (la orden ya estaba cancelada entonces), para un corte pasado.
export const canceladaAntesDeProduccion = (lab, orderId, al = null) => `EXISTS(SELECT 1 FROM order_admin oa_d WHERE oa_d.laboratory_id=${lab} AND oa_d.order_id=${orderId}
  AND oa_d.cancelled_at IS NOT NULL${al ? ` AND oa_d.cancelled_at<=${al}` : ''} AND NOT ${llegoAProduccion('oa_d.laboratory_id', 'oa_d.order_id')})`;
export const ETIQUETA_POR_DECIDIR = 'Orden cancelada · por decidir';
// AUD-69 (David, 2026-10-07): cobranza decidió «se cobra» sobre el cargo (expresión con su id), hasta el instante `al` (opcional;
// sin él, a la fecha). Desde esa decisión el cargo deja de estar por decidir: su saldo vuelve a los tramos, a los vencidos y al DSO.
// «Se acredita» no hace falta aquí: la nota de crédito deja el saldo en cero (y un reverso de pago que le devuelva saldo lo deja
// otra vez por decidir, AUD-59). AUD-81: la decisión cuenta mientras está vigente; desde su reversión (hasta `al`) ya no, y el cargo
// vuelve a estar por decidir.
export const decididoSeCobra = (lab, chargeId, al = null) => `EXISTS(SELECT 1 FROM collection_decisions cd_d WHERE cd_d.laboratory_id=${lab}
  AND cd_d.charge_id=${chargeId} AND cd_d.decision='se_cobra'${al ? ` AND cd_d.decided_at<=${al}` : ''}
  AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals cr_d WHERE cr_d.laboratory_id=cd_d.laboratory_id AND cr_d.decision_id=cd_d.id${al ? ` AND cr_d.reversed_at<=${al}` : ''}))`;
// AUD-59 y AUD-69: el cargo (`orderId` y `chargeId`, expresiones con sus id) está «por decidir»: es de una orden cancelada antes de
// producción (ya cancelada en `al`) y cobranza no ha decidido «se cobra» (hasta `al`). El saldo > 0 lo exige quien la usa. Fuera de
// los tramos (aparte en la antigüedad), de los vencidos (AUD-68) y del DSO.
export const porDecidir = (lab, orderId, chargeId, al = null) => `(${canceladaAntesDeProduccion(lab, orderId, al)} AND NOT ${decididoSeCobra(lab, chargeId, al)})`;
// AUD-67 (David, 2026-10-07): el saldo del cargo queda fuera del numerador del DSO en el corte `al` si su orden es una cancelada
// antes de producción, aunque se cancelara después de ese corte: como su venta, que sale del denominador de todos los periodos
// (R-194, AUD-25). Así el comparador no se infla. Vuelve al DSO desde que cobranza decide «se cobra» (AUD-69), nunca antes, y su
// venta entra al denominador desde el mismo día (AUD-71); desde la reversión (AUD-81), los dos vuelven a quedar fuera.
export const fueraDelDso = (lab, orderId, chargeId, al) => `(${canceladaAntesDeProduccion(lab, orderId)} AND NOT ${decididoSeCobra(lab, chargeId, al)})`;

// AUD-71: tipo (columna kind) de los movimientos de ingreso de las decisiones «se cobra» y su etiqueta, para mostrarlos aparte.
export const KIND_SE_COBRA = 'se_cobra';
export const ETIQUETA_SE_COBRA = 'Cancelada · se cobra (decisión de cobranza)';
// AUD-83: subtipo de cada movimiento 'se_cobra' (columna subtipo de movimientosIngreso y tipo de decisionesSeCobra) y cómo se nombra
// en los hechos de Inteligencia.
export const TIPOS_SE_COBRA = {decision: 'Decisión «se cobra»', reversion: 'Reversión de «se cobra»',
  nota_credito: 'Nota de crédito posterior a «se cobra»', reverso_pago: 'Reverso de pago posterior a «se cobra»'};

// AUD-83: el instante `t` (expresión) cae mientras la decisión `d` (alias de collection_decisions) es una «se cobra» vigente:
// después de decidirla y antes de su reversión, si la hubo. Lo que ocurre antes de la decisión ya está en lo decidido (el saldo al
// decidir) y lo que ocurre después de una reversión es otra vez de una cancelada por decidir, fuera de ventas (R-194).
const enSeCobraVigente = (d, t) => `${d}.decision='se_cobra' AND ${t}>${d}.decided_at
  AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r_v WHERE r_v.laboratory_id=${d}.laboratory_id AND r_v.decision_id=${d}.id AND r_v.reversed_at<=${t})`;

// Movimientos de venta de las decisiones «se cobra» (AUD-71, AUD-81, AUD-83), una sola definición para el ingreso y para mostrarlos
// aparte. Columnas: customer_id, order_id, charge_id, cargo_folio, emitido (fecha de emisión del cargo), decision_id, tipo, documento
// (folio: el cargo en la decisión y su reversión, la nota de crédito o el pago), importe (con signo), fecha (del laboratorio), at
// (instante del registro), motivo. Tipos:
//  · 'decision' (+ lo decidido, en la fecha de la decisión) y 'reversion' (− lo decidido, en la de la reversión);
//  · 'nota_credito' (AUD-83): cada nota de crédito sobre el cargo registrada con la decisión vigente, − su importe en su fecha;
//  · 'reverso_pago' (AUD-83): cada reverso de pago sobre el cargo con la decisión vigente suma, en la fecha del reverso, lo que ese
//    pago había aplicado al cargo ANTES de la decisión (no estaba en lo decidido y la clínica vuelve a deberlo). Lo que el pago aplicó
//    después de la decisión ya era venta (estaba en lo decidido): reversarlo no la suma otra vez. Un pago se reversa una sola vez
//    (024) y su reverso es la única aplicación negativa.
// Una nota o un reverso cae a lo más en una decisión: las «se cobra» de un cargo no se traslapan (070: otra solo tras revertir).
const movimientosSeCobra = ({lab, tz}) => `SELECT ch.customer_id,ch.order_id,ch.id AS charge_id,ch.folio AS cargo_folio,ch.issued_on AS emitido,d.id AS decision_id,
      'decision'::text AS tipo,ch.folio AS documento,d.amount AS importe,(d.decided_at AT TIME ZONE ${tz})::date AS fecha,d.decided_at AS at,d.reason AS motivo
    FROM collection_decisions d JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id) WHERE d.laboratory_id=${lab} AND d.decision='se_cobra'
  UNION ALL SELECT ch.customer_id,ch.order_id,ch.id,ch.folio,ch.issued_on,d.id,'reversion',ch.folio,-d.amount,(r.reversed_at AT TIME ZONE ${tz})::date,r.reversed_at,r.reason
    FROM collection_decision_reversals r JOIN collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id)
    JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id) WHERE r.laboratory_id=${lab}
  UNION ALL SELECT ch.customer_id,ch.order_id,ch.id,ch.folio,ch.issued_on,d.id,'nota_credito',x.folio,-x.amount,${fechaNota('x', tz)},x.created_at,x.reason
    FROM charge_credits x JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(x.laboratory_id,x.charge_id)
    JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE x.laboratory_id=${lab} AND ${enSeCobraVigente('d', 'x.created_at')}
  UNION ALL SELECT q.* FROM (SELECT ch.customer_id,ch.order_id,ch.id,ch.folio,ch.issued_on,d.id,'reverso_pago',p.folio,
      least(-a.amount,coalesce((SELECT sum(a0.amount) FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id AND a0.payment_id=a.payment_id
        AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at),0)) AS importe,(p.reversed_at AT TIME ZONE ${tz})::date,p.reversed_at,p.reversal_reason
    FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
    JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(a.laboratory_id,a.charge_id)
    JOIN charges ch ON (ch.laboratory_id,ch.id)=(a.laboratory_id,a.charge_id)
    WHERE a.laboratory_id=${lab} AND a.amount<0 AND p.reversed_at IS NOT NULL AND ${enSeCobraVigente('d', 'a.created_at')}) q WHERE q.importe>0`;

// Movimientos de ingreso de la ventana: cada cargo en su fecha (+) y cada nota de crédito en la suya (−), sin las órdenes
// canceladas antes de producción. AUD-71, AUD-81 y AUD-83: además, los movimientos de las decisiones «se cobra»
// (movimientosSeCobra: la decisión suma lo decidido en su fecha y la reversión lo resta en la suya; con la decisión vigente, cada
// nota de crédito resta en su fecha y cada reverso de pago suma en la suya), con kind 'se_cobra' y es_cargo 0 (no son cargos ni
// notas de crédito normales: quien cuenta cargos o notas los distingue por kind). Columnas: customer_id, order_id (NULL en notas de
// cargo), charge_id, kind ('orden' | 'nota_cargo' del cargo | 'se_cobra'), folio (del documento: cargo, nota o pago; el cargo en
// una decisión), fecha, emitido (fecha de emisión del cargo), importe (con signo), es_cargo (1 | 0) y subtipo (NULL salvo en
// 'se_cobra': 'decision', 'reversion', 'nota_credito' o 'reverso_pago', AUD-83).
export const movimientosIngreso = ({lab = '$1', tz, desde = 'NULL', hasta = 'NULL'}) => `SELECT m.* FROM (
    SELECT ch.customer_id,ch.order_id,ch.id AS charge_id,ch.kind,ch.folio,ch.issued_on AS fecha,ch.issued_on AS emitido,ch.amount AS importe,1 AS es_cargo,NULL::text AS subtipo
      FROM charges ch WHERE ch.laboratory_id=${lab}
    UNION ALL SELECT ch.customer_id,ch.order_id,ch.id,ch.kind,x.folio,${fechaNota('x', tz)},ch.issued_on,-x.amount,0,NULL
      FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE x.laboratory_id=${lab}
    UNION ALL SELECT s.customer_id,s.order_id,s.charge_id,'${KIND_SE_COBRA}',s.documento,s.fecha,s.emitido,s.importe,0,s.tipo FROM (${movimientosSeCobra({lab, tz})}) s) m
  WHERE (${desde}::date IS NULL OR m.fecha>=${desde}::date) AND (${hasta}::date IS NULL OR m.fecha<=${hasta}::date)
    AND (m.kind='${KIND_SE_COBRA}' OR ${cuentaEnVentas(lab, 'm.order_id')})`;

// AUD-71, AUD-81 y AUD-83: los movimientos de las decisiones «se cobra» de la ventana (fecha del laboratorio de cada registro), con
// lo que suman o restan a la venta: los mismos movimientos 'se_cobra' de movimientosIngreso, con los nombres para mostrarlos aparte.
// Siempre son de órdenes canceladas antes de producción (la guarda de 069 solo admite decisiones sobre ellas). Columnas:
// customer_id, cliente, order_id, orden_folio, charge_id, cargo_folio, decision_id, tipo ('decision' | 'reversion' |
// 'nota_credito' | 'reverso_pago'), documento (folio del cargo, de la nota o del pago), importe (con signo), fecha, at (instante
// del registro), motivo.
export const decisionesSeCobra = ({lab = '$1', tz, desde = 'NULL', hasta = 'NULL'}) => `SELECT k.* FROM (
    SELECT s.customer_id,cu.display_name AS cliente,s.order_id,oa.folio AS orden_folio,s.charge_id,s.cargo_folio,s.decision_id,s.tipo,s.documento,s.importe,s.fecha,s.at,s.motivo
    FROM (${movimientosSeCobra({lab, tz})}) s JOIN customers cu ON (cu.laboratory_id,cu.id)=(${lab},s.customer_id)
    LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(${lab},s.order_id)) k
  WHERE (${desde}::date IS NULL OR k.fecha>=${desde}::date) AND (${hasta}::date IS NULL OR k.fecha<=${hasta}::date)`;

// Ingreso neto de cada cliente en la ventana (base de la concentración top 5, del top de clientes y de su tabla de hechos).
export const netoPorCliente = p => `SELECT customer_id,sum(importe) AS s FROM (${movimientosIngreso(p)}) m GROUP BY customer_id`;

// Órdenes canceladas con cargo de orden, en la ventana de la FECHA DE SU CANCELACIÓN (zona del laboratorio). Columnas:
// customer_id, cliente, order_id, orden_folio, charge_id, cargo_folio, importe (el cargo), notas (Σ de sus notas de crédito a
// la fecha), fecha (de cancelación), cancelled_at y en_produccion: false = cancelada antes de producción, salió de ventas
// (R-194) y sus notas tampoco cuentan; true = cancelada en producción, cuenta como venta por cargo − notas (AUD-37).
export const ordenesCanceladas = ({lab = '$1', tz, desde = 'NULL', hasta = 'NULL'}) => `SELECT k.* FROM (
    SELECT ch.customer_id,cu.display_name AS cliente,ch.order_id,oa.folio AS orden_folio,ch.id AS charge_id,ch.folio AS cargo_folio,ch.amount AS importe,
      coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS notas,
      (oa.cancelled_at AT TIME ZONE ${tz})::date AS fecha,oa.cancelled_at,${llegoAProduccion('oa.laboratory_id', 'oa.order_id')} AS en_produccion
    FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    JOIN customers cu ON (cu.laboratory_id,cu.id)=(ch.laboratory_id,ch.customer_id)
    WHERE ch.laboratory_id=${lab} AND ch.kind='orden' AND oa.cancelled_at IS NOT NULL) k
  WHERE (${desde}::date IS NULL OR k.fecha>=${desde}::date) AND (${hasta}::date IS NULL OR k.fecha<=${hasta}::date)`;

// Resumen de las canceladas de una ventana (dinero como texto):
//  · canceladas: {ordenes, importe, notas_credito}, las canceladas antes de producción, fuera de ventas (R-194);
//  · en_produccion: {ordenes, importe, notas_credito, neto}, las canceladas en producción, que cuentan como venta por su neto
//    (AUD-37). Se muestran aparte; su cargo y sus notas ya están en el ingreso, cada uno en su fecha;
//  · se_cobra (AUD-71, AUD-81, AUD-83): {etiqueta, ordenes, decisiones, reversiones, notas_credito, reversos_pago, movimientos,
//    importe}, los movimientos de las decisiones «se cobra» registrados en la ventana: `importe` es lo que suman a la venta del
//    periodo (decisiones − reversiones − notas de crédito posteriores + reversos de pago posteriores), ya dentro del ingreso, aparte
//    de las ventas normales; `movimientos`, cuántos son. Va en su propia clave: `canceladas` y `en_produccion` no cambian de forma.
// `donde` es una condición extra sobre la fila `k` (cliente, doctor o búsqueda: customer_id, order_id, orden_folio, cargo_folio,
// cliente) cuyos marcadores empiezan en $5; `args`, sus valores.
export async function resumenCanceladas(c, {lab, tz, desde = null, hasta = null, donde = 'true', args = []}) {
  const suma = (col, etapa) => `coalesce(sum(${col}) FILTER (WHERE ${etapa}),0)::numeric(14,2)::text`;
  const r = (await c.query(`SELECT count(*) FILTER (WHERE NOT k.en_produccion)::int AS a_ordenes,${suma('k.importe', 'NOT k.en_produccion')} AS a_importe,
      ${suma('k.notas', 'NOT k.en_produccion')} AS a_notas,count(*) FILTER (WHERE k.en_produccion)::int AS p_ordenes,${suma('k.importe', 'k.en_produccion')} AS p_importe,
      ${suma('k.notas', 'k.en_produccion')} AS p_notas,${suma('k.importe-k.notas', 'k.en_produccion')} AS p_neto
    FROM (${ordenesCanceladas({lab: '$1', tz: '$2', desde: '$3', hasta: '$4'})}) k WHERE ${donde}`, [lab, tz, desde, hasta, ...args])).rows[0];
  const s = (await c.query(`SELECT count(DISTINCT k.order_id)::int AS ordenes,count(*) FILTER (WHERE k.tipo='decision')::int AS decisiones,
      count(*) FILTER (WHERE k.tipo='reversion')::int AS reversiones,count(*) FILTER (WHERE k.tipo='nota_credito')::int AS notas_credito,
      count(*) FILTER (WHERE k.tipo='reverso_pago')::int AS reversos_pago,count(*)::int AS movimientos,coalesce(sum(k.importe),0)::numeric(14,2)::text AS importe
    FROM (${decisionesSeCobra({lab: '$1', tz: '$2', desde: '$3', hasta: '$4'})}) k WHERE ${donde}`, [lab, tz, desde, hasta, ...args])).rows[0];
  return {canceladas: {ordenes: r.a_ordenes, importe: r.a_importe, notas_credito: r.a_notas},
    en_produccion: {ordenes: r.p_ordenes, importe: r.p_importe, notas_credito: r.p_notas, neto: r.p_neto},
    se_cobra: {etiqueta: ETIQUETA_SE_COBRA, ordenes: s.ordenes, decisiones: s.decisiones, reversiones: s.reversiones, notas_credito: s.notas_credito,
      reversos_pago: s.reversos_pago, movimientos: s.movimientos, importe: s.importe}};
}
