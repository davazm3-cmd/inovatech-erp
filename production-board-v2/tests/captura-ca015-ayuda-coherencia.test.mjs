import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {FILAS_AYUDA_ACCIONES_CAPTURA,GUIAS_CAPTURA} from '../shared/captura-ayuda.mjs';

const read=relative=>readFileSync(fileURLToPath(new URL(relative,import.meta.url)),'utf8');
const sources={
 spec:read('../../docs/specs/SPEC-CAPTURA-ORDEN.md'),
 revisionApi:read('../apps/api/src/modulos/captura-revision.js'),
 cancellationApi:read('../apps/api/src/modulos/captura-cancelacion.js'),
 stateApi:read('../apps/api/src/modulos/captura-estado-ui.js'),
 revisionUi:read('../apps/web/src/components/captura/RevisionOrdenPanel.jsx'),
 stateUi:read('../apps/web/src/components/captura/EstadoOrdenPanel.jsx'),
};
const apiRoute={L4:'/aceptacion',L5:'/devolucion'};
const uiButton={L4:'Aceptar pedido',L5:'Devolver con observaciones'};
const stateActions={L9:{cancelar:'Cancelar orden'},L10:{descancelar:'Descancelar orden',reabrir:'Reabrir la revisión del laboratorio',anular_devolucion:'Anular devolución'}};
const stateRoutes={cancelar:['cancelacion','cancelarOrdenCaptura'],descancelar:['descancelacion','descancelarOrdenCaptura'],reabrir:['reabrir-revision','reabrirRevisionCaptura'],anular_devolucion:['anular-devolucion','anularDevolucionCaptura']};

function erroresCoherencia(src=sources,rows=FILAS_AYUDA_ACCIONES_CAPTURA,guides=GUIAS_CAPTURA){
 const errors=[];
 for(const [id,row] of Object.entries(rows)){
  const specRow=src.spec.split('\n').find(line=>line.startsWith(`| ${id} |`));
  if(!specRow?.includes(`\`${row.permission}\``))errors.push(`${id}: SPEC ≠ permiso de ayuda`);
  const guide=guides.find(item=>item.id===row.guide);
  if(!guide?.permission_rows?.includes(id)||!guide.text.includes(`${row.label} requiere permiso para ${row.permission_label}.`))errors.push(`${id}: texto de ayuda ≠ acción/permiso`);
  if(apiRoute[id]){
   const common=src.revisionApi.slice(src.revisionApi.indexOf('const command=commandRoute'),src.revisionApi.indexOf("command('/api/v1/captura/ordenes/:id/aceptacion"));
   const route=src.revisionApi.slice(src.revisionApi.indexOf(`command('/api/v1/captura/ordenes/:id${apiRoute[id]}`),id==='L4'?src.revisionApi.indexOf("command('/api/v1/captura/ordenes/:id/devolucion"):undefined);
   if(!common.includes(`permissions:['${row.permission}']`)||!route.startsWith(`command('/api/v1/captura/ordenes/:id${apiRoute[id]}',{...common,name:`)||route.includes('permissions:'))errors.push(`${id}: guarda/ruta del servidor ≠ permiso`);
   const visible=src.revisionUi.slice(src.revisionUi.indexOf('const canReview='),src.revisionUi.indexOf('const actionable='));
   if(!visible.includes(`permissions.lab?.includes('${row.permission}')`)||!visible.includes('if(!canReview||!order?.order_id)return null')||!src.revisionUi.includes(`>${uiButton[id]}</button>`))errors.push(`${id}: acción visible ≠ permiso`);
  }else{
   const commandLoop=src.cancellationApi.slice(src.cancellationApi.indexOf('for(const[suffix,name,action]of'),src.cancellationApi.indexOf('record:async'));
   const guard=id==='L9'?`action==='cancelar'?'${row.permission}'`:`'${row.permission}'`;
   if(!commandLoop.includes(guard)||!commandLoop.includes('else if(!labScope(auth,action==='))errors.push(`${id}: guarda del servidor ≠ permiso`);
   const capability=id==='L9'?`labScope(auth,'${row.permission}')`:`const canAdmin=lab&&labScope(auth,'${row.permission}')`;
   const capabilities=src.stateApi.slice(src.stateApi.indexOf('const canAdmin='),src.stateApi.indexOf('const pendingWorks='));
   if(!capabilities.includes(capability)||!capabilities.includes('caps[action]={allowed:Boolean(permission'))errors.push(`${id}: capacidad del servidor ≠ permiso`);
   const labels=src.stateUi.slice(src.stateUi.indexOf('const LABELS='),src.stateUi.indexOf('export default function'));
   const visible=src.stateUi.slice(src.stateUi.indexOf('Object.entries(LABELS).filter'),src.stateUi.indexOf('</select></label>'));
   if(!visible.includes('data.capabilities[key]?.allowed')||Object.entries(stateActions[id]).some(([action,label])=>!commandLoop.includes(`['${stateRoutes[action][0]}','${stateRoutes[action][1]}','${action}']`)||!capabilities.includes(`'${action}'`)||!labels.includes(`${action}:'${label}'`)))errors.push(`${id}: acción visible ≠ capacidad`);
  }
 }
 return errors;
}

test('CA-015 parcial: L4/L5/L9/L10 concuerdan entre §3.4, guarda API, acción visible y ayuda publicada',()=>{
 assert.deepEqual(Object.keys(FILAS_AYUDA_ACCIONES_CAPTURA),['L4','L5','L9','L10']);
 assert.deepEqual(erroresCoherencia(),[]);
});

test('CA-015: cambiar una fila o una sola de las tres salidas rompe la coherencia',()=>{
 const revised=sources.spec.replace(/^(\| L9 \|[^\n]*)`ordenes\.cancelar`/m,'$1`ordenes.gestionar`');
 assert.ok(erroresCoherencia({...sources,spec:revised}).some(e=>e.startsWith('L9: SPEC')));
 assert.ok(erroresCoherencia({...sources,revisionApi:sources.revisionApi.replace("permissions:['ordenes.revisar']","permissions:['ordenes.gestionar']")}).some(e=>e.startsWith('L4: guarda')));
 assert.ok(erroresCoherencia({...sources,revisionApi:sources.revisionApi.replace("/aceptacion',{...common", "/aceptacion',{...other")}).some(e=>e.startsWith('L4: guarda')));
 assert.ok(erroresCoherencia({...sources,cancellationApi:sources.cancellationApi.replace("['cancelacion','cancelarOrdenCaptura','cancelar']", "['cancelacion','cancelarOrdenCaptura','otro']")}).some(e=>e.startsWith('L9: acción visible')));
 assert.ok(erroresCoherencia({...sources,stateUi:sources.stateUi.replace("cancelar:'Cancelar orden'","cancelar:'Eliminar orden'")}).some(e=>e.startsWith('L9: acción visible')));
 const guides=structuredClone(GUIAS_CAPTURA);
 guides.find(g=>g.id==='captura.estado').text=guides.find(g=>g.id==='captura.estado').text.replace('Cancelar orden requiere permiso para cancelar órdenes.','Cancelar orden requiere permiso para gestionar órdenes.');
 assert.ok(erroresCoherencia(sources,FILAS_AYUDA_ACCIONES_CAPTURA,guides).some(e=>e.startsWith('L9: texto de ayuda')));
});
