---
status: migrated
fecha: 2026-11-24
actualizada: 2026-11-27
fuente: commit b52b470 (origin/dev, con los PR #256 y #257)
---

**Completada 2026-11-27: lectura completa y contraste con 11-27 (entregas del laboratorio, ERP-CARGA-LABORATORIO, BAR-11).**

# Tareas migradas: Clientes, clínicas y dentistas

Todo lo construido consta con `[x]` y su ruta. Los huecos al final están abiertos con `[ ]`. Rutas relativas a `production-board-v2/`; `dentistas.js` sin carpeta es `apps/api/src/modulos/dentistas.js`. Revisadas contra `b52b470`. Nada se ejecutó.

## API

- [x] Lecturas del directorio, fichas, historial, estadísticas, estado de cuenta, notas y archivos (14): `dentistas.js:197-808`
- [x] Alta y edición de clínica con condiciones solo con economía: `dentistas.js:850,890` (condiciones 868-872 y 904-908)
- [x] Cambio de estado con configuración y disparador: `dentistas.js:919`; `apps/api/migrations/030_crm.sql:37-50`
- [x] Contactos con límite 50 y responsable protegido: `dentistas.js:940,953`
- [x] Permisos de visibilidad del portal: `dentistas.js:976`
- [x] Vínculos dentista-cliente y cuenta independiente: `dentistas.js:1001,1027,1051,1090`; `apps/api/migrations/104_captura_actores.sql:54-63`
- [x] Preferencias del doctor: `dentistas.js:1071`
- [x] Notas append-only y resolución de alertas: `dentistas.js:769,790`; `apps/api/migrations/021_clientes.sql:158-167`
- [x] Importar clínicas desde Excel: `apps/api/src/modulos/clientes-importacion.js:137-205`
- [x] Importar dentistas desde Excel: `apps/api/src/modulos/dentistas-importacion.js:170-242`
- [x] Rechazo auditado de archivos (`importacion_rechazada`): `clientes-importacion.js:80-81,176-178`; `dentistas-importacion.js:77-78`
- [x] Filtro seguro de archivos: `apps/api/src/dominio/xlsx-seguro.js`
- [x] Reglas, catálogos y traducción de errores de base: `apps/api/src/dominio/crm.js:120-131`
- [x] Idempotencia y rechazo guardado: `apps/api/src/comun.js:42-92`; `apps/api/src/commands.js`
- [x] Notificaciones `dentistas.alerta` y `cliente.estado`: `dentistas.js:782-785,934-935`
- [x] Ámbitos de configuración: `apps/api/src/ajustes/dentistas.js:10`; `apps/api/src/ajustes/base.js:30,33,35,49`
- [x] Valores iniciales CAP-04 (estados, transiciones, crédito) al instalar: `apps/api/src/ajustes-fabrica.js:11-27`; `apps/api/src/instalar.js:89-98` (D3)
- [x] La API rechaza `tecnico` en la cuenta independiente (400): `dentistas.js:1025` (D2)

## Base de datos

- [x] Tablas del CRM: `apps/api/migrations/021_clientes.sql`
- [x] Funciones `crm_*` y guarda de estado: `021_clientes.sql:182-240`; `030_crm.sql:37-50`
- [x] Tipo de cliente inmutable: `apps/api/migrations/002_order_customers.sql:50-58`
- [x] Sucursales, políticas de portal y vínculo único: `apps/api/migrations/104_captura_actores.sql:14-63`
- [x] Visibilidad de precios por versión: `apps/api/migrations/212_*` (5-13)
- [x] Comandos de importación: `apps/api/migrations/213_clientes_importacion.sql`; `221_dentistas_importacion.sql`
- [x] Retiro de segmentos y del descuento del dentista (D1): `apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`; `apps/api/src/privilegios/231_retiro_segmentos_descuento_dentista.js` (la 223 queda superada)
- [x] Retiro de la marca de técnico (D2): `apps/api/migrations/232_retiro_cliente_tecnico.sql` (la 224 queda superada)

## Web

- [x] Página con nueve pestañas: `apps/web/src/components/dentistas/DentistasPage.jsx:24-34`
- [x] Entrada de menú y carga diferida: `apps/web/src/lib/orderConfig.js:250`; `apps/web/src/pages/DashboardPage.jsx:41,456`
- [x] Alta de clínica en 8 pasos: `apps/web/src/components/dentistas/AltaClinica.jsx:17-26`
- [x] Fichas y portal (8 pestañas con «sin permiso»): `FichaClinica.jsx`, `FichaDoctor.jsx`, `PortalClinica.jsx:15-24,549-555`, `Dialogos.jsx` (misma carpeta)
- [x] «Baja» en pantalla: `catalogos.js:24`; `FichaClinica.jsx:63-67`
- [x] Directorios, historial, estadísticas, estado de cuenta, notas, archivos: archivos homónimos de la carpeta
- [x] Importación en Configuración: `apps/web/src/components/configuracion/ImportarClientes.jsx`, `ImportarDentistas.jsx`

## Pruebas existentes

- [x] Módulo completo: `apps/api/test-erp/dentistas.test.js`
- [x] Portal y cuenta: `apps/api/test-erp/dentistas-portal-cuenta.test.js`, `dentistas-portal-tipos.test.js`
- [x] Importación de dentistas: `apps/api/test-erp/dentistas-importacion-arr06.test.js`
- [x] Importación de clínicas: `apps/api/test-erp/captura-s5-importar-clientes.test.js`
- [x] Vencidos: `apps/api/test-erp/vencidos-dentistas.test.js` (incluye «Se cobra» que reinserta, `:109`)
- [x] Filtros CRM y errores controlados: `captura-crm-filtros.test.js`, `captura-clientes-errores-controlados.test.js` (en `apps/api/test-erp/`)
- [x] Navegador: `tests/dentistas-recorrido.browser.mjs` (recorridos A–F: cubren Preferencias, Historial, Estadísticas, Archivos y Notas), `tests/dentistas-permisos-portal.e2e.mjs`, `tests/erp-vencidos-dentistas.e2e.mjs`, `tests/erp-captura-s5-importar-clientes.e2e.mjs`
- [x] Marca de técnico retirada (400, sin columna, la ficha no la trae): `dentistas.test.js:665-678` (aserción en 667)
- [x] `NO_ES_CLINICA`: `dentistas.test.js:59`
- [x] Límites de archivos y `archivos.politica` sin configurar: `dentistas.test.js:515,533,545,581`
- [x] Selector y alta rápida (límite con Captura): `tests/_selector-dentista.mjs`, `tests/captura-alta-rapida-dentista.test.mjs`

## Huecos

Endpoints y reglas sin prueba (no hallé aserción en las pruebas listadas):

- [ ] `GET /dentistas/buscar`: sin prueba de API propia (la cubren pruebas de selector).
- [ ] `GET /dentistas/opciones`: solo 401, 403 y 200, sin contenido.
- [ ] 403 de `POST /clientes/:id/portal/configuracion` y de `GET /archivos`.
- [ ] `CONFIGURACION_PENDIENTE` de `clientes.transiciones` y de `clientes.estados` (`comun.js:180-182`); la de `dentistas.test.js:581` es de `archivos.politica`.
- [ ] `DATOS_INVALIDOS` por sede, zona o lista de precios inexistente; crédito 0-365.
- [ ] `LIMITE_CONTACTOS` (50 activos).
- [ ] `DENTISTA_INEXISTENTE` y `DENTISTA_INACTIVO` en alta de clínica y cuenta independiente.
- [ ] Límites de filas y bytes de las importaciones.
- [ ] Paridad de `crearCuentaIndependiente` entre `dentistas.js:124-137` y `dentistas-importacion.js:226-235`.
- [ ] Texto V-314 duplicado en `dentistas.js:9` y `dentistas-importacion.js:39`: sin prueba que los mantenga iguales.
- [ ] Volumen de 2000 dentistas (ARR-06).

Sin navegador (el recorrido A–F cubre el resto): retiro de archivos (la subida sí está en el recorrido A), periodos de Estadísticas distintos de «Todo» y filtros de Historial salvo cliente más Entregada.

- [ ] Firefox: la suite manda Chromium; Firefox queda como deuda en ERP-PENDIENTES (no verificado aquí).

Requisitos de prueba sin requisito en la spec antes de esta revisión (ya incorporados como E20-E26): DP30 en el diálogo, notificación `dentistas.alerta`, Finanzas sin botones de alta, el portal no se tumba al cerrarlo (`dentistas-permisos-portal.e2e.mjs:80-82`), reabrir carga datos frescos (`:93`), panel lateral, «Ver en Órdenes», descarga %PDF-1.4, «Se cobra» reinserta en vencidos (`vencidos-dentistas.test.js:109`), `segmento` y `classification` del doctor (`dentistas.test.js:360,390,399-411`).

Errores sin manejar o por confirmar:

- [x] Sin `Idempotency-Key` válida: 400 `DATOS_INVALIDOS` (`comun.js:80`, `contracts.js:109-112`).
- [x] El 413 por `bodyLimit` llega antes que la autenticación (`app.js:155-169`, `comun.js:79`); sin ejecutar.
- [ ] Rutas con `name` repetido (`guardarCliente`, `guardarDentista`, `guardarContactoCliente`): confirmar que la validación del comando reservado no depende de rutas distintas.
- [x] Migraciones 169 y 174 leídas: no tocan tablas de Dentistas. Semillas leídas: `apps/api/src/semillas/020_clientes.js:74-110` (clínicas, contactos, dentistas, vínculos); `075_crm.js` no siembra dentistas.

Discrepancias UML contra código:

- [ ] `docs/uml/08-dentistas.md:3`: conserva «Estado del código: origin/dev 65353c0 (2026-10-25)»; actualizar el encabezado.
- [ ] El UML no documenta `dentistas-importacion.js` en el alcance de este módulo con su ruta `/doctores/importacion` (sí la lista en su §8).

No existen en dev (límites de lectura, ver spec §12):

- [ ] Ruta para aprobar o rechazar las solicitudes del `clinic_admin`; API para que el dentista edite su ficha; cédula o licencia; aviso de dentista parecido validado en servidor.
- [ ] `customer_fiscal_profiles` y tipo «laboratorio» (fuente aún no en dev: `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:42`); espera a David.
