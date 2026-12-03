import {createHash, randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor,csrf} from '../security.js';
import {parse, uuid, textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRunner} from '../commands.js';
import {readRoute, readOnly, commandRoute, receiptFrom, requireAny, labScope, fail, audit, requireSettings, isoText, preautorizar} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {verImportes} from '../order-access.js';
import {autorizarArchivosCaptura} from '../dominio/captura-archivos.js';
import {leerEstadoAdjuntoCaptura,aplicarAccionAdjuntoCaptura,autorizarAccionAdjuntoCaptura} from '../dominio/captura-adjuntos.js';
import {puedeLeerAdjuntoCaptura} from '../../../../shared/captura-adjuntos.mjs';
import {mensajeNombreArchivoLargo} from '../../../../shared/captura-textos.mjs';
import {textoContenidoNoCoincide,textoLimiteArchivos} from '../../../../shared/captura-textos-archivos.mjs';
import {procesarFotoCaptura} from '../dominio/procesarFotoCaptura.js';
import {entidadArchivo, permisosArchivo, TIPOS, extension} from '../dominio/archivos.js';
import {crearAlmacenamientoArchivos} from '../dominio/almacenamiento-archivos.js';

// Archivos adjuntos de cualquier entidad registrada (órdenes, clientes, dentistas, equipos…). Metadatos y contenido en
// PostgreSQL por omisión, o contenido privado externo configurado; subida binaria con metadatos en la consulta y descarga re-autorizada.
// Tope técnico del cuerpo = máximo del esquema de `archivos.politica` (70 MiB, decisión de David del 2026-10-22; antes 60 MiB).
const MAX_BYTES = 73400320;
const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];
const meta = z.strictObject({
  entidad: z.string().regex(/^[a-z_]{1,60}$/), id: uuid,
  nombre: textoCaptura(200,mensajeNombreArchivoLargo).min(1).refine(v => !/[\\/]/.test(v) && !v.startsWith('.'), 'nombre inválido'),
  categoria: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional(),
  visibilidad: z.enum(['comercial', 'interna', 'compartida']),
  solicitud_cambio: uuid.optional(),
  // 217: el trabajo de la orden para el que se sube (sin él, es de toda la orden).
  trabajo: uuid.optional(),
});
const listQuery = z.strictObject({entidad: z.string().regex(/^[a-z_]{1,60}$/), id: uuid, incluir_retirados: z.enum(['0', '1']).optional()});
const receipt = receiptFrom({operation_id: z.string(), attachment_id: z.string(), file_name: z.string(), byte_size: z.string(), sha256: z.string()});
const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
const CONTEXT_HEADER='x-order-context';
const contextFrom=req=>req.headers[CONTEXT_HEADER]?parse(uuid,req.headers[CONTEXT_HEADER]):null;
const SAFE_INLINE = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

function definicion(entity) {
  const def = entidadArchivo(entity);
  if (!def) throw new ApiError(404, 'NO_ENCONTRADO');
  return def;
}

async function conCancelacion(req,reply,action){
  const controller=new AbortController(),abort=()=>controller.abort();
  const close=()=>{if(!reply.raw.writableEnded)abort();};
  req.raw.once('aborted',abort);reply.raw.once('close',close);
  if(req.raw.aborted||reply.raw.destroyed)abort();
  try{return await action(controller.signal);}finally{req.raw.removeListener('aborted',abort);reply.raw.removeListener('close',close);}
}

export async function registrar({app, pool, config,options={}}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config), runCommand = commandRunner(pool, config);
  if(options.almacenamientoArchivos&&(config.environment!=='desarrollo'||!/_test_/.test(config.db.database)))throw Error('El adaptador de prueba requiere el arnés aislado');
  const storage=options.almacenamientoArchivos??await crearAlmacenamientoArchivos(config.almacenamientoArchivos);
  if(storage)app.addHook('onClose',async()=>storage.close());
  // Sin límite propio: el lector hereda el del servidor (256 KiB) y solo la ruta de subida lo amplía a MAX_BYTES.
  app.addContentTypeParser('application/octet-stream', {parseAs: 'buffer'}, (req, body, done) => done(null, body));

  app.addHook('preValidation',async req=>{
    if(req.method!=='POST'||req.routeOptions.url!=='/api/v1/archivos/:id/retiro')return;
    await preautorizar(pool,config,req,null);
    await readOnly(pool,async c=>{
      const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.body?.context_id;
      if(raw&&uuid.safeParse(raw).success){const r=await customerContext(c,auth,raw);if(!r.context.permissions.includes('orders.create')&&!permisosArchivo('retirar').some(p=>labScope(auth,p)))throw new ApiError(403,'NO_AUTORIZADO');}
      else requireAny(auth,...permisosArchivo('retirar'));
      if(!uuid.safeParse(req.params.id).success)return;
      const row=(await c.query('SELECT entity,entity_id FROM attachments WHERE laboratory_id=$1 AND id=$2',[config.labId,req.params.id])).rows[0];
      if(row?.entity==='orden')await autorizarAccionAdjuntoCaptura(c,config,auth,{orderId:row.entity_id,attachmentId:req.params.id,contextId:raw??null,action:'retirar'});
    });
  });
  // H-32 (SEG-04): sesión, permiso y CSRF ANTES de leer el cuerpo (gancho onRequest de la ruta): una petición sin sesión
  // o de otro origen recibe 401/403 sin que el servidor reciba ni guarda en memoria hasta 70 MiB. El límite de frecuencia
  // y de tamaño en el borde lo pone el proxy (docs/ERP-PRODUCCION.md §5).
  app.post('/api/v1/archivos', {config:{acceso:{sesion:'permiso de subir archivos de la entidad o contexto de la orden'}},bodyLimit: MAX_BYTES, onRequest: async req => {
    if(req.query?.entidad!=='orden'){
      const def=entidadArchivo(req.query?.entidad);
      await preautorizar(pool,config,req,()=>def?.subir??permisosArchivo('subir'));
      // La entidad que limita a quién del permiso le toca el registro (el mensajero, solo su envío en ruta) lo comprueba aquí, con el id de
      // la consulta, ANTES de leer el cuerpo (hasta 70 MiB). authorizeUpload lo repite dentro de la transacción, con el cuerpo ya leído.
      if(def?.autorizarSubida&&uuid.safeParse(req.query.id).success)await readOnly(pool,async c=>{
        const auth=await authFor(c,config,req.cookies.innovatech_session);
        requireAny(auth,...def.subir);
        await def.autorizarSubida(c,config,{auth,id:req.query.id});
      });
      return;
    }
    await preautorizar(pool,config,req,null);
    await readOnly(pool,async c=>{
      const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.headers[CONTEXT_HEADER];
      if(raw&&uuid.safeParse(raw).success){const r=await customerContext(c,auth,raw);if(!r.context.permissions.includes('orders.create')&&!definicion('orden').subir.some(p=>labScope(auth,p)))throw new ApiError(403,'NO_AUTORIZADO');}
      else requireAny(auth,...definicion('orden').subir);
      if(uuid.safeParse(req.query.id).success)await autorizarArchivosCaptura(c,config,auth,{orderId:req.query.id,contextId:contextFrom(req),write:true,laboratoryPermissions:definicion('orden').subir,changeRequestId:req.query.solicitud_cambio?parse(uuid,req.query.solicitud_cambio):null});
    });
  }}, async (req, reply) => {
    const m = parse(meta, req.query ?? {});
    if(m.entidad!=='orden'&&m.visibilidad==='compartida')fail(400,'DATOS_INVALIDOS','Esta entidad no admite la clase compartida.');
    if(m.entidad!=='orden'&&(m.solicitud_cambio||m.trabajo))fail(400,'DATOS_INVALIDOS');
    const key = parse(uuid, req.headers['idempotency-key']),contextId=m.entidad==='orden'?contextFrom(req):null;
    const content = req.body;
    if (!Buffer.isBuffer(content) || !content.length) throw new ApiError(400, 'DATOS_INVALIDOS', 'El archivo está vacío.');
    const sha256 = createHash('sha256').update(content).digest('hex');
    // Autorización de la subida. Las órdenes (Captura) se autorizan por contexto del portal o del laboratorio. El estado de
    // la orden (cerrada, descartada, aceptada) es regla de negocio: se comprueba con write=true dentro de `execute` (y del
    // preflight externo), para que su rechazo deje recibo terminal como cualquier otro.
    const authorizeUpload=async({client:c,auth,lock,write=false})=>{
      if(m.entidad==='orden'){
        const access=await autorizarArchivosCaptura(c,config,auth,{orderId:m.id,contextId,write,lock,laboratoryPermissions:definicion('orden').subir,changeRequestId:m.solicitud_cambio??null});
        if(access.portal&&m.visibilidad!=='compartida'&&m.visibilidad!=='comercial')throw new ApiError(403,'NO_AUTORIZADO');
        const economy=access.portal?['independent_dentist','clinic_admin'].includes(access.resolved.context.kind)&&access.resolved.context.permissions.includes('orders.economy.read'):verEconomia(auth);
        if(m.visibilidad==='comercial'&&!economy)throw new ApiError(403,'NO_AUTORIZADO');
      }else{
        const def=definicion(m.entidad);
        requireAny(auth,...def.subir);
        // Una entidad puede limitar a quién del permiso le toca el registro (p. ej. el mensajero, solo su envío).
        if(def.autorizarSubida)await def.autorizarSubida(c,config,{auth,id:m.id});
        if(m.visibilidad==='comercial'&&!verEconomia(auth))throw new ApiError(403,'NO_AUTORIZADO');
      }
    };
    // La foto de una orden se guarda reorientada y sin metadatos (procesarFotoCaptura): lo que se publica, en bytea o en el
    // almacenamiento externo, es el contenido preparado, con su tamaño y su huella. Se prepara una sola vez.
    let preparado=null;
    const preparar=async tipo=>{
      if(!preparado){const stored=m.entidad==='orden'?await procesarFotoCaptura(content,tipo.mime):content;
        preparado={stored,storedHash:createHash('sha256').update(stored).digest('hex')};}
      return preparado;
    };
    const validar=async c=>{
      const def=definicion(m.entidad);
      if(m.entidad!=='orden'&&!(await def.existe(c,config,m.id)))fail(404,'NO_ENCONTRADO','entidad inexistente');
      const politica=(await requireSettings(c,config,'archivos.politica')).payload;
      const ext=extension(m.nombre),tipo=TIPOS[ext],limite=politica.limites_mib?.[ext];
      if(!tipo)fail(415,'TIPO_NO_ADMITIDO',`extensión .${ext??'?'} no admitida`);
      if(!limite)fail(409,'CONFIGURACION_PENDIENTE',`Falta configurar el límite para .${ext} en archivos.politica.`);
      if(content.length>limite*1048576)fail(413,'ARCHIVO_DEMASIADO_GRANDE',`máximo ${limite} MiB para .${ext}`);
      if(!tipo.firma(content))throw new ApiError(422,'CONTENIDO_NO_COINCIDE',textoContenidoNoCoincide({archivo:m.nombre,tipo:ext}));
      const scan=['stl','ply','dcm'].includes(ext),category=m.entidad==='orden'&&scan?'escaneo':m.categoria??null;
      if(m.entidad==='orden'&&m.categoria==='escaneo'&&!scan)fail(422,'CONTENIDO_NO_COINCIDE','Solo STL, PLY o DICOM pueden clasificarse como escaneo.');
      const {stored,storedHash}=await preparar(tipo);
      if(stored.length>limite*1048576)fail(413,'ARCHIVO_DEMASIADO_GRANDE',`El archivo preparado supera el máximo ${limite} MiB para .${ext}`);
      const count = Number((await c.query(`SELECT count(*) FROM attachments a WHERE laboratory_id=$1 AND entity=$2 AND entity_id=$3 AND
        CASE WHEN $2='orden' THEN coalesce((SELECT kind='restauracion' FROM attachment_withdrawals w WHERE(w.laboratory_id,w.attachment_id)=(a.laboratory_id,a.id)ORDER BY seq DESC LIMIT 1),a.withdrawn_at IS NULL) ELSE a.withdrawn_at IS NULL END`,
        [config.labId, m.entidad, m.id])).rows[0].count);
      if (count >= politica.maximo_por_entidad) throw new ApiError(409,'LIMITE_ARCHIVOS',m.entidad==='orden'?textoLimiteArchivos({maximo:politica.maximo_por_entidad}):`El registro ya tiene ${politica.maximo_por_entidad} archivos. Retira uno para subir otro.`);
      return {def,tipo,category,stored,storedHash};
    };
    let object=null,preparedValidationError=null;
    if(['s3','disco'].includes(config.almacenamientoArchivos?.provider)){
      if(!storage)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
      const c=await pool.connect();let necesitaObjeto=true;
      // Las entidades pueden comprobar su estado con FOR SHARE (p. ej. una
      // orden abierta). Esta transacción corta admite esos bloqueos y termina
      // antes de transferir el objeto; la publicación vuelve a validarlos.
      try{await c.query('BEGIN');const auth=await authFor(c,config,req.cookies.innovatech_session);csrf(req,auth,config);
        await authorizeUpload({client:c,auth,lock:false});
        // Un replay conserva el resultado terminal sin otra transferencia ni
        // aplicar límites posteriores. commandRunner verifica el hash y autoría.
        necesitaObjeto=!(await c.query('SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,auth.user_id,key])).rowCount;
        if(necesitaObjeto){
          try{if(m.entidad==='orden')await authorizeUpload({client:c,auth,lock:false,write:true});await validar(c);}catch(e){
            if(!(e instanceof ApiError))throw e;
            // Conservar el contrato terminal de bytea, sin escribir objeto.
            // Los errores de sesión/CSRF/permiso ocurren antes de este bloque.
            preparedValidationError=e;
          }
        }
        await c.query('COMMIT');
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
      // Transferencia fuera de la transacción; las comprobaciones se repiten al publicar.
      // Nunca borrar aquí ante replay, rollback o COMMIT de resultado desconocido.
      if(necesitaObjeto&&!preparedValidationError){const {stored,storedHash}=preparado;
        object=await conCancelacion(req,reply,signal=>storage.put({laboratoryId:config.labId,content:stored,sha256:storedHash,signal}));}
    }
    return runCommand({req, reply, name: 'subirArchivo', key, receipt,
      body: {...m,...(m.entidad==='orden'?{context_id:contextId}:{}), categoria: m.categoria ?? null, byte_size: String(content.length), sha256},
      authorize: authorizeUpload,
      execute: async ({client: c, auth, key: op}) => {
        if(m.entidad==='orden')await authorizeUpload({client:c,auth,lock:true,write:true});
        const {def,tipo,category,stored,storedHash}=await validar(c);
        // Si la política cambió después del preflight fallido, no publicar en
        // bytea accidentalmente ni transferir a S3 dentro de esta transacción.
        if(preparedValidationError)throw preparedValidationError;
        const id = randomUUID();
        await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id,context_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [config.labId, id, m.entidad, m.id, m.nombre, tipo.mime, stored.length, storedHash, m.visibilidad, category, auth.user_id, op,contextId]);
        if(object)await c.query(`INSERT INTO attachment_objects(laboratory_id,attachment_id,storage_target,object_key,version_id,byte_size,sha256)
          VALUES($1,$2,$3,$4,$5,$6,$7)`,[config.labId,id,object.storage_target,object.object_key,object.version_id,object.byte_size,object.sha256]);
        else await c.query('INSERT INTO attachment_contents(laboratory_id,attachment_id,content) VALUES($1,$2,$3)', [config.labId, id, stored]);
        if(m.trabajo){if(!(await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,m.id,m.trabajo])).rowCount)fail(422,'TRABAJO_AJENO','El trabajo no es de esta orden.');
          await c.query('INSERT INTO order_attachment_works(laboratory_id,attachment_id,order_id,work_id) VALUES($1,$2,$3,$4)',[config.labId,id,m.id,m.trabajo]);}
        if(m.solicitud_cambio)await c.query('INSERT INTO order_change_request_attachments(laboratory_id,order_id,request_id,attachment_id,actor_id,context_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,m.id,m.solicitud_cambio,id,auth.user_id,contextId,op]);
        await audit(c, config, {actor: auth.user_id, operation: op, module: def.modulo ?? 'archivos', entity: m.entidad, entityId: m.id,
          action: 'archivo_subido', data: {attachment_id: id, file_name: m.nombre, byte_size: String(stored.length), visibility: m.visibilidad}});
        if (def.alCambiar) await def.alCambiar(c, config, {entityId: m.id, actor: auth.user_id, accion: 'subido', fileName: m.nombre, attachmentId: id});
        return {status: 201, result: {operation_id: op, attachment_id: id, file_name: m.nombre, byte_size: String(stored.length), sha256:storedHash}};
      },
    });
  });

  read('/api/v1/archivos', null, async (c, req, auth) => {
    if(req.query?.entidad!=='orden')requireAny(auth,...permisosArchivo('leer'));
    const q = parse(listQuery, req.query ?? {});
    let capture=null;
    if(q.entidad==='orden')capture=await autorizarArchivosCaptura(c,config,auth,{orderId:q.id,contextId:contextFrom(req),laboratoryPermissions:definicion('orden').leer});
    else requireAny(auth,...definicion(q.entidad).leer);
    if(capture){
      const economy=capture.portal?verImportes(capture.resolved.context):verEconomia(auth);
      const rows=(await c.query(`SELECT a.id,a.file_name,a.media_type,a.byte_size::text AS byte_size,a.sha256,
       coalesce(cls.visibility,a.visibility) AS visibility,a.category,a.uploader_side,a.uploaded_by AS uploaded_by_id,
       ${isoText('a.uploaded_at')} AS uploaded_at,u.display_name AS uploaded_by,
       coalesce(w.kind='retiro',a.withdrawn_at IS NOT NULL) AS withdrawn,
       CASE WHEN w.kind='restauracion' THEN NULL ELSE coalesce(w.at,a.withdrawn_at) END AS withdrawn_at,
       CASE WHEN w.kind='restauracion' THEN NULL ELSE coalesce(w.reason,a.withdraw_reason) END AS withdraw_reason,
       aw.work_id,wk.position AS work_position
       FROM attachments a JOIN users u ON(u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
       LEFT JOIN order_attachment_works aw ON(aw.laboratory_id,aw.attachment_id)=(a.laboratory_id,a.id)
       LEFT JOIN works wk ON(wk.laboratory_id,wk.id)=(aw.laboratory_id,aw.work_id)
       LEFT JOIN LATERAL(SELECT visibility FROM attachment_visibility_changes WHERE(laboratory_id,attachment_id)=(a.laboratory_id,a.id)ORDER BY seq DESC LIMIT 1)cls ON true
       LEFT JOIN LATERAL(SELECT kind,reason,at FROM attachment_withdrawals WHERE(laboratory_id,attachment_id)=(a.laboratory_id,a.id)ORDER BY seq DESC LIMIT 1)w ON true
       WHERE a.laboratory_id=$1 AND a.entity='orden' AND a.entity_id=$2
       AND($3::boolean OR NOT coalesce(w.kind='retiro',a.withdrawn_at IS NOT NULL))
       AND(CASE WHEN $4::boolean THEN (a.uploader_side IS NOT NULL OR cls.visibility IS NOT NULL) AND(coalesce(cls.visibility,a.visibility)='compartida' OR coalesce(cls.visibility,a.visibility)='comercial' AND $5::boolean)
         ELSE coalesce(cls.visibility,a.visibility)<>'comercial' OR $5::boolean END)
       ORDER BY a.uploaded_at DESC,a.id`,[config.labId,q.id,q.incluir_retirados==='1',capture.portal,economy])).rows;
      return {items:rows};
    }
    const rows = (await c.query(`SELECT a.id,a.file_name,a.media_type,a.byte_size::text AS byte_size,a.sha256,a.visibility,a.category,
      ${isoText('a.uploaded_at')} AS uploaded_at,u.display_name AS uploaded_by,${isoText('a.withdrawn_at')} AS withdrawn_at,a.withdraw_reason
      FROM attachments a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
      WHERE a.laboratory_id=$1 AND a.entity=$2 AND a.entity_id=$3 AND ($4::boolean OR a.withdrawn_at IS NULL)
        AND ($5::boolean OR a.visibility<>'comercial')
      ORDER BY a.uploaded_at DESC LIMIT 200`, [config.labId, q.entidad, q.id, q.incluir_retirados === '1', verEconomia(auth)])).rows;
    return {items: rows};
  });

  // Una vista previa explícita no es una salida; todo GET de descarga heredado y el POST nuevo sí
  // registran la entrega. La operación y el contenido se confirman en una misma transacción antes
  // de enviar los bytes, sin guardar el binario en `operations.result`. Con almacenamiento externo,
  // el objeto se trae y se verifica sin retener una conexión; después la transacción vuelve a
  // autorizar, comprueba que el archivo no cambió y registra la entrega.
  const autorizarFila=async(c,req,auth,id,{lock=true}={})=>{
    if(req.headers[CONTEXT_HEADER]){const r=await customerContext(c,auth,contextFrom(req));if(!r.context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');}
    else requireAny(auth,...permisosArchivo('leer'));
    const row=(await c.query('SELECT entity,entity_id,file_name,media_type,visibility,withdrawn_at,sha256,byte_size::text FROM attachments WHERE laboratory_id=$1 AND id=$2'+(lock?' FOR SHARE':''),[config.labId,id])).rows[0];
    if(!row)throw new ApiError(404,'NO_ENCONTRADO');
    if(row.entity==='orden'){
      let access;try{access=await autorizarArchivosCaptura(c,config,auth,{orderId:row.entity_id,contextId:contextFrom(req),lock,laboratoryPermissions:definicion('orden').leer});}catch(e){if(e instanceof ApiError&&[403,404].includes(e.status))throw new ApiError(404,'NO_ENCONTRADO');throw e;}
      const current=await leerEstadoAdjuntoCaptura(c,config,{orderId:row.entity_id,attachmentId:id});
      const economy=access.portal?verImportes(access.resolved.context):verEconomia(auth);
      if(!puedeLeerAdjuntoCaptura(current.state,{portal:access.portal,commercialAccess:economy}))throw new ApiError(404,'NO_ENCONTRADO');
      if(current.state.withdrawn)throw new ApiError(410,'ARCHIVO_RETIRADO');
    }else{
      if(!definicion(row.entity).leer.some(p=>labScope(auth,p)))throw new ApiError(404,'NO_ENCONTRADO');
      if(row.visibility==='comercial'&&!verEconomia(auth))throw new ApiError(404,'NO_ENCONTRADO');
      if(row.withdrawn_at)throw new ApiError(410,'ARCHIVO_RETIRADO');
    }
    return row;
  };
  const integro=(row,content)=>Buffer.isBuffer(content)&&String(content.length)===row.byte_size&&createHash('sha256').update(content).digest('hex')===row.sha256;
  const entregarContenido=async(req,reply,{csrfRequired=false}={})=>{
    const id=parse(uuid,req.params.id);
    // 1. Con objeto externo: autorizar sin bloquear, traer y verificar el objeto fuera de la transacción.
    let externo=null;
    const previo=await readOnly(pool,async c=>{
      const auth=await authFor(c,config,req.cookies.innovatech_session);
      if(csrfRequired)csrf(req,auth,config);
      const locator=(await c.query('SELECT * FROM attachment_objects WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows[0];
      if(!locator)return {};
      return {row:await autorizarFila(c,req,auth,id,{lock:false}),locator};
    });
    if(previo.locator){
      const {row,locator}=previo;
      if(locator.sha256!==row.sha256||String(locator.byte_size)!==row.byte_size)throw new ApiError(503,'INTEGRIDAD_ARCHIVO');
      if(!storage)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
      externo=await conCancelacion(req,reply,signal=>storage.get(locator,{signal}));
      if(!integro(row,externo))throw new ApiError(503,'INTEGRIDAD_ARCHIVO');
    }
    // 2. Transacción: volver a autorizar, leer el contenido en bytea o confirmar que el objeto sigue siendo el mismo, registrar la entrega.
    const c=await pool.connect();
    try{
    await c.query('BEGIN');
    const auth=await authFor(c,config,req.cookies.innovatech_session,true);
    if(csrfRequired)csrf(req,auth,config);
    const row=await autorizarFila(c,req,auth,id);
    let content;
    if(externo){if(row.sha256!==previo.row.sha256)throw new ApiError(503,'INTEGRIDAD_ARCHIVO');content=externo;}
    else{
      content=(await c.query('SELECT content FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows[0]?.content;
      if(!content)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
      if(!integro(row,content))throw new ApiError(503,'INTEGRIDAD_ARCHIVO');
    }
    const inline = !csrfRequired && req.query?.ver === '1' && SAFE_INLINE.has(row.media_type);
    if(row.entity==='orden'&&!inline){
      const order=(await c.query('SELECT revision,header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,row.entity_id])).rows[0];
      if(!order)throw new ApiError(404,'NO_ENCONTRADO');
      const operation=randomUUID(),output=randomUUID(),hash=createHash('sha256').update(`${id}:${operation}`).digest('hex');
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,order_id)
        VALUES($1,$2,$3,'registrarDescargaArchivoCaptura',$4,$5)`,[config.labId,auth.user_id,operation,hash,row.entity_id]);
      await c.query(`INSERT INTO order_output_log(laboratory_id,id,order_id,order_revision,header_revision,actor_id,context_id,operation_id,kind,subject,attachment_id,file_name,byte_size,sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'descarga','archivo',$9,$10,$11,$12)`,
        [config.labId,output,row.entity_id,order.revision,order.header_revision,auth.user_id,contextFrom(req),operation,id,row.file_name,row.byte_size,row.sha256]);
      await c.query(`UPDATE operations SET status='confirmed',http_status=200,result=$4 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3`,
        [config.labId,auth.user_id,operation,{operation_id:operation,output_id:output,attachment_id:id}]);
    }
    await c.query('COMMIT');
    reply.header('Content-Type', SAFE_INLINE.has(row.media_type) ? row.media_type : 'application/octet-stream')
      .header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`)
      .header('Content-Security-Policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
      .header('X-Content-SHA256',row.sha256);
    return reply.send(content);
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  };
  app.get('/api/v1/archivos/:id/contenido',{config:{acceso:{sesion:'quien lee la entidad del archivo (entregarContenido)'}}},(req,reply)=>entregarContenido(req,reply));
  app.post('/api/v1/archivos/:id/descarga',{config:{acceso:{sesion:'quien lee la entidad del archivo, con CSRF'}},onRequest:req=>preautorizar(pool,config,req,null)},(req,reply)=>entregarContenido(req,reply,{csrfRequired:true}));

  command('/api/v1/archivos/:id/retiro', {
    name: 'retirarArchivo', params: z.strictObject({id: uuid}), permissions: null,
    schema: z.strictObject({reason: motivoCaptura().optional().default(''),context_id:uuid.nullable().optional().default(null)}),
    receipt: receiptFrom({operation_id: z.string(), attachment_id: z.string(), withdrawn: z.boolean()}),
    authorize: async ({client: c, auth, params,body,lock}) => {
      const row = (await c.query('SELECT entity,entity_id,visibility FROM attachments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if(row?.entity==='orden'){await autorizarAccionAdjuntoCaptura(c,config,auth,{orderId:row.entity_id,attachmentId:params.id,contextId:body.context_id,action:'retirar',lock});return;}
      requireAny(auth,...permisosArchivo('retirar'));
      const def = row && definicion(row.entity);
      if (def?.retirar.some(p => labScope(auth, p))) return;
      // Quien puede leer el archivo ya sabe que existe: 403. Quien no, recibe 404 como si no existiera (ERP-DISENO §3).
      const loLee = def?.leer.some(p => labScope(auth, p)) && (row.visibility !== 'comercial' || verEconomia(auth));
      throw loLee ? new ApiError(403, 'NO_AUTORIZADO') : new ApiError(404, 'NO_ENCONTRADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const row = (await c.query('SELECT entity,entity_id,file_name,withdrawn_at FROM attachments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if(row.entity==='orden'){const result=await aplicarAccionAdjuntoCaptura(c,config,auth,{orderId:row.entity_id,attachmentId:params.id,contextId:body.context_id,action:'retirar',reason:body.reason,key});return {status:result.status,result:{operation_id:key,attachment_id:params.id,withdrawn:true}};}
      if(!body.reason)throw new ApiError(400,'DATOS_INVALIDOS','reason: el motivo es obligatorio.');
      if (row.withdrawn_at) fail(409, 'ARCHIVO_RETIRADO', 'el archivo ya fue retirado');
      await c.query('UPDATE attachments SET withdrawn_at=clock_timestamp(),withdrawn_by=$3,withdraw_reason=$4 WHERE laboratory_id=$1 AND id=$2',
        [config.labId, params.id, auth.user_id, body.reason]);
      const def = definicion(row.entity);
      await audit(c, config, {actor: auth.user_id, operation: key, module: def.modulo ?? 'archivos', entity: row.entity, entityId: row.entity_id,
        action: 'archivo_retirado', data: {attachment_id: params.id, reason: body.reason}});
      if (def.alCambiar) await def.alCambiar(c, config, {entityId: row.entity_id, actor: auth.user_id, accion: 'retirado', fileName: row.file_name, attachmentId: params.id});
      return {status: 200, result: {operation_id: key, attachment_id: params.id, withdrawn: true}};
    },
  });
}
