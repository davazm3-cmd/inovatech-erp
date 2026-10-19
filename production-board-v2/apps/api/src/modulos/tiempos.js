import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, fail, audit, currentSettings, guarded} from '../comun.js';
import {UNIDADES_TIEMPO, minutosDe} from '../../../../shared/flujo/tiempos.js';
import {leerTiempos, tiemposDePaso, tiempoDeRuta} from '../dominio/tiempos.js';

// Tiempos de producción por paso y por producto (Configuración → Tiempos de producción; decisión de David del 2026-10-18,
// docs/ERP-TIEMPOS-PRODUCCION-PLAN.md). Un juego de tiempos es de una ruta o de una ruta y un producto; cada paso se
// identifica por node_code. Guardar reemplaza el juego completo y no versiona la ruta: vale para las UP en curso.
//  - Lectura: produccion.leer o configuracion.leer. Escritura: produccion.configurar, por commandRoute.
//  - Concurrencia optimista por juego: revisión '0' si aún no existe. Sin juego, la ruta muestra los minutos de sus pasos.
const LEER = ['produccion.leer', 'configuracion.leer'];
const CONFIGURAR = ['produccion.configurar'];
const MODULO = 'produccion';

// Dos primeros guardados simultáneos del mismo juego: el segundo choca con el índice único y se trata como revisión vencida.
const conGuardas = fn => guarded({production_time_sets_unico: [409, 'REVISION_CAMBIO', 'los tiempos cambiaron; recargue antes de guardar']}, fn);

const valor = z.union([z.number(), z.string().max(20)]).nullable().optional();
const pasoSchema = z.strictObject({
  node_code: z.string().max(60),
  min_value: valor, min_unit: z.enum(UNIDADES_TIEMPO).nullable().optional(),
  max_value: valor, max_unit: z.enum(UNIDADES_TIEMPO).nullable().optional(),
  depends: z.boolean().optional().default(false),
  note: z.string().max(1000).nullable().optional(),
});

// Número positivo con hasta dos decimales y tope de 100 000 (el de la columna).
function numero(v, campo) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n > 100000 || Math.round(n * 100) !== n * 100) {
    fail(422, 'TIEMPO_INVALIDO', `${campo}: escriba un número mayor que cero, con hasta dos decimales`);
  }
  return n;
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  const lab = config.labId;

  // Líneas, rutas con los pasos de su versión vigente (publicada o, si no hay, el borrador), productos que proponen
  // cada ruta y los juegos de tiempos guardados. La jornada (produccion.plazos) convierte «día» en minutos.
  read('/api/v1/produccion/tiempos', LEER, async (c, req, auth) => {
    const lines = (await c.query('SELECT id,code,label,active FROM production_lines WHERE laboratory_id=$1 ORDER BY label', [lab])).rows;
    const routes = (await c.query(`SELECT r.id,r.code,r.name,r.variant,r.active,r.line_id,
      coalesce((SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada'),
        (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='borrador')) AS version,
      (SELECT v.status FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') AS published
      FROM production_routes r WHERE r.laboratory_id=$1 ORDER BY r.code`, [lab])).rows;
    const nodes = (await c.query(`SELECT n.route_id,n.version,n.ordinal,n.node_code,n.label,n.estimated_minutes,s.label AS station_label,s.kind AS station_kind
      FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE n.laboratory_id=$1 ORDER BY n.route_id,n.version,n.ordinal`, [lab])).rows;
    const items = (await c.query(`SELECT x.route_id,ci.id AS catalog_item_id,cv.display_name FROM catalog_item_routing x
      JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(x.laboratory_id,x.catalog_item_id)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      WHERE x.laboratory_id=$1 ORDER BY cv.display_name`, [lab])).rows;
    const tiempos = await leerTiempos(c, lab);
    const vacio = {revision: '0', steps: {}};
    const plazos = (await currentSettings(c, config, 'produccion.plazos'))?.payload ?? null;
    return {
      jornada_horas: plazos?.jornada_horas ?? null,
      lines,
      routes: routes.map(r => {
        const pasos = nodes.filter(n => n.route_id === r.id && n.version === r.version);
        const juego = tiempos.rutas[r.id];
        const steps = Object.fromEntries(pasos.map(n => [n.node_code, tiempoDeRuta(juego, n)]).filter(([, t]) => t));
        return {...r, published: r.published !== null,
          nodes: pasos.map(({route_id, version, estimated_minutes, ...n}) => n),
          times: {revision: juego?.revision ?? '0', saved: !!juego, steps},
          products: items.filter(i => i.route_id === r.id).map(i => ({catalog_item_id: i.catalog_item_id, display_name: i.display_name,
            times: tiempos.productos[r.id]?.[i.catalog_item_id] ?? vacio}))};
      }),
      puede_editar: labScope(auth, 'produccion.configurar'),
    };
  });

  // Guardar el juego de tiempos de una ruta (sin catalog_item_id) o de un producto en esa ruta. `steps` es el juego
  // completo: un paso que no viene (o viene sin números y sin «depende») queda sin dato.
  command('/api/v1/produccion/tiempos/rutas/:id', {
    name: 'guardarTiemposProduccion', params: z.strictObject({id: uuid}), permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, catalog_item_id: uuid.nullable().optional().default(null), steps: z.array(pasoSchema).max(200)}),
    receipt: receiptFrom({operation_id: z.string(), route_id: z.string(), catalog_item_id: z.string().nullable(), revision: z.string(), steps: z.string()}),
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const route = (await c.query('SELECT id,code FROM production_routes WHERE laboratory_id=$1 AND id=$2 FOR SHARE', [lab, params.id])).rows[0];
      if (!route) fail(404, 'NO_ENCONTRADO', 'la ruta no existe');
      const item = body.catalog_item_id;
      let producto = null;
      if (item) {
        producto = (await c.query(`SELECT cv.display_name FROM catalog_item_routing x
          JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id)=(x.laboratory_id,x.catalog_item_id)
          JOIN catalog_items ci ON (ci.laboratory_id,ci.id,ci.current_version)=(cv.laboratory_id,cv.item_id,cv.version)
          WHERE x.laboratory_id=$1 AND x.catalog_item_id=$2 AND x.route_id=$3`, [lab, item, route.id])).rows[0];
        if (!producto) fail(422, 'PRODUCTO_SIN_RUTA', `el producto no tiene asignada la ruta ${route.code} en el ruteo del catálogo`);
      }
      // Códigos de paso válidos: los de cualquier versión de la ruta (el juego vale para todas).
      const codigos = new Set((await c.query('SELECT DISTINCT node_code FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2', [lab, route.id])).rows.map(r => r.node_code));
      const jornada = (await currentSettings(c, config, 'produccion.plazos'))?.payload?.jornada_horas ?? null;
      const vistos = new Set();
      const pasos = [];
      for (const p of body.steps) {
        const code = String(p.node_code).trim();
        if (!codigos.has(code)) fail(422, 'PASO_INEXISTENTE', `el paso «${code}» no es de la ruta ${route.code}`);
        if (vistos.has(code)) fail(422, 'PASO_REPETIDO', `el paso «${code}» viene repetido`);
        vistos.add(code);
        const min = numero(p.min_value, `paso «${code}», mínimo`), max = numero(p.max_value, `paso «${code}», máximo`);
        if (min !== null && !p.min_unit) fail(422, 'TIEMPO_INVALIDO', `paso «${code}»: elija la unidad del mínimo`);
        if (max !== null && !p.max_unit) fail(422, 'TIEMPO_INVALIDO', `paso «${code}»: elija la unidad del máximo`);
        const nota = p.note === null || p.note === undefined ? null : String(p.note).trim() || null;
        if (nota && nota.length > 200) fail(422, 'TIEMPO_INVALIDO', `paso «${code}»: la nota admite hasta 200 caracteres`);
        if (min !== null && max !== null) {
          const a = minutosDe(min, p.min_unit, jornada), b = minutosDe(max, p.max_unit, jornada);
          if (a !== null && b !== null && a > b) fail(422, 'RANGO_INVALIDO', `paso «${code}»: el mínimo es mayor que el máximo`);
        }
        if (min === null && max === null && !p.depends) continue;
        pasos.push({code, min, min_unit: min === null ? null : p.min_unit, max, max_unit: max === null ? null : p.max_unit, depends: !!p.depends, note: nota});
      }
      let set = (await c.query(`SELECT id,revision::text AS revision FROM production_time_sets WHERE laboratory_id=$1 AND route_id=$2 AND catalog_item_id IS NOT DISTINCT FROM $3 FOR UPDATE`,
        [lab, route.id, item])).rows[0];
      const vigente = set?.revision ?? '0';
      if (vigente !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `los tiempos cambiaron (revisión vigente ${vigente}); recargue antes de guardar`);
      const anteriores = set ? await tiemposDePaso(c, lab, set.id) : [];
      let rev;
      if (set) {
        rev = (await c.query(`UPDATE production_time_sets SET revision=revision+1,updated_by=$3,operation_id=$4,updated_at=clock_timestamp()
          WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision`, [lab, set.id, auth.user_id, key])).rows[0].revision;
        await c.query('DELETE FROM production_step_times WHERE laboratory_id=$1 AND set_id=$2', [lab, set.id]);
      } else {
        set = {id: randomUUID()};
        rev = (await c.query(`INSERT INTO production_time_sets(laboratory_id,id,route_id,catalog_item_id,updated_by,operation_id) VALUES($1,$2,$3,$4,$5,$6)
          RETURNING revision::text AS revision`, [lab, set.id, route.id, item, auth.user_id, key])).rows[0].revision;
      }
      for (const p of pasos) {
        await c.query(`INSERT INTO production_step_times(laboratory_id,set_id,node_code,min_value,min_unit,max_value,max_unit,depends,note)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [lab, set.id, p.code, p.min, p.min_unit, p.max, p.max_unit, p.depends, p.note]);
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'tiempos_guardados',
        data: {code: route.code, producto: producto?.display_name ?? null, antes: anteriores, despues: pasos.map(p => ({node_code: p.code, min_value: p.min, min_unit: p.min_unit,
          max_value: p.max, max_unit: p.max_unit, depends: p.depends, note: p.note}))}});
      return {status: 200, result: {operation_id: key, route_id: route.id, catalog_item_id: item, revision: rev, steps: String(pasos.length)}};
    }),
  });
}
