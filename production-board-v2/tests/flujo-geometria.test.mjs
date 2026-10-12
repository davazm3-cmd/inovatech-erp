import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearMotorFlujo} from '../shared/flujo/motor.js';

// Misma costura y datos sintéticos de flujo-entregadas-cache; sin DB ni módulos
// del laboratorio externo.
const context=(now,flags=0)=>({STATIONS:[{id:'s',label:'Estación · SINTÉTICO',kind:'produccion'},{id:'t',label:'Calidad',kind:'calidad'}],
 STATION_FLOW:{s:{procesoMin:60,waitBaseH:0,capacityUnitsDay:100,processedToday:3},t:{procesoMin:30,waitBaseH:2,capacityUnitsDay:50}},
 FLOW_NOW_ISO:now,PLAZOS:{jornadaH:8,umbralRiesgoH:4,diasHabiles:5},FLOW_HISTORY:[],FLOW_EVENT_LABELS:{},
 FLOW_COSTS:flags&2?{disponible:true,costoDemoraPorPUDia:8,costoHoraEsperaWIP:3,margenPromedioPU:10,costoRetrabajoPU:2,costoHoraRestriccion:4}:{disponible:false},
 RESTRICCIONES:{},CAPACITY_FORECAST:[],FORECAST_ACCURACY:[],FORECAST_ESTADO:flags&16?'ok':'sin_permiso',CONSTRAINT_ACTIONS:{},
 timezone:'UTC',finDeDia:d=>Date.parse(d+'T23:59:59Z')});
const unit=(id,status,ordinal)=>({unit_id:id,code:id,order_id:'orden',work_name:'Trabajo · SINTÉTICO',quantity:'1',unit:'pieza',
 route_code:'r',route_version:1,node_ordinal:ordinal,nodes_total:3,station_code:ordinal===2?'t':'s',station_kind:ordinal===2?'calidad':'produccion',line_code:'fija',
 submitted_at:'2026-10-08T09:00:00Z',created_at:'2026-10-08T09:00:00Z',entered_at:'2026-10-09T09:00:00Z',started_at:id.endsWith('0')?'2026-10-11T09:00:00Z':null,
 delivered_at:status==='entregada'?'2026-10-10T09:00:00Z':null,committed_due_date:'2026-10-11',priority:'normal',status,quality_status:'aprobada',
 reworks_open:0,reworks_total:0,returns_count:0,ncs_open:0,evidence_count:0,amount_share:'123.40',revision:'1'});
const data=(flags=0,incomplete=false)=>({apiUnits:Array.from({length:24},(_,i)=>({...unit(`up${i}`,['entregada','en_flujo','lista','cancelada'][i%4],i%3+1),
 amount_share:flags&1?'123.40':undefined,ncs_open:flags&4?1:0})),
 rutas:{'r@1':incomplete?[{ordinal:1,station_code:'s',estimated_minutes:null}]:[
 {ordinal:1,station_code:'s',estimated_minutes:60.5},{ordinal:2,station_code:'t',estimated_minutes:null},{ordinal:3,station_code:'sin_configuracion',estimated_minutes:null}]},
 ordersById:flags&8?{orden:{id:'orden',patient:'Paciente · SINTÉTICO'}}:{},
 ncsPorUnidad:flags&4?{up1:[{code:'NC-SINTETICA'}]}:{},ncsAbiertas:flags&4?[{code:'NC-SINTETICA',unit_id:'up1'}]:[],
 pending:[{order_id:'orden',folio:'ORD-SINTETICA',position:1,work_name:'Trabajo',catalog_item_id:'cat',submitted_at:'2026-10-08T09:00:00Z',
 committed_due_date:'2026-10-11',priority:'normal',review_status:'en_revision'}],routing:{cat:{key:'r@1',line_code:'fija'}}});

test('la geometría no comparte arrays públicos ni conserva rutas/configuración entre llamadas',()=>{
 const ctx=context('2026-10-11T09:15:00Z'),input=data(),motor=crearMotorFlujo(ctx);
 const units=motor.deriveProductionUnits(input);
 assert.notStrictEqual(units[0].ruta,units[3].ruta);
 assert.notStrictEqual(units[0].destajo.estacionesRecorridas,units[3].destajo.estacionesRecorridas);
 const expected=[...units[3].ruta];units[0].ruta.push('MUTADO');assert.deepEqual(units[3].ruta,expected);
 units[0].destajo.estacionesRecorridas.push('MUTADO');assert.ok(!units[3].destajo.estacionesRecorridas.includes('MUTADO'));
 input.rutas['r@1'][0].estimated_minutes=75;ctx.STATION_FLOW.t.waitBaseH=4;
 const next=motor.deriveProductionUnits(input);
 assert.equal(units[1].capacidadConsumidaMin,61);
 assert.equal(next[1].capacidadConsumidaMin,75);
 assert.equal(units[1].flowEfficiency,4);
 assert.equal(next[1].flowEfficiency,5);
 assert.equal(next[1].etaTs-units[1].etaTs,2*3600*1000);
});
