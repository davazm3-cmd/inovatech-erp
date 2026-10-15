import {arcadaFDI} from '../../../../../shared/captura-odontograma.mjs';

// R-82/R-83: la guarda muestra solo su arcada y los dientes son excepciones.
export const AVISO_DOS_ARCADAS='Marcó dientes de las dos arcadas: se proponen dos guardas, una superior y una inferior.';

export function arcadasMarcadas(dientes){
 const set=new Set((dientes??[]).map(t=>arcadaFDI(typeof t==='object'?t?.tooth:t)).filter(Boolean));
 return ['superior','inferior'].filter(a=>set.has(a));
}

// Arcadas que el odontograma de una guarda debe mostrar. Sin arcada elegida muestra ambas (aún no hay a qué ceñirse).
// Si ya hay dientes de la otra arcada se siguen mostrando, para que se puedan quitar (V-173).
export function arcadasVisiblesGuarda(arch,teeth=[]){
 if(arch!=='superior'&&arch!=='inferior')return ['superior','inferior'];
 const extra=arcadasMarcadas(teeth);
 return ['superior','inferior'].filter(a=>a===arch||extra.includes(a));
}

// V-174 (sugerencia, nunca bloqueo). Devuelve null si no hay nada que proponer.
export function sugerenciaArcadaGuarda({arch=null,teeth=[]}={}){
 const marcadas=arcadasMarcadas(teeth);
 if(!marcadas.length)return null;
 if(marcadas.length===2)return arch==='ambas'?null:{tipo:'dos_guardas',arcadas:marcadas,mensaje:AVISO_DOS_ARCADAS};
 if(arch==='ambas'||arch===marcadas[0])return null;
 return {tipo:'una_arcada',arcadas:marcadas,arcada:marcadas[0],mensaje:`Por los dientes marcados, esta guarda es ${marcadas[0]}.`};
}
