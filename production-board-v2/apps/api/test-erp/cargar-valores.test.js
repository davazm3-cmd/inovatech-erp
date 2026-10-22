import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config} from './helpers.js';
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
  assert.deepEqual(r, {ajustes_nuevos: 2, ajustes_iguales: 0, catalogo_altas: 3, catalogo_cambios: 0, catalogo_iguales: 0, conectores_altas: 2, conectores_cambios: 0, conectores_iguales: 0});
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
  assert.deepEqual(r, {ajustes_nuevos: 0, ajustes_iguales: 2, catalogo_altas: 0, catalogo_cambios: 0, catalogo_iguales: 3, conectores_altas: 0, conectores_cambios: 0, conectores_iguales: 2});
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
