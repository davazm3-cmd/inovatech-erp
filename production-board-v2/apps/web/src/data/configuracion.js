import { PRODUCT } from '@/lib/product';

// Datos mock para el módulo Configuración de LABDEN.
// Centro de control global: parámetros, reglas, catálogos, permisos y
// preferencias que preparan y gobiernan cómo funcionan los módulos.
// No es una pantalla operativa: no ejecuta el trabajo diario.
// Todos los datos son de ejemplo.
//
// DATOS DE EJEMPLO HEREDADOS (no son fuente de verdad). Ningún componente los importa: Configuración lee y escribe en el
// servidor (components/configuracion/estructura.js describe sus secciones). Solo se conservan CONFIG_INFO, CATEGORIAS,
// USUARIOS y ROLES porque los verifica la prueba heredada tests/edition.test.mjs.

export const CONFIG_INFO = {
  sistema: PRODUCT.name,
  version: 'v2.4.1',
  laboratorio: PRODUCT.name,
  moneda: 'MXN',
  locale: 'es-MX',
  zonaHoraria: 'America/Mexico_City',
};

// Tipos de campo soportados por el renderer genérico:
// toggle | text | number | select | textarea | color | table | info | dangerToggle
// Cada campo: { id, type, label, microcopy, value, options?, placeholder?, rows?, afecta?, danger? }
// `afecta` indica el módulo relacionado para navegación rápida.

export const CATEGORIAS = [
  // 1. Mi cuenta
  {
    id: 'mi-cuenta',
    label: 'Mi cuenta',
    icon: 'UserRound',
    description: 'Tu perfil, preferencias personales y sesión dentro del laboratorio.',
    sections: [
      {
        id: 'perfil',
        title: 'Perfil',
        description: 'Datos de la persona que inicia sesión. No modifican la identidad del laboratorio.',
        fields: [
          { id: 'nombre', type: 'text', label: 'Nombre completo', value: 'Ana García', microcopy: 'Se muestra en la cabecera y en los registros de actividad.' },
          { id: 'puesto', type: 'text', label: 'Puesto', value: 'Coordinadora de producción', microcopy: 'Rol operativo visible para el equipo.' },
          { id: 'correo', type: 'text', label: 'Correo de acceso', value: 'ana.garcia@example.invalid', microcopy: 'Correo con el que inicias sesión.' },
          { id: 'telefono', type: 'text', label: 'Teléfono', value: '+52 55 0000 0000', placeholder: 'Teléfono de contacto' },
        ],
      },
      {
        id: 'preferencias-personales',
        title: 'Preferencias personales',
        description: 'Ajustes de tu sesión. No afectan al resto del laboratorio.',
        fields: [
          { id: 'tema', type: 'select', label: 'Tema de la interfaz', value: 'claro', options: [{ value: 'claro', label: 'Claro' }, { value: 'oscuro', label: 'Oscuro' }, { value: 'sistema', label: 'Seguir al sistema' }], microcopy: 'Apariencia visual del panel.' },
          { id: 'idioma', type: 'select', label: 'Idioma', value: 'es-MX', options: [{ value: 'es-MX', label: 'Español (México)' }, { value: 'en-US', label: 'English (US)' }], microcopy: 'Idioma de la interfaz y los reportes.' },
          { id: 'zona-personal', type: 'select', label: 'Zona horaria', value: 'America/Mexico_City', options: [{ value: 'America/Mexico_City', label: 'Ciudad de México (GMT-6)' }, { value: 'America/Monterrey', label: 'Monterrey (GMT-6)' }], microcopy: 'Cómo se muestran las horas en tu sesión.' },
          { id: 'teclado', type: 'toggle', label: 'Atajos de teclado activos', value: true, microcopy: 'Permite navegar módulos y abrir búsquedas con el teclado.' },
        ],
      },
      {
        id: 'sesion',
        title: 'Sesión y seguridad personal',
        description: 'Gestión de tu propia contraseña y dispositivos.',
        fields: [
          { id: '2fa-personal', type: 'toggle', label: 'Verificación en dos pasos', value: true, microcopy: 'Pide un código adicional al iniciar sesión desde un dispositivo nuevo.' },
          { id: 'cerrar-sesiones', type: 'dangerToggle', label: 'Cerrar todas las demás sesiones', value: false, danger: true, microcopy: 'Cierra tu sesión en los demás dispositivos. Esta acción no se puede deshacer.' },
        ],
      },
    ],
  },

  // 2. Laboratorio
  {
    id: 'laboratorio',
    label: 'Laboratorio',
    icon: 'Building2',
    description: 'Datos generales de operación del laboratorio.',
    sections: [
      {
        id: 'general',
        title: 'Datos generales',
        description: 'Identidad operativa básica del laboratorio.',
        fields: [
          { id: 'nombre-lab', type: 'text', label: 'Nombre del laboratorio', value: PRODUCT.name, microcopy: 'Aparece en la cabecera, reportes y documentos.' },
          { id: 'razon-social', type: 'text', label: 'Razón social', value: '', microcopy: 'Usada en facturación y documentos fiscales.' },
          { id: 'rfc', type: 'text', label: 'RFC', value: '', microcopy: 'Clave fiscal del laboratorio.' },
          { id: 'sede-unica', type: 'info', label: 'Sede única', value: 'El sistema opera por ahora con una sola sede.', microcopy: 'No hay gestión multi-sede activa.' },
        ],
      },
      {
        id: 'operacion',
        title: 'Parámetros de operación',
        description: 'Reglas generales que afectan a varios módulos.',
        fields: [
          { id: 'moneda', type: 'select', label: 'Moneda base', value: 'MXN', options: [{ value: 'MXN', label: 'Peso mexicano (MXN)' }, { value: 'USD', label: 'Dólar (USD)' }], microcopy: 'Moneda en la que se registran precios, saldos y reportes.', afecta: 'finanzas' },
          { id: 'zona-lab', type: 'select', label: 'Zona horaria del laboratorio', value: 'America/Mexico_City', options: [{ value: 'America/Mexico_City', label: 'Ciudad de México (GMT-6)' }], microcopy: 'Horario base para órdenes, entregas y reportes.' },
          { id: 'dia-inicio', type: 'select', label: 'Inicio de semana', value: 'lunes', options: [{ value: 'lunes', label: 'Lunes' }, { value: 'domingo', label: 'Domingo' }], microcopy: 'Cómo se agrupan los reportes semanales.' },
          { id: 'orden-auto', type: 'toggle', label: 'Numeración automática de órdenes', value: true, microcopy: 'Genera el folio de cada orden al ingresarla.', afecta: 'ordenes' },
          { id: 'prefijo-ot', type: 'text', label: 'Prefijo de órdenes', value: 'OT-', microcopy: 'Prefijo del folio de órdenes de trabajo.', afecta: 'ordenes' },
        ],
      },
    ],
  },

  // 3. Identidad visual y datos de contacto
  {
    id: 'identidad',
    label: 'Identidad y contacto',
    icon: 'Palette',
    description: 'Logotipo, colores y datos de contacto del laboratorio.',
    sections: [
      {
        id: 'marca',
        title: 'Identidad visual',
        description: 'Aparece en el panel, documentos y portal de clínicas.',
        fields: [
          { id: 'logo', type: 'info', label: 'Logotipo', value: 'logo-meridian.svg cargado', microcopy: 'Recomendado: SVG o PNG cuadrado, fondo transparente.' },
          { id: 'color-primario', type: 'color', label: 'Color primario', value: '#1a73e8', microcopy: 'Color principal de botones y acentos.' },
          { id: 'color-secundario', type: 'color', label: 'Color secundario', value: '#0f4c81', microcopy: 'Color de apoyo para encabezados.' },
          { id: 'fuente', type: 'select', label: 'Tipografía', value: 'inter', options: [{ value: 'inter', label: 'Inter' }, { value: 'plex', label: 'IBM Plex' }, { value: 'system', label: 'Del sistema' }], microcopy: 'Fuente tipográfica del panel.' },
        ],
      },
      {
        id: 'contacto',
        title: 'Datos de contacto',
        description: 'Visibles para clínicas y doctores en el portal.',
        fields: [
          { id: 'tel-contacto', type: 'text', label: 'Teléfono principal', value: '+52 55 0000 0001' },
          { id: 'correo-contacto', type: 'text', label: 'Correo de contacto', value: 'contacto@example.invalid' },
          { id: 'direccion', type: 'textarea', label: 'Dirección', value: 'Calle de Ejemplo 100, Col. Ejemplo, Ciudad de ejemplo, 00000', rows: 2 },
          { id: 'horario', type: 'text', label: 'Horario de atención', value: 'Lun a Vie 9:00–19:00 · Sáb 9:00–14:00' },
        ],
      },
    ],
  },

  // 4. Usuarios, roles y permisos
  {
    id: 'usuarios',
    label: 'Usuarios, roles y permisos',
    icon: 'Users',
    description: 'Quién accede al sistema, con qué rol y qué puede hacer.',
    sections: [
      {
        id: 'usuarios-lista',
        title: 'Usuarios del laboratorio',
        description: 'Personas con acceso al panel. Datos de ejemplo.',
        view: 'usuarios',
      },
      {
        id: 'roles',
        title: 'Roles y permisos',
        description: 'Define qué puede ver y editar cada rol en cada módulo.',
        view: 'roles',
      },
      {
        id: 'politica-acceso',
        title: 'Política de acceso',
        description: 'Reglas generales de seguridad de cuentas.',
        fields: [
          { id: 'invitar', type: 'toggle', label: 'Permitir invitaciones por correo', value: true, microcopy: 'Los administradores pueden invitar nuevos usuarios.' },
          { id: 'auto-verificar', type: 'toggle', label: 'Verificar correo al registrarse', value: true, microcopy: 'Pide confirmar el correo antes de activar la cuenta.' },
          { id: 'expira-sesion', type: 'select', label: 'Caducidad de sesión', value: '8h', options: [{ value: '4h', label: '4 horas' }, { value: '8h', label: '8 horas' }, { value: '24h', label: '24 horas' }], microcopy: 'Tiempo de inactividad antes de cerrar la sesión.' },
        ],
      },
    ],
  },

  // 5. Dentistas, clínicas y cuentas matriz
  {
    id: 'cuentas-matriz',
    label: 'Dentistas, clínicas y matrices',
    icon: 'Network',
    description: 'Reglas de relación entre clínicas, doctores y cuentas matriz.',
    sections: [
      {
        id: 'matriz',
        title: 'Cuentas matriz',
        description: 'Cómo una clínica administra a sus dentistas y supervisa órdenes.',
        fields: [
          { id: 'activar-matriz', type: 'toggle', label: 'Activar cuentas matriz', value: true, microcopy: 'Permite que una clínica funcione como cuenta padre de sus dentistas.', afecta: 'dentistas' },
          { id: 'ver-precios', type: 'toggle', label: 'Matriz puede ver precios de sus dentistas', value: false, microcopy: 'La clínica matriz ve los precios de las órdenes de sus dentistas.', afecta: 'dentistas' },
          { id: 'ver-ordenes-otros', type: 'toggle', label: 'Dentista ve órdenes de otros dentistas de la matriz', value: false, microcopy: 'Visibilidad cruzada entre dentistas de la misma clínica.', afecta: 'dentistas' },
          { id: 'aprobar-ordenes', type: 'toggle', label: 'Matriz aprueba órdenes de sus dentistas', value: true, microcopy: 'Las órdenes de los dentistas requieren aprobación de la matriz.', afecta: 'ordenes' },
        ],
      },
      {
        id: 'doctores-independientes',
        title: 'Doctores independientes',
        description: 'Dentistas sin clínica matriz que levantan órdenes directo al laboratorio.',
        fields: [
          { id: 'permitir-independientes', type: 'toggle', label: 'Aceptar doctores sin clínica', value: true, microcopy: 'Permite registrar doctores que no pertenecen a una clínica matriz.', afecta: 'dentistas' },
          { id: 'portal-independientes', type: 'toggle', label: 'Portal para doctores independientes', value: false, microcopy: 'Da a cada doctor independiente su propio portal de seguimiento.' },
        ],
      },
      {
        id: 'estados-clinica',
        title: 'Estados de clínica',
        description: 'Ciclo de vida comercial de una clínica.',
        view: 'estados-clinica',
      },
    ],
  },

  // 6. Catálogos técnicos
  {
    id: 'catalogos',
    label: 'Catálogos técnicos',
    icon: 'BookOpen',
    description: 'Tipos de trabajo, materiales, colores dentales y más.',
    sections: [
      {
        id: 'tipos-trabajo',
        title: 'Tipos de trabajo',
        description: 'Categorías principales de las órdenes.',
        view: 'catalogo',
        catalogKey: 'tiposTrabajo',
      },
      {
        id: 'materiales',
        title: 'Materiales',
        description: 'Insumos y materiales utilizados en producción.',
        view: 'catalogo',
        catalogKey: 'materiales',
      },
      {
        id: 'colores',
        title: 'Colores dentales',
        description: 'Escalas de color (VITA, etc.) usadas en los casos.',
        view: 'catalogo',
        catalogKey: 'colores',
      },
    ],
  },

  // 7. Precios y segmentos de cliente
  {
    id: 'precios',
    label: 'Precios y segmentos',
    icon: 'Tags',
    description: 'Listas de precios, segmentos y reglas comerciales.',
    sections: [
      {
        id: 'segmentos',
        title: 'Segmentos de cliente',
        description: 'Agrupaciones de doctores/clínicas con condiciones comerciales.',
        view: 'segmentos',
      },
      {
        id: 'listas',
        title: 'Listas de precios',
        description: 'Precios base por tipo de trabajo y segmento. Datos de ejemplo.',
        view: 'listas-precios',
      },
      {
        id: 'reglas-precio',
        title: 'Reglas de precio',
        description: 'Cómo se asigna el precio a una orden.',
        fields: [
          { id: 'precio-por-segmento', type: 'toggle', label: 'Precio según segmento del cliente', value: true, microcopy: 'Usa la lista de precios del segmento del dentista.', afecta: 'finanzas' },
          { id: 'redondeo', type: 'select', label: 'Redondeo de precios', value: 'entero', options: [{ value: 'entero', label: 'Entero más cercano' }, { value: 'decena', label: 'Decena más cercana' }, { value: 'exacto', label: 'Sin redondeo' }], microcopy: 'Cómo se redondea el total de una orden.' },
          { id: 'iva', type: 'toggle', label: 'Incluir IVA en los precios', value: true, microcopy: 'Muestra precios con IVA incluido en el portal y los documentos.', afecta: 'finanzas' },
        ],
      },
    ],
  },

  // 8. Estaciones y rutas de producción
  {
    id: 'estaciones',
    label: 'Estaciones y rutas',
    icon: 'Workflow',
    description: 'Flujo productivo por estaciones y reglas del tablero.',
    sections: [
      {
        id: 'flujo',
        title: 'Estaciones del flujo productivo',
        description: 'Orden en el que una orden avanza por el laboratorio.',
        view: 'estaciones',
      },
      {
        id: 'reglas-kanban',
        title: 'Reglas del tablero',
        description: 'Comportamiento del tablero de Producción.',
        fields: [
          { id: 'avance-auto', type: 'toggle', label: 'Avance automático al completar estación', value: false, microcopy: 'Mueve la orden a la siguiente estación al marcarla completa.', afecta: 'produccion' },
          { id: 'devolucion', type: 'toggle', label: 'Permitir devolución de estación', value: true, microcopy: 'Permite regresar una orden a la estación anterior.', afecta: 'produccion' },
          { id: 'entregadas-kanban', type: 'toggle', label: 'Ocultar entregadas del tablero', value: true, microcopy: 'Las órdenes entregadas no aparecen en el Kanban.', afecta: 'produccion' },
          { id: 'tiempo-estacion', type: 'toggle', label: 'Medir tiempo por estación', value: true, microcopy: 'Registra cuánto tiempo pasa cada orden en cada estación.', afecta: 'produccion' },
        ],
      },
    ],
  },

  // 9. Nómina por destajo (RH)
  {
    id: 'nomina-destajo',
    label: 'Nómina por destajo',
    icon: 'Coins',
    description: 'Tarifas, reglas y ajustes que RH define para el pago por destajo. Producción genera la evidencia; Finanzas paga el resultado aprobado.',
    sections: [
      {
        id: 'tarifas-destajo',
        title: 'Tarifas por destajo',
        description: 'Tarifa base por unidad según estación, tipo de trabajo y rol. Pesos MXN · datos de ejemplo.',
        view: 'tarifas-destajo',
      },
      {
        id: 'reglas-especialidad',
        title: 'Reglas por especialidad',
        description: 'Multiplicadores de complejidad y porcentaje default de colaborador por tipo de trabajo.',
        view: 'reglas-especialidad',
      },
      {
        id: 'reglas-estacion',
        title: 'Reglas por estación',
        description: 'Comportamiento del cálculo de destajo en cada estación.',
        fields: [
          { id: 'pagar-parcial', type: 'toggle', label: 'Pagar estaciones con completitud parcial', value: false, microcopy: 'Si se activa, una estación parcial se paga proporcional. Por defecto solo se paga trabajo completo.', afecta: 'finanzas' },
          { id: 'redondeo-destajo', type: 'select', label: 'Redondeo del pago por estación', value: 'entero', options: [{ value: 'entero', label: 'Entero más cercano' }, { value: 'decena', label: 'Decena más cercana' }, { value: 'exacto', label: 'Sin redondeo' }], microcopy: 'Cómo se redondea el monto de cada estación.', afecta: 'finanzas' },
          { id: 'tiempo-como-trabajo', type: 'toggle', label: 'Considerar tiempo como trabajo pagable', value: false, danger: true, microcopy: 'Por defecto el tiempo de espera NO es trabajo pagable. Activar solo si una estación se paga por minuto de trabajo efectivo.', afecta: 'produccion' },
        ],
      },
      {
        id: 'reglas-empleado',
        title: 'Reglas por empleado / rol',
        description: 'Asignaciones de responsable por estación y nivel de complejidad habitual. Datos de ejemplo.',
        view: 'reglas-empleado',
      },
      {
        id: 'ajustes-destajo',
        title: 'Bonos y penalizaciones',
        description: 'Ajustes globales que RH configura y Finanzas respeta al aprobar.',
        view: 'ajustes-destajo',
      },
    ],
  },

  // 10. Calidad y checklist
  {
    id: 'calidad',
    label: 'Calidad y checklist',
    icon: 'ShieldCheck',
    description: 'Checklist de inspección, no conformidades y retrabajos.',
    sections: [
      {
        id: 'checklist',
        title: 'Checklist de inspección final',
        description: 'Puntos que se verifican antes de entregar una orden.',
        view: 'checklist',
      },
      {
        id: 'no-conformidades',
        title: 'No conformidades y retrabajos',
        description: 'Categorías y reglas de registro.',
        fields: [
          { id: 'obligar-causa', type: 'toggle', label: 'Causa obligatoria al registrar no conformidad', value: true, microcopy: 'Pide una causa clasificada al abrir una no conformidad.', afecta: 'produccion' },
          { id: 'retrabajo-estacion', type: 'toggle', label: 'Devolver a estación específica al retrabajar', value: true, microcopy: 'El retrabajo regresa la orden a una estación definida.', afecta: 'produccion' },
          { id: 'tipos-nc', type: 'select', label: 'Tipos de no conformidad', value: '5', options: [{ value: '3', label: '3 categorías' }, { value: '5', label: '5 categorías' }, { value: '7', label: '7 categorías' }], microcopy: 'Número de categorías disponibles al clasificar.' },
        ],
      },
    ],
  },

  // 10. Inventarios, almacenes y ubicaciones
  {
    id: 'inventarios',
    label: 'Inventarios y almacenes',
    icon: 'Warehouse',
    description: 'Almacenes, ubicaciones, unidades y reglas de stock.',
    sections: [
      {
        id: 'almacenes',
        title: 'Almacenes y ubicaciones',
        description: 'Dónde se guardan los materiales y productos.',
        view: 'almacenes',
      },
      {
        id: 'unidades',
        title: 'Unidades de medida',
        description: 'Unidades usadas en existencias y movimientos.',
        view: 'catalogo',
        catalogKey: 'unidades',
      },
      {
        id: 'reglas-stock',
        title: 'Reglas de stock',
        description: 'Comportamiento de existencias y reorden.',
        fields: [
          { id: 'reorden-auto', type: 'toggle', label: 'Alerta automática de reorden', value: true, microcopy: 'Avisa cuando un material baja de su punto de reorden.', afecta: 'inventarios' },
          { id: 'lotes', type: 'toggle', label: 'Control por lotes y caducidades', value: true, microcopy: 'Registra lote y caducidad de los materiales.', afecta: 'inventarios' },
          { id: 'negativo', type: 'toggle', label: 'Permitir existencias negativas', value: false, danger: true, microcopy: 'Permite consumir material aunque no haya stock registrado. No recomendado.', afecta: 'inventarios' },
          { id: 'conteo-ciclico', type: 'select', label: 'Conteos cíclicos', value: 'mensual', options: [{ value: 'semanal', label: 'Semanal' }, { value: 'mensual', label: 'Mensual' }, { value: 'trimestral', label: 'Trimestral' }], microcopy: 'Frecuencia sugerida para conteos de inventario.' },
        ],
      },
    ],
  },

  // 11. Equipos, mantenimiento y activos
  {
    id: 'equipos',
    label: 'Equipos y activos',
    icon: 'Wrench',
    description: 'Mantenimiento preventivo, criticidad y vida útil.',
    sections: [
      {
        id: 'mantenimiento',
        title: 'Mantenimiento preventivo',
        description: 'Reglas para el plan de mantenimiento de equipos.',
        fields: [
          { id: 'recordatorio-mtto', type: 'toggle', label: 'Recordatorio previo a mantenimiento', value: true, microcopy: 'Avisa días antes de cada mantenimiento programado.', afecta: 'equipos' },
          { id: 'dias-recordatorio', type: 'number', label: 'Días de anticipación', value: 7, microcopy: 'Cuántos días antes se envía el recordatorio.' },
          { id: 'bloqueo-falla', type: 'toggle', label: 'Bloquear producción en falla crítica', value: true, microcopy: 'Impide asignar órdenes a un equipo en falla crítica.', afecta: 'equipos' },
        ],
      },
      {
        id: 'activos',
        title: 'Activos y depreciación',
        description: 'Parámetros contables de los equipos.',
        fields: [
          { id: 'metodo-depreciacion', type: 'select', label: 'Método de depreciación', value: 'linea', options: [{ value: 'linea', label: 'Línea recta' }, { value: 'acelerada', label: 'Acelerada' }], microcopy: 'Método para calcular depreciación.', afecta: 'finanzas' },
          { id: 'vida-util-default', type: 'number', label: 'Vida útil por defecto (años)', value: 5, microcopy: 'Vida contable sugerida al dar de alta un equipo.' },
          { id: 'reserva-reposicion', type: 'toggle', label: 'Calcular reserva de reposición', value: true, microcopy: 'Estima una reserva para reponer equipos al fin de su vida útil.', afecta: 'finanzas' },
        ],
      },
    ],
  },

  // 12. Logística, rutas, zonas y entregas
  {
    id: 'logistica',
    label: 'Logística y entregas',
    icon: 'Truck',
    description: 'Zonas, rutas, mensajeros y confirmación de entrega.',
    sections: [
      {
        id: 'zonas',
        title: 'Zonas de entrega',
        description: 'Agrupaciones geográficas para rutas.',
        view: 'catalogo',
        catalogKey: 'zonas',
      },
      {
        id: 'rutas',
        title: 'Rutas y mensajeros',
        description: 'Reglas de despacho y confirmación.',
        fields: [
          { id: 'consolidar-ruta', type: 'toggle', label: 'Consolidar entregas por ruta', value: true, microcopy: 'Agrupa varias órdenes en una misma ruta de entrega.', afecta: 'logistica' },
          { id: 'confirmar-recepcion', type: 'toggle', label: 'Confirmar recepción en clínica', value: true, microcopy: 'Pide confirmación de quien recibe la orden en la clínica.', afecta: 'logistica' },
          { id: 'ventana-entrega', type: 'select', label: 'Ventana de entrega', value: 'am', options: [{ value: 'am', label: 'Matutina' }, { value: 'pm', label: 'Vespertina' }, { value: 'flex', label: 'Flexible' }], microcopy: 'Franja horaria preferida para entregas.' },
        ],
      },
    ],
  },

  // 13. Finanzas, cobranza y políticas comerciales
  {
    id: 'finanzas',
    label: 'Finanzas y cobranza',
    icon: 'Coins',
    description: 'Políticas de crédito, cobranza y facturación.',
    sections: [
      {
        id: 'credito',
        title: 'Política de crédito',
        description: 'Condiciones de pago y vencimiento.',
        fields: [
          { id: 'dias-credito-default', type: 'number', label: 'Días de crédito por defecto', value: 30, microcopy: 'Plazo de pago sugerido al abrir una cuenta.', afecta: 'finanzas' },
          { id: 'tope-credito', type: 'toggle', label: 'Validar tope de crédito al ingresar orden', value: true, microcopy: 'Avisa si una orden excede el tope de crédito del cliente.', afecta: 'finanzas' },
          { id: 'bloquear-vencido', type: 'toggle', label: 'Bloquear nuevas órdenes con saldo vencido', value: false, danger: true, microcopy: 'Impide ingresar órdenes si el cliente tiene saldo vencido. Medida estricta.', afecta: 'ordenes' },
        ],
      },
      {
        id: 'cobranza',
        title: 'Cobranza y aging',
        description: 'Buckets de antigüedad y alertas.',
        fields: [
          { id: 'buckets', type: 'select', label: 'Buckets de aging', value: '4', options: [{ value: '4', label: '1–30 / 30–60 / 60–90 / 90+' }, { value: '3', label: '1–30 / 30–60 / 60+' }], microcopy: 'Cómo se agrupa la cartera vencida.', afecta: 'finanzas' },
          { id: 'alerta-vencido', type: 'toggle', label: 'Alerta ejecutiva de cartera vencida', value: true, microcopy: 'Muestra cartera vencida en Inteligencia de Negocios.', afecta: 'inteligencia-negocios' },
        ],
      },
      {
        id: 'facturacion',
        title: 'Facturación',
        description: 'Datos fiscales para emitir comprobantes.',
        fields: [
          { id: 'serie-factura', type: 'text', label: 'Serie de factura', value: 'A', microcopy: 'Serie con la que se numeran las facturas.' },
          { id: 'folio-inicial', type: 'number', label: 'Folio inicial', value: 1, microcopy: 'Primer folio de la serie actual.' },
          { id: 'metodo-pago-default', type: 'select', label: 'Método de pago por defecto', value: '99', options: [{ value: '01', label: 'Efectivo' }, { value: '03', label: 'Transferencia' }, { value: '99', label: 'Por definir' }], microcopy: 'Método de pago sugerido al facturar.' },
        ],
      },
    ],
  },

  // 14. Inteligencia de negocios
  {
    id: 'inteligencia',
    label: 'Inteligencia de negocios',
    icon: 'BarChart3',
    description: 'KPIs, alertas ejecutivas y salud del dato.',
    sections: [
      {
        id: 'kpis',
        title: 'Indicadores (KPIs)',
        description: 'Qué indicadores se calculan y con qué periodicidad.',
        fields: [
          { id: 'periodo-default', type: 'select', label: 'Periodo por defecto', value: 'mes', options: [{ value: 'hoy', label: 'Hoy' }, { value: 'semana', label: 'Semana' }, { value: 'mes', label: 'Mes' }], microcopy: 'Periodo inicial al abrir Inteligencia.', afecta: 'inteligencia-negocios' },
          { id: 'meta-produccion', type: 'number', label: 'Meta de producción diaria (órdenes)', value: 12, microcopy: 'Referencia para el indicador de producción.' },
          { id: 'margen-meta', type: 'number', label: 'Meta de margen de contribución (%)', value: 35, microcopy: 'Referencia para el indicador de rentabilidad.' },
        ],
      },
      {
        id: 'alertas-int',
        title: 'Alertas ejecutivas',
        description: 'Qué alertas se muestran y sus umbrales.',
        fields: [
          { id: 'umbral-vencido', type: 'number', label: 'Monto mínimo de cartera vencida a alertar', value: 5000, microcopy: 'Umbral en pesos para activar la alerta de cartera.', afecta: 'inteligencia-negocios' },
          { id: 'clientes-inactivos', type: 'toggle', label: 'Alerta de clientes sin compra reciente', value: true, microcopy: 'Muestra clientes inactivos por rangos de días.', afecta: 'inteligencia-negocios' },
          { id: 'skus-criticos', type: 'toggle', label: 'Alerta de SKUs críticos', value: true, microcopy: 'Muestra materiales bajo el punto de reorden.', afecta: 'inteligencia-negocios' },
        ],
      },
      {
        id: 'salud-dato',
        title: 'Salud del dato',
        description: 'Cobertura y frescura de la información.',
        fields: [
          { id: 'frescura', type: 'select', label: 'Frescura esperada', value: 'tiempo-real', options: [{ value: 'tiempo-real', label: 'Tiempo real' }, { value: 'diaria', label: 'Diaria' }], microcopy: 'Qué tan actualizada debe estar la información.' },
          { id: 'cobertura-min', type: 'number', label: 'Cobertura mínima (%)', value: 90, microcopy: 'Porcentaje mínimo de datos completos para considerar confiable un KPI.' },
        ],
      },
    ],
  },

  // 15. Notificaciones
  {
    id: 'notificaciones',
    label: 'Notificaciones',
    icon: 'Bell',
    description: 'Qué avisos se generan, por qué canal y a quién.',
    sections: [
      {
        id: 'canales',
        title: 'Canales',
        description: 'Dónde se entregan las notificaciones.',
        fields: [
          { id: 'canal-panel', type: 'toggle', label: 'Notificaciones en el panel', value: true, microcopy: 'Avisos dentro del sistema (campana superior).' },
          { id: 'canal-correo', type: 'toggle', label: 'Notificaciones por correo', value: true, microcopy: 'Envía avisos al correo del usuario.' },
          { id: 'canal-push', type: 'toggle', label: 'Notificaciones push (móvil)', value: false, microcopy: 'Avisos en dispositivo móvil cuando esté disponible.' },
        ],
      },
      {
        id: 'eventos',
        title: 'Eventos que generan aviso',
        description: 'Qué sucesos disparan una notificación.',
        view: 'eventos-notif',
      },
    ],
  },

  // 16. Seguridad, privacidad y auditoría
  {
    id: 'seguridad',
    label: 'Seguridad y auditoría',
    icon: 'ShieldAlert',
    description: 'Auditoría de acciones, retención de datos y privacidad.',
    sections: [
      {
        id: 'auditoria',
        title: 'Registro de auditoría',
        description: 'Quién hizo qué y cuándo. Datos de ejemplo.',
        view: 'auditoria',
      },
      {
        id: 'privacidad',
        title: 'Privacidad y datos',
        description: 'Tratamiento de datos personales de pacientes y doctores.',
        fields: [
          { id: 'retencion', type: 'select', label: 'Retención de historial de órdenes', value: '3', options: [{ value: '1', label: '1 año' }, { value: '2', label: '2 años' }, { value: '3', label: '3 años' }], microcopy: 'Tiempo que se conservan las órdenes entregadas.' },
          { id: 'anonimizar', type: 'toggle', label: 'Disociar datos de paciente al expirar', value: true, microcopy: 'Oculta los datos personales del paciente tras el periodo de retención.' },
          { id: 'exportar-datos', type: 'toggle', label: 'Permitir exportar datos de la cuenta', value: true, microcopy: 'Permite descargar la información del laboratorio.' },
        ],
      },
      {
        id: 'acciones-peligrosas',
        title: 'Acciones peligrosas',
        description: 'Operaciones que afectan a todo el sistema. Requieren confirmación.',
        fields: [
          { id: 'purgar-entregadas', type: 'dangerToggle', label: 'Purgar órdenes entregadas antiguas', value: false, danger: true, microcopy: 'Elimina las órdenes entregadas fuera del periodo de retención. No se puede deshacer.' },
          { id: 'reiniciar-config', type: 'dangerToggle', label: 'Restablecer configuración a valores de fábrica', value: false, danger: true, microcopy: 'Devuelve todos los parámetros a su valor inicial. No afecta a las órdenes ni a los clientes.' },
        ],
      },
    ],
  },
];

// ── Datos mock para vistas tabulares ──

export const USUARIOS = [
  { id: 'U-01', nombre: 'Ana García', correo: 'ana.garcia@example.invalid', rol: 'Administrador', estado: 'activo', ultimo: 'Hace 5 min' },
  { id: 'U-02', nombre: 'Luis Torres', correo: 'luis.torres@example.invalid', rol: 'Producción', estado: 'activo', ultimo: 'Hace 2 h' },
  { id: 'U-03', nombre: 'Marta Ruiz', correo: 'marta.ruiz@example.invalid', rol: 'Finanzas', estado: 'activo', ultimo: 'Ayer' },
  { id: 'U-04', nombre: 'Carlos Díaz', correo: 'carlos.diaz@example.invalid', rol: 'Calidad', estado: 'activo', ultimo: 'Hace 3 días' },
  { id: 'U-05', nombre: 'Sofía Lima', correo: 'sofia.lima@example.invalid', rol: 'Solo lectura', estado: 'suspendido', ultimo: 'Hace 2 semanas' },
];

export const ROLES = [
  { id: 'R-01', rol: 'Administrador', descripcion: 'Acceso total a configuración y todos los módulos.', permisos: 'Todos los módulos · lectura y edición' },
  { id: 'R-02', rol: 'Producción', descripcion: 'Gestiona el tablero y el avance de órdenes.', permisos: 'Órdenes, Producción, Equipos · lectura y edición' },
  { id: 'R-03', rol: 'Finanzas', descripcion: 'Cuentas por cobrar, cobranza y reportes financieros.', permisos: 'Finanzas, Dentistas (saldos) · lectura y edición' },
  { id: 'R-04', rol: 'Calidad', descripcion: 'Inspección, no conformidades y retrabajos.', permisos: 'Producción (calidad), Equipos · lectura y edición' },
  { id: 'R-05', rol: 'Solo lectura', descripcion: 'Consulta sin modificar.', permisos: 'Todos los módulos · solo lectura' },
];
