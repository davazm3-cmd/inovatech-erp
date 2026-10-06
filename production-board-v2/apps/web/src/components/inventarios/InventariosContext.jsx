import { createContext, useCallback, useContext, useMemo, useState } from 'react';

// Contexto del módulo Inventarios. DashboardPage envuelve toda la aplicación con <InventariosProvider>.
//
// Sincronización del módulo: `version` avanza con `invalidate()` después de cada comando del inventario (también los de
// Producción, como el consumo al completar una estación), así las vistas abiertas (pestañas, panel lateral, detalle de
// lote) vuelven a consultar el servidor. Ningún dato del inventario vive aquí: cada vista lo lee de /api/v1/inventario/*.
const InventariosContext = createContext(null);

// Valor por omisión: un componente fuera del proveedor (pruebas, vistas aisladas) no falla.
const SIN_PROVEEDOR = { version: 0, invalidate: () => {} };

export const useInventarios = () => useContext(InventariosContext) ?? SIN_PROVEEDOR;

export const InventariosProvider = ({ children }) => {
  const [version, setVersion] = useState(0);
  const invalidate = useCallback(() => setVersion((v) => v + 1), []);
  const value = useMemo(() => ({ version, invalidate }), [version, invalidate]);
  return <InventariosContext.Provider value={value}>{children}</InventariosContext.Provider>;
};

export default InventariosContext;
