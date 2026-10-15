# Extractos de código del lector canónico

Copia de lectura del checkout `a99dd4b89d43dc5bbc116865cd8fbbf826631926` con cambios locales preexistentes. Cada encabezado contiene la huella SHA-256 del archivo completo; los números a la izquierda son las líneas originales. No es una versión separada del producto.

## apps/api/src/modulos/tablero-produccion.js:25-97

SHA-256 archivo: b8506f6984d2cf73f61cc03038f936ad9ce7af44fe0a89d83b20896d72b89907

```text
  25 | 
  26 | export async function registrar({app,pool,config,options}) {
  27 |   if(options?.proyeccionProduccion?.publicar===true){
  28 |     const unregister=registrarTrasConfirmacion(pool,publicarCambioProduccion);
  29 |     app.addHook('onClose',async()=>{unregister();});
  30 |   }
  31 |   const read=readRoute(app,pool,config), command=commandRoute(app,pool,config);
  32 |   const calcularTablero=crearLecturaTablero(config);
  33 |   read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
  34 |     parse(z.strictObject({}),req.query ?? {});
  35 |     const trace=crearTrazaFases('production_summary');
  36 |     try {
  37 |       if(options?.proyeccionProduccion?.leer===true&&
  38 |         perfilCorteProduccionCubierto(auth,{q:'',categoria:'all',prioridad:'all',sla:'all',
  39 |           vista:'tablero',inspeccion:'pendiente'})){
  40 |         const certificate=await certificadoProduccion(c,config);
  41 |         if(certificate.ok){
  42 |           const result=await resumenDesdeHechosPublicados(c,await contextoResumenPublicado(c,config,auth));
  43 |           trace?.mark('resumen_publicado');
  44 |           return result;
  45 |         }
  46 |       }
  47 |       const data=await calcularTablero(c,auth);
  48 |       trace?.mark('calcular_tablero');
  49 |       const result=resumenTablero(data);
  50 |       trace?.mark('resumen_tablero');
  51 |       return result;
  52 |     } finally { trace?.finish(); }
  53 |   });
  54 |   command('/api/v1/produccion/tablero/consultas',{
  55 |     name:'consultarProduccion',permissions:LEER,schema:filtros,isolation:'repeatable-read',
  56 |     receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string()}),
  57 |     execute:async({client:c,auth,body,key})=>{
  58 |       const trace=crearTrazaFases('production_cut');
  59 |       try {
  60 |         if(options?.proyeccionProduccion?.leer===true){
  61 |           const projected=await guardarCorteProduccionPublicado(c,config,auth,body);
  62 |           if(projected){trace?.mark('guardar_consulta_vector');
  63 |             return {status:201,result:{operation_id:key,...projected}};}
  64 |         }
  65 |         let data=await calcularTablero(c,auth,{detalleEntregadas:body.entregadas});
  66 |         trace?.mark('calcular_tablero');
  67 |         let items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,body,data.hoy,data.motor,config.laboratoryTimezone)),
  68 |           data.motor,data.model.stations,body.vista);
  69 |         trace?.mark('filtrar_ordenar');
  70 |         let compact=compactarCorteProduccion(items,resumenTablero(data),{proyectarOrden:true});
  71 |         trace?.mark('compactar_corte');
  72 |         const stored={summary:compact.summary,totalItems:items.length,chunkSize:50,encodedChunks:[]};
  73 |         data=null;items=null;
  74 |         for(let i=0;i<compact.items.length;i+=50){
  75 |           stored.encodedChunks.push(await compactarBloqueOrdenesAsync(compact.items.slice(i,i+50)));
  76 |           compact.items.fill(null,i,Math.min(i+50,compact.items.length));
  77 |         }
  78 |         trace?.mark('comprimir_bloques');
  79 |         compact=null;
  80 |         const cut=await guardarConsulta(c,config,auth,'produccion',body,stored);
  81 |         trace?.mark('guardar_consulta');
  82 |         return {status:201,result:{operation_id:key,...cut}};
  83 |       } finally { trace?.finish(); }
  84 |     },
  85 |   });
  86 |   read('/api/v1/produccion/tablero',LEER,async(c,req,auth)=>{
  87 |     const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query ?? {});
  88 |     const opened=await abrirConsulta(c,config,auth,'produccion',q);
  89 |     if(opened.summary.__backend==='vector')return paginaConsultaConResolver(c,config,auth,'produccion',q,
  90 |       args=>resolverPaginaProduccionPublicada(args,config));
  91 |     return expandirCorteProduccion(await paginaConsulta(c,config,auth,'produccion',q,{decodeChunk:expandirBloqueOrdenes}));
  92 |   });
  93 |   read('/api/v1/produccion/tablero/unidades/:id',LEER,async(c,req,auth)=>{
  94 |     const {id}=parse(z.strictObject({id:uuid}),req.params);
  95 |     const items=await unidadesBajoDemanda(c,config,auth,{unitId:id});
  96 |     const unit=items[0];
  97 |     if (!unit) fail(404,'NO_ENCONTRADO');
```

## apps/api/src/dominio/tablero-produccion.js:35-210

SHA-256 archivo: 91792f109ce4f3708ac4cd528986934a997b9f1c20d55cdbbc647148e368f1f3

```text
  35 | 
  36 | // El motor no necesita cartera, materiales de toda la orden ni datos para dibujar su listado administrativo.
  37 | async function contextoComercial(c,config,unidades) {
  38 |   const ids=[...new Set([...unidades.items,...unidades.pending].map(u=>u.order_id))];
  39 |   let cache=contextosComerciales.get(config);
  40 |   if(!cache){cache=crearCacheLectura({limite:4});contextosComerciales.set(config,cache);}
  41 |   const base=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,ids},async client=>
  42 |     congelarLectura(await contextoComercialCanonico(client,config,ids)));
  43 |   return {...base,today:unidades.today,economy_visible:unidades.economy_visible};
  44 | }
  45 | 
  46 | async function contextoComercialCanonico(c,config,ids) {
  47 |   const items=(await c.query(`SELECT o.id AS order_id,oa.folio,h.patient_reference,d.id AS dentist_id,d.display_name AS dentist_name,
  48 |     cu.id AS customer_id,cu.kind AS customer_kind,cu.display_name AS customer_name,s.code AS site_code,
  49 |     (o.submitted_at AT TIME ZONE $2)::date::text AS submitted_day,
  50 |     (SELECT json_agg(json_build_object('name',cv.display_name,'quantity',wv.quantity::text) ORDER BY w.position)
  51 |       FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  52 |       JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
  53 |       WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL) AS works
  54 |     FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
  55 |     JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  56 |     JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
  57 |     LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  58 |     LEFT JOIN sites s ON (s.laboratory_id,s.id)=(oa.laboratory_id,oa.site_id)
  59 |     WHERE o.laboratory_id=$1 AND o.id=ANY($3::uuid[])`,[config.labId,config.laboratoryTimezone,ids])).rows;
  60 |   const hay = ids.length>0 || (await c.query('SELECT EXISTS(SELECT 1 FROM orders WHERE laboratory_id=$1) AS hay',[config.labId])).rows[0].hay;
  61 |   return {items,hay_ordenes:hay};
  62 | }
  63 | 
  64 | function adaptarContexto(o,hoy) {
  65 |   return {id:o.order_id,code:o.folio,patient:o.patient_reference,doctor:o.dentist_name,doctorId:o.dentist_id,
  66 |     customerId:o.customer_id,customerName:o.customer_name,customerKind:o.customer_kind,
  67 |     clinicaId:o.customer_kind==='clinic' ? o.customer_id : null,sede:o.site_code,today:o.submitted_day===hoy,
  68 |     work:(o.works ?? []).map(w=>`${w.name}${Number(w.quantity)>1 ? ` × ${Number(w.quantity)}` : ''}`).join(' + ') || '—'};
  69 | }
  70 | 
  71 | // Todas las lecturas comparten la transacción del llamador y su autorización.
  72 | export async function calcularTablero(c, config, auth,{detalleEntregadas=false}={}) {
  73 |   return construirTablero(await leerDatosTablero(c,config,auth,{detalleEntregadas}),config);
  74 | }
  75 | 
  76 | async function leerDatosTablero(c,config,auth,{detalleEntregadas=false}={},trace=null) {
  77 |   // listaUnidades cambia plan_cache_mode solo para su sentencia preparada;
  78 |   // terminarla antes de las otras lecturas conserva ese alcance.
  79 |   const unidades=await medirAsync(trace,'leer_unidades',()=>
  80 |     leerUnidades(c,config,{query:{dias_entregadas:30}},auth,{detalleEntregadas}));
  81 |   const estructura=await medirAsync(trace,'leer_estructura',()=>leerEstructura(c,config,{query:{}},auth));
  82 |   const historial=await medirAsync(trace,'leer_historial',()=>leerHistorial(c,config,{query:{dias:30}},auth));
  83 |   const lecturas=crearColaConsultas(c);
  84 |   const precision=async()=>{
  85 |     if(!labScope(auth,'inteligencia.leer'))return {estado:'sin_permiso'};
  86 |     const ctx = await contexto(lecturas, config, auth);
  87 |     return {estado:'ok',datos:{precision:await precisionPronostico(lecturas,{...ctx,hoy:unidades.today})}};
  88 |   };
  89 |   const [ordenes,ncs,bi]=await Promise.all([
  90 |     labScope(auth,'ordenes.leer')?medirAsync(trace,'contexto_comercial',()=>contextoComercial(lecturas,config,unidades)):null,
  91 |     ['produccion.leer','calidad.leer'].some(p=>labScope(auth,p))?
  92 |       medirAsync(trace,'leer_no_conformidades',()=>leerNoConformidades(lecturas,config,{query:{}},auth,true)):null,
  93 |     medirAsync(trace,'leer_precision',precision),
  94 |   ]);
  95 |   return {unidades,estructura,historial,ordenes,ncs,bi};
  96 | }
  97 | 
  98 | // Reutiliza fuentes SQL, nunca el motor ni el reloj de la presentación. La
  99 | // vigencia termina al salir el primer hecho de las ventanas móviles de 30 días
 100 | // o al cambiar la fecha civil. No se usa una edad arbitraria como garantía.
 101 | export function crearLecturaTablero(config) {
 102 |   const cache=crearCacheLectura({limite:4,vigencia:raw=>raw.vence_ms,vigenciaDesde:raw=>raw.desde_ms});
 103 |   const reloj=async c=>(await c.query(`SELECT ${isoText('transaction_timestamp()')} AS ahora,
 104 |     (extract(epoch FROM transaction_timestamp())*1000)::text AS instante,
 105 |     (transaction_timestamp() AT TIME ZONE $1)::date::text AS hoy`,[config.laboratoryTimezone])).rows[0];
 106 |   return async(c,auth,options={})=>{
 107 |     const trace=crearTrazaDominioProduccion();
 108 |     try {
 109 |       const t=await medirAsync(trace,'reloj',()=>reloj(c));
 110 |       const ctx={lab:config.labId,tz:config.laboratoryTimezone,hoy:t.hoy,ahora:t.instante,
 111 |         visibilidad:{economia:['ordenes.economia','finanzas.leer'].some(p=>labScope(auth,p)),
 112 |           costos:ambito('produccion.costos').leer.some(p=>labScope(auth,p)),
 113 |           comercial:labScope(auth,'ordenes.leer'),ncs:['produccion.leer','calidad.leer'].some(p=>labScope(auth,p)),
 114 |           bi:labScope(auth,'inteligencia.leer')},detalleEntregadas:Boolean(options.detalleEntregadas)};
 115 |       const raw=await medirAsync(trace,'espera_cache',()=>cache(c,ctx,async client=>{
 116 |         const bounds=await medirAsync(trace,'limites_vigencia',async()=>(await client.query(`SELECT (extract(epoch FROM least(
 117 |           (($2::date+1)::timestamp AT TIME ZONE $3),
 118 |           ((date_trunc('hour',transaction_timestamp() AT TIME ZONE $3)+interval '1 hour') AT TIME ZONE $3),
 119 |           (SELECT min(delivered_at)+interval '30 days' FROM production_units WHERE laboratory_id=$1 AND status='entregada'
 120 |             AND delivered_at>transaction_timestamp()-interval '30 days'),
 121 |           (SELECT min(at)+interval '30 days' FROM production_unit_events WHERE laboratory_id=$1 AND type IN ('entrada','salida','regreso')
 122 |             AND at>transaction_timestamp()-interval '30 days')))*1000)::text AS vence,
 123 |           (extract(epoch FROM greatest(($2::date::timestamp AT TIME ZONE $3),
 124 |             (date_trunc('hour',transaction_timestamp() AT TIME ZONE $3) AT TIME ZONE $3),
 125 |             (SELECT max(delivered_at)+interval '30 days' FROM production_units WHERE laboratory_id=$1 AND status='entregada'
 126 |               AND delivered_at<=transaction_timestamp()-interval '30 days'),
 127 |             (SELECT max(at)+interval '30 days' FROM production_unit_events WHERE laboratory_id=$1 AND type IN ('entrada','salida','regreso')
 128 |               AND at<=transaction_timestamp()-interval '30 days')))*1000)::text AS desde`,[config.labId,t.hoy,config.laboratoryTimezone])).rows[0]);
 129 |         const source=await medirAsync(trace,'leer_datos_tablero',()=>leerDatosTablero(client,config,auth,options,trace));
 130 |         const preparation=medirSync(trace,'preparar_tablero',()=>prepararTablero(source,config));
 131 |         return medirSync(trace,'congelar_preparacion',()=>congelarLectura({preparacion:preparation,
 132 |           vence_ms:Math.floor(Number(bounds.vence))-1,desde_ms:Math.ceil(Number(bounds.desde))+1}));
 133 |       }));
 134 |       // transaction_timestamp es constante durante esta lectura, incluso
 135 |       // si el cálculo termina después de una frontera de su ventana.
 136 |       return medirSync(trace,'construir_preparado',()=>construirPreparado(raw.preparacion,config,false,t.ahora,trace));
 137 |     } finally { trace?.finish(); }
 138 |   };
 139 | }
 140 | 
 141 | export async function unidadesBajoDemanda(c,config,auth,{orderId,unitId}) {
 142 |   if (unitId) {
 143 |     const row=(await c.query('SELECT order_id FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0];
 144 |     if (!row) return [];
 145 |     orderId=row.order_id;
 146 |   }
 147 |   const unidades=await leerUnidadesDeOrden(c,config,auth,orderId,null);
 148 |   const estructura=await leerEstructura(c,config,{query:{}},auth);
 149 |   const items=construirTablero({unidades,estructura,historial:{},ordenes:null,ncs:null,bi:{estado:'sin_permiso'}},config,true).model.units
 150 |     .map(u=>u.status==='cancelada' ? {...u,estadoCodigo:'CANCELADA',estado:'Cancelada',sla:'cancelada',bufferH:null,etaTs:null} : u);
 151 |   return unitId ? items.filter(u=>u.uuid===unitId) : items;
 152 | }
 153 | 
 154 | // Refresca una UP usando la misma selección del tablero. Las NC se leen en
 155 | // esta transacción para conservar los códigos públicos de Calidad.
 156 | export async function unidadesElegiblesBajoDemanda(c,config,auth,{orderId,unitId}) {
 157 |   if(unitId){
 158 |     const row=(await c.query(`SELECT order_id FROM production_units
 159 |       WHERE laboratory_id=$1 AND id=$2`,[config.labId,unitId])).rows[0];
 160 |     if(!row)return [];
 161 |     orderId=row.order_id;
 162 |   }
 163 |   const unidades=await leerUnidadesElegiblesDeOrden(c,config,auth,orderId);
 164 |   const estructura=await leerEstructura(c,config,{query:{}},auth);
 165 |   const ids=unidades.items.map(row=>row.unit_id);
 166 |   const ncs=ids.length?(await c.query(`SELECT unit_id,code,status FROM nonconformities
 167 |     WHERE laboratory_id=$1 AND unit_id=ANY($2::uuid[])
 168 |     ORDER BY created_at DESC,id`,[config.labId,ids])).rows:[];
 169 |   const items=construirTablero({unidades,estructura,historial:{},ordenes:null,
 170 |     ncs:{items:ncs},bi:{estado:'sin_permiso'}},config,true).model.units;
 171 |   return unitId?items.filter(unit=>unit.uuid===unitId):items;
 172 | }
 173 | 
 174 | function construirTablero(raw, config, detalle = false) {
 175 |   return construirPreparado(prepararTablero(raw,config),config,detalle);
 176 | }
 177 | 
 178 | function prepararTablero(raw,config) {
 179 |   const {estructura}=raw;
 180 |   const stations = estructura.stations.filter(s => s.active && s.on_board)
 181 |     .sort((a,b) => a.ordinal-b.ordinal || a.code.localeCompare(b.code))
 182 |     .map(s => ({id: s.code, uuid: s.id, label: s.label, kind: s.kind, responsable: s.responsible}));
 183 |   const preparado = prepararOperacion(raw, stations, config.laboratoryTimezone,adaptarContexto);
 184 |   return {stations,preparado};
 185 | }
 186 | 
 187 | function construirPreparado({stations,preparado},config,detalle=false,ahora=null,trace=null) {
 188 |   const p = ahora===null?preparado.parametros:{...preparado.parametros,now:ahora};
 189 |   let unidadesEntregadas;
 190 |   if(Object.isFrozen(preparado)){
 191 |     let map=unidadesEntregadasPorPreparacion.get(preparado);
 192 |     if(!map){map=new WeakMap();unidadesEntregadasPorPreparacion.set(preparado,map);}
 193 |     unidadesEntregadas={get:u=>map.get(u),set:(u,value)=>map.set(u,congelarLectura(value))};
 194 |   }
 195 |   const motor = crearMotorFlujo({STATIONS: stations, FLOW_NOW_ISO: p.now, STATION_FLOW: p.stationFlow,
 196 |     unidadesEntregadas,unidadesPendientes:unidadesEntregadas,unidadesActivas:unidadesEntregadas,
 197 |     PLAZOS: p.plazos ?? {umbralRiesgoH: null, umbralIncumplimientoH: null, jornadaH: null, diasHabiles: null},
 198 |     FLOW_HISTORY: p.history, FLOW_COSTS: {...p.costs, disponible: Boolean(p.costs)}, FLOW_EVENT_LABELS: {},
 199 |     CONSTRAINT_ACTIONS: p.constraintActions, CAPACITY_FORECAST: p.capacityForecast, FORECAST_ACCURACY: p.forecastAccuracy,
 200 |     FORECAST_ESTADO: p.forecastEstado, RESTRICCIONES: p.restricciones ?? {pesos: null, saturacion: null, metaOtd: null},
 201 |     timezone: config.laboratoryTimezone, finDeDia: crearFinDeDiaEnZona(config.laboratoryTimezone)});
 202 |   if (detalle) return {...preparado,parametros:p,motor,model:{units:motor.deriveProductionUnits(preparado.entrada)}};
 203 |   const model = medirSync(trace,'build_flow_model',()=>motor.buildFlowModel(preparado.entrada));
 204 |   model.eficienciaSerie = motor.flowEfficiencyTrend(model.units);
 205 |   model.sla.counts = {atRisk: model.sla.atRisk.length, ordersAtRisk: model.sla.ordersAtRisk.length, live: model.sla.live.length};
 206 |   model.sla.buckets = [h => h < 0, h => h >= 0 && h < 6, h => h >= 6 && h < 18, h => h >= 18 && h < 48, h => h >= 48]
 207 |     .map(test => model.sla.live.filter(u => test(u.bufferH)).length);
 208 |   return {...preparado,parametros:p, model, motor};
 209 | }
 210 | 
```

## apps/api/src/dominio/tablero-produccion.js:210-267

SHA-256 archivo: 91792f109ce4f3708ac4cd528986934a997b9f1c20d55cdbbc647148e368f1f3

```text
 210 | 
 211 | // No referencia filas: el tamaño de las métricas depende de estaciones y ventana, no del número de UP.
 212 | export function resumenTablero({model, parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes}) {
 213 |   const compactStation = s => s ? {...s, units: []} : null;
 214 |   const constraint = model.constraint ? {...compactStation(model.constraint), siguiente: compactStation(model.constraint.siguiente)} : null;
 215 |   // La función nunca cruza JSON, pero su cierre retenía todas las UP mientras
 216 |   // se guardaba el corte. El resumen conserva únicamente sus datos publicables.
 217 |   const {unitIdDeRef,...publicModel}=model;
 218 |   return {parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes,
 219 |     model: {...publicModel, units: [], stations: model.stations.map(compactStation), constraint,
 220 |       sla: {...model.sla, atRisk: [], ordersAtRisk: [], live: []}, calidad: {...model.calidad, ncRegistros: []}}};
 221 | }
 222 | 
 223 | const normal = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 224 | export function coincideUnidad(u, f, today, motor, timezone) {
 225 |   if (f.solo_incorporadas && u.pendiente) return false;
 226 |   if (f.unidad && u.uuid !== f.unidad) return false;
 227 |   if (f.orden && u.orderId !== f.orden) return false;
 228 |   if (!f.entregadas && u.delivered) return false;
 229 |   if (f.estacion && u.station !== f.estacion) return false;
 230 |   if (f.categoria !== 'all' && u.category !== f.categoria) return false;
 231 |   if (f.prioridad !== 'all' && u.priority !== f.prioridad) return false;
 232 |   if (f.dentista && u.doctorId !== f.dentista) return false;
 233 |   if (f.clinica === 'independiente' ? Boolean(u.clinicaId) : f.clinica && u.clinicaId !== f.clinica) return false;
 234 |   if (f.sla !== 'all' && u.sla !== f.sla) return false;
 235 |   if (f.solo_prioritarias && u.priority === 'normal') return false;
 236 |   if (f.solo_hoy && new Date(u.createdTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today) return false;
 237 |   if (f.vista === 'riesgo' && (u.pendiente || u.delivered || u.sla === 'ok')) return false;
 238 |   if (f.vista === 'inspeccion') {
 239 |     if (u.pendiente || u.delivered) return false;
 240 |     const p = motor.partidaDesdeUnidad(u), pendiente = p.enCalidad && !['liberada','rechazada'].includes(p.qualityStatus);
 241 |     if (f.inspeccion === 'pendiente' && !pendiente) return false;
 242 |     if (f.inspeccion === 'alta' && (!pendiente || p.priority !== 'alta')) return false;
 243 |     if (f.inspeccion === 'hoy' && (!p.enCalidad || new Date(u.enteredTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today)) return false;
 244 |     if (f.inspeccion === 'bloqueados' && !((p.enCalidad && !p.materialsComplete) || p.qualityStatus === 'rechazada')) return false;
 245 |     if (f.inspeccion === 'liberadas' && p.qualityStatus !== 'liberada') return false;
 246 |     if (f.inspeccion === 'logistica' && !(p.qualityStatus === 'liberada' && p.deliveryStatus === 'pendiente' && p.estadoCodigo === 'COMPLETADA')) return false;
 247 |   }
 248 |   return !f.q || [u.id,u.tipo,u.orderCode,u.paciente,u.dentista,u.order?.customerName,u.order?.work].some(v => normal(v).includes(normal(f.q)));
 249 | }
 250 | 
 251 | // Mantiene el orden del tablero completo: UP en flujo, riesgo, prioridad y espera.
 252 | // El ID resuelve empates antes del orden estable del motor; el riesgo usa buffer global.
 253 | export function ordenarUnidades(items,motor,stations,vista) {
 254 |   const key=u=>u.uuid ?? u.id;
 255 |   const stable=[...items].sort((a,b)=>key(a).localeCompare(key(b)));
 256 |   if (vista==='riesgo') return stable.sort((a,b)=>(a.bufferH ?? 0)-(b.bufferH ?? 0));
 257 |   if (vista==='inspeccion') return items;
 258 |   const grouped=motor.groupUnitsByStation(stable);
 259 |   const known=new Set(stations.map(s=>s.id));
 260 |   return [...stations.flatMap(s=>grouped[s.id] ?? []),...stable.filter(u=>!known.has(u.station))];
 261 | }
 262 | 
```

## apps/api/src/modulos/produccion.js:43-85

SHA-256 archivo: 4ac59f95c7909aa88c57cc441cb5b4adde2fc8dc0333866b65f378ed81267850

```text
  43 | const UNIDADES_SQL = `SELECT pu.id AS unit_id,pu.code,pu.order_id,oa.folio,h.patient_reference,d.display_name AS dentist_name,d.id AS dentist_id,
  44 |   cu.id AS customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,oa.priority,si.code AS site_code,
  45 |   pu.work_id,cv.display_name AS work_name,ci.category,wv.quantity::text AS quantity,wv.unit,
  46 |   pl.code AS line_code,pr.code AS route_code,pu.route_version,pu.node_ordinal,n.node_code,n.label AS node_label,n.node_type,n.estimated_minutes,
  47 |   (SELECT count(*) FROM route_nodes x WHERE x.laboratory_id=pu.laboratory_id AND x.route_id=pu.route_id AND x.version=pu.route_version)::int AS nodes_total,
  48 |   s.code AS station_code,s.label AS station_label,s.kind AS station_kind,${isoText('pu.entered_at')} AS entered_at,${isoText('pu.started_at')} AS started_at,
  49 |   ${isoText('pu.created_at')} AS created_at,${isoText('o.submitted_at')} AS submitted_at,oa.committed_due_date::text AS committed_due_date,
  50 |   pu.status,pu.quality_status,${isoText('pu.delivered_at')} AS delivered_at,pu.revision::text AS revision,
  51 |   (pu.delivered_at AT TIME ZONE $3)::date::text AS delivered_day,${MEDICION_FLUJO_SQL} AS flow_measure,
  52 |   (SELECT count(*) FROM production_unit_events e WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type='regreso')::int AS returns_count,
  53 |   (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int AS reworks_total,
  54 |   (SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado')::int AS reworks_open,
  55 |   (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id)::int AS ncs_total,
  56 |   (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id AND x.status<>'cerrada')::int AS ncs_open,
  57 |   ${INSPECCION_SQL} AS last_inspection,
  58 |   -- AUD-131: una UP entregada o cancelada no calcula su estado de materiales en la lista (null, «no aplica»).
  59 |   CASE WHEN pu.status IN ('entregada','cancelada') THEN NULL ELSE ${estadoMaterialesSql('pu', 'sr.work_id=pu.work_id')} END AS materials_status,
  60 |   ${EVIDENCIAS_SQL} AS evidence_count,${EVENTO_SQL} AS last_event,${TECNICO_SQL} AS last_technician,
  61 |   pli.line_amount::text AS amount_share
  62 |  FROM production_units pu
  63 |  JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
  64 |  JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
  65 |  JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  66 |  JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
  67 |  LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  68 |  LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
  69 |  JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
  70 |  JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  71 |  JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
  72 |  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
  73 |  JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
  74 |  JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id)
  75 |  JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal)
  76 |  JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
  77 |  LEFT JOIN order_price_lines pli ON (pli.laboratory_id,pli.order_id,pli.work_id)=(pu.laboratory_id,pu.order_id,pu.work_id)`;
  78 | 
  79 | const unitReceipt = receiptFrom({operation_id: z.string(), unit_id: z.string(), unit_code: z.string(), station: z.string(), status: z.string(), revision: z.string(),
  80 |   rework_code: z.string().nullable()});
  81 | // AUD-104: el regreso dice además de qué envío abierto (y bulto) salió la unidad.
  82 | const regresoReceipt = receiptFrom({operation_id: z.string(), unit_id: z.string(), unit_code: z.string(), station: z.string(), status: z.string(), revision: z.string(),
  83 |   rework_code: z.string().nullable(), shipments: z.array(z.object({unit: z.string(), shipment: z.string(), package: z.string().nullable()}))});
  84 | 
  85 | async function receiptOf(c, config, unitId, key, extra = {}) {
```

## apps/api/src/modulos/produccion.js:100-205

SHA-256 archivo: 4ac59f95c7909aa88c57cc441cb5b4adde2fc8dc0333866b65f378ed81267850

```text
 100 | // la búsqueda puntual del inicio por (laboratorio, UP, seq). Misma medición canónica.
 101 | const MEDICIONES_SQL = `WITH elegibles AS MATERIALIZED (SELECT pu.id FROM production_units pu WHERE ${FILTRO_UNIDADES_SQL}),
 102 |   eventos_medidos AS (SELECT e.unit_id,e.seq,e.type,e.at,
 103 |     max(e.seq) FILTER (WHERE e.type='entrada') OVER prev AS entrada,
 104 |     max(e.seq) FILTER (WHERE e.type='inicio') OVER prev AS inicio
 105 |     FROM production_unit_events e WHERE e.laboratory_id=$1
 106 |       AND e.unit_id=ANY(ARRAY(SELECT id FROM elegibles)) AND e.type IN ('entrada','inicio','salida')
 107 |     WINDOW prev AS (PARTITION BY e.unit_id ORDER BY e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)),
 108 |   mediciones AS (SELECT e.unit_id,count(*)::int AS visits,count(i.at)::int AS visits_started,
 109 |     coalesce(sum(extract(epoch FROM e.at-i.at)),0)::text AS process_seconds
 110 |     FROM eventos_medidos e LEFT JOIN LATERAL (SELECT i.at FROM production_unit_events i
 111 |       WHERE i.laboratory_id=$1 AND i.unit_id=e.unit_id AND i.seq=e.inicio AND i.type='inicio'
 112 |         AND e.inicio>coalesce(e.entrada,0) OFFSET 0) i ON true WHERE e.type='salida' GROUP BY e.unit_id)`;
 113 | // Materializar la proyección antes de unir mediciones evita que ORDER BY anime
 114 | // un bucle UP×visita de millones de pares. No cambia los planes de funciones de respaldo.
 115 | // Las tablas de Calidad/evidencia y los nodos de ruta se cuentan una sola vez,
 116 | // incluyendo las UP sin registros (coalesce a cero), dentro de la misma instantánea.
 117 | const CONTEOS_SQL=`nodos AS MATERIALIZED (SELECT route_id,version,count(*)::int AS total
 118 |     FROM route_nodes WHERE laboratory_id=$1 GROUP BY route_id,version),
 119 |   retrabajos AS MATERIALIZED (SELECT unit_id,count(*)::int AS total,count(*) FILTER(WHERE status<>'completado')::int AS abiertos
 120 |     FROM reworks WHERE laboratory_id=$1 AND unit_id IN (SELECT id FROM elegibles) GROUP BY unit_id),
 121 |   no_conformidades AS MATERIALIZED (SELECT unit_id,count(*)::int AS total,count(*) FILTER(WHERE status<>'cerrada')::int AS abiertas
 122 |     FROM nonconformities WHERE laboratory_id=$1 AND unit_id IN (SELECT id FROM elegibles) GROUP BY unit_id),
 123 |   evidencias AS MATERIALIZED (SELECT entity_id,count(*)::int AS total FROM attachments
 124 |     WHERE laboratory_id=$1 AND entity='unidad' AND withdrawn_at IS NULL AND entity_id IN (SELECT id FROM elegibles) GROUP BY entity_id),
 125 |   materiales AS MATERIALIZED (SELECT w.id AS work_id,${estadoMaterialesSql('w','sr.work_id=w.id')} AS estado
 126 |     FROM works w WHERE w.laboratory_id=$1 AND w.id=ANY(ARRAY(SELECT DISTINCT pu.work_id FROM production_units pu
 127 |       WHERE ${FILTRO_UNIDADES_SQL} AND pu.status NOT IN ('entregada','cancelada'))))`;
 128 | const baseUnidades=UNIDADES_SQL.replace(`${MEDICION_FLUJO_SQL} AS flow_measure,`,'')
 129 |   .replace(estadoMaterialesSql('pu','sr.work_id=pu.work_id'),'cntm.estado')
 130 |   .replace('(SELECT count(*) FROM route_nodes x WHERE x.laboratory_id=pu.laboratory_id AND x.route_id=pu.route_id AND x.version=pu.route_version)::int','coalesce(cntn.total,0)')
 131 |   .replace("(SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)::int",'coalesce(cntr.total,0)')
 132 |   .replace("(SELECT count(*) FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado')::int",'coalesce(cntr.abiertos,0)')
 133 |   .replace("(SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id)::int",'coalesce(cntc.total,0)')
 134 |   .replace("(SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=pu.laboratory_id AND x.unit_id=pu.id AND x.status<>'cerrada')::int",'coalesce(cntc.abiertas,0)')
 135 |   .replace("(SELECT count(*) FROM attachments a WHERE a.laboratory_id=pu.laboratory_id AND a.entity='unidad' AND a.entity_id=pu.id AND a.withdrawn_at IS NULL)::int",'coalesce(cnte.total,0)')
 136 |   + ` LEFT JOIN nodos cntn ON (cntn.route_id,cntn.version)=(pu.route_id,pu.route_version)
 137 |       LEFT JOIN retrabajos cntr ON cntr.unit_id=pu.id LEFT JOIN no_conformidades cntc ON cntc.unit_id=pu.id
 138 |       LEFT JOIN evidencias cnte ON cnte.entity_id=pu.id LEFT JOIN materiales cntm ON cntm.work_id=pu.work_id`;
 139 | const proyeccionUnidades=baseUnidades
 140 |   .replace(' FROM production_units pu',`,pu.unit_number AS __unit_number,
 141 |     CASE WHEN pu.delivered_at IS NOT NULL THEN extract(epoch FROM pu.delivered_at-pu.created_at)::text END AS __cycle_seconds FROM production_units pu`);
 142 | const LISTA_UNIDADES_SQL = `${MEDICIONES_SQL}, ${CONTEOS_SQL}, unidades AS MATERIALIZED (${proyeccionUnidades} WHERE ${FILTRO_UNIDADES_SQL})
 143 |   SELECT u.*,json_build_object(
 144 |     'visits',coalesce(md.visits,0),'visits_started',coalesce(md.visits_started,0),'process_seconds',coalesce(md.process_seconds,'0'),
 145 |     'cycle_seconds',u.__cycle_seconds) AS flow_measure
 146 |   FROM unidades u LEFT JOIN mediciones md ON md.unit_id=u.unit_id ORDER BY u.__unit_number`;
 147 | const LISTA_UNIDADES_D20_SQL=LISTA_UNIDADES_SQL.replace(estadoMaterialesSql('w','sr.work_id=w.id'),
 148 |   estadoMaterialesSql('w','sr.work_id=w.id',{proyeccionD20:true}));
 149 | // La publicación puntual debe usar la elegibilidad, mediciones y orden del
 150 | // tablero; el detalle de orden incluye UP históricas fuera de esa ventana.
 151 | export async function leerUnidadesElegiblesDeOrden(c,config,auth,orderId) {
 152 |   const now=(await c.query(`SELECT ${isoText('transaction_timestamp()')} AS now`)).rows[0].now;
 153 |   const rows=(await c.query(LISTA_UNIDADES_ORDEN_SQL,
 154 |     [config.labId,30,config.laboratoryTimezone,orderId])).rows;
 155 |   for(const row of rows){delete row.__unit_number;delete row.__cycle_seconds;}
 156 |   const economy=ECONOMIA.some(p=>labScope(auth,p));
 157 |   const items=economy?rows:rows.map(({amount_share,...row})=>row);
 158 |   return {items,pending:[],now,today:await labToday(c,config),economy_visible:economy};
 159 | }
 160 | // Resumen/corte sin entregadas: conservan todas sus medidas globales, pero no
 161 | // necesitan decisiones, operador ni último evento de las filas que no devolverán.
 162 | const sinDetalleEntregadas=sql=>[INSPECCION_SQL,EVENTO_SQL,TECNICO_SQL].reduce((text,expr)=>
 163 |   text.replace(expr,`CASE WHEN pu.status='entregada' THEN NULL ELSE ${expr} END`),sql);
 164 | const LISTA_UNIDADES_ORDEN_SQL=sinDetalleEntregadas(LISTA_UNIDADES_SQL
 165 |   .replaceAll(FILTRO_UNIDADES_SQL,`${FILTRO_UNIDADES_SQL} AND pu.order_id=$4`));
 166 | const lecturasUnidades=new WeakMap();
 167 | export async function listaUnidades(c,config,dias,{detalleEntregadas=true}={}) {
 168 |   let cache=lecturasUnidades.get(config);
 169 |   if(!cache){cache=crearCacheLectura({limite:4,fuente:'unidades',vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms});lecturasUnidades.set(config,cache);}
 170 |   const {ahora}=(await c.query('SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora')).rows[0];
 171 |   const result=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,dias,detalleEntregadas,ahora},async client=>{
 172 |     const bounds=(await client.query(`SELECT
 173 |       (extract(epoch FROM (SELECT min(delivered_at)+make_interval(days=>$2) FROM production_units WHERE laboratory_id=$1 AND status='entregada'
 174 |         AND delivered_at>transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS vence,
 175 |       (extract(epoch FROM (SELECT max(delivered_at)+make_interval(days=>$2) FROM production_units WHERE laboratory_id=$1 AND status='entregada'
 176 |         AND delivered_at<=transaction_timestamp()-make_interval(days=>$2)))*1000)::text AS desde`,[config.labId,dias])).rows[0];
 177 |     return congelarLectura({rows:(await listaUnidadesCanonica(client,config,dias,{detalleEntregadas})).rows,
 178 |       vence_ms:bounds.vence===null?Infinity:Math.floor(Number(bounds.vence))-1,desde_ms:bounds.desde===null?-Infinity:Math.ceil(Number(bounds.desde))+1});
 179 |   });
 180 |   return {rows:result.rows};
 181 | }
 182 | 
 183 | async function listaUnidadesCanonica(c, config, dias,{detalleEntregadas=true}={}) {
 184 |   const {acceso}=(await c.query(`SELECT
 185 |     has_function_privilege(current_user,'public.health_material_valid(uuid)','EXECUTE')
 186 |     AND has_function_privilege(current_user,'public.health_material_fingerprint()','EXECUTE')
 187 |     AND has_table_privilege(current_user,'public.health_material_state','SELECT')
 188 |     AND has_table_privilege(current_user,'public.health_material_facts','SELECT') AS acceso`)).rows[0];
 189 |   const valida=acceso ? (await c.query('SELECT public.health_material_valid($1) AS valida',[config.labId])).rows[0].valida : false;
 190 |   await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
 191 |   const sql=valida ? LISTA_UNIDADES_D20_SQL : LISTA_UNIDADES_SQL;
 192 |   const traceStart=process.env.P7_PHASE_TRACE==='1'?performance.now():null;
 193 |   const r = await c.query({name: `produccion-lista-unidades${valida?'-d20':''}${detalleEntregadas?'':'-metricas'}`,
 194 |     text: detalleEntregadas ? sql : sinDetalleEntregadas(sql), values: [config.labId, dias, config.laboratoryTimezone]});
 195 |   if(traceStart!==null){
 196 |     try{console.info(JSON.stringify({event:'p7_units_sql_trace',scope:'client_roundtrip_including_decode',
 197 |       ms:Math.round((performance.now()-traceStart)*1000)/1000,rows:r.rows.length,
 198 |       material_projection_valid:valida,delivered_detail:detalleEntregadas}));}
 199 |     catch{/* La instrumentación nunca altera la lectura. */}
 200 |   }
 201 |   await c.query('SET LOCAL plan_cache_mode TO DEFAULT');
 202 |   for(const row of r.rows){delete row.__unit_number;delete row.__cycle_seconds;}
 203 |   return r;
 204 | }
 205 | 
```

## apps/api/src/modulos/produccion.js:251-320

SHA-256 archivo: 4ac59f95c7909aa88c57cc441cb5b4adde2fc8dc0333866b65f378ed81267850

```text
 251 | export async function leerUnidades(c, config, req, auth,opciones={}) {
 252 |     const q = parse(z.strictObject({dias_entregadas: z.coerce.number().int().min(0).max(3650).optional().default(30)}), req.query ?? {});
 253 |     const now = (await c.query(`SELECT ${isoText('transaction_timestamp()')} AS now`)).rows[0].now;
 254 |     const rows = (await listaUnidades(c, config, q.dias_entregadas,opciones)).rows;
 255 |     const economia = ECONOMIA.some(p => labScope(auth, p));
 256 |     const items=economia?rows:rows.map(({amount_share,...it})=>it);
 257 |     // Trabajos aún sin incorporar (órdenes en revisión o aprobadas): visibles en el tablero, sin acciones de flujo.
 258 |     const pending = (await c.query(`SELECT o.id AS order_id,oa.folio,oa.review_status,oa.priority,h.patient_reference,d.display_name AS dentist_name,
 259 |       cu.display_name AS customer_name,w.id AS work_id,w.position,wv.catalog_item_id,cv.display_name AS work_name,ci.category,${isoText('o.submitted_at')} AS submitted_at,
 260 |       oa.committed_due_date::text AS committed_due_date
 261 |       FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
 262 |       JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 263 |       JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
 264 |       LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 265 |       JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
 266 |       JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 267 |       JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
 268 |       JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
 269 |       WHERE o.laboratory_id=$1 AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND o.contract_version=2 AND w.retired_at IS NULL
 270 |         AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)
 271 |       ORDER BY o.submitted_at,o.id,w.position,w.id`, [config.labId])).rows;
 272 |     const today = (await c.query('SELECT (transaction_timestamp() AT TIME ZONE $1)::date::text AS d',[config.laboratoryTimezone])).rows[0].d;
 273 |     // Procesadas hoy por estación: salidas de la estación y, en Entrega, las entregas (su cierre).
 274 |     const processedToday = (await c.query(`SELECT s.code,count(*)::int AS n FROM production_unit_events e JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
 275 |       WHERE e.laboratory_id=$1 AND e.type IN ('salida','entregada') AND e.at>=($3::date::timestamp AT TIME ZONE $2) AND e.at<(($3::date+1)::timestamp AT TIME ZONE $2)
 276 |       GROUP BY s.code`, [config.labId, config.laboratoryTimezone, today])).rows;
 277 |     return {now, today, items, pending, processed_today: Object.fromEntries(processedToday.map(r => [r.code, r.n])), economy_visible: economia};
 278 | }
 279 | 
 280 | const historialesPorConfiguracion=new WeakMap();
 281 | export async function leerHistorial(c, config, req, auth) {
 282 |     const q=parse(z.strictObject({dias:z.coerce.number().int().min(1).max(365).optional().default(30)}),req.query??{});
 283 |     let cache=historialesPorConfiguracion.get(config);
 284 |     if(!cache){cache=crearCacheLectura({limite:4,fuente:'historial',vigencia:r=>r.vence,vigenciaDesde:r=>r.desde});historialesPorConfiguracion.set(config,cache);}
 285 |     const t=(await c.query(`SELECT (extract(epoch FROM transaction_timestamp())*1000)::text AS ahora,
 286 |       (transaction_timestamp() AT TIME ZONE $1)::date::text AS hoy`,[config.laboratoryTimezone])).rows[0];
 287 |     const result=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,dias:q.dias,hoy:t.hoy,ahora:t.ahora},async client=>{
 288 |       const bounds=(await client.query(`SELECT (extract(epoch FROM least(($3::date+1)::timestamp AT TIME ZONE $4,
 289 |           (SELECT at+make_interval(days=>$2) FROM production_unit_events WHERE laboratory_id=$1
 290 |             AND type IN ('entrada','salida','regreso') AND at>transaction_timestamp()-make_interval(days=>$2) ORDER BY at LIMIT 1)))*1000)::text AS vence,
 291 |         (extract(epoch FROM greatest($3::date::timestamp AT TIME ZONE $4,
 292 |           (SELECT at+make_interval(days=>$2) FROM production_unit_events WHERE laboratory_id=$1
 293 |             AND type IN ('entrada','salida','regreso') AND at<=transaction_timestamp()-make_interval(days=>$2) ORDER BY at DESC LIMIT 1)))*1000)::text AS desde`,
 294 |       [config.labId,q.dias,t.hoy,config.laboratoryTimezone])).rows[0];
 295 |       return {data:await leerHistorialCanonico(client,config,{query:q},auth),
 296 |         vence:Math.floor(Number(bounds.vence))-1,desde:Math.ceil(Number(bounds.desde))+1};
 297 |     });
 298 |     return result.data;
 299 | }
 300 | 
 301 | async function leerHistorialCanonico(c, config, req, auth) {
 302 |     const q = parse(z.strictObject({dias: z.coerce.number().int().min(1).max(365).optional().default(30)}), req.query ?? {});
 303 |     const tz = config.laboratoryTimezone;
 304 |     // Un recorrido por tabla en la ventana (rango de instantes sobre los índices de fecha) agrupado por día del laboratorio, en
 305 |     // lugar de una subconsulta por día que recorría toda la historia (H-12, PRU-05). Mismos valores por día.
 306 |     const days = (await c.query(`WITH b AS (SELECT (transaction_timestamp() AT TIME ZONE $2)::date AS hoy),
 307 |       d AS (SELECT generate_series(b.hoy-($3::int-1),b.hoy,'1 day')::date AS day FROM b),
 308 |       w AS (SELECT (b.hoy-($3::int-1))::timestamp AT TIME ZONE $2 AS ini,(b.hoy+1)::timestamp AT TIME ZONE $2 AS fin FROM b),
 309 |       ev AS (SELECT (e.at AT TIME ZONE $2)::date AS day,count(*) FILTER (WHERE e.type='entregada') AS delivered,count(*) FILTER (WHERE e.type='creada') AS created,
 310 |           count(*) FILTER (WHERE e.type='lista') AS completed
 311 |         FROM production_unit_events e,w WHERE e.laboratory_id=$1 AND e.type IN ('entregada','creada','lista') AND e.at>=w.ini AND e.at<w.fin GROUP BY 1),
 312 |       rw AS (SELECT (r.created_at AT TIME ZONE $2)::date AS day,count(*) AS n FROM reworks r,w WHERE r.laboratory_id=$1 AND r.created_at>=w.ini AND r.created_at<w.fin GROUP BY 1),
 313 |       nc AS (SELECT (x.created_at AT TIME ZONE $2)::date AS day,count(*) AS n FROM nonconformities x,w
 314 |         WHERE x.laboratory_id=$1 AND x.created_at>=w.ini AND x.created_at<w.fin GROUP BY 1),
 315 |       en AS (SELECT (pu.delivered_at AT TIME ZONE $2)::date AS day,round(avg(extract(epoch FROM pu.delivered_at-pu.created_at)/86400)::numeric,2)::text AS lead_time_days,
 316 |           count(*) FILTER (WHERE (pu.delivered_at AT TIME ZONE $2)::date<=oa.committed_due_date) AS on_time
 317 |         FROM production_units pu LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id),w
 318 |         WHERE pu.laboratory_id=$1 AND pu.delivered_at>=w.ini AND pu.delivered_at<w.fin GROUP BY 1)
 319 |       SELECT d.day::text AS day,coalesce(ev.delivered,0)::int AS delivered,coalesce(ev.created,0)::int AS created,coalesce(ev.completed,0)::int AS completed,
 320 |         coalesce(rw.n,0)::int AS reworks,coalesce(nc.n,0)::int AS nonconformities,en.lead_time_days,coalesce(en.on_time,0)::int AS delivered_on_time
```

## shared/flujo/operacion.js:126-225

SHA-256 archivo: 85587fa9fffe24e5145dc995ae4ca94f4c132175f9362ad47e616a7fd1182687

```text
 126 | export function prepararOperacion(raw, STATIONS, timezone, adaptar = ordenDesdeApi) {
 127 |     const hoy = raw.ordenes?.today || raw.unidades?.today;
 128 |     const estructura = raw.estructura;
 129 | 
 130 |     const capacidad = estructura?.settings?.['produccion.capacidad']?.estaciones || {};
 131 |     const plazos = estructura?.settings?.['produccion.plazos'] || null;
 132 |     const restr = estructura?.settings?.['produccion.restricciones'] || null;
 133 |     const acciones = estructura?.settings?.['produccion.acciones_restriccion']?.estaciones || {};
 134 |     const costos = estructura?.settings?.['produccion.costos'] || null;
 135 |     const responsable = Object.fromEntries((estructura?.stations || []).map((s) => [s.code, s.responsible]));
 136 |     const processed = raw.unidades?.processed_today || {};
 137 |     const stationFlow = {};
 138 |     for (const [code, c] of Object.entries(capacidad)) {
 139 |       stationFlow[code] = { capacityUnitsDay: c.capacidad_dia, processedToday: processed[code] || 0, procesoMin: c.minutos_estandar, waitBaseH: c.espera_base_horas,
 140 |         headcount: c.personal, turno: c.turno, responsable: responsable[code] || null };
 141 |     }
 142 |     // Nodos de cada versión de ruta (clave «código@versión») y ruteo del catálogo hacia la versión publicada.
 143 |     const rutas = {};
 144 |     const routing = {};
 145 |     for (const r of estructura?.routes || []) {
 146 |       for (const v of r.versions || []) rutas[`${r.code}@${v.version}`] = (r.nodes || []).filter((n) => n.version === v.version);
 147 |     }
 148 |     for (const x of estructura?.routing || []) {
 149 |       const r = (estructura.routes || []).find((rt) => rt.id === x.route_id);
 150 |       const pub = r?.versions?.find((v) => v.status === 'publicada');
 151 |       if (pub) routing[x.catalog_item_id] = { key: `${r.code}@${pub.version}`, line_code: x.line_code };
 152 |     }
 153 |     const apiUnits = raw.unidades?.items || [];
 154 |     const { history, periodo, porDia } = historiaYPeriodo(raw.historial, STATIONS, capacidad);
 155 |     // Utilización real de la semana en curso, desde el día de inicio configurado (laboratorio.operacion.dia_inicio_semana,
 156 |     // el mismo que agrupa las semanas en Inteligencia). Sin ese ajuste no se arma la semana: configuración pendiente.
 157 |     const hoyDate = new Date(`${hoy}T12:00:00`);
 158 |     const inicioSemana = estructura?.settings?.['laboratorio.operacion']?.dia_inicio_semana ?? null;
 159 |     let todayWeekIndex = null, weekDays = [], capacityHeatmap = [];
 160 |     if (inicioSemana === 'lunes' || inicioSemana === 'domingo') {
 161 |       const primerDia = inicioSemana === 'domingo' ? 0 : 1;
 162 |       todayWeekIndex = (hoyDate.getDay() - primerDia + 7) % 7;
 163 |       const inicio = new Date(hoyDate.getTime() - todayWeekIndex * 86400000);
 164 |       const semana = Array.from({ length: 7 }, (_, i) => new Date(inicio.getTime() + i * 86400000).toLocaleDateString('sv-SE'));
 165 |       weekDays = Array.from({ length: 7 }, (_, i) => ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][(primerDia + i) % 7]);
 166 |       capacityHeatmap = STATIONS.map((s) => ({
 167 |         station: s.id,
 168 |         values: semana.map((d, i) => (i > todayWeekIndex || !capacidad[s.id]?.capacidad_dia ? 0 : Math.round(((porDia[d]?.[s.id] || 0) / capacidad[s.id].capacidad_dia) * 100))),
 169 |       }));
 170 |     }
 171 |     // Entregas acumuladas por hora de hoy.
 172 |     let acumulado = 0;
 173 |     const horas = Object.fromEntries((raw.historial?.today_hourly || []).map((h) => [h.hour, h.n]));
 174 |     const horaActual = timezone ? Number(new Intl.DateTimeFormat('en-GB', {timeZone: timezone, hour: '2-digit', hourCycle: 'h23'}).format(new Date(raw.unidades.now))) : new Date(raw.unidades?.now || Date.now()).getHours();
 175 |     const throughputToday = [];
 176 |     for (let h = 7; h <= Math.max(horaActual, 8); h += 1) { acumulado += horas[h] || 0; throughputToday.push({ hour: String(h).padStart(2, '0'), units: acumulado }); }
 177 |     // Carga conocida de la próxima semana: trabajos por incorporar + UP en curso que aún pasarán por cada estación.
 178 |     const cargaEstacion = Object.fromEntries(STATIONS.map((s) => [s.id, 0]));
 179 |     for (const u of apiUnits) {
 180 |       if (u.status === 'entregada') continue;
 181 |       for (const n of rutas[`${u.route_code}@${u.route_version}`] || []) if (n.ordinal > u.node_ordinal && cargaEstacion[n.station_code] != null) cargaEstacion[n.station_code] += 1;
 182 |     }
 183 |     for (const w of raw.unidades?.pending || []) {
 184 |       const r = routing[w.catalog_item_id];
 185 |       for (const n of (r && rutas[r.key]) || []) if (cargaEstacion[n.station_code] != null) cargaEstacion[n.station_code] += 1;
 186 |     }
 187 |     // Sin días hábiles configurados no se reparte la carga de la próxima semana (no se suponen 5, DEF-05).
 188 |     const diasHabiles = plazos?.dias_habiles_semana ?? null;
 189 |     const capacityForecast = Array.from({ length: diasHabiles ?? 0 }, (_, i) => {
 190 |       const fila = { day: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][i] };
 191 |       for (const [code, n] of Object.entries(cargaEstacion)) fila[code] = Math.floor(n / diasHabiles) + (i < n % diasHabiles ? 1 : 0);
 192 |       return fila;
 193 |     });
 194 |     const parametros = {
 195 |       now: raw.unidades?.now,
 196 |       stationFlow,
 197 |       slaDays: plazos?.dias_por_linea || {},
 198 |       slaPriorityFactor: plazos?.factor_prioridad || {},
 199 |       plazos: plazos ? { umbralRiesgoH: plazos.umbral_riesgo_horas, umbralIncumplimientoH: plazos.umbral_incumplimiento_horas, jornadaH: plazos.jornada_horas, diasHabiles } : undefined,
 200 |       history,
 201 |       throughputToday,
 202 |       capacityForecast,
 203 |       capacityHeatmap,
 204 |       todayWeekIndex,
 205 |       weekDays,
 206 |       constraintActions: Object.fromEntries(Object.entries(acciones).map(([code, list]) => [code, list.map((a, i) => ({ id: `${code}-${i + 1}`, ...a, impacto: a.impacto || '—' }))])),
 207 |       costs: costos ? { costoDemoraPorPUDia: costos.costo_demora_up_dia, costoHoraEsperaWIP: costos.costo_hora_espera_wip, margenPromedioPU: costos.margen_promedio_up,
 208 |         costoRetrabajoPU: costos.costo_retrabajo_up, costoHoraRestriccion: costos.costo_hora_restriccion } : null,
 209 |       restricciones: restr ? { pesos: restr.pesos, saturacion: restr.saturacion, metaOtd: restr.meta_otd } : undefined,
 210 |       forecastAccuracy: (raw.bi?.datos?.precision?.historial || []).filter((x) => x.precision != null)
 211 |         .map((x) => ({ semana: x.inicio, accuracy: Number(x.precision) })),
 212 |       forecastEstado: raw.bi?.estado ?? 'sin_permiso',
 213 |     };
 214 |     const orders = (raw.ordenes?.items || []).map((o) => adaptar(o, hoy, STATIONS, timezone));
 215 |     const ordersById = Object.fromEntries(orders.map((o) => [o.id, o]));
 216 |     const ncs = raw.ncs?.items || [];
 217 |     const ncsPorUnidad = {};
 218 |     for (const nc of ncs) (ncsPorUnidad[nc.unit_id] ||= []).push(nc);
 219 |     const entrada = {
 220 |       apiUnits, pending: raw.unidades?.pending || [], ordersById, rutas, routing, ncsPorUnidad,
 221 |       ncsAbiertas: ncs.filter((nc) => nc.status !== 'cerrada'), periodo,
 222 |     };
 223 |     return {
 224 |       orders, ordersById, entrada, parametros, hoy, estructura,
 225 |       economyVisible: Boolean(raw.ordenes?.economy_visible), costsVisible: Boolean(estructura?.costs_visible),
```

## shared/flujo/motor.js:113-167

SHA-256 archivo: 26ddb7288e99bc8c268a8d80f99d93083b76bec5492bfc01d954a5a6852580cb

```text
 113 | const deriveProductionUnits = ({ apiUnits = [], pending = [], ordersById = {}, rutas = {}, ncsPorUnidad = {}, routing = {} } = {}) => {
 114 |   const now = ahora();
 115 |   // Sin produccion.plazos no hay jornada ni umbral de riesgo: no se suponen (DEF-05).
 116 |   const jornada = PLAZOS.jornadaH ?? null;
 117 |   const umbralRiesgo = PLAZOS.umbralRiesgoH ?? null;
 118 |   const units = [];
 119 |   const porOrden = {};
 120 |   for (const u of apiUnits) (porOrden[u.order_id] ||= []).push(u);
 121 |   const stdMin = (n) => n.estimated_minutes ?? STATION_FLOW[n.station_code]?.procesoMin ?? 0;
 122 |   // Solo intermedios de esta llamada: rutas/configuración pueden cambiar antes
 123 |   // de la siguiente. No compartir arrays públicos ni datos propios de una UP.
 124 |   const geometriaPorRuta = new WeakMap();
 125 |   const geometria = (nodes, ordinal) => {
 126 |     let posiciones = geometriaPorRuta.get(nodes);
 127 |     if (!posiciones) { posiciones = new Map(); geometriaPorRuta.set(nodes, posiciones); }
 128 |     let g = posiciones.get(ordinal);
 129 |     if (!g) {
 130 |       const antes = nodes.filter(n => n.ordinal < ordinal);
 131 |       const desde = nodes.filter(n => n.ordinal >= ordinal);
 132 |       g = { actual: nodes.find(n => n.ordinal === ordinal),
 133 |         procesoAntesMin: sum(antes, stdMin), procesoRestanteMin: sum(desde, stdMin),
 134 |         procesoTotalMin: sum(nodes, stdMin),
 135 |         restanteH: sum(desde, n => (STATION_FLOW[n.station_code]?.waitBaseH ?? 0) + stdMin(n) / 60),
 136 |         ruta: nodes.map(n => n.station_code), estacionesAntes: antes.map(n => n.station_code) };
 137 |       posiciones.set(ordinal, g);
 138 |     }
 139 |     return g;
 140 |   };
 141 |   for (const u of apiUnits) {
 142 |     // Costura del servidor: solo UP entregadas de una preparación inmutable y
 143 |     // versionada. Sus tiempos terminan en delivered_at y no dependen de «ahora».
 144 |     // El motor de navegador y los llamadores sin esta costura siguen calculando.
 145 |     const estable=u.status==='entregada'?contexto.unidadesEntregadas?.get(u):null;
 146 |     if(estable){units.push(estable);continue;}
 147 |     const preparada=u.status!=='entregada'?contexto.unidadesActivas?.get(u):null;
 148 |     if(preparada){
 149 |       const base=preparada.unidad;
 150 |       const edadH=Math.max(0,(now-base.createdTs)/HOUR);
 151 |       const proceso=preparada.procesoAntesMin+(preparada.startedTs ? Math.min(preparada.procesoMin,(now-preparada.startedTs)/60000):0);
 152 |       const horasLaborables=jornada?Math.max(1,(edadH/24)*jornada):null;
 153 |       const etaTs=now+preparada.restanteH*HOUR;
 154 |       const bufferH=base.dueTs==null?null:round1((base.dueTs-etaTs)/HOUR);
 155 |       const sla=bufferH!=null&&bufferH<0?'incumplido':bufferH!=null&&umbralRiesgo!=null&&bufferH<umbralRiesgo?'en-riesgo':'ok';
 156 |       units.push({...base,flowAgeDays:round1(edadH/24),leadTimeDays:round1(edadH/24),
 157 |         waitingHours:round1(Math.max(0,((preparada.startedTs??now)-base.enteredTs)/HOUR)),
 158 |         capacidadConsumidaMin:Math.round(proceso),flowEfficiency:horasLaborables?clamp(Math.round(proceso/60/horasLaborables*100),0,100):null,
 159 |         etaTs,bufferH,sla});
 160 |       continue;
 161 |     }
 162 |     const order = ordersById[u.order_id] || null;
 163 |     const hermanas = porOrden[u.order_id];
 164 |     const nodes = rutas[`${u.route_code}@${u.route_version}`] || [];
 165 |     const station = u.station_code;
 166 |     const stationIndex = STATION_INDEX[station] ?? 0;
 167 |     const cfg = STATION_FLOW[station] || {};
```

## shared/flujo/motor.js:857-884

SHA-256 archivo: 26ddb7288e99bc8c268a8d80f99d93083b76bec5492bfc01d954a5a6852580cb

```text
 857 | const buildFlowModel = (datos) => {
 858 |   const d = datos && !Array.isArray(datos) ? { ...MODELO_VACIO_ENTRADA, ...datos } : MODELO_VACIO_ENTRADA;
 859 |   indexarEstaciones();
 860 |   const units = deriveProductionUnits(d);
 861 |   const stations = computeStationMetrics(units);
 862 |   const constraint = computeActiveConstraint(stations);
 863 |   const capacity = computeCapacity(stations);
 864 |   const kpis = computeExecutiveKpis(units, stations, capacity, d.periodo);
 865 |   const sla = computeSla(units, stations);
 866 |   const calidad = computeQualityMetrics(units);
 867 |   const live = activeUnits(units);
 868 |   const destajo = {
 869 |     registros: 0, pagables: 0, sinEvidencia: 0, estimadoTotal: null, unidadesConRegistro: 0,
 870 |     unidadesSinRegistro: live.filter((u) => !u.pendiente).length, estacionesSinRegistro: 0,
 871 |   };
 872 |   const porCodigo = Object.fromEntries(units.filter((u) => u.uuid).map((u) => [u.uuid, u]));
 873 |   // No conformidades abiertas (abierta / en revisión) resueltas a su UP.
 874 |   calidad.ncRegistros = d.ncsAbiertas.map((nc) => {
 875 |     const u = porCodigo[nc.unit_id];
 876 |     return { ...nc, id: nc.code, upId: u?.id ?? nc.unit_code, unidadExiste: Boolean(u), unidadActiva: Boolean(u && !u.delivered) };
 877 |   });
 878 |   const unitIdDeRef = (ref) => (porCodigo[ref]?.id ?? ref);
 879 |   const pronostico = computeForecast(units, stations, constraint, calidad);
 880 |   const model = { units, stations, constraint, kpis, sla, capacity, calidad, destajo, pronostico, unitIdDeRef, periodo: d.periodo };
 881 |   model.validacion = validateModel(model);
 882 |   return model;
 883 | };
 884 | 
```

## apps/api/src/dominio/corte-produccion.js:1-44

SHA-256 archivo: 51d951c73b03786c5897fa32026a896aa6181a94b36b17aaa857d49a9935f4fd

```text
   1 | // Representación privada del corte: rutas y nombres de campos se guardan una sola vez.
   2 | // El diccionario pertenece a la misma instantánea y autorización que sus filas.
   3 | export function compactarCorteProduccion(items,summary,{proyectarOrden=false}={}){
   4 |  const dictionary=[],refs=new Map(),columns=[],schemas=new Map(),values=[],valueRefs=new Map();
   5 |  let previousKeys=null,previousSchema=null;
   6 |  const fields=['calidad','destajo','ruta'];
   7 |  const compartir=(key,value)=>{
   8 |   if(!fields.includes(key) || value===null)return value;
   9 |   const encoded=JSON.stringify(value);let ref=valueRefs.get(encoded);
  10 |   if(ref===undefined){ref=values.length;valueRefs.set(encoded,ref);values.push(value);}
  11 |   return ref;
  12 |  };
  13 |  const rows=items.map(item=>{
  14 |   const shared=Array.isArray(item.nodes),keys=Object.keys(item).filter(k=>(k!=='nodes'||!shared) && item[k]!==undefined);
  15 |   let schema;
  16 |   if(previousKeys&&keys.length===previousKeys.length&&keys.every((k,i)=>k===previousKeys[i]))schema=previousSchema;
  17 |   else{const key=JSON.stringify(keys);schema=schemas.get(key);
  18 |    if(schema===undefined){schema=columns.length;schemas.set(key,schema);columns.push(keys);}
  19 |    previousKeys=keys;previousSchema=schema;
  20 |   }
  21 |   const row={__schema:schema,__values:keys.map(k=>{
  22 |    const value=k==='order'&&proyectarOrden ? item.order ? {id:item.order.id,code:item.order.code,patient:item.order.patient,
  23 |     doctor:item.order.doctor,customerName:item.order.customerName,clinicaId:item.order.clinicaId,today:item.order.today}:null : item[k];
  24 |    return compartir(k,value);
  25 |   })};
  26 |   if(shared){let ref=refs.get(item.nodes);
  27 |    if(ref===undefined){ref=dictionary.length;refs.set(item.nodes,ref);dictionary.push(item.nodes);}
  28 |    row.__nodes_ref=ref;
  29 |   }
  30 |   return row;
  31 |  });
  32 |  return {items:rows,summary:{...summary,__production_nodes:dictionary,__production_columns:columns,
  33 |   __production_values:values,__production_value_fields:fields}};
  34 | }
  35 | 
  36 | export function expandirCorteProduccion(result){
  37 |  const {__production_nodes:dictionary,__production_columns:columns,__production_values:values,__production_value_fields:fields,...page}=result;
  38 |  if(!dictionary)return page; // Cortes de la revisión anterior, todavía vigentes.
  39 |  return {...page,items:page.items.map(({__nodes_ref:ref,...stored})=>{
  40 |   const item=columns ? Object.fromEntries(columns[stored.__schema].map((key,i)=>{
  41 |    const value=stored.__values[i];return [key,values && fields.includes(key) && value!==null ? values[value] : value];
  42 |   })) : stored;
  43 |   return ref===undefined ? item : {...item,nodes:dictionary[ref]};
  44 |  })};
```

## apps/api/src/dominio/corte-ordenes.js:36-56

SHA-256 archivo: 57a99e74fbcd55ef3f1f2fd3fcec9607deb6836fab13f0f36f0cfc7cb70b4705

```text
  36 | // usa el pool acotado de Node y deja libre el event loop para otras sesiones.
  37 | export async function compactarBloqueOrdenesAsync(items){
  38 |   const text=JSON.stringify(items);
  39 |   if(Buffer.byteLength(text)>MAX_BLOCK_BYTES)return {__items:items};
  40 |   const bytes=await new Promise((resolve,reject)=>deflateRaw(text,{level:1},(e,result)=>e?reject(e):resolve(result)));
  41 |   const compressed=bytes.toString('base64');
  42 |   return compressed.length<Buffer.byteLength(text)?{__deflate:compressed}:{__items:items};
  43 | }
  44 | export function expandirBloqueOrdenes(payload){
  45 |   if(Array.isArray(payload.__items))return payload.__items;
  46 |   return JSON.parse(inflateRawSync(Buffer.from(payload.__deflate,'base64'),{maxOutputLength:MAX_BLOCK_BYTES}).toString());
  47 | }
  48 | export function expandirCorteOrdenes(result){
  49 |   const {__orders_columns:columns,__orders_values:values,__orders_shared:shared,...page}=result;
  50 |   if(!columns)return page;
  51 |   const sharedFields=new Set(shared);
  52 |   const decode=row=>Object.fromEntries(columns[Array.isArray(row)?row[0]:row.s].map((key,i)=>{
  53 |     const value=Array.isArray(row)?row[i+1]:row.v[i];
  54 |     return [key,key==='works'?value.map(decode):key==='economy' && values?decode(value):sharedFields.has(key) && typeof value==='number'?values[value]:value];
  55 |   }));
  56 |   return {...page,items:page.items.map(decode)};
```

## apps/api/src/consultas-lectura.js:1-40

SHA-256 archivo: d828c5f93bbbc7b61b7619bf1224321f99ab901b6250d753660e805239f8a07f

```text
   1 | import {createHash, randomUUID} from 'node:crypto';
   2 | import {canonical} from './contracts.js';
   3 | import {ApiError} from './security.js';
   4 | import {cursorFor, page, INT, isoText} from './comun.js';
   5 | 
   6 | const autorizacion = auth => createHash('sha256').update(canonical({revision: String(auth.auth_revision),
   7 |   permisos: [...new Set(auth.grants.map(g => canonical(g)))].sort(), links: [...auth.links].sort(), factor: auth.second_factor})).digest('hex');
   8 | 
   9 | // Se llama dentro del comando en REPEATABLE READ; ni los GET ni el navegador escriben estos cortes.
  10 | export async function guardarConsulta(c, config, auth, resource, filters, {items=[],totalItems=items.length,summary,chunkSize=1,encodeChunk=items=>({__items:items}),encodedChunks=null}) {
  11 |   if(![1,50].includes(chunkSize))throw new Error('Tamaño interno de bloque inválido');
  12 |   if(!Number.isSafeInteger(totalItems)||totalItems<0||encodedChunks===null&&totalItems!==items.length)throw new Error('Total interno incompatible');
  13 |   if(encodedChunks!==null&&(chunkSize!==50||encodedChunks.length!==Math.ceil(totalItems/50)))throw new Error('Bloques internos incompatibles');
  14 |   const {id,meta}=await guardarMetaConsulta(c,config,auth,resource,filters,summary,totalItems,chunkSize===50?{__chunk_size:50}:{});
  15 |   // Bloques privados: menos filas/FK/índices, con posiciones públicas por registro.
  16 |   const payload=encodedChunks??(chunkSize===1 ? items : Array.from({length:Math.ceil(items.length/chunkSize)},(_,i)=>encodeChunk(items.slice(i*chunkSize,(i+1)*chunkSize))));
  17 |   await c.query(`INSERT INTO read_query_items(laboratory_id,query_id,position,payload)
  18 |     SELECT $1,$2,n,p FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(p,n)`, [config.labId, id, JSON.stringify(payload)]);
  19 |   return {consulta_id: id, ...meta};
  20 | }
  21 | 
  22 | async function guardarMetaConsulta(c,config,auth,resource,filters,summary,totalItems,internal={}) {
  23 |   const id = randomUUID();
  24 |   await c.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', ['read_queries', `${config.labId}:${auth.user_id}:${resource}`]);
  25 |   // Limpieza acotada al laboratorio actual, y límite de tres cortes por actor/recurso.
  26 |   await c.query(`DELETE FROM read_queries WHERE laboratory_id=$1 AND id IN (
  27 |     SELECT id FROM read_queries WHERE laboratory_id=$1 AND expires_at<=clock_timestamp() ORDER BY expires_at LIMIT 100)`, [config.labId]);
  28 |   await c.query(`DELETE FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3 AND id IN (
  29 |     SELECT id FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3 ORDER BY created_at DESC,id OFFSET 2)`, [config.labId, auth.user_id, resource]);
  30 |   const meta = (await c.query(`INSERT INTO read_queries(laboratory_id,id,actor_id,resource,authorization_hash,filters,expires_at,summary)
  31 |     VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '5 minutes',$7)
  32 |     RETURNING ${isoText('created_at')} AS corte,${isoText('expires_at')} AS expires_at`,
  33 |   [config.labId, id, auth.user_id, resource, autorizacion(auth), filters,
  34 |     {...summary,total:totalItems,...internal}])).rows[0];
  35 |   return {id,meta};
  36 | }
  37 | 
  38 | // El módulo toma antes el fence de su estado y crea el vector dentro de la
  39 | // misma RR. Este escritor valida cardinalidad e IDs; el validador específico
  40 | // comprueba laboratorio, versión y generación antes del COMMIT.
```

## apps/api/src/consultas-lectura.js:73-151

SHA-256 archivo: d828c5f93bbbc7b61b7619bf1224321f99ab901b6250d753660e805239f8a07f

```text
  73 |   const after=BigInt(cur?.[0] ?? '0');
  74 |   return {query,codec,after,summary,chunkSize};
  75 | }
  76 | 
  77 | // Devuelve sólo la rebanada solicitada: PostgreSQL no transfiere el vector
  78 | // completo a Node. El módulo resuelve cada ID y aplica su política de campos.
  79 | export async function idsPaginaVector(c,config,query,after,limit) {
  80 |   const total=BigInt(query.summary.total);
  81 |   if(after>=total)return [];
  82 |   const rows=(await c.query(`SELECT ($3::bigint+x.n)::text AS position,x.version_id::text AS version_id
  83 |     FROM public.read_query_vectors q
  84 |     CROSS JOIN LATERAL unnest(q.version_ids[($3::int+1):($3::int+$4+1)])
  85 |       WITH ORDINALITY AS x(version_id,n)
  86 |     WHERE q.laboratory_id=$1 AND q.query_id=$2 ORDER BY x.n`,
  87 |   [config.labId,query.id,after.toString(),limit])).rows;
  88 |   return rows;
  89 | }
  90 | 
  91 | // Un lector de vector recibe la consulta sólo después de validar actor,
  92 | // permisos, vencimiento y cursor. Debe devolver posiciones públicas y payloads
  93 | // de hasta limit+1 filas de la versión inmutable del corte.
  94 | export async function paginaConsultaConResolver(c, config, auth, resource, {consulta_id, cursor, limit}, resolver) {
  95 |   const {query,codec,after,summary}=await abrirConsulta(c,config,auth,resource,{consulta_id,cursor});
  96 |   if(summary.__backend!=='vector')throw new Error('Backend de consulta incompatible');
  97 |   // Cada ruta conserva su propio máximo público (Producción 50, Órdenes 100).
  98 |   if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error('Límite de página inválido');
  99 |   const rows=await resolver({client:c,query,auth,after,limit});
 100 |   const remaining=BigInt(summary.total)-after;
 101 |   const expected=remaining<=0n?0:Number(remaining>BigInt(limit)?BigInt(limit+1):remaining);
 102 |   if(!Array.isArray(rows)||rows.length!==expected)throw new Error('Página de vector incompleta');
 103 |   let previous=after;
 104 |   for(const row of rows){
 105 |     const position=BigInt(row.position);
 106 |     if(position!==previous+1n||position>BigInt(summary.total))throw new Error('Posiciones del vector inválidas');
 107 |     previous=position;
 108 |   }
 109 |   const result=page(rows,limit,codec,r=>[r.position]);
 110 |   const {__backend,...publicSummary}=summary;
 111 |   return {...publicSummary,consulta_id,corte:query.corte,expires_at:query.expires_at_text,
 112 |     items:result.items.map(r=>r.payload),next_cursor:result.next_cursor};
 113 | }
 114 | 
 115 | export async function paginaConsulta(c, config, auth, resource, {consulta_id, cursor, limit},{decodeChunk=payload=>payload.__items}={}) {
 116 |   const {query,codec,after,summary,chunkSize}=await abrirConsulta(c,config,auth,resource,{consulta_id,cursor});
 117 |   if(summary.__backend==='vector')throw new Error('Backend de consulta incompatible');
 118 |   let rows;
 119 |   if(chunkSize===50){
 120 |     const first=after/50n+1n,needed=Math.ceil((Number(after%50n)+limit+1)/50);
 121 |     const chunks=(await c.query(`SELECT position::text AS position,payload FROM read_query_items
 122 |       WHERE laboratory_id=$1 AND query_id=$2 AND position>=$3::bigint ORDER BY read_query_items.position LIMIT $4`,
 123 |     [config.labId,consulta_id,first.toString(),needed])).rows;
 124 |     rows=chunks.flatMap(r=>decodeChunk(r.payload).map((payload,i)=>({position:((BigInt(r.position)-1n)*50n+BigInt(i)+1n).toString(),payload})))
 125 |       .filter(r=>BigInt(r.position)>after);
 126 |   }else rows = (await c.query(`SELECT position::text AS position,payload FROM read_query_items
 127 |     WHERE laboratory_id=$1 AND query_id=$2 AND position>$3::bigint ORDER BY read_query_items.position LIMIT $4`,
 128 |     [config.labId, consulta_id, after.toString(), limit + 1])).rows;
 129 |   const result = page(rows, limit, codec, r => [r.position]);
 130 |   return {...summary, consulta_id, corte: query.corte, expires_at: query.expires_at_text,
 131 |     items: result.items.map(r => r.payload), next_cursor: result.next_cursor};
 132 | }
 133 | 
```

## apps/api/src/dominio/salud-cache.js:130-233

SHA-256 archivo: ade1feb7a4fa2971dedd59e2a7cf2ff971d3aaaf01fc39e180a1e4e2036e2b74

```text
 130 | // El mismo registro MVCC sirve para lecturas deterministas de negocio. El
 131 | // llamador autoriza antes de entrar y aporta todos los filtros/visibilidades.
 132 | // No usar con cálculos que dependan del paso del tiempo sin incluir su frontera.
 133 | export function crearCacheLectura({calcular,dependencias=async()=>null,limite=32,vigencia=()=>Infinity,vigenciaDesde=()=>-Infinity,
 134 |   fuente='global'}) {
 135 |   if(fuente!=='global'&&fuente!=='historial'&&fuente!=='unidades')throw new Error('Fuente de caché desconocida');
 136 |   const versionSql=fuente==='historial'?VERSION_HISTORIAL_SQL:fuente==='unidades'?VERSION_UNIDADES_SQL:VERSION_SQL;
 137 |   const cambios=fuente==='historial'?'public.history_changes':fuente==='unidades'?'public.unit_changes':'public.health_changes';
 138 |   const pertinente=fuente==='unidades'?' AND public.unit_change_relevant($1,scope_kind,scope_id)':'';
 139 |   const entradas=new Map();
 140 |   let ultimaMarcaObservada;
 141 |   const resolver=async (c,ctx,calcularActual=calcular)=>{
 142 |     const traza=fuente==='global'?trazaSalud(ctx):null;
 143 |     const consultarFuente=c.consultarFuente??c.query.bind(c);
 144 |     if(fuente!=='global'&&!(await consultarFuente(fuente==='historial'?HISTORIAL_DISPONIBLE_SQL:UNIDADES_DISPONIBLE_SQL)).rows[0].disponible){
 145 |       entradas.clear();return calcularActual(c,ctx);
 146 |     }
 147 |     const leerRevision=()=>consultarFuente(versionSql,fuente==='unidades'?[ctx.lab,ctx.dias??30]:[ctx.lab]);
 148 |     const revision=(await (traza?traza.medir('version',leerRevision):leerRevision())).rows[0];
 149 |     if(traza){
 150 |       traza.marca(ultimaMarcaObservada!==undefined&&ultimaMarcaObservada!==revision.ultima_transaccion);
 151 |       ultimaMarcaObservada=revision.ultima_transaccion;
 152 |     }
 153 |     if(revision.aislamiento!=='repeatable read'||!revision.completa||!revision.guarda||!revision.registro_valido){
 154 |       traza?.cache('fallback','coverage');entradas.clear();return calcularActual(c,ctx);
 155 |     }
 156 |     const equipos=await (traza?traza.medir('equipos',()=>dependencias(ctx)):dependencias(ctx));
 157 |     // ahora es la hora de esta petición, no una dependencia de los cálculos. El
 158 |     // resto incluye fecha, laboratorio, configuración y visibilidad del actor.
 159 |     const {leer,ahora,...determinantes}=ctx;
 160 |     const {snapshot,ultima_transaccion,ahora_ms,...catalogo}=revision;
 161 |     // Conservar versiones anteriores dentro del mismo límite LRU permite que
 162 |     // lectores ya abiertos compartan su cálculo durante una escritura. El
 163 |     // horizonte no reemplaza las comprobaciones de commits tardíos de abajo.
 164 |     const key=JSON.stringify([catalogo,determinantes,equipos,ultima_transaccion]);
 165 |     let motivoMiss=entradas.size?'key_mismatch':'empty';
 166 |     let entrada;
 167 |     while((entrada=entradas.get(key))){
 168 |       const instante=ctx.ahora===undefined?Number(ahora_ms):Number(ctx.ahora);
 169 |       if(entrada.desde!==undefined&&instante<entrada.desde){traza?.cache('fallback','time_boundary');return calcularActual(c,ctx);}
 170 |       if(entrada.vence!==undefined&&instante>=entrada.vence){entradas.delete(key);entrada=null;motivoMiss='expired';break;}
 171 |       // La misma clave ya demuestra catálogo y horizonte iguales. Interpretar
 172 |       // las instantáneas xid8 evita SQL cuando ningún commit tardío es posible.
 173 |       // Ante formatos/horizontes incoherentes conservamos ambos controles SQL.
 174 |       const prueba=evaluarInstantaneasCache({actual:snapshot,anterior:entrada.snapshot,
 175 |         ultimaActual:ultima_transaccion,ultimaAnterior:entrada.ultima_transaccion});
 176 |       const posterior=prueba.incluye===null
 177 |         ? await incluyeDatos(c,snapshot,entrada.snapshot,entrada.ultima_transaccion):prueba.incluye;
 178 |       // Un lector antiguo no recibe datos de una instantánea futura ni
 179 |       // sustituye la entrada más nueva. Se calcula con su propia vista.
 180 |       if(!posterior){traza?.cache('fallback','old_snapshot');return calcularActual(c,ctx);}
 181 |       let cambio=false;
 182 |       if(prueba.necesitaConsulta){
 183 |         // La misma clave garantiza MAX actual=anterior=M y M<old.xmax.
 184 |         // Un cambio relevante con xid>=old.xmax habría cambiado la clave.
 185 |         // Sólo un xid que estaba activo puede confirmar tarde conservando M.
 186 |         const lateSql=fuente==='unidades'&&prueba.incluye!==null?`SELECT EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN ${cambios} h ON h.transaction_id=x
 187 |           WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()${pertinente}) AS cambio`:`SELECT
 188 |           EXISTS(SELECT 1 FROM ${cambios} WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
 189 |             AND transaction_id>=pg_snapshot_xmax($2::pg_snapshot)${pertinente})
 190 |           OR EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN ${cambios} h ON h.transaction_id=x
 191 |             WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()${pertinente}) AS cambio`;
 192 |         ({cambio}=(await consultarFuente(lateSql,[ctx.lab,entrada.snapshot])).rows[0]);
 193 |       }
 194 |       // Otra petición pudo publicar una evaluación mientras esperábamos las
 195 |       // comprobaciones SQL. Revalidarla evita que todos los lectores que vieron
 196 |       // la entrada vieja creen su propia auditoría después del mismo commit.
 197 |       if(entradas.get(key)!==entrada)continue;
 198 |       if(cambio){entradas.delete(key);entrada=null;motivoMiss='late_commit';}
 199 |       else {entradas.delete(key);entradas.set(key,entrada);}
 200 |       break;
 201 |     }
 202 |     if(!entrada){
 203 |       traza?.cache('miss',motivoMiss);
 204 |       entrada={snapshot,ultima_transaccion};const nueva=entrada;
 205 |       entrada.promise=calcularActual(c,ctx).then(value=>{nueva.ready=true;nueva.vence=vigencia(value);nueva.desde=vigenciaDesde(value);return value;})
 206 |         .catch(e=>{if(entradas.get(key)===nueva)entradas.delete(key);throw e;});
 207 |       entradas.set(key,entrada);
 208 |       while(entradas.size>limite)entradas.delete(entradas.keys().next().value);
 209 |     }else traza?.cache(entrada.ready?'hit':'wait');
 210 |     // Compartir cálculo entre peticiones equivalentes; cada consumidor recibe
 211 |     // su copia para que presentación o permisos no modifiquen la de otro actor.
 212 |     const value=await (traza?traza.medir('espera_cache',()=>entrada.promise):entrada.promise);
 213 |     // La frontera puede cruzarse mientras se esperaba al productor. Validarla
 214 |     // también al recibir el resultado evita publicar filas vencidas o entregar
 215 |     // a una transacción antigua un intervalo temporal posterior al suyo.
 216 |     if(Number.isFinite(entrada.vence)||Number.isFinite(entrada.desde)){
 217 |       const instante=ctx.ahora===undefined
 218 |         ? Number((await c.query('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS ahora_ms')).rows[0].ahora_ms)
 219 |         : Number(ctx.ahora);
 220 |       if(instante<entrada.desde||instante>=entrada.vence){traza?.cache('fallback','time_boundary');return calcularActual(c,ctx);}
 221 |     }
 222 |     // Una envoltura congelada de valores primitivos no puede ser modificada
 223 |     // por un consumidor. Permite compartir JSON ya serializado sin copiar
 224 |     // miles de objetos por sesión; el resto conserva su copia independiente.
 225 |     if(lecturasInmutables.has(value))return value;
 226 |     if(value!==null&&typeof value==='object'&&Object.isFrozen(value)
 227 |       &&Object.values(value).every(v=>v===null||['string','number','boolean','undefined'].includes(typeof v)))return value;
 228 |     return structuredClone(value);
 229 |   };
 230 |   if(fuente==='global')return resolver;
 231 |   return async(c,ctx,calcularActual=calcular)=>{
 232 |     // Un DDL o REVOKE puede confirmarse entre el preflight y la consulta de la
 233 |     // marca. Recuperar sólo errores de esa consulta; un error del productor
```

## apps/api/migrations/082_consultas_lectura.sql:1-30

SHA-256 archivo: 27fe8e16566ef9443df4064ba4dfcd2d93cc62f9cea7f3450fafe58fb3c1be7c

```text
   1 | -- Cortes temporales de listas: proyecciones autorizadas, nunca fuente de datos de negocio.
   2 | -- Cada consulta pertenece al actor y laboratorio, expira y se invalida si cambia su autorización.
   3 | CREATE TABLE public.read_queries (
   4 |  laboratory_id uuid NOT NULL,
   5 |  id uuid NOT NULL,
   6 |  actor_id uuid NOT NULL,
   7 |  resource text NOT NULL,
   8 |  authorization_hash text NOT NULL,
   9 |  filters jsonb NOT NULL,
  10 |  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  11 |  expires_at timestamptz NOT NULL,
  12 |  summary jsonb NOT NULL,
  13 |  PRIMARY KEY(laboratory_id,id),
  14 |  FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
  15 |  CHECK(expires_at>created_at)
  16 | );
  17 | CREATE INDEX read_queries_actor ON public.read_queries(laboratory_id,actor_id,resource,created_at DESC);
  18 | CREATE INDEX read_queries_expiry ON public.read_queries(expires_at);
  19 | CREATE TABLE public.read_query_items (
  20 |  laboratory_id uuid NOT NULL,
  21 |  query_id uuid NOT NULL,
  22 |  position bigint NOT NULL CHECK(position>0),
  23 |  payload jsonb NOT NULL,
  24 |  PRIMARY KEY(laboratory_id,query_id,position),
  25 |  FOREIGN KEY(laboratory_id,query_id) REFERENCES public.read_queries(laboratory_id,id) ON DELETE CASCADE
  26 | );
  27 | INSERT INTO public.commands(name) VALUES ('consultarOrdenes');
  28 | GRANT SELECT,INSERT,DELETE ON public.read_queries,public.read_query_items TO innovatech_api;
  29 | 
```

## apps/web/src/lib/operacion.js:72-98

SHA-256 archivo: 38d5e84d3891a42781b4af00230b6b884326c21eb95d18d8463bb2ba7ff7eed5

```text
  72 |   // Precisión del pronóstico (barra ejecutiva): semanas cerradas con pronóstico registrado en Inteligencia.
  73 |   const [state, setState] = useState({ status: 'loading', raw: null, error: null, loadedAt: null });
  74 |   const seq = useRef(0);
  75 | 
  76 |   const load = useCallback(async () => {
  77 |     const id = ++seq.current;
  78 |     setState((prev) => ({ ...prev, status: prev.raw ? 'refreshing' : 'loading', error: null }));
  79 |     try {
  80 |       const [ordenes, resumen] = await Promise.all([
  81 |         verOrdenes ? api('/tablero/ordenes/resumen') : null,
  82 |         verProduccion ? api('/produccion/resumen') : null,
  83 |       ]);
  84 |       if (id !== seq.current) return;
  85 |       setState({ status: 'ready', raw: { ordenes, resumen }, error: null, loadedAt: Date.now() });
  86 |     } catch (error) {
  87 |       if (id !== seq.current) return;
  88 |       setState((prev) => ({ ...prev, status: prev.raw ? 'ready' : 'error', error }));
  89 |     }
  90 |   }, [verOrdenes, verProduccion]);
  91 | 
  92 |   useEffect(() => { load(); }, [load]);
  93 |   // Refresco periódico: otros usuarios mueven UP y registran calidad.
  94 |   useEffect(() => {
  95 |     const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
  96 |     return () => clearInterval(t);
  97 |   }, [load]);
  98 | 
```

## apps/web/src/lib/useConsultaLista.js:1-52

SHA-256 archivo: 08dd4608f498f3199e3d75d2eb951852dcebdaa30075e9906342d7db29a5e031

```text
   1 | import {useCallback, useEffect, useRef, useState} from 'react';
   2 | import {api, command} from './api';
   3 | 
   4 | // No descarga el resto del conjunto. Un corte y su cursor pertenecen a una sola combinación de filtros.
   5 | export function useConsultaLista(path, filters) {
   6 |   const filterKey = JSON.stringify(filters);
   7 |   const [version, setVersion] = useState(0);
   8 |   const [state, setState] = useState({data: null, loading: true, error: null, cut: null, cursors: [null], index: 0});
   9 |   const sequence = useRef(0);
  10 |   const controller = useRef(null);
  11 |   const refresh = useCallback(() => setVersion(v => v + 1), []);
  12 |   useEffect(() => {
  13 |     const seq = ++sequence.current;
  14 |     if (!path) {setState({data: null, loading: false, error: null, cut: null, cursors: [null], index: 0}); return;}
  15 |     controller.current?.abort();
  16 |     const abort = new AbortController(); controller.current = abort;
  17 |     setState({data: null, loading: true, error: null, cut: null, cursors: [null], index: 0});
  18 |     const timer = setTimeout(async () => {
  19 |       try {
  20 |         const cut = await command(`${path}/consultas`, JSON.parse(filterKey), {signal: abort.signal});
  21 |         const data = await api(`${path}?consulta_id=${cut.consulta_id}&limit=50`, {signal: abort.signal});
  22 |         if (!abort.signal.aborted && seq === sequence.current) setState({data, cut, loading: false, error: null, cursors: [null], index: 0});
  23 |       } catch (error) {if (!abort.signal.aborted && seq === sequence.current) setState(s => ({...s, loading: false, error}));}
  24 |     }, 200);
  25 |     return () => {clearTimeout(timer); controller.current?.abort();};
  26 |   }, [path, filterKey, version]);
  27 | 
  28 |   const go = async direction => {
  29 |     if (state.loading || !state.cut) return;
  30 |     const index = state.index + direction;
  31 |     const cursor = direction > 0 ? state.data?.next_cursor : state.cursors[index];
  32 |     if (index < 0 || (direction > 0 && !cursor)) return;
  33 |     const seq = ++sequence.current;
  34 |     controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
  35 |     setState(s => ({...s, loading: true, error: null}));
  36 |     try {
  37 |       const data = await api(`${path}?consulta_id=${state.cut.consulta_id}&limit=50${cursor ? `&cursor=${cursor}` : ''}`, {signal: abort.signal});
  38 |       if (!abort.signal.aborted && seq === sequence.current) setState(s => {
  39 |         const cursors = [...s.cursors]; cursors[index] = cursor;
  40 |         return {...s, data, loading: false, index, cursors};
  41 |       });
  42 |     } catch (error) {if (!abort.signal.aborted && seq === sequence.current) setState(s => ({...s, loading: false, error}));}
  43 |   };
  44 |   return {...state, refresh, previous: () => go(-1), next: () => go(1)};
  45 | }
  46 | 
```

## dev/erp/volumen/verificar-railway.mjs:225-287

SHA-256 archivo: 5ddfb2f31d46b2ecb8bb81903230cf510a60410d336956cdd01ab715d79bcb80

```text
 225 |     assert(health.status===200&&health.body?.user_id===session.user_id,
 226 |       'La API HTTPS no apunta a la copia P7 con las sesiones creadas');
 227 |     const grants=health.body.lab_capabilities;
 228 |     assert(Array.isArray(grants),'Capacidades de sesión ausentes');
 229 |     const routes=readRoutes.filter(r=>{
 230 |       const p=r.path;
 231 |       if(p.includes('/inteligencia/'))return grants.includes('inteligencia.leer');
 232 |       if(p.includes('/finanzas/'))return grants.includes('finanzas.leer');
 233 |       if(p.includes('/inventario/'))return grants.includes('inventario.leer');
 234 |       if(p.includes('/produccion/'))return grants.includes('produccion.leer')||grants.includes('ordenes.leer');
 235 |       return grants.includes('ordenes.leer');
 236 |     });
 237 |     assert(routes.length>0,`Perfil ${session.profile} sin rutas autorizadas`);
 238 |     allowed.set(session.user_id,routes);
 239 |   }
 240 |   const firstRoutes=new Map(),unassigned=new Set(runtime.sessions.map(s=>s.user_id));
 241 |   for(const route of [...readRoutes].sort((a,b)=>
 242 |     runtime.sessions.filter(s=>allowed.get(s.user_id).includes(a)).length-
 243 |     runtime.sessions.filter(s=>allowed.get(s.user_id).includes(b)).length)){
 244 |     const person=runtime.sessions.find(s=>unassigned.has(s.user_id)&&allowed.get(s.user_id).includes(route));
 245 |     assert(person,`Sin actor disponible para primera lectura ${route.path}`);
 246 |     firstRoutes.set(person.user_id,route);unassigned.delete(person.user_id);
 247 |   }
 248 |   const start=performance.now(),startEpoch=Date.now(),deadline=start+300_000;
 249 |   const samples=[],writes=[];
 250 |   let dbBusy=false,dbPending=Promise.resolve();
 251 |   const sampleDb=()=>{if(dbBusy)return;dbBusy=true;
 252 |     dbPending=dbProbe(start).catch(e=>runtime.measurementErrors.push(`DB: ${e.code??e.name}`))
 253 |       .finally(()=>{dbBusy=false;});};
 254 |   const probeTimer=setInterval(sampleDb,5000);
 255 |   let rssBusy=false,rssPending=Promise.resolve();
 256 |   const sampleRss=()=>{if(rssBusy)return;rssBusy=true;
 257 |     rssPending=rssProbe(start).catch(e=>runtime.measurementErrors.push(`RSS: ${e.code??e.name}`))
 258 |       .finally(()=>{rssBusy=false;});};
 259 |   const rssTimer=setInterval(sampleRss,15_000);
 260 |   try{
 261 |     sampleDb();await dbPending;
 262 |     sampleRss();
 263 |     const readers=runtime.sessions.map(async(session,actor)=>{
 264 |       let slot=0;
 265 |       while(performance.now()<deadline){
 266 |         const routes=allowed.get(session.user_id);
 267 |         const route=slot===0&&firstRoutes.has(session.user_id)?firstRoutes.get(session.user_id):
 268 |           routes[(Math.floor(actor/profiles.length)+slot)%routes.length];
 269 |         const response=await call(session,route.path,route.create?{}:undefined);
 270 |         samples.push({ruta:route.path,actor,slot,status:response.status,ms:response.ms,
 271 |           bytes:response.bytes,error:response.error,offset_ms:performance.now()-start});
 272 |         if(route.page&&response.status===201&&response.body?.consulta_id){
 273 |           const page=await call(session,`${route.page}?consulta_id=${encodeURIComponent(response.body.consulta_id)}&limit=50`);
 274 |           samples.push({ruta:route.page,actor,slot,status:page.status,ms:page.ms,
 275 |             bytes:page.bytes,error:page.error,offset_ms:performance.now()-start,
 276 |             items:page.body?.items?.length});
 277 |         }
 278 |         slot++;
 279 |         await sleep(Math.min(60_000,Math.max(0,deadline-performance.now())));
 280 |       }
 281 |     });
 282 |     const writer=(async()=>{writes.push(await writeCycle(fix));})();
 283 |     await Promise.all([...readers,writer]);
 284 |   }finally{clearInterval(probeTimer);clearInterval(rssTimer);await dbPending;await rssPending;}
 285 |   const endEpoch=Date.now();
 286 |   report={protocolo:{duracion_s:300,actores:20,pausa_ms:60_000,https:true,db:guard.name,
 287 |     marca_db:guard.mark,laboratorio_sintetico:guard.lab===lab,
```

## dev/erp/volumen/verificar-concurrencia.mjs:105-119

SHA-256 archivo: 5cf391e00d315eb29f59a52f67652a48f6775b63b528ef8e66023c298812c704

```text
 105 |   {path:'/api/v1/produccion/resumen',budget:2000},
 106 |   {path:'/api/v1/produccion/tablero/consultas',budget:2000,body:{},page:'/api/v1/produccion/tablero'},
 107 |   {path:'/api/v1/tablero/ordenes/consultas',budget:600,body:{},page:'/api/v1/tablero/ordenes'},
 108 |   {path:'/api/v1/inteligencia/salud',budget:2000},
 109 |   {path:'/api/v1/inventario/diferencias',budget:4000},
 110 |   {path:'/api/v1/finanzas/rentabilidad/ordenes',budget:1500},
 111 |   {path:'/api/v1/inventario/consumo-up/lista/consultas',budget:1000,body:{},page:'/api/v1/inventario/consumo-up/lista'},
 112 | ];
 113 | const recursosHorarios=resources.flatMap(resource=>resource.page?
 114 |   [resource,{path:resource.page,budget:2000}]:[resource]);
 115 | const p95=xs=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1];
 116 | try{
 117 |   report.arranque=await message('ready');base=report.arranque.url;
 118 |   timerDb=setInterval(()=>{if(busyDb)return;busyDb=true;
 119 |     probeDb=owner.query(`SELECT count(*)::int AS conexiones,count(*) FILTER(WHERE state='active')::int AS activas,
```

## dev/erp/volumen/verificar-concurrencia.mjs:234-278

SHA-256 archivo: 5cf391e00d315eb29f59a52f67652a48f6775b63b528ef8e66023c298812c704

```text
 234 |           if(cadenciaFija||(mode==='mixto'&&duration===300))samples.push({ruta:resource.page,perfil:p.profile,actor:index,status:page.status,ms:page.ms,
 235 |             bytes:page.bytes,error:page.error,inicio_ms:page.startedAt-start,fin_ms:page.endedAt-start,programado_ms:slot*think});
 236 |           if(page.status!==200||!Array.isArray(page.body?.items)||page.body.items.length>50)report.fallos.push('Página sostenida inválida');}
 237 |     };
 238 |     const load=people.map(async(p,index)=>{
 239 |       const rs=allowed.get(p.profile);
 240 |       if(!rs?.length){report.fallos.push(`Jornada sin rutas autorizadas: ${p.profile}`);return;}
 241 |       if(cadenciaFija){await ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:think,atrasoMaxMs:5_000,
 242 |         ejecutar:slot=>read(p,index,slot),evento:e=>{
 243 |           const item={actor:index,...e};
 244 |           if(jornada)jornadaEstado.lecturas.push(item);else lecturasCadencia.push(item);
 245 |         }});return;}
 246 |       let slot=0;while(performance.now()<deadline){await read(p,index,slot++);
 247 |         await new Promise(resolve=>setTimeout(resolve,Math.min(think,Math.max(0,deadline-performance.now()))));}
 248 |     });
 249 |     if(process.argv.includes('--escrituras')){
 250 |       const writeCycle=async(slot=0)=>{const inicioEscritura=performance.now();
 251 |         try{const created=await capturarOrden(http,writer,{patient:'Concurrencia sostenida · SINTÉTICO'});
 252 |           const path=`/api/v1/tablero/ordenes/${created.orderId}`,detail=await call(admin,path);
 253 |           if(detail.status!==200)throw Error('No se leyó la orden capturada');
 254 |           const changed=await call(admin,path+'/datos',{expected_revision:detail.body.revision,priority:'urgente',reason:'Corrección de prioridad · SINTÉTICO'});
 255 |           if(changed.status!==200)throw Error('No se corrigió la prioridad');
 256 |           const cancelled=await call(admin,path+'/cancelacion',{expected_revision:changed.body.revision,reason:'Cancelación de prueba · SINTÉTICO'});
 257 |           if(cancelled.status!==200)throw Error('No se canceló la orden');
 258 |           const verified=await call(admin,path);
 259 |           if(verified.status!==200||verified.body.estado_general!=='cancelada')throw Error('Cancelación no visible');
 260 |           writes.push({order_id:created.orderId,captura:201,correccion:200,cancelacion:200,visible:true,
 261 |             inicio_ms:inicioEscritura-start,fin_ms:performance.now()-start,
 262 |             ...(cadenciaFija?{programado_ms:slot*writeThink,ms:performance.now()-inicioEscritura}: {})});
 263 |           if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'ok',ms:performance.now()-inicioEscritura};
 264 |             if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}
 265 |         }catch(e){report.fallos.push('Escritura sostenida: '+e.message);
 266 |           if(cadenciaFija){const result={programado_ms:slot*writeThink,estado:'error',ms:performance.now()-inicioEscritura,error:e.message};
 267 |             if(jornada)jornadaEstado.resultados_escritura.push(result);else resultadosEscrituraCadencia.push(result);}}
 268 |       };
 269 |       load.push((cadenciaFija?ejecutarCadenciaFija({inicio:start,deadline,intervaloMs:writeThink,atrasoMaxMs:5_000,
 270 |         ejecutar:writeCycle,evento:e=>{if(jornada)jornadaEstado.escritores.push(e);else escritoresCadencia.push(e);}})
 271 |         :ejecutarCadenciaEscrituras({deadline,intervaloMs:writeThink,escribir:writeCycle}))
 272 |         .then(result=>{ciclosEscritura=cadenciaFija?result.iniciados:result;}));
 273 |     }
 274 |     await Promise.all(load);
 275 |     if(cadenciaFija&&!jornada)await esperarHasta(deadline);
 276 |     if(cadenciaFija&&!jornada){
 277 |       const lecturasOmitidas=lecturasCadencia.filter(e=>e.tipo==='omitido').length;
 278 |       const escriturasOmitidas=escritoresCadencia.filter(e=>e.tipo==='omitido').length;
```
