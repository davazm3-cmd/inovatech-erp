// Evidencia completa en disco; el informe de consola permanece acotado.
import {mkdtemp,open,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';

export async function crearEvidenciaApi(manifest) {
  const directory=await mkdtemp(join(tmpdir(),'inovatech-evidencia-api-'));await chmod(directory,0o700);
  const path=join(directory,'adjuntos.jsonl'),file=await open(path,'wx',0o600),hash=createHash('sha256');
  const bytes=Buffer.from(JSON.stringify(manifest));const manifestFile=await open(join(directory,'manifiesto.json'),'wx',0o600);
  try {await manifestFile.writeFile(bytes);} finally {await manifestFile.close();}
  const summary={total:0,bytes_verified:0,statuses:{},samples:[],evidence:{path,manifest_path:join(directory,'manifiesto.json'),manifest_sha256:createHash('sha256').update(bytes).digest('hex')}};
  let closed=false;
  return {summary,async record(record) {
    if(closed)throw new Error('Evidencia cerrada');
    const line=Buffer.from(JSON.stringify(record)+'\n');await file.writeFile(line);hash.update(line);
    summary.total++;summary.statuses[record.status]=(summary.statuses[record.status]??0)+1;
    if(record.status===200)summary.bytes_verified+=record.byte_size;
    if(summary.samples.length<5)summary.samples.push(record);
  },async close() {if(!closed){closed=true;try{await file.sync();}finally{await file.close();}summary.evidence.sha256=hash.digest('hex');}return summary;}};
}
export function registrarPeticion(summary,{ruta,estado,duracion_ms}) {
  // Rutas de adjuntos incluyen UUID: agrupar por plantilla para mantener cardinalidad fija.
  const route=ruta.replace(/\/archivos\/[0-9a-f-]{36}\/contenido/gi,'/archivos/:id/contenido').split('?')[0];
  const key=route+' '+estado;
  const current=summary[key]??={count:0,total_ms:0,max_ms:0};
  current.count++;current.total_ms+=duracion_ms;current.max_ms=Math.max(current.max_ms,duracion_ms);
}
export async function buscarEvidenciaAdjunto(path,id) {
  const lines=createInterface({input:createReadStream(path),crlfDelay:Infinity});
  try {for await(const line of lines){const record=JSON.parse(line);if(record.id===id)return record;}}
  finally {lines.close();}
  return null;
}
