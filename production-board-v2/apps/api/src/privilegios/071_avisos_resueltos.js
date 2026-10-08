// Contrato de privilegios del runtime para 071_avisos_resueltos.sql (AUD-95 y AUD-96; transcripción explícita de sus GRANT): la
// resolución de un aviso es solo de alta (sin UPDATE ni DELETE; immutable_record lo repite) y su guarda pone el instante. La marca
// «no leído» de un aviso resuelto se registra y se retira, como la marca de lectura de 019, y nunca se edita.
export const MIGRACION = '071_avisos_resueltos.sql';
export const PRIVILEGIOS = {
  table: {notification_resolutions: ['SELECT', 'INSERT'], notification_unread_marks: ['SELECT', 'INSERT', 'DELETE']},
  guardedBy: {notification_resolutions: [['guard_notification_resolution', 'guard_notification_resolution']]},
};
