// Contrato de privilegios del runtime para 020_administracion_accesos.sql.
// roles/permissions ya tenían UPDATE nominal o nada: aquí solo se añade SELECT de lectura para Configuración.
export const MIGRACION = '020_administracion_accesos.sql';
export const PRIVILEGIOS = {
  table: {
    roles: ['SELECT'], permissions: ['SELECT'],
    user_invitations: ['SELECT', 'INSERT'],
  },
  columns: {
    user_invitations: {UPDATE: ['status', 'cancelled_at', 'cancelled_by']},
  },
};
