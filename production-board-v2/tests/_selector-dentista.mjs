// ARR-06 · el selector de dentista ya no es un <select>: es un combobox con búsqueda en el servidor.
// Estas funciones escriben en él y eligen la opción por su texto visible (las opciones no llevan `value`).
import {LAB_ID} from '../apps/api/src/config.js';

export const ETIQUETA_DENTISTA=/Dentista solicitante/;

// Primer dentista activo de un cliente (nombre y cliente, para reconocer su opción en el listado global).
export async function dentistaDeCliente(db,customerId,{excluir=[]}={}){
 const r=(await db.query(`SELECT d.display_name AS nombre,cu.display_name AS cliente,d.id FROM customer_dentists cd
  JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
  WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active AND NOT d.id=ANY($3::uuid[])
  ORDER BY d.display_name,d.id LIMIT 1`,[LAB_ID,customerId,excluir])).rows[0];
 if(!r)throw new Error(`Sin dentista activo para el cliente ${customerId}`);
 return r;
}

// Escribe `nombre` en el selector, espera la respuesta del servidor y hace clic en la opción que lo contiene.
// `cliente` solo se pasa en el listado global (el laboratorio), donde la etiqueta es «Nombre · Cliente».
export async function elegirDentista(page,nombre,{cliente}={}){
 const caja=page.getByRole('combobox',{name:ETIQUETA_DENTISTA});
 await caja.waitFor();await caja.click();await caja.fill(nombre);
 let opcion=page.getByRole('listbox',{name:ETIQUETA_DENTISTA}).getByRole('option').filter({hasText:nombre});
 if(cliente)opcion=opcion.filter({hasText:cliente});
 await opcion.first().waitFor({timeout:30000});await opcion.first().click();
 return caja;
}

// Texto que muestra el selector ya cerrado (etiqueta del dentista elegido).
export async function dentistaMostrado(page){
 const caja=page.getByRole('combobox',{name:ETIQUETA_DENTISTA});
 await caja.waitFor();return caja.inputValue();
}

// Opciones reales del listado abierto (sin la fila «Seleccione el doctor»).
export async function opcionesDentista(page,{buscar=''}={}){
 const caja=page.getByRole('combobox',{name:ETIQUETA_DENTISTA});
 await caja.waitFor();await caja.click();if(buscar)await caja.fill(buscar);
 const lista=page.getByRole('listbox',{name:ETIQUETA_DENTISTA});
 await lista.getByRole('status').waitFor({state:'detached',timeout:30000}).catch(()=>{});
 await page.waitForLoadState('networkidle');
 const textos=(await lista.locator('[role="option"]:not([data-accion-lista])').allTextContents()).map(t=>t.trim()).filter(t=>t&&t!=='Selecciona el doctor');
 return textos;
}

// Elige la primera opción real del listado (cuando la prueba solo necesita «algún dentista del contexto»).
export async function elegirPrimerDentista(page){
 const caja=page.getByRole('combobox',{name:ETIQUETA_DENTISTA});
 await caja.waitFor();await caja.click();
 const opcion=page.getByRole('listbox',{name:ETIQUETA_DENTISTA}).locator('[role="option"]:not([data-accion-lista])').filter({hasNotText:'Selecciona el doctor'}).first();
 await opcion.waitFor({timeout:30000});const texto=(await opcion.textContent()).trim();await opcion.click();
 return texto;
}

// «+ Nuevo dentista» es la primera opción de la lista de «Nombre del doctor» (David, 2026-12-08): abre el formulario de alta rápida.
export async function abrirAltaDentista(page){
 const caja=page.getByRole('combobox',{name:ETIQUETA_DENTISTA});
 await caja.waitFor();await caja.click();
 const lista=page.getByRole('listbox',{name:ETIQUETA_DENTISTA});
 await lista.locator('[data-accion-lista]').waitFor();
 return lista.locator('[data-accion-lista="nuevo-dentista"]').click();
}

