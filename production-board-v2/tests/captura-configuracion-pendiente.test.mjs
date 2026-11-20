import test from 'node:test';
import assert from 'node:assert/strict';
import {textoAvisoConfiguracionCaptura} from '../shared/captura-textos-configuracion.mjs';
import {textoElementosSinLista} from '../shared/captura-textos-elementos.mjs';

test('CA-005: el aviso nombra ámbitos y tipos sin lista, y dice qué bloquea cada uno',()=>{
 assert.equal(textoAvisoConfiguracionCaptura(['ordenes.duplicados'],['Fija','Removible']),
  'Antes de empezar: falta configurar la ventana de duplicados, la lista de lo que envía el dentista/clínica para Fija, Removible. Pida a quien administra la configuración que lo complete; sin eso, la captura no puede registrar ni enviar órdenes, aceptar elementos enviados de esos tipos (solo cuenta un enlace o archivo de escaneo).');
 assert.equal(textoAvisoConfiguracionCaptura(['laboratorio.calendario']),
  'Antes de empezar: falta configurar el calendario laboral. Pida a quien administra la configuración que lo complete; sin eso, la captura no puede proponer fechas.');
});

test('R-132: el aviso de lista faltante orienta al laboratorio y a la clínica',()=>{
 assert.match(textoElementosSinLista({tipo:['Fija'],laboratorio:true}),/para Fija \(Configuración › Catálogos técnicos › Lo que envía el dentista\/clínica\)\. Mientras tanto, «Otro» no se acepta/);
 assert.match(textoElementosSinLista({tipo:['Fija']}),/^El laboratorio aún no termina de configurar esta lista\./);
});
