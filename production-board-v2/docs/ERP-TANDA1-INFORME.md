# Tanda 1 · Red de seguridad de verificación: informe

Fecha: 2026-11-21. Rama `feat/tanda1-red-verificacion` (worktree `inovatech-tanda1`), sobre `feat/fase2-red-seguridad`
más los commits de dev del PR #183 (fusión `e022db2`). Línea base verificada en `710a6b1`; correcciones de ca227 y B03
verificadas en `e2d4294` (§2, tarea 4). Sin push, PR, merge ni despliegue.

## 1. Commits de la rama

| Commit | Tarea | Qué hace |
|---|---|---|
| `e022db2` | Base | Fusiona en fase2 los commits de dev que le faltaban (PR #183). |
| `e07cbcd` | 2 | `npm run verificar` (`dev/erp/verificar-pr.mjs`): migraciones integradas contra `origin/dev` y gitleaks solo sobre lo que se sube; gancho `.githooks/pre-push`; instalación en ERP-LOCAL-MAC §1; regla en AGENTS.md de no usar `--no-verify` sin el OK de David. |
| `90e54ab` | 3 | ESLint declarado en la API (mismos rangos que `apps/web`), `noInlineConfig` y `reportUnusedDisableDirectives`; tope congelado en 0. |
| `5b590b6` | 1 | Paso del oráculo en `ci.yml`: sondas 39/39 y comprobaciones 8/8, citando C5 (`f3f0d52`, `374bf48`); total 70/70. |
| `2152714` | 1 | Los nueve casos de Convenio a precio de lista y segmentos fuera del resumen (C1 y aclaración de David del 2026-11-19). **Lleva por error una línea `Co-Authored-By`**; no se reescribió porque las reglas prohíben amend y force. |
| `1f9a3d8` | Fase2, punto 3 | La limpieza de consultas vencidas toma un bloqueo consultivo por pasada: una sola instancia limpia. |
| `91695db` | Fase2, punto 1 | `ERP_ARCHIVOS_PROVEEDOR` documentada como variable obligatoria de la API en `deploy/railway/README.md`. |
| `f1765e0` | Fase2, punto 2 | Caché de nginx: `index.html` con `no-cache`, `/assets` con huella `immutable`, 404 para una parte que no existe. |
| `710a6b1` | Fase2, punto 2 | Recarga segura cuando falta una parte del portal (opción 1 de David, con sus 8 condiciones). |
| `f6d4b4c` | Informe | Este informe. |
| `9d3465f` | Corrección | `captura-ca227`: el reporte clínico se pide una vez por versión de la orden (firma de revisiones), no por cada arreglo `works` nuevo. Prueba sin modificar. |
| `e2d4294` | Corrección | B03: el módulo saliente se desmonta al cambiar de módulo si no hay nada que perder (opción 1 de David, 2026-11-21); prueba nueva `tests/erp-cambio-modulo.e2e.mjs`. |

## 2. Evidencia por tarea

### Tarea 1 · Oráculo de dinero
- `calc-spec.mjs` no modela el pronto pago. Con la aclaración de David (DOC-03, DOC-04 y DOC-22 son doctores normales), los
  nueve casos (006, 008, 018, 020, 041, 054, 060, 065 y 070) llevan el esperado a lista y el saldo recalculado contra lo
  pagado, recuperado de `7087a85`. Los casos pagados que quedan con saldo son 6 (006, 008, 018, 020, 041 y 060).
- Resultado: total 70/70, saldo 69/70 (solo CASO-037, la orden cancelada, DP7), sondas 39/39, comprobaciones 8/8. El paso del
  CI pasa. Los segmentos de Vértice salen del `resumen` y quedan como `segmentos_informativo`; el resto del JSON no cambia.

### Tarea 2 · Verificación rápida
- `npm run verificar` sobre `5b590b6`: aprueba todo en 20–22 s (lejos del límite de 5 min; no hubo que recortar).
- En un clon desechable, el gancho bloqueó: una migración integrada editada, un secreto y una migración que repite un
  número que dev ya usó.
- El gancho no se activó en el clon de David: se activa con `git config core.hooksPath .githooks` (ERP-LOCAL-MAC §1).

### Tarea 3 · Linter de la API
- Línea base de dev `cec5f23` con la configuración de fase2: 226 hallazgos (no-unused-vars 210, no-dupe-keys 12,
  no-undef 4). Fase2 ya los corrigió (`7b265f0`) sin quitar llamadas con efecto. Uno era un error real:
  `captura-clientes.js:21-25` respondía 500 por un `ReferenceError`; ahora 409/422/404, con su prueba
  `captura-clientes-errores-controlados.test.js`.
- Tope congelado: 0, con `--max-warnings=0`; un comentario `eslint-disable` no puede subirlo.

### Tarea 4 · Línea base (verificación completa con el arnés aislado)
Corrida sobre `710a6b1` el 2026-11-20, un carril, Node 22, casos propios `t1_*`. `test:api` y `test:db-isolation` corrieron
completas: es la línea base que pedía la regla A2.

| Fase | Suites | Pruebas | Aprobadas | Fallidas | Omitidas | Duración |
|---|---|---|---|---|---|---|
| `npm ci`, build, lint, `npm test` | 4 | 1077 | 1077 | 0 | 0 | 34 s (6 + 11 + 6 + 11) |
| `test:api` (129 grupos aislados + el común) | 130 | 2348 | 2343 | 0 | 5 | 1665 s (grupo común 673 s) |
| Instalación real (`--instalar`, 4 suites) | 4 | 8 | 8 | 0 | 0 | 16 s |
| `test:db-isolation` | 1 | 72 | 72 | 0 | 0 | 67 s |
| Navegador §5: `erp-*`, Configuración, instalación, módulos `m_*`, barrido | 81 | 313 | 311 | 2 | 0 | 3091 s |
| Navegador, resto de `*.e2e.mjs` (Captura y otras) | 60 | 64 | 63 | 1 | 0 | 656 s |

- Omitidas (5): `api_s2a_p12_p15` 1, `api_s2a_p7_p8` 2, grupo común 2. Son omisiones declaradas en las propias pruebas.
- No ejecutadas en la primera pasada: `captura-cierre-d44-cancelacion-caso`, por un error del script de la corrida (el
  nombre de caso dejaba el de la base en más de 63 caracteres y el arnés lo rechazó). Repetida con caso corto: 2/2.
- La duración por suite está en el `resumen.tsv` de la corrida (carpeta temporal de la sesión, no versionada).

**Fallas (las tres se reproducen al repetir; origen ubicado corriendo commits anteriores)**

| Suite | Prueba | Origen | Qué pasa |
|---|---|---|---|
| `erp-bloques` | G · Aceptar doctores sin clínica | Ya falla en dev (`cec5f23` y `70d9d31`); pasa en `9d0accb`, justo antes de `1af7bf6` | Causa conocida, ver abajo. No es de la tanda 1. |
| `erp-cuarentena` | B03 (y B17) | Fase2: pasa en dev, falla desde `e022db2` | **Corregida en `e2d4294`.** El vigilante de escrituras contaba `POST /api/v1/tablero/ordenes/consultas`. |
| `captura-ca227-ayuda` | Consultar el asistente no hace peticiones | Esta tanda: falla solo con `710a6b1`; pasa en `f1765e0` | **Corregida en `9d3465f`.** Tras guardar, la página pedía `reporte-clinico` dos veces. |

**`erp-bloques` G (pendiente de dev, sin corregir).** No estaba registrada como pendiente: solo aparece en
`docs/specs/PLAN-CIERRE-CAPTURA-ORDEN.md` (S41, con otra causa ya superada, `OPCION_NO_DISPONIBLE`) y en notas de relevo
fuera de Git.
- Causa: `1af7bf6` (2026-11-13, DP30 «una sola clínica») cambió la lista de clínicas de «Nuevo doctor»
  (`dentistas/Dialogos.jsx`, alrededor de la línea 550) de casillas a botones de opción. La prueba
  (`tests/erp-bloques.e2e.mjs`, prueba G) sigue buscando `label` con `input[type="checkbox"]` y vence a los 30 s.
- La interfaz y la API se comportan como pide la prueba: el 422 `OPCION_NO_DISPONIBLE` y el botón apagado sin clínica pasan
  antes del clic que falla.
- Evidencia (2026-11-21, arnés aislado, solo esa prueba): `70d9d31` (dev) falla con `locator.click: Timeout 30000ms
  exceeded … filter({ has: locator('input[type="checkbox"]') })`; `9d0accb` (padre de `1af7bf6`) pasa 1/1. También falla
  en `cec5f23` y en las corridas de esta tanda.
- Corrección probable: que la prueba elija la clínica por su botón de opción. Es cambio de una prueba de dev: espera a
  David.

**ca227 (`9d3465f`).** Causa: el efecto de `CapturaOrdenPage.jsx:243` dependía del arreglo `saved.works`, que cambia de
identidad al recargar la orden aunque no cambie nada; por eso pedía el reporte dos veces. Ahora depende de una firma
(orden, revisiones y revisión de cada trabajo). La prueba no se tocó. Verificación: ca227 3/3, resto de suites 66/66,
`npm test` 1077/1077, lint 0.

**B03 (`e2d4294`).** Causa confirmada con una copia de la prueba que anota cada petición (borrada después): en B01, con
`?modulo=inventarios` ya en la dirección, seguía montada «Órdenes de trabajo» y lanzaba su consulta. React Router hace el
cambio de módulo como transición, y React sostiene la pantalla anterior mientras se descarga la parte nueva. En dev, con un
solo paquete, Órdenes se desmontaba antes de consultar.

Corrección, solo en el cascarón (`DashboardPage.jsx`), opción 1 de David:
- Cada módulo lleva su clave en el punto de espera. Si no hay nada que perder (`motivoParaNoRecargar()` importada de
  `lib/recargaSegura.js`, sin duplicar), el módulo saliente se desmonta de inmediato: el área queda en blanco y
  «Cargando módulo…» (`role="status"`) aparece solo si la descarga pasa de 300 ms.
- Si hay algo que perder, la pantalla se sostiene como antes (lo exige la recarga segura: casos b y c de
  `erp-recarga-parte`). Pasados 300 ms aparece encima, arriba al centro del área de contenido, una etiqueta «Cargando
  módulo…» (`role="status"`) que muestra que el clic se registró; desaparece al llegar el módulo o con «Seguir aquí».

Verificación:
- Copia que anota peticiones de `erp-cuarentena`: 18/18 y ninguna `POST /tablero/ordenes/consultas`; al pasar a
  Inventarios solo salen lecturas `GET` de Inventarios y Equipos.
- `erp-cuarentena` 18/18 y `erp-recarga-parte` 4/4, ambas sin modificar.
- Prueba nueva `erp-cambio-modulo` 2/2: (a) sin nada que perder, Órdenes ya no está con la dirección nueva, no hay aviso
  antes de 300 ms y no sale ninguna petición de Órdenes; (b) con una búsqueda tecleada, la pantalla y lo escrito se
  sostienen y la etiqueta aparece encima pasados 300 ms.

Corrida completa sobre `e2d4294` (2026-11-21, un carril, Node 22):

| Fase | Suites | Pruebas | Aprobadas | Fallidas | Omitidas | Duración |
|---|---|---|---|---|---|---|
| `npm ci`, build, lint, `npm test` | 4 | 1077 | 1077 | 0 | 0 | 23 s |
| Navegador §5 (incluye `erp-cambio-modulo`) | 82 | 315 | 314 | 1 | 0 | 3116 s |
| Navegador, resto de `*.e2e.mjs` | 60 | 66 | 66 | 0 | 0 | 675 s |

Única fallida: `erp-bloques` G, que ya falla en dev. No ejecutadas en esta corrida: `test:api`, instalación real y
`test:db-isolation` (el cambio es solo de la web; su última corrida completa es la de `710a6b1`, arriba).

**Límites conocidos de la regla «hay algo que perder»** (no se cambió; `recargaSegura.js` intacto en esta tanda):
1. Un buscador tecleado sostiene la pantalla hasta salir del módulo. El texto escrito cuenta cualquier evento `input` o
   `change` del usuario en la página, incluidos buscadores, `<select>`, casillas y fechas nativas, y solo se olvida al
   terminar de montarse otro módulo. Con una búsqueda en Órdenes, la pantalla se sostiene y vuelve a salir
   `POST /tablero/ordenes/consultas` (seguida de `GET /tablero/ordenes`).
2. Una consulta de lista en vuelo cuenta como escritura en curso: las consultas van por `command` (`POST …/consultas`),
   así que salir de una lista mientras consulta sostiene la pantalla aunque no se haya escrito nada.

Además, los controles de Radix (Select, Checkbox y Switch) no activan el detector, porque disparan sus eventos por código.

## 3. Cambios de comportamiento que trae fase2, cada uno con su prueba

| Cambio | Dónde | Prueba |
|---|---|---|
| Arranque en producción sin proveedor de archivos: con `APP_ENV=produccion` y sin `ERP_ARCHIVOS_PROVEEDOR` la API no arranca (antes elegía `bytea` en silencio). Valores válidos: `s3`, `disco`, `bytea`. | `dominio/almacenamiento-archivos.js:16-19`, `config.js:117` | `tests/config.test.mjs` («producción: el destino de archivos se declara; sin la variable no arranca»), en `npm test` |
| Limpieza de consultas cada minuto: hasta 20 tandas de 1000 filas vencidas hace más de 1 min; `guardarConsulta` deja de borrar vencidos mientras hay limpieza periódica. Con `1f9a3d8`, una sola instancia por pasada. | `consultas-lectura.js:14-29, 53`, `app.js:106-108`, `server.js:12` | `apps/api/test-erp/consultas-limpieza-periodica.test.js` (pasada por tandas; con `1f9a3d8`, bloqueo tomado por otra conexión y dos pasadas a la vez: 3/3), en `test:api`. No prueba el temporizador real de 60 s. |
| Portal por partes (`React.lazy`): 6 pantallas y 9 módulos se descargan aparte; paquete inicial de 3972 KB a 346 KB según el commit (cifra no verificada). Con `710a6b1`, `lazySegura` sustituye a `React.lazy`. | `App.jsx`, `DashboardPage.jsx`, `lib/recargaSegura.js` | Fase2 no traía prueba. Ahora: `tests/recarga-segura.test.mjs` (6), `tests/erp-recarga-parte.e2e.mjs` (casos a–d, 4/4 con el arnés), `dev/erp/probar-cache-nginx.mjs` (9/9) |
| Fastify 5.12.5 → 5.12.8 y Zod 4.4.3 → 4.6.7 (solo el lock; los rangos de `package.json` no cambian), más dependencias menores. | `package-lock.json` | Sin prueba específica; las ejercitan `npm test` y `test:api`, ambas en verde. |

## 4. Los tres puntos de fase2

Fase2 no se fusiona ni se despliega hasta que David los decida.

**Decisión de David (2026-11-21):** acepta la opción (1) de los puntos 1 y 3; el punto 2 ya lo había elegido.

1. **`ERP_ARCHIVOS_PROVEEDOR` en el despliegue.** Railway «production» ya declara `s3` (leído sin cambiar nada). El
   entorno «rendimiento» **no la declara**: fase2 no arrancaría ahí.
   - (1) Declararla en cada entorno de Railway antes de desplegar y dejarla documentada (hecho en `91695db`). Riesgo bajo.
     **Recomendada.** **Aceptada por David el 2026-11-21.**
   - (2) Volver a elegir `bytea` en silencio en producción. Riesgo: archivos de unos 30 MB por orden dentro de la base sin
     que nadie lo note.
   - (3) Quitar la exigencia. Riesgo: lo mismo, sin la protección.
2. **Fallo al cargar una parte del portal tras un despliegue.**
   - (1) Detector general más marcas propias y recarga única (hecho en `710a6b1`, con la caché de `f1765e0`). Riesgo bajo:
     un buscador puede dar un falso «hay cambios» y mostrar el aviso en vez de recargar. **Elegida por David.** Efecto
     colateral: `captura-ca227` (ver §2, tarea 4).
   - (2) Seguir sirviendo las partes viejas un tiempo. Riesgo: despliegue más complejo.
   - (3) Volver a un solo paquete. Riesgo: la carga inicial vuelve a 3,9 MB.
3. **Limpieza de consultas en todas las instancias.**
   - (1) Bloqueo consultivo por pasada (hecho en `1f9a3d8`). Riesgo bajo. **Recomendada.** **Aceptada por David el 2026-11-21.**
   - (2) Dejarla así: hoy hay una instancia y el borrado se puede repetir. Riesgo: choques con varias instancias.
   - (3) Tarea programada aparte. Requiere autorización de infraestructura.

## 5. Opciones

### (a) Oráculo
1. **Mantener lo hecho (`2152714`): esperados a lista y segmentos como dato informativo.** Fundamento: C1 y la aclaración
   del 2026-11-19. Riesgo: el oráculo no cubre el pronto pago. **Recomendada.**
2. Modelar el pronto pago en `calc-spec.mjs` y añadir casos que lo cumplan. Fundamento: cubrir R-251. Riesgo: lógica nueva
   en el oráculo; conviene hacerlo al construir los grupos de pago (R-253).
3. Retirar el paso del oráculo del CI. No recomendada: se pierde la única comprobación independiente del dinero.

### (b) Hallazgos del linter congelados
El tope de la API es 0, así que no hay hallazgos congelados.
1. **Dejarlo en 0 sin excepciones en línea.** Riesgo: alguna regla puede estorbar un caso legítimo; se resuelve cambiando la
   configuración con revisión. **Recomendada.**
2. Permitir `eslint-disable` con justificación. Riesgo: el tope deja de ser verificable.
3. Ampliar las reglas (por ejemplo importaciones rotas en la web). Riesgo: hallazgos nuevos que corregir; tanda aparte.

### (c) Encender o no el job barato en cada PR
Minutos medidos en 30 corridas reales de PR de octubre; 132 PR en 30 días, 1,56 corridas por PR (≈ 206 corridas al mes).
Costo con 0,006 USD por minuto. No se pudo confirmar cuántos minutos incluye el plan: la API de facturación pide un permiso
que el token no tiene.

| Trabajo | Duración media | Minutos facturados por corrida |
|---|---|---|
| Lint, build, `npm test` y oráculo | 75 s | 2 |
| Secretos | 27 s | 1 |
| Migraciones | 6 s | 1 |
| API | 730 s | 12,7 |
| Clúster aislado | 138 s | 2,8 |

1. **Job barato juntado en un solo trabajo en cada PR:** ≈ 515 min al mes, ≈ 3 USD. **Recomendada**, junto con el gancho
   pre-push, que ya cubre lo mismo localmente sin costo.
2. Job barato en tres trabajos: ≈ 820 min al mes, ≈ 5 USD. Más claro al leer, más caro por el redondeo por minuto.
3. Seguir a mano y confiar en el gancho: 0 USD. Riesgo: el gancho es opcional en cada clon y se puede saltar.
4. Con API y aislado en cada PR: ≈ 4000 min al mes, ≈ 24 USD.

Los disparadores del workflow no se cambiaron: lo decide David con este número.

## 6. Otros hallazgos para decidir
- **R-253:** falta decidir si la ficha de la orden en Órdenes muestra el descuento. Hoy `AnticipoCotizacion` solo se monta en
  Captura (`CapturaOrdenPage.jsx:424`).
- **La pantalla anterior seguía montada** durante un cambio de módulo. Desde `e2d4294` solo se sostiene si hay algo que
  perder (§2, tarea 4, B03).
- **La barra superior se salta la confirmación de borradores de Configuración:** al cambiar de módulo desde ahí, si el otro
  módulo carga bien, el borrador se pierde sin aviso. No corregido.
- **Atribución en `2152714`:** ver §1.

## 7. Lo que no se ejecutó o falta
- El gancho pre-push no está activado en ningún clon de trabajo.
- Ninguna prueba del temporizador real de limpieza (60 s).
- `captura-ca227` y `erp-cuarentena` B03 corregidas (`9d3465f`, `e2d4294`); `erp-bloques` G sigue en rojo y es de dev.
- Tras `e2d4294` no se repitieron `test:api`, la instalación real ni `test:db-isolation` (cambio solo de la web).
