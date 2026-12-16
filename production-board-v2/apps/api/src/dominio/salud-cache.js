import {filtroUnidadesSql} from './unidades-elegibles.js';
import {equiposLista} from './inteligencia-modulos.js';
import {saludDato} from './inteligencia.js';
import {evaluarInstantaneasCache} from './instantanea-cache.js';
import {trazaSalud} from './salud-trace.js';

const lecturasInmutables=new WeakSet();
// Solo árboles JSON (sin Date, Map ni objetos con métodos). Se congelan todas
// las referencias antes de compartirlas. El consumidor crea sus campos de reloj
// en una envoltura nueva; nunca modifica estas fuentes.
export function congelarLectura(value) {
  if(lecturasInmutables.has(value))return value;
  const vistas=new WeakSet();let compartible=true;
  function freeze(v){
    if(v===null||typeof v!=='object'){if(typeof v==='function')compartible=false;return;}
    if(lecturasInmutables.has(v))return;
    if(vistas.has(v))return;vistas.add(v);
    const prototype=Object.getPrototypeOf(v);
    if(!Array.isArray(v)&&prototype!==Object.prototype&&prototype!==null){compartible=false;return;}
    // Recorrer las claves sin Object.values ni Object.entries evita arrays
    // temporales por cada UP/campo; el perfil mostró un costo relevante aquí.
    for(const key in v)if(Object.hasOwn(v,key))freeze(v[key]);
    Object.freeze(v);
  }
  freeze(value);
  // La raíz basta para reconocer el árbol compartible en la siguiente lectura.
  // Registrar cada nodo anidado hace crecer permanentemente la tabla WeakSet
  // con todos los objetos del histórico anual, aunque el GC libere sus entradas.
  if(compartible&&value!==null&&typeof value==='object')lecturasInmutables.add(value);
  return value;
}

// Una instancia por aplicación/base. No se reutiliza por edad ni entre bases.
// El token y los datos se leen en la misma instantánea; las marcas nunca se borran.
// El catálogo entra en la clave para detectar DDL, incluso desactivar/reactivar
// disparadores entre dos lecturas. Si falta cobertura, se calcula sin reutilizar.
// Ordenar h.transaction_id (xid8), no el alias de transaction_id::text: el orden
// textual escogería 9996 por encima de 30039 y perdería el horizonte de datos.
// RLS (DV-1201-05, etapa 3): con RLS encendido, la cobertura exige la política EXACTA de la 249 y ninguna otra: `rls_laboratorio`,
// FOR ALL, permisiva, solo para innovatech_api, con `laboratory_id = laboratorio_sesion()` en USING y en WITH CHECK. Una política
// distinta (p. ej. USING (true)) o una política extra (las permisivas se suman) no cuenta: la caché no reutiliza.
// La expresión se lee del árbol almacenado (`polqual::text`), NO con pg_get_expr(…, polrelid): ese bloquea la tabla con AccessShareLock
// y Salud no debe esperar a las tablas vigiladas. El árbol debe ser exactamente `{OPEXPR uuid = uuid (VAR laboratory_id, FUNCEXPR
// public.laboratorio_sesion())}`: un solo operador de igualdad de uuid, la columna laboratory_id de esa tabla a la izquierda, la función
// de public (por OID, no por nombre) sin argumentos a la derecha y ningún otro nodo (tres llaves). Si el formato del árbol cambiara en
// otra versión de PostgreSQL la cobertura queda incompleta (falla cerrado: no reutiliza) y la prueba de `test-aislado` lo avisa.
const arbolExacto=col=>`(${col}::text ~ ('^[{]OPEXPR :opno '||'=(uuid,uuid)'::regoperator::oid||' ')
    AND ${col}::text ~ (':args [(][{]VAR :varno 1 :varattno '||(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid=t.oid AND a.attname='laboratory_id' AND NOT a.attisdropped)||' :vartype 2950 ')
    AND ${col}::text ~ ('[{]FUNCEXPR :funcid '||'public.laboratorio_sesion()'::regprocedure::oid||' ')
    AND ${col}::text ~ ' :args <> :location -?[0-9]+[}][)] :location -?[0-9]+[}]$'
    AND length(${col}::text)-length(replace(${col}::text,'{',''))=3)`;
export const RLS_POLITICA_EXACTA_SQL=`(EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=t.oid AND p.polname='rls_laboratorio' AND p.polcmd='*' AND p.polpermissive
    AND p.polroles=ARRAY(SELECT r.oid FROM pg_roles r WHERE r.rolname='innovatech_api')
    AND ${arbolExacto('p.polqual')} AND ${arbolExacto('p.polwithcheck')})
  AND NOT EXISTS(SELECT 1 FROM pg_policy q WHERE q.polrelid=t.oid AND q.polname<>'rls_laboratorio'))`;
const VERSION_SQL=`WITH tablas AS (
  SELECT c.oid,c.xmin::text AS revision,c.relrowsecurity,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','f','m')
    AND c.relname NOT IN ('health_changes','history_changes','history_change_days','history_new_orders','unit_changes','sessions','oidc_attempts','read_queries','read_query_items','production_board_versions','read_versions','read_version_items')
    AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped)),
  cobertura AS (SELECT t.oid,t.revision,t.relrowsecurity,t.relkind,(NOT t.relrowsecurity OR ${RLS_POLITICA_EXACTA_SQL}) AS rls_ok,g.xmin::text AS cambio,g.tgenabled,g.tgfoid,h.xmin::text AS truncado,h.tgenabled AS truncate_enabled,h.tgfoid AS truncate_function
    FROM tablas t LEFT JOIN pg_trigger g ON g.tgrelid=t.oid AND g.tgname='health_record_change'
    LEFT JOIN pg_trigger h ON h.tgrelid=t.oid AND h.tgname='health_record_truncate')
 SELECT current_setting('transaction_isolation') AS aislamiento,
   (extract(epoch FROM clock_timestamp())*1000)::text AS ahora_ms,
   pg_postmaster_start_time()::text AS instancia,(SELECT oid::text FROM pg_database WHERE datname=current_database()) AS base,
   pg_current_snapshot()::text AS snapshot,
   (SELECT h.transaction_id::text FROM public.health_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() ORDER BY h.transaction_id DESC LIMIT 1) AS ultima_transaccion,
   coalesce((SELECT bool_and(coalesce(relkind='r' AND rls_ok AND tgenabled='A' AND tgfoid='public.health_record_change()'::regprocedure
     AND truncate_enabled='A' AND truncate_function='public.health_record_change()'::regprocedure,false)) FROM cobertura),false) AS completa,
   (SELECT g.xmin::text FROM pg_trigger g WHERE g.tgrelid='public.health_changes'::regclass AND g.tgname='health_changes_immutable'
     AND g.tgenabled='A' AND g.tgfoid='public.health_changes_immutable()'::regprocedure) AS guarda,
   'public.health_changes'::regclass::oid::text AS registro,
   (SELECT c.relkind='r' AND has_table_privilege(c.oid,'SELECT')
     AND(NOT c.relrowsecurity OR(EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) AND public.laboratorio_sesion() IS NOT NULL)) FROM pg_class c
     WHERE c.oid='public.health_changes'::regclass) AS registro_valido,
   (SELECT md5(string_agg(oid::text||':'||revision||':'||coalesce(cambio,'')||':'||coalesce(truncado,''),',' ORDER BY oid)) FROM cobertura) AS tablas,
   (SELECT md5(string_agg(c.oid::text||':'||c.xmin::text||':'||r.xmin::text,',' ORDER BY c.oid,r.oid)) FROM pg_class c
     JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_rewrite r ON r.ev_class=c.oid WHERE n.nspname='public') AS vistas,
   (SELECT md5(string_agg(p.oid::text||':'||p.xmin::text,',' ORDER BY p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS funciones`;

// La cobertura global de Salud sigue exigiéndose también a Historial. Además,
// su fuente tiene una huella propia y sólo cambia por las seis tablas canónicas.
const VERSION_HISTORIAL_SQL=VERSION_SQL
  .replaceAll('public.health_changes','public.history_changes')
  .replaceAll('health_changes_immutable','history_changes_immutable')
  .replace(' AS completa,',' AND public.history_change_valid() AS completa,');
export const HISTORIAL_DISPONIBLE_SQL=`SELECT
  to_regclass('public.history_changes') IS NOT NULL
  AND to_regclass('public.history_change_state') IS NOT NULL
  AND to_regprocedure('public.history_change_valid()') IS NOT NULL
  AND to_regprocedure('public.history_change_fingerprint()') IS NOT NULL
  AND to_regprocedure('public.history_record_change()') IS NOT NULL
  AND to_regprocedure('public.history_changes_immutable()') IS NOT NULL
  AND has_table_privilege(current_user,to_regclass('public.history_changes')::oid,'SELECT')
  AND has_table_privilege(current_user,to_regclass('public.history_change_state')::oid,'SELECT')
  AND has_function_privilege(current_user,to_regprocedure('public.history_change_valid()')::oid,'EXECUTE')
  AND has_function_privilege(current_user,to_regprocedure('public.history_change_fingerprint()')::oid,'EXECUTE') AS disponible`;

// Sólo filas RAW: cartera pendiente/reloj/modelo conservan dependencias globales.
const reemplazarUnaVez=(sql,antes,despues)=>{
  if(sql.split(antes).length!==2)throw new Error('Plantilla VERSION Unidades incompatible');
  return sql.replace(antes,despues);
};
// Un GLOBAL/UNIT visible domina las revisiones anteriores; las marcas tardías
// de padres con XID menor se comprueban contra xip antes de reutilizar.
const HORIZONTE_UNIDADES_SQL=`WITH baseline AS MATERIALIZED(SELECT greatest(
 (SELECT transaction_id FROM public.unit_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time() AND scope_kind='global' AND scope_id='00000000-0000-0000-0000-000000000000'::uuid ORDER BY transaction_id DESC LIMIT 1),
 (SELECT transaction_id FROM public.unit_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time() AND scope_kind='unit' ORDER BY transaction_id DESC LIMIT 1)) AS xid),
 overall AS MATERIALIZED(SELECT transaction_id FROM public.unit_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time() ORDER BY transaction_id DESC LIMIT 1),
 eligible AS MATERIALIZED(SELECT pu.order_id,pu.work_id FROM public.production_units pu WHERE ${filtroUnidadesSql()})
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM overall) OR(SELECT transaction_id FROM overall)<=(SELECT xid FROM baseline) THEN(SELECT xid::text FROM baseline)
 ELSE(SELECT max(transaction_id)::text FROM(SELECT xid AS transaction_id FROM baseline
 UNION ALL SELECT h.transaction_id FROM public.unit_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() AND h.scope_kind='order' AND h.scope_id=ANY(ARRAY(SELECT DISTINCT order_id FROM eligible)) AND((SELECT xid FROM baseline) IS NULL OR h.transaction_id>(SELECT xid FROM baseline))
 UNION ALL SELECT h.transaction_id FROM public.unit_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() AND h.scope_kind='work' AND h.scope_id=ANY(ARRAY(SELECT DISTINCT work_id FROM eligible)) AND((SELECT xid FROM baseline) IS NULL OR h.transaction_id>(SELECT xid FROM baseline))) marks) END`;
const VERSION_UNIDADES_SQL=reemplazarUnaVez(reemplazarUnaVez(VERSION_SQL
 .replaceAll('public.health_changes','public.unit_changes').replaceAll('health_changes_immutable','unit_changes_immutable'),
 ' AS completa,',' AND public.unit_change_valid() AS completa,'),
 '(SELECT h.transaction_id::text FROM public.unit_changes h WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time() ORDER BY h.transaction_id DESC LIMIT 1)',`(${HORIZONTE_UNIDADES_SQL})`);
export const UNIDADES_DISPONIBLE_SQL=`SELECT
  to_regclass('public.unit_changes') IS NOT NULL AND to_regclass('public.unit_change_state') IS NOT NULL
  AND to_regprocedure('public.unit_change_valid()') IS NOT NULL
  AND to_regprocedure('public.unit_change_fingerprint()') IS NOT NULL
  AND to_regprocedure('public.unit_record_change()') IS NOT NULL
  AND to_regprocedure('public.unit_changes_immutable()') IS NOT NULL
  AND to_regprocedure('public.unit_change_relevant(uuid,text,uuid)') IS NOT NULL
  AND has_table_privilege(current_user,to_regclass('public.unit_changes')::oid,'SELECT')
  AND has_table_privilege(current_user,to_regclass('public.unit_change_state')::oid,'SELECT')
  AND has_function_privilege(current_user,to_regprocedure('public.unit_change_valid()')::oid,'EXECUTE')
  AND has_function_privilege(current_user,to_regprocedure('public.unit_change_fingerprint()')::oid,'EXECUTE')
  AND has_function_privilege(current_user,to_regprocedure('public.unit_change_relevant(uuid,text,uuid)')::oid,'EXECUTE') AS disponible`;

export function crearCacheSalud({calcular=saludDato,refrescables=null,prepararRefresco=null,frescuraMs=null}={}) {
  return crearCacheLectura({nombre:'salud',calcular,refrescables,prepararRefresco,frescuraMs,dependencias:async ctx=>{
    const eq=await equiposLista(ctx);
    return eq.estado==='ok'?{estado:eq.estado,
      operativos:eq.datos.items.filter(x=>x.status!=='retirado').map(x=>Boolean(x.station_id))}:eq;
  }});
}

// El mismo registro MVCC sirve para lecturas deterministas de negocio. El
// llamador autoriza antes de entrar y aporta todos los filtros/visibilidades.
// No usar con cálculos que dependan del paso del tiempo sin incluir su frontera.
// Contadores de diagnóstico por nombre de caché (productores, aciertos, esperas
// y motivo de cada fallo). Solo los lee el arnés de volumen; no cambian el
// comportamiento ni guardan datos de negocio.
const estadisticas=new Map();
function contadorCache(nombre,fuente){
  let cuenta=estadisticas.get(nombre);
  if(!cuenta){cuenta={fuente,productores:0,calculos_propios:0,hit:0,frescura:0,wait:0,huella_compartida:0,reservas:0,esperas_reserva:0,esperas_agotadas:0,miss:{},fallback:{}};estadisticas.set(nombre,cuenta);}
  return cuenta;
}
const sumar=(objeto,clave)=>{objeto[clave]=(objeto[clave]??0)+1;};
// Un fallback calcula en la petición sin poblar la caché: se cuenta como cálculo propio, no como productor.
const propio=(cuenta,motivo)=>{sumar(cuenta.fallback,motivo);cuenta.calculos_propios++;};
// Cachés declaradas con frescura acotada, por nombre: su atraso y si son de lista (LIS-30). Una prueba fija esta lista: que
// otra lectura deje de ser exacta exige cambiarla a propósito.
const frescuras=new Map();
export function cachesConFrescura(){return Object.fromEntries([...frescuras].sort(([a],[b])=>a<b?-1:1).map(([k,v])=>[k,{...v}]));}
export function estadisticasCache(){return Object.fromEntries([...estadisticas].map(([k,v])=>[k,structuredClone(v)]));}
export function reiniciarEstadisticasCache(){for(const v of estadisticas.values()){v.productores=0;v.calculos_propios=0;v.hit=0;v.frescura=0;v.wait=0;v.huella_compartida=0;v.reservas=0;v.esperas_reserva=0;v.esperas_agotadas=0;v.miss={};v.fallback={};}}
// Un lector que esperaría una reserva que nadie libera (refrescador caído) produce él mismo pasado este plazo.
const ESPERA_RESERVA_MAX_MS=10_000;

// Lecturas refrescables (P7, sprint 4a; extensión de D-A5b): con `refrescables` (el registro de la aplicación), la caché
// recuerda las últimas `RECIENTES` claves que pidieron los lectores (contexto sin `ahora` y su productor) y expone
// `refrescar(c)`, que el refrescador de lecturas llama tras un COMMIT con marca para producir esas claves con la
// instantánea posterior, antes de que lleguen los lectores. Solo para productores que dependen únicamente del cliente y
// del contexto que reciben (sin la conexión de la petición). Un contexto con funciones no se recuerda.
// `recientesMax` (por caché, 2 por omisión) amplía cuántas claves se recuerdan: el Resumen de Producción tiene una clave por
// combinación de facetas y con 2 las de los demás perfiles vencían sin renovar y su lector calculaba en línea (458 veces en
// una hora con la copia de 26k en Railway, 2026-12-04).
const RECIENTES=2,VENTANA_RECIENTES_MS=10*60_000;
// Frescura acotada (P7 frescura, decisión de David 2026-10-17): con `frescuraMs`, un lector recibe la última foto
// comprobada de su clave (catálogo, contexto y dependencias, sin la última transacción) mientras tenga menos de ese atraso,
// sin calcular ni esperar. La foto sigue siendo exacta para su instantánea; solo cambia cuándo se toma. Las escrituras no
// la rehacen: el refrescador de lecturas la renueva por temporizador al cumplir ADELANTO del atraso, solo si alguien la
// pidió en los últimos diez minutos, y si nada cambió solo confirma la misma (sin recalcular). Pasado el atraso sin
// renovar, o con `exacta` (botón «Actualizar», lecturas anidadas), se resuelve como siempre: exacto al momento.
// Listas (LIS-30, David 2026-11-20; `deLista`): la foto solo se sirve a quien la pide con `foto` (el corte de la lista para
// quien no acaba de escribir); el resto de sus lectores (resúmenes, calentadores, formularios, refrescadores) sigue exacto.
// Sus COMMIT las siguen rehaciendo en segundo plano: el lector deja de esperar ese recálculo, no deja de haberlo. La edad se
// mide desde la hora de la instantánea que comprobó la foto (`comprobado`) y nunca pasa del atraso.
const ADELANTO=0.75;
// Opciones de las cuatro cachés de lista según ERP_FRESCURA_LISTAS_S. Con 0 (solo fuera de producción; el arnés de pruebas)
// la caché queda exacta: sin foto, cada lectura comprobada contra la base, como antes de LIS-30.
export const frescuraDeLista=config=>{const ms=config.frescura.listasMs;return ms>0?{frescuraMs:ms,deLista:true}:{};};
export function crearCacheLectura({calcular,dependencias=async()=>null,limite=32,vigencia=()=>Infinity,vigenciaDesde=()=>-Infinity,
  fuente='global',nombre='sin_nombre',refrescables=null,semillas=[],prepararRefresco=null,frescuraMs=null,deLista=false,recientesMax=RECIENTES}) {
  if(fuente!=='global'&&fuente!=='historial'&&fuente!=='unidades')throw new Error('Fuente de caché desconocida');
  if(frescuraMs!==null&&(!Number.isSafeInteger(frescuraMs)||frescuraMs<1||fuente!=='global'))throw new Error('Frescura de caché inválida');
  if(!Number.isSafeInteger(limite)||limite<1)throw new Error('Límite de caché inválido');
  if(!Number.isSafeInteger(recientesMax)||recientesMax<1)throw new Error('Claves recientes inválidas');
  if(typeof nombre!=='string'||!/^[a-z_]{1,40}$/.test(nombre))throw new Error('Nombre de caché inválido');
  if(deLista&&frescuraMs===null)throw new Error('Una caché de lista necesita su frescura');
  if(frescuraMs!==null)frescuras.set(nombre,{frescura_ms:frescuraMs,de_lista:deLista});
  const cuenta=contadorCache(nombre,fuente);
  const versionSql=fuente==='historial'?VERSION_HISTORIAL_SQL:fuente==='unidades'?VERSION_UNIDADES_SQL:VERSION_SQL;
  const cambios=fuente==='historial'?'public.history_changes':fuente==='unidades'?'public.unit_changes':'public.health_changes';
  const pertinente=fuente==='unidades'?' AND public.unit_change_relevant($1,scope_kind,scope_id)':'';
  const entradas=new Map();
  // Con frescura: la última entrada comprobada por clave sin transacción; `comprobado` es la hora de la base (ms) de la
  // instantánea más reciente que demostró que sus datos seguían vigentes.
  const vigentes=new Map();
  const objetivo=e=>frescuraMs===null?e.vence:Math.min(e.vence??Infinity,e.comprobado+frescuraMs*ADELANTO);
  const comprobar=(base,entrada,ahoraMs)=>{
    if(base===null)return;
    entrada.comprobado=Math.max(entrada.comprobado??-Infinity,ahoraMs);
    const previa=vigentes.get(base);
    if(previa&&previa!==entrada&&previa.comprobado>entrada.comprobado)return;
    vigentes.delete(base);vigentes.set(base,entrada);
    while(vigentes.size>limite)vigentes.delete(vigentes.keys().next().value);
  };
  let ultimaMarcaObservada;
  // Reserva (P7, D-A5b): contador de transacciones con marca anunciadas (antes de su COMMIT) y aún no cubiertas por un
  // refresco ni canceladas. Mientras es > 0, un lector que no encuentra su clave espera (acotado) a que cambie y vuelve a
  // resolver una vez, en vez de producir; el refrescador la libera al registrar su entrada (alRegistrar) y resuelve con
  // esperarReserva:false para no esperarse a sí mismo.
  let reservas=0,cambioReserva=null;
  const avisarReserva=()=>{if(cambioReserva){const r=cambioReserva;cambioReserva=null;r.resolve();}};
  const esperarCambioReserva=()=>{if(!cambioReserva){let resolve;const promise=new Promise(r=>{resolve=r;});cambioReserva={promise,resolve};}return cambioReserva.promise;};
  const reservar=()=>{reservas++;cuenta.reservas++;};
  const liberarReserva=(n=1)=>{reservas=Math.max(0,reservas-(Number.isFinite(n)?n:reservas));avisarReserva();};
  const recientes=new Map();
  // Una envoltura congelada de valores primitivos no puede ser modificada
  // por un consumidor. Permite compartir JSON ya serializado sin copiar
  // miles de objetos por sesión; el resto conserva su copia independiente.
  const entregar=value=>{
    if(lecturasInmutables.has(value))return value;
    if(value!==null&&typeof value==='object'&&Object.isFrozen(value)
      &&Object.values(value).every(v=>v===null||['string','number','boolean','undefined'].includes(typeof v)))return value;
    return structuredClone(value);
  };
  // `prepararRefresco(ctx)`: para contextos con funciones atadas a la petición (Salud: su lector de otros módulos),
  // devuelve el contexto que usará el refresco; sin él, un contexto con funciones no se recuerda.
  const claveReciente=ctx=>{
    const {ahora:_ahora,...resto}=ctx;
    if(!prepararRefresco&&Object.values(resto).some(v=>typeof v==='function'))return null;
    const {leer:_leer,...visible}=resto;return JSON.stringify(visible);
  };
  const recordar=(ctx,calcularActual)=>{
    const clave=claveReciente(ctx);if(clave===null)return;
    const {ahora:_ahora,...resto}=ctx,anterior=recientes.get(clave);
    recientes.delete(clave);recientes.set(clave,{ctx:prepararRefresco?prepararRefresco(resto):resto,calcular:calcularActual,usado:Date.now(),vence:anterior?.vence});
    while(recientes.size>recientesMax)recientes.delete(recientes.keys().next().value);
  };
  // Fronteras de las lecturas refrescables (puerta diurna, 2026-10-15; extensión de D-A5c): cada clave reciente recuerda
  // el vencimiento de la entrada que la sirvió, para que el refrescador de lecturas la reconstruya al vencer en vez de
  // dejarla al primer lector (p. ej. consumo a medianoche, cuando salen las UP que cumplieron N días).
  const anotarVencimiento=(clave,vence)=>{
    const r=clave===null?undefined:recientes.get(clave);
    if(!r||r.vence===vence)return;
    r.vence=vence;if(Number.isFinite(vence))refrescables?.avisarVigencia?.();
  };
  const proximoVencimiento=()=>{
    const limite=Date.now()-VENTANA_RECIENTES_MS;let minimo=Infinity;
    for(const r of recientes.values())if(r.usado>=limite&&Number.isFinite(r.vence)&&r.vence<minimo)minimo=r.vence;
    return minimo;
  };
  // Semillas (arranque, sprint 3): contextos que el refrescador produce al arrancar la API aunque nadie los haya pedido
  // aún; solo con un productor fijo (`calcular`) que dependa del cliente y del contexto.
  if(refrescables&&typeof calcular==='function')for(const ctx of semillas)recordar(ctx,calcular);
  // `meta` (opcional): recibe `calculado_en`, la hora (ISO) a la que la respuesta estaba comprobada contra la base.
  // `toleranciaMs` (solo el resumen de Producción; David, 2026-12-15): si la frontera se cruza mientras este lector espera o
  // calcula, recibe ese resultado en vez de calcular otro por su cuenta. No alarga la foto: una entrada ya vencida al llegar
  // se vuelve a calcular.
  // `foto` (solo cachés de lista): este lector acepta la foto de hasta `frescuraMs`.
  const resolver=async (c,ctx,calcularActual=calcular,{esperarReserva=true,trasReserva=false,alRegistrar=null,refresco=false,clave,exacta=false,meta=null,foto=false,toleranciaMs=0,tardio=false}={})=>{
    if(meta)meta.calculado_en=null;
    if(refrescables&&!refresco&&!trasReserva)recordar(ctx,calcularActual);
    if(clave===undefined)clave=refrescables?claveReciente(ctx):null;
    const traza=fuente==='global'?trazaSalud(ctx):null;
    const consultarFuente=c.consultarFuente??c.query.bind(c);
    if(fuente!=='global'&&!(await consultarFuente(fuente==='historial'?HISTORIAL_DISPONIBLE_SQL:UNIDADES_DISPONIBLE_SQL)).rows[0].disponible){
      propio(cuenta,'no_disponible');entradas.clear();vigentes.clear();return calcularActual(c,ctx);
    }
    // Una huella de catálogo por transacción: dentro de una misma lectura (misma instantánea) todas las cachés de la
    // misma fuente y parámetros comparten la consulta; `ahora_ms` se corrige con el tiempo transcurrido desde que se leyó.
    const parametros=fuente==='unidades'?[ctx.lab,ctx.dias??30,ctx.tz??'UTC']:[ctx.lab];
    const transaccion=(c.cliente??c).transaccion,claveHuella=transaccion?.huellas instanceof Map?`${fuente}:${JSON.stringify(parametros)}`:null;
    const leerRevision=async()=>{
      if(claveHuella===null)return (await consultarFuente(versionSql,parametros)).rows[0];
      let memo=transaccion.huellas.get(claveHuella);
      if(memo)cuenta.huella_compartida++;
      else{memo={leida:performance.now(),promise:consultarFuente(versionSql,parametros).then(r=>r.rows[0])};transaccion.huellas.set(claveHuella,memo);
        memo.promise.catch(()=>{transaccion.huellas.delete(claveHuella);});}
      const fila=await memo.promise;
      return {...fila,ahora_ms:String(Number(fila.ahora_ms)+(performance.now()-memo.leida))};
    };
    const revision=await (traza?traza.medir('version',leerRevision):leerRevision());
    if(traza){
      traza.marca(ultimaMarcaObservada!==undefined&&ultimaMarcaObservada!==revision.ultima_transaccion);
      ultimaMarcaObservada=revision.ultima_transaccion;
    }
    if(revision.aislamiento!=='repeatable read'||!revision.completa||!revision.guarda||!revision.registro_valido){
      traza?.cache('fallback','coverage');propio(cuenta,'coverage');entradas.clear();vigentes.clear();return calcularActual(c,ctx);
    }
    const equipos=await (traza?traza.medir('equipos',()=>dependencias(ctx)):dependencias(ctx));
    // ahora es la hora de esta petición, no una dependencia de los cálculos. El
    // resto incluye fecha, laboratorio, configuración y visibilidad del actor.
    const {leer,ahora,...determinantes}=ctx;
    const {snapshot,ultima_transaccion,ahora_ms,...catalogo}=revision;
    // El productor recibe la huella del catálogo (DDL, disparadores, base): la lista incremental de UP solo reutiliza su base
    // con la misma huella.
    const infoProductor={catalogo:JSON.stringify(catalogo)};
    // Conservar versiones anteriores dentro del mismo límite LRU permite que
    // lectores ya abiertos compartan su cálculo durante una escritura. El
    // horizonte no reemplaza las comprobaciones de commits tardíos de abajo.
    const key=JSON.stringify([catalogo,determinantes,equipos,ultima_transaccion]);
    const base=frescuraMs===null?null:JSON.stringify([catalogo,determinantes,equipos]);
    if(base!==null&&!refresco&&!exacta&&(!deLista||foto)){
      const vigente=vigentes.get(base),instante=ctx.ahora===undefined?Number(ahora_ms):Number(ctx.ahora);
      if(vigente?.ready&&Number(ahora_ms)-vigente.comprobado<frescuraMs&&!(instante<vigente.desde)&&!(instante>=vigente.vence)){
        cuenta.frescura++;traza?.cache('hit','frescura');
        if(refrescables)anotarVencimiento(clave,objetivo(vigente));
        if(meta)meta.calculado_en=new Date(vigente.comprobado).toISOString();
        return entregar(await vigente.promise);
      }
    }
    let motivoMiss=entradas.size?'key_mismatch':'empty';
    let entrada;
    while((entrada=entradas.get(key))){
      const instante=ctx.ahora===undefined?Number(ahora_ms):Number(ctx.ahora);
      if(entrada.desde!==undefined&&instante<entrada.desde-toleranciaMs){traza?.cache('fallback','time_boundary');propio(cuenta,'time_boundary');return calcularActual(c,ctx,infoProductor);}
      if(entrada.vence!==undefined&&instante>=entrada.vence){entradas.delete(key);entrada=null;motivoMiss='expired';break;}
      // La misma clave ya demuestra catálogo y horizonte iguales. Interpretar
      // las instantáneas xid8 evita SQL cuando ningún commit tardío es posible.
      // Ante formatos/horizontes incoherentes conservamos ambos controles SQL.
      const prueba=evaluarInstantaneasCache({actual:snapshot,anterior:entrada.snapshot,
        ultimaActual:ultima_transaccion,ultimaAnterior:entrada.ultima_transaccion});
      const posterior=prueba.incluye===null
        ? await incluyeDatos(c,snapshot,entrada.snapshot,entrada.ultima_transaccion):prueba.incluye;
      // Un lector antiguo no recibe datos de una instantánea futura ni
      // sustituye la entrada más nueva. Se calcula con su propia vista.
      if(!posterior){traza?.cache('fallback','old_snapshot');propio(cuenta,'old_snapshot');return calcularActual(c,ctx,infoProductor);}
      let cambio=false;
      if(prueba.necesitaConsulta){
        // La misma clave garantiza MAX actual=anterior=M y M<old.xmax.
        // Un cambio relevante con xid>=old.xmax habría cambiado la clave.
        // Sólo un xid que estaba activo puede confirmar tarde conservando M.
        const lateSql=fuente==='unidades'&&prueba.incluye!==null?`SELECT EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN ${cambios} h ON h.transaction_id=x
          WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()${pertinente}) AS cambio`:`SELECT
          EXISTS(SELECT 1 FROM ${cambios} WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
            AND transaction_id>=pg_snapshot_xmax($2::pg_snapshot)${pertinente})
          OR EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN ${cambios} h ON h.transaction_id=x
            WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()${pertinente}) AS cambio`;
        ({cambio}=(await consultarFuente(lateSql,[ctx.lab,entrada.snapshot])).rows[0]);
      }
      // Otra petición pudo publicar una evaluación mientras esperábamos las
      // comprobaciones SQL. Revalidarla evita que todos los lectores que vieron
      // la entrada vieja creen su propia auditoría después del mismo commit.
      if(entradas.get(key)!==entrada)continue;
      if(cambio){entradas.delete(key);entrada=null;motivoMiss='late_commit';}
      else {entradas.delete(key);entradas.set(key,entrada);}
      break;
    }
    if(!entrada){
      // El cupo limita también productores activos. Expulsar sólo resultados
      // terminados conserva la promesa que comparten lectores compatibles.
      while(entradas.size>=limite){
        const terminada=[...entradas].find(([,value])=>value.ready);
        if(terminada){entradas.delete(terminada[0]);continue;}
        await Promise.race([...entradas.values()].map(value=>value.promise.then(()=>{},()=>{})));
        // Una entrada compatible pudo aparecer o la fuente pudo invalidarse
        // mientras esperábamos: repetir todas las comprobaciones MVCC.
        return resolver(c,ctx,calcularActual,{esperarReserva,trasReserva,alRegistrar,refresco,clave,exacta,meta,foto,toleranciaMs});
      }
      if(reservas>0&&esperarReserva&&!trasReserva){
        cuenta.esperas_reserva++;
        const limite=performance.now()+ESPERA_RESERVA_MAX_MS;
        while(reservas>0&&performance.now()<limite){
          let temporizador;
          await Promise.race([esperarCambioReserva(),new Promise(resolve=>{temporizador=setTimeout(resolve,Math.max(1,limite-performance.now()));})]);
          clearTimeout(temporizador);
        }
        if(reservas>0)cuenta.esperas_agotadas++;
        // El refresco pudo poblar la clave de este lector: repetir todas las comprobaciones una sola vez.
        return resolver(c,ctx,calcularActual,{esperarReserva:false,trasReserva:true,alRegistrar,refresco,clave,exacta,meta,foto,toleranciaMs});
      }
      traza?.cache('miss',motivoMiss);sumar(cuenta.miss,motivoMiss);cuenta.productores++;
      entrada={snapshot,ultima_transaccion,comprobado:Number(ahora_ms)};const nueva=entrada;
      entrada.promise=calcularActual(c,ctx,infoProductor).then(value=>{nueva.ready=true;nueva.vence=vigencia(value);nueva.desde=vigenciaDesde(value);return value;})
        .catch(e=>{if(entradas.get(key)===nueva)entradas.delete(key);throw e;});
      entradas.set(key,entrada);
      if(alRegistrar)try{alRegistrar(entrada);}catch{/* el aviso nunca afecta al productor */}
    }else {const estado=entrada.ready?'hit':'wait';cuenta[estado]++;traza?.cache(estado);
      if(alRegistrar)try{alRegistrar(entrada);}catch{/* idem */}}
    // Compartir cálculo entre peticiones equivalentes; cada consumidor recibe
    // su copia para que presentación o permisos no modifiquen la de otro actor.
    const value=await (traza?traza.medir('espera_cache',()=>entrada.promise):entrada.promise);
    // La frontera puede cruzarse mientras se esperaba al productor. Validarla
    // también al recibir el resultado evita publicar filas vencidas o entregar
    // a una transacción antigua un intervalo temporal posterior al suyo.
    if(Number.isFinite(entrada.vence)||Number.isFinite(entrada.desde)){
      const instante=ctx.ahora===undefined
        ? Number((await c.query('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS ahora_ms')).rows[0].ahora_ms)
        : Number(ctx.ahora);
      // La tolerancia es para quien ya esperaba. Quien llegó después de la frontera y se unió a un cálculo empezado antes
      // busca (o produce, una vez para todos) la entrada nueva; si volviera a pasarle, calcula la suya.
      const llegada=ctx.ahora===undefined?Number(ahora_ms):Number(ctx.ahora);
      if(toleranciaMs>0&&llegada>=entrada.vence&&!tardio){
        if(entradas.get(key)===entrada)entradas.delete(key);
        return resolver(c,ctx,calcularActual,{esperarReserva:false,trasReserva:true,alRegistrar,refresco,clave,exacta,meta,foto,toleranciaMs,tardio:true});
      }
      if(instante<entrada.desde-toleranciaMs||llegada>=entrada.vence||instante>=entrada.vence+toleranciaMs){traza?.cache('fallback','time_boundary');propio(cuenta,'time_boundary');return calcularActual(c,ctx,infoProductor);}
    }
    // La instantánea de este lector incluye los datos de la entrada y ningún cambio posterior: sigue vigente a su hora.
    comprobar(base,entrada,Number(ahora_ms));
    if(meta)meta.calculado_en=new Date(entrada.comprobado).toISOString();
    if(refrescables)anotarVencimiento(clave,objetivo(entrada));
    return entregar(value);
  };
  // Produce (o confirma vigentes) las claves recientes con la instantánea de `c`; devuelve cuántas resolvió.
  const refrescar=async c=>{
    const limite=Date.now()-VENTANA_RECIENTES_MS;let n=0;
    for(const [clave,r] of [...recientes]){
      if(r.usado<limite){recientes.delete(clave);continue;}
      await resolver(c,r.ctx,r.calcular,{esperarReserva:false,refresco:true,clave});n++;
    }
    return n;
  };
  const publicar=f=>{
    Object.assign(f,{reservar,liberarReserva,nombre,frescuraMs,deLista});
    Object.defineProperty(f,'reservas',{get:()=>reservas,enumerable:true});
    if(refrescables){f.refrescar=refrescar;f.proximoVencimiento=proximoVencimiento;Object.defineProperty(f,'recientes',{get:()=>recientes.size,enumerable:true});}
    if(refrescables)refrescables.push(f);
    return f;
  };
  if(fuente==='global')return publicar(resolver);
  if(refrescables)throw new Error('Solo las lecturas de fuente global son refrescables');
  return publicar(async(c,ctx,calcularActual=calcular,opciones={})=>{
    // Un DDL o REVOKE puede confirmarse entre el preflight y la consulta de la
    // marca. Recuperar sólo errores de esa consulta; un error del productor
    // conserva su causa y se propaga sin reintentar el cálculo.
    let errorDeFuente;
    const observado={cliente:c.cliente??c,query:(...args)=>c.query(...args),consultarFuente:async(...args)=>{
      try {return await c.query(...args);}
      catch(e) {errorDeFuente=e;throw e;}
    }};
    await c.query('SAVEPOINT historial_fuente');
    try {
      const value=await resolver(observado,ctx,calcularActual,opciones);
      await c.query('RELEASE SAVEPOINT historial_fuente');
      return value;
    } catch(e) {
      await c.query('ROLLBACK TO SAVEPOINT historial_fuente');
      await c.query('RELEASE SAVEPOINT historial_fuente');
      if(e!==errorDeFuente||!['42P01','42883','42501'].includes(e.code))throw e;
      entradas.clear();vigentes.clear();
      return calcularActual(c,ctx);
    }
  });
}

// Inclusión conservadora de las transacciones completadas. Dos instantáneas
// pueden tener igual xmax y diferente lista de transacciones todavía activas.
export async function incluyeInstantanea(c,actual,anterior) {
  return (await c.query(`SELECT pg_snapshot_xmax($1::pg_snapshot)>=pg_snapshot_xmax($2::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<pg_snapshot_xmax($2::pg_snapshot) AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior])).rows[0].incluye;
}


// La reutilización requiere incluir los cambios de DATOS de la evaluación,
// no cada transacción ajena (p. ej., refrescar sesiones). Todas las mutaciones
// visibles tienen una marca <= ultimaTransaccion. No recibir datos futuros:
// ninguna puede superar xmax ni estar activa para el lector y visible para el
// productor. Se conserva el criterio anterior si no hay un horizonte probado.
export async function incluyeDatos(c,actual,anterior,ultimaTransaccion) {
  if(ultimaTransaccion===null||ultimaTransaccion===undefined)return incluyeInstantanea(c,actual,anterior);
  return (await c.query(`SELECT $3::xid8<pg_snapshot_xmax($1::pg_snapshot)
    AND NOT EXISTS(SELECT 1 FROM pg_snapshot_xip($1::pg_snapshot) x
      WHERE x<=$3::xid8 AND pg_visible_in_snapshot(x,$2::pg_snapshot)) AS incluye`,[actual,anterior,ultimaTransaccion])).rows[0].incluye;
}
