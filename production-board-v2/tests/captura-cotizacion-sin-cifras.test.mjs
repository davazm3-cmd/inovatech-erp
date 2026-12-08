import test from 'node:test';import assert from 'node:assert/strict';
import {errorCotizacionSinCifras} from '../apps/api/src/dominio/captura-cotizacion-registro.js';
import {ApiError} from '../apps/api/src/security.js';

// R-113 (David, 2026-12-07): la cotización automática se calcula para quien no ve importes y no le devuelve cifras en un error del cálculo.
const original=new ApiError(422,'DESCUENTO_MAYOR_QUE_LINEA','La línea «Corona» quedaría negativa: importe 1,100.00, trato -50.00, ajuste -900.00.');
const sin={grants:[{permission:'ordenes.revisar',scope:'laboratorio'}]};
test('sin economía ni finanzas el error del cálculo no lleva cifras y conserva el código',()=>{
 const e=errorCotizacionSinCifras(original,sin);
 assert.ok(e instanceof ApiError);assert.equal(e.status,422);assert.equal(e.code,'DESCUENTO_MAYOR_QUE_LINEA');
 assert.doesNotMatch(e.message,/\d/);assert.doesNotMatch(e.message,/Corona/);
});
test('con ordenes.economia o finanzas.leer el error original sigue como está; un error ajeno al cálculo no se toca',()=>{
 for(const permission of['ordenes.economia','finanzas.leer'])assert.equal(errorCotizacionSinCifras(original,{grants:[{permission,scope:'laboratorio'}]}),null);
 assert.equal(errorCotizacionSinCifras(new ApiError(409,'CONFIGURACION_PENDIENTE'),sin),null);
 assert.equal(errorCotizacionSinCifras(new Error('x'),sin),null);
});
