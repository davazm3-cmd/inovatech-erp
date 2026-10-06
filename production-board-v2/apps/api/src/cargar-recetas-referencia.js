import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity} from './database-identity.js';
import {resolverLaboratorio} from './laboratorio.js';
import {cargarRecetasReferencia} from './semillas/referencias/recetas.js';
import {auditarInventario} from './dominio/consistencia-inventario.js';

// Carga las recetas de referencia investigadas (2026-10-04, con estimaciones del 2026-10-05) en la base configurada, como dueño
// y en una sola transacción: artículos, unidades y categorías que faltan, y una versión «referencia» por producto cuando cambia
// (semillas/referencias/recetas.js). Se puede volver a correr: lo que no cambió no se publica, y lo del laboratorio no se toca.
// Pensado para la base de trabajo después de la semilla. Termina con código 1 si la auditoría de Inventarios no cuadra.
export async function cargar(config = cargarConfig()) {
  // Referencias investigadas, por confirmar con el laboratorio: no se precargan en una instalación real.
  if (config.environment !== 'desarrollo') throw new Error('Las recetas de referencia solo se cargan en desarrollo.');
  assertAdminTarget(config);
  const pool = new pg.Pool(ownerDb(config));
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await checkDatabaseIdentity(client, config, await readMigrations());
    config = await resolverLaboratorio(client, config);
    const r = await cargarRecetasReferencia(client, config);
    const auditoria = await auditarInventario(client, config, {costos: false});
    if (!auditoria.ok) throw new Error(`auditoría de Inventarios inconsistente tras la carga: ${auditoria.checks.filter(x => x.level === 'error' && x.failures).map(x => x.code).join(', ')}`);
    await client.query('COMMIT');
    console.log(`Unidades agregadas: ${r.unidades.join(', ') || 'ninguna'} · categorías agregadas: ${r.categorias.join(', ') || 'ninguna'}`);
    console.log(`Artículos: ${r.articulos_creados} creados, ${r.articulos_reutilizados} reutilizados (${r.articulos_actualizados} con perfil actualizado)`);
    for (const x of r.recetas) console.log(`${x.categoria.padEnd(10)} ${x.variante.padEnd(28)} v${x.version} · ${x.lineas} línea(s) · ${x.sin_cantidad} sin cantidad`);
    console.log(`Sin cambios: ${r.recetas_sin_cambio.join(', ') || 'ninguna'} · del laboratorio (no se tocan): ${r.recetas_del_laboratorio.join(', ') || 'ninguna'}`);
    return r;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await cargar();
}
