export const MIGRACION='166_captura_usuarios_portal.sql';
export const PRIVILEGIOS={
 table:{capture_portal_invitation_intents:['SELECT'],capture_portal_lifecycle:['SELECT'],capture_portal_user_requests:['SELECT']},
 guardedBy:{
  capture_portal_invitation_intents:[['immutable_capture_portal_intent','immutable_record']],
  capture_portal_user_requests:[['immutable_capture_portal_user_requests','immutable_record']],
 },
};
