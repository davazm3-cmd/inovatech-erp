import {randomUUID, createHash} from 'node:crypto';

// Utilidades de las semillas sintéticas (no es una semilla: el ejecutor solo carga archivos NNN_*.js).
export const ADMIN_ID = 'a0000000-0000-4000-8000-000000000001';
export const RECEPCION_ID = 'a0000000-0000-4000-8000-000000000009';
export const FINANZAS_ID = 'a0000000-0000-4000-8000-000000000007';

// Identificador determinista a partir de una clave legible: la semilla es reproducible entre instalaciones.
export function sid(key) {
  const h = createHash('sha256').update(`labden-erp-semilla:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Operación confirmada para registros que exigen trazabilidad (actor + operación), como haría runCommand.
export async function operacion(c, config, {actor = ADMIN_ID, command, at = null, extra = {}}) {
  const id = randomUUID();
  await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result,created_at${Object.keys(extra).map(k => `,${k}`).join('')})
    VALUES($1,$2,$3,$4,$5,'confirmed',200,$6,coalesce($7::timestamptz,now())${Object.keys(extra).map((_, i) => `,$${i + 8}`).join('')})`,
    [config.labId, actor, id, command, `semilla-${id}`, {operation_id: id, semilla: true}, at, ...Object.values(extra)]);
  return id;
}

export async function ajuste(c, config, scope, payload, reason = 'Valores de EJEMPLO SINTÉTICOS tomados del prototipo; confirmar con el laboratorio') {
  const op = await operacion(c, config, {command: 'guardarConfiguracion'});
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,1,$3,$4,$5,$6)',
    [config.labId, scope, payload, ADMIN_ID, op, reason]);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,1)', [config.labId, scope]);
}
