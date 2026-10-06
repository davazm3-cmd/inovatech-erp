// Contrato de privilegios del runtime para 057_alta_por_invitacion.sql.
// No concede tablas ni columnas: las columnas nuevas de user_invitations, oidc_attempts y sessions quedan bajo las
// concesiones de tabla que ya tenía el runtime (020 y 001). Lo nuevo es el disparador que limita su INSERT en
// user_invitations a una invitación pendiente sin código; el verificador exige que exista y esté habilitado.
export const MIGRACION = '057_alta_por_invitacion.sql';
export const PRIVILEGIOS = {
  guardedBy: {user_invitations: [['guard_user_invitation_insert', 'guard_user_invitation_insert']]},
};
