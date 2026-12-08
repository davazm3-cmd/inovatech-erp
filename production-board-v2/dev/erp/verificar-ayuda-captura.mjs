import{ESTADOS_ORDEN_CAPTURA}from '../../shared/captura-estados.mjs';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {TODAS_LAS_GUIAS_CAPTURA as GUIAS_CAPTURA,validarAyudaCaptura,LIMITES_AYUDA_CAPTURA,TIPOS_AYUDA_CAPTURA} from '../../shared/captura-ayuda.mjs';
import {inventariarAyudaCaptura,erroresIdentificadoresAyudaCaptura} from './inventariar-ayuda-captura.mjs';
import {REGLAS_POR_GUIA_CAPTURA,FILAS_POR_GUIA_CAPTURA} from '../../shared/captura-contratos-ayuda.mjs';
// Only explicit source locations; no .env, sessions, histories, credentials, fixtures or network.
export function fuentesAyudaCaptura(root,{pageFile=path.join(root,'apps/web/src/pages/CapturaOrdenPage.jsx')}={}){
 const dir=path.join(root,'apps/web/src/components/captura');
 const files=[pageFile,path.join(root,'apps/web/src/components/produccion/orden/NotasInternas.jsx'),...readdirSync(dir).filter(f=>f.endsWith('.jsx')).sort().map(f=>path.join(dir,f))];
 return files.map(file=>({file,source:readFileSync(file,'utf8')}));
}
export function verificarAyudaCapturaEnFuentes(root,{pageFile,guides=GUIAS_CAPTURA,sources=null,serverLimitSources=null}={}){
 const files=sources??fuentesAyudaCaptura(root,{pageFile});
 const knownIds=new Set(files.flatMap(({source})=>[...source.matchAll(/(?:data-help-id|helpId)="([a-z0-9.-]+)"/g)].map(m=>m[1])));
 const migrations=path.join(root,'apps/api/migrations');
 const server=readdirSync(migrations).filter(f=>/^\d+.*\.sql$/.test(f)).sort().map(f=>readFileSync(path.join(migrations,f),'utf8')).join('\n');
 const errors=validarAyudaCaptura({guides,knownIds,enabledTypes:TIPOS_AYUDA_CAPTURA,limits:LIMITES_AYUDA_CAPTURA});
 const limitSources=serverLimitSources??Object.fromEntries(Object.entries({attachments:'apps/api/src/modulos/archivos.js',messages:'apps/api/src/dominio/captura-mensajes.js',odontogram:'shared/captura-odontograma.mjs'}).map(([key,file])=>[key,readFileSync(path.join(root,file),'utf8')]));
 const serverLimits={
  attachment_mib:Number(limitSources.attachments.match(/const MAX_BYTES\s*=\s*(\d+)/)?.[1])/1048576,
  attachment_reason_chars:Number(limitSources.attachments.match(/reason:\s*textoCaptura\((\d+)\)/)?.[1]??(/reason:\s*motivoCaptura\(\)/.test(limitSources.attachments)?500:undefined)),
  message_chars:Number(limitSources.messages.match(/longitudTexto\(limpio\)\s*>\s*(\d+)/)?.[1]),
  clinical_mark_chars:Number(limitSources.odontogram.match(/longitudTexto\(t\.mark_text\)\s*>\s*(\d+)/)?.[1]),
 };
 for(const [key,value] of Object.entries(serverLimits))if(!Number.isFinite(value)||value!==LIMITES_AYUDA_CAPTURA[key])errors.push(`Límite de ayuda distinto del servidor: ${key}`);
 const inventory=inventariarAyudaCaptura({sources:files.map(({file,source})=>({file:path.relative(root,file),source}))});
 errors.push(...erroresIdentificadoresAyudaCaptura(inventory));
 for(const g of guides){
  const expectedRules=g.type?['R-60']:REGLAS_POR_GUIA_CAPTURA[g.id];
  if(!expectedRules||JSON.stringify([...(g.rules??[])].sort())!==JSON.stringify([...expectedRules].sort()))errors.push(`Reglas distintas de su guía: ${g.id}`);
  const expectedRows=FILAS_POR_GUIA_CAPTURA[g.id]??[];
  if(JSON.stringify([...(g.permission_rows??[])].sort())!==JSON.stringify([...expectedRows].sort()))errors.push(`Filas de permiso distintas de su guía: ${g.id}`);
  for(const state of g.states??[])if(!Object.hasOwn(ESTADOS_ORDEN_CAPTURA,state)&&!server.includes(`'${state}'`))errors.push(`Estado no reconocido por servidor: ${state}`);
  for(const permission of g.permissions??[])if(!server.includes(`'${permission}'`))errors.push(`Permiso no reconocido por servidor: ${permission}`);
 }
 const proofsSource=readFileSync(path.join(root,'apps/api/src/modulos/captura-pruebas.js'),'utf8');
 const adjustmentsSource=readFileSync(path.join(root,'apps/api/src/modulos/captura-ajustes-administrativos.js'),'utf8');
 const proofGuide=guides.find(g=>g.id==='captura.pruebas');
 if(!proofsSource.includes('schema:pruebaCaptura')||!proofsSource.includes('note:motivoCaptura().optional()')||!proofGuide?.text.includes('para cancelar una prueba indique un motivo')||/agregan o cancelan con motivo/i.test(proofGuide.text))errors.push('Motivo de pruebas distinto del contrato de alta/cancelación');
 const adjustmentGuide=guides.find(g=>g.id==='captura.ajustes-administrativos');
 if(!adjustmentsSource.includes('can_change:abierta&&!await llegoATerminada(c,config,id)')||!adjustmentsSource.includes("body.kind!=='compromiso'&&await llegoATerminada(c,config,id)")||!adjustmentGuide?.text.includes('aún no haya llegado a Terminada')||!adjustmentGuide.text.includes('en Terminada solo cambia la fecha compromiso')||!adjustmentGuide.text.includes('gestionar o revisar órdenes'))errors.push('Ajustes administrativos distintos del servidor');
 // SPEC is local source evidence, never shipped or sent externally.
 const spec=path.resolve(root,'../docs/specs/SPEC-CAPTURA-ORDEN.md');
 if(existsSync(spec)){const text=readFileSync(spec,'utf8');for(const g of guides)for(const rule of g.rules??[])if(!text.includes(`##### ${rule} ·`))errors.push(`Regla no reconocida por SPEC: ${rule}`);}
 const publishedIds=new Set(guides.flatMap(g=>g.refs??[]));
 // Every declared field or surface anchor needs an exact published reference.
 for(const id of knownIds)if(!publishedIds.has(id)&&id!=='captura.ayuda')errors.push(`Ancla sin guía: ${id}`);
 if(errors.length)throw new Error('Ayuda de captura inconsistente:\n'+errors.join('\n'));
 return {guides:guides.length,ids:knownIds.size,files:files.map(x=>path.relative(root,x.file))};
}
