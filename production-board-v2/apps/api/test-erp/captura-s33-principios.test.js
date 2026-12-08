import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import diagnostics_channel from 'node:diagnostics_channel';
import {randomUUID} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
import {cuerpoBorradorCaptura} from '../src/dominio/captura-ordenes-contrato.js';
import {configuracionPendienteCaptura} from '../src/dominio/captura-configuracion.js';

// S33-T1 · Principios y alcance de Captura: CA-003 (R-03), CA-004 (R-04) y CA-007 (R-07) de la SPEC.
// Solo observa: no modifica el producto. Las rutas se enumeran con el gancho onRoute de Fastify (canal
// 'fastify.initialization'), así que la lista sale de lo que la API registra de verdad y no de una copia escrita a mano.
const rutas=[];
const canal=diagnostics_channel.channel('fastify.initialization');
const alIniciar=({fastify})=>{fastify.addHook('onRoute',r=>{for(const m of [].concat(r.method))rutas.push({metodo:m,url:r.url});});};
canal.subscribe(alIniciar);

let app,http,admin,tecnico,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tecnico=await sesion('tecnico');env=await prepararContextoSondas(http,admin);});
after(async()=>{canal.unsubscribe(alIniciar);await app?.close();await owner.end();});

const comandos=()=>{
  const vistos=new Set();
  return rutas.filter(r=>/^\/api\/v1\/captura(\/|$)/.test(r.url)&&!['GET','HEAD','OPTIONS'].includes(r.metodo))
    .filter(r=>{const k=r.metodo+' '+r.url;if(vistos.has(k))return false;vistos.add(k);return true;});
};
const urlDe=r=>r.url.replace(/:[a-zA-Z_]+/g,()=>randomUUID());
const contexto=()=>({'x-order-context':env.context});

// Tablas que crean las migraciones de Captura (archivos *_captura*) y que no existían antes: el conjunto sale de los
// archivos, no de una lista escrita aquí. 001_capture.sql y las demás migraciones son la base previa.
const dirMig=new URL('../migrations/',import.meta.url);
const tablasDe=archivos=>{const s=new Set();for(const f of archivos)for(const m of readFileSync(new URL(f,dirMig),'utf8').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?([a-z_0-9]+)/gi))s.add(m[1]);return s;};
const todas=readdirSync(dirMig).filter(f=>f.endsWith('.sql'));
const previas=tablasDe(todas.filter(f=>!f.includes('_captura')));
// Tablas que una migración posterior retira con DROP TABLE: no deben existir en la base.
const retiradas=new Set();for(const f of todas)for(const m of readFileSync(new URL(f,dirMig),'utf8').matchAll(/DROP TABLE (?:IF EXISTS )?(?:public\.)?([a-z_0-9]+)/gi))retiradas.add(m[1]);
const TABLAS=[...tablasDe(todas.filter(f=>f.includes('_captura')))].filter(t=>!previas.has(t)&&!retiradas.has(t)).sort();

// ── CA-003 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('CA-003: `details` de un trabajo es un objeto cerrado que solo admite colores',()=>{
  function base(){return {contract_version:'2',context_id:randomUUID(),customer_id:randomUUID(),header:{patient_reference:'P',requesting_dentist_id:randomUUID(),dentition:'adulta'},tooth_states:[],works:[]};}
  const errores=cuerpo=>{const r=cuerpoBorradorCaptura.safeParse(cuerpo);return r.success?[]:r.error.issues.map(i=>i.path.join('.')+':'+i.code);};
  const claves=r=>errores({...base(),works:[{client_work_key:randomUUID(),details:r}]}).filter(e=>e.startsWith('works.0.details'));
  assert.deepEqual(claves({colors:{work:{other:'A2'}}}),[],'colores sí se admiten');
  for(const extra of [{teeth:[11]},{tooth:11},{price:'10.00'},{unit_price:'10.00'},{material:'zirconio'},{material_item_id:randomUUID()},{desconocido:1}]){
    assert.ok(claves(extra).some(e=>/unrecognized_keys/.test(e)),`details ${JSON.stringify(extra)} debía rechazarse como clave desconocida`);
  }
  assert.ok(claves({colors:{price:'1'}}).some(e=>/unrecognized_keys/.test(e)),'colors también es cerrado');
});

test('CA-003: un `details` con dientes, precio o material da 400 DATOS_INVALIDOS y no guarda nada',async()=>{
  const item=await conceptoSonda(env,definicionSonda({display_name:'Concepto CA-003 SINTÉTICO'}));
  const cuenta=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  const antes=await cuenta();
  for(const details of [{teeth:[{tooth:11,role:'unidad'}]},{price:'10.00'},{material:'zirconio'}]){
    const cuerpo=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:11,role:'unidad'}]}))]);
    cuerpo.works[0].details=details;
    const r=await env.post('/api/v1/captura/ordenes',cuerpo);
    assert.equal(r.status,400,JSON.stringify(r.body));
    assert.equal(r.body.code,'DATOS_INVALIDOS');
  }
  assert.equal(await cuenta(),antes);
  const control=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:11,role:'unidad'}]}))]);
  const ok=await env.post('/api/v1/captura/ordenes',control);
  assert.equal(ok.status,201,JSON.stringify(ok.body));
  assert.equal(await cuenta(),antes+1);
});

test('CA-003: no hay una segunda tabla para las entidades del núcleo (ERP-GUIA-MODULOS §3)',async()=>{
  const CANONICAS={clientes:'customers',dentistas:'dentists',ordenes:'orders',trabajos:'works',versiones:'work_versions',precios:'price_list_items',notas:'order_notes',archivos:'attachments',bitacora:'audit_entries',configuracion:'settings_versions',retrabajos:'reworks'};
  const existentes=(await owner.query("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')")).rows.map(r=>r.relname);
  for(const [que,t] of Object.entries(CANONICAS))assert.ok(existentes.includes(t),`falta la tabla canónica de ${que}: ${t}`);
  const copias=[];
  for(const t of Object.values(CANONICAS)){
    const re=new RegExp(`^(captura?_|capture_)${t}(_v\\d+|_copia|_copy)?$|^${t}(_captura|_capture|_v\\d+|_copia|_copy)$`);
    copias.push(...existentes.filter(e=>re.test(e)));
  }
  assert.deepEqual(copias,[],'tablas que duplican una canónica');
  assert.ok(TABLAS.length>=70,`se esperaban ≥ 70 tablas de Captura en las migraciones y hay ${TABLAS.length}`);
  assert.deepEqual(TABLAS.filter(t=>!existentes.includes(t)),[],'tabla de migración ausente en la base');
});

// ── CA-004 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Cuatro comandos de Captura autorizan sobre el pedido en un gancho preValidation propio. Se declaran con csrfPrimero y un
// gancho global (app.js) comprueba sesión y CSRF antes; con un pedido que no existe un CSRF inválido da 403 CSRF_INVALIDO.
const CSRF_DESPUES_DE_BUSCAR_ORDEN=new Set([
  '/api/v1/captura/ordenes/:id/presupuesto/conversion-preview',
  '/api/v1/captura/ordenes/:id/presupuesto/publicar',
  '/api/v1/captura/ordenes/:id/presupuesto/convertir',
  '/api/v1/captura/ordenes/:id/edicion/vista-previa',
]);
const cuerpoVacio=()=>({context_id:env.context});

test('CA-004: la API registra los comandos de Captura que se prueban (enumeración por onRoute)',()=>{
  const lista=comandos();
  assert.ok(lista.length>=70,`se esperaban ≥ 70 comandos de Captura y hay ${lista.length}`);
  assert.ok(lista.every(r=>r.metodo==='POST'),'todo comando de Captura es POST');
  for(const u of ['/api/v1/captura/ordenes','/api/v1/captura/ordenes/:id/cotizacion','/api/v1/captura/ordenes/:id/cancelacion','/api/v1/captura/precios','/api/v1/captura/preparaciones/:id/archivos'])
    assert.ok(lista.some(r=>r.url===u),`falta la ruta ${u}`);
});

test('CA-004: sin CSRF válido todo comando de Captura responde 403 CSRF_INVALIDO',async()=>{
  const fallos=[];
  for(const r of comandos().filter(r=>!CSRF_DESPUES_DE_BUSCAR_ORDEN.has(r.url))){
    const x=await http.raw(admin,{method:r.metodo,url:urlDe(r),payload:cuerpoVacio(),headers:{'x-csrf-token':'mal','idempotency-key':randomUUID(),...contexto()}});
    if(x.status!==403||x.body?.code!=='CSRF_INVALIDO')fallos.push(`${r.url} -> ${x.status} ${x.body?.code}`);
  }
  assert.deepEqual(fallos,[]);
});

test('CA-004: sin origen válido tampoco se acepta un comando (CSRF exige origen y token)',async()=>{
  const x=await app.inject({method:'POST',url:'/api/v1/captura/ordenes',payload:cuerpoVacio(),headers:{cookie:`innovatech_session=${admin.token}`,origin:'https://otro.invalido','x-csrf-token':admin.csrf,'idempotency-key':randomUUID(),...contexto()}});
  assert.equal(x.statusCode,403);
  assert.equal(x.json().code,'CSRF_INVALIDO');
});

test('CA-004: sin Idempotency-Key un comando válido da 400 DATOS_INVALIDOS y no guarda nada; con llave se crea',async()=>{
  const item=await conceptoSonda(env,definicionSonda({display_name:'Concepto CA-004 SINTÉTICO'}));
  const cuerpo=()=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:11,role:'unidad'}]}))]);
  const cuenta=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  const antes=await cuenta();
  const sin=await http.raw(admin,{method:'POST',url:'/api/v1/captura/ordenes',payload:cuerpo(),headers:contexto()});
  assert.equal(sin.status,400,JSON.stringify(sin.body));
  assert.equal(sin.body.code,'DATOS_INVALIDOS');
  assert.equal(await cuenta(),antes);
  const mala=await http.raw(admin,{method:'POST',url:'/api/v1/captura/ordenes',payload:cuerpo(),headers:{'idempotency-key':'no-es-uuid',...contexto()}});
  assert.equal(mala.status,400);
  assert.equal(await cuenta(),antes);
  const con=await env.post('/api/v1/captura/ordenes',cuerpo());
  assert.equal(con.status,201,JSON.stringify(con.body));
  assert.equal(await cuenta(),antes+1);
});

test('CA-004: ningún comando de Captura tiene éxito ni falla con 5xx sin Idempotency-Key',async()=>{
  const fallos=[];
  for(const r of comandos()){
    const x=await http.raw(admin,{method:r.metodo,url:urlDe(r),payload:cuerpoVacio(),headers:contexto()});
    if(x.status<400||x.status>=500)fallos.push(`${r.url} -> ${x.status}`);
  }
  assert.deepEqual(fallos,[]);
});

test('CA-004: la autorización llega antes de leer el cuerpo y un usuario sin permiso nunca tiene éxito',async()=>{
  // Rutas con permisos declarados: un cuerpo vacío daría 400 si se leyera primero; da 403.
  for(const u of ['/api/v1/captura/catalogo','/api/v1/captura/precios','/api/v1/captura/precios/retirar','/api/v1/captura/configuracion/colores','/api/v1/captura/clientes/:id/sucursales','/api/v1/captura/ordenes/:id/cotizacion']){
    const x=await http.raw(tecnico,{method:'POST',url:u.replace(/:id/,randomUUID()),payload:{},headers:{'idempotency-key':randomUUID(),...contexto()}});
    assert.equal(x.status,403,`${u} -> ${x.status} ${x.body?.code}`);
    assert.equal(x.body.code,'NO_AUTORIZADO');
  }
  const fallos=[];
  for(const r of comandos()){
    const x=await http.raw(tecnico,{method:r.metodo,url:urlDe(r),payload:cuerpoVacio(),headers:{'idempotency-key':randomUUID(),...contexto()}});
    if(x.status<400||x.status>=500)fallos.push(`${r.url} -> ${x.status}`);
  }
  assert.deepEqual(fallos,[]);
});

test('CA-004: el esqueleto de commandRoute autoriza antes del cuerpo y otra vez dentro de la transacción',()=>{
  const fuente=readFileSync(new URL('../src/comun.js',import.meta.url),'utf8');
  const i=fuente.indexOf('export function commandRoute');
  assert.ok(i>=0);
  const cuerpo=fuente.slice(i,i+2500);
  const pre=cuerpo.indexOf('await preautorizar(pool,config,req,permissions)');
  const parseo=cuerpo.indexOf('parse(paramsSchema');
  const clave=cuerpo.indexOf("parse(uuid,req.headers['idempotency-key'])");
  const segunda=cuerpo.indexOf('authorize:async ctx=>');
  assert.ok(pre>=0&&parseo>pre,'preautorizar antes de leer parámetros y cuerpo');
  assert.ok(clave>parseo,'la llave se exige tras el cuerpo');
  assert.ok(segunda>clave,'segunda autorización dentro de runCommand');
  assert.match(cuerpo.slice(segunda,segunda+400),/requireAny\(ctx\.auth/);
  const pre2=fuente.slice(fuente.indexOf('export async function preautorizar'),fuente.indexOf('export async function preautorizar')+400);
  assert.ok(pre2.indexOf('requireAny')>=0&&pre2.indexOf('requireAny')<pre2.indexOf('csrf(req,auth,config)'),'permisos antes de CSRF');
});

test('CA-004: solo tres módulos de Captura registran POST sin commandRoute y los tres validan sesión, CSRF y llave',()=>{
  const dir=new URL('../src/modulos/',import.meta.url);
  const directos=readdirSync(dir).filter(f=>/^captura-.*\.js$/.test(f)).filter(f=>/\bapp\.(post|put|patch|delete)\(/.test(readFileSync(new URL(f,dir),'utf8'))).sort();
  assert.deepEqual(directos,['captura-alta-directa.js','captura-comercial.js','captura-precios.js']);
  for(const f of directos){
    const t=readFileSync(new URL(f,dir),'utf8');
    assert.match(t,/csrf|preautorizar|commandRoute/,`${f} sin control de CSRF/autorización visible`);
  }
});

test('CA-004: todo importe de las tablas de Captura se guarda numeric (nada flotante ni money)',async()=>{
  const cols=(await owner.query(`SELECT table_name t,column_name c,data_type d FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY($1)`,[TABLAS])).rows;
  assert.deepEqual(cols.filter(x=>['real','double precision','money'].includes(x.d)).map(x=>`${x.t}.${x.c}`),[],'tipos flotantes o money');
  // Columnas con nombre de importe que no son un importe: se declaran con su razón, el resto debe ser numeric.
  const NO_IMPORTE={
    'capture_commercial_versions.discount':'jsonb: política de descuento con sus porcentajes como texto',
    'capture_commercial_versions.price_key':'text: llave de lista de precios',
    'capture_order_commercial_entries.price_key':'text: llave de lista de precios',
    'removable_size_cells.price_key':'text: llave de lista de precios',
    'order_quotes.customer_price_list_id':'uuid: referencia a lista de precios',
    'order_quotes.default_price_list_id':'uuid: referencia a lista de precios',
    'order_quotes.priced_customer_id':'uuid: referencia a cliente',
    'order_quotes.priced_dentist_id':'uuid: referencia a dentista',
    'customer_price_visibility_versions.dentists_see_prices':'boolean: casilla «Mis dentistas ven los precios» (respuesta 27c)',
  };
  const nombre=/(price|amount|total|importe|discount|surcharge|cost|fee|rate|pct|money|monto)/;
  const importes=cols.filter(x=>nombre.test(x.c));
  assert.ok(importes.length>=12,`se esperaban ≥ 12 columnas (257 retira las de urgencia) de importe y hay ${importes.length}`);
  const mal=importes.filter(x=>x.d!=='numeric'&&!NO_IMPORTE[`${x.t}.${x.c}`]).map(x=>`${x.t}.${x.c}: ${x.d}`);
  assert.deepEqual(mal,[]);
  for(const k of Object.keys(NO_IMPORTE))assert.ok(importes.some(x=>`${x.t}.${x.c}`===k),`excepción obsoleta ${k}`);
});

// Tablas de Captura que NO son de solo alta (no tienen un disparador BEFORE UPDATE/DELETE por fila que rechace todo
// cambio): son estado vigente, cabeceras con revisión o filas con ciclo propio, protegidas por guardas de dominio. La
// razón es la descripción del autor de la prueba a partir del nombre y de sus disparadores, no una cita de la SPEC.
const MUTABLES={
  capture_color_guides:'cabecera de guía de color; la acota capture_color_head_bound',
  capture_commercial_state:'puntero a la política comercial vigente',
  capture_duplicate_serialization:'candado de serialización de duplicados',
  capture_portal_lifecycle:'estado del ciclo de vida del portal',
  capture_prepared_file_contents:'contenido temporal; solo protege el borrado (capture_prepared_content_delete_guard)',
  catalog_price_reviews:'revisión de precios con estado',
  customer_branches:'maestro con revisión (guard_master_revision, deny_runtime_update)',
  order_change_request_attachments:'solicitud de cambio con ciclo (guard_capture_change_request_attachment)',
  order_change_requests:'solicitud de cambio con ciclo (guard_capture_change_request y bitácora)',
  order_context_branch_scope:'alcance de contexto por sucursal',
  order_context_dentist_scope:'alcance de contexto por dentista',
  order_message_reads:'lectura por persona (guard_message_read)',
  order_scan_links:'enlace de escaneo con retiro (guard_scan_link)',
  work_admin:'administración del trabajo (guard_captura_work_admin)',
};

test('CA-004: las tablas históricas de Captura rechazan UPDATE y DELETE por disparador',async()=>{
  const oids=(await owner.query(`SELECT c.relname t,
     EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=c.oid AND NOT g.tgisinternal AND (g.tgtype & 27)=27 AND (g.tgtype & 4)=0) AS solo_alta
     FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1)`,[TABLAS])).rows;
  const sinDisparador=oids.filter(x=>!x.solo_alta).map(x=>x.t).sort();
  assert.deepEqual(sinDisparador,Object.keys(MUTABLES).sort(),'las tablas mutables deben ser exactamente las declaradas en MUTABLES');
  const historicas=oids.filter(x=>x.solo_alta).map(x=>x.t);
  assert.ok(historicas.length>=55,`se esperaban ≥ 55 tablas históricas y hay ${historicas.length}`);
  assert.ok(historicas.includes('order_state_changes'),'el historial de estados es de solo alta');
  // Prueba efectiva en las que ya tienen filas (se deshace todo).
  const c=await owner.connect();let probadas=0;
  try{
    for(const t of historicas){
      if(!(await c.query(`SELECT 1 FROM public.${t} LIMIT 1`)).rowCount)continue;
      for(const sql of [`UPDATE public.${t} SET laboratory_id=laboratory_id`,`DELETE FROM public.${t}`]){
        await c.query('BEGIN');
        let msg=null;try{await c.query(sql);}catch(e){msg=e.message;}finally{await c.query('ROLLBACK');}
        assert.ok(msg,`${t} aceptó: ${sql}`);
      }
      probadas++;
    }
  }finally{c.release();}
  assert.ok(probadas>=8,`se esperaban ≥ 8 tablas históricas con filas probadas y hay ${probadas}`);
});

test('CA-004: las transiciones de estado de la orden pasan por un disparador',async()=>{
  const g=(await owner.query(`SELECT g.tgname FROM pg_trigger g WHERE g.tgrelid='public.orders'::regclass AND NOT g.tgisinternal AND (g.tgtype & 2)=2 AND (g.tgtype & 16)=16`)).rows.map(r=>r.tgname);
  assert.ok(g.length>=1,'orders sin disparador BEFORE UPDATE');
});

test('CA-004: una política sin versión vigente da 409 CONFIGURACION_PENDIENTE con texto de qué falta',()=>{
  const e=configuracionPendienteCaptura('la política de duplicados');
  assert.equal(e.status??e.statusCode,409);
  assert.equal(e.code,'CONFIGURACION_PENDIENTE');
  assert.match(e.message,/duplicados/);
});

test('CA-004: sin CSRF válido, los comandos que buscan la orden primero también dan 403 CSRF_INVALIDO',async()=>{
  const fallos=[];
  for(const r of comandos().filter(r=>CSRF_DESPUES_DE_BUSCAR_ORDEN.has(r.url))){
    const x=await http.raw(admin,{method:r.metodo,url:urlDe(r),payload:cuerpoVacio(),headers:{'x-csrf-token':'mal','idempotency-key':randomUUID(),...contexto()}});
    if(x.status!==403||x.body?.code!=='CSRF_INVALIDO')fallos.push(`${r.url} -> ${x.status} ${x.body?.code}`);
  }
  assert.deepEqual(fallos,[]);
  assert.equal(comandos().filter(r=>CSRF_DESPUES_DE_BUSCAR_ORDEN.has(r.url)).length,4);
});

// ── CA-007 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// La SPEC cita `test/esquema-integridad.test.js`; el archivo real es apps/api/test-erp/esquema-integridad.test.js (errata
// de la SPEC, CA-007). Aquí se repiten sus tres comprobaciones solo para las tablas que crean las migraciones de Captura.
const filas=async(sql)=>(await owner.query(sql,[TABLAS])).rows.map(r=>r.x);
const oidsCaptura=`(SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1))`;

test('CA-007: el archivo de integridad citado por la SPEC existe como apps/api/test-erp/esquema-integridad.test.js',()=>{
  const real=new URL('./esquema-integridad.test.js',import.meta.url);
  assert.ok(readFileSync(real,'utf8').includes('toda llave foránea está validada'));
  assert.throws(()=>readFileSync(new URL('../test/esquema-integridad.test.js',import.meta.url)),'la ruta de la SPEC no existe (errata)');
});

test('CA-007: toda llave foránea de las tablas de Captura está validada',async()=>{
  assert.ok(TABLAS.length>=70);
  assert.ok((await filas(`SELECT 1 AS x FROM pg_constraint WHERE contype='f' AND conrelid IN ${oidsCaptura}`)).length>0);
  assert.deepEqual(await filas(`SELECT conrelid::regclass::text||' · '||conname AS x FROM pg_constraint WHERE contype='f' AND conrelid IN ${oidsCaptura} AND NOT convalidated ORDER BY 1`),[]);
});

test('CA-007: entre tablas de un laboratorio, cada llave foránea de Captura incluye laboratory_id en ambos lados',async()=>{
  assert.deepEqual(await filas(`WITH lab AS (SELECT attrelid,attnum FROM pg_attribute WHERE attname='laboratory_id' AND NOT attisdropped)
    SELECT c.conrelid::regclass::text||' · '||c.conname AS x FROM pg_constraint c
    JOIN lab a ON a.attrelid=c.conrelid JOIN lab b ON b.attrelid=c.confrelid
    WHERE c.contype='f' AND c.conrelid IN ${oidsCaptura}
      AND NOT EXISTS(SELECT 1 FROM unnest(c.conkey,c.confkey) AS k(origen,destino) WHERE k.origen=a.attnum AND k.destino=b.attnum)
    ORDER BY 1`),[]);
});

// Catálogos fijos del sistema, iguales para todos los laboratorios, con llave primaria global: la SPEC (R-07, CA-007) los
// exceptúa por decisión de David del 2026-10-21, siempre que sean inmutables (prueba siguiente).
const GLOBALES={capture_system_reasons:'catálogo fijo de motivos del sistema (descuento, fecha_compromiso); PK (kind, code)'};
test('CA-007: cada tabla de Captura salvo los catálogos globales declarados tiene laboratory_id, lo ata al laboratorio por llave foránea y lo incluye en su llave primaria',async()=>{
  const sinColumna=await filas(`SELECT c.relname AS x FROM pg_class c WHERE c.oid IN ${oidsCaptura}
    AND NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND NOT a.attisdropped) ORDER BY 1`);
  assert.deepEqual(sinColumna,Object.keys(GLOBALES).sort(),'sin columna laboratory_id');
  const lab=`FROM pg_class t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attname='laboratory_id' AND NOT a.attisdropped WHERE t.oid IN ${oidsCaptura}`;
  assert.deepEqual(await filas(`SELECT t.relname AS x ${lab} AND NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=t.oid AND c.contype='f' AND a.attnum=ANY(c.conkey)) ORDER BY 1`),[],'sin llave foránea con laboratory_id');
  assert.deepEqual(await filas(`SELECT t.relname AS x ${lab} AND NOT EXISTS(SELECT 1 FROM pg_constraint p WHERE p.conrelid=t.oid AND p.contype='p' AND a.attnum=ANY(p.conkey)) ORDER BY 1`),[],'llave primaria sin laboratory_id');
});

test('CA-007: los catálogos globales son inmutables: la API solo los lee y la base rechaza cambiarlos o borrarlos',async()=>{
  for(const tabla of Object.keys(GLOBALES)){
    const{rows:[p]}=await owner.query(`SELECT has_table_privilege('innovatech_api',$1,'SELECT') s,
      has_table_privilege('innovatech_api',$1,'INSERT') i,has_table_privilege('innovatech_api',$1,'UPDATE') u,has_table_privilege('innovatech_api',$1,'DELETE') d`,[`public.${tabla}`]);
    assert.deepEqual(p,{s:true,i:false,u:false,d:false},tabla);
    for(const sql of[`UPDATE public.${tabla} SET label=label`,`DELETE FROM public.${tabla}`]){
      const c=await owner.connect();
      try{await c.query('BEGIN');await assert.rejects(c.query(sql),/immutable historical record/,`${tabla}: ${sql}`);}finally{await c.query('ROLLBACK');c.release();}
    }
  }
});
