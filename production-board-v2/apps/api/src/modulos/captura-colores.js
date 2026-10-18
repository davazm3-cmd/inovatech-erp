import{z}from'zod';import{uuid,textoCaptura,motivoCaptura}from'../contracts.js';import{readRoute,commandRoute,receiptFrom,labScope}from'../comun.js';import{ApiError}from'../security.js';import{customerContext}from'../customer-access.js';import{exigirConfigColores,listarGuiasColores,guardarGuiaColores}from'../dominio/captura-colores.js';
export async function registrar({app,pool,config}){const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 read('/api/v1/captura/colores',null,async(c,req,auth)=>{const context=(await customerContext(c,auth,req.headers['x-order-context'])).context;
  const readAllowed=context.permissions.includes('orders.read'),createAllowed=context.permissions.includes('orders.create');
  const lab=['lab_staff','lab_admin','technician'].includes(context.kind);
  if(!(readAllowed||createAllowed)||lab&&!(readAllowed&&labScope(auth,'ordenes.leer')||createAllowed&&labScope(auth,'ordenes.crear')))
   throw new ApiError(403,'NO_AUTORIZADO');
  return listarGuiasColores(c,config);});
 read('/api/v1/captura/configuracion/colores',null,async(c,req,auth)=>{exigirConfigColores(auth);return listarGuiasColores(c,config,{all:true});});
 const tone=z.strictObject({code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),label:z.string().trim().min(1).max(100)});
 command('/api/v1/captura/configuracion/colores',{name:'guardarGuiaColorCaptura',permissions:['catalogo.gestionar'],schema:z.strictObject({guide_id:uuid.nullable(),expected_revision:z.string().regex(/^[1-9][0-9]*$/).nullable(),label:z.string().trim().min(1).max(160),active:z.boolean(),reason:motivoCaptura().min(1),tones:z.array(tone).max(1000).refine(t=>new Set(t.map(x=>x.code)).size===t.length)}).refine(v=>!v.active||v.tones.length>0),authorize:({auth})=>exigirConfigColores(auth),receipt:receiptFrom({operation_id:uuid,guide_id:uuid,revision:z.string()}),execute:async({client:c,auth,key,body})=>({status:201,result:await guardarGuiaColores(c,config,{auth,key,body})})});}
