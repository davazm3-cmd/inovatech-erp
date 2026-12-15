import {almacenPredeterminado} from '../../almacen.js';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, isoText, labScope, positiveQuantity, quantity} from '../../comun.js';
import {MODULO, LEER, COSTOS, verCostos, fechaLaboratorio, funcionControlada, codigoCatalogo, existeActivo, almacenActivo, folio, ocultosPorConteo,
  POSICIONES_SQL, PARTES_SQL, ESTADOS} from '../../dominio/inventarios.js';
import {reordenSql} from './abastecimiento-sql.js';

// Datos maestros del inventario: almacenes (con su perfil y ubicaciones) y artículos (SKU con su perfil).
// warehouses y skus siguen protegidos: el alta, la edición del nombre y la (des)activación pasan por las funciones
// controladas de 026. El perfil (tipo, sede, dirección; categoría, presentación, costo de referencia…) es editable con
// revisión optimista: expected_revision es la revisión del perfil ('0' si el registro aún no tiene perfil).
const idParam = z.strictObject({id: uuid});
const LEER_ALMACENES = ['inventario.leer', 'configuracion.leer'];
const CONFIGURAR_ALMACENES = ['inventario.configurar', 'configuracion.gestionar'];
const CONFIGURAR = ['inventario.configurar'];
const KINDS = ['materiales', 'produccion', 'salida', 'cuarentena', 'otro'];
const PHOTOS = ['zirconio', 'aleacion', 'porcelana', 'resina', 'tornillo', 'disco', 'colorante', 'fresa', 'cabezal', 'yeso', 'default'];
const codigo = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const codigoCorto = z.string().trim().min(1).max(30).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
const catCode = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);

const almacenReceipt = receiptFrom({operation_id: z.string(), warehouse_id: z.string(), warehouse_code: z.string(), active: z.boolean(), revision: z.string(), created: z.boolean()});
const ubicacionReceipt = receiptFrom({operation_id: z.string(), location_id: z.string(), warehouse_id: z.string(), location_code: z.string(), revision: z.string()});
const articuloReceipt = receiptFrom({operation_id: z.string(), sku_id: z.string(), sku_code: z.string(), active: z.boolean(), revision: z.string(), created: z.boolean()});

const almacenPerfil = {kind: z.enum(KINDS), site_id: uuid.nullable().optional().default(null), address: optionalText(300), description: optionalText(500)};

async function validarSede(c, config, siteId) {
  if (!siteId) return;
  const s = (await c.query('SELECT active FROM sites WHERE laboratory_id=$1 AND id=$2', [config.labId, siteId])).rows[0];
  if (!s) fail(422, 'DATOS_INVALIDOS', 'sede inexistente');
  if (!s.active) fail(409, 'REFERENCIA_INACTIVA', 'sede inactiva');
}

const ALMACENES_SQL = `SELECT w.id,w.code,w.display_name AS name,w.active,wp.kind,wp.site_id,si.display_name AS site_name,wp.address,wp.description,
  coalesce(wp.revision,0)::text AS revision,${isoText('wp.updated_at')} AS updated_at,w.is_default,
  (SELECT count(*) FROM stock_balances b WHERE b.laboratory_id=w.laboratory_id AND b.warehouse_id=w.id AND b.on_hand>0)::int AS positions,
  (SELECT count(DISTINCT b.sku_id) FROM stock_balances b WHERE b.laboratory_id=w.laboratory_id AND b.warehouse_id=w.id AND b.on_hand>0)::int AS skus,
  (SELECT count(*) FROM stock_reservations r WHERE r.laboratory_id=w.laboratory_id AND r.warehouse_id=w.id AND r.status IN ('reservada','faltante'))::int AS open_reservations,
  (SELECT count(*) FROM inventory_locations l WHERE l.laboratory_id=w.laboratory_id AND l.warehouse_id=w.id AND l.active)::int AS locations
 FROM warehouses w LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(wp.laboratory_id,wp.site_id)`;

export function registrarMaestros({read, command, config}) {
  // ── Almacenes (contrato para Configuración → Almacenes) ──────────────────────────────────────────────────────────
  read('/api/v1/inventario/almacenes', LEER_ALMACENES, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['activos', 'inactivos', 'todos']).optional().default('todos')}), req.query ?? {});
    const items = (await c.query(`${ALMACENES_SQL} WHERE w.laboratory_id=$1 AND ($2='todos' OR ($2='activos')=w.active) ORDER BY w.active DESC,w.code`,
      [config.labId, q.estado])).rows;
    return {items, kinds: KINDS};
  });

  read('/api/v1/inventario/almacenes/:id', LEER_ALMACENES, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const w = (await c.query(`${ALMACENES_SQL} WHERE w.laboratory_id=$1 AND w.id=$2`, [config.labId, id])).rows[0];
    if (!w) throw new ApiError(404, 'NO_ENCONTRADO');
    w.locations_list = (await c.query(`SELECT id,code,label,active,revision::text AS revision FROM inventory_locations WHERE laboratory_id=$1 AND warehouse_id=$2
      ORDER BY active DESC,code`, [config.labId, id])).rows;
    return w;
  });

  command('/api/v1/inventario/almacenes', {
    name: 'guardarAlmacen', permissions: CONFIGURAR_ALMACENES,
    schema: z.strictObject({code: codigo, name: shortText(120), active: z.boolean().optional().default(true), ...almacenPerfil}),
    receipt: almacenReceipt,
    execute: async ({client: c, auth, key, body}) => {
      await validarSede(c, config, body.site_id);
      const id = randomUUID();
      await funcionControlada(c, 'SELECT * FROM inventory_save_warehouse($1,$2,$3,$4,$5,$6)', [auth.user_id, key, id, body.code, body.name, body.active]);
      await c.query('INSERT INTO inventory_warehouse_profiles(laboratory_id,warehouse_id,kind,site_id,address,description) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, id, body.kind, body.site_id, body.address, body.description]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'almacen', entityId: id, action: 'almacen_creado',
        data: {code: body.code, kind: body.kind, active: body.active}});
      return {status: 201, result: {operation_id: key, warehouse_id: id, warehouse_code: body.code, active: body.active, revision: '1', created: true}};
    },
  });

  command('/api/v1/inventario/almacenes/:id', {
    name: 'guardarAlmacen', params: idParam, permissions: CONFIGURAR_ALMACENES,
    schema: z.strictObject({expected_revision: revision, name: shortText(120), ...almacenPerfil}),
    receipt: almacenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const w = (await c.query('SELECT code,active FROM warehouses WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!w) fail(404, 'NO_ENCONTRADO');
      const p = (await c.query('SELECT revision::text AS revision FROM inventory_warehouse_profiles WHERE laboratory_id=$1 AND warehouse_id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      const actual = p?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el almacén cambió (revisión vigente ${actual})`);
      await validarSede(c, config, body.site_id);
      await funcionControlada(c, 'SELECT * FROM inventory_save_warehouse($1,$2,$3,NULL,$4,$5)', [auth.user_id, key, params.id, body.name, w.active]);
      let rev;
      if (p) {
        rev = (await c.query(`UPDATE inventory_warehouse_profiles SET kind=$3,site_id=$4,address=$5,description=$6,revision=revision+1,updated_at=clock_timestamp()
          WHERE laboratory_id=$1 AND warehouse_id=$2 RETURNING revision::text AS r`, [config.labId, params.id, body.kind, body.site_id, body.address, body.description])).rows[0].r;
      } else {
        rev = (await c.query(`INSERT INTO inventory_warehouse_profiles(laboratory_id,warehouse_id,kind,site_id,address,description) VALUES($1,$2,$3,$4,$5,$6)
          RETURNING revision::text AS r`, [config.labId, params.id, body.kind, body.site_id, body.address, body.description])).rows[0].r;
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'almacen', entityId: params.id, action: 'almacen_editado',
        data: {code: w.code, kind: body.kind, revision: rev}});
      return {status: 200, result: {operation_id: key, warehouse_id: params.id, warehouse_code: w.code, active: w.active, revision: rev, created: false}};
    },
  });

  command('/api/v1/inventario/almacenes/:id/estado', {
    name: 'cambiarEstadoAlmacen', params: idParam, permissions: CONFIGURAR_ALMACENES,
    schema: z.strictObject({expected_revision: revision, active: z.boolean(), reason: shortText(500)}),
    receipt: almacenReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const w = (await c.query('SELECT code,display_name,active,is_default FROM warehouses WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!w) fail(404, 'NO_ENCONTRADO');
      const p = (await c.query('SELECT kind,revision::text AS revision FROM inventory_warehouse_profiles WHERE laboratory_id=$1 AND warehouse_id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      const actual = p?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el almacén cambió (revisión vigente ${actual})`);
      if (!body.active && w.is_default) {
        fail(409, 'ALMACEN_PREDETERMINADO', 'el almacén predeterminado recibe las reservas de las órdenes; no se desactiva');
      }
      if (w.active === body.active) fail(409, 'SIN_CAMBIO', `el almacén ya está ${w.active ? 'activo' : 'inactivo'}`);
      await funcionControlada(c, 'SELECT * FROM inventory_save_warehouse($1,$2,$3,NULL,$4,$5)', [auth.user_id, key, params.id, w.display_name, body.active]);
      // El cambio de estado avanza la revisión del perfil (lo crea si el almacén heredado no lo tenía).
      const rev = p
        ? (await c.query('UPDATE inventory_warehouse_profiles SET revision=revision+1,updated_at=clock_timestamp() WHERE laboratory_id=$1 AND warehouse_id=$2 RETURNING revision::text AS r',
          [config.labId, params.id])).rows[0].r
        : (await c.query(`INSERT INTO inventory_warehouse_profiles(laboratory_id,warehouse_id,kind) VALUES($1,$2,'otro') RETURNING revision::text AS r`,
          [config.labId, params.id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'almacen', entityId: params.id,
        action: body.active ? 'almacen_activado' : 'almacen_desactivado', data: {code: w.code, reason: body.reason}});
      return {status: 200, result: {operation_id: key, warehouse_id: params.id, warehouse_code: w.code, active: body.active, revision: rev, created: false}};
    },
  });

  // ── Ubicaciones internas ─────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/almacenes/:id/ubicaciones', LEER_ALMACENES, async (c, req) => {
    const {id} = parse(idParam, req.params);
    if (!(await c.query('SELECT 1 FROM warehouses WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT l.id,l.code,l.label,l.active,l.revision::text AS revision,
      (SELECT count(*) FROM inventory_lot_locations x JOIN stock_balances b ON (b.laboratory_id,b.lot_id,b.warehouse_id)=(x.laboratory_id,x.lot_id,x.warehouse_id)
        WHERE x.laboratory_id=l.laboratory_id AND x.location_id=l.id AND b.on_hand>0)::int AS positions
      FROM inventory_locations l WHERE l.laboratory_id=$1 AND l.warehouse_id=$2 ORDER BY l.active DESC,l.code`, [config.labId, id])).rows;
    return {items};
  });

  command('/api/v1/inventario/almacenes/:id/ubicaciones', {
    name: 'guardarUbicacion', params: idParam, permissions: CONFIGURAR_ALMACENES,
    schema: z.strictObject({code: codigoCorto, label: shortText(120)}),
    receipt: ubicacionReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      await almacenActivo(c, config, params.id);
      if ((await c.query('SELECT 1 FROM inventory_locations WHERE laboratory_id=$1 AND warehouse_id=$2 AND code=$3', [config.labId, params.id, body.code])).rowCount) {
        fail(409, 'CODIGO_DUPLICADO', `ya existe la ubicación ${body.code} en el almacén`);
      }
      const id = randomUUID();
      await c.query('INSERT INTO inventory_locations(laboratory_id,id,warehouse_id,code,label) VALUES($1,$2,$3,$4,$5)', [config.labId, id, params.id, body.code, body.label]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ubicacion', entityId: id, action: 'ubicacion_creada', data: {code: body.code}});
      return {status: 201, result: {operation_id: key, location_id: id, warehouse_id: params.id, location_code: body.code, revision: '1'}};
    },
  });

  command('/api/v1/inventario/ubicaciones/:id', {
    name: 'guardarUbicacion', params: idParam, permissions: CONFIGURAR_ALMACENES,
    schema: z.strictObject({expected_revision: revision, label: shortText(120), active: z.boolean()}),
    receipt: ubicacionReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const cur = (await c.query('SELECT warehouse_id,code,revision::text AS revision FROM inventory_locations WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!cur) fail(404, 'NO_ENCONTRADO');
      if (cur.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la ubicación cambió (revisión vigente ${cur.revision})`);
      const rev = (await c.query('UPDATE inventory_locations SET label=$3,active=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r',
        [config.labId, params.id, body.label, body.active])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ubicacion', entityId: params.id, action: 'ubicacion_editada',
        data: {code: cur.code, active: body.active}});
      return {status: 200, result: {operation_id: key, location_id: params.id, warehouse_id: cur.warehouse_id, location_code: cur.code, revision: rev}};
    },
  });

  // Ubicación informativa de un lote dentro de un almacén (no mueve stock).
  command('/api/v1/inventario/existencias/ubicacion', {
    name: 'asignarUbicacion', permissions: ['inventario.ajustar', 'inventario.recibir', 'inventario.configurar'],
    schema: z.strictObject({lot_id: uuid, warehouse_id: uuid, location_id: uuid.nullable(), expected_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), lot_id: z.string(), warehouse_id: z.string(), location_id: z.string().nullable(), revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (!(await c.query('SELECT 1 FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [config.labId, body.lot_id, body.warehouse_id])).rowCount) {
        fail(422, 'DATOS_INVALIDOS', 'el lote no tiene posición en ese almacén');
      }
      if (body.location_id) {
        const l = (await c.query('SELECT active FROM inventory_locations WHERE laboratory_id=$1 AND id=$2 AND warehouse_id=$3', [config.labId, body.location_id, body.warehouse_id])).rows[0];
        if (!l) fail(422, 'DATOS_INVALIDOS', 'la ubicación no pertenece al almacén');
        if (!l.active) fail(409, 'REFERENCIA_INACTIVA', 'ubicación inactiva');
      }
      const cur = (await c.query('SELECT revision::text AS revision FROM inventory_lot_locations WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3 FOR UPDATE',
        [config.labId, body.lot_id, body.warehouse_id])).rows[0];
      const actual = cur?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la ubicación del lote cambió (revisión vigente ${actual})`);
      const rev = cur
        ? (await c.query(`UPDATE inventory_lot_locations SET location_id=$4,revision=revision+1,updated_by=$5,updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3 RETURNING revision::text AS r`, [config.labId, body.lot_id, body.warehouse_id, body.location_id, auth.user_id])).rows[0].r
        : (await c.query(`INSERT INTO inventory_lot_locations(laboratory_id,lot_id,warehouse_id,location_id,updated_by) VALUES($1,$2,$3,$4,$5) RETURNING revision::text AS r`,
          [config.labId, body.lot_id, body.warehouse_id, body.location_id, auth.user_id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'lote', entityId: body.lot_id, action: 'ubicacion_asignada',
        data: {warehouse_id: body.warehouse_id, location_id: body.location_id}});
      return {status: 200, result: {operation_id: key, lot_id: body.lot_id, warehouse_id: body.warehouse_id, location_id: body.location_id, revision: rev}};
    },
  });

  // ── Catálogo de artículos ───────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/articulos', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({q: z.string().trim().max(100).optional(), categoria: catCode.optional(),
      estado: z.enum(['activos', 'inactivos', 'todos']).optional().default('activos')}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const costos = verCostos(auth);
    const items = (await c.query(`SELECT s.id,s.code,s.display_name AS name,s.unit,s.active,sp.category_code,ct.label AS category_label,sp.presentation,sp.storage,
        sp.purchase_unit,sp.purchase_factor::text AS purchase_factor,${costos ? 'sp.reference_cost::text' : 'NULL::text'} AS reference_cost,
        sp.default_supplier_id,sup.name AS default_supplier,sp.yield_per_unit::text AS yield_per_unit,sp.yield_label,coalesce(sp.whole_units,false) AS whole_units,sp.photo_key,sp.notes,
        coalesce(sp.revision,0)::text AS revision,
        coalesce((SELECT sum(b.on_hand) FROM stock_balances b WHERE b.laboratory_id=s.laboratory_id AND b.sku_id=s.id),0)::text AS on_hand,
        (SELECT count(*) FROM stock_balances b WHERE b.laboratory_id=s.laboratory_id AND b.sku_id=s.id AND b.on_hand>0)::int AS positions,
        (SELECT count(*) FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
          WHERE b.laboratory_id=s.laboratory_id AND b.sku_id=s.id AND b.on_hand>0 AND l.expires_at<$3::date)::int AS expired_positions,
        rp.min_qty::text AS reorder_min,rp.max_qty::text AS reorder_max,rw.code AS reorder_warehouse
      FROM skus s LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id)
      LEFT JOIN tech_catalog_items ct ON (ct.laboratory_id,ct.catalog_key,ct.code)=(sp.laboratory_id,sp.category_catalog,sp.category_code)
      LEFT JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(sp.laboratory_id,sp.default_supplier_id)
      LEFT JOIN LATERAL (SELECT x.min_qty,x.max_qty,x.warehouse_id FROM inventory_reorder_points x WHERE x.laboratory_id=s.laboratory_id AND x.sku_id=s.id AND x.active
        ORDER BY (x.warehouse_id=$2) DESC,x.warehouse_id LIMIT 1) rp ON true
      LEFT JOIN warehouses rw ON (rw.laboratory_id,rw.id)=(s.laboratory_id,rp.warehouse_id)
      WHERE s.laboratory_id=$1 AND ($4='todos' OR ($4='activos')=s.active) AND ($5::text IS NULL OR sp.category_code=$5)
        AND ($6::text IS NULL OR s.code ILIKE $6 OR s.display_name ILIKE $6 OR coalesce(sp.presentation,'') ILIKE $6)
      ORDER BY s.code`, [config.labId, await almacenPredeterminado(c, config), fecha, q.estado, q.categoria ?? null, q.q ? `%${q.q}%` : null])).rows;
    // Auditoría de UX (David, 2026-12-05, A2): la lista muestra lo disponible y el desglose por estado con la misma definición que la
    // ficha del artículo (partes de POSICIONES_SQL), y el estado de reorden con la regla de «Por reordenar» (reordenSql), sin regla
    // nueva: `reorder_status` es el peor de sus almacenes ('critico' antes que 'reorden'; 'ok' si ninguno; null sin punto de reorden).
    const porEstado = new Map();
    for (const r of (await c.query(`${POSICIONES_SQL}${PARTES_SQL} SELECT sku_id,state,sum(q)::numeric(14,4)::text AS qty FROM partes GROUP BY sku_id,state`,
      [config.labId, fecha, null])).rows) {
      if (!porEstado.has(r.sku_id)) porEstado.set(r.sku_id, {});
      porEstado.get(r.sku_id)[r.state] = r.qty;
    }
    const PESO = {critico: 2, reorden: 1, ok: 0};
    const reorden = new Map();
    for (const r of (await reordenSql(c, config, fecha)).items) {
      if (!(r.status in PESO)) continue;
      if (!reorden.has(r.sku_id) || PESO[r.status] > PESO[reorden.get(r.sku_id)]) reorden.set(r.sku_id, r.status);
    }
    const conEstado = i => {
      const e = porEstado.get(i.id) ?? {};
      return {...i, available: e.disponible ?? '0.0000', by_state: Object.fromEntries(ESTADOS.map(s => [s, e[s] ?? '0.0000'])),
        reorder_status: reorden.get(i.id) ?? null};
    };
    // D6 (c): el artículo que se cuenta a ciegas sigue en la lista, sin su existencia.
    const ocultos = await ocultosPorConteo(c, config, auth);
    return {items: items.map(i => (ocultos.visible(i.id) ? conEstado(i)
      : {...i, on_hand: null, positions: null, expired_positions: null, available: null, by_state: null, reorder_status: null, stock_hidden: true})),
      costs_visible: costos, blind_count: ocultos.aviso};
  });

  const perfilArticulo = {
    category_code: catCode.nullable().optional().default(null), presentation: optionalText(160), storage: optionalText(160),
    purchase_unit: optionalText(40), purchase_factor: positiveQuantity.nullable().optional().default(null),
    // undefined = conservar; null = quitar. Solo quien ve costos lo puede enviar.
    reference_cost: quantity.nullable().optional(),
    default_supplier_id: uuid.nullable().optional().default(null),
    yield_per_unit: positiveQuantity.nullable().optional().default(null), yield_label: optionalText(60),
    photo_key: z.enum(PHOTOS).nullable().optional().default(null), notes: optionalText(1000),
    // D5: pieza entera; una fracción solo se mueve desde una unidad abierta.
    // undefined = en el alta false; en la edición conserva el valor vigente.
    whole_units: z.boolean().optional(),
  };
  const coherente = v => (v.purchase_unit === null) === (v.purchase_factor === null) && (v.yield_per_unit === null) === (v.yield_label === null);
  const MSG = 'presentación de compra y factor, así como rendimiento y su etiqueta, se capturan juntos';
  async function validarPerfil(c, auth, body) {
    if (body.reference_cost !== undefined && !verCostos(auth)) throw new ApiError(403, 'NO_AUTORIZADO', 'NO_AUTORIZADO: el costo de referencia requiere «Pagos y costos»');
    await codigoCatalogo(c, config, 'categorias_inventario', body.category_code, 'categoría');
    await existeActivo(c, config, 'suppliers', body.default_supplier_id, 'proveedor');
  }

  command('/api/v1/inventario/articulos', {
    name: 'guardarArticulo', permissions: CONFIGURAR,
    schema: z.strictObject({code: codigo, name: shortText(160), unit: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/), active: z.boolean().optional().default(true),
      ...perfilArticulo}).refine(coherente, MSG),
    receipt: articuloReceipt,
    execute: async ({client: c, auth, key, body}) => {
      await validarPerfil(c, auth, body);
      const id = randomUUID();
      await funcionControlada(c, 'SELECT * FROM inventory_save_sku($1,$2,$3,$4,$5,$6,$7)', [auth.user_id, key, id, body.code, body.name, body.unit, body.active]);
      await c.query(`INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,category_code,presentation,storage,purchase_unit,purchase_factor,reference_cost,
        default_supplier_id,yield_per_unit,yield_label,photo_key,notes,whole_units) VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8::numeric,$9,$10::numeric,$11,$12,$13,$14)`,
      [config.labId, id, body.category_code, body.presentation, body.storage, body.purchase_unit, body.purchase_factor, body.reference_cost ?? null,
        body.default_supplier_id, body.yield_per_unit, body.yield_label, body.photo_key, body.notes, body.whole_units ?? false]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'articulo', entityId: id, action: 'articulo_creado',
        data: {code: body.code, unit: body.unit, reference_cost: body.reference_cost ?? null, whole_units: body.whole_units ?? false}});
      return {status: 201, result: {operation_id: key, sku_id: id, sku_code: body.code, active: body.active, revision: '1', created: true}};
    },
  });

  command('/api/v1/inventario/articulos/:id', {
    name: 'guardarArticulo', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, name: shortText(160), ...perfilArticulo}).refine(coherente, MSG),
    receipt: articuloReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const s = (await c.query('SELECT code,active FROM skus WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!s) fail(404, 'NO_ENCONTRADO');
      const p = (await c.query('SELECT revision::text AS revision,reference_cost::text AS reference_cost,whole_units FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      const actual = p?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el artículo cambió (revisión vigente ${actual})`);
      await validarPerfil(c, auth, body);
      await funcionControlada(c, 'SELECT * FROM inventory_save_sku($1,$2,$3,NULL,$4,NULL,$5)', [auth.user_id, key, params.id, body.name, s.active]);
      const costo = body.reference_cost === undefined ? (p?.reference_cost ?? null) : body.reference_cost;
      const piezaEntera = body.whole_units === undefined ? (p?.whole_units ?? false) : body.whole_units; // D5: sin el campo se conserva
      const args = [config.labId, params.id, body.category_code, body.presentation, body.storage, body.purchase_unit, body.purchase_factor, costo,
        body.default_supplier_id, body.yield_per_unit, body.yield_label, body.photo_key, body.notes, piezaEntera];
      const rev = p
        ? (await c.query(`UPDATE inventory_sku_profiles SET category_code=$3,presentation=$4,storage=$5,purchase_unit=$6,purchase_factor=$7::numeric,reference_cost=$8::numeric,
            default_supplier_id=$9,yield_per_unit=$10::numeric,yield_label=$11,photo_key=$12,notes=$13,whole_units=$14,revision=revision+1,updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND sku_id=$2 RETURNING revision::text AS r`, args)).rows[0].r
        : (await c.query(`INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,category_code,presentation,storage,purchase_unit,purchase_factor,reference_cost,
            default_supplier_id,yield_per_unit,yield_label,photo_key,notes,whole_units) VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8::numeric,$9,$10::numeric,$11,$12,$13,$14) RETURNING revision::text AS r`, args)).rows[0].r;
      const data = {code: s.code, revision: rev};
      if (body.reference_cost !== undefined && body.reference_cost !== (p?.reference_cost ?? null)) Object.assign(data, {reference_cost_before: p?.reference_cost ?? null, reference_cost: body.reference_cost});
      if (piezaEntera !== (p?.whole_units ?? false)) Object.assign(data, {whole_units_before: p?.whole_units ?? false, whole_units: piezaEntera});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'articulo', entityId: params.id, action: 'articulo_editado', data});
      return {status: 200, result: {operation_id: key, sku_id: params.id, sku_code: s.code, active: s.active, revision: rev, created: false}};
    },
  });

  // AUD-35 (David, 2026-10-07): el costo de referencia lo captura quien tiene el permiso de costos («Pagos y costos»), solo ese
  // dato y sin inventario.configurar: desde el catálogo, el detalle del artículo o Compras. Así la carga inicial de Almacén toma
  // ese costo (AUD-22). Editar el nombre, la unidad, la categoría o el resto del perfil sigue en guardarArticulo (configurar).
  // Misma revisión del perfil que guardarArticulo: dos ediciones simultáneas no se pisan (409 REVISION_CAMBIO). null quita la
  // referencia; cero cuenta como sin referencia en la carga y en la valuación (AUD-36). El acuse no lleva el monto y la
  // bitácora lo guarda con claves de costo (solo las ve quien tiene el permiso de costos).
  command('/api/v1/inventario/articulos/:id/costo-referencia', {
    name: 'fijarCostoReferencia', params: idParam, permissions: [COSTOS],
    schema: z.strictObject({expected_revision: revision, reference_cost: quantity.nullable()}),
    receipt: receiptFrom({operation_id: z.string(), sku_id: z.string(), sku_code: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      // Mismo orden de bloqueo que guardarArticulo: el artículo y después su perfil.
      const s = (await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!s) fail(404, 'NO_ENCONTRADO');
      const p = (await c.query('SELECT revision::text AS revision,reference_cost::text AS reference_cost FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      const actual = p?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el artículo cambió (revisión vigente ${actual})`);
      const rev = p
        ? (await c.query(`UPDATE inventory_sku_profiles SET reference_cost=$3::numeric,revision=revision+1,updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND sku_id=$2 RETURNING revision::text AS r`, [config.labId, params.id, body.reference_cost])).rows[0].r
        : (await c.query('INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,reference_cost) VALUES($1,$2,$3::numeric) RETURNING revision::text AS r',
          [config.labId, params.id, body.reference_cost])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'articulo', entityId: params.id, action: 'costo_referencia_fijado',
        data: {code: s.code, revision: rev, reference_cost_before: p?.reference_cost ?? null, reference_cost: body.reference_cost}});
      return {status: 200, result: {operation_id: key, sku_id: params.id, sku_code: s.code, revision: rev}};
    },
  });

  command('/api/v1/inventario/articulos/:id/estado', {
    name: 'cambiarEstadoArticulo', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, active: z.boolean(), reason: shortText(500)}),
    receipt: articuloReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const s = (await c.query('SELECT code,display_name,active FROM skus WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if (!s) fail(404, 'NO_ENCONTRADO');
      const p = (await c.query('SELECT revision::text AS revision FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      const actual = p?.revision ?? '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el artículo cambió (revisión vigente ${actual})`);
      if (s.active === body.active) fail(409, 'SIN_CAMBIO', `el artículo ya está ${s.active ? 'activo' : 'inactivo'}`);
      // DEF-INV-12: no se desactiva un artículo con solicitudes de compra en proceso.
      if (!body.active) {
        const sol = (await c.query(`SELECT ${folio('SOL', 'number')} AS folio FROM inventory_purchase_requests WHERE laboratory_id=$1 AND sku_id=$2
          AND status IN ('abierta','en_aprobacion','aprobada') ORDER BY number LIMIT 1`, [config.labId, params.id])).rows[0];
        if (sol) fail(409, 'ARTICULO_EN_COMPRA', `el artículo tiene la solicitud de compra ${sol.folio} en proceso: ciérrala o cancélala antes`);
      }
      await funcionControlada(c, 'SELECT * FROM inventory_save_sku($1,$2,$3,NULL,$4,NULL,$5)', [auth.user_id, key, params.id, s.display_name, body.active]);
      const rev = p
        ? (await c.query('UPDATE inventory_sku_profiles SET revision=revision+1,updated_at=clock_timestamp() WHERE laboratory_id=$1 AND sku_id=$2 RETURNING revision::text AS r',
          [config.labId, params.id])).rows[0].r
        : (await c.query('INSERT INTO inventory_sku_profiles(laboratory_id,sku_id) VALUES($1,$2) RETURNING revision::text AS r', [config.labId, params.id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'articulo', entityId: params.id,
        action: body.active ? 'articulo_activado' : 'articulo_desactivado', data: {code: s.code, reason: body.reason}});
      return {status: 200, result: {operation_id: key, sku_id: params.id, sku_code: s.code, active: body.active, revision: rev, created: false}};
    },
  });
}

void labScope;
