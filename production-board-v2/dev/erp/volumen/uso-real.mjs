// Prueba de uso real (docs/ERP-P7-USO-REAL-PLAN.md §1–§3): escritor con el ritmo y la mezcla de comandos de los datos
// de ejemplo y lectores como el navegador. Son supuestos de prueba hasta que el laboratorio conteste PRO-29, no reglas
// del negocio. Solo dentro del arnés (entorno-prueba.mjs), sobre un clon de la copia anual.
import {esperarHasta} from './cadencia-fija.mjs';

// Comandos por hora entre 8:00 y 16:00 en la copia anual (días hábiles del 2026-09-01 al 24; comandos.jsonl del análisis
// de fondo). Cancelaciones (0,5/h) y recepciones (0,1/h) no se modelan: son el 0,1 %.
export const ESCRITURAS_POR_HORA=Object.freeze({avance:337,inspeccion:61,consumo:52,captura:12,aprobacion:12,surtido:12,entrega:12,pago:9});
// Fuera de 8:00–16:00 los mismos datos tienen ≈ 2,5 comandos por hora en total: la misma mezcla, escalada.
export const FACTOR_FUERA_DE_HORARIO=2.5/507;
// 20 personas a la vez (supuesto de PRO-29): nunca más de 20 escrituras en vuelo.
export const ESCRITURAS_MAX_EN_VUELO=20;
export const INTERVALO_SONDEO_MS=60_000;
// Lo que cada sesión visible consulta cada 60 s en cualquier pantalla (DashboardPage.jsx → useOperacion, y la barra
// superior → NotificationsPanel). Presupuesto general del arnés: 2 000 ms.
export const RUTAS_SONDEO=Object.freeze([
  {ruta:'/api/v1/tablero/ordenes/resumen',path:'/api/v1/tablero/ordenes/resumen',permisos:['ordenes.leer'],budget:2000},
  {ruta:'/api/v1/produccion/resumen',path:'/api/v1/produccion/resumen',permisos:['produccion.leer','ordenes.leer'],budget:2000},
  {ruta:'/api/v1/avisos',path:'/api/v1/avisos?limit=50',permisos:null,budget:2000},
]);
export const PACIENTE_USO_REAL='Uso real · SINTÉTICO';

// Horario de actividad de la copia (plan §2): 8:00–16:00 tal como la repartió repartir.mjs (caso pesado), u 8:00–<fin> si
// reanclar.mjs --horario la estiró a la jornada del laboratorio (8:00–20:00, dato de David). El volumen diario no cambia:
// dentro del horario el ritmo de §1 se reparte en sus horas; fuera, los mismos ≈ 2,5 comandos por hora.
export const HORARIO_COPIA=Object.freeze({inicio:8,fin:16});
export function leerHorario(texto){
  const m=/^8-(\d{2})$/.exec(texto??'');
  if(!m||Number(m[1])<16||Number(m[1])>22)throw Error('--horario: 8-<fin>, con fin de 16 a 22 (p. ej. 8-20)');
  return Object.freeze({inicio:8,fin:Number(m[1])});
}

// Reloj ficticio de la copia (David, 2026-12-07): los días, las horas y los datos de la prueba son ficticios; lo que se
// mide es la velocidad con la carga de 26 000 órdenes, no el día ni la hora reales. reanclar.mjs --al-reloj desplaza la
// copia para que «ahora» caiga en una mañana hábil de sus datos, sea cual sea la hora real, y guarda el desplazamiento en
// la base (reanclar.desfase_s). El reloj de la copia es el real menos ese desfase: con él se eligen el ritmo por hora, el
// horario activo y los días hábiles de la guarda.
export function horaLocal(epochMs,zona,desfaseMs=0){
  return Number(new Intl.DateTimeFormat('en-GB',{timeZone:zona,hour:'2-digit',hourCycle:'h23'}).format(epochMs-desfaseMs));
}
export async function leerDesfase(db){
  const v=(await db.query("SELECT current_setting('reanclar.desfase_s',true) AS s")).rows[0].s;
  const s=v===null||v===''?0:Number(v);
  if(!Number.isFinite(s))throw Error(`reanclar.desfase_s inválido: ${v}`);
  return s;
}
export const factorHorario=(hora,horario=HORARIO_COPIA)=>hora>=horario.inicio&&hora<horario.fin
  ?(HORARIO_COPIA.fin-HORARIO_COPIA.inicio)/(horario.fin-horario.inicio):FACTOR_FUERA_DE_HORARIO;

// Turnos de escritura de toda la fase, calculados antes de empezar: cada tipo con su intervalo según la hora local del
// turno anterior y una fase propia, para que los tipos no coincidan. Devuelve [{clase,offset_ms}] en orden.
export function planEscrituras({epochInicio,duracionMs,zona,porHora=ESCRITURAS_POR_HORA,horario=HORARIO_COPIA,desfaseMs=0}){
  const clases=Object.keys(porHora),turnos=[];
  clases.forEach((clase,k)=>{
    const intervalo=t=>3_600_000/(porHora[clase]*factorHorario(horaLocal(epochInicio+t,zona,desfaseMs),horario));
    for(let t=intervalo(0)*(k+1)/(clases.length+1);t<duracionMs;t+=intervalo(t))turnos.push({clase,offset_ms:Math.round(t)});
  });
  return turnos.sort((a,b)=>a.offset_ms-b.offset_ms||a.clase.localeCompare(b.clase));
}

// Plan abierto: cada turno arranca a su hora aunque los anteriores sigan en curso (las personas no esperan a las demás).
// Con maxEnVuelo escrituras pendientes, el turno se omite por saturación.
export async function ejecutarPlanAbierto({inicio,turnos,lanzar,maxEnVuelo=ESCRITURAS_MAX_EN_VUELO,evento=()=>{},
  ahora=()=>performance.now(),esperar=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
  const enVuelo=new Set();let lanzados=0,omitidos=0;
  for(const turno of turnos){
    const programado=inicio+turno.offset_ms;
    await esperarHasta(programado,{ahora,esperar});
    if(enVuelo.size>=maxEnVuelo){omitidos++;evento({tipo:'omitido',...turno,motivo:'saturacion',en_vuelo:enVuelo.size});continue;}
    lanzados++;evento({tipo:'inicio',...turno,atraso_ms:Math.max(0,ahora()-programado)});
    const p=Promise.resolve().then(()=>lanzar(turno)).catch(()=>{}).finally(()=>enVuelo.delete(p));
    enVuelo.add(p);
  }
  await Promise.all([...enVuelo]);
  return {previstos:turnos.length,lanzados,omitidos};
}

// Fronteras de 30 días que la corrida va a cruzar: movimientos de estación por hora en el tramo que sale de la ventana
// durante la corrida (hasta las horas del horario), frente a la mediana de las horas hábiles del horario en el mes anterior. La copia
// termina en una fecha fija y desde el 2026-09-25 tiene un tercio de la actividad. Horas y días hábiles en el reloj de la
// copia (desfaseS): si la frontera cae en un fin de semana de sus datos, se reancla con --al-reloj; no se espera a otro día.
export async function densidadFrontera(db,{labId,zona,horas=1,horario=HORARIO_COPIA,desfaseS=0}){
  return (await db.query(`WITH f AS (SELECT (count(*)::float/$3::int)::float AS n FROM production_unit_events WHERE laboratory_id=$1
      AND type IN ('entrada','salida','regreso') AND at>now()-interval '30 days' AND at<=now()-interval '30 days'+make_interval(hours=>$3::int)),
    r AS (SELECT date_trunc('hour',at) AS h,count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1
      AND type IN ('entrada','salida','regreso') AND at>now()-interval '60 days' AND at<=now()-interval '31 days'
      AND extract(hour FROM (at-make_interval(secs=>$6::float8)) AT TIME ZONE $2) BETWEEN $4::int AND $5::int-1
      AND extract(isodow FROM (at-make_interval(secs=>$6::float8)) AT TIME ZONE $2)<=5 GROUP BY 1)
    SELECT f.n AS franja,(SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY n) FROM r)::float AS mediana,
      extract(isodow FROM (now()-interval '30 days'-make_interval(secs=>$6::float8)) AT TIME ZONE $2)::int AS dia_semana_frontera FROM f`,
    [labId,zona,Math.max(1,Math.min(horario.fin-horario.inicio,Math.ceil(horas))),horario.inicio,horario.fin,desfaseS])).rows[0];
}

// Rol sembrado que ejecuta cada tipo de escritura.
export const ROL_ESCRITURA=Object.freeze({avance:'tecnico',inspeccion:'calidad',consumo:'tecnico',captura:'recepcion',
  aprobacion:'coordinador',surtido:'almacen',entrega:'logistica',pago:'finanzas'});
// Sesión inactiva más de 20 min: se reemplaza (la API rechaza la que pasa de 30 min sin uso).
export const SESION_INACTIVA_MAX_MS=20*60_000;

// Sesiones por rol, una por escritura en curso: la API pone en fila las peticiones de una misma sesión (TRX-04), y cada
// persona del laboratorio tiene la suya. Una sesión libre e inactiva se descarta y se crea otra.
export function crearSesionesPorRol(crear,{ahora=()=>Date.now()}={}){
  const libres={};let creadas=0;
  return {
    get creadas(){return creadas;},
    async con(rol,fn){
      const cola=libres[rol]??=[];
      while(cola.length&&ahora()-cola.at(-1).usada>SESION_INACTIVA_MAX_MS)cola.pop();
      const e=cola.pop()??{s:await crear(rol),usada:ahora(),n:creadas++};
      try{return await fn(e.s);}finally{e.usada=ahora();cola.push(e);}
    },
  };
}

// Escritor: cada tipo elige su candidato al ejecutar, con los comandos reales por HTTP y la identidad sembrada de su rol.
// Un candidato en curso no se repite; un 409 de revisión o saldo se reintenta con otro y se cuenta aparte. `capturar` es
// capturarOrden de los ayudantes del arnés y `crearSesion(rol)` crea una sesión de prueba con vigencia de la jornada.
// `trasEscribir(clase,conSesion)` (LIS-30, paso 0; opcional): tras cada escritura confirmada, el escritor abre su lista con
// otra sesión del mismo usuario (`conSesion(fn)`). Se lanza sin esperar: no cambia el tiempo ni el ritmo de las escrituras;
// `esperarLecturas()` la espera al cerrar la fase.
export function crearEscritorUsoReal({db,labId,zona,almacenPrincipal,call,capturar,crearSesion,semilla=7,trasEscribir=null}){
  const sesiones=crearSesionesPorRol(crearSesion);
  const con=(rol,fn)=>sesiones.con(rol,fn);
  let rnd=semilla;
  const r01=()=>{rnd=(rnd*1103515245+12345)%2147483648;return rnd/2147483648;};
  const pick=a=>a[Math.floor(r01()*a.length)];
  const CLIENTES=['CLN-001','CLN-002','CLN-003','CLN-004','IND-009','IND-010'];
  // Variantes que el escritor pide; al preparar se quedan solo las que existen y están habilitadas en el catálogo de la copia
  // (la migración 218 retiró «Guarda oclusal», «Retenedor» y «Modelo de trabajo»: la jornada del 2026-11-19 contó sus capturas
  // como errores del sistema). Las que faltan se informan en la preparación.
  const VARIANTES_PEDIDAS=['Corona de zirconio · EJEMPLO','Corona metal-cerámica · EJEMPLO','Carilla de porcelana · EJEMPLO','Puente de zirconio · EJEMPLO',
    'Inlay de composite · EJEMPLO','Prótesis total · EJEMPLO','Guarda oclusal · EJEMPLO','Corona sobre implante · EJEMPLO','Retenedor · EJEMPLO',
    'Prótesis parcial acrílica · EJEMPLO','Modelo de trabajo · EJEMPLO','Esquelético · EJEMPLO'];
  let VARIANTES=[];
  // En curso (no se eligen otra vez) y descartados (fallaron por algo que no es carrera: no se repiten en la corrida).
  const ocupados={unidades:new Set(),trabajos:new Set(),ordenes:new Set(),clientes:new Set(),descartadas:new Set()};
  const lista=(...sets)=>sets.flatMap(x=>[...x]);
  let checklist,resultadosChecklist,ctxPago;const lotes={};
  const conflicto=r=>r.status===409&&['REVISION_CAMBIO','SALDO_CAMBIO'].includes(r.body?.code);
  // `mensaje`: el texto del rechazo (p. ej. «el campo «x» …» de un 400 DATOS_INVALIDOS); sin él no se sabe qué campo falló.
  const error=(r,paso)=>({estado:'error',http:r.status,codigo:r.body?.code??r.error??null,
    mensaje:typeof r.body?.message==='string'?r.body.message.slice(0,300):null,paso});
  const resultado=(r,esperado,paso,descartar=null)=>r.status===esperado?{estado:'ok',http:esperado,ms_comando:r.ms}
    :conflicto(r)?{estado:'conflicto'}:(descartar&&ocupados.descartadas.add(descartar),error(r,paso));

  async function preparar(){
    const vigentes=new Set((await db.query(`SELECT v.display_name FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      WHERE i.laboratory_id=$1 AND v.enabled AND v.display_name=ANY($2::text[])`,[labId,VARIANTES_PEDIDAS])).rows.map(r=>r.display_name));
    VARIANTES=VARIANTES_PEDIDAS.filter(v=>vigentes.has(v));
    const variantesAusentes=VARIANTES_PEDIDAS.filter(v=>!vigentes.has(v));
    if(!VARIANTES.length)throw Error('Uso real: ninguna variante de captura existe en el catálogo de la copia');
    const c=await con('calidad',s=>call(s,'/api/v1/calidad/checklists'));
    if(c.status!==200||!c.body?.items?.length)throw Error(`Uso real: sin checklist de Calidad (${c.status})`);
    checklist=c.body.items[0];
    resultadosChecklist=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
    const f=await con('finanzas',s=>call(s,'/api/v1/finanzas/contadores'));
    ctxPago=f.body?.contextos_pago?.[0]?.context_id;
    if(f.status!==200||!ctxPago)throw Error(`Uso real: sin contexto de pago (${f.status})`);
    // La copia de un año es anterior a Captura (104–189): Recepción solo tiene contextos por cliente y el alta v2 exige el
    // contexto global (CA-027). Desde 215 nace de su rol al listar sus contextos, antes de medir; si ya lo tiene, no cambia.
    const g=await con('recepcion',s=>call(s,'/api/v1/order-contexts'));
    if(g.status!==200||!g.body?.items?.some(i=>i.capture_all_customers))throw Error(`Uso real: recepción por rol fallida (${g.status} ${g.body?.code??''})`);
    // Lotes conocidos para los surtidos: una recepción general antes de la fase medida, como en generar.mjs.
    const skus=(await db.query('SELECT id FROM skus WHERE laboratory_id=$1 AND active ORDER BY code',[labId])).rows;
    const vence=(await db.query('SELECT ((now() AT TIME ZONE $1)::date+700)::text AS d',[zona])).rows[0].d;
    const marca=Date.now().toString(36);
    const r=await con('almacen',s=>call(s,'/api/v1/inventario/recepciones',{contract_version:'1',warehouse_id:almacenPrincipal,
      reference:`USO-REAL ${marca}`,lines:skus.map((k,i)=>({sku_id:k.id,new_lot:{code:`USO-${marca}-${i}`,expires_at:vence},quantity:'60000'}))}));
    if(r.status!==201)throw Error(`Uso real: recepción fallida (${r.status} ${r.body?.code??''})`);
    r.body.lines.forEach((l,i)=>{lotes[skus[i].id]=l.lot_id;});
    // Sesiones listas para los tipos de escritura más frecuentes antes de medir.
    for(const [rol,n] of [['tecnico',6],['calidad',2]])await Promise.all(Array.from({length:n},()=>con(rol,async()=>{})));
    return {checklist_id:checklist.id,contexto_pago:ctxPago,lotes:Object.keys(lotes).length,variantes_captura:VARIANTES,variantes_ausentes:variantesAusentes};
  }

  // Intenta hasta tres candidatos; `uno` devuelve null si no hay candidato, o el resultado del comando.
  async function conCandidatos(uno){
    let conflictos=0;
    for(let intento=0;intento<3;intento++){
      const r=await uno();
      if(r===null)return {estado:'sin_candidato',conflictos};
      if(r.estado!=='conflicto')return {...r,conflictos};
      conflictos++;
    }
    return {estado:'conflicto',conflictos};
  }
  const ocupar=async(set,id,fn)=>{set.add(id);try{return await fn();}finally{set.delete(id);}};

  const acciones={
    avance:()=>conCandidatos(async()=>{
      // En orden de llegada; si quedan menos de 3 UP por inspeccionar, primero las más cercanas a Calidad (menos nodos hasta
      // su siguiente estación de calidad): en la copia solo 1 de cada ≈3 000 UP en flujo tiene Calidad como siguiente nodo,
      // y sin esto las inspecciones por hora de los datos se quedan sin candidato.
      const u=(await db.query(`SELECT pu.id,pu.revision::text AS r FROM production_units pu
        JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        JOIN LATERAL (SELECT n.station_id FROM route_nodes n WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id
          AND n.version=pu.route_version AND n.ordinal>pu.node_ordinal ORDER BY n.ordinal LIMIT 1) sig ON true
        LEFT JOIN LATERAL (SELECT min(n.ordinal)-pu.node_ordinal AS nodos FROM route_nodes n
          JOIN stations ns ON (ns.laboratory_id,ns.id)=(n.laboratory_id,n.station_id)
          WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version
            AND n.ordinal>pu.node_ordinal AND ns.kind='calidad') cal ON true
        WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind<>'calidad' AND NOT (pu.id=ANY($2::uuid[]))
        ORDER BY CASE WHEN (SELECT count(*) FROM production_units q JOIN stations qs ON (qs.laboratory_id,qs.id)=(q.laboratory_id,q.station_id)
          WHERE q.laboratory_id=$1 AND q.status='en_flujo' AND qs.kind='calidad' AND q.quality_status='pendiente'
            AND NOT (q.id=ANY($2::uuid[])))<3 THEN cal.nodos END NULLS LAST,
          pu.entered_at,pu.id LIMIT 1`,[labId,lista(ocupados.unidades,ocupados.descartadas)])).rows[0];
      if(!u)return null;
      return ocupar(ocupados.unidades,u.id,()=>con('tecnico',async s=>
        resultado(await call(s,`/api/v1/produccion/unidades/${u.id}/avance`,{expected_revision:u.r}),200,'avance',u.id)));
    }),
    inspeccion:()=>conCandidatos(async()=>{
      const u=(await db.query(`SELECT pu.id,pu.revision::text AS r FROM production_units pu
        JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind='calidad' AND pu.quality_status='pendiente' AND NOT (pu.id=ANY($2::uuid[]))
        ORDER BY pu.entered_at,pu.id LIMIT 1`,[labId,lista(ocupados.unidades,ocupados.descartadas)])).rows[0];
      if(!u)return null;
      return ocupar(ocupados.unidades,u.id,()=>con('calidad',async s=>{
        const cuerpo={expected_revision:u.r,checklist_id:checklist.id,checklist_version:checklist.current_version,results:resultadosChecklist,outcome:'aprobada'};
        let r=await call(s,`/api/v1/calidad/unidades/${u.id}/inspeccion`,cuerpo);
        if(r.status===422&&r.body?.code==='JUSTIFICACION_REQUERIDA')
          r=await call(s,`/api/v1/calidad/unidades/${u.id}/inspeccion`,{...cuerpo,materials_justification:'Uso real · SINTÉTICO'});
        return resultado(r,200,'inspeccion',u.id);
      }));
    }),
    consumo:()=>conCandidatos(async()=>{
      const u=(await db.query(`SELECT pu.id,pu.work_id FROM production_units pu
        WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND NOT (pu.id=ANY($2::uuid[])) AND NOT (pu.work_id=ANY($3::uuid[]))
          AND EXISTS (SELECT 1 FROM inventory_delivery_custody k WHERE k.laboratory_id=pu.laboratory_id AND k.work_id=pu.work_id AND k.assigned>0)
          -- Las restricciones de lote de custodia.js (sin caducidad, vencido a la fecha del laboratorio, retenido) rechazan el consumo.
          AND NOT EXISTS (SELECT 1 FROM inventory_delivery_custody k JOIN stock_lots l ON (l.laboratory_id,l.id)=(k.laboratory_id,k.lot_id)
            WHERE k.laboratory_id=pu.laboratory_id AND k.work_id=pu.work_id AND k.assigned>0
              AND (l.expires_at IS NULL OR l.expires_at<(now() AT TIME ZONE $4)::date
                OR EXISTS (SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=l.laboratory_id AND h.lot_id=l.id AND h.released_at IS NULL)))
        ORDER BY pu.entered_at,pu.id LIMIT 1`,[labId,lista(ocupados.unidades,ocupados.descartadas),lista(ocupados.trabajos),zona])).rows[0];
      if(!u)return null;
      return ocupar(ocupados.unidades,u.id,()=>ocupar(ocupados.trabajos,u.work_id,async()=>{
        const lines=(await db.query(`SELECT k.lot_id,sum(k.assigned)::text AS quantity FROM inventory_delivery_custody k
          WHERE k.laboratory_id=$1 AND k.work_id=$2 AND k.assigned>0 GROUP BY k.lot_id ORDER BY k.lot_id`,[labId,u.work_id])).rows;
        if(!lines.length)return {estado:'conflicto'};
        return con('tecnico',async s=>resultado(await call(s,'/api/v1/inventario/consumos',{unit_id:u.id,warehouse_id:null,lines}),201,'consumo',u.id));
      }));
    }),
    captura:()=>con('recepcion',async s=>{
      if(!VARIANTES.length)throw Error('Uso real: captura sin preparar (variantes de la copia sin leer)');
      const works=Array.from({length:3+Math.floor(r01()*5)},()=>({variant:pick(VARIANTES),quantity:String(1+Math.floor(r01()*2))}));
      const inicio=performance.now();
      // capturarOrden lanza con el estado HTTP en el mensaje («alta fallida 503 …»).
      try{await capturar({post:(x,p,b,o)=>call(x,p,b,o)},s,{customerCode:pick(CLIENTES),patient:PACIENTE_USO_REAL,works});}
      catch(e){const http=Number(/alta fallida (\d+)/.exec(e.message)?.[1])||null;
        return {estado:'error',http,codigo:e.message.slice(0,120),paso:'captura',conflictos:0};}
      return {estado:'ok',http:201,ms_comando:performance.now()-inicio,conflictos:0};
    }),
    aprobacion:()=>conCandidatos(async()=>{
      const o=(await db.query(`SELECT oa.order_id AS id FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
        WHERE oa.laboratory_id=$1 AND oa.approved_at IS NULL AND oa.cancelled_at IS NULL AND oa.review_status='en_revision'
          AND o.customer_id IS NOT NULL AND NOT (oa.order_id=ANY($2::uuid[]))
        ORDER BY o.submitted_at,o.id LIMIT 1`,[labId,lista(ocupados.ordenes,ocupados.descartadas)])).rows[0];
      if(!o)return null;
      return ocupar(ocupados.ordenes,o.id,()=>con('coordinador',async s=>{
        const d=await call(s,`/api/v1/tablero/ordenes/${o.id}`);
        if(d.status!==200)return error(d,'detalle');
        const q=await call(s,`/api/v1/tablero/ordenes/${o.id}/cotizacion`);
        if(q.status!==200||!q.body?.suggested_committed_due_date){ocupados.descartadas.add(o.id);return error(q,'cotizacion');}
        return resultado(await call(s,`/api/v1/tablero/ordenes/${o.id}/aprobacion`,{expected_revision:d.body.revision,
          priority:pick(['normal','normal','alta']),committed_due_date:q.body.suggested_committed_due_date,incorporar:true}),200,'aprobacion',o.id);
      }));
    }),
    surtido:()=>conCandidatos(async()=>{
      const o=(await db.query(`SELECT r.order_id AS id FROM stock_reservations r JOIN orders o ON (o.laboratory_id,o.id)=(r.laboratory_id,r.order_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
        WHERE r.laboratory_id=$1 AND r.status IN ('reservada','faltante') AND oa.cancelled_at IS NULL AND oa.delivered_at IS NULL
          AND NOT (r.order_id=ANY($2::uuid[]))
        GROUP BY r.order_id,o.submitted_at ORDER BY o.submitted_at,r.order_id LIMIT 1`,[labId,lista(ocupados.ordenes,ocupados.descartadas)])).rows[0];
      if(!o)return null;
      return ocupar(ocupados.ordenes,o.id,async()=>{
        const res=(await db.query(`SELECT r.id,r.sku_id,r.warehouse_id,(r.quantity-r.fulfilled)::text AS q FROM stock_reservations r
          WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status IN ('reservada','faltante') ORDER BY r.id`,[labId,o.id])).rows;
        const lineas=res.filter(x=>x.warehouse_id===res[0]?.warehouse_id&&lotes[x.sku_id]);
        if(!lineas.length){ocupados.descartadas.add(o.id);return {estado:'conflicto'};}
        return con('almacen',async s=>resultado(await call(s,'/api/v1/inventario/surtidos',{contract_version:'1',order_id:o.id,warehouse_id:lineas[0].warehouse_id,
          lines:lineas.map(x=>({reservation_id:x.id,lot_id:lotes[x.sku_id],quantity:x.q}))}),201,'surtido',o.id));
      });
    }),
    entrega:()=>conCandidatos(async()=>{
      const o=(await db.query(`SELECT oa.order_id AS id FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
        WHERE oa.laboratory_id=$1 AND oa.approved_at IS NOT NULL AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL
          AND oa.review_status='revisada_conforme' AND NOT (oa.order_id=ANY($2::uuid[]))
          -- Una UP consolidada en un envío vigente se entrega desde Logística (tablero-ordenes.js, UNIDAD_EN_ENVIO_LOGISTICO).
          AND NOT EXISTS (SELECT 1 FROM logistics_shipment_units su JOIN logistics_shipments sh ON (sh.laboratory_id,sh.id)=(su.laboratory_id,su.shipment_id)
            JOIN production_units pe ON (pe.laboratory_id,pe.id)=(su.laboratory_id,su.unit_id)
            WHERE su.laboratory_id=oa.laboratory_id AND pe.order_id=oa.order_id AND su.removed_at IS NULL AND sh.status IN ('abierta','en_ruta'))
          AND EXISTS (SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
          AND NOT EXISTS (SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status<>'lista')
        ORDER BY o.submitted_at,o.id LIMIT 1`,[labId,lista(ocupados.ordenes,ocupados.descartadas)])).rows[0];
      if(!o)return null;
      return ocupar(ocupados.ordenes,o.id,()=>con('logistica',async s=>
        resultado(await call(s,`/api/v1/tablero/ordenes/${o.id}/entrega`,{received_by:'Recepción (uso real · SINTÉTICO)'}),200,'entrega',o.id)));
    }),
    pago:()=>conCandidatos(async()=>{
      const cargo=(await db.query(`SELECT c.id,c.customer_id,(c.amount-coalesce((SELECT sum(pa.amount) FROM payment_applications pa
          WHERE pa.laboratory_id=c.laboratory_id AND pa.charge_id=c.id),0))::text AS b
        FROM charges c JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(c.laboratory_id,c.order_id) AND oa.delivered_at IS NOT NULL
        WHERE c.laboratory_id=$1 AND NOT (c.customer_id=ANY($2::uuid[])) AND NOT (c.id=ANY($3::uuid[]))
          AND c.amount>coalesce((SELECT sum(pa.amount) FROM payment_applications pa WHERE pa.laboratory_id=c.laboratory_id AND pa.charge_id=c.id),0)
        ORDER BY oa.delivered_at,c.id LIMIT 1`,[labId,lista(ocupados.clientes),lista(ocupados.descartadas)])).rows[0];
      if(!cargo)return null;
      return ocupar(ocupados.clientes,cargo.customer_id,()=>con('finanzas',async s=>{
        const cta=await call(s,`/api/v1/finanzas/cuentas/${cargo.customer_id}`);
        if(cta.status!==200)return error(cta,'cuenta');
        return resultado(await call(s,'/api/v1/finanzas/pagos',{context_id:ctxPago,customer_id:cargo.customer_id,amount:cargo.b,method:'efectivo',
          received_on:cta.body.hoy,expected_account_revision:cta.body.revision,applications:[{charge_id:cargo.id,amount:cargo.b}]}),201,'pago',cargo.id);
      }));
    }),
  };
  const lecturasAutor=new Set();let erroresLecturaAutor=0;
  const leerTrasEscribir=clase=>{
    const p=Promise.resolve().then(()=>trasEscribir(clase,fn=>con(ROL_ESCRITURA[clase],fn))).catch(()=>{erroresLecturaAutor++;})
      .finally(()=>lecturasAutor.delete(p));
    lecturasAutor.add(p);
  };
  return {preparar,sesionesCreadas:()=>sesiones.creadas,ejecutar:async clase=>{
    if(!acciones[clase])throw Error(`Uso real: tipo de escritura desconocido ${clase}`);
    let r;
    try{r=await acciones[clase]();}catch(e){return {estado:'error',http:null,codigo:String(e.message).slice(0,120),paso:clase,conflictos:0};}
    if(trasEscribir&&r?.estado==='ok')leerTrasEscribir(clase);
    return r;
  },esperarLecturas:async()=>{while(lecturasAutor.size)await Promise.allSettled([...lecturasAutor]);return {errores:erroresLecturaAutor};}};
}
