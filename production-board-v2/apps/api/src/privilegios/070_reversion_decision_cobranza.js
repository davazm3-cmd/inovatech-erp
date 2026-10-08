// Contrato de privilegios del runtime para 070_reversion_decision_cobranza.sql (AUD-81; transcripción explícita de su GRANT): la
// reversión de una decisión de cobranza «se cobra» es solo de alta (sin UPDATE ni DELETE; el disparador immutable_record lo repite).
// La guarda limita ese INSERT: la decisión es una «se cobra» (una «se acredita» no se revierte), la operación es la del comando y el
// instante lo pone la base; la llave única admite una sola reversión por decisión. collection_decisions sigue con el SELECT e INSERT
// de 069; su guarda (la misma función, reemplazada en 070) pone la ronda de cada decisión y exige que no haya una «se cobra» vigente.
export const MIGRACION = '070_reversion_decision_cobranza.sql';
export const PRIVILEGIOS = {
  table: {collection_decision_reversals: ['SELECT', 'INSERT']},
  guardedBy: {collection_decision_reversals: [['guard_collection_decision_reversal', 'guard_collection_decision_reversal']]},
};
