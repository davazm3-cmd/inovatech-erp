export const MIGRACION = '103_versiones_lectura.sql';
export const PRIVILEGIOS = {
  table: {read_versions: ['SELECT', 'INSERT', 'DELETE'], read_version_items: ['SELECT', 'INSERT', 'DELETE']},
};
