// Contrato de privilegios del runtime para 069_decision_cobranza_por_decidir.sql (AUD-69; transcripción explícita de su GRANT):
// la decisión de cobranza sobre el saldo de una orden cancelada «por decidir» es solo de alta (sin UPDATE ni DELETE; el
// disparador immutable_record lo repite). La guarda limita ese INSERT: el cargo es de una orden cancelada antes de producción,
// «se cobra» toma todo el saldo, «se acredita» (solo sin «se cobra» previo) lleva su nota de crédito por ese saldo emitida en la misma
// operación, la operación es la del comando y el instante lo pone la base. La nota de crédito de «se acredita» queda bajo el INSERT
// de tabla de 024 sobre charge_credits.
export const MIGRACION = '069_decision_cobranza_por_decidir.sql';
export const PRIVILEGIOS = {
  table: {collection_decisions: ['SELECT', 'INSERT']},
  guardedBy: {collection_decisions: [['guard_collection_decision', 'guard_collection_decision']]},
};
