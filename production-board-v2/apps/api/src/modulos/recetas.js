import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, fail, audit, isoText, revision, shortText, optionalText, positiveQuantity, mapDbError} from '../comun.js';
import {CRITICAL_CATEGORIES} from '../effective-demand.js';

// D9 (David, 2026-10-04; migración 047): recetas editables y versionadas a cargo de Producción (produccion.recetas); Almacén y
// quien lee Producción las consultan. Cada orden conserva la receta con la que se envió (la demanda se congela en
// orden_enviada). D7: una línea puede declarar su rendimiento (piezas por unidad de existencia, p. ej. coronas por disco); su
// cantidad por pieza es 1 ÷ rendimiento y la demanda del trabajo, cantidad del trabajo ÷ rendimiento. El rendimiento lo da el
// laboratorio. Cada versión declara su origen: sintética, referencia investigada (por confirmar) o del laboratorio.
const LEER = ['produccion.leer', 'inventario.leer'];
const EDITAR = ['produccion.recetas'];
const ORIGEN = {sintetica: 'Ejemplo sintético', referencia: 'Referencia investigada (por confirmar con el laboratorio)', laboratorio: 'Laboratorio'};
const itemParam = z.strictObject({id: uuid});
const linea = z.strictObject({sku_id: uuid, quantity: positiveQuantity.nullable().optional().default(null),
  yield_pieces: positiveQuantity.nullable().optional().default(null), route_node: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/).nullable().optional().default(null),
  note: optionalText(500)}).refine(l => (l.quantity === null) !== (l.yield_pieces === null), 'cada línea lleva cantidad por pieza o rendimiento, no ambos');

async function variante(c, config, id) {
  const v = (await c.query(`SELECT ci.id,ci.category,cv.version::text AS catalog_item_version,cv.display_name AS name,cv.unit,rc.current_recipe_version::text AS recipe_version,
      rt.code AS route_code,rt.id AS route_id
    FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    LEFT JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
    LEFT JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(ci.laboratory_id,ci.id)
    LEFT JOIN production_routes rt ON (rt.laboratory_id,rt.id)=(r.laboratory_id,r.route_id)
    WHERE ci.laboratory_id=$1 AND ci.id=$2`, [config.labId, id])).rows[0];
  if (!v) throw new ApiError(404, 'NO_ENCONTRADO');
  return v;
}
// AUD-16 (David, 2026-10-06; H-91): en el rendimiento manda la receta (D7); el de la ficha del artículo es el valor sugerido al crear
// la línea. Cada línea trae el de la ficha para que la pantalla lo sugiera y avise, sin bloquear, si difieren.
const lineasSql = `SELECT l.line,l.sku_id,s.code AS sku_code,s.display_name AS sku_name,l.unit,l.quantity::text AS quantity,l.yield_pieces::text AS yield_pieces,
    l.route_node,l.note,sp.category_code,sp.yield_per_unit::text AS yield_per_unit_ficha,
    (l.yield_pieces IS NOT NULL AND sp.yield_per_unit IS NOT NULL AND l.yield_pieces<>sp.yield_per_unit) AS rendimiento_difiere
  FROM recipe_lines l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
  LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(l.laboratory_id,l.sku_id)
  WHERE l.laboratory_id=$1 AND l.catalog_item_id=$2 AND l.catalog_item_version=$3 AND l.recipe_version=$4 ORDER BY l.line`;

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  read('/api/v1/produccion/recetas', LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT ci.id,ci.category,cv.display_name AS name,cv.unit,rc.current_recipe_version::text AS recipe_version,v.source,
        ${isoText('v.created_at')} AS updated_at,u.display_name AS updated_by,
        (SELECT count(*)::int FROM recipe_lines l WHERE (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
          =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)) AS lines,
        (SELECT count(*)::int FROM recipe_lines l WHERE (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
          =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version) AND l.yield_pieces IS NOT NULL) AS lines_with_yield
      FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      LEFT JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
      LEFT JOIN recipe_versions v ON (v.laboratory_id,v.catalog_item_id,v.catalog_item_version,v.recipe_version)
        =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
      LEFT JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.created_by)
      WHERE ci.laboratory_id=$1 AND cv.enabled ORDER BY ci.category,cv.display_name`, [config.labId])).rows;
    return {can_edit: EDITAR.some(p => auth.grants.some(g => g.permission === p && g.scope === 'laboratorio')),
      items: items.map(x => ({...x, critical: CRITICAL_CATEGORIES.has(x.category), source_label: x.source ? ORIGEN[x.source] : null}))};
  });

  read('/api/v1/produccion/recetas/:id', LEER, async (c, req, auth) => {
    const {id} = parse(itemParam, req.params);
    const v = await variante(c, config, id);
    const lines = v.recipe_version ? (await c.query(lineasSql, [config.labId, id, v.catalog_item_version, v.recipe_version])).rows : [];
    const versions = (await c.query(`SELECT v.recipe_version::text AS version,v.source,v.reason,v.notes,u.display_name AS created_by,${isoText('v.created_at')} AS created_at,
        (SELECT count(*)::int FROM recipe_lines l WHERE (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
          =(v.laboratory_id,v.catalog_item_id,v.catalog_item_version,v.recipe_version)) AS lines
      FROM recipe_versions v LEFT JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.created_by)
      WHERE v.laboratory_id=$1 AND v.catalog_item_id=$2 AND v.catalog_item_version=$3 ORDER BY v.recipe_version DESC`, [config.labId, id, v.catalog_item_version])).rows;
    const nodes = v.route_id ? (await c.query(`SELECT n.node_code AS code,n.label FROM route_versions rv JOIN route_nodes n
        ON (n.laboratory_id,n.route_id,n.version)=(rv.laboratory_id,rv.route_id,rv.version)
      WHERE rv.laboratory_id=$1 AND rv.route_id=$2 AND rv.status='publicada' ORDER BY n.ordinal`, [config.labId, v.route_id])).rows : [];
    return {id: v.id, category: v.category, critical: CRITICAL_CATEGORIES.has(v.category), name: v.name, unit: v.unit, catalog_item_version: v.catalog_item_version,
      recipe_version: v.recipe_version ?? '0', route_code: v.route_code, nodes, lines,
      versions: versions.map(x => ({...x, source_label: ORIGEN[x.source]})),
      can_edit: EDITAR.some(p => auth.grants.some(g => g.permission === p && g.scope === 'laboratorio'))};
  });

  command('/api/v1/produccion/recetas/:id', {
    name: 'publicarReceta', permissions: EDITAR, params: itemParam,
    schema: z.strictObject({expected_version: revision, reason: shortText(500), notes: optionalText(2000), lines: z.array(linea).max(60)})
      .refine(b => new Set(b.lines.map(l => l.sku_id)).size === b.lines.length, 'un artículo aparece dos veces en la receta'),
    receipt: receiptFrom({operation_id: z.string(), catalog_item_id: z.string(), recipe_version: z.string(), lines: z.number(),
      yield_warnings: z.array(z.object({sku_code: z.string(), yield_pieces: z.string(), yield_per_unit: z.string()}))}),
    execute: async ({client: c, auth, key, params, body}) => {
      const v = await variante(c, config, params.id);
      if (CRITICAL_CATEGORIES.has(v.category) && !body.lines.length) fail(422, 'RECETA_VACIA', `una variante de ${v.category} necesita al menos un material en su receta`);
      let nueva;
      try {
        nueva = (await c.query('SELECT public.publish_recipe_version($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)::text AS v',
          [config.labId, v.id, v.catalog_item_version, body.expected_version, auth.user_id, key, body.reason, body.notes, JSON.stringify(body.lines)])).rows[0].v;
      } catch (e) {
        const m = String(e?.message ?? '');
        if (m.startsWith('RECETA_CAMBIO')) fail(409, 'RECETA_CAMBIO', m.replace(/^RECETA_CAMBIO: /, ''));
        if (m.startsWith('RECETA_INVALIDA')) fail(422, 'RECETA_INVALIDA', m.replace(/^RECETA_INVALIDA: /, ''));
        throw mapDbError(e, {});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'receta', entityId: v.id, action: 'receta_publicada',
        data: {variante: v.name, catalog_item_version: v.catalog_item_version, recipe_version: nueva, previous: v.recipe_version ?? '0', lines: body.lines.length,
          reason: body.reason}});
      // AUD-16: aviso sin bloqueo de las líneas cuyo rendimiento difiere del de la ficha del artículo.
      const avisos = (await c.query(`SELECT s.code AS sku_code,l.yield_pieces::text AS yield_pieces,sp.yield_per_unit::text AS yield_per_unit FROM recipe_lines l
        JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(l.laboratory_id,l.sku_id)
        WHERE l.laboratory_id=$1 AND l.catalog_item_id=$2 AND l.catalog_item_version=$3 AND l.recipe_version=$4::bigint AND l.yield_pieces<>sp.yield_per_unit ORDER BY l.line`,
      [config.labId, v.id, v.catalog_item_version, nueva])).rows;
      return {status: 201, result: {operation_id: key, catalog_item_id: v.id, recipe_version: nueva, lines: body.lines.length, yield_warnings: avisos}};
    },
  });
}
