// Contrato de privilegios del runtime para 197_captura_exocad_pruebas_piloto.sql: el registro de pruebas con el laboratorio
// piloto solo se agrega (el historial no se edita ni se borra: lo impide el disparador).
export const MIGRACION = '197_captura_exocad_pruebas_piloto.sql';
export const PRIVILEGIOS = {
  table: {exocad_pilot_tests: ['SELECT', 'INSERT']},
  guardedBy: {exocad_pilot_tests: [['guard_exocad_pilot_test', 'guard_exocad_pilot_test']]},
};
