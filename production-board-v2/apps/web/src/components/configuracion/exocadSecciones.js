export const EXOCAD_PARAMETROS={id:'exocad-parametros',kind:'ambito',scope:'exocad.exportacion',title:'Parámetros de instalación exocad',description:'Declaraciones propias versionadas; no acreditan compatibilidad con exocad. Sin valores de fábrica.',fields:[
{id:'patient_label',type:'select',label:'Referencia de paciente',options:[{value:'nombre',label:'Nombre o referencia capturada'},{value:'folio',label:'Folio de la orden'}]},
{id:'dental_db_build_date',type:'text',label:'DentalDBBuildDate confirmado',required:true,max:100},
{id:'dental_db_product_name',type:'text',label:'DentalDBProductName confirmado',required:true,max:200},
{id:'database_guid',type:'text',label:'DatabaseGUID de la instalación',required:true,max:36,pattern:/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,patternHint:'Identificador de esta instalación.'},
{id:'antagonist_material_name',type:'text',label:'Nombre de material antagonista confirmado',required:true,max:100},
{id:'work_params_required',type:'toggle',label:'Archivo de parámetros de trabajo requerido por la instalación',microcopy:'Solo según la comprobación de apertura; si se activa, el archivo es obligatorio.'},
{id:'work_params_attachment_id',type:'text',label:'Archivo de parámetros de trabajo propio de esta instalación',nullable:true,max:36,pattern:/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i},
{id:'work_params_sha',type:'text',label:'Verificación del archivo de parámetros',nullable:true,max:28,pattern:/^[A-Za-z0-9+/]{27}=$/,patternHint:'Se calcula al registrar el archivo propio.'},
{id:'implant_types',type:'grupo',label:'ImplantType por retención',fields:[{id:'atornillada_directa',type:'text',label:'Atornillada directa: valor confirmado',nullable:true,max:100}]},
{id:'color_codes',type:'registro',label:'Equivalencias de color propias',keyLabel:'Clave catálogo:código',keyPattern:/^[\s\S]{0,200}$/,keyHint:'Clave exacta declarada en el catálogo; hasta 200 caracteres.',value:{type:'text',required:true,max:100},vacio:'Sin equivalencias; el exportador bloquea colores sin pareja confirmada.'}
]};
