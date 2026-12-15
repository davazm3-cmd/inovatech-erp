import {readRoute, commandRoute} from '../comun.js';
import {registrarEntidadArchivo, entidadArchivo} from '../dominio/archivos.js';
import {registrarLecturas} from './inventarios/lecturas.js';
import {registrarMaestros} from './inventarios/maestros.js';
import {registrarOperaciones} from './inventarios/operaciones.js';
import {registrarConteos} from './inventarios/conteos.js';
import {registrarAbastecimiento} from './inventarios/abastecimiento.js';
import {registrarRecall} from './inventarios/recall.js';
import {registrarCustodia} from './inventarios/custodia.js';
import {registrarExportaciones} from './inventarios/exportaciones.js';
import {registrarDiferencias} from './inventarios/diferencias.js';
import {registrarCargaInicial} from './inventarios/carga-inicial.js';
import {registrarCorrecciones} from './inventarios/correcciones.js';
import {registrarDevolucionProveedor} from './inventarios/devolucion-proveedor.js';

// Módulo Inventarios (migración 026). Amplía el inventario heredado (006–018: SKU, lotes, libro mayor, reservas por orden,
// recepción general, surtido y cuarentena de eventos) sin duplicarlo: toda existencia cambia por un movimiento del libro
// mayor y cada movimiento de este módulo queda ligado a su hecho (transferencia, merma, consumo por UP, ajuste de conteo o
// recepción contra OC). Las rutas viven en src/modulos/inventarios/ (subcarpeta: el registro automático solo carga este archivo).
const existe = tabla => async (c, cfg, id) => (await c.query(`SELECT 1 FROM ${tabla} WHERE laboratory_id=$1 AND id=$2`, [cfg.labId, id])).rowCount === 1;
const ENTIDADES = {
  merma: {leer: ['inventario.leer'], subir: ['inventario.ajustar'], retirar: ['inventario.ajustar'], existe: existe('inventory_losses')},
  conteo: {leer: ['inventario.leer'], subir: ['inventario.ajustar'], retirar: ['inventario.ajustar'], existe: existe('inventory_counts')},
  recall: {leer: ['inventario.leer'], subir: ['inventario.ajustar', 'calidad.gestionar'], retirar: ['inventario.ajustar', 'calidad.gestionar'], existe: existe('inventory_recalls')},
  // AUD-86 (David, 2026-10-08): quien solo aprueba compras ve y descarga las evidencias de la OC que aprueba; subir y retirar
  // siguen con comprar o recibir.
  orden_compra: {leer: ['inventario.comprar', 'inventario.costos', 'inventario.recibir', 'inventario.aprobar_compras'], subir: ['inventario.comprar', 'inventario.recibir'], retirar: ['inventario.comprar'],
    existe: existe('inventory_purchase_orders')},
  // Ficha técnica del artículo (hojas de seguridad, instructivos) y evidencia de la recepción general (remisión, fotos de la
  // llegada); seguimiento de la auditoría C1.12 y C3.09.
  articulo: {leer: ['inventario.leer'], subir: ['inventario.configurar'], retirar: ['inventario.configurar'], existe: existe('skus')},
  recepcion: {leer: ['inventario.leer', 'inventario.recibir'], subir: ['inventario.recibir'], retirar: ['inventario.recibir'], existe: existe('stock_receptions')},
};

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  // Evidencias (fotos, PDF) de mermas, conteos, recalls, órdenes de compra, artículos y recepciones por /api/v1/archivos.
  for (const [entity, def] of Object.entries(ENTIDADES)) if (!entidadArchivo(entity)) registrarEntidadArchivo(entity, {modulo: 'inventarios', ...def});
  const ctx = {app, pool, config, read, command};
  registrarLecturas(ctx);
  registrarMaestros(ctx);
  registrarOperaciones(ctx);
  registrarConteos(ctx);
  registrarAbastecimiento(ctx);
  registrarRecall(ctx);
  registrarCustodia(ctx);
  registrarExportaciones(ctx);
  registrarDiferencias(ctx);
  registrarCargaInicial(ctx);
  registrarCorrecciones(ctx);
  registrarDevolucionProveedor(ctx);
}
