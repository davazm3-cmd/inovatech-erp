// Vistas de Producción (SPEC-PRODUCCION RP-01 y RP-02, David 2026-11-28; apps/web/src/components/produccion/BarraProduccion.jsx):
// Tablero de flujo, Capacidad y Riesgo de entrega van en la barra; Calidad es un solo botón con pestañas internas (Inspección,
// No conformidades y Retrabajos, `data-subtab`); Analítica de flujo, Trazabilidad, Destajo, Rutas de producción e Historial van
// en «Más» (data-testid="produccion-mas"). Cada vista lleva su `data-tab` una sola vez en el documento.

export const barraProduccion = (page) => page.getByRole('navigation', { name: 'Vistas de Producción' });

export const CALIDAD = ['inspeccion', 'no-conformidades', 'retrabajos'];

// Abre una vista por su id (`tablero`, `capacidad`, `riesgo-sla`, `inspeccion`, `no-conformidades`, `retrabajos`, `analitica`,
// `trazabilidad`, `destajo`, `rutas`, `historial`).
export async function abrirVistaProduccion(page, id, { timeout = 30000 } = {}) {
  const barra = barraProduccion(page);
  await barra.waitFor({ timeout });
  if (CALIDAD.includes(id)) {
    const calidad = barra.locator(CALIDAD.map((c) => `button[data-tab="${c}"]:not([role="menuitem"])`).join(', ')).first();
    await calidad.click();
    const sub = page.locator(`[role="tab"][data-subtab="${id}"]`);
    // Con una sola pestaña de Calidad no hay pestañas internas: el botón ya abre esa.
    if (await sub.count()) await sub.click();
    return;
  }
  const directo = barra.locator(`button[data-tab="${id}"]:not([role="menuitem"])`);
  if (await directo.count()) {
    await directo.click();
    return;
  }
  await barra.getByTestId('produccion-mas').click();
  await barra.locator(`[role="menuitem"][data-tab="${id}"]`).click();
}

// Buscadores de las listas (cada prueba dice en cuál está): Órdenes dice «Buscar orden, paciente o dentista…» y el tablero de
// Producción, que también busca por unidad (SPEC-PRODUCCION RP-11), «Buscar UP, orden, paciente o dentista…».
export const BUSCAR_ORDENES = 'Buscar orden, paciente o dentista…';
export const BUSCAR_TABLERO = 'Buscar UP, orden, paciente o dentista…';
