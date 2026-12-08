import {useCallback,useLayoutEffect,useRef,useState} from 'react';

// Escala (nunca mayor que 1) para que un lienzo de ancho fijo quepa en el ancho
// disponible de su contenedor. `descuento` resta relleno horizontal propio del contenedor.
export default function useEscalaAncho(anchoBase,descuento=0){
 const ref=useRef(null),[escala,setEscala]=useState(1);
 const medir=useCallback(()=>{const el=ref.current;if(!el)return;const disponible=el.clientWidth-descuento;setEscala(disponible>0?Math.min(1,disponible/anchoBase):1);},[anchoBase,descuento]);
 useLayoutEffect(()=>{medir();const el=ref.current;if(!el||typeof ResizeObserver==='undefined')return undefined;const ro=new ResizeObserver(medir);ro.observe(el);return()=>ro.disconnect();},[medir]);
 return [ref,escala];
}
