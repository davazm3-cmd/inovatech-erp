// Geometría compartida del odontograma en arcada (maqueta aprobada por David, 2026-11-12): lienzo 660×560, dientes de 42 px.
// Los dientes se reparten a pasos iguales a lo largo de la media elipse, medidos como el mayor de avance horizontal o
// vertical (no a ángulos iguales): así ningún par de vecinos de 42 px se toca; quedan al menos 3 px entre ellos.
export const BOCA={cx:330,rx:290,ry:235,superior:256,inferior:304,mitad:21};
const PASOS=2000,cache=new Map();
function angulos(total){
 if(cache.has(total))return cache.get(total);
 const acum=[0];for(let k=1;k<=PASOS;k++){const a=Math.PI*(k-1)/PASOS,b=Math.PI*k/PASOS;acum.push(acum[k-1]+Math.max(Math.abs(BOCA.rx*(Math.cos(b)-Math.cos(a))),Math.abs(BOCA.ry*(Math.sin(b)-Math.sin(a)))));}
 const largo=acum[PASOS],out=[];let k=0;
 for(let i=0;i<total;i++){const meta=largo*(i+.5)/total;while(acum[k+1]<meta)k++;const f=(meta-acum[k])/(acum[k+1]-acum[k]);out.push(Math.PI-Math.PI*(k+f)/PASOS);}
 cache.set(total,out);return out;
}
// i: posición en la fila ordenada de derecha a izquierda del paciente; devuelve la esquina superior izquierda del diente.
export function posicionArcada(i,total,arch){
 const th=angulos(total)[i],dy=BOCA.ry*Math.sin(th);
 return {x:Math.round(BOCA.cx+BOCA.rx*Math.cos(th)-BOCA.mitad),y:Math.round((arch==='superior'?BOCA.superior-dy:BOCA.inferior+dy)-BOCA.mitad)};
}
