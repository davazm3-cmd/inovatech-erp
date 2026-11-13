// Selector de contexto de la Captura de orden (David, 2026-10-18): la recepción del laboratorio va primero, los contextos
// que solo conservan lectura van aparte («solo consulta») y, si hay un único contexto que permite capturar, se elige solo.
// Nombres para personas en lugar del código interno del contexto (lab_staff, clinic_admin…).
const TIPOS = {
  lab_staff: 'personal del laboratorio', lab_admin: 'administración del laboratorio', technician: 'técnico',
  clinic_admin: 'administración de la clínica', clinic_staff: 'personal de la clínica', clinic_dentist: 'dentista de la clínica',
  independent_dentist: 'dentista independiente',
};

export const puedeCapturar = (c) => c?.can_capture === true && Boolean(c.permissions?.includes('orders.create'));
// /captura/contextos solo devuelve sin cliente la recepción global; /order-contexts lo dice con capture_all_customers.
export const esRecepcion = (c) => !c?.customer && c?.kind === 'lab_staff' && c?.capture_all_customers !== false;

export function etiquetaContexto(c) {
  if (esRecepcion(c)) return 'Recepción del laboratorio · todos los clientes';
  const nombre = c?.customer?.display_name ?? 'Órdenes asignadas';
  return `${nombre} · ${TIPOS[c?.kind] ?? c?.kind}`;
}

// Capturables primero (la recepción encabeza), luego los de solo consulta; dentro de cada grupo, por nombre.
export function gruposContextos(contextos = []) {
  const orden = (a, b) => Number(esRecepcion(b)) - Number(esRecepcion(a)) || etiquetaContexto(a).localeCompare(etiquetaContexto(b), 'es');
  return {
    captura: contextos.filter(puedeCapturar).sort(orden),
    consulta: contextos.filter((c) => !puedeCapturar(c)).sort(orden),
  };
}

// Contexto que se elige solo al abrir la Captura sin uno: el único que permite capturar.
export function contextoUnico(contextos = []) {
  const captura = contextos.filter(puedeCapturar);
  return captura.length === 1 ? captura[0].context_id : null;
}

// Aviso de la Captura al guardar o enviar una orden: «Mis órdenes» (OrdenesAutorizadas), en la misma pantalla, se vuelve a leer.
export const EVENTO_ORDEN_GUARDADA = 'captura:orden-guardada';
