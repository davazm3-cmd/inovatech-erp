import{ESTADOS_ORDEN_CAPTURA}from '../../shared/captura-estados.mjs';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {GUIAS_CAPTURA,validarAyudaCaptura,LIMITES_AYUDA_CAPTURA,TIPOS_AYUDA_CAPTURA} from '../../shared/captura-ayuda.mjs';
// Only explicit source locations; no .env, sessions, histories, credentials, fixtures or network.
export function fuentesAyudaCaptura(root,{pageFile=path.join(root,'apps/web/src/pages/CapturaOrdenPage.jsx')}={}){
 const dir=path.join(root,'apps/web/src/components/captura');
 const files=[pageFile,...readdirSync(dir).filter(f=>f.endsWith('.jsx')).sort().map(f=>path.join(dir,f))];
 return files.map(file=>({file,source:readFileSync(file,'utf8')}));
}
export function verificarAyudaCapturaEnFuentes(root,{pageFile,guides=GUIAS_CAPTURA,sources=null}={}){
 const files=sources??fuentesAyudaCaptura(root,{pageFile});
 const knownIds=new Set(files.flatMap(({source})=>[...source.matchAll(/(?:data-help-id|helpId)="([a-z0-9.-]+)"/g)].map(m=>m[1])));
 const migrations=path.join(root,'apps/api/migrations');
 const server=readdirSync(migrations).filter(f=>/^\d+.*\.sql$/.test(f)).sort().map(f=>readFileSync(path.join(migrations,f),'utf8')).join('\n');
 const errors=validarAyudaCaptura({guides,knownIds,enabledTypes:TIPOS_AYUDA_CAPTURA,limits:LIMITES_AYUDA_CAPTURA});
 for(const g of guides){
  for(const state of g.states??[])if(!Object.hasOwn(ESTADOS_ORDEN_CAPTURA,state)&&!server.includes(`'${state}'`))errors.push(`Estado no reconocido por servidor: ${state}`);
  for(const permission of g.permissions??[])if(!server.includes(`'${permission}'`))errors.push(`Permiso no reconocido por servidor: ${permission}`);
 }
 // SPEC is local source evidence, never shipped or sent externally.
 const spec=path.resolve(root,'../docs/specs/SPEC-CAPTURA-ORDEN.md');
 if(existsSync(spec)){const text=readFileSync(spec,'utf8');for(const g of guides)for(const rule of g.rules??[])if(!text.includes(`##### ${rule} ·`))errors.push(`Regla no reconocida por SPEC: ${rule}`);}
 const publishedIds=new Set(guides.flatMap(g=>g.refs??[]));
 // Surfaces carrying stable anchors must have a published guide (editor leaves share their surface guide).
 for(const id of knownIds)if(!publishedIds.has(id)&&id!=='captura.ayuda'&&!['captura.guardar','captura.enviar'].includes(id)&&!guides.some(g=>id.startsWith(g.id+'.')))errors.push(`Ancla sin guía: ${id}`);
 if(errors.length)throw new Error('Ayuda de captura inconsistente:\n'+errors.join('\n'));
 return {guides:guides.length,ids:knownIds.size,files:files.map(x=>path.relative(root,x.file))};
}
