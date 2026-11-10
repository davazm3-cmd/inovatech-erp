import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';
import {cargarValores} from '../src/cargar-valores.js';

// Mecanismo `npm run cargar-valores` (carga de valores del laboratorio). Todo el contenido es SINTÉTICO (valores inventados,
// marcados «sintético»): los valores reales viven fuera del repositorio. Cambia ajustes y catálogos globales de la base:
// grupo aislado en dev/erp/test-api.mjs.
const lab = config.labId;
const FIXTURE = Object.freeze({
  motivo: 'Prueba SINTÉTICA de cargar-valores',
  ajustes: {'ordenes.alertas': {dias_por_aceptar: 7}, 'ordenes.presupuestos': {vigencia_dias: 11}},
  catalogos: {
    canales_contacto: [{code: 'sintetico_canal', label: 'Canal sintético'}],
    motivos_cancelacion: [{code: 'sintetico_cancela', label: 'Cancelación sintética', attributes: {exige_orden_relacionada: true}}],
    pruebas: [{label: 'Prueba sintética de fijas', attributes: {tipos_trabajo: ['fija']}}],
  },
  conectores_mayores: [{arch: 'superior', name: 'Conector sintético superior'}, {arch: 'inferior', name: 'Conector sintético inferior'}],
});
const copia = () => structuredClone(FIXTURE);
const estado = async () => ({
  versiones: Number((await owner.query("SELECT count(*) n FROM settings_versions WHERE laboratory_id=$1 AND reason LIKE 'Prueba SINTÉTICA%'", [lab])).rows[0].n),
  catalogo: Number((await owner.query("SELECT count(*) n FROM tech_catalog_items WHERE laboratory_id=$1 AND (code LIKE 'sintetico%' OR label LIKE '%sintética%')", [lab])).rows[0].n),
  conectores: Number((await owner.query("SELECT count(*) n FROM removable_major_connectors WHERE laboratory_id=$1 AND name LIKE '%sintético%'", [lab])).rows[0].n),
  bitacora: Number((await owner.query("SELECT count(*) n FROM audit_entries WHERE laboratory_id=$1 AND data->>'herramienta'='cargar-valores'", [lab])).rows[0].n),
});
after(() => owner.end());

test('aplica ajustes, catálogos y conectores en una transacción y a nombre del sistema', async () => {
  const antes = await estado();
  const r = await cargarValores(config, copia());
  assert.deepEqual(r, {ajustes_nuevos: 2, ajustes_iguales: 0, catalogo_altas: 3, catalogo_cambios: 0, catalogo_iguales: 0, conectores_altas: 2, conectores_cambios: 0, conectores_iguales: 0, conceptos_altas: 0, conceptos_iguales: 0});
  const despues = await estado();
  assert.deepEqual([despues.versiones - antes.versiones, despues.catalogo - antes.catalogo, despues.conectores - antes.conectores], [2, 3, 2]);
  const v = (await owner.query(`SELECT v.payload,v.reason,u.display_name FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision)
    JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE s.laboratory_id=$1 AND s.scope='ordenes.alertas'`, [lab])).rows[0];
  assert.deepEqual([v.payload, v.reason, v.display_name], [{dias_por_aceptar: 7}, 'Prueba SINTÉTICA de cargar-valores', 'Sistema (planificador)']);
  const it = (await owner.query("SELECT attributes,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_cancelacion' AND code='sintetico_cancela'", [lab])).rows[0];
  assert.deepEqual([it.attributes, it.active], [{exige_orden_relacionada: true}, true]);
  assert.equal((await owner.query("SELECT count(*) n FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='pruebas' AND label='Prueba sintética de fijas' AND code<>'' ", [lab])).rows[0].n, '1', 'el código de «pruebas» lo genera el sistema');
});

test('es idempotente: la segunda corrida no crea revisiones ni filas ni bitácora', async () => {
  const antes = await estado();
  const r = await cargarValores(config, copia());
  assert.deepEqual(r, {ajustes_nuevos: 0, ajustes_iguales: 2, catalogo_altas: 0, catalogo_cambios: 0, catalogo_iguales: 3, conectores_altas: 0, conectores_cambios: 0, conectores_iguales: 2, conceptos_altas: 0, conceptos_iguales: 0});
  assert.deepEqual(await estado(), antes);
});

test('un cambio de valor crea la revisión siguiente y solo de lo que cambió', async () => {
  const f = copia(); f.ajustes['ordenes.alertas'] = {dias_por_aceptar: 8}; f.catalogos.canales_contacto[0].label = 'Canal sintético renombrado';
  const antes = await estado();
  const r = await cargarValores(config, f);
  assert.deepEqual([r.ajustes_nuevos, r.ajustes_iguales, r.catalogo_cambios, r.catalogo_iguales], [1, 1, 1, 2]);
  const rev = (await owner.query("SELECT revision::text FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.alertas'", [lab])).rows[0].revision;
  assert.equal(Number((await owner.query("SELECT count(*) n FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.alertas' AND revision=$2::bigint-1", [lab, rev])).rows[0].n), 1, 'la revisión anterior sigue');
  assert.equal((await estado()).versiones - antes.versiones, 1);
});

test('rechaza un payload inválido y no deja nada a medias', async () => {
  const antes = await estado();
  const casos = [
    ['valor fuera de esquema', f => {f.ajustes['ordenes.presupuestos'] = {vigencia_dias: -3}; f.ajustes['ordenes.alertas'] = {dias_por_aceptar: 99};}, /Ajuste «ordenes\.presupuestos»/],
    ['ámbito inexistente', f => {f.ajustes['no.existe'] = {x: 1};}, /Ajuste «no\.existe»: el ámbito no existe/],
    ['atributos de catálogo inválidos', f => {f.ajustes['ordenes.alertas'] = {dias_por_aceptar: 99}; f.catalogos.canales_contacto.push({code: 'sintetico_malo', label: 'Canal malo', attributes: {intruso: 1}});}, /Catálogo «canales_contacto» · «Canal malo»/],
    ['catálogo que no es de Captura', f => {f.catalogos.no_existe = [{code: 'x', label: 'x'}];}, /Catálogo «no_existe»/],
    ['campo desconocido en el JSON', f => {f.extra = 1;}, /unrecognized|Unrecognized/i],
  ];
  for (const [nombre, mutar, patron] of casos) {
    const f = copia(); f.conectores_mayores.push({arch: 'superior', name: 'Conector sintético nuevo ' + nombre}); mutar(f);
    await assert.rejects(cargarValores(config, f), patron, nombre);
    assert.deepEqual(await estado(), antes, `${nombre}: nada quedó a medias`);
  }
});

// ── Conceptos como borradores apagados (David, 2026-10-22, pendiente 5) ──────────────────────────────────────────────
const CON = {motivo: 'Prueba SINTÉTICA de conceptos', conceptos: [
  {category: 'fija', display_name: 'Concepto borrador SINTÉTICO uno', description: 'nota sintética'},
  {category: 'removible', display_name: 'Concepto borrador SINTÉTICO dos'}]};
const filas = async () => (await owner.query(`SELECT i.id,i.category,i.current_version::int AS version,v.enabled,v.charge_unit,v.concept_class,v.search_key,v.synthetic,
  (SELECT count(*)::int FROM catalog_item_version_roles r WHERE (r.laboratory_id,r.item_id,r.version)=(v.laboratory_id,v.item_id,v.version)) AS roles
  FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND v.display_name LIKE 'Concepto borrador SINTÉTICO%' ORDER BY v.display_name`, [lab])).rows;
const totalConceptos = async () => Number((await owner.query('SELECT count(*) n FROM catalog_items WHERE laboratory_id=$1', [lab])).rows[0].n);

test('conceptos: alta de borradores apagados, sin unidad ni roles, idempotente y sin tocar uno ya encendido', async () => {
  // Uno ya existente y ENCENDIDO (nombre con otra capitalización y acento) que la carga debe respetar.
  const id = randomUUID();
  const cx = await owner.connect();
  await cx.query('BEGIN');
  await cx.query("INSERT INTO catalog_items(laboratory_id,id,category,current_version) VALUES($1,$2,'removible',1)", [lab, id]);
  await cx.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
    VALUES($1,$2,1,'Concepto borrador SINTÉTICO dos','conjunto','sin-detalles-v1',true,true,'principal','concepto borrador sintetico dos','pieza','no_aplica','definitiva',1)`, [lab, id]);
  await cx.query('COMMIT'); cx.release();
  const total0 = await totalConceptos();
  const antes = await estado();
  const f = structuredClone(CON); f.conceptos[1].display_name = '  CONCEPTO borrador sintético DOS ';
  const r = await cargarValores(config, f);
  assert.deepEqual([r.conceptos_altas, r.conceptos_iguales], [1, 1]);
  assert.equal(await totalConceptos(), total0 + 1);
  const rows = await filas();
  assert.equal(rows.length, 2);
  const nuevo = rows.find(x => x.category === 'fija'), viejo = rows.find(x => x.id === id);
  assert.deepEqual([nuevo.enabled, nuevo.charge_unit, nuevo.concept_class, nuevo.synthetic, nuevo.roles, nuevo.version], [false, null, null, false, 0, 1]);
  assert.deepEqual([viejo.enabled, viejo.charge_unit, viejo.version], [true, 'pieza', 1], 'el existente no se enciende ni se modifica');
  const bit = (await owner.query("SELECT a.data,u.display_name FROM audit_entries a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.actor_id) WHERE a.laboratory_id=$1 AND a.action='concepto_borrador_alta' AND a.entity_id=$2", [lab, nuevo.id])).rows[0];
  assert.deepEqual([bit.display_name, bit.data.enabled, bit.data.description], ['Sistema (planificador)', false, 'nota sintética']);
  assert.equal((await estado()).bitacora - antes.bitacora, 1);
  // Segunda corrida: 0 altas.
  const r2 = await cargarValores(config, CON);
  assert.deepEqual([r2.conceptos_altas, r2.conceptos_iguales], [0, 2]);
  assert.equal(await totalConceptos(), total0 + 1);
  assert.deepEqual(await filas(), rows);
});

test('conceptos: una categoría inválida rechaza todo y nada entra', async () => {
  const total0 = await totalConceptos(), antes = await estado();
  const f = {conceptos: [{category: 'fija', display_name: 'Concepto borrador SINTÉTICO tres'}, {category: 'no_existe', display_name: 'Concepto borrador SINTÉTICO cuatro'}]};
  await assert.rejects(cargarValores(config, f));
  assert.equal(await totalConceptos(), total0);
  assert.deepEqual(await estado(), antes);
  await assert.rejects(cargarValores(config, {conceptos: [{category: 'fija', display_name: 'x', precio: 1}]}), /unrecognized|Unrecognized/i);
});

test('conceptos: la vista de captura no lista los borradores apagados y la de administración sí', async () => {
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) SELECT $1,$2,$3,'catalogo.gestionar','laboratorio'
    WHERE NOT EXISTS (SELECT 1 FROM user_grants WHERE laboratory_id=$2 AND user_id=$3 AND permission='catalogo.gestionar' AND scope='laboratorio')`, [randomUUID(), lab, USERS.admin]);
  const app = await nuevaApp({dispatcher: false});
  try {
    const http = cliente(app);
    const nombres = r => r.body.items.map(i => i.definition.display_name);
    const admin = await http.get(await sesion('admin'), '/api/v1/captura/catalogo');
    assert.equal(admin.status, 200, JSON.stringify(admin.body));
    assert.ok(nombres(admin).includes('Concepto borrador SINTÉTICO uno'), 'Configuración lo muestra como apagado');
    const usuario = randomUUID(), contexto = randomUUID();
    const clinica = (await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1", [lab])).rows[0]?.id;
    assert.ok(clinica);
    await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Clínica SINTÉTICA cargar-valores')", [lab, usuario]);
    await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_staff',$4)", [lab, contexto, usuario, clinica]);
    await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')", [lab, contexto]);
    const cap = await http.raw(await sesion(usuario), {url: '/api/v1/captura/catalogo', headers: {'x-order-context': contexto}});
    assert.equal(cap.status, 200, JSON.stringify(cap.body));
    assert.ok(!nombres(cap).includes('Concepto borrador SINTÉTICO uno'), 'la captura no lo ofrece');
  } finally {await app.close();}
});
