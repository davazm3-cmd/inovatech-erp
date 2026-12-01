// Escáner de estación (hoja de ruta, paso 2). Una tablet queda ligada a una estación por quien configura producción; la
// estación sale del dispositivo (cookie httpOnly con token aleatorio; la base guarda solo su hash), nunca del navegador.
// El técnico sale del último gafete leído en esa tablet o, al teclear, del gafete con su PIN. Cada lectura queda en la
// bitácora production_scans con su origen y resultado; un rechazo responde 200 con result='rechazo' para que quede asentado.
import {z} from 'zod';
import {randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {ApiError, digest, secret} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {commandRunner} from '../commands.js';
import {preautorizar, requireAny, readRoute, receiptFrom, shortText, revision, audit} from '../comun.js';

import {unidadParaActualizar, avanzarUnidad, iniciarUnidad} from '../dominio/flujo.js';
import {estadoMaterialesSql} from '../dominio/inventarios.js';
import {leerCodigoEscaneo} from '../../../../shared/produccion-codigo.mjs';

const scrypt = promisify(scryptCb);
export const COOKIE_ESTACION = 'innovatech_estacion';
const OPERAR = ['produccion.operar'], CONFIGURAR = ['produccion.configurar'], PERSONAL = ['configuracion.gestionar'];
const DUPLICADA_MS = 1000;
const pin = z.string().regex(/^[0-9]{4,8}$/);

export async function hashPin(valor) {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${(await scrypt(valor, sal, 64)).toString('hex')}`;
}
export async function pinCorrecto(valor, guardado) {
  const [, sal, hash] = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(guardado ?? '') ?? [];
  if (!sal) return false;
  return timingSafeEqual(await scrypt(valor, Buffer.from(sal, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const scanReceipt = receiptFrom({result: z.string(), reason: z.string().nullable(), unit_code: z.string().nullable(), station: z.string(), technician: z.string().nullable(), scans: z.array(z.any())});

export async function registrar({app, pool, config}) {
  const runCommand = commandRunner(pool, config);
  const cookie = (reply, valor, maxAge) => reply.setCookie(COOKIE_ESTACION, valor, {httpOnly: true, sameSite: 'lax',
    secure: config.environment !== 'desarrollo', path: '/', maxAge});

  // Comando con manejador propio: lee la cookie de la tablet y deja fijarla (execute no recibe req ni reply). runCommand
  // envía la respuesta, así que la cookie se fija dentro de execute; si la transacción se deshace, el token no existe en base.
  const comando = (path, {name, schema, params = z.strictObject({}), permissions, execute, receipt}) => app.post(path, {config: {acceso: {permisos: [permissions].flat()}}}, async (req, reply) => {
    await preautorizar(pool, config, req, permissions);
    const p = parse(params, req.params ?? {}), body = parse(schema, req.body), key = parse(uuid, req.headers['idempotency-key']);
    const token = req.cookies?.[COOKIE_ESTACION] ?? null;
    return runCommand({req, reply, name, key, body: {params: p, body}, receipt,
      authorize: ({auth}) => requireAny(auth, ...permissions),
      execute: ctx => execute({...ctx, params: p, body, token, fijarToken: valor => cookie(reply, valor, 60 * 60 * 24 * 365)})});
  });

  // La lectura del estado corre en transacción de solo lectura, que no admite FOR SHARE.
  async function dispositivoActivo(c, token, {bloquear = true} = {}) {
    if (!token) return null;
    return (await c.query(`SELECT d.id, d.station_id, d.label, s.code AS station_code, s.label AS station_label FROM station_devices d
      JOIN stations s ON s.laboratory_id=d.laboratory_id AND s.id=d.station_id
      WHERE d.laboratory_id=$1 AND d.token_hash=$2 AND d.active${bloquear ? ' FOR SHARE OF d' : ''}`, [config.labId, digest(token)])).rows[0] ?? null;
  }
  // Técnico activo: el último gafete leído en esta tablet.
  async function tecnicoActivo(c, deviceId) {
    return (await c.query(`SELECT sm.id, sm.display_name FROM production_scans ps
      JOIN staff_members sm ON sm.laboratory_id=ps.laboratory_id AND sm.id=ps.technician_staff_id AND sm.active
      WHERE ps.laboratory_id=$1 AND ps.device_id=$2 AND ps.result='gafete' ORDER BY ps.at DESC LIMIT 1`, [config.labId, deviceId])).rows[0] ?? null;
  }
  async function ultimos(c, deviceId) {
    return (await c.query(`SELECT ps.result, ps.reason, pu.code AS unit_code, sm.display_name AS technician, ps.at::text AS at
      FROM production_scans ps LEFT JOIN production_units pu ON pu.laboratory_id=ps.laboratory_id AND pu.id=ps.unit_id
      LEFT JOIN staff_members sm ON sm.laboratory_id=ps.laboratory_id AND sm.id=ps.technician_staff_id
      WHERE ps.laboratory_id=$1 AND ps.device_id=$2 ORDER BY ps.at DESC LIMIT 5`, [config.labId, deviceId])).rows;
  }

  // ── Lectura ────────────────────────────────────────────────────────────────────────────────────────────────────────
  comando('/api/v1/produccion/escaneo', {
    name: 'escanearEstacion', permissions: OPERAR, receipt: scanReceipt,
    schema: z.strictObject({codigo: z.string().trim().min(1).max(64), origen: z.enum(['lector', 'manual', 'camara']), pin: pin.optional()}),
    execute: async ({client: c, auth, key, body, token}) => {
      const disp = await dispositivoActivo(c, token);
      if (!disp) throw new ApiError(409, 'DISPOSITIVO_NO_REGISTRADO', 'Esta tablet no está registrada en una estación.');
      const asentar = async (result, {reason = null, unit = null, tecnico = null} = {}) => {
        await c.query(`INSERT INTO production_scans(laboratory_id,id,device_id,station_id,actor_id,source,raw_code,unit_id,technician_staff_id,result,reason,operation_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [config.labId, randomUUID(), disp.id, disp.station_id, auth.user_id, body.origen,
          body.codigo, unit?.id ?? null, tecnico?.id ?? null, result, reason, key]);
        return {status: 200, result: {result, reason, unit_code: unit?.code ?? null, station: disp.station_code,
          technician: tecnico?.display_name ?? null, scans: await ultimos(c, disp.id)}};
      };
      const leido = leerCodigoEscaneo(body.codigo, {manual: body.origen === 'manual'});
      if (leido.tipo === 'invalido') return asentar('rechazo', {reason: leido.motivo === 'digito' ? 'El dígito verificador no coincide.' : 'Código no reconocido.'});

      if (leido.tipo === 'gafete') {
        const tecnico = (await c.query('SELECT id, display_name FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2 AND active',
          [config.labId, leido.codigoEmpleado])).rows[0];
        if (!tecnico) return asentar('rechazo', {reason: 'Gafete no reconocido.'});
        if (body.origen === 'manual') {
          const guardado = (await c.query('SELECT pin_hash FROM staff_badge_pins WHERE laboratory_id=$1 AND staff_id=$2', [config.labId, tecnico.id])).rows[0];
          if (!body.pin || !guardado || !(await pinCorrecto(body.pin, guardado.pin_hash))) return asentar('rechazo', {reason: 'Gafete o PIN incorrecto.'});
        }
        return asentar('gafete', {tecnico});
      }

      const tecnico = await tecnicoActivo(c, disp.id);
      const encontrada = (await c.query(`SELECT pu.id, pu.code, pu.quality_status, ${estadoMaterialesSql('pu', 'sr.work_id=pu.work_id')} AS materials_status
        FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.code=$2 FOR UPDATE OF pu`, [config.labId, `UP-${leido.numero}`])).rows[0];
      // A1 (auditoría a6d120d): la UP queda bloqueada antes de buscar la lectura previa. La tablet se bloquea compartida, así
      // que dos lecturas simultáneas de la misma UP pasaban las dos el filtro de duplicada y la avanzaban dos veces; ahora la
      // segunda espera, ve la primera ya asentada y queda como duplicada.
      if (!encontrada) return asentar('rechazo', {reason: 'No existe en este laboratorio.'});
      const previa = (await c.query(`SELECT 1 FROM production_scans WHERE laboratory_id=$1 AND device_id=$2 AND unit_id=$3 AND result IN ('inicio','salida','duplicada')
        AND at > clock_timestamp() - make_interval(secs => $4) LIMIT 1`, [config.labId, disp.id, encontrada.id, DUPLICADA_MS / 1000])).rowCount;
      if (previa) return asentar('duplicada', {unit: encontrada, tecnico});
      if (!tecnico) return asentar('rechazo', {reason: 'Escanea su gafete antes de la UP.', unit: encontrada});
      let unit;
      try { unit = await unidadParaActualizar(c, config, encontrada.id); }
      catch (e) { if (e instanceof ApiError) return asentar('rechazo', {reason: e.code === 'UNIDAD_ENTREGADA' ? 'La UP ya se entregó.' : e.code === 'UNIDAD_CANCELADA' ? 'La UP está cancelada.' : e.code === 'UNIDAD_EN_ESPERA' ? 'Libera la espera primero.' : 'No se puede mover la UP.', unit: encontrada}); throw e; }
      if (unit.station_id !== disp.station_id) return asentar('rechazo', {reason: `Está en ${unit.station_code}, no en ${disp.station_code}.`, unit: encontrada});
      if (encontrada.materials_status === 'incompleto') return asentar('rechazo', {reason: 'Bloqueada: faltan materiales.', unit: encontrada});
      if (encontrada.quality_status === 'rechazada') return asentar('rechazo', {reason: 'Bloqueada: calidad rechazada.', unit: encontrada});
      // Un ApiError de inicio o avance (fin de ruta, calidad pendiente…) deshace solo el movimiento y la lectura queda como rechazo.
      await c.query('SAVEPOINT escaneo_movimiento');
      try {
        if (!unit.started_at) {
          await iniciarUnidad(c, config, {unit, auth, operation: key});
          await c.query('RELEASE SAVEPOINT escaneo_movimiento');
          return asentar('inicio', {unit: encontrada, tecnico});
        }
        const r = await avanzarUnidad(c, config, {unit, auth, operation: key, technician: tecnico.id, participacion: null, nota: null, motivoPruebas: undefined});
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'unidad', entityId: unit.id, action: 'unidad_avanzada',
          data: {from: r.from.station_code, to: r.to.station_code, escaneo: body.origen}});
        await c.query('RELEASE SAVEPOINT escaneo_movimiento');
        return asentar('salida', {unit: encontrada, tecnico});
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        await c.query('ROLLBACK TO SAVEPOINT escaneo_movimiento');
        return asentar('rechazo', {unit: encontrada, reason: e.code === 'FIN_DE_RUTA' ? 'La UP está en la última estación; registra la entrega.'
          : e.code === 'CALIDAD_PENDIENTE' ? 'Falta liberar la inspección de calidad.'
          : e.code === 'ESTACION_BLOQUEADA' ? 'Estación bloqueada por equipo: pide a tu supervisor que la fuerce.' : 'No se puede mover la UP.'});
      }
    },
  });

  // Estado de la tablet al abrir la pantalla: estación, técnico activo y últimas lecturas. Sin tablet registrada no es un
  // error: la pantalla lo dice y no ofrece leer.
  readRoute(app, pool, config)('/api/v1/produccion/escaneo/estado', OPERAR, async (c, req) => {
    const disp = await dispositivoActivo(c, req.cookies?.[COOKIE_ESTACION] ?? null, {bloquear: false});
    if (!disp) return {registered: false};
    return {registered: true, device: disp.label, station: {code: disp.station_code, label: disp.station_label},
      technician: (await tecnicoActivo(c, disp.id))?.display_name ?? null, scans: await ultimos(c, disp.id)};
  });

  // ── Dispositivos ───────────────────────────────────────────────────────────────────────────────────────────────────
  const idParam = z.strictObject({id: uuid});
  comando('/api/v1/produccion/estaciones/:id/dispositivos', {
    name: 'registrarDispositivoEstacion', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({etiqueta: shortText(120)}),
    receipt: receiptFrom({device_id: z.string(), station_id: z.string()}),
    execute: async ({client: c, auth, key, params, body, fijarToken}) => {
      const estacion = (await c.query('SELECT id FROM stations WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!estacion) throw new ApiError(404, 'NO_ENCONTRADO');
      const id = randomUUID(), token = secret();
      await c.query('INSERT INTO station_devices(laboratory_id,id,station_id,label,token_hash,created_by) VALUES($1,$2,$3,$4,$5,$6)',
        [config.labId, id, params.id, body.etiqueta, digest(token), auth.user_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'dispositivo_estacion', entityId: id, action: 'dispositivo_registrado',
        data: {station_id: params.id, etiqueta: body.etiqueta}});
      // El token solo viaja en la cookie de la tablet que se registra; un replay no lo vuelve a emitir.
      fijarToken(token);
      return {status: 201, result: {device_id: id, station_id: params.id}};
    },
  });

  comando('/api/v1/produccion/dispositivos/:id/revocacion', {
    name: 'revocarDispositivoEstacion', params: idParam, permissions: CONFIGURAR,
    schema: z.strictObject({motivo: shortText(500)}),
    receipt: receiptFrom({device_id: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const r = await c.query(`UPDATE station_devices SET active=false, revoked_by=$3, revoked_at=clock_timestamp(), revoke_reason=$4
        WHERE laboratory_id=$1 AND id=$2 AND active`, [config.labId, params.id, auth.user_id, body.motivo]);
      if (!r.rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'produccion', entity: 'dispositivo_estacion', entityId: params.id, action: 'dispositivo_revocado',
        data: {motivo: body.motivo}});
      return {status: 200, result: {device_id: params.id}};
    },
  });

  readRoute(app, pool, config)('/api/v1/produccion/estaciones/:id/dispositivos', CONFIGURAR, async (c, req) => {
    const {id} = parse(idParam, req.params);
    return {items: (await c.query(`SELECT id, label, active, created_at::text, revoked_at::text, revoke_reason FROM station_devices
      WHERE laboratory_id=$1 AND station_id=$2 ORDER BY created_at DESC`, [config.labId, id])).rows};
  });

  // ── PIN del gafete ─────────────────────────────────────────────────────────────────────────────────────────────────
  // Solo si tiene PIN y su revisión, para fijarlo con expected_revision; el PIN nunca sale del servidor.
  readRoute(app, pool, config)('/api/v1/personal/:id/pin', PERSONAL, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const persona = (await c.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
    if (!persona) throw new ApiError(404, 'NO_ENCONTRADO');
    const actual = (await c.query('SELECT revision::text FROM staff_badge_pins WHERE laboratory_id=$1 AND staff_id=$2', [config.labId, id])).rows[0];
    return {staff_id: id, has_pin: Boolean(actual), revision: actual?.revision ?? null};
  });
  comando('/api/v1/personal/:id/pin', {
    name: 'guardarPinGafete', params: idParam, permissions: PERSONAL,
    schema: z.strictObject({pin, expected_revision: revision.nullable()}),
    receipt: receiptFrom({staff_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const persona = (await c.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, params.id])).rows[0];
      if (!persona) throw new ApiError(404, 'NO_ENCONTRADO');
      const actual = (await c.query('SELECT revision FROM staff_badge_pins WHERE laboratory_id=$1 AND staff_id=$2 FOR UPDATE', [config.labId, params.id])).rows[0];
      if ((actual ? String(actual.revision) : null) !== body.expected_revision) throw new ApiError(409, 'REVISION_DESACTUALIZADA');
      const pinHash = await hashPin(body.pin);
      const r = actual
        ? await c.query(`UPDATE staff_badge_pins SET pin_hash=$3, revision=revision+1, updated_by=$4, updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND staff_id=$2 RETURNING revision::text`, [config.labId, params.id, pinHash, auth.user_id])
        : await c.query(`INSERT INTO staff_badge_pins(laboratory_id,staff_id,pin_hash,updated_by) VALUES($1,$2,$3,$4) RETURNING revision::text`,
            [config.labId, params.id, pinHash, auth.user_id]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'personal', entity: 'pin_gafete', entityId: params.id, action: 'pin_gafete_guardado', data: {}});
      return {status: 200, result: {staff_id: params.id, revision: r.rows[0].revision}};
    },
  });
}
