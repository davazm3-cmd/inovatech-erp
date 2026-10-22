import pg from 'pg';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';
import {ambito} from './ajustes/index.js';
import {CAPTURA_CATALOGOS, atributosCatalogoCaptura} from './dominio/captura-catalogos-config.js';
import {usuarioSistema} from './usuario-sistema.js';
import {TIPOS_CAPTURA, claveBusquedaConcepto} from '../../../shared/captura-catalogo.mjs';

// Carga de valores que da el laboratorio (ajustes, catálogos técnicos de Captura y conectores mayores) sobre una instalación
// ya hecha, como dueño de la base y en UNA transacción: o entra todo o no entra nada. Los valores reales viven FUERA del
// repositorio (carpeta privada); aquí solo está el mecanismo. Es idempotente: lo que ya vale lo mismo no crea revisión.
// Usa los mismos esquemas que Configuración (ámbitos de ajustes/ y atributos de CAPTURA_CATALOGOS). Actor: la cuenta
// «Sistema (planificador)». Las versiones de catálogo quedan sin actor (la guarda de la base solo admite uno con permiso de
// catálogo y esta cuenta no tiene permisos); la bitácora sí nombra a la cuenta del sistema.
// Conceptos del catálogo de Captura (sección `conceptos`): SIEMPRE borradores apagados (enabled=false), sin unidad de cobro,
// arcadas, material ni precios, hasta que el laboratorio complete esos datos. Se insertan directo (la función
// captura_guardar_concepto exige una cuenta con catalogo.gestionar); es lo mismo que guarda con enabled=false: catalog_items +
// versión 1 con roles vacíos. Uno existente (misma categoría y clave de búsqueda) cuenta como igual y NO se toca ni se enciende.
// Uso: npm run cargar-valores -- <ruta.json>
const MOTIVO_BASE = 'Respuestas del laboratorio (David, 2026-10-22)';
const codigo = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
const elemento = z.strictObject({code: codigo.optional(), label: z.string().trim().min(1).max(160), description: z.string().max(1000).nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(), active: z.boolean().optional()});
const ENTRADA = z.strictObject({
  motivo: z.string().trim().min(1).max(500).optional(),
  ajustes: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  catalogos: z.record(z.string(), z.array(elemento)).optional(),
  conceptos: z.array(z.strictObject({category: z.enum(TIPOS_CAPTURA), display_name: z.string().trim().min(1).max(200), description: z.string().max(1000).nullable().optional()})).optional(),
  conectores_mayores: z.array(z.strictObject({arch: z.enum(['superior', 'inferior']), name: z.string().trim().min(1).max(120), active: z.boolean().optional()})).optional(),
});

const canonico = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);

export async function cargarValores(config, entrada) {
  const datos = ENTRADA.parse(entrada);
  assertAdminTarget(config);
  const motivo = datos.motivo ?? MOTIVO_BASE;
  const pool = new pg.Pool(ownerDb(config));
  let c;
  const resumen = {ajustes_nuevos: 0, ajustes_iguales: 0, catalogo_altas: 0, catalogo_cambios: 0, catalogo_iguales: 0, conectores_altas: 0, conectores_cambios: 0, conectores_iguales: 0, conceptos_altas: 0, conceptos_iguales: 0};
  try {
    c = await pool.connect();
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(7130301)');
    const migrations = await readMigrations();
    const identity = await checkDatabaseIdentity(c, config, migrations);
    if (identity.applied !== migrations.length) throw new Error('HISTORIAL_INCOMPATIBLE: aplique todas las migraciones antes de cargar valores.');
    await checkRuntimePrivilegeBoundary(c);
    const lab = (await c.query('SELECT id FROM laboratory_context')).rows[0]?.id;
    if (!lab) throw new Error('Laboratorio sin instalar: ejecute npm run instalar antes de cargar valores.');
    const actor = await usuarioSistema(c, lab);
    if (!actor) throw new Error('Falta la cuenta «Sistema (planificador)».');
    let operacion = null;
    const nuevaOperacion = async () => {
      if (operacion) return operacion;
      operacion = randomUUID();
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
        VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,$5)`, [lab, actor, operacion, `cargar-valores-${operacion}`, {operation_id: operacion, herramienta: 'cargar-valores'}]);
      return operacion;
    };
    const bitacora = (action, entity, entityId, data) => c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
      VALUES($1,$2,$3,NULL,'configuracion',$4,$5,$6,$7)`, [lab, randomUUID(), actor, entity, entityId, action, {herramienta: 'cargar-valores', ...data}]);

    for (const [scope, payload] of Object.entries(datos.ajustes ?? {})) {
      const def = ambito(scope);
      if (!def) throw new Error(`Ajuste «${scope}»: el ámbito no existe.`);
      const valido = def.esquema.safeParse(payload);
      if (!valido.success) throw new Error(`Ajuste «${scope}»: ${valido.error.issues.map(i => `${i.path.join('.') || '(raíz)'} ${i.message}`).join('; ')}`);
      const cur = (await c.query('SELECT revision FROM settings_current WHERE laboratory_id=$1 AND scope=$2 FOR UPDATE', [lab, scope])).rows[0];
      if (cur) {
        const vigente = (await c.query('SELECT payload FROM settings_versions WHERE laboratory_id=$1 AND scope=$2 AND revision=$3', [lab, scope, cur.revision])).rows[0]?.payload;
        if (canonico(vigente) === canonico(valido.data)) {resumen.ajustes_iguales++; continue;}
      }
      const siguiente = String(Number(cur?.revision ?? 0) + 1);
      const op = await nuevaOperacion();
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [lab, scope, siguiente, valido.data, actor, op, motivo]);
      if (cur) await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [lab, scope, siguiente]);
      else await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3)', [lab, scope, siguiente]);
      await bitacora('configuracion_guardada', 'configuracion', lab, {scope, revision: siguiente, reason: motivo});
      resumen.ajustes_nuevos++;
    }

    for (const [clave, items] of Object.entries(datos.catalogos ?? {})) {
      const def = CAPTURA_CATALOGOS[clave];
      if (!def) throw new Error(`Catálogo «${clave}»: no es un catálogo técnico de Captura.`);
      for (const it of items) {
        const donde = `Catálogo «${clave}» · «${it.label}»`;
        if (def.codeInterno && it.code !== undefined) throw new Error(`${donde}: el código de este catálogo lo genera el sistema; no lo indique.`);
        if (!def.codeInterno && !it.code) throw new Error(`${donde}: falta la clave (code).`);
        let attributes;
        try {attributes = atributosCatalogoCaptura(clave, it.attributes);} catch (e) {throw new Error(`${donde}: atributos no válidos (${e.message}).`);}
        const activo = it.active ?? true, descripcion = it.description ?? null;
        const cur = (await c.query(def.codeInterno
          ? 'SELECT * FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND label=$3 ORDER BY ordinal LIMIT 1 FOR UPDATE'
          : 'SELECT * FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3 FOR UPDATE', [lab, clave, def.codeInterno ? it.label : it.code])).rows[0];
        if (!cur) {
          const ord = (await c.query('SELECT coalesce(max(ordinal),0)+10 AS n FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2', [lab, clave])).rows[0].n;
          const id = randomUUID(), code = def.codeInterno ? randomUUID().replaceAll('-', '') : it.code;
          await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal,active,attributes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [lab, id, clave, code, it.label, descripcion, Math.min(ord, 100000), activo, attributes]);
          await bitacora('catalogo_alta', 'catalogo', id, {catalogo: clave, code});
          resumen.catalogo_altas++;
        } else if (cur.label === it.label && cur.description === descripcion && cur.active === activo && canonico(cur.attributes) === canonico(attributes)) {
          resumen.catalogo_iguales++;
        } else {
          await c.query('UPDATE tech_catalog_items SET label=$4,description=$5,active=$6,attributes=$7,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key=$2 AND id=$3',
            [lab, clave, cur.id, it.label, descripcion, activo, attributes]);
          await bitacora('catalogo_actualizado', 'catalogo', cur.id, {catalogo: clave, code: cur.code});
          resumen.catalogo_cambios++;
        }
      }
    }

    const vistos = new Set();
    for (const it of datos.conceptos ?? []) {
      const clave = claveBusquedaConcepto(it.display_name), llave = `${it.category}|${clave}`;
      const cur = vistos.has(llave) ? true : (await c.query(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
        WHERE i.laboratory_id=$1 AND i.category=$2 AND v.search_key=$3 LIMIT 1`, [lab, it.category, clave])).rows[0];
      vistos.add(llave);
      if (cur) {resumen.conceptos_iguales++; continue;}
      const id = randomUUID(), nombre = it.display_name.trim();
      await c.query('INSERT INTO catalog_items(laboratory_id,id,category,current_version) VALUES($1,$2,$3,1)', [lab, id, it.category]);
      await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,search_key,
        allowed_arches,coverages,clinical_fields,cut_points,suggested_proof_codes)
        VALUES($1,$2,1,$3,$4,'sin-detalles-v1',false,false,$5,'{}','{}','{}','{}','{}')`, [lab, id, nombre, it.category === 'ortodoncia' ? 'aparato' : 'conjunto', clave]);
      await bitacora('concepto_borrador_alta', 'catalogo', id, {category: it.category, display_name: nombre, enabled: false, ...(it.description ? {description: it.description} : {})});
      resumen.conceptos_altas++;
    }

    for (const k of datos.conectores_mayores ?? []) {
      const activo = k.active ?? true;
      const cur = (await c.query('SELECT id,name,active FROM removable_major_connectors WHERE laboratory_id=$1 AND arch=$2 AND lower(btrim(name))=lower($3) FOR UPDATE', [lab, k.arch, k.name])).rows[0];
      if (!cur) {
        const id = randomUUID();
        await c.query('INSERT INTO removable_major_connectors(laboratory_id,id,arch,name,active,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$6)', [lab, id, k.arch, k.name, activo, actor]);
        await bitacora('conector_mayor_creado', 'conector_mayor', id, {arch: k.arch, name: k.name});
        resumen.conectores_altas++;
      } else if (cur.name === k.name && cur.active === activo) resumen.conectores_iguales++;
      else {
        await c.query('UPDATE removable_major_connectors SET name=$3,active=$4,updated_by=$5,updated_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2', [lab, cur.id, k.name, activo, actor]);
        await bitacora('conector_mayor_editado', 'conector_mayor', cur.id, {arch: k.arch, name: k.name, active: activo});
        resumen.conectores_cambios++;
      }
    }
    await checkRuntimePrivilegeBoundary(c);
    await c.query('COMMIT');
    return resumen;
  } catch (e) {
    if (c) await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const ruta = process.argv[2];
  if (!ruta) {console.error('uso: npm run cargar-valores -- <ruta.json>'); process.exit(2);}
  const r = await cargarValores(cargarConfig(), JSON.parse(readFileSync(ruta, 'utf8')));
  console.log(`Valores cargados: ajustes ${r.ajustes_nuevos} nuevos/${r.ajustes_iguales} sin cambio; catálogos ${r.catalogo_altas} altas, ${r.catalogo_cambios} cambios, ${r.catalogo_iguales} sin cambio;`
    + ` conectores ${r.conectores_altas} altas, ${r.conectores_cambios} cambios, ${r.conectores_iguales} sin cambio;`
    + ` conceptos borrador ${r.conceptos_altas} altas, ${r.conceptos_iguales} sin cambio.`);
}
