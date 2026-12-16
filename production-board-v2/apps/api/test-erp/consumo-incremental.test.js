// Consumo por UP con un solo cálculo y lista de UP incremental (LIS-30, sprint de Consumo, David 2026-12-08). Con
// ERP_CONSUMO_VERIFICAR=1 cada producción compara su lista de UP con la lectura completa y la lectura sin costos derivada
// con el cálculo directo de quien no ve costos, en la misma instantánea: una diferencia lanza y la petición falla.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,USERS} from './helpers.js';
import {estadisticasConsumoIncremental,unidadesConsumoIncrementales} from '../src/dominio/consumo-incremental.js';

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
    // Las terminadas salen a la medianoche del laboratorio (días completos): una zona cuya medianoche llega en 10 a 11 s (el
    // desfase es de segundos enteros). Entregada hace 30 días y 12 h: dentro de la ventana hasta esa medianoche. Con
    // ERP_CONSUMO_VERIFICAR=1 cada lectura se compara además con la completa.
    const {zona}=(await owner.query(`SELECT '<X>-'||to_char(interval '24 hours'-((now()+interval '10 seconds') AT TIME ZONE 'UTC')::time,'HH24:MI:SS') AS zona`)).rows[0];
    const cfg={...config,laboratoryTimezone:zona};
    const leer=async dias=>{
      const c=await owner.connect();
      try{
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return (await unidadesConsumoIncrementales(c,cfg,{parametros:[lab,'activas',dias,null,zona],proyeccionD20:false,catalogo:'fija',
          medir:(_n,sql,params)=>c.query(sql,params)})).rows;
      }finally{await c.query('ROLLBACK');c.release();}
    };
    await insertarUnidad(unidad,orden.orderId,orden.workIds[0],{entregadaHace:'30 days 12 hours'});
    const base=await leer(30);
    assert.ok(base.some(u=>u.id===unidad),'dentro de la ventana al tomar la base');
    assert.ok((await leer(0)).every(u=>['en_flujo','lista'].includes(u.status)),'con cero días no entra ninguna terminada');
    await new Promise(r=>setTimeout(r,11_500));
    const e0=estadisticasConsumoIncremental();
    const despues=await leer(30);
    assert.ok(!despues.some(u=>u.id===unidad),'salió de la ventana');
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

// Sprint 3 (materiales incrementales, migración 263): los materiales de cada trabajo sin marcas se reutilizan; un cambio en
// el material de un trabajo relee solo ese trabajo; artículos y lotes marcan global. La verificación compara cada
// producción incremental con costos contra el cálculo completo con el mismo método.
const materiales=(a,b)=>({completos:b.materiales.completos-a.materiales.completos,incrementales:b.materiales.incrementales-a.materiales.incrementales,
  trabajos_releidos:b.materiales.trabajos_releidos-a.materiales.trabajos_releidos});
test('los materiales de los trabajos sin marcas se reutilizan y una marca en una reserva relee solo su trabajo',async()=>{
  const {work_id:trabajo}=(await owner.query(`SELECT r.work_id FROM stock_reservations r
    JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.status IN ('reservada','faltante') AND pu.status='en_flujo' ORDER BY r.id LIMIT 1`,[lab])).rows[0];
  await consumo(conCostos,'?q=');
  // Las reservas no cambian de cantidad por SQL; la marca de trabajo basta para forzar la relectura de su material, y los
  // flujos de Inventarios (surtido, consumo, devolución) prueban la relectura tras cambios reales con la verificación.
  await owner.query("UPDATE stock_reservations SET quantity=quantity WHERE laboratory_id=$1 AND work_id=$2 AND status IN ('reservada','faltante')",[lab,trabajo]);
  const e0=estadisticasConsumoIncremental();
  const despues=await consumo(conCostos,'?q=');
  const d=materiales(e0,estadisticasConsumoIncremental());
  assert.equal(d.incrementales,1);assert.equal(d.completos,0);
  const trabajos=new Set(despues.items.map(u=>u.work_id)).size;
  assert.ok(d.trabajos_releidos>=1&&d.trabajos_releidos<trabajos,`releídos ${d.trabajos_releidos} de ${trabajos}`);
});

test('cambiar un artículo o un lote marca global y relee lista y materiales completos',async()=>{
  for(const sql of ['UPDATE skus SET display_name=display_name WHERE laboratory_id=$1 AND id=(SELECT id FROM skus WHERE laboratory_id=$1 ORDER BY id LIMIT 1)',
    'UPDATE stock_lots SET code=code WHERE laboratory_id=$1 AND id=(SELECT id FROM stock_lots WHERE laboratory_id=$1 ORDER BY id LIMIT 1)']){
    await consumo(conCostos,'?q=');
    await owner.query(sql,[lab]);
    const e0=estadisticasConsumoIncremental();
    await consumo(conCostos,'?q=');
    const e1=estadisticasConsumoIncremental();
    assert.deepEqual(delta(e0,e1),{completas:1,incrementales:0,motivos:{marca_global:1}},sql);
    assert.equal(materiales(e0,e1).completos,1,sql);
  }
});
