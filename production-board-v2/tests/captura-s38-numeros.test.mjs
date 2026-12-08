import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cuerpoCargoManualCaptura,cuerpoQuitarCargoManualCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';
import {textoMontoDescuentoInvalido,textoPorcentajeInvalido} from '../shared/captura-textos-cotizacion.mjs';
// S38-T3 · CA-222 / R-222: números estrictos; la pantalla no convierte dinero a número.
const base={contextId:'c',revision:'0',reason:' Ensayo SINTÉTICO '};
test('V-085: texto literal del monto de descuento inválido',()=>assert.equal(textoMontoDescuentoInvalido(),'Escribe el monto en pesos, con hasta 2 decimales y sin signo.'));
test('V-084: texto literal del porcentaje inválido',()=>assert.equal(textoPorcentajeInvalido(),'El porcentaje va de 0 a 100, con hasta 4 decimales.'));
test('CA-222: la pantalla envía el monto del cargo manual como cadena, sin redondear ni convertir; siempre suma (C5, 2026-12-07)',()=>{
 const cargo=cuerpoCargoManualCaptura({...base,value:' 10.005 '});
 assert.deepStrictEqual(cargo,{context_id:'c',expected_revision:'0',action:'agregar',amount:'10.005',reason:'Ensayo SINTÉTICO'});
 assert.ok(!('work_line_key' in cargo)&&!('sign' in cargo),'el cargo manual es un renglón libre: sin línea ni signo');
 assert.deepStrictEqual(cuerpoQuitarCargoManualCaptura({contextId:'c',revision:'3',entryId:'e'}),{context_id:'c',expected_revision:'3',action:'quitar',entry_id:'e'});
});
test('CA-222: cotizacion-ui.mjs no convierte a número de punto flotante',()=>{
 const fuente=readFileSync(new URL('../apps/web/src/components/captura/cotizacion-ui.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(fuente,/parseFloat|Number\(|toFixed|Math\.round|unary/);
});
