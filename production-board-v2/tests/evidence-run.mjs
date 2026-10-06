import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync,existsSync,writeFileSync,readdirSync,readFileSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Evidencia por EJECUCIÓN (herramienta de pruebas; ningún código de runtime la importa). Cada ejecución escribe en
// docs/evidence/ejecuciones/<suite>/<UTC>-<id>/, creado en exclusiva al primer artefacto; ningún archivo se sobrescribe
// y nunca se escribe en carpetas históricas de docs/evidence. Al terminar el proceso se escribe indice.json (también en
// exclusiva) con suite, fechas UTC, versión del código, resultado (código de salida del proceso de node:test) y SHA-256
// de cada artefacto. INNOVATECH_EVIDENCE_DIR fija un destino explícito, que debe no existir.
const pb=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const evidenceRoot=path.join(path.dirname(pb),'docs','evidence');
const runsRoot=path.join(evidenceRoot,'ejecuciones');
const sha=b=>createHash('sha256').update(b).digest('hex');

function codeVersion() {
 const files=[];
 const walk=d=>{for(const e of readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()) walk(p);else files.push(p);}};
 for(const d of ['apps/api/src','apps/api/migrations','apps/web/src','shared','tests']) walk(path.join(pb,d));
 const lines=files.sort().map(f=>`${sha(readFileSync(f))}  ${path.relative(pb,f)}`);
 let head=null;try {head=execFileSync('git',['rev-parse','HEAD'],{cwd:pb,encoding:'utf8'}).trim();} catch { /* sin git */ }
 return {sha256_arbol:sha(lines.join('\n')),archivos:files.length,alcance:'apps/api/src, apps/api/migrations, apps/web/src, shared, tests',git_head:head};
}

export function evidenceRun(suite) {
 if(!/^[a-z0-9][a-z0-9.-]*$/i.test(suite)) throw new Error('EVIDENCIA_SUITE_INVALIDA: '+suite);
 let dir=null;const artifacts=[];let started=null,version=null;
 function open() {
  if(dir) return dir;
  started=new Date().toISOString();version=codeVersion();
  const explicit=process.env.INNOVATECH_EVIDENCE_DIR;
  const target=explicit?path.resolve(explicit):path.join(runsRoot,suite,`${started.replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z')}-${randomUUID().slice(0,8)}`);
  // Dentro de docs/evidence solo se admite docs/evidence/ejecuciones/<…>; las carpetas históricas quedan vedadas.
  const inside=(root,p)=>{const r=path.relative(root,p);return r!==''&&!r.startsWith('..')&&!path.isAbsolute(r);};
  if(inside(evidenceRoot,target)&&!inside(runsRoot,target)) throw new Error('EVIDENCIA_DESTINO_HISTORICO: '+target);
  mkdirSync(path.dirname(target),{recursive:true});
  mkdirSync(target);                                   // exclusivo: EEXIST si el destino ya existe (no se reutiliza)
  dir=target;
  process.once('exit',code=>finish(code));
  return dir;
 }
 function fresh(name) {
  if(!/^[\w.-]+$/.test(name)) throw new Error('EVIDENCIA_NOMBRE_INVALIDO: '+name);
  const p=path.join(open(),name);
  if(existsSync(p)) throw new Error('EVIDENCIA_EXISTENTE: '+p);
  artifacts.push(name);return p;
 }
 function finish(code) {
  const entries=readdirSync(dir).filter(f=>f!=='indice.json').sort().map(f=>({archivo:f,sha256:sha(readFileSync(path.join(dir,f))),bytes:statSync(path.join(dir,f)).size}));
  writeFileSync(path.join(dir,'indice.json'),JSON.stringify({suite,ejecucion:path.basename(dir),inicio_utc:started,fin_utc:new Date().toISOString(),
   version_codigo:version,resultado:code===0?'aprobada':'fallida',codigo_salida:code,artefactos:entries},null,1)+'\n',{flag:'wx'});
 }
 return {
  get dir() {return open();},
  async shot(page,name,opts={}) {const p=fresh(name);await page.screenshot({path:p,fullPage:true,...opts});return p;},
  writeJson(name,value) {writeFileSync(fresh(name),JSON.stringify(value,null,1),{flag:'wx'});},
 };
}
