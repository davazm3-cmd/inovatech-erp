import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, pagosYCostos} from './helpers.js';

// Configuración y Mi cuenta (API + PostgreSQL real). Las pruebas crean sus propios usuarios y registros con sufijos únicos
// y devuelven a su valor los ajustes compartidos que tocan, para no depender del orden ni alterar otras suites.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = () => randomUUID().slice(0, 8);
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'lectura', 'tecnico', 'calidad', 'finanzas', 'coordinador', 'almacen', 'recepcion']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await owner.end();});

// Usuario de prueba aislado (lo crea el propietario, como haría la herramienta controlada).
async function usuario(nombre, {roles = [], grants = []} = {}) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `${nombre} · prueba SINTÉTICA ${sufijo()}`]);
  for (const label of roles) {
    const r = await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label=$3', [lab, id, label]);
    assert.equal(r.rowCount, 1, `rol ${label}`);
  }
  for (const g of grants) {
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, id, g]);
  }
  return id;
}
const one = async (sql, args) => (await owner.query(sql, args)).rows[0];
const ajuste = async (who, scope) => (await http.get(who, `/api/v1/configuracion/ajustes/${scope}`)).body;

test('Mi cuenta: cualquier usuario autenticado lee y guarda su perfil propio (sin permisos de Configuración)', async () => {
  const id = await usuario('Técnico Mi cuenta', {roles: ['Técnico de producción']});
  const s = await sesion(id);
  let r = await http.get(s, '/api/v1/cuenta');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user_id, id);
  assert.deepEqual(r.body.roles, ['Técnico de producción']);
  assert.equal(r.body.perfil.revision, '0');
  assert.equal(r.body.preferencias.payload, null);
  // Sin permisos de Configuración: el resto del módulo responde 403.
  assert.equal((await http.get(s, '/api/v1/configuracion/usuarios')).status, 403);
  assert.equal((await http.get(s, '/api/v1/configuracion/ajustes/laboratorio.general')).status, 403);
  assert.equal((await app.inject({url: '/api/v1/cuenta'})).statusCode, 401, 'sin sesión: 401');

  const nombre = `Nombre propio ${sufijo()} · SINTÉTICO`;
  const body = {expected_revision: '0', display_name: `  ${nombre} `, position: 'Técnico ceramista', phone: '+52 00 0000 0001', contact_email: 'propio@example.invalid'};
  r = await http.post(s, '/api/v1/cuenta/perfil', body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual({revision: r.body.revision, changed: r.body.changed, display_name: r.body.display_name}, {revision: '1', changed: true, display_name: nombre});
  const replay = await http.post(s, '/api/v1/cuenta/perfil', body, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'misma clave: mismo acuse');
  assert.equal((await http.post(s, '/api/v1/cuenta/perfil', body)).body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(s, '/api/v1/cuenta/perfil', {...body, expected_revision: '1', contact_email: 'sin-arroba'})).status, 400);
  assert.equal((await http.post(s, '/api/v1/cuenta/perfil', {...body, expected_revision: '1', display_name: '   '})).status, 400);

  assert.deepEqual(await one('SELECT u.display_name,p.position,p.phone,p.contact_email,p.revision::text AS revision FROM users u JOIN user_profiles p ON (p.laboratory_id,p.user_id)=(u.laboratory_id,u.id) WHERE u.laboratory_id=$1 AND u.id=$2', [lab, id]),
    {display_name: nombre, position: 'Técnico ceramista', phone: '+52 00 0000 0001', contact_email: 'propio@example.invalid', revision: '1'});
  const session = (await http.get(s, '/api/v1/session')).body;
  assert.equal(session.display_name, nombre);
  assert.equal(session.position, 'Técnico ceramista');
  const acciones = (await owner.query('SELECT action FROM audit_entries WHERE laboratory_id=$1 AND actor_id=$2 ORDER BY occurred_at', [lab, id])).rows.map(x => x.action);
  assert.deepEqual(acciones, ['nombre_propio_cambiado', 'perfil_propio_guardado']);

  // Vaciar datos opcionales: '' → NULL; sin cambios → no avanza la revisión.
  r = await http.post(s, '/api/v1/cuenta/perfil', {expected_revision: '1', display_name: nombre, position: '', phone: null, contact_email: ''});
  assert.equal(r.body.revision, '2');
  r = await http.post(s, '/api/v1/cuenta/perfil', {expected_revision: '2', display_name: nombre});
  assert.deepEqual([r.status, r.body.revision, r.body.changed], [200, '2', false]);
});

test('Mi cuenta: preferencias con revisión y cierre de las demás sesiones propias', async () => {
  const id = await usuario('Dirección Mi cuenta', {roles: ['Dirección']});
  const s = await sesion(id), otra = await sesion(id);
  const payload = {tema: 'oscuro', idioma: 'es-MX', zona_horaria: 'America/Mexico_City', atajos_teclado: false};
  let r = await http.post(s, '/api/v1/cuenta/preferencias', {expected_revision: '0', payload});
  assert.deepEqual([r.status, r.body.revision], [200, '1'], JSON.stringify(r.body));
  assert.equal((await http.post(s, '/api/v1/cuenta/preferencias', {expected_revision: '0', payload})).body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(s, '/api/v1/cuenta/preferencias', {expected_revision: '1', payload: {...payload, tema: 'azul'}})).status, 400);
  assert.equal((await http.post(s, '/api/v1/cuenta/preferencias', {expected_revision: '1', payload: {...payload, extra: 1}})).status, 400);
  r = await http.get(s, '/api/v1/cuenta');
  assert.deepEqual(r.body.preferencias.payload, payload);
  assert.equal(r.body.sesiones.otras_activas, '1');

  assert.equal((await http.post(s, '/api/v1/cuenta/sesiones/cierre', {})).status, 400, 'exige confirmación explícita');
  r = await http.post(s, '/api/v1/cuenta/sesiones/cierre', {confirmar: true});
  assert.deepEqual([r.status, r.body.cerradas], [200, '1'], JSON.stringify(r.body));
  assert.equal((await http.get(otra, '/api/v1/cuenta')).status, 401, 'la otra sesión quedó revocada');
  assert.equal((await http.get(s, '/api/v1/cuenta')).status, 200, 'la sesión actual sigue abierta');
  // Los cambios de otra persona no son posibles: el actor sale de la sesión, no del cuerpo.
  assert.equal((await http.post(s, '/api/v1/cuenta/preferencias', {expected_revision: '1', payload, user_id: USERS.admin})).status, 400);
});

test('Ajustes versionados: lectura por permiso, revisión esperada, motivo, 409/422 y versiones anteriores', async () => {
  // H-104: identidad.contacto se retiró; se usa un dato informativo de los datos generales (la razón social), que no cambia nada más.
  const scope = 'laboratorio.general';
  const inicial = await ajuste(S.admin, scope);
  assert.equal(inicial.puede_editar, true);
  const dir = await http.get(S.lectura, `/api/v1/configuracion/ajustes/${scope}`);
  assert.deepEqual([dir.status, dir.body.puede_editar], [200, false]);
  assert.equal((await http.get(S.tecnico, `/api/v1/configuracion/ajustes/${scope}`)).status, 403);
  const payload = {...inicial.payload, razon_social: 'Razón social de prueba · SINTÉTICA'};
  assert.equal((await http.post(S.lectura, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: inicial.revision, payload, reason: 'Prueba'})).status, 403);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: inicial.revision, payload})).status, 400, 'motivo obligatorio');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: inicial.revision, payload: {razon_social: null}, reason: 'Prueba'})).status, 422);
  let r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: String(Number(inicial.revision) + 5), payload, reason: 'Prueba'});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: inicial.revision, payload, reason: 'Prueba de Configuración'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const despues = await ajuste(S.lectura, scope);
  assert.equal(despues.revision, String(Number(inicial.revision) + 1));
  assert.deepEqual(despues.payload, payload);
  assert.equal(despues.versiones[0].reason, 'Prueba de Configuración');
  // Versión anterior completa (para consultar o restaurar como versión nueva).
  const v = await http.get(S.lectura, `/api/v1/configuracion/ambitos/${scope}/versiones/${inicial.revision}`);
  assert.deepEqual([v.status, v.body.payload], [200, inicial.payload]);
  assert.equal((await http.get(S.tecnico, `/api/v1/configuracion/ambitos/${scope}/versiones/1`)).status, 403);
  assert.equal((await http.get(S.lectura, `/api/v1/configuracion/ambitos/${scope}/versiones/999999`)).status, 404);
  assert.equal((await http.get(S.lectura, '/api/v1/configuracion/ambitos/no.existe/versiones/1')).status, 403);
  // H-104: «Datos de contacto» se retiró: ni se lee ni se guarda.
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/ajustes/identidad.contacto')).status, 403);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/ajustes/identidad.contacto', {expected_revision: '0',
    payload: {telefono: null, correo: null, direccion: null, horario: null}, reason: 'Prueba'})).status, 403);
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/ajustes')).body.items.some(a => a.scope === 'identidad.contacto'), false);
  // Restaurar: la versión anterior se guarda como versión nueva (la historia no se reescribe).
  r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: despues.revision, payload: v.body.payload, reason: 'Restaurar versión anterior (prueba)'});
  assert.equal(r.status, 200);
  assert.deepEqual((await ajuste(S.admin, scope)).payload, inicial.payload);
});

test('Usuarios: lista con permisos, invitación registrada, duplicado, política y cancelación', async () => {
  let r = await http.get(S.lectura, '/api/v1/configuracion/usuarios?estado=activos');
  assert.equal(r.status, 200);
  const admin = r.body.items.find(u => u.id === USERS.admin);
  assert.ok(admin.administra_accesos);
  assert.ok(admin.roles.some(x => x.label === 'Administración del laboratorio'));
  assert.equal(r.body.puede_gestionar, false);
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/usuarios')).status, 403);
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/usuarios?estado=raro')).status, 400);
  const pag = await http.get(S.admin, '/api/v1/configuracion/usuarios?limit=2');
  assert.equal(pag.body.items.length, 2);
  const sig = await http.get(S.admin, `/api/v1/configuracion/usuarios?limit=2&cursor=${pag.body.next_cursor}`);
  assert.equal(sig.status, 200);
  assert.ok(!sig.body.items.some(u => pag.body.items.some(p => p.id === u.id)), 'la segunda página no repite');
  assert.equal((await http.get(S.admin, `/api/v1/configuracion/usuarios?limit=2&estado=activos&cursor=${pag.body.next_cursor}`)).body.code, 'CURSOR_INCOMPATIBLE');

  const email = `invitada-${sufijo()}@example.invalid`;
  const calidad = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Calidad'", [lab])).rows[0].id;
  const body = {email, display_name: 'Persona invitada · SINTÉTICA', role_ids: [calidad]};
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/invitaciones', body)).status, 403);
  r = await http.post(S.admin, '/api/v1/configuracion/invitaciones', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const inv = r.body.invitation_id;
  assert.deepEqual(await one('SELECT status,proposed_role_ids::text[] AS roles FROM user_invitations WHERE laboratory_id=$1 AND id=$2', [lab, inv]), {status: 'pendiente', roles: [calidad]});
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', {...body, email: email.toUpperCase()})).body.code, 'INVITACION_DUPLICADA');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', {...body, email: 'no-es-correo'})).status, 400);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', {...body, email: `x-${email}`, role_ids: [randomUUID()]})).body.code, 'ROL_INEXISTENTE');
  // Un rol con permiso protegido no se puede proponer.
  const protegido = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, protegido, `Rol protegido ${sufijo()}`]);
  await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope) VALUES($1,$2,$3,'configuracion.usuarios','laboratorio')", [randomUUID(), lab, protegido]);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', {...body, email: `y-${email}`, role_ids: [protegido]})).body.code, 'PERMISO_PROTEGIDO');

  // La política de acceso gobierna las invitaciones.
  const politica = await ajuste(S.admin, 'accesos.politica');
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/accesos.politica', {expected_revision: politica.revision, payload: {...politica.payload, invitar_usuarios: false}, reason: 'Prueba'});
  assert.equal(r.status, 200);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', {...body, email: `z-${email}`})).body.code, 'INVITACIONES_DESHABILITADAS');
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/accesos.politica', {expected_revision: r.body.revision, payload: politica.payload, reason: 'Restaurar (prueba)'});
  assert.equal(r.status, 200);

  const lista = await http.get(S.lectura, '/api/v1/configuracion/invitaciones');
  assert.ok(lista.body.items.some(i => i.id === inv && i.roles[0].label === 'Calidad'));
  assert.equal(lista.body.politica.invitar_usuarios, true);
  assert.equal((await http.post(S.lectura, `/api/v1/configuracion/invitaciones/${inv}/cancelacion`, {})).status, 403);
  r = await http.post(S.admin, `/api/v1/configuracion/invitaciones/${inv}/cancelacion`, {});
  assert.deepEqual([r.status, r.body.status], [200, 'cancelada']);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/invitaciones/${inv}/cancelacion`, {})).body.code, 'INVITACION_NO_PENDIENTE');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/invitaciones/${randomUUID()}/cancelacion`, {})).status, 404);
  const fila = await one('SELECT status,cancelled_by FROM user_invitations WHERE laboratory_id=$1 AND id=$2', [lab, inv]);
  assert.deepEqual(fila, {status: 'cancelada', cancelled_by: USERS.admin});
  // Cancelada, el mismo correo puede invitarse de nuevo.
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/invitaciones', body)).status, 201);
});

test('Usuarios: suspender, reactivar y asignar roles solo por las funciones controladas', async () => {
  const id = await usuario('Usuario gestionado', {roles: ['Técnico de producción']});
  let s = await sesion(id);
  const calidad = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Calidad'", [lab])).rows[0].id;
  assert.equal((await http.post(S.lectura, `/api/v1/configuracion/usuarios/${id}/estado`, {activo: false})).status, 403);
  let r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/estado`, {activo: false});
  assert.deepEqual([r.status, r.body.changed, r.body.revoked_sessions], [200, true, '1'], JSON.stringify(r.body));
  assert.equal((await one('SELECT active FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).active, false);
  assert.equal((await http.get(s, '/api/v1/cuenta')).status, 401, 'suspender revoca la sesión');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/estado`, {activo: false})).body.changed, false);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/estado`, {activo: true});
  assert.deepEqual([r.status, r.body.changed], [200, true]);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.admin}/estado`, {activo: false})).body.code, 'AUTOMODIFICACION_NO_PERMITIDA');
  const otroAdmin = await usuario('Administrador de accesos', {grants: ['configuracion.usuarios']});
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${otroAdmin}/estado`, {activo: false});
  assert.deepEqual([r.status, r.body.code], [403, 'PERMISO_PROTEGIDO']);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${randomUUID()}/estado`, {activo: false})).status, 404);

  // Roles: la pertenencia cambia los permisos efectivos de la sesión del usuario (auth_revision).
  s = await sesion(id);
  assert.ok(!(await http.get(s, '/api/v1/session')).body.lab_capabilities.includes('calidad.inspeccionar'));
  const antes = (await one('SELECT auth_revision::text AS r FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).r;
  assert.equal((await http.post(S.lectura, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: calidad, miembro: true})).status, 403);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: calidad, miembro: true});
  assert.deepEqual([r.status, r.body.changed, r.body.auth_revision], [200, true, String(Number(antes) + 1)], JSON.stringify(r.body));
  assert.ok((await http.get(s, '/api/v1/session')).body.lab_capabilities.includes('calidad.inspeccionar'));
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: calidad, miembro: true})).body.changed, false);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: calidad, miembro: false});
  assert.deepEqual([r.status, r.body.changed], [200, true]);
  assert.equal((await owner.query('SELECT 1 FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=$3', [lab, id, calidad])).rowCount, 0);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.admin}/roles`, {role_id: calidad, miembro: true})).body.code, 'AUTOMODIFICACION_NO_PERMITIDA');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: randomUUID(), miembro: true})).body.code, 'ROL_INEXISTENTE');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/usuarios/${randomUUID()}/roles`, {role_id: calidad, miembro: true})).body.code, 'USUARIO_INEXISTENTE');
  const audit = (await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity='usuario' AND entity_id=$2 ORDER BY occurred_at", [lab, id])).rows.map(x => x.action);
  assert.deepEqual(audit, ['usuario_suspendido', 'usuario_reactivado', 'rol_asignado', 'rol_retirado']);
});

test('Roles: alta, firma optimista, etiqueta única, permisos protegidos y automodificación', async () => {
  const label = `Rol de prueba ${sufijo()}`;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/roles', {label, permisos: ['ordenes.leer']})).status, 403);
  let r = await http.post(S.admin, '/api/v1/configuracion/roles', {label, permisos: ['ordenes.leer', 'calidad.leer']});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const roleId = r.body.role_id;
  assert.deepEqual((await owner.query("SELECT permission FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND scope='laboratorio' ORDER BY permission", [lab, roleId])).rows.map(x => x.permission),
    ['calidad.leer', 'ordenes.leer']);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/roles', {label: label.toUpperCase(), permisos: []})).body.code, 'ROL_DUPLICADO');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/roles', {label: `${label} b`, permisos: ['configuracion.usuarios']})).body.code, 'PERMISO_PROTEGIDO');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/roles', {label: `${label} c`, permisos: ['no.existe']})).body.code, 'PERMISO_INEXISTENTE');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/roles', {label: `${label} d`, permisos: ['ordenes.leer', 'ordenes.leer']})).status, 400);

  const miembro = await usuario('Miembro de rol', {roles: [label]});
  const roles = (await http.get(S.lectura, '/api/v1/configuracion/roles')).body;
  assert.ok(roles.permisos.some(p => p.code === 'configuracion.usuarios' && p.protegido));
  const rol = roles.items.find(x => x.id === roleId);
  assert.deepEqual([rol.administrable, rol.miembros.length], [true, 1]);
  const adminRole = roles.items.find(x => x.label === 'Administración del laboratorio');
  const delAdmin = (await http.get(S.admin, '/api/v1/configuracion/roles')).body.items.find(x => x.id === adminRole.id);
  assert.equal(delAdmin.motivo_no_administrable, 'MIEMBRO_PROPIO');

  assert.equal((await http.post(S.admin, `/api/v1/configuracion/roles/${roleId}`, {expected_firma: '0'.repeat(24), label, permisos: ['ordenes.leer']})).body.code, 'REVISION_CAMBIO');
  const antes = (await one('SELECT auth_revision::text AS r FROM users WHERE laboratory_id=$1 AND id=$2', [lab, miembro])).r;
  r = await http.post(S.admin, `/api/v1/configuracion/roles/${roleId}`, {expected_firma: rol.firma, label: `${label} (editado)`, permisos: ['ordenes.leer', 'produccion.leer']});
  assert.deepEqual([r.status, r.body.created, r.body.members], [200, false, '1'], JSON.stringify(r.body));
  assert.equal((await one('SELECT label FROM roles WHERE laboratory_id=$1 AND id=$2', [lab, roleId])).label, `${label} (editado)`);
  assert.equal((await one('SELECT auth_revision::text AS r FROM users WHERE laboratory_id=$1 AND id=$2', [lab, miembro])).r, String(Number(antes) + 1));
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/roles/${roleId}`, {expected_firma: rol.firma, label, permisos: []})).body.code, 'REVISION_CAMBIO', 'la firma vieja ya no vale');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/roles/${randomUUID()}`, {expected_firma: rol.firma, label: 'x', permisos: []})).status, 404);
  r = await http.post(S.admin, `/api/v1/configuracion/roles/${adminRole.id}`, {expected_firma: delAdmin.firma, label: adminRole.label, permisos: ['ordenes.leer']});
  assert.deepEqual([r.status, r.body.code], [403, 'AUTOMODIFICACION_NO_PERMITIDA']);
  assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='rol' AND entity_id=$2 AND action='rol_redefinido'", [lab, roleId])).rowCount);
});

test('Personal operativo: alta, revisión optimista, vínculo único con usuario y baja lógica', async () => {
  const sedes = (await http.get(S.lectura, '/api/v1/configuracion/personal')).body.opciones.sedes;
  const norte = sedes.find(x => x.code === 'norte').id;
  const code = `TST-${sufijo()}`;
  const body = {employee_code: code, display_name: 'Persona de prueba · SINTÉTICA', position: 'Técnico', operational_roles: ['tecnico'], specialties: ['fija'], site_id: norte};
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/personal', body)).status, 403);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/personal', {...body, operational_roles: ['piloto']})).status, 400);
  let r = await http.post(S.admin, '/api/v1/configuracion/personal', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const staffId = r.body.staff_id;
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/personal', body)).body.code, 'CODIGO_DUPLICADO');
  // El técnico sembrado ya está vinculado a EMP-04.
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/personal', {...body, employee_code: `${code}-B`, user_id: USERS.tecnico})).body.code, 'USUARIO_YA_VINCULADO');
  const upd = {...body, expected_revision: '1', active: true, phone: '+52 00 0000 0002'};
  delete upd.employee_code;
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, {...upd, expected_revision: '7'})).body.code, 'REVISION_CAMBIO');
  r = await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, upd);
  assert.deepEqual([r.status, r.body.revision], [200, '2']);
  r = await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, {...upd, expected_revision: '2', active: false});
  assert.deepEqual([r.status, r.body.revision], [200, '3']);
  assert.deepEqual(await one('SELECT active,phone,revision::text AS revision FROM staff_members WHERE laboratory_id=$1 AND id=$2', [lab, staffId]),
    {active: false, phone: '+52 00 0000 0002', revision: '3'});
  assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='personal' AND entity_id=$2 AND action='personal_baja'", [lab, staffId])).rowCount);
  // Una sede dada de baja no admite asignaciones nuevas.
  r = await http.post(S.admin, '/api/v1/configuracion/sedes', {code: `t${sufijo()}`, display_name: 'Sede temporal · SINTÉTICA'});
  const sede = r.body.site_id;
  r = await http.post(S.admin, `/api/v1/configuracion/sedes/${sede}`, {expected_revision: '1', display_name: 'Sede temporal · SINTÉTICA', address: null, active: false});
  assert.equal(r.status, 200);
  r = await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, {...upd, expected_revision: '3', active: true, site_id: sede});
  assert.equal(r.body.code, 'SEDE_INACTIVA');
  // Ligar y cambiar la cuenta de la persona deja en la auditoría la cuenta anterior y la nueva.
  const cuentaA = await usuario('Cuenta A');
  const cuentaB = await usuario('Cuenta B');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, {...upd, expected_revision: '3', active: false, user_id: cuentaA})).status, 200);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/personal/${staffId}`, {...upd, expected_revision: '4', active: false, user_id: cuentaB})).status, 200);
  const ligas = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity='personal' AND entity_id=$2 AND data ? 'user_id_nuevo' ORDER BY occurred_at", [lab, staffId])).rows.map(x => [x.data.user_id_anterior ?? null, x.data.user_id_nuevo]);
  assert.deepEqual(ligas, [[null, cuentaA], [cuentaA, cuentaB]]);
  const lista = (await http.get(S.lectura, '/api/v1/configuracion/personal?estado=bajas')).body.items;
  assert.ok(lista.some(p => p.id === staffId));
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/personal')).status, 403);
});

test('Sedes: alta, código único e inmutable, edición con revisión y baja lógica', async () => {
  const code = `s${sufijo()}`;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/sedes', {code, display_name: 'Sede de prueba'})).status, 403);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/sedes', {code: 'Con Espacios', display_name: 'X'})).status, 400);
  let r = await http.post(S.admin, '/api/v1/configuracion/sedes', {code, display_name: 'Sede de prueba · SINTÉTICA', address: 'Dirección de ensayo'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.site_id;
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/sedes', {code, display_name: 'Otra'})).body.code, 'CODIGO_DUPLICADO');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/sedes/${id}`, {expected_revision: '1', code: 'otro', display_name: 'X', address: null, active: true})).status, 400, 'el código no se edita');
  r = await http.post(S.admin, `/api/v1/configuracion/sedes/${id}`, {expected_revision: '1', display_name: 'Sede renombrada · SINTÉTICA', address: null, active: false});
  assert.deepEqual([r.status, r.body.revision], [200, '2']);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/sedes/${id}`, {expected_revision: '1', display_name: 'X', address: null, active: true})).body.code, 'REVISION_CAMBIO');
  assert.deepEqual(await one('SELECT code,display_name,address,active FROM sites WHERE laboratory_id=$1 AND id=$2', [lab, id]),
    {code, display_name: 'Sede renombrada · SINTÉTICA', address: null, active: false});
  assert.ok((await http.get(S.lectura, '/api/v1/configuracion/sedes')).body.items.some(x => x.id === id && !x.active));
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/sedes')).status, 403);
});

test('Catálogos técnicos: permisos por catálogo, código único, revisión y desactivación', async () => {
  const lista = await http.get(S.lectura, '/api/v1/configuracion/catalogos');
  assert.equal(lista.status, 200);
  assert.ok(lista.body.items.some(x => x.clave === 'materiales' && x.puede_editar === false));
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/catalogos/tipos_trabajo')).status, 403);
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/catalogos/no_existe')).status, 403);
  const code = `tst-${sufijo()}`;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/catalogos/materiales', {code, label: 'Material de prueba'})).status, 403);
  let r = await http.post(S.admin, '/api/v1/configuracion/catalogos/materiales', {code, label: 'Material de prueba · SINTÉTICO', description: 'Ensayo'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.item_id;
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/catalogos/materiales', {code, label: 'Repetido'})).body.code, 'CODIGO_DUPLICADO');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/catalogos/materiales', {code: 'MAYUS', label: 'X'})).status, 400);
  r = await http.post(S.admin, `/api/v1/configuracion/catalogos/materiales/${id}`, {expected_revision: '1', label: 'Material editado · SINTÉTICO', description: null, active: false});
  assert.deepEqual([r.status, r.body.revision], [200, '2']);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/catalogos/materiales/${id}`, {expected_revision: '1', label: 'X', description: null, active: true})).body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/catalogos/colores/${id}`, {expected_revision: '2', label: 'X', description: null, active: true})).status, 404, 'el elemento pertenece a otro catálogo');
  const items = (await http.get(S.lectura, '/api/v1/configuracion/catalogos/materiales')).body.items;
  assert.ok(items.some(x => x.id === id && x.active === false));
  assert.ok(!(await http.get(S.lectura, '/api/v1/configuracion/catalogos/materiales?inactivos=0')).body.items.some(x => x.id === id));
  // Calidad administra su catálogo (calidad.configurar) pero no los demás.
  r = await http.post(S.calidad, '/api/v1/configuracion/catalogos/categorias_nc', {code: `nc-${sufijo()}`, label: 'Categoría de prueba · SINTÉTICA'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await http.post(S.calidad, '/api/v1/configuracion/catalogos/materiales', {code: `m-${sufijo()}`, label: 'X'})).status, 403);
});

test('ESC-C4: las zonas de entrega guardan color de reparto y días; otros catálogos siguen sin atributos', async () => {
  const code = `zona-${sufijo()}`;
  const url = '/api/v1/configuracion/catalogos/zonas';
  assert.equal((await http.post(S.admin, url, {code, label: 'Zona · SINTÉTICA', attributes: {color: 'fucsia', dias: [1]}})).status, 400, 'color fuera de la paleta');
  assert.equal((await http.post(S.admin, url, {code, label: 'Zona · SINTÉTICA', attributes: {color: 'rojo', dias: [1, 1]}})).status, 400, 'días repetidos');
  assert.equal((await http.post(S.admin, url, {code, label: 'Zona · SINTÉTICA', attributes: {color: 'rojo', dias: [8]}})).status, 400, 'día fuera de 1–7');
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/catalogos/materiales', {code: `m-${sufijo()}`, label: 'X', attributes: {color: 'rojo', dias: []}})).status, 400);
  let r = await http.post(S.admin, url, {code, label: 'Zona · SINTÉTICA', attributes: {color: 'rojo', dias: [5, 1, 3]}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.item_id;
  const leer = async () => (await http.get(S.admin, url)).body.items.find(x => x.id === id);
  assert.deepEqual((await leer()).attributes, {color: 'rojo', dias: [1, 3, 5]});
  r = await http.post(S.admin, `${url}/${id}`, {expected_revision: '1', label: 'Zona · SINTÉTICA', description: null, attributes: {color: 'rojo', dias: [1, 3, 5]}, active: true});
  assert.equal(r.body.revision, '1', 'mismos atributos: sin cambio');
  r = await http.post(S.admin, `${url}/${id}`, {expected_revision: '1', label: 'Zona · SINTÉTICA', description: null, attributes: {color: null, dias: [2]}, active: true});
  assert.equal(r.body.revision, '2', JSON.stringify(r.body));
  r = await http.post(S.admin, `${url}/${id}`, {expected_revision: '2', label: 'Zona · SINTÉTICA', description: null, active: false});
  assert.equal(r.body.revision, '3');
  assert.deepEqual((await leer()).attributes, {color: null, dias: [2]}, 'desactivar sin atributos los conserva');
});

test('Reglas de aviso: canales y audiencia con revisión; correo solo como preferencia', async () => {
  const kind = 'orden.entregada';
  const lista = await http.get(S.lectura, '/api/v1/configuracion/avisos/reglas');
  assert.equal(lista.status, 200);
  assert.ok(!lista.body.audiencias.includes('configuracion.usuarios'));
  const rule = lista.body.items.find(x => x.kind === kind);
  const body = {expected_revision: rule.revision, panel: true, email: !rule.email, audience_permission: 'dentistas.leer'};
  assert.equal((await http.post(S.lectura, `/api/v1/configuracion/avisos/reglas/${kind}`, body)).status, 403);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, {...body, audience_permission: 'no.existe'})).body.code, 'PERMISO_INEXISTENTE');
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, {...body, audience_permission: 'configuracion.usuarios'})).status, 422);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/no.existe', body)).status, 404);
  let r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, body);
  assert.deepEqual([r.status, r.body.revision], [200, String(Number(rule.revision) + 1)], JSON.stringify(r.body));
  assert.deepEqual(await one('SELECT email,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind=$2', [lab, kind]), {email: body.email, audience_permission: 'dentistas.leer'});
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, body)).body.code, 'REVISION_CAMBIO');
  r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, {expected_revision: r.body.revision, panel: rule.panel, email: rule.email, audience_permission: rule.audience_permission});
  assert.equal(r.status, 200, 'regla restaurada');
});

test('Auditoría: consulta filtrable con cursor, solo con auditoria.leer', async () => {
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/auditoria')).status, 403);
  let r = await http.get(S.lectura, '/api/v1/configuracion/auditoria?modulo=configuracion&limit=2');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.items.length, 2);
  assert.ok(r.body.opciones.modulos.includes('configuracion'));
  assert.ok(r.body.items.every(x => x.module === 'configuracion' && x.actor_name));
  const next = await http.get(S.lectura, `/api/v1/configuracion/auditoria?modulo=configuracion&limit=2&cursor=${r.body.next_cursor}`);
  assert.equal(next.status, 200);
  assert.ok(next.body.items.length > 0 && next.body.items.every(x => !r.body.items.some(y => y.id === x.id)));
  assert.equal(next.body.opciones, undefined, 'las opciones solo viajan en la primera página');
  assert.equal((await http.get(S.lectura, `/api/v1/configuracion/auditoria?modulo=calidad&limit=2&cursor=${r.body.next_cursor}`)).body.code, 'CURSOR_INCOMPATIBLE');
  r = await http.get(S.lectura, `/api/v1/configuracion/auditoria?accion=usuario_invitado&actor=${USERS.admin}`);
  assert.ok(r.body.items.length >= 1 && r.body.items.every(x => x.action === 'usuario_invitado'));
  const hoy = (await one('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).d;
  r = await http.get(S.lectura, `/api/v1/configuracion/auditoria?desde=${hoy}&hasta=${hoy}&entidad=invitacion`);
  assert.ok(r.body.items.length >= 1);
  assert.equal((await http.get(S.lectura, '/api/v1/configuracion/auditoria?desde=2026-10-02&hasta=2026-01-01')).status, 400);
  assert.equal((await http.get(S.lectura, '/api/v1/configuracion/auditoria?desde=2026-02-30')).status, 400);
});

test('Segmentos, listas y precios: predeterminada única, uso, economía, atomicidad y revisión', async () => {
  const code = `TST-${sufijo()}`;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/listas-precios', {code, name: 'Lista de prueba'})).status, 403);
  let r = await http.post(S.admin, '/api/v1/configuracion/listas-precios', {code, name: 'Lista de prueba · SINTÉTICA'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const listId = r.body.price_list_id;
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/listas-precios', {code, name: 'Otra'})).body.code, 'CODIGO_DUPLICADO');
  // Predeterminada: marcar otra desmarca la vigente; la vigente no se desmarca directamente.
  const general = await one("SELECT id,revision::text AS revision FROM price_lists WHERE laboratory_id=$1 AND code='GENERAL'", [lab]);
  r = await http.post(S.admin, `/api/v1/configuracion/listas-precios/${listId}`, {expected_revision: '1', name: 'Lista de prueba · SINTÉTICA', is_default: true, active: true});
  assert.deepEqual([r.status, r.body.revision], [200, '2'], JSON.stringify(r.body));
  assert.equal((await one('SELECT is_default FROM price_lists WHERE laboratory_id=$1 AND id=$2', [lab, general.id])).is_default, false);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/listas-precios/${listId}`, {expected_revision: '2', name: 'X', is_default: false, active: true})).body.code, 'LISTA_PREDETERMINADA_REQUERIDA');
  const g = await one('SELECT revision::text AS revision FROM price_lists WHERE laboratory_id=$1 AND id=$2', [lab, general.id]);
  r = await http.post(S.admin, `/api/v1/configuracion/listas-precios/${general.id}`, {expected_revision: g.revision, name: 'Lista general · EJEMPLO', is_default: true, active: true});
  assert.equal(r.status, 200, 'la lista general vuelve a ser la predeterminada');
  assert.deepEqual((await owner.query('SELECT code FROM price_lists WHERE laboratory_id=$1 AND is_default', [lab])).rows.map(x => x.code), ['GENERAL']);

  // Cliente con la lista propia: la lista no se da de baja mientras la use (C1: ya no hay segmentos).
  const cli = await one('SELECT customer_id,price_list_id FROM customer_profiles WHERE laboratory_id=$1 ORDER BY code LIMIT 1', [lab]);
  await owner.query('UPDATE customer_profiles SET price_list_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, cli.customer_id, listId]);
  const lr = await one('SELECT revision::text AS revision FROM price_lists WHERE laboratory_id=$1 AND id=$2', [lab, listId]);
  assert.equal((await http.post(S.admin, `/api/v1/configuracion/listas-precios/${listId}`, {expected_revision: lr.revision, name: 'X', is_default: false, active: false})).body.code, 'LISTA_EN_USO');
  assert.equal((await http.get(S.lectura, '/api/v1/configuracion/segmentos')).status, 404, 'los segmentos ya no tienen pantalla ni API');

  // Precios: solo con economía; lote atómico con revisión por renglón.
  const sinEconomia = await sesion(await usuario('Gestión sin economía', {grants: ['configuracion.leer', 'configuracion.gestionar']}));
  assert.equal((await http.get(sinEconomia, '/api/v1/configuracion/precios')).status, 403);
  const matriz = await http.get(S.lectura, '/api/v1/configuracion/precios');
  assert.deepEqual([matriz.status, matriz.body.puede_editar], [200, false]);
  const [v1, v2] = matriz.body.variantes;
  const cambio = {price_list_id: listId, catalog_item_id: v1.catalog_item_id, expected_revision: '0', price: '123.45'};
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/precios', {reason: 'Prueba', cambios: [cambio]})).status, 403);
  assert.equal((await http.post(sinEconomia, '/api/v1/configuracion/precios', {reason: 'Prueba', cambios: [cambio]})).status, 403);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Prueba', cambios: [{...cambio, price: '1.234'}]})).status, 400);
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/precios', {cambios: [cambio]})).status, 400, 'motivo obligatorio');
  r = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Alta de prueba', cambios: [cambio]});
  assert.deepEqual([r.status, r.body.aplicados], [200, '1'], JSON.stringify(r.body));
  const fila = () => one('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3', [lab, listId, v1.catalog_item_id]);
  assert.deepEqual(await fila(), {price: '123.45', revision: '1'});
  // Lote con un renglón obsoleto: no se aplica nada.
  const nuevo = {price_list_id: listId, catalog_item_id: v2.catalog_item_id, expected_revision: '0', price: '50'};
  r = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Prueba', cambios: [nuevo, {...cambio, price: '130'}]});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  assert.equal((await owner.query('SELECT 1 FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3', [lab, listId, v2.catalog_item_id])).rowCount, 0);
  r = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Actualización de prueba', cambios: [nuevo, {...cambio, expected_revision: '1', price: '130'}]});
  assert.deepEqual([r.status, r.body.aplicados], [200, '2']);
  assert.deepEqual(await fila(), {price: '130.00', revision: '2'});
  r = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Sin cambio', cambios: [{...cambio, expected_revision: '2', price: '130.0'}]});
  assert.deepEqual([r.status, r.body.aplicados], [200, '0'], 'mismo importe: no avanza la revisión');
  const aud = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity='lista_precios' AND entity_id=$2 AND action='precio_actualizado'", [lab, listId])).rows;
  assert.deepEqual([aud[0].data.antes, aud[0].data.despues, aud[0].data.motivo], ['123.45', '130', 'Actualización de prueba']);
  // Lista inactiva: no admite precios (se libera el cliente primero).
  await owner.query('UPDATE customer_profiles SET price_list_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, cli.customer_id, cli.price_list_id]);
  const lr2 = await one('SELECT revision::text AS revision FROM price_lists WHERE laboratory_id=$1 AND id=$2', [lab, listId]);
  r = await http.post(S.admin, `/api/v1/configuracion/listas-precios/${listId}`, {expected_revision: lr2.revision, name: 'Lista de prueba · SINTÉTICA', is_default: false, active: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await http.post(S.admin, '/api/v1/configuracion/precios', {reason: 'Prueba', cambios: [{...cambio, expected_revision: '2', price: '1'}]})).body.code, 'LISTA_INACTIVA');
});

test('Checklist de calidad (API existente): Configuración lo lee; solo calidad.configurar versiona', async () => {
  const r = await http.get(S.admin, '/api/v1/calidad/checklists');
  assert.equal(r.status, 200);
  const cl = r.body.items[0];
  assert.ok(cl.items.some(i => i.id === 'ajuste' && i.required));
  const body = {expected_revision: cl.revision, items: cl.items, reason: 'Nueva versión sin cambios (prueba de Configuración)'};
  assert.equal((await http.post(S.lectura, `/api/v1/calidad/checklists/${cl.id}/version`, body)).status, 403);
  assert.equal((await http.get(S.tecnico, '/api/v1/calidad/checklists')).status, 200, 'el técnico lo consulta para operar (calidad.leer)');
  const v = await http.post(S.admin, `/api/v1/calidad/checklists/${cl.id}/version`, body);
  assert.deepEqual([v.status, v.body.version], [200, String(cl.current_version + 1)], JSON.stringify(v.body));
  assert.equal((await http.post(S.admin, `/api/v1/calidad/checklists/${cl.id}/version`, body)).body.code, 'REVISION_CAMBIO');
});

// ── Fase 2 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('Fase 2 · catálogos de Equipos y Logística: lectura con el permiso del módulo, edición con su configuración', async () => {
  const tecnico = (await http.get(S.tecnico, '/api/v1/configuracion/catalogos/tipos_equipo'));
  assert.equal(tecnico.status, 200, 'el técnico lee los tipos de equipo (equipos.leer)');
  assert.ok(tecnico.body.items.some(x => x.code === 'fresadora'));
  assert.equal(tecnico.body.puede_editar, false);
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/catalogos/incidencias_logistica')).status, 403, 'sin logistica.leer ni configuracion.leer');
  const code = `tipo-${sufijo()}`;
  assert.equal((await http.post(S.tecnico, '/api/v1/configuracion/catalogos/tipos_equipo', {code, label: 'Tipo de prueba'})).status, 403);
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/catalogos/tipos_equipo', {code, label: 'Tipo de prueba'})).status, 403);
  let r = await http.post(S.admin, '/api/v1/configuracion/catalogos/tipos_equipo', {code, label: 'Tipo de equipo de prueba · SINTÉTICO'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/configuracion/catalogos/tipos_equipo/${r.body.item_id}`, {expected_revision: '1', label: 'Tipo editado · SINTÉTICO', description: null, active: false});
  assert.deepEqual([r.status, r.body.revision], [200, '2']);
  assert.deepEqual(await one("SELECT label,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_equipo' AND code=$2", [lab, code]), {label: 'Tipo editado · SINTÉTICO', active: false});
  r = await http.post(S.admin, '/api/v1/configuracion/catalogos/incidencias_logistica', {code: `inc-${sufijo()}`, label: 'Incidencia de prueba · SINTÉTICA'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const lista = (await http.get(S.lectura, '/api/v1/configuracion/catalogos')).body.items.map(x => x.clave);
  assert.ok(lista.includes('tipos_equipo') && lista.includes('incidencias_logistica'));
});

test('Fase 2 · reglas de aviso de Equipos: canales y audiencia con revisión', async () => {
  const reglas = (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items;
  for (const kind of ['equipos.mantenimiento_vencido', 'equipos.mantenimiento_proximo', 'equipos.uso_umbral', 'equipos.bloqueo']) assert.ok(reglas.some(x => x.kind === kind), kind);
  const rule = reglas.find(x => x.kind === 'equipos.bloqueo');
  let r = await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/equipos.bloqueo', {expected_revision: rule.revision, panel: true, email: !rule.email, audience_permission: 'produccion.supervisar'});
  assert.deepEqual([r.status, r.body.revision], [200, String(Number(rule.revision) + 1)], JSON.stringify(r.body));
  assert.equal((await one("SELECT audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind='equipos.bloqueo'", [lab])).audience_permission, 'produccion.supervisar');
  r = await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/equipos.bloqueo', {expected_revision: r.body.revision, panel: rule.panel, email: rule.email, audience_permission: rule.audience_permission});
  assert.equal(r.status, 200, 'regla restaurada');
});

test('Fase 2 · ámbitos de Destajo, nómina, Equipos y Producción por el endpoint genérico: permisos y revisión', async () => {
  const listado = (await http.get(S.admin, '/api/v1/configuracion/ajustes')).body.items.map(x => x.scope);
  for (const scope of ['destajo.tarifas', 'destajo.reglas_especialidad', 'destajo.reglas_empleado', 'destajo.ajustes', 'destajo.reglas_estacion', 'nomina.politica',
    'equipos.mantenimiento', 'equipos.vida_util', 'produccion.costos', 'produccion.acciones_restriccion']) assert.ok(listado.includes(scope), scope);
  // El técnico no lee destajo (remuneraciones ajenas) ni configuración.
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/ajustes/destajo.tarifas')).status, 403);
  const dir = (await http.get(S.lectura, '/api/v1/configuracion/ajustes/destajo.reglas_estacion')).body;
  assert.equal(dir.puede_editar, false);
  const est = await ajuste(S.admin, 'destajo.reglas_estacion');
  let r = await http.post(S.lectura, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: est.revision, payload: est.payload, reason: 'Prueba'});
  assert.equal(r.status, 403);
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: est.revision, payload: {...est.payload, tiempo_como_trabajo: true}, reason: 'Prueba'});
  assert.equal(r.status, 422, 'el pago por minuto no puede activarse');
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: est.revision, payload: {...est.payload, pagar_parcial: !est.payload.pagar_parcial}, reason: 'Prueba de Configuración'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: r.body.revision, payload: est.payload, reason: 'Restaurar (prueba)'});
  assert.equal(r.status, 200);
  // DEC-5: en la semilla de desarrollo la política de nómina la edita Administración y la consulta Recepción («Pagos y costos»); Finanzas no
  // ve la nómina. Si el administrador le da «Pagos y costos», Finanzas edita la política (finanzas.configurar) pero no las tarifas.
  assert.equal((await ajuste(S.admin, 'nomina.politica')).puede_editar, true);
  assert.equal((await ajuste(S.recepcion, 'nomina.politica')).puede_editar, false);
  assert.equal((await http.get(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica')).status, 403);
  // REQ-10 (H-25): sin «Pagos y costos», finanzas.configurar no basta para reescribir la política de nómina.
  const vigente = await ajuste(S.admin, 'nomina.politica');
  r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica', {expected_revision: vigente.revision,
    payload: {...vigente.payload, separar_aprobacion_y_pago: !vigente.payload.separar_aprobacion_y_pago}, reason: 'Prueba REQ-10'});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], 'Finanzas sin «Pagos y costos» no guarda la política de nómina');
  assert.equal((await ajuste(S.admin, 'nomina.politica')).revision, vigente.revision, 'nada se escribe');
  await pagosYCostos(http, S.admin, ['finanzas']);
  try {
    const politica = await ajuste(S.finanzas, 'nomina.politica');
    assert.equal(politica.puede_editar, true);
    assert.equal((await http.get(S.finanzas, '/api/v1/configuracion/ajustes/destajo.tarifas')).body.puede_editar, false);
    r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica', {expected_revision: politica.revision, payload: {...politica.payload, metodos_pago: []}, reason: 'Prueba'});
    assert.equal(r.status, 422, 'al menos un método de pago');
    // Con el rol, Finanzas la guarda (200) y la deja como estaba. AUD-23 y AUD-32: apagar una regla de cuatro ojos o «Quien calcula no
    // aprueba» exige además «Política de nómina», que Finanzas no tiene (nomina-cuatro-ojos.test.js); aquí cambia los métodos de pago
    // y los restaura (ninguno de los dos guardados apaga una regla).
    const otrosMetodos = politica.payload.metodos_pago.length > 1 ? politica.payload.metodos_pago.slice(0, 1) : ['transferencia', 'efectivo'];
    r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica', {expected_revision: politica.revision,
      payload: {...politica.payload, metodos_pago: otrosMetodos}, reason: 'Prueba REQ-10 con el rol'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual((await ajuste(S.admin, 'nomina.politica')).payload.metodos_pago, otrosMetodos, 'se guardó el cambio de Finanzas');
    r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/nomina.politica', {expected_revision: r.body.revision, payload: politica.payload, reason: 'Restaurar (prueba)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual((await ajuste(S.admin, 'nomina.politica')).payload, politica.payload, 'queda como estaba');
  } finally {
    await pagosYCostos(http, S.admin, ['finanzas'], false);
  }
});

// ── Fase 3 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('Fase 3 · categorías de inventario: lectura con inventario.leer, edición con inventario.configurar', async () => {
  const lista = (await http.get(S.almacen, '/api/v1/configuracion/catalogos')).body.items;
  assert.equal(lista.find(x => x.clave === 'categorias_inventario')?.puede_editar, true, 'Almacén (inventario.configurar) edita');
  const tecnico = await http.get(S.tecnico, '/api/v1/configuracion/catalogos/categorias_inventario');
  assert.equal(tecnico.status, 200);
  assert.equal(tecnico.body.puede_editar, false);
  assert.ok(tecnico.body.items.some(x => x.code === 'consumibles'));
  const code = `cat-${sufijo()}`;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/catalogos/categorias_inventario', {code, label: 'Categoría'})).status, 403);
  const r = await http.post(S.almacen, '/api/v1/configuracion/catalogos/categorias_inventario', {code, label: 'Categoría de prueba · SINTÉTICA'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await one("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='categorias_inventario' AND code=$2", [lab, code])).label, 'Categoría de prueba · SINTÉTICA');
});

test('Fase 3 · lo que lista el servidor por perfil decide la visibilidad: Coordinación, Finanzas y Almacén', async () => {
  const lista = async who => new Map((await http.get(who, '/api/v1/configuracion/ajustes')).body.items.map(a => [a.scope, a.puede_editar]));
  const coord = await lista(S.coordinador);
  assert.equal(coord.has('destajo.tarifas'), false, 'DEC-5: Coordinación registra el destajo sin ver montos ni tarifas');
  assert.equal(coord.get('produccion.plazos'), true, 'y la producción (produccion.configurar)');
  assert.equal(coord.has('nomina.politica'), false, 'sin nomina.leer no ve la política de nómina');
  assert.equal(coord.has('inventario.costeo'), false, 'sin costos no ve el costeo');
  assert.equal(coord.has('inteligencia.metas'), false, 'las metas genéricas solo con configuracion.leer');
  const fin = await lista(S.finanzas);
  for (const scope of ['finanzas.credito', 'finanzas.aging', 'inventario.costeo']) assert.equal(fin.get(scope), true, `Finanzas edita ${scope}`);
  for (const scope of ['nomina.politica', 'destajo.tarifas']) assert.equal(fin.has(scope), false, `DEC-5: sin «Pagos y costos» Finanzas no ve ${scope}`);
  // Recepción («Pagos y costos» en la semilla de desarrollo) consulta las tarifas y la política de nómina; las edita Administración.
  const rec = await lista(S.recepcion);
  for (const scope of ['destajo.tarifas', 'nomina.politica']) assert.equal(rec.get(scope), false, `Recepción consulta ${scope}`);
  const adm = await lista(S.admin);
  for (const scope of ['destajo.tarifas', 'nomina.politica']) assert.equal(adm.get(scope), true, `Administración edita ${scope}`);
  const alm = await lista(S.almacen);
  for (const scope of ['inventario.caducidad', 'inventario.reorden']) assert.equal(alm.get(scope), true, `Almacén edita ${scope}`);
  // AUD-09 (David, 2026-10-06; H-42, 074): la política de conteos lleva su propio permiso, fuera de Almacén: la consulta, no la edita.
  assert.equal(alm.get('inventario.conteos'), false, 'Almacén no edita la política de conteos');
  // Comprar ni configurar el inventario dan acceso a la política de aprobación de compras (043): Almacén la consulta, no la edita.
  assert.equal(alm.get('inventario.compras'), false, 'Almacén no edita la política de compras');
  // Un perfil sin ningún ámbito legible recibe 403 (la interfaz lo trata como «ninguno»).
  const id = await usuario('Sin ámbitos', {grants: ['ordenes.crear']});
  assert.equal((await http.get(await sesion(id), '/api/v1/configuracion/ajustes')).status, 403);
});

test('Fase 3 · Inteligencia: tablero y alertas con inteligencia.gestionar; metas genéricas solo con configuración', async () => {
  const tablero = await ajuste(S.admin, 'inteligencia.tablero');
  const id = await usuario('Gestor BI', {grants: ['inteligencia.leer', 'inteligencia.gestionar']});
  const bi = await sesion(id);
  let r = await http.post(bi, '/api/v1/configuracion/ajustes/inteligencia.tablero', {expected_revision: tablero.revision, payload: {...tablero.payload, periodo_default: '90d'}, reason: 'Prueba BI'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(bi, '/api/v1/configuracion/ajustes/inteligencia.tablero', {expected_revision: r.body.revision, payload: tablero.payload, reason: 'Restaurar (prueba)'});
  assert.equal(r.status, 200);
  assert.equal((await http.get(bi, '/api/v1/configuracion/ajustes/inteligencia.metas')).status, 403, 'metas genéricas: solo configuracion.leer');
  const alertas = await ajuste(S.admin, 'inteligencia.alertas');
  const sinRango = {...alertas.payload, reglas: {...alertas.payload.reglas, clientes_inactivos: {...alertas.payload.reglas.clientes_inactivos, rango: 'no-existe'}}};
  r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inteligencia.alertas', {expected_revision: alertas.revision, payload: sinRango, reason: 'Prueba'});
  assert.equal(r.status, 422, 'rango de inactividad inexistente');
});

// DV-1201-09 y DV-1201-10: umbral del aviso de Resguardo y horario del calendario, por el comando real de guardar (no por inserción directa).
test('Resguardo: el umbral exige un entero positivo y el calendario un horario bien formado; sin permiso no se guarda', async () => {
  const guardar = (who, scope, rev, payload) => http.post(who, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: rev, payload, reason: 'Prueba de validación'});
  const u = await ajuste(S.admin, 'logistica.resguardo');
  assert.equal(u.puede_editar, true);
  for (const malo of [{umbral_horas: 0}, {umbral_horas: 8761}, {umbral_horas: 1.5}, {umbral_horas: '48'}, {umbral_horas: 'abc'}, {umbral_horas: 48, extra: 1}, {}]) {
    const r = await guardar(S.admin, 'logistica.resguardo', u.revision, malo);
    assert.equal(r.status, 422, JSON.stringify(malo)); // la convención del comando de guardar: payload inválido = 422 (el 400 es de motivo o forma del cuerpo)
    assert.notEqual(r.status, 200);
  }
  assert.equal((await ajuste(S.admin, 'logistica.resguardo')).revision, u.revision, 'ningún valor malo creó versión');
  assert.equal((await guardar(S.lectura, 'logistica.resguardo', u.revision, {umbral_horas: 40})).status, 403);
  assert.equal((await guardar(S.tecnico, 'logistica.resguardo', u.revision, {umbral_horas: 40})).status, 403);
  // Un valor válido se guarda y se devuelve a 48 (versión nueva con su motivo).
  let r = await guardar(S.admin, 'logistica.resguardo', u.revision, {umbral_horas: 40});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await ajuste(S.admin, 'logistica.resguardo')).payload, {umbral_horas: 40});
  r = await guardar(S.admin, 'logistica.resguardo', (await ajuste(S.admin, 'logistica.resguardo')).revision, {umbral_horas: 48});
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const c = await ajuste(S.admin, 'laboratorio.calendario');
  const base = {vigente_desde: '2026-01-01', dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: []};
  for (const malo of [{horario_inicio: '8:00', horario_fin: '18:30'}, {horario_inicio: '08:00', horario_fin: '24:00'}, {horario_inicio: '08:00', horario_fin: '18:60'},
    {horario_inicio: 'ocho', horario_fin: '18:30'}, {horario_inicio: 800, horario_fin: '18:30'}, {horario_inicio: '08:00'}, {horario_fin: '18:30'},
    {horario_inicio: '18:30', horario_fin: '08:00'}, {horario_inicio: '08:00', horario_fin: '08:00'}]) {
    const r = await guardar(S.admin, 'laboratorio.calendario', c.revision, {...base, ...malo});
    assert.equal(r.status, 422, JSON.stringify(malo)); // la convención del comando de guardar: payload inválido = 422 (el 400 es de motivo o forma del cuerpo)
  }
  assert.equal((await ajuste(S.admin, 'laboratorio.calendario')).revision, c.revision, 'ningún horario malo creó versión');
  assert.equal((await guardar(S.lectura, 'laboratorio.calendario', c.revision, {...base, horario_inicio: '08:00', horario_fin: '18:30'})).status, 403);
});
