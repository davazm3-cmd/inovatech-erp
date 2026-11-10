import test from 'node:test';
import assert from 'node:assert/strict';
import {dentistaParecido,nombreComparableDentista,palabraDeBusqueda} from '../apps/web/src/components/captura/alta-rapida-dentista.mjs';

test('CA-032 · avisa del dentista existente pese al título y los acentos',()=>{
  const dentists=[{id:'ana',display_name:'Ana López'},{id:'luis',display_name:'Luis Vera'}];
  assert.equal(nombreComparableDentista('Dra. Ana López'),'ana lopez');
  assert.equal(dentistaParecido('Dra. Ana López',dentists)?.id,'ana');
  assert.equal(dentistaParecido('Dra. Ana Lopéz',dentists)?.id,'ana');
  assert.equal(dentistaParecido('Marta Rivera',dentists),null);
});

test('ARR-06 · el aviso de parecidos busca en el servidor con la palabra comparable más larga',()=>{
  assert.equal(palabraDeBusqueda('Dra. Ana López'),'lopez');
  assert.equal(palabraDeBusqueda('Dr. Juan Rivera Ortiz'),'rivera');
  assert.equal(palabraDeBusqueda('Al'),'');
});
