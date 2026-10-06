import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {origin} from './surtido-browser-stack.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Ayudas de navegador para la recepción de materiales (Fase 3.3). Herramienta de pruebas: ningún
// código de runtime la importa. Reutiliza la pila efímera de surtido (3012/3112) sin modificarla.
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('recepcion');
export const shot=(page,name)=>run.shot(page,name);
export const region=page=>page.getByRole('region',{name:'Recepción de materiales',exact:true});
export async function openReception(page) {await page.goto(origin+'/inventario/recepcion');await region(page).waitFor();return region(page);}
export async function chooseMaterial(page,warehouseId,code) {
 await page.getByLabel('Almacén de recepción',{exact:true}).selectOption(warehouseId);
 await page.getByLabel('Buscar material',{exact:true}).fill(code);
 await page.getByRole('button',{name:'Buscar',exact:true}).click();
 await page.getByRole('button',{name:`Elegir ${code}`,exact:true}).click();
 await page.getByRole('region',{name:`Lotes de ${code}`,exact:true}).getByText(/Fecha del laboratorio/).waitFor();
}
export async function addNewLot(page,code,expires,quantity) {
 await page.getByRole('radio',{name:'Lote nuevo',exact:true}).check();
 await page.getByLabel('Código del lote nuevo',{exact:true}).fill(code);
 await page.getByLabel('Vencimiento del lote nuevo',{exact:true}).fill(expires);
 await page.getByLabel('Cantidad recibida',{exact:true}).fill(quantity);
 await page.getByRole('button',{name:'Agregar línea',exact:true}).click();
}
export async function addExistingLot(page,code,quantity) {
 await page.getByRole('radio',{name:`Lote ${code}`,exact:true}).check();
 await page.getByLabel('Cantidad recibida',{exact:true}).fill(quantity);
 await page.getByRole('button',{name:'Agregar línea',exact:true}).click();
}
export async function reviewReception(page,reference) {
 await page.getByLabel('Referencia de la recepción',{exact:true}).fill(reference);
 await page.getByRole('button',{name:'Revisar resumen',exact:true}).click();
 await page.getByRole('region',{name:'Resumen de la recepción',exact:true}).waitFor();
}
export const storedReception=page=>page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.includes(':recepcion:'))));
// Consultas de verificación desde otra conexión (owner) sobre la base sintética.
export function recDb(owner,L) {
 return {
  movementsByLot:async lotId=>(await owner.query("SELECT id,movement_type,quantity::text AS q,operation_id,actor_id FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 ORDER BY created_at,id",[L,lotId])).rows,
  lotByCode:async(skuId,code)=>(await owner.query('SELECT id,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3',[L,skuId,code])).rows,
  receptionsOf:async(actorId,key)=>(await owner.query('SELECT id,reference FROM stock_receptions WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actorId,key])).rows,
  onHand:async(lotId,warehouse)=>(await owner.query("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2),'none') AS v",[lotId,warehouse])).rows[0].v,
  receptionMovements:async(actorId,key)=>(await owner.query("SELECT lot_id,quantity::text AS q FROM stock_movements WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND movement_type='recepcion' ORDER BY lot_id",[L,actorId,key])).rows,
 };
}
export function assertNoSecrets(stored) {assert.ok(!/quantity|lot_id|new_lot|csrf|innovatech_session|reference/.test(JSON.stringify(stored)),JSON.stringify(stored));}
