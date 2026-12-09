// Consumo por UP con un solo cálculo y lista de UP incremental (LIS-30, sprint de Consumo, David 2026-12-08). Con
// ERP_CONSUMO_VERIFICAR=1 cada producción compara su lista de UP con la lectura completa y la lectura sin costos derivada
// con el cálculo directo de quien no ve costos, en la misma instantánea: una diferencia lanza y la petición falla.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,USERS} from './helpers.js';
import {estadisticasConsumoIncremental} from '../src/dominio/consumo-incremental.js';

process.env.ERP_CONSUMO_VERIFICAR='1';
const lab=config.labId;
let app,http,admin,tecnico,recepcion,conCostos,rolCostos,rolInsertado=false;
// Ninguna cuenta de la semilla lee inventario y ve costos a la vez: Almacén recibe aquí «Pagos y costos» (inventario.costos).
before(async()=>{
  app=await nuevaApp();http=cliente(app);admin=await sesion('admin');tecnico=await sesion('tecnico');recepcion=await sesion('recepcion');
  rolCostos=(await owner.query(`SELECT role_id FROM role_permissions WHERE laboratory_id=$1 AND permission='inventario.costos'
    ORDER BY role_id LIMIT 1`,[config.labId])).rows[0].role_id;
  rolInsertado=(await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [config.labId,USERS.almacen,rolCostos])).rowCount===1;
  conCostos=await sesion('almacen');
});
after(async()=>{
  delete process.env.ERP_CONSUMO_VERIFICAR;
  if(rolInsertado)await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=$3',[config.labId,USERS.almacen,rolCostos]);
  await app.close();await owner.end();
});
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const consumo=(s,filtros='')=>http.get(s,`/api/v1/inventario/consumo-up${filtros}`).then(r=>ok(r));
const delta=(a,b)=>({completas:b.completas-a.completas,incrementales:b.incrementales-a.incrementales,
  motivos:Object.fromEntries(Object.entries(b.motivos).map(([k,v])=>[k,v-(a.motivos[k]??0)]).filter(([,v])=>v>0))});
const insertarUnidad=(id,ordenId,trabajoId,{entregadaHace=null}={})=>owner.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,
    line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by,delivered_at)
  SELECT laboratory_id,$2::uuid,'consumo-inc-'||left($2::uuid::text,8),$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp(),
    CASE WHEN $5::interval IS NULL THEN 'en_flujo' ELSE 'entregada' END,CASE WHEN $5::interval IS NULL THEN 'pendiente' ELSE 'aprobada' END,
    created_by,now()-$5::interval
  FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[lab,id,ordenId,trabajoId,entregadaHace]);

test('quien ve costos y quien no comparten un cálculo; tras escrituras de UP, orden y trabajo solo se relee lo marcado',async()=>{
  const unidad=randomUUID();
  try{
    const base=await consumo(conCostos,'');
    assert.equal(base.costs.visible,true);
    // La primera lectura de estos filtros crea la base; quien no ve costos recibe la misma lectura sin costos.
    const e0=estadisticasConsumoIncremental();
    const sinCostos=await consumo(tecnico,'');
    assert.deepEqual(delta(e0,estadisticasConsumoIncremental()),{completas:0,incrementales:0,motivos:{}},'quien no ve costos no produce otra vez');
    assert.equal(sinCostos.costs.visible,false);assert.equal(sinCostos.items.length,base.items.length);
    assert.ok(sinCostos.items.every(u=>u.cost===null&&u.materials.every(m=>m.costo===null&&m.costo_retrabajo===null)));
    const orden=await capturarOrden(http,recepcion,{patient:'Consumo incremental · SINTÉTICO'});
    await insertarUnidad(unidad,orden.orderId,orden.workIds[0]);
    const e1=estadisticasConsumoIncremental();
    const alta=await consumo(admin,'');
    assert.ok(alta.items.some(u=>u.id===unidad));assert.equal(alta.items.length,base.items.length+1);
    assert.deepEqual(delta(e1,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
    // Marca de orden (folio y demanda pendiente leen order_admin) y marca de trabajo (reservas).
    await owner.query('UPDATE order_admin SET committed_due_date=current_date+21,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,orden.orderId]);
    const e2=estadisticasConsumoIncremental();
    await consumo(tecnico,'');
    assert.deepEqual(delta(e2,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
    await owner.query('UPDATE stock_reservations SET quantity=quantity WHERE laboratory_id=$1 AND work_id=$2',[lab,orden.workIds[0]]);
    await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);
    const e3=estadisticasConsumoIncremental();
    const borrada=await consumo(admin,'');
    assert.ok(!borrada.items.some(u=>u.id===unidad));
    assert.deepEqual(delta(e3,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
  }finally{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);}
});

test('una UP entregada sale de la ventana por el paso del tiempo sin marca y la lista incremental la quita',async()=>{
  const unidad=randomUUID();
  try{
    const orden=await capturarOrden(http,recepcion,{patient:'Consumo sale de la ventana · SINTÉTICO'});
    // Entregada hace 30 días menos 10 s: dentro de la ventana al tomar la base, fuera diez segundos después.
    await insertarUnidad(unidad,orden.orderId,orden.workIds[0],{entregadaHace:'30 days -10 seconds'});
    const base=await consumo(admin,'');
    assert.ok(base.items.some(u=>u.id===unidad),'dentro de la ventana al tomar la base');
    await new Promise(r=>setTimeout(r,10_500));
    const e0=estadisticasConsumoIncremental();
    const despues=await consumo(admin,'');
    assert.ok(!despues.items.some(u=>u.id===unidad),'salió de la ventana');
    assert.deepEqual(delta(e0,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
  }finally{await owner.query('DELETE FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unidad]);}
});

test('una marca global y un cambio de catálogo vuelven a la lectura completa',async()=>{
  await consumo(admin,'?estado=todas');
  await owner.query('UPDATE stations SET label=label,revision=revision+1 WHERE laboratory_id=$1 AND id=(SELECT id FROM stations WHERE laboratory_id=$1 LIMIT 1)',[lab]);
  const e0=estadisticasConsumoIncremental();
  await consumo(admin,'?estado=todas');
  assert.deepEqual(delta(e0,estadisticasConsumoIncremental()),{completas:1,incrementales:0,motivos:{marca_global:1}});
  try{
    await owner.query('ALTER TABLE production_units SET (fillfactor=100)');
    const e1=estadisticasConsumoIncremental();
    await consumo(admin,'?estado=todas');
    assert.deepEqual(delta(e1,estadisticasConsumoIncremental()),{completas:1,incrementales:0,motivos:{catalogo:1}});
  }finally{await owner.query('ALTER TABLE production_units RESET (fillfactor)');}
});

test('el corte de quien acaba de escribir (dentro de su comando, con escrituras) lee incremental y no deja base',async()=>{
  const {order_id:ordenId}=(await owner.query(`SELECT order_id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo'
    ORDER BY unit_number LIMIT 1`,[lab])).rows[0];
  await consumo(admin);
  // El admin escribe por la API (queda como autor): su corte se produce exacto dentro de su comando, sin foto de 30 s.
  const detalle=ok(await http.get(admin,`/api/v1/tablero/ordenes/${ordenId}`));
  ok(await http.post(admin,`/api/v1/tablero/ordenes/${ordenId}/datos`,{expected_revision:detalle.revision,priority:'alta',reason:'Consumo incremental · SINTÉTICO'}));
  const e0=estadisticasConsumoIncremental();
  const corte=ok(await http.post(admin,'/api/v1/inventario/consumo-up/lista/consultas',{}),201);
  assert.ok(corte.consulta_id);
  assert.deepEqual(delta(e0,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
  // La siguiente producción parte de la base anterior (la del comando no quedó) y sigue idéntica a la completa.
  await owner.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,ordenId]);
  const e1=estadisticasConsumoIncremental();
  await consumo(admin);
  assert.deepEqual(delta(e1,estadisticasConsumoIncremental()),{completas:0,incrementales:1,motivos:{}});
});
