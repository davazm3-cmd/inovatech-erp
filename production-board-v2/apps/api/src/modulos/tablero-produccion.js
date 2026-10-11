import {leerTrazabilidad} from './produccion.js';
import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,cursorParam,limitParam,fail} from '../comun.js';
import {guardarConsulta,paginaConsulta} from '../consultas-lectura.js';
import {calcularTablero,resumenTablero,coincideUnidad,unidadesBajoDemanda,ordenarUnidades} from '../dominio/tablero-produccion.js';
import {compactarCorteProduccion,expandirCorteProduccion} from '../dominio/corte-produccion.js';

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
  read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
    parse(z.strictObject({}),req.query ?? {});
    return resumenTablero(await calcularTablero(c,config,auth));
  });
  command('/api/v1/produccion/tablero/consultas',{
    name:'consultarProduccion',permissions:LEER,schema:filtros,isolation:'repeatable-read',
    receipt:receiptFrom({operation_id:uuid,consulta_id:uuid,corte:z.string(),expires_at:z.string()}),
    execute:async({client:c,auth,body,key})=>{
      const data=await calcularTablero(c,config,auth,{detalleEntregadas:body.entregadas});
      const items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,body,data.hoy,data.motor,config.laboratoryTimezone)),
        data.motor,data.model.stations,body.vista)
        .map(u=>({...u,order:u.order ? {id:u.order.id,code:u.order.code,patient:u.order.patient,doctor:u.order.doctor,customerName:u.order.customerName,
          clinicaId:u.order.clinicaId,today:u.order.today} : null}));
      const cut=await guardarConsulta(c,config,auth,'produccion',body,{...compactarCorteProduccion(items,resumenTablero(data)),chunkSize:50});
      return {status:201,result:{operation_id:key,...cut}};
    },
  });
  read('/api/v1/produccion/tablero',LEER,async(c,req,auth)=>{
    const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query ?? {});
    return expandirCorteProduccion(await paginaConsulta(c,config,auth,'produccion',q));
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
