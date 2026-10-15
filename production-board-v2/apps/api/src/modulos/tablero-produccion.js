import {leerTrazabilidad} from './produccion.js';
import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,cursorParam,limitParam,fail} from '../comun.js';
import {guardarConsulta,paginaConsulta} from '../consultas-lectura.js';
import {crearLecturaTablero,resumenTablero,coincideUnidad,unidadesBajoDemanda,ordenarUnidades} from '../dominio/tablero-produccion.js';
import {compactarCorteProduccion,expandirCorteProduccion} from '../dominio/corte-produccion.js';
import {compactarBloqueOrdenesAsync,expandirBloqueOrdenes} from '../dominio/corte-ordenes.js';
import {crearTrazaFases} from '../dominio/p7-phase-trace.js';

const LEER = ['produccion.leer','ordenes.leer'];
const filtros = z.strictObject({q: z.string().trim().max(200).default(''),
  categoria: z.enum(['all','fija','removible','implantologia','otros']).default('all'),
  prioridad: z.enum(['all','normal','alta','urgente']).default('all'), dentista: uuid.optional(),
  clinica: z.union([uuid,z.literal('independiente')]).optional(), unidad: uuid.optional(), estacion: z.string().min(1).max(80).optional(), orden: uuid.optional(),
  sla: z.enum(['all','ok','en-riesgo','incumplido','cumplido']).default('all'),
  solo_incorporadas: z.boolean().default(false), entregadas: z.boolean().default(false), solo_prioritarias: z.boolean().default(false), solo_hoy: z.boolean().default(false),
  vista: z.enum(['tablero','riesgo','inspeccion','restricciones']).default('tablero'),
  inspeccion: z.enum(['pendiente','hoy','alta','bloqueados','liberadas','logistica']).default('pendiente')});

export async function registrar({app,pool,config}) {
  const read=readRoute(app,pool,config), command=commandRoute(app,pool,config);
  const calcularTablero=crearLecturaTablero(config);
  read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
    parse(z.strictObject({}),req.query ?? {});
    const trace=crearTrazaFases('production_summary');
    try {
      const data=await calcularTablero(c,auth);
      trace?.mark('calcular_tablero');
      const result=resumenTablero(data);
      trace?.mark('resumen_tablero');
      return result;
    } finally { trace?.finish(); }
  });
  command('/api/v1/produccion/tablero/consultas',{
    name:'consultarProduccion',permissions:LEER,schema:filtros,isolation:'repeatable-read',
    receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string()}),
    execute:async({client:c,auth,body,key})=>{
      const trace=crearTrazaFases('production_cut');
      try {
        let data=await calcularTablero(c,auth,{detalleEntregadas:body.entregadas});
        trace?.mark('calcular_tablero');
        let items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,body,data.hoy,data.motor,config.laboratoryTimezone)),
          data.motor,data.model.stations,body.vista);
        trace?.mark('filtrar_ordenar');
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
        const cut=await guardarConsulta(c,config,auth,'produccion',body,stored);
        trace?.mark('guardar_consulta');
        return {status:201,result:{operation_id:key,...cut}};
      } finally { trace?.finish(); }
    },
  });
  read('/api/v1/produccion/tablero',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query ?? {});
    return expandirCorteProduccion(await paginaConsulta(c,config,auth,'produccion',q,{decodeChunk:expandirBloqueOrdenes}));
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
