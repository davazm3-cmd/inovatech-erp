import {crearMotorFlujo} from '../../../../shared/flujo/motor.js';
import {prepararOperacion} from '../../../../shared/flujo/operacion.js';
import {leerUnidades, leerEstructura, leerHistorial, leerUnidadesDeOrden} from '../modulos/produccion.js';
import {leerNoConformidades} from '../modulos/calidad.js';
import {labScope,isoText} from '../comun.js';
import {contexto, precisionPronostico} from './inteligencia.js';
import {crearCacheLectura,frescuraDeLista,congelarLectura} from './salud-cache.js';
import {ambito} from '../ajustes/index.js';
import {crearColaConsultas} from '../cola-consultas.js';
import {crearTrazaDominioProduccion,medirAsync,medirSync} from './p7-production-trace.js';
import {construirVersion,serializarVersion,persistirTrasConfirmar,persistirRemotaTrasConfirmar,cargarVersion,filasDePagina,paginaRemota,versionEnMemoria} from './version-tablero.js';
import {obtenerHiloTablero} from './tablero-hilo-cliente.js';

const unidadesEntregadasPorPreparacion=new WeakMap();
const contextosComerciales=new WeakMap();
const versionesPorPreparacion=new WeakMap();

// Versión compacta (sprint 2) de una preparación proyectada: una por preparación y clave de facetas de fila, hecha con
// las mismas filas memorizadas que acaba de usar el modelo del actor. Null si la preparación no es la congelada
// compartida o si falta alguna fila memorizada (el corte cae entonces al formato de bloques).
function versionDePreparado(preparado) {
  const base=preparado.__base??preparado,facetas=preparado.__facetas??FACETAS_TODAS;
  if(!Object.isFrozen(base))return null;
  const clave=claveFacetasFila(facetas);
  let porClave=versionesPorPreparacion.get(base);
  if(!porClave){porClave=new Map();versionesPorPreparacion.set(base,porClave);}
  let v=porClave.get(clave);
  if(v)return v;
  const memo=unidadesEntregadasPorPreparacion.get(base)?.get(clave);
  if(!memo)return null;
  v=construirVersion({memo,entrada:preparado.entrada,clave,plazos:preparado.parametros?.plazos??null});
  if(v)porClave.set(clave,v);
  return v;
}

// Autorización sintética del productor único del tablero (P7, opción A): la unión, declarada en un solo lugar, de los
// permisos con alcance laboratorio que consultan leerDatosTablero, contexto() y precisionPronostico. La preparación se
// produce con todas las fuentes y cada actor recibe una proyección según sus facetas reales. La prueba
// «el productor consulta exactamente los permisos declarados» (tablero-autorizacion-productor.test.js) falla si el camino
// del productor empieza a consultar un permiso que no está aquí.
export const PERMISOS_PRODUCTOR_TABLERO=Object.freeze(['produccion.leer','ordenes.leer','calidad.leer','inteligencia.leer',
  'inteligencia.gestionar','ordenes.economia','finanzas.leer','finanzas.cxp','inventario.leer','inventario.costos',
  'destajo.leer','nomina.leer',...ambito('produccion.costos').leer]);
export function autorizacionProductorTablero() {
  return Object.freeze({user_id:null,session_id:null,sintetica:'productor_tablero',
    grants:Object.freeze([...new Set(PERMISOS_PRODUCTOR_TABLERO)].map(permission=>Object.freeze({permission,scope:'laboratorio'})))});
}

// Facetas de visibilidad del actor real: las mismas cinco que hoy forman parte de la clave de la caché del tablero.
export function facetasDe(auth) {
  return Object.freeze({economia:['ordenes.economia','finanzas.leer'].some(p=>labScope(auth,p)),
    costos:ambito('produccion.costos').leer.some(p=>labScope(auth,p)),
    comercial:labScope(auth,'ordenes.leer'),ncs:['produccion.leer','calidad.leer'].some(p=>labScope(auth,p)),
    bi:labScope(auth,'inteligencia.leer')});
}
const FACETAS_TODAS=Object.freeze({economia:true,costos:true,comercial:true,ncs:true,bi:true});
// Solo comercial y ncs cambian la fila derivada de una UP (orden adaptada y no conformidades): parten la memo del motor.
export const claveFacetasFila=f=>`${f.comercial?'c':'-'}${f.ncs?'n':'-'}`;
export const claveFacetas=f=>`${f.economia?'e':'-'}${f.costos?'$':'-'}${f.comercial?'c':'-'}${f.ncs?'n':'-'}${f.bi?'b':'-'}`;

// Proyección por actor como ENTRADA del modelo (P7, opción A): sobre la preparación única (producida con todas las
// fuentes) devuelve la preparación que ese actor habría obtenido con su propia autorización. No muta la preparación
// congelada; conserva la referencia a la base (`__base`) para que la memo de UP derivadas se comparta por combinación de
// facetas que alteran la fila. Con todas las facetas devuelve la misma referencia.
export function proyectarPreparado(preparado,facetas) {
  if(facetas.economia&&facetas.costos&&facetas.comercial&&facetas.ncs&&facetas.bi)return preparado;
  const base=preparado.__base??preparado;
  const parametros={...preparado.parametros,
    ...(facetas.costos?{}:{costs:null}),
    ...(facetas.bi?{}:{forecastAccuracy:[],forecastEstado:'sin_permiso'})};
  const entrada=facetas.comercial&&facetas.ncs?preparado.entrada:{...preparado.entrada,
    ...(facetas.comercial?{}:{ordersById:{}}),
    ...(facetas.ncs?{}:{ncsPorUnidad:{},ncsAbiertas:[]})};
  // Sin costos: el payload del ámbito «produccion.costos» no sale en la estructura (como hoy en leerEstructura).
  const estructura=facetas.costos?preparado.estructura:{...preparado.estructura,costs_visible:false,
    settings:Object.fromEntries(Object.entries(preparado.estructura?.settings??{}).filter(([k])=>k!=='produccion.costos'))};
  // Como el canónico: economyVisible y hayOrdenes viajan dentro del contexto comercial (prepararOperacion); sin
  // ordenes.leer son false y null aunque el actor tenga economía.
  return {...preparado,__base:base,__facetas:facetas,parametros,entrada,estructura,
    orders:facetas.comercial?preparado.orders:[],ordersById:facetas.comercial?preparado.ordersById:{},
    hayOrdenes:facetas.comercial?preparado.hayOrdenes:null,
    economyVisible:facetas.comercial&&facetas.economia&&Boolean(preparado.economyVisible),costsVisible:facetas.costos&&Boolean(preparado.costsVisible)};
}

// Fin del día civil en la zona del laboratorio, independiente de TZ del proceso.
export function crearFinDeDiaEnZona(timezone) {
  const parts = new Intl.DateTimeFormat('sv-SE', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
  const dates = new Map();
  return day => {
    if (!day) return null;
    if (dates.has(day)) return dates.get(day);
    const target = Date.parse(`${day}T23:59:59Z`);
    let value = target;
    for (let i = 0; i < 3; i++) {
      const p = Object.fromEntries(parts.formatToParts(new Date(value)).map(x => [x.type, x.value]));
      const local = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
      value += target - local;
    }
    dates.set(day,value);
    return value;
  };
}
export const finDeDiaEnZona = (day,timezone) => crearFinDeDiaEnZona(timezone)(day);

// El motor no necesita cartera, materiales de toda la orden ni datos para dibujar su listado administrativo.
async function contextoComercial(c,config,unidades) {
  const ids=[...new Set([...unidades.items,...unidades.pending].map(u=>u.order_id))];
  let cache=contextosComerciales.get(config);
  if(!cache){cache=crearCacheLectura({nombre:'contexto_comercial',limite:4});contextosComerciales.set(config,cache);}
  const base=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,ids},async client=>
    congelarLectura(await contextoComercialCanonico(client,config,ids)));
  return {...base,today:unidades.today,economy_visible:unidades.economy_visible};
}

async function contextoComercialCanonico(c,config,ids) {
  const items=(await c.query(`SELECT o.id AS order_id,oa.folio,h.patient_reference,d.id AS dentist_id,d.display_name AS dentist_name,
    cu.id AS customer_id,cu.kind AS customer_kind,cu.display_name AS customer_name,s.code AS site_code,
    (o.submitted_at AT TIME ZONE $2)::date::text AS submitted_day,
    (SELECT json_agg(json_build_object('name',cv.display_name,'quantity',wv.quantity::text) ORDER BY w.position)
      FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL) AS works
    FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    LEFT JOIN sites s ON (s.laboratory_id,s.id)=(oa.laboratory_id,oa.site_id)
    WHERE o.laboratory_id=$1 AND o.id=ANY($3::uuid[])`,[config.labId,config.laboratoryTimezone,ids])).rows;
  // Captura: un borrador o una orden cancelada no cuentan como «hay órdenes».
  const hay = ids.length>0 || (await c.query(`SELECT EXISTS(SELECT 1 FROM orders o JOIN order_admin oa
    ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL) AS hay`,[config.labId])).rows[0].hay;
  return {items,hay_ordenes:hay};
}

function adaptarContexto(o,hoy) {
  return {id:o.order_id,code:o.folio,patient:o.patient_reference,doctor:o.dentist_name,doctorId:o.dentist_id,
    customerId:o.customer_id,customerName:o.customer_name,customerKind:o.customer_kind,
    clinicaId:o.customer_kind==='clinic' ? o.customer_id : null,independiente:o.customer_kind==='independent_dentist',sede:o.site_code,today:o.submitted_day===hoy,
    work:(o.works ?? []).map(w=>`${w.name}${Number(w.quantity)>1 ? ` × ${Number(w.quantity)}` : ''}`).join(' + ') || '—'};
}

// Todas las lecturas comparten la transacción del llamador y su autorización.
export async function calcularTablero(c, config, auth,{detalleEntregadas=false}={}) {
  return construirTablero(await leerDatosTablero(c,config,auth,{detalleEntregadas}),config);
}

// Etapa C de LIS-30 (2026-12-07): con una conexión auxiliar libre, el historial de 30 días se lee en ella, con la MISMA
// instantánea (pg_export_snapshot), mientras la conexión principal lee las unidades. Es la misma lectura exacta, solo que
// en paralelo: en Railway con 26k, unidades ≈ 0,9 s e historial ≈ 0,4 s se sumaban en cada preparación del tablero, y
// quien acaba de escribir espera esa preparación (la que arma el refrescador tras su COMMIT). Solo en el refrescador, que
// lee en su propia transacción REPEATABLE READ sin subtransacciones: dentro de un comando (SAVEPOINT business) PostgreSQL
// no exporta la instantánea y el intento abortaría la transacción. Sin auxiliar libre, se lee como antes, en serie.
// Contador de diagnóstico: preparaciones con el historial en paralelo y en serie (pruebas y trazas de Railway).
const historialLecturas={paralelo:0,serie:0};
export const estadisticasHistorialParalelo=()=>({...historialLecturas});
async function historialEnParalelo(c,config,auth,auxiliar,trace){
  if(!auxiliar||(auxiliar.totalCount>0&&auxiliar.idleCount===0))return null;
  // Guarda explícita, no solo por convención: los comandos (SAVEPOINT business) registran alConfirmar en su estado de
  // transacción; ahí pg_export_snapshot fallaría y dejaría la transacción abortada.
  if((c.cliente??c).transaccion?.alConfirmar)return null;
  let segunda=null,descartar=false;
  try {
    const {snapshot}=(await c.query('SELECT pg_export_snapshot() AS snapshot')).rows[0];
    // SET TRANSACTION SNAPSHOT exige un literal: solo el identificador que devolvió PostgreSQL.
    if(!/^[0-9a-f]+-[0-9a-f]+-[0-9]+$/i.test(snapshot))return null;
    segunda=await auxiliar.connect();
    await segunda.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await segunda.query(`SET TRANSACTION SNAPSHOT '${snapshot}'`);
    // El historial toma «hoy» de transaction_timestamp(), que en la auxiliar es el de su propio BEGIN: si las dos
    // transacciones quedaron en días distintos del laboratorio (medianoche en medio), se lee en serie.
    const dia=`SELECT (transaction_timestamp() AT TIME ZONE $1)::date::text AS d`;
    const [d1,d2]=(await Promise.all([c,segunda].map(x=>x.query(dia,[config.laboratoryTimezone])))).map(r=>r.rows[0].d);
    if(d1!==d2)throw Error('día distinto');
    // Misma instantánea: comparte el estado por transacción de las cachés (huella de catálogo) en vez de recalcularlo.
    const estado=(c.cliente??c).transaccion;
    if(estado)segunda.transaccion=estado;
  } catch {
    if(segunda){try{await segunda.query('ROLLBACK');}catch{descartar=true;}segunda.release(descartar);}
    return null;
  }
  const lectura=medirAsync(trace,'leer_historial',()=>leerHistorial(segunda,config,{query:{dias:30}},auth));
  return {lectura,cerrar:async()=>{delete segunda.transaccion;try{await segunda.query('ROLLBACK');}catch{descartar=true;}segunda.release(descartar);}};
}

async function leerDatosTablero(c,config,auth,{detalleEntregadas=false}={},trace=null,auxiliar=null) {
  const paralelo=await historialEnParalelo(c,config,auth,auxiliar,trace);
  let unidades,estructura,historial;
  try {
    // listaUnidades cambia plan_cache_mode solo para su sentencia preparada;
    // terminarla antes de las otras lecturas conserva ese alcance.
    const principal=(async()=>{
      unidades=await medirAsync(trace,'leer_unidades',()=>
        leerUnidades(c,config,{query:{dias_entregadas:30}},auth,{detalleEntregadas}));
      estructura=await medirAsync(trace,'leer_estructura',()=>leerEstructura(c,config,{query:{}},auth));
    })();
    // allSettled: la conexión auxiliar se cierra solo después de que terminen las dos lecturas.
    const [p,h]=await Promise.allSettled([principal,paralelo?.lectura]);
    if(p.status==='rejected')throw p.reason;
    if(h.status==='rejected')throw h.reason;
    historial=paralelo?h.value:await medirAsync(trace,'leer_historial',()=>leerHistorial(c,config,{query:{dias:30}},auth));
    historialLecturas[paralelo?'paralelo':'serie']++;
  } finally { await paralelo?.cerrar(); }
  const lecturas=crearColaConsultas(c);
  const precision=async()=>{
    if(!labScope(auth,'inteligencia.leer'))return {estado:'sin_permiso'};
    const ctx = await contexto(lecturas, config, auth);
    return {estado:'ok',datos:{precision:await precisionPronostico(lecturas,{...ctx,hoy:unidades.today})}};
  };
  const [ordenes,ncs,bi]=await Promise.all([
    labScope(auth,'ordenes.leer')?medirAsync(trace,'contexto_comercial',()=>contextoComercial(lecturas,config,unidades)):null,
    ['produccion.leer','calidad.leer'].some(p=>labScope(auth,p))?
      medirAsync(trace,'leer_no_conformidades',()=>leerNoConformidades(lecturas,config,{query:{}},auth,true)):null,
    medirAsync(trace,'leer_precision',precision),
  ]);
  return {unidades,estructura,historial,ordenes,ncs,bi};
}

// Reutiliza fuentes SQL, nunca el motor ni el reloj de la presentación. La
// vigencia termina en la hora en punto o al cambiar la fecha civil (las entregadas
// y el historial que lleva dentro son de días completos). No se usa una edad arbitraria como garantía.
// Una lectura del tablero por configuración: la caché de la preparación única (sin facetas en la clave) y la memo del
// resumen por generación, facetas y segundo de reloj.
const lecturasTablero=new WeakMap();
const registrarHilo=(fase,e)=>console.error(JSON.stringify({level:'error',where:`tablero-hilo:${fase}`,code:e?.code??null,message:String(e?.message??e).slice(0,300)}));
const RESUMENES_POR_PREPARACION=8;
// Modelos completos compartidos por los cortes del mismo segundo (sprint 4a): pocos, porque cada uno pesa ≈10 MB.
const MODELOS_POR_PREPARACION=2;
// Núcleo del tablero (sprint 8): todo el trabajo de CPU sobre una preparación ya congelada, sin base de datos. Lo usa
// la lectura en este hilo y el hilo del tablero (tablero-hilo.js) con las mismas funciones, para que las dos rutas den
// exactamente lo mismo. `t` es el reloj de la transacción del lector ({ahora, instante}).
export function crearNucleoTablero(config) {
  // Modelos completos compartidos por los cortes del mismo segundo (sprint 4a): pocos, porque cada uno pesa ≈10 MB.
  const modelos=new WeakMap();
  // Modelo completo compartido por segundo y facetas (sprint 4a): los cortes y el Resumen del mismo segundo construyen
  // un solo modelo (20 cortes simultáneos = 1–2 modelos). El modelo compartido no se modifica: el corte filtra y ordena
  // copias del arreglo y el resumen crea objetos nuevos. Cambio de diseño declarado, como el del Resumen en el sprint 1:
  // el reloj del modelo es el de quien lo construyó dentro de ese segundo; la hora del corte (`corte`) sigue siendo la
  // de su transacción.
  const modeloDelSegundo=(preparacion,t,facetas,trace,conVersion)=>{
    const {stations,preparado}=preparacion;
    const segundo=Math.floor(Number(t.instante)/1000),clave=`${claveFacetas(facetas)}:${segundo}`;
    let porClave=modelos.get(preparado);
    if(!porClave){porClave=new Map();modelos.set(preparado,porClave);}
    let entrada=porClave.get(clave);
    if(!entrada){
      const proyectado=proyectarPreparado(preparado,facetas);
      entrada={proyectado,data:medirSync(trace,'construir_preparado',()=>construirPreparado({stations,preparado:proyectado},config,false,t.ahora,trace))};
      while(porClave.size>=MODELOS_POR_PREPARACION)porClave.delete(porClave.keys().next().value);
      porClave.set(clave,entrada);
    }else trace?.sync('modelo_compartido',()=>null);
    if(conVersion&&!entrada.data.version)entrada.data.version=medirSync(trace,'version_tablero',()=>versionDePreparado(entrada.proyectado));
    return entrada.data;
  };
  // El modelo del actor: propio (exacto a su reloj) o el compartido del segundo; con `version`, también la versión compacta.
  const modelo=(preparacion,t,facetas,trace,{compartirSegundo=false,version=false}={})=>{
    if(compartirSegundo)return modeloDelSegundo(preparacion,t,facetas,trace,Boolean(version));
    const {stations,preparado}=preparacion;
    // transaction_timestamp es constante durante esta lectura, incluso
    // si el cálculo termina después de una frontera de su ventana.
    const proyectado=proyectarPreparado(preparado,facetas);
    const data=medirSync(trace,'construir_preparado',()=>construirPreparado({stations,preparado:proyectado},config,false,t.ahora,trace));
    // Corte (sprint 2): la versión compacta de esta preparación y facetas de fila, construida tras el modelo.
    if(version)data.version=medirSync(trace,'version_tablero',()=>versionDePreparado(proyectado));
    return data;
  };
  // Lo que guarda el corte del actor: posiciones de sus filas en la versión compacta, o las filas (formato de bloques).
  const corte=(preparacion,t,{facetas,filtros,version=false,compartirSegundo=false},trace)=>{
    const data=modelo(preparacion,t,facetas,trace,{compartirSegundo,version});
    const items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,filtros,data.hoy,data.motor,config.laboratoryTimezone)),
      data.motor,data.model.stations,filtros.vista);
    const v=data.version;
    if(v&&v.total===data.model.units.length){
      // Posición de cada fila del actor en la versión: model.units y la versión siguen el mismo orden del motor.
      const indice=new Map(data.model.units.map((u,i)=>[u,i]));
      const posiciones=items.map(u=>indice.get(u));
      if(posiciones.every(Number.isSafeInteger))
        return {summary:resumenTablero(data),version:v,posiciones,reloj:data.parametros.now,economia:facetas.economia};
    }
    return {summary:resumenTablero(data),items};
  };
  const resumen=(preparacion,t,facetas,trace)=>congelarLectura(resumenTablero(modeloDelSegundo(preparacion,t,facetas,trace,false)));
  // Sprint 3: la versión de la clave de facetas completa, construida y serializada fuera de las peticiones.
  const precalcular=async(preparacion,t)=>{
    const {stations,preparado}=preparacion;
    construirPreparado({stations,preparado},config,false,t.ahora);
    const v=versionDePreparado(preparado);
    if(v&&!v.payload)v.payload=serializarVersion(v).catch(()=>null);
    if(v?.payload)await v.payload;
    return Boolean(v);
  };
  return {modelo,corte,resumen,precalcular};
}

// La misma configuración con el hilo del tablero apagado, una por configuración (para que compartan caché): para quien
// necesita el modelo completo del actor (lectura(c,auth)), que solo existe en el hilo principal. Pruebas y sondas.
const sinHilo=new WeakMap();
export function sinHiloTablero(config) {
  let s=sinHilo.get(config);
  if(!s){s=Object.freeze({...config,tablero:Object.freeze({...config.tablero,hilo:false})});sinHilo.set(config,s);}
  return s;
}

export function crearLecturaTablero(config) {
  let compartido=lecturasTablero.get(config);
  if(!compartido){
    // LIS-30 (David, 2026-11-20): el corte de la lista acepta una foto de hasta 30 s (`foto`); el resumen, el refrescador y
    // los demás lectores de la preparación siguen exactos.
    compartido={cache:crearCacheLectura({nombre:'tablero',limite:4,vigencia:raw=>raw.vence_ms,vigenciaDesde:raw=>raw.desde_ms,
      ...frescuraDeLista(config)}),resumenes:new WeakMap(),vigencias:new Set(),ultimoCorte:-Infinity,ultimaPrecalculada:-Infinity,
      auxiliar:null};
    lecturasTablero.set(config,compartido);
  }
  const {cache,resumenes}=compartido;
  const nucleo=compartido.nucleo??=crearNucleoTablero(config);
  const hilo=config.tablero?.hilo?obtenerHiloTablero(config):null;
  const reloj=async c=>(await c.query(`SELECT ${isoText('transaction_timestamp()')} AS ahora,
    (extract(epoch FROM transaction_timestamp())*1000)::text AS instante,
    (transaction_timestamp() AT TIME ZONE $1)::date::text AS hoy`,[config.laboratoryTimezone])).rows[0];
  // Preparación única por generación (P7, opción A): la clave de la caché no lleva la visibilidad del actor ni el
  // detalle de entregadas; el productor lee todas las fuentes con la autorización sintética y siempre con detalle, y
  // cada actor recibe una proyección (proyectarPreparado) construida con su reloj.
  const leer=async(c,trace,opciones={})=>{
    const t=await medirAsync(trace,'reloj',()=>reloj(c));
    const ctx={lab:config.labId,tz:config.laboratoryTimezone,hoy:t.hoy,ahora:t.instante};
    // D-A5c: quien produce una versión (lector o refrescador) avisa su vigencia en cuanto conoce sus límites, para que
    // el refrescador programe la reconstrucción en la frontera (hora en punto, día civil) y no la
    // pague un lector. El aviso sale del productor, no del registro: la entrada se registra antes de calcularse.
    const avisarVigencia=v=>{for(const f of compartido.vigencias)try{f(v);}catch{/* el aviso nunca afecta al productor */}};
    const raw=await medirAsync(trace,'espera_cache',()=>cache(c,ctx,async client=>{
        // Vigencia: medianoche y hora en punto. El historial y las entregadas que lleva dentro son de días completos, así que
        // un evento (2026-12-07) o una entrega (2026-12-15) que cumple 30 días ya no la vence.
        const bounds=await medirAsync(trace,'limites_vigencia',async()=>(await client.query(`SELECT (extract(epoch FROM least(
          (($1::date+1)::timestamp AT TIME ZONE $2),
          ((date_trunc('hour',transaction_timestamp() AT TIME ZONE $2)+interval '1 hour') AT TIME ZONE $2)))*1000)::text AS vence,
          (extract(epoch FROM greatest(($1::date::timestamp AT TIME ZONE $2),
            (date_trunc('hour',transaction_timestamp() AT TIME ZONE $2) AT TIME ZONE $2)))*1000)::text AS desde`,[t.hoy,config.laboratoryTimezone])).rows[0]);
        const source=await medirAsync(trace,'leer_datos_tablero',()=>leerDatosTablero(client,config,autorizacionProductorTablero(),{detalleEntregadas:true},trace,
          opciones.paralelo===true?compartido.auxiliar:null));
        const vigencia={vence_ms:Math.floor(Number(bounds.vence))-1,desde_ms:Math.ceil(Number(bounds.desde))+1};
        // Sprint 8: con el hilo del tablero, la preparación se arma y se queda allá; la caché guarda solo su asa.
        // Si el hilo no puede (no arranca, cae o la fuente no se copia), se prepara aquí: la entrada nace sin asa y
        // todo lo de esa generación se calcula en este hilo, igual que con el hilo apagado.
        if(hilo){
          const asa=await medirAsync(trace,'preparar_tablero',()=>hilo.preparar(source)).catch(e=>{registrarHilo('preparar',e);return null;});
          if(asa){
            avisarVigencia(vigencia);
            return congelarLectura({preparacion:asa,...vigencia});
          }
        }
        const preparation=medirSync(trace,'preparar_tablero',()=>prepararTablero(source,config));
        avisarVigencia(vigencia);
        return medirSync(trace,'congelar_preparacion',()=>congelarLectura({preparacion:preparation,...vigencia}));
      },opciones));
    return {t,raw};
  };
  // El trabajo de CPU sobre una preparación (modelo del segundo, corte, resumen, versión) vive en el núcleo: en este hilo
  // (`nucleo`) o, con config.tablero.hilo (sprint 8), en el hilo del tablero (tablero-hilo.js), que guarda las
  // preparaciones y responde con lo que el corte necesita (posiciones, resumen y descriptor de la versión).
  const enHilo=raw=>hilo!==null&&raw.preparacion?.hilo===true;
  // Una preparación que el hilo ya no tiene (lo reiniciaron tras una caída o la expulsó): el corte se calcula aquí, exacto,
  // con la instantánea de su transacción y sin la caché. Camino de excepción: no debería pasar con el hilo sano.
  const prepararAqui=async c=>congelarLectura(prepararTablero(await leerDatosTablero(c,config,autorizacionProductorTablero(),{detalleEntregadas:true}),config));
  // options.foto / options.meta: la foto de la lista y la hora de su instantánea (LIS-30); sin ellas, exacto.
  const calcular=async(c,auth,options={})=>{
    const trace=crearTrazaDominioProduccion();
    try {
      const {t,raw}=await leer(c,trace,{foto:options.foto===true,esperarReserva:options.esperarReserva!==false,meta:options.meta??null});
      if(enHilo(raw))throw new Error('Con el hilo del tablero, el corte se pide con corte()');
      if(options.compartirSegundo&&options.version)compartido.ultimoCorte=Date.now();
      return nucleo.modelo(raw.preparacion,t,facetasDe(auth),trace,options);
    } finally { trace?.finish(); }
  };
  // Corte del tablero de Producción (sprint 8): lo que guarda la consulta. {summary, version, posiciones, reloj, economia}
  // sobre la versión compacta, o {summary, items} (formato de bloques) si no hay versión o se pidió así.
  calcular.corte=async(c,auth,filtros,options={})=>{
    const trace=crearTrazaDominioProduccion();
    try {
      const {t,raw}=await leer(c,trace,{foto:options.foto===true,esperarReserva:options.esperarReserva!==false,meta:options.meta??null});
      const pedido={facetas:facetasDe(auth),filtros,version:options.version===true,compartirSegundo:options.compartirSegundo===true};
      if(pedido.version&&pedido.compartirSegundo)compartido.ultimoCorte=Date.now();
      if(enHilo(raw)){
        try { return await hilo.corte(raw.preparacion,t,pedido); }
        catch(e) { if(e?.code!=='PREPARACION_DESCONOCIDA')throw e;registrarHilo('corte',e); }
        // Calculado con la instantánea de esta transacción: su hora es la de la transacción, no la de la foto.
        if(options.meta)options.meta.calculado_en=new Date(Number(t.instante)).toISOString();
        return nucleo.corte(await prepararAqui(c),t,{...pedido,compartirSegundo:false},trace);
      }
      return nucleo.corte(raw.preparacion,t,pedido,trace);
    } finally { trace?.finish(); }
  };
  // Resumen compartido por generación, facetas y segundo de reloj: dos lectores con la misma preparación y facetas en el
  // mismo segundo reciben el mismo resumen (cambio de diseño declarado en el sprint 1; la respuesta conserva el
  // `parametros.now` de quien lo calculó dentro de ese segundo). Sin la memo, 20 lectores simultáneos serializan en el
  // hilo 20 construcciones del modelo (B0: 530–740 ms de p95 con la caché acertando).
  calcular.resumen=(c,auth)=>calcular.resumenFacetas(c,facetasDe(auth));
  // conVigencia: devuelve también la vigencia de la preparación usada, para quien guarde el resumen más allá de la petición.
  // toleranciaMs: si la hora en punto pasa mientras este lector espera la preparación, usa la nueva en vez de preparar otra.
  calcular.resumenFacetas=async(c,facetas,{conVigencia=false,toleranciaMs=0}={})=>{
    const trace=crearTrazaDominioProduccion();
    try {
      const leido=await leer(c,trace,{toleranciaMs}),{raw}=leido;
      // Una preparación posterior al reloj de esta transacción se resume con la hora en que empieza a valer (mismo día: va en
      // la clave), no con un reloj anterior a sus datos.
      const t=Number(leido.t.instante)<raw.desde_ms?{...leido.t,instante:String(raw.desde_ms),ahora:new Date(raw.desde_ms).toISOString().replace('Z','000Z')}:leido.t;
      const preparacion=raw.preparacion;
      const segundo=Math.floor(Number(t.instante)/1000),clave=`${claveFacetas(facetas)}:${segundo}`;
      let porClave=resumenes.get(preparacion);
      if(!porClave){porClave=new Map();resumenes.set(preparacion,porClave);}
      // Se memoriza la construcción en vuelo (no solo su resultado): los lectores que llegan mientras el primero construye
      // comparten ese trabajo en vez de construir cada uno (20 simultáneos = 1 construcción). Un fallo se elimina de la
      // memo y se propaga.
      const entregar=resumen=>conVigencia?Promise.resolve(resumen).then(r=>({resumen:r,vence_ms:raw.vence_ms,desde_ms:raw.desde_ms})):resumen;
      let resumen=porClave.get(clave);
      if(resumen){trace?.sync('resumen_memo',()=>null);return entregar(resumen);}
      resumen=(async()=>{
        if(!enHilo(raw))return nucleo.resumen(preparacion,t,facetas,trace);
        try { return congelarLectura(await hilo.resumen(preparacion,t,facetas)); }
        catch(e) { if(e?.code!=='PREPARACION_DESCONOCIDA')throw e;registrarHilo('resumen',e); }
        // El de excepción sale de otra instantánea (la de esta transacción): no se comparte con los demás lectores.
        const propio=nucleo.resumen(await prepararAqui(c),t,facetas,trace);
        queueMicrotask(()=>{if(porClave.get(clave)===resumen)porClave.delete(clave);});
        return propio;
      })();
      resumen.catch(()=>{if(porClave.get(clave)===resumen)porClave.delete(clave);});
      if(porClave.size>=RESUMENES_POR_PREPARACION)porClave.delete(porClave.keys().next().value);
      porClave.set(clave,resumen);
      return entregar(resumen);
    } finally { trace?.finish(); }
  };
  // Refrescador: puebla la preparación por el mismo camino, sin esperar la reserva que él mismo libera (alRegistrar se
  // llama al registrar la entrada en la caché). Devuelve si la entrada producida ya está fuera de su vigencia (frontera
  // temporal cruzada durante el refresco) para que el refrescador programe otro.
  calcular.preparar=async(c,{alRegistrar=null}={})=>{
    const {t,raw}=await leer(c,null,{esperarReserva:false,alRegistrar,paralelo:true});
    const instante=Number(t.instante);
    return {vigente:!(instante<raw.desde_ms||instante>=raw.vence_ms),vence_ms:raw.vence_ms,desde_ms:raw.desde_ms};
  };
  // Sprint 3: el refrescador deja también la versión compacta de la clave de facetas completa (la de los perfiles con
  // órdenes y no conformidades) construida y serializada, fuera de las peticiones: el primer corte de la generación solo
  // la inserta, y la memo de filas que llena este modelo acelera el modelo de ese corte. Solo si hubo cortes de
  // Producción en los últimos diez minutos Y alguno llegó después de la última versión precalculada: con escrituras
  // continuas se precalcula a lo sumo una versión por tanda de cortes, no una por refresco (medido: con 1 escritura/s y
  // sin esta condición, 95 versiones en 120 s, transitorio de 755 MB y RSS de 559 MiB).
  calcular.cortesRecientes=()=>Date.now()-compartido.ultimoCorte<10*60_000&&compartido.ultimoCorte>compartido.ultimaPrecalculada;
  calcular.precalcularVersion=async c=>{
    compartido.ultimaPrecalculada=Date.now();
    const {t,raw}=await leer(c,null,{esperarReserva:false});
    if(enHilo(raw))return hilo.precalcular(raw.preparacion,t).catch(e=>{if(e?.code==='PREPARACION_DESCONOCIDA')return false;throw e;});
    return nucleo.precalcular(raw.preparacion,t);
  };
  // Versión del corte (sprint 8): guardarla tras el COMMIT y leer sus páginas, en este hilo o en el del tablero.
  calcular.persistirVersion=(c,pool,version)=>version?.remota?persistirRemotaTrasConfirmar(c,pool,config,hilo,version):persistirTrasConfirmar(c,pool,config,version);
  calcular.paginaVersion=async(c,descriptor,posiciones)=>{
    const nowMs=new Date(descriptor.reloj).getTime();
    // Con el hilo, una versión construida aquí (camino de excepción) también se sirve de la memoria de este hilo.
    if(!hilo||versionEnMemoria(descriptor.id)){
      const v=await cargarVersion(c,config,descriptor.id);
      return v?filasDePagina(v,posiciones,nowMs,descriptor.economia):null;
    }
    return paginaRemota(c,config,hilo,descriptor.id,posiciones,nowMs,descriptor.economia);
  };
  calcular.hilo=hilo;
  // Conexión auxiliar (pool max=1) del módulo de Producción para el historial en paralelo; la cierra quien la creó.
  calcular.usarAuxiliar=pool=>{compartido.auxiliar=pool;return ()=>{if(compartido.auxiliar===pool)compartido.auxiliar=null;};};
  calcular.reservar=()=>cache.reservar();
  calcular.liberarReserva=n=>cache.liberarReserva(n);
  // Suscripción a las vigencias de las versiones producidas ({vence_ms,desde_ms}); devuelve la baja.
  calcular.alProducir=f=>{compartido.vigencias.add(f);return ()=>compartido.vigencias.delete(f);};
  return calcular;
}

export async function unidadesBajoDemanda(c,config,auth,{orderId,unitId}) {
  if (unitId) {
    const row=(await c.query('SELECT order_id FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0];
    if (!row) return [];
    orderId=row.order_id;
  }
  const unidades=await leerUnidadesDeOrden(c,config,auth,orderId,null);
  const estructura=await leerEstructura(c,config,{query:{}},auth);
  const items=construirTablero({unidades,estructura,historial:{},ordenes:null,ncs:null,bi:{estado:'sin_permiso'}},config,true).model.units
    .map(u=>u.status==='cancelada' ? {...u,estadoCodigo:'CANCELADA',estado:'Cancelada',sla:'cancelada',bufferH:null,etaTs:null,estimacionIncompleta:false} : u);
  return unitId ? items.filter(u=>u.uuid===unitId) : items;
}

function construirTablero(raw, config, detalle = false) {
  return construirPreparado(prepararTablero(raw,config),config,detalle);
}

export function prepararTablero(raw,config) {
  const {estructura}=raw;
  const stations = estructura.stations.filter(s => s.active && s.on_board)
    .sort((a,b) => a.ordinal-b.ordinal || a.code.localeCompare(b.code))
    .map(s => ({id: s.code, uuid: s.id, label: s.label, kind: s.kind, responsable: s.responsible}));
  const preparado = prepararOperacion(raw, stations, config.laboratoryTimezone,adaptarContexto);
  return {stations,preparado};
}

function construirPreparado({stations,preparado},config,detalle=false,ahora=null,trace=null) {
  const p = ahora===null?preparado.parametros:{...preparado.parametros,now:ahora};
  let unidadesEntregadas;
  // La memo de UP derivadas vive en la preparación congelada (la base de una proyección) y se parte por la combinación
  // de facetas que alteran la fila; las demás facetas comparten la misma derivación.
  const base=preparado.__base??preparado,facetas=preparado.__facetas??FACETAS_TODAS;
  if(Object.isFrozen(base)){
    let porFacetas=unidadesEntregadasPorPreparacion.get(base);
    if(!porFacetas){porFacetas=new Map();unidadesEntregadasPorPreparacion.set(base,porFacetas);}
    const clave=claveFacetasFila(facetas);
    let map=porFacetas.get(clave);
    if(!map){map=new WeakMap();porFacetas.set(clave,map);}
    unidadesEntregadas={get:u=>map.get(u),set:(u,value)=>map.set(u,congelarLectura(value))};
  }
  const motor = crearMotorFlujo({STATIONS: stations, FLOW_NOW_ISO: p.now, STATION_FLOW: p.stationFlow,
    unidadesEntregadas,unidadesPendientes:unidadesEntregadas,unidadesActivas:unidadesEntregadas,
    PLAZOS: p.plazos ?? {umbralRiesgoH: null, umbralIncumplimientoH: null, jornadaH: null, diasHabiles: null},
    FLOW_HISTORY: p.history, FLOW_COSTS: {...p.costs, disponible: Boolean(p.costs)}, FLOW_EVENT_LABELS: {},
    CONSTRAINT_ACTIONS: p.constraintActions, CAPACITY_FORECAST: p.capacityForecast, FORECAST_ACCURACY: p.forecastAccuracy,
    FORECAST_ESTADO: p.forecastEstado, RESTRICCIONES: p.restricciones ?? {pesos: null, saturacion: null, metaOtd: null},
    timezone: config.laboratoryTimezone, finDeDia: crearFinDeDiaEnZona(config.laboratoryTimezone)});
  if (detalle) return {...preparado,parametros:p,motor,model:{units:motor.deriveProductionUnits(preparado.entrada)}};
  const model = medirSync(trace,'build_flow_model',()=>motor.buildFlowModel(preparado.entrada));
  // `monto` es aditivo en el motor (no entra en ningún cálculo): sin economía se retira de la salida sin recalcular filas.
  if(!facetas.economia)model.units=model.units.map(u=>u.monto==null?u:{...u,monto:null});
  model.eficienciaSerie = motor.flowEfficiencyTrend(model.units);
  model.sla.counts = {atRisk: model.sla.atRisk.length, ordersAtRisk: model.sla.ordersAtRisk.length, live: model.sla.live.length};
  model.sla.buckets = [h => h < 0, h => h >= 0 && h < 6, h => h >= 6 && h < 18, h => h >= 18 && h < 48, h => h >= 48]
    .map(test => model.sla.live.filter(u => test(u.bufferH)).length);
  return {...preparado,parametros:p, model, motor};
}

// No referencia filas: el tamaño de las métricas depende de estaciones y ventana, no del número de UP.
export function resumenTablero({model, parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes}) {
  const compactStation = s => s ? {...s, units: []} : null;
  const constraint = model.constraint ? {...compactStation(model.constraint), siguiente: compactStation(model.constraint.siguiente)} : null;
  // La función nunca cruza JSON, pero su cierre retenía todas las UP mientras
  // se guardaba el corte. El resumen conserva únicamente sus datos publicables.
  const {unitIdDeRef,...publicModel}=model;
  return {parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes,
    model: {...publicModel, units: [], stations: model.stations.map(compactStation), constraint,
      sla: {...model.sla, atRisk: [], ordersAtRisk: [], live: []}, calidad: {...model.calidad, ncRegistros: []}}};
}

const normal = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function coincideUnidad(u, f, today, motor, timezone) {
  if (f.solo_incorporadas && u.pendiente) return false;
  if (f.unidad && u.uuid !== f.unidad) return false;
  if (f.orden && u.orderId !== f.orden) return false;
  if (!f.entregadas && u.delivered) return false;
  if (f.estacion && u.station !== f.estacion) return false;
  if (f.categoria !== 'all' && u.category !== f.categoria) return false;
  if (f.prioridad !== 'all' && u.priority !== f.prioridad) return false;
  if (f.dentista && u.doctorId !== f.dentista) return false;
  if (f.clinica === 'independiente' ? u.independiente !== true : f.clinica && u.clinicaId !== f.clinica) return false;
  if (f.sla !== 'all' && u.sla !== f.sla) return false;
  if (f.solo_prioritarias && u.priority === 'normal') return false;
  if (f.solo_hoy && new Date(u.createdTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today) return false;
  if (f.vista === 'riesgo' && (u.pendiente || u.delivered || u.sla === 'ok')) return false;
  if (f.vista === 'inspeccion') {
    if (u.pendiente || u.delivered) return false;
    const p = motor.partidaDesdeUnidad(u), pendiente = p.enCalidad && !['liberada','rechazada'].includes(p.qualityStatus);
    if (f.inspeccion === 'pendiente' && !pendiente) return false;
    if (f.inspeccion === 'alta' && (!pendiente || p.priority !== 'alta')) return false;
    if (f.inspeccion === 'hoy' && (!p.enCalidad || new Date(u.enteredTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today)) return false;
    if (f.inspeccion === 'bloqueados' && !((p.enCalidad && !p.materialsComplete) || p.qualityStatus === 'rechazada')) return false;
    if (f.inspeccion === 'liberadas' && p.qualityStatus !== 'liberada') return false;
    if (f.inspeccion === 'logistica' && !(p.qualityStatus === 'liberada' && p.deliveryStatus === 'pendiente' && p.estadoCodigo === 'COMPLETADA')) return false;
  }
  return !f.q || [u.id,u.tipo,u.orderCode,u.paciente,u.dentista,u.order?.customerName,u.order?.work].some(v => normal(v).includes(normal(f.q)));
}

// Mantiene el orden del tablero completo: UP en flujo, riesgo, prioridad y espera.
// El ID resuelve empates antes del orden estable del motor; el riesgo usa buffer global.
export function ordenarUnidades(items,motor,stations,vista) {
  const key=u=>u.uuid ?? u.id;
  const stable=[...items].sort((a,b)=>key(a).localeCompare(key(b)));
  if (vista==='riesgo') return stable.sort((a,b)=>(a.bufferH ?? 0)-(b.bufferH ?? 0));
  if (vista==='inspeccion') return items;
  const grouped=motor.groupUnitsByStation(stable);
  const known=new Set(stations.map(s=>s.id));
  return [...stations.flatMap(s=>grouped[s.id] ?? []),...stable.filter(u=>!known.has(u.station))];
}
