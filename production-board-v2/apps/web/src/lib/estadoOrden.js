// Una orden devuelta para corrección sigue en el grupo «En revisión» (filtros y conteos), pero su etiqueta dice «Devuelta»:
// tras devolverla en Captura la lista seguía diciendo «En revisión» (revisión coordinador 2026-11-12). Módulo sin
// dependencias para poder probarlo con node --test.
export const esDevuelta = (o) => o?.estadoGeneral === 'en-revision' && o?.reviewStatus === 'requiere_correccion';
export const etiquetaConDevuelta = (o, etiquetaBase) => (esDevuelta(o) ? 'Devuelta' : etiquetaBase);
