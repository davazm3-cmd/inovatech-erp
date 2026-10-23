import test from 'node:test';
import assert from 'node:assert/strict';
import {dentistaParecido,nombreComparableDentista} from '../apps/web/src/components/captura/alta-rapida-dentista.mjs';

test('CA-032 · avisa del dentista existente pese al título y los acentos',()=>{
  const dentists=[{id:'ana',display_name:'Ana López'},{id:'luis',display_name:'Luis Vera'}];
  assert.equal(nombreComparableDentista('Dra. Ana López'),'ana lopez');
  assert.equal(dentistaParecido('Dra. Ana López',dentists)?.id,'ana');
  assert.equal(dentistaParecido('Dra. Ana Lopéz',dentists)?.id,'ana');
  assert.equal(dentistaParecido('Marta Rivera',dentists),null);
});
