// Contrato de privilegios del runtime para 276_avisos_fijos.sql (David, 2026-12-18; transcripción explícita de su GRANT): la marca
// de quien quitó el recuadro de un aviso fijo sin leerlo es solo de alta (sin UPDATE ni DELETE; immutable_record lo repite) y su
// guarda pone el instante.
export const MIGRACION = '276_avisos_fijos.sql';
export const PRIVILEGIOS = {
  table: {notification_pin_dismissals: ['SELECT', 'INSERT']},
  guardedBy: {notification_pin_dismissals: [['guard_notification_pin_dismissal', 'guard_notification_pin_dismissal']]},
};
