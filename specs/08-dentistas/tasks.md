---
status: migrated
fecha: 2026-11-24
actualizada: 2026-11-27
fuente: commit b52b470 (dev)
---

**Completada 2026-11-27: lectura completa y contraste con 11-27 (entregas del laboratorio, ERP-CARGA-LABORATORIO, BAR-11).**

# Tareas migradas: Clientes, clínicas y dentistas

Todo lo construido consta con `[x]` y su ruta. Los huecos al final están abiertos con `[ ]`. Rutas relativas a `production-board-v2/`; `dentistas.js` sin carpeta es `apps/api/src/modulos/dentistas.js`. Revisadas contra `b52b470`. Nada se ejecutó.

## API

- [x] Lecturas del directorio, fichas, historial, estadísticas, estado de cuenta, notas y archivos (14): `dentistas.js`
- [x] Alta y edición de clínica con condiciones solo con economía: `dentistas.js`
- [x] Cambio de estado con configuración y disparador: `dentistas.js`; `apps/api/migrations/030_crm.sql`
- [x] Contactos con límite 50 y responsable protegido: `dentistas.js`
- [x] Permisos de visibilidad del portal: `dentistas.js`
- [x] Vínculos dentista-cliente y cuenta independiente: `dentistas.js`; `apps/api/migrations/104_captura_actores.sql`
- [x] Preferencias del doctor: `dentistas.js`
- [x] Notas append-only y resolución de alertas: `dentistas.js`; `apps/api/migrations/021_clientes.sql`
- [x] Importar clínicas desde Excel: `apps/api/src/modulos/clientes-importacion.js`
- [x] Importar dentistas desde Excel: `apps/api/src/modulos/dentistas-importacion.js`
- [x] Rechazo auditado de archivos (`importacion_rechazada`): `clientes-importacion.js`; `dentistas-importacion.js`
- [x] Filtro seguro de archivos: `apps/api/src/dominio/xlsx-seguro.js`
- [x] Reglas, catálogos y traducción de errores de base: `apps/api/src/dominio/crm.js`
- [x] Idempotencia y rechazo guardado: `apps/api/src/comun.js`; `apps/api/src/commands.js`
- [x] Notificaciones `dentistas.alerta` y `cliente.estado`: `dentistas.js`
- [x] Ámbitos de configuración: `apps/api/src/ajustes/dentistas.js`; `apps/api/src/ajustes/base.js`
- [x] Valores iniciales CAP-04 (estados, transiciones, crédito) al instalar: `apps/api/src/ajustes-fabrica.js`; `apps/api/src/instalar.js` (D3)
- [x] La API rechaza `tecnico` en la cuenta independiente (400): `dentistas.js` (D2)

## Base de datos

- [x] Tablas del CRM: `apps/api/migrations/021_clientes.sql`
- [x] Funciones `crm_*` y guarda de estado: `021_clientes.sql`; `030_crm.sql`
- [x] Tipo de cliente inmutable: `apps/api/migrations/002_order_customers.sql`
- [x] Sucursales, políticas de portal y vínculo único: `apps/api/migrations/104_captura_actores.sql`
- [x] Visibilidad de precios por versión: `apps/api/migrations/212_*`
- [x] Comandos de importación: `apps/api/migrations/213_clientes_importacion.sql`; `221_dentistas_importacion.sql`
- [x] Retiro de segmentos y del descuento del dentista (D1): `apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`; `apps/api/src/privilegios/231_retiro_segmentos_descuento_dentista.js` (la 223 queda superada)
- [x] Retiro de la marca de técnico (D2): `apps/api/migrations/232_retiro_cliente_tecnico.sql` (la 224 queda superada)

## Web

- [x] Página con nueve pestañas: `apps/web/src/components/dentistas/DentistasPage.jsx`
- [x] Entrada de menú y carga diferida: `apps/web/src/lib/orderConfig.js`; `apps/web/src/pages/DashboardPage.jsx`
- [x] Alta de clínica en 8 pasos: `apps/web/src/components/dentistas/AltaClinica.jsx`
- [x] Fichas y portal (8 pestañas con «sin permiso»): `FichaClinica.jsx`, `FichaDoctor.jsx`, `PortalClinica.jsx`, `Dialogos.jsx` (misma carpeta)
- [x] «Baja» en pantalla: `catalogos.js`; `FichaClinica.jsx`
- [x] Directorios, historial, estadísticas, estado de cuenta, notas, archivos: archivos homónimos de la carpeta
- [x] Importación en Configuración: `apps/web/src/components/configuracion/ImportarClientes.jsx`, `ImportarDentistas.jsx`

## Pruebas existentes

- [x] Módulo completo: `apps/api/test-erp/dentistas.test.js`
- [x] Portal y cuenta: `apps/api/test-erp/dentistas-portal-cuenta.test.js`, `dentistas-portal-tipos.test.js`
- [x] Importación de dentistas: `apps/api/test-erp/dentistas-importacion-arr06.test.js`
- [x] Importación de clínicas: `apps/api/test-erp/captura-s5-importar-clientes.test.js`
- [x] Vencidos: `apps/api/test-erp/vencidos-dentistas.test.js` (incluye «Se cobra» que reinserta)
- [x] Filtros CRM y errores controlados: `captura-crm-filtros.test.js`, `captura-clientes-errores-controlados.test.js` (en `apps/api/test-erp/`)
- [x] Navegador: `tests/dentistas-recorrido.browser.mjs` (recorridos A–F: cubren Preferencias, Historial, Estadísticas, Archivos y Notas), `tests/dentistas-permisos-portal.e2e.mjs`, `tests/erp-vencidos-dentistas.e2e.mjs`, `tests/erp-captura-s5-importar-clientes.e2e.mjs`
- [x] Marca de técnico retirada (400, sin columna, la ficha no la trae): `dentistas.test.js` (aserción en 667)
- [x] `NO_ES_CLINICA`: `dentistas.test.js`
- [x] Límites de archivos y `archivos.politica` sin configurar: `dentistas.test.js`
- [x] Selector y alta rápida (límite con Captura): `tests/_selector-dentista.mjs`, `tests/captura-alta-rapida-dentista.test.mjs`

## Huecos

Endpoints y reglas sin prueba (no hallé aserción en las pruebas listadas):

- [ ] `GET /dentistas/buscar`: sin prueba de API propia (la cubren pruebas de selector).
- [ ] `GET /dentistas/opciones`: solo 401, 403 y 200, sin contenido.
- [ ] 403 de `POST /clientes/:id/portal/configuracion` y de `GET /archivos`.
- [ ] `CONFIGURACION_PENDIENTE` de `clientes.transiciones` y de `clientes.estados` (`comun.js`); la de `dentistas.test.js` es de `archivos.politica`.
- [ ] `DATOS_INVALIDOS` por sede, zona o lista de precios inexistente; crédito 0-365.
- [ ] `LIMITE_CONTACTOS` (50 activos).
- [ ] `DENTISTA_INEXISTENTE` y `DENTISTA_INACTIVO` en alta de clínica y cuenta independiente.
- [ ] Límites de filas y bytes de las importaciones.
- [ ] Paridad de `crearCuentaIndependiente` entre `dentistas.js` y `dentistas-importacion.js`.
- [ ] Texto V-314 duplicado en `dentistas.js` y `dentistas-importacion.js`: sin prueba que los mantenga iguales.
- [ ] Volumen de 2000 dentistas (ARR-06).

Sin navegador (el recorrido A–F cubre el resto): retiro de archivos (la subida sí está en el recorrido A), periodos de Estadísticas distintos de «Todo» y filtros de Historial salvo cliente más Entregada.

- [ ] Firefox: la suite manda Chromium; Firefox queda como deuda en ERP-PENDIENTES (no verificado aquí).

Requisitos de prueba incorporados como E20-E26: DP30 en el diálogo, notificación `dentistas.alerta`, Finanzas sin botones de alta, el portal no se tumba al cerrarlo (`dentistas-permisos-portal.e2e.mjs`), reabrir carga datos frescos, panel lateral, «Ver en Órdenes», descarga %PDF-1.4, «Se cobra» reinserta en vencidos (`vencidos-dentistas.test.js`), `segmento` y `classification` del doctor (`dentistas.test.js`).

Errores sin manejar o por confirmar:

- [x] Sin `Idempotency-Key` válida: 400 `DATOS_INVALIDOS` (`comun.js`, `contracts.js`).
- [x] El 413 por `bodyLimit` llega antes que la autenticación (`app.js`, `comun.js`); sin ejecutar.
- [ ] Rutas con `name` repetido (`guardarCliente`, `guardarDentista`, `guardarContactoCliente`): confirmar que la validación del comando reservado no depende de rutas distintas.
- [x] Migraciones 169 y 174 leídas: no tocan tablas de Dentistas. Semillas leídas: `apps/api/src/semillas/020_clientes.js` (clínicas, contactos, dentistas, vínculos); `075_crm.js` no siembra dentistas.

Discrepancias UML contra código:

- [ ] `docs/uml/08-dentistas.md`: conserva «Estado del código: dev 65353c0 (2026-10-25)»; actualizar el encabezado.
- [ ] El UML no documenta `dentistas-importacion.js` en el alcance de este módulo con su ruta `/doctores/importacion` (sí la lista en su §8).

No existen en dev (límites de lectura, ver spec §12):

- [ ] Ruta para aprobar o rechazar las solicitudes del `clinic_admin`; API para que el dentista edite su ficha; cédula o licencia; aviso de dentista parecido validado en servidor.
- [ ] Datos fiscales en el alta del dentista independiente o de la clínica, por construir y sin reglas fiscales (David, 2026-12-10); el tipo «laboratorio» ya existe (`production-board-v2/docs/ERP-CARGA-LABORATORIO.md`).
