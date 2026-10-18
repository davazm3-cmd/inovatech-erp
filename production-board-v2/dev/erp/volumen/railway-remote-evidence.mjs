import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';

export const ARTIFACT_PATHS=['apps/api/src','apps/api/migrations','shared','package.json',
  'package-lock.json','apps/api/package.json'];
export const PERFORMANCE_DB_SERVICE_ID='1c26ebb4-0e3d-4fc3-a0c5-b590e9344d93';
export function assertPerformanceDbServiceId(id){
  if(id!==PERFORMANCE_DB_SERVICE_ID)throw Error('Servicio PostgreSQL de rendimiento inesperado');
}
export function assertPerformanceDbTunnel({host,port,tlsHost,caFile}){
  if(host!=='127.0.0.1'||port!=='55469'||tlsHost!=='postgres.railway.internal'||
    caFile!=='/private/tmp/inovatech-p7-perf-db-ca.pem')
    throw Error('Túnel o certificado ajeno a la base aislada de rendimiento');
}
export async function readOwnerIdentityMarker(ownerClient){
  const result=await ownerClient.query(`SELECT environment_id,database_name
    FROM innovatech_database_identity WHERE singleton=true`);
  return result.rows[0]??null;
}
// Este cuerpo fijo se ejecuta tanto local como remotamente (dentro de /app).
export const ARTIFACT_HASH_CODE=`const fs=require('fs'),path=require('path'),crypto=require('crypto');
const roots=${JSON.stringify(ARTIFACT_PATHS)};const files=[];
function visit(p){const s=fs.statSync(p);if(s.isDirectory())for(const n of fs.readdirSync(p))visit(path.posix.join(p,n));else files.push(p)}
for(const p of roots)visit(p);files.sort();const h=crypto.createHash('sha256');
for(const p of files)h.update(p+'\\0'+crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')+'\\n');
process.stdout.write(h.digest('hex'))`;

export function parseDeploymentList(raw,id){
  const data=JSON.parse(raw);
  const rows=Array.isArray(data)?data:Array.isArray(data.deployments)?data.deployments:
    Array.isArray(data.edges)?data.edges.map(x=>x.node):[];
  const match=rows.find(x=>x.id===id);
  if(!match||match.status!=='SUCCESS')throw Error('Despliegue exacto ausente o no SUCCESS');
  return {id:match.id,status:match.status,created_at:match.createdAt??null,
    commit_hash:match.meta?.commitHash??null,image_digest:match.meta?.imageDigest??null};
}
export function parseProcessRss(status){
  const name=status.match(/^Name:\s*(\S+)/m)?.[1];
  const kb=Number(status.match(/^VmRSS:\s*(\d+)\s*kB/m)?.[1]);
  if(name!=='node'||!Number.isInteger(kb)||kb<=0)throw Error('PID 1 no es Node o VmRSS ausente');
  return kb*1024;
}
export function parseDfBytes(raw){
  const lines=raw.trim().split('\n');
  const cells=lines.at(-1)?.trim().split(/\s+/)??[];
  const available=Number(cells[3]);
  if(cells.length<6||!Number.isSafeInteger(available)||available<0||
    cells.at(-1)!=='/var/lib/postgresql/data')
    throw Error('Sonda de espacio PostgreSQL inválida');
  return {filesystem:cells[0],total_bytes:Number(cells[1]),used_bytes:Number(cells[2]),
    available_bytes:available,mount:cells.at(-1)};
}
