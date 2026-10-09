import {randomUUID} from 'node:crypto';

// AUD-121 (David, 2026-10-08; migración 078): cuenta «Sistema (planificador)», a cuyo nombre corre el planificador (planificador.js).
// La crean las herramientas del dueño de la base, nunca el runtime: `npm run instalar` (instalar.js), la semilla de desarrollo
// (semillas/010_base_erp.js) y, en una instalación existente, el migrador (migrate.js), como las reglas de aviso que faltan (AUD-64).
// No inicia sesión: nace inactiva, sin identidad del proveedor OIDC, sin roles ni concesiones; la base lo repite (078: la marca
// users.system_kind, el CHECK de inactiva y las guardas de identidades, sesiones, roles, concesiones y vínculos). La API la deja
// fuera de Usuarios (Configuración) y, por inactiva y sin permisos, de los selectores de personas. En la bitácora aparece con su
// nombre, y cada tarea del planificador anota además quién lo encendió.
export const USUARIO_SISTEMA = Object.freeze({kind: 'planificador', nombre: 'Sistema (planificador)'});

// Id de la cuenta del sistema del laboratorio, o null si aún no existe (una base sin instalar ni migrar después de la 078).
export async function usuarioSistema(c, labId) {
  return (await c.query('SELECT id FROM users WHERE laboratory_id=$1 AND system_kind=$2', [labId, USUARIO_SISTEMA.kind])).rows[0]?.id ?? null;
}

// Crea la cuenta si falta (idempotente; el llamador tiene el bloqueo del migrador). Devuelve {id, creada}.
export async function asegurarUsuarioSistema(c, labId) {
  const id = await usuarioSistema(c, labId);
  if (id) return {id, creada: false};
  const nuevo = randomUUID();
  await c.query('INSERT INTO users(laboratory_id,id,display_name,active,system_kind) VALUES($1,$2,$3,false,$4)',
    [labId, nuevo, USUARIO_SISTEMA.nombre, USUARIO_SISTEMA.kind]);
  return {id: nuevo, creada: true};
}
