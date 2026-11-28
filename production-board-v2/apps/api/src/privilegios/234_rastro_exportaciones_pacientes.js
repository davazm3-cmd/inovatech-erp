// Contrato de privilegios del runtime para 234_rastro_exportaciones_pacientes.sql: el rastro de exportaciones con nombres
// de pacientes solo se inserta y se lee; la API no lo cambia ni lo borra.
export const MIGRACION='234_rastro_exportaciones_pacientes.sql';
export const PRIVILEGIOS={
 table:{patient_data_exports:['SELECT','INSERT']},
};
