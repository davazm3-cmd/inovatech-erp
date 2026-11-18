import {z} from 'zod';
import {uuid} from '../contracts.js';

// Ámbitos de configuración del destajo y de la nómina productiva (Configuración → Nómina por destajo). Toda cifra es
// política del laboratorio y NO está confirmada (payroll.contract.md §3): la semilla carga valores de EJEMPLO del
// prototipo. Los ámbitos de cálculo llevan `vigente_desde`: a cada participación se le aplica la versión con la mayor
// fecha de vigencia que no supere la fecha de su trabajo (empate: la revisión más reciente, que corrige a la anterior).
// Dinero, factores y porcentajes viajan como texto decimal y se calculan en numeric de PostgreSQL.
const fecha = z.iso.date();
const codigo = z.string().regex(/^[a-z][a-z0-9_]{1,30}$/);
const nodo = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const dinero = z.string().max(15).regex(/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/);
const factor = z.string().max(9).regex(/^(0|[1-9][0-9]{0,2})(\.[0-9]{1,4})?$/);
const porcentaje = z.string().max(8).regex(/^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/);
const complejidad = z.enum(['simple', 'media', 'alta']);
const multiplicadores = z.strictObject({simple: factor, media: factor, alta: factor});
const unico = (lista, clave) => new Set(lista.map(clave)).size === lista.length;

const LEER = ['configuracion.leer', 'destajo.leer', 'destajo.configurar', 'nomina.leer'];
const ESCRIBIR = ['configuracion.gestionar', 'destajo.configurar'];
// «Alguno de» con conjunciones: cada opción es un permiso o una lista que exige todos sus permisos. Los evaluadores comunes
// (modulos/ajustes.js y modulos/destajo.js) preguntan `escribir.some(p => labScope(auth, p))`; aquí `some` compone la
// conjunción sin cambiar ese contrato (también expone `length`, que exige el registro de ámbitos).
const algunoDe = (...opciones) => Object.freeze({length: opciones.length, opciones,
  some: tiene => opciones.some(o => (Array.isArray(o) ? o.every(tiene) : tiene(o)))});

// `prioridad_urgente` ya no se ofrece (David, 2026-11-18: la prioridad solo es normal o alta); se sigue aceptando para que las versiones
// de configuración ya guardadas y las instantáneas históricas de destajo (que conservan 'urgente') se lean y se calculen igual.
export const CONDICIONES_AJUSTE = ['prioridad_urgente', 'prioridad_alta', 'marca_bono_calidad', 'marca_penalizacion_retrabajo', 'marca_penalizacion_nc', 'repeticion'];
// Reglas de cuatro ojos de la política de nómina (AUD-09; la quinta es de AUD-23), con el texto que las nombra en pantalla, en los
// rechazos y en la bitácora. Vienen encendidas: una clave ausente cuenta como encendida (src/dominio/destajo.js, reglaActiva).
export const CUATRO_OJOS = Object.freeze({
  prohibir_autoajuste: 'Nadie registra un ajuste a su propia ficha',
  separar_ajuste_y_aprobacion: 'Quien aprueba un periodo con ajustes no es quien los registró',
  separar_aprobacion_y_pago: 'Quien paga no es quien aprobó',
  separar_pago_y_reverso: 'El reverso de un pago lo autoriza otra persona',
  separar_cancelacion_con_ajustes: 'Cancelar un periodo con ajustes de otra persona (o en la ficha propia) lo autoriza otra persona',
});
// AUD-32 (David, 2026-10-07): «Quien calcula no aprueba» es una regla de separación anterior a AUD-09; apagarla también exige
// «Política de nómina», como las de cuatro ojos, y encenderla sigue como antes. No tiene valor de fábrica (el esquema la exige y
// la aprobación la aplica solo si está en true), así que sin versión guardada cuenta como apagada (`sinValorDeFabrica` en
// modulos/ajustes.js): la primera versión puede traerla apagada sin el permiso, como antes. AUD-46 (2026-10-07): apagada, se lista y
// se audita como las de cuatro ojos (src/dominio/destajo.js recorre PROTEGIDAS_AL_APAGAR).
export const PROTEGIDAS_AL_APAGAR = Object.freeze({...CUATRO_OJOS, separar_calculo_y_aprobacion: 'Quien calcula no aprueba'});

export const AMBITOS = {
  // Tarifa por unidad de pago (pieza) por estación × línea, con excepción opcional por nodo de ruta. La complejidad
  // entra por su multiplicador (destajo.reglas_especialidad). `colaborador` es la tarifa de referencia del prototipo:
  // NO interviene mientras el reparto entre colaboradores sea por porcentaje (decisión pendiente R-DES-05).
  'destajo.tarifas': {modulo: 'destajo', titulo: 'Tarifas de destajo', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      vigente_desde: fecha,
      tarifas: z.array(z.strictObject({estacion: codigo, linea: codigo, nodo: nodo.nullable(), responsable: dinero, colaborador: dinero.nullable()})).max(600),
    }).refine(v => unico(v.tarifas, t => `${t.estacion}|${t.linea}|${t.nodo ?? ''}`), 'tarifa repetida para la misma estación, línea y nodo')},
  // Multiplicadores de complejidad (globales y, si se indica, por línea/especialidad), complejidad que se usa cuando la
  // participación no la indica y porcentaje de colaborador que se propone cuando no se captura uno explícito.
  'destajo.reglas_especialidad': {modulo: 'destajo', titulo: 'Reglas por especialidad', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      vigente_desde: fecha,
      complejidad_por_defecto: complejidad,
      multiplicadores,
      porcentaje_colaborador_default: porcentaje,
      por_linea: z.record(codigo, z.strictObject({multiplicadores: multiplicadores.optional(), porcentaje_colaborador_default: porcentaje.optional()})),
    })},
  // Dónde puede ser responsable cada persona y su complejidad habitual. No es un permiso de acceso: al registrar o
  // corregir una participación se advierte (o se bloquea, según `aplicacion`) si alguien queda fuera de su regla.
  'destajo.reglas_empleado': {modulo: 'destajo', titulo: 'Reglas por empleado', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      aplicacion: z.enum(['advertir', 'bloquear']),
      reglas: z.array(z.strictObject({staff_id: uuid, rol: z.enum(['responsable', 'colaborador']), estaciones: z.array(codigo).max(30),
        complejidad_base: complejidad.nullable()})).max(500),
    }).refine(v => unico(v.reglas, r => r.staff_id), 'una regla por persona')},
  // Bonos y penalizaciones porcentuales sobre el monto de cada línea. La condición es un hecho registrado (prioridad de
  // la orden, marca de la participación o repetición del nodo); su imputación automática desde Calidad está pendiente.
  'destajo.ajustes': {modulo: 'destajo', titulo: 'Bonos y penalizaciones de destajo', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      vigente_desde: fecha,
      reglas: z.array(z.strictObject({
        codigo: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/), etiqueta: z.string().trim().min(1).max(120), descripcion: z.string().trim().max(300).nullable(),
        tipo: z.enum(['bono', 'penalizacion']), condicion: z.enum(CONDICIONES_AJUSTE), porcentaje,
        aplica_a: z.enum(['todos', 'responsable', 'colaboradores']), activo: z.boolean(),
      })).max(50),
    }).refine(v => unico(v.reglas, r => r.codigo), 'código de regla repetido')},
  // Comportamiento del cálculo (Configuración → «Reglas por estación»): qué evidencia hace pagable una participación,
  // si se paga el trabajo parcial (por las unidades registradas: un parcial sin unidades no se paga, H-08) y el redondeo de
  // cada línea. AUD-16 (David, 2026-10-06): el importe a pagar va siempre en centavos; «Sin redondeo» (exacto) ya no se
  // ofrece. El pago por minuto («tiempo como trabajo») es una decisión pendiente y no puede activarse.
  'destajo.reglas_estacion': {modulo: 'destajo', titulo: 'Reglas de cálculo por estación', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      vigente_desde: fecha,
      evidencia: z.enum(['ninguna', 'declarada', 'archivo']),
      pagar_parcial: z.boolean(),
      redondeo: z.enum(['centavo', 'entero', 'decena']),
      tiempo_como_trabajo: z.literal(false),
    })},
  // Política de la nómina productiva: separación de funciones y métodos con que se registra un pago (sin banco).
  // DEC-5 (§11.23.1) y REQ-10 (H-25): de fábrica la edita Administración (configuracion.gestionar); Finanzas
  // (finanzas.configurar) solo si además tiene «Pagos y costos» (nomina.leer). Recepción la consulta.
  // AUD-09 (David, 2026-10-06), cuatro ojos: nadie se ajusta a sí mismo, quien aprueba un periodo con ajustes no los registró,
  // quien paga no aprobó y el reverso de un pago lo autoriza otra persona (AUD-08). Vienen encendidas: una clave ausente se
  // guarda encendida. Si el laboratorio no tiene dos personas se apagan con el motivo del cambio (bitácora) y cada operación
  // que se apoya en una regla apagada lo deja escrito en su auditoría (src/dominio/destajo.js).
  // AUD-23 (David, 2026-10-06): cancelar un periodo abierto con ajustes de otra persona, o en la ficha de quien cancela, lo autoriza
  // otra persona (separar_cancelacion_con_ajustes, también encendida). Apagar cualquiera de estas reglas exige además el permiso
  // propio «Política de nómina» (nomina.politica), que de fábrica no tiene ningún rol que ajuste, apruebe o pague; lo asigna
  // Administración. Encenderlas y editar los demás campos sigue con el permiso de escritura (modulos/ajustes.js, apagarExige).
  // AUD-32 (David, 2026-10-07): apagar «Quien calcula no aprueba» también lo exige (PROTEGIDAS_AL_APAGAR).
  'nomina.politica': {modulo: 'nomina', titulo: 'Política de nómina productiva', leer: ['configuracion.leer', 'nomina.leer'],
    escribir: algunoDe('configuracion.gestionar', ['finanzas.configurar', 'nomina.leer']),
    apagarExige: {permiso: 'nomina.politica', etiqueta: 'Política de nómina', reglas: PROTEGIDAS_AL_APAGAR,
      sinValorDeFabrica: ['separar_calculo_y_aprobacion']},
    esquema: z.strictObject({
      separar_calculo_y_aprobacion: z.boolean(),
      separar_aprobacion_y_pago: z.boolean(),
      prohibir_autoajuste: z.boolean().default(true),
      separar_ajuste_y_aprobacion: z.boolean().default(true),
      separar_pago_y_reverso: z.boolean().default(true),
      separar_cancelacion_con_ajustes: z.boolean().default(true),
      metodos_pago: z.array(z.enum(['transferencia', 'efectivo'])).min(1).max(2).refine(v => new Set(v).size === v.length, 'método repetido'),
    })},
};
