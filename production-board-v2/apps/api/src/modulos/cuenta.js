import {z} from 'zod';
import {ApiError} from '../security.js';
import {readRoute, commandRoute, receiptFrom, revision, fail, audit, guarded, isoText} from '../comun.js';

// Mi cuenta: perfil, preferencias y sesiones PROPIAS. Basta una sesión válida (no exige permisos de Configuración): el
// actor sale siempre de la sesión y nunca del cuerpo, así nadie puede leer ni cambiar la cuenta de otra persona.
//  - Nombre visible: vive en `users` (identidad protegida) y solo cambia con la función controlada self_set_display_name
//    (020), que exige la operación reservada por guardarPerfilPropio y audita el antes/después. Desde la 061 (SEG-12) rechaza
//    el nombre de otro usuario activo (409 NOMBRE_EN_USO); desde la 064 compara las claves normalizadas (display_name_keys: chocan si comparten una), así
//    que tampoco pasa escrito de otra forma que se ve igual (espacio duro, forma descompuesta, caracteres invisibles, letras
//    cirílicas o griegas que se dibujan como latinas, mayúsculas o espacios repetidos). Un nombre que queda vacío al quitar
//    espacios e invisibles, o con caracteres que cambian la dirección del texto, se rechaza con 422 DATOS_INVALIDOS. El
//    esquema de abajo solo recorta y mide: la regla vive en la base.
//  - Puesto, teléfono y correo de CONTACTO: user_profiles (019). El correo y la contraseña de ACCESO los gestiona el
//    proveedor de identidad (Keycloak): el ERP no los guarda (la identidad se vincula por issuer/subject).
//  - Preferencias: user_preferences (019). Se guardan; la interfaz aún no aplica tema, idioma ni zona (pendiente).
const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}$/;
// Texto opcional: vacío o ausente → null (las restricciones de la base exigen 1..max caracteres útiles o NULL).
const nulo = max => z.string().trim().max(max).nullable().optional().default(null).transform(v => (v === '' ? null : v));
const correoNulo = nulo(255).refine(v => v === null || EMAIL.test(v), 'correo inválido');
export const PREFERENCIAS = z.strictObject({
  tema: z.enum(['claro', 'oscuro', 'sistema']),
  idioma: z.enum(['es-MX', 'en-US']),
  zona_horaria: z.enum(['America/Mexico_City', 'America/Monterrey']),
  atajos_teclado: z.boolean(),
});
const RECHAZOS = {'23514': [422, 'DATOS_INVALIDOS', 'valor fuera de las reglas del perfil']};
// Errores de la función controlada (RAISE con código al inicio del mensaje).
async function controlada(fn) {
  try {return await fn();} catch (e) {
    const m = e?.code === 'P0001' ? /^([A-Z_]+): ?([\s\S]*)$/.exec(String(e.message)) : null;
    if (m?.[1] === 'DATOS_INVALIDOS') throw new ApiError(422, m[1], `${m[1]}: ${m[2]}`);
    // SEG-12 (H-75, 061 y 064): el nombre visible no puede ser el de otro usuario activo ni otro que se ve igual.
    if (m?.[1] === 'NOMBRE_EN_USO') throw new ApiError(409, m[1], `${m[1]}: ${m[2]}`);
    if (m?.[1] === 'NO_AUTORIZADO') throw new ApiError(403, m[1], `${m[1]}: ${m[2]}`);
    throw e;
  }
}
const cualquierSesion = async () => {};

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  const lab = config.labId;

  read('/api/v1/cuenta', null, async (c, req, auth) => {
    const u = (await c.query(`SELECT u.id AS user_id,u.display_name,p.position,p.phone,p.contact_email,coalesce(p.revision,0)::text AS perfil_revision,
        ${isoText('p.updated_at')} AS perfil_updated_at,f.payload AS preferencias,coalesce(f.revision,0)::text AS preferencias_revision,
        ${isoText('f.updated_at')} AS preferencias_updated_at
      FROM users u LEFT JOIN user_profiles p ON (p.laboratory_id,p.user_id)=(u.laboratory_id,u.id)
      LEFT JOIN user_preferences f ON (f.laboratory_id,f.user_id)=(u.laboratory_id,u.id)
      WHERE u.laboratory_id=$1 AND u.id=$2`, [lab, auth.user_id])).rows[0];
    const roles = (await c.query(`SELECT r.label FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
      WHERE ur.laboratory_id=$1 AND ur.user_id=$2 ORDER BY r.label`, [lab, auth.user_id])).rows.map(r => r.label);
    // Otras sesiones todavía utilizables (mismo criterio que authFor: no revocadas, vigentes y con actividad reciente).
    const otras = (await c.query(`SELECT count(*)::int AS n FROM sessions WHERE laboratory_id=$1 AND user_id=$2 AND token_hash<>$3 AND NOT revoked
      AND expires_at>now() AND last_seen_at>now()-interval '30 minutes'`, [lab, auth.user_id, auth.token_hash])).rows[0].n;
    return {
      user_id: u.user_id, display_name: u.display_name, roles,
      perfil: {position: u.position, phone: u.phone, contact_email: u.contact_email, revision: u.perfil_revision, updated_at: u.perfil_updated_at},
      preferencias: {payload: u.preferencias, revision: u.preferencias_revision, updated_at: u.preferencias_updated_at},
      sesiones: {otras_activas: String(otras)},
      laboratory_timezone: config.laboratoryTimezone,
    };
  });

  command('/api/v1/cuenta/perfil', {
    name: 'guardarPerfilPropio', permissions: null, authorize: cualquierSesion,
    schema: z.strictObject({expected_revision: revision, display_name: z.string().trim().min(1).max(160),
      position: nulo(120), phone: nulo(40), contact_email: correoNulo}),
    receipt: receiptFrom({operation_id: z.string(), revision: z.string(), changed: z.boolean(), display_name: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cur = (await c.query('SELECT position,phone,contact_email,revision::text AS revision FROM user_profiles WHERE laboratory_id=$1 AND user_id=$2 FOR UPDATE',
        [lab, auth.user_id])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el perfil cambió (revisión vigente ${actual})`);
      const nombre = (await controlada(() => c.query('SELECT changed FROM self_set_display_name($1,$2,$3)', [auth.user_id, key, body.display_name]))).rows[0].changed;
      const campos = ['position', 'phone', 'contact_email'].filter(k => (cur?.[k] ?? null) !== body[k]);
      let next = actual;
      if (nombre || campos.length) {
        next = String(Number(actual) + 1);
        await guarded(RECHAZOS, () => (cur
          ? c.query('UPDATE user_profiles SET position=$3,phone=$4,contact_email=$5,revision=revision+1 WHERE laboratory_id=$1 AND user_id=$2',
            [lab, auth.user_id, body.position, body.phone, body.contact_email])
          : c.query('INSERT INTO user_profiles(laboratory_id,user_id,position,phone,contact_email) VALUES($1,$2,$3,$4,$5)',
            [lab, auth.user_id, body.position, body.phone, body.contact_email])));
        // Resumen cerrado: qué cambió, sin copiar datos de contacto (el cambio de nombre ya lo audita la función controlada).
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'perfil', entityId: auth.user_id,
          action: 'perfil_propio_guardado', data: {campos: [...(nombre ? ['display_name'] : []), ...campos], revision: next}});
      }
      return {status: 200, result: {operation_id: key, revision: next, changed: Boolean(nombre || campos.length), display_name: body.display_name}};
    },
  });

  command('/api/v1/cuenta/preferencias', {
    name: 'guardarPreferenciasPersonales', permissions: null, authorize: cualquierSesion,
    schema: z.strictObject({expected_revision: revision, payload: PREFERENCIAS}),
    receipt: receiptFrom({operation_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cur = (await c.query('SELECT payload,revision::text AS revision FROM user_preferences WHERE laboratory_id=$1 AND user_id=$2 FOR UPDATE',
        [lab, auth.user_id])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `las preferencias cambiaron (revisión vigente ${actual})`);
      const next = String(Number(actual) + 1);
      if (cur) await c.query('UPDATE user_preferences SET payload=$3,revision=revision+1 WHERE laboratory_id=$1 AND user_id=$2', [lab, auth.user_id, body.payload]);
      else await c.query('INSERT INTO user_preferences(laboratory_id,user_id,payload) VALUES($1,$2,$3)', [lab, auth.user_id, body.payload]);
      const campos = Object.keys(body.payload).filter(k => cur?.payload?.[k] !== body.payload[k]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'preferencias', entityId: auth.user_id,
        action: 'preferencias_guardadas', data: {campos, revision: next}});
      return {status: 200, result: {operation_id: key, revision: next}};
    },
  });

  // Revoca las demás sesiones del ERP del propio usuario (la actual sigue abierta). La sesión del proveedor de identidad
  // no se cierra desde aquí (pendiente): otro dispositivo podría volver a entrar si conserva su sesión de Keycloak.
  command('/api/v1/cuenta/sesiones/cierre', {
    name: 'cerrarOtrasSesiones', permissions: null, authorize: cualquierSesion,
    schema: z.strictObject({confirmar: z.literal(true)}),
    receipt: receiptFrom({operation_id: z.string(), cerradas: z.string()}),
    execute: async ({client: c, auth, key}) => {
      const n = (await c.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2 AND token_hash<>$3 AND NOT revoked',
        [lab, auth.user_id, auth.token_hash])).rowCount;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'sesion', entityId: auth.user_id,
        action: 'otras_sesiones_cerradas', data: {cerradas: String(n)}});
      return {status: 200, result: {operation_id: key, cerradas: String(n)}};
    },
  });
}
