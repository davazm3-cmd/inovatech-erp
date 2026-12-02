import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {authFor} from '../src/security.js';
import {contexto,saludDato} from '../src/dominio/inteligencia.js';
import {crearCacheSalud,incluyeInstantanea,incluyeDatos} from '../src/dominio/salud-cache.js';
import {poolRuntime} from '../src/conexiones.js';

let app, http, admin;
const inserted=Array.from({length:10},()=>randomUUID());
before(async () => {
  await exigirBaseDePrueba(owner,config.db.database);
  app=await nuevaApp();http=cliente(app);admin=await sesion('admin');
  const c=await owner.connect();
  try {
    // Anomalías explícitas para Salud: solamente en la base marcada del arnés.
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query(`WITH primeras AS (SELECT pu.id,pu.station_id,pu.node_ordinal,coalesce(max(e.seq),0) AS ultima
      FROM production_units pu LEFT JOIN production_unit_events e ON (e.laboratory_id,e.unit_id)=(pu.laboratory_id,pu.id)
      WHERE pu.laboratory_id=$1 GROUP BY pu.laboratory_id,pu.id ORDER BY pu.id LIMIT 2),
      unidad AS (SELECT p.*,row_number() OVER(ORDER BY p.id) AS n FROM primeras p)
      INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,from_node,from_station_id,actor_id,at,data)
      SELECT $1,x.id,u.id,u.ultima+x.n,'salida',u.node_ordinal,CASE WHEN x.n=10 THEN NULL ELSE u.station_id END,$3,
        clock_timestamp()+x.n*interval '1 second',CASE x.n WHEN 7 THEN '{"origen":"adelanto"}'::jsonb
          WHEN 8 THEN '{"origen":"correccion_ubicacion"}'::jsonb WHEN 9 THEN '{"omitidos":[]}'::jsonb ELSE '{}'::jsonb END
        FROM unidad u,unnest($2::uuid[]) WITH ORDINALITY x(id,n) WHERE u.n=1+(x.n-1)%2`,[config.labId,inserted,admin.user]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async () => {
  await app?.close();const c=await owner.connect();
  try {
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query('DELETE FROM production_unit_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,inserted]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await owner.end();}
});

test('Salud cuenta todos los pasos incompletos y muestra como máximo cinco ejemplos válidos', async () => {
  const eventos=(await owner.query(`SELECT e.at,pu.code||' · '||s.label AS ref,e.technician_staff_id,
    public.origen_sin_destajo(e.data) AS origen,pp.id IS NOT NULL AS participacion
    FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
    LEFT JOIN piecework_participations pp ON (pp.laboratory_id,pp.source_event_id)=(e.laboratory_id,e.id)
    WHERE e.laboratory_id=$1 AND e.type='salida' ORDER BY e.at DESC,e.id DESC`,[config.labId])).rows;
  const result=await http.get(admin,'/api/v1/inteligencia/salud');
  assert.equal(result.status,200,JSON.stringify(result.body));
  for(const [id,esperados] of [
    ['salidas_sin_tecnico',eventos.filter(e=>e.technician_staff_id===null)],
    ['salidas_sin_participacion',eventos.filter(e=>e.origen===null&&!e.participacion)],
  ]) {
    assert.ok(esperados.length>5,`${id}: fixture con más de cinco registros`);
    const row=result.body.brechas.find(x=>x.id===id);
    assert.equal(row.conteo,esperados.length);
    assert.equal(row.ejemplos.length,5);
    assert.deepEqual(row.ejemplos,esperados.slice(0,5).map(e=>e.ref));
  }
  assert.ok(!JSON.stringify(result.body).includes('conteoSql'),'la consulta interna no sale en la respuesta');
  // La cobertura incluye salidas sin estación y visitas omitidas; la brecha de Destajo
  // conserva las excepciones del origen. El oráculo usa búsquedas por evento.
  const cobertura=(await owner.query(`SELECT count(*)::int AS den,
    count(*) FILTER (WHERE e.technician_staff_id IS NOT NULL)::int AS tecnico,
    count(*) FILTER (WHERE (SELECT max(i.seq) FROM production_unit_events i WHERE i.laboratory_id=e.laboratory_id AND i.unit_id=e.unit_id AND i.type='inicio' AND i.seq<e.seq)
      >coalesce((SELECT max(i.seq) FROM production_unit_events i WHERE i.laboratory_id=e.laboratory_id AND i.unit_id=e.unit_id AND i.type='entrada' AND i.seq<e.seq),0))::int AS inicio,
    count(*) FILTER (WHERE EXISTS(SELECT 1 FROM piecework_participations p
      WHERE (p.laboratory_id,p.source_event_id)=(e.laboratory_id,e.id)))::int AS participacion
    FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='salida'`,[config.labId])).rows[0];
  for(const [id,key] of [['pasos_tecnico','tecnico'],['destajo_participacion','participacion'],['pasos_inicio','inicio']]) {
    const cb=result.body.coberturas.find(x=>x.id===id);
    assert.deepEqual({num:cb.num,den:cb.den},{num:cobertura[key],den:cobertura.den});
  }
});

test('el origen sin Destajo conserva su precedencia y admite datos sin marca',async()=>{
  const casos=[null,{}, {origen:'adelanto'}, {origen:'correccion_ubicacion'}, {origen:'otro'},
    {omitidos:[]}, {omitidos:null}, {origen:'correccion_ubicacion',omitidos:[]}, {origen:'otro',omitidos:[]}];
  const rows=(await owner.query('SELECT public.origen_sin_destajo(x::jsonb) AS origen FROM unnest($1::text[]) WITH ORDINALITY t(x,n) ORDER BY n',
    [casos.map(x=>x===null?null:JSON.stringify(x))])).rows;
  assert.deepEqual(rows.map(x=>x.origen),[null,null,'adelanto','correccion_ubicacion',null,'adelanto','adelanto','correccion_ubicacion','adelanto']);
});

// Lectura exacta («Actualizar», P7 frescura): estas pruebas verifican el control MVCC de cada cálculo, no la foto de 15 min.
const salud=async()=>{const r=await http.get(admin,'/api/v1/inteligencia/salud?actualizar=1');assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const sinTecnico=r=>r.brechas.find(x=>x.id==='salidas_sin_tecnico').conteo;
const tecnico=async()=>(await owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 ORDER BY id LIMIT 1',[config.labId])).rows[0].id;
async function cambiarTecnico(c,id,staff){
  await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE production_unit_events SET technician_staff_id=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,staff]);
}
async function restaurar(ids){
  const c=await owner.connect();try{await c.query('BEGIN');for(const id of ids)await cambiarTecnico(c,id,null);await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

test('Salud reutiliza datos sin cambios sin recorrer las tablas costosas',async()=>{
  const antes=await salud(),c=await owner.connect();let timer;
  try{
    await c.query('BEGIN');await c.query('LOCK TABLE inventory_consumptions IN ACCESS EXCLUSIVE MODE');
    const r=await Promise.race([salud(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Salud volvió a consultar la tabla bloqueada')),1500);})]);
    for(const key of ['coberturas','conflictos','brechas'])assert.deepEqual(r[key],antes[key]);
  }finally{clearTimeout(timer);await c.query('ROLLBACK');c.release();}
});

test('Salud ignora cambios sin commit y detecta commits fuera del orden de sus identificadores',async()=>{
  const base=sinTecnico(await salud()),staff=await tecnico(),a=await owner.connect(),b=await owner.connect();
  try{
    await a.query('BEGIN');await cambiarTecnico(a,inserted[0],staff);
    assert.equal(sinTecnico(await salud()),base,'no filtra un cambio aún sin commit');
    await b.query('BEGIN');await cambiarTecnico(b,inserted[1],staff);await b.query('COMMIT');
    assert.equal(sinTecnico(await salud()),base-1,'ve el segundo escritor confirmado');
    const marcas=async()=>(await owner.query("SELECT count(*)::int AS n,max(split_part(id,':',2)::numeric)::text AS max FROM health_changes WHERE laboratory_id=$1",[config.labId])).rows[0];
    const segundo=await marcas();
    await a.query('COMMIT');
    const primero=await marcas();assert.equal(primero.n,segundo.n+1);assert.equal(primero.max,segundo.max,'max(xid) no detectaría este commit');
    assert.equal(sinTecnico(await salud()),base-2,'detecta el commit posterior del xid anterior');
    await a.query('BEGIN');await cambiarTecnico(a,inserted[2],staff);await a.query('ROLLBACK');
    assert.equal(sinTecnico(await salud()),base-2,'rollback no deja un resultado incorrecto');
  }finally{await a.query('ROLLBACK');await b.query('ROLLBACK');a.release();b.release();await restaurar(inserted.slice(0,3));}
});

test('Salud calcula sin reutilizar si un origen pierde el disparador de invalidación',async()=>{
  const base=sinTecnico(await salud()),staff=await tecnico(),c=await owner.connect();
  try{
    // Simular una alteración administrativa, solo en el arnés. El contador no
    // cambia: la cobertura del catálogo debe impedir servir el resultado viejo.
    await c.query('ALTER TABLE production_unit_events DISABLE TRIGGER health_record_change');
    await c.query('BEGIN');await cambiarTecnico(c,inserted[0],staff);await c.query('COMMIT');
    assert.equal(sinTecnico(await salud()),base-1);
  }finally{
    await c.query('ROLLBACK');await c.query('ALTER TABLE production_unit_events ENABLE ALWAYS TRIGGER health_record_change');
    c.release();await restaurar([inserted[0]]);
  }
});

// La 249 deja `health_changes` con RLS y su política `rls_laboratorio`; las pruebas que la quitan la reponen igual que la crea la migración.
const restaurarPoliticaSalud=async c=>{
  await c.query('DROP POLICY IF EXISTS rls_laboratorio ON health_changes');
  await c.query(`CREATE POLICY rls_laboratorio ON health_changes AS PERMISSIVE FOR ALL TO innovatech_api
    USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())`);
};

test('Salud no reutiliza si las marcas dejan de ser visibles al runtime',async()=>{
  const base=sinTecnico(await salud()),staff=await tecnico(),c=await owner.connect();
  try{
    // Una política administrativa no debe convertir la ausencia de marcas
    // visibles en una falsa prueba de que no cambiaron los datos. Desde la 249 `health_changes` ya trae RLS y su política
    // `rls_laboratorio`: se quita la política (RLS sin política: el runtime no ve ninguna marca).
    await c.query('DROP POLICY rls_laboratorio ON health_changes');
    await c.query('BEGIN');await cambiarTecnico(c,inserted[0],staff);await c.query('COMMIT');
    assert.equal(sinTecnico(await salud()),base-1);
  }finally{
    await c.query('ROLLBACK');await restaurarPoliticaSalud(c);
    c.release();await restaurar([inserted[0]]);
  }
});

test('RLS encendido con política por laboratorio no cuenta como hallazgo: Salud sigue reutilizando',async()=>{
  // DV-1130-04 y DV-1201-05: la guarda de la 088 `NOT relrowsecurity` quedó superada (migración 242). Una tabla vigilada y la
  // de marcas con RLS y política por laboratorio (la sesión del pool de la API lleva el laboratorio, etapa 1) siguen válidas.
  // Desde la 247 `production_unit_events` y desde la 249 `health_changes` ya traen RLS y su política `rls_laboratorio`.
  for(const t of ['production_unit_events','health_changes']){
    const r=(await owner.query(`SELECT c.relrowsecurity,(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS politicas FROM pg_class c WHERE c.oid=$1::regclass`,[t])).rows[0];
    assert.deepEqual(r,{relrowsecurity:true,politicas:1},t);
  }
  const c=await owner.connect();let timer;
  try{
    const antes=await salud();   // este cálculo es nuevo
    await c.query('BEGIN');await c.query('LOCK TABLE inventory_consumptions IN ACCESS EXCLUSIVE MODE');
    const r=await Promise.race([salud(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Salud no reutilizó con RLS encendido')),1500);})]);
    for(const key of ['coberturas','conflictos','brechas'])assert.deepEqual(r[key],antes[key]);
    await c.query('ROLLBACK');
  }finally{clearTimeout(timer);await c.query('ROLLBACK');c.release();}
});

test('con RLS y política pero sin laboratorio en la sesión, Salud no reutiliza; con él, sí',async()=>{
  // Una conexión del runtime sin `innovatech.laboratory_id` no ve ninguna marca (la política da NULL): su ausencia no prueba que
  // los datos no cambiaron, así que la caché cae a `coverage` y calcula en cada petición; desde la 246 ese cálculo falla cerrado.
  // Con la variable fijada, reutiliza.
  const c=await owner.connect(),runtime=poolRuntime(config, {max:1});
  const consultar=async(cache,fijar)=>{
    const client=await runtime.connect();
    try{
      // Desde la 249 `sessions` tiene RLS: la sesión se resuelve con el laboratorio (como en la API) y solo después se quita la variable
      // para medir la caché sin ella.
      await client.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const ctx=await contexto(client,config,await authFor(client,config,admin.token));
      if(!fijar)await client.query("SELECT set_config('innovatech.laboratory_id','',false)");
      return await cache(client,ctx);
    }finally{await client.query('ROLLBACK');client.release();}
  };
  try{
    // Desde la 249 `health_changes` ya trae RLS y su política `rls_laboratorio`.
    for(const [fijar,esperadas] of [[false,2],[true,1]]){
      let evaluaciones=0;
      const cache=crearCacheSalud({calcular:async(client,ctx)=>{evaluaciones++;return saludDato(client,ctx);}});
      // Sin la variable, el cálculo falla cerrado (42501, 246): no reutiliza ni da un resultado con cero filas vistas.
      if(fijar){await consultar(cache,fijar);await consultar(cache,fijar);}
      else for(let i=0;i<2;i++)await assert.rejects(consultar(cache,fijar),e=>e.code==='42501');
      assert.equal(evaluaciones,esperadas,fijar?'con laboratorio en la sesión reutiliza':'sin laboratorio en la sesión no reutiliza (coverage)');
    }
  }finally{
    c.release();await runtime.end();
  }
});

test('una tabla vigilada con RLS y sin política cuenta como cobertura incompleta',async()=>{
  const c=await owner.connect(),runtime=poolRuntime(config, {max:1});
  let evaluaciones=0;
  const cache=crearCacheSalud({calcular:async(client,ctx)=>{evaluaciones++;return saludDato(client,ctx);}});
  const consultar=async()=>{
    const client=await runtime.connect();
    try{
      await client.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return await cache(client,await contexto(client,config,await authFor(client,config,admin.token)));
    }finally{await client.query('ROLLBACK');client.release();}
  };
  try{
    // Desde la 247 la tabla ya trae RLS y su política `rls_laboratorio`: se quita la política para dejarla con RLS y sin política.
    await c.query('DROP POLICY rls_laboratorio ON production_unit_events');
    await consultar();await consultar();
    assert.equal(evaluaciones,2,'sin política en una tabla vigilada no se reutiliza');
  }finally{
    await c.query('DROP POLICY IF EXISTS rls_laboratorio ON production_unit_events');
    await c.query(`CREATE POLICY rls_laboratorio ON production_unit_events AS PERMISSIVE FOR ALL TO innovatech_api
      USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())`);
    c.release();await runtime.end();
  }
});

test('una política distinta de la exacta (USING (true), sin WITH CHECK correcto o una política extra) cuenta como cobertura incompleta',async()=>{
  // DV-1201-05, etapa 3: `rls_ok` exige la expresión exacta `laboratory_id = laboratorio_sesion()` en USING y WITH CHECK, no solo
  // «alguna política». Cada variante se prueba contra la caché real: sin cobertura completa no reutiliza (2 cálculos de 2 lecturas).
  const POLITICA=(using,check)=>`CREATE POLICY rls_laboratorio ON production_unit_events AS PERMISSIVE FOR ALL TO innovatech_api USING (${using}) WITH CHECK (${check})`;
  const EXACTA='laboratory_id = public.laboratorio_sesion()';
  const casos=[
    ['USING (true)',[POLITICA('true','true')]],
    ['USING (true) con WITH CHECK correcto',[POLITICA('true',EXACTA)]],
    ['WITH CHECK (true) con USING correcto',[POLITICA(EXACTA,'true')]],
    ['otro laboratorio fijo',[POLITICA("laboratory_id = '00000000-0000-0000-0000-000000000000'::uuid",EXACTA)]],
    ['política exacta más una permisiva extra',[POLITICA(EXACTA,EXACTA),'CREATE POLICY otra ON production_unit_events AS PERMISSIVE FOR SELECT TO innovatech_api USING (true)']],
    ['política exacta para otro rol',[`CREATE POLICY rls_laboratorio ON production_unit_events AS PERMISSIVE FOR ALL TO PUBLIC USING (${EXACTA}) WITH CHECK (${EXACTA})`]],
  ];
  const c=await owner.connect(),runtime=poolRuntime(config,{max:1});
  const consultar=async cache=>{
    const client=await runtime.connect();
    try{
      await client.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]);
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return await cache(client,await contexto(client,config,await authFor(client,config,admin.token)));
    }finally{await client.query('ROLLBACK');client.release();}
  };
  const contar=()=>{const k={n:0};k.cache=crearCacheSalud({calcular:async(client,ctx)=>{k.n++;return saludDato(client,ctx);}});return k;};
  try{
    const control=contar();
    await consultar(control.cache);await consultar(control.cache);
    assert.equal(control.n,1,'con la política exacta reutiliza');
    for(const [nombre,sentencias] of casos){
      await c.query('DROP POLICY IF EXISTS otra ON production_unit_events');
      await c.query('DROP POLICY IF EXISTS rls_laboratorio ON production_unit_events');
      for(const q of sentencias)await c.query(q);
      const k=contar();
      await consultar(k.cache);await consultar(k.cache);
      assert.equal(k.n,2,`${nombre}: no reutiliza`);
    }
    await c.query('DROP POLICY IF EXISTS otra ON production_unit_events');
    await c.query('DROP POLICY IF EXISTS rls_laboratorio ON production_unit_events');
    await c.query(POLITICA(EXACTA,EXACTA));
    const final=contar();
    await consultar(final.cache);await consultar(final.cache);
    assert.equal(final.n,1,'con la política restaurada reutiliza');
  }finally{
    await c.query('DROP POLICY IF EXISTS otra ON production_unit_events');
    await c.query('DROP POLICY IF EXISTS rls_laboratorio ON production_unit_events');
    await c.query(POLITICA(EXACTA,EXACTA));
    c.release();await runtime.end();
  }
});

test('la inclusión de instantáneas distingue commits con igual xmax sin depender de actividad de otros clientes',async()=>{
  assert.equal(await incluyeInstantanea(owner,'11:20:','10:20:10'),true,'el escritor 10 ya terminó');
  assert.equal(await incluyeInstantanea(owner,'10:20:10','11:20:'),false,'el escritor 10 sigue activo para el lector antiguo');
  assert.equal(await incluyeInstantanea(owner,'10:20:10,14','10:20:10'),false,'14 no puede pasar de terminado a activo');
  assert.equal(await incluyeInstantanea(owner,'10:21:10,20','10:20:10'),true,'20 nuevo y activo no cambia lo que se completó antes');
});

test('un lector antiguo no recibe datos de una evaluación futura',async()=>{
  // Marca histórica de estrés, sin datos de negocio. Fuerza distinta cantidad
  // de dígitos: ORDER BY el alias convertido a text puede elegir 9 por encima
  // de un xid real de cinco/seis dígitos y ocultar el commit al lector antiguo.
  // Solo en la base sintética del arnés; la bitácora es inmutable y se conserva.
  await owner.query(`INSERT INTO health_changes(laboratory_id,id,instance_started,transaction_id)
    VALUES($1,extract(epoch FROM pg_postmaster_start_time())::text||':9',pg_postmaster_start_time(),'9'::xid8)
    ON CONFLICT DO NOTHING`,[config.labId]);
  const base=sinTecnico(await salud()),staff=await tecnico(),trace=[];
  const writer=await owner.connect(),old=await owner.connect(),fresh=await owner.connect();
  const native=new Map([[old,old.query],[fresh,fresh.query]]);
  for(const c of [old,fresh])c.query=function(...args){
    const sql=typeof args[0]==='string'?args[0]:args[0]?.text;
    return native.get(c).apply(c,args).then(r=>{
      if(sql?.startsWith('WITH tablas AS'))trace.push({lector:c===old?'antiguo':'nuevo',revision:r.rows[0]});
      else if(sql?.includes(' AS incluye')||sql?.includes(' AS cambio'))trace.push({lector:c===old?'antiguo':'nuevo',sql,args:args[1],resultado:r.rows[0]});
      return r;
    });
  };
  const cache=crearCacheSalud({calcular:async(c,ctx)=>{
    trace.push({calculo:c===old?'antiguo':'nuevo',...(await c.query(`SELECT pg_current_snapshot()::text AS snapshot,
      current_setting('transaction_isolation') AS aislamiento,
      (SELECT count(*)::int FROM production_unit_events WHERE laboratory_id=$1 AND type='salida' AND technician_staff_id IS NULL AND from_station_id IS NOT NULL) AS historia,
      (SELECT sum(salidas_sin_tecnico)::int FROM health_production_facts WHERE laboratory_id=$1) AS proyeccion`,[config.labId])).rows[0]});
    return saludDato(c,ctx);
  }});
  try{
    await writer.query('BEGIN');await cambiarTecnico(writer,inserted[0],staff);
    // Terminar un xid posterior hace que ambas instantáneas tengan el mismo
    // xmax: el commit del escritor anterior solo cambia la lista de activos.
    await fresh.query('SELECT pg_current_xact_id()');
    await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const antes=(await old.query('SELECT pg_current_snapshot()::text AS snapshot')).rows[0].snapshot;
    const ctxOld=await contexto(old,config,await authFor(old,config,admin.token));
    await writer.query('COMMIT');
    await fresh.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const despues=(await fresh.query('SELECT pg_current_snapshot()::text AS snapshot')).rows[0].snapshot;
    const ctxNew=await contexto(fresh,config,await authFor(fresh,config,admin.token));
    assert.equal(await incluyeInstantanea(fresh,antes,despues),false,'la instantánea anterior no incluye el commit');
    assert.equal(sinTecnico(await cache(fresh,ctxNew)),base-1);
    assert.equal(sinTecnico(await cache(old,ctxOld)),base,'respeta la instantánea del lector antiguo: '+JSON.stringify(trace));
  }finally{
    for(const [c,query] of native)c.query=query;
    await writer.query('ROLLBACK');await old.query('ROLLBACK');await fresh.query('ROLLBACK');
    writer.release();old.release();fresh.release();await restaurar([inserted[0]]);
  }
});


test('la proyección pierde validez si se desactiva su productor y solo la reconstrucción la recupera',async()=>{
  const base=sinTecnico(await salud()),staff=await tecnico(),c=await owner.connect();
  const valida=async()=>(await c.query('SELECT health_production_valid($1) AS v',[config.labId])).rows[0].v;
  try{
    assert.equal(await valida(),true);
    await c.query('ALTER TABLE production_unit_events DISABLE TRIGGER health_production_changed');
    await c.query('BEGIN');await cambiarTecnico(c,inserted[0],staff);await c.query('COMMIT');
    assert.equal(await valida(),false);
    assert.equal(sinTecnico(await salud()),base-1,'recurre a la historia actual');
    await c.query('ALTER TABLE production_unit_events ENABLE ALWAYS TRIGGER health_production_changed');
    assert.equal(await valida(),false,'activar no demuestra que se reparó lo omitido');
    await c.query('SELECT health_production_rebuild()');
    assert.equal(await valida(),true);
    assert.equal(sinTecnico(await salud()),base-1);
  }finally{
    await c.query('ROLLBACK');await c.query('ALTER TABLE production_unit_events ENABLE ALWAYS TRIGGER health_production_changed');
    await c.query('SELECT health_production_rebuild()');c.release();await restaurar([inserted[0]]);
  }
});

test('el runtime lee la proyección, pero no puede alterarla ni reconstruirla',async()=>{
  const c=await owner.connect();
  try{
    await c.query('BEGIN');await c.query('SET LOCAL ROLE innovatech_api');await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)",[config.labId]);
    assert.equal((await c.query('SELECT health_production_valid($1) AS v',[config.labId])).rows[0].v,true);
    await assert.rejects(c.query('UPDATE health_production_facts SET den=den'),{code:'42501'});
    await c.query('ROLLBACK');await c.query('BEGIN');await c.query('SET LOCAL ROLE innovatech_api');await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)",[config.labId]);
    await assert.rejects(c.query('SELECT health_production_rebuild()'),{code:'42501'});
  }finally{await c.query('ROLLBACK');c.release();}
});


test('el horizonte de datos permite compartir pese a sesiones posteriores, sin aceptar commits futuros',async()=>{
  assert.equal(await incluyeDatos(owner,'11:20:','11:30:','19'),true,'los xid 20..29 ajenos no bloquean');
  assert.equal(await incluyeDatos(owner,'10:20:10','11:30:','10'),false,'el commit 10 futuro queda fuera');
  assert.equal(await incluyeDatos(owner,'11:20:','11:30:','20'),false,'el commit 20 supera el corte del lector');
  assert.equal(await incluyeDatos(owner,'10:20:10','10:30:10','19'),true,'10 activo en ambas no estaba en el resultado');
  assert.equal(await incluyeDatos(owner,'11:20:','11:30:',null),false,'sin horizonte usa inclusión conservadora');
});

test('instantáneas separadas solo por sesiones comparten Salud sin repetir Inventarios',async()=>{
  const cache=crearCacheSalud(),old=await owner.connect(),fresh=await owner.connect(),blocker=await owner.connect();let timer;
  try{
    // Desde la 249 la caché solo reutiliza con el laboratorio en la sesión: las conexiones lo llevan fijado, como el pool de la API.
    for(const k of [old,fresh,blocker])await k.query("SELECT set_config('innovatech.laboratory_id',$1,false)",[config.labId]);
    await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const ctxOld=await contexto(old,config,await authFor(old,config,admin.token));
    await fresh.query('BEGIN');await fresh.query("UPDATE sessions SET last_seen_at=clock_timestamp() WHERE laboratory_id=$1 AND user_id=$2",[config.labId,admin.user]);await fresh.query('COMMIT');
    await fresh.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const ctxNew=await contexto(fresh,config,await authFor(fresh,config,admin.token));
    const esperado=await cache(fresh,ctxNew);await fresh.query('COMMIT');
    await blocker.query('BEGIN');await blocker.query('LOCK TABLE inventory_consumptions IN ACCESS EXCLUSIVE MODE');
    const actual=await Promise.race([cache(old,ctxOld),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Repitió Inventarios por cambios de sesión')),1500);})]);
    assert.deepEqual(actual,esperado);
  }finally{clearTimeout(timer);await blocker.query('ROLLBACK');await old.query('ROLLBACK');await fresh.query('ROLLBACK');for(const k of [old,fresh,blocker])await k.query('RESET innovatech.laboratory_id').catch(()=>{});blocker.release();old.release();fresh.release();}
});


test('veinte sesiones comparten una sola reevaluación después del mismo commit',async()=>{
  const sesiones=await Promise.all(Array.from({length:20},()=>sesion('admin'))),staff=await tecnico(),c=await owner.connect(),runtime=poolRuntime(config);
  let evaluaciones=0,pendientes;
  const cache=crearCacheSalud({calcular:async(client,ctx)=>{evaluaciones++;return saludDato(client,ctx);}});
  const consultar=async s=>{
    const client=await runtime.connect();try{
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const ctx=await contexto(client,config,await authFor(client,config,s.token));return await cache(client,ctx);
    }finally{await client.query('ROLLBACK');client.release();}
  };
  const antes=sinTecnico(await consultar(sesiones[0]));evaluaciones=0;
  try{
    await c.query('BEGIN');await cambiarTecnico(c,inserted[0],staff);await c.query('COMMIT');
    await c.query('BEGIN');await c.query('LOCK TABLE inventory_consumptions IN ACCESS EXCLUSIVE MODE');
    pendientes=Promise.all(sesiones.map(consultar));
    const limite=performance.now()+3000;let filas=[];
    do{
      filas=(await owner.query(`SELECT state,wait_event_type,query FROM pg_stat_activity
        WHERE datname=current_database() AND usename=$1 AND xact_start IS NOT NULL`,[config.db.user])).rows;
      if(filas.length===20&&filas.every(x=>x.wait_event_type==='Lock'||x.state==='idle in transaction'&&x.query.includes('AS cambio')))break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }while(performance.now()<limite);
    assert.equal(filas.length,20,'cada sesión alcanza su transacción de lectura');
    assert.equal(evaluaciones,1,'una reevaluación del dominio real, sin simular sus datos');
    assert.equal(filas.filter(x=>x.wait_event_type==='Lock').length,1,'solo un cálculo espera la fuente bloqueada');
    await c.query('ROLLBACK');
    const resultados=await pendientes;for(const r of resultados)assert.equal(sinTecnico(r),antes-1);
  }finally{
    await c.query('ROLLBACK');await pendientes;await runtime.end();c.release();await restaurar([inserted[0]]);
  }
});
