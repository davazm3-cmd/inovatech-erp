// Browser acceptance for the synthetic, local-state prototype. No API/DB fixtures.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

assert.equal(process.versions.node.split('.')[0],'22');
const output=new URL('../../docs/evidence/captura-dental-preview/',import.meta.url);
const origin='http://127.0.0.1:3006';
const browser=await chromium.launch({headless:true});
const evidence={node:process.version,origin,checks:[],screenshots:[]};
const apiRequests=[],errors=[];
async function shot(page,name){
 await page.evaluate(()=>Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
 await page.screenshot({path:fileURLToPath(new URL(name,output)),fullPage:await page.getByRole('dialog').count()===0});
 evidence.screenshots.push(name);
}
async function open(page,n){await page.getByRole('button',{name:new RegExp(`^Posición ${n} ·`)}).click();await page.getByRole('dialog').waitFor();return page.getByRole('dialog');}
async function selectWork(page,title){await page.getByRole('button',{name:new RegExp(`Trabajo \\d · .*${title}`)}).click();}
async function apply(dialog){await dialog.getByRole('button',{name:'Aplicar a la vista previa'}).click();await dialog.waitFor({state:'hidden'});}
try {
 for(const [size,viewport] of [['desktop',{width:1440,height:1000}],['mobile',{width:390,height:844}]]) {
  const context=await browser.newContext({viewport});const page=await context.newPage();page.setDefaultTimeout(12000);
  page.on('request',r=>{if(/\/(api|auth)\//.test(r.url()))apiRequests.push(r.url());});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.getByRole('link',{name:'Vista previa dental',exact:true}).click();
  await page.getByRole('heading',{name:'Una orden, varios trabajos'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal document overflow');
  await shot(page,`${size}-bridge.png`);
  let dialog=await open(page,34);assert.equal(await dialog.getByLabel('Soporte',{exact:true}).inputValue(),'natural');assert.equal(await dialog.getByTestId('substrate-reference').count(),1);
  await dialog.getByRole('button',{name:'Cancelar'}).click();
  dialog=await open(page,35);assert.equal(await dialog.getByLabel('Función',{exact:true}).inputValue(),'pontic');assert.equal(await dialog.getByTestId('substrate-reference').count(),0);await dialog.getByRole('button',{name:'Cancelar'}).click();
  dialog=await open(page,36);assert.equal(await dialog.getByLabel('Soporte',{exact:true}).inputValue(),'natural');
  await dialog.getByLabel('Soporte',{exact:true}).selectOption('implant');assert.equal(await dialog.getByTestId('substrate-reference').count(),0);
  await dialog.getByLabel('Componente implantario').selectOption('component-ti');await dialog.getByLabel('Material de restauración').selectOption('Resina demo');
  assert.match(await dialog.innerText(),/Titanio sintético/);await apply(dialog);
  await page.getByRole('button',{name:'Probar sugerencias de puente'}).click();
  assert.equal(await page.getByLabel('Soporte sugerido 36').isDisabled(),true);assert.equal(await page.getByLabel('Soporte sugerido 36').inputValue(),'implant');
  await page.getByLabel('Soporte sugerido 34').selectOption('implant');
  await page.getByRole('button',{name:'Descartar sugerencia'}).click();dialog=await open(page,34);assert.equal(await dialog.getByLabel('Soporte',{exact:true}).inputValue(),'natural');await dialog.getByRole('button',{name:'Cancelar'}).click();
  await page.getByRole('button',{name:'Probar sugerencias de puente'}).click();await page.getByLabel('Soporte sugerido 34').selectOption('implant');
  await shot(page,`${size}-suggestion.png`);await page.getByRole('button',{name:'Confirmar distribución'}).click();
  dialog=await open(page,34);assert.equal(await dialog.getByLabel('Soporte',{exact:true}).inputValue(),'implant');assert.equal(await dialog.getByTestId('substrate-reference').count(),0);await dialog.getByRole('button',{name:'Cancelar'}).click();
  assert.equal(await page.getByLabel('Guía de sustrato',{exact:true}).count(),0,'No useless substrate base editor without natural stumps');
  await page.getByLabel('Guía de trabajo',{exact:true}).selectOption('ceramic-b');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'');
  await page.getByLabel('Tono de trabajo',{exact:true}).selectOption('B-20');
  dialog=await open(page,35);assert.match(await dialog.innerText(),/B-20/);assert.equal(await dialog.getByTestId('substrate-reference').count(),0);await dialog.getByRole('button',{name:'Cancelar'}).click();
  await selectWork(page,'Removible total superior');assert.equal(await page.getByLabel('Guía de sustrato',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'D-01');
  await page.getByLabel('Guía de encía',{exact:true}).selectOption('gum-b');assert.equal(await page.getByLabel('Tono de encía',{exact:true}).inputValue(),'');await page.getByLabel('Tono de encía',{exact:true}).selectOption('R-20');
  await shot(page,`${size}-removable.png`);dialog=await open(page,11);assert.equal(await dialog.getByTestId('substrate-reference').count(),0);assert.match(await dialog.getByTestId('gum-reference').innerText(),/R-20/);assert.equal(await dialog.getByLabel('Guía de encía',{exact:true}).count(),0);
  await shot(page,`${size}-removable-modal.png`);await dialog.getByRole('button',{name:'Cancelar'}).click();
  await selectWork(page,'Coronas mixtas 11 y 21');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'C-03');assert.equal(await page.getByLabel('Tono de sustrato',{exact:true}).inputValue(),'N-10');
  await page.getByLabel('Guía de sustrato',{exact:true}).selectOption('die-a');await page.getByLabel('Tono de sustrato',{exact:true}).selectOption('M-03');
  dialog=await open(page,11);assert.match(await dialog.getByTestId('substrate-reference').innerText(),/M-03/);await dialog.getByRole('button',{name:'Cancelar'}).click();
  dialog=await open(page,21);assert.equal(await dialog.getByLabel('Soporte',{exact:true}).inputValue(),'implant');assert.equal(await dialog.getByTestId('substrate-reference').count(),0);
  await dialog.getByLabel('Componente implantario').selectOption('component-zr');assert.match(await dialog.innerText(),/Zirconia sintética/);assert.equal(await dialog.getByLabel('Material de restauración').inputValue(),'Cerámica demo');
  await shot(page,`${size}-mixed-modal.png`);await apply(dialog);await shot(page,`${size}-mixed.png`);
  await selectWork(page,'Puente 34–36');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'B-20');dialog=await open(page,36);assert.equal(await dialog.getByLabel('Material de restauración').inputValue(),'Resina demo');assert.equal(await dialog.getByLabel('Componente implantario').inputValue(),'component-ti');await dialog.getByRole('button',{name:'Cancelar'}).click();
  await selectWork(page,'Removible total superior');assert.equal(await page.getByLabel('Tono de encía',{exact:true}).inputValue(),'R-20');assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'D-01');
  dialog=await open(page,11);await dialog.getByLabel('Soporte',{exact:true}).selectOption('natural');assert.equal(await dialog.getByRole('button',{name:'Aplicar a la vista previa'}).isDisabled(),true);await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  await page.reload();await page.getByRole('heading',{name:'Puente 34–36',exact:true}).waitFor();assert.equal(await page.getByLabel('Tono de trabajo',{exact:true}).inputValue(),'C-01');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  evidence.checks.push({viewport:size,three_examples:true,bridge_correction_confirmation_protection:true,guide_tone_reset:true,substrate_applicability:true,implant_materials_separate:true,gum_readonly_modal:true,work_isolation:true,reload_discards:true,escape_closes_modal:true});
  await context.close();
 }
 assert.deepEqual(apiRequests,[]);assert.deepEqual(errors,[]);evidence.api_requests=apiRequests;evidence.page_errors=errors;evidence.exit=0;
} catch(error) {evidence.exit=1;evidence.error=error.stack;process.exitCode=1;console.error(error);} finally {
 await browser.close();await writeFile(new URL('browser-results.json',output),JSON.stringify(evidence,null,2)+'\n');
}
console.log(JSON.stringify({exit:evidence.exit,checks:evidence.checks,screenshots:evidence.screenshots}));
