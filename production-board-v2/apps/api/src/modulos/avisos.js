import {z} from 'zod';
import {CHAT_NOTICE_VISIBLE_SQL,puedeAbrirAvisosChat} from '../dominio/captura-mensajes.js';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {AVISOS_FIJOS} from '../avisos-catalogo.js';
import {readRoute, commandRoute, receiptFrom, labPermissions, cursorFor, page, AT, ID, atText, isoText, limitParam, cursorParam} from '../comun.js';

// Panel de avisos. Un aviso es visible para quien tiene su permiso de audiencia con alcance laboratorio; la marca de
// lectura es por usuario (puede retirarse para volver a «no leído»). Los avisos los generan los comandos de cada
// módulo con notify() en su misma transacción; no hay correo ni push en este entorno.
// AUD-23 (David, 2026-10-06; 065): un aviso también puede ir dirigido a una persona (audience_user_id). Solo ella lo ve y lo
// marca, con cualquier permiso (no lleva montos); la lista dice cuáles son dirigidos.
// AUD-31 (David, 2026-10-07; 066): un aviso por permiso puede dejar fuera a una persona (audience_except_user_id, p. ej., quien
// pidió la cancelación de nómina que anuncia): no lo ve, no lo cuenta ni lo marca. AUD-48 y AUD-51 (068): también a una segunda
// (audience_except_user_id_2, p. ej., quien eligió la cotización de una solicitud de compra, además de quien la pidió).
// AUD-48: un aviso que ya no pide nada puede quedar como leído para todos sus destinatarios (marcarLeidoParaTodos, comun.js): son
// las mismas marcas por usuario de aquí, y cada quien puede volver a dejarlo «no leído».
// AUD-96 (David, 2026-10-08; 071): ese aviso queda además resuelto (notification_resolutions) y se lista y se cuenta como leído para
// cualquiera que lo vea, también para quien recibió el permiso después de resolverse. Nada se borra. Quien lo deja «no leído» deja su
// marca propia (notification_unread_marks), que se retira al volver a marcarlo leído.
// CAP-12 (2026-11-09): los avisos del paso de aprobación de la clínica (retirado) quedan en la historia y ya no se muestran.
const AVISOS_APROBACION_RETIRADOS_SQL = `n.kind NOT IN('captura.pedido_por_aprobar','captura.pedido_rechazado_clinica')`;
const VISIBLE = `(n.audience_permission=ANY($3::text[]) OR n.audience_user_id=$2) AND n.audience_except_user_id IS DISTINCT FROM $2
  AND n.audience_except_user_id_2 IS DISTINCT FROM $2
 AND(cardinality($3::text[])>0 OR n.kind IN('captura.mensaje_clinica','captura.cambio_clinica','captura.pedido_aceptado','captura.solicitud_cambio_aplicada','captura.solicitud_cambio_rechazada','captura.solicitud_cambio_retirada')) AND ${CHAT_NOTICE_VISIBLE_SQL} AND ${AVISOS_APROBACION_RETIRADOS_SQL}`;
// Leído para el actor ($2): con su marca de lectura, o resuelto sin su marca «no leído».
const LECTURAS = `LEFT JOIN notification_reads r ON (r.laboratory_id,r.notification_id,r.user_id)=(n.laboratory_id,n.id,$2)
      LEFT JOIN notification_resolutions s ON (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)
      LEFT JOIN notification_unread_marks u ON (u.laboratory_id,u.notification_id,u.user_id)=(n.laboratory_id,n.id,$2)`;
const LEIDO = '(r.user_id IS NOT NULL OR (s.notification_id IS NOT NULL AND u.user_id IS NULL))';
const query = z.strictObject({
  // Los módulos con los que notify() emite avisos (y el disparador de destajo de la migración 025).
  tipo: z.enum(['orden', 'produccion', 'calidad', 'logistica', 'inventarios', 'finanzas', 'equipos', 'dentistas', 'nomina', 'destajo', 'sistema']).optional(),
  solo_no_leidos: z.enum(['0', '1']).optional(), cursor: cursorParam, limit: limitParam(100, 30),
});

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  read('/api/v1/avisos', null, async (c, req, auth) => {
    const q = parse(query, req.query ?? {});
    const audiencia = labPermissions(auth);
    if (!audiencia.length&&!await puedeAbrirAvisosChat(c,config,auth)) throw new ApiError(403, 'NO_AUTORIZADO');
    const codec = cursorFor({route: 'avisos', tipo: q.tipo, solo: q.solo_no_leidos});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`SELECT n.id,n.kind,n.severity,n.module,n.title,n.body,n.entity,n.entity_id,${isoText('n.created_at')} AS created_at,
      ${LEIDO} AS read,(n.audience_user_id IS NOT NULL) AS dirigido,${atText('n.created_at')} AS k_at
      FROM notifications n ${LECTURAS}
      WHERE n.laboratory_id=$1 AND ${VISIBLE} AND ($4::text IS NULL OR n.module=$4)
        AND (NOT $5::boolean OR NOT ${LEIDO})
        AND ($6::timestamptz IS NULL OR (n.created_at,n.id)<($6::timestamptz,$7::uuid))
      ORDER BY n.created_at DESC,n.id DESC LIMIT $8`,
      [config.labId, auth.user_id, audiencia, q.tipo ?? null, q.solo_no_leidos === '1', after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const counts = (await c.query(`SELECT count(*)::text AS total,count(*) FILTER (WHERE NOT ${LEIDO})::text AS no_leidos,
      count(*) FILTER (WHERE NOT ${LEIDO} AND n.severity='critica')::text AS criticos
      FROM notifications n ${LECTURAS}
      WHERE n.laboratory_id=$1 AND ${VISIBLE}`, [config.labId, auth.user_id, audiencia])).rows[0];
    return {...page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']), counts};
  });

  // 276 (David, 2026-12-18): avisos fijos sin leer que la persona no ha quitado del recuadro de arriba a la derecha.
  read('/api/v1/avisos/fijos', null, async (c, req, auth) => {
    const audiencia = labPermissions(auth);
    if (!audiencia.length) return {items: []};
    const items = (await c.query(`SELECT n.id,n.kind,n.severity,n.module,n.title,n.body,n.entity,n.entity_id,${isoText('n.created_at')} AS created_at,o.customer_id
      FROM notifications n ${LECTURAS}
      LEFT JOIN orders o ON n.entity='orden' AND (o.laboratory_id,o.id)=(n.laboratory_id,n.entity_id)
      WHERE n.laboratory_id=$1 AND ${VISIBLE} AND n.kind=ANY($4::text[]) AND NOT ${LEIDO}
        AND NOT EXISTS(SELECT 1 FROM notification_pin_dismissals d WHERE (d.laboratory_id,d.notification_id,d.user_id)=(n.laboratory_id,n.id,$2))
      ORDER BY n.created_at DESC,n.id DESC LIMIT 20`, [config.labId, auth.user_id, audiencia, AVISOS_FIJOS])).rows;
    return {items};
  });

  // Quitar el recuadro sin leer el aviso: sigue como no leído en la campana.
  command('/api/v1/avisos/fijos/sin-leer', {
    name: 'quitarAvisoFijo', permissions: null,
    schema: z.strictObject({id: uuid}),
    receipt: receiptFrom({operation_id: z.string(), changed: z.string()}),
    authorize: async ({auth}) => {if (!labPermissions(auth).length) throw new ApiError(403, 'NO_AUTORIZADO');},
    execute: async ({client: c, auth, key, body}) => {
      const audiencia = labPermissions(auth);
      const visible = (await c.query(`SELECT n.id FROM notifications n WHERE n.laboratory_id=$1 AND ${VISIBLE} AND n.kind=ANY($4::text[]) AND n.id=$5`,
        [config.labId, auth.user_id, audiencia, AVISOS_FIJOS, body.id])).rowCount;
      const changed = visible ? (await c.query(`INSERT INTO notification_pin_dismissals(laboratory_id,notification_id,user_id) VALUES($1,$2,$3)
        ON CONFLICT DO NOTHING`, [config.labId, body.id, auth.user_id])).rowCount : 0;
      return {status: 200, result: {operation_id: key, changed: String(changed)}};
    },
  });

  command('/api/v1/avisos/lectura', {
    name: 'marcarAvisosLeidos', permissions: null,
    schema: z.strictObject({ids: z.array(uuid).max(200).optional(), todos: z.boolean().optional(), leido: z.boolean()})
      .refine(v => (v.todos === true) !== Boolean(v.ids?.length), 'indica ids o todos'),
    receipt: receiptFrom({operation_id: z.string(), changed: z.string()}),
    authorize: async ({client:c,auth}) => {if (!labPermissions(auth).length&&!await puedeAbrirAvisosChat(c,config,auth)) throw new ApiError(403, 'NO_AUTORIZADO');},
    execute: async ({client: c, auth, key, body}) => {
      const audiencia = labPermissions(auth);
      // Solo avisos visibles para el actor (por permiso o dirigidos a él, y no excluido de ellos); ids ajenos se ignoran sin revelar
      // su existencia.
      const visibles = (await c.query(`SELECT n.id FROM notifications n WHERE n.laboratory_id=$1 AND ${VISIBLE}
        AND ($4::boolean OR n.id=ANY($5::uuid[]))`, [config.labId, auth.user_id, audiencia, body.todos === true, body.ids ?? []])).rows.map(r => r.id);
      // AUD-96 (071): un aviso resuelto se ve leído sin marca de lectura; dejarlo «no leído» registra la marca propia del actor, y
      // marcarlo leído la retira. «changed» cuenta avisos distintos con alguna marca registrada o retirada.
      const cambiados = new Set();
      const anota = rows => rows.forEach(r => cambiados.add(r.id));
      if (visibles.length && body.leido) {
        anota((await c.query(`INSERT INTO notification_reads(laboratory_id,notification_id,user_id)
          SELECT $1,x,$2 FROM unnest($3::uuid[]) x ON CONFLICT DO NOTHING RETURNING notification_id AS id`, [config.labId, auth.user_id, visibles])).rows);
        anota((await c.query(`DELETE FROM notification_unread_marks WHERE laboratory_id=$1 AND user_id=$2 AND notification_id=ANY($3::uuid[])
          RETURNING notification_id AS id`, [config.labId, auth.user_id, visibles])).rows);
      } else if (visibles.length) {
        anota((await c.query(`DELETE FROM notification_reads WHERE laboratory_id=$1 AND user_id=$2 AND notification_id=ANY($3::uuid[])
          RETURNING notification_id AS id`, [config.labId, auth.user_id, visibles])).rows);
        anota((await c.query(`INSERT INTO notification_unread_marks(laboratory_id,notification_id,user_id)
          SELECT s.laboratory_id,s.notification_id,$2 FROM notification_resolutions s WHERE s.laboratory_id=$1 AND s.notification_id=ANY($3::uuid[])
          ON CONFLICT DO NOTHING RETURNING notification_id AS id`, [config.labId, auth.user_id, visibles])).rows);
      }
      const changed = cambiados.size;
      return {status: 200, result: {operation_id: key, changed: String(changed)}};
    },
  });
}
