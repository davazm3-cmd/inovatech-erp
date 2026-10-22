// R-20 (decisión de David, 2026-10-21): la cuenta del administrador de la clínica agrupa sus órdenes con cargo por el
// dentista solicitante, con un subtotal por dentista. Los importes llegan como texto con hasta 2 decimales.
const CAMPOS=['importe','pagos','notas_credito','saldo'];
const centavos=v=>{const m=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(v??'0'));if(!m)return 0;const n=Number(m[2])*100+Number((m[3]??'').padEnd(2,'0'));return m[1]?-n:n;};
const texto=n=>{const s=n<0?'-':'',a=Math.abs(n);return `${s}${Math.trunc(a/100)}.${String(a%100).padStart(2,'0')}`;};
export function agruparCuentaPorDentista(orders){
 const grupos=new Map();
 for(const row of orders){
  const clave=row.dentista??'';
  if(!grupos.has(clave))grupos.set(clave,{dentista:row.dentista,orders:[],sumas:Object.fromEntries(CAMPOS.map(c=>[c,0]))});
  const g=grupos.get(clave);g.orders.push(row);for(const c of CAMPOS)g.sumas[c]+=centavos(row[c]);
 }
 return [...grupos.values()].sort((a,b)=>String(a.dentista).localeCompare(String(b.dentista),'es'))
  .map(g=>({dentista:g.dentista,orders:g.orders,subtotal:Object.fromEntries(CAMPOS.map(c=>[c,texto(g.sumas[c])]))}));
}
