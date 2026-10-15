import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

// Un comando que deja marca anuncia antes del COMMIT y confirma después; uno exento (corte de lectura) no; una repetición
// idempotente no escribe y no avisa; un rechazo terminal también deja marca y avisa. (El caso «revertida cancela» se
// cubre en tests/cambios.test.mjs: exige provocar un error no terminal dentro del negocio.)
test('el emisor de cambios sigue a los comandos: confirmado, rechazado, exento, repetido y revertido',async()=>{
  const app=await nuevaApp(),http=cliente(app),recepcion=await sesion('recepcion'),admin=await sesion('admin');
  const eventos=[];
  const baja=app.cambios.suscribir({anunciar:()=>eventos.push('anunciar'),confirmar:()=>eventos.push('confirmar'),cancelar:()=>eventos.push('cancelar')});
  try{
    const created=await capturarOrden(http,recepcion,{patient:'Emisor de cambios · SINTÉTICO'});
    assert.deepEqual(eventos,['anunciar','confirmar'],'captura confirmada');
    eventos.length=0;
    const corte=await http.post(admin,'/api/v1/produccion/tablero/consultas',{});
    assert.equal(corte.status,201);
    assert.deepEqual(eventos,[],'un corte de lectura no deja marca ni avisa');
    const detalle=await http.get(admin,`/api/v1/tablero/ordenes/${created.orderId}`);
    const rechazo=await http.post(admin,`/api/v1/tablero/ordenes/${created.orderId}/cancelacion`,{expected_revision:String(Number(detalle.body.revision)+5),reason:'Revisión equivocada · SINTÉTICO'});
    assert.equal(rechazo.status,409);
    assert.deepEqual(eventos,['anunciar','confirmar'],'un rechazo terminal se persiste y deja marca');
    eventos.length=0;
    const repetida=await http.post(admin,`/api/v1/tablero/ordenes/${created.orderId}/cancelacion`,{expected_revision:String(Number(detalle.body.revision)+5),reason:'Revisión equivocada · SINTÉTICO'},{key:rechazo.key});
    assert.equal(repetida.status,409);
    assert.deepEqual(eventos,[],'la repetición reproduce el resultado sin escribir');
    assert.equal(app.cambios.suscriptores,1,'el emisor expuesto es el que reciben los comandos');
  }finally{baja();await app.close();}
});
