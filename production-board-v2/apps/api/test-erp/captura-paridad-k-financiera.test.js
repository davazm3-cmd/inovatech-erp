import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {entradaFinancieraFuente} from '../../../tests/captura-paridad-completa-financiera.mjs';
import {casosReferencia, catalogoReferencia, resultadosReferencia} from '../../../tests/captura-paridad-binding.mjs';

after(() => owner.end());
const source = id => casosReferencia.find(c => c.id === id);
const input = id => entradaFinancieraFuente(source(id));
const expected = id => resultadosReferencia.comprobaciones_dec_cap_109.find(k => k.id === id).esperado;
const quote = value => cotizarCaptura(owner, value);
const priced = (value, type, code) => value.trabajos
  .filter(w => w.tipo === type).flatMap(w => w.lineas).filter(l => l.concepto_id === code);
const setPrice = (value, type, code, amount) => {
  const lines = priced(value, type, code);
  assert.ok(lines.length > 0, `${type}/${code} debe venir de la fuente`);
  for (const line of lines) line.precio_lista = amount;
};

test('K-01 financiero: modificar zirconia de Implantes afecta CASO-017 y conserva CASO-043', async () => {
  const implant = input('CASO-017'), fixed = input('CASO-043'), e = expected('K-01');
  setPrice(implant, 'implante', 'zirconia_monolitica', '1000.00');
  assert.equal((await quote(implant)).total, e['CASO-017']);
  assert.equal((await quote(fixed)).total, e['CASO-043']);
});

test('K-02 financiero: modificar zirconia de Fija afecta CASO-043 y conserva CASO-017', async () => {
  const implant = input('CASO-017'), fixed = input('CASO-043'), e = expected('K-02');
  setPrice(fixed, 'fija', 'zirconia_monolitica', '1000.00');
  assert.equal((await quote(implant)).total, e['CASO-017']);
  assert.equal((await quote(fixed)).total, e['CASO-043']);
});

test('K-03 financiero: puente provisional y puente genérico tienen precios independientes', async () => {
  const e = expected('K-03'), provisional = input('CASO-003'), unchanged = input('CASO-003'), generic = input('CASO-042');
  const bridge = priced(provisional, 'fija', 'puente')[0];
  assert.ok(bridge);
  bridge.concepto_id = 'puente_provisional';
  bridge.precio_lista = '500.00';
  assert.equal((await quote(provisional)).total, e.provisional_500);
  assert.equal((await quote(unchanged)).total, e.generico_500['CASO-003']);
  setPrice(generic, 'fija', 'puente', '500.00');
  assert.equal((await quote(generic)).total, e.generico_500['CASO-042']);
});

test('K-09 financiero: trato de repetición sin descuento por línea', async () => {
  // C5 (David, 2026-11-10): sin descuento por línea; antes 430 (corona con 60 % extra), ahora 400 − 200 + 700 − 350 = 550.
  const value = input('CASO-004'), e = expected('K-09');
  for (const line of value.trabajos.flatMap(w => w.lineas))
    line.repeticion = {trato: 'descuento', pct: '50', motivo: 'Ajuste compartido K-09 SINTÉTICO'};
  const result = await quote(value);
  assert.equal(result.total, e.total);
});

test('K-10 financiero: encerado de diagnóstico suma su precio junto a corona y material', async () => {
  const value = input('CASO-004'), e = expected('K-10');
  const price = catalogoReferencia.catalogo.find(c => c.tipo_trabajo === 'fija' && c.codigo === 'encerado_diagnostico').precio;
  value.trabajos.push({id: 'K-10:encerado', revision: '1', tipo: 'fija', urgente: false, urgencia_pct: null,
    incluidas: [], lineas: [{id: 'principal:encerado_diagnostico', concepto_id: 'encerado_diagnostico',
      concepto_revision: '1', clase: 'principal', unidad: 'pieza', cantidad: '1', precio_lista: `${price}.00`,
      precio_especial: null, sin_cargo: false, referencias: {lista_id: 'vertice-ejemplo', lista_revision: '1'}}]});
  assert.equal((await quote(value)).total, e.encerado_no_aplica.total);
});
