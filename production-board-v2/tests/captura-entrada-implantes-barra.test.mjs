// Sprint 1 de la orden (David, 2026-12-18). Datos SINTÉTICOS.
// PRO-19 c: la entrada analógica o digital se propone con lo que trae la orden y es obligatoria al enviar.
// BAR-18 a BAR-20: un trabajo de Implante con 4 implantes o más es barra; se avisa, se bloquea la aceptación y se avisa el cambio.
import test from 'node:test';
import assert from 'node:assert/strict';
import {entradaSugeridaCaptura,faltaEntradaCaptura,etiquetaEntradaCaptura,TEXTO_ENTRADA_PENDIENTE} from '../shared/captura-entrada.mjs';
import {implantesQueSonBarraCaptura,implanteRetiradoPorBarraCaptura,avisoImplantesBarraCaptura,bloqueoImplantesBarraCaptura,MINIMO_IMPLANTES_BARRA} from '../shared/captura-barras.mjs';
import {edicionSinCambios} from '../shared/captura-edicion-sin-cambios.mjs';

test('PRO-19 c: algo físico enviado propone analógica, aunque también haya escaneo',()=>{
 assert.equal(entradaSugeridaCaptura({sent_items:[{kind:'catalogo',item_code:'modelo'}],works:[]},{conEscaneo:true}),'analogica');
 assert.equal(entradaSugeridaCaptura({works:[{sent_items:[{kind:'otro',other_text:'impresión'}]}]}),'analogica');
});
test('PRO-19 c: sin nada físico, el escaneo propone digital; sin nada no se propone',()=>{
 assert.equal(entradaSugeridaCaptura({sent_items:[],works:[{sent_items:[]}]},{conEscaneo:true}),'digital');
 assert.equal(entradaSugeridaCaptura({sent_items:[],works:[]}),'');
});
test('PRO-19 c: falta la entrada solo si no hay elección ni propuesta',()=>{
 assert.deepEqual(faltaEntradaCaptura({header:{entry_mode:''},sent_items:[],works:[]}),[TEXTO_ENTRADA_PENDIENTE]);
 assert.deepEqual(faltaEntradaCaptura({header:{entry_mode:'digital'},sent_items:[],works:[]}),[]);
 assert.deepEqual(faltaEntradaCaptura({header:{entry_mode:''},sent_items:[],works:[]},{conEscaneo:true}),[]);
 assert.equal(etiquetaEntradaCaptura('analogica'),'Analógica (impresión o modelos)');
 assert.equal(etiquetaEntradaCaptura(null),null);
});
test('PRO-19 c: cambiar la entrada es un cambio; no mandarla conserva la anterior',()=>{
 const orden=e=>({header:{patient_reference:'P',requesting_dentist_id:'d',dentition:'adulta',received_at:null,entry_mode:e},tooth_states:[],sent_items:[],works:[]});
 assert.equal(edicionSinCambios(orden('analogica'),orden('digital')),false);
 assert.equal(edicionSinCambios(orden('analogica'),orden(null)),true);
 assert.equal(edicionSinCambios(orden('analogica'),orden('analogica')),true);
});

const imp=t=>({tooth:t,state:'implante'});
const trabajo=(id,category,dientes)=>({work_id:id,category,lines:[{teeth:dientes.map(tooth=>({tooth}))}]});
const estados=[imp(13),imp(15),imp(23),imp(25),imp(36)];
test('BAR-18/19: Implante con 4 implantes o más es barra, aunque toque dientes naturales; con 3 no',()=>{
 assert.equal(MINIMO_IMPLANTES_BARRA,4);
 const r=implantesQueSonBarraCaptura({works:[trabajo('a','fija',[11]),trabajo('b','implante',[13,15,21,23,25]),trabajo('c','implante',[13,15,36])],tooth_states:estados});
 assert.deepEqual(r,[{trabajo:2,implantes:4,work_id:'b'}]);
 assert.deepEqual(implantesQueSonBarraCaptura({works:[trabajo('b','barras',[13,15,23,25])],tooth_states:estados}),[]);
});
test('BAR-20: avisos al capturar y bloqueo al aceptar',()=>{
 const f={trabajo:2,implantes:4};
 assert.match(avisoImplantesBarraCaptura(f),/el laboratorio lo cambiará por un trabajo de Barras y te avisará/);
 assert.match(avisoImplantesBarraCaptura(f,{laboratorio:true}),/cámbialo por un trabajo de Barras antes de aceptar la orden/);
 assert.equal(bloqueoImplantesBarraCaptura(f),'Trabajo 2: lleva 4 implantes. Con 4 implantes o más es barra: agrega el trabajo de Barras y retira este antes de aceptar.');
});
test('BAR-20: retirar el Implante de 4 implantes con una barra vigente es cambio a barra; sin barra o con 3 implantes, no',()=>{
 const orden=works=>({works,tooth_states:estados});
 const conBarra=orden([trabajo('a','implante',[13,15,23,25]),trabajo('b','implante',[13,15]),trabajo('c','barras',[13,15,23,25])]);
 assert.equal(implanteRetiradoPorBarraCaptura(conBarra,'a'),1);
 assert.equal(implanteRetiradoPorBarraCaptura(conBarra,'b'),null);
 assert.equal(implanteRetiradoPorBarraCaptura(orden([trabajo('a','implante',[13,15,23,25]),trabajo('b','fija',[11])]),'a'),null);
});
