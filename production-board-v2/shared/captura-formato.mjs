// Formato de los datos dentro de los mensajes de Captura (decisión 16 de David, 2026-10-21): listas «13, 14 y 15»,
// fechas «21 de octubre de 2026». Los estados van en minúsculas y los papeles con artículo en captura-odontograma.mjs.
const MESES=Object.freeze(['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']);
// Dientes en el orden de lectura de los textos (decisión 18 de David, 2026-10-21): del 18 al 28 y del 38 al 48; un temporal
// ocupa el lugar de su permanente (55 junto al 15).
export function ordenTextoDientes(dientes){
 const rango=n=>{const q=Math.floor(n/10),d=n%10,sup=[1,2,5,6].includes(q),der=[1,3,5,7].includes(q);return (sup?0:16)+(der?8-d:7+d);};
 return [...dientes].sort((a,b)=>rango(a)-rango(b)||a-b);
}
export function listaConY(items){
 const xs=[...items].map(String);
 return xs.length<2?xs.join(''):`${xs.slice(0,-1).join(', ')} y ${xs.at(-1)}`;
}
// Recibe una fecha civil AAAA-MM-DD (o un instante ISO, del que toma la fecha tal como viene escrita).
export function fechaLargaCaptura(valor){
 const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(valor??''));
 if(!m)return String(valor??'');
 return `${Number(m[3])} de ${MESES[Number(m[2])-1]} de ${m[1]}`;
}
