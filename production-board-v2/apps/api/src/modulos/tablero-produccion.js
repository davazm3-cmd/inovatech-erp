import pg from 'pg';
import {leerTrazabilidad} from './produccion.js';
import {vigilarConexiones,dbConLaboratorio} from '../conexiones.js';
import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,cursorParam,limitParam,fail} from '../comun.js';
import {guardarConsulta,paginaConsulta} from '../consultas-lectura.js';
import {crearLecturaTablero,resumenTablero,coincideUnidad,unidadesBajoDemanda,ordenarUnidades,facetasDe} from '../dominio/tablero-produccion.js';
import {opcionesLista} from '../dominio/marca-autor.js';
import {compactarCorteProduccion,expandirCorteProduccion} from '../dominio/corte-produccion.js';
import {compactarBloqueOrdenesAsync,expandirBloqueOrdenes} from '../dominio/corte-ordenes.js';
import {crearTrazaFases} from '../dominio/p7-phase-trace.js';
import {crearCacheLectura,congelarLectura} from '../dominio/salud-cache.js';
import {persistirTrasConfirmar,esperarPersistencias,cargarVersion,filasDePagina,limpiarVersiones} from '../dominio/version-tablero.js';

// P7 sprint 2: el corte es un descriptor sobre la versión compacta de su generación. PRODUCCION_CORTE_BLOQUES=1 vuelve al
// formato de bloques por actor (comparación y vuelta atrás sin desplegar otra versión).
const CORTE_BLOQUES=process.env.PRODUCCION_CORTE_BLOQUES==='1';

const LEER = ['produccion.leer','ordenes.leer'];
const filtros = z.strictObject({q: z.string().trim().max(200).default(''),
  categoria: z.enum(['all','fija','removible','implantologia','barras','otros']).default('all'),
  prioridad: z.enum(['all','normal','alta']).default('all'), dentista: uuid.optional(),
  clinica: z.union([uuid,z.literal('independiente')]).optional(), unidad: uuid.optional(), estacion: z.string().min(1).max(80).optional(), orden: uuid.optional(),
  sla: z.enum(['all','ok','en-riesgo','incumplido','cumplido']).default('all'),
  solo_incorporadas: z.boolean().default(false), entregadas: z.boolean().default(false), solo_prioritarias: z.boolean().default(false), solo_hoy: z.boolean().default(false),
  vista: z.enum(['tablero','riesgo','inspeccion']).default('tablero'),
  inspeccion: z.enum(['pendiente','hoy','alta','bloqueados','liberadas','logistica']).default('pendiente')});

export async function registrar({app,pool,config}) {
  const read=readRoute(app,pool,config), command=commandRoute(app,pool,config);
  const calcularTablero=crearLecturaTablero(config);
  // Etapa C de LIS-30: una conexión auxiliar para leer el historial del tablero en paralelo con las unidades, con la misma
  // instantánea (como Salud en inteligencia.js). Fuera del pool de las peticiones.
  const auxiliarTablero=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0,idleTimeoutMillis:60_000,keepAlive:true}));
  const soltarAuxiliar=calcularTablero.usarAuxiliar(auxiliarTablero);
  app.addHook('onClose',async()=>{soltarAuxiliar();await auxiliarTablero.end();});
  // Sprint 5: conexión propia para guardar las versiones del tablero después de responder al corte (version-tablero.js).
  // Al cerrar, espera los guardados pendientes antes de soltarla; así un cierre ordenado no deja cortes sin versión.
  const poolVersiones=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0,idleTimeoutMillis:60_000,keepAlive:true}));
  app.addHook('onClose',async()=>{await esperarPersistencias();await poolVersiones.end();});
  // Resumen del panel (P7 frescura, decisión de David 2026-10-17): una foto compartida por facetas, con atraso de hasta
  // 1 minuto. Depende del reloj (SLA, hora, día), así que cada foto vale como mucho ese minuto aunque nada cambie, y nunca
  // más allá de la vigencia de la preparación del tablero de la que salió; el refrescador de lecturas la renueva antes.
  // El tablero y sus cortes siguen exactos.
  const leerResumen=crearCacheLectura({nombre:'resumen_produccion',limite:8,recientesMax:8,frescuraMs:config.frescura.panelMs,
    vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms,refrescables:app.lecturasRefrescables??null,
    calcular:async(c,{facetas})=>{
      const {resumen,vence_ms,desde_ms}=await calcularTablero.resumenFacetas(c,facetas,{conVigencia:true});
      const {ahora}=(await c.query('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS ahora')).rows[0];
      return congelarLectura({resumen,vence_ms:Math.min(vence_ms,Math.floor(Number(ahora))+config.frescura.panelMs),desde_ms});
    }});
  // actualizar=1 (recarga manual del panel): lectura exacta al momento, como la de Órdenes.
  read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({actualizar:z.literal('1').optional()}),req.query ?? {});
    const trace=crearTrazaFases('production_summary');
    try {
      const meta={};
      const {resumen}=await leerResumen(c,{lab:config.labId,facetas:facetasDe(auth)},undefined,{exacta:q.actualizar==='1',meta});
      trace?.mark('resumen_tablero');
      return {...resumen,calculado_en:meta.calculado_en??new Date().toISOString()};
    } finally { trace?.finish(); }
  });
  command('/api/v1/produccion/tablero/consultas',{
    name:'consultarProduccion',permissions:LEER,schema:filtros,isolation:'repeatable-read',
    receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string(),calculado_en:z.string()}),
    execute:async({client:c,auth,body,key})=>{
      const trace=crearTrazaFases('production_cut');
      try {
        // LIS-30: `calculado_en` es la hora de la instantánea de la preparación (hasta 30 s antes; exacta para su autor).
        const meta={};
        let data=await calcularTablero(c,auth,{detalleEntregadas:body.entregadas,version:!CORTE_BLOQUES,compartirSegundo:!CORTE_BLOQUES,
          ...opcionesLista(config,auth.user_id),meta});
        const calculado_en=meta.calculado_en??new Date().toISOString();
        trace?.mark('calcular_tablero');
        let items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,body,data.hoy,data.motor,config.laboratoryTimezone)),
          data.motor,data.model.stations,body.vista);
        trace?.mark('filtrar_ordenar');
        const version=data.version;
        if(version&&version.total===data.model.units.length){
          // Posición de cada fila del actor en la versión: model.units y la versión siguen el mismo orden del motor.
          const indice=new Map(data.model.units.map((u,i)=>[u,i]));
          const posiciones=items.map(u=>indice.get(u));
          if(posiciones.every(Number.isSafeInteger)){
            const summary=resumenTablero(data),economia=facetasDe(auth).economia,reloj=data.parametros.now;
            data=null;items=null;
            trace?.mark('posiciones');
            persistirTrasConfirmar(c,poolVersiones,config,version);
            trace?.mark('persistir_version');
            limpiarVersiones(c,pool,config,version.id);
            const cut=await guardarConsulta(c,config,auth,'produccion',body,{summary,version:{id:version.id,posiciones,reloj,economia},trace});
            trace?.mark('guardar_consulta');
            return {status:201,result:{operation_id:key,...cut,calculado_en}};
          }
        }
        let compact=compactarCorteProduccion(items,resumenTablero(data),{proyectarOrden:true});
        trace?.mark('compactar_corte');
        const stored={summary:compact.summary,totalItems:items.length,chunkSize:50,encodedChunks:[]};
        data=null;items=null;
        for(let i=0;i<compact.items.length;i+=50){
          stored.encodedChunks.push(await compactarBloqueOrdenesAsync(compact.items.slice(i,i+50)));
          compact.items.fill(null,i,Math.min(i+50,compact.items.length));
        }
        trace?.mark('comprimir_bloques');
        compact=null;
        const cut=await guardarConsulta(c,config,auth,'produccion',body,{...stored,trace});
        trace?.mark('guardar_consulta');
        return {status:201,result:{operation_id:key,...cut,calculado_en}};
      } finally { trace?.finish(); }
    },
  });
  read('/api/v1/produccion/tablero',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query ?? {});
    return expandirCorteProduccion(await paginaConsulta(c,config,auth,'produccion',q,{decodeChunk:expandirBloqueOrdenes,
      leerVersion:async(descriptor,posiciones)=>{
        const v=await cargarVersion(c,config,descriptor.id);
        return v ? filasDePagina(v,posiciones,new Date(descriptor.reloj).getTime(),descriptor.economia) : null;
      }}));
  });
  read('/api/v1/produccion/tablero/unidades/:id',LEER,async(c,req,auth)=>{
    const {id}=parse(z.strictObject({id:uuid}),req.params);
    const items=await unidadesBajoDemanda(c,config,auth,{unitId:id});
    const unit=items[0];
    if (!unit) fail(404,'NO_ENCONTRADO');
    return {unit};
  });
  command('/api/v1/produccion/materiales/consultas',{
    name:'consultarTrazabilidad',permissions:LEER,isolation:'repeatable-read',
    schema:z.strictObject({unit_id:uuid.optional(),q:z.string().trim().max(80).default('')}),
    receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string()}),
    execute:async({client:c,auth,body,key})=>{
      const data=await leerTrazabilidad(c,config,{query:body},true);
      const items=[...data.items.map(r=>({...r,pendiente:false})),...data.pendientes.map(r=>({...r,pendiente:true}))];
      const cut=await guardarConsulta(c,config,auth,'trazabilidad',body,{items,
        summary:{movimientos:data.items.length,pendientes_total:data.pendientes.length}});
      return {status:201,result:{operation_id:key,...cut}};
    },
  });
  read('/api/v1/produccion/materiales',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query ?? {});
    return paginaConsulta(c,config,auth,'trazabilidad',q);
  });
  // La orden completa se recupera explícitamente para la entrega; nunca se infieren hermanas desde una página.
  read('/api/v1/produccion/ordenes/:id/unidades',LEER,async(c,req,auth)=>{
    const {id}=parse(z.strictObject({id:uuid}),req.params);
    const items=await unidadesBajoDemanda(c,config,auth,{orderId:id});
    if (!(await c.query('SELECT 1 FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount) fail(404,'NO_ENCONTRADO');
    return {items};
  });
}
