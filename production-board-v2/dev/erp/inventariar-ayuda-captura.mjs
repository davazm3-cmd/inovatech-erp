import {parse} from '@babel/parser';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const area='apps/web/src/components/captura';
const files=['apps/web/src/pages/CapturaOrdenPage.jsx','apps/web/src/components/produccion/orden/NotasInternas.jsx',...readdirSync(path.join(root,area)).filter(file=>file.endsWith('.jsx')).sort().map(file=>`${area}/${file}`)];

function attribute(opening,name){return opening.attributes.find(item=>item.type==='JSXAttribute'&&item.name?.name===name);}
function attributeValue(item){
 if(!item)return null;
 if(item.value?.type==='StringLiteral')return item.value.value;
 if(item.value?.type==='JSXExpressionContainer'&&item.value.expression?.type==='StringLiteral')return item.value.expression.value;
 return '(dinámico)';
}
function visit(node,file,records,ancestorHelp=null,repeated=false,ancestorInstance=null){
 if(!node||typeof node!=='object')return;
 if(Array.isArray(node)){for(const child of node)visit(child,file,records,ancestorHelp,repeated,ancestorInstance);return;}
 if(node.type==='JSXElement'){
  const opening=node.openingElement;
  const ownHelp=attributeValue(attribute(opening,'data-help-id')??attribute(opening,'helpId'));
  const help=ownHelp??ancestorHelp;
  const instance=attributeValue(attribute(opening,'data-capture-instance'))??ancestorInstance;
  const captureId=attributeValue(attribute(opening,'data-capture-id'));
  const ownId=attributeValue(attribute(opening,'id')??attribute(opening,'data-error-id')??attribute(opening,'data-state-id'));
  const validationCode=attributeValue(attribute(opening,'data-validation-code'));
  const tag=opening.name?.type==='JSXIdentifier'?opening.name.name:'(compuesto)';
  const role=attributeValue(attribute(opening,'role'));
  const explicitKind=attributeValue(attribute(opening,'data-capture-kind'));
  const kind=['input','textarea','select','Input','Textarea','SelectTrigger'].includes(tag)?'campo':role==='alert'?'error':role==='status'?'estado':['error','estado','mensaje'].includes(explicitKind)?explicitKind:['main','section','aside','dialog'].includes(tag)&&(attribute(opening,'aria-label')||ownHelp)||captureId?.includes('.pantalla-')?'pantalla':null;
  const location={file,line:opening.loc.start.line,tag,help,ownHelp,captureId,ownId,validationCode,repeated,instance};
  if(kind)records.push({...location,kind});
  if(ownHelp)records.push({...location,kind:'ancla'});
  for(const child of node.children)visit(child,file,records,help,repeated,instance);
  for(const item of opening.attributes)if(item.type==='JSXAttribute'&&item.value?.type==='JSXExpressionContainer')visit(item.value.expression,file,records,help,repeated,instance);
  return;
 }
 const inMap=repeated||(node.type==='CallExpression'&&node.callee?.type==='MemberExpression'&&node.callee.property?.name==='map');
 for(const [key,child] of Object.entries(node))if(!['loc','start','end','comments','tokens'].includes(key))visit(child,file,records,ancestorHelp,inMap,ancestorInstance);
}

export function inventariarAyudaCaptura({sources=null}={}){
 const records=[];
 for(const item of sources??files.map(file=>({file,source:readFileSync(path.join(root,file),'utf8')}))){
  visit(parse(item.source,{sourceType:'module',plugins:['jsx']}),item.file,records);
 }
 const counts={files:sources?.length??files.length};
 for(const kind of ['campo','error','estado','mensaje','pantalla','ancla']){
  const group=records.filter(item=>item.kind===kind);
  counts[kind]={total:group.length,sinAnclaLocal:group.filter(item=>!item.help).length,idCaptura:group.filter(item=>item.captureId).length,idPropio:group.filter(item=>item.ownId).length,codigoValidacion:group.filter(item=>item.validationCode).length};
 }
 const anchors=records.filter(item=>item.kind==='ancla');
 counts.ancla.estaticasDistintas=new Set(anchors.map(item=>item.ownHelp).filter(id=>id!=='(dinámico)')).size;
 counts.ancla.dinamicas=anchors.filter(item=>item.ownHelp==='(dinámico)').length;
 const gaps=records.filter(item=>item.kind!=='ancla'&&!item.help);
 return {counts,gaps,records};
}

export function erroresIdentificadoresAyudaCaptura({records}=inventariarAyudaCaptura()){
 const errors=[],ids=new Set();
 for(const item of records.filter(record=>['campo','error','estado','mensaje','pantalla'].includes(record.kind))){
  const at=`${item.file}:${item.line} (${item.kind})`;
  if(!item.captureId||item.captureId==='(dinámico)')errors.push(`Identificador de captura ausente o dinámico: ${at}`);
  else if(ids.has(item.captureId))errors.push(`Identificador de captura duplicado: ${item.captureId} en ${at}`);
  else ids.add(item.captureId);
  if(!item.help)errors.push(`Referencia de ayuda ausente: ${at}`);
  if(item.repeated&&!item.instance)errors.push(`Instancia de captura ausente: ${at}`);
 }
 return errors;
}

export function brechasInstanciaAyudaCaptura({records}=inventariarAyudaCaptura()){
 return records.filter(item=>['campo','error','estado','mensaje','pantalla'].includes(item.kind)&&item.repeated&&!item.instance);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const {counts,gaps}=inventariarAyudaCaptura();
 const byFile=Object.fromEntries([...new Set(gaps.map(item=>item.file))].sort().map(file=>[file,Object.fromEntries(
  ['campo','error','estado','mensaje','pantalla'].map(kind=>[kind,gaps.filter(item=>item.file===file&&item.kind===kind).length])
 )]));
 console.log(JSON.stringify({counts,byFile,...(process.argv.includes('--detalle')?{gaps}:{})},null,2));
}
