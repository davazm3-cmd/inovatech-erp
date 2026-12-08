// Recorrido de navegador del módulo Dentistas (Playwright + Keycloak + PostgreSQL), verificado el 2026-10-03.
// Requiere la API y la web del perfil erp en ejecución y una base de PRUEBA migrada y sembrada. Escribe datos sintéticos.
// Uso (desde la raíz de la copia):
//   ERP_WEB_PORT=3022 ERP_DB_PORT=55442 ERP_DB_NAME=innovatech_erp_local_test_dentistas node tests/dentistas-recorrido.browser.mjs
// Cada paso de la interfaz se confirma con una consulta a la base (rol propietario local) y se recarga para comprobar
// persistencia; los roles sin permiso no ven las acciones y el servidor responde 403.
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { chromium } from 'playwright';
import {abrirModulo, esperarModulo, tieneModulo, abrirVistaFinanzas, abrirVistaInteligencia, esperarEmergenteListo} from './_modulos.mjs';
import { PASSWORD_SINTETICA } from '../apps/api/src/semillas/identidades.js';

const ORIGIN = `http://127.0.0.1:${process.env.ERP_WEB_PORT ?? '3020'}`;
const DB_NAME = process.env.ERP_DB_NAME ?? '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB_NAME)) throw new Error('Solo contra una base de PRUEBA: ERP_DB_NAME=innovatech_erp_local_test_<caso>');
const SHOTS = process.env.DENTISTAS_CAPTURAS ?? join(tmpdir(), 'dentistas-recorrido');
mkdirSync(SHOTS, {recursive: true});
const db = new pg.Pool({host: '127.0.0.1', port: Number(process.env.ERP_DB_PORT ?? 55441), database: DB_NAME, user: 'innovatech_owner', password: 'innovatech_local_owner'});
const q = async (sql, params) => (await db.query(sql, params)).rows;
// R-18/DP30: un dentista tiene a lo más un cliente activo (capture_unique_dentist_link, 104) y todos los de la semilla ya
// tienen el suyo. Los vínculos de estos recorridos usan doctores sintéticos propios, sin clínica.
async function doctorSinClinica(nombre, codigo) {
  const [{lab}] = await q('SELECT laboratory_id AS lab FROM customers LIMIT 1');
  const [{id}] = await q('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,gen_random_uuid(),$2) RETURNING id', [lab, nombre]);
  await q('INSERT INTO dentist_profiles(laboratory_id,dentist_id,code) VALUES($1,$2,$3)', [lab, id, codigo]);
  return {id, nombre};
}

async function abrir(username, {viewport = {width: 1440, height: 900}} = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({viewport, locale: 'es-MX', acceptDownloads: true});
  const page = await context.newPage();
  const errores = [];
  page.on('console', m => { if (m.type() === 'error') errores.push(`console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', e => errores.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on('response', r => { if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(ORIGIN, '')}`); });
  await page.goto(ORIGIN + '/');
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(PASSWORD_SINTETICA);
  await page.locator('#kc-login').click();
  await page.waitForURL(u => u.toString().startsWith(ORIGIN), {timeout: 30000});
  await page.getByRole('navigation', {name: 'Módulos principales'}).waitFor({timeout: 30000});
  return {browser, context, page, errores};
}
// SPEC-DENTISTAS RD-01/RD-02: la barra ya no lleva h1 visible (h1 sr-only «Dentistas»), insignia ni panel lateral: se espera la barra
// de vistas (BarraDentistas), que abre en Clínicas. Clínicas, Doctores e Historial son pestañas; Notas internas y Archivos viven en «Más».
async function irADentistas(page) {
  await abrirModulo(page, /Dentistas/);
  await page.getByTestId('barra-pestanas-dentistas').waitFor();
}
const CLAVE_VISTA = {'Clínicas': 'clinicas', 'Doctores': 'doctores', 'Historial': 'historial', 'Notas internas': 'notas', 'Archivos': 'archivos', 'Estadísticas': 'estadisticas'};
async function vista(page, name) {
  const boton = page.getByTestId(`dent-tab-${CLAVE_VISTA[name]}`);
  if (!(await boton.isVisible())) await page.getByTestId('dentistas-mas').click();
  await boton.click();
}
// SPEC-DENTISTAS RD-20: las fichas llevan secciones plegables, cerradas al abrir; el contenido existe pero está oculto.
// SPEC-DENTISTAS: el Resumen es un Popover de la barra (ya no hay pestaña ni panel lateral); devuelve el popover abierto.
async function abrirResumen(page) {
  await page.getByTestId('abrir-resumen-dentistas').click();
  const r = page.getByTestId('resumen-dentistas');
  await r.waitFor();
  return r;
}
async function cerrarResumen(page) {
  await page.getByRole('button', {name: 'Cerrar resumen'}).click();
  await page.getByTestId('resumen-dentistas').waitFor({state: 'detached'});
}
// Paneles Fase 4: el panel de la ficha solo trae lo esencial (datos, saldo, contacto principal y las acciones del pie); las secciones
// son pestañas de la página completa («Detalle completo»). `completa` pasa del panel a la página; `seccion` abre la pestaña de la sección.
async function completa(page, panel, tipo) {
  await panel.getByTestId('detalle-completo').click();
  const pagina = page.getByTestId(tipo === 'doctor' ? 'ficha-doctor-pagina' : 'ficha-clinica-pagina');
  await pagina.waitFor();
  return pagina;
}
const PESTANA_DE = {contacto: /^Contacto y horarios/, contactos: /^Contactos/, doctores: /^Doctores asociados/, matriz: /^Cuenta matriz/, saldo: /^Saldo/,
  notas: /^Notas internas/, archivos: /^Archivos/, clinicas: /^Clínicas y cuenta propia/, preferencias: /^Preferencias/, casos: /^Casos/, cifras: /^Cifras/};
async function seccion(ficha, clave) {
  await ficha.getByRole('tab', {name: PESTANA_DE[clave]}).click();
  return ficha.getByTestId(`ficha-seccion-${clave}`);
}
// Cierra la ficha abierta: la página (si la hay) regresa al panel y el panel se cierra.
async function cerrarFicha(page) {
  const pagina = page.getByTestId('ficha-clinica-pagina').or(page.getByTestId('ficha-doctor-pagina'));
  if (await pagina.count()) {
    await pagina.getByTestId('ficha-volver').click();
    await pagina.waitFor({state: 'detached'});
  }
  await page.getByRole('dialog', {name: /^Ficha de (clínica|doctor)$/}).getByRole('button', {name: 'Cerrar ficha'}).click();
}
// Los avisos (sonner) tapan unos segundos el pie de los cajones y se pausan con el puntero encima.
async function sinAvisos(page) {
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length === 0, null, {timeout: 15000});
}

async function recorridoA() {
// Recorrido A (Recepción: dentistas.gestionar + dentistas.notas, sin economía): alta de clínica por el asistente,
// cambio de estado, nota, archivo, persistencia tras recargar y permisos del portal. Cada paso se confirma en la base.
const suf = Date.now().toString(36).toUpperCase().slice(-5);
const nombre = `Clínica Recorrido ${suf} · SINTÉTICA`, codigo = `REC-${suf}`;
const pdf = join(SHOTS, 'contrato-recorrido.pdf');
writeFileSync(pdf, '%PDF-1.4\n% contrato sintético del recorrido\n%%EOF\n');
const ev = {sufijo: suf};
const {browser, page, errores} = await abrir('recepcion');
try {
  await irADentistas(page);
  await vista(page, 'Clínicas');
  await page.getByRole('button', {name: 'Nueva clínica'}).click();
  const sheet = page.getByRole('dialog', {name: /Alta de clínica/});
  const siguiente = () => sheet.getByRole('button', {name: 'Siguiente'}).click();
  await sheet.getByLabel('Nombre comercial', {exact: true}).fill(nombre);
  await sheet.getByLabel('Código (opcional)').fill(codigo);
  await sheet.getByLabel('Teléfono', {exact: true}).fill('+52 00 0000 5555');
  await sheet.getByLabel('Correo', {exact: true}).fill('recorrido@example.invalid');
  await sheet.getByLabel('Horarios').fill('Lun–Vie 08:00–16:00');
  await sheet.getByRole('button', {name: 'WhatsApp', exact: true}).click();
  await siguiente();
  await sheet.getByLabel('Nombre', {exact: true}).fill('Lic. Contacto Recorrido');
  await sheet.getByLabel('Rol', {exact: true}).fill('Recepción');
  await siguiente();
  await sheet.getByLabel('Dirección comercial').fill('Dirección de ensayo del recorrido');
  // Sedes apagadas (SEDES_ACTIVAS=false): el alta ya no ofrece la sede y la clínica queda sin ella.
  assert.equal(await sheet.getByLabel('Sede que la atiende').count(), 0, 'el alta no muestra la sede');
  await siguiente();
  // ARR-06 (2026-11-10): los doctores se buscan en el servidor; ya no se listan como botones.
  const asociada = await doctorSinClinica(`Dra. Asociada ${suf} · SINTÉTICA`, `DASO-${suf}`);
  const doctores = sheet.getByRole('combobox', {name: 'Doctores asociados'});
  await doctores.click();
  await doctores.fill(`Asociada ${suf}`);
  await sheet.getByRole('listbox', {name: 'Doctores asociados'}).getByRole('option').filter({hasText: asociada.nombre}).first().click();
  await sheet.getByRole('list', {name: 'Seleccionados'}).getByText(asociada.nombre).waitFor();
  await siguiente();
  await sheet.getByRole('button', {name: /Historial de trabajos/}).click();
  await siguiente();
  await sheet.getByLabel('Nombre', {exact: true}).fill('C.P. Responsable Recorrido');
  await sheet.getByLabel('Rol', {exact: true}).fill('Pagos y facturación');
  await siguiente();
  await siguiente();
  await page.screenshot({path: `${SHOTS}/A-01-alta-revision.png`});
  await sheet.getByRole('button', {name: 'Registrar clínica'}).click();
  await page.getByText('Clínica registrada').first().waitFor();
  const ficha = page.getByRole('dialog', {name: 'Ficha de clínica'});
  await ficha.getByRole('heading', {name: nombre}).waitFor();
  await page.screenshot({path: `${SHOTS}/A-02-ficha-nueva.png`});
  const [cli] = await q(`SELECT cu.id,cu.kind,cu.display_name,cp.code,cp.status,cp.preferred_channels,ps.visibility,bc.name AS responsable,si.code AS sede,
      (SELECT count(*)::int FROM customer_contacts x WHERE x.customer_id=cu.id) AS contactos,
      (SELECT array_agg(d.display_name) FROM customer_dentists cd JOIN dentists d ON d.id=cd.dentist_id WHERE cd.customer_id=cu.id AND cd.active) AS doctores
    FROM customers cu JOIN customer_profiles cp ON cp.customer_id=cu.id JOIN customer_portal_settings ps ON ps.customer_id=cu.id
    LEFT JOIN customer_contacts bc ON bc.id=ps.billing_contact_id LEFT JOIN sites si ON si.id=cp.site_id WHERE cp.code=$1`, [codigo]);
  assert.equal(cli.display_name, nombre);
  assert.deepEqual([cli.kind, cli.status, cli.contactos, cli.responsable, cli.sede], ['clinic', 'prospecto', 2, 'C.P. Responsable Recorrido', null]);
  assert.deepEqual(cli.visibility, ['ordenes', 'historial']);
  assert.deepEqual(cli.doctores, [asociada.nombre]);
  assert.deepEqual(cli.preferred_channels, ['whatsapp']);
  ev.alta = cli;

  // Cambio de estado prospecto → activo con motivo.
  await sinAvisos(page);
  await ficha.getByRole('button', {name: 'Cambiar estado'}).click();
  const dlgEstado = page.getByRole('dialog', {name: 'Cambiar estado de la cuenta'});
  await dlgEstado.getByLabel('Nuevo estado').click();
  await page.getByRole('option', {name: 'Activo', exact: true}).click();
  await dlgEstado.getByLabel('Motivo').fill('Primera orden acordada (recorrido)');
  await dlgEstado.getByRole('button', {name: 'Cambiar estado'}).click();
  await page.getByText('Estado: Prospecto → Activo').first().waitFor();
  const [est] = await q(`SELECT cp.status,cp.revision::text,(SELECT data FROM audit_entries a WHERE a.entity_id=cp.customer_id AND a.action='estado_cambiado') AS audit
    FROM customer_profiles cp WHERE cp.code=$1`, [codigo]);
  assert.equal(est.status, 'activo');
  assert.equal(est.audit.motivo, 'Primera orden acordada (recorrido)');
  ev.estado = est;

  // Nota interna desde el pie de la ficha.
  await sinAvisos(page);
  await ficha.getByRole('button', {name: 'Agregar nota'}).last().click();
  const dlgNota = page.getByRole('dialog', {name: 'Nueva nota interna'});
  await dlgNota.getByLabel('Texto').fill('Prefiere recolección por la tarde (recorrido)');
  await dlgNota.getByRole('button', {name: 'Registrar'}).click();
  await page.getByText('Nota interna registrada').first().waitFor();
  const [nota] = await q(`SELECT n.kind,n.body,u.display_name AS autor FROM crm_notes n JOIN users u ON u.id=n.author_id WHERE n.entity_id=$1`, [cli.id]);
  assert.deepEqual([nota.kind, nota.body], ['nota', 'Prefiere recolección por la tarde (recorrido)']);
  assert.match(nota.autor, /Recepción/);
  ev.nota = nota;

  // Archivo (PDF) desde la sección de archivos de la ficha.
  await sinAvisos(page);
  const paginaA = await completa(page, ficha, 'clinica');
  await paginaA.getByRole('tab', {name: /^Archivos/}).click();
  await paginaA.getByRole('button', {name: 'Subir archivo'}).click();
  const dlgArchivo = page.getByRole('dialog', {name: 'Subir archivo'});
  await dlgArchivo.getByLabel('Archivo').setInputFiles(pdf);
  await dlgArchivo.getByLabel('Tipo de documento').click();
  await page.getByRole('option', {name: 'Contrato', exact: true}).click();
  await dlgArchivo.getByRole('button', {name: 'Subir'}).click();
  await page.getByText('Archivo guardado').first().waitFor();
  const [arch] = await q(`SELECT a.file_name,a.media_type,a.category,a.visibility,a.byte_size,length(c.content) AS bytes FROM attachments a
    JOIN attachment_contents c ON c.attachment_id=a.id WHERE a.entity='cliente' AND a.entity_id=$1`, [cli.id]);
  assert.deepEqual([arch.file_name, arch.media_type, arch.category, arch.visibility], ['contrato-recorrido.pdf', 'application/pdf', 'contrato', 'interna']);
  ev.archivo = arch;
  await page.screenshot({path: `${SHOTS}/A-03-ficha-con-nota-archivo.png`});
  await sinAvisos(page);
  await cerrarFicha(page);

  // Recarga completa: el dato persiste y se vuelve a leer del servidor.
  await page.reload();
  await irADentistas(page);
  await vista(page, 'Clínicas');
  await page.getByLabel('Buscar clínica').fill(codigo);
  await page.getByRole('button', {name: `Abrir ficha de ${nombre}`}).click();
  const ficha2 = page.getByRole('dialog', {name: 'Ficha de clínica'});
  await ficha2.getByRole('heading', {name: nombre}).waitFor();
  const pagina2 = await completa(page, ficha2, 'clinica');
  // SPEC-DENTISTAS RD-20: la nota y el archivo están en secciones plegables; se abren antes de comprobar su contenido.
  await (await seccion(pagina2, 'notas')).getByText('Prefiere recolección por la tarde (recorrido)').waitFor();
  await (await seccion(pagina2, 'archivos')).getByText('contrato-recorrido.pdf').waitFor();
  assert.equal(await pagina2.getByText('Activo', {exact: true}).count() > 0, true);
  await page.screenshot({path: `${SHOTS}/A-04-tras-recargar.png`});

  // Portal (vista previa interna): editar permisos de visualización.
  await sinAvisos(page);
  await pagina2.getByRole('button', {name: 'Abrir portal de clínica'}).click();
  const portal = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  // Regresión de `tipos: null`: la clínica sin «Tipos de trabajo» abre el portal sin que truene.
  await portal.getByTestId('portal-tab-inicio').waitFor({state: 'visible'});
  assert.equal(await portal.getByText('No se pudo mostrar').count(), 0, 'el portal de una clínica sin «Tipos de trabajo» se muestra');
  // SPEC-DENTISTAS RD-30: la pestaña «Permisos» pasó a «Qué ve la clínica» (ventana emergente con «Cambiar»).
  await portal.getByTestId('portal-que-ve').click();
  await page.getByTestId('portal-que-ve-ventana').waitFor();
  await page.getByTestId('portal-que-ve-cambiar').click();
  const dlgPortal = page.getByRole('dialog', {name: 'Permisos del portal de la clínica'});
  await dlgPortal.getByText('Estado de cuenta (saldo con laboratorio)').click();
  await dlgPortal.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText('Permisos del portal guardados').first().waitFor();
  const [vis] = await q('SELECT visibility,revision::text FROM customer_portal_settings WHERE customer_id=$1', [cli.id]);
  assert.deepEqual(vis.visibility, ['ordenes', 'historial', 'estado_cuenta']);
  ev.portal = vis;
  // SPEC-DENTISTAS RD-30: textos nuevos de la vista no disponible (la clínica ya la tiene habilitada; la sesión no ve importes).
  await portal.getByTestId('portal-tab-cuenta').click();
  await portal.getByText('Vista no disponible').waitFor();
  await portal.getByText('Tu sesión no puede ver importes.').waitFor();
  await page.screenshot({path: `${SHOTS}/A-05-portal-cuenta-sin-economia.png`});
  ev.errores_consola = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'));
  console.log(JSON.stringify(ev, null, 1));
} catch (e) {
  await page.screenshot({path: `${SHOTS}/A-ERROR.png`});
  console.error('FALLO', e);
  console.error('errores', errores);
  throw e;
} finally {
  await browser.close();
  }

}

async function recorridoB() {
// Recorrido B (Recepción): alta de doctor con su clínica (DP30: una clínica o cuenta propia, no las dos), preferencias, alerta crítica y
// su resolución, filtros de Historial y Notas. Cada paso se confirma en la base.
const suf = Date.now().toString(36).toUpperCase().slice(-5);
const nombre = `Dra. Recorrido ${suf} · SINTÉTICA`;
const ev = {sufijo: suf};
const {browser, page, errores} = await abrir('recepcion');
try {
  await irADentistas(page);
  await vista(page, 'Doctores');
  await page.getByRole('button', {name: 'Nuevo doctor'}).click();
  const dlg = page.getByRole('dialog', {name: 'Nuevo doctor'});
  await dlg.getByLabel(/^Nombre( \*)?$/).fill(nombre);
  await dlg.getByLabel('Código').fill(`DREC-${suf}`);
  await dlg.getByLabel('Especialidad').click();
  await page.getByRole('option', {name: 'Implantología', exact: true}).click();
  await dlg.getByLabel('Correo').fill('doctora.recorrido@example.invalid');
  await dlg.getByLabel('Canal preferido').click();
  await page.getByRole('option', {name: 'Correo', exact: true}).click();
  const clinicaB = dlg.getByRole('radio', {name: /Centro Dental Sonrisa Centro/});
  await clinicaB.check();
  // DP30: encender la cuenta propia quita la clínica, y elegir la clínica apaga la cuenta propia.
  await dlg.getByRole('switch').click();
  assert.equal(await clinicaB.isChecked(), false, 'la cuenta propia quita la clínica');
  await clinicaB.check();
  assert.equal(await dlg.getByRole('switch').getAttribute('aria-checked'), 'false', 'la clínica apaga la cuenta propia');
  await page.screenshot({path: `${SHOTS}/B-01-nuevo-doctor.png`});
  await dlg.getByRole('button', {name: 'Registrar doctor'}).click();
  await page.getByText('Doctor registrado').first().waitFor();
  const fichaPanel = page.getByRole('dialog', {name: 'Ficha de doctor'});
  await fichaPanel.getByRole('heading', {name: nombre}).waitFor();
  const ficha = await completa(page, fichaPanel, 'doctor');
  const [doc] = await q(`SELECT d.id,d.display_name,dp.code,dp.specialty,dp.preferred_channel,
      (SELECT array_agg(cu.kind||':'||cu.display_name ORDER BY cu.kind) FROM customer_dentists cd JOIN customers cu ON cu.id=cd.customer_id WHERE cd.dentist_id=d.id AND cd.active) AS vinculos
    FROM dentists d JOIN dentist_profiles dp ON dp.dentist_id=d.id WHERE dp.code=$1`, [`DREC-${suf}`]);
  assert.equal(doc.display_name, nombre);
  assert.deepEqual([doc.specialty, doc.preferred_channel], ['implantologia', 'email']);
  assert.deepEqual(doc.vinculos, ['clinic:Centro Dental Sonrisa Centro']);
  ev.alta = doc;

  // Preferencias.
  await sinAvisos(page);
  await (await seccion(ficha, 'preferencias')).getByRole('button', {name: 'Editar preferencias'}).click();
  const dlgP = page.getByRole('dialog', {name: `Preferencias · ${nombre}`});
  await dlgP.getByPlaceholder('Agregar técnica frecuente…').fill('Pilares personalizados de titanio (recorrido)');
  await dlgP.getByRole('button', {name: 'Agregar'}).click();
  await dlgP.getByLabel('Horario').first().fill('Antes de 12:00');
  await dlgP.getByLabel('Reportes').fill('Por orden (recorrido)');
  await dlgP.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText('Preferencias guardadas').first().waitFor();
  const [pref] = await q('SELECT preferences,revision::text FROM dentist_profiles WHERE dentist_id=$1', [doc.id]);
  assert.deepEqual(pref.preferences.tecnicas, ['Pilares personalizados de titanio (recorrido)']);
  assert.equal(pref.preferences.entrega.horario, 'Antes de 12:00');
  assert.equal(pref.preferences.comunicacion.reportes, 'Por orden (recorrido)');
  ev.preferencias = pref;
  await (await seccion(ficha, 'preferencias')).getByText('Pilares personalizados de titanio (recorrido)').waitFor();

  // Alerta crítica desde la ficha y resolución.
  await sinAvisos(page);
  await ficha.getByRole('button', {name: 'Agregar nota'}).last().click();
  const dlgN = page.getByRole('dialog', {name: /Nueva nota interna|Nueva alerta/});
  await dlgN.getByLabel('Tipo').click();
  await page.getByRole('option', {name: 'Alerta', exact: true}).click();
  await dlgN.getByLabel('Severidad').click();
  await page.getByRole('option', {name: 'Crítica', exact: true}).click();
  await dlgN.getByLabel('Texto').fill(`Confirmar tono por fotografía antes de producir (recorrido ${suf})`);
  await dlgN.getByRole('button', {name: 'Registrar'}).click();
  await page.getByText('Alerta registrada').first().waitFor();
  await ficha.getByText('Alertas y pendientes').waitFor();
  await page.screenshot({path: `${SHOTS}/B-02-ficha-con-alerta.png`});
  const [al] = await q("SELECT id,kind,severity,resolved_at FROM crm_notes WHERE entity='dentista' AND entity_id=$1", [doc.id]);
  assert.deepEqual([al.kind, al.severity, al.resolved_at], ['alerta', 'critica', null]);
  const notif = await q("SELECT title FROM notifications WHERE kind='dentistas.alerta' AND entity_id=$1", [doc.id]);
  assert.equal(notif.length, 1);
  await sinAvisos(page);
  await ficha.getByRole('button', {name: 'Resolver'}).first().click();
  const dlgR = page.getByRole('dialog', {name: 'Resolver alerta'});
  await dlgR.getByRole('button', {name: 'Marcar como resuelta'}).click();
  await page.getByText('Alerta resuelta').first().waitFor();
  const [al2] = await q('SELECT resolved_at IS NOT NULL AS resuelta,u.display_name AS por FROM crm_notes n JOIN users u ON u.id=n.resolved_by WHERE n.id=$1', [al.id]);
  assert.equal(al2.resuelta, true);
  ev.alerta = {id: al.id, resuelta_por: al2.por, aviso: notif[0].title};
  await sinAvisos(page);
  await cerrarFicha(page);

  // Notas: filtro de alertas resueltas muestra la recién resuelta.
  await vista(page, 'Notas internas');
  await page.getByRole('group', {name: 'Tipo'}).getByRole('button', {name: 'Resueltas'}).click();
  await page.getByText(`Confirmar tono por fotografía antes de producir (recorrido ${suf})`).waitFor();
  await page.screenshot({path: `${SHOTS}/B-03-notas-resueltas.png`});

  // Historial filtrado por la clínica CLN-001 (servidor) y paso a Órdenes con UUID.
  await vista(page, 'Historial');
  await page.getByLabel('Filtrar por cliente').selectOption({label: 'Dental Premium Norte'});
  await page.getByRole('button', {name: 'Entregada', exact: true}).click();
  await page.waitForTimeout(800);
  const filas = await page.locator('table tbody tr').count();
  const [h] = await q(`SELECT count(*)::int AS n FROM orders o JOIN order_admin oa ON oa.order_id=o.id JOIN customer_profiles cp ON cp.customer_id=o.customer_id
    WHERE cp.code='CLN-001' AND oa.delivered_at IS NOT NULL`);
  assert.equal(filas, h.n, 'mismas entregadas que en la base');
  ev.historial = {filas, base: h.n};
  await page.screenshot({path: `${SHOTS}/B-04-historial-filtrado.png`});
  ev.errores_consola = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'));
  console.log(JSON.stringify(ev, null, 1));
} catch (e) {
  await page.screenshot({path: `${SHOTS}/B-ERROR.png`});
  console.error('FALLO', e);
  console.error('errores', errores);
  throw e;
} finally {
  await browser.close();
  }

}

async function recorridoC() {
// Recorrido C: permisos por rol. Técnico (sin dentistas.leer): no ve el módulo y el servidor responde 403.
// Dirección (dentistas.leer + economía, sin gestionar/notas): ve importes, no ve acciones y el servidor rechaza escribir.
// Administración: edita condiciones comerciales (economía) y se confirma en la base.
const ev = {};
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await fetch('/api/v1/session').then(r => r.json());
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, code: (await r.json()).code};
}, {path, body});
const leer = (page, path) => page.evaluate(async (path) => (await fetch(`/api/v1${path}`)).status, path);
const altaMinima = {nombre: 'Clínica desde rol sin permiso · SINTÉTICA', estado: 'prospecto', portal: {visibilidad: ['ordenes'], quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}};
const [cli] = await q("SELECT cu.id,cu.display_name FROM customers cu JOIN customer_profiles cp ON cp.customer_id=cu.id WHERE cp.code LIKE 'REC-%' ORDER BY cu.created_at DESC LIMIT 1");

// Técnico.
{
  const {browser, page} = await abrir('tecnico');
  try {
    assert.equal(await tieneModulo(page, /Dentistas/), false, 'el técnico no ve el módulo');
    ev.tecnico = {lectura_resumen: await leer(page, '/dentistas/resumen'), lectura_clientes: await leer(page, '/dentistas/clientes'),
      alta_clinica: await comando(page, '/dentistas/clientes', altaMinima), nota: await comando(page, '/dentistas/notas', {entidad: 'cliente', entidad_id: cli.id, tipo: 'nota', texto: 'x'})};
    assert.deepEqual([ev.tecnico.lectura_resumen, ev.tecnico.lectura_clientes, ev.tecnico.alta_clinica.status, ev.tecnico.nota.status], [403, 403, 403, 403]);
    await page.screenshot({path: `${SHOTS}/C-01-tecnico-sin-modulo.png`});
  } finally { await browser.close(); }
}

// Finanzas: lee Dentistas con importes, sin gestionar ni notas. Dirección ya no sirve para la negativa: tiene los permisos
// de Administración (respuesta 42, 2026-10-22).
{
  const {browser, page, errores} = await abrir('finanzas');
  try {
    await irADentistas(page);
    await vista(page, 'Clínicas');
    await page.getByLabel('Buscar clínica').waitFor();
    assert.equal(await page.getByRole('button', {name: 'Nueva clínica'}).count(), 0, 'sin dentistas.gestionar no hay alta');
    // SPEC-DENTISTAS: Estado de cuenta ya no es pestaña de Dentistas; el saldo vive en el Resumen (con economía).
    assert.equal(await page.getByTestId('dent-tab-estado-cuenta').count(), 0, 'Estado de cuenta ya no está en Dentistas');
    const resumenF = await abrirResumen(page);
    await resumenF.getByText('Saldo por cobrar', {exact: true}).waitFor();
    const [s] = await q(`SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)),0)::numeric(14,2)::text AS saldo FROM charges ch`);
    const esperado = Number(s.saldo).toLocaleString('es-MX', {style: 'currency', currency: 'MXN'});
    await resumenF.getByText(esperado, {exact: true}).first().waitFor();
    await page.screenshot({path: `${SHOTS}/C-02-finanzas-estado-cuenta.png`});
    await cerrarResumen(page);
    await vista(page, 'Notas internas');
    await page.getByText('Solo lectura').last().waitFor();
    assert.equal(await page.getByRole('button', {name: 'Nueva nota'}).count(), 0, 'sin dentistas.notas no hay alta de notas');
    ev.finanzas = {saldo_ui: esperado, saldo_base: s.saldo, alta_clinica: await comando(page, '/dentistas/clientes', altaMinima),
      nota: await comando(page, '/dentistas/notas', {entidad: 'cliente', entidad_id: cli.id, tipo: 'nota', texto: 'Intento sin permiso'}),
      estado: await comando(page, `/dentistas/clientes/${cli.id}/estado`, {expected_revision: '1', estado: 'inactivo', motivo: 'Intento sin permiso'})};
    assert.deepEqual([ev.finanzas.alta_clinica.status, ev.finanzas.nota.status, ev.finanzas.estado.status], [403, 403, 403]);
    ev.finanzas.errores_consola = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401') && !e.includes('403'));
  } finally { await browser.close(); }
}

// Administración: condiciones comerciales (economía) desde «Editar ficha».
{
  // Sedes apagadas: la clínica tiene una sede asignada por SQL (con la revisión sumada, como exige el trigger) antes de abrir la
  // ficha; editar otros campos por la interfaz, que ya no muestra la sede, no debe borrarla.
  const [sedeCentro] = await q("SELECT id FROM sites WHERE code='centro'");
  assert.ok(sedeCentro, 'la sede de ejemplo «centro» existe');
  await q('UPDATE customer_profiles SET site_id=$1, revision=revision+1 WHERE customer_id=$2', [sedeCentro.id, cli.id]);
  const {browser, page, errores} = await abrir('admin-lab');
  try {
    await irADentistas(page);
    await vista(page, 'Clínicas');
    await page.getByLabel('Buscar clínica').fill(cli.display_name.slice(0, 24));
    await page.getByRole('button', {name: `Abrir ficha de ${cli.display_name}`}).click();
    const fichaPanel = page.getByRole('dialog', {name: 'Ficha de clínica'});
    await fichaPanel.getByRole('heading', {name: cli.display_name}).waitFor();
    const ficha = await completa(page, fichaPanel, 'clinica');
    // SPEC-DENTISTAS RD-20: el saldo de la clínica vive en la sección plegable «Saldo» de la ficha.
    await (await seccion(ficha, 'saldo')).getByText('Saldo por cobrar', {exact: true}).waitFor();
    await ficha.getByRole('button', {name: 'Editar ficha'}).click();
    const dlg = page.getByRole('dialog', {name: `Editar ficha · ${cli.display_name}`});
    await dlg.getByLabel('Días de crédito').fill('20');
    await dlg.getByLabel('Límite de crédito (MXN)').fill('3500.50');
    assert.equal(await dlg.getByLabel('Sede').count(), 0, 'la edición de la clínica no muestra la sede');
    // C1 (2026-11-09, 718b62c): una sola lista de precios; ya no hay segmento comercial que elegir.
    await dlg.getByRole('button', {name: 'Guardar'}).click();
    await page.getByText('Ficha actualizada').first().waitFor();
    const [cp] = await q('SELECT cp.credit_days,cp.credit_limit::text,cp.revision::text FROM customer_profiles cp WHERE cp.customer_id=$1', [cli.id]);
    assert.deepEqual([cp.credit_days, cp.credit_limit], [20, '3500.50']);
    const [cs] = await q('SELECT site_id FROM customer_profiles WHERE customer_id=$1', [cli.id]);
    assert.equal(cs.site_id, sedeCentro.id, 'editar otros campos no borra la sede de la clínica');
    await (await seccion(ficha, 'saldo')).getByText('$3,500.50').waitFor();
    await page.screenshot({path: `${SHOTS}/C-03-admin-condiciones.png`});
    ev.admin = {condiciones: cp, errores_consola: errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'))};
  } finally { await browser.close(); }
}
console.log(JSON.stringify(ev, null, 1));

}

async function recorridoD() {
// Recorrido D: Finanzas (economía) — detalle de estado de cuenta y portal con importes cuadrados con la base;
// Recepción — descarga reautorizada de un archivo y «Ver ficha» desde Preferencias (defecto del prototipo corregido).
const ev = {};
const [cl1] = await q("SELECT cu.id,cu.display_name FROM customers cu JOIN customer_profiles cp ON cp.customer_id=cu.id WHERE cp.code='CLN-001'");
const [saldo] = await q(`SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)),0)::numeric(14,2)::text AS s,count(*)::int AS cargos FROM charges ch WHERE ch.customer_id=$1`, [cl1.id]);
const fmt = v => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN'});
{
  const {browser, page, errores} = await abrir('finanzas');
  try {
    await irADentistas(page);
    // SPEC-DENTISTAS: el detalle del estado de cuenta ya no está en Dentistas (a) y vive en Finanzas › Estados con las mismas cifras (b).
    assert.equal(await page.getByTestId('dent-tab-estado-cuenta').count(), 0, 'Estado de cuenta ya no está en Dentistas');
    await page.getByTestId('dentistas-mas').click();
    assert.equal(await page.getByRole('menuitem', {name: /Estado de cuenta/}).count(), 0, 'ni en «Más»');
    await page.getByTestId('dentistas-mas').click();
    await esperarModulo(page, /Dentistas/);
    await abrirModulo(page, /Finanzas/);
    await abrirVistaFinanzas(page, 'estados');
    await page.getByLabel('Cliente del estado de cuenta').click();
    await page.getByRole('option', {name: new RegExp(cl1.display_name)}).click();
    await page.getByLabel('Periodo', {exact: true}).click();
    await page.getByRole('option', {name: 'Desde el inicio', exact: true}).click();
    const det = page.getByTestId('fin-estado-cuenta');
    await det.waitFor();
    await det.getByText(fmt(saldo.s), {exact: true}).first().waitFor();
    const filasCargo = await det.locator('[data-testid^="fin-mov-CAR-"]').count();
    assert.equal(filasCargo, saldo.cargos, 'un renglón por cargo de la base');
    await page.screenshot({path: `${SHOTS}/D-01-finanzas-detalle-cuenta.png`});
    await abrirModulo(page, /Dentistas/);
    await page.getByTestId('barra-pestanas-dentistas').waitFor();
    // Portal con economía (CLN-001 tiene «Estado de cuenta» habilitado).
    await vista(page, 'Clínicas');
    await page.getByLabel('Buscar clínica').fill('CLN-001');
    await page.getByRole('button', {name: `Abrir ficha de ${cl1.display_name}`}).waitFor();
    await page.getByRole('button', {name: `Abrir ficha de ${cl1.display_name}`}).getByRole('button', {name: 'Abrir portal'}).click();
    const portal = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
    await portal.getByTestId('portal-tab-cuenta').click();
    await portal.getByText('Saldo pendiente con el laboratorio').first().waitFor();
    await portal.getByTestId('portal-cuenta-saldo').getByText(fmt(saldo.s), {exact: true}).waitFor();
    // SPEC-DENTISTAS: la pestaña «Por doctor» pasó a la pestaña Órdenes (Select «Doctor»); conserva la columna Saldo con economía.
    await portal.getByTestId('portal-tab-ordenes').click();
    await portal.getByRole('columnheader', {name: 'Saldo'}).waitFor();
    await page.screenshot({path: `${SHOTS}/D-02-finanzas-portal.png`});
    ev.finanzas = {cliente: cl1.display_name, saldo_base: saldo.s, cargos_base: saldo.cargos, filas_cargo_ui: filasCargo,
      errores_consola: errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'))};
  } finally { await browser.close(); }
}
{
  const {browser, page, errores} = await abrir('recepcion');
  try {
    await irADentistas(page);
    await vista(page, 'Archivos');
    const tarjeta = page.getByText('contrato-recorrido.pdf').first();
    await tarjeta.waitFor();
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Descargar'}).first().click()]);
    const ruta = await descarga.path();
    assert.match(readFileSync(ruta, 'latin1'), /^%PDF-1\.4/);
    ev.descarga = {archivo: descarga.suggestedFilename()};
    await vista(page, 'Doctores');
    await page.getByTestId('dent-sub-preferencias').click();
    await page.getByRole('button', {name: 'Ver ficha'}).first().click();
    await (await seccion(await completa(page, page.getByRole('dialog', {name: 'Ficha de doctor'}), 'doctor'), 'preferencias')).getByText('Preferencias técnicas', {exact: true}).waitFor(); // SPEC-DENTISTAS: «Preferencias técnicas frecuentes» pasó a «Preferencias técnicas»
    ev.preferencias_ver_ficha = 'abre la ficha del doctor';
    await page.screenshot({path: `${SHOTS}/D-03-preferencias-ver-ficha.png`});
    ev.recepcion_errores = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'));
  } finally { await browser.close(); }
}
console.log(JSON.stringify(ev, null, 1));

}

async function recorridoE() {
// Recorrido E: barra lateral DentistasSummary con cifras del servidor (coinciden con la base); importes ocultos sin
// economía y visibles con ella; navegación rápida a la pestaña.
const [n] = await q(`SELECT (SELECT count(*) FROM customers WHERE kind='clinic')::int AS clinicas,(SELECT count(*) FROM dentists)::int AS doctores,
  (SELECT count(*) FROM crm_notes WHERE kind='alerta' AND resolved_at IS NULL)::int AS alertas`);
const ev = {base: n};
for (const user of ['recepcion', 'direccion']) {
  const {browser, page, errores} = await abrir(user);
  try {
    await irADentistas(page);
    // SPEC-DENTISTAS RD-01/RD-02: no hay panel lateral ni insignia; las mismas cifras viven en el Resumen (Popover de la barra).
    assert.equal(await page.getByRole('group', {name: 'Métricas de dentistas'}).count(), 0, 'ya no hay panel lateral de Dentistas');
    const lateral = await abrirResumen(page);
    const valor = async (testId) => Number((await lateral.getByTestId(testId).innerText()).trim().split('\n')[0]);
    const vistos = {clinicas: await valor('dent-resumen-clinicas'), doctores: await valor('dent-resumen-doctores'), alertas: await valor('dent-resumen-alertas')};
    assert.deepEqual(vistos, n);
    const importes = await lateral.getByTestId('dent-resumen-dinero').count();
    ev[user] = {vistos, tarjeta_saldo: importes > 0};
    await lateral.getByTestId('dent-resumen-alertas').click();
    // SPEC-DENTISTAS: «Notas internas» vive en «Más»; al estar activa la barra la marca con aria-current="page".
    await page.locator('nav[aria-label="Pestañas de Dentistas"] [aria-current="page"]').filter({hasText: /^Notas internas/}).waitFor();
    await page.screenshot({path: `${SHOTS}/E-${user}-lateral.png`});
    ev[user].errores = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'));
  } finally { await browser.close(); }
}
assert.equal(ev.recepcion.tarjeta_saldo, false, 'sin economía no se muestra el saldo');
assert.equal(ev.direccion.tarjeta_saldo, true, 'con economía sí');
console.log(JSON.stringify(ev, null, 1));

}

async function recorridoF() {
// Recorrido F (Administración): vincular y desvincular doctor desde la ficha de clínica, desactivar un contacto,
// «Ver en Órdenes» (cambio de módulo con UUID), Estadísticas «Todo» contra la base y vista por doctor del estado de cuenta.
const ev = {};
const [cli] = await q("SELECT cu.id,cu.display_name FROM customers cu JOIN customer_profiles cp ON cp.customer_id=cu.id WHERE cp.code LIKE 'REC-%' ORDER BY cu.created_at DESC LIMIT 1");
const sufF = Date.now().toString(36).toUpperCase().slice(-5);
const carlos = await doctorSinClinica(`Dr. Vínculo ${sufF} · SINTÉTICO`, `DVIN-${sufF}`);
const {browser, page, errores} = await abrir('admin-lab');
try {
  await irADentistas(page);
  await vista(page, 'Clínicas');
  await page.getByLabel('Buscar clínica').fill(cli.display_name.slice(0, 24));
  await page.getByRole('button', {name: `Abrir ficha de ${cli.display_name}`}).click();
  const fichaPanel = page.getByRole('dialog', {name: 'Ficha de clínica'});
  await fichaPanel.getByRole('heading', {name: cli.display_name}).waitFor();
  const ficha = await completa(page, fichaPanel, 'clinica');
  // Vincular. SPEC-DENTISTAS: los doctores y contactos viven en secciones plegables de la ficha.
  await seccion(ficha, 'doctores');
  await ficha.getByRole('button', {name: 'Asociar doctor'}).click();
  const dlgV = page.getByRole('dialog', {name: 'Asociar doctor a la clínica'});
  const doctor = dlgV.getByRole('combobox', {name: 'Doctor'});
  await doctor.click();
  await doctor.fill(`Vínculo ${sufF}`);
  await dlgV.getByRole('listbox', {name: 'Doctor'}).getByRole('option').filter({hasText: carlos.nombre}).first().click();
  await dlgV.getByRole('button', {name: 'Vincular'}).click();
  await page.getByText('Vínculo activo').first().waitFor();
  assert.deepEqual((await q('SELECT active FROM customer_dentists WHERE customer_id=$1 AND dentist_id=$2', [cli.id, carlos.id]))[0], {active: true});
  // Desvincular (confirmación).
  await sinAvisos(page);
  await seccion(ficha, 'doctores');
  await ficha.getByRole('button', {name: `Desvincular ${carlos.nombre}`}).click();
  await page.getByRole('dialog', {name: 'Desvincular doctor'}).getByRole('button', {name: 'Desvincular'}).click();
  await page.getByText('Vínculo desactivado').first().waitFor();
  assert.deepEqual((await q('SELECT active FROM customer_dentists WHERE customer_id=$1 AND dentist_id=$2', [cli.id, carlos.id]))[0], {active: false});
  ev.vinculo = 'activado y desactivado';
  // Desactivar un contacto que no es el responsable financiero.
  await sinAvisos(page);
  await seccion(ficha, 'contactos');
  await ficha.getByRole('button', {name: 'Editar contacto Lic. Contacto Recorrido'}).click();
  const dlgC = page.getByRole('dialog', {name: 'Editar contacto'});
  await dlgC.getByRole('switch', {name: /Activo/}).click();
  await dlgC.getByRole('button', {name: 'Guardar'}).click();
  await page.getByText('Contacto actualizado').first().waitFor();
  assert.deepEqual((await q("SELECT active FROM customer_contacts WHERE customer_id=$1 AND name='Lic. Contacto Recorrido'", [cli.id]))[0], {active: false});
  ev.contacto = 'desactivado';
  await page.screenshot({path: `${SHOTS}/F-01-ficha-tras-cambios.png`});
  // «Ver en Órdenes»: cambia al módulo de Órdenes (el filtro viaja con el UUID de la clínica).
  await sinAvisos(page);
  await seccion(ficha, 'doctores');
  await ficha.getByRole('button', {name: /Ver en Órdenes/}).first().click();
  await esperarModulo(page, /Órdenes/);
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('heading', {name: 'Dentistas', exact: true}).count(), 0, 'salió del módulo Dentistas');
  ev.ver_en_ordenes = 'módulo Órdenes activo';
  await irADentistas(page);
  // SPEC-DENTISTAS: Estadísticas vive en Dentistas › Más; Estado de cuenta ya no (a) y su cifra vive en Finanzas › Estados.
  assert.equal(await page.getByTestId('dent-tab-estado-cuenta').count(), 0, 'Estado de cuenta ya no está en Dentistas');
  // Estadísticas «Todo» contra la base.
  await vista(page, 'Estadísticas');
  await page.getByRole('group', {name: 'Periodo'}).getByRole('button', {name: 'Todo'}).click();
  const [n] = await q('SELECT count(*)::int AS n FROM orders');
  await page.getByText('Periodo: todo hasta').waitFor();
  const visto = await page.getByText('Órdenes del periodo').locator('xpath=preceding-sibling::p[1]').innerText();
  assert.equal(Number(visto), n.n);
  ev.estadisticas = {ui: Number(visto), base: n.n};
  await page.screenshot({path: `${SHOTS}/F-02-estadisticas-todo.png`});
  // SPEC-DENTISTAS: la tabla «Facturación por doctor solicitante» ya no existe; su equivalente en Estadísticas es «Doctores por
  // facturación/órdenes», que es un ranking de a lo sumo 10 doctores (con órdenes o facturado en el periodo), no una fila por cada
  // doctor. Se conserva el conteo de filas contra la base con ese tope.
  const tarjetaDoctores = page.locator('div.rounded-xl').filter({has: page.getByRole('heading', {name: /^Doctores por (facturación|órdenes)$/})});
  const filas = await tarjetaDoctores.locator('tbody tr').count();
  const [d] = await q(`SELECT least(count(DISTINCT h.requesting_dentist_id),10)::int AS n FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE h.requesting_dentist_id IS NOT NULL`);
  assert.equal(filas, d.n);
  ev.cuenta_doctores_ranking = {filas, base: d.n};
  // SPEC-DENTISTAS: además, la facturación por doctor vive en la ficha del doctor (saldo), con el mismo número de doctores en la base.
  const [dm] = await q(`SELECT d.id,d.display_name,count(o.id)::int AS n FROM dentists d LEFT JOIN order_header_versions h ON h.requesting_dentist_id=d.id LEFT JOIN orders o ON (o.laboratory_id,o.id,o.header_revision)=(h.laboratory_id,h.order_id,h.header_revision)
    GROUP BY d.id,d.display_name ORDER BY count(o.id) DESC, d.display_name LIMIT 1`);
  await vista(page, 'Doctores');
  await page.getByLabel('Buscar doctor').fill(dm.display_name.slice(0, 20));
  await page.getByRole('button').filter({hasText: dm.display_name}).first().click();
  const fichaD = await completa(page, page.getByRole('dialog', {name: 'Ficha de doctor'}), 'doctor');
  const cifras = await seccion(fichaD, 'cifras');
  assert.equal(Number(await cifras.getByText('Órdenes totales', {exact: true}).locator('xpath=following-sibling::*[1]').innerText()), dm.n);
  await seccion(fichaD, 'saldo');
  await fichaD.getByText('Saldo de sus órdenes').waitFor();
  ev.cuenta_doctores = 'saldo del doctor en su ficha';
  ev.errores_consola = errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401'));
  console.log(JSON.stringify(ev, null, 1));
} catch (e) {
  await page.screenshot({path: `${SHOTS}/F-ERROR.png`});
  console.error('FALLO', e);
  console.error('errores', errores);
  throw e;
} finally { await browser.close(); }

}

async function recorridoG() {
// Recorrido G (CX-09): cuenta de tipo «laboratorio» creada desde el selector de la ficha del doctor, filtrada por tipo; es solo una
// etiqueta (sin portal) y Finanzas, que no gestiona, no ve el alta.
const suf = Date.now().toString(36).toUpperCase().slice(-5);
const doc = await doctorSinClinica(`Dr. Fresadora ${suf} · SINTÉTICO`, `DLAB-${suf}`);
const cuenta = `Laboratorio ${doc.nombre}`;
{
  const {browser, page, errores} = await abrir('recepcion');
  try {
    await irADentistas(page);
    await vista(page, 'Doctores');
    await page.getByLabel('Buscar doctor').fill(`Fresadora ${suf}`);
    await page.getByRole('button').filter({hasText: doc.nombre}).first().click();
    const ficha = await completa(page, page.getByRole('dialog', {name: 'Ficha de doctor'}), 'doctor');
    await seccion(ficha, 'clinicas');
    await ficha.getByRole('button', {name: 'Cuenta independiente'}).click();
    const dlg = page.getByRole('dialog', {name: 'Cuenta como doctor independiente'});
    await dlg.getByLabel('Tipo de cliente').click();
    await page.getByRole('option', {name: 'Laboratorio', exact: true}).click();
    await dlg.getByLabel(/^Nombre de la cuenta/).fill(cuenta);
    await dlg.getByRole('button', {name: 'Crear cuenta'}).click();
    await page.getByText('Cuenta de laboratorio creada').first().waitFor();
    const [fila] = await q("SELECT cu.kind,cu.display_name FROM customers cu WHERE cu.display_name=$1", [cuenta]);
    assert.equal(fila.kind, 'laboratorio');
    await cerrarFicha(page);
    // SPEC-DENTISTAS: el Resumen es un Popover de la barra.
    const resG = await abrirResumen(page);
    await resG.getByText('Laboratorios', {exact: true}).first().waitFor();
    await cerrarResumen(page);
    await vista(page, 'Clínicas');
    await page.getByLabel('Filtrar por tipo de cliente').click();
    await page.getByRole('option', {name: 'Laboratorios', exact: true}).click();
    await page.getByLabel('Buscar clínica').fill(cuenta.slice(0, 30));
    await page.getByRole('button', {name: `Abrir ficha de ${cuenta}`}).waitFor();
    await page.getByLabel('Filtrar por tipo de cliente').click();
    await page.getByRole('option', {name: 'Clínicas', exact: true}).click();
    assert.equal(await page.getByRole('button', {name: `Abrir ficha de ${cuenta}`}).count(), 0, 'no aparece entre las clínicas');
    assert.deepEqual(errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401')), []);
  } finally { await browser.close(); }
}
{
  const {browser, page, errores} = await abrir('finanzas');
  try {
    await irADentistas(page);
    await vista(page, 'Doctores');
    await page.getByLabel('Buscar doctor').fill(`Fresadora ${suf}`);
    await page.getByRole('button').filter({hasText: doc.nombre}).first().click();
    const ficha = await completa(page, page.getByRole('dialog', {name: 'Ficha de doctor'}), 'doctor');
    await ficha.getByRole('heading', {name: doc.nombre}).waitFor();
    await seccion(ficha, 'clinicas');
    assert.equal(await ficha.getByRole('button', {name: 'Cuenta independiente'}).count(), 0, 'sin dentistas.gestionar no hay alta de cuenta');
    assert.deepEqual(errores.filter(e => !e.includes('/api/v1/session') && !e.includes('401')), []);
  } finally { await browser.close(); }
}
}

try {
  for (const [nombre, fn] of [['A', recorridoA], ['B', recorridoB], ['C', recorridoC], ['D', recorridoD], ['E', recorridoE], ['F', recorridoF], ['G', recorridoG]]) {
    console.log(`── Recorrido ${nombre}`);
    await fn();
  }
  console.log(`Recorridos completos. Capturas en ${SHOTS}`);
} finally {
  await db.end();
}
