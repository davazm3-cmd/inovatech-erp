// CA-010 / R-10: los términos con dos sentidos se califican en los textos visibles de Captura.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from '@babel/parser';

const root=fileURLToPath(new URL('../',import.meta.url));
const lista=(dir,test)=>existsSync(path.join(root,dir))?readdirSync(path.join(root,dir)).filter(test).sort().map(f=>`${dir}/${f}`):[];
const webFiles=['apps/web/src/pages/CapturaOrdenPage.jsx',...lista('apps/web/src/components/captura',f=>/\.(jsx|mjs)$/.test(f))];
const sharedFiles=lista('shared',f=>/^captura-.*\.mjs$/.test(f));
const apiFiles=['apps/api/src/captura-errors.js','apps/api/src/avisos-catalogo.js',
 ...lista('apps/api/src/dominio',f=>/^captura-.*\.m?js$/.test(f)),...lista('apps/api/src/modulos',f=>/^captura-.*\.m?js$/.test(f))].filter(f=>existsSync(path.join(root,f)));

// Código interno (clave, ruta, constante), no texto para una persona: una sola palabra sin tilde,
// toda en minúsculas, toda en mayúsculas o con separadores de código. «Pilar» capitalizada sí es texto.
const pareceCodigo=s=>/^[A-Za-z0-9_.:\-/#@]+$/.test(s)&&(/[_.:/#@]/.test(s)||s===s.toLowerCase()||s===s.toUpperCase());

// Textos candidatos a ser visibles: cadenas, plantillas y JSXText. En la API solo mensajes en español.
export function extraerTextos(file,source){
 const ast=parse(source,{sourceType:'unambiguous',plugins:['jsx'],errorRecovery:true});
 const out=[];
 const esApi=file.startsWith('apps/api/');
 const add=(node,text)=>{
  if(!text||!text.trim())return;
  if(esApi&&!/[\s áéíóúñÁÉÍÓÚÑ¿¡]/.test(text))return;
  if(/^\s*(select|insert|update|delete|with|create|alter)\b/i.test(text))return;
  out.push({file,line:node.loc.start.line,text});
 };
 (function visit(node,parent,key){
  if(!node||typeof node!=='object')return;
  if(Array.isArray(node)){for(const c of node)visit(c,parent,key);return;}
  if(typeof node.type!=='string')return;
  if(node.type==='ImportDeclaration'||node.type==='ExportAllDeclaration')return;
  if(node.type==='ExportNamedDeclaration'&&node.source)return;
  if((node.type==='ObjectProperty'||node.type==='ObjectMethod')&&!node.computed){visit(node.value,node,'value');return;}
  if(node.type==='JSXAttribute'&&node.name?.type==='JSXIdentifier'&&/^(className|id|key|type|role|data-.*|name|htmlFor|href|to|variant|size|autoComplete|inputMode)$/.test(node.name.name))return;
  if(node.type==='StringLiteral')add(node,node.value);
  else if(node.type==='JSXText')add(node,node.value.replace(/\s+/g,' '));
  else if(node.type==='TemplateLiteral')add(node,node.quasis.map(q=>q.value.cooked??'').join('${}'));
  for(const k of Object.keys(node)){if(k==='loc'||k==='leadingComments'||k==='trailingComments'||k==='innerComments'||k==='extra')continue;visit(node[k],node,k);}
 })(ast.program,null,null);
 return out;
}

const PILAR_OK=[/^pilar(es)? (de puente|de puentes|de removible|de removibles|del implante|de los implantes)/i];
// Usos de «revisión» que no son la revisión del laboratorio ni un número de revisión: no se inventa
// un calificativo; quedan listados hasta que David decida. Cada entrada debe seguir existiendo en la fuente.
const REVISION_NUMERO=/n[uú]mero de $/i;

export function violaciones(textos){
 const v=[];
 for(const {file,line,text} of textos){
  const reg=(regla)=>v.push({file,line,regla,text:text.length>140?text.slice(0,140)+'…':text});
  for(const m of text.matchAll(/pilar(es)?/gi)){
   const antes=text.slice(0,m.index),despues=text.slice(m.index);
   if(m.index>0&&/[a-záéíóúñ]$/i.test(antes))continue; // parte de otra palabra
   if(PILAR_OK.some(r=>r.test(despues)))continue;
   if(/tipo de $/i.test(antes))continue; // glosario: «Tipo de pilar» (solo puentes)
   if(/sobre $/i.test(antes)&&/^pilar (personalizado|prefabricado)/i.test(despues))continue; // retención de implante
   if(pareceCodigo(text))continue; // código interno, no visible
   reg('pilar a secas');
  }
  for(const m of text.matchAll(/revisi[oó]n(es)?/gi)){
   if(!/[ó]/i.test(m[0]))continue; // sin tilde = identificador, no texto
   const antes=text.slice(0,m.index),despues=text.slice(m.index+m[0].length);
   if(/^ del laboratorio/i.test(despues))continue;
   if(REVISION_NUMERO.test(antes))continue;
   reg('revisión a secas');
  }
  // «cuenta» solo es dinero (estado de cuenta, saldo, cargos). Se marcan las frases de acceso de una persona.
  if(!/estado de cuenta|saldo|cargos|pagos/i.test(text)&&!pareceCodigo(text)){
   for(const m of text.matchAll(/cuenta activa|\b(?:una|nueva|otra|crea\w*|con|sin|su) cuenta\b|cuenta de (?:acceso|usuario|portal)|cuenta del (?:usuario|dentista|portal)/gi))reg('cuenta de acceso');
  }
  if(/\bsedes?\b/i.test(text)&&/cl[ií]nica/i.test(text))reg('sede junto a clínica');
 }
 return v;
}

test('CA-010: unidad de ejemplos de la regla',()=>{
 const t=(text)=>violaciones([{file:'x.jsx',line:1,text}]).length;
 for(const mal of ['Pilar','Elija el pilar','Revisión','En revisión','Crea una cuenta','Cuenta activa','Sin cuenta','Sede de la clínica','Falta la revisión'])assert.ok(t(mal)>0,mal);
 for(const bien of ['Pilar de puente','pilar de removible','pilar del implante','Tipo de pilar','sobre pilar personalizado','Revisión del laboratorio','Número de revisión','Estado de cuenta','Actualizar cuenta','Cuenta como pagada','Sucursal de la clínica','Usuario activo'])assert.equal(t(bien),0,bien);
});

test('CA-010: los textos visibles de Captura no usan términos con dos sentidos a secas',()=>{
 const textos=[];
 for(const f of [...webFiles,...sharedFiles,...apiFiles])textos.push(...extraerTextos(f,readFileSync(path.join(root,f),'utf8')));
 assert.ok(textos.length>500,'se extrajeron textos');
 const v=violaciones(textos);
 assert.deepEqual(v.map(x=>`${x.file}:${x.line} [${x.regla}] ${x.text}`),[]);
});

