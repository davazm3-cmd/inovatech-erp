import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {AMBITOS} from '../src/ajustes/inventarios.js';

// AUD-09, conteos (David, 2026-10-06; H-42, migración 074), sobre PostgreSQL real con los comandos reales: la política de conteos
// lleva un permiso propio fuera de Almacén («Política de conteos», inventario.politica_conteos), como la de compras; «aprueba
// otra persona» viene encendida; apagarla pide motivo y queda en la bitácora, y aprobar un conteo propio con la regla apagada
// deja la excepción en la auditoría de la decisión.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const URL_POLITICA = '/api/v1/configuracion/ajustes/inventario.conteos';
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
let original;

async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}
const caps = async s => new Set((await http.get(s, '/api/v1/session')).body.lab_capabilities);
const vigente = async () => ok(await http.get(S.admin, URL_POLITICA));
async function guardar(s, cambios, reason = `Prueba AUD-09 conteos ${sufijo} (sintético)`) {
  const cur = await vigente();
  return http.post(s, URL_POLITICA, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason});
}
const hoyMas = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
async function lote(cantidad) {
  const sku = (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-YESO-IV'", [lab])).rows[0].id;
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `CONTEO ${sufijo}-${randomUUID().slice(0, 4)}`,
    lines: [{sku_id: sku, new_lot: {code: `CP-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(400)}, quantity: cantidad}]}), 201);
  return r.lines[0].lot_id;
}
// Conteo móvil de Almacén con una diferencia fuera de tolerancia (la semilla exige aprobación con tolerancia 0): queda en revisión.
async function conteoEnRevision() {
  const lot = await lote('100');
  const c = ok(await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: ALMACEN_PRINCIPAL, counted_qty: '97'}), 201);
  assert.equal(c.status, 'en_revision', JSON.stringify(c));
  return {id: c.count_id, revision: ok(await http.get(S.almacen, `/api/v1/inventario/conteos/${c.count_id}`)).revision};
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'coordinador']) S[u] = await sesion(u);
  S.configurador = await usuarioCon('Configura el inventario', ['inventario.leer', 'inventario.configurar', 'configuracion.leer', 'configuracion.gestionar']);
  S.politica = await usuarioCon('Política de conteos', ['inventario.leer', 'inventario.politica_conteos']);
  original = (await vigente()).payload;
});
after(async () => {
  const cur = await vigente();
  await http.post(S.admin, URL_POLITICA, {expected_revision: cur.revision, payload: original, reason: `Fin de la prueba AUD-09 conteos ${sufijo}`});
  await app.close(); await owner.end();
});

test('AUD-09: el permiso «Política de conteos» existe, ningún rol propuesto lo trae (tampoco Almacén) y de fábrica lo tiene Administración', async () => {
  assert.ok((await owner.query("SELECT 1 FROM permissions WHERE code='inventario.politica_conteos'")).rowCount, 'el permiso existe');
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes('inventario.politica_conteos')).map(([k]) => k), []);
  assert.ok(ROLES.almacen.permisos.includes('inventario.configurar') && !ROLES.almacen.permisos.includes('inventario.politica_conteos'));
  assert.ok((await caps(S.admin)).has('inventario.politica_conteos'), 'Administración lo tiene');
  assert.ok(!(await caps(S.almacen)).has('inventario.politica_conteos'), 'Almacén no lo tiene');
  assert.deepEqual(AMBITOS['inventario.conteos'].escribir, ['inventario.politica_conteos']);
});

test('AUD-09: Almacén y quien configura el inventario o gestiona Configuración ven la política en solo lectura y reciben 403 al cambiarla; quien tiene «Política de conteos», sí la cambia', async () => {
  const antes = await vigente();
  for (const who of ['almacen', 'configurador']) {
    const vista = ok(await http.get(S[who], URL_POLITICA));
    assert.equal(vista.puede_editar, false, who);
    const r = await guardar(S[who], {tolerancia_pct: 7.5});
    assert.equal(r.status, 403, `${who}: ${JSON.stringify(r.body)}`);
    // Ni apagar «aprueba otra persona».
    assert.equal((await guardar(S[who], {aprobador_distinto: false})).status, 403, who);
  }
  assert.equal((await vigente()).revision, antes.revision, 'nada se escribe');
  assert.equal(ok(await http.get(S.politica, URL_POLITICA)).puede_editar, true);
  const r = ok(await guardar(S.politica, {tolerancia_pct: 1.5}));
  assert.equal(r.revision, String(Number(antes.revision) + 1));
  assert.equal((await vigente()).payload.tolerancia_pct, 1.5);
  // Quien solo lee el inventario la consulta, sin poder editarla.
  assert.equal(ok(await http.get(S.coordinador, URL_POLITICA)).puede_editar, false);
});

test('AUD-09: «aprueba otra persona» viene encendida: una versión sin la clave se guarda encendida', async () => {
  const cur = await vigente();
  const {aprobador_distinto: _, ...sinClave} = cur.payload;
  const r = ok(await http.post(S.admin, URL_POLITICA, {expected_revision: cur.revision, payload: sinClave, reason: `Sin la clave ${sufijo}`}));
  const guardada = (await owner.query('SELECT payload FROM settings_versions WHERE laboratory_id=$1 AND scope=$2 AND revision=$3', [lab, 'inventario.conteos', r.revision])).rows[0].payload;
  assert.equal(guardada.aprobador_distinto, true);
  assert.equal(AMBITOS['inventario.conteos'].esquema.parse({requiere_aprobacion: true, tolerancia_pct: 0, conteo_ciego: false}).aprobador_distinto, true);
});

test('AUD-09: encendida, quien contó recibe 409 al aprobar su conteo y otra persona lo aprueba; la regla apagada con motivo queda en la bitácora y aprobar el conteo propio deja la excepción', async () => {
  ok(await guardar(S.admin, {aprobador_distinto: true, requiere_aprobacion: true, tolerancia_pct: 0}));
  let k = await conteoEnRevision();
  let r = await http.post(S.almacen, `/api/v1/inventario/conteos/${k.id}/decision`, {expected_revision: k.revision, decision: 'aprobar', note: 'Lo conté yo (prueba)'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'APROBADOR_DISTINTO');
  r = ok(await http.post(S.admin, `/api/v1/inventario/conteos/${k.id}/decision`, {expected_revision: k.revision, decision: 'aprobar', note: 'Aprueba otra persona (prueba)'}));
  assert.deepEqual([r.status, r.adjustments], ['aprobado', 1]);
  let auditoria = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='conteo_aprobado'", [lab, k.id])).rows[0].data;
  assert.equal(auditoria.excepcion_cuatro_ojos, undefined, 'aprobó otra persona: sin excepción');

  // Apagarla: quien tiene el permiso, con motivo; queda en la bitácora con ese motivo.
  const motivo = `Una sola persona en el almacén este mes ${sufijo}`;
  const apagada = ok(await guardar(S.politica, {aprobador_distinto: false}, motivo));
  const bitacora = (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='configuracion_guardada' AND data->>'scope'='inventario.conteos'
    AND data->>'revision'=$2`, [lab, apagada.revision])).rows[0].data;
  assert.deepEqual([bitacora.reason, bitacora.revision], [motivo, apagada.revision]);
  k = await conteoEnRevision();
  r = ok(await http.post(S.almacen, `/api/v1/inventario/conteos/${k.id}/decision`, {expected_revision: k.revision, decision: 'aprobar', note: 'Sin otra persona (prueba)'}));
  assert.equal(r.status, 'aprobado');
  auditoria = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='conteo_aprobado'", [lab, k.id])).rows[0].data;
  assert.match(auditoria.excepcion_cuatro_ojos, /Aprueba otra persona \(apagada/);
});
