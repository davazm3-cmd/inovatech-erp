// AUD-123 (David, 2026-10-08): la web no muestra códigos técnicos en los mensajes de error. El servidor responde
// `{code, message, request_id}` y muchos mensajes empiezan con el código («PRECIOS_PENDIENTES: sin precio de lista para: …»):
// a la vista queda solo el texto («Sin precio de lista para: …»); el código sigue en la respuesta (ApiError.code, ApiError.body)
// y en la bitácora del servidor para soporte. En el 400 DATOS_INVALIDOS el servidor nombra el campo con su nombre técnico
// (`«header.patient_reference»`): aquí se traduce con un diccionario («Referencia del paciente») y, si el campo no está en él,
// se dice «un dato del formulario». No cambia qué se rechaza ni por qué: solo cómo se lee.

// Nombres visibles de los campos que mandan los formularios (último segmento de la ruta del campo). Un campo que no esté aquí
// se nombra «un dato del formulario»: nunca se muestra el nombre técnico.
export const NOMBRES_CAMPO = Object.freeze({
  patient_reference: 'Referencia del paciente',
  requested_due_date: 'Fecha solicitada',
  committed_due_date: 'Fecha compromiso',
  due_date: 'Fecha de vencimiento',
  received_at: 'Fecha de recepción',
  received_by: 'Quién recibe',
  expected_date: 'Fecha esperada',
  purchase_date: 'Fecha de compra',
  installation_date: 'Fecha de instalación',
  warranty_end: 'Fin de la garantía',
  useful_life_years: 'Vida útil (años)',
  serial_number: 'Número de serie',
  paid_on: 'Fecha de pago',
  pagado_el: 'Fecha de pago',
  fecha: 'Fecha',
  desde: 'Desde',
  hasta: 'Hasta',
  starts_at: 'Inicio',
  ends_at: 'Fin',
  reason: 'Motivo',
  motivo: 'Motivo',
  reason_code: 'Motivo',
  justification: 'Justificación',
  note: 'Nota',
  nota: 'Nota',
  notes: 'Notas',
  observaciones: 'Observaciones',
  observations: 'Observaciones',
  description: 'Descripción',
  descripcion: 'Descripción',
  name: 'Nombre',
  nombre: 'Nombre',
  display_name: 'Nombre visible',
  razon_social: 'Razón social',
  rfc: 'RFC',
  email: 'Correo',
  correo: 'Correo',
  telefono: 'Teléfono',
  direccion: 'Dirección',
  address: 'Dirección',
  especialidad: 'Especialidad',
  code: 'Código',
  codigo: 'Código',
  clave: 'Clave',
  label: 'Etiqueta',
  etiqueta: 'Etiqueta',
  title: 'Título',
  folio: 'Folio',
  supplier_folio: 'Folio del proveedor',
  reference: 'Referencia',
  receipt_reference: 'Referencia del comprobante',
  quantity: 'Cantidad',
  counted_qty: 'Cantidad contada',
  counted_amount: 'Importe contado',
  min_qty: 'Cantidad mínima',
  max_qty: 'Cantidad máxima',
  amount: 'Importe',
  monto: 'Importe',
  monto_minimo: 'Importe mínimo',
  price: 'Precio',
  unit_cost: 'Costo unitario',
  reference_cost: 'Costo de referencia',
  porcentaje: 'Porcentaje',
  dias_credito_default: 'Días de crédito',
  lead_time_days: 'Días de entrega del proveedor',
  priority: 'Prioridad',
  severity: 'Severidad',
  method: 'Forma de pago',
  metodo: 'Forma de pago',
  unit: 'Unidad',
  category: 'Categoría',
  categoria: 'Categoría',
  category_code: 'Categoría',
  type_code: 'Tipo',
  tipo: 'Tipo',
  kind: 'Tipo',
  variant: 'Variante',
  tooth: 'Pieza dental',
  tone: 'Color',
  colors: 'Colores',
  treatments: 'Tratamientos',
  works: 'Trabajos',
  lines: 'Renglones',
  lineas: 'Renglones',
  items: 'Renglones',
  customer_id: 'Cliente',
  cliente_id: 'Cliente',
  dentista_id: 'Dentista',
  requesting_dentist_id: 'Dentista solicitante',
  supplier_id: 'Proveedor',
  warehouse_id: 'Almacén',
  from_warehouse_id: 'Almacén de origen',
  to_warehouse_id: 'Almacén de destino',
  sku_id: 'Artículo',
  sku: 'Artículo',
  sku_code: 'Artículo',
  lot_id: 'Lote',
  lot_code: 'Lote',
  expires_at: 'Caducidad',
  site_id: 'Sede',
  station_id: 'Estación',
  station: 'Estación',
  to_node: 'Estación de destino',
  staff_id: 'Colaborador',
  staff_ids: 'Colaboradores',
  courier_staff_id: 'Mensajero',
  technician_staff_id: 'Técnico',
  responsible_staff_id: 'Responsable',
  responsable_staff_id: 'Responsable',
  assigned_staff_id: 'Asignado a',
  route_id: 'Ruta',
  route_date: 'Fecha de la ruta',
  pickup_date: 'Fecha de recolección',
  location: 'Ubicación',
  brand: 'Marca',
  model: 'Modelo',
  supplier: 'Proveedor',
  price_list_id: 'Lista de precios',
  lista_precios_id: 'Lista de precios',
  segmento_id: 'Segmento',
  catalog_item_id: 'Concepto del catálogo',
  role_id: 'Rol',
  role_ids: 'Roles',
  permissions: 'Permisos',
  employee_code: 'Número de empleado',
  periodo: 'Periodo',
  evidence: 'Evidencia',
  seal_number: 'Número de sello',
  dias: 'Días',
  minutos_por_defecto: 'Minutos por defecto',
  color_primario: 'Color principal',
  color_secundario: 'Color secundario',
});

const CAMPO_DESCONOCIDO = 'un dato del formulario';

// Nombre visible del campo de una ruta del servidor (`header.patient_reference`, `lines[0].quantity`, `details.…`). Con un
// renglón de por medio se dice cuál («Cantidad (renglón 1)»). Sin nombre conocido: «un dato del formulario».
export function nombreCampo(ruta) {
  const texto = String(ruta || '');
  const segmentos = texto.split('.').map((s) => s.replace(/\[\d+\]/g, '')).filter(Boolean);
  const ultimo = segmentos[segmentos.length - 1];
  const nombre = ultimo && Object.hasOwn(NOMBRES_CAMPO, ultimo) ? NOMBRES_CAMPO[ultimo] : null;
  if (!nombre) return CAMPO_DESCONOCIDO;
  const indice = [...texto.matchAll(/\[(\d+)\]/g)].pop();
  return indice ? `«${nombre}» (renglón ${Number(indice[1]) + 1})` : `«${nombre}»`;
}

// Mensajes de los rechazos que el servidor manda sin texto propio (solo el código).
const SIN_TEXTO = Object.freeze({
  NO_ENCONTRADO: 'No se encontró el registro; puede que ya no exista. Actualice la pantalla.',
  NO_AUTORIZADO: 'No tiene permiso para esta acción.',
  SESION_REQUERIDA: 'La sesión expiró. Vuelva a iniciar sesión.',
  CSRF_INVALIDO: 'La página quedó desactualizada. Recárguela y vuelva a intentarlo.',
  OPERACION_REUTILIZADA: 'Esta operación ya se usó con otros datos. Vuelva a abrir el formulario e inténtelo de nuevo.',
  OPERACION_EN_CURSO: 'La operación sigue en curso. Espere un momento y actualice.',
  ORDEN_INCONSISTENTE: 'La orden cambió mientras la editaba. Actualice e inténtelo de nuevo.',
  CATALOGO_CAMBIO: 'El catálogo cambió mientras capturaba. Actualice e inténtelo de nuevo.',
  REVISION_PENDIENTE: 'Hay una revisión pendiente sobre este registro.',
  ARCHIVO_RETIRADO: 'El archivo fue retirado.',
  RECEPCION_INEXISTENTE: 'La recepción no existe.',
  COMPROBANTE_INEXISTENTE: 'El comprobante no existe.',
  FACULTAD_PAGO_REQUERIDA: 'Hace falta la facultad para registrar pagos.',
  DESTINATARIO_NO_AUTORIZADO: 'El destinatario no está autorizado.',
  CONTEXTO_REQUERIDO: 'Elija primero la cuenta con la que captura.',
  CLIENTE_FUERA_DE_CONTEXTO: 'El cliente no pertenece a la cuenta con la que captura.',
  OIDC_INVALIDO: 'No se pudo completar el inicio de sesión. Inténtelo de nuevo.',
});
const POR_ESTADO = { 400: 'Revise los datos del formulario.', 404: SIN_TEXTO.NO_ENCONTRADO, 409: 'El registro cambió o no admite esta acción. Actualice e inténtelo de nuevo.', 422: 'La acción no se pudo completar con estos datos.' };
const GENERICO = 'No se pudo completar la acción.';

// Un código del servidor: mayúsculas, dígitos y guion bajo (al menos un guion bajo o 4 letras).
const ES_CODIGO = /^[A-Z][A-Z0-9_]{3,}$/;
const mayuscula = (s) => (s ? s.charAt(0).toLocaleUpperCase('es-MX') + s.slice(1) : s);

// Texto visible de un rechazo del servidor (`status` y el cuerpo `{code, message}`), sin el código.
export function mensajeVisible(status, body) {
  const code = typeof body?.code === 'string' ? body.code : null;
  let texto = String(body?.message ?? '').trim();
  // «CODIGO: detalle» → «Detalle»; un mensaje que es solo el código se cambia por el texto de ese código.
  if (code && texto.startsWith(`${code}:`)) texto = texto.slice(code.length + 1).trim();
  else {
    const prefijo = /^([A-Z][A-Z0-9_]{3,}):\s+/.exec(texto);
    if (prefijo && prefijo[1].includes('_')) texto = texto.slice(prefijo[0].length);
  }
  if (texto === code || ES_CODIGO.test(texto)) texto = '';
  if (code === 'DATOS_INVALIDOS' || /^Formato de solicitud inválido/.test(texto)) texto = datosInvalidos(texto);
  if (!texto) return (code && SIN_TEXTO[code]) || POR_ESTADO[status] || GENERICO;
  return mayuscula(texto);
}

// 400 DATOS_INVALIDOS: «Formato de solicitud inválido: el campo «header.patient_reference» es obligatorio.» → «Revise el
// formulario: «Referencia del paciente» es obligatorio.» Otros textos del mismo código («Cursor inválido.») quedan igual.
function datosInvalidos(texto) {
  const campo = /^Formato de solicitud inválido: el campo «([^»]*)» (.+)$/.exec(texto);
  if (campo) return `Revise el formulario: ${nombreCampo(campo[1])} ${campo[2]}`;
  const solicitud = /^Formato de solicitud inválido: la solicitud (.+)$/.exec(texto);
  if (solicitud) return `Revise el formulario: ${solicitud[1]}`;
  if (/^Formato de solicitud inválido\.?$/.test(texto)) return 'Revise los datos del formulario.';
  return texto;
}
