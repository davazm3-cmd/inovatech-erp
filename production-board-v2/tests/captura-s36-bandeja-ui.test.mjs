import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const leer=p=>readFileSync(new URL(`../apps/web/src/${p}`,import.meta.url),'utf8');
const panel=leer('components/captura/RevisionOrdenPanel.jsx'),bandeja=leer('pages/BandejaPorAceptarPage.jsx'),app=leer('App.jsx'),captura=leer('pages/CapturaOrdenPage.jsx');
test('CA-171 los dos botones de aceptar se desactivan mientras haya faltantes y accept() no actúa',()=>{
 assert.match(panel,/missing=EMPTY/);
 const acepta=panel.split('\n').find(l=>l.includes('const accept=(produce=false)'));assert.ok(acepta&&/missing\.length/.test(acepta));
 assert.equal((panel.match(/disabled=\{[^}]*missing\.length>0/g)??[]).length,2);
 assert.match(panel,/Aceptar orden/);assert.match(panel,/Aceptar y pasar a producción/);
});
test('CA-168 la lista de faltantes es visible con código y mensaje, y avisa cuando no hay nada pendiente',()=>{
 assert.match(panel,/aria-label="Lo que falta"/);assert.match(panel,/data-missing-code=\{m\.code\}/);assert.match(panel,/\{m\.message\}/);assert.match(panel,/Nada pendiente/);
 assert.match(panel,/missing=\{data\.missing\?\?EMPTY\}/);
});
test('§10.21 la confirmación de aceptar usa el texto literal con folio y fechas compromiso',()=>{
 assert.match(panel,/Aceptar la orden \$\{[^}]+\}\. Quedará aceptada con estas fechas compromiso: \$\{[^}]+\}\. La clínica recibirá el aviso\./);
 assert.match(panel,/window\.confirm/);
});
test('R-168 la economía solo se muestra si el servidor la envía',()=>{assert.match(panel,/data\.economy&&/);assert.match(panel,/Precio y situación comercial/);});
test('CA-164 la bandeja Por aceptar existe, está en la ruta y se enlaza desde Captura solo con ordenes.revisar',()=>{
 assert.match(app,/path:?\s*['"]\/captura\/por-aceptar['"]|path="\/captura\/por-aceptar"/);
 assert.match(captura,/ordenes\.revisar/);assert.match(captura,/to="\/captura\/por-aceptar"/);
 assert.match(bandeja,/\/captura\/bandeja\/por-aceptar/);assert.match(bandeja,/x-order-context/i);
 for(const t of ['Folio','Enviado','Canal','Enviado por','Cliente','Dentista','Lista para aceptar'])assert.ok(bandeja.includes(t),t);
 // Decisión 33 (2026-10-21), §10.21: columnas y filtros nuevos.
 for(const t of ['Paciente','Trabajos','Fecha deseada','Filtros de la bandeja'])assert.ok(bandeja.includes(t),t);
 for(const k of ['cliente','dentista','canal','enviado_desde','enviado_hasta','deseada_desde','deseada_hasta'])assert.match(bandeja,new RegExp(k));
 assert.doesNotMatch(bandeja,/urgentes|Urgentes/);
});
