// Explicit configuration only; no initial/factory values. Samples live exclusively in tests.
const opciones=items=>items.map(([value,label])=>({value,label}));
const integer=(id,label,nullable=false)=>({id,type:'int',label,min:1,max:2147483647,nullable});
const porcentaje={pattern:/^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/,patternHint:'De 0 a 100, hasta cuatro decimales.',sufijo:'%'};
const fechas=(id,label)=>({id,type:'lista',label,agregar:'Agregar fecha',vacio:'Sin fechas declaradas.',fields:[{id:'fecha',type:'date',label:'Fecha'},{id:'descripcion',type:'text',label:'Descripción',required:true,max:120}]});
const seccion=(scope,title,fields)=>({id:scope.replaceAll('.','-'),kind:'ambito',scope,title,description:'El laboratorio debe definir estos valores; no se proponen valores de fábrica.',fields});
export const CAPTURA_CATEGORIAS=[{id:'captura-ordenes',label:'Captura de órdenes',icon:'BookOpen',description:'Calendario, presupuestos y reglas de captura del laboratorio.',sections:[
 seccion('laboratorio.calendario','Calendario laboral',[
  {id:'vigente_desde',type:'date',label:'Vigente desde',aplica:'Se usa el calendario vigente para proponer fechas compromiso.'},
  {id:'dias_laborables',type:'multi',label:'Días laborables',max:7,options:opciones([[1,'Lunes'],[2,'Martes'],[3,'Miércoles'],[4,'Jueves'],[5,'Viernes'],[6,'Sábado'],[7,'Domingo']])},
  fechas('dias_no_laborables','Días cerrados'),fechas('dias_abiertos_extraordinarios','Aperturas extraordinarias')]),
 seccion('comercial.descuento_dentista','Descuento del dentista',[
  {id:'activo',type:'toggle',label:'Aplicar descuento del dentista',microcopy:'Apagado, ningún doctor recibe descuento. Encendido, solo lo reciben los doctores a los que el laboratorio les dé un porcentaje en su ficha (Clientes › Doctores › Descuento del dentista).',aplica:'Lo aplica el motor de cotización.'},
  {id:'aplica_sobre_precio_especial',type:'toggle',label:'Aplicar también sobre precio especial'},
  {id:'tope_pct',type:'texto-num',label:'Porcentaje máximo',...porcentaje}]),
 seccion('ordenes.presupuestos','Vigencia de presupuestos',[{...integer('vigencia_dias','Días de vigencia'),aplica:'Lo usa la publicación del presupuesto.'}]),
 seccion('ordenes.duplicados','Ventana de duplicados',[
  {...integer('valor','Duración'),aplica:'Lo usa el detector transaccional de duplicados al enviar o aceptar.'},
  {id:'unidad',type:'select',label:'Unidad',options:opciones([['horas','Horas'],['dias_calendario','Días calendario'],['dias_habiles','Días hábiles']])}]),
 seccion('captura.cantidades','Tope de cantidad por línea',[{...integer('tope_por_linea','Máximo por línea',true),nullLabel:'Sin tope',microcopy:'Déjelo vacío para aplicar solo el formato. Si se fija, una cantidad mayor se rechaza sin recortarla.',aplica:'Captura de orden'}]),
 {...seccion('captura.urgencia','Segmentos que permiten urgencia',[{id:'segmentos_permiten',type:'multi',label:'Segmentos que pueden pedir urgencia (por ejemplo, Premium)',max:100,
  options:ctx=>(ctx.catalogos?.segmentos??[]).map(x=>({value:x.code,label:x.active?x.label:`${x.label} (inactivo)`,disabled:!x.active})),
  microcopy:'Sin segmentos elegidos, ningún cliente puede pedir urgencia por su segmento; solo el laboratorio la marca al aceptar o la enciende por cliente en «Urgencia por cliente».',
  aplica:'Captura de orden (respuesta 33 del cuestionario).'}]),fuentes:['segmentos']},
 seccion('captura.dias_habiles_tipo','Días hábiles por tipo de trabajo',['fija','removible','implante'].map(t=>({...integer(t,`Días hábiles de ${({fija:'prótesis fija',removible:'prótesis removible',implante:'implante'})[t]}`,true),min:0,max:365,nullLabel:'Sin días',microcopy:t==='fija'?'Lo usa la fecha propuesta cuando un concepto no tiene días propios. Déjelo vacío si el laboratorio aún no lo define: la orden quedará con configuración pendiente.':undefined,aplica:'Fecha compromiso propuesta (respuesta 5 del cuestionario).'}))),
 seccion('ordenes.alertas','Alerta de órdenes por aceptar',[{...integer('dias_por_aceptar','Días en «Por aceptar» antes de avisar',true),nullLabel:'Sin alerta',microcopy:'Déjelo vacío para mostrar solo los días que lleva cada orden. Si se fija, Órdenes de trabajo resalta las que lleguen a ese número de días naturales.',aplica:'Órdenes de trabajo'}]),
 {...seccion('captura.pieza_adicional','Concepto de pieza adicional',[{id:'concepto_id',type:'select',label:'Concepto que cobra cada pieza adicional',nullable:true,nullLabel:'Sin concepto elegido',
  options:ctx=>(ctx.catalogos?.conceptos_pieza??[]).map(x=>({value:x.code,label:x.active?x.label:`${x.label} (inactivo)`,disabled:!x.active})),
  microcopy:'Solo aparecen los conceptos de Captura que cobran por pieza. Sin concepto elegido, la cotización con piezas por encima de las incluidas queda pendiente.',
  aplica:'Cotización de la orden (R-76).'}]),fuentes:['conceptos']},
 seccion('captura.removible','Aviso de removible unilateral',[{id:'mostrar_aviso_unilateral',type:'toggle',label:'Mostrar aviso de diseño unilateral',aplica:'Aviso clínico del odontograma y del reporte clínico (V-162).'}]),
 seccion('ordenes.pruebas','Plan de pruebas',[
  {id:'admite_otro',type:'toggle',label:'Permitir prueba «Otro»',aplica:'Se valida al registrar una prueba.'},
  {...integer('maximo_por_trabajo','Máximo de pruebas activas por trabajo',true),min:2,nullLabel:'Sin límite declarado',aplica:'Se valida al registrar una prueba. No puede ser menor que 2: la prueba de resina se puede repetir.'}]),
 seccion('ordenes.repeticion','Tratos de repetición',[{id:'motivos',type:'lista',pendiente:true,microcopy:'El ámbito se guarda; falta integrar la creación nativa de repetición y su trato financiero.',label:'Tratos por código de motivo',agregar:'Agregar motivo',vacio:'Ningún trato configurado.',fields:[
  {id:'codigo',type:'text',label:'Código del catálogo motivos_repeticion',required:true,max:80,pattern:/^[a-z0-9][a-z0-9_.-]{0,79}$/,patternHint:'Código técnico estable del catálogo del laboratorio.'},
  {id:'trato',type:'select',label:'Trato de cobro',options:opciones([['cobro_completo','Cobro completo'],['sin_cargo','Sin cargo'],['descuento','Descuento']])},
  {id:'pct',type:'texto-num',label:'Porcentaje (sólo descuento)',nullable:true,...porcentaje,microcopy:'Déjelo vacío para cobro completo o sin cargo. Es obligatorio para descuento.'}]}]),
]}];
