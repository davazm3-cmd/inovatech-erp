// Anchos de panel lateral del ERP (David, 2026-12-05): solo dos.
// · angosto: ~480 px, para consultas cortas.
// · amplio: 50 % de la ventana, mínimo 720 px y máximo 900 px.
// En ventanas menores a 1024 px (lg) el panel ocupa todo el ancho. `max-w-none` anula el ancho de fábrica de Cajon y Sheet.
export const TAMANOS_PANEL = {
  angosto: 'w-full max-w-none sm:max-w-none lg:w-[480px]',
  amplio: 'w-full max-w-none sm:max-w-none lg:w-[50vw] lg:min-w-[720px] lg:max-w-[900px]',
};
export const clasePanel = (tamano) => TAMANOS_PANEL[tamano] ?? '';
