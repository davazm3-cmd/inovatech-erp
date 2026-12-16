// Predicado compartido entre filas RAW, revisión de fuente y sus referencias.
// Sólo alias/parámetros internos; valores del laboratorio y días se vinculan.
// La ventana es de días completos del laboratorio (David, 2026-12-15): una entrega sigue en la lista hasta que termina el día
// en que cumple `dias`, y todas salen juntas a medianoche. Antes salía cada una a su hora y cada salida vencía las lecturas
// compartidas; varias seguidas dejaban a los lectores calculando por su cuenta (LIS-30, rep17).
const PARAMETRO=/^\$[1-9]\d*$/;
// Inicio de la ventana vista desde `instante` (una expresión SQL interna): la medianoche local de hace `dias` días.
export function inicioVentanaSql(dias='$2',zona='$3',instante='transaction_timestamp()') {
  if(!PARAMETRO.test(dias)||!PARAMETRO.test(zona))throw new Error('Ventana de entregadas incompatible');
  return `(((${instante} AT TIME ZONE ${zona}::text)::date-${dias}::int)::timestamp AT TIME ZONE ${zona}::text)`;
}
// Con cero días no entra ninguna entregada, como antes.
export function filtroUnidadesSql(alias='pu',lab='$1',dias='$2',zona='$3') {
  if(!/^[a-z][a-z0-9_]*$/.test(alias)||!PARAMETRO.test(lab))throw new Error('Predicado de UP incompatible');
  return `${alias}.laboratory_id=${lab} AND (${alias}.status IN ('en_flujo','lista')
  OR (${alias}.status='entregada' AND ${dias}::int>0 AND ${alias}.delivered_at>=${inicioVentanaSql(dias,zona)}))`;
}
