import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const output=new URL('../../docs/evidence/captura-dental-preview-v2/',import.meta.url);
const origin='http://127.0.0.1:3006';
const expected={
 'vita-classical':['A1','A2','A3','A3.5','A4','B1','B2','B3','B4','C1','C2','C3','C4','D2','D3','D4'],
 'vita-toothguide-3d':['0M1','0M2','0M3','1M1','1M2','2L1.5','2L2.5','2M1','2M2','2M3','2R1.5','2R2.5','3L1.5','3L2.5','3M1','3M2','3M3','3R1.5','3R2.5','4L1.5','4L2.5','4M1','4M2','4M3','4R1.5','4R2.5','5M1','5M2','5M3'],
 'ips-natural-die':['ND1','ND2','ND3','ND4','ND5','ND6','ND7','ND8','ND9'],
};
const browser=await chromium.launch();const result={node:process.version,checks:[],screenshots:[]};
const snapshot=page=>page.locator('main[data-preview-order]').evaluate(el=>JSON.parse(el.dataset.previewOrder));
const select=(page,title)=>page.getByRole('button',{name:new RegExp(`Trabajo \\d · .*${title}`)}).click();
async function open(page,n){await page.getByRole('button',{name:new RegExp(`^Posición ${n} ·`)}).click();return page.getByRole('dialog');}
async function close(dialog){await dialog.getByRole('button',{name:'Cancelar'}).click();}
async function apply(dialog){await dialog.getByRole('button',{name:'Aplicar a la vista previa'}).click();await dialog.waitFor({state:'hidden'});}
async function shot(page,name){await page.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))));await page.screenshot({path:fileURLToPath(new URL(name,output)),fullPage:await page.getByRole('dialog').count()===0});result.screenshots.push(name);}
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function sheetHtml(sheet){return `<!doctype html><html lang="es"><meta charset="utf-8"><title>Hoja básica · Innovatech · ${esc(sheet.id)}</title><style>body{font:14px system-ui;color:#172235;background:#f4f7fb;margin:0;padding:32px}main{max-width:1150px;margin:auto}h1{font-size:28px}h2{color:#145fa7}section{background:white;border:1px solid #d6dfeb;border-radius:12px;padding:22px;margin:22px 0}.notice{background:#fff4d6;padding:14px}table{border-collapse:collapse;width:100%;font-size:12px;margin-top:18px}th,td{border:1px solid #d6dfeb;padding:8px;text-align:left;vertical-align:top}th{background:#eef4fc}.muted{color:#53657c}</style><main><h1>Innovatech · Hoja básica de ejemplo</h1><p class="notice"><strong>Vista previa · Catálogo de prueba, no aprobado</strong></p><p>Orden ${esc(sheet.id)} · ${esc(sheet.patient)} · ${esc(sheet.requester)}</p><p class="muted">Muestra documental del estado en memoria usado en pantalla. Sin registro de impresión ni aprobación clínica. Sin excepciones por diente.</p>${sheet.works.map(w=>`<section data-work="${esc(w.id)}"><h2>${esc(w.title)}</h2><p>${w.quantity} conjunto · ${w.positions.length} posiciones · variante ${esc(w.variant)}</p><p>Trabajo base: ${esc(w.baseWork)}<br>Sustrato base: ${esc(w.baseSubstrate)}<br>Encía: ${esc(w.gum)}</p><table><thead><tr><th>Posición / ausencia</th><th>Soporte / función</th><th>Tratamiento / restauración</th><th>Color efectivo y origen</th><th>Soporte implantario</th></tr></thead><tbody>${w.positions.map(p=>`<tr data-tooth="${p.tooth}"><td>${p.tooth}<br>Diente ausente: ${esc(p.absent)}</td><td>${esc(p.support)}<br>${esc(p.role)}</td><td>${esc(p.treatments)}<br>Restauración: ${esc(p.restoration)}</td><td>Trabajo: ${esc(p.workColor)}<br>Sustrato: ${esc(p.substrate)}<br>Encía: ${esc(p.gum)}</td><td>Componente: ${esc(p.component)}<br>Material del soporte: ${esc(p.supportMaterial)}</td></tr>`).join('')}</tbody></table></section>`).join('')}<p class="muted">Referencias de fija y sustrato verificadas según anexo del usuario de 25-09-2026; no equivalen a aprobación de uso/materiales. Removible y encía: pendientes de confirmar con el laboratorio. LABDEN Legacy y LABDEN 2.0 son antecedentes/proyectos distintos.</p></main></html>`;}
try {
 for(const [size,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]) {
  const context=await browser.newContext({viewport});await context.addInitScript(()=>{for(const method of ['setItem','removeItem','clear'])Storage.prototype[method]=()=>{throw new Error('Storage write forbidden in this preview');};});
  const page=await context.newPage();page.setDefaultTimeout(12000);const requests=[],errors=[];
  page.on('request',r=>{if(/\/(api|auth)\//.test(r.url()))requests.push(r.url());});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/captura-dental-preview');await page.getByRole('heading',{name:'Una orden, varios trabajos'}).waitFor();
  const initial=await snapshot(page);assert.deepEqual(initial.works.map(w=>w.quantity),[1,1,1]);assert.deepEqual(initial.works.map(w=>w.positions.length),[3,16,2]);
  assert.equal(await page.getByLabel('Guía de trabajo',{exact:true}).inputValue(),'ceramic-a');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).isDisabled(),true);
  await page.getByText('Catálogo anterior · vuelva a seleccionar').first().waitFor({state:'attached'});
  let modal=await open(page,34);assert.equal(await modal.getByLabel('Diente ausente').inputValue(),'');
  const before={support:await modal.getByLabel('Soporte',{exact:true}).inputValue(),role:await modal.getByLabel('Función',{exact:true}).inputValue(),material:await modal.getByLabel('Material de restauración').inputValue(),treatment:await modal.getByRole('checkbox').first().isChecked()};
  await modal.getByLabel('Diente ausente').selectOption('yes');assert.equal(await modal.getByRole('button',{name:'Aplicar a la vista previa'}).isDisabled(),true);
  assert.deepEqual({support:await modal.getByLabel('Soporte',{exact:true}).inputValue(),role:await modal.getByLabel('Función',{exact:true}).inputValue(),material:await modal.getByLabel('Material de restauración').inputValue(),treatment:await modal.getByRole('checkbox').first().isChecked()},before);
  assert.deepEqual(await snapshot(page),initial);await modal.getByLabel('Diente ausente').selectOption('no');await apply(modal);
  const after=await snapshot(page);const pos=after.works[0].positions[0];assert.equal(pos.absent,false);assert.deepEqual({...pos,absent:null,confirmed:false},initial.works[0].positions[0]);assert.deepEqual(after.works[0].colors,initial.works[0].colors);
  modal=await open(page,35);await modal.getByLabel('Diente ausente').selectOption('yes');assert.equal(await modal.getByLabel('Función',{exact:true}).inputValue(),'pontic');await apply(modal);
  // Exact independent lists from the supplied annex, not a count-only assertion.
  for(const [id,tones] of Object.entries(expected)) {
   const use=id==='ips-natural-die'?'sustrato':'trabajo';await page.getByLabel('Guía de '+use,{exact:true}).selectOption(id);
   const control=page.getByLabel('Tono de '+use,{exact:true});assert.equal(await control.inputValue(),'');
   assert.deepEqual(await control.locator('option').evaluateAll(opts=>opts.map(o=>o.value).filter(Boolean)),tones);
   await control.selectOption(tones.at(-1));
  }
  await page.getByLabel('Guía de trabajo',{exact:true}).selectOption('vita-classical');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'');await page.getByLabel('Tono de trabajo',{exact:true}).selectOption('A3.5');
  // Preserve bridge suggestions and confirmed values.
  await page.getByRole('button',{name:'Probar sugerencias de puente'}).click();assert.equal(await page.getByLabel('Soporte sugerido 34').isDisabled(),true);await page.getByLabel('Soporte sugerido 36').selectOption('implant');await page.getByRole('button',{name:'Confirmar distribución'}).click();
  modal=await open(page,36);await modal.getByLabel('Componente implantario').selectOption('component-ti');await apply(modal);await shot(page,`${size}-bridge.png`);
  await select(page,'Removible total superior');modal=await open(page,11);
  assert.deepEqual(await modal.getByLabel('Soporte',{exact:true}).locator('option').evaluateAll(o=>o.map(x=>x.value)),['none']);await close(modal);
  const configured=await page.evaluate(async()=>{const m=await import('/src/data/dentalPreview.js');const list=[17,16,15,14,13,12,11,21,22,23,24,25,26,27];return {configured:m.variants.total.examplePositions,alternative:m.initialDentalWorks({...m.variants,total:{...m.variants.total,examplePositions:list}})[1]};});
  assert.deepEqual((await snapshot(page)).works[1].positions.map(p=>p.tooth),configured.configured);assert.equal(configured.alternative.positions.length,14);assert.equal(configured.alternative.quantity,1);assert.equal((await snapshot(page)).works[1].positions.length,16);
  await page.getByLabel('Guía de encía',{exact:true}).selectOption('gum-b');await page.getByLabel('Tono de encía',{exact:true}).selectOption('R-20');await shot(page,`${size}-removable.png`);
  await select(page,'Coronas mixtas 11 y 21');assert.equal(await page.getByLabel('Guía de trabajo',{exact:true}).inputValue(),'ceramic-a');
  await page.getByLabel('Guía de trabajo',{exact:true}).selectOption('vita-toothguide-3d');await page.getByLabel('Tono de trabajo',{exact:true}).selectOption('2M2');
  // Leave substrate unselected deliberately: sheet must distinguish unknown/applicability.
  await page.getByLabel('Guía de sustrato',{exact:true}).selectOption('ips-natural-die');
  modal=await open(page,21);await modal.getByLabel('Diente ausente').selectOption('yes');assert.equal(await modal.getByRole('button',{name:'Aplicar a la vista previa'}).isEnabled(),true);assert.equal(await modal.getByTestId('substrate-reference').count(),0);await modal.getByLabel('Componente implantario').selectOption('component-zr');await shot(page,`${size}-implant-modal.png`);await apply(modal);
  await shot(page,`${size}-mixed.png`);await select(page,'Puente 34–36');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'A3.5');
  const state=await snapshot(page);assert.equal(state.works[1].colors.gum.tone,'R-20');assert.equal(state.works[2].colors.work.tone,'2M2');
  if(size==='desktop') {
   const sheet=await page.evaluate(async state=>(await import('/src/lib/dentalPreview.js')).dentalSheet(state),state);
   assert.equal(sheet.works[0].positions[0].substrate,'IPS Natural Die Material · ND9 · heredado del trabajo');assert.equal(sheet.works[0].positions[1].substrate,'No aplica');assert.equal(sheet.works[2].positions[0].substrate,'Sin indicar · heredado del trabajo');assert.equal(sheet.works[2].positions[1].supportMaterial,'Zirconia sintética de catálogo');
   await writeFile(new URL('screen-state.json',output),JSON.stringify(state,null,2));await writeFile(new URL('sheet-state.json',output),JSON.stringify(sheet,null,2));
   const html=sheetHtml(sheet);await writeFile(new URL('hoja-basica.html',output),html);const doc=await context.newPage();await doc.setContent(html);
   for(const w of sheet.works){const section=doc.locator(`[data-work="${w.id}"]`);assert.equal(await section.locator('tbody tr').count(),w.positions.length);for(const p of w.positions){const row=await section.locator(`[data-tooth="${p.tooth}"]`).innerText();for(const key of ['absent','support','role','restoration','substrate','component','supportMaterial','gum','workColor'])assert.ok(row.includes(p[key]),`${w.id}/${p.tooth}/${key}`);}}
   await shot(doc,'hoja-basica.png');await doc.close();assert.deepEqual(await snapshot(page),state);
  }
  // Reproduce a prior selection made incompatible by a later variant configuration.
  // Test-only changes to module data in this browser context, never files/server/storage.
  await select(page,'Removible total superior');await page.evaluate(async()=>{const source=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/data/dentalPreview.js').name;const {variants}=await import(source);variants.total.supports.push('natural');variants.total.functions.push('crown');});
  modal=await open(page,11);await modal.getByLabel('Soporte',{exact:true}).selectOption('natural');await modal.getByLabel('Función',{exact:true}).selectOption('crown');await modal.getByRole('button',{name:'Retirar tratamientos incompatibles'}).click();await apply(modal);
  await page.evaluate(async()=>{const source=performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/data/dentalPreview.js').name;const {variants}=await import(source);variants.total.supports=['none'];variants.total.functions=['removable'];});
  modal=await open(page,11);assert.equal(await modal.getByLabel('Soporte',{exact:true}).inputValue(),'natural');assert.equal(await modal.getByRole('button',{name:'Aplicar a la vista previa'}).isDisabled(),true);assert.match(await modal.getByLabel('Soporte',{exact:true}).innerText(),/selección previa no admitida/);await close(modal);
  await page.reload();await page.getByRole('heading',{name:'Una orden, varios trabajos'}).waitFor();assert.deepEqual(await snapshot(page),initial);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(await context.cookies(),[]);assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  result.checks.push({size,absence_independent:true,support_filter_and_stale_rejection:true,configuration_16_and_alternative_14:true,quantity_independent:true,exact_lists:[16,29,9],reselection_no_conversion:true,work_isolation:true,no_persistence:true,sheet_matches_screen:size==='desktop'});await context.close();
 }
 result.exit=0;
}catch(error){result.exit=1;result.error=error.stack;process.exitCode=1;console.error(error);}finally{await browser.close();await writeFile(new URL('browser-results.json',output),JSON.stringify(result,null,2)+'\n');}
console.log(JSON.stringify(result));
