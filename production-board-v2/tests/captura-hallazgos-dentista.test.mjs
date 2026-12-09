// Hallazgos de la prueba en el portal con el rol dentista (2026-11-12): textos que veía el dentista o el laboratorio.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {queAmbitoCaptura,TEXTO_CONFIGURACION_PENDIENTE_C} from '../shared/captura-textos-configuracion.mjs';
import {requireSettingsCaptura} from '../apps/api/src/dominio/captura-configuracion.js';
const leer=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');

test('D1: sin «Doctores independientes» configurado, el dentista independiente recibe V-007 [C] y no la clave del ámbito',async()=>{
 const vacio={query:async()=>({rows:[]})};
 await assert.rejects(requireSettingsCaptura(vacio,{labId:'lab'},'clientes.independientes',{laboratorio:false}),e=>{
  assert.equal(e.status,409);assert.equal(e.code,'CONFIGURACION_PENDIENTE');assert.equal(e.message,TEXTO_CONFIGURACION_PENDIENTE_C);return true;});
 await assert.rejects(requireSettingsCaptura(vacio,{labId:'lab'},'clientes.independientes'),e=>{
  assert.match(e.message,/los doctores independientes/);assert.doesNotMatch(e.message,/clientes\.independientes/);return true;});
 assert.equal(queAmbitoCaptura('clientes.independientes'),'los doctores independientes');
 const acceso=leer('apps/api/src/customer-access.js');
 assert.match(acceso,/requireSettingsCaptura\(db,config,'clientes\.independientes',\{laboratorio:false\}\)/);
 assert.doesNotMatch(acceso,/requireSettings\(db,config,'clientes\.independientes'\)/);
});

test('D2: «Portal para doctores independientes» dice lo que aplica la Captura, no «Sin efecto todavía»',()=>{
 const linea=leer('apps/web/src/components/configuracion/estructura.js').split('\n').find(l=>l.includes("id: 'portal_independientes'"));
 assert.ok(linea);assert.doesNotMatch(linea,/pendiente:/);assert.match(linea,/aplica: 'Lo aplica la Captura/);
});

test('D5: la bandeja Por aceptar muestra el canal con nombre y filtra por los dos canales',()=>{
 const bandeja=leer('apps/web/src/pages/BandejaPorAceptarPage.jsx');
 assert.match(bandeja,/captura_laboratorio:'Captura del laboratorio'/);assert.match(bandeja,/pedido_portal:'Pedido del portal'/);
 assert.match(bandeja,/<select data-capture-id="captura\.bandeja-por-aceptar\.filtro-canal"[^\n]*?<option value="">Todos<\/option>/);
});

test('D3: «Mis órdenes» se vuelve a leer al guardar o enviar desde la Captura',()=>{
 const captura=leer('apps/web/src/pages/CapturaOrdenPage.jsx'),lista=leer('apps/web/src/components/ordenes/OrdenesAutorizadas.jsx');
 assert.equal((captura.match(/window\.dispatchEvent\(new Event\(EVENTO_ORDEN_GUARDADA\)\)/g)??[]).length,2);
 assert.match(lista,/addEventListener\(EVENTO_ORDEN_GUARDADA/);assert.match(lista,/corregir, targetCustomerId, refresco\]/);
});

// Barras no lleva terminación cervical y sus pasos se recorren (David, 2026-11-13): los avisos nombran los pasos, sin número.
test('D8/D9: los avisos nombran los pasos de envío y archivo y los cuatro tipos de trabajo',()=>{
 assert.match(leer('apps/web/src/pages/CapturaOrdenPage.jsx'),/Opcional: marca «Lo que envía el dentista\/clínica» o agrega un escaneo o archivo en «Subir archivo»\./);
 assert.match(leer('apps/web/src/components/captura/TrabajoCapturaSimple.jsx'),/Elige Fija, Removible, Implante o Barras para habilitar los pasos siguientes\./);
});
