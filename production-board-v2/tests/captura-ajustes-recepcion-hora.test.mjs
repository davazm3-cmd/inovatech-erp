import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

// Ajustes administrativos (S2-A L7/L8): el campo «Fecha de recepción» es <input type="datetime-local">, en hora local. Antes se
// llenaba con la hora UTC y al guardar se reenviaba como local: la recepción se corría 6 h y de noche quedaba en el futuro.
let vite,aHoraLocal,recepcionAEnviar;const tz=process.env.TZ;
before(async()=>{
 process.env.TZ='America/Mexico_City';
 vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 ({aHoraLocal,recepcionAEnviar}=await vite.ssrLoadModule('/src/components/captura/AjustesAdministrativosPanel.jsx'));
});
after(async()=>{await vite?.close();if(tz===undefined)delete process.env.TZ;else process.env.TZ=tz;});

test('recepción de las 22:59 locales se muestra el mismo día y no se corre al guardar sin tocarla',()=>{
 const original='2026-10-20T04:59:31.000Z'; // 19 oct 22:59:31 en Ciudad de México
 assert.equal(aHoraLocal(original),'2026-10-19T22:59');
 assert.equal(recepcionAEnviar(aHoraLocal(original),original),original);
});

test('recepción cambiada a mano se envía como hora local; vacía, nula',()=>{
 assert.equal(recepcionAEnviar('2026-10-18T09:15','2026-10-20T04:59:31.000Z'),'2026-10-18T15:15:00.000Z');
 assert.equal(recepcionAEnviar('',null),null);
 assert.equal(aHoraLocal(null),'');
});
