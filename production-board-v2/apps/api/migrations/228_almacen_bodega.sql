-- 228 · INV-01 (David, 2026-11-19): el laboratorio guarda todo su material en una sola bodega. La instalación ya crea el
-- almacén predeterminado como «Bodega» (instalar.js); esta migración renombra el que crearon las instalaciones anteriores.
-- Solo toca el nombre de fábrica sin cambiar: si el laboratorio ya lo renombró en Configuración, se respeta. La clave
-- (ALMACEN-PRINCIPAL) no cambia: la usan la carga inicial y las referencias.
UPDATE public.warehouses SET display_name='Bodega'
 WHERE code='ALMACEN-PRINCIPAL' AND display_name='Almacén principal';
