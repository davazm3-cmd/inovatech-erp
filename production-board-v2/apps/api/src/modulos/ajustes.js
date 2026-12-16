import {z} from 'zod';
import {ApiError} from '../security.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, fail, audit, guarded, isoText} from '../comun.js';
import {ambito, ambitos} from '../ajustes/index.js';
import {parse,motivoCaptura} from '../contracts.js';

// Configuración versionada por ámbito. Leer exige alguno de los permisos de lectura del ámbito; guardar, alguno de
// escritura. Cada guardado es una versión inmutable con motivo; el puntero vigente avanza de uno en uno.
const puede = (auth, permisos) => permisos.some(p => labScope(auth, p));
const scopeParam = z.strictObject({scope: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/).max(80)});

// AUD-23 (David, 2026-10-06): un ámbito puede declarar reglas que solo se apagan con un permiso propio (`apagarExige`, p. ej. las de
// cuatro ojos de nomina.politica con «Política de nómina»). Pasar una de encendida en la versión vigente (o ausente: encendida) a
// apagada exige ese permiso además del de escritura; encenderla, dejarla como está o editar otro campo, no. Se compara con la
// versión vigente leída bajo el mismo bloqueo que la revisión esperada.
// AUD-32 (David, 2026-10-07): una regla protegida sin valor de fábrica (`sinValorDeFabrica`, «Quien calcula no aprueba») solo
// cuenta como encendida si la versión vigente la trae en true; sin versión guardada, la primera puede traerla apagada sin el permiso.
// Pura (sin base): reglas de `apagarExige` que `nuevo` apaga respecto de `vigente` (payload vigente, null sin versión guardada).
export function reglasQueApaga(apagarExige, vigente, nuevo) {
  const encendida = k => (apagarExige.sinValorDeFabrica?.includes(k) ? vigente?.[k] === true : vigente?.[k] !== false);
  return Object.keys(apagarExige.reglas).filter(k => encendida(k) && nuevo[k] === false);
}
async function exigirPermisoParaApagar(c, config, {auth, def, revisionVigente, nuevo}) {
  const regla = def.apagarExige;
  if (!regla || labScope(auth, regla.permiso)) return;
  const vigente = revisionVigente === '0' ? null : (await c.query('SELECT payload FROM settings_versions WHERE laboratory_id=$1 AND scope=$2 AND revision=$3',
    [config.labId, def.scope, revisionVigente])).rows[0]?.payload ?? null;
  const apagadas = reglasQueApaga(regla, vigente, nuevo);
  if (apagadas.length) {
    fail(403, 'APAGAR_REGLA_NO_AUTORIZADO', `apagar ${apagadas.map(k => `«${regla.reglas[k]}»`).join(', ')} exige el permiso «${regla.etiqueta}» (${regla.permiso}), `
      + 'que asigna Administración en Configuración › Roles y permisos; encender una regla o editar los demás campos no lo exige');
  }
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  read('/api/v1/configuracion/ajustes', null, async (c, req, auth) => {
    const visibles = ambitos().filter(a => puede(auth, a.leer));
    if (!visibles.length) throw new ApiError(403, 'NO_AUTORIZADO');
    const rows = (await c.query(`SELECT s.scope,s.revision::text AS revision,${isoText('v.created_at')} AS updated_at,u.display_name AS updated_by
      FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
      JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id) WHERE s.laboratory_id=$1`, [config.labId])).rows;
    const vigentes = new Map(rows.map(r => [r.scope, r]));
    return {items: visibles.map(a => ({scope: a.scope, titulo: a.titulo, modulo: a.modulo, configurado: vigentes.has(a.scope),
      revision: vigentes.get(a.scope)?.revision ?? '0', updated_at: vigentes.get(a.scope)?.updated_at ?? null,
      updated_by: vigentes.get(a.scope)?.updated_by ?? null, puede_editar: puede(auth, a.escribir)}))};
  });

  read('/api/v1/configuracion/ajustes/:scope', null, async (c, req, auth) => {
    const {scope} = parse(scopeParam, req.params);
    const def = ambito(scope);
    if (!def || !puede(auth, def.leer)) throw new ApiError(403, 'NO_AUTORIZADO');
    const versiones = (await c.query(`SELECT v.revision::text AS revision,v.payload,v.reason,${isoText('v.created_at')} AS created_at,u.display_name AS actor
      FROM settings_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id)
      WHERE v.laboratory_id=$1 AND v.scope=$2 ORDER BY v.revision DESC LIMIT 20`, [config.labId, scope])).rows;
    const vigente = (await c.query('SELECT revision::text AS revision FROM settings_current WHERE laboratory_id=$1 AND scope=$2', [config.labId, scope])).rows[0];
    const actual = vigente ? versiones.find(v => v.revision === vigente.revision) : null;
    return {scope, titulo: def.titulo, modulo: def.modulo, configurado: !!vigente, revision: vigente?.revision ?? '0',
      payload: actual?.payload ?? null, puede_editar: puede(auth, def.escribir),
      // AUD-23: reglas que solo se apagan con un permiso propio y si la sesión lo tiene (la interfaz impide apagarlas sin él).
      apagar_exige: def.apagarExige ? {permiso: def.apagarExige.permiso, etiqueta: def.apagarExige.etiqueta, reglas: Object.keys(def.apagarExige.reglas),
        puede: labScope(auth, def.apagarExige.permiso)} : null,
      versiones: versiones.map(({payload, ...v}) => v)};
  });

  command('/api/v1/configuracion/ajustes/:scope', {
    name: 'guardarConfiguracion', params: scopeParam, permissions: null,
    schema: z.strictObject({expected_revision: revision, payload: z.record(z.string(), z.unknown()), reason: motivoCaptura().min(1)}),
    receipt: receiptFrom({operation_id: z.string(), scope: z.string(), revision: z.string()}),
    authorize: async ({auth, params}) => {
      const def = ambito(params.scope);
      if (!def || !puede(auth, def.escribir)) throw new ApiError(403, 'NO_AUTORIZADO');
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const def = ambito(params.scope);
      const valid = def.esquema.safeParse(body.payload);
      if (!valid.success) fail(422, 'DATOS_INVALIDOS', `configuración ${params.scope} inválida`);
      const cur = (await c.query('SELECT revision FROM settings_current WHERE laboratory_id=$1 AND scope=$2 FOR UPDATE', [config.labId, params.scope])).rows[0];
      const actual = cur ? String(cur.revision) : '0';
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la configuración cambió (revisión vigente ${actual})`);
      await exigirPermisoParaApagar(c, config, {auth, def, revisionVigente: actual, nuevo: valid.data});
      const next = String(Number(actual) + 1);
      // Dos primeros guardados a la vez no tienen fila que bloquear: el segundo choca con la versión del primero y es un cambio ajeno.
      await guarded({'23505': [409, 'REVISION_CAMBIO', 'otra persona guardó esta configuración al mismo tiempo; recarga']}, () => c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [config.labId, params.scope, next, valid.data, auth.user_id, key, body.reason]));
      if (cur) await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [config.labId, params.scope, next]);
      else await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3)', [config.labId, params.scope, next]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: def.modulo.replace(/-/g, '_'), entity: 'configuracion', action: 'configuracion_guardada',
        data: {scope: params.scope, revision: next, reason: body.reason}});
      return {status: 200, result: {operation_id: key, scope: params.scope, revision: next}};
    },
  });
}
