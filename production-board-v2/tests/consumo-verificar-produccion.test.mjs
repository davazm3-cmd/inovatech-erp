// ERP_CONSUMO_VERIFICAR (LIS-30, Consumo incremental) es solo de pruebas: con APP_ENV=produccion se ignora, porque cada
// producción leería dos o tres veces y una diferencia daría 503 a todos los lectores (STRIDE, fila D).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verificarConsumo} from '../apps/api/src/dominio/consumo-incremental.js';

test('la verificación de Consumo se ignora en producción y vale fuera de ella',()=>{
  const previo={v:process.env.ERP_CONSUMO_VERIFICAR,e:process.env.APP_ENV};
  try{
    process.env.ERP_CONSUMO_VERIFICAR='1';
    process.env.APP_ENV='produccion';assert.equal(verificarConsumo(),false);
    process.env.APP_ENV='desarrollo';assert.equal(verificarConsumo(),true);
    delete process.env.ERP_CONSUMO_VERIFICAR;assert.equal(verificarConsumo(),false);
  }finally{
    for(const [k,v] of [['ERP_CONSUMO_VERIFICAR',previo.v],['APP_ENV',previo.e]])if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
});
