import {ajuste} from './_util.js';
import {AJUSTES_DE_FABRICA, MOTIVO_AJUSTES_FABRICA} from '../ajustes-fabrica.js';

// Semilla del módulo Dentistas (CRM): las transiciones del estado comercial y los estados permitidos en el alta son los
// valores iniciales CAP-04 (ajustes-fabrica.js); el laboratorio los cambia en Configuración (ámbito `clientes.transiciones`).
export async function sembrar(c, config) {
  await ajuste(c, config, 'clientes.transiciones', AJUSTES_DE_FABRICA['clientes.transiciones'], MOTIVO_AJUSTES_FABRICA);
}
