// R-220 / DP25: tabla única de límites de texto de la Captura de orden (SPEC §5.10 y §8.3).
// Es el registro que comparan las pruebas S38-T4 con la SPEC, la pantalla, el contrato y los CHECK de la base.
// `v`: fila de §8.3. `max`: máximo en puntos de código tras recortar extremos. `columnas`: tabla.columna con CHECK.
// `pantalla`: archivo y fragmento que declara el límite y el contador «actual / máximo».
const MOTIVO='V-034';
export const LIMITES_CAPTURA=Object.freeze([
 {v:'V-030',campo:'Nombre del paciente',max:300,columnas:['order_header_versions.patient_reference'],pantalla:[['apps/web/src/pages/CapturaOrdenPage.jsx','max={300}']]},
 {v:'V-031',campo:'Instrucciones comunes',max:10000,columnas:['order_header_versions.instructions'],pantalla:[['apps/web/src/pages/CapturaOrdenPage.jsx','max={10000}']]},
 {v:'V-032',campo:'Instrucciones de un trabajo',max:10000,columnas:['work_versions.instructions'],pantalla:[['apps/web/src/pages/CapturaOrdenPage.jsx','max={10000}']]},
 {v:'V-033',campo:'Nota interna',max:4000,columnas:['order_notes.body'],pantalla:[['apps/web/src/components/produccion/orden/NotasInternas.jsx','longitudTexto(f.body)>4000'],['apps/web/src/components/produccion/orden/NotasInternas.jsx','/ 4,000 caracteres']]},
 {v:MOTIVO,campo:'Motivo',max:500,columnas:[
  'order_state_changes.reason_text','order_reviews.reason_text','order_reviews.update_reason','order_repetitions.reason_text','work_commitment_changes.reason',
  'order_change_requests.reason','order_change_requests.decision_reason','order_header_changes.reason','works.retire_reason','work_line_teeth.mark_text',
  'order_proof_events.note','order_scan_links.withdraw_reason','attachment_withdrawals.reason','attachments.withdraw_reason','order_group_members.removed_reason',
  'order_sent_item_corrections.note','order_quotes.reason','order_clinic_approvals.reason','price_list_items.zero_reason'],
  pantalla:[['apps/web/src/components/captura/CapturaArchivosPanel.jsx','/ 500 caracteres'],['apps/web/src/components/captura/EstadoOrdenPanel.jsx','/500'],['apps/web/src/components/captura/SolicitudAltaPortal.jsx','/ 500 caracteres']]},
 {v:'V-035',campo:'Nombre de archivo',max:200,columnas:['attachments.file_name'],pantalla:[['apps/web/src/components/captura/CapturaArchivosPanel.jsx','/ 200 caracteres']]},
 {v:'V-037',campo:'Texto de «Otro» en elementos enviados',max:100,columnas:['order_sent_items.other_text'],pantalla:[['apps/web/src/components/captura/captura-plan-editor.mjs','>100']]},
 {v:'V-038',campo:'Enlace de escaneo',max:2048,columnas:['order_scan_links.url'],pantalla:[['shared/captura-escaneo.mjs','>2048']]},
 {v:'V-039',campo:'Texto de «Otro» en otras listas',max:100,columnas:['order_proofs.other_text','work_line_teeth.shade_other'],pantalla:[['apps/web/src/components/captura/ColoresTrabajoCaptura.jsx','/100 caracteres']]},
 {v:'V-354',campo:'Descripción y datos clínicos de un trabajo',max:10000,columnas:['work_versions.description'],pantalla:[['apps/web/src/pages/CapturaOrdenPage.jsx','max={10000}']]},
 {v:'V-355',campo:'Observaciones al devolver',max:4000,columnas:['order_reviews.observations'],pantalla:[['apps/web/src/components/captura/RevisionOrdenPanel.jsx','/4000']]},
 {v:'V-342',campo:'Mensaje del chat',max:2000,columnas:['order_messages.body'],pantalla:[['apps/web/src/components/captura/CapturaChatPanel.jsx','>2000']]},
]);
