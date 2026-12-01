// Relación cliente ↔ orden con datos REALES del API (cliente responsable explícito de cada orden). Sustituye, para
// Órdenes y Producción, al puente de ejemplo del prototipo (lib/clinicaLink.js, retirado).
export const enrichOrden = (order) => {
  const clinica = order?.customerKind === 'clinic';
  const laboratorio = order?.customerKind === 'laboratorio'; // CX-09: solo etiqueta, no es independiente
  return {
    ...order,
    clinicaId: clinica ? order.customerId : null,
    clinicaNombre: clinica ? order.customerName : null,
    cuentaMatriz: clinica,
    origen: clinica ? 'cuenta-matriz' : laboratorio ? 'laboratorio' : 'independiente',
    origenLabel: clinica ? `Clínica · ${order.customerName}` : laboratorio ? `Laboratorio · ${order.customerName ?? ''}`.trim() : order?.customerName ? `Independiente · ${order.customerName}` : 'Cliente no indicado',
  };
};

// Opciones del filtro «Clínica / origen» a partir de las órdenes visibles.
export const filtrosDeClinica = (orders = []) => {
  const clinicas = new Map();
  for (const o of orders) if (o.customerKind === 'clinic' && o.customerId) clinicas.set(o.customerId, o.customerName);
  return [
    { id: 'all', label: 'Todas las clínicas' },
    { id: 'independiente', label: 'Clientes independientes' },
    ...[...clinicas.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, label]) => ({ id, label })),
  ];
};

// Dentistas presentes en las órdenes visibles (valor = UUID del dentista).
export const dentistasDe = (orders = []) => {
  const m = new Map();
  for (const o of orders) if (o.doctorId) m.set(o.doctorId, o.doctor);
  return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, label]) => ({ id, label }));
};
