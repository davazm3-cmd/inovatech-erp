// Predicado compartido entre filas RAW, revisión de fuente y sus referencias.
// Sólo alias/parámetros internos; valores del laboratorio y días se vinculan.
export function filtroUnidadesSql(alias='pu',lab='$1',dias='$2') {
  if(!/^[a-z][a-z0-9_]*$/.test(alias)||!/^\$[1-9]\d*$/.test(lab)||!/^\$[1-9]\d*$/.test(dias))throw new Error('Predicado de UP incompatible');
  return `${alias}.laboratory_id=${lab} AND (${alias}.status IN ('en_flujo','lista')
  OR (${alias}.status='entregada' AND ${alias}.delivered_at>transaction_timestamp()-make_interval(days=>${dias})))`;
}
