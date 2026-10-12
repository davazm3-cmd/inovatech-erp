import {createHash, randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,authFor,csrf} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {commandRunner} from '../commands.js';
import {readRoute,readOnly, commandRoute, receiptFrom, requireAny, labScope, shortText, fail, audit, requireSettings, isoText, preautorizar} from '../comun.js';
import {entidadArchivo, permisosArchivo, TIPOS, extension} from '../dominio/archivos.js';
import {crearAlmacenamientoArchivos} from '../dominio/almacenamiento-archivos.js';

// Archivos adjuntos de cualquier entidad registrada (órdenes, clientes, dentistas, equipos…). Metadatos y contenido en
// PostgreSQL por omisión, o contenido privado externo configurado; subida binaria con metadatos en la consulta y descarga re-autorizada.
// Tope técnico del cuerpo = máximo del esquema de `archivos.politica` (60 MiB, decisión de David del 2026-10-05).
const MAX_BYTES = 62914560;
const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];
const meta = z.strictObject({
  entidad: z.string().regex(/^[a-z_]{1,60}$/), id: uuid,
  nombre: z.string().trim().min(1).max(200).refine(v => !/[\\/]/.test(v) && !v.startsWith('.'), 'nombre inválido'),
  categoria: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional(),
  visibilidad: z.enum(['operacional', 'comercial', 'interna']),
});
const listQuery = z.strictObject({entidad: z.string().regex(/^[a-z_]{1,60}$/), id: uuid, incluir_retirados: z.enum(['0', '1']).optional()});
const receipt = receiptFrom({operation_id: z.string(), attachment_id: z.string(), file_name: z.string(), byte_size: z.string(), sha256: z.string()});
const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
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

  // H-32 (SEG-04): sesión, permiso y CSRF ANTES de leer el cuerpo (gancho onRequest de la ruta): una petición sin sesión
  // o de otro origen recibe 401/403 sin que el servidor reciba ni guarde en memoria hasta 60 MiB. El límite de frecuencia
  // y de tamaño en el borde lo pone el proxy (docs/ERP-PRODUCCION.md §5).
  app.post('/api/v1/archivos', {bodyLimit: MAX_BYTES, onRequest: async req => preautorizar(pool, config, req, () => permisosArchivo('subir'))}, async (req, reply) => {
    const m = parse(meta, req.query ?? {});
    const key = parse(uuid, req.headers['idempotency-key']);
    const content = req.body;
    if (!Buffer.isBuffer(content) || !content.length) throw new ApiError(400, 'DATOS_INVALIDOS', 'El archivo está vacío.');
    const sha256 = createHash('sha256').update(content).digest('hex');
    const authorizeUpload=auth=>{
      requireAny(auth,...definicion(m.entidad).subir);
      if(m.visibilidad==='comercial'&&!verEconomia(auth))throw new ApiError(403,'NO_AUTORIZADO');
    };
    const validar=async c=>{
      const def=definicion(m.entidad);
      if(!(await def.existe(c,config,m.id)))fail(404,'NO_ENCONTRADO','entidad inexistente');
      const politica=(await requireSettings(c,config,'archivos.politica')).payload;
      const ext=extension(m.nombre),tipo=TIPOS[ext],limite=politica.limites_mib?.[ext];
      if(!tipo||!limite)fail(415,'TIPO_NO_ADMITIDO',`extensión .${ext??'?'} no admitida`);
      if(content.length>limite*1048576)fail(413,'ARCHIVO_DEMASIADO_GRANDE',`máximo ${limite} MiB para .${ext}`);
      if(!tipo.firma(content))fail(422,'CONTENIDO_NO_COINCIDE',`el contenido no corresponde a .${ext}`);
      const count=Number((await c.query('SELECT count(*) FROM attachments WHERE laboratory_id=$1 AND entity=$2 AND entity_id=$3 AND withdrawn_at IS NULL',[config.labId,m.entidad,m.id])).rows[0].count);
      if(count>=politica.maximo_por_entidad)fail(409,'LIMITE_ARCHIVOS',`máximo ${politica.maximo_por_entidad} archivos por registro`);
      return {def,tipo};
    };
    let object=null,preparedValidationError=null;
    if(config.almacenamientoArchivos?.provider==='s3'){
      if(!storage)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
      const c=await pool.connect();let necesitaObjeto=true;
      // Las entidades pueden comprobar su estado con FOR SHARE (p. ej. una
      // orden abierta). Esta transacción corta admite esos bloqueos y termina
      // antes de transferir el objeto; la publicación vuelve a validarlos.
      try{await c.query('BEGIN');const auth=await authFor(c,config,req.cookies.innovatech_session);csrf(req,auth,config);
        authorizeUpload(auth);
        // Un replay conserva el resultado terminal sin otra transferencia ni
        // aplicar límites posteriores. commandRunner verifica el hash y autoría.
        necesitaObjeto=!(await c.query('SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,auth.user_id,key])).rowCount;
        if(necesitaObjeto){
          try{await validar(c);}catch(e){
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
      if(necesitaObjeto&&!preparedValidationError)object=await conCancelacion(req,reply,signal=>storage.put({laboratoryId:config.labId,content,sha256,signal}));
    }
    return runCommand({req, reply, name: 'subirArchivo', key, receipt,
      body: {...m, categoria: m.categoria ?? null, byte_size: String(content.length), sha256},
      authorize: async ({auth}) => {
        authorizeUpload(auth);
      },
      execute: async ({client: c, auth, key: op}) => {
        const {def,tipo}=await validar(c);
        // Si la política cambió después del preflight fallido, no publicar en
        // bytea accidentalmente ni transferir a S3 dentro de esta transacción.
        if(preparedValidationError)throw preparedValidationError;
        const id = randomUUID();
        await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [config.labId, id, m.entidad, m.id, m.nombre, tipo.mime, content.length, sha256, m.visibilidad, m.categoria ?? null, auth.user_id, op]);
        if(object)await c.query(`INSERT INTO attachment_objects(laboratory_id,attachment_id,storage_target,object_key,version_id,byte_size,sha256)
          VALUES($1,$2,$3,$4,$5,$6,$7)`,[config.labId,id,object.storage_target,object.object_key,object.version_id,object.byte_size,object.sha256]);
        else await c.query('INSERT INTO attachment_contents(laboratory_id,attachment_id,content) VALUES($1,$2,$3)', [config.labId, id, content]);
        await audit(c, config, {actor: auth.user_id, operation: op, module: def.modulo ?? 'archivos', entity: m.entidad, entityId: m.id,
          action: 'archivo_subido', data: {attachment_id: id, file_name: m.nombre, byte_size: String(content.length), visibility: m.visibilidad}});
        if (def.alCambiar) await def.alCambiar(c, config, {entityId: m.id, actor: auth.user_id, accion: 'subido', fileName: m.nombre, attachmentId: id});
        return {status: 201, result: {operation_id: op, attachment_id: id, file_name: m.nombre, byte_size: String(content.length), sha256}};
      },
    });
  });

  read('/api/v1/archivos', null, async (c, req, auth) => {
    requireAny(auth, ...permisosArchivo('leer'));
    const q = parse(listQuery, req.query ?? {});
    requireAny(auth, ...definicion(q.entidad).leer);
    const rows = (await c.query(`SELECT a.id,a.file_name,a.media_type,a.byte_size::text AS byte_size,a.sha256,a.visibility,a.category,
      ${isoText('a.uploaded_at')} AS uploaded_at,u.display_name AS uploaded_by,${isoText('a.withdrawn_at')} AS withdrawn_at,a.withdraw_reason
      FROM attachments a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.uploaded_by)
      WHERE a.laboratory_id=$1 AND a.entity=$2 AND a.entity_id=$3 AND ($4::boolean OR a.withdrawn_at IS NULL)
        AND ($5::boolean OR a.visibility<>'comercial')
      ORDER BY a.uploaded_at DESC LIMIT 200`, [config.labId, q.entidad, q.id, q.incluir_retirados === '1', verEconomia(auth)])).rows;
    return {items: rows};
  });

  app.get('/api/v1/archivos/:id/contenido',async(req,reply)=>{
    const prepared=await readOnly(pool,async c=>{
    const auth=await authFor(c,config,req.cookies.innovatech_session);
    requireAny(auth, ...permisosArchivo('leer'));
    const id = parse(uuid, req.params.id);
    const row = (await c.query(`SELECT a.entity,a.file_name,a.media_type,a.visibility,a.withdrawn_at,a.byte_size::text,a.sha256 FROM attachments a
      WHERE a.laboratory_id=$1 AND a.id=$2`, [config.labId, id])).rows[0];
    // Sin permiso sobre la entidad dueña, igual que si no existiera: no se revela su existencia.
    if (!row || !definicion(row.entity).leer.some(p => labScope(auth, p))) throw new ApiError(404, 'NO_ENCONTRADO');
    if (row.visibility === 'comercial' && !verEconomia(auth)) throw new ApiError(404, 'NO_ENCONTRADO');
    if (row.withdrawn_at) throw new ApiError(410, 'ARCHIVO_RETIRADO');
    const locator=(await c.query('SELECT * FROM attachment_objects WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows[0];
    const content=locator?null:(await c.query('SELECT content FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows[0]?.content;
    return {row,locator,content};
    });
    // El backend externo no retiene una conexión ni una instantánea PostgreSQL.
    const {row,locator}=prepared;let {content}=prepared;
    if(locator){
      if(locator.sha256!==row.sha256||String(locator.byte_size)!==row.byte_size)throw new ApiError(503,'INTEGRIDAD_ARCHIVO');
      if(!storage)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
      content=await conCancelacion(req,reply,signal=>storage.get(locator,{signal}));
    }else{
      if(!content)throw new ApiError(503,'ALMACENAMIENTO_NO_DISPONIBLE');
    }
    if(!Buffer.isBuffer(content)||String(content.length)!==row.byte_size||createHash('sha256').update(content).digest('hex')!==row.sha256)throw new ApiError(503,'INTEGRIDAD_ARCHIVO');
    const inline = req.query?.ver === '1' && SAFE_INLINE.has(row.media_type);
    reply.header('Content-Type', SAFE_INLINE.has(row.media_type) ? row.media_type : 'application/octet-stream')
      .header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`)
      .header('Content-Security-Policy', "default-src 'none'; sandbox; frame-ancestors 'none'");
    return reply.send(content);
  });

  command('/api/v1/archivos/:id/retiro', {
    name: 'retirarArchivo', params: z.strictObject({id: uuid}), permissions: () => permisosArchivo('retirar'),
    schema: z.strictObject({reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), attachment_id: z.string(), withdrawn: z.boolean()}),
    authorize: async ({client: c, auth, params}) => {
      const row = (await c.query('SELECT entity,visibility FROM attachments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      const def = row && definicion(row.entity);
      if (def?.retirar.some(p => labScope(auth, p))) return;
      // Quien puede leer el archivo ya sabe que existe: 403. Quien no, recibe 404 como si no existiera (ERP-DISENO §3).
      const loLee = def?.leer.some(p => labScope(auth, p)) && (row.visibility !== 'comercial' || verEconomia(auth));
      throw loLee ? new ApiError(403, 'NO_AUTORIZADO') : new ApiError(404, 'NO_ENCONTRADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const row = (await c.query('SELECT entity,entity_id,file_name,withdrawn_at FROM attachments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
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
