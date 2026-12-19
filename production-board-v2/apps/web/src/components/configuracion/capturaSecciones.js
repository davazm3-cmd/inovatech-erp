// Explicit configuration only; no initial/factory values. Samples live exclusively in tests.
const opciones=items=>items.map(([value,label])=>({value,label}));
const integer=(id,label,nullable=false)=>({id,type:'int',label,min:1,max:2147483647,nullable});
const porcentaje={pattern:/^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/,patternHint:'De 0 a 100, hasta cuatro decimales.',sufijo:'%'};
const HORA=/^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const fechas=(id,label)=>({id,type:'lista',label,agregar:'Agregar fecha',vacio:'Sin fechas declaradas.',fields:[{id:'fecha',type:'date',label:'Fecha'},{id:'descripcion',type:'text',label:'Descripción',required:true,max:120}]});
const seccion=(scope,title,fields,description='El laboratorio debe definir estos valores; no se proponen valores de fábrica.')=>({id:scope.replaceAll('.','-'),kind:'ambito',scope,title,description,fields});
export const CAPTURA_CATEGORIAS=[{id:'captura-ordenes',label:'Captura de órdenes',icon:'BookOpen',description:'Calendario, presupuestos y reglas de captura del laboratorio.',sections:[
 seccion('laboratorio.calendario','Calendario laboral',[
  {id:'vigente_desde',type:'date',label:'Vigente desde',aplica:'Se usa el calendario vigente para proponer fechas compromiso.'},
  {id:'dias_laborables',type:'multi',label:'Días laborables',max:7,options:opciones([[1,'Lunes'],[2,'Martes'],[3,'Miércoles'],[4,'Jueves'],[5,'Viernes'],[6,'Sábado'],[7,'Domingo']])},
  {id:'horario_inicio',type:'text',label:'Hora de inicio del horario de trabajo',nullable:true,max:5,pattern:HORA,patternHint:'Hora en formato HH:MM (24 h), por ejemplo 08:00.',
   microcopy:'Hora local del laboratorio. Vacío: el aviso de Resguardo queda apagado.',
   validar:p=>(p.horario_inicio&&!p.horario_fin?'Falta la hora de fin.':p.horario_inicio&&p.horario_fin&&p.horario_inicio>=p.horario_fin?'La hora de inicio debe ser anterior a la de fin.':null)},
  {id:'horario_fin',type:'text',label:'Hora de fin del horario de trabajo',nullable:true,max:5,pattern:HORA,patternHint:'Hora en formato HH:MM (24 h), por ejemplo 18:30.',
   validar:p=>(p.horario_fin&&!p.horario_inicio?'Falta la hora de inicio.':null)},
  fechas('dias_no_laborables','Días cerrados (feriados)'),fechas('dias_abiertos_extraordinarios','Aperturas extraordinarias')],
  'La instalación trae lunes a viernes, de 8:00 a 18:30, sin feriados capturados. Ajusta aquí los días, el horario y los días cerrados del laboratorio.'),
 seccion('ordenes.presupuestos','Vigencia de presupuestos',[{...integer('vigencia_dias','Días de vigencia'),aplica:'Lo usa la publicación del presupuesto.'}]),
 seccion('ordenes.duplicados','Ventana de duplicados',[
  {...integer('valor','Duración'),aplica:'Lo usa el detector transaccional de duplicados al enviar o aceptar.'},
  {id:'unidad',type:'select',label:'Unidad',options:opciones([['horas','Horas'],['dias_calendario','Días calendario'],['dias_habiles','Días hábiles']])}]),
 seccion('captura.cantidades','Tope de cantidad por línea',[{...integer('tope_por_linea','Máximo por línea',true),nullLabel:'Sin tope',microcopy:'Vacío: sin tope.',aplica:'Captura de orden'}]),
 seccion('captura.dias_habiles_tipo','Días hábiles por tipo de trabajo',['fija','removible','implante','barras','modelos'].map(t=>({...integer(t,`Días hábiles de ${({fija:'prótesis fija',removible:'prótesis removible',implante:'implante',barras:'barras',modelos:'modelos'})[t]}`,true),min:0,max:365,nullLabel:'Sin días',microcopy:t==='fija'?'Días que se toman cuando un concepto no tiene días propios.':undefined,aplica:'Fecha compromiso propuesta (respuesta 5 del cuestionario).'}))),
 seccion('ordenes.alertas','Alerta de órdenes por aceptar',[{...integer('dias_por_aceptar','Días en «Por aceptar» antes de avisar',true),nullLabel:'Sin alerta',microcopy:'Vacío: sin alerta.',aplica:'Órdenes de trabajo'}]),
 {...seccion('captura.pieza_adicional','Concepto de pieza adicional',[{id:'concepto_id',type:'select',label:'Concepto que cobra cada pieza adicional',nullable:true,nullLabel:'Sin concepto elegido',
  options:ctx=>(ctx.catalogos?.conceptos_pieza??[]).map(x=>({value:x.code,label:x.active?x.label:`${x.label} (inactivo)`,disabled:!x.active})),
  microcopy:'Solo aparecen los conceptos de Captura que cobran por pieza.',
  aplica:'Cotización de la orden (R-76).'}]),fuentes:['conceptos']},
 seccion('captura.terminacion_cervical','Terminación cervical en la captura',[{id:'mostrar',type:'toggle',label:'Mostrar el paso «Terminación cervical»',aplica:'Captura de orden: con el ajuste apagado (de fábrica) el paso no aparece y los siguientes se recorren.'}]),
 seccion('captura.removible','Aviso de removible unilateral',[{id:'mostrar_aviso_unilateral',type:'toggle',label:'Mostrar aviso de diseño unilateral',aplica:'Aviso clínico del odontograma y del reporte clínico (V-162).'}]),
 seccion('ordenes.pruebas','Plan de pruebas',[
  {id:'admite_otro',type:'toggle',label:'Permitir prueba «Otro»',aplica:'Solo al agregar una prueba suelta a una orden ya guardada.'},
  {...integer('maximo_por_trabajo','Máximo de pruebas activas por trabajo',true),min:2,nullLabel:'Sin límite declarado',aplica:'Se valida al registrar una prueba. No puede ser menor que 2: la prueba de resina se puede repetir.'}],
  'Las pruebas se capturan en texto libre: el dentista escribe qué pruebas requiere, al crear la orden y al repetirla. «Permitir prueba Otro» ya no limita eso.'),
 seccion('ordenes.repeticion','Tratos de repetición',[{id:'motivos',type:'lista',pendiente:true,microcopy:'El ámbito se guarda; falta integrar la creación nativa de repetición y su trato financiero.',label:'Tratos por código de motivo',agregar:'Agregar motivo',vacio:'Ningún trato configurado.',fields:[
  {id:'codigo',type:'text',label:'Código del catálogo motivos_repeticion',required:true,max:80,pattern:/^[a-z0-9][a-z0-9_.-]{0,79}$/,patternHint:'Código técnico estable del catálogo del laboratorio.'},
  {id:'trato',type:'select',label:'Trato de cobro',options:opciones([['cobro_completo','Cobro completo'],['sin_cargo','Sin cargo'],['descuento','Descuento']])},
  {id:'pct',type:'texto-num',label:'Porcentaje (solo descuento)',nullable:true,...porcentaje,microcopy:'Vacío: cobro completo o sin cargo.'}]}]),
]}];
