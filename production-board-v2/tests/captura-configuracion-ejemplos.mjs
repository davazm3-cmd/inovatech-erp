// Synthetic test fixtures only. Never import into production configuration or seeds.
export const CAPTURA_EJEMPLOS={
 'exocad.exportacion':{patient_label:'folio',dental_db_build_date:'2026-01-01 SINTÉTICO',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:'b1b1b1b1-0000-4000-8000-000000000001',antagonist_material_name:'Antagonista SINTÉTICO',work_params_required:true,work_params_attachment_id:'b1b1b1b1-0000-4000-8000-000000000002',work_params_sha:'AAAAAAAAAAAAAAAAAAAAAAAAAAA=',implant_types:{atornillada_directa:'WithoutAbutment'},color_codes:{'guia-sintetica:tono-sintetico':'COLOR_SINTETICO'}},
 'laboratorio.calendario':{vigente_desde:'2026-10-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[{fecha:'2026-11-02',descripcion:'Cierre sintético'}],dias_abiertos_extraordinarios:[{fecha:'2026-10-17',descripcion:'Apertura sintética'}]},
 'comercial.descuento_dentista':{activo:true,aplica_sobre_precio_especial:false,tope_pct:'25.1250'},
 'ordenes.presupuestos':{vigencia_dias:7},'ordenes.duplicados':{valor:24,unidad:'horas'},
 'captura.cantidades':{tope_por_linea:12},'captura.removible':{mostrar_aviso_unilateral:true},'captura.pieza_adicional':{concepto_id:'c0c0c0c0-0000-4000-8000-000000000011'},
 'ordenes.pruebas':{admite_otro:true,maximo_por_trabajo:null},
 'ordenes.repeticion':{motivos:[{codigo:'sintetico-sin-cargo',trato:'sin_cargo',pct:null},{codigo:'sintetico-descuento',trato:'descuento',pct:'50.1250'},{codigo:'sintetico-completo',trato:'cobro_completo',pct:null}]},
 'ordenes.alertas':{dias_por_aceptar:3},
 'captura.urgencia':{segmentos_permiten:[]},
 'captura.dias_habiles_tipo':{fija:5,removible:7,implante:null,ortodoncia:10,guardas:3,servicios:null},
};
