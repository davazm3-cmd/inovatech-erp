// Contrato de privilegios del runtime para 190_captura_urgencia_cliente.sql: la urgencia por cliente es una historia de
// versiones solo de alta; el runtime no corrige ni borra versiones.
export const MIGRACION = '190_captura_urgencia_cliente.sql';
export const PRIVILEGIOS = {
  table: {customer_urgency_versions: ['SELECT', 'INSERT']},
};
