import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearMotorFlujo} from '../shared/flujo/motor.js';

const context=now=>({STATIONS:[{id:'s',label:'Estación · SINTÉTICO',kind:'produccion'}],STATION_FLOW:{s:{procesoMin:60,waitBaseH:0}},
  FLOW_NOW_ISO:now,PLAZOS:{jornadaH:8,umbralRiesgoH:4},FLOW_HISTORY:[],FLOW_COSTS:{},FLOW_EVENT_LABELS:{},
  RESTRICCIONES:{},CAPACITY_FORECAST:[],FORECAST_ACCURACY:[],CONSTRAINT_ACTIONS:{},timezone:'UTC',
  finDeDia:d=>Date.parse(d+'T23:59:59Z')});
const unit=(id,status)=>({unit_id:id,code:id,order_id:'orden',work_name:'Trabajo · SINTÉTICO',quantity:'1',unit:'pieza',
  route_code:'r',route_version:1,node_ordinal:1,nodes_total:1,station_code:'s',station_kind:'produccion',line_code:'fija',
  submitted_at:'2026-10-08T09:00:00Z',created_at:'2026-10-08T09:00:00Z',entered_at:'2026-10-09T09:00:00Z',started_at:null,
  delivered_at:status==='entregada'?'2026-10-10T09:00:00Z':null,committed_due_date:'2026-10-11',status,quality_status:'aprobada',
  reworks_open:0,reworks_total:0,returns_count:0,ncs_open:0,evidence_count:0,amount_share:'123.40',revision:'1'});

test('reutiliza entregadas sin congelar ETA, espera ni SLA de las activas',()=>{
  const map=new WeakMap(),cache={get:u=>map.get(u),set:(u,p)=>map.set(u,p)};
  const data={apiUnits:[unit('cerrada','entregada'),unit('activa','en_flujo')],rutas:{'r@1':[{ordinal:1,station_code:'s',estimated_minutes:60}]}};
  const first=crearMotorFlujo({...context('2026-10-11T10:00:00Z'),unidadesEntregadas:cache}).deriveProductionUnits(data);
  const next=crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesEntregadas:cache}).deriveProductionUnits(data);
  const canonical=crearMotorFlujo(context('2026-10-12T10:00:00Z')).deriveProductionUnits(data);
  assert.strictEqual(next[0],first[0]);assert.deepEqual(next,canonical);
  assert.notEqual(next[1].etaTs,first[1].etaTs);assert.notEqual(next[1].waitingHours,first[1].waitingHours);
  assert.notEqual(next[1].sla,first[1].sla);
  const corrected={...data,apiUnits:[{...data.apiUnits[0],amount_share:'234.50'},data.apiUnits[1]]};
  const changed=crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesEntregadas:cache}).deriveProductionUnits(corrected);
  assert.equal(changed[0].monto,'234.50');assert.notStrictEqual(changed[0],first[0]);
});

test('la reutilización de pendientes actualiza su antigüedad y respeta una corrección',()=>{
  const map=new WeakMap(),cache={get:u=>map.get(u),set:(u,p)=>map.set(u,p)};
  const data={pending:[{order_id:'orden',folio:'ORD-SINTETICA',position:1,work_name:'Trabajo',catalog_item_id:'cat',
    submitted_at:'2026-10-08T09:00:00Z',committed_due_date:'2026-10-11',priority:'normal',review_status:'en_revision'}],
    rutas:{'r@1':[{ordinal:1,station_code:'s',estimated_minutes:60}]},routing:{cat:{key:'r@1',line_code:'fija'}}};
  const first=crearMotorFlujo({...context('2026-10-11T10:00:00Z'),unidadesPendientes:cache}).deriveProductionUnits(data);
  const next=crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesPendientes:cache}).deriveProductionUnits(data);
  assert.notEqual(next[0].flowAgeDays,first[0].flowAgeDays);
  assert.deepEqual(next,crearMotorFlujo(context('2026-10-12T10:00:00Z')).deriveProductionUnits(data));
  const corrected={...data,pending:[{...data.pending[0],priority:'urgente'}]};
  assert.equal(crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesPendientes:cache}).deriveProductionUnits(corrected)[0].priority,'urgente');
});

test('las activas reutilizan solo datos estáticos y recalculan minutos, eficiencia, espera, ETA y SLA',()=>{
  const map=new WeakMap(),cache={get:u=>map.get(u),set:(u,p)=>map.set(u,p)};
  const data={apiUnits:[{...unit('en-proceso','en_flujo'),started_at:'2026-10-11T09:00:00Z'},unit('en-cola','en_flujo')],
    rutas:{'r@1':[{ordinal:1,station_code:'s',estimated_minutes:60.5}]}};
  const first=crearMotorFlujo({...context('2026-10-11T09:15:00Z'),unidadesActivas:cache}).deriveProductionUnits(data);
  assert.ok(map.has(data.apiUnits[0]),'debe guardar la preparación estática de la activa');
  const next=crearMotorFlujo({...context('2026-10-11T09:30:00Z'),unidadesActivas:cache}).deriveProductionUnits(data);
  assert.deepEqual(next,crearMotorFlujo(context('2026-10-11T09:30:00Z')).deriveProductionUnits(data));
  assert.notEqual(next[0].capacidadConsumidaMin,first[0].capacidadConsumidaMin);
  assert.notEqual(next[0].flowEfficiency,first[0].flowEfficiency);
  assert.notEqual(next[1].waitingHours,first[1].waitingHours);
  const late=crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesActivas:cache}).deriveProductionUnits(data);
  assert.deepEqual(late,crearMotorFlujo(context('2026-10-12T10:00:00Z')).deriveProductionUnits(data));
  assert.notEqual(late[0].sla,first[0].sla);
  const corrected={...data,apiUnits:[{...data.apiUnits[0],priority:'urgente',amount_share:'234.50'},data.apiUnits[1]]};
  const changed=crearMotorFlujo({...context('2026-10-12T10:00:00Z'),unidadesActivas:cache}).deriveProductionUnits(corrected);
  assert.equal(changed[0].priority,'urgente');assert.equal(changed[0].monto,'234.50');
});
