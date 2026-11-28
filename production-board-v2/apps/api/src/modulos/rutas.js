import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, fail, audit, notify, guarded, transition, currentSettings, isoText} from '../comun.js';
import {TIPOS_NODO, TIPOS_ESTACION, TRANSICIONES_VERSION, CODIGO_ESTACION, CODIGO_LINEA, CODIGO_RUTA, CODIGO_NODO,
  codigoLibre, codigoMaestro, codigoNodo, nodosVersion, catalogoDeRuta, evaluarReglas, validarVersion, resumenBloqueos, tiemposDeRuta} from '../dominio/rutas.js';

// Rutas de producción, estaciones y líneas (edición). Producción → Rutas de producción y, después, Configuración →
// Estaciones consumen estas lecturas y comandos.
//  - Lectura: produccion.leer o configuracion.leer (estructura, sin datos económicos). Partidas: produccion.leer.
//  - Escritura: produccion.configurar. Toda escritura pasa por commandRoute (idempotencia, CSRF, doble autorización).
//  - Concurrencia optimista: cada estación, línea y asignación del catálogo tiene su revisión; la revisión de la ruta es
//    el token del agregado completo (datos, versiones y nodos): todo comando sobre la ruta la incrementa en uno.
//  - Las versiones publicadas son inmutables; editar = crear borrador (a lo sumo uno por ruta). Publicar archiva la
//    publicada anterior en la misma transacción; las UP en curso conservan su versión.
//  - Desactivar una estación con UP en curso (en ella o con nodos pendientes en ella) o usada por una versión publicada se
//    rechaza de forma explícita (409); no hay borrados de estaciones, líneas ni rutas.
const LEER = ['produccion.leer', 'configuracion.leer'];
const LEER_PRODUCCION = ['produccion.leer'];
const CONFIGURAR = ['produccion.configurar'];
const MODULO = 'produccion';

const idParam = z.strictObject({id: uuid});
const versionParam = z.strictObject({id: uuid, version: z.coerce.number().int().min(1).max(100000)});
// Campos de texto: el esquema solo acota el tamaño; la regla de negocio (vacío, largo) se responde con 422 y mensaje claro.
const texto = (max) => z.string().max(max);
const textoNulo = (max) => z.string().max(max).nullable().optional();
const nodoSchema = z.strictObject({
  node_code: z.string().max(60).nullable().optional(),
  label: texto(400),
  station_id: uuid.nullable(),
  node_type: z.enum(TIPOS_NODO),
  estimated_minutes: z.number().int().nullable().optional(),
});
const nodosSchema = z.array(nodoSchema).max(400);

const mapaRestricciones = {
  stations_one_quality: [409, 'ESTACION_CALIDAD_UNICA', 'ya existe otra estación de Calidad activa; solo puede haber una'],
  stations_one_delivery: [409, 'ESTACION_ENTREGA_UNICA', 'ya existe otra estación de Entrega activa; solo puede haber una'],
  stations_laboratory_id_code_key: [409, 'CODIGO_DUPLICADO', 'ya existe una estación con ese código'],
  production_lines_laboratory_id_code_key: [409, 'CODIGO_DUPLICADO', 'ya existe una línea con ese código'],
  production_routes_laboratory_id_code_key: [409, 'CODIGO_DUPLICADO', 'ya existe una ruta con ese código'],
  route_versions_one_draft: [409, 'BORRADOR_EXISTENTE', 'la ruta ya tiene un borrador'],
  route_versions_one_published: [409, 'PUBLICADA_EXISTENTE', 'la ruta ya tiene una versión publicada'],
  route_version_closing: [422, 'VALIDACION_FALLIDA', 'la versión debe terminar en Entrega con un nodo obligatorio de Calidad antes'],
  route_nodes_laboratory_id_route_id_version_node_code_key: [422, 'CODIGO_NODO_DUPLICADO', 'hay códigos de nodo repetidos'],
  catalog_item_route_alternates_vigente: [409, 'ALTERNA_EXISTENTE', 'esa ruta ya es una alterna vigente de la variante'],
  catalog_item_route_alternates_condicion: [409, 'CONDICION_EXISTENTE', 'otra alterna vigente de la variante ya tiene esa misma condición'],
};
const conGuardas = fn => guarded(mapaRestricciones, fn);

// ── Utilidades de validación ───────────────────────────────────────────────────────────────────────
function etiqueta(valor, {campo, max, codigo = 'DATOS_INVALIDOS'}) {
  const v = String(valor ?? '').trim();
  if (!v) fail(422, codigo, `${campo} es obligatorio`);
  if (v.length > max) fail(422, codigo, `${campo} admite hasta ${max} caracteres`);
  return v;
}
function opcional(valor, {campo, max}) {
  if (valor === undefined) return undefined;
  const v = String(valor ?? '').trim();
  if (!v) return null;
  if (v.length > max) fail(422, 'DATOS_INVALIDOS', `${campo} admite hasta ${max} caracteres`);
  return v;
}
const cambio = (antes, despues) => despues !== undefined && despues !== antes;

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  const lab = config.labId;
  const puedeEditar = auth => labScope(auth, 'produccion.configurar');

  // ── Consultas internas ───────────────────────────────────────────────────────────────────────────
  async function responsableValido(c, userId) {
    if (!userId) return;
    const ok = (await c.query(`SELECT 1 FROM users u WHERE u.laboratory_id=$1 AND u.id=$2 AND u.active
      AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id)`, [lab, userId])).rowCount;
    if (!ok) fail(422, 'RESPONSABLE_INVALIDO', 'el responsable debe ser un usuario interno activo del laboratorio');
  }
  async function sedeValida(c, siteId) {
    if (!siteId) return;
    if (!(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [lab, siteId])).rowCount) fail(422, 'SEDE_INVALIDA', 'la sede no existe o está inactiva');
  }
  // UP en curso que necesitan la estación: están en ella o tienen un nodo pendiente en ella en su versión congelada.
  async function upQueUsan(c, stationId) {
    return (await c.query(`SELECT pu.code FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.status IN ('en_flujo','lista')
      AND (pu.station_id=$2 OR EXISTS(SELECT 1 FROM route_nodes n WHERE (n.laboratory_id,n.route_id,n.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
        AND n.station_id=$2 AND n.ordinal>pu.node_ordinal)) ORDER BY pu.unit_number`, [lab, stationId])).rows.map(r => r.code);
  }
  async function publicadasQueUsan(c, stationId) {
    return (await c.query(`SELECT DISTINCT r.code,v.version FROM route_nodes n
      JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(n.laboratory_id,n.route_id,n.version)
      JOIN production_routes r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.route_id)
      WHERE n.laboratory_id=$1 AND n.station_id=$2 AND v.status='publicada' ORDER BY r.code`, [lab, stationId])).rows.map(r => `${r.code} v${r.version}`);
  }
  const listado = (xs, max = 5) => xs.slice(0, max).join(', ') + (xs.length > max ? ` y ${xs.length - max} más` : '');

  async function rutaParaActualizar(c, routeId, expected) {
    const r = (await c.query(`SELECT r.id,r.code,r.name,r.variant,r.active,r.line_id,r.revision::text AS revision,pl.code AS line_code,pl.active AS line_active
      FROM production_routes r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      WHERE r.laboratory_id=$1 AND r.id=$2 FOR UPDATE OF r`, [lab, routeId])).rows[0];
    if (!r) fail(404, 'NO_ENCONTRADO', 'la ruta no existe');
    if (r.revision !== expected) fail(409, 'REVISION_CAMBIO', `la ruta cambió (revisión vigente ${r.revision}); recarga antes de guardar`);
    return r;
  }
  async function tocarRuta(c, routeId) {
    return (await c.query('UPDATE production_routes SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision', [lab, routeId])).rows[0].revision;
  }
  async function versionDe(c, routeId, version) {
    const v = (await c.query('SELECT version,status,notes FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=$3 FOR UPDATE',
      [lab, routeId, version])).rows[0];
    if (!v) fail(404, 'NO_ENCONTRADO', `la versión ${version} no existe`);
    return v;
  }
  async function asignadaEnCatalogo(c, routeId) {
    return (await c.query(`SELECT cv.display_name FROM catalog_item_routing r JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(r.laboratory_id,r.catalog_item_id)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      WHERE r.laboratory_id=$1 AND r.route_id=$2 ORDER BY cv.display_name`, [lab, routeId])).rows.map(r => r.display_name);
  }
  async function lineaActiva(c, lineId, {lock = false} = {}) {
    const l = (await c.query(`SELECT id,code,label,active FROM production_lines WHERE laboratory_id=$1 AND id=$2 ${lock ? 'FOR SHARE' : ''}`, [lab, lineId])).rows[0];
    if (!l) fail(422, 'LINEA_INVALIDA', 'la línea de producción no existe');
    if (!l.active) fail(409, 'LINEA_INACTIVA', `la línea ${l.label} está inactiva`);
    return l;
  }
  // Nodos que usa la receta vigente de la variante (recipe_lines.route_node) y que no existen en la versión publicada de la
  // ruta. Es una advertencia, como en la publicación de una ruta: el consumo de esos materiales no queda ligado a un paso.
  async function nodosFaltantesReceta(c, itemId, routeId) {
    return (await c.query(`SELECT DISTINCT l.route_node FROM catalog_items ci
      JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
      JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
        =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
      WHERE ci.laboratory_id=$1 AND ci.id=$2 AND l.route_node IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM route_versions v JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)
          WHERE v.laboratory_id=ci.laboratory_id AND v.route_id=$3 AND v.status='publicada' AND n.node_code=l.route_node)
      ORDER BY 1`, [lab, itemId, routeId])).rows.map(r => r.route_node);
  }

  // Normaliza y valida los nodos de un borrador. Los códigos existentes se conservan (identidad estable del nodo, la
  // usan las recetas en recipe_lines.route_node); los nodos nuevos reciben un código derivado de su etiqueta.
  async function normalizarNodos(c, nodos) {
    if (nodos.length > 200) fail(422, 'DEMASIADOS_NODOS', 'una versión admite hasta 200 nodos');
    const ids = [...new Set(nodos.map(n => n.station_id).filter(Boolean))];
    const conocidas = new Set(ids.length ? (await c.query('SELECT id FROM stations WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, ids])).rows.map(r => r.id) : []);
    const usados = new Set();
    const limpios = nodos.map((n, i) => {
      const label = String(n.label ?? '').trim();
      if (!label || label.length > 120) fail(422, 'NODO_INVALIDO', `nodo ${i + 1}: la etiqueta es obligatoria (máximo 120 caracteres)`);
      if (!n.station_id) fail(422, 'NODO_SIN_ESTACION', `nodo ${i + 1} «${label}»: asigna una estación física`);
      if (!conocidas.has(n.station_id)) fail(422, 'ESTACION_INEXISTENTE', `nodo ${i + 1} «${label}»: la estación no existe`);
      const minutos = n.estimated_minutes ?? null;
      if (minutos !== null && (minutos < 0 || minutos > 100000)) fail(422, 'NODO_INVALIDO', `nodo ${i + 1} «${label}»: el tiempo estimado debe ser un entero de 0 a 100000 minutos`);
      const code = n.node_code ? String(n.node_code).trim() : null;
      if (code) {
        if (!CODIGO_NODO.test(code)) fail(422, 'CODIGO_NODO_INVALIDO', `nodo ${i + 1} «${label}»: código «${code}» inválido (minúsculas, números, - o _, hasta 40)`);
        if (usados.has(code)) fail(422, 'CODIGO_NODO_DUPLICADO', `el código de nodo «${code}» está repetido`);
        usados.add(code);
      }
      return {label, code, station_id: n.station_id, node_type: n.node_type, estimated_minutes: n.estimated_minutes ?? null};
    });
    return limpios.map((n, i) => {
      let code = n.code;
      if (!code) {code = codigoLibre(codigoNodo(n.label), usados, {sep: '-', max: 40}); usados.add(code);}
      return {ordinal: i + 1, node_code: code, label: n.label, station_id: n.station_id, node_type: n.node_type, estimated_minutes: n.estimated_minutes};
    });
  }
  async function escribirNodos(c, routeId, version, nodos) {
    await c.query('DELETE FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, routeId, version]);
    for (const n of nodos) {
      await c.query(`INSERT INTO route_nodes(laboratory_id,route_id,version,ordinal,node_code,label,station_id,node_type,estimated_minutes)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [lab, routeId, version, n.ordinal, n.node_code, n.label, n.station_id, n.node_type, n.estimated_minutes]);
    }
  }

  // Cambios de datos de la ruta compartidos por guardarRuta y guardarVersionRuta (con la ruta ya bloqueada).
  async function aplicarDatosRuta(c, route, datos) {
    const name = datos.name === undefined ? undefined : etiqueta(datos.name, {campo: 'el nombre de la ruta', max: 160});
    const variant = opcional(datos.variant, {campo: 'la variante', max: 160});
    const cambios = {};
    if (cambio(route.name, name)) cambios.name = [route.name, name];
    if (cambio(route.variant, variant)) cambios.variant = [route.variant, variant];
    if (datos.line_id !== undefined && datos.line_id !== route.line_id) {
      const asignadas = await asignadaEnCatalogo(c, route.id);
      if (asignadas.length) fail(409, 'RUTA_ASIGNADA_EN_CATALOGO', `no se cambia la línea de una ruta asignada en el catálogo (${listado(asignadas)}); reasigne esas variantes primero`);
      const l = await lineaActiva(c, datos.line_id, {lock: true});
      cambios.line = [route.line_code, l.code];
      cambios.line_id = datos.line_id;
    }
    if (datos.active !== undefined && datos.active !== route.active) {
      if (!datos.active) {
        const asignadas = await asignadaEnCatalogo(c, route.id);
        if (asignadas.length) fail(409, 'RUTA_ASIGNADA_EN_CATALOGO', `la ruta está asignada a variantes del catálogo (${listado(asignadas)}); reasígnelas antes de desactivarla`);
      } else if (cambios.line_id === undefined) {
        await lineaActiva(c, route.line_id, {lock: true});
      }
      cambios.active = [route.active, datos.active];
    }
    if (!Object.keys(cambios).length) return null;
    await c.query(`UPDATE production_routes SET name=coalesce($3,name),variant=CASE WHEN $4 THEN $5 ELSE variant END,line_id=coalesce($6,line_id),
      active=coalesce($7,active),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [lab, route.id, cambios.name ? name : null, !!cambios.variant, variant ?? null, cambios.line_id ?? null, cambios.active ? datos.active : null]);
    const {line_id, ...resumen} = cambios;
    return resumen;
  }

  // ═════════════════════════════════════════ LECTURAS ═════════════════════════════════════════════
  // Rutas: listado con resumen de versiones y la secuencia vigente (publicada o, si no hay, el borrador).
  read('/api/v1/produccion/rutas', LEER, async (c, req, auth) => {
    const routes = (await c.query(`SELECT r.id,r.code,r.name,r.variant,r.active,r.revision::text AS revision,${isoText('r.created_at')} AS created_at,
      pl.id AS line_id,pl.code AS line_code,pl.label AS line_label,pl.active AS line_active,
      (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') AS published_version,
      (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='borrador') AS draft_version,
      (SELECT count(*) FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id))::int AS versions_count,
      (SELECT count(*) FROM catalog_item_routing x WHERE (x.laboratory_id,x.route_id)=(r.laboratory_id,r.id))::int AS catalog_items,
      (SELECT count(*) FROM production_units pu WHERE (pu.laboratory_id,pu.route_id)=(r.laboratory_id,r.id) AND pu.status IN ('en_flujo','lista'))::int AS units_in_progress
      FROM production_routes r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      WHERE r.laboratory_id=$1 ORDER BY r.code`, [lab])).rows;
    const nodes = (await c.query(`SELECT n.route_id,n.version,n.ordinal,n.label,n.node_type,s.code AS station_code,s.kind AS station_kind
      FROM route_nodes n JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(n.laboratory_id,n.route_id,n.version)
      JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
      WHERE n.laboratory_id=$1 AND v.status IN ('publicada','borrador') ORDER BY n.route_id,n.version,n.ordinal`, [lab])).rows;
    const items = routes.map(({line_id, line_code, line_label, line_active, ...r}) => {
      const version = r.published_version ?? r.draft_version ?? null;
      const seq = version === null ? [] : nodes.filter(n => n.route_id === r.id && n.version === version).map(({route_id, version: _v, ...n}) => n);
      return {...r, line: {id: line_id, code: line_code, label: line_label, active: line_active},
        current: version === null ? null : {version, status: r.published_version !== null ? 'publicada' : 'borrador', nodes: seq}};
    });
    // Fija primero, luego Removible, Implante y Barras (David, 2026-11-18): el editor propone la primera activa.
    const lines = (await c.query("SELECT id,code,label,active,revision::text AS revision FROM production_lines WHERE laboratory_id=$1 ORDER BY array_position(ARRAY['fija','removible','implanto','implante','barras'],code) NULLS LAST,code", [lab])).rows;
    return {routes: items, lines, puede_editar: puedeEditar(auth)};
  });

  // Ruta: datos, todas sus versiones con nodos, variantes del catálogo, material por nodo y validación del borrador.
  read('/api/v1/produccion/rutas/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const route = (await c.query(`SELECT r.id,r.code,r.name,r.variant,r.active,r.revision::text AS revision,${isoText('r.created_at')} AS created_at,
      pl.id AS line_id,pl.code AS line_code,pl.label AS line_label,pl.active AS line_active
      FROM production_routes r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id) WHERE r.laboratory_id=$1 AND r.id=$2`, [lab, id])).rows[0];
    if (!route) throw new ApiError(404, 'NO_ENCONTRADO');
    const versions = (await c.query(`SELECT v.version,v.status,v.notes,${isoText('v.created_at')} AS created_at,cu.display_name AS created_by,
      ${isoText('v.published_at')} AS published_at,pu.display_name AS published_by,${isoText('v.archived_at')} AS archived_at,
      (SELECT count(*) FROM production_units x WHERE (x.laboratory_id,x.route_id,x.route_version)=(v.laboratory_id,v.route_id,v.version) AND x.status IN ('en_flujo','lista'))::int AS units_in_progress,
      (SELECT count(*) FROM production_units x WHERE (x.laboratory_id,x.route_id,x.route_version)=(v.laboratory_id,v.route_id,v.version))::int AS units_total
      FROM route_versions v JOIN users cu ON (cu.laboratory_id,cu.id)=(v.laboratory_id,v.created_by) LEFT JOIN users pu ON (pu.laboratory_id,pu.id)=(v.laboratory_id,v.published_by)
      WHERE v.laboratory_id=$1 AND v.route_id=$2 ORDER BY v.version DESC`, [lab, id])).rows;
    const nodes = (await c.query(`SELECT n.version,n.ordinal,n.node_code,n.label,n.node_type,n.estimated_minutes,n.station_id,s.code AS station_code,s.label AS station_label,
      s.kind AS station_kind,s.active AS station_active
      FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE n.laboratory_id=$1 AND n.route_id=$2 ORDER BY n.version,n.ordinal`, [lab, id])).rows;
    for (const v of versions) v.nodes = nodes.filter(n => n.version === v.version).map(({version, ...n}) => n);
    const {items, materials} = await catalogoDeRuta(c, config, id);
    const draft = versions.find(v => v.status === 'borrador');
    const validation = draft ? {version: draft.version, ...evaluarReglas({nodes: draft.nodes, routeActive: route.active, catalogItems: items, materials,
      tiempos: await tiemposDeRuta(c, config, id)})} : null;
    const {line_id, line_code, line_label, line_active, ...r} = route;
    return {route: {...r, line: {id: line_id, code: line_code, label: line_label, active: line_active}}, versions, catalog_items: items, materials,
      validation, puede_editar: puedeEditar(auth)};
  });

  read('/api/v1/produccion/rutas/:id/versiones/:version/validacion', LEER, async (c, req) => {
    const {id, version} = parse(versionParam, req.params);
    const route = (await c.query('SELECT id,active FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
    if (!route) throw new ApiError(404, 'NO_ENCONTRADO');
    const v = (await c.query('SELECT status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, id, version])).rows[0];
    if (!v) throw new ApiError(404, 'NO_ENCONTRADO');
    return {route_id: id, version, status: v.status, ...(await validarVersion(c, config, route, version))};
  });

  // Estaciones con su uso (UP en curso, versiones publicadas), responsables posibles, sedes y la capacidad configurada
  // (produccion.capacidad, solo lectura aquí: se edita con /configuracion/ajustes/produccion.capacidad).
  read('/api/v1/produccion/estaciones', LEER, async (c, req, auth) => {
    const stations = (await c.query(`SELECT s.id,s.code,s.label,s.description,s.kind,s.ordinal,s.on_board,s.active,s.revision::text AS revision,
      s.responsible_user_id,u.display_name AS responsible_name,s.site_id,si.code AS site_code,si.display_name AS site_name,
      (SELECT count(*) FROM production_units pu WHERE (pu.laboratory_id,pu.station_id)=(s.laboratory_id,s.id) AND pu.status IN ('en_flujo','lista'))::int AS units_here,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=s.laboratory_id AND pu.status IN ('en_flujo','lista') AND pu.station_id<>s.id
        AND EXISTS(SELECT 1 FROM route_nodes n WHERE (n.laboratory_id,n.route_id,n.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
          AND n.station_id=s.id AND n.ordinal>pu.node_ordinal))::int AS units_pending,
      coalesce((SELECT json_agg(DISTINCT r.code||' v'||v.version) FROM route_nodes n
        JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(n.laboratory_id,n.route_id,n.version)
        JOIN production_routes r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.route_id)
        WHERE (n.laboratory_id,n.station_id)=(s.laboratory_id,s.id) AND v.status='publicada'),'[]') AS published_routes,
      (SELECT count(DISTINCT n.route_id) FROM route_nodes n JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(n.laboratory_id,n.route_id,n.version)
        WHERE (n.laboratory_id,n.station_id)=(s.laboratory_id,s.id) AND v.status='borrador')::int AS draft_routes
      FROM stations s LEFT JOIN users u ON (u.laboratory_id,u.id)=(s.laboratory_id,s.responsible_user_id)
      LEFT JOIN sites si ON (si.laboratory_id,si.id)=(s.laboratory_id,s.site_id)
      WHERE s.laboratory_id=$1 ORDER BY s.ordinal,s.code`, [lab])).rows;
    const capacidad = await currentSettings(c, config, 'produccion.capacidad');
    const items = stations.map(({responsible_user_id, responsible_name, site_id, site_code, site_name, ...s}) => ({...s,
      responsible: responsible_user_id ? {id: responsible_user_id, display_name: responsible_name} : null,
      site: site_id ? {id: site_id, code: site_code, display_name: site_name} : null,
      capacity: capacidad?.payload?.estaciones?.[s.code] ?? null}));
    const users = (await c.query(`SELECT u.id,u.display_name,p.position FROM users u LEFT JOIN user_profiles p ON (p.laboratory_id,p.user_id)=(u.laboratory_id,u.id)
      WHERE u.laboratory_id=$1 AND u.active AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id)
      ORDER BY u.display_name`, [lab])).rows;
    const sites = (await c.query('SELECT id,code,display_name FROM sites WHERE laboratory_id=$1 AND active ORDER BY code', [lab])).rows;
    return {stations: items, users, sites, capacity_configured: !!capacidad, capacity_revision: capacidad?.revision ?? '0', puede_editar: puedeEditar(auth)};
  });

  // Finanzas configura las estimaciones por línea (finanzas.estimaciones_flujo) y necesita sus nombres: desde DEC-5 ya no los
  // toma del catálogo de Destajo. La lectura no tiene importes.
  read('/api/v1/produccion/lineas', [...LEER, 'finanzas.configurar'], async (c, req, auth) => {
    const lines = (await c.query(`SELECT l.id,l.code,l.label,l.active,l.revision::text AS revision,
      (SELECT count(*) FROM production_routes r WHERE (r.laboratory_id,r.line_id)=(l.laboratory_id,l.id))::int AS routes_total,
      (SELECT count(*) FROM production_routes r WHERE (r.laboratory_id,r.line_id)=(l.laboratory_id,l.id) AND r.active)::int AS routes_active,
      (SELECT count(*) FROM catalog_item_routing x WHERE (x.laboratory_id,x.line_id)=(l.laboratory_id,l.id))::int AS catalog_items,
      (SELECT count(*) FROM production_units pu WHERE (pu.laboratory_id,pu.line_id)=(l.laboratory_id,l.id) AND pu.status IN ('en_flujo','lista'))::int AS units_in_progress
      FROM production_lines l WHERE l.laboratory_id=$1 ORDER BY l.code`, [lab])).rows;
    const plazos = await currentSettings(c, config, 'produccion.plazos');
    return {lines: lines.map(l => ({...l, plazo_dias: plazos?.payload?.dias_por_linea?.[l.code] ?? null})), plazos_configured: !!plazos, puede_editar: puedeEditar(auth)};
  });

  // Ruteo del catálogo: cada variante con su línea y ruta propuestas, y las opciones asignables.
  read('/api/v1/produccion/ruteo', LEER, async (c, req, auth) => {
    const items = (await c.query(`SELECT ci.id AS catalog_item_id,cv.display_name,ci.category,cv.enabled,
      x.revision::text AS revision,x.line_id,pl.code AS line_code,pl.label AS line_label,x.route_id,pr.code AS route_code,pr.name AS route_name,pr.active AS route_active,
      (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(pr.laboratory_id,pr.id) AND v.status='publicada') AS route_published_version
      FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      LEFT JOIN catalog_item_routing x ON (x.laboratory_id,x.catalog_item_id)=(ci.laboratory_id,ci.id)
      LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(x.laboratory_id,x.line_id)
      LEFT JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(x.laboratory_id,x.route_id)
      WHERE ci.laboratory_id=$1 ORDER BY ci.category,cv.display_name`, [lab])).rows;
    const routes = (await c.query(`SELECT r.id,r.code,r.name,r.line_id,r.active,
      (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') AS published_version
      FROM production_routes r WHERE r.laboratory_id=$1 ORDER BY r.code`, [lab])).rows;
    const lines = (await c.query('SELECT id,code,label,active FROM production_lines WHERE laboratory_id=$1 ORDER BY code', [lab])).rows;
    // Rutas alternas vigentes que declaró el laboratorio (bloque D, opción c): quien revisa solo puede ajustar hacia ellas.
    const alternas = (await c.query(`SELECT a.id,a.catalog_item_id,a.route_id,r.code,r.name,r.active,pl.code AS line_code,pl.label AS line_label,
      (SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') AS published_version,
      a.reason,${isoText('a.declared_at')} AS declared_at,u.display_name AS declared_by,a.when_metal,a.when_proof_code,a.when_with_proof,
      (SELECT t.label FROM tech_catalog_items t WHERE t.laboratory_id=a.laboratory_id AND t.catalog_key='pruebas' AND t.code=a.when_proof_code) AS when_proof_label
      FROM catalog_item_route_alternates a JOIN production_routes r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.route_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
      LEFT JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.declared_by)
      WHERE a.laboratory_id=$1 AND a.retired_at IS NULL ORDER BY r.code`, [lab])).rows;
    return {
      items: items.map(({revision, line_id, line_code, line_label, route_id, route_code, route_name, route_active, route_published_version, ...i}) => ({...i,
        assignment: route_id ? {revision, line: {id: line_id, code: line_code, label: line_label},
          route: {id: route_id, code: route_code, name: route_name, active: route_active, published_version: route_published_version}} : null,
        alternates: alternas.filter(a => a.catalog_item_id === i.catalog_item_id).map(({catalog_item_id, ...a}) => a)})),
      routes, lines, puede_editar: puedeEditar(auth)};
  });

  // Detalle de partida (UP): ruta congelada, avance por nodo desde los eventos, regresos, retrabajos y materiales.
  read('/api/v1/produccion/rutas/partidas', LEER_PRODUCCION, async (c) => {
    const items = (await c.query(`SELECT pu.id AS unit_id,pu.code,oa.folio,cv.display_name AS work_name,pr.id AS route_id,pr.code AS route_code,pr.name AS route_name,
      pu.route_version,n.label AS node_label,s.label AS station_label,pu.status,pu.quality_status
      FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id)
      JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal)
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.status IN ('en_flujo','lista') ORDER BY pu.unit_number`, [lab])).rows;
    return {items};
  });

  // Detalle de una UP: lo usa el detalle de la unidad del tablero (SPEC-PRODUCCION RP-14, D-P12 corregida por David el
  // 2026-11-28) en /produccion/unidades/:id/detalle. La ruta vieja de partidas se retira con Detalle de partida.
  const detalleUnidad = async (c, req) => {
    const {id} = parse(idParam, req.params);
    const unit = (await c.query(`SELECT pu.id AS unit_id,pu.code,oa.folio,pu.order_id,cv.display_name AS work_name,wv.quantity::text AS quantity,wv.unit,
      pu.route_id,pr.code AS route_code,pr.name AS route_name,pr.variant AS route_variant,pu.route_version,v.status AS version_status,
      pu.node_ordinal,pu.status,pu.quality_status,${isoText('pu.entered_at')} AS entered_at,${isoText('pu.delivered_at')} AS delivered_at,pu.work_id,
      wv.catalog_item_id,wv.catalog_item_version
      FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id)
      JOIN route_versions v ON (v.laboratory_id,v.route_id,v.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
      WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, id])).rows[0];
    if (!unit) throw new ApiError(404, 'NO_ENCONTRADO');
    const nodes = await nodosVersion(c, config, unit.route_id, unit.route_version);
    const events = (await c.query(`SELECT e.seq,e.type,e.from_node,e.to_node,e.return_type,e.cause,${isoText('e.at')} AS at,u.display_name AS actor
      FROM production_unit_events e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id) WHERE e.laboratory_id=$1 AND e.unit_id=$2 ORDER BY e.seq`, [lab, id])).rows;
    const entregada = unit.status === 'entregada';
    const timeline = nodes.map(n => {
      const entrada = events.filter(e => e.type === 'entrada' && e.to_node === n.ordinal).at(-1) ?? null;
      const despues = e => entrada && e.seq > entrada.seq;
      const inicio = events.find(e => e.type === 'inicio' && e.from_node === n.ordinal && despues(e)) ?? null;
      const salida = events.find(e => e.type === 'salida' && e.from_node === n.ordinal && despues(e)) ?? null;
      const fin = salida ?? (entregada && n.ordinal === unit.node_ordinal ? events.find(e => e.type === 'entregada') : null) ?? null;
      let estado = 'pendiente';
      if (n.ordinal === unit.node_ordinal) estado = entregada ? 'completado' : unit.status === 'cancelada' ? 'cancelada' : unit.status === 'lista' ? 'lista' : 'en_proceso';
      else if (n.ordinal < unit.node_ordinal) estado = salida ? 'completado' : 'omitido';
      const real = entrada && fin ? Math.round((Date.parse(fin.at) - Date.parse(entrada.at)) / 60000) : null;
      return {ordinal: n.ordinal, node_code: n.node_code, label: n.label, node_type: n.node_type, station_code: n.station_code, station_label: n.station_label,
        station_kind: n.station_kind, estimated_minutes: n.estimated_minutes, estado, entered_at: estado === 'pendiente' ? null : entrada?.at ?? null,
        started_at: estado === 'pendiente' ? null : inicio?.at ?? null, exited_at: estado === 'pendiente' ? null : fin?.at ?? null,
        real_minutes: estado === 'pendiente' ? null : real};
    });
    const etiquetaNodo = o => nodes.find(n => n.ordinal === o)?.label ?? (o ? `nodo ${o}` : null);
    const regresos = events.filter(e => e.type === 'regreso' && e.return_type !== 'retrabajo')
      .map(e => ({seq: e.seq, at: e.at, from: etiquetaNodo(e.from_node), to: etiquetaNodo(e.to_node), return_type: e.return_type, cause: e.cause, actor: e.actor}));
    const reworks = (await c.query(`SELECT r.code,r.status,r.origin,r.reason,s.label AS station_label,${isoText('r.created_at')} AS created_at,${isoText('r.completed_at')} AS completed_at
      FROM reworks r JOIN stations s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.station_id) WHERE r.laboratory_id=$1 AND r.unit_id=$2 ORDER BY r.created_at`, [lab, id])).rows;
    // Material: receta vigente de la variante (cantidad por unidad × cantidad del trabajo) y reservas reales del trabajo.
    const recipe = (await c.query(`SELECT l.route_node AS node_code,s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,l.unit,l.quantity::text AS per_unit,
      (l.quantity*$4::numeric)::text AS required
      FROM recipes rc JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
      JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
      WHERE rc.laboratory_id=$1 AND rc.catalog_item_id=$2 AND rc.catalog_item_version=$3 ORDER BY l.line`, [lab, unit.catalog_item_id, unit.catalog_item_version, unit.quantity])).rows;
    // Reservas vigentes del trabajo por artículo: tras corregir con material entregado (040) la surtida anterior convive con una
    // pendiente; se suman y el estado es el de la pendiente si la hay.
    const reservations = (await c.query(`SELECT r.sku_id,s.code AS sku_code,s.display_name AS sku_name,r.unit,sum(r.quantity)::text AS quantity,sum(r.fulfilled)::text AS fulfilled,
      sum(r.quantity-r.fulfilled)::text AS pending,
      CASE WHEN bool_or(r.status='faltante') THEN 'faltante' WHEN bool_or(r.status='reservada') THEN 'reservada' ELSE 'surtida' END AS status
      FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
      WHERE r.laboratory_id=$1 AND r.work_id=$2 AND r.status<>'cancelada' GROUP BY r.sku_id,s.code,s.display_name,r.unit ORDER BY s.code`, [lab, unit.work_id])).rows;
    const skus = [...new Set([...recipe.map(r => r.sku_id), ...reservations.map(r => r.sku_id)])];
    const materials = skus.map(skuId => {
      const rec = recipe.find(r => r.sku_id === skuId), res = reservations.find(r => r.sku_id === skuId);
      const nodo = rec?.node_code ? nodes.find(n => n.node_code === rec.node_code) : null;
      return {sku_code: rec?.sku_code ?? res.sku_code, sku_name: rec?.sku_name ?? res.sku_name, unit: rec?.unit ?? res.unit,
        node_code: rec?.node_code ?? null, node_label: nodo?.label ?? null, per_unit: rec?.per_unit ?? null, required: rec?.required ?? null,
        reserved: res?.quantity ?? null, fulfilled: res?.fulfilled ?? null, pending: res?.pending ?? null, reservation_status: res?.status ?? null};
    });
    const {work_id, catalog_item_id, catalog_item_version, ...u} = unit;
    return {unit: u, nodes: timeline, regresos, retrabajos: reworks, materials};
  };
  read('/api/v1/produccion/rutas/partidas/:id', LEER_PRODUCCION, detalleUnidad);
  read('/api/v1/produccion/unidades/:id/detalle', LEER_PRODUCCION, detalleUnidad);

  // ═════════════════════════════════════════ ESTACIONES ═══════════════════════════════════════════
  const estacionReceipt = receiptFrom({operation_id: z.string(), station_id: z.string(), station_code: z.string(), revision: z.string()});

  command('/api/v1/produccion/estaciones', {
    name: 'crearEstacion', permissions: CONFIGURAR,
    schema: z.strictObject({code: z.string().max(60).nullable().optional(), label: texto(400), description: textoNulo(1000), kind: z.enum(TIPOS_ESTACION).optional().default('operativa'),
      on_board: z.boolean().optional().default(true), responsible_user_id: uuid.nullable().optional(), site_id: uuid.nullable().optional()}),
    receipt: estacionReceipt,
    execute: ({client: c, auth, key, body}) => conGuardas(async () => {
      const label = etiqueta(body.label, {campo: 'el nombre de la estación', max: 80});
      const description = opcional(body.description, {campo: 'la descripción', max: 200}) ?? null;
      await responsableValido(c, body.responsible_user_id);
      await sedeValida(c, body.site_id);
      if (body.kind !== 'operativa') {
        const otra = (await c.query('SELECT label FROM stations WHERE laboratory_id=$1 AND kind=$2 AND active', [lab, body.kind])).rows[0];
        if (otra) fail(409, body.kind === 'calidad' ? 'ESTACION_CALIDAD_UNICA' : 'ESTACION_ENTREGA_UNICA', `ya existe la estación activa de ${body.kind} «${otra.label}»; solo puede haber una`);
      }
      const usados = new Set((await c.query('SELECT code FROM stations WHERE laboratory_id=$1', [lab])).rows.map(r => r.code));
      let code = body.code ? String(body.code).trim() : null;
      if (code) {
        if (!CODIGO_ESTACION.test(code)) fail(422, 'CODIGO_INVALIDO', 'el código de estación usa minúsculas, números y _, empieza con letra (2 a 31 caracteres)');
        if (usados.has(code)) fail(409, 'CODIGO_DUPLICADO', `ya existe una estación con el código ${code}`);
      } else code = codigoLibre(codigoMaestro(label, 'est'), usados);
      const ordinal = (await c.query('SELECT least(coalesce(max(ordinal),0)+10,1000) AS o FROM stations WHERE laboratory_id=$1', [lab])).rows[0].o;
      const id = randomUUID();
      await c.query(`INSERT INTO stations(laboratory_id,id,code,label,description,kind,ordinal,on_board,responsible_user_id,site_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [lab, id, code, label, description, body.kind, ordinal, body.on_board, body.responsible_user_id ?? null, body.site_id ?? null]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'estacion', entityId: id, action: 'estacion_creada',
        data: {code, label, kind: body.kind}});
      return {status: 201, result: {operation_id: key, station_id: id, station_code: code, revision: '1'}};
    }),
  });

  // Reordenar: lista completa de estaciones en el nuevo orden, cada una con su revisión esperada.
  command('/api/v1/produccion/estaciones/orden', {
    name: 'ordenarEstaciones', permissions: CONFIGURAR,
    schema: z.strictObject({items: z.array(z.strictObject({id: uuid, expected_revision: revision})).min(1).max(100)}),
    receipt: receiptFrom({operation_id: z.string(), updated: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const actuales = (await c.query('SELECT id,code,ordinal,revision::text AS revision FROM stations WHERE laboratory_id=$1 ORDER BY id FOR UPDATE', [lab])).rows;
      const ids = body.items.map(i => i.id);
      if (new Set(ids).size !== ids.length || ids.length !== actuales.length || actuales.some(s => !ids.includes(s.id))) {
        fail(409, 'ESTACIONES_CAMBIARON', 'la lista de estaciones cambió; recarga antes de ordenar');
      }
      for (const it of body.items) {
        const s = actuales.find(x => x.id === it.id);
        if (s.revision !== it.expected_revision) fail(409, 'REVISION_CAMBIO', `la estación ${s.code} cambió (revisión vigente ${s.revision}); recarga antes de ordenar`);
      }
      let updated = 0;
      for (const [i, it] of body.items.entries()) {
        const ordinal = Math.min((i + 1) * 10, 1000);
        const s = actuales.find(x => x.id === it.id);
        if (s.ordinal === ordinal) continue;
        await c.query('UPDATE stations SET ordinal=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, it.id, ordinal]);
        updated += 1;
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'estacion', action: 'estaciones_ordenadas',
        data: {orden: body.items.map(i => actuales.find(x => x.id === i.id).code)}});
      return {status: 200, result: {operation_id: key, updated: String(updated)}};
    },
  });

  command('/api/v1/produccion/estaciones/:id', {
    name: 'guardarEstacion', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, label: texto(400).optional(), description: textoNulo(1000), kind: z.enum(TIPOS_ESTACION).optional(),
      on_board: z.boolean().optional(), responsible_user_id: uuid.nullable().optional(), site_id: uuid.nullable().optional(), active: z.boolean().optional()}),
    receipt: estacionReceipt,
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const s = (await c.query(`SELECT id,code,label,description,kind,on_board,responsible_user_id,site_id,active,revision::text AS revision
        FROM stations WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [lab, params.id])).rows[0];
      if (!s) fail(404, 'NO_ENCONTRADO', 'la estación no existe');
      if (s.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la estación cambió (revisión vigente ${s.revision}); recarga antes de guardar`);
      const nuevo = {
        label: body.label === undefined ? undefined : etiqueta(body.label, {campo: 'el nombre de la estación', max: 80}),
        description: opcional(body.description, {campo: 'la descripción', max: 200}),
        kind: body.kind, on_board: body.on_board, responsible_user_id: body.responsible_user_id, site_id: body.site_id, active: body.active,
      };
      const cambios = Object.fromEntries(Object.entries(nuevo).filter(([k, v]) => cambio(s[k], v)).map(([k, v]) => [k, [s[k], v]]));
      if (!Object.keys(cambios).length) return {status: 200, result: {operation_id: key, station_id: s.id, station_code: s.code, revision: s.revision}};
      if (cambios.responsible_user_id) await responsableValido(c, nuevo.responsible_user_id);
      if (cambios.site_id) await sedeValida(c, nuevo.site_id);
      const kind = nuevo.kind ?? s.kind, active = nuevo.active ?? s.active;
      if (cambios.kind || (cambios.active && !active)) {
        const ups = await upQueUsan(c, s.id), publicadas = await publicadasQueUsan(c, s.id);
        if (cambios.kind && (ups.length || publicadas.length)) {
          fail(409, 'ESTACION_EN_USO', `no se cambia el tipo de una estación en uso (${listado([...publicadas, ...ups])}); el tipo define las compuertas de Calidad y Entrega`);
        }
        if (cambios.active && ups.length) fail(409, 'ESTACION_CON_UP_EN_CURSO', `la estación tiene ${ups.length} UP en curso (${listado(ups)}); avance, regresa o entrega esas unidades antes de desactivarla`);
        if (cambios.active && publicadas.length) fail(409, 'ESTACION_EN_RUTA_PUBLICADA', `la estación se usa en ${listado(publicadas)}; publica versiones sin ella antes de desactivarla`);
      }
      if (active && kind !== 'operativa' && (cambios.kind || cambios.active)) {
        const otra = (await c.query('SELECT label FROM stations WHERE laboratory_id=$1 AND kind=$2 AND active AND id<>$3', [lab, kind, s.id])).rows[0];
        if (otra) fail(409, kind === 'calidad' ? 'ESTACION_CALIDAD_UNICA' : 'ESTACION_ENTREGA_UNICA', `ya existe la estación activa de ${kind} «${otra.label}»; solo puede haber una`);
      }
      const r = (await c.query(`UPDATE stations SET label=$3,description=$4,kind=$5,on_board=$6,responsible_user_id=$7,site_id=$8,active=$9,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision`, [lab, s.id,
        nuevo.label ?? s.label, nuevo.description === undefined ? s.description : nuevo.description, kind, nuevo.on_board ?? s.on_board,
        nuevo.responsible_user_id === undefined ? s.responsible_user_id : nuevo.responsible_user_id, nuevo.site_id === undefined ? s.site_id : nuevo.site_id, active])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'estacion', entityId: s.id,
        action: cambios.active ? (active ? 'estacion_activada' : 'estacion_desactivada') : 'estacion_guardada', data: {code: s.code, cambios}});
      return {status: 200, result: {operation_id: key, station_id: s.id, station_code: s.code, revision: r.revision}};
    }),
  });

  // ═════════════════════════════════════════ LÍNEAS ═══════════════════════════════════════════════
  const lineaReceipt = receiptFrom({operation_id: z.string(), line_id: z.string(), line_code: z.string(), revision: z.string()});

  command('/api/v1/produccion/lineas', {
    name: 'crearLinea', permissions: CONFIGURAR,
    schema: z.strictObject({code: z.string().max(60).nullable().optional(), label: texto(400)}),
    receipt: lineaReceipt,
    execute: ({client: c, auth, key, body}) => conGuardas(async () => {
      const label = etiqueta(body.label, {campo: 'el nombre de la línea', max: 80});
      const usados = new Set((await c.query('SELECT code FROM production_lines WHERE laboratory_id=$1', [lab])).rows.map(r => r.code));
      let code = body.code ? String(body.code).trim() : null;
      if (code) {
        if (!CODIGO_LINEA.test(code)) fail(422, 'CODIGO_INVALIDO', 'el código de línea usa minúsculas, números y _, empieza con letra (2 a 31 caracteres)');
        if (usados.has(code)) fail(409, 'CODIGO_DUPLICADO', `ya existe una línea con el código ${code}`);
      } else code = codigoLibre(codigoMaestro(label, 'linea'), usados);
      const id = randomUUID();
      await c.query('INSERT INTO production_lines(laboratory_id,id,code,label) VALUES($1,$2,$3,$4)', [lab, id, code, label]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'linea', entityId: id, action: 'linea_creada', data: {code, label}});
      return {status: 201, result: {operation_id: key, line_id: id, line_code: code, revision: '1'}};
    }),
  });

  command('/api/v1/produccion/lineas/:id', {
    name: 'guardarLinea', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, label: texto(400).optional(), active: z.boolean().optional()}),
    receipt: lineaReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const l = (await c.query('SELECT id,code,label,active,revision::text AS revision FROM production_lines WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, params.id])).rows[0];
      if (!l) fail(404, 'NO_ENCONTRADO', 'la línea no existe');
      if (l.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la línea cambió (revisión vigente ${l.revision}); recarga antes de guardar`);
      const label = body.label === undefined ? undefined : etiqueta(body.label, {campo: 'el nombre de la línea', max: 80});
      const cambios = {};
      if (cambio(l.label, label)) cambios.label = [l.label, label];
      if (cambio(l.active, body.active)) cambios.active = [l.active, body.active];
      if (!Object.keys(cambios).length) return {status: 200, result: {operation_id: key, line_id: l.id, line_code: l.code, revision: l.revision}};
      if (cambios.active && !body.active) {
        const rutas = (await c.query('SELECT code FROM production_routes WHERE laboratory_id=$1 AND line_id=$2 AND active ORDER BY code', [lab, l.id])).rows.map(r => r.code);
        if (rutas.length) fail(409, 'LINEA_CON_RUTAS_ACTIVAS', `la línea tiene rutas activas (${listado(rutas)}); desactívelas o muévelas antes`);
        const variantes = (await c.query(`SELECT cv.display_name FROM catalog_item_routing x JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(x.laboratory_id,x.catalog_item_id)
          JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
          WHERE x.laboratory_id=$1 AND x.line_id=$2 ORDER BY 1`, [lab, l.id])).rows.map(r => r.display_name);
        if (variantes.length) fail(409, 'LINEA_EN_RUTEO', `variantes del catálogo usan la línea (${listado(variantes)}); reasígnelas antes`);
      }
      const r = (await c.query('UPDATE production_lines SET label=$3,active=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision',
        [lab, l.id, label ?? l.label, body.active ?? l.active])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'linea', entityId: l.id,
        action: cambios.active ? (body.active ? 'linea_activada' : 'linea_desactivada') : 'linea_guardada', data: {code: l.code, cambios}});
      return {status: 200, result: {operation_id: key, line_id: l.id, line_code: l.code, revision: r.revision}};
    },
  });

  // ═════════════════════════════════════════ RUTAS Y VERSIONES ════════════════════════════════════
  const rutaReceipt = receiptFrom({operation_id: z.string(), route_id: z.string(), route_code: z.string(), version: z.string().nullable(), revision: z.string(),
    archived_version: z.string().nullable(), units_in_progress_previous: z.string(), nodes: z.string()});
  const respuesta = (key, route, revisionActual, extra = {}) => ({operation_id: key, route_id: route.id, route_code: route.code, version: null, revision: revisionActual,
    archived_version: null, units_in_progress_previous: '0', nodes: '0', ...extra});

  // Nueva ruta: datos + borrador v1 con sus nodos (el editor del prototipo guarda ambos con «Guardar borrador»).
  command('/api/v1/produccion/rutas', {
    name: 'crearRuta', permissions: CONFIGURAR,
    schema: z.strictObject({code: z.string().max(60).nullable().optional(), name: texto(400), line_id: uuid, variant: textoNulo(1000), notes: textoNulo(4000),
      nodes: nodosSchema.optional().default([])}),
    receipt: rutaReceipt,
    execute: ({client: c, auth, key, body}) => conGuardas(async () => {
      const name = etiqueta(body.name, {campo: 'el nombre de la ruta', max: 160});
      const variant = opcional(body.variant, {campo: 'la variante', max: 160}) ?? null;
      const notes = opcional(body.notes, {campo: 'las notas', max: 2000}) ?? null;
      const line = await lineaActiva(c, body.line_id, {lock: true});
      const nodos = await normalizarNodos(c, body.nodes);
      const usados = new Set((await c.query('SELECT code FROM production_routes WHERE laboratory_id=$1', [lab])).rows.map(r => r.code));
      let code = body.code ? String(body.code).trim().toUpperCase() : null;
      if (code) {
        if (!CODIGO_RUTA.test(code)) fail(422, 'CODIGO_INVALIDO', 'el código de ruta usa mayúsculas, números y guiones, empieza con letra (3 a 40 caracteres)');
        if (usados.has(code)) fail(409, 'CODIGO_DUPLICADO', `ya existe una ruta con el código ${code}`);
      } else {
        const prefijo = `R-${line.code.toUpperCase().replace(/_/g, '-')}`.slice(0, 34);
        const max = [...usados].filter(x => x.startsWith(`${prefijo}-`)).map(x => Number(x.slice(prefijo.length + 1))).filter(Number.isInteger).reduce((a, b) => Math.max(a, b), 0);
        code = `${prefijo}-${String(max + 1).padStart(3, '0')}`;
      }
      const id = randomUUID();
      await c.query('INSERT INTO production_routes(laboratory_id,id,code,name,line_id,variant) VALUES($1,$2,$3,$4,$5,$6)', [lab, id, code, name, line.id, variant]);
      await c.query("INSERT INTO route_versions(laboratory_id,route_id,version,status,notes,created_by) VALUES($1,$2,1,'borrador',$3,$4)", [lab, id, notes, auth.user_id]);
      await escribirNodos(c, id, 1, nodos);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: id, action: 'ruta_creada',
        data: {code, name, line: line.code, nodes: nodos.length}});
      return {status: 201, result: respuesta(key, {id, code}, '1', {version: '1', nodes: String(nodos.length)})};
    }),
  });

  // Datos de la ruta: nombre, variante (descriptiva), línea y activación.
  command('/api/v1/produccion/rutas/:id', {
    name: 'guardarRuta', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, name: texto(400).optional(), variant: textoNulo(1000), line_id: uuid.optional(), active: z.boolean().optional()}),
    receipt: rutaReceipt,
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const cambios = await aplicarDatosRuta(c, route, body);
      if (!cambios) return {status: 200, result: respuesta(key, route, route.revision)};
      const rev = (await c.query('SELECT revision::text AS r FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, route.id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id,
        action: cambios.active ? (cambios.active[1] ? 'ruta_activada' : 'ruta_desactivada') : 'ruta_guardada', data: {code: route.code, cambios}});
      return {status: 200, result: respuesta(key, route, rev)};
    }),
  });

  // Borrador nuevo: copia de la versión publicada o vacío. A lo sumo un borrador por ruta.
  command('/api/v1/produccion/rutas/:id/versiones', {
    name: 'crearBorradorRuta', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, origen: z.enum(['publicada', 'vacia']), notes: textoNulo(4000)}),
    receipt: rutaReceipt,
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const versiones = (await c.query('SELECT version,status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 ORDER BY version', [lab, route.id])).rows;
      const borrador = versiones.find(v => v.status === 'borrador');
      if (borrador) fail(409, 'BORRADOR_EXISTENTE', `la ruta ya tiene el borrador v${borrador.version}; edítelo o descártalo`);
      const publicada = versiones.find(v => v.status === 'publicada');
      if (body.origen === 'publicada' && !publicada) fail(409, 'SIN_VERSION_PUBLICADA', 'la ruta no tiene versión publicada; crea un borrador vacío');
      const version = (versiones.at(-1)?.version ?? 0) + 1;
      const notes = opcional(body.notes, {campo: 'las notas', max: 2000}) ?? (body.origen === 'publicada' ? `Borrador a partir de v${publicada.version}.` : null);
      await c.query("INSERT INTO route_versions(laboratory_id,route_id,version,status,notes,created_by) VALUES($1,$2,$3,'borrador',$4,$5)", [lab, route.id, version, notes, auth.user_id]);
      let copiados = 0;
      if (body.origen === 'publicada') {
        copiados = (await c.query(`INSERT INTO route_nodes(laboratory_id,route_id,version,ordinal,node_code,label,station_id,node_type,estimated_minutes)
          SELECT laboratory_id,route_id,$3,ordinal,node_code,label,station_id,node_type,estimated_minutes FROM route_nodes
          WHERE laboratory_id=$1 AND route_id=$2 AND version=$4`, [lab, route.id, version, publicada.version])).rowCount;
      }
      const rev = await tocarRuta(c, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'borrador_creado',
        data: {code: route.code, version: String(version), origen: body.origen, desde: publicada && body.origen === 'publicada' ? String(publicada.version) : null}});
      return {status: 201, result: respuesta(key, route, rev, {version: String(version), nodes: String(copiados)})};
    }),
  });

  // Guardar borrador: reemplaza la secuencia completa de nodos (agregar, quitar, reordenar, tipo, estación, minutos) y,
  // opcionalmente, notas y datos de la ruta, en una sola transacción.
  command('/api/v1/produccion/rutas/:id/versiones/:version', {
    name: 'guardarVersionRuta', params: versionParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, notes: textoNulo(4000), nodes: nodosSchema,
      ruta: z.strictObject({name: texto(400).optional(), variant: textoNulo(1000), line_id: uuid.optional()}).optional()}),
    receipt: rutaReceipt,
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const v = await versionDe(c, route.id, params.version);
      if (v.status !== 'borrador') fail(409, 'VERSION_NO_EDITABLE', `la versión v${v.version} está ${v.status}; crea un borrador para modificarla`);
      const nodos = await normalizarNodos(c, body.nodes);
      const datos = body.ruta ? await aplicarDatosRuta(c, route, body.ruta) : null;
      const notes = opcional(body.notes, {campo: 'las notas', max: 2000});
      if (notes !== undefined && notes !== v.notes) await c.query('UPDATE route_versions SET notes=$4 WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, route.id, v.version, notes]);
      await escribirNodos(c, route.id, v.version, nodos);
      const rev = datos ? (await c.query('SELECT revision::text AS r FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, route.id])).rows[0].r : await tocarRuta(c, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'borrador_guardado',
        data: {code: route.code, version: String(v.version), nodes: nodos.map(n => `${n.node_code}@${n.station_id.slice(0, 8)}`), ruta: datos}});
      return {status: 200, result: respuesta(key, route, rev, {version: String(v.version), nodes: String(nodos.length)})};
    }),
  });

  command('/api/v1/produccion/rutas/:id/versiones/:version/publicacion', {
    name: 'publicarVersionRuta', params: versionParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, notes: textoNulo(4000)}),
    receipt: rutaReceipt,
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const v = await versionDe(c, route.id, params.version);
      transition(TRANSICIONES_VERSION, v.status, 'publicada');
      // Las estaciones de la versión quedan bloqueadas (compartido) hasta el commit: no pueden desactivarse a la vez.
      await c.query(`SELECT s.id FROM stations s WHERE s.laboratory_id=$1 AND s.id IN (SELECT n.station_id FROM route_nodes n
        WHERE n.laboratory_id=$1 AND n.route_id=$2 AND n.version=$3) ORDER BY s.id FOR SHARE`, [lab, route.id, v.version]);
      const notes = opcional(body.notes, {campo: 'las notas', max: 2000});
      if (notes !== undefined && notes !== v.notes) await c.query('UPDATE route_versions SET notes=$4 WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, route.id, v.version, notes]);
      const resultado = await validarVersion(c, config, route, v.version);
      if (!resultado.publicable) fail(422, 'VALIDACION_FALLIDA', `no se puede publicar v${v.version}: ${resumenBloqueos(resultado)}`);
      const anterior = (await c.query(`SELECT version FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND status='publicada' FOR UPDATE`, [lab, route.id])).rows[0];
      let enCurso = 0;
      if (anterior) {
        await c.query(`UPDATE route_versions SET status='archivada',archived_at=clock_timestamp() WHERE laboratory_id=$1 AND route_id=$2 AND version=$3`, [lab, route.id, anterior.version]);
        enCurso = (await c.query(`SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND route_id=$2 AND route_version=$3 AND status IN ('en_flujo','lista')`,
          [lab, route.id, anterior.version])).rows[0].n;
      }
      await c.query(`UPDATE route_versions SET status='publicada',published_by=$4,published_at=clock_timestamp() WHERE laboratory_id=$1 AND route_id=$2 AND version=$3`,
        [lab, route.id, v.version, auth.user_id]);
      const rev = await tocarRuta(c, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'version_publicada',
        data: {code: route.code, version: String(v.version), archivada: anterior ? String(anterior.version) : null, up_en_curso_version_anterior: String(enCurso)}});
      await notify(c, config, {kind: 'produccion.ruta_publicada', severity: 'info', module: MODULO, title: `Ruta ${route.code} · v${v.version} publicada`,
        body: anterior ? `Archiva v${anterior.version}; ${enCurso} UP en curso conservan v${anterior.version}.` : 'Primera versión publicada de la ruta.',
        entity: 'ruta', entityId: route.id, audience: 'produccion.leer'});
      return {status: 200, result: respuesta(key, route, rev, {version: String(v.version), archived_version: anterior ? String(anterior.version) : null,
        units_in_progress_previous: String(enCurso)})};
    }),
  });

  // Archivar la versión publicada sin reemplazo: la ruta queda sin versión asignable (las UP en curso no cambian).
  command('/api/v1/produccion/rutas/:id/versiones/:version/archivo', {
    name: 'archivarVersionRuta', params: versionParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: rutaReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const v = await versionDe(c, route.id, params.version);
      transition(TRANSICIONES_VERSION, v.status, 'archivada');
      const asignadas = await asignadaEnCatalogo(c, route.id);
      if (asignadas.length) fail(409, 'RUTA_ASIGNADA_EN_CATALOGO', `variantes del catálogo usan esta ruta (${listado(asignadas)}); reasígnelas o publica una versión nueva en lugar de archivar`);
      await c.query(`UPDATE route_versions SET status='archivada',archived_at=clock_timestamp() WHERE laboratory_id=$1 AND route_id=$2 AND version=$3`, [lab, route.id, v.version]);
      const rev = await tocarRuta(c, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'version_archivada', data: {code: route.code, version: String(v.version)}});
      return {status: 200, result: respuesta(key, route, rev, {version: String(v.version)})};
    },
  });

  command('/api/v1/produccion/rutas/:id/versiones/:version/descarte', {
    name: 'descartarBorradorRuta', params: versionParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: rutaReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const route = await rutaParaActualizar(c, params.id, body.expected_revision);
      const v = await versionDe(c, route.id, params.version);
      if (v.status !== 'borrador') fail(409, 'TRANSICION_INVALIDA', `solo se descartan borradores; v${v.version} está ${v.status}`);
      const nodos = (await c.query('DELETE FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, route.id, v.version])).rowCount;
      await c.query('DELETE FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=$3', [lab, route.id, v.version]);
      const rev = await tocarRuta(c, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruta', entityId: route.id, action: 'borrador_descartado',
        data: {code: route.code, version: String(v.version), nodes: String(nodos)}});
      return {status: 200, result: respuesta(key, route, rev, {version: String(v.version)})};
    },
  });

  // ═════════════════════════════════════════ RUTEO DEL CATÁLOGO ═══════════════════════════════════
  // Variante → línea + ruta con versión publicada, compatibles entre sí (SPEC-02 §9.4). Sin desasignación.
  command('/api/v1/produccion/ruteo/:id', {
    name: 'guardarAsignacionRuta', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({expected_revision: revision, line_id: uuid, route_id: uuid}),
    receipt: receiptFrom({operation_id: z.string(), catalog_item_id: z.string(), line_id: z.string(), route_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const item = (await c.query(`SELECT ci.id,cv.display_name FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
        WHERE ci.laboratory_id=$1 AND ci.id=$2`, [lab, params.id])).rows[0];
      if (!item) fail(404, 'NO_ENCONTRADO', 'la variante del catálogo no existe');
      const actual = (await c.query('SELECT line_id,route_id,revision::text AS revision FROM catalog_item_routing WHERE laboratory_id=$1 AND catalog_item_id=$2 FOR UPDATE',
        [lab, item.id])).rows[0];
      const vigente = actual?.revision ?? '0';
      if (vigente !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la asignación cambió (revisión vigente ${vigente}); recarga antes de guardar`);
      if (actual && actual.line_id === body.line_id && actual.route_id === body.route_id) {
        return {status: 200, result: {operation_id: key, catalog_item_id: item.id, line_id: body.line_id, route_id: body.route_id, revision: vigente}};
      }
      const line = await lineaActiva(c, body.line_id, {lock: true});
      const route = (await c.query(`SELECT r.id,r.code,r.line_id,r.active,(SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)
        AND v.status='publicada') AS published FROM production_routes r WHERE r.laboratory_id=$1 AND r.id=$2 FOR SHARE OF r`, [lab, body.route_id])).rows[0];
      if (!route) fail(422, 'RUTA_INVALIDA', 'la ruta no existe');
      if (route.line_id !== line.id) fail(422, 'RUTA_INCOMPATIBLE', `la ruta ${route.code} pertenece a otra línea; elige una ruta de la línea ${line.label}`);
      if (!route.active) fail(409, 'RUTA_INACTIVA', `la ruta ${route.code} está inactiva`);
      if (route.published === null) fail(409, 'RUTA_NO_PUBLICADA', `la ruta ${route.code} no tiene versión publicada; no se asignan borradores`);
      const r = actual
        ? (await c.query('UPDATE catalog_item_routing SET line_id=$3,route_id=$4,revision=revision+1 WHERE laboratory_id=$1 AND catalog_item_id=$2 RETURNING revision::text AS revision',
          [lab, item.id, line.id, route.id])).rows[0]
        : (await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id) VALUES($1,$2,$3,$4) RETURNING revision::text AS revision',
          [lab, item.id, line.id, route.id])).rows[0];
      // Si la ruta nueva era una alterna vigente de la variante, deja de serlo: una alterna no puede ser la ruta propuesta.
      const absorbida = (await c.query(`UPDATE catalog_item_route_alternates SET retired_at=clock_timestamp(),retired_by=$4,retire_reason=$5,retire_operation_id=$6
        WHERE laboratory_id=$1 AND catalog_item_id=$2 AND route_id=$3 AND retired_at IS NULL RETURNING id`,
      [lab, item.id, route.id, auth.user_id, 'Pasó a ser la ruta propuesta del catálogo', key])).rows[0]?.id ?? null;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruteo_catalogo', entityId: item.id, action: 'ruteo_asignado',
        data: {variante: item.display_name, linea: line.code, ruta: route.code, anterior: actual ? {line_id: actual.line_id, route_id: actual.route_id} : null,
          ...(absorbida ? {alterna_retirada: absorbida} : {})}});
      return {status: 200, result: {operation_id: key, catalog_item_id: item.id, line_id: line.id, route_id: route.id, revision: r.revision}};
    },
  });

  // Rutas alternas por variante (bloque D, opción c; decisión de David del 2026-10-05). Las declara el laboratorio, con motivo,
  // y son las únicas hacia las que quien revisa puede ajustar la ruta de un trabajo antes de incorporarlo (SPEC-02 §9.4: la
  // facultad de ajustar no inventa compatibilidad). Una alterna es una ruta activa con versión publicada, distinta de la
  // propuesta. Puede ser de otra línea: el trabajo toma entonces la línea de esa ruta. Se retiran con motivo y nunca se
  // borran. Las UP ya incorporadas conservan su ruta.
  command('/api/v1/produccion/ruteo/:id/alternas', {
    name: 'declararRutaAlterna', params: idParam, permissions: CONFIGURAR,
    // Condición opcional (220, PRO-57): con ella la alterna se usa sola al pasar a producción cuando el trabajo la cumple.
    schema: z.strictObject({route_id: uuid, reason: texto(500), when_metal: z.enum(['impreso', 'colado']).nullable().optional(),
      when_proof_code: z.string().trim().min(1).max(100).nullable().optional(), when_with_proof: z.boolean().nullable().optional()}),
    receipt: receiptFrom({operation_id: z.string(), alternate_id: z.string(), catalog_item_id: z.string(), route_id: z.string(),
      missing_recipe_nodes: z.array(z.string())}),
    execute: ({client: c, auth, key, params, body}) => conGuardas(async () => {
      const reason = etiqueta(body.reason, {campo: 'el motivo', max: 500});
      const item = (await c.query(`SELECT ci.id,cv.display_name FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
        WHERE ci.laboratory_id=$1 AND ci.id=$2`, [lab, params.id])).rows[0];
      if (!item) fail(404, 'NO_ENCONTRADO', 'la variante del catálogo no existe');
      const propuesta = (await c.query('SELECT route_id FROM catalog_item_routing WHERE laboratory_id=$1 AND catalog_item_id=$2 FOR SHARE', [lab, item.id])).rows[0];
      if (!propuesta) fail(409, 'SIN_RUTA_PROPUESTA', `${item.display_name} no tiene ruta propuesta: asígnela antes de declarar alternas`);
      const route = (await c.query(`SELECT r.id,r.code,r.active,pl.code AS line_code,(SELECT v.version FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)
        AND v.status='publicada') AS published FROM production_routes r JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id)
        WHERE r.laboratory_id=$1 AND r.id=$2 FOR SHARE OF r`, [lab, body.route_id])).rows[0];
      if (!route) fail(422, 'RUTA_INVALIDA', 'la ruta no existe');
      if (route.id === propuesta.route_id) fail(422, 'RUTA_YA_PROPUESTA', `${route.code} ya es la ruta propuesta de ${item.display_name}`);
      if (!route.active) fail(409, 'RUTA_INACTIVA', `la ruta ${route.code} está inactiva`);
      if (route.published === null) fail(409, 'RUTA_NO_PUBLICADA', `la ruta ${route.code} no tiene versión publicada; no se declaran borradores`);
      const metal = body.when_metal ?? null, prueba = body.when_proof_code ?? null, conPrueba = body.when_with_proof ?? null;
      if ((prueba === null) !== (conPrueba === null)) fail(422, 'CONDICION_INCOMPLETA', 'la condición de prueba indica la prueba y si el trabajo la lleva o no');
      if (prueba && !(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='pruebas' AND code=$2 AND active", [lab, prueba])).rowCount) {
        fail(422, 'PRUEBA_NO_VALIDA', 'la prueba de la condición no está activa en el catálogo de pruebas');
      }
      const id = randomUUID();
      await c.query(`INSERT INTO catalog_item_route_alternates(laboratory_id,id,catalog_item_id,route_id,reason,declared_by,declare_operation_id,when_metal,when_proof_code,when_with_proof)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [lab, id, item.id, route.id, reason, auth.user_id, key, metal, prueba, conPrueba]);
      const faltantes = await nodosFaltantesReceta(c, item.id, route.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruteo_catalogo', entityId: item.id, action: 'ruta_alterna_declarada',
        data: {variante: item.display_name, ruta: route.code, linea: route.line_code, motivo: reason, nodos_de_receta_faltantes: faltantes,
          ...(metal || prueba ? {condicion: {metal, prueba, con_prueba: conPrueba}} : {})}});
      return {status: 201, result: {operation_id: key, alternate_id: id, catalog_item_id: item.id, route_id: route.id, missing_recipe_nodes: faltantes}};
    }),
  });

  command('/api/v1/produccion/ruteo/alternas/:id/retiro', {
    name: 'retirarRutaAlterna', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({reason: texto(500)}),
    receipt: receiptFrom({operation_id: z.string(), alternate_id: z.string(), catalog_item_id: z.string(), route_id: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const reason = etiqueta(body.reason, {campo: 'el motivo del retiro', max: 500});
      const a = (await c.query(`SELECT a.id,a.catalog_item_id,a.route_id,a.retired_at,r.code,cv.display_name FROM catalog_item_route_alternates a
        JOIN production_routes r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.route_id)
        JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(a.laboratory_id,a.catalog_item_id)
        JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
        WHERE a.laboratory_id=$1 AND a.id=$2 FOR UPDATE OF a`, [lab, params.id])).rows[0];
      if (!a) fail(404, 'NO_ENCONTRADO', 'la ruta alterna no existe');
      if (a.retired_at) fail(409, 'ALTERNA_RETIRADA', 'la ruta alterna ya fue retirada');
      await c.query(`UPDATE catalog_item_route_alternates SET retired_at=clock_timestamp(),retired_by=$3,retire_reason=$4,retire_operation_id=$5
        WHERE laboratory_id=$1 AND id=$2`, [lab, a.id, auth.user_id, reason, key]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'ruteo_catalogo', entityId: a.catalog_item_id, action: 'ruta_alterna_retirada',
        data: {variante: a.display_name, ruta: a.code, motivo: reason}});
      return {status: 200, result: {operation_id: key, alternate_id: a.id, catalog_item_id: a.catalog_item_id, route_id: a.route_id}};
    },
  });
}
