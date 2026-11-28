// Contrato EXPLÍCITO de privilegios del runtime (innovatech_api) sobre relaciones de `public`, transcrito a
// mano de las sentencias GRANT/REVOKE de cada migración. No se deriva del catálogo que se valida: el
// verificador compara el catálogo contra esta lista. Una migración que conceda o retira privilegios del
// runtime DEBE actualizar esta lista en el mismo cambio; si no, migrate/seed la rechazarán.
//
// retira (opcional): {table:[…], columns:{tabla:[columnas]}} objetos que la migración borra; se descuentan de lo declarado antes.
// table: privilegios de tabla. columns: privilegios de columna sin el de tabla correspondiente.
// lockedUpdate: tablas con UPDATE nominal (necesario para SELECT … FOR UPDATE/SHARE) cuyo cambio real impide el
// disparador deny_runtime_update; se verifica también esa segunda capa.
// guardedBy: disparadores [nombre, función] que limitan una concesión de escritura; deben existir en su tabla, llamar a esa
// función y estar habilitados en modo normal (tgenabled O o A; D y R —solo réplica— no protegen).
import {readdir} from 'node:fs/promises';

// Migraciones 019+: cada una declara su contrato en src/privilegios/<misma base de nombre>.js, que exporta
// MIGRACION (nombre exacto del .sql) y PRIVILEGIOS (misma forma que las entradas de abajo). Se descubren por
// directorio para que cada módulo mantenga su propio contrato sin editar este archivo. Sigue siendo una
// transcripción explícita de los GRANT de la migración: nunca se deriva del catálogo que se valida.
const MODERN = {};
// Claves admitidas en un contrato PRIVILEGIOS: una desconocida (p. ej. un `retira` mal escrito) se ignoraría en silencio.
export const CLAVES_CONTRATO = Object.freeze(['table', 'columns', 'lockedUpdate', 'guardedBy', 'retira']);
export function validarClavesContrato(privilegios, nombre) {
  const desconocidas = Object.keys(privilegios ?? {}).filter(k => !CLAVES_CONTRATO.includes(k));
  if (desconocidas.length) {
    throw new Error(`Contrato de privilegios inválido: ${nombre} declara claves desconocidas (${desconocidas.join(', ')}); admitidas: ${CLAVES_CONTRATO.join(', ')}`);
  }
}
{
  const dir = new URL('./privilegios/', import.meta.url);
  const files = (await readdir(dir).catch(() => [])).filter(f => /^\d{3}_[a-z0-9_]+\.js$/.test(f)).sort();
  for (const file of files) {
    const spec = await import(new URL(file, dir).href);
    if (typeof spec.MIGRACION !== 'string' || spec.MIGRACION !== file.replace(/\.js$/, '.sql') || !spec.PRIVILEGIOS) {
      throw new Error(`Contrato de privilegios inválido: ${file}`);
    }
    validarClavesContrato(spec.PRIVILEGIOS, file);
    MODERN[spec.MIGRACION] = spec.PRIVILEGIOS;
  }
}
// Tablas de migraciones 019+ que el runtime puede leer (SELECT de tabla o de columna) o solo escribir.
export function modernRuntimeTables(appliedNames) {
  const applied = new Set(appliedNames), read = new Set(), write = new Set();
  for (const [name, spec] of Object.entries(MODERN)) {
    if (!applied.has(name)) continue;
    for (const [t, privileges] of Object.entries(spec.table ?? {})) (privileges.includes('SELECT') ? read : write).add(t);
    for (const [t, byPrivilege] of Object.entries(spec.columns ?? {})) (byPrivilege.SELECT ? read : write).add(t);
    for (const t of spec.retira?.table ?? []) { read.delete(t); write.delete(t); }
  }
  for (const t of read) write.delete(t);
  return {read: [...read], write: [...write]};
}

const LEGACY_RUNTIME_PRIVILEGES = Object.freeze({
  '001_capture.sql': {
    table: {
      laboratory_context: ['SELECT'], users: ['SELECT', 'UPDATE'], user_identities: ['SELECT', 'UPDATE'],
      dentists: ['SELECT', 'UPDATE'], user_dentist_links: ['SELECT', 'UPDATE'], user_grants: ['SELECT', 'UPDATE'],
      user_roles: ['SELECT', 'UPDATE'], role_permissions: ['SELECT', 'UPDATE'],
      sessions: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'], oidc_attempts: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
      catalog_items: ['SELECT', 'UPDATE'], catalog_item_versions: ['SELECT', 'UPDATE'],
      orders: ['SELECT', 'INSERT'], order_header_versions: ['SELECT', 'INSERT'], works: ['SELECT', 'INSERT'],
      work_versions: ['SELECT', 'INSERT'], operations: ['SELECT', 'INSERT'], work_assignments: ['INSERT'],
      business_events: ['INSERT'],
    },
    columns: {operations: {UPDATE: ['status', 'http_status', 'result', 'order_id']}},
    lockedUpdate: ['users', 'user_identities', 'user_grants', 'user_roles', 'role_permissions', 'user_dentist_links',
      'dentists', 'catalog_items', 'catalog_item_versions'],
  },
  '002_order_customers.sql': {
    table: {customers: ['SELECT', 'UPDATE'], customer_dentists: ['SELECT', 'UPDATE'], order_contexts: ['SELECT', 'UPDATE'],
      order_context_grants: ['SELECT', 'UPDATE'], order_context_orders: ['SELECT', 'UPDATE']},
    lockedUpdate: ['customers', 'customer_dentists', 'order_contexts', 'order_context_grants', 'order_context_orders'],
  },
  '004_manual_payment_grants.sql': {
    table: {order_context_grants: ['INSERT', 'DELETE'], manual_payment_grant_state: ['SELECT', 'INSERT'],
      manual_payment_grant_operations: ['SELECT', 'INSERT'], manual_payment_grant_events: ['SELECT', 'INSERT']},
    columns: {manual_payment_grant_state: {UPDATE: ['revision']}, manual_payment_grant_operations: {UPDATE: ['result']}},
    guardedBy: {order_context_grants: [['restrict_manual_grant', 'restrict_manual_grant_mutation']]},
  },
  '006_recipes_inventory.sql': {
    table: {commands: ['SELECT'], warehouses: ['SELECT', 'UPDATE'], skus: ['SELECT', 'UPDATE'], stock_lots: ['SELECT', 'UPDATE'],
      recipe_versions: ['SELECT', 'UPDATE'], recipes: ['SELECT', 'UPDATE'], recipe_lines: ['SELECT', 'UPDATE'],
      stock_movements: ['SELECT', 'INSERT'], stock_balances: ['SELECT', 'UPDATE'], stock_reservations: ['SELECT', 'INSERT'],
      business_events: ['SELECT'], event_deliveries: ['SELECT', 'INSERT']},
    columns: {stock_reservations: {UPDATE: ['fulfilled', 'status', 'updated_at']}, business_events: {UPDATE: ['published_at']}},
    lockedUpdate: ['warehouses', 'skus', 'stock_lots', 'recipe_versions', 'recipes', 'recipe_lines'],
  },
  '009_outbox_resilience_warehouse.sql': {columns: {business_events: {UPDATE: ['attempt_count', 'last_error', 'quarantined_at']}}},
  '010_backoff_mandatory_stock_lock.sql': {columns: {business_events: {UPDATE: ['next_attempt_at']}}},
  '011_event_resolutions_lock_notes.sql': {table: {event_resolutions: ['SELECT']}},
  '012_authorized_resolutions.sql': {table: {event_resolutions: ['SELECT'], resume_audit: ['SELECT']}},
  '013_resolution_validation_rectification.sql': {table: {resolution_rectifications: ['SELECT']}},
  '015_surtido_intent_closures.sql': {table: {surtido_intent_closures: ['SELECT', 'INSERT']}},
  '016_material_reception.sql': {
    table: {stock_receptions: ['SELECT', 'INSERT'], recepcion_intent_closures: ['SELECT', 'INSERT']},
    columns: {stock_lots: {INSERT: ['laboratory_id', 'id', 'sku_id', 'code', 'expires_at']}},
  },
  '018_resolution_intent_closures.sql': {table: {resolucion_intent_closures: ['SELECT', 'INSERT']}},
});
export const RUNTIME_PRIVILEGES_BY_MIGRATION = Object.freeze({...LEGACY_RUNTIME_PRIVILEGES, ...MODERN});

export const TABLE_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
export const COLUMN_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'];

// Privilegios esperados tras las migraciones aplicadas (por nombre). Las concesiones de tabla solo se añaden en
// el historial vigente; ninguna migración retira privilegios de tabla del runtime (017 retira EXECUTE de una
// función, fuera del alcance de esta lista).
export function expectedRuntimePrivileges(appliedNames) {
  const applied = new Set(appliedNames);
  const table = new Map(), columns = new Map(), lockedUpdate = new Set(), guardedBy = new Map();
  for (const [name, spec] of Object.entries(RUNTIME_PRIVILEGES_BY_MIGRATION)) {
    if (!applied.has(name)) continue;
    for (const [t, privileges] of Object.entries(spec.table ?? {})) {
      const set = table.get(t) ?? new Set(); privileges.forEach(p => set.add(p)); table.set(t, set);
    }
    for (const [t, byPrivilege] of Object.entries(spec.columns ?? {})) {
      const current = columns.get(t) ?? new Map();
      for (const [p, cols] of Object.entries(byPrivilege)) {
        const set = current.get(p) ?? new Set(); cols.forEach(c => set.add(c)); current.set(p, set);
      }
      columns.set(t, current);
    }
    (spec.lockedUpdate ?? []).forEach(t => lockedUpdate.add(t));
    for (const [t, triggers] of Object.entries(spec.guardedBy ?? {})) guardedBy.set(t, [...(guardedBy.get(t) ?? []), ...triggers]);
    // `retira`: objetos que esta migración borra (tablas y columnas); se quitan de lo acumulado por las anteriores.
    for (const t of spec.retira?.table ?? []) {
      table.delete(t); columns.delete(t); lockedUpdate.delete(t); guardedBy.delete(t);
    }
    for (const [t, cols] of Object.entries(spec.retira?.columns ?? {})) {
      for (const set of columns.get(t)?.values() ?? []) cols.forEach(c => set.delete(c));
    }
  }
  return {table, columns, lockedUpdate, guardedBy};
}
