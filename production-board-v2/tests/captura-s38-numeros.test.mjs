import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cuerpoAjusteCaptura} from '../apps/web/src/components/captura/cotizacion-ui.mjs';
import {textoMontoDescuentoInvalido,textoPorcentajeInvalido} from '../shared/captura-textos-cotizacion.mjs';
// S38-T3 · CA-222 / R-222: números estrictos; la pantalla no convierte dinero a número.
const target={work_line_key:'k',line_kind:'concepto',price_key:'unico'};
const base={contextId:'c',revision:'0',target,reasonCode:'otro',reason:' Ensayo SINTÉTICO '};
test('V-085: texto literal del monto de descuento inválido',()=>assert.equal(textoMontoDescuentoInvalido(),'Escriba el monto en pesos, con hasta 2 decimales y sin signo.'));
test('V-084: texto literal del porcentaje inválido',()=>assert.equal(textoPorcentajeInvalido(),'El porcentaje va de 0 a 100, con hasta 4 decimales.'));
test('CA-222: la pantalla envía el monto del ajuste como cadena, sin redondear ni convertir; siempre suma (C5)',()=>{
 const ajuste=cuerpoAjusteCaptura({...base,value:'10.005'});
 assert.strictEqual(ajuste.amount,'10.005');
 assert.strictEqual(ajuste.sign,'+');
 assert.strictEqual(cuerpoAjusteCaptura({...base,value:'10.005',sign:'-'}).sign,'+');
});
test('CA-222: cotizacion-ui.mjs no convierte a número de punto flotante',()=>{
 const fuente=readFileSync(new URL('../apps/web/src/components/captura/cotizacion-ui.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(fuente,/parseFloat|Number\(|toFixed|Math\.round|unary/);
});
