import test from 'node:test';
import assert from 'node:assert/strict';
import {deducirCapturaRemovible} from '../apps/api/src/dominio/captura-deducciones.js';
import {validarPrincipalDeclarado} from '../shared/captura-declaraciones.mjs';
import {validarCapturaOdontograma} from '../shared/captura-odontograma.mjs';
import {resultadosReferencia} from './captura-paridad-binding.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const expectedS = n => resultadosReferencia.sondas.find(s => s.id === n).esperado;
const expectedK = n => resultadosReferencia.comprobaciones_dec_cap_109.find(k => k.id === n).esperado;
const removable = (teeth, {arch = 'superior', declared_extension = null, total = false} = {}) => {
  const line = {line_no: 1, line_key: id(3), catalog_item_id: id(1), catalog_item_version: '1', arch,
    declared_extension, teeth: teeth.map(([tooth, role]) => ({tooth, role})), connectors: []};
  const capture = {dentition: 'adulta', tooth_states: [], works: [{id: id(2), revision: '1',
    catalog_item_id: id(1), catalog_item_version: '1', lines: [line]}]};
  const meta = {category: 'removible', concept_class: 'principal', material_mode: 'incluye_material',
    restoration_kind: 'no_aplica', charge_unit: total ? 'arcada' : 'celda',
    removable_clinical_mode: total ? 'total' : 'parcial', separates_extension: true,
    cells: [{extension: 'unilateral', from_pieces: 1, to_pieces: 3, active: true},
      {extension: 'bilateral', from_pieces: 1, to_pieces: 3, active: true}]};
  return {capture, catalog: new Map([[`${id(1)}/1`, meta]])};
};

test('S-14: la extensión bilateral declarada no sustituye la unilateral deducida', () => {
  assert.equal(expectedS('S-14').aviso, true);
  const {capture, catalog} = removable([[16, 'diente_repuesto'], [17, 'diente_repuesto']],
    {declared_extension: 'bilateral'});
  const result = deducirCapturaRemovible(capture, catalog);
  assert.deepEqual(result.errors, []);
  assert.equal(result.captura.works[0].lines[0].cell_extension, 'unilateral');
  assert.equal(result.captura.works[0].lines[0].cell_from_pieces, 1);
  assert.ok(result.warnings.some(w => w.id === 'EXTENSION_DECLARADA_DISTINTA'));
});

test('S-17: total declarada inferior con dientes superiores y gancho avisa ambos conflictos', () => {
  const expected = expectedS('S-17');
  assert.deepEqual(expected, {avisa_arcada: true, avisa_ganchos_o_remanentes: true});
  const {capture, catalog} = removable([[11, 'diente_repuesto'], [26, 'pilar_removible']],
    {arch: 'inferior', total: true});
  const result = deducirCapturaRemovible(capture, catalog);
  assert.ok(result.warnings.some(w => w.id === 'ARCADA_DECLARADA_DISTINTA'));
  assert.ok(result.warnings.some(w => w.id === 'V-157'));
});

test('S-26: un concepto seleccionado para otro tipo se identifica explícitamente', () => {
  const expected = expectedS('S-26');
  assert.equal(expected.bloqueo, 'CONCEPTO_INEXISTENTE');
  const works = [{catalog_item_id: id(1), catalog_item_version: '1', selected_type: 'ortodoncia',
    lines: [{line_no: 1, catalog_item_id: id(1), catalog_item_version: '1'}]}];
  const catalog = new Map([[`${id(1)}/1`, {category: 'servicios'}]]);
  assert.deepEqual(validarPrincipalDeclarado(works, catalog).map(e => e.codigo), ['CONCEPTO_DE_OTRO_TIPO']);
});

test('S-33: «Ambas» exige una base principal por cada prótesis', () => {
  assert.equal(expectedS('S-33').bloqueo, 'FALTA_BASE');
  const works = [{catalog_item_id: id(1), catalog_item_version: '1', selected_type: 'removible',
    lines: [{line_no: 1, catalog_item_id: id(1), catalog_item_version: '1'}]},
  {catalog_item_id: null, catalog_item_version: null, selected_type: 'removible', lines: []}];
  assert.deepEqual(validarPrincipalDeclarado(works).map(e => e.codigo), ['CAMPO_OBLIGATORIO']);
});

test('K-08: una prótesis no mezcla dientes de arcadas distintas', () => {
  assert.equal(expectedK('K-08').bloqueo, 'DIENTE_DE_OTRA_ARCADA');
  const {capture, catalog} = removable([[16, 'diente_repuesto'], [36, 'diente_repuesto']]);
  assert.equal(deducirCapturaRemovible(capture, catalog).errors[0]?.codigo, 'DIENTE_DE_OTRA_ARCADA');
});

test('K-07: un concepto que pide material no admite un material sin su categoría', () => {
  assert.equal(expectedK('K-07').bloqueo, 'MATERIAL_REQUERIDO');
  const {capture, catalog} = removable([[16, 'diente_repuesto']]);
  const meta = catalog.get(`${id(1)}/1`);
  catalog.set(`${id(1)}/1`, {...meta, category: 'fija', material_mode: 'pide_material',
    restoration_kind: 'definitiva', charge_unit: 'pieza', roles: [{role: 'unidad', admits_normal: true}]});
  capture.works[0].lines[0].teeth = [{tooth: 16, role: 'unidad'}];
  capture.works[0].lines[0].material_item_id = id(4);
  capture.works[0].lines[0].material_item_version = '1';
  catalog.set(`${id(4)}/1`, {category: 'fija', concept_class: 'material', material_mode: 'incluye_material',
    restoration_kind: 'no_aplica'});
  // The source's diagnostic wax is a zero-price included concept, not a selectable material.
  assert.ok(!validarCapturaOdontograma(capture, catalog).errors.some(e => e.codigo === 'MATERIAL_REQUERIDO'));
  catalog.get(`${id(4)}/1`).concept_class = 'principal';
  assert.ok(validarCapturaOdontograma(capture, catalog).errors.some(e => e.codigo === 'MATERIAL_REQUERIDO'));
});

test('K-10: diagnóstico no aplica al bloqueo por doble definitiva', () => {
  assert.equal(expectedK('K-10').encerado_definitiva.bloqueo, 'PIEZA_DUPLICADA');
  const main = {category: 'fija', concept_class: 'principal', material_mode: 'incluye_material',
    restoration_kind: 'definitiva', charge_unit: 'pieza', roles: [{role: 'unidad', admits_normal: true}]};
  const extra = {...main, restoration_kind: 'no_aplica'};
  const capture = {dentition: 'adulta', tooth_states: [], works: [1, 2].map((n) => ({
    id: id(n + 10), revision: '1', catalog_item_id: id(n), catalog_item_version: '1',
    lines: [{line_no: 1, line_key: id(n + 20), catalog_item_id: id(n), catalog_item_version: '1',
      arch: 'superior', teeth: [{tooth: 11, role: 'unidad'}], connectors: []}]}))};
  const catalog = new Map([[`${id(1)}/1`, main], [`${id(2)}/1`, extra]]);
  assert.ok(!validarCapturaOdontograma(capture, catalog).errors.some(e => e.codigo === 'PIEZA_DUPLICADA'));
  catalog.set(`${id(2)}/1`, {...extra, restoration_kind: 'definitiva'});
  assert.ok(validarCapturaOdontograma(capture, catalog).errors.some(e => e.codigo === 'PIEZA_DUPLICADA'));
});
