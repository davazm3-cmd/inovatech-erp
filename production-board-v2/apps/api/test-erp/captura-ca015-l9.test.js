// Candidato CA-015/016 L9. Al integrar bajo apps/api/test-erp, cambiar la ruta absoluta de helpers por './helpers.js'.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,recepcion,coordinacion,orderId,contexts;
before(async()=>{
  app=await nuevaApp({dispatcher:false});http=cliente(app);
  [recepcion,coordinacion]=await Promise.all([sesion('recepcion'),sesion('coordinador')]);
  const c=await owner.connect();
  try{
    await c.query('BEGIN');
    const lab=config.labId;
    const source=(await c.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
      JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
      WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1`,[lab])).rows[0];
    assert.ok(source,'Clínica y dentista sintéticos requeridos');
    contexts={recepcion:randomUUID(),coordinacion:randomUUID()};orderId=randomUUID();
    for(const [role,id] of Object.entries(contexts)){
      await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)
        VALUES($1,$2,$3,'lab_staff',$4,'reception')`,[lab,id,USERS[role==='coordinacion'?'coordinador':'recepcion'],source.customer_id]);
      for(const permission of ['orders.read','orders.create'])await c.query(
        'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,id,permission]);
    }
    const item=randomUUID(),work=randomUUID(),line=randomUUID();
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,
      customer_id,capture_context_id,submitted_context_id,capture_schema)
      VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,
      [lab,orderId,USERS.recepcion,source.customer_id,contexts.recepcion]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,
      requesting_dentist_id,dentition) VALUES($1,$2,1,'L9 SINTÉTICA',$3,'adulta')`,[lab,orderId,source.dentist_id]);
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[lab,item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,
      synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
      VALUES($1,$2,1,'Servicio L9 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal',
      'servicio-l9-sintetico','cantidad','no_aplica','no_aplica',0)`,[lab,item]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,orderId]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
      quantity,unit,details_schema_version,details)
      VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}')`,[lab,work,item]);
    await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,
      line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,
      [lab,orderId,work,line,item]);
    await c.query(`INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)
      VALUES($1,$2,1,1,'otro','Otro','Modelo L9 SINTÉTICO')`,[lab,orderId]);
    await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)
      VALUES($1,$2,'motivos_cancelacion','l9-sintetico','L9 SINTÉTICO',$3)
      ON CONFLICT(laboratory_id,catalog_key,code) DO NOTHING`,
      [lab,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);
    await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
});
after(async()=>{await app?.close();await owner.end();});

const state=role=>http.raw(role==='recepcion'?recepcion:coordinacion,{
  url:`/api/v1/captura/ordenes/${orderId}/estado`,
  headers:{'x-order-context':contexts[role]}
});
const payload=async role=>({context_id:contexts[role],expected_revision:(await owner.query(
  'SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',
  [config.labId,orderId])).rows[0].revision,reason_code:'l9-sintetico',reason_text:'Motivo L9 SINTÉTICO'});

test('CA-015/016 L9 (Recepción cancela desde 2026-12-08, ACC-01): Recepción y Coordinación ven Cancelar; el estado, no el permiso, decide',async()=>{
  const beforeReception=await state('recepcion'),beforeCoordinator=await state('coordinacion');
  assert.equal(beforeReception.status,200,JSON.stringify(beforeReception.body));
  assert.equal(beforeCoordinator.status,200,JSON.stringify(beforeCoordinator.body));
  assert.equal(beforeReception.body.capabilities.cancelar.allowed,true);
  assert.equal(beforeCoordinator.body.capabilities.cancelar.allowed,true);
  assert.equal((await owner.query('SELECT cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId,orderId])).rows[0].cancelled_at,null);
  const allowed=await http.post(coordinacion,`/api/v1/captura/ordenes/${orderId}/cancelacion`,await payload('coordinacion'));
  assert.equal(allowed.status,200,JSON.stringify(allowed.body));
  assert.ok((await owner.query('SELECT cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId,orderId])).rows[0].cancelled_at);
  // Recepción está autorizada: ya cancelada, el rechazo es de estado (409), no de permiso (403).
  const again=await http.post(recepcion,`/api/v1/captura/ordenes/${orderId}/cancelacion`,await payload('recepcion'));
  assert.equal(again.status,409,JSON.stringify(again.body));assert.equal(again.body.code,'ORDEN_CANCELADA');
});
