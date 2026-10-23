import test from 'node:test';
import assert from 'node:assert/strict';
import {validarCompromisoCaptura} from '../shared/captura-fechas.mjs';
import {siguienteEventoPrueba} from '../shared/captura-pruebas.mjs';
import {errorAccionAdjuntoCaptura} from '../shared/captura-adjuntos.mjs';
import {prepararCasoArchivo} from '../apps/web/src/components/captura/casosArchivoUI.mjs';
import {prepararSolicitudOrden,prepararVigenciaTrabajo} from '../apps/web/src/components/captura/cambiosOrdenFormulario.mjs';
import {cuerpoEventoPrueba} from '../apps/web/src/components/captura/captura-pruebas-operativas.mjs';

const max='😀'.repeat(500),tooLong=max+'x';
test('R-220: motivos de fecha, prueba y archivo aceptan 500 puntos de código',()=>{
 const date={hoy:'2026-01-01',received_date:'2026-01-01',propuesta:null,nueva:'2026-01-02',motivos:['otro']};
 assert.equal(validarCompromisoCaptura({...date,motivo:{code:'otro',text:max}}).motivo.text,max);
 assert.throws(()=>validarCompromisoCaptura({...date,motivo:{code:'otro',text:tooLong}}),e=>e.code==='TEXTO_DEMASIADO_LARGO');
 assert.equal(siguienteEventoPrueba({state:'enviada',revision:'1'},{kind:'requiere_ajuste',expected_revision:'1',note:max}).error,undefined);
 assert.equal(siguienteEventoPrueba({state:'enviada',revision:'1'},{kind:'requiere_ajuste',expected_revision:'1',note:tooLong}).error,'MOTIVO_REQUERIDO');
 const args={actorSide:'laboratorio',actorId:'a',uploadedBy:'a',approved:false,closed:false,action:'retirar'};
 assert.equal(errorAccionAdjuntoCaptura({...args,reason:max}),null);
 assert.equal(errorAccionAdjuntoCaptura({...args,reason:tooLong}).code,'DATOS_INVALIDOS');
});
test('R-220: casos, solicitudes y pruebas de UI conservan el texto íntegro',()=>{
 const metadata={case:{capabilities:{can_manage:true},current:{group_id:'g'}},actor:{can_request:true},order_revision:'1'};
 assert.equal(prepararCasoArchivo({orderId:'o',contextId:'c',metadata,kind:'remove',reason:max}).body.reason,max);
 assert.ok(prepararCasoArchivo({orderId:'o',contextId:'c',metadata,kind:'remove',reason:tooLong}).error);
 assert.equal(prepararSolicitudOrden({orderId:'o',contextId:'c',metadata,kind:'cambio',text:max}).body.reason,max);
 assert.ok(prepararSolicitudOrden({orderId:'o',contextId:'c',metadata,kind:'cambio',text:tooLong}).error);
 const proof={revision:'1'},opts={action:'cancelada',contextId:'c',actor:{side:'clinica'}};
 assert.equal(cuerpoEventoPrueba(proof,{...opts,note:max}).body.note,max);
 assert.match(cuerpoEventoPrueba(proof,{...opts,note:tooLong}).error,/501/);
});
test('R-220: vigencia de trabajos acepta 500 puntos de código y rechaza 501',()=>{
 const metadata={order_revision:'1',admin_revision:'1',items:[{work_id:'w',work_revision:'1',can_retire:true}],retire_reasons:[{code:'ensayo'}]};
 assert.equal(prepararVigenciaTrabajo({orderId:'o',contextId:'c',metadata,workId:'w',restore:false,reasonCode:'ensayo',text:max}).body.reason,max);
 assert.ok(prepararVigenciaTrabajo({orderId:'o',contextId:'c',metadata,workId:'w',restore:false,reasonCode:'ensayo',text:tooLong}).error);
});
