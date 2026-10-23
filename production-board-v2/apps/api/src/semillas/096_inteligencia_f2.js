import {ADMIN_ID, operacion} from './_util.js';
import {ambito} from '../ajustes/index.js';

// Inteligencia de Negocios (fase 2): reglas de alerta de EJEMPLO SINTÉTICAS para las fuentes conectadas en esta fase
// (Equipos e Inventarios). Se guardan como una NUEVA versión de `inteligencia.alertas` (la 1 la creó 090) para no
// reescribir el historial. BI no siembra datos de otros módulos: Destajo, Inventarios, Logística y Equipos ya traen los
// suyos en sus semillas, y BI solo los lee.
const MOTIVO = 'Reglas de alerta de la fase 2 (Equipos, Inventarios y Órdenes) con valores de EJEMPLO SINTÉTICOS; confirmar con el laboratorio';

// Nueva versión de un ámbito a partir de la vigente (mismo registro que hace /api/v1/configuracion/ajustes/:scope).
async function nuevaVersion(c, config, scope, cambio, reason) {
  const cur = (await c.query(`SELECT s.revision,v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
    WHERE s.laboratory_id=$1 AND s.scope=$2 FOR UPDATE OF s`, [config.labId, scope])).rows[0];
  if (!cur) return null; // sin versión previa no se inventa una configuración completa
  const payload = ambito(scope).esquema.parse(cambio(cur.payload));
  const next = Number(cur.revision) + 1;
  const op = await operacion(c, config, {command: 'guardarConfiguracion'});
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [config.labId, scope, next, payload, ADMIN_ID, op, reason]);
  await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [config.labId, scope, next]);
  return next;
}

export async function sembrar(c, config) {
  await nuevaVersion(c, config, 'inteligencia.alertas', p => ({...p, reglas: {...p.reglas,
    equipos_falla: {activa: true, severidad: 'critica'},
    mantenimiento_vencido: {activa: true, severidad: 'advertencia'},
    skus_reorden: {activa: true, severidad: 'advertencia'},
    material_por_faltar: {activa: true, severidad: 'advertencia'},
    ordenes_por_vencer: {activa: true, severidad: 'advertencia', dias: 2},
    ordenes_revision_vieja: {activa: true, severidad: 'advertencia'},
  }}), MOTIVO);
}
