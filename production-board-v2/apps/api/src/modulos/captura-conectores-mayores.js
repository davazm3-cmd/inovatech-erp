import{z}from'zod';import{randomUUID}from'node:crypto';
import{uuid}from'../contracts.js';
import{readRoute,commandRoute,receiptFrom,labScope,audit}from'../comun.js';
import{ApiError}from'../security.js';

// Catálogo de conectores mayores del removible, por arcada (decisión 10 de David, 2026-10-21).
// Lo da de alta el laboratorio; nace vacío y nada se siembra. Se administra con `catalogo.gestionar`.
export const listarConectoresMayores=async(c,config,{soloActivos=false}={})=>(await c.query(
 `SELECT id,arch,name,active FROM removable_major_connectors WHERE laboratory_id=$1${soloActivos?' AND active':''} ORDER BY arch,lower(name),id`,[config.labId])).rows;
const exigir=auth=>{if(!labScope(auth,'catalogo.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');};

export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 read('/api/v1/captura/configuracion/conectores-mayores',null,async(c,_req,auth)=>{exigir(auth);return{connectors:await listarConectoresMayores(c,config)};});
 const nombre=z.string().trim().min(1).max(120);
 command('/api/v1/captura/configuracion/conectores-mayores',{name:'guardarConectorMayorRemovible',permissions:['catalogo.gestionar'],
  schema:z.discriminatedUnion('action',[
   z.strictObject({action:z.literal('crear'),arch:z.enum(['superior','inferior']),name:nombre}),
   z.strictObject({action:z.literal('editar'),connector_id:uuid,name:nombre,active:z.boolean()})]),
  authorize:({auth})=>exigir(auth),receipt:receiptFrom({operation_id:uuid,connector_id:uuid}),
  execute:async({client:c,auth,key,body})=>{
   let id=body.connector_id,arch=body.arch;
   if(body.action==='crear'){
    id=randomUUID();
    if((await c.query('SELECT 1 FROM removable_major_connectors WHERE laboratory_id=$1 AND arch=$2 AND lower(btrim(name))=lower($3)',[config.labId,arch,body.name])).rowCount)throw new ApiError(409,'DUPLICADO');
    await c.query('INSERT INTO removable_major_connectors(laboratory_id,id,arch,name,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5)',[config.labId,id,arch,body.name,auth.user_id]);
   }else{
    const old=(await c.query('SELECT arch FROM removable_major_connectors WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[config.labId,id])).rows[0];
    if(!old)throw new ApiError(404,'NO_ENCONTRADO');
    arch=old.arch;
    if((await c.query('SELECT 1 FROM removable_major_connectors WHERE laboratory_id=$1 AND id<>$2 AND arch=$3 AND lower(btrim(name))=lower($4)',[config.labId,id,arch,body.name])).rowCount)throw new ApiError(409,'DUPLICADO');
    await c.query('UPDATE removable_major_connectors SET name=$3,active=$4,updated_by=$5,updated_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2',[config.labId,id,body.name,body.active,auth.user_id]);
   }
   await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',action:body.action==='crear'?'conector_mayor_creado':'conector_mayor_editado',entity:'conector_mayor',entityId:id,data:{arch,name:body.name,...(body.action==='editar'?{active:body.active}:{})}});
   return{status:body.action==='crear'?201:200,result:{operation_id:key,connector_id:id}};
  }});
}
