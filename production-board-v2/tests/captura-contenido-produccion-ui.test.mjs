import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {renderToStaticMarkup} from 'react-dom/server';

test('la estación muestra la revisión clínica efectiva y avisa que existe otra futura',async()=>{
 const bundled=await build({entryPoints:['apps/web/src/components/flow/ContenidoProductivoUnidad.jsx'],
  bundle:true,platform:'node',format:'esm',write:false,jsx:'automatic'});
 const moduleUrl=`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`;
 const {default:ContenidoProductivoUnidad}=await import(moduleUrl);
 const html=renderToStaticMarkup(ContenidoProductivoUnidad({contenido:{station_label:'Cerámica SINTÉTICA',node_ordinal:2,
  effective_work_revision:'7',pending_change:true,pending_header_change:true,
  received_at:null,order_requested_due_date:null,order_instructions:'Control SINTÉTICO',
  work:{description:'Corona SINTÉTICA',instructions:'Usar guía SINTÉTICA',color_labels:[{use:'work',value:'Guía A · tono B'}],
   lines:[{line_key:'linea',line_no:1,arch:'superior',restoration_kind:'definitiva',clinical_data:{},
    teeth:[{tooth:11,role:'unidad',tooth_mark:'otro',mark_text:'Revisar forma SINTÉTICA'}]}]},
  changes:[{reason:'Motivo aprobado SINTÉTICO',effective_node:3}],
  header_changes:[{reason:'Motivo común SINTÉTICO',effective_node:3}]}}));
 for(const value of ['Contenido para esta estación','paso 2','revisión clínica 7','Corona SINTÉTICA',
  'Usar guía SINTÉTICA','Control SINTÉTICO','Guía A · tono B','Diente 11','Revisar forma SINTÉTICA',
  'cambio aprobado para un paso posterior','datos comunes de la orden','Motivo común SINTÉTICO'])assert.ok(html.includes(value),value);
 assert.equal(html.includes('monto'),false,'la lectura clínica no expone importes');
});
