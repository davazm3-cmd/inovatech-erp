# Matriz de cobertura del ERP local (perfil `erp`)

Cada fila relaciona una función de la interfaz con su operación de backend, las entidades que toca y la evidencia de
verificación.

Estados:
- **verificado**: prueba de API y recorrido de navegador contra PostgreSQL.
- **estimación por diseño**: cálculo rotulado como estimación; fórmula, supuestos y límites documentados en
  `docs/ERP-ESTIMACIONES.md` y probados.
- **parcial**: una parte de la función existe y la que falta está identificada.
- **sin implementar · definido**: el comportamiento lo define un requisito aprobado, el prototipo o el propio control; se
  puede construir sin decisiones nuevas.
- **defecto**: el código contradice un requisito aprobado o una regla que el sistema ya define.
- **pendiente de decisión**: ninguna fuente define el comportamiento.
- **alcance por confirmar**: exclusión sin acuerdo documentado.
- **fuera de alcance**: exclusión acordada o respaldada por documento.
- **opcional**: mejora sin requisito.
- **retirado**.

La clasificación completa, la tabla de pendientes materiales y el orden de trabajo están en `docs/ERP-PENDIENTES.md`.

**Actualización del 2026-10-07 (AUD-29 a AUD-40 construidas; migraciones 066 y 067; `ERP-PENDIENTES.md` §13.6):**
- 8 filas nuevas verificadas:
  - en Destajo y nómina: el rechazo de la solicitud de cancelación (AUD-29), quién la autoriza (AUD-30) y el aviso al
    pedirla, que deja fuera a quien la pidió (AUD-31);
  - en Finanzas: los precios de compra en Compras y CxP (AUD-40) y el costo de órdenes canceladas (AUD-38);
  - en Inventarios: quien eligió la cotización no aprueba (AUD-33), el costo de referencia por «Pagos y costos» (AUD-35) y
    la referencia cero en la valuación (AUD-36).
- Filas ampliadas con su decisión y sus pruebas:
  - «Política de nómina», con «Quien calcula no aprueba» (AUD-32), y «Aviso dirigido a una persona», con el rechazo
    (AUD-29);
  - por la cancelada en producción (AUD-37) y el costo de canceladas (AUD-38): las de rentabilidad de Finanzas e
    Inteligencia y las de historial, estadísticas y estado de cuenta de Dentistas;
  - «Portal de clínica» (AUD-39), «Inventario y compras» de Inteligencia (AUD-34) y «Finanzas en Inteligencia: cuentas
    por pagar» (AUD-40).
- Abreviaturas nuevas al final de «Evidencia citada»; las de AUD-21 a AUD-28, con su número de pruebas al día.

**Actualización del 2026-10-07 (AUD-21 a AUD-28 construidas; migración 065; `ERP-PENDIENTES.md` §13.5):**
- 3 filas nuevas verificadas en Destajo y nómina (AUD-23): «Política de nómina», la cancelación de un periodo con ajustes
  de otra persona y el aviso dirigido a una persona.
- Filas ampliadas con su decisión y sus pruebas: «Imprimir orden / Imprimir-PDF del listado» (AUD-24), «Revisar: aprobar»
  (AUD-26 a AUD-28), «Carga inicial de inventario…» (AUD-22), «Controles de compra» (AUD-21) y, por el ingreso neto
  (AUD-25), las de rentabilidad de Finanzas e Inteligencia y las de historial, estadísticas y estado de cuenta de Dentistas.
- Abreviaturas nuevas al final de «Evidencia citada».

**Actualización del 2026-10-05 (D27 y DEC-5 construidas; migración 052; `ERP-PENDIENTES.md` §11.22 y §11.23):**
- Fila nueva verificada: «Cancelar una orden en producción» (D27, opción 1). Una orden terminada NO se cancela (David,
  2026-10-05). El cargo al cancelar lo fija D28, opción 3 (§11.24).
- Fila nueva verificada: «Pagos y costos: rol que el administrador asigna por usuario» (DEC-5).
- Total: 268 filas; 239 verificadas; 10 pendientes de decisión; 2 sin implementar · definido; 0 parciales. Las demás cifras
  de abajo no cambian.

**Actualización del 2026-10-05 (D15 completa y DEC-5; migración 051; `ERP-PENDIENTES.md` §11.21):**
- «Corrección de recepciones contra OC y de consumos» pasa de «sin implementar · definido» a verificada.
- «Vista "mis participaciones" del técnico» pasa de pendiente de decisión a «sin implementar · definido». DEC-5 la decidió
  David el 2026-10-05: ver pagos y costos se asigna por usuario desde Configuración y, de fábrica, solo lo tiene Recepción.
- Total: 266 filas; 237 verificadas; 10 pendientes de decisión; 2 sin implementar · definido; 0 parciales. Las demás cifras
  de abajo no cambian.

**Actualización del 2026-10-05 (bloque D, opción c, decidida por David el mismo día; migración 050; `ERP-PENDIENTES.md` §11.18):**
- «Ajustar línea o ruta de un trabajo al revisar o incorporar» pasa de «parcial» a verificada. La interfaz lo ofrece al aprobar
  con incorporación y al incorporar, solo hacia rutas alternas declaradas y con motivo.
- «Validar compatibilidad variante–línea–ruta y exigir motivo…» (BRE-01) pasa de pendiente de decisión a verificada: la brecha
  queda cerrada.
- 1 fila nueva verificada: rutas alternas por variante en el ruteo del catálogo (declarar y retirar, con recuadro de datos
  del laboratorio).
- Total: 266 filas; 236 verificadas; 11 pendientes de decisión; 2 sin implementar · definido; 0 parciales. Las demás cifras
  de abajo no cambian.

**Actualización del 2026-10-05 (respuestas de David a las discrepancias de los documentos, `ERP-PENDIENTES.md` §11.17):**
- Archivos: escaneos (STL, PLY y DICOM) de hasta 60 MB. Suben a 60 MiB el máximo del esquema, el límite del cuerpo, la
  restricción de la base (migración 049) y la semilla. Evidencia nueva en la fila «Archivos: adjuntar, abrir, retirar»:
  API:dentistas «escaneos de hasta 60 MiB».
- «Detalle clínico» pasa de pendiente de decisión a «sin implementar · definido». David lo decidió el 2026-10-04 para el
  laboratorio (R-24 de la SPEC de captura) y la fila no se había actualizado.
- Corrección: sí queda 1 fila «parcial», la de ajustar la ruta por trabajo (bloque D, detenido). El cierre de abajo decía
  que no quedaba ninguna.
- Total: 265 filas; 233 verificadas; 12 pendientes de decisión; 2 sin implementar · definido; 1 parcial. Las demás cifras de
  abajo no cambian.

**Actualización del 2026-10-04 (fase 17: construcción de los bloques 1, 2 y 3, prueba de D26 y recetas investigadas;
`ERP-PENDIENTES.md` §11.16):**
- Pasan a verificadas las 10 filas «sin implementar · definido» de D17, D18, D9, D11, D7, D8, D1, D2 (a), D3 y los recuadros
  de datos del laboratorio, con prueba de API y recorrido de navegador.
- D11 cambia de texto: el laboratorio elige el método en Configuración (decisión de David del mismo día).
- D15 se separa en dos filas:
  - recepción general, carga inicial, merma y traspaso: verificada;
  - recepción contra OC y consumos: sin implementar · definido. La recepción contra OC alimenta cuentas por pagar; con
    factura, cruza con D16.
- D2 (b), decidida el mismo día (días sin avance configurables), pasa de pendiente de decisión a verificada.
- D26 pasa de «parcial» a verificada (prueba del caso de solo descripción).
- 1 fila nueva verificada: recetas de referencia investigadas, cargadas como «referencia».
- Total: 265 filas; 233 verificadas; 13 pendientes de decisión; 1 sin implementar · definido. Las demás cifras de abajo no
  cambian.

**Actualización del 2026-10-04 (decisiones de David sobre el bloque siguiente, `ERP-PENDIENTES.md` §11.15; sin cambios de
código):**
- 11 filas nuevas «sin implementar · definido»: carga inicial por CSV (D17), «no caduca» por categoría (D18), recetas
  editables por Producción (D9), método fijo con nota previa (D11), corrección de capturas con privilegio (D15), demanda
  de discos en fracción (D7), remanente reutilizable (D8), reserva al aprobar (D1), cancelación con aviso inmediato
  (D2 a), reservas a faltante con aviso (D3) y recuadros de datos del laboratorio (requisito de David).
- 1 fila nueva pendiente de decisión: órdenes aprobadas que se detienen y nadie cancela (D2 b).
- D26 deja de estar pendiente. La política aprobada es la actual, y falta probar el caso de solo descripción: «parcial».
- La fila de artículos sin caducidad queda solo para los números de serie, que no se decidieron.
- Total: 263 filas; 219 verificadas; 14 pendientes de decisión. Las demás cifras de abajo no cambian.

**Actualización anterior del 2026-10-04 (fase 16: el laboratorio nunca custodia material de clientes, `ERP-PENDIENTES.md` §11.14):**
- Decisión de David. Se retiraron de código, pruebas, interfaz y documentos la causa de material del cliente y todo lo que
  la implementaba.
- Salen dos filas: la verificada de material del cliente y la pendiente de D24, que se cerró por la decisión.
- La aceptación de diferencias lista sus tres causas: menor consumo, no fue necesario y sustitución.
- La fila de Reportes cita ahora las pruebas de API 3, 4 y 12, que comprueban el bloque de diferencias; antes lo hacía la
  prueba retirada.
- Las referencias «API:diferencias N» usan la numeración vigente (15 pruebas): las 6 a 16 pasaron a ser 5 a 15.
- Se corrige una frase que la fase 15 dejó desactualizada: el consumo que contradice una aceptación exige la constancia de
  quien consume, no un motivo.
- Total: 251 filas; 219 verificadas; 14 pendientes de decisión. Las demás cifras de abajo no cambian.

**Actualización anterior del 2026-10-04 (fase 15: D20 completada en siete puntos y concurrencia en Producción,
`ERP-PENDIENTES.md` §11.13):**
- 5 filas nuevas verificadas:
  - consumo posterior a una aceptación (aceptado vigente y cobertura duplicada, con constancia);
  - no confirmar una diferencia sin mover material;
  - corrección de la orden tras una aceptación confirmada;
  - líneas fuera de D20 y límites de la aceptación en pantalla;
  - avances simultáneos de una misma UP.
- 2 filas nuevas pendientes de decisión: D25 (aceptación contradicha) y D26 (correcciones sin efecto material). D24 tenía
  propuesta; se cerró en la fase 16.
- Cambian de contenido tres filas de la fase 14, que siguen verificadas:
  - el consumo superior vuelve a medirse contra el estimado;
  - la revisión confirma o no confirma;
  - la aceptación revisa también la custodia del material sustituto.
- Total: 253 filas; 220 verificadas; 15 pendientes de decisión. Las demás cifras de abajo no cambian.

**Actualización anterior del 2026-10-04 (fase 14 de Inventarios: D20 aprobada, `ERP-PENDIENTES.md` §11.12; migración 045):**
- 9 filas nuevas verificadas:
  - línea de demanda con estimado, real, aceptado, pendiente y exceso;
  - aceptación de diferencias con permiso propio;
  - revisión técnica obligatoria;
  - consumo superior con motivo;
  - sustitución autorizada;
  - requisitos técnicos explícitos;
  - correcciones y concurrencia;
  - material del cliente con valor desconocido (retirada en la fase 16);
  - el bloque de diferencias en Reportes.
- 1 fila nueva pendiente de decisión: custodia y valoración del material del cliente (D24; cerrada en la fase 16).
- Las decisiones abiertas de Inventarios son D1–D19 y D21–D24.
- La prueba intermitente del mapa de calor (E2E:bloques) fallaba por la espera de la propia prueba, no por el producto; quedó
  corregida (§11.12.6).
- Total: 246 filas; 215 verificadas; 13 pendientes de decisión. Las demás cifras de abajo no cambian.

**Actualización anterior del 2026-10-04 (fase 13 de Inventarios: pendientes técnicos de §11.10 y propuesta D20,
`ERP-PENDIENTES.md` §11.11):**
- 8 filas nuevas verificadas: exportaciones CSV, saldo a una fecha, FEFO sugerido, adjuntos del artículo y de la recepción,
  cobertura y entrega en el reorden, conciliación en «Salud del dato», verificaciones de bitácora e integridad, y
  concurrencia del recall y de la recepción contra OC;
- las decisiones abiertas de Inventarios pasan a D1–D23 (D21 diferencias en la recepción, D22 reposición, D23 FEFO); D20 tiene
  una propuesta, no aprobada;
- Total: 236 filas; 206 verificadas; 12 pendientes de decisión; las demás cifras de abajo no cambian.

**Actualización anterior del 2026-10-04 (autorización consolidada de Inventarios, `ERP-PENDIENTES.md` §11; modelo consolidado
en las migraciones 040–044 e instalación desde cero, §11.0):**
- 2 filas nuevas verificadas: instalación desde cero con historia sintética coherente y auditoría de consistencia de cantidades
  y costos;
- 6 filas nuevas verificadas: custodia de producción, consumo desde lo entregado, cargos de material, restricciones del
  lote, cuantificación parcial y procedencia de costos;
- 1 fila nueva pendiente de decisión: correcciones de valor (D10);
- pasan a verificadas dos filas que esperaban decisión: los controles de compra (DEF-INV-07) y la devolución según la demanda
  vigente (DEF-INV-09);
- las decisiones abiertas de Inventarios están en `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (D1–D20);
- el seguimiento de cada hallazgo de la auditoría está en `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`.
- Total: 228 filas; 198 verificadas; 12 pendientes de decisión; las demás cifras de abajo no cambian.

Resumen tras la fase 4, los bloques A a G, los pendientes técnicos, la política de materiales y la autorización de
construcción de Inventarios (2026-10-04, 219 filas; 26 nuevas al separar funciones, 1 para la brecha de rutas de la API, 14
del material entregado y en evaluación, 1 de reintentos y 2 de decisiones de la auditoría de Inventarios):
- 188 verificadas de la interfaz a la base (los bloques B a G cerraron las 10 filas sin implementar y los 2 defectos
  menores; altas y retiros de trabajos amplían la fila de corrección; el material entregado y en evaluación suma 13, con la
  política aprobada por David y las decisiones de su autorización de construcción; los hallazgos corregidos de la auditoría
  de Inventarios se citan en sus filas);
- 1 estimación por diseño (simulación);
- 1 parcial: ajustar la ruta por trabajo (bloque D detenido: falta el catálogo de compatibilidades variante–línea–ruta);
- 0 sin implementar con comportamiento definido;
- 0 defectos;
- 13 pendientes de decisión (incluidas la brecha de validación de rutas de la API, BRE-01; los criterios reales y las
  conversiones de peso o volumen por material, INV-10; los controles de compra, DEC-INV-12, y si la devolución reabre la
  demanda, DEC-INV-6 (c));
- 9 de alcance por confirmar;
- 4 fuera de alcance (3 respaldadas por documento y 1 acordada);
- 2 opcionales;
- 1 control simulado retirado.

Una marca «pendiente» en la pantalla no cuenta como función hecha: el efecto de cada ajuste tiene su propia fila en
«Efectos de configuración».

Evidencia citada:
- `API:flujo` = `apps/api/test-erp/flujo.test.js`; `API:lecturas` = `apps/api/test-erp/lecturas.test.js`.
- `E2E:t1…t9` = recorridos Playwright con Keycloak real (usuarios sintéticos) y consulta a la base después de cada
  acción; consolidados en `tests/erp-browser.e2e.mjs` (13 pruebas: t9 consumo de material al completar una estación,
  t10 solicitud de repuesto desde Equipos, t11 cierre de sesión, t12 impresión, t13 Producción → Inventarios). Ver
  `docs/ERP-LOCAL-MAC.md`.
- `API:estimaciones` = `apps/api/test-erp/estimaciones.test.js`; `U:estimaciones` = `tests/estimaciones-pronostico.test.mjs`
  (4), `tests/estimaciones-eficiencia.test.mjs` (8) y `tests/estimaciones-simulacion.test.mjs` (11), sin pilas (en
  `npm test`); `NAV:estimaciones` = `tests/estimaciones-browser.mjs` (13 pasos, fase 3). La historia sintética de
  pronósticos se crea solo en la base de prueba; ver `docs/ERP-ESTIMACIONES.md`.
- Bloques B a G: `API:correccion`, `API:cabecera`, `API:retiro-precios`, `API:avisos-vencidos` y `API:efectos-configuracion` =
  `apps/api/test-erp/<nombre>.test.js`; `E2E:bloques` = `tests/erp-bloques.e2e.mjs` (11 pruebas: 3 de B, C, E, F y 5 de G).
- Autorización consolidada del 2026-10-04: `API:custodia` = `apps/api/test-erp/custodia-produccion.test.js` (11 pruebas);
  `API:compras-aprobacion` = `apps/api/test-erp/compras-aprobacion.test.js` (10); `E2E:custodia` = `tests/erp-custodia.e2e.mjs`
  (1 recorrido: surtido desde el panel heredado, consumo parcial con respuesta perdida, devolución por excedente y cifras en
  Inventarios, Producción y Finanzas); `API:material 16` = cuantificación parcial.
- Material entregado y en evaluación (política aprobada por David el 2026-10-04 y su autorización de construcción):
  `API:material` = `apps/api/test-erp/material-correcciones.test.js` (15 pruebas); `E2E:material` = `tests/erp-material.e2e.mjs`
  (4 pruebas). Los criterios de reutilización de las pruebas son SINTÉTICOS o no existen (evaluación manual).
- `E2E:bloque-a` = `tests/erp-bloque-a.e2e.mjs` (bloque A, 3 pruebas): permisos de participación y de merma, y aviso de tope de
  crédito, con casos permitidos y denegados, llamadas a la API con la sesión del navegador y consulta a la base.
- `E2E:cierre` = `tests/erp-cierre.e2e.mjs` (fase 3, 10 pruebas): cada operación desde la interfaz con Keycloak real,
  resultado visible, consulta a la base y rol sin permiso (sin control en la interfaz y 403). Se ejecuta con el arnés
  aislado `dev/erp/entorno-prueba.mjs` (base de prueba nueva, API y web propias, limpieza al final).
- AUD-21 a AUD-28 (2026-10-07):
  - compras y carga inicial: `API:compras-costos` = `apps/api/test-erp/compras-costos.test.js` (11); `API:carga-inicial`
    = `apps/api/test-erp/carga-inicial.test.js` (6); `E2E:compras` = `tests/erp-compras.e2e.mjs` (3);
    `E2E:compras-costos` = `tests/erp-compras-costos.e2e.mjs` (7: 3 de AUD-21 y AUD-22, y 4 de AUD-33 a AUD-36 y
    AUD-40);
  - nómina: `API:nomina-cuatro-ojos` = `apps/api/test-erp/nomina-cuatro-ojos.test.js` (15: 8 de AUD-23 y 7 de AUD-29 a
    AUD-32); `E2E:nomina-cuatro-ojos` = `tests/erp-nomina-cuatro-ojos.e2e.mjs` (4: 3 de AUD-23 y 1 de AUD-29 a AUD-31);
  - precio: `API:precio-orden`, `API:aprobacion-costos` y `API:precio-importe-manual` = `apps/api/test-erp/<nombre>.test.js`
    (7, 6 y 2); `U:impresion-listado` = `tests/impresion-listado.test.mjs` (4, sin pilas, en `npm test`);
    `E2E:precio-aprobacion` = `tests/erp-precio-aprobacion.e2e.mjs` (3);
  - ingreso neto: `API:ingreso-neto-periodos` = `apps/api/test-erp/ingreso-neto-periodos.test.js` (6);
    `API:inteligencia-ingreso-neto` = `apps/api/test-erp/inteligencia-ingreso-neto.test.js` (2); `E2E:ingreso-neto` =
    `tests/erp-ingreso-neto.e2e.mjs` (2: el recorrido por Finanzas, Dentistas e Inteligencia, con las canceladas antes y
    en producción y el costo de canceladas, y el portal sin canceladas).
- AUD-29 a AUD-40 (2026-10-07):
  - nómina: `API:nomina-cuatro-ojos` y `E2E:nomina-cuatro-ojos`, arriba; `tests/configuracion-formularios.test.mjs`, en
    «Configuración»;
  - compras: `API:compras-eleccion`, `API:costo-referencia` y `API:cxp-precios` = `apps/api/test-erp/<nombre>.test.js`
    (5, 5 y 4); `API:auditoria-importes` y `API:lecturas-historia` = `apps/api/test-erp/<nombre>.test.js` (2 y 9);
    `E2E:compras-costos`, arriba;
  - ingreso: `API:ingreso-canceladas` = `apps/api/test-erp/ingreso-canceladas.test.js` (3); `API:dentistas-portal-tipos`
    = `apps/api/test-erp/dentistas-portal-tipos.test.js` (1); `E2E:ingreso-neto`, arriba;
  - Inteligencia › Finanzas (AUD-40, 5c175de): `API:inteligencia-finanzas` =
    `apps/api/test-erp/inteligencia-finanzas.test.js` (3).

## Armazón (sesión, navegación, avisos)

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Acceso al tablero | Sin acceso: mostraba datos a cualquiera | `GET /api/v1/session`, `/auth/login?return_to=` (OIDC + PKCE) | sessions, users, user_identities | E2E:t2 (login Keycloak), prueba SSR «sin sesión no muestra datos» | verificado |
| Cerrar sesión | Botón sin acción | `POST /auth/logout`, `GET /auth/salir` (cierre en Keycloak con confirmación) | sessions | E2E:t11 (sesión revocada en la base, cookie eliminada, `/session` 401, regreso a «Iniciar sesión») | verificado |
| Módulos visibles por permiso | Todos visibles; perfil simulado | `lab_capabilities` de la sesión; cada lectura reautoriza (403) | role_permissions, user_grants | E2E:t3 (logística ve 4 módulos; técnico 403 al aprobar) | verificado |
| Usuario y roles en la barra | «Ana García» fijo | `GET /api/v1/session` (`roles`, `position`) | user_roles, roles, user_profiles | API:lecturas «sesión» | verificado |
| Avisos (campana) | Lista de ejemplo en memoria | `GET /api/v1/avisos`, `POST /api/v1/avisos/lectura` | notifications, notification_reads, notification_rules | API:lecturas «avisos: lectura por audiencia…»; E2E:cierre «avisos (campana)»: insignia = no leídos en la base, marcar leído / no leído / todas (`notification_reads`), persiste al recargar; recepción no recibe avisos de Equipos | verificado |
| Aviso de entorno sintético | Enlace «Entrar a Órdenes» | — | — | E2E (visible en todas las capturas) | verificado |
| Barra ejecutiva (KPI) | Series de ejemplo | `/produccion/unidades`, `/produccion/historial`, `/produccion/estructura` | production_units, production_unit_events, settings | E2E:t1/t4 + validación operacional 32/32 | verificado |
| Barrido de la interfaz completa por rol (solo lectura) | — | Todas las lecturas de cada pestaña | — | `tests/erp-barrido.mjs` con los 9 roles: admin-lab 9 módulos / 105 pestañas y dirección 9 / 103 (desde DEC-5, sin Nómina ni valuación); Recepción 4 / 21, con Finanzas solo en Nómina y valuación; sin errores de página ni de consola y sin respuestas de error de la API (ningún perfil pide datos que no puede ver) | verificado |
| Perfiles heredados (h021/h022) retirados (2026-10-06) | — | Un solo perfil: `APP_PROFILE` (y `APP_MODE`) detienen el arranque; el alta exige el contrato 2 (400 `CONTRATO_CLIENTE_REQUERIDO`) y las rutas de captura, el contexto elegido (400 `CONTEXTO_REQUERIDO`) | — | API: `nucleo-alta.test.js` «contrato 2 obligatorio: sin contract_version o sin contexto se rechaza; la clave de otro comando no se reproduce»; `nucleo-resoluciones.test.js` «una resolución con el contrato 1 (sin expected_state_token) se rechaza al validar y no deja operación» | verificado |
| Entorno de ejecución (APP_ENV) e instalación real (2026-10-06) | — | `desarrollo` (pila local) o `produccion` (variables, https, cookie Secure, sin credenciales en el código); `npm run migrar`, `instalar` y `vincular-identidad`; laboratorio y almacén predeterminado leídos de la base | `laboratory_context.environment`, `warehouses.is_default` | `tests/config.test.mjs` (5); `test-aislado/instalar.test.js` (3); `tests/instalacion.e2e.mjs` (portal instalado: 9 módulos y todas sus pestañas) | verificado |

## Órdenes de trabajo

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Listado, pestañas por estado, contadores | `INITIAL_ORDERS` en memoria | `GET /api/v1/tablero/ordenes?dias_historial=60` | orders, order_header_versions, works, order_admin, production_units, charges | E2E:t1/t2 | verificado |
| Búsqueda, categoría, prioridad, dentista, cliente, solo hoy | Filtros sobre mock | Filtrado en cliente sobre la proyección autorizada | — | E2E:t5 (búsqueda por folio) | verificado |
| Monto, saldo, cobranza | Visibles a todos | Proyección económica solo con `ordenes.economia`/`finanzas.leer` | order_admin.amount, charges, payment_applications | API:flujo «economía» | verificado |
| Estado de materiales | Derivado de mock de inventario | `materials_status` de `stock_reservations` | stock_reservations | E2E:t1 (chips) | verificado |
| Nueva orden | Toast «demostración» | Captura real `/ordenes` (`POST /api/v1/orders`, contrato v2) | orders, works, operations, business_events | E2E:t5 (duplicado enviado → OT nueva en revisión); E2E:bloques «B · solo quien captura para el cliente ve…» (el botón solo aparece con un contexto de captura, ACC-01) | verificado · se ofrece solo a quien tiene contexto de captura (ACC-01) |
| Duplicar orden | Toast «demostración» | `/ordenes?duplicar=…` lee `GET /api/v1/orders/:id` (contexto del cliente) y envía alta nueva | orders, works | E2E:t5 (paciente y trabajos precargados, OT-0037 creada); E2E:bloques «B · solo quien captura para el cliente ve…» (solo con contexto de captura del cliente) | verificado · se ofrece solo con contexto de captura del cliente (ACC-01) |
| Imprimir orden / Imprimir-PDF del listado | Toast | Vista imprimible con datos autorizados (importes solo con economía; aviso «sin validez fiscal») | — | E2E:t12 (coordinación sin importes, finanzas con importes; listado con el filtro actual); U:impresion-listado y E2E:precio-aprobacion «AUD-24» (sin `ordenes.exportar_pacientes`, el listado sale sin la columna Paciente ni el nombre; con el permiso, con ellos; la hoja de la orden conserva el paciente) | verificado (el diálogo de impresión del sistema no se automatiza) · decisión: AUD-24 (David, 2026-10-06) |
| Exportar | Toast «Exportar PDF/Excel» | `GET /api/v1/tablero/ordenes.csv` (CSV con BOM, sin fórmulas; importes solo con economía) | — | API:flujo «CSV», E2E:t5 (descarga) | verificado |
| Revisar: aprobar (prioridad, fecha compromiso, sede, importe congelado, cargo) | No existía | `GET …/:id/cotizacion`, `POST …/:id/aprobacion` | order_reviews, order_admin, order_price_lines, charges, payment_applications, order_events | API:flujo (también el acuse sin importe para Coordinación); E2E:t2 (CAR-00032 y UP creadas); API:precio-orden (AUD-26: precio unitario con descuento al centavo × cantidad, contra el oráculo); API:aprobacion-costos (AUD-27: importe manual 0 sin cargo; con todos los precios, 409; negativos y más de dos decimales, 422); API:precio-importe-manual (AUD-28: en producción con sus límites; bitácora con importe, motivo y conceptos sin precio; trabajo agregado al corregir); E2E:precio-aprobacion (conceptos sin precio junto al importe manual; aprobar con 0; aviso de la aprobación sin importe para Coordinación y con importe para Administración) | verificado · ajustar ruta por trabajo y aviso de crédito: filas propias (IMP-03, IMP-05) · decisión: AUD-26, AUD-27 y AUD-28 (David, 2026-10-06) |
| Revisar: requiere corrección | No existía | `POST …/:id/revision` | order_reviews, order_admin, notifications | API:flujo «revisión con observaciones…»; E2E:cierre «revisión «requiere corrección»»: sin observación no se envía; `order_reviews`/`order_admin` = requiere_correccion, sin cargo ni UP; técnico sin botón y 403 | verificado · corregir y reenviar la orden: fila propia (verificada en el bloque B) |
| Incorporar a producción | No existía | `POST …/:id/incorporacion` (modo configurado orden completa / por trabajos) | production_units, production_unit_events | API:flujo «orden de punta a punta…»; E2E:cierre «incorporar a producción»: aprobar sin incorporar deja el cargo y ninguna UP; «Incorporar» crea una UP por trabajo, visibles en el tablero; recepción sin botón y 403 | verificado |
| Cambiar datos con motivo | No existía | `POST …/:id/datos` | order_admin, order_events, audit_entries | API:flujo «revisión con observaciones…»; E2E:cierre «cambiar datos con motivo»: sin motivo no se guarda; fecha compromiso pasada → 422 visible y nada cambia (fase 3: misma regla que al aprobar); `order_admin`, `order_events` y `audit_entries` con el motivo; técnico sin botón y 403 | verificado · fechas solicitada y de recepción e instrucciones: fila propia (IMP-02) |
| Corregir y reenviar una orden devuelta (corrección por trabajo y nueva revisión) | No existía | `PATCH /api/v1/orders/:id` (`corregirOrden`, SPEC-03: correcciones, altas y retiros de trabajos; autoridad de captura por contexto, ACC-01) · interfaz: «Corregir y reenviar» en la hoja de la orden, solo con contexto de captura del cliente → `/ordenes?corregir=…` | works (retiro: 039), work_versions, order_header_versions, orders, order_admin, stock_reservations, inventory_reservation_actions, business_events, order_events, audit_entries, notifications | API:correccion (5: autoridad y rechazos sin escrituras; versión nueva por trabajo y de cabecera; reservas reemplazadas; reintento idempotente; 409 por demanda sin procesar; con material surtido, queda por resolver (040); materiales de la UP con la demanda vigente; altas con su demanda y retiros que conservan historia y cancelan reservas; la orden no queda vacía; un retirado no se corrige, no se deshace ni se incorpora; cobertura de cabecera solo de vigentes); E2E:bloques «B · corregir y reenviar…», «B · agregar y retirar trabajos…» y «B · solo quien captura…» (Coordinación, sin contexto, no ve la acción) | verificado (bloque B y pendientes técnicos: correcciones, altas y retiros de trabajos pendientes; paciente, solicitante y origen) · con material ya surtido: política aprobada por David (2026-10-04), filas «Material entregado…» de Inventarios |
| Ajustar línea o ruta de un trabajo al revisar o incorporar (IMP-03; bloque D, opción c) | — | Revisión: «Ruta de cada trabajo» al aprobar con incorporación; «Incorporar a producción» abre el diálogo de rutas si algún trabajo tiene alternas · `GET …/:id/rutas`, `POST …/:id/aprobacion` e `…/incorporacion` con `rutas` (`reason` en los ajustados; exige `ordenes.revisar`) | production_units, work_route_adjustments, order_events, audit_entries | API:rutas-alternas 2 y 3, API:rutas «rutas: alta con borrador…» (aprobación con una alterna declarada y motivo); NAV:erp-rutas-alternas pasos 2 y 3 | verificado (bloque D, 050) |
| Validar compatibilidad variante–línea–ruta y exigir motivo al aprobar o incorporar con `rutas` (API; BRE-01) | — | `POST …/:id/aprobacion` e `…/incorporacion` con `rutas` (`apps/api/src/modulos/tablero-ordenes.js`, función `incorporar`) | work_route_adjustments (guarda `guard_work_route_adjustment`), catalog_item_route_alternates, audit_entries | API:rutas-alternas 2 y 3 (ruta no declarada → 422 RUTA_NO_COMPATIBLE sin aprobar; sin motivo → 422 MOTIVO_REQUERIDO; alterna retirada → 422; asignación original y efectiva registradas e inmutables) | verificado · brecha cerrada (bloque D, opción c, 050): solo la ruta propuesta o una alterna vigente de la variante, con motivo y estación inicial activa |
| Rutas alternas por variante en Producción › Rutas › Ruteo del catálogo: declarar (ruta activa y publicada, distinta de la propuesta, con motivo; avisa los pasos de la receta que no tiene) y retirar con motivo; recuadro de datos del laboratorio | No existía | `GET /api/v1/produccion/ruteo` (`alternates`) · `POST /api/v1/produccion/ruteo/:id/alternas` (`declararRutaAlterna`) · `POST …/ruteo/alternas/:id/retiro` (`retirarRutaAlterna`), `produccion.configurar` | catalog_item_route_alternates (guarda `guard_route_alternate`), audit_entries | API:rutas-alternas 1 y 4 (permisos, validaciones, duplicada, retiro, guardas; si la alterna pasa a ser la propuesta, se retira sola); NAV:erp-rutas-alternas pasos 1 y 4 | verificado (bloque D, 050) |
| Aviso de tope de crédito al revisar | — | `GET …/:id/cotizacion` entrega saldo, límite y política (con economía) | — | `tests/credito.test.mjs` (6: regla, ajuste apagado, sin datos económicos, igualdad, importe desconocido, centavos exactos); API:flujo «revisión: saldo, límite e importes solo con permiso de economía; el tope de crédito informa sin bloquear la aprobación»; E2E:bloque-a «A3 · aviso de tope de crédito…»: Coordinación no recibe saldo, límite ni importes (respuesta inspeccionada) ni ve el aviso; Administración lo ve con saldo de la base + importe de la cotización; con el ajuste apagado desaparece; aprobar no se bloquea y el cargo conserva el importe | verificado (bloque A: IMP-05 y DEF-03; aviso informativo, solo con permiso de economía) |
| Cambio controlado de fecha solicitada, de recepción e instrucciones comunes (SPEC-02 v0.6) | — | `POST /api/v1/tablero/ordenes/:id/cabecera` (`registrarCambioCabecera`) · interfaz: «Cambiar fechas» en la hoja de la orden | order_header_versions, orders, order_header_changes, order_header_change_works, order_admin, order_events, audit_entries | API:cabecera (permisos, motivo y cobertura por trabajo; valores anteriores y nuevos exactos; retirada a nulo; tras aprobar e incorporar; entregada → 409; la base exige cobertura completa); E2E:bloques «C · cambiar fechas…» | verificado para cambios administrativos de fecha solicitada y de recepción (bloque C) · instrucciones comunes y cambios que alteran la fabricación: pendiente de decisión (DEC-2 y P7) |
| Entregar | No existía | `POST …/:id/entrega` | order_deliveries, order_delivery_units, production_units | API:flujo, E2E:t3 | verificado |
| Detalle completo: resumen, UP, revisiones, entregas | `ORDENES_DETALLE` de ejemplo | `GET /api/v1/tablero/ordenes/:id` | varias | E2E:t4/t5 | verificado |
| Actividad (bitácora) | Eventos de ejemplo | `GET …/:id/actividad` | order_events | API:flujo, E2E:t5 | verificado |
| Notas internas: crear, editar, resolver, cancelar, archivar | Estado en memoria | `GET/POST …/:id/notas`, `POST …/notas/:noteId`, `…/estado` | order_notes, order_events | E2E:t5 | verificado |
| Archivos: adjuntar, abrir, retirar con motivo | Toast | `POST/GET /api/v1/archivos`, `GET …/:id/contenido`, `POST …/:id/retiro` | attachments, attachment_contents | E2E:t5; API:dentistas «escaneos de hasta 60 MiB» (31 y 60 MiB aceptados, 60 MiB + 1 byte rechazado; 049) | verificado |
| Detalle clínico (dientes, colores, instrucciones) | Mostrado | No se proyecta en el tablero | — | — | sin implementar · definido: David decidió el 2026-10-04 que todo usuario del laboratorio con acceso a la orden ve lo mismo que el dentista (DEC-2 para el laboratorio; R-24 de `docs/specs/SPEC-CAPTURA-ORDEN.md`). Se construye con la captura de orden (R-24, R-189 y R-150). Siguen abiertos el nombre del paciente en exportaciones (CLI-05, TRV-05) y si se registran las lecturas (CLI-04) |
| Chat con el dentista | Toast | — | — | — | fuera de esta fase · alcance por confirmar (E-01: sin acuerdo explícito; sin mensajería externa) |

## Producción · Torre de Control

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Tablero de flujo (columnas por estación, UP reales) | UP derivadas con `hash01` | `GET /produccion/unidades`, `/produccion/estructura` | production_units, route_nodes, stations, settings | E2E:t1/t2 | verificado |
| Completar estación | Movimiento en memoria | `POST /produccion/unidades/:id/avance` (revisión optimista; compuerta de Calidad) | production_units, production_unit_events | API:flujo, E2E:t2 | verificado |
| Avances simultáneos de una misma UP (dos personas, misma revisión): uno avanza y el otro recibe el conflicto de revisión, sin duplicar avance, participación, evento ni consumo; el reintento con la misma clave devuelve el mismo acuse | Defecto (404 en lugar de 409), fase 15 | `POST /produccion/unidades/:id/avance` (`unidadParaActualizar`: la fila de la UP se bloquea sola) | production_units, production_unit_events, piecework_participations, order_events | API:produccion-concurrencia | verificado |
| Iniciar en estación | No existía | `POST …/:id/inicio` | production_units.started_at, eventos | E2E:t5 | verificado |
| Adelantar a… (supervisión, con motivo) | Movimiento sin control | `POST …/:id/adelanto` (nunca omite Calidad) | eventos `salida`+`excepcion` | E2E:t5; API:flujo «orden de punta a punta…» (fase 3: 403 sin `produccion.supervisar`; 409 `NO_SE_PUEDE_OMITIR_CALIDAD` sin mover la UP ni dejar eventos) | verificado |
| Regresar a estación (tipo y causa) | En memoria | `POST …/:id/regreso` (retrabajo crea registro en Calidad) | production_unit_events, reworks | E2E:t5 | verificado |
| Entregar desde el tablero | Movía a «entregado» | `POST /tablero/ordenes/:id/entrega` | order_deliveries | E2E:t3 | verificado |
| Línea de tiempo de la UP | Eventos simulados | `GET /produccion/unidades/:id/eventos` | production_unit_events | E2E:t4 | verificado |
| Capacidad, restricciones, riesgo de entrega, pronóstico | Constantes de ejemplo | Configuración `produccion.capacidad/plazos/restricciones/costos/acciones_restriccion` + hechos | settings_versions, eventos | E2E:t4, validación 32/32 | verificado |
| Analítica de flujo (series diarias, entregas por hora) | `FLOW_HISTORY` de ejemplo | `GET /produccion/historial` | production_unit_events, reworks, nonconformities | API:lecturas, E2E:t4 | verificado |
| Precisión del pronóstico | 4 periodos inventados | Promedio de semanas cerradas con pronóstico registrado antes de empezar (`GET /inteligencia/operacional` › `precision`, con `motivo`, `semanas_excluidas` y límite de 26 instantáneas; solo con `inteligencia.leer`) | bi_forecast_snapshots, production_units | API:estimaciones «precisión del pronóstico: semanas pasadas registradas antes de empezar…» (5 semanas sintéticas en la base de prueba: desvío, pronóstico 0 excluido, acotada a 0, exacta, semana abierta; = SQL independiente); U:estimaciones (promedio en décimas = `round(avg,1)`; motivo sin valor: sin historia / sin permiso / no disponible); NAV:estimaciones pasos 1–5 (mismo valor en Inteligencia › Operacional y Producción › Analítica; técnico «Sin permiso» y 403; coordinación sin botón de registro y 403) | verificado (en la base de trabajo muestra «—» hasta que cierre una semana con pronóstico registrado) |
| Eficiencia de flujo | Simulada | MEDIDA: Σ (salida − inicio) ÷ Σ ciclo de las UP entregadas en 7 días con «Iniciar» en todas sus visitas (`/produccion/unidades` › `flow_measure`), con cobertura; si no hay ninguna, la estimación rotulada «est.» (minutos estándar ÷ ciclo laboral). Por UP y por estación, la estimación se rotula «est.» | production_unit_events, production_units | API:estimaciones «eficiencia de flujo medida…» (= cálculo independiente); U:estimaciones (8); NAV:estimaciones pasos 6–8 («Iniciar» y «Completar» desde la interfaz → medida = Σ proceso ÷ Σ ciclo independiente) | verificado (medida con cobertura; la semilla no trae «Iniciar», así que en la base de trabajo se ve la estimación rotulada hasta que se usen) |
| Eventos de flujo (auditoría) y Historial | Derivados de mock | `GET /produccion/eventos` (cursor, filtros, búsqueda) | production_unit_events, attachments | API:lecturas | verificado |
| Trazabilidad de materiales por UP | Mock de inventario | `GET /produccion/trazabilidad` | stock_movements, stock_lots, stock_reservations | API:lecturas «trazabilidad de material por UP…» (incluye 403 sin `produccion.leer` ni `ordenes.leer`, con usuario sintético: los 9 roles tienen `ordenes.leer`); E2E:cierre «trazabilidad de materiales por UP»: movimientos con lote y demanda pendiente de la UP = base | verificado |
| Detalle de orden (pestaña) | Mock | igual que Órdenes | — | E2E:t4 | verificado |
| Selector «Inspector / Solo lectura» | Simulador de perfil | Eliminado: permisos reales | — | — | retirado (control no efectivo) |
| Consumo de material al completar estación | Diálogo sobre mock | Si la receta congelada prevé material pendiente en el nodo actual: diálogo (`GET /inventario/consumo-up/:id`) → hoja de consumo precargada (lote y cantidad, `POST /inventario/consumos`) o «Completar sin registrar»; completar nunca descuenta solo | stock_movements (consumo), stock_reservations, production_unit_events | E2E:t9 (técnico: consumo de 1 con lote, movimiento −1 ligado al trabajo y la UP avanza) | verificado |
| Surtido heredado con lote retenido | 503 (error de base no reconocido) | `lotEligibilitySql`/E excluyen lotes con retención vigente → 409 `LOTE_NO_ELEGIBLE`; el disparador de 026 queda como defensa | inventory_lot_holds, stock_movements | API:inventarios «retención: el surtido heredado rechaza…»; E2E:cierre «surtido heredado con lote retenido»: el lote retenido aparece «No elegible» sin cantidad; si se retiene durante la captura, alerta `LOTE_NO_ELEGIBLE` con el detalle del servidor, sin salida ni cambio en la reserva; técnico sin botón y 403 (preparación: artículo, lotes y reserva propios en la base de prueba) | verificado |

## Calidad

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Lista de inspección (filtros del resumen) | Partidas de ejemplo | Modelo real (UP en estación de Calidad) | production_units | E2E:t3 | verificado |
| Checklist versionado | Plantilla fija | `GET /calidad/checklists` | quality_checklists, quality_checklist_versions | E2E:t3 | verificado |
| Liberar calidad (criterios obligatorios, materiales) | En memoria | `POST /calidad/unidades/:id/inspeccion` (avance automático configurable) | quality_inspections, production_units | API:flujo, E2E:t3 | verificado |
| Rechazar con no conformidad | En memoria | igual, `outcome: rechazada` + `nc` | nonconformities, notifications | API:flujo, E2E:t5 | verificado |
| Devolver a estación (sin retrabajo) | En memoria | `POST /produccion/unidades/:id/regreso` (`retorno-operativo`) | production_unit_events | API (dominio); E2E:cierre «devolver a estación sin retrabajo»: desde el tablero (retorno operativo) y desde la inspección; evento `regreso` con `retorno-operativo` y nodo de destino, sin retrabajo ni no conformidad; calidad sin botón y 403 | verificado |
| Evidencias de inspección | Toast «demo» | `/api/v1/archivos` (entidad `unidad`) | attachments | E2E:t5 (entidad orden; misma ruta) | verificado |
| No conformidades: registrar, revisar, cerrar con resolución, reabrir | Toast | `GET/POST /calidad/no-conformidades`, `…/:id/estado` | nonconformities | API:flujo, E2E:t5 | verificado |
| Retrabajos: crear (desde NC o directo), iniciar, completar | Toast | `GET/POST /calidad/retrabajos`, `…/:id/estado` | reworks, production_unit_events | API:flujo, E2E:t5 | verificado |
| Resumen de retrabajos (costo y tiempo) | Constantes | Costo de referencia configurado + tiempos registrados | reworks, settings | E2E:t4 | verificado |

## Producción · Rutas de producción, estaciones y líneas

Evidencia: `API:rutas` = `apps/api/test-erp/rutas.test.js` (6 pruebas); `E2E:rutas` = `tests/rutas-browser.mjs`
(28 pasos con Keycloak real y consulta a la base; repetido sobre el árbol integrado).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Lista de rutas, filtros, mostrar inactivas | `RUTAS` de ejemplo | `GET /produccion/rutas` | production_routes, route_versions, route_nodes, catalog_item_routing | API:rutas, E2E:rutas | verificado |
| Crear ruta, editar nodos (agregar, quitar, reordenar, tipo, estación, minutos), guardar borrador | Toast «demo» | `POST /produccion/rutas`, `POST /produccion/rutas/:id/versiones/:v` | route_versions, route_nodes | API:rutas, E2E:rutas | verificado |
| Validar y publicar (archiva la anterior; cierre Calidad → Entrega obligatorio) | Reglas locales | `GET …/validacion`, `POST …/publicacion` + disparador `guard_route_publication` | route_versions, notifications, audit_entries | API:rutas, E2E:rutas | verificado |
| Borrador desde publicada o vacío, descartar, archivar, activar/desactivar ruta | No existía | `POST …/versiones`, `…/descarte`, `…/archivo`, `POST /produccion/rutas/:id` | route_versions, production_routes | API:rutas, E2E:rutas | verificado |
| Estaciones: alta, edición, responsable, sede, orden, activar/desactivar (con bloqueos si hay UP o rutas publicadas) | Vista de Configuración de ejemplo | `GET/POST /produccion/estaciones`, `…/:id`, `…/orden` | stations, audit_entries | API:rutas, E2E:rutas | verificado |
| Líneas: alta, renombrar, activar/desactivar | No existía | `GET/POST /produccion/lineas`, `…/:id` | production_lines | API:rutas, E2E:rutas | verificado |
| Ruteo del catálogo (variante → línea + ruta publicada) | No existía | `GET /produccion/ruteo`, `POST /produccion/ruteo/:id` | catalog_item_routing | API:rutas, E2E:rutas | verificado |
| Supervisión de rutas | Modelo simulado | Modelo de flujo real + configuración | settings | E2E:rutas (árbol integrado) | verificado |
| Detalle de partida (UP real, eventos, regresos, retrabajos, materiales) | 3 partidas de ejemplo | `GET /produccion/rutas/partidas(/:id)` | production_units, production_unit_events, reworks, recipes, stock_reservations | API:rutas, E2E:rutas | verificado |
| Tipos de nodo opcional/condicional/paralelo/decisión | Etiquetas | El motor recorre la ruta en secuencia | — | — | pendiente de decisión del negocio (DEC-1: RUT-01 a RUT-05) |
| «Ver kardex y lotes en Inventarios» (detalle de partida) y «Inventarios» (materiales de la orden) | Navegación | Abre Inventarios · Consumo por UP filtrado por la UP o el folio (incluye entregadas) | — | E2E:t13 (solo la UP de la partida) | verificado |

## Destajo y nómina productiva

Evidencia: `API:destajo` = `apps/api/test-erp/destajo.test.js` (8 pruebas); recorridos de navegador del agente (R1
coordinador, R2 roles, R3 finanzas, con consulta a la base) y comprobación en el árbol integrado (pestaña Destajo con
el modelo real; técnico «restringido»).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Lista de UP con participaciones, filtros y KPIs | Memoria, flotantes | `GET /destajo/unidades` | piecework_participations, production_units | API:destajo, navegador | verificado |
| Detalle por UP: visitas y estimación (tarifa × complejidad × reglas) | Memoria | `GET /destajo/unidades/:id` | participaciones, versiones, configuración versionada | API:destajo (montos exactos) | verificado |
| Participación desde el avance del tablero (`data.participacion`) | — | disparador sobre `production_unit_events` (`salida`); datos inválidos → cuarentena + aviso | piecework_participations, piecework_quarantine | API:destajo «permiso: declarar la participación desde el avance exige destajo.registrar; sin él, 403 y ningún efecto» y «el avance del tablero materializa…» (la declara Coordinación); E2E:bloque-a «A1 · participación desde el avance…»: el técnico recibe 403 sin escrituras (UP, eventos, participación, cuarentena, consumos, eventos de negocio, auditoría ni registro de operación), completa desde el tablero sin participación y Coordinación la declara y se ve en Destajo; E2E:cierre «participación desde el avance del tablero» | verificado (bloque A: corregido DEF-01; el avance con participación exige `destajo.registrar`) · capturarla en la interfaz: DEC-3 |
| Registrar visita sin participación; corregir (colaboradores, complejidad, completitud); anular/restaurar | Toast, 30 % fijo | `POST /destajo/participaciones`, `…/:id/correccion` | piecework_participation_versions, audit_entries | API:destajo, navegador | verificado |
| Evidencia (archivo) de la participación | Bandera | `/archivos` (entidad `participacion_destajo`) | attachments | API:destajo «corrección con motivo…; evidencia en archivos» (contenido descargado idéntico, retiro con motivo, 410 tras retirar); E2E:cierre «evidencia de destajo»: subida, descarga desde la interfaz con contenido idéntico, retiro con motivo (`withdraw_reason`, `withdrawn_by`); dirección solo lee (sin Adjuntar/Retirar, 403) y finanzas 403 | verificado |
| Nómina: periodos, cálculo (corrida inmutable), revisión, aprobación, reapertura con motivo | Cortes fijos | `GET/POST /nomina/periodos…` | payroll_periods, payroll_runs, payroll_lines | API:destajo, navegador | verificado |
| Ajustes con motivo y pagos (por empleado o todos) | Pago fijo | `POST …/ajustes`, `…/pagos`; `GET /nomina/pagos` | payroll_adjustments, payroll_payments | API:destajo, navegador | verificado |
| Configuración de tarifas, reglas y ajustes | Copias locales | Ámbitos `destajo.*` y `nomina.politica` (`/configuracion/ajustes/:scope`) | settings_versions | API:destajo, NAV:configuracion (f2-destajo: tarifas, reglas y nómina guardadas con motivo y leídas por Destajo con la misma revisión) | verificado |
| Política de nómina: apagar una regla de cuatro ojos o, desde AUD-32, «Quien calcula no aprueba» exige «Política de nómina» (`nomina.politica`); encenderla o editar otro campo, no; una regla de cuatro ojos que falta en la versión guardada cuenta como encendida, y «Quien calcula no aprueba», sin valor de fábrica, como apagada (AUD-23, 065; AUD-32) | — | `POST /configuracion/ajustes/nomina.politica` (403 `APAGAR_REGLA_NO_AUTORIZADO`), `apagar_exige` en la lectura del ámbito | settings_versions, permissions | API:nomina-cuatro-ojos (incluye una política guardada antes de la 065, y «AUD-32…»); `tests/configuracion-formularios.test.mjs` «AUD-23…» y «AUD-32…»; NAV:configuracion (f3-visibilidad: «Quien calcula no aprueba», una vez encendida, queda fija); E2E:nomina-cuatro-ojos (Chromium y Firefox; la de Configuración comprueba también el candado de AUD-32) | verificado · decisión: AUD-23 (David, 2026-10-06) y AUD-32 (David, 2026-10-07) |
| Cancelación de un periodo con ajustes de otra persona o en la ficha propia: solicitud, autorización por otra persona, retiro y periodo en pausa (AUD-23, 065) | Cancelación directa, sin otra persona (R23) | `POST /nomina/periodos/:id/cancelacion` (deja la solicitud), `…/cancelacion/autorizacion` (409 `SEGREGACION_FUNCIONES`), `…/cancelacion/retiro` (409 `RETIRO_NO_PERMITIDO`); en pausa, 409 `CANCELACION_PENDIENTE` | payroll_cancellation_requests, payroll_periods | API:nomina-cuatro-ojos; E2E:nomina-cuatro-ojos (también con la regla apagada, ficha propia y aviso de cálculo en pausa; Chromium y Firefox) | verificado · decisión: AUD-23 (David, 2026-10-06) · rechazo, quién autoriza y aviso al pedirla: filas propias (AUD-29 a AUD-31) |
| Aviso dirigido a una persona, sin montos: ajustes descartados por una cancelación (AUD-23, 065) y rechazo de la solicitud de cancelación, a quien la pidió (AUD-29) | — | `GET /avisos` (campo `dirigido`), `POST /avisos/lectura` | notifications.audience_user_id | API:nomina-cuatro-ojos; E2E:nomina-cuatro-ojos | verificado · decisión: AUD-23 (David, 2026-10-06) y AUD-29 (David, 2026-10-07) |
| Rechazar una solicitud de cancelación de nómina con motivo: otra persona con `nomina.aprobar`; quien la pidió no la rechaza, la retira; el periodo sale de la pausa y sigue abierto; franja con el motivo en Nómina productiva (AUD-29, 066) | — | `POST /nomina/periodos/:id/cancelacion/rechazo` (`rechazarCancelacionNomina`; sin motivo, 400; quien la pidió, 409 `RECHAZO_NO_PERMITIDO`; sin solicitud, 409 `SIN_SOLICITUD`); bitácora `cancelacion_rechazada`; aviso dirigido `nomina.cancelacion_rechazada` | payroll_cancellation_requests (estado `rechazada`, `resolution_reason`), payroll_periods, notifications | API:nomina-cuatro-ojos «AUD-29…» y «AUD-29 y AUD-31 (066)…» (la base repite la regla); E2E:nomina-cuatro-ojos «AUD-29 a AUD-31 en pantalla» (Chromium y Firefox) | verificado · decisión: AUD-29 (David, 2026-10-07) |
| Quién autoriza la cancelación de un periodo: no quien tiene ajustes en su propia ficha en ese periodo, que sí la rechaza; quien solo registró ajustes de otras personas, sí; con la regla apagada autoriza y la auditoría deja una sola excepción (AUD-30) | — | `POST /nomina/periodos/:id/cancelacion/autorizacion` (409 `SEGREGACION_FUNCIONES`); `acciones.autorizar_cancelacion` y `cancelacion.autorizacion_bloqueada` en la lectura del periodo | payroll_adjustments, staff_members (`user_id`), payroll_cancellation_requests | API:nomina-cuatro-ojos (tres «AUD-30…», una con las dos causas a la vez); E2E:nomina-cuatro-ojos «AUD-29 a AUD-31 en pantalla» («Autorizar cancelación» deshabilitado con la explicación) | verificado · decisión: AUD-30 (David, 2026-10-07) |
| Aviso al pedir la cancelación de nómina, a quienes pueden autorizarla (`nomina.aprobar`) menos a quien la pidió, sin montos ni el motivo; configurable en Configuración › Avisos. Un aviso por permiso puede excluir a una persona: no lo ve, no lo cuenta ni lo marca (AUD-31, 066) | — | `notify(…, exceptUserId)` (`comun.js`); `GET /avisos` y `POST /avisos/lectura` (por id y «todos») la excluyen; regla `nomina.cancelacion_solicitada` en `/configuracion/avisos/reglas` | notifications (`audience_except_user_id`), notification_rules | API:nomina-cuatro-ojos «AUD-31…» y «AUD-29 y AUD-31 (066)…»; `tests/configuracion-formularios.test.mjs` «AUD-29 y AUD-31…» (etiquetas) y «AUD-29 a AUD-31…» (explicación de la regla); E2E:nomina-cuatro-ojos «AUD-29 a AUD-31 en pantalla» (comprueba en la respuesta y en pantalla que quien la pidió no lo recibe) | verificado · decisión: AUD-31 (David, 2026-10-07) · la regla del aviso solo existe donde la siembra la semilla de desarrollo: en una instalación real, Avisos no lo ajusta hasta que exista (pregunta abierta, `ERP-PENDIENTES.md` §13.6.4) |
| Vista «mis participaciones» del técnico | — | — | — | — | sin implementar · definido: DEC-5, decidida por David el 2026-10-05. Ver pagos y costos se asigna por usuario desde Configuración; de fábrica solo Recepción. El técnico no ve pagos de fábrica; DEC-5 no pide una vista de solo los propios (DES-01) |
| Reglas fiscales (ISR, IMSS, CFDI) | — | — | — | — | fuera de alcance (respaldado: AGENTS.md y ERP-DISENO §2.2, hasta tener información confirmada; E-02) |

## Equipos

Evidencia: `API:equipos` = `apps/api/test-erp/equipos.test.js` (11 pruebas); recorridos de navegador del agente con
`admin-lab`, `tecnico`, `direccion` y `recepcion` (70 comprobaciones con consulta a la base).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Catálogo, filtros, alta/edición con revisión, baja y reactivación | Mock | `GET/POST /equipos`, `/equipos/:id`, `…/baja`, `…/reactivacion` | equipment, equipment_events | API:equipos, navegador | verificado |
| Ficha técnica, garantía, manuales y documentos | Toast | `/archivos` (entidades `equipo`, `equipo_ot`) | attachments | navegador | verificado |
| Planes preventivos y órdenes de trabajo (abrir, iniciar, cerrar con evidencia, cancelar; costos y anulación) | Toast | `/equipos/planes`, `/equipos/ordenes`, `…/cierre`, `…/costos`, `…/anulacion` | equipment_maintenance_plans, equipment_work_orders, equipment_work_order_lines | API:equipos, navegador | verificado |
| Uso real (registro manual + trabajos de la estación desde eventos de UP) | Mock | `GET /equipos/uso`, `POST /equipos/:id/uso` | equipment_usage_records, production_unit_events | API:equipos, navegador | verificado |
| Bloqueos con UP afectadas; alertas con aviso al panel | `INITIAL_ORDERS` / toast | `/equipos/bloqueos`, `/equipos/alertas`, `/equipos/alertas/avisos` | equipment_blocks, equipment_alert_notices, notifications | API:equipos, navegador | verificado |
| Vida útil y Financiero (costos registrados; estimación operativa, no contable) | Mock | `GET /equipos/vida-util`, `/equipos/financiero` (403 sin economía) | equipment, lines | API:equipos, navegador | verificado |
| Solicitar repuesto (desde la ficha del equipo) | Folio local | `POST /inventario/compras/solicitudes` (artículo, almacén, cantidad; el equipo queda en el motivo); exige `inventario.comprar` | inventory_purchase_requests | E2E:t10 (almacén: solicitud abierta de 2 unidades ligada al equipo) | verificado |
| Bloqueo que impide avanzar UP en el tablero | — | — | — | — | pendiente de decisión del negocio (DEC-4; hoy informativo) |

## Configuración

Evidencia: `API:configuracion` = `apps/api/test-erp/configuracion.test.js` (19 pruebas); `tests/configuracion-formularios.test.mjs`
(12 pruebas: un formulario por cada uno de los 47 ámbitos registrados, ida y vuelta exacta contra el esquema del servidor,
validación de cliente = rechazo del servidor, visibilidad por perfil con permisos reales, reglas de aviso sin emisor,
ajustes sin efecto marcados «pendiente»; desde AUD-23, las reglas de cuatro ojos que sin el permiso no se apagan; desde
AUD-32, «Quien calcula no aprueba»; y, desde AUD-29 a AUD-31, las etiquetas de los avisos de la solicitud de cancelación y
la explicación de su regla);
`NAV:configuracion` =
`tests/configuracion-browser/run.mjs` (18 recorridos con `admin-lab`, `direccion`, `tecnico`, `coordinador`, `finanzas` y
`almacen`, con consulta a la base; 18/18 sobre el árbol integrado en base recién creada, que es su requisito: sobre una base
ya recorrida algunos pasos no generan cambios y se detienen, con razón).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Usuarios: lista, invitar/cancelar, suspender/reactivar, asignar/quitar roles | Datos fijos, menús sin efecto | `/configuracion/usuarios…`, `/configuracion/invitaciones…` | users, user_roles, user_invitations (funciones controladas 020 + corrección 031) | API:configuracion, navegador | verificado (crear la cuenta en Keycloak es paso manual documentado) · crear la cuenta del invitado: fila propia (TRV-04) |
| Roles: etiqueta, permisos, miembros | Sin efecto | `/configuracion/roles…` | roles, role_permissions | API:configuracion, navegador | verificado |
| Mi cuenta: nombre, puesto, contacto, preferencias, cerrar otras sesiones | Local | `/cuenta/perfil`, `/cuenta/preferencias`, `/cuenta/sesiones/cierre` | users, user_profiles, user_preferences, sessions | API:configuracion, navegador | verificado |
| Sedes y personal operativo | Texto fijo | `/configuracion/sedes…`, `/configuracion/personal…` | sites, staff_members | API:configuracion, navegador | verificado |
| Catálogos técnicos (10) | «Agregar» sin efecto | `/configuracion/catalogos/:clave…` | tech_catalog_items | API:configuracion, navegador | verificado |
| Segmentos, listas de precios y precios (lote con motivo) | Local | `/configuracion/segmentos…`, `/listas-precios…`, `/precios` | customer_segments, price_lists, price_list_items | API:configuracion, navegador | verificado |
| Ámbitos de configuración (formulario, revisión, motivo, 409, historial y restaurar) | Toast «(ejemplo)» | `/configuracion/ajustes/:scope`, `/configuracion/ambitos/:scope/versiones/:rev` | settings_versions, settings_current | API:configuracion, formularios, navegador | verificado · el mecanismo; el efecto de cada ajuste está en «Efectos de configuración» |
| Reglas de aviso y auditoría | Interruptores locales, datos fijos | `/configuracion/avisos/reglas…`, `/configuracion/auditoria` | notification_rules, audit_entries | API:configuracion, navegador; fase 3: la regla «Saldo vencido» (`finanzas.vencido`), que ningún proceso emite, se advierte en pantalla (`f3-inventarios`) y `tests/configuracion-formularios.test.mjs` «avisos: las reglas configurables que ningún código…» exige que la advertencia coincida con el código | verificado (reglas) · emitir «Saldo vencido»: fila propia (IMP-06) |
| Checklist de calidad | «Agregar» sin efecto | `/calidad/checklists…` | quality_checklists | API:configuracion, navegador | verificado |
| Estaciones (alta, edición, orden, baja) y líneas; flujo por línea (solo lectura de la ruta publicada) | Lista fija | API de Rutas: `/produccion/estaciones…`, `/produccion/lineas…`, `GET /produccion/rutas` | stations, production_lines, route_nodes | navegador del agente (f2-estaciones, 13 comprobaciones con la base) | verificado |
| Ámbitos de destajo y nómina, equipos (2 + catálogo `tipos_equipo` + 4 reglas de aviso), costos de referencia y acciones por restricción, logística (5), transiciones de clínica, finanzas (2) | Vistas simuladas | `/configuracion/ajustes/:scope`, `/configuracion/catalogos/:clave` | settings_versions, tech_catalog_items, notification_rules | API:configuracion (16), formularios (ida y vuelta con el esquema del servidor), navegador del agente | verificado |
| Ámbitos de Inventarios (5: costeo, caducidad con regla entre campos, reorden, conteos, compras) e Inteligencia (3: tablero, alertas con rangos consecutivos, metas) | Toggles y campos sin efecto | `/configuracion/ajustes/inventario.*`, `inteligencia.*` | settings_versions | formularios, NAV:configuracion (f3-inventarios, f3-inteligencia) | verificado |
| Almacenes y ubicaciones (alta, edición, desactivar/reactivar con motivo; predeterminado protegido; 409 con existencia) | Tabla de ejemplo | API de Inventarios: `/inventario/almacenes…`, `/inventario/ubicaciones/:id` | warehouses, inventory_warehouse_profiles, inventory_locations, audit_entries | NAV:configuracion (f3-inventarios) | verificado |
| Visibilidad del módulo por permisos del área (sin ampliar permisos): categorías y secciones filtradas por la lectura que exige cada ámbito; candado en lo que no se puede modificar | Todo visible | `lib/orderConfig.js` + `components/configuracion/visibilidad.js`; listas del servidor | — | formularios (perfiles reales), NAV:configuracion (f3-visibilidad: coordinación 12 categorías, finanzas 11, almacén 6, dirección 17 en lectura, técnico sin módulo) | verificado |
| Panel lateral (categorías visibles, secciones editables, cambios recientes, auditoría) | Datos de ejemplo | ajustes, `/configuracion/auditoria?limit=5`, usuarios, roles, sedes | settings_current, audit_entries | NAV:configuracion (f3-resumen) | verificado |
| Importar precios desde archivo | Toast / local | — | — | — | alcance por confirmar (E-12) |
| Retirar un precio de una lista | Eliminar en local | `POST /api/v1/configuracion/precios/retiro` (`retirarPrecio`) · capturar de nuevo con `POST /configuracion/precios` lo reactiva | price_list_items | API:retiro-precios (gestionar + economía; motivo; fila conservada con quién, cuándo, por qué y operación; cotización faltante → aprobación con importe manual; reactivación auditada); E2E:bloques «E · retirar precio…» | verificado (bloque E: retiro lógico con motivo; la cotización lo trata como faltante) |
| Crear la cuenta del invitado en el proveedor de identidad | — | paso manual documentado (`apps/api/migrations/020_administracion_accesos.sql:10-11`) | user_identities | — | pendiente de decisión (TRV-04) |
| Aviso de saldo vencido (regla «Saldo vencido») | Interruptor sin efecto | `POST /api/v1/finanzas/avisos-vencidos/evaluacion` (`evaluarSaldosVencidos`, con `finanzas.cobranza`) · botón «Evaluar y avisar vencidos» en Cuentas por cobrar | notifications | API:avisos-vencidos (permiso; un aviso por cliente y día para la audiencia de la regla, sin importes; regla apagada no avisa); E2E:bloques «F · saldo vencido…»; `tests/configuracion-formularios.test.mjs` (ya no quedan reglas sin emisor) | verificado (bloque F: evaluación bajo demanda) · evaluación automática periódica: pendiente de decisión (TRV-03) |
| Correo de acceso y 2FA | Local | — | — | — | fuera de esta fase · alcance por confirmar (E-03; hoy los administra el proveedor de identidad) |

## Efectos de configuración (reconciliación, fase 4)

Cada ajuste se guarda y versiona (fila «Ámbitos de configuración»), pero guardarlo no basta: estas filas registran si la
función que el ajuste controla existe. Un ajuste con la marca «pendiente» en pantalla no cuenta como función hecha.

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Nombre del laboratorio en la cabecera (`laboratorio.general.nombre`) | Campo | `GET /api/v1/session` (`laboratory_name`) · cabecera y orden impresa | settings_versions | API:efectos-configuracion «sesión…»; E2E:bloques «G · nombre e identidad visual…» | verificado (bloque G) |
| Identidad visual: colores y tipografía (`identidad.marca`) | Campos | `GET /api/v1/session` (`branding`) · `apps/web/src/lib/marca.js` (tema claro) | settings_versions | `tests/marca.test.mjs`; API:efectos-configuracion; E2E:bloques «G · nombre e identidad visual…» | verificado (bloque G) |
| Mostrar entregadas en el tablero (`produccion.tablero.mostrar_entregadas`) | Interruptor | `GET /produccion/estructura` (ajuste) · tablero de Producción: UP entregadas al final de su estación, solo consulta | settings_versions | E2E:bloques «G · Producción: «Mostrar entregadas»…» | verificado (bloque G) |
| Ventana de entrega preferida como sugerencia (`logistica.despacho.ventana_preferida`) | Selector | Consolidador › «Crear envío» propone la franja (`apps/web/src/lib/ventanas.js`) | settings_versions | `tests/ventanas.test.mjs`; E2E:bloques «G · ventana preferida…» | verificado (bloque G) |
| Aceptar doctores sin clínica (`clientes.independientes.permitir_independientes`) | Interruptor | `POST /dentistas/doctores` (409 `DOCTOR_SIN_CLINICA`) y la cuenta independiente (409 `INDEPENDIENTES_NO_PERMITIDOS`); el diálogo de alta exige una clínica | settings_versions | API:dentistas «doctores: … política de independientes» (ampliada); E2E:bloques «G · «Aceptar doctores sin clínica» apagado…» | verificado (bloque G) |
| Inicio de semana en Producción (`laboratorio.operacion.dia_inicio_semana`) | Selector | `GET /produccion/estructura` incluye `laboratorio.operacion`; mapa de calor semanal desde el día configurado (`apps/web/src/lib/operacion.js`) | settings_versions | API:efectos-configuracion «Producción recibe el inicio de semana…»; E2E:bloques «G · Producción…» (Lun/Dom y «hoy») | verificado (bloque G: corregido DEF-04) |
| Valores supuestos cuando falta configuración (riesgo 18 h, incumplimiento 6 h, 5 días hábiles, pesos y saturación, factor ½ del costo de retraso) | — | `apps/web/src/lib/flow.js`, `apps/web/src/data/flow.js`, `apps/web/src/lib/operacion.js`: sin `produccion.plazos` o `produccion.restricciones`, valores nulos y «configuración pendiente»; sin el factor ½ | — | E2E:bloques «G · sin plazos ni restricciones…» (respuesta de estructura sin esos ámbitos: aviso, «—» y predicción pendiente; con la configuración real vuelven los valores) | verificado (bloque G: corregido DEF-05; la etapa 3 de la auditoría, H-72 y FUN-09, lo quitó también de Economía de flujo y del texto de Cuellos de botella) |
| Entrega parcial en la interfaz según `logistica` (entrega parcial no permitida) | — | Mensajero › entrega: sin `permitir_entrega_parcial`, bultos marcados y deshabilitados | — | NAV:logistica-cierre paso 3 (ampliado: con la entrega parcial apagada, ningún bulto se puede desmarcar; después se restaura) | verificado (bloque G: IMP-08) |
| Activar cuentas matriz (`clientes.matriz.activar_matriz`) | Interruptor | — (la relación clínica–dentistas existe siempre) | settings_versions | — | pendiente de decisión (menor: qué pasa con los vínculos existentes al desactivarlo) |
| Devolver a estación específica al retrabajar (`calidad.no_conformidades.retrabajo_regresa_a_estacion`) | Interruptor | — (el retrabajo ya elige la estación de regreso) | settings_versions | — | opcional (el ajuste no define un efecto distinto: retirarlo o definirlo) |
| Medir tiempo por estación (`produccion.tablero.medir_tiempo_estacion`) | Interruptor | — (los tiempos se registran siempre con los eventos) | settings_versions | — | opcional (retirar; INT-21) |
| Verificar correo al registrarse (`accesos.politica.verificacion_automatica`) | Interruptor | — (no hay autorregistro) | settings_versions | — | alcance por confirmar (E-03) |
| Matriz aprueba órdenes de sus dentistas (`clientes.matriz.matriz_aprueba_ordenes`) | Interruptor | — | settings_versions | — | alcance por confirmar (E-04; DEN-01) |
| Portal para doctores independientes (`clientes.independientes.portal_independientes`) | Interruptor | — | settings_versions | — | pendiente de implementar: el 2026-10-04 David incluyó en el alcance de Captura de orden el portal para clínicas y para dentistas independientes (E-10, DEN-05); hoy el interruptor no tiene efecto |
| Precios con IVA incluido (`comercial.precios.mostrar_iva_incluido`) | Interruptor | — | settings_versions | — | fuera de alcance respaldado (E-02: sin reglas fiscales) |
| Notificaciones por correo y push (`notificaciones.canales`) | Interruptores | — (solo se guarda la preferencia) | settings_versions | — | alcance por confirmar (E-05) |
| Privacidad: retención, disociación y exportación de la cuenta (`seguridad.privacidad`) | Campos | — | settings_versions | — | pendiente de decisión (TRV-05) |
| Pago por tiempo (`destajo.reglas_estacion.tiempo_como_trabajo`, fijo en «falso») | Interruptor | — | settings_versions | — | pendiente de decisión (DES-10) |

## Dentistas (CRM de clínicas y doctores)

Evidencia: `API:dentistas` = `apps/api/test-erp/dentistas.test.js` (11 pruebas); `tests/dentistas-recorrido.browser.mjs`
(recorridos A–F con `recepcion`, `tecnico`, `direccion`, `admin-lab` y `finanzas`, con consulta a la base).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Resumen y panel lateral (indicadores, especialidades, estados, riesgo) | Datos de ejemplo | `GET /dentistas/resumen` | customer_profiles, órdenes, CxC, crm_notes | API:dentistas, navegador | verificado |
| Directorio de clínicas y doctores (búsqueda sin acentos, filtros, paginación) | Memoria | `GET /dentistas/clientes`, `/dentistas/doctores` | customers, dentists, perfiles | API:dentistas, navegador | verificado |
| Alta de clínica (asistente) y de doctor (con cuenta independiente) | Toast «demo» | `POST /dentistas/clientes`, `/dentistas/doctores`, `…/cuenta-independiente` | customers/dentists (funciones `crm_*`), perfiles, contactos, portal | API:dentistas, navegador | verificado · «Aceptar doctores sin clínica» se aplica en el alta (bloque G): fila en «Efectos de configuración» |
| Fichas y edición (condiciones comerciales solo con economía); cambio de estado con motivo | Toast | `GET/POST /dentistas/clientes/:id`, `…/estado` | customer_profiles, audit_entries, notifications | API:dentistas, navegador | verificado |
| Contactos, vínculos doctor ↔ clínica, preferencias del doctor | Solo lectura | `…/contactos`, `/dentistas/vinculos`, `/dentistas/doctores/:id/preferencias` | customer_contacts, customer_dentists, dentist_profiles | API:dentistas, navegador | verificado |
| Notas y alertas (solo alta; resolver alerta) | Toast | `GET/POST /dentistas/notas`, `…/:id/resolucion` | crm_notes | API:dentistas, navegador | verificado |
| Archivos del cliente/doctor | Toast | `/archivos` (entidades `cliente`, `dentista`) | attachments | API:dentistas, navegador | verificado |
| Historial y estadísticas; facturado con el cálculo único (cada documento en su fecha, sin las canceladas antes de producción; la cancelada en producción cuenta) y canceladas antes y en producción aparte (AUD-25, AUD-37) | Estático / «pendiente» | `GET /dentistas/historial`, `/dentistas/estadisticas` (`canceladas`, `canceladas_en_produccion`) | órdenes, UP, calidad, CxC | API:dentistas, API:ingreso-neto-periodos, navegador, E2E:ingreso-neto | verificado · decisión: AUD-25 (David, 2026-10-06) y AUD-37 (David, 2026-10-07) |
| Estado de cuenta (solo lectura de CxC, con economía); facturado con el cálculo único (cada documento en su fecha, sin las canceladas antes de producción; la cancelada en producción cuenta) y canceladas antes y en producción aparte (AUD-25, AUD-37) | Datos de ejemplo | `GET /dentistas/estado-cuenta…` (`canceladas_anio`, `canceladas_en_produccion_anio`) | charges, payments, payment_applications, charge_credits | API:dentistas, API:ingreso-neto-periodos, navegador, E2E:ingreso-neto | verificado · decisión: AUD-25 (David, 2026-10-06) y AUD-37 (David, 2026-10-07) |
| Portal de clínica (vista previa interna según configuración del portal); «Tipos de trabajo» sin las órdenes canceladas, antes o en producción (AUD-39) | Datos de ejemplo | `GET /dentistas/clientes/:id/portal`, `POST …/portal/configuracion` | customer_portal_settings, órdenes, CxC | API:dentistas, navegador; API:dentistas-portal-tipos; E2E:ingreso-neto «Dentistas › portal de la clínica…» | verificado (sin acceso externo, por decisión) · decisión: AUD-39 (David, 2026-10-07) |
| Ver en Órdenes / Producción (filtro por UUID) | Filtro por nombre | `orderFilter {doctorId, clinicaId}` | — | navegador | verificado |
| Aprobación por la clínica; WhatsApp/correo/llamadas | Toast / etiquetas | — | — | — | fuera de esta fase · alcance por confirmar (E-04 la regla de aprobación, E-05 los mensajes; el acceso externo al portal estaba acordado fuera, E-10; el 2026-10-04 David lo incluyó para los pedidos desde el portal de la clínica, que especificará Captura de orden) |

## Logística

Evidencia: `API:logistica` = `apps/api/test-erp/logistica.test.js` (14 pruebas); `API:integracion` =
`apps/api/test-erp/integracion.test.js` (3 pruebas); `NAV:logistica-cierre` = `tests/logistica-cierre-browser.mjs` (fase 3, 4 pasos); `tests/logistica-browser.mjs` (5 sesiones: `logistica`, `finanzas`,
`admin-lab`, `direccion`, `tecnico`) y `tests/logistica-acciones-browser.mjs` (acciones secundarias: devolver, reabrir,
descartar bulto, retirar/agregar partidas, cancelar envío y ruta, nueva celda, recolecciones, caja con diferencia y
conciliación con un pago de Finanzas); ambos repetidos sobre el árbol integrado sin errores de página ni rechazos.

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Centro y flujo logístico (etapas calculadas en el servidor) | Mock, interruptores sin regla | `GET /logistica/centro`, `/logistica/flujo` | production_units, logistics_* | API:logistica, navegador | verificado |
| Consolidar UP listas de un cliente en un envío (ventana, dirección, cobro) | Mock | `POST /logistica/envios`, `…/datos` | logistics_shipments, logistics_shipment_units, logistics_packages | API:logistica, navegador | verificado |
| Bultos N:M, excepciones, cancelar envío | Solo lectura | `…/unidades`, `…/bultos`, `…/incidencias`, `…/cancelacion` | logistics_packages, logistics_incidents | API:logistica, `logistica-acciones-browser` (nuevo bulto y descarte, retirar/agregar partidas, excepción resuelta, envío cancelado) | verificado |
| Empaque (receta configurable) y sellado; reabrir con motivo | Toggle | `…/receta`, `…/sello`, `…/reapertura` | logistics_packages | API:logistica, navegador (sellado) | verificado |
| Almacén de salida: ubicar en celda (capacidad, bloqueo) | Duplicaba bultos | `…/ubicacion`, `/logistica/celdas…` | logistics_cells, logistics_custody_events | API:logistica, navegador | verificado |
| Despacho: rutas de reparto (crear, publicar, secuencia, cerrar) y asignar envíos | En memoria | `/logistica/rutas…`, `…/envios/:id/ruta` | logistics_routes | API:logistica, navegador | verificado |
| Mensajero: carga (acuse), entrega con quién recibe y evidencia, efectivo | Texto fijo | `…/carga`, `…/entrega` → `entregarUnidades(origen: logistica)` | logistics_dispatches, order_deliveries, logistics_cash_custody | API:logistica, navegador | verificado |
| Recepción · entrada: recolecciones (no crean órdenes; se vinculan a órdenes existentes) | Tabla inline | `/logistica/recolecciones…` | logistics_pickups, logistics_pickup_orders | API:logistica, navegador | verificado |
| Recepción · salida: acuses (cerrar, devolver bultos no entregados) | Sin validar | `/logistica/acuses…` | logistics_dispatches | API:logistica, navegador | verificado |
| Custodia (cadena append-only por bulto) | Proyección estática | `GET /logistica/custodia…` | logistics_custody_events | API:logistica, navegador | verificado |
| Caja: custodia de efectivo, entrega a Finanzas, confirmación con segregación, conciliación con un pago existente de Finanzas | Hora fija | `/logistica/caja…`, `…/pagos-candidatos`, `…/conciliacion` | logistics_cash_custody, logistics_cash_events, payments | API:logistica, navegador (CJ conciliado con PAG creado por `registrarPago`) | verificado |
| Alertas (umbrales configurados; aviso una vez por día y entidad) | Toast falso | `GET /logistica/alertas`, `POST …/evaluacion` | notifications | API:logistica, navegador | verificado |
| Incidencias: «Reintentar» entrega (Mensajero) y «Resolver» recolección (Recepción) | No existían | `POST /logistica/incidencias/:id/resolucion` | logistics_incidents, logistics_dispatches | API:logistica, navegador | verificado |
| Editar contenido/peso de un bulto creado; ordenar paradas; entrega parcial | — | `…/bultos/:id/datos`, `…/secuencia`, `…/entrega` con `package_ids` | logistics_packages, logistics_shipments | API:logistica «contenido/peso del bulto, secuencia de paradas y entrega parcial…» (403, 400/422, 409 de revisión y de estado); NAV:logistica-cierre pasos 1–3: «Editar contenido y peso» (nuevo, con las reglas del esquema; 409 visible), «Subir/Bajar» parada y entrega de 1 de 2 bultos, con recarga y consulta a la base; dirección sin controles y 403 | verificado |
| Entrega duplicada tablero ↔ Logística | — | El tablero bloquea las UP y luego responde 409 `UNIDAD_EN_ENVIO_LOGISTICO` (fase 3: el bloqueo va antes de buscar envíos, para cerrar una carrera con la consolidación); Logística omite UP entregadas por otro canal | order_deliveries | NAV:logistica-cierre paso 4: Órdenes (envío abierto) y Producción (envío en ruta) muestran el 409 y luego Logística entrega una sola vez; API:integracion (incluye «carrera tablero ↔ Logística…», que reproducía la entrega duplicada antes de la corrección), API:logistica | verificado (la omisión de UP entregadas por otro canal es defensa interna: verificado API) |
| GPS, mapas, mensajería externa, modo sin conexión | Simulado | — | — | — | fuera de esta fase · alcance por confirmar (E-05, E-06, E-07; indicado en la interfaz) |

## Finanzas (fases 1 y 2)

Evidencia: `API:finanzas` = `apps/api/test-erp/finanzas.test.js` (8 pruebas) y `finanzas-fase2.test.js` (6 pruebas);
`E2E:finanzas` = `tests/erp-finanzas.e2e.mjs` (9 recorridos con `finanzas`, `admin-lab`, `direccion`, `coordinador`:
CxC, anticipo con 409, configuración, roles, CxP de punta a punta, análisis, navegación desde Dentistas e Inteligencia
con las cifras de Finanzas; repetidos sobre el árbol integrado junto con el núcleo: 22/22).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Contadores, resumen (KPI, tendencia, aging, pagos recientes) y panel lateral (incluye nómina real) | Fijos | `GET /finanzas/contadores`, `/finanzas/resumen`, `/nomina/resumen` | charges, payments, charge_credits, payroll_* | API:finanzas, E2E:finanzas, navegador (nómina $132.00 · 3 empleados) | verificado |
| Cuentas por cobrar: cliente → dentista → cargo | Árbol de ejemplo | `GET /finanzas/cuentas`, `/finanzas/cargos` | charges, payment_applications, charge_credits | API:finanzas, E2E:finanzas | verificado |
| Estado de cuenta (saldo corrido, imprimible) | Saldos almacenados | `GET /finanzas/estados-cuenta/:id` | idem | API:finanzas, E2E:finanzas | verificado (diálogo de impresión del sistema: no automatizable) |
| Pagos: registrar (efectivo/transferencia, contexto `payments.manual.record`), aplicar FIFO, remanente, reversar con motivo, comprobante | En memoria, flotantes | `GET/POST /finanzas/pagos…`, `…/aplicacion`, `…/reverso`; `/archivos` (entidad `pago`) | payments, payment_applications, attachments | API:finanzas, E2E:finanzas (incluye 409 real `SALDO_CAMBIO`) | verificado |
| Notas de crédito y de cargo (documentos internos, sin fiscal) | No existía | `GET /finanzas/notas`, `POST /finanzas/notas-credito`, `/finanzas/notas-cargo` | charge_credits, charges | API:finanzas, E2E:finanzas | verificado |
| Cobranza: casos, gestiones (catálogo), compromisos y próxima acción | Datos de ejemplo | `/finanzas/cobranza…` | collection_cases, collection_activities | API:finanzas, E2E:finanzas | verificado |
| Antigüedad de saldos (tramos configurables) | Proporción (defecto) | `GET /finanzas/aging` | charges | API:finanzas, E2E:finanzas | verificado |
| Configuración financiera (ámbitos versionados con motivo) | Pantalla vacía | `/configuracion/ajustes/finanzas.*` | settings_versions | E2E:finanzas | verificado |
| Economía del flujo: estimación configurable solo donde la UP aún no tiene costo real | Constantes, 42 % fijo | `/produccion/unidades`, `/produccion/estructura`, `finanzas.estimaciones_flujo` | production_units, settings | E2E:finanzas | verificado (lo estimado va rotulado) |
| Dentistas → Finanzas con el cliente preseleccionado | Navegación sin contexto | `quickNav {module, key: 'estados', customerId}` | — | E2E:finanzas «dentistas → finanzas» (cliente distinto del predeterminado) | verificado |
| Tarjeta, cheque, depósito | Etiquetas | — | — | API:finanzas (400) | fuera de alcance para cobros a clientes (respaldado: ACC-04, E-08); por confirmar para pagos a proveedores y nómina |
| Compras y CxP: factura del proveedor contra la OC y sus recepciones (documento tal cual, sin cálculo fiscal), pagos (transferencia con referencia o efectivo) con aplicaciones, anticipos, reverso y anulación con motivo, antigüedad de CxP | Datos de ejemplo | `/finanzas/cxp/*` (034) | supplier_invoices, supplier_invoice_receipts, supplier_payments, supplier_payment_applications | API:finanzas, E2E:finanzas (PDF adjunto, recarga, reverso, anulación) | verificado · precios de compra: fila propia (AUD-40) |
| Precios de compra en Compras y CxP solo con `finanzas.cxp` o `inventario.costos`: valor pedido y recibido, costo e importe de cada línea, valor de lo recibido, comprometido, recibido sin factura y conciliación; a quien solo lee Finanzas le llegan nulos y la pantalla lo explica («Restringido»); facturas, pagos, saldos y antigüedad siguen con `finanzas.leer`; en la bitácora, los precios de solicitudes y OC también con `finanzas.cxp` (AUD-40) | Visibles a quien lee Finanzas (R18) | `/finanzas/cxp/compras(/:id)` y `/finanzas/cxp/facturas` (`precios_visibles`), `/finanzas/cxp/resumen` · `/configuracion/auditoria` | supplier_invoices, inventory_purchase_orders, audit_entries | API:cxp-precios (4: con y sin el permiso; sin fugas en listas, detalle, facturas, resumen, lotes y kardex; la bitácora); API:auditoria-importes; E2E:compras-costos «AUD-34 y AUD-40…» (Dirección ve la explicación; Finanzas, los precios) | verificado · decisión: AUD-40 (David, 2026-10-07) · si el importe de la factura del proveedor cuenta como precio de compra: pregunta abierta (`ERP-PENDIENTES.md` §13.6.4) |
| Días de crédito de proveedores y método de depreciación (ámbitos `finanzas.cxp`, `finanzas.depreciacion`, valores de EJEMPLO) | — | `/configuracion/ajustes/finanzas.*` | settings_versions | formularios (Configuración) y E2E:finanzas | verificado (método de depreciación: decisión pendiente) |
| Rentabilidad por orden y por UP: ingreso − material valorado con el método de Inventarios − destajo; margen solo con costos completos («sin costo» y motivo si falta); ingreso de la orden = cargo − notas de crédito del periodo; notas posteriores y notas de cargo como ajustes; ingreso neto = el de Inteligencia y Dentistas; canceladas antes de producción aparte; la cancelada en producción es fila con su marca («cancelada en producción el …») y su costo, cuenta como venta y también sale aparte con su neto (AUD-37); con búsqueda, «de lo buscado» (AUD-25) | Márgenes de ejemplo | `/finanzas/rentabilidad/ordenes(/:orderId)` (`canceladas`, `canceladas_en_produccion`, `cancelada_el`), `/finanzas/rentabilidad/unidades` (`dominio/rentabilidad.js`, `dominio/ingreso-neto.js`) | charges, charge_credits, stock_movements, inventory_movement_costs, payroll_lines | API:finanzas, API:ingreso-neto-periodos, API:ingreso-canceladas, E2E:finanzas, E2E:ingreso-neto | verificado · decisión: AUD-25 (David, 2026-10-06) y AUD-37 (David, 2026-10-07) · costo de órdenes canceladas: fila propia (AUD-38) |
| Costo de órdenes canceladas, aparte y en el periodo de la cancelación: material cargado y destajo de las canceladas que no son filas (antes de producción, o en producción sin cargo); avisa el material en custodia, los movimientos sin costo y el destajo sin cálculo; cada parte con su permiso y el total con los dos; no entra al costo directo ni al margen (AUD-38) | — | `/finanzas/rentabilidad/ordenes` (`costo_canceladas`, con lista y la misma búsqueda) y `costos.costo_canceladas` de `/inteligencia/rentabilidad` (`costoCanceladas`, `dominio/rentabilidad.js`) | order_admin, `inventory_material_charges`, inventory_delivery_custody, piecework_participations, payroll_lines | API:ingreso-canceladas (3); E2E:ingreso-neto (Finanzas › Rentabilidad e Inteligencia, también con una orden en producción sin cargo y su destajo pendiente) | verificado (falta una prueba del monto del destajo con una corrida de nómina calculada) · decisión: AUD-38 (David, 2026-10-07) |
| Valuación de inventario (mismas posiciones y método que Inventarios; por almacén, categoría y estado) | Datos de ejemplo | `/finanzas/inventario/valuacion` | stock_balances, inventory_* | API:finanzas (total = `/inventario/valor`), E2E:finanzas | verificado |
| Activos y reposición (depreciación configurada sobre los equipos de Equipos; recomendación de Equipos) | Datos de ejemplo | `/finanzas/activos` + `/equipos/vida-util` | equipment | API:finanzas, E2E:finanzas | verificado |
| Economía del flujo con costos reales donde existen («real» / «est.») y aviso de efectivo de Logística por recibir | 42 % fijo | `/finanzas/rentabilidad/unidades`, `/finanzas/contadores` | consumos, destajo, logistics_cash_custody | E2E:finanzas | verificado |

## Inventarios

Evidencia: `API:inventarios` = `apps/api/test-erp/inventarios.test.js` (30 pruebas, 9 de ellas de los hallazgos de la auditoría);
`API:exportaciones-inventario` y `API:esquema-integridad` = sus archivos en `apps/api/test-erp/`; `E2E:consultas` = `tests/erp-inventario-consultas.e2e.mjs`;
`API:diferencias N` = prueba N de `apps/api/test-erp/diferencias-consumo.test.js` (16); `E2E:diferencias` = `tests/erp-diferencias.e2e.mjs`; recorridos de navegador del agente
(`almacen`, `admin-lab`, `direccion`, `tecnico`, `recepcion`; interfaz → consulta a la base → recarga); E2E:t9 del núcleo
(consumo desde Producción).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Resumen y panel lateral | KPI y equipos de ejemplo | `GET /inventario/resumen`; `GET /equipos/resumen` | todas | navegador (5 perfiles) | verificado |
| Existencias y detalle de lote; retener/liberar (cuarentena, bloqueo, dañado) | Mock | `/inventario/existencias`, `/lotes/:id`, `/retenciones…` | stock_balances, inventory_lot_holds | API:inventarios, navegador | verificado |
| Catálogo de artículos (alta, edición, estado) y proveedores | Mock | `/inventario/articulos…`, `/proveedores…` | skus, inventory_sku_profiles, inventory_suppliers | API:inventarios, navegador | verificado · costo de referencia por «Pagos y costos»: fila propia (AUD-35) |
| Movimientos (kardex) y transferencias | Mock | `/inventario/kardex`, `POST /transferencias` | stock_movements, inventory_transfers | API:inventarios (DEF-INV-12: el saldo del kardex del lote es por almacén), navegador | verificado |
| Merma con motivo y evidencia; por caducar → baja (solo material caducado, dañado o bloqueado; lo no apto se da de baja por su evaluación) | Mock | `/inventario/mermas`, `/por-caducar`; `/archivos` (merma, conteo, recall, orden_compra) | inventory_losses, attachments | API:inventarios («Baja» solo para material no apto: `BAJA_NO_APLICA`), navegador | verificado |
| Surtido y consumo; consumo por UP; devolución | Mock / demo | `/inventario/surtido-consumo`, `/consumo-up(/:id)`, `POST /consumos`, `POST /devoluciones` | inventory_consumptions, stock_movements | API:inventarios (DEF-INV-11: no surte a un trabajo entregado), navegador, E2E:t9 | verificado |
| Surtir entrega a la custodia de producción del trabajo (no es consumo ni costo de la orden; no disponible para otros; valor en proceso), desde el panel heredado (040) | No existía (surtir = salida cargada) | `POST /inventario/surtidos` (mismo contrato) · Valor inventario y valuación de Finanzas «En custodia de producción» | inventory_delivery_custody (`origin='surtido'`), `inventory_custody_value` | API:custodia 1–2; E2E:custodia (panel heredado) | verificado |
| Consumir desde lo entregado (sin movimiento de almacén, costo de la entrega una vez) o directo de un almacén; hoja con origen y «por consumir» (040) | No existía | `POST /inventario/consumos` (`warehouse_id: null`) · Consumo por UP, completar estación | inventory_consumptions (`delivery_movement_id`, `work_revision`), inventory_custody_entries | API:custodia 2, 7–8; E2E:custodia (con respuesta perdida); E2E:t9 | verificado |
| Costo de material por orden = cargos (consumo directo y de custodia, pérdida y baja de lo entregado) en Inventarios, Finanzas e Inteligencia (042) | Parcial (surtido + consumo − devolución) | `/consumo-up`, `/reportes`, `/finanzas/rentabilidad…` | `inventory_material_charges` | API:custodia 2, API:finanzas-fase2; E2E:custodia, E2E:finanzas | verificado |
| La devolución no reabre la demanda: excedente sin necesidad; sustitución, pérdida, no apto o retrabajo reponen lo necesario por la vía normal; consumo de una versión anterior no cubre la corregida (040) | Pendiente de decisión (DEC-INV-6 (c); DEF-INV-09) | `POST /devoluciones` (`motivo`), resolución y evaluación con `origen: 'asignado'`, `POST /inventario/trabajos/:id/inutilizacion` | stock_reservations, inventory_consumption_inutilizations, `inventory_satisfied_quantity` | API:custodia 3–6 y 9 | verificado |
| La evaluación no omite restricciones del lote (retenido, recall, vencido) ni suple información indispensable (sin caducidad); tampoco se consume así lo entregado (040) | No existía | evaluación de entregas y cuarentena; consumo y resolución | inventory_lot_holds, stock_lots | API:custodia 10 | verificado |
| Cuantificación parcial de una devolución sin cuantificar: lo medido entra una vez y el resto sigue sin cuantificar con la misma recepción; lo sin cuantificar visible en el detalle del lote (040) | No existía | `POST /material-entregado/devoluciones/:id/cuantificacion` (`parcial`) · `/inventario/lotes/:id` | inventory_delivery_returns (`parent_return_id`) | API:material 16 | verificado |
| Procedencia de los costos (documento, referencia congelada, promedio, heredado, desconocido) y fuente del costo de la existencia | No existía | `GET /inventario/costos/procedencia` · Valor inventario | inventory_movement_cost_snapshots | API:custodia 11 | verificado |
| Correcciones posteriores de valor | — | — | — | — | pendiente de decisión (D10) |
| Instalación desde cero (perfil erp): migraciones 040–044 y una historia sintética de ~210 días escrita en orden (reservas por disponibilidad, surtido a custodia, consumo, devoluciones, pérdida, retrabajo, recall, cuarentena, faltantes, compras) | No existía (datos de desarrollo migrados) | `npm run erp:migrate` + `npm run erp:seed` · `src/semillas/055_inventarios.js` | todas las de Inventarios | arnés aislado (base nueva por suite); API:consistencia-inventario; API:semilla-recorridos (los casos sembrados se terminan con los comandos reales) | verificado |
| Auditoría de consistencia de cantidades y costos (saldos y su cronología, custodias y bitácora, devoluciones, consumos, reservas, entregas, cargos, costos congelados, cuarentena, OC) | No existía | `src/dominio/consistencia-inventario.js` · `npm run erp:auditar-inventario` · al final de la semilla | — | API:consistencia-inventario (semilla, recorrido completo, inconsistencia introducida) | verificado |
| Exportaciones CSV: existencias, kardex (rango de días; costo congelado solo con costos), valor por artículo y saldo a una fecha; nunca truncadas | No existía (C11.15) | `GET /inventario/existencias.csv`, `/kardex.csv`, `/valor.csv`, `/saldos.csv` · botones «Exportar CSV» | stock_balances, stock_movements, inventory_movement_cost_snapshots, inventory_delivery_custody | API:exportaciones-inventario, E2E:consultas | verificado |
| Saldo por posición al cierre de un día del laboratorio, desde el libro (solo cantidades; el valor a una fecha depende de D11 y D12) | No existía (C11.03) | `GET /inventario/saldos` · Reportes → «Saldo a una fecha» | stock_movements | API:exportaciones-inventario (corte a medianoche local), E2E:consultas | verificado |
| Sugerencia FEFO en consumo directo, traspaso y apertura de unidad: lotes por vencimiento y el elegible que vence primero, marcado (no obligatorio: D23) | Parcial (C7.08) | `GET /inventario/existencias` · `PosicionSelect` | stock_balances, stock_lots | E2E:núcleo (consumo directo) | verificado |
| Adjuntos del artículo (ficha técnica) y de la recepción general | No existía (C1.12, C3.09) | `/archivos` (`articulo`, `recepcion`) · ficha del artículo, comprobante de recepción | attachments | API:inventarios, E2E:consultas | verificado |
| Reorden: cobertura del artículo en todos los almacenes y tiempo de entrega del proveedor habitual; solo informan (la regla es D22) | Parcial (DEF-INV-10 d–e) | `GET /inventario/reorden` | inventory_reorder_points, inventory_suppliers, stock_movements | API:inventarios, E2E:consultas | verificado |
| Conciliación de Inventarios en Salud del dato (una fila si cuadra; un conflicto por comprobación con diferencias, con referencias) | No existía (C12.11) | `GET /inteligencia/salud` | (auditoría de consistencia) | API:inteligencia | verificado |
| Verificaciones sistemáticas: bitácora de cada comando de Inventarios e integridad del esquema | Sin verificar (C12.03, C12.10) | `OPERACION_SIN_BITACORA` · catálogo de PostgreSQL | operations, audit_entries, pg_constraint | API:consistencia-inventario, API:esquema-integridad | verificado |
| Concurrencia: el cierre de recall espera una entrada simultánea del lote; recepciones contra OC con los mismos lotes nuevos sin interbloqueo | Riesgo (Obs. 1 y 2) | `POST /inventario/recalls/:id/cierre`, `POST /inventario/compras/ordenes/:id/recepcion` | stock_movements, stock_lots | API:inventarios, API:compras-aprobacion (fallan con el comportamiento anterior) | verificado |
| Línea de demanda por trabajo, versión y artículo: estimado, real, aceptado, pendiente y exceso; la demanda se satisface con pendiente 0 (estado de materiales, compuerta y reposición usan la misma función) | Parcial (C4.11: real ≥ demanda) | `inventory_material_line` (045) · hoja de consumo («estimado · real · por consumir», sin precargar) · `GET /inventario/diferencias(/linea)` | inventory_demand_differences, inventory_consumptions | API:diferencias 1, 2, 11; E2E:diferencias | verificado |
| Aceptar una diferencia (menor consumo, no fue necesario o sustitución) con permiso propio, también la propia: cierra el pendiente y libera solo la reserva sobrante con acción registrada; sin consumo, merma, movimientos ni cargos; rechazada con custodia asignada o por resolver de la línea o del material sustituto (no de otras líneas) | Pendiente de decisión (D20) | `POST /inventario/diferencias` (`aceptarDiferencia`, `produccion.aceptar_diferencias`) · Inventarios → «Diferencias de consumo» | inventory_demand_differences, stock_reservations, inventory_reservation_actions | API:diferencias 1, 4, 6, 11, 13; E2E:diferencias | verificado |
| Revisión técnica obligatoria (consumo cero, sustitución, requisito técnico, material no medible): confirmar o no confirmar con motivo («pendiente de registrar» no cierra); el permiso de aceptar no la concede; aviso a quien revisa | Pendiente de decisión (D20) | `POST /inventario/diferencias/:id/revision` (`revisarDiferencia`, `calidad.revisar_diferencias`) · aviso `inventario.diferencia_revision` | inventory_demand_differences | API:diferencias 4, 5, 6, 7; E2E:diferencias | verificado |
| Consumo superior a lo estimado con motivo del catálogo, en el consumo directo, desde la custodia y al resolver material entregado; permisos, disponibilidad y reservas de otros trabajos sin cambios | Sin motivo (C12.15 c) | `POST /inventario/consumos`, `POST /inventario/material-entregado/:id/resolucion` (`excess_reason_code`) · catálogo `motivos_consumo_adicional` | inventory_consumptions (`excess_quantity`) | API:diferencias 3, 12, API:inventarios; E2E:diferencias | verificado |
| Consumo posterior a una aceptación: aceptado vigente y cobertura duplicada separados del exceso; solo con la constancia de quien consume; visible en la línea, Reportes, Salud del dato y auditoría; la diferencia no cambia (D25) | No existía | `inventory_material_line` · `POST /inventario/consumos` (`acknowledge_accepted_difference`) · hoja de consumo | inventory_consumptions (`covered_accepted_quantity`) | API:diferencias 8, 12; E2E:diferencias | verificado |
| No confirmar una diferencia en la revisión técnica: la solicitud regresa y la línea sigue pendiente, sin movimientos, custodia, reservas ni cargos; nombre distinto de la devolución de material | — | `POST /inventario/diferencias/:id/revision` (`no_confirmada`) | inventory_demand_differences | API:diferencias 4; E2E:diferencias | verificado |
| Corrección de la orden tras una aceptación confirmada: la administrativa (cabecera, fechas) conserva lo aceptado; la técnica o de cantidad lo deja como historia, reserva lo que había liberado y registra qué se reevalúa; concurrencia con la confirmación | No existía | `PATCH /api/v1/orders/:id`, `POST /tablero/ordenes/:id/cabecera` | works, stock_reservations, audit_entries | API:diferencias 9, 10, 15 | verificado |
| Límites de D20 en pantalla: la aceptación ordinaria cierra todo el pendiente; las líneas atendidas por una unidad abierta aparecen «fuera de D20 (D7)», sin pendiente ni aceptado, nunca como conciliadas | — | `GET /inventario/diferencias?estado=fuera_d20` · diálogo de aceptar | — | API:diferencias 14; E2E:diferencias | verificado |
| Qué hacer con una aceptación contradicha por un consumo posterior (ajustar, revocar o revisar) | — | — | — | — | pendiente de decisión (D25) |
| Correcciones del trabajo que no afectan el material: todo cambio de contenido, también solo la descripción, reevalúa lo aceptado (D26, opción 1, decidida el 2026-10-04) | — | `PATCH /api/v1/orders/:id` (versión nueva del trabajo) | works, work_versions | API:diferencias 15 (instrucciones y cantidad) y 16 (solo descripción; con D1, lo reevaluado se reserva al aprobar); sin cambio de interfaz | verificado |
| Carga inicial de inventario por importación CSV validada: costo capturado con el permiso de costos (hasta 10 enteros y 4 decimales), de referencia congelado al registrar, o «desconocido», nunca cero; Almacén carga sin costos (AUD-22: 403 si los envía); ligada a su documento de origen | Solo recepción una por una (C3.01, C12.14) | `POST /inventario/carga-inicial/validacion` (sin efectos) y `/carga-inicial` (`cargarInventarioInicial`, `inventario.ajustar`; un costo en el archivo exige además `inventario.costos`) · Inventarios → «Carga inicial» | inventory_initial_loads, inventory_initial_load_lines, stock_movements (costo `carga_inicial`) | API:carga-inicial 1–6; E2E:arranque; E2E:compras-costos | verificado · decisión: AUD-22 (David, 2026-10-06) |
| Artículos que no caducan: «no caduca» explícito por categoría configurada, distinto de «sin dato» | Todo lote exige caducidad (C1.10) | `inventario.caducidad.categorias_sin_caducidad` · recepción general, contra OC y carga inicial | stock_lots (`expires_at='infinity'`) | API:arranque-caducidad 2–3, carga-inicial; E2E:arranque (línea sin fecha de la carga) | verificado |
| Recetas editables y versionadas por Producción; Almacén las consulta; cada orden conserva la receta con la que se envió | Solo por semilla (C14.03 b) | `GET/POST /produccion/recetas/:id` (`publicarReceta`, `produccion.recetas`) · Producción → Rutas de producción → «Recetas» | recipe_versions (`source`), recipe_lines, `publish_recipe_version` | API:recetas-discos 1–2; E2E:recetas | verificado |
| Método de costeo elegido por el laboratorio en Configuración (valor inicial: promedio ponderado), con una nota previa a la captura que explica cada método | Configurable sin nota (C9.02) | Configuración → «Método de costeo del inventario» | settings_versions | API:arranque-caducidad 1; E2E:arranque | verificado |
| Corrección de capturas (recepción general, carga inicial, merma y traspaso) por un usuario con privilegio: contramovimiento ligado y captura corregida, solo sobre lo que queda; el costo del contramovimiento es el de lo corregido | Ajuste por conteo, sin vínculo con el error (C3.11, C4.10 b, C9.04 b) | `GET/POST /inventario/movimientos/:id/correccion` (`corregirCaptura`, `inventario.ajustar`) · Movimientos → «Corregir» | inventory_capture_corrections, stock_movements | API:correccion-capturas 1–4; E2E:arranque | verificado |
| Corrección de recepciones contra OC y de consumos | Movimientos, detalle de la OC, «Surtido y consumo» y «Unidades y rendimiento» → «Corregir» | `GET`/`POST /api/v1/inventario/movimientos/:id/correccion` (`corregirCaptura`, recepción contra OC) y `/api/v1/inventario/consumos/:id/correccion` (`corregirConsumo`) | inventory_capture_corrections, inventory_purchase_order_lines, inventory_custody_entries, vistas netas (051) | API:correccion-oc-consumos (6), E2E:correcciones-d15 | verificado (D15 completa, 2026-10-05, §11.21): la OC baja lo recibido y vuelve a parcial, CxP lee lo neto y la factura no cambia; lo corregido de un consumo regresa al almacén o a la custodia y el real, los cargos y la unidad abierta cuentan lo neto |
| Demanda de discos en fracción (1 ÷ rendimiento por pieza, capturado en la receta) | Disco entero por pieza (C5.15 b, C14.03 a) | receta con `yield_pieces` · `demandSnapshot` | recipe_lines, business_events | API:recetas-discos 2; E2E:recetas | verificado |
| Remanente reutilizable de la unidad abierta: estimación rotulada; al cerrar, solo lo que no se reutiliza pasa a merma | Merma del remanente contable (C6.08 b, C14.06 b, C14.07) | `POST /inventario/unidades-abiertas/:id/remanente` (`registrarRemanente`) · Unidades y rendimiento | inventory_open_units (`reusable_*`) | API:recetas-discos 3; E2E:recetas | verificado |
| La reserva nace al aprobar la orden; en revisión la demanda se ve sin comprometerse | Nace al capturar (C5.14) | consumidor de reservas (perfil ERP) · `POST /tablero/ordenes/:id/aprobacion` (`reservarAlAprobar`) · chip «Se reserva al aprobar» | stock_reservations, event_deliveries | API:reservas-aprobacion 1–3; E2E:reservas | verificado |
| Cancelar una orden sin unidades de producción (Coordinación), con aviso inmediato a Almacén: reservas liberadas y material entregado por resolver; aviso a Finanzas si hay cargo; nada se libera solo | No existía (C5.11 b) | `POST /tablero/ordenes/:id/cancelacion` (`cancelarOrden`, `ordenes.cancelar`) · «Cancelar orden» | order_admin (`cancelled_*`), stock_reservations, inventory_custody_entries (`cancelacion`), notifications | API:reservas-aprobacion 4–5; E2E:reservas | verificado · el cargo al cancelar: D28 opción 3 (sin pagos, nota de crédito automática por el saldo; API:reservas-aprobacion, E2E:reservas) |
| Cancelar una orden en producción (D27, opción 1): sus unidades en flujo o listas pasan a «cancelada» con su historia y salen del tablero, Calidad y Logística; destajo de lo hecho sin cambios; cargo sin cambios con aviso a Finanzas; retrabajos abiertos cancelados; partidas de envíos abiertos retiradas; en ruta o en bulto sellado, 409. Una orden terminada NO se cancela (David, 2026-10-05; R-192): 409 `ORDEN_TERMINADA` y la ficha no ofrece el botón | Se rechazaba (`ORDEN_EN_PRODUCCION`) | `POST /tablero/ordenes/:id/cancelacion` (`cancelarOrden`) · «Cancelar orden» con el aviso de producción | production_units (`cancelled_*`, estado `cancelada`), production_unit_events (`cancelada`), reworks (`cancelado`), logistics_shipment_units, notifications (migración 052) | API:cancelacion-produccion (3, con OT-0021 y OT-0022 terminadas), reservas-aprobacion; E2E:erp-cancelacion-d27 (OT-0016; OT-0022 sin «Cancelar orden») | verificado · decisión: D27 opción 1 (David, 2026-10-05); el cargo, D28 opción 3 |
| Órdenes aprobadas que se detienen y nadie cancela: lista por días sin avance configurables y aviso diario a quien puede cancelar | — | `GET /tablero/ordenes/sin-avance` y `POST .../evaluacion` (`evaluarOrdenesSinAvance`) · Órdenes → «Sin avance» · Configuración (`inventario.reservas`) | order_events, stock_movements, notifications | API:reservas-aprobacion 6; E2E:reservas | verificado |
| Existencia utilizable menor que lo comprometido: las reservas de fecha compromiso más lejana pasan a faltante, con aviso a Almacén | Bloqueo sin aviso (C5.12) | merma, baja, retención, recall y corrección de captura · `POST /inventario/reservas/revision` (`revisarReservas`) · Reservas → «Revisar reservas» | stock_reservations, inventory_reservation_actions (`degradada`), notifications | API:reservas-aprobacion 7; E2E:reservas | verificado |
| Recuadro de aviso en cada pantalla que necesita datos que solo el laboratorio puede dar, porque nada viene precargado | No existía | `AvisoDatosLaboratorio` · Configuración (7 secciones), carga inicial, recetas y órdenes sin avance | — | E2E:arranque, recetas y reservas | verificado |
| Recetas de referencia investigadas (fija, removible, implante y guarda) cargadas como «referencia», por confirmar con el laboratorio: materiales propios con sus fuentes; las líneas sin cantidad publicada quedan en las notas de la versión | No existía | `src/cargar-recetas-referencia.js` (como dueño) · Recetas muestra las notas de la versión | skus, inventory_sku_profiles, recipe_versions (`referencia`), recipe_lines | API:recetas-referencia 1–2; base de trabajo | verificado |
| Sustitución autorizada: liga los consumos reales del material utilizado; cantidad sustituida ≤ pendiente; la parcial deja el resto pendiente y reservado; sin equivalencias automáticas | No existía | `POST /inventario/diferencias` (`cause: sustitucion`) + revisión | inventory_difference_consumptions | API:diferencias 5 | verificado |
| Requisitos técnicos explícitos (mínimo por unidad o condición; por artículo o familia; general o por producto): un mínimo no se omite al aceptar y la revisión confirma cada requisito; la receta no es un mínimo | No existía | Configuración → Calidad → «Requisitos técnicos de material» (`calidad.requisitos_tecnicos`, vacío en la semilla) | settings_versions | API:diferencias 7 | verificado |
| Diferencias, correcciones y concurrencia: historia por versión del trabajo (no se confirma en otra ni se traslada; se reevalúa en la vigente); aceptación, consumo y corrección serializados por el trabajo y probados en cada orden de llegada; versión y pendiente esperados; el consumo que contradice una aceptación exige la constancia de quien consume; una en revisión por línea; reintentos idempotentes | No existía | idem (`expected_work_revision`, `expected_pending`, `previous_difference_id`) | works (bloqueo), operations | API:diferencias 8, 9, 10 | verificado |
| Reportes: diferencias del periodo por causa y estado y consumo superior por motivo | No existía | `GET /inventario/reportes` (`diferencias`) · Reportes → «Diferencias entre lo estimado y lo consumido» | inventory_demand_differences, inventory_consumptions | API:diferencias 3, 4, 12; E2E:diferencias | verificado |
| Material entregado a trabajos corregidos o retirados: reservas ajustadas a la demanda corregida sin duplicar; lo entregado queda pendiente de evaluación, no disponible | No existía | `PATCH /api/v1/orders/:id` (corrección) · `GET /inventario/material-entregado` | inventory_delivery_custody, inventory_custody_entries, inventory_work_material_coverage, stock_reservations, business_events | API:material «corregir con material entregado: queda pendiente de evaluación…» (sin movimientos; solo se reserva lo que falta) y «si lo que cubría la demanda corregida resulta no apto…» (reserva adicional por la vía normal; `DEMANDA_PENDIENTE`); API:correccion; E2E:material | verificado · política: aprobada por David (2026-10-04) |
| Resolver por cantidad lo entregado: consumido, perdido con motivo o devolución; lo no resuelto sigue pendiente de evaluación | No existía | `POST /inventario/material-entregado/:id/resolucion` (`resolverMaterialEntregado`, `inventario.surtir`) · Inventarios → «Material entregado» | inventory_delivery_custody, inventory_custody_entries, inventory_delivery_returns | API:material «corregir con material ya consumido…», «reintentos y concurrencia…» y «defensas de la base…»; E2E:material (Almacén; Calidad no ve «Resolver») | verificado · política: aprobada |
| Conservar lo compatible al corregir: Calidad evalúa apto (con criterio o manual, con medición y justificación); sigue asignado al trabajo corregido sin devolución ni salida; sin doble descuento | No existía | `POST /inventario/material-entregado/:id/evaluacion` (`evaluarMaterial`, `calidad.liberar_material`) | inventory_material_evaluations, inventory_delivery_custody, inventory_custody_entries, inventory_work_material_coverage | API:material «Calidad conserva lo compatible…» (Almacén, Administración, Coordinación, Técnico y Recepción 403 sin operación; `UNIDAD_SIN_CONVERSION`; `SIN_DEMANDA_PARA_CONSERVAR`; reintento); E2E:material «corregir: Calidad conserva…» (0.2 caja = 1 disco; sin movimientos ni reservas nuevas) | verificado · decisión: autorización del 2026-10-04 |
| Retiro con material entregado: la obligación sigue visible para Almacén aunque el trabajo no esté vigente; no se conserva ni se reasigna | No existía | idem | inventory_delivery_custody, works (retiro) | API:material «retiro con material entregado…» (`TRABAJO_RETIRADO`); E2E:material «retiro con material entregado…» (Calidad: «Apto» deshabilitado) | verificado · política: aprobada |
| Recibir una devolución con medición (cantidad, unidad con conversión fija, método y responsable) o sin cuantificar; cuantificarla después; lo que no llegó vuelve a pendiente | No existía | `POST /inventario/material-entregado/devoluciones/:id/recepcion` (`recibirDevolucion`) · `…/cuantificacion` (`cuantificarDevolucion`), `inventario.recibir` | inventory_delivery_returns, stock_movements (`devolucion`), inventory_custody_entries | API:material «devolver parcialmente…» (Coordinación, Calidad y Técnico 403; más de lo registrado 409), «recepción sin cuantificar…» (`METODO_NO_SOPORTADO`; sin existencia; cuantificación posterior) y «reintentos y concurrencia…» (tres recepciones simultáneas: una aplica); E2E:material | verificado · política: aprobada |
| Cuarentena general: lo que entra a un almacén de tipo cuarentena (devolución, recepción o traspaso) queda en evaluación con su origen y fuera del disponible; ninguna salida lo toma | Mejora opcional C2.06 de la auditoría | disparador `inventory_quarantine_inflow` (041) · `GET /inventario/material-entregado` (cuarentena) · Movimientos (aviso al trasladar) | inventory_quarantine_items, stock_movements, warehouses | API:material «devolver parcialmente…», «trasladar a cuarentena…» y «recibir directamente en cuarentena…» (traspaso, merma y baja rechazados; existencia utilizable 0; lotes no elegibles); E2E:material «trasladar a cuarentena desde Movimientos…» | verificado · decisión: autorización del 2026-10-04 |
| Evaluar lo que está en cuarentena (Calidad): apto = traspaso de liberación al almacén elegido; no apto = retenido hasta su baja; quién, cantidad, medición, resultado, justificación y fecha | No existía | `POST /inventario/cuarentena/:id/evaluacion` (`evaluarMaterial`, `calidad.liberar_material`) | inventory_material_evaluations, inventory_quarantine_items, inventory_transfers | API:material «devolver parcialmente…» (Almacén, Administración y Coordinación 403; reintento) y «recibir directamente en cuarentena…»; E2E:material (0.6 apto liberado al almacén de origen y 0.4 no apto) | verificado · decisión: autorización del 2026-10-04 |
| Dar de baja lo no apto una sola vez (Almacén, `inventario.ajustar`), con motivo y referencia a la evaluación; lo entregado no se descuenta dos veces | No existía | `POST /inventario/evaluaciones/:id/baja` (`darDeBajaNoApto`) | inventory_material_disposals, inventory_losses (`baja`), inventory_delivery_custody | API:material «evaluar no apto y dar de baja una sola vez…» (Calidad, Coordinación y Técnico 403; bajas simultáneas 201 y 409; `BAJA_EXCEDE`; `EVALUACION_APTA`) y «defensas de la base…»; E2E:material (reintento tras perder la respuesta: una baja; bajas simultáneas: una salida) | verificado · decisión: autorización del 2026-10-04 |
| Medición: unidad de existencia o presentación de compra (conversión fija), método y responsable; un método no soportado deja el registro sin cuantificar; en discos, el rendimiento no es una medición | No existía | `dominio/custodia.js` (`medir`) · criterio `metodo_medicion` · Unidades y rendimiento (rendimiento estimado, atribuido y remanente contable) | inventory_material_evaluations, inventory_delivery_returns | API:material (`UNIDAD_SIN_CONVERSION`, `METODO_NO_SOPORTADO`, `METODO_DISTINTO` por criterio); E2E:material (aviso de rendimiento y conversión caja → disco) | verificado (conteo, presentación de compra y sin cuantificar) · decisión: autorización del 2026-10-04 |
| Asignar `calidad.liberar_material` a otro responsable (administrador de accesos) | No existía | `POST /configuracion/roles` y `/configuracion/usuarios/:id/roles` | roles, role_permissions, user_roles | API:material «Administración de accesos puede asignar…» (el técnico evalúa con el rol y recibe 403 al retirárselo; no ejecuta bajas) | verificado · decisión: autorización del 2026-10-04 |
| Pagos y costos: rol que el administrador asigna por usuario (DEC-5); de fábrica solo Recepción; Coordinación registra el destajo sin montos; Recepción ve Finanzas con Nómina y valuación | Todos los roles de gestión veían pagos y costos | Rol sembrado «Pagos y costos» (`destajo.leer`, `nomina.leer`, `nomina.aprobar`, `nomina.pagar`, `inventario.costos`) · `POST /configuracion/usuarios/:id/roles` · `/destajo/*` con `montos_visibles` | roles, role_permissions, user_roles | API:pagos-costos (3), destajo, configuracion, finanzas-fase2, rutas; E2E:erp-pagos-costos-dec5 (reasignación en la sesión abierta) | verificado · decisión: DEC-5 (David, 2026-10-05) |
| Costo histórico congelado por movimiento: corregir, evaluar, devolver o editar la referencia no cambian lo registrado; la devolución hereda el costo de su entrega | Defecto DEF-INV-05 (auditoría) | `inventory_movement_costs` e `inventory_lot_costs` (042) | inventory_movement_cost_snapshots, inventory_cost_running | API:material «costo histórico…»; API:inventarios «DEF-INV-05…»; base de trabajo: 132 costos por movimiento y 54 por lote idénticos antes y después de la reconstrucción | verificado (DEF-INV-05 corregido) |
| Devolución por UP: solo de lo asignado en la custodia (nunca lo consumido, pendiente, en devolución, perdido, no apto ni dado de baja), un movimiento por entrega al costo de esa entrega, sin exceso con envíos simultáneos | Defecto DEF-INV-01 (auditoría) | `POST /inventario/devoluciones` (040) | stock_movements, inventory_custody_entries (`devuelto_up`), inventory_delivery_custody, inventory_custody_entries (`devuelto_up`) | API:inventarios «DEF-INV-01…» (20 carreras a almacenes distintos, 0 excesos); API:material «tras corregir e incorporar…» | verificado (DEF-INV-01 corregido) |
| Criterios de reutilización por material o familia (ámbito `inventario.reutilizacion`, con método de medición) | No existía | Configuración → Inventarios → «Reutilización de material entregado o devuelto» | settings_versions | U:configuracion-formularios (ida y vuelta formulario ↔ esquema); API:material y E2E:material con criterios SINTÉTICOS y sin criterio (evaluación manual) | verificado (mecanismo) · decisión: autorización del 2026-10-04 |
| Criterios reales por material o familia y conversión de peso o volumen a la unidad de existencia (factor por artículo) | — | — | — | — | pendiente de decisión (datos del laboratorio: INV-10, validación operativa 1 y 2) |
| Reintentos de los comandos de Inventarios sin duplicar (la clave se conserva hasta una respuesta definitiva) | Defecto DEF-INV-02 (auditoría) | `useInvCommand` (interfaz) · `runCommand` (servidor) | operations | E2E:material (respuesta perdida en la red y reintento: un traspaso, un par de movimientos, una baja) | verificado (DEF-INV-02 corregido) |
| Reservas: cancelar con motivo, proteger faltantes; se cancelan con acción registrada al entregar el trabajo | Mock, «Nueva reserva» | `/inventario/reservas…` · entrega (`entregarUnidades`) | stock_reservations, acciones | API:inventarios (DEF-INV-03 y DEF-INV-08: C baja al entregar; la compuerta de Calidad reconoce la reserva atendida por una unidad abierta), navegador | verificado |
| Recall por lote (abrir, cerrar, clientes afectados de las tablas núcleo; por orden, lo salido, lo consumido y lo que sigue en custodia) | Mock + `CLINICAS` | `/inventario/recalls…` | inventory_recalls, inventory_lot_holds | API:inventarios, navegador | verificado |
| Unidades abiertas (atribución por piezas acumuladas, remanente como merma; rendimiento estimado, atribuido y remanente contable) | Mock | `/inventario/unidades-abiertas…` | inventory_open_units | API:inventarios «DEF-INV-06…» (3 piezas de rendimiento 3 suman 1 y cierran sin merma; la fracción no vuelve como existencia), «unidad abierta: apertura con traspaso…» y «unidad abierta: cerrar con remanente registra merma y exige inventario.ajustar (403 sin efectos); sin remanente basta consumir»; E2E:bloque-a «A2 · unidad abierta…»: el técnico no ve «Cerrar» con remanente y recibe 403 sin efectos; sin remanente cierra sin merma desde la interfaz; Almacén cierra con merma | verificado (bloque A: corregido DEF-02; con remanente, cerrar exige `inventario.ajustar`) |
| Conteos cíclicos con aprobación y almacén móvil (sin cámara) | Mock / escáner simulado | `/inventario/conteos…`, `POST /conteos/movil` | inventory_counts | API:inventarios (INV-11: el conteo móvil sigue el conteo ciego; E2E `erp-conteo-movil`) (D6 c: quien cuenta a ciegas no ve la existencia de esos artículos; E2E `erp-conteo-ciego`) (DEF-INV-04: con el conteo ciego abierto, la lista no revela diferencias), navegador | verificado (cámara: fuera de alcance) |
| Reorden y compras de punta a punta (solicitud → OC → recepción con costo → lote) | Mock / demo | `/inventario/reorden…`, `/compras/*` | inventory_reorder_points, solicitudes, OC, recepciones | API:inventarios (DEF-INV-10: las OC en borrador cuentan como «en pedido» y los faltantes se descuentan; DEF-INV-12: no se desactiva un artículo con compra en proceso y la OC rechaza artículos inactivos), navegador | verificado |
| Controles de compra: con `requiere_aprobacion`, toda OC (también la manual) se aprueba antes de enviarse; aprobar (`inventario.aprobar_compras`) y la política (`inventario.politica_compras`) son permisos aparte; aprobador distinto; editar proveedor, almacén o líneas vence la aprobación; el aviso va a quien aprueba (043; regla sembrada); AUD-21: quien aprueba (`inventario.aprobar_compras`) ve el precio y el total de lo que aprueba, sin registrar cotizaciones ni capturar precios; la cotización la elige quien ve precios (costos o aprobar compras); «Pagos y costos» entra solo a Compras (`GET /compras/catalogos`) | Pendiente de decisión (DEF-INV-07) | `/compras/ordenes…` (`editarOrdenCompra`, `aprobarOrdenCompra`), `inventario.compras` | inventory_purchase_orders (aprobación, huella, `send_policy`), inventory_purchase_requests (`approval_kind`) | API:compras-aprobacion (10); API:compras-costos (11); API:inventarios; E2E:compras; E2E:compras-costos; E2E:finanzas; Configuración (f3-visibilidad, f3-inventarios) | verificado · decisión: AUD-21 (David, 2026-10-06) · quien eligió la cotización no aprueba: fila propia (AUD-33) |
| Quien elige la cotización no aprueba la solicitud: con «aprobador distinto», no la aprueba quien la pidió ni quien eligió su cotización; devolverla a cotización borra quién eligió; con la política apagada, sin cambios (AUD-33, 067) | — | `POST /inventario/compras/solicitudes/:id/decision` (`decidirSolicitudCompra`, 409 `APROBADOR_DISTINTO`); `GET /inventario/compras/solicitudes` (`selected_by`, `approval_blocked`) · Compras: «Aprobar» deshabilitado con su explicación, «Cotización elegida por» | inventory_purchase_requests (`selected_by`; guarda de la 043 ampliada) | API:compras-eleccion (4 de AUD-33, con la guarda de la base); E2E:compras-costos «AUD-33…» | verificado · decisión: AUD-33 (David, 2026-10-07) |
| Costo de referencia por «Pagos y costos»: comando propio, solo ese dato y sin configurar Inventarios; la carga inicial de Almacén lo toma (AUD-35) | — | `POST /inventario/articulos/:id/costo-referencia` (`fijarCostoReferencia`, `inventario.costos`; `expected_revision` del perfil, 409 `REVISION_CAMBIO`; crea el perfil que falta) · Compras › «Costos de referencia», catálogo y detalle del artículo («Cambiar»); `GET /inventario/compras/catalogos` trae la referencia solo con costos | inventory_sku_profiles (`reference_cost`, `revision`), audit_entries (`costo_referencia_fijado`) | API:costo-referencia (3 de AUD-35: permisos, revisión, perfil completo intacto, artículo sin perfil, bitácora y acuse sin monto, carga inicial con la referencia); E2E:compras-costos «AUD-35…» | verificado · decisión: AUD-35 (David, 2026-10-07) |
| Referencia cero = «sin referencia» también en la valuación: el lote sale «Sin costo», nunca en $0, no suma y se cuenta aparte, con los tres métodos (AUD-36, 067) | — | `inventory_freeze_movement_cost` e `inventory_lot_costs` (067) · Existencias, Por caducar, detalle del lote (aviso `sin_costo`) y del artículo (`totals.sin_costo`), `/inventario/valor`, `valor.csv` y `/finanzas/inventario/valuacion` (`posiciones_sin_costo`) | inventory_movement_cost_snapshots, inventory_sku_profiles | API:costo-referencia (2 de AUD-36); API:carga-inicial; API:lecturas-historia; E2E:compras-costos «AUD-36…» | verificado (lo congelado antes de la 067 no se reescribe) · decisión: AUD-36 (David, 2026-10-07) |
| Valor y método de costeo (configurable hoy; D11 lo fija en promedio ponderado, por construir) | Mock | `/inventario/valor`, `inventario.costeo` | settings_versions, `inventory_movement_costs` (costo congelado, 042) | API:inventarios, navegador | verificado · referencia cero en la valuación: fila propia (AUD-36) |
| Reportes | Mock | `/inventario/reportes` | — | API:inventarios (DEF-INV-12: el valor declara que es la existencia actual), navegador | verificado |
| Almacenes (para Configuración) | — | `/inventario/almacenes…` | warehouses, perfiles | API:inventarios, NAV:configuracion (f3-inventarios) | verificado |
| Envío de OC por correo y aviso externo de recall | — | — | — | — | alcance por confirmar (E-13) |
| Números de serie (los artículos sin caducidad ya se decidieron: D18, fila propia) | — | — | stock_lots | — | pendiente de decisión (INV-02: solo si hay obligación de trazabilidad) |

## Inteligencia de Negocios (fases 1 y 2)

Evidencia: `API:inteligencia` = `apps/api/test-erp/inteligencia.test.js` (13 pruebas) e `inteligencia-f2.test.js` (7 pruebas
con flujos reales de Destajo, Inventarios, Logística y Equipos, comparadas contra SQL independiente y contra las APIs de
cada módulo); `tests/inteligencia-browser.mjs` (24 pasos con `direccion`, `admin-lab`, `coordinador`, `tecnico` y
`almacen`, con consulta a la base; repetido sobre el árbol integrado).

| Pantalla / acción | Prototipo | Endpoint(s) | Entidades | Verificación | Estado |
|---|---|---|---|---|---|
| Acceso y economía por permiso (sin simulador de rol) | Simulador | todas las lecturas exigen `inteligencia.leer`; importes con `ordenes.economia`/`finanzas.leer` | — | API:inteligencia, navegador | verificado |
| Hoy (KPI del día, alertas por reglas configuradas, detalle) y panel lateral | Cifras fijas | `GET /inteligencia/hoy`, `/alertas/:tipo`, `/hechos` | órdenes, UP, CxC, reservas | API:inteligencia, navegador | verificado |
| Producción, Calidad, Clientes, Finanzas (saldo, vencido, DSO, aging) | Cifras fijas | `/inteligencia/produccion`, `/calidad`, `/clientes`, `/finanzas` | idem | API:inteligencia, navegador | verificado |
| Productividad por estación y por empleado (participaciones de Destajo vía su dominio; sin rankings ni montos; consumo y equipos por estación) | Empleados ficticios | `/inteligencia/productividad?empleado=&especialidad=` (por persona: `destajo.leer` o `nomina.leer`) | piecework_participations, staff_members, inventory_consumptions, API de Equipos | API:inteligencia, navegador (6 personas y filtro EMP-06 = base) | verificado |
| Rentabilidad: ingreso por sede y línea; costo directo y margen de contribución con el cálculo de Finanzas (órdenes con costos completos; exige ventas, costos de inventario y nómina); ingreso con el cálculo único (AUD-25), en el que la cancelada en producción cuenta como venta, y canceladas antes y en producción del periodo aparte (AUD-37); costo de órdenes canceladas bajo el costo directo (AUD-38) | Márgenes ficticios | `/inteligencia/rentabilidad` (`canceladas`, `canceladas_en_produccion`, `costos.costo_canceladas`), `/hechos` | charges, charge_credits, order_price_lines, `dominio/rentabilidad.js`, `dominio/ingreso-neto.js` | API:inteligencia-finanzas (cifras = Finanzas en la misma ventana; restringido sin nómina), API:ingreso-neto-periodos, API:inteligencia-ingreso-neto, API:ingreso-canceladas, E2E:finanzas, E2E:ingreso-neto | verificado · decisión: AUD-25 (David, 2026-10-06), AUD-37 y AUD-38 (David, 2026-10-07) |
| Finanzas en Inteligencia: cuentas por pagar (resumen de Finanzas · CxP) con enlace al módulo; comprometido, recibido sin factura y por conciliar, solo con `finanzas.cxp` o `inventario.costos` (a quien solo lee Finanzas, «Restringido»; AUD-40) | Pendiente | `/inteligencia/finanzas` → `resumenCxp` | supplier_* | API:inteligencia-finanzas (también con un lector de Finanzas: esos tres campos llegan nulos, igual que en el resumen de CxP), E2E:finanzas | verificado · decisión: AUD-40 (David, 2026-10-07; 5c175de) |
| Inventario y compras (valor, rotación estimada, reorden, OC abiertas, proveedores, consumo) con los cálculos y permisos de Inventarios (costos solo con `inventario.costos`); el total de cada OC, solo con `inventario.costos`, aunque quien aprueba compras lo vea en Compras (AUD-34) | Cifras fijas | `/inteligencia/inventario` → API de Inventarios (`inventarioOrdenes`, `dominio/inteligencia-modulos.js`) | valuación, reorden, compras | API:inteligencia, navegador (valor = valuación; coordinación «Restringido» y 403); API:compras-eleccion «AUD-34…»; E2E:compras-costos «AUD-34 y AUD-40…» (Administración ve «Restringido» el total de una OC) | verificado (rotación rotulada como estimación) · decisión: AUD-34 (David, 2026-10-07) |
| Logística (despachos, acuses, entregas en ventana, devoluciones, bultos en tránsito, rutas) y activos (disponibilidad, fallas, mantenimiento vencido, bloqueos) | Cifras fijas | `/inteligencia/logistica` (tablas de Logística; API de Equipos) | logistics_*, API de Equipos | API:inteligencia, navegador (= base) | verificado |
| Hoy: alertas de equipos, mantenimiento y SKU bajo reorden (reglas opcionales configurables; «sin configurar» si faltan) | — | `/inteligencia/hoy`, `/alertas/:tipo` | settings, API de Equipos/Inventarios | API:inteligencia, navegador; NAV:configuracion (las reglas se conservan al guardar desde Configuración) | verificado |
| Salud del dato (coberturas, conciliaciones, brechas) | Porcentajes fijos | `/inteligencia/salud` | todas | API:inteligencia «salud del dato…», API:inteligencia-f2 «salud del dato…»; E2E:cierre «salud del dato»: cada cobertura de la interfaz = API, y la de destajo recalculada con SQL independiente | verificado |
| Estrategias (alta, edición, avance manual o por indicador, estados, historial) | Estado local | `/inteligencia/estrategias…` | bi_strategies, bi_strategy_events | API:inteligencia, navegador | verificado |
| Metas versionadas (económicas ocultas sin permiso) | Sin efecto | `/inteligencia/metas` | settings_versions | API:inteligencia, navegador | verificado |
| Pronóstico semanal (registro antes de la semana) y precisión con semanas cerradas | Precisión inventada | `/inteligencia/operacional`, `POST /pronosticos` | bi_forecast_snapshots | API:inteligencia, navegador; API:estimaciones (registrar una semana pasada → 409 `SEMANA_CAMBIO`: solo ex ante); NAV:estimaciones paso 3 (registro desde la interfaz) | verificado |
| Simulación (Ley de Little con entradas reales) y recomendaciones por reglas | Coeficientes arbitrarios | cliente (`lib/simulacion.js`, funciones puras) + `/operacional`; capacidad del sistema = estación de menor capacidad; sin régimen estable cuando demanda ≥ capacidad | — | U:estimaciones `estimaciones-simulacion.test.mjs` (11: fórmulas, supuestos y límites); NAV:estimaciones pasos 9–13 (entradas = eventos y configuración de la base; no escribe) | estimación por diseño (escenario editable, no medición; valores de partida 20 %, 15 % y +2 UP/día documentados en `docs/ERP-ESTIMACIONES.md`) |
| «Ir a módulo» desde alertas (con pestaña de destino) | — | `navegarA(módulo, pestaña)` | — | navegador («Ir a Equipos» abre Alertas) | verificado |

Todos los módulos y fases están integrados en el árbol principal. Ya no quedan filas «verificado API» ni «parcial»: la ruta
por trabajo (bloque D) se construyó el 2026-10-05 con la opción (c). La simulación es una estimación por diseño, rotulada y
con fórmulas probadas; lo «pendiente de decisión» y «fuera de esta
fase» se explica en cada fila y en `docs/ERP-DECISIONES-PENDIENTES.md`.
