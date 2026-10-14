// SPEC R91 / §7: cantidades clínicas, independientes de la unidad de producción.
// El catálogo y la celda deben haber sido resueltos por el servidor. No recibe precios.
export function cantidadesCobro(line, meta, {cell=null,includedClasps=null}={}) {
 const fail=(code)=>{const e=new Error(code);e.code=code;throw e;};
 if(!line||!meta)fail('CONFIGURACION_PENDIENTE');
 const teeth=line.teeth??[];
 const count=(roles)=>new Set(teeth.filter(t=>roles.includes(t.role)).map(t=>t.tooth)).size;
 const result=(price_key,quantity,extra={})=>({price_key,quantity:String(quantity),...extra});
 switch(meta.charge_unit){
  case 'incluido':return [];
  case 'pieza':{
   const n=count(['unidad','pilar_puente','pontico','diente_repuesto']);
   if(!n)fail('CANTIDAD_CLINICA_REQUERIDA');return [result('unico',n)];
  }
  case 'unidad_puente':{
   const n=count(['pilar_puente','pontico']);if(n<2)fail('PUENTE_SIN_PILAR');return [result('unico',n)];
  }
  case 'papel_puente':{
   const p=count(['pilar_puente']),q=count(['pontico']);if(!p||p+q<2)fail('PUENTE_SIN_PILAR');
   return [...(p?[result('pilar_puente',p)]:[]),...(q?[result('pontico',q)]:[])];
  }
  case 'aparato':case 'cantidad':
   if(typeof line.quantity!=='string'||!/^[1-9][0-9]{0,11}$/.test(line.quantity))fail('CANTIDAD_INVALIDA');
   return [result('unico',line.quantity)];
  case 'arcada':
   if(!['superior','inferior','ambas'].includes(line.arch))fail('ARCADA_REQUERIDA');
   return [result('unico',line.arch==='ambas'?2:1)];
  case 'protesis':
   if(!['superior','inferior'].includes(line.arch))fail('ARCADA_REQUERIDA');return [result('unico',1)];
  case 'gancho':{
   const n=count(['anclaje_componente']);
   if(!Number.isInteger(includedClasps)||includedClasps<0||includedClasps>n)fail('INCLUSION_GANCHOS_PENDIENTE');
   if(includedClasps&&!meta.clasp_includable)fail('GANCHO_NO_INCLUIBLE');
   return n===includedClasps?[]:[result('unico',n-includedClasps,{included_quantity:String(includedClasps)})];
  }
  case 'celda':{
   if(!cell?.active)return [{price_key:cell?.price_key??null,quantity:null,pending:'CELDA_INACTIVA'}];
   const n=count(['diente_repuesto']);
   if(!n||n<cell.from_pieces||(cell.to_pieces!=null&&n>cell.to_pieces))fail('CELDA_INCOMPATIBLE');
   if(!['protesis','pieza'].includes(cell.charge_unit)||typeof cell.price_key!=='string')fail('CONFIGURACION_PENDIENTE');
   return [result(cell.price_key,cell.charge_unit==='protesis'?1:n)];
  }
  default:fail('CONFIGURACION_PENDIENTE');
 }
}
