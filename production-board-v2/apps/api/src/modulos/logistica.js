import {readRoute, commandRoute} from '../comun.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {eventoOrden} from '../dominio/ordenes.js';
import {MENSAJERO, exigirEnvioPropio} from './logistica/base.js';
import {registrarLecturas} from './logistica/lecturas.js';
import {registrarComandosSalida} from './logistica/comandos-salida.js';
import {registrarComandosEntrada} from './logistica/comandos-entrada.js';
import {registrarComandosCaja, evaluarAlertasLogistica} from './logistica/comandos-caja.js';
import {registrarTareaPlanificador} from '../planificador.js';

// Módulo Logística (migración 028, privilegios 028, ámbitos src/ajustes/logistica.js, semilla 065). Recolecciones,
// consolidación, empaque, almacén de salida, despacho, mensajero, acuse, cadena de custodia, custodia de efectivo y
// alertas. Permisos: logistica.leer | operar | caja | configurar; Finanzas confirma el efectivo con finanzas.cobranza.
// Fuera de alcance (no existen en este entorno): rastreo GPS, mapas/navegación y mensajería externa (correo, WhatsApp).
export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  // Evidencias de entrega (foto, firma como imagen) del envío y comprobantes de la recolección. Lectura reautorizada.
  registrarEntidadArchivo('envio', {modulo: 'logistica', leer: ['logistica.leer'], subir: ['logistica.operar', ...MENSAJERO], retirar: ['logistica.configurar'],
    // LOG-03 (P-3): el mensajero sube la evidencia (foto o firma) solo a un envío de su ruta que va en ruta (M-1).
    autorizarSubida: (c, cfg, {auth, id}) => exigirEnvioPropio(c, cfg, auth, id, {soloEnRuta: true}),
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1,
    alCambiar: async (c, cfg, {entityId, actor, accion, fileName}) => {
      const orders = (await c.query(`SELECT DISTINCT pu.order_id FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
        WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL`, [cfg.labId, entityId])).rows;
      for (const o of orders) await eventoOrden(c, cfg, {orderId: o.order_id, actor, type: `evidencia_${accion}`, title: `Evidencia logística ${accion}: ${fileName}`.slice(0, 200)});
    },
  });
  registrarEntidadArchivo('recoleccion', {modulo: 'logistica', leer: ['logistica.leer'], subir: ['logistica.operar'], retirar: ['logistica.configurar'],
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM logistics_pickups WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1,
  });

  registrarLecturas({read, config});
  registrarComandosSalida({command, config});
  registrarComandosEntrada({command, config});
  registrarComandosCaja({command, config});
  // AUD-100: el planificador corre la misma evaluación que «Evaluar y avisar» de Alertas; AUD-121: a nombre de la cuenta del sistema.
  registrarTareaPlanificador(app, {id: 'logistica.alertas', etiqueta: 'Alertas de Logística', comando: 'evaluarAlertasLogistica',
    ejecutar: ({client, actor, key, bitacora}) => evaluarAlertasLogistica({client, config, auth: {user_id: actor, grants: []}, key, bitacora})});
}
