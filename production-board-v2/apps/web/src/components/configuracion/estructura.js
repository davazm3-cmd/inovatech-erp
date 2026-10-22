import {EXOCAD_PARAMETROS} from './exocadSecciones';
import {CAPTURA_CATEGORIAS} from './capturaSecciones';
// Estructura del módulo Configuración: categorías y secciones del prototipo, cada una ligada a su fuente real.
// No contiene valores: los datos y la autoridad vienen del servidor. Los ids de categoría se conservan del prototipo
// porque el resumen lateral global navega por ellos.
//
// Tipos de sección:
//  - ambito: configuración versionada (GET/POST /configuracion/ajustes/:scope). `fields` describe el formulario.
//  - vista: tabla o editor conectado a su API (usuarios, roles, sedes, personal, catálogos, precios…).
//  - catalogo: catálogo técnico (tech_catalog_items) por clave.
//  - fase2: vista del prototipo pendiente de la API de otro módulo; se muestra en solo lectura y sin persistencia.
//  - pendiente: ajustes del prototipo sin ámbito en el servidor; se listan sin valores ni controles.
//
// Campos de un ámbito: toggle | select | text | textarea | color | int | decimal | texto-num | date | multi | const | info |
// grupo | registro | lista (ver Ambitos.jsx). Las opciones pueden depender de catálogos que la sección carga (`fuentes`).
//  - `pendiente`: el servidor guarda el valor pero ningún proceso lo aplica todavía (se indica en pantalla).
//  - `aplica`: qué proceso del servidor usa el valor (se muestra como ayuda).
//  - `pendienteIntegracion` (sección): el ámbito pertenece a un módulo que aún no está integrado en este árbol; la sección
//    lo indica en pantalla y la prueba de formularios exige que el archivo de ámbitos de ese módulo todavía no exista.

const opciones = (pares) => pares.map(([value, label]) => ({ value, label }));
const ESTACION = /^[a-z][a-z0-9_]{1,30}$/;
const CODIGO_LOG = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// Decimales que viajan como texto (dinero, factores y porcentajes): mismo formato que los esquemas del servidor.
const FORMATO = {
  dinero: { pattern: /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/, patternHint: 'Importe sin signo, hasta 4 decimales.', prefijo: '$' },
  factor: { pattern: /^(0|[1-9][0-9]{0,2})(\.[0-9]{1,4})?$/, patternHint: 'Factor decimal, por ejemplo 1.15.', prefijo: '×' },
  porcentaje: { pattern: /^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/, patternHint: 'De 0 a 100, hasta 4 decimales.', sufijo: '%' },
};
const HORA = { pattern: /^([01][0-9]|2[0-3]):[0-5][0-9]$/, patternHint: 'Hora en formato HH:MM (24 h).', max: 5 };
// Opciones a partir de los catálogos cargados por la sección (estaciones, líneas, zonas, nodos y personal). Lo inactivo
// se conserva como opción deshabilitada: sigue visible si ya está elegido, pero no se puede elegir de nuevo.
const deCatalogo = (lista) => (lista ?? []).map((x) => ({ value: x.code, label: x.active === false ? `${x.label} (inactiva)` : x.label, disabled: x.active === false }));
const opcionesEstaciones = (ctx) => deCatalogo(ctx.catalogos?.estaciones);
const opcionesLineas = (ctx) => deCatalogo(ctx.catalogos?.lineas);
// Clave `otros`: valor de respaldo para las líneas sin valor propio (no es una línea de producción).
const OTRAS_LINEAS = { value: 'otros', label: 'Otras líneas (respaldo)' };
const opcionesLineasYOtros = (ctx) => [...opcionesLineas(ctx), OTRAS_LINEAS];
const opcionesZonas = (ctx) => deCatalogo(ctx.catalogos?.zonas);
const opcionesProveedores = (ctx) => deCatalogo(ctx.catalogos?.proveedores);
const opcionesCategoriasInventario = (ctx) => deCatalogo(ctx.catalogos?.categorias_inventario);
const opcionesArticulos = (ctx) => deCatalogo(ctx.catalogos?.articulos);
const opcionesProductos = (ctx) => deCatalogo(ctx.catalogos?.productos);
const CANTIDAD = { pattern: /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/, patternHint: 'Cantidad mayor que cero, hasta 4 decimales.' };
const PROVEEDOR = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const opcionesPersonal = (ctx) => (ctx.catalogos?.personal ?? []).map((p) => ({ value: p.id, label: `${p.display_name} · ${p.employee_code}${p.active ? '' : ' (baja)'}`, disabled: !p.active }));
// Nodos de ruta publicados para la línea y estación de la fila (excepción de tarifa por nodo). Varias rutas de una misma
// línea pueden repetir el código de nodo (con nombres distintos): se ofrece una sola opción por código.
const nodosDeFila = (ctx) => {
  const porCodigo = new Map();
  for (const n of ctx.catalogos?.nodos ?? []) {
    if (n.line_code !== ctx.fila?.linea || n.station_code !== ctx.fila?.estacion) continue;
    porCodigo.set(n.node_code, [...new Set([...(porCodigo.get(n.node_code) ?? []), n.label])]);
  }
  return [...porCodigo].map(([code, labels]) => ({ value: code, label: `${labels.join(' / ')} (${code})` }));
};
// Pestañas de líneas: las activas del catálogo más cualquier otra que ya tenga tarifas (inactiva o desconocida).
const lineasDeTarifas = (ctx, filas) => {
  const usadas = new Set((filas ?? []).map((f) => f.linea).filter(Boolean));
  const cat = deCatalogo(ctx.catalogos?.lineas).filter((o) => !o.disabled || usadas.has(o.value));
  const extra = [...usadas].filter((l) => !(ctx.catalogos?.lineas ?? []).some((x) => x.code === l)).map((l) => ({ value: l, label: `${l} (no disponible)` }));
  return [...cat, ...extra];
};
const etiquetaDe = (lista, code) => lista?.find((x) => x.code === code)?.label;
const COMPLEJIDADES = opciones([['simple', 'Simple'], ['media', 'Media'], ['alta', 'Alta']]);
const VIGENTE_DESDE = {
  id: 'vigente_desde', type: 'date', label: 'Vigente desde',
  microcopy: 'Cada participación usa la versión con la fecha más reciente que no supere la de su trabajo: con la misma fecha corriges la versión vigente; con una fecha posterior programas el cambio. Lo aprobado o pagado no cambia; un periodo abierto ya calculado pide recalcular.',
  aplica: 'Lo aplica el cálculo de destajo según la fecha del trabajo.',
};
const ESTADOS_CLIENTE = [['prospecto', 'Prospecto'], ['activo', 'Activa'], ['suspendido', 'Suspendida'], ['inactivo', 'Inactiva']];

// Permiso de lectura de las vistas (espejo de cada API; solo decide qué se muestra: el servidor vuelve a autorizar).
const LEER_CFG = ['configuracion.leer'];
const LEER_ACCESOS = ['configuracion.leer', 'configuracion.usuarios'];
const LEER_COMERCIAL = ['configuracion.leer', 'finanzas.leer', 'dentistas.leer', 'ordenes.revisar'];
const LEER_PRODUCCION = ['produccion.leer', 'configuracion.leer'];
const LEER_CALIDAD = ['calidad.leer', 'produccion.leer'];
const LEER_AUDITORIA = ['auditoria.leer'];
const LEER_INVENTARIO = ['inventario.leer', 'configuracion.leer'];

// Inteligencia: periodos del tablero (PERIODOS de dominio/inteligencia-kpis.js) e indicadores que admiten meta (KPI_META,
// en el mismo orden). La prueba de formularios comprueba que ambas listas coinciden con las del servidor.
const PERIODOS_BI = [['hoy', 'Hoy'], ['semana', 'Semana en curso'], ['mes', 'Mes en curso'], ['30d', 'Últimos 30 días'], ['90d', 'Últimos 90 días']];
export const KPIS_META = [
  { id: 'produccion.entregas_por_dia', label: 'Entregas por día', unidad: 'OT/día' },
  { id: 'produccion.ciclo_promedio', label: 'Tiempo de ciclo', unidad: 'días' },
  { id: 'calidad.fpy', label: 'Rendimiento a primera pasada', unidad: '%' },
  { id: 'calidad.tasa_nc', label: 'Tasa de no conformidad', unidad: '%' },
  { id: 'rentabilidad.margen_pct', label: 'Margen de contribución %', unidad: '%', economico: true },
  { id: 'clientes.activos', label: 'Clientes activos', unidad: 'clientes' },
  { id: 'clientes.retencion', label: 'Retención', unidad: '%' },
  { id: 'clientes.concentracion_top5', label: 'Concentración top 5', unidad: '%', economico: true },
  { id: 'finanzas.dso', label: 'Días de cobro (DSO)', unidad: 'días', economico: true },
  { id: 'salud.cobertura_global', label: 'Cobertura global', unidad: '%' },
  { id: 'operacional.precision_pronostico', label: 'Precisión del pronóstico', unidad: '%' },
];
const opcionesKpiMeta = () => KPIS_META.map((k) => ({
  value: k.id, label: `${k.label} (${k.unidad})${k.economico ? ' · económica' : ''}${k.pendiente ? ' · indicador pendiente' : ''}`,
}));
const ACTIVA = { id: 'activa', type: 'toggle', label: 'Activa' };
const SEVERIDAD = { id: 'severidad', type: 'select', label: 'Severidad', options: opciones([['critica', 'Crítica'], ['advertencia', 'Advertencia'], ['info', 'Informativa']]) };
// Rangos de días consecutivos y ascendentes; solo el último puede quedar sin límite (mismas reglas que el servidor).
const rangosConsecutivos = (filas) => {
  const out = [];
  filas.forEach((r, i) => {
    if (Number.isInteger(r.min) && Number.isInteger(r.max) && r.max < r.min) out.push([i, 'El máximo no puede ser menor que el mínimo.']);
    const sig = filas[i + 1];
    if (!sig) return;
    if (r.max === null) out.push([i, 'Solo el último rango puede quedar sin límite.']);
    else if (Number.isInteger(r.max) && Number.isInteger(sig.min) && sig.min !== r.max + 1) out.push([i + 1, `Debe empezar en ${r.max + 1} (sigue al rango anterior).`]);
  });
  return out;
};
const RANGOS = {
  agregar: 'Agregar rango', min: 1, max: 8, vacio: 'Sin rangos.', unico: (r) => r.id, unicoMensaje: 'Clave de rango repetida.', validarLista: rangosConsecutivos,
  etiquetaFila: (f) => f.etiqueta || f.id || null,
  fields: [
    { id: 'id', type: 'text', label: 'Clave', max: 20, required: true, pattern: /^[a-z0-9][a-z0-9_+-]{0,19}$/, patternHint: 'Minúsculas, números, _, + o - (hasta 20).' },
    { id: 'etiqueta', type: 'text', label: 'Nombre', max: 40, required: true },
    { id: 'min', type: 'int', label: 'Desde (días)', min: 1, max: 3650 },
    { id: 'max', type: 'int', label: 'Hasta (días)', min: 1, max: 3650, nullable: true, nullLabel: 'Abierto' },
  ],
};
// Opciones del rango de la alerta de inactividad: los rangos que el formulario tiene en este momento.
const rangosDelFormulario = (ctx) => (ctx.form?.rangos_inactividad ?? []).filter((r) => r.id).map((r) => ({ value: r.id, label: r.etiqueta ? `${r.etiqueta} (${r.id})` : r.id }));

export const CATEGORIAS = [
  ...CAPTURA_CATEGORIAS,
  {
    id: 'mi-cuenta', label: 'Mi cuenta', icon: 'UserRound',
    description: 'Tu perfil, preferencias personales y sesión dentro del laboratorio.',
    sections: [{ id: 'mi-cuenta', kind: 'vista', view: 'mi-cuenta', plain: true }],
  },
  {
    id: 'laboratorio', label: 'Laboratorio', icon: 'Building2',
    description: 'Datos generales, sedes, personal operativo y parámetros de operación del laboratorio.',
    sections: [
      {
        id: 'general', kind: 'ambito', scope: 'laboratorio.general', title: 'Datos generales',
        description: 'Identidad operativa básica del laboratorio.',
        fields: [
          { id: 'nombre', type: 'text', label: 'Nombre del laboratorio', max: 160, required: true, microcopy: 'Nombre con el que el laboratorio se identifica en reportes y documentos.', aplica: 'Lo muestran la cabecera de la aplicación y la orden impresa.' },
          { id: 'razon_social', type: 'text', label: 'Razón social', max: 200, nullable: true, microcopy: 'Dato informativo. No se usa para facturar: las reglas fiscales están pendientes de confirmar.' },
          { id: 'rfc', type: 'text', label: 'RFC', max: 20, nullable: true, microcopy: 'Dato informativo: el sistema no lo valida ni lo usa (sin reglas fiscales en esta versión).' },
        ],
      },
      // H-48 (AUD-19, David, 2026-10-06): toda sección que en una instalación nueva aparece vacía y pide datos que solo da el laboratorio
      // lleva su recuadro (datosLaboratorio, lo pinta ConfigSection); un ámbito sin versión guardada y sin recuadro propio muestra el genérico (Ambitos.jsx).
      { id: 'sedes', datosLaboratorio: { texto: 'Las sedes del laboratorio (si opera en más de una ubicación) las da el laboratorio.', mientras: 'el laboratorio opera como una sola sede y las referencias a sede quedan vacías.' }, kind: 'vista', view: 'sedes', leer: LEER_CFG, title: 'Sedes', description: 'Ubicaciones del laboratorio. El laboratorio puede operar con una sola; las referencias a sede son opcionales.' },
      { id: 'personal', datosLaboratorio: { texto: 'El personal operativo (técnicos, inspectores y mensajeros, con su puesto y sus roles operativos) lo da el laboratorio.', mientras: 'no hay a quién asignar estaciones, destajo, mantenimientos ni entregas.' }, kind: 'vista', view: 'personal', leer: LEER_CFG, title: 'Personal operativo', description: 'Personas que ejecutan trabajo (técnicos, inspectores, mensajeros…). Tener cuenta de acceso es opcional y no concede permisos.' },
      {
        id: 'operacion', kind: 'ambito', scope: 'laboratorio.operacion', title: 'Parámetros de operación',
        description: 'Reglas generales que afectan a varios módulos.',
        fields: [
          { id: 'moneda', type: 'select', label: 'Moneda base', options: opciones([['MXN', 'Peso mexicano (MXN)']]), afecta: 'finanzas', microcopy: 'Única moneda admitida en esta versión: precios, saldos y reportes en MXN.' },
          { id: 'zona-lab', type: 'info', label: 'Zona horaria del laboratorio', valor: (ctx) => `${ctx.session?.laboratory_timezone ?? '—'} · configuración del servidor`, microcopy: 'Fecha de negocio de órdenes, entregas y reportes. La fija el servidor; no se edita aquí.' },
          { id: 'dia_inicio_semana', type: 'select', label: 'Inicio de semana', options: opciones([['lunes', 'Lunes'], ['domingo', 'Domingo']]), microcopy: 'Cómo se agrupan las semanas en Inteligencia (periodo «Semana», pronóstico semanal y su precisión) y en el mapa de calor semanal de Producción. Sin este ajuste, esos indicadores piden configurarlo.' },
        ],
      },
      {
        id: 'folio', kind: 'ambito', scope: 'ordenes.folio', title: 'Folio de órdenes',
        description: 'Formato del folio que el servidor asigna a cada orden nueva.',
        fields: [
          { id: 'orden-auto', type: 'info', label: 'Numeración automática de órdenes', valor: () => 'Siempre activa: el servidor asigna el consecutivo al registrar la orden.', afecta: 'ordenes' },
          { id: 'prefijo', type: 'text', label: 'Prefijo de órdenes', max: 10, pattern: /^[A-Za-z0-9-]{0,10}$/, patternHint: 'Hasta 10 letras, números o guiones.', afecta: 'ordenes', microcopy: 'Aplica a las órdenes nuevas; los folios ya emitidos no cambian.', aplica: 'Lo usa la base al registrar cada orden.' },
          { id: 'relleno', type: 'int', label: 'Dígitos del consecutivo', min: 1, max: 10, microcopy: 'Ceros a la izquierda del número (por ejemplo, 4 → OT-0001).' },
        ],
      },
    ],
  },
  {
    // H-104: «Datos de contacto» se retiró (ninguna pantalla ni documento lo mostraba); queda la identidad visual.
    id: 'identidad', label: 'Identidad visual', icon: 'Palette',
    description: 'Colores y tipografía del laboratorio.',
    sections: [
      {
        id: 'marca', kind: 'ambito', scope: 'identidad.marca', title: 'Identidad visual',
        description: 'Preferencias de marca del laboratorio.',
        fields: [
          { id: 'logo', type: 'info', label: 'Logotipo', valor: () => 'La carga del logotipo no está disponible en esta versión.', microcopy: 'Recomendado: SVG o PNG cuadrado, fondo transparente.' },
          // H-109: `contraste` avisa (sin impedir guardar) si el color no llega a 4.5:1 contra el texto blanco o el fondo.
          { id: 'color_primario', type: 'color', contraste: 'blanco', label: 'Color primario', microcopy: 'Color principal de botones y acentos.', aplica: 'Lo aplica la interfaz (tema claro) a botones, acentos y el menú lateral.' },
          { id: 'color_secundario', type: 'color', contraste: 'fondo', label: 'Color secundario', microcopy: 'Color de apoyo para encabezados.', aplica: 'Lo aplica la interfaz (tema claro) a los encabezados de cada pantalla.' },
          { id: 'fuente', type: 'select', label: 'Tipografía', options: opciones([['inter', 'Inter'], ['plex', 'IBM Plex'], ['system', 'Del sistema']]), microcopy: 'Fuente tipográfica del panel.', aplica: 'La aplica la interfaz; si la fuente no está instalada en el equipo, se usa la del sistema.' },
        ],
      },
    ],
  },
  {
    id: 'usuarios', label: 'Usuarios, roles y permisos', icon: 'Users',
    description: 'Quién accede al sistema, con qué rol y qué puede hacer.',
    sections: [
      { id: 'usuarios-lista', kind: 'vista', view: 'usuarios', leer: LEER_ACCESOS, title: 'Usuarios del laboratorio', description: 'Personas con acceso al panel e invitaciones registradas.' },
      { id: 'captura-politicas', kind: 'vista', view: 'captura-politicas', leer: ['configuracion.gestionar'], title: 'Políticas de captura por clínica', description: 'Quién crea órdenes, qué ve el portal y si se exige sucursal. Cada cambio conserva motivo y versión.' },
      { id: 'captura-urgencia', kind: 'vista', view: 'captura-urgencia', leer: ['configuracion.gestionar'], title: 'Urgencia por cliente', description: 'Qué clínicas (con sus dentistas) y qué dentistas independientes pueden marcar un trabajo como urgente. Cada cambio conserva motivo y versión.',
        datosLaboratorio: { texto: 'A quién se le permite pedir urgencia lo decide el laboratorio: nada viene encendido. Mientras no la encienda para un cliente, la casilla «Urgente» no se ofrece en sus órdenes.' },
      },
      { id: 'roles', kind: 'vista', view: 'roles', leer: LEER_ACCESOS, title: 'Roles y permisos', description: 'Qué puede ver y hacer cada rol, módulo por módulo, y quién lo tiene.',
        datosLaboratorio: { texto: 'Quién revisa técnicamente las diferencias de material y quién libera material en cuarentena lo decide el laboratorio: asigne «Revisión técnica de diferencias de material» y «Liberar material» a los roles que correspondan. Quién ve pagos y costos (destajo, nómina y costos internos) lo decide el administrador del laboratorio con el rol «Pagos y costos»: de fábrica solo lo tiene Recepción; quíteselo o déselo a otro usuario, incluidos supervisores de estación.', mientras: 'nadie puede confirmar diferencias en revisión ni liberar material retenido.' },
      },
      {
        id: 'politica-acceso', kind: 'ambito', scope: 'accesos.politica', title: 'Política de acceso',
        description: 'Reglas generales de seguridad de cuentas. Solo la edita quien administra accesos.',
        fields: [
          { id: 'invitar_usuarios', type: 'toggle', label: 'Permitir invitaciones', microcopy: 'Si se desactiva, el servidor rechaza invitaciones nuevas. Este entorno no envía correos: la invitación queda registrada.', aplica: 'Lo aplica el servidor al invitar.' },
          { id: 'verificacion_automatica', type: 'toggle', label: 'Verificar correo al registrarse', microcopy: 'No hay autorregistro: la verificación la gestiona el proveedor de identidad.', pendiente: 'Se guarda como política; no se aplica desde el ERP.' },
        ],
      },
    ],
  },
  {
    id: 'cuentas-matriz', label: 'Dentistas, clínicas y matrices', icon: 'Network',
    description: 'Reglas de relación entre clínicas, doctores y cuentas matriz.',
    sections: [
      {
        id: 'matriz', kind: 'ambito', scope: 'clientes.matriz', title: 'Cuentas matriz',
        description: 'Cómo una clínica administra a sus dentistas. La visibilidad de importes no es configurable: solo la tienen el administrador de la clínica y el dentista independiente.',
        fields: [
          { id: 'activar_matriz', type: 'toggle', label: 'Activar cuentas matriz', afecta: 'dentistas', microcopy: 'Permite que una clínica funcione como cuenta padre de sus dentistas.', pendiente: 'La relación clínica–dentistas ya existe en el servidor; este ajuste aún no la condiciona.' },
          { id: 'matriz_aprueba_ordenes', type: 'toggle', label: 'Matriz aprueba órdenes de sus dentistas', afecta: 'ordenes', microcopy: 'Las órdenes de los dentistas requerirían aprobación de la clínica.', pendiente: 'El flujo de aprobación por la clínica no existe todavía.' },
        ],
      },
      {
        id: 'doctores-independientes', kind: 'ambito', scope: 'clientes.independientes', title: 'Doctores independientes',
        description: 'Dentistas sin clínica matriz que levantan órdenes directo al laboratorio.',
        fields: [
          { id: 'permitir_independientes', type: 'toggle', label: 'Aceptar doctores sin clínica', afecta: 'dentistas', microcopy: 'Permite registrar doctores que no pertenecen a una clínica matriz.', aplica: 'Lo aplica el alta de doctores: apagado, el doctor se registra en al menos una clínica y no se crean cuentas independientes.' },
          { id: 'portal_independientes', type: 'toggle', label: 'Portal para doctores independientes', microcopy: 'Daría a cada doctor independiente su propio portal de seguimiento.', pendiente: 'No hay portal externo en esta versión.' },
        ],
      },
      {
        id: 'estados-clinica', kind: 'ambito', scope: 'clientes.estados', title: 'Estados de clínica', layout: 'tarjetas',
        description: 'Ciclo de vida comercial de un cliente y su efecto al aprobar órdenes. El estado de cada cliente se asigna en Dentistas.',
        fields: [['prospecto', 'Prospecto'], ['activo', 'Activa'], ['suspendido', 'Suspendida'], ['inactivo', 'Inactiva']].map(([id, label]) => ({
          id, type: 'grupo', label,
          fields: [
            { id: 'descripcion', type: 'text', label: 'Descripción', max: 200, required: true },
            { id: 'bloquea_aprobacion', type: 'toggle', label: 'Bloquea la aprobación de órdenes', aplica: 'Lo aplica el servidor al aprobar una orden de un cliente en este estado.' },
          ],
        })),
      },
      {
        id: 'transiciones-clinica', kind: 'ambito', scope: 'clientes.transiciones', title: 'Estados de clínica: alta y transiciones',
        description: 'Con qué estado puede darse de alta un cliente y a qué estados puede pasar desde cada uno.',
        fields: [
          { id: 'estados_iniciales', type: 'multi', label: 'Estados permitidos en el alta', min: 1, max: 4, options: opciones(ESTADOS_CLIENTE), afecta: 'dentistas', aplica: 'Lo aplica el servidor al dar de alta un cliente.' },
          {
            id: 'transiciones', type: 'grupo', label: 'Transiciones permitidas', microcopy: 'Para cada estado, los estados a los que puede pasar. Un estado no transita a sí mismo.', aplica: 'Lo aplican el servidor y la base al cambiar el estado de un cliente.',
            fields: ESTADOS_CLIENTE.map(([id, label]) => ({ id, type: 'multi', label: `Desde ${label}`, max: 3, options: opciones(ESTADOS_CLIENTE.filter(([e]) => e !== id)) })),
          },
        ],
      },
      { id: 'importar-clientes', kind: 'vista', view: 'importar-clientes', leer: ['dentistas.gestionar'], title: 'Importar clientes desde Excel', description: 'Alta masiva de clínicas desde un libro .xlsx, con revisión de seguridad del archivo y vista previa por fila. Lo que usted confirma entra completo o no entra.',
        datosLaboratorio: { texto: 'El Excel con los clientes existentes (nombre, estado, código, contacto y zona de cada clínica) lo da el laboratorio.', mientras: 'los clientes se dan de alta uno por uno en Dentistas.' },
      },
      { id: 'tipos-archivo-cliente', datosLaboratorio: { texto: 'Los tipos de archivo que se guardan de cada clínica o doctor los define el laboratorio.', mientras: 'la lista queda vacía y los archivos de clientes no se pueden clasificar.' }, kind: 'catalogo', catalogKey: 'tipos_archivo_cliente', title: 'Tipos de archivo de cliente', description: 'Clasificación de los documentos que se adjuntan a un cliente.' },
    ],
  },
  {
    id: 'catalogos', label: 'Catálogos técnicos', icon: 'BookOpen',
    description: 'Tipos de trabajo, materiales, colores dentales y más.',
    sections: [
      EXOCAD_PARAMETROS,
      {id:'exocad',kind:'vista',view:'exocad',leer:['configuracion.leer','catalogo.gestionar'],title:'Archivos y equivalencias exocad',description:'WorkParams propio y equivalencias versionadas; apertura DentalDB pendiente.'},
      {id:'exocad-pruebas',kind:'vista',view:'exocad-pruebas',leer:['configuracion.leer'],title:'Pruebas de exocad con el laboratorio piloto',description:'Registro de las dos pruebas que liberan las estructuras.',datosLaboratorio:{texto:'Las pruebas con el laboratorio piloto las hace y las da el laboratorio.',mientras:'no hay ninguna registrada y las estructuras (puentes) no se exportan.'}},
      {id:'removible-clinico',kind:'vista',view:'removible-clinico',leer:['configuracion.leer','catalogo.gestionar'],title:'Conceptos removibles: comportamiento clínico',description:'Declaración versionada del laboratorio: parcial, total o sobredentadura, sin valor de fábrica.'},
      {id:'conceptos-captura',kind:'vista',view:'conceptos-captura',leer:['configuracion.leer','catalogo.gestionar'],title:'Conceptos de captura',description:'Alta y edición completa de cada concepto que ofrece la Captura de orden; cada guardado es una versión nueva.',datosLaboratorio:{texto:'El laboratorio declara sus conceptos: nombre, clase, unidad de cobro, días hábiles, tamaños y dónde se marcan. Nada viene precargado.',mientras:'la Captura solo ofrece los conceptos ya declarados y habilitados.'}},
      {id:'servicios-grupo',kind:'vista',view:'servicios-grupo',leer:['configuracion.leer','catalogo.gestionar'],title:'Servicios: grupo del concepto',description:'Clasificación versionada: digital o sobre un trabajo existente, sin valor de fábrica.'},
      {id:'captura-ortodoncia-subgrupos',kind:'catalogo',catalogKey:'ortodoncia_subgrupos',title:'Subgrupos de aparatos de ortodoncia',description:'Nombres y orden definidos por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'El laboratorio configura los subgrupos de sus aparatos.',mientras:'los aparatos no pueden clasificarse en un subgrupo.'}},
      {id:'ortodoncia-subgrupos',kind:'vista',view:'ortodoncia-subgrupos',leer:['configuracion.leer','catalogo.gestionar'],title:'Aparatos de ortodoncia: subgrupo',description:'Asignación versionada de cada aparato a un subgrupo activo del laboratorio.'},
      { id: 'tipos-trabajo', datosLaboratorio: { texto: 'Los tipos de trabajo que fabrica el laboratorio los define el laboratorio.', mientras: 'la lista queda vacía y no se puede elegir un tipo de trabajo donde se pide.' }, kind: 'catalogo', catalogKey: 'tipos_trabajo', title: 'Tipos de trabajo', description: 'Categorías principales de las órdenes.' },
      { id: 'materiales', datosLaboratorio: { texto: 'Los materiales con que trabaja el laboratorio los define el laboratorio.', mientras: 'la lista queda vacía y no se puede elegir un material donde se pide.' }, kind: 'catalogo', catalogKey: 'materiales', title: 'Materiales', description: 'Insumos y materiales utilizados en producción.' },
      {id:'captura-elementos-enviados',kind:'catalogo',catalogKey:'elementos_enviados',title:'Lo que envía la clínica',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-pruebas',kind:'catalogo',catalogKey:'pruebas',title:'Pruebas',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-canales-contacto',kind:'catalogo',catalogKey:'canales_contacto',title:'Canales de contacto',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-motivos-repeticion',kind:'catalogo',catalogKey:'motivos_repeticion',title:'Motivos de repetición',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-motivos-cancelacion',kind:'catalogo',catalogKey:'motivos_cancelacion',title:'Motivos de cancelación',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-motivos-correccion-estado',kind:'catalogo',catalogKey:'motivos_correccion_estado',title:'Motivos de corrección de estado',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-implante-sistemas',kind:'catalogo',catalogKey:'implante_sistemas',title:'Sistemas de implante',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-implante-conexiones',kind:'catalogo',catalogKey:'implante_conexiones',title:'Conexiones de implante',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-guarda-esquemas',kind:'catalogo',catalogKey:'guarda_esquemas',title:'Esquemas oclusales de guarda',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-guarda-bordes',kind:'catalogo',catalogKey:'guarda_bordes',title:'Bordes de guarda',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-guarda-ganchos',kind:'catalogo',catalogKey:'guarda_ganchos',title:'Ganchos de guarda',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-guarda-niveles',kind:'catalogo',catalogKey:'guarda_niveles',title:'Niveles de protección de guarda',description:'Lista definida por el laboratorio, sin valores de fábrica.',datosLaboratorio:{texto:'La lista y sus reglas las define el laboratorio.',mientras:'la opción queda pendiente de configurar.'}},
      {id:'captura-conectores-mayores',kind:'vista',view:'captura-conectores-mayores',title:'Conectores mayores del removible',description:'Conectores por arcada que se eligen en la línea de Removible.',datosLaboratorio:{texto:'Los conectores mayores y su arcada los define el laboratorio.',mientras:'la lista queda vacía y la línea de Removible no ofrece ninguno.'}},
      {id:'captura-colores',kind:'vista',view:'captura-colores',title:'Guías y tonos de captura',description:'Lista clínica versionada de guías y tonos; conserva referencias de órdenes históricas.'},
      { id: 'colores', datosLaboratorio: { texto: 'Las escalas y tonos de color que usa el laboratorio los define el laboratorio.', mientras: 'la lista queda vacía y no se puede elegir un color donde se pide.' }, kind: 'catalogo', catalogKey: 'colores', title: 'Colores dentales', description: 'Escalas de color (VITA, etc.) usadas en los casos.' },
    ],
  },
  {
    id: 'precios', label: 'Precios y segmentos', icon: 'Tags',
    description: 'Listas de precios, segmentos y reglas comerciales.',
    sections: [
      { id: 'segmentos', datosLaboratorio: { texto: 'Los segmentos de cliente y sus condiciones comerciales los define el laboratorio.', mientras: 'las clínicas y los doctores quedan sin segmento.' }, kind: 'vista', view: 'segmentos', leer: LEER_COMERCIAL, title: 'Segmentos de cliente', description: 'Agrupaciones de doctores y clínicas con condiciones comerciales.' },
      { id: 'listas', datosLaboratorio: { texto: 'Las listas de precios y el precio de cada variante del catálogo los da el laboratorio.', mientras: 'las órdenes no tienen precio de lista y su precio queda por capturar.' }, kind: 'vista', view: 'listas-precios', leer: LEER_COMERCIAL, title: 'Listas de precios', description: 'Precio por variante del catálogo en cada lista. Pesos MXN.' },
      {
        id: 'reglas-precio', kind: 'ambito', scope: 'comercial.precios', title: 'Reglas de precio',
        description: 'Cómo se asigna el precio a una orden al aprobarla.',
        fields: [
          { id: 'precio_por_segmento', type: 'toggle', label: 'Precio según segmento del cliente', afecta: 'finanzas', microcopy: 'Si el cliente no tiene lista propia, usa la lista y el descuento de su segmento.', aplica: 'Lo aplica el servidor al cotizar y congelar el importe de la orden.' },
          // DP1 (DEC-CAP-04): al centavo por línea, mitad hacia arriba; el total no se redondea. Peso y decena ya no se ofrecen (H-73).
          { id: 'redondeo', type: 'select', label: 'Redondeo de precios', afecta: 'finanzas', options: opciones([['ninguno', 'Al centavo por línea (el total no se redondea)']]), microcopy: 'Decidido (DP1 y AUD-26): el precio unitario con el descuento del segmento se redondea al centavo, mitad hacia arriba, y se multiplica por la cantidad; cada línea queda al centavo y el total es la suma de las líneas. No se redondea a peso ni a decena.', aplica: 'Lo aplica el servidor a cada línea al cotizar y congelar el importe de la orden.' },
          { id: 'mostrar_iva_incluido', type: 'toggle', label: 'Mostrar precios con IVA incluido', afecta: 'finanzas', microcopy: 'Solo preferencia de presentación: el sistema no calcula impuestos (reglas fiscales pendientes).', pendiente: 'Ninguna pantalla lo aplica todavía.' },
        ],
      },
    ],
  },
  {
    id: 'estaciones', label: 'Estaciones y rutas', icon: 'Workflow',
    description: 'Flujo productivo por estaciones, reglas del tablero, plazos y capacidad.',
    sections: [
      { id: 'flujo', datosLaboratorio: { texto: 'Las estaciones del flujo productivo, su orden y sus responsables los define el laboratorio.', mientras: 'no hay estaciones: el tablero de producción y la capacidad quedan vacíos.' }, kind: 'vista', view: 'estaciones', leer: LEER_PRODUCCION, title: 'Estaciones del flujo productivo', description: 'Estaciones del laboratorio (comunes a todas las líneas), su orden, responsables y el flujo de cada tipo de trabajo según su ruta publicada.' },
      { id: 'lineas', datosLaboratorio: { texto: 'Las líneas de producción (tipos de trabajo a los que se asignan rutas) las define el laboratorio.', mientras: 'las variantes del catálogo no tienen línea ni ruta.' }, kind: 'vista', view: 'lineas', leer: LEER_PRODUCCION, title: 'Líneas de producción', description: 'Tipos de trabajo (Fija, Removible, Implantología…) a los que se asignan rutas y variantes del catálogo.' },
      { id: 'tiempos', datosLaboratorio: { texto: 'Los tiempos de cada paso de Fija, Removible e Implantología (y los propios de cada producto) los da el laboratorio.', mientras: 'el tablero usa el tiempo estándar de cada estación y Riesgo de entrega avisa «estimación incompleta».' }, kind: 'vista', view: 'tiempos', leer: LEER_PRODUCCION, title: 'Tiempos de producción', description: 'Tiempo de cada paso de las rutas, por producto cuando depende del material. Se usa el máximo del rango; un día es una jornada.' },
      {
        id: 'reglas-kanban', kind: 'ambito', scope: 'produccion.tablero', title: 'Reglas del tablero',
        description: 'Comportamiento del tablero de Producción.',
        fields: [
          { id: 'avance_automatico_al_liberar', type: 'toggle', label: 'Avance automático al liberar en Calidad', afecta: 'produccion', microcopy: 'Al aprobar la inspección, la unidad pasa sola a la siguiente estación de su ruta.', aplica: 'Lo aplica el servidor al liberar una unidad.' },
          { id: 'permitir_devolucion', type: 'toggle', label: 'Permitir devolución de estación', afecta: 'produccion', microcopy: 'Permite regresar una unidad a una estación anterior. Supervisión puede hacerlo siempre.', aplica: 'Lo aplica el servidor al regresar una unidad.' },
          { id: 'mostrar_entregadas', type: 'toggle', label: 'Mostrar entregadas en el tablero', afecta: 'produccion', microcopy: 'Las órdenes entregadas siguen visibles en el tablero.', aplica: 'Lo aplica el tablero de Producción: las UP entregadas (últimos 30 días) quedan al final de su estación, solo para consulta.' },
          { id: 'medir_tiempo_estacion', type: 'toggle', label: 'Medir tiempo por estación', afecta: 'produccion', microcopy: 'Mide cuánto tiempo pasa cada unidad en cada estación.', pendiente: 'No cambia nada todavía: los tiempos por estación se registran siempre con los eventos de entrada, inicio y salida.' },
        ],
      },
      {
        id: 'plazos', kind: 'ambito', scope: 'produccion.plazos', fuentes: ['lineas'], title: 'Plazos sugeridos de compromiso',
        description: 'Base para sugerir la fecha compromiso; quien revisa la orden la confirma.',
        fields: [
          { id: 'dias_por_linea', type: 'registro', label: 'Días por línea de producción', keyLabel: 'Línea', keyPattern: ESTACION, keyOptions: opcionesLineasYOtros, keyHint: 'Líneas de producción (se administran en «Líneas de producción»). «Otras líneas» se usa para las que no tienen días propios.', value: { type: 'int', min: 1, max: 120, sufijo: 'días' }, aplica: 'El servidor sugiere la fecha compromiso con estos días.' },
          {
            id: 'factor_prioridad', type: 'grupo', label: 'Factor por prioridad', microcopy: 'Multiplica los días de la línea según la prioridad de la orden.',
            fields: [['normal', 'Normal'], ['alta', 'Alta'], ['urgente', 'Urgente']].map(([id, label]) => ({ id, type: 'decimal', label, min: 0.1, max: 2, step: 0.05, prefijo: '×' })),
          },
          { id: 'umbral_riesgo_horas', type: 'decimal', label: 'Umbral de riesgo (horas)', min: 0, max: 240, step: 0.5, microcopy: 'Horas restantes por debajo de las cuales una orden se marca en riesgo.' },
          { id: 'umbral_incumplimiento_horas', type: 'decimal', label: 'Umbral de incumplimiento (horas)', min: 0, max: 240, step: 0.5, microcopy: 'Horas restantes por debajo de las cuales se considera que no se cumplirá.' },
          { id: 'jornada_horas', type: 'decimal', label: 'Jornada laboral (horas por día)', min: 1, max: 24, step: 0.5 },
          { id: 'dias_habiles_semana', type: 'int', label: 'Días hábiles por semana', min: 1, max: 7 },
        ],
      },
      {
        id: 'capacidad', kind: 'ambito', scope: 'produccion.capacidad', fuentes: ['estaciones'], title: 'Capacidad y estándares por estación',
        description: 'Capacidad diaria, tiempos estándar y personal por estación (base de los indicadores de Producción).',
        fields: [
          {
            id: 'estaciones', type: 'registro', label: 'Estaciones', keyLabel: 'Estación', keyPattern: ESTACION, keyOptions: opcionesEstaciones, keyHint: 'Estaciones del laboratorio (se administran en «Estaciones del flujo productivo»).',
            value: {
              type: 'grupo', fields: [
                { id: 'capacidad_dia', type: 'int', label: 'Capacidad por día', min: 0, max: 10000 },
                { id: 'minutos_estandar', type: 'int', label: 'Minutos estándar', min: 0, max: 10000 },
                { id: 'espera_base_horas', type: 'decimal', label: 'Espera base (h)', min: 0, max: 1000, step: 0.1 },
                { id: 'personal', type: 'int', label: 'Personal', min: 0, max: 1000 },
                { id: 'turno', type: 'text', label: 'Turno', max: 60, required: true },
              ],
            },
          },
        ],
      },
      {
        id: 'restricciones', kind: 'ambito', scope: 'produccion.restricciones', title: 'Restricción y saturación',
        description: 'Pesos del índice de restricción, umbrales de saturación y meta de entregas a tiempo.',
        fields: [
          { id: 'pesos', type: 'grupo', label: 'Pesos del índice de restricción (%)', fields: [['utilizacion', 'Utilización'], ['espera', 'Espera'], ['wip', 'Trabajo en proceso'], ['riesgo', 'Riesgo']].map(([id, label]) => ({ id, type: 'decimal', label, min: 0, max: 100, step: 1 })) },
          { id: 'saturacion', type: 'grupo', label: 'Umbrales de saturación (%)', fields: [['normal', 'Normal'], ['alta', 'Alta'], ['saturada', 'Saturada']].map(([id, label]) => ({ id, type: 'int', label, min: 0, max: 1000 })) },
          { id: 'meta_otd', type: 'decimal', label: 'Meta de entregas a tiempo (%)', min: 0, max: 100, step: 0.5 },
        ],
      },
      {
        id: 'costos', kind: 'ambito', scope: 'produccion.costos', title: 'Costos de referencia del flujo',
        description: 'Estimaciones operativas para el costo de demora, de espera, de retrabajo y de la restricción (no es contabilidad). Pesos MXN.',
        fields: [
          { id: 'costo_demora_up_dia', type: 'decimal', label: 'Costo de demora por UP y día', min: 0, max: 10000000, prefijo: '$', aplica: 'Lo usan los indicadores de Producción (costo de demora).' },
          { id: 'costo_hora_espera_wip', type: 'decimal', label: 'Costo por hora de espera del trabajo en proceso', min: 0, max: 10000000, prefijo: '$' },
          { id: 'margen_promedio_up', type: 'decimal', label: 'Margen promedio por UP', min: 0, max: 10000000, prefijo: '$' },
          { id: 'costo_retrabajo_up', type: 'decimal', label: 'Costo de retrabajo por UP', min: 0, max: 10000000, prefijo: '$' },
          { id: 'costo_hora_restriccion', type: 'decimal', label: 'Costo por hora de la restricción', min: 0, max: 10000000, prefijo: '$' },
        ],
      },
      {
        id: 'acciones-restriccion', kind: 'ambito', scope: 'produccion.acciones_restriccion', fuentes: ['estaciones'], title: 'Acciones sugeridas por restricción',
        description: 'Qué proponer cuando una estación es la restricción (elevar, explotar o subordinar). El sistema solo las sugiere; no las ejecuta.',
        fields: [
          {
            id: 'estaciones', type: 'registro', label: 'Acciones por estación', keyLabel: 'Estación', keyPattern: ESTACION, keyOptions: opcionesEstaciones,
            aplica: 'Las muestra Producción cuando la estación es la restricción.',
            value: {
              type: 'lista', agregar: 'Agregar acción', max: 10, vacio: 'Sin acciones para esta estación.', etiquetaFila: (f) => f.accion,
              fields: [
                { id: 'accion', type: 'text', label: 'Acción', max: 200, required: true },
                { id: 'tipo', type: 'select', label: 'Tipo', options: opciones([['elevar', 'Elevar'], ['explotar', 'Explotar'], ['subordinar', 'Subordinar']]) },
                { id: 'esfuerzo', type: 'select', label: 'Esfuerzo', options: opciones([['bajo', 'Bajo'], ['medio', 'Medio'], ['alto', 'Alto']]) },
                { id: 'impacto', type: 'text', label: 'Impacto estimado', max: 120, nullable: true },
              ],
            },
          },
        ],
      },
      { id: 'motivos-consumo-adicional', kind: 'catalogo', catalogKey: 'motivos_consumo_adicional', title: 'Motivos de consumo superior a lo estimado',
        datosLaboratorio: { texto: 'Los motivos reales por los que se consume más de lo estimado los define el laboratorio.', mientras: 'no se puede registrar un consumo superior a lo estimado, porque exige un motivo de este catálogo.' },
        description: 'Se eligen al registrar un consumo que supera lo estimado por la receta (D20).' },
      { id: 'causas-retorno', datosLaboratorio: { texto: 'Las causas por las que una unidad regresa de estación las define el laboratorio.', mientras: 'la lista queda vacía y no se puede indicar la causa de un regreso.' }, kind: 'catalogo', catalogKey: 'causas_retorno', title: 'Causas de regreso de estación', description: 'Motivos que se registran al regresar una unidad a una estación anterior.' },
    ],
  },
  {
    id: 'nomina-destajo', label: 'Nómina por destajo', icon: 'Coins',
    description: 'Tarifas, reglas y ajustes del pago por destajo. Producción genera la evidencia; quien tiene «Pagos y costos» aprueba y paga el resultado.',
    sections: [
      {
        id: 'tarifas-destajo', kind: 'ambito', scope: 'destajo.tarifas', fuentes: ['destajo'], title: 'Tarifas por destajo',
        description: 'Tarifa por unidad (pieza) según estación y línea, con excepción opcional por nodo de ruta. Pesos MXN.',
        nota: 'La tarifa de colaborador es de referencia: mientras el reparto entre colaboradores sea por porcentaje (decisión pendiente) no interviene en el cálculo.',
        fields: [
          VIGENTE_DESDE,
          {
            id: 'tarifas', type: 'lista', label: 'Tarifas por estación', agregar: 'Agregar tarifa', max: 600, vacio: 'Sin tarifas para esta línea.',
            tabs: { campo: 'linea', etiqueta: 'Líneas de producción', opciones: lineasDeTarifas },
            unico: (t) => `${t.estacion}|${t.linea}|${t.nodo ?? ''}`, unicoMensaje: 'Tarifa repetida para la misma estación, línea y nodo.',
            etiquetaFila: (f, ctx) => etiquetaDe(ctx.catalogos?.estaciones, f.estacion) || f.estacion || null,
            aplica: 'Sin tarifa vigente para una participación, el cálculo la marca como incidencia (nunca tarifa cero).',
            fields: [
              { id: 'estacion', type: 'select', label: 'Estación', options: opcionesEstaciones },
              { id: 'linea', type: 'select', label: 'Línea', options: opcionesLineas },
              { id: 'nodo', type: 'select', label: 'Nodo de ruta', nullable: true, nullLabel: 'Toda la estación', options: nodosDeFila },
              { id: 'responsable', type: 'texto-num', label: 'Responsable ($/ud)', ...FORMATO.dinero },
              { id: 'colaborador', type: 'texto-num', label: 'Colaborador ($/ud)', nullable: true, nullLabel: 'Sin tarifa', ...FORMATO.dinero },
            ],
          },
        ],
      },
      {
        id: 'reglas-especialidad', kind: 'ambito', scope: 'destajo.reglas_especialidad', fuentes: ['destajo'], title: 'Reglas por especialidad',
        description: 'Multiplicadores de complejidad sobre la tarifa base y porcentaje predeterminado de colaborador, generales y por línea.',
        fields: [
          VIGENTE_DESDE,
          { id: 'complejidad_por_defecto', type: 'select', label: 'Complejidad cuando no se indica', options: COMPLEJIDADES, microcopy: 'Se usa si la participación no registra la complejidad del caso.' },
          { id: 'multiplicadores', type: 'grupo', label: 'Multiplicadores de complejidad', microcopy: 'Se aplican sobre la tarifa base según el nivel del caso.', fields: COMPLEJIDADES.map((o) => ({ id: o.value, type: 'texto-num', label: o.label, ...FORMATO.factor })) },
          { id: 'porcentaje_colaborador_default', type: 'texto-num', label: 'Porcentaje predeterminado de colaborador', microcopy: '% del pago de la estación que recibe un colaborador sin porcentaje explícito.', ...FORMATO.porcentaje, aplica: 'Lo propone el servidor al registrar una participación con colaboradores.' },
          {
            id: 'por_linea', type: 'registro', label: 'Ajustes por línea (opcionales)', keyLabel: 'Línea', keyPattern: ESTACION, keyOptions: opcionesLineas, vacio: 'Todas las líneas usan los valores generales.',
            microcopy: 'Solo si una línea necesita multiplicadores o porcentaje propios; lo no definido usa el valor general.',
            value: {
              type: 'grupo', fields: [
                { id: 'multiplicadores', type: 'grupo', label: 'Multiplicadores propios', opcional: true, fields: COMPLEJIDADES.map((o) => ({ id: o.value, type: 'texto-num', label: o.label, ...FORMATO.factor })) },
                { id: 'porcentaje_colaborador_default', type: 'texto-num', label: '% de colaborador propio', opcional: true, ...FORMATO.porcentaje },
              ],
            },
          },
        ],
      },
      {
        id: 'reglas-estacion', kind: 'ambito', scope: 'destajo.reglas_estacion', title: 'Reglas por estación',
        description: 'Qué hace pagable una participación y cómo se redondea cada línea de pago.',
        fields: [
          VIGENTE_DESDE,
          { id: 'evidencia', type: 'select', label: 'Evidencia para pagar', options: opciones([['ninguna', 'No se exige'], ['declarada', 'Declarada o con archivo'], ['archivo', 'Archivo adjunto obligatorio']]), aplica: 'Sin la evidencia exigida, la participación queda excluida del cálculo.' },
          { id: 'pagar_parcial', type: 'toggle', label: 'Pagar estaciones con completitud parcial', afecta: 'finanzas', microcopy: 'Si se activa, una participación parcial se paga por las unidades hechas que se registren; sin unidades no se paga. Si no, solo se paga el trabajo completo.', aplica: 'Lo aplica el cálculo de destajo.' },
          { id: 'redondeo', type: 'select', label: 'Redondeo del pago por estación', afecta: 'finanzas', options: opciones([['centavo', 'Al centavo'], ['entero', 'Peso entero'], ['decena', 'Decena']]), microcopy: 'El importe a pagar siempre va en centavos.', aplica: 'Lo aplica el cálculo a cada línea de pago.' },
          { id: 'tiempo_como_trabajo', type: 'const', valor: false, danger: true, label: 'Considerar tiempo como trabajo pagable', afecta: 'produccion', constHint: 'Decisión pendiente: no puede activarse.', microcopy: 'El pago por minuto es una decisión pendiente y no puede activarse: el tiempo de espera nunca es trabajo pagable.' },
        ],
      },
      {
        id: 'reglas-empleado', kind: 'ambito', scope: 'destajo.reglas_empleado', fuentes: ['destajo'], title: 'Reglas por empleado / rol',
        description: 'Dónde puede ser responsable cada persona y su complejidad habitual. No es un permiso de acceso al panel.',
        fields: [
          { id: 'aplicacion', type: 'select', label: 'Si alguien queda fuera de su regla', options: opciones([['advertir', 'Advertir al registrar'], ['bloquear', 'Bloquear el registro']]), aplica: 'Lo aplica el servidor al registrar o corregir una participación.' },
          {
            id: 'reglas', type: 'lista', label: 'Asignaciones', agregar: 'Nueva asignación', layout: 'tarjetas', max: 500, vacio: 'Sin asignaciones.',
            unico: (r) => r.staff_id, unicoMensaje: 'Una regla por persona.',
            etiquetaFila: (f, ctx) => ctx.catalogos?.personal?.find((p) => p.id === f.staff_id)?.display_name || null,
            fields: [
              { id: 'staff_id', type: 'select', label: 'Persona', options: opcionesPersonal },
              { id: 'rol', type: 'select', label: 'Rol de destajo', options: opciones([['responsable', 'Responsable'], ['colaborador', 'Colaborador']]) },
              { id: 'complejidad_base', type: 'select', label: 'Complejidad base', nullable: true, nullLabel: 'Sin complejidad base', options: COMPLEJIDADES },
              { id: 'estaciones', type: 'multi', label: 'Estaciones donde puede ser responsable', max: 30, options: opcionesEstaciones },
            ],
          },
        ],
      },
      {
        id: 'ajustes-destajo', kind: 'ambito', scope: 'destajo.ajustes', title: 'Bonos y penalizaciones',
        description: 'Porcentajes sobre el monto de cada línea de pago cuando se cumple una condición registrada. Finanzas los respeta al aprobar.',
        nota: 'Las condiciones son hechos registrados (prioridad de la orden o marcas de la participación). Su imputación automática desde Calidad está pendiente.',
        fields: [
          VIGENTE_DESDE,
          {
            id: 'reglas', type: 'lista', label: 'Reglas', agregar: 'Agregar regla', layout: 'tarjetas', max: 50, vacio: 'Sin reglas.',
            unico: (r) => r.codigo, unicoMensaje: 'Código de regla repetido.', nuevo: { activo: true },
            etiquetaFila: (f) => f.etiqueta || f.codigo || null,
            fields: [
              { id: 'codigo', type: 'text', label: 'Clave', max: 41, required: true, pattern: /^[a-z][a-z0-9-]{1,40}$/, patternHint: 'Minúsculas, números y guiones (2 a 41).' },
              { id: 'etiqueta', type: 'text', label: 'Nombre', max: 120, required: true },
              { id: 'tipo', type: 'select', label: 'Tipo', options: opciones([['bono', 'Bono'], ['penalizacion', 'Penalización']]) },
              { id: 'condicion', type: 'select', label: 'Condición', options: opciones([['prioridad_urgente', 'Orden urgente'], ['prioridad_alta', 'Orden de prioridad alta'], ['marca_bono_calidad', 'Marca de bono de calidad'], ['marca_penalizacion_retrabajo', 'Marca de retrabajo imputable'], ['marca_penalizacion_nc', 'Marca de no conformidad imputable'], ['repeticion', 'Reproceso de estación']]) },
              { id: 'porcentaje', type: 'texto-num', label: 'Porcentaje', ...FORMATO.porcentaje },
              { id: 'aplica_a', type: 'select', label: 'Aplica a', options: opciones([['todos', 'Todos'], ['responsable', 'Responsable'], ['colaboradores', 'Colaboradores']]) },
              { id: 'activo', type: 'toggle', label: 'Activa' },
              { id: 'descripcion', type: 'text', label: 'Descripción', max: 300, nullable: true, ancho: true },
            ],
          },
        ],
      },
      {
        id: 'politica-nomina', kind: 'ambito', scope: 'nomina.politica', title: 'Política de nómina productiva',
        description: 'Separación de funciones y métodos con que se registra un pago de nómina (sin banco en este entorno).',
        // AUD-23 (David, 2026-10-06): apagar una regla de cuatro ojos exige el permiso propio «Política de nómina»; el servidor dice en
        // `apagar_exige` qué reglas y si la sesión lo tiene, y la sección impide apagarlas sin él (Ambitos.jsx). AUD-32 (2026-10-07):
        // también «Quien calcula no aprueba», que no tiene valor de fábrica (sin `inicial`: el laboratorio la elige). AUD-46 (2026-10-07):
        // apagada, aprobar lo que uno mismo calculó deja la excepción en la auditoría y Nómina productiva la lista con las demás.
        nota: 'Las reglas de cuatro ojos vienen encendidas. Apagar una, o «Quien calcula no aprueba», exige el permiso «Política de nómina», que de fábrica no tiene ningún rol que ajuste, apruebe o pague (lo asigna Administración), y el motivo del cambio al guardar: queda en la bitácora, Nómina productiva muestra las apagadas (quién, cuándo y por qué) y cada operación que se apoye en una de ellas apagada lo deja escrito. Encenderlas no exige ese permiso.',
        fields: [
          { id: 'separar_calculo_y_aprobacion', type: 'toggle', label: 'Quien calcula no aprueba', afecta: 'finanzas',
            microcopy: 'Apagada, quien calculó o envió a revisión el periodo también lo aprueba, y la auditoría lo deja escrito como excepción.',
            aplica: 'Lo aplica el servidor al aprobar un periodo.' },
          { id: 'separar_aprobacion_y_pago', type: 'toggle', label: 'Quien aprueba no paga', afecta: 'finanzas', inicial: true, aplica: 'Lo aplica el servidor al registrar pagos.' },
          { id: 'prohibir_autoajuste', type: 'toggle', label: 'Nadie registra un ajuste a su propia ficha', afecta: 'finanzas', inicial: true, aplica: 'Lo aplica el servidor al registrar un ajuste.' },
          { id: 'separar_ajuste_y_aprobacion', type: 'toggle', label: 'Quien registró ajustes del periodo no lo aprueba', afecta: 'finanzas', inicial: true, aplica: 'Lo aplica el servidor al aprobar un periodo.' },
          { id: 'separar_pago_y_reverso', type: 'toggle', label: 'Quien registró un pago no lo reversa', afecta: 'finanzas', inicial: true, aplica: 'Lo aplica el servidor al reversar un pago.' },
          // AUD-29 a AUD-31 (David, 2026-10-07): la solicitud también se rechaza con motivo, no la autoriza quien tiene ajustes en su
          // propia ficha y, al pedirla, se avisa a quienes aprueban la nómina.
          { id: 'separar_cancelacion_con_ajustes', type: 'toggle', label: 'Cancelar un periodo con ajustes de otra persona (o en la ficha propia) lo autoriza otra persona', afecta: 'finanzas', inicial: true,
            microcopy: 'Quien cancela deja una solicitud y el periodo queda en pausa hasta que otra persona la autorice o la rechace con motivo, o quien la pidió la retire. No la autoriza quien tiene ajustes en su propia ficha en ese periodo. Al pedirla se avisa a quienes pueden aprobar la nómina y, al cancelarse, a quien registró los ajustes.',
            aplica: 'Lo aplica el servidor al cancelar un periodo abierto.' },
          { id: 'metodos_pago', type: 'multi', label: 'Métodos de pago admitidos', min: 1, max: 2, options: opciones([['transferencia', 'Transferencia'], ['efectivo', 'Efectivo']]), aplica: 'Lo aplica el servidor al registrar pagos.' },
        ],
      },
    ],
  },
  {
    id: 'calidad', label: 'Calidad y checklist', icon: 'ShieldCheck',
    description: 'Checklist de inspección, no conformidades y retrabajos.',
    sections: [
      { id: 'checklist', datosLaboratorio: { texto: 'Los puntos de la inspección final los define el laboratorio.', mientras: 'la inspección final no tiene puntos que verificar.' }, kind: 'vista', view: 'checklist', leer: LEER_CALIDAD, title: 'Checklist de inspección final', description: 'Puntos que se verifican antes de liberar una unidad. Cada cambio publica una versión nueva.' },
      {
        id: 'no-conformidades', kind: 'ambito', scope: 'calidad.no_conformidades', title: 'No conformidades y retrabajos',
        description: 'Reglas de registro.',
        fields: [
          { id: 'exigir_causa', type: 'toggle', label: 'Causa obligatoria al registrar no conformidad', afecta: 'produccion', microcopy: 'Pide una categoría al abrir una no conformidad.', aplica: 'Lo aplica el servidor al registrar la no conformidad.' },
          { id: 'retrabajo_regresa_a_estacion', type: 'toggle', label: 'Devolver a estación específica al retrabajar', afecta: 'produccion', microcopy: 'El retrabajo regresa la unidad a una estación definida.', pendiente: 'Registrado; el retrabajo todavía no lo aplica.' },
          { id: 'materiales_incompletos', type: 'select', label: 'Materiales incompletos al inspeccionar', options: opciones([['advertir', 'Advertir'], ['bloquear', 'Bloquear la inspección']]), microcopy: 'Qué hacer si la trazabilidad de materiales de la unidad está incompleta.', aplica: 'Lo aplica el servidor al inspeccionar.' },
        ],
      },
      { id: 'categorias-nc', datosLaboratorio: { texto: 'Las categorías de no conformidad las define el laboratorio.', mientras: 'la lista queda vacía y las no conformidades no se pueden clasificar.' }, kind: 'catalogo', catalogKey: 'categorias_nc', title: 'Categorías de no conformidad', description: 'Clasificación disponible al registrar una no conformidad.' },
      {
        id: 'requisitos-tecnicos', kind: 'ambito', scope: 'calidad.requisitos_tecnicos', fuentes: ['inventario'], title: 'Requisitos técnicos de material',
        datosLaboratorio: { texto: 'Los requisitos técnicos de cada material (un mínimo por pieza o una condición, por artículo o familia) los define el laboratorio.', mientras: 'ninguna línea exige un mínimo técnico al aceptar una diferencia de consumo.' },
        description: 'Cantidades mínimas o condiciones obligatorias de un material, por artículo o familia (y, para un mínimo, por producto).',
        nota: 'Decisión D20 de David (2026-10-04): la receta estimada no es un mínimo obligatorio; solo lo es lo que se registra aquí. Aceptar una diferencia de material no omite un requisito: un mínimo no se cierra por debajo y toda línea con requisito pasa por la revisión técnica. Sin requisitos registrados, ninguno aplica.',
        fields: [
          {
            id: 'requisitos', type: 'lista', label: 'Requisitos', agregar: 'Agregar requisito', layout: 'tarjetas', max: 200, vacio: 'Sin requisitos técnicos registrados.',
            unico: (r) => r.codigo, unicoMensaje: 'Ya hay un requisito con ese código.',
            nuevo: { tipo: 'condicion' },
            etiquetaFila: (f) => f.codigo || null,
            fields: [
              { id: 'codigo', type: 'text', label: 'Código', max: 40, required: true, pattern: /^[a-z0-9][a-z0-9_.-]{0,39}$/, patternHint: 'Minúsculas, números, punto, guion o guion bajo.' },
              { id: 'categoria', type: 'select', label: 'Familia (categoría)', nullable: true, nullLabel: 'Ninguna (requisito de un artículo)', options: opcionesCategoriasInventario },
              { id: 'articulo', type: 'select', label: 'Artículo', nullable: true, nullLabel: 'Ninguno (requisito de la familia)', options: opcionesArticulos },
              { id: 'producto', type: 'select', label: 'Producto', nullable: true, nullLabel: 'Todos los productos', options: opcionesProductos,
                microcopy: 'Un mínimo se define para un producto: se multiplica por la cantidad del trabajo.' },
              { id: 'tipo', type: 'select', label: 'Tipo', options: opciones([['condicion', 'Condición obligatoria (la confirma la revisión técnica)'], ['minimo', 'Cantidad mínima por unidad del producto']]) },
              { id: 'minimo_por_unidad', type: 'texto-num', label: 'Mínimo por unidad', nullable: true, ...CANTIDAD },
              { id: 'descripcion', type: 'text', label: 'Requisito', max: 500, required: true, ancho: true },
              { id: 'referencia', type: 'text', label: 'Referencia (documento, norma)', max: 200, nullable: true },
            ],
            validarFila: (f) => ((f.categoria ? 1 : 0) + (f.articulo ? 1 : 0) !== 1 ? 'Elija una familia o un artículo (uno de los dos).'
              : f.tipo === 'minimo' && (!f.producto || !f.minimo_por_unidad) ? 'Un mínimo lleva producto y cantidad por unidad.'
                : f.tipo !== 'minimo' && f.minimo_por_unidad ? 'Solo un mínimo lleva cantidad por unidad.' : null),
          },
        ],
      },
    ],
  },
  {
    id: 'inventarios', label: 'Inventarios y almacenes', icon: 'Warehouse',
    description: 'Almacenes y ubicaciones, catálogos y políticas de costeo, caducidad, reorden, conteos y compras.',
    sections: [
      { id: 'almacenes', kind: 'vista', view: 'almacenes', leer: LEER_INVENTARIO, title: 'Almacenes y ubicaciones', description: 'Dónde se guardan los materiales: cada almacén con su tipo y sede, y sus ubicaciones internas.',
        datosLaboratorio: { texto: 'El almacén de cuarentena (el área física donde queda el material en evaluación) y sus ubicaciones los define el laboratorio.', mientras: 'lo devuelto que requiere evaluación no tiene un almacén de cuarentena donde quedar retenido.' },
      },
      {
        id: 'costeo', kind: 'ambito', scope: 'inventario.costeo', title: 'Método de costeo',
        description: 'Cómo se valúa el inventario. Solo lo consultan quienes ven costos.',
        // D11 (David, 2026-10-04): el laboratorio elige el método; la nota lo explica antes de que empiecen a capturar.
        nota: [
          'Elige el método antes de empezar a capturar. El valor inicial es promedio ponderado.',
          'Promedio ponderado: cada artículo tiene un solo costo promedio para todos los almacenes. Cada entrada con costo lo recalcula: (existencia × promedio + cantidad que entra × su costo) ÷ (existencia + cantidad que entra). Lo que sale toma el promedio de ese momento. Ejemplo: hay 10 discos a $1,000 y entran 10 a $1,200; el promedio queda en $1,100.',
          'Costo estándar: cada artículo se valúa a su costo de referencia, sin importar lo que se pagó.',
          'Identificado por lote: cada lote conserva el costo de su compra; si no lo tiene, el de referencia.',
          'En los tres métodos, el costo de cada movimiento queda fijo al registrarse y lo desconocido nunca vale cero.',
          'Cambiar de método después de capturar vuelve a presentar existencias, consumos y márgenes con el método nuevo: cambian las cifras ya informadas.',
        ],
        fields: [
          { id: 'metodo', type: 'select', label: 'Método de valuación', afecta: 'inventarios', inicial: 'promedio_ponderado', options: opciones([['estandar', 'Costo estándar'], ['promedio_ponderado', 'Promedio ponderado'], ['identificado_por_lote', 'Identificado por lote']]), aplica: 'Lo usa Inventarios al presentar costos (solo a quien puede verlos).' },
          { id: 'moneda', type: 'const', valor: 'MXN', label: 'Moneda', constHint: 'Fija: pesos mexicanos.', microcopy: 'El inventario se valúa en pesos mexicanos.' },
        ],
      },
      {
        id: 'caducidad', kind: 'ambito', scope: 'inventario.caducidad', fuentes: ['inventario'], title: 'Caducidad de lotes',
        datosLaboratorio: { texto: 'Qué categorías de artículos no caducan lo decide el laboratorio.', mientras: 'toda recepción exige fecha de caducidad.' },
        description: 'Cuándo un lote se considera por caducar y cuándo es crítico (días antes del vencimiento, con la fecha del laboratorio).',
        nota: 'El control por lotes y caducidades es obligatorio en la recepción y las existencias nunca pueden ser negativas: no son ajustes configurables.',
        fields: [
          { id: 'ventana_dias', type: 'int', label: 'Ventana «por caducar» (días)', min: 1, max: 730, afecta: 'inventarios', microcopy: 'Lotes con existencia que vencen dentro de estos días se marcan por caducar.', aplica: 'Lo aplica Inventarios en existencias, lotes y caducidades.' },
          { id: 'umbral_critico_dias', type: 'int', label: 'Umbral crítico (días)', min: 0, max: 365, microcopy: 'Días antes del vencimiento desde los que el lote es crítico. No puede superar la ventana.',
            validar: (p) => (Number.isInteger(p.ventana_dias) && Number.isInteger(p.umbral_critico_dias) && p.umbral_critico_dias > p.ventana_dias ? 'No puede superar la ventana «por caducar».' : null) },
          // D18 (David, 2026-10-04): «no caduca» explícito por categoría, distinto de «sin dato».
          { id: 'categorias_sin_caducidad', type: 'multi', label: 'Categorías que no caducan', max: 100, options: opcionesCategoriasInventario, afecta: 'inventarios',
            microcopy: 'Sus lotes pueden recibirse sin fecha y quedan «no caduca». Las demás categorías siguen exigiendo la fecha de caducidad.',
            aplica: 'Lo aplica el servidor al recibir un lote nuevo (recepción general, contra OC y carga inicial).' },
        ],
      },
      {
        id: 'reservas-sin-avance', kind: 'ambito', scope: 'inventario.reservas', title: 'Órdenes sin avance con material reservado',
        datosLaboratorio: { texto: 'Cuántos días sin avance hacen sospechar que una orden se abandonó lo decide el laboratorio.',
          mientras: 'no se detectan órdenes sin avance: la lista queda vacía y no hay avisos.' },
        description: 'Plazo para detectar las órdenes aprobadas que conservan material reservado y llevan días sin avanzar.',
        nota: 'Nada se libera solo: la orden se lista y se avisa a quien puede cancelarla. Cancelar libera sus reservas y avisa a Almacén.',
        fields: [
          { id: 'dias_sin_avance', type: 'int', label: 'Días sin avance', min: 1, max: 365, afecta: 'inventarios',
            microcopy: 'Una orden aprobada con reservas abiertas que pase estos días sin avanzar aparece en «Órdenes sin avance».',
            aplica: 'Lo aplican la lista de órdenes sin avance y su evaluación de avisos.' },
        ],
      },
      {
        id: 'reorden', kind: 'ambito', scope: 'inventario.reorden', title: 'Reorden',
        description: 'Cobertura por consumo y nivel crítico respecto del punto de reorden de cada artículo.',
        fields: [
          { id: 'dias_historial_consumo', type: 'int', label: 'Historial de consumo (días)', min: 1, max: 365, microcopy: 'Días de consumo con los que se calcula la cobertura (días de existencia).', aplica: 'Lo aplica Inventarios en el abastecimiento.' },
          { id: 'critico_pct_minimo', type: 'decimal', label: 'Crítico al (%) del mínimo', min: 0, max: 100, step: 1, sufijo: '%', microcopy: 'Una existencia libre igual o menor a este porcentaje del mínimo se marca crítica.', aplica: 'Lo aplican el abastecimiento y el aviso de reorden.' },
          { id: 'aviso-reorden', type: 'info', label: 'Aviso de reorden', valor: () => 'Se activa o desactiva en Notificaciones → «Material bajo reorden».' },
        ],
      },
      {
        id: 'conteos', kind: 'ambito', scope: 'inventario.conteos', title: 'Conteos cíclicos',
        description: 'Aprobación de diferencias, separación de funciones, tolerancia y conteo ciego.',
        // AUD-09 (David, 2026-10-06; H-42): la política la edita solo quien tiene «Política de conteos» (inventario.politica_conteos,
        // migración 074), fuera de Almacén; quien no lo tiene la ve en solo lectura (puede_editar del servidor). «Aprueba otra
        // persona» viene encendida; apagarla pide el motivo del cambio y queda en la bitácora.
        nota: 'La frecuencia no es un ajuste: cada conteo se crea en Inventarios cuando se necesita. La política la edita solo quien tiene el permiso «Política de conteos», que de fábrica no tiene Almacén (lo asigna Administración). «Quien aprueba no puede haber contado» viene encendida: apágala solo si el laboratorio no tiene otra persona que apruebe; el motivo del cambio queda en la bitácora y cada aprobación de un conteo propio queda escrita como excepción.',
        fields: [
          { id: 'requiere_aprobacion', type: 'toggle', label: 'Aprobar diferencias fuera de tolerancia', afecta: 'inventarios', microcopy: 'Si se activa, un conteo con diferencias fuera de tolerancia queda en revisión hasta aprobarse; si no, se ajusta al enviarlo.', aplica: 'Lo aplica Inventarios al enviar el conteo.' },
          { id: 'aprobador_distinto', type: 'toggle', label: 'Quien aprueba no puede haber contado', inicial: true, microcopy: 'Separación de funciones en la aprobación del conteo: quien contó o envió el conteo no aprueba su ajuste. Viene encendida.', aplica: 'Lo aplica Inventarios al decidir el conteo.' },
          { id: 'tolerancia_pct', type: 'decimal', label: 'Tolerancia (%)', min: 0, max: 100, step: 0.5, sufijo: '%', microcopy: 'Las diferencias dentro de esta tolerancia se ajustan sin revisión.' },
          { id: 'conteo_ciego', type: 'toggle', label: 'Conteo ciego', microcopy: 'Quien cuenta no ve la existencia esperada. Se fija al crear cada conteo.' },
        ],
      },
      {
        id: 'compras', kind: 'ambito', scope: 'inventario.compras', title: 'Compras',
        description: 'Aprobación de solicitudes y tolerancia de recepción contra la orden de compra.',
        fields: [
          { id: 'requiere_aprobacion', type: 'toggle', label: 'Aprobar solicitudes de compra', afecta: 'inventarios', microcopy: 'Con la cotización elegida, la solicitud queda en aprobación; si no se exige, queda aprobada.', aplica: 'Lo aplica Inventarios al seleccionar la cotización.' },
          // AUD-93 (David, 2026-10-08): la explicación dice que la regla también vale para la orden de compra (AUD-62); sin cambio de comportamiento.
          { id: 'aprobador_distinto', type: 'toggle', label: 'Quien aprueba no puede haber solicitado', microcopy: 'También vale para la orden de compra: quien la creó o la modificó no la aprueba, y quien no puede aprobar no recibe el aviso «por aprobar».', aplica: 'Lo aplica Inventarios al aprobar.' },
          { id: 'tolerancia_recepcion_pct', type: 'decimal', label: 'Tolerancia de sobre-recepción (%)', min: 0, max: 100, step: 0.5, sufijo: '%', microcopy: 'Recibir más de lo pedido en la orden de compra, por encima de esta tolerancia, se rechaza.', aplica: 'Lo aplica Inventarios al recibir.' },
        ],
      },
      {
        id: 'reutilizacion', kind: 'ambito', scope: 'inventario.reutilizacion', fuentes: ['inventario'], title: 'Reutilización de material entregado o devuelto',
        datosLaboratorio: { texto: 'Los criterios para conservar o liberar material entregado o devuelto, y su método de medición, los define el laboratorio por familia o por artículo.', mientras: 'Calidad evalúa cada caso a mano y lo devuelto entra a cuarentena.' },
        description: 'Criterios por familia (categoría) o por artículo para conservar material entregado al corregir una orden y para liberar lo devuelto.',
        nota: 'Política aprobada por David (2026-10-04). Sin criterio para un material, Calidad lo evalúa manualmente (resultado y justificación obligatorios) y lo devuelto entra a cuarentena. El sistema nunca decide la aptitud.',
        fields: [
          {
            id: 'criterios', type: 'lista', label: 'Criterios', agregar: 'Agregar criterio', layout: 'tarjetas', max: 200, vacio: 'Sin criterios: todo lo devuelto queda retenido.',
            unico: (r) => (r.articulo ? `a:${r.articulo}` : `c:${r.categoria}`), unicoMensaje: 'Ya hay un criterio para esa familia o ese artículo.',
            nuevo: { requiere_evaluacion: true, metodo_medicion: 'conteo' },
            etiquetaFila: (f) => f.articulo || f.categoria || null,
            fields: [
              { id: 'categoria', type: 'select', label: 'Familia (categoría)', nullable: true, nullLabel: 'Ninguna (criterio por artículo)', options: opcionesCategoriasInventario },
              { id: 'articulo', type: 'select', label: 'Artículo', nullable: true, nullLabel: 'Ninguno (criterio de la familia)', options: opcionesArticulos,
                microcopy: 'El criterio del artículo manda sobre el de su familia. Elija una familia o un artículo, no ambos.' },
              { id: 'criterio', type: 'text', label: 'Criterio a verificar', max: 500, required: true, ancho: true },
              { id: 'requiere_evaluacion', type: 'toggle', label: 'Lo devuelto requiere evaluación', microcopy: 'Si se activa, lo devuelto entra retenido a cuarentena hasta que Calidad lo libere.' },
              { id: 'metodo_medicion', type: 'select', label: 'Método de medición', options: opciones([['conteo', 'Conteo'], ['pesaje', 'Pesaje'], ['volumen', 'Volumen'],
                ['no_soportado', 'Aún no soportado: queda «sin cuantificar»']]),
                microcopy: 'Se mide en la unidad de existencia o en la presentación de compra (conversión fija del catálogo). Las piezas fabricadas de un disco no son una medición.' },
            ],
            validarFila: (fila) => ((fila.categoria ? 1 : 0) + (fila.articulo ? 1 : 0) !== 1 ? 'Elija una familia o un artículo (uno de los dos).' : null),
          },
        ],
      },
      { id: 'categorias-inventario', datosLaboratorio: { texto: 'Las categorías de los artículos de inventario las define el laboratorio.', mientras: 'la lista queda vacía y los artículos no se pueden clasificar.' }, kind: 'catalogo', catalogKey: 'categorias_inventario', title: 'Categorías de inventario', description: 'Clasificación de los artículos (consumibles, aleaciones, cerámica…).' },
      { id: 'unidades', datosLaboratorio: { texto: 'Las unidades de medida de existencias, compras y recetas las define el laboratorio.', mientras: 'la lista queda vacía y no se puede elegir una unidad donde se pide.' }, kind: 'catalogo', catalogKey: 'unidades', title: 'Unidades de medida', description: 'Unidades usadas en existencias y movimientos.' },
      { id: 'motivos-merma', kind: 'catalogo', catalogKey: 'motivos_merma', title: 'Motivos de merma', description: 'Causas que se registran al dar de baja material.',
        datosLaboratorio: { texto: 'Los motivos (categorías) de merma los define el laboratorio.', mientras: 'no se puede registrar una merma, porque exige un motivo de este catálogo.' },
      },
    ],
  },
  {
    id: 'equipos', label: 'Equipos y activos', icon: 'Wrench',
    description: 'Mantenimiento preventivo, criticidad y vida útil.',
    sections: [
      {
        id: 'mantenimiento', kind: 'ambito', scope: 'equipos.mantenimiento', title: 'Mantenimiento preventivo',
        description: 'Reglas del plan de mantenimiento, del uso y de las fallas de los equipos.',
        fields: [
          { id: 'recordatorio_activo', type: 'toggle', label: 'Recordatorio previo a mantenimiento', afecta: 'equipos', microcopy: 'Avisa días antes de cada mantenimiento programado. El aviso de «vencido» no depende de este ajuste.', aplica: 'Lo aplica el servidor al calcular las alertas de equipos.' },
          { id: 'dias_recordatorio', type: 'int', label: 'Días de anticipación', min: 0, max: 365, microcopy: 'Cuántos días antes del servicio se marca como «próximo».' },
          { id: 'umbral_uso_aviso_pct', type: 'int', label: 'Aviso de uso al (%) del umbral', min: 1, max: 100, sufijo: '%', microcopy: 'Porcentaje del umbral de uso (horas o ciclos desde el último servicio) que dispara la advertencia; 100 % = umbral alcanzado.', aplica: 'Lo aplica el servidor al registrar uso.' },
          { id: 'exigir_evidencia_cierre', type: 'toggle', label: 'Exigir evidencia al cerrar una orden de mantenimiento', microcopy: 'El cierre exige al menos un archivo adjunto.', aplica: 'Lo aplica el servidor al cerrar la orden.' },
          { id: 'bloquear_en_falla_critica', type: 'toggle', label: 'Bloquear producción en falla crítica', afecta: 'equipos', microcopy: 'Una falla de severidad alta registra además un bloqueo productivo de la estación del equipo.', aplica: 'Lo aplica el servidor al registrar la falla.' },
        ],
      },
      {
        id: 'activos', kind: 'ambito', scope: 'equipos.vida_util', title: 'Vida útil y reposición',
        description: 'Estimación OPERATIVA de reposición de equipos. No es contabilidad: el método de depreciación lo gobierna Finanzas y sigue pendiente de confirmar.',
        fields: [
          { id: 'vida_util_default_anios', type: 'int', label: 'Vida útil por defecto (años)', min: 1, max: 50, microcopy: 'Se usa cuando el equipo no tiene vida útil propia.', aplica: 'Lo usa el cálculo de vida útil de Equipos.' },
          { id: 'umbral_evaluar_pct', type: 'int', label: 'Evaluar reposición al (%) de vida consumida', min: 1, max: 100, sufijo: '%' },
          { id: 'evaluar_con_desgaste_alto', type: 'toggle', label: 'Evaluar también con desgaste alto', microcopy: 'Propone evaluar la reposición si el desgaste registrado es alto, aunque no se alcance el umbral.' },
          { id: 'estimacion_reposicion', type: 'toggle', label: 'Calcular estimación de reposición', afecta: 'equipos', microcopy: 'Muestra el horizonte estimado de reposición en Equipos (sin reservas contables).' },
        ],
      },
      { id: 'tipos-equipo', datosLaboratorio: { texto: 'Los tipos de equipo del laboratorio los define el laboratorio.', mientras: 'la lista queda vacía y los equipos no se pueden clasificar.' }, kind: 'catalogo', catalogKey: 'tipos_equipo', title: 'Tipos de equipo', description: 'Clasificación de los equipos (fresadora, escáner, horno…).' },
    ],
  },
  {
    id: 'logistica', label: 'Logística y entregas', icon: 'Truck',
    description: 'Zonas, rutas, mensajeros y confirmación de entrega.',
    sections: [
      { id: 'zonas', datosLaboratorio: { texto: 'Las zonas de entrega las define el laboratorio.', mientras: 'la lista queda vacía: las rutas y el tránsito estimado no tienen zonas.' }, kind: 'catalogo', catalogKey: 'zonas', title: 'Zonas de entrega', description: 'Agrupaciones geográficas para rutas.' },
      {
        id: 'rutas', kind: 'ambito', scope: 'logistica.despacho', title: 'Rutas y despacho',
        description: 'Consolidación por ruta, capacidad, ventanas de entrega. Los mensajeros se registran en Laboratorio → Personal operativo.',
        fields: [
          { id: 'consolidar_por_ruta', type: 'toggle', label: 'Consolidar entregas por ruta', afecta: 'logistica', microcopy: 'Si se desactiva, un envío solo agrupa unidades de una misma orden.' },
          { id: 'capacidad_bultos_ruta', type: 'int', label: 'Capacidad de bultos por ruta', min: 1, max: 500 },
          { id: 'exceder_capacidad', type: 'select', label: 'Al exceder la capacidad', options: opciones([['bloquear', 'Bloquear'], ['advertir', 'Advertir']]) },
          { id: 'exigir_ubicacion_antes_de_ruta', type: 'toggle', label: 'Exigir ubicación del bulto antes de asignarlo a ruta' },
          { id: 'ventana_preferida', type: 'select', label: 'Ventana de entrega preferida', options: opciones([['am', 'Matutina'], ['pm', 'Vespertina'], ['flex', 'Flexible']]), microcopy: 'Solo sugerencia: la ventana real va por envío.', aplica: 'Lo propone Logística al crear un envío: la primera franja de la mañana (Matutina) o de la tarde (Vespertina); Flexible no sugiere ninguna.' },
          {
            id: 'ventanas', type: 'lista', label: 'Ventanas de entrega', agregar: 'Agregar ventana', min: 1, max: 12, vacio: 'Sin ventanas.',
            unico: (v) => v.id, unicoMensaje: 'Clave de ventana repetida.', validarFila: (v) => (HORA.pattern.test(v.inicio) && HORA.pattern.test(v.fin) && v.inicio >= v.fin ? 'La hora de inicio debe ser anterior a la de fin.' : null),
            etiquetaFila: (f) => f.etiqueta || f.id || null,
            fields: [
              { id: 'id', type: 'text', label: 'Clave', max: 40, required: true, pattern: CODIGO_LOG, patternHint: 'Minúsculas, números, guion o guion bajo.' },
              { id: 'etiqueta', type: 'text', label: 'Nombre', max: 60, required: true },
              { id: 'inicio', type: 'text', label: 'Inicio', required: true, ...HORA },
              { id: 'fin', type: 'text', label: 'Fin', required: true, ...HORA },
            ],
          },
        ],
      },
      {
        id: 'entrega', kind: 'ambito', scope: 'logistica.entrega', title: 'Confirmación de entrega',
        description: 'Qué se exige al entregar en la clínica.',
        fields: [
          { id: 'exigir_evidencia', type: 'toggle', label: 'Confirmar recepción en clínica', afecta: 'logistica', microcopy: 'Además del nombre de quien recibe (siempre obligatorio), exige al menos una foto o firma adjunta.' },
          { id: 'permitir_entrega_parcial', type: 'toggle', label: 'Permitir entrega parcial' },
        ],
      },
      {
        id: 'empaque', kind: 'ambito', scope: 'logistica.empaque', title: 'Receta de empaque',
        description: 'Pasos que se copian a cada bulto nuevo; sellar exige los obligatorios.',
        fields: [
          {
            id: 'receta', type: 'lista', label: 'Pasos', agregar: 'Agregar paso', min: 1, max: 20, vacio: 'Sin pasos.', unico: (p) => p.id, unicoMensaje: 'Clave de paso repetida.',
            etiquetaFila: (f) => f.etiqueta || f.id || null,
            fields: [
              { id: 'id', type: 'text', label: 'Clave', max: 40, required: true, pattern: CODIGO_LOG, patternHint: 'Minúsculas, números, guion o guion bajo.' },
              { id: 'etiqueta', type: 'text', label: 'Paso', max: 120, required: true },
              { id: 'obligatorio', type: 'toggle', label: 'Obligatorio' },
            ],
          },
          { id: 'exigir_numero_sello', type: 'toggle', label: 'Exigir número de sello', microcopy: 'Si no se exige, el número de sello es opcional.' },
        ],
      },
      {
        id: 'alertas-logistica', kind: 'ambito', scope: 'logistica.alertas', title: 'Umbrales de alertas logísticas',
        description: 'Cuándo se avisa de bultos, rutas, efectivo y recolecciones pendientes.',
        fields: [
          { id: 'horas_bulto_sin_ubicar', type: 'decimal', label: 'Bulto sin ubicar (horas)', min: 0.5, max: 720 },
          { id: 'horas_en_ruta_sin_acuse', type: 'decimal', label: 'En ruta sin acuse (horas)', min: 0.5, max: 720 },
          { id: 'horas_efectivo_en_custodia', type: 'decimal', label: 'Efectivo en custodia (horas)', min: 0.5, max: 720 },
          { id: 'horas_riesgo_entrega', type: 'decimal', label: 'Riesgo de entrega (horas antes del compromiso)', min: 0, max: 240 },
          { id: 'dias_recoleccion_sin_vincular', type: 'int', label: 'Recolección sin vincular (días)', min: 1, max: 60 },
        ],
      },
      {
        id: 'transito', kind: 'ambito', scope: 'logistica.transito', fuentes: ['zonas'], title: 'Tránsito estimado por zona',
        description: 'Minutos estimados de tránsito para la hora de llegada del seguimiento (no hay GPS en este entorno).',
        fields: [
          { id: 'minutos_por_zona', type: 'registro', label: 'Minutos por zona', keyLabel: 'Zona', keyPattern: CODIGO_LOG, keyOptions: opcionesZonas, keyHint: 'Zonas del catálogo «Zonas de entrega».', value: { type: 'int', min: 1, max: 1440, sufijo: 'min' } },
          { id: 'minutos_por_defecto', type: 'int', label: 'Minutos por defecto', min: 1, max: 1440, nullable: true, nullLabel: 'Sin valor', microcopy: 'Para zonas sin valor propio. Vacío: sin estimación.' },
        ],
      },
      {
        id: 'paqueterias', kind: 'ambito', scope: 'logistica.paqueterias', title: 'Paqueterías',
        description: 'Paqueterías con las que el laboratorio envía bultos. Es información que solo da el laboratorio: nada viene precargado y, sin ella, un envío no puede salir por paquetería.',
        fields: [
          {
            id: 'paqueterias', type: 'lista', label: 'Paqueterías', agregar: 'Agregar paquetería', min: 0, max: 30, vacio: 'Sin paqueterías.',
            unico: (v) => v.id, unicoMensaje: 'Clave de paquetería repetida.', etiquetaFila: (f) => f.nombre || f.id || null,
            fields: [
              { id: 'id', type: 'text', label: 'Clave', max: 40, required: true, pattern: CODIGO_LOG, patternHint: 'Minúsculas, números, guion o guion bajo.' },
              { id: 'nombre', type: 'text', label: 'Nombre', max: 80, required: true },
              { id: 'url_rastreo', type: 'text', label: 'Enlace de rastreo', max: 300, nullable: true, ancho: true, pattern: /^https:\/\/[^\s{}]+\{guia\}[^\s{}]*$/, patternHint: 'URL https que contenga {guia}, que se sustituye por el número de guía.', microcopy: 'Opcional. Ejemplo de forma: https://sitio.ejemplo/rastreo?guia={guia}' },
            ],
          },
        ],
      },
      { id: 'incidencias', datosLaboratorio: { texto: 'Los tipos de incidencia de entrega los define el laboratorio.', mientras: 'la lista queda vacía y no se puede clasificar una incidencia de entrega.' }, kind: 'catalogo', catalogKey: 'incidencias_logistica', title: 'Tipos de incidencia de entrega', description: 'Motivos que se registran cuando una entrega no se completa.' },
    ],
  },
  {
    id: 'finanzas', label: 'Finanzas y cobranza', icon: 'Coins',
    description: 'Políticas de crédito, cobranza y facturación.',
    sections: [
      {
        id: 'credito', kind: 'ambito', scope: 'finanzas.credito', title: 'Política de crédito',
        description: 'Condiciones de pago y vencimiento.',
        fields: [
          { id: 'dias_credito_default', type: 'int', label: 'Días de crédito por defecto', min: 0, max: 365, afecta: 'finanzas', microcopy: 'Plazo del cargo cuando el cliente no tiene días de crédito propios.', aplica: 'Lo aplica el servidor al calcular el vencimiento del cargo.' },
          { id: 'avisar_tope_credito', type: 'toggle', label: 'Avisar al exceder el tope de crédito', afecta: 'finanzas', microcopy: 'Avisa si una orden excede el tope de crédito del cliente.', aplica: 'Lo aplican la revisión de órdenes (aviso a quien ve importes; no bloquea) y Finanzas › Cuentas por cobrar.' },
          { id: 'bloquear_con_vencido', type: 'toggle', danger: true, label: 'Bloquear aprobación con saldo vencido', afecta: 'ordenes', microcopy: 'Medida estricta: no se aprueban órdenes de clientes con cargos vencidos. No cuenta el saldo de una orden cancelada que cobranza aún no decide.', aplica: 'Lo aplica el servidor al aprobar una orden.' },
        ],
      },
      {
        id: 'antiguedad', kind: 'ambito', scope: 'finanzas.aging', title: 'Tramos de antigüedad de saldos',
        description: 'Cortes, en días vencidos, del reporte de antigüedad de la cartera.',
        fields: [
          {
            id: 'limites_dias', type: 'enteros', label: 'Límite del tramo (días)', min: 1, max: 3650, minItems: 1, maxItems: 8, creciente: true, sufijo: 'días vencidos', agregar: 'Agregar tramo',
            microcopy: 'Límite superior de cada tramo, de menor a mayor. Lo no vencido es «Corriente» y lo que supera el último límite forma el último tramo.',
            resumen: (v) => `Tramos: Corriente · ${v.map((d, i) => `${i === 0 ? 1 : v[i - 1] + 1}–${d}`).join(' · ')} · más de ${v.at(-1)} días`,
            aplica: 'Lo usa la antigüedad de saldos de Finanzas.',
          },
        ],
      },
      {
        id: 'estimaciones-flujo', kind: 'ambito', scope: 'finanzas.estimaciones_flujo', fuentes: ['lineas'], title: 'Estimaciones de la economía de flujo',
        description: 'Valores de referencia (no contables) para estimar material y mano de obra de cada unidad mientras no se conecten los costos reales de Inventarios y Destajo.',
        fields: [
          {
            id: 'material_pct_por_linea', type: 'registro', label: 'Material estimado por línea (% del ingreso)', keyLabel: 'Línea', keyPattern: ESTACION, keyOptions: opcionesLineasYOtros,
            clavesObligatorias: ['otros'], clavesObligatoriasMensaje: 'Falta el porcentaje de «Otras líneas» (obligatorio).',
            keyHint: '«Otras líneas» es obligatorio: se usa para las líneas sin porcentaje propio.', value: { type: 'decimal', min: 0, max: 100, step: 0.5, sufijo: '%' },
          },
          { id: 'mano_obra_por_minuto', type: 'decimal', label: 'Mano de obra estimada por minuto de proceso', min: 0, max: 100000, step: 0.1, prefijo: '$', microcopy: 'Pesos MXN por minuto de proceso de la unidad.' },
        ],
      },
      {
        id: 'cxp', kind: 'ambito', scope: 'finanzas.cxp', fuentes: ['proveedores'], title: 'Cuentas por pagar a proveedores',
        description: 'Días de crédito con los que vencen las facturas de proveedor (el catálogo de proveedores de Inventarios no los registra) y tolerancia de la factura contra lo recibido y la orden de compra.',
        // AUD-14 (b) (David, 2026-10-06): la tolerancia viene vacía; mientras no se fije, toda diferencia pide autorización de otra persona.
        // AUD-110 (David, 2026-10-08): «lo autoriza otra persona» viene encendida y se apaga aquí con el motivo del cambio (bitácora),
        // como AUD-09; si llegan recepciones después y se amparan en la factura, el excedente se recalcula (Finanzas › Facturas).
        // AUD-116 (David, 2026-10-08): apagarla exige «Política de pagos manuales»; el servidor lo dice en `apagar_exige` y la sección
        // deja el interruptor sin poder apagarse, con la explicación, a quien no lo tiene (Ambitos.jsx). Encenderla, no.
        // AUD-117 (David, 2026-10-08): el excedente se recalcula con lo vigente y puede subir o bajar; lo que suba por encima de lo
        // autorizado vuelve a pedir autorización.
        datosLaboratorio: { texto: 'La tolerancia con la que una factura de proveedor puede diferir de lo recibido y de la orden de compra la fija el laboratorio.', mientras: 'toda diferencia pide la autorización de otra persona con cuentas por pagar antes de pagarse.' },
        nota: '«El excedente lo autoriza otra persona» viene encendida: apágala solo si el laboratorio no tiene otra persona en cuentas por pagar. Apagarla exige el permiso «Política de pagos manuales» (lo asigna Administración); encenderla, no. El motivo del cambio queda en la bitácora y cada excedente que autorice quien registró la factura queda escrito como excepción. El excedente de cada factura se recalcula con lo vigente —al amparar recepciones en Finanzas › Facturas de proveedor, al anular otra factura de la misma orden de compra o cuando Inventarios corrige una recepción— y puede subir o bajar; si sube por encima de lo autorizado, lo nuevo vuelve a pedir autorización.',
        fields: [
          { id: 'tolerancia_factura_pct', type: 'decimal', label: 'Tolerancia de la factura (%)', min: 0, max: 100, step: 0.5, sufijo: '%', nullable: true, nullLabel: 'Sin tolerancia', afecta: 'finanzas',
            microcopy: 'Lo que la factura exceda de lo recibido o de la orden de compra, más este porcentaje, no se paga sin la autorización de otra persona.', aplica: 'Lo aplica el servidor al registrar la factura y al pagarla.' },
          { id: 'excedente_autoriza_otra_persona', type: 'toggle', label: 'El excedente lo autoriza otra persona', inicial: true, afecta: 'finanzas',
            microcopy: 'Quien registró la factura no autoriza su excedente. Viene encendida; apagada, también lo autoriza quien la registró y queda como excepción en la bitácora. Apagarla exige «Política de pagos manuales».', aplica: 'Lo aplica el servidor al autorizar el excedente.' },
          { id: 'dias_credito_default', type: 'int', label: 'Días de crédito por defecto', min: 0, max: 365, afecta: 'finanzas', microcopy: 'Para los proveedores sin días propios.', aplica: 'Lo aplica el servidor al calcular el vencimiento de cada factura de proveedor.' },
          {
            id: 'dias_por_proveedor', type: 'registro', label: 'Días de crédito por proveedor', keyLabel: 'Proveedor', keyPattern: PROVEEDOR, keyOptions: opcionesProveedores,
            keyHint: 'Proveedores del catálogo de Inventarios (código).', value: { type: 'int', min: 0, max: 365, sufijo: 'días' },
          },
        ],
      },
      {
        id: 'depreciacion', kind: 'ambito', scope: 'finanzas.depreciacion', title: 'Depreciación de activos',
        description: 'Cómo calcula Finanzas el valor en libros de los equipos. Método, valor residual y fecha base son decisión pendiente del laboratorio.',
        fields: [
          { id: 'metodo', type: 'select', label: 'Método', options: opciones([['linea_recta', 'Línea recta'], ['saldos_decrecientes', 'Saldos decrecientes']]), afecta: 'finanzas', aplica: 'Lo usa Finanzas · Activos y reposición.' },
          { id: 'valor_residual_pct', type: 'decimal', label: 'Valor residual', min: 0, max: 100, step: 0.5, sufijo: '%', microcopy: 'Porcentaje del costo que conserva el equipo al terminar su vida útil.' },
          { id: 'factor_saldos_decrecientes', type: 'decimal', label: 'Factor de saldos decrecientes', min: 1, max: 3, step: 0.1, microcopy: 'Solo se usa con «Saldos decrecientes» (por ejemplo, 2 = doble saldo decreciente).' },
          { id: 'fecha_base', type: 'select', label: 'Fecha desde la que se deprecia', options: opciones([['compra', 'Fecha de compra'], ['instalacion', 'Fecha de instalación']]) },
        ],
      },
      { id: 'cobranza', kind: 'pendiente', modulo: 'Finanzas', title: 'Alertas de cartera', description: 'Avisos ejecutivos de cobranza.', items: ['Alerta ejecutiva de cartera vencida'] },
      { id: 'tipos-gestion', datosLaboratorio: { texto: 'Los tipos de gestión de cobranza los define el laboratorio.', mientras: 'la lista queda vacía y no se puede clasificar una gestión de cobranza.' }, kind: 'catalogo', catalogKey: 'tipos_gestion_cobranza', title: 'Tipos de gestión de cobranza', description: 'Canales con los que se registra una gestión de cobranza.' },
      { id: 'facturacion', kind: 'pendiente', modulo: 'Finanzas', title: 'Facturación', description: 'Datos fiscales para emitir comprobantes.', items: ['Serie de factura', 'Folio inicial', 'Método de pago por defecto'], nota: 'Sin reglas fiscales ni identificadores productivos hasta que el laboratorio los confirme.' },
    ],
  },
  {
    id: 'inteligencia', label: 'Inteligencia de negocios', icon: 'BarChart3',
    description: 'Parámetros del tablero, alertas ejecutivas, metas de indicadores y salud del dato.',
    sections: [
      {
        id: 'tablero-bi', kind: 'ambito', scope: 'inteligencia.tablero', title: 'Parámetros del tablero',
        description: 'Periodo inicial, ventanas y umbrales con los que Inteligencia calcula y presenta sus indicadores.',
        nota: 'La «frescura esperada» del prototipo no aplica: Inteligencia consulta los datos en línea en cada lectura.',
        fields: [
          { id: 'periodo_default', type: 'select', label: 'Periodo por defecto', afecta: 'inteligencia-negocios', options: opciones(PERIODOS_BI), microcopy: 'Periodo con el que abre el tablero; cada usuario puede cambiarlo.', aplica: 'Lo usa Inteligencia al abrir el tablero.' },
          { id: 'ventana_clientes_activos_dias', type: 'int', label: 'Ventana de clientes activos (días)', min: 7, max: 730, microcopy: 'Un cliente es activo si tiene al menos una orden dentro de esta ventana.' },
          { id: 'muestra_minima', type: 'int', label: 'Muestra mínima por estación (pasos)', min: 1, max: 1000, microcopy: 'Por debajo de estos pasos, la calidad de una estación se presenta como muestra insuficiente.' },
          { id: 'dias_por_caducar', type: 'int', label: 'Lotes por caducar (días)', min: 1, max: 730, microcopy: 'Ventana del indicador de Inteligencia; Inventarios usa la suya en «Caducidad de lotes».' },
          { id: 'semanas_base_pronostico', type: 'int', label: 'Semanas base del pronóstico', min: 1, max: 26, microcopy: 'Semanas completas que promedia el pronóstico semanal de producción.' },
          { id: 'cobertura_minima_pct', type: 'decimal', label: 'Cobertura mínima del dato (%)', min: 0, max: 100, step: 1, sufijo: '%', microcopy: 'Por debajo de esta cobertura, una fuente se marca en advertencia en «Salud del dato».' },
          {
            id: 'umbrales', type: 'grupo', label: 'Semáforos de presentación', microcopy: 'Colores del tablero Operacional; no cambian ningún cálculo.',
            fields: [
              { id: 'retrabajo_wip_pct', type: 'decimal', label: 'Retrabajo en proceso (%)', min: 0, max: 100, step: 0.5 },
              { id: 'capacidad_libre_minima_up', type: 'int', label: 'Capacidad libre mínima (UP)', min: 0, max: 100000 },
              { id: 'tasa_retrabajo_linea_pct', type: 'grupo', label: 'Tasa de retrabajo por línea (%)', fields: [
                { id: 'advertencia', type: 'decimal', label: 'Advertencia', min: 0, max: 100, step: 0.5 }, { id: 'critico', type: 'decimal', label: 'Crítico', min: 0, max: 100, step: 0.5 }] },
              { id: 'precision_pronostico_pct', type: 'grupo', label: 'Precisión del pronóstico (%)', fields: [
                { id: 'buena', type: 'decimal', label: 'Buena', min: 0, max: 100, step: 0.5 }, { id: 'aceptable', type: 'decimal', label: 'Aceptable', min: 0, max: 100, step: 0.5 }] },
            ],
          },
        ],
      },
      {
        id: 'alertas-bi', kind: 'ambito', scope: 'inteligencia.alertas', title: 'Alertas ejecutivas',
        description: 'Qué alertas muestra Inteligencia, con qué severidad y con qué umbrales y rangos de días.',
        fields: [
          {
            id: 'reglas', type: 'grupo', label: 'Reglas de alerta', aplica: 'Las evalúa Inteligencia en cada consulta (solo muestra lo que cada perfil puede ver).',
            fields: [
              { id: 'cartera_vencida', type: 'grupo', label: 'Cartera vencida', fields: [ACTIVA, SEVERIDAD,
                { id: 'dias_minimos', type: 'int', label: 'Mora mínima (días)', min: 1, max: 3650 }, { id: 'monto_minimo', type: 'decimal', label: 'Monto mínimo (MXN)', min: 0, max: 1e12, prefijo: '$' }] },
              { id: 'clientes_inactivos', type: 'grupo', label: 'Clientes sin compra reciente', fields: [ACTIVA, SEVERIDAD, { id: 'rango', type: 'select', label: 'Rango de inactividad', options: rangosDelFormulario }] },
              { id: 'clientes_nuevos', type: 'grupo', label: 'Clientes nuevos', fields: [ACTIVA, SEVERIDAD] },
              { id: 'ordenes_vencidas', type: 'grupo', label: 'Órdenes vencidas', fields: [ACTIVA, SEVERIDAD] },
              { id: 'materiales_faltantes', type: 'grupo', label: 'Materiales faltantes (reservas sin existencia)', fields: [ACTIVA, SEVERIDAD] },
              // Fase 2 de Inteligencia (opcionales: sin definir, la regla se informa «sin configurar» y no se evalúa).
              { id: 'equipos_falla', type: 'grupo', label: 'Equipos con falla o bloqueados (alertas de Equipos)', opcional: true, fields: [ACTIVA, SEVERIDAD] },
              { id: 'mantenimiento_vencido', type: 'grupo', label: 'Mantenimiento vencido (Equipos)', opcional: true, fields: [ACTIVA, SEVERIDAD] },
              { id: 'skus_reorden', type: 'grupo', label: 'Materiales bajo su punto de reorden (Inventarios)', opcional: true, fields: [ACTIVA, SEVERIDAD] },
              { id: 'material_por_faltar', type: 'grupo', label: 'Material por faltar para órdenes sin aprobar (Inventarios)', opcional: true, fields: [ACTIVA, SEVERIDAD] },
              { id: 'ordenes_por_vencer', type: 'grupo', label: 'Órdenes por vencer (Órdenes)', opcional: true, aplica: 'Órdenes aprobadas sin entregar con compromiso entre hoy y los días indicados.',
                fields: [ACTIVA, SEVERIDAD, { id: 'dias', type: 'int', label: 'Días antes del compromiso', min: 0, max: 365 }] },
              { id: 'ordenes_revision_vieja', type: 'grupo', label: 'Pedidos en revisión sin aceptar (Órdenes)', opcional: true, aplica: 'El umbral de días es el de Configuración → Órdenes («Días en Por aceptar antes de avisar»); sin ese valor la regla se muestra como no disponible.',
                fields: [ACTIVA, SEVERIDAD] },
            ],
            validar: (p) => (p.reglas?.clientes_inactivos?.rango && Array.isArray(p.rangos_inactividad) && !p.rangos_inactividad.some((r) => r.id === p.reglas.clientes_inactivos.rango)
              ? { 'reglas.clientes_inactivos.rango': 'Ese rango no existe en «Rangos de inactividad».' } : null),
          },
          { id: 'rangos_inactividad', type: 'lista', label: 'Rangos de inactividad', microcopy: 'Días desde la última orden; consecutivos y sin huecos (el último puede no tener límite).', ...RANGOS },
          { id: 'rangos_cartera', type: 'lista', label: 'Rangos de antigüedad de cartera', microcopy: 'Días de mora; consecutivos y sin huecos (el último puede no tener límite).', ...RANGOS },
        ],
      },
      {
        id: 'metas-bi', kind: 'ambito', scope: 'inteligencia.metas', title: 'Metas de indicadores',
        description: 'Meta de cada indicador que la admite; Inteligencia la muestra junto al valor actual.',
        nota: 'En Inteligencia también se guardan metas; allí, las económicas solo con permiso de ver importes. Aquí las ve y edita quien administra la configuración.',
        fields: [
          {
            id: 'metas', type: 'registro', label: 'Metas', keyLabel: 'Indicador', keyPattern: /^[a-z]+\.[a-z0-9_]+$/, keyOptions: opcionesKpiMeta, keyClassName: 'w-full min-w-[260px] max-w-md', vacio: 'Sin metas definidas.',
            value: { type: 'decimal', min: -1e12, max: 1e12 }, aplica: 'Las usa Inteligencia para comparar cada indicador con su meta.',
          },
        ],
      },
    ],
  },
  {
    id: 'notificaciones', label: 'Notificaciones', icon: 'Bell',
    description: 'Qué avisos se generan, por qué canal y a quién.',
    sections: [
      {
        id: 'canales', kind: 'ambito', scope: 'notificaciones.canales', title: 'Canales',
        description: 'Dónde se entregan las notificaciones.',
        fields: [
          { id: 'panel', type: 'toggle', label: 'Notificaciones en el panel', microcopy: 'Avisos dentro del sistema (campana superior). Cada evento puede además desactivarse por separado.', aplica: 'Si se desactiva, el servidor deja de registrar avisos nuevos en el panel.' },
          { id: 'correo', type: 'toggle', label: 'Notificaciones por correo', microcopy: 'Este entorno no envía correo: solo se guarda la preferencia.', pendiente: 'Sin envío de correo en este entorno.' },
          { id: 'push', type: 'toggle', label: 'Notificaciones push (móvil)', microcopy: 'Avisos en dispositivo móvil.', pendiente: 'Canal no disponible en este entorno.' },
        ],
      },
      { id: 'eventos', kind: 'vista', view: 'eventos-notif', leer: LEER_CFG, title: 'Eventos que generan aviso', description: 'Qué sucesos disparan un aviso, para quién y por qué canal.' },
      // AUD-100 (David, 2026-10-08): planificador de tareas periódicas dentro de la API; apagado de fábrica y frecuencia sin valor de fábrica.
      // AUD-122: también «Órdenes sin avance» y el pronóstico semanal, cada tarea con su interruptor apagado de fábrica. AUD-121: corre
      // a nombre de «Sistema (planificador)».
      { id: 'planificador', kind: 'vista', view: 'planificador', leer: LEER_CFG, title: 'Planificador de avisos', description: 'Revisa por su cuenta, cada cuántos minutos diga el laboratorio, las tareas que encienda: saldos vencidos, alertas de Equipos y Logística, órdenes sin avance y el pronóstico semanal. Apagado de fábrica.' },
    ],
  },
  {
    id: 'seguridad', label: 'Seguridad y auditoría', icon: 'ShieldAlert',
    description: 'Auditoría de acciones, retención de datos, privacidad y archivos.',
    sections: [
      { id: 'auditoria', kind: 'vista', view: 'auditoria', leer: LEER_AUDITORIA, title: 'Registro de auditoría', description: 'Quién hizo qué y cuándo. Registro de solo lectura que no se puede modificar.' },
      {
        id: 'privacidad', kind: 'ambito', scope: 'seguridad.privacidad', title: 'Privacidad y datos',
        description: 'Tratamiento de datos personales de pacientes y doctores. Solo la edita quien administra accesos.',
        fields: [
          { id: 'retencion_anios', type: 'select', label: 'Retención de historial de órdenes', numeric: true, options: Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: i ? `${i + 1} años` : '1 año' })), microcopy: 'Tiempo que se conservan las órdenes entregadas.', pendiente: 'Política registrada; no se ejecuta ninguna depuración automática.' },
          { id: 'anonimizar_pacientes', type: 'toggle', label: 'Disociar datos de paciente al expirar', microcopy: 'Ocultaría los datos personales del paciente tras el periodo de retención.', pendiente: 'Requiere un diseño legal y técnico confirmado; no se ejecuta.' },
          { id: 'permitir_exportacion', type: 'toggle', label: 'Permitir exportar datos de la cuenta', microcopy: 'Permitiría descargar la información del laboratorio.', pendiente: 'La exportación controlada no existe todavía.' },
        ],
      },
      {
        id: 'archivos', kind: 'ambito', scope: 'archivos.politica', title: 'Archivos adjuntos',
        description: 'Tamaño máximo por tipo de archivo y número máximo de archivos por registro.',
        fields: [
          { id: 'limites_mib', type: 'grupo', label: 'Tamaño máximo por tipo (MiB)', fields: ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'stl', 'ply', 'dcm'].map((ext) => ({ id: ext, type: 'int', label: ext.toUpperCase(), min: 1, max: 60, sufijo: 'MiB' })), aplica: 'Lo aplica el servidor al subir un archivo.' },
          { id: 'maximo_por_entidad', type: 'int', label: 'Archivos por registro', min: 1, max: 200, aplica: 'Lo aplica el servidor al subir un archivo.' },
        ],
      },
      {
        id: 'acciones-peligrosas', kind: 'pendiente', title: 'Acciones peligrosas', description: 'Operaciones que afectarían a todo el sistema.',
        items: ['Purgar órdenes entregadas antiguas', 'Restablecer configuración a valores de fábrica'],
        nota: 'No disponibles por diseño: el historial es inmutable y no existen «valores de fábrica» para las políticas. Para volver atrás, abre el historial de una sección y restaura una versión anterior (se guarda como versión nueva).',
      },
    ],
  },
];

export const MODULO_LABELS = {
  ordenes: 'Órdenes de trabajo',
  produccion: 'Producción',
  inventarios: 'Inventarios',
  finanzas: 'Finanzas',
  logistica: 'Logística',
  equipos: 'Equipos',
  'inteligencia-negocios': 'Inteligencia de Negocios',
  dentistas: 'Dentistas',
};

// Etiquetas legibles de los permisos (código `modulo.accion`). El código completo se muestra siempre junto a la etiqueta.
const MODULOS_PERMISO = {
  ordenes: 'Órdenes', produccion: 'Producción', calidad: 'Calidad', destajo: 'Destajo', nomina: 'Nómina', inventario: 'Inventario',
  equipos: 'Equipos', logistica: 'Logística', finanzas: 'Finanzas', dentistas: 'Dentistas', inteligencia: 'Inteligencia',
  configuracion: 'Configuración', auditoria: 'Auditoría', catalogo: 'Catálogo',
};
const ACCIONES_PERMISO = {
  leer: 'Consultar', crear: 'Crear', revisar: 'Revisar', gestionar: 'Gestionar', economia: 'Ver importes', operar: 'Operar',
  supervisar: 'Supervisar', configurar: 'Configurar', inspeccionar: 'Inspeccionar', registrar: 'Registrar', aprobar: 'Aprobar',
  pagar: 'Pagar', ajustar: 'Ajustar', comprar: 'Comprar', costos: 'Ver costos', surtir: 'Surtir', recibir: 'Recibir', resolver: 'Resolver',
  caja: 'Caja', facturar: 'Facturar', cobranza: 'Cobranza', cxp: 'Cuentas por pagar', activos: 'Activos', reversar: 'Reversar',
  notas: 'Notas', usuarios: 'Administrar accesos', liberar_material: 'Liberar material retenido',
  aceptar_diferencias: 'Aceptar diferencias de material', revisar_diferencias: 'Revisión técnica de diferencias de material',
  aprobar_compras: 'Aprobar compras', politica_compras: 'Administrar la política de compras', recetas: 'Mantener recetas', cancelar: 'Cancelar',
  // AUD-09 (H-42, migración 074): la política de conteos, como la de compras, con su propio permiso.
  politica_conteos: 'Administrar la política de conteos',
};
// Permisos cuya acción sola no los describe (por código completo). AUD-23: «Política de nómina» solo hace falta para apagar una
// regla de cuatro ojos; de fábrica no lo tiene ningún rol que ajuste, apruebe o pague.
const PERMISOS_PROPIOS = {
  'nomina.politica': 'Política de nómina (apagar reglas de cuatro ojos)',
  // AUD-107: solo hace falta para apagar la regla «nadie se concede ni se retira a sí mismo la facultad de pago manual».
  'finanzas.politica_pagos_manuales': 'Política de pagos manuales (apagar la regla de autoconcesión)',
  // 189: declarar los conceptos de la Captura de orden (Configuración › Catálogos técnicos › Conceptos de captura).
  'catalogo.gestionar': 'Administrar los conceptos de captura',
};
export const moduloPermiso = (code) => MODULOS_PERMISO[code.split('.')[0]] ?? code.split('.')[0];
export const accionPermiso = (code) => PERMISOS_PROPIOS[code] ?? ACCIONES_PERMISO[code.split('.').slice(1).join('.')] ?? code.split('.').slice(1).join('.');
export const etiquetaPermiso = (code) => `${moduloPermiso(code)} · ${accionPermiso(code)}`;

// Tipos de aviso que emite el código, con su etiqueta. AUD-47 (David, 2026-10-07): uno por cada tipo del catálogo de la API
// (apps/api/src/avisos-catalogo.js), que también crea sus reglas de fábrica; la prueba de formularios exige que coincidan.
export const AVISOS = {
  'inventario.orden_reabierta':'Revisión reabierta: revisar reservas',
 'finanzas.orden_descancelada':'Orden descancelada: revisar cobranza',
 'captura.prueba_enviada': 'Prueba enviada al dentista',
  'captura.prueba_respuesta': 'Respuesta del dentista a una prueba',
  'captura.mensaje_laboratorio': 'Mensaje de la clínica en una orden',
  'captura.mensaje_clinica': 'Mensaje del laboratorio en una orden',
  'captura.cambio_clinica': 'Cambio del laboratorio en una orden',
  'captura.pedido_aceptado': 'Pedido aceptado por el laboratorio',
  'captura.pedido_por_aprobar':'Pedido pendiente de aprobación clínica',
  'captura.pedido_rechazado_clinica':'Pedido rechazado por la clínica',
  'captura.solicitud_cambio_abierta':'Solicitud de cambio o cancelación por revisar',
  'captura.solicitud_cambio_aplicada':'Solicitud aplicada',
  'captura.solicitud_cambio_rechazada':'Solicitud rechazada',
  'captura.solicitud_cambio_retirada':'Solicitud retirada',
  'orden.aprobada': 'Orden aprobada',
  'orden.requiere_correccion': 'Orden requiere corrección',
  'orden.corregida': 'Orden corregida, lista para revisión',
  'orden.regresada_revision': 'Orden regresada a revisión',
  'orden.entregada': 'Orden entregada',
  'calidad.rechazo': 'Rechazo en Calidad',
  'calidad.retrabajo': 'Retrabajo abierto',
  'calidad.orden_cancelada': 'Orden cancelada con trabajo en Calidad',
  'produccion.ruta_publicada': 'Ruta de producción publicada (versión nueva)',
  'produccion.contenido_cambiado': 'Cambio clínico de una UP para la estación',
  'inventario.reorden': 'Material bajo reorden',
  'inventario.recall': 'Retiro de lote (recall)',
  'inventario.conteo': 'Conteo con diferencias por aprobar',
  // AUD-50: al crear una solicitud de compra, aviso a quien tiene el permiso de costos, que registra sus cotizaciones.
  'inventario.solicitud_por_cotizar': 'Solicitud de compra que espera cotizaciones',
  // AUD-61: dos tipos, cada uno con su regla: «Compra por aprobar» (a quien aprueba compras) y «OC aprobada» (a quien compra).
  'inventario.compra': 'Compra por aprobar (solicitud u orden de compra)',
  'inventario.oc_aprobada': 'OC aprobada, lista para enviarse al proveedor',
  'inventario.compra_precios': 'Orden de compra con precios por capturar',
  'inventario.diferencia_revision': 'Diferencia de material por revisar',
  'inventario.reserva_faltante': 'Reserva que pasó a faltante por existencia insuficiente',
  'inventario.material_por_faltar': 'Material que no alcanza para órdenes enviadas sin aprobar',
  'inventario.evento_cuarentena': 'Demanda de material en cuarentena (Inventarios no la procesó)',
  'inventario.orden_cancelada': 'Orden cancelada con material reservado o entregado',
  'inventario.custodia_sobrante': 'Material en custodia de un trabajo entregado',
  'inventario.material_por_resolver': 'Material entregado por resolver tras una corrección',
  'inventario.consumo_corregido': 'Consumo corregido en un trabajo ya entregado',
  'inventario.devolucion_por_recibir': 'Devolución de material por recibir',
  'inventario.en_evaluacion': 'Material devuelto en evaluación de Calidad',
  'inventario.no_apto': 'Material no apto por dar de baja',
  'orden.sin_avance': 'Orden sin avance con material reservado',
  'finanzas.orden_cancelada': 'Orden cancelada con cargo',
  'finanzas.trabajo_cancelado': 'Trabajo cancelado en producción',
  'finanzas.pago_reversado': 'Pago de cliente reversado',
  'finanzas.recepcion_corregida': 'Recepción de compra corregida (cuentas por pagar)',
  'finanzas.excedente_subio': 'Excedente de una factura de proveedor subió (quien autoriza excedentes)',
  'dentistas.alerta': 'Alerta de CRM de un cliente',
  'cliente.estado': 'Cambio de estado de un cliente',
  'equipos.falla': 'Equipo en falla',
  'equipos.mantenimiento_vencido': 'Mantenimiento vencido',
  'equipos.mantenimiento_proximo': 'Mantenimiento próximo',
  'equipos.uso_umbral': 'Uso cerca del umbral de servicio',
  'equipos.bloqueo': 'Bloqueo productivo por equipo',
  'finanzas.vencido': 'Saldo vencido',
  'logistica.incidencia': 'Incidencia de entrega',
  'logistica.devolucion': 'Devolución de bulto',
  'logistica.entrega_atrasada': 'Entrega atrasada',
  'logistica.bulto_sin_custodio': 'Bulto sin custodio',
  'logistica.bulto_sin_acuse': 'Bulto en ruta sin acuse',
  'logistica.recoleccion_sin_vincular': 'Recolección sin vincular',
  'logistica.efectivo_sin_entregar': 'Efectivo sin entregar',
  'logistica.caja_diferencia': 'Diferencia de caja',
  'logistica.efectivo_por_recibir': 'Efectivo por recibir',
  // AUD-108: reabrir una conciliación de efectivo avisa a quien concilia en Caja (sin montos).
  'logistica.conciliacion_reabierta': 'Conciliación de efectivo reabierta',
  'logistica.ruta_publicada': 'Ruta publicada',
  'logistica.orden_cancelada': 'Orden cancelada con partidas en envíos',
  'destajo.cuarentena': 'Participación de destajo en cuarentena',
  'nomina.revision': 'Nómina lista para revisión',
  'nomina.aprobado': 'Nómina aprobada, lista para pagar',
  'nomina.reverso': 'Pago de nómina reversado',
  // AUD-23: aviso dirigido a cada persona que registró ajustes de un periodo de nómina cancelado (sin montos).
  'nomina.ajustes_descartados': 'Nómina cancelada con ajustes que registraste (aviso dirigido)',
  // AUD-31: al pedir una cancelación de nómina, aviso a quienes pueden autorizarla (de fábrica, aprobar nómina), menos a quien la pidió.
  'nomina.cancelacion_solicitada': 'Cancelación de nómina por autorizar',
  // AUD-29: aviso dirigido a quien pidió una cancelación de nómina que otra persona rechazó (sin montos).
  'nomina.cancelacion_rechazada': 'Cancelación de nómina rechazada (aviso dirigido a quien la pidió)',
  // AUD-48: la solicitud se autorizó, se rechazó o se retiró; a la misma audiencia que la solicitud, sin quien la resolvió.
  'nomina.cancelacion_resuelta': 'Cancelación de nómina autorizada, rechazada o retirada',
};
// AUD-47: destinatario que la regla no cambia; Configuración › Avisos lo muestra en lugar del selector (la regla sí enciende o apaga
// el aviso). Los avisos dirigidos a una persona y el que emite la base de datos; la prueba de formularios los compara con el catálogo.
export const AVISOS_DESTINATARIO_FIJO = {
  'captura.prueba_enviada': 'Dentista solicitante con acceso vigente a la orden (aviso dirigido)',
  'captura.mensaje_clinica': 'Personas de la clínica con acceso vigente a la orden (aviso dirigido)',
  'captura.cambio_clinica': 'Personas de la clínica con acceso vigente a la orden (aviso dirigido)',
  'captura.pedido_aceptado': 'Personas de la clínica con acceso vigente a la orden (aviso dirigido)',
  'captura.pedido_por_aprobar':'Administradores clínicos con lectura vigente (aviso dirigido)',
  'captura.pedido_rechazado_clinica':'Autor con lectura vigente en su contexto original (aviso dirigido)',
  'captura.solicitud_cambio_aplicada':'Solicitante (aviso dirigido)',
  'captura.solicitud_cambio_rechazada':'Solicitante (aviso dirigido)',
  'captura.solicitud_cambio_retirada':'Solicitante (aviso dirigido)',
  'nomina.ajustes_descartados': 'Cada persona que registró los ajustes descartados (aviso dirigido)',
  'nomina.cancelacion_rechazada': 'Quien pidió la cancelación (aviso dirigido)',
  'destajo.cuarentena': 'Destajo · Registrar (lo genera el sistema al registrar una salida en el tablero)',
};
// AUD-47: tipos cuyos avisos van, de fábrica, a permisos distintos («Predeterminado del módulo»); elegir un destinatario los manda
// todos a ese permiso, y la nota lo dice antes de que alguien lo elija. La prueba de formularios exige una nota por cada tipo así
// del catálogo. Hoy no queda ninguno: AUD-61 separó «inventario.compra» en «Compra por aprobar» y «OC aprobada», cada uno con su
// regla y su destinatario, y su nota ya no hace falta.
export const AVISOS_NOTA = {};
// Reglas que se pueden configurar pero que ningún proceso emite. La pantalla lo advierte para no presentarlas como
// activas, y la prueba de formularios exige que esta lista coincida con los tipos que el código de la API no emite.
// Hoy no queda ninguna: «Saldo vencido» se evalúa bajo demanda en Finanzas › Cuentas por cobrar («Evaluar y avisar»,
// IMP-06), como las alertas de Logística. Una evaluación periódica automática sigue pendiente de decisión (TRV-03).
export const AVISOS_SIN_EMISOR = {};

export const ROLES_OPERATIVOS = {
  tecnico: 'Técnico', inspector: 'Inspector', mensajero: 'Mensajero', almacenista: 'Almacenista', mantenimiento: 'Mantenimiento',
  coordinador: 'Coordinador', recepcion: 'Recepción', administrativo: 'Administrativo',
};
export const ESPECIALIDADES = {
  fija: 'Fija', removible: 'Removible', implante: 'Implante', ortodoncia: 'Ortodoncia', guardas: 'Guardas', servicios: 'Servicios',
};
