import {randomUUID} from 'node:crypto';

// Orden nativa mínima, enteramente sintética y limitada a la base desechable del arnés.
export async function ordenNativaL20L21(owner,config,user,adminUser){
 const lab=config.labId;
 const context=(await owner.query(`SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp
  ON cp.laboratory_id=oc.laboratory_id AND cp.code='CLN-001'
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL LIMIT 1`,[lab,user])).rows[0];
 if(!context)throw new Error('Sin contexto sintético de recepción');
 const dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[lab,context.customer_id])).rows[0]?.dentist_id;
 if(!dentist)throw new Error('Sin dentista sintético');
 const orderId=randomUUID(),work=randomUUID(),line=randomUUID(),item=randomUUID(),adminContext=randomUUID(),reasonCode=`s2a-l20-${randomUUID().slice(0,8)}`,c=await owner.connect();
 try{
  await c.query('BEGIN');
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,adminContext,adminUser,context.customer_id]);
  for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,adminContext,permission]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion',$3,'Cierre L20 L21 SINTÉTICO','{\"exige_orden_relacionada\":false}')",[lab,randomUUID(),reasonCode]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'servicios')",[lab,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,
   synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'L20 L21 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal',
   'l20-l21-sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[lab,item]);
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,
   customer_id,capture_context_id,submitted_context_id,capture_schema)
   VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,[lab,orderId,user,context.customer_id,context.id]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,
   requesting_dentist_id,dentition,instructions) VALUES($1,$2,1,'Paciente L20 L21 SINTÉTICO',$3,'adulta','Instrucciones L20 L21 SINTÉTICAS')`,[lab,orderId,dentist]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,orderId]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
   quantity,unit,details_schema_version,details,urgent,description) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false,'Trabajo L20 L21 SINTÉTICO')`,[lab,work,item]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,
   line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,[lab,orderId,work,line,item]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Elemento L20 L21 SINTÉTICO')",[lab,orderId]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return{orderId,contextId:context.id,adminContext,reasonCode,customerId:context.customer_id};
}
