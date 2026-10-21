// Contrato de privilegios del runtime para 192_escaneo_estaciones.sql: el dispositivo de estación solo se revoca (su
// disparador impide reactivarlo o cambiarle estación y token); el PIN del gafete se reemplaza; las lecturas son solo alta.
export const MIGRACION = '192_escaneo_estaciones.sql';
export const PRIVILEGIOS = {
  table: {
    station_devices: ['SELECT', 'INSERT'], staff_badge_pins: ['SELECT', 'INSERT'], production_scans: ['SELECT', 'INSERT'],
  },
  columns: {
    station_devices: {UPDATE: ['active', 'revoked_by', 'revoked_at', 'revoke_reason']},
    staff_badge_pins: {UPDATE: ['pin_hash', 'revision', 'updated_by', 'updated_at']},
  },
  guardedBy: {station_devices: [['guard_station_device', 'guard_station_device']]},
};
