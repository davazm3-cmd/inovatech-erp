import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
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
const VISIBLE = `(n.audience_permission=ANY($3::text[]) OR n.audience_user_id=$2) AND n.audience_except_user_id IS DISTINCT FROM $2
  AND n.audience_except_user_id_2 IS DISTINCT FROM $2`;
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
    if (!audiencia.length) throw new ApiError(403, 'NO_AUTORIZADO');
    const codec = cursorFor({route: 'avisos', tipo: q.tipo, solo: q.solo_no_leidos});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`SELECT n.id,n.kind,n.severity,n.module,n.title,n.body,n.entity,n.entity_id,${isoText('n.created_at')} AS created_at,
      (r.user_id IS NOT NULL) AS read,(n.audience_user_id IS NOT NULL) AS dirigido,${atText('n.created_at')} AS k_at
      FROM notifications n LEFT JOIN notification_reads r ON (r.laboratory_id,r.notification_id,r.user_id)=(n.laboratory_id,n.id,$2)
      WHERE n.laboratory_id=$1 AND ${VISIBLE} AND ($4::text IS NULL OR n.module=$4)
        AND (NOT $5::boolean OR r.user_id IS NULL)
        AND ($6::timestamptz IS NULL OR (n.created_at,n.id)<($6::timestamptz,$7::uuid))
      ORDER BY n.created_at DESC,n.id DESC LIMIT $8`,
      [config.labId, auth.user_id, audiencia, q.tipo ?? null, q.solo_no_leidos === '1', after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const counts = (await c.query(`SELECT count(*)::text AS total,count(*) FILTER (WHERE r.user_id IS NULL)::text AS no_leidos,
      count(*) FILTER (WHERE r.user_id IS NULL AND n.severity='critica')::text AS criticos
      FROM notifications n LEFT JOIN notification_reads r ON (r.laboratory_id,r.notification_id,r.user_id)=(n.laboratory_id,n.id,$2)
      WHERE n.laboratory_id=$1 AND ${VISIBLE}`, [config.labId, auth.user_id, audiencia])).rows[0];
    return {...page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']), counts};
  });

  command('/api/v1/avisos/lectura', {
    name: 'marcarAvisosLeidos', permissions: null,
    schema: z.strictObject({ids: z.array(uuid).max(200).optional(), todos: z.boolean().optional(), leido: z.boolean()})
      .refine(v => (v.todos === true) !== Boolean(v.ids?.length), 'indique ids o todos'),
    receipt: receiptFrom({operation_id: z.string(), changed: z.string()}),
    authorize: async ({auth}) => {if (!labPermissions(auth).length) throw new ApiError(403, 'NO_AUTORIZADO');},
    execute: async ({client: c, auth, key, body}) => {
      const audiencia = labPermissions(auth);
      // Solo avisos visibles para el actor (por permiso o dirigidos a él, y no excluido de ellos); ids ajenos se ignoran sin revelar
      // su existencia.
      const visibles = (await c.query(`SELECT n.id FROM notifications n WHERE n.laboratory_id=$1 AND ${VISIBLE}
        AND ($4::boolean OR n.id=ANY($5::uuid[]))`, [config.labId, auth.user_id, audiencia, body.todos === true, body.ids ?? []])).rows.map(r => r.id);
      let changed = 0;
      if (body.leido) {
        if (visibles.length) changed = (await c.query(`INSERT INTO notification_reads(laboratory_id,notification_id,user_id)
          SELECT $1,x,$2 FROM unnest($3::uuid[]) x ON CONFLICT DO NOTHING`, [config.labId, auth.user_id, visibles])).rowCount;
      } else if (visibles.length) {
        changed = (await c.query('DELETE FROM notification_reads WHERE laboratory_id=$1 AND user_id=$2 AND notification_id=ANY($3::uuid[])',
          [config.labId, auth.user_id, visibles])).rowCount;
      }
      return {status: 200, result: {operation_id: key, changed: String(changed)}};
    },
  });
}
