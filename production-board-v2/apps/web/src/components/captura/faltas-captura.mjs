// Faltas de la orden: una sola por cosa que falta (David, 2026-12-08). El aviso de la tarjeta y la validación del botón dicen lo
// mismo con otras palabras («marca sus piezas» / «marca al menos un diente»); aquí se reconoce cada falta por lo que falta
// (concepto, piezas o dentista de un trabajo) y se conserva la primera, que es la del aviso.
const trabajoDe=t=>t.match(/\d+/)?.[0]??'';
export function claveFaltaCaptura(texto){
 if(/concepto principal/i.test(texto))return `concepto:${trabajoDe(texto)}`;
 if(/piezas en el odontograma|al menos un diente en el trabajo/i.test(texto))return `piezas:${trabajoDe(texto)}`;
 if(/dentista solicitante/i.test(texto))return 'dentista';
 // Barras: «elige el color en el colorímetro» (BAR-11) y «elige un tono de la guía» dicen lo mismo del color del trabajo.
 if(/color en el colorímetro|tono de la guía/i.test(texto))return `color:${trabajoDe(texto)}`;
 return `texto:${texto}`;
}
export function unirFaltasCaptura(...listas){
 const vistas=new Set(),unidas=[];
 for(const texto of listas.flat()){const clave=claveFaltaCaptura(texto);if(vistas.has(clave))continue;vistas.add(clave);unidas.push(texto);}
 return unidas;
}
// Guía de color elegida sin tono (David, 2026-12-08): bloquea; sin guía no se exige color (R-58). Barras tiene su propia regla de color completo.
export function faltaTonoDeGuiaCaptura(work,guias=[]){
 const shade=work?.shade;
 if(!shade||shade.other!==undefined||!shade.guide||String(shade.tone??'').trim())return null;
 const nombre=guias.find(g=>g.id===shade.guide)?.label;
 return `Elige un tono de la guía ${nombre??'de color'} o quita la guía.`;
}
