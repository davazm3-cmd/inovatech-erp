import {ajuste} from './_util.js';

// Semilla del módulo Dentistas (CRM). Solo configuración de EJEMPLO SINTÉTICA: las transiciones del estado comercial y
// los estados permitidos en el alta no están confirmados por el negocio; el laboratorio los confirma o cambia en
// Configuración (ámbito `clientes.transiciones`, versionado y con motivo). Sin datos reales.
export async function sembrar(c, config) {
  await ajuste(c, config, 'clientes.transiciones', {
    estados_iniciales: ['prospecto', 'activo'],
    transiciones: {
      prospecto: ['activo', 'inactivo'],
      activo: ['suspendido', 'inactivo'],
      suspendido: ['activo', 'inactivo'],
      inactivo: ['activo'],
    },
  }, 'Transiciones de EJEMPLO SINTÉTICAS (no confirmadas por el negocio); confirmar con el laboratorio');
}
