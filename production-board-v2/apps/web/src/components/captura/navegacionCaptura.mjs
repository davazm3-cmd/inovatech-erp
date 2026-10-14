// R225: Enter in a field never commits capture; textarea newlines and explicit buttons remain native.
export function bloquearEnterCampoCaptura(event){return event.key==='Enter'&&!event.isComposing&&['INPUT','SELECT'].includes(String(event.target?.tagName??'').toUpperCase());}
export function puedeNavegarCaptura({dirty=false,pending=false}={}){return !dirty&&!pending;}
