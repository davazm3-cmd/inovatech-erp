// La suite comparte una base por proceso. Los casos de duplicados verifican la
// ausencia de una ventana global. CA180 configura seis ámbitos globales y crea
// 63 órdenes hasta su estado final; CA081 y CA085 configuran políticas globales,
// CA016 y la revisión de dos trabajos cambian la política de visibilidad de
// una clínica compartida. Los casos S2-A también revocan permisos de roles de
// usuarios sembrados; cada archivo necesita una base propia.
// Requieren bases propias para no alterar los KPI ni las
// precondiciones de las pruebas vecinas.
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = 'apps/api/test-erp';
const aislados = [
  ['api_sin_duplicados', 'captura-duplicados.test.js'],
  // Carga de valores del laboratorio: crea revisiones de ajustes y filas de catálogo globales (valores SINTÉTICOS).
  ['api_cargar_valores', 'cargar-valores.test.js'],
  // C2: 10 % por pago anticipado; crea versiones del ajuste comercial.pago_anticipado (vacío y de vuelta a 10) y anticipos SINTÉTICOS.
  ['api_c2_pago_anticipado', 'captura-c2-pago-anticipado.test.js'],
  // Respuesta 27c: casilla «Mis dentistas ven los precios» (administración de la clínica); crea versiones y bitácora de una clínica.
  ['api_s4_admin_clinica', 'captura-s4-admin-clinica.test.js'],
  // Respuesta 25: importación de clientes desde Excel con filtro de seguridad (crea clínicas SINTÉTICAS y bitácora).
  ['api_s5_importar_clientes', 'captura-s5-importar-clientes.test.js'],
  // ARR-06: importación de dentistas desde Excel (crea dentistas, clínicas y cuentas independientes SINTÉTICOS y bitácora).
  ['api_arr06_importar_dentistas', 'dentistas-importacion-arr06.test.js'],
  ['api_duplicados_mixto', 'captura-duplicados-contexto-mixto.test.js'],
  ['api_sin_pruebas', 'captura-pruebas.test.js'],
  ['api_paridad70', 'captura-paridad-clinica-api-70.test.js'],
  ['api_ca016_dto', 'captura-permisos-dto-contextos.test.js'],
  ['api_s2a_notas', 'captura-s2a-notas.test.js'],
  ['api_s2a_solicitantes', 'captura-s2a-solicitantes.test.js'],
  ['api_s2a_cuenta', 'captura-s2a-cuenta.test.js'],
  ['api_s2a_archivos', 'captura-s2a-archivos-visibilidad.test.js'],
  ['api_s2a_l12_archivos', 'captura-s2a-l12-l16-archivos.test.js'],
  ['api_s2a_l12_exocad', 'captura-s2a-l12-l16-exocad.test.js'],
  ['api_s2a_l12_notas', 'captura-s2a-l12-l16-notas.test.js'],
  ['api_s2a_l12_pruebas', 'captura-s2a-l12-l16-pruebas.test.js'],
  ['api_s2a_l17_archivos', 'captura-s2a-l17-l22-archivos.test.js'],
  ['api_s2a_l17_export', 'captura-s2a-l17-l22-export.test.js'],
  ['api_s2a_l17_politicas', 'captura-s2a-l17-l22-politicas.test.js'],
  ['api_s2a_l2_l7_l10', 'captura-s2a-l2-l7-l10.test.js'],
  ['api_s2a_l3', 'captura-s2a-l3.test.js'],
  ['api_s2a_p1_p5', 'captura-s2a-p1-p5.test.js'],
  ['api_s2a_p12_p15', 'captura-s2a-p12-p15.test.js'],
  ['api_s2a_p6_retiro', 'captura-s2a-p6-p10-retiro.test.js'],
  ['api_s2a_p6_solicitud', 'captura-s2a-p6-p10-solicitud-archivos.test.js'],
  ['api_s2a_p7_p8', 'captura-s2a-p7-p8.test.js'],
  ['api_ca015_l9', 'captura-ca015-l9.test.js'],
  ['api_ca015_l13_l14', 'captura-ca015-l13-l14.test.js'],
  ['api_ca015_l6', 'captura-ca015-l6.test.js'],
  ['api_ca015_p9', 'captura-ca015-p9.test.js'],
  ['api_ca015_p10', 'captura-ca015-p10.test.js'],
  ['api_ca015_p7', 'captura-ca015-p7.test.js'],
  ['api_resp_fechas_cobros', 'captura-resp-fechas-cobros.test.js'],
  ['api_ca248_cantidades', 'captura-ca248-cantidades.test.js'],
  ['api_ca026_matrix', 'captura-ca026-matrix.test.js'],
  ['api_ca033_sucursal', 'captura-ca033-sucursal.test.js'],
  ['api_clientes_errores', 'captura-clientes-errores-controlados.test.js'],
  ['api_s2c_dias_heredados', 'captura-s2c-dias-heredados.test.js'],
  ['api_s2b_implante', 'captura-s2b-implante-alta.test.js'],
  ['api_s2b_sucursal_politica', 'captura-s2b-sucursal-politica.test.js'],
  ['api_ca027_ca033_legacy', 'ca027-ca033-legacy-orders.test.js'],
  ['api_captura_actores', 'captura-actores.test.js'],
  ['api_ca027_recepcion', 'captura-ca027-recepcion.test.js'],
  // Captura por rol (215): crea su contexto de recepción al listar contextos.
  ['api_captura_por_rol', 'captura-por-rol.test.js'],
  ['api_ca027_sin_crear', 'ca027-sin-crear.test.js'],
  ['api_revision_dos', 'captura-revision-dos-trabajos.test.js'],
  ['api_ca240_cuatro', 'captura-ca240-cuatro-usuarios.test.js'],
  ['api_ca238_hilo', 'captura-ca238-hilo.test.js'],
  ['api_ca216_destinatarios', 'captura-ca216-destinatarios.test.js'],
  ['api_ca161_atomic', 'captura-alta-atomica.test.js'],
  ['api_ca161_direct', 'captura-ca161-alta-directa.test.js'],
  ['api_s22_actores', 'captura-s22-actores.test.js'],
  ['api_ordenes_atrasadas', 'ordenes-atrasadas.test.js'],
  // Avanza UPs sembradas con tablets y gafetes propios; no comparte la base con las pruebas de Producción.
  ['api_escaneo', 'escaneo.test.js'],
  ['api_up_espera', 'up-espera.test.js'],
  ['api_s25_nombres', 'captura-s25-ca062-alta.test.js'],
  ['api_s25_tipo_vacio', 'captura-s25-ca061-tipo.test.js'],
  ['api_s26_unilateral', 'captura-s26-ca079-unilateral.test.js'],
  ['api_s26_extras', 'captura-s26-ca077-080.test.js'],
  ['api_s28_cotejo', 'captura-s28-cotejo.test.js'],
  ['api_s29_cotejo', 'captura-s29-cotejo.test.js'],
  ['api_s29_config_pendiente', 'captura-s29-config-pendiente.test.js'],
  ['api_s30_cotejo', 'captura-s30-cotejo.test.js'],
  ['api_s30_cotejo_ajustes', 'captura-s30-cotejo-ajustes.test.js'],
  ['api_s30_cierre', 'captura-s30-cierre.test.js'],
  ['api_s31_cotejo', 'captura-s31-cotejo.test.js'],
  ['api_s31_pruebas', 'captura-s31-pruebas.test.js'],
  ['api_s31_elementos', 'captura-s31-elementos.test.js'],
  ['api_s32_denticion', 'captura-s32-denticion.test.js'],
  ['api_s32_cotejo', 'captura-s32-cotejo.test.js'],
  ['api_s33_config', 'captura-s33-config.test.js'],
  ['api_s33_cotejo', 'captura-s33-cotejo.test.js'],
  ['api_s33_semilla', 'captura-s33-semilla.test.js'],
  ['api_s34_economia', 'captura-s34-economia.test.js'],
  ['api_s34_rechazos', 'captura-s34-rechazos.test.js'],
  ['api_s34_cotejo', 'captura-s34-cotejo.test.js'],
  ['api_s34_producir', 'captura-s34-aceptar-producir.test.js'],
  ['api_s35_ca158', 'captura-s35-ca158.test.js'],
  ['api_s36_presupuestos', 'captura-s36-presupuestos.test.js'],
  ['api_s36_disparadores', 'captura-s36-disparadores.test.js'],
  ['api_s36_bandeja', 'captura-s36-bandeja.test.js'],
  ['api_s36_alta', 'captura-s36-alta.test.js'],
  ['api_s37_impresion', 'captura-s37-impresion.test.js'],
  ['api_s37_cancelacion', 'captura-s37-cancelacion.test.js'],
  ['api_s37_duplicados', 'captura-s37-duplicados.test.js'],
  ['api_s37_casos_b', 'captura-s37-casos-b.test.js'],
  ['api_s37_repeticion', 'captura-s37-repeticion.test.js'],
  ['api_s37_matrices', 'captura-s37-matrices.test.js'],
  ['api_s38_transaccion', 'captura-s38-transaccion.test.js'],
  ['api_s38_historia_visible', 'captura-s38-historia-visible.test.js'],
  ['api_s38_limites', 'captura-s38-limites.test.js'],
  ['api_s39_revision', 'captura-s39-revision.test.js'],
  ['api_s39_ciclo', 'captura-s39-ciclo.test.js'],
  ['api_s39_presupuesto', 'captura-s39-presupuesto-politica.test.js'],
  ['api_s39_cotejos', 'captura-s39-cotejos.test.js'],
  ['api_s40_motor', 'captura-s40-motor.test.js'],
  ['api_s40_bitacora', 'captura-s40-cotizacion-bitacora.test.js'],
  ['api_s41_cotizacion', 'captura-s41-cotizacion.test.js'],
  ['api_s41_fecha_trabajo', 'captura-s41-fecha-trabajo.test.js'],
  ['api_s42_compromiso', 'captura-s42-compromiso.test.js'],
  ['api_tablero_captura', 'tablero-cotizacion-captura.test.js'],
  ['api_captura_borradores', 'captura-borradores-lista.test.js'],
  ['api_segmento_precio', 'captura-segmento-precio.test.js'],
  ['api_s3_formato_implante', 'captura-s3-formato-implante.test.js'],
  ['api_s42_elementos', 'captura-s42-elementos.test.js'],
  ['api_s42_portal_recepcion', 'captura-s42-portal-recepcion.test.js'],
  ['api_s42_revision', 'captura-s42-revision.test.js'],
  ['api_fechas', 'captura-fechas.test.js'],
  ['api_s43_limites', 'captura-s43-limites.test.js'],
  ['api_s43_transiciones', 'captura-s43-transiciones.test.js'],
  ['api_s46_exocad_exportar', 'captura-s46-exocad-exportar.test.js'],
  ['api_s47_v043', 'captura-s47-v043.test.js'],
  ['api_lecturas', 'lecturas.test.js'],
  // Instala el calendario SINTÉTICO (global): no comparte base con pruebas que exigen «sin calendario».
  ['api_aceptacion_actualizacion', 'captura-aceptacion-actualizacion.test.js'],
  ['api_s36_edicion', 'captura-s36-edicion.test.js'],
  // Cierre de Captura (decisiones de David, 2026-10-21): cada una cambia un dato global del laboratorio.
  // Da de alta conectores mayores del laboratorio (catálogo global de Removible).
  ['api_cierre3_g10_conectores', 'captura-cierre3-g10-conectores.test.js'],
  // Elige y quita el concepto de pieza adicional (ajuste global captura.pieza_adicional).
  ['api_cierre3_g11_pieza_adicional', 'captura-cierre3-g11-pieza-adicional.test.js'],
  // Crea una recepción global propia: choca con order_contexts_one_global_reception_per_user si comparte base.
  ['api_cierre4_g4a', 'captura-cierre4-g4a.test.js'],
  // Exige una base sin pruebas exocad del piloto y registra las suyas (historial que no se borra).
  ['api_cierre4_g4x_pruebas_exocad', 'captura-cierre4-g4x-pruebas-exocad.test.js'],
  // Cambia políticas y catálogos de motivos del laboratorio para las repeticiones y cancelaciones.
  ['api_cierre5_remates', 'captura-cierre5-remates.test.js'],
  // Deja órdenes enviadas sin aprobar y una OC en borrador del disco de zirconio: no mueve Reorden ni KPI vecinos.
  ['api_material_por_faltar', 'material-por-faltar.test.js'],
  // S4: montaje de Captura s30 (configuración global) y un pedido en revisión con receta propia.
  ['api_material_captura', 'material-por-faltar-captura.test.js'],
  // Cambia inteligencia.alertas y ordenes.alertas (globales) y deja órdenes con compromiso cercano: base propia.
  ['api_inteligencia_atencion', 'inteligencia-atencion.test.js'],
  // Dejan envíos abiertos con bultos ubicados (celdas de capacidad 1): en la base común agotan las celdas de logistica.test.js.
  ['api_logistica_material_regreso', 'logistica-material-regreso.test.js'],
  ['api_logistica_material_correccion', 'logistica-material-correccion.test.js'],
  // Deja envíos abiertos con bultos ubicados (celdas de capacidad 1): base propia.
  ['api_ordenes_resumen_material', 'ordenes-resumen-material.test.js'],
  // R3-G3 inserta un orden_enviada con SKU malformado (histórico inmutable): deja inválido, de forma permanente, el certificado
  // de Demanda original (inventory_demand_original_valid) y rompe rls-logistica.test.js, que lo exige válido. Base propia.
  ['api_nucleo_piloto_r3', 'nucleo-piloto-r3.test.js'],
  // Frescura de listas: compara la foto del tablero con la lectura exacta entre dos instantes; en la base compartida, otra prueba
  // de la partición puede crear una unidad (UP-97) entre las dos lecturas y la foto difiere por filas ajenas (CI 47052216946).
  ['api_frescura_listas', 'frescura-listas.test.js'],
  // D5: publica versiones temporales de la receta de «Corona de zirconio · EJEMPLO» para probar el surtido de una pieza entera;
  // recetas-discos.test.js exige esa receta en su versión 1 de la semilla: base propia.
  ['api_pieza_entera', 'inventario-pieza-entera.test.js'],
  // D21: la prueba apaga un momento el almacén de cuarentena de la semilla (409 ALMACEN_CUARENTENA_PENDIENTE) y crea lotes, OC y avisos SINTÉTICOS.
  ['api_recepcion_diferencias', 'recepcion-diferencias.test.js'],
  // D16: devolución al proveedor y nota de crédito; crea OC, lotes, facturas, pagos y notas SINTÉTICOS en un proveedor propio.
  ['api_devolucion_proveedor', 'devolucion-proveedor.test.js'],
  // INV-12 (d): instala versiones de laboratorio.calendario (global y sin vuelta atrás); las pruebas de Captura cuentan con su
  // ausencia: base propia.
  ['api_reservas_dias_habiles', 'reservas-dias-habiles.test.js'],
  // La entrada de material pasa sola a «reservada» las faltantes (2026-12-07): las demás pruebas de compras reciben tornillos, y
  // este recorrido de la semilla exige que sus faltantes sigan sin cubrir. La de espera crea operaciones del sistema (cuenta única).
  ['api_semilla_recorridos', 'semilla-recorridos.test.js'],
  ['api_material_espera', 'material-espera.test.js'],
  // Borra la cuenta del sistema para que el migrador la recree: exige que aún no sea actor de nada (el FK de operations lo impide), y
  // desde el 2026-12-07 el sistema retiene y libera trabajos por material en cualquier prueba que apruebe sin existencia.
  ['api_cuenta_sistema', 'cuenta-sistema-planificador.test.js'],
  ['api_material_espera_degrada', 'material-espera-degradacion.test.js'],
];
const todos = readdirSync(new URL('../../apps/api/test-erp/', import.meta.url))
  .filter(nombre => nombre.endsWith('.test.js')).sort();
const exclusivos = new Set(aislados.map(([, archivo]) => archivo));
for (const archivo of exclusivos) {
  if (!todos.includes(archivo)) throw new Error(`Falta la prueba aislada ${archivo}`);
}
const grupos = [
  ...aislados.map(([caso, archivo]) => [caso, [archivo]]),
  ['api', todos.filter(archivo => !exclusivos.has(archivo))],
];
if (grupos.flatMap(([, archivos]) => archivos).length !== todos.length)
  throw new Error('La partición de pruebas API no cubre todos los archivos una vez');

// --seguir (evidencia local antes del PR a main, David 2026-12-15): corre todos los grupos aunque uno falle y al final lista los
// rojos; sin él se detiene en el primero, como siempre.
const seguir = process.argv.includes('--seguir');
const rojos = [];
for (const [caso, archivos] of grupos) {
  console.log(`[test:api] ${caso}: ${archivos.length} archivo(s)`);
  const comando = [
    'dev/erp/entorno-prueba.mjs', '--caso', caso, '--sin-servidores', '--',
    process.execPath, '--env-file-if-exists=.env', '--test', '--test-concurrency=1',
    ...archivos.map(archivo => `${dir}/${archivo}`),
  ];
  const resultado = spawnSync(process.execPath, comando, {cwd: root, env: process.env, stdio: 'inherit'});
  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) {
    if (!seguir) process.exit(resultado.status ?? 1);
    rojos.push(caso);
  }
}
if (seguir) {
  console.log(rojos.length ? `[test:api] grupos con fallos: ${rojos.join(', ')}` : '[test:api] todos los grupos en verde');
  if (rojos.length) process.exit(1);
}
