import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nuevaApp, cliente, sesion, owner, config} from './helpers.js';
import {prepararContextoSondas, conceptoSonda, definicionSonda, lineaSonda, trabajoSonda, cuerpoSonda, crearSonda, cotizarSonda} from './captura-paridad-clinica-builder.mjs';

const reference = JSON.parse(readFileSync(new URL('../../../tests/oraculo/resultados-spec.json', import.meta.url), 'utf8'));
const expected = reference.comprobaciones_dec_cap_109.find(k => k.id === 'K-10').esperado;
let app, env;

before(async () => {
  app = await nuevaApp({dispatcher: false});
  env = await prepararContextoSondas(cliente(app), await sesion('admin'));
});
after(async () => { await app?.close(); await owner.end(); });

test('K-10 API: corona, material y diagnóstico del mismo diente cotizan 1250; otra definitiva se bloquea sin crear orden', async () => {
  const corona = await conceptoSonda(env, definicionSonda({display_name: 'Corona K-10 SINTÉTICA', material_mode: 'pide_material'}), {priceSource: 'corona'});
  const material = await conceptoSonda(env, definicionSonda({display_name: 'Metal porcelana K-10 SINTÉTICO', concept_class: 'material', roles: []}), {priceSource: 'metal_porcelana'});
  const encerado = await conceptoSonda(env, definicionSonda({display_name: 'Encerado diagnóstico K-10 SINTÉTICO', restoration_kind: 'no_aplica', material_mode: 'incluye_material'}), {priceSource: 'encerado_diagnostico'});
  const tooth = [{tooth: 14, role: 'unidad'}];
  const crown = trabajoSonda(corona, lineaSonda(corona, {arch: 'superior', teeth: tooth, material_item_id: material.id, material_item_version: material.revision}));
  const diagnostic = trabajoSonda(encerado, lineaSonda(encerado, {arch: 'superior', teeth: tooth}));
  const made = await crearSonda(env, cuerpoSonda(env, [crown, diagnostic]));
  const quote = await cotizarSonda(env, made.order_id);
  assert.equal(quote.estado, expected.encerado_no_aplica.estado);
  assert.equal(quote.total, expected.encerado_no_aplica.total);
  const rows = (await owner.query('SELECT line_kind, line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 ORDER BY line_amount', [config.labId, made.order_id])).rows;
  assert.deepEqual(rows.map(r => r.line_amount), ['150.00', '400.00', '700.00']);

  const definitive = await conceptoSonda(env, definicionSonda({display_name: 'Segunda definitiva K-10 SINTÉTICA', material_mode: 'incluye_material'}), {prices: {unico: '150.00'}});
  const invalid = cuerpoSonda(env, [crown, trabajoSonda(definitive, lineaSonda(definitive, {arch: 'superior', teeth: tooth}))]);
  const countBefore = (await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [config.labId])).rows[0].n;
  const rejected = await env.post('/api/v1/captura/ordenes', invalid);
  assert.equal(rejected.status, 422, JSON.stringify(rejected.body));
  assert.equal(rejected.body.code, expected.encerado_definitiva.bloqueo);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [config.labId])).rows[0].n, countBefore);
});
