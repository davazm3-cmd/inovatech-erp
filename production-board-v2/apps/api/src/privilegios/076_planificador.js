// Contrato de privilegios del runtime para 076_planificador.sql (AUD-100; transcripción explícita de sus GRANT): el ajuste del
// planificador y sus ejecuciones son solo de alta (sin UPDATE ni DELETE; immutable_record lo repite).
export const MIGRACION = '076_planificador.sql';
export const PRIVILEGIOS = {
  table: {scheduler_settings_versions: ['SELECT', 'INSERT'], scheduler_runs: ['SELECT', 'INSERT']},
};
