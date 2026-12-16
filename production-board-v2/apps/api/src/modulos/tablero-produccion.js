import pg from 'pg';
import {leerTrazabilidad} from './produccion.js';
import {vigilarConexiones,dbConLaboratorio} from '../conexiones.js';
import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,cursorParam,limitParam,fail} from '../comun.js';
import {guardarConsulta,paginaConsulta} from '../consultas-lectura.js';
import {crearLecturaTablero,unidadesBajoDemanda,facetasDe} from '../dominio/tablero-produccion.js';
import {opcionesLista} from '../dominio/marca-autor.js';
import {compactarCorteProduccion,expandirCorteProduccion} from '../dominio/corte-produccion.js';
import {compactarBloqueOrdenesAsync,expandirBloqueOrdenes} from '../dominio/corte-ordenes.js';
import {crearTrazaFases} from '../dominio/p7-phase-trace.js';
import {crearCacheLectura,congelarLectura} from '../dominio/salud-cache.js';
import {esperarPersistencias,limpiarVersiones} from '../dominio/version-tablero.js';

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
  // Diagnóstico y pruebas (sprint 8): la lectura del tablero de esta aplicación y su hilo (calcularTablero.hilo).
  app.decorate('tableroProduccion',calcularTablero);
  // Etapa C de LIS-30: una conexión auxiliar para leer el historial del tablero en paralelo con las unidades, con la misma
  // instantánea (como Salud en inteligencia.js). Fuera del pool de las peticiones.
  const auxiliarTablero=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0,idleTimeoutMillis:60_000,keepAlive:true}));
  const soltarAuxiliar=calcularTablero.usarAuxiliar(auxiliarTablero);
  app.addHook('onClose',async()=>{soltarAuxiliar();await auxiliarTablero.end();});
  // Sprint 5: conexión propia para guardar las versiones del tablero después de responder al corte (version-tablero.js).
  // Al cerrar, espera los guardados pendientes antes de soltarla; así un cierre ordenado no deja cortes sin versión.
  const poolVersiones=vigilarConexiones(new pg.Pool({...dbConLaboratorio(config.db,config.labId),max:1,min:0,idleTimeoutMillis:60_000,keepAlive:true}));
  app.addHook('onClose',async()=>{await esperarPersistencias();await poolVersiones.end();await calcularTablero.hilo?.cerrar();});
  // Resumen del panel (P7 frescura, decisión de David 2026-10-17): una foto compartida por facetas, con atraso de hasta
  // 1 minuto. Depende del reloj (SLA, hora, día), así que cada foto vale como mucho ese minuto aunque nada cambie, y nunca
  // más allá de la vigencia de la preparación del tablero de la que salió; el refrescador de lecturas la renueva antes.
  // El tablero y sus cortes siguen exactos.
  // Como mucho 1 minuto aunque la foto se configure más larga (David, 2026-12-15).
  const toleranciaMs=Math.min(config.frescura.panelMs,60_000);
  const leerResumen=crearCacheLectura({nombre:'resumen_produccion',limite:8,recientesMax:8,frescuraMs:config.frescura.panelMs,
    vigencia:value=>value.vence_ms,vigenciaDesde:value=>value.desde_ms,refrescables:app.lecturasRefrescables??null,
    calcular:async(c,{facetas})=>{
      const {resumen,vence_ms,desde_ms}=await calcularTablero.resumenFacetas(c,facetas,{conVigencia:true,toleranciaMs});
      const {ahora}=(await c.query('SELECT (extract(epoch FROM clock_timestamp())*1000)::text AS ahora')).rows[0];
      return congelarLectura({resumen,vence_ms:Math.min(vence_ms,Math.floor(Number(ahora))+config.frescura.panelMs),desde_ms});
    }});
  // actualizar=1 (recarga manual del panel): lectura exacta al momento, como la de Órdenes.
  // Con la foto vencida, el lector calcula aunque haya un COMMIT sin cubrir: no espera la reserva del refrescador de
  // lecturas (hasta 10 s), que no rehace esta foto por un COMMIT y, cuando vence, la renueva al final, detrás de Consumo y
  // Diferencias (LIS-30; David, 2026-12-15). Los lectores simultáneos comparten el cálculo.
  read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({actualizar:z.literal('1').optional()}),req.query ?? {});
    const trace=crearTrazaFases('production_summary');
    try {
      const meta={};
      const {resumen}=await leerResumen(c,{lab:config.labId,facetas:facetasDe(auth)},undefined,{exacta:q.actualizar==='1',esperarReserva:false,toleranciaMs,meta});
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
        const corte=await calcularTablero.corte(c,auth,body,{version:!CORTE_BLOQUES,compartirSegundo:!CORTE_BLOQUES,
          ...opcionesLista(config,auth.user_id),meta});
        const calculado_en=meta.calculado_en??new Date().toISOString();
        trace?.mark('calcular_tablero');
        if(corte.version){
          const {summary,version,posiciones,reloj,economia}=corte;
          calcularTablero.persistirVersion(c,poolVersiones,version);
          trace?.mark('persistir_version');
          limpiarVersiones(c,pool,config,version.id);
          const cut=await guardarConsulta(c,config,auth,'produccion',body,{summary,version:{id:version.id,posiciones,reloj,economia},trace});
          trace?.mark('guardar_consulta');
          return {status:201,result:{operation_id:key,...cut,calculado_en}};
        }
        let items=corte.items;
        let compact=compactarCorteProduccion(items,corte.summary,{proyectarOrden:true});
        trace?.mark('compactar_corte');
        const stored={summary:compact.summary,totalItems:items.length,chunkSize:50,encodedChunks:[]};
        items=null;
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
      leerVersion:(descriptor,posiciones)=>calcularTablero.paginaVersion(c,descriptor,posiciones)}));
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
