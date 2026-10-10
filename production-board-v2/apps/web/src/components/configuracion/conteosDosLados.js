// AUD-111 (David, 2026-10-08; H-42): quien reúne «Política de conteos» (inventario.politica_conteos) y «Ajustar inventario»
// (inventario.ajustar) cambia la regla de los conteos y también cuenta, aprueba y ajusta: tiene los dos lados. No se bloquea;
// Configuración › Roles y Usuarios lo avisan. De fábrica lo reúne «Administración del laboratorio». Sin imports: lo prueban
// también las pruebas sin base (tests/conteos-dos-lados.test.mjs).
export const POLITICA_CONTEOS = 'inventario.politica_conteos';
export const AJUSTAR_INVENTARIO = 'inventario.ajustar';
export const DIRECTO = 'concesión directa';

// Origen de cada uno de los dos permisos de una persona: los roles que lo traen y, si llega, la concesión directa.
// `roleIds`: los roles de la persona; `roles`: el catálogo de /configuracion/roles (id, label, permisos de laboratorio);
// `directos`: los permisos de laboratorio concedidos directo a la persona (vacío si el servidor no los informa).
export function origenDosLados(roleIds, roles, directos = []) {
  const ids = new Set(roleIds);
  const de = (permiso) => [
    ...roles.filter((r) => ids.has(r.id) && r.permisos.includes(permiso)).map((r) => r.label),
    ...(directos.includes(permiso) ? [DIRECTO] : []),
  ];
  const politica = de(POLITICA_CONTEOS), ajustar = de(AJUSTAR_INVENTARIO);
  return politica.length && ajustar.length ? { politica, ajustar } : null;
}

// Personas que reúnen los dos permisos, a partir de los miembros de cada rol y de las concesiones directas que informe el
// servidor (`directos`: [{user_id, display_name, permisos}], opcional). Ordenadas por nombre.
export function personasConDosLados(roles, directos = []) {
  const personas = new Map();
  const persona = (id, nombre) => {
    if (!personas.has(id)) personas.set(id, { user_id: id, display_name: nombre, roleIds: [], directos: [] });
    return personas.get(id);
  };
  for (const r of roles) for (const m of r.miembros ?? []) persona(m.user_id, m.display_name).roleIds.push(r.id);
  for (const d of directos ?? []) persona(d.user_id, d.display_name).directos.push(...(d.permisos ?? []));
  return [...personas.values()]
    .map((p) => ({ user_id: p.user_id, display_name: p.display_name, origen: origenDosLados(p.roleIds, roles, p.directos) }))
    .filter((p) => p.origen)
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'es') || a.user_id.localeCompare(b.user_id));
}

// Texto del origen: «política por Administración del laboratorio; ajuste por Almacén».
export const textoOrigen = (o) => `política de conteos por ${o.politica.join(', ')}; ajustar inventario por ${o.ajustar.join(', ')}`;
