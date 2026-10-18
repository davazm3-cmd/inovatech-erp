import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

test('S2-A L16: exportar exige permiso propio y excluye portal aun con concesión interna',async()=>{
 const lab=config.labId,ref=(await owner.query('SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1',[lab])).rows[0];
 const order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID(),context=randomUUID();
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,context,USERS.admin,ref.customer_id]);
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[lab,context]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,'L16 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','l16 sintetico','pieza','no_aplica','definitiva',0)",[lab,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante) VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
  await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')",[lab,order,USERS.admin,ref.customer_id,context]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'Paciente L16 SINTÉTICO',$3,'adulta')",[lab,order,ref.dentist_id]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
  await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)",[lab,work,item]);
  await c.query("INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch) VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')",[lab,order,work,line,item]);
  await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo L16 SINTÉTICO')",[lab,order]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const app=await nuevaApp({dispatcher:false});
 try{
  const http=cliente(app),admin=await sesion('admin'),url=`/api/v1/captura/ordenes/${order}/exocad/exportar`;
  const body={context_id:context,expected_revision:'1',work_ids:[work]};
  const exports=async()=>(await owner.query('SELECT count(*)::int n FROM order_exports WHERE laboratory_id=$1 AND order_id=$2',[lab,order])).rows[0].n;
  const detail=await http.raw(admin,{url:`/api/v1/captura/ordenes/${order}`,headers:{'x-order-context':context}});
  assert.equal(detail.status,200,JSON.stringify(detail.body));
  await owner.query("DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1 AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2 AND rp.permission='ordenes.exportar'",[lab,USERS.admin]);
  await owner.query("DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='ordenes.exportar'",[lab,USERS.admin]);
  let r=await http.post(admin,url,body);
  assert.equal(r.status,403,JSON.stringify(r.body));assert.ok(!('export_id' in r.body));assert.equal(await exports(),0);
  const grant=randomUUID();
  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,'ordenes.exportar','laboratorio')",[grant,lab,USERS.admin]);
  r=await http.post(admin,url,body);
  assert.deepEqual([r.status,r.body.code],[409,'ESTADO_NO_PERMITE'],'con permiso llega al control de estado');
  assert.equal(await exports(),0);
  await owner.query('DELETE FROM user_grants WHERE id=$1',[grant]);
  r=await http.post(admin,url,body);
  assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(await exports(),0);
  const portalUser=randomUUID(),portalContext=randomUUID();
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Portal L16 SINTÉTICO')",[lab,portalUser]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[lab,portalContext,portalUser,ref.customer_id]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[lab,portalContext]);
  for(const permission of ['ordenes.leer','ordenes.exportar'])await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,'laboratorio')",[randomUUID(),lab,portalUser,permission]);
  const portal=await sesion(portalUser);
  r=await http.post(portal,url,{...body,context_id:portalContext});
  assert.equal(r.status,403,JSON.stringify(r.body));assert.ok(!('export_id' in r.body));assert.equal(await exports(),0);
 }finally{await app.close();await owner.end();}
});
