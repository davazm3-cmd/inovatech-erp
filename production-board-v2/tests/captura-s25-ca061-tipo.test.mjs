import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {NOMBRES_TIPO_CAPTURA,nombreTipoCaptura,mensajeConceptoDeOtroTipo,mensajeTipoSinConceptos,resumenDescarteTipo,mensajeConfirmarCambioTipo,validarPrincipalDeclarado} from '../shared/captura-declaraciones.mjs';
import {TIPOS_CAPTURA} from '../shared/captura-catalogo.mjs';

// S25-T1 · CA-061 · R-61 · V-073, V-078, A-09. Datos SINTÉTICOS.
let vite,page;
before(async()=>{vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});page=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});
after(async()=>vite?.close());

test('R-60: cada tipo de captura tiene su nombre y la pantalla usa la misma tabla',()=>{
 assert.deepEqual(Object.keys(NOMBRES_TIPO_CAPTURA).sort(),[...TIPOS_CAPTURA].sort());
 assert.deepEqual(Object.values(NOMBRES_TIPO_CAPTURA),['Fija','Removible','Implantes','Barras','Modelos']);// David (2026-10-29): Removible antes que Implantes.
 assert.deepEqual(page.TIPOS_EDITOR,NOMBRES_TIPO_CAPTURA);assert.equal(nombreTipoCaptura('implante'),'Implantes');
});

test('V-073 / A-09: texto literal con los nombres de tipo',()=>{
 assert.equal(mensajeConceptoDeOtroTipo('Corona SINTÉTICA','fija','removible'),'Corona SINTÉTICA es de Fija y este trabajo es de Removible. Búscalo en su tipo o cambia el tipo del trabajo.');
 const works=[{client_work_key:'w1',selected_type:'removible',catalog_item_id:'p',catalog_item_version:'1',lines:[{line_no:1,catalog_item_id:'p',catalog_item_version:'1'}]}];
 const e=validarPrincipalDeclarado(works,new Map([['p/1',{category:'fija',display_name:'Corona SINTÉTICA'}]]));
 assert.equal(e[0].codigo,'CONCEPTO_DE_OTRO_TIPO');assert.match(e[0].mensaje,/^Corona SINTÉTICA es de Fija y este trabajo es de Removible\./);
});

test('V-078: variantes [L] y [C] con el nombre del tipo',()=>{
 assert.equal(mensajeTipoSinConceptos('removible',true),'El laboratorio no tiene conceptos activos de Removible. Quien administra el catálogo puede darlos de alta en Configuración › Catálogo.');
 assert.equal(mensajeTipoSinConceptos('implante',false),'Por ahora el laboratorio no recibe pedidos de Implantes.');
});

test('V-078: la pantalla no deja guardar un trabajo cuyo tipo no tiene conceptos y el enlace apunta a una ruta de Configuración',()=>{
 const form={header:{patient_reference:'Paciente SINTÉTICO',requesting_dentist_id:'d',dentition:'adulta'},works:[{...page.nuevoTrabajoCaptura(),category:'implante'}],sent_items:[]};
 const catalog=[{id:'c1',category:'fija',definition:{display_name:'Corona SINTÉTICA'}}];
 assert.equal(page.tipoSinConceptosCaptura(catalog,'implante'),true);assert.equal(page.tipoSinConceptosCaptura(catalog,'fija'),false);assert.equal(page.tipoSinConceptosCaptura([],'implante'),false);
 const errores=page.erroresFormularioCaptura(form,catalog,{contextId:'c',customerId:'u'});
 assert.ok(errores.includes(mensajeTipoSinConceptos('implante',true)),errores.join('|'));
 assert.ok(page.erroresFormularioCaptura(form,catalog,{contextId:'c',customerId:'u',esLaboratorio:false}).includes(mensajeTipoSinConceptos('implante',false)));
 assert.equal(page.ENLACE_CATALOGO_CAPTURA,'/?modulo=configuracion&pestana=catalogos');
});

test('R-49 / R-61: la confirmación de cambio de tipo lista lo que se descarta por categoría',()=>{
 const work={catalog_item_id:'p',planned_proofs:[{},{}],lines:[{line_no:1,teeth:[{tooth:11,role:'unidad'},{tooth:12,role:'pontico'}]},{line_no:2,teeth:[{tooth:11,role:'unidad'}]}]};
 assert.deepEqual(resumenDescarteTipo(work),['el concepto principal','3 diente(s)','2 papel(es) de diente','1 extra(s)','2 prueba(s) planificada(s)']);
 assert.deepEqual(resumenDescarteTipo({catalog_item_id:'',lines:[],planned_proofs:[]}),[]);
 assert.equal(mensajeConfirmarCambioTipo(['el concepto principal','3 diente(s)'],'removible'),'Cambiar el tipo a Removible quitará de este trabajo: el concepto principal, 3 diente(s). Lo común de la orden no se toca y podrás deshacerlo antes de guardar. ¿Continuar?');
});
