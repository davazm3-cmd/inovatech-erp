import test from 'node:test';
import assert from 'node:assert/strict';
import {ESTADOS_ORDEN_CAPTURA,nombreEstadoOrdenCaptura} from '../shared/captura-estados.mjs';
import {GUIAS_CAPTURA,validarAyudaCaptura} from '../shared/captura-ayuda.mjs';

// CA-180: complementa captura-ca180-fuente-estados.test.mjs (conteos 6/8/16/5/34/1)
// y la suite API captura-paridad-clinica-api-70 (recorrido por comandos).
const guia=()=>structuredClone(GUIAS_CAPTURA.find(g=>g.id==='captura.estados'));

test('CA180 portal: etiquetas de la clinica para devuelta y aceptada',()=>{
 assert.equal(nombreEstadoOrdenCaptura('devuelta'),'Devuelto · corrige y reenvía');
 assert.equal(ESTADOS_ORDEN_CAPTURA.devuelta.portal,'Devuelto · corrige y reenvía');
 assert.equal(nombreEstadoOrdenCaptura('aceptada'),'Aceptado por el laboratorio');
 assert.equal(ESTADOS_ORDEN_CAPTURA.aceptada.portal,'Aceptado por el laboratorio');
});

test('CA180 ningun estado usa los nombres Aprobada ni Pendiente',()=>{
 for(const [code,names] of Object.entries(ESTADOS_ORDEN_CAPTURA))for(const label of Object.values(names))
  assert.doesNotMatch(label,/^(?:Aprobad[oa]|Pendiente)\b/i,`${code}: ${label}`);
 assert.doesNotMatch(guia().text,/«(?:Aprobad[oa]|Pendiente)[^»]*»/i);
});

test('CA180 la ayuda nombra cada estado con sus dos etiquetas y pasa la validacion',()=>{
 assert.deepEqual(validarAyudaCaptura(),[]);
 const g=guia();
 for(const names of Object.values(ESTADOS_ORDEN_CAPTURA))for(const label of Object.values(names))assert.ok(g.text.includes(`«${label}»`),label);
});

test('CA180 la validacion falla si la ayuda nombra otro estado o omite uno',()=>{
 const extra=guia();extra.text+=' Tambien existe «Aprobada».';
 assert.ok(validarAyudaCaptura({guides:[extra]}).some(e=>/Nombre de estado distinto: Aprobada/.test(e)));
 const pendiente=guia();pendiente.text=pendiente.text.replace('«Aceptado por el laboratorio»','«Pendiente»');
 const errores=validarAyudaCaptura({guides:[pendiente]});
 assert.ok(errores.some(e=>/Nombre de estado distinto: Pendiente/.test(e)));
 assert.ok(errores.some(e=>/Nombre de estado ausente: Aceptado por el laboratorio/.test(e)));
 const otro=guia();otro.state_labels.aceptada.portal='Aprobada';
 assert.ok(validarAyudaCaptura({guides:[otro]}).some(e=>/Vocabulario distinto/.test(e)));
});
