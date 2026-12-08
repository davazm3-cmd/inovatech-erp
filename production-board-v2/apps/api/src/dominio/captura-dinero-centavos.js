// Aritmética de centavos con BigInt para importes numeric(14,2) en texto; nunca Number/parseFloat con dinero.
export const toCents=v=>{const [e,d='']=String(v).split('.');const neg=e.startsWith('-');return BigInt(e.replace('-','')+d.padEnd(2,'0').slice(0,2))*(neg?-1n:1n);};
export const fmtCents=n=>{const neg=n<0n,a=neg?-n:n;return `${neg?'-':''}${a/100n}.${String(a%100n).padStart(2,'0')}`;};
// Suma de los ajustes de una línea que son cargos manuales de la orden (llevan `cargo_id`).
export const centsDeCargos=ajustes=>(ajustes??[]).filter(a=>a?.cargo_id).reduce((t,a)=>t+toCents(a.monto)*(a.signo==='menos'?-1n:1n),0n);
