# Captura activa · Implementación de la SPEC completa

**Punto de arranque vigente (2026-10-14):** leer [PLAN-CIERRE-CAPTURA-ORDEN](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) y después el corte más reciente al final de este registro. S1 está cerrado 5/5; S2 funcional está cerrado 3/3; S2-A está cerrado 5/5 con CA-015/016 verificados; S3 está cerrado 4/4 con CA-086 verificado; S4 está cerrado 5/5 con CA-167 verificado. Confirmar rama, HEAD, índice, diff y propietarios antes de editar. Los bloques anteriores son historia; recuperar este registro no amplía autorizaciones.

Estado: S1 CERRADO; S2 funcional CERRADO 3/3; S2-A CERRADO 5/5; S3 CERRADO 4/4; S4 CERRADO 5/5; S5 CERRADO 5/5; S6 CERRADO 4/4. No hay sprint ni tarea en curso. La implementación previa de la SPEC completa queda documentada en los cortes históricos y en la matriz, sin convertir las demás filas pendientes en trabajo simultáneo. Un solo constructor por archivo.
Antecedente inicial (histórico; alcance ampliado después): fecha 2026-10-11. Objetivo de aquella porción: mensaje de longitud del nombre del paciente definido en SPEC §8.3 V-030; porción negativa de CA-034 (§11.2) y R-34. No se declara completo CA-034: llave de comparación/duplicados quedan fuera.

## Identidad y autorización
- Worktree: `/Users/dav/Documents/APPS IA/inovatech-captura`.
- Rama: `feat/captura-f1-validacion`.
- Base comprobada de dev: `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`.
- Sin commits, push, integración, despliegues ni datos reales. La autorización posterior cubre la implementación completa de la SPEC y sus comprobaciones, con agentes; conserva estas prohibiciones.
- Instrucciones propias previas de la puesta a punto se trasladaron explícitamente: AGENTS, ignore, SPEC/plan, CONTINUIDAD, manifest/lock, skills propias Claude y settings/MCP. No se copiaron cambios de performance ni .env/credenciales. Code-work de usuario disponible en su cache; skills externas ignoradas no se trasladaron.

## Alcance inicial por archivo · histórico
- `production-board-v2/apps/api/src/contracts.js`: mensaje V-030 para nombre >300, manteniendo rechazo 400 y límites existentes.
- `production-board-v2/apps/api/test-erp/captura-paciente-longitud.test.js`: límites 300/301, espacios, no truncamiento/no persistencia, errores ajenos conservados.
- `AGENTS.md`, `CLAUDE.md`, `docs/CONTINUIDAD-IA.md`: descubrimiento de este registro; `docs/tareas/CAPTURA-ACTIVA.md`: único estado.
- Sin migraciones ni modificaciones de otro módulo. contracts.js es compartido: habrá que revisar futuros conflictos antes de integración; no está en el conjunto P5 modificado observado.

## Performance inicial P5 · histórico
Otra sesión: `/private/tmp/inovatech-p5-worktree`, rama `feat/volumen-anual-26000`, misma base. Alcance registrado P5: generador/repartidor/corredor anual y ERP-ESCALA-IMPLEMENTACION.md. Cambios observados: dev/erp/volumen/{correr.mjs,generar.mjs,repartir.mjs,repartir.sql,verificar-anual.mjs,verificar-lecturas.mjs} y dicho documento. No inferir disponibilidad por ausencia de diff: si P5 amplía a contracts.js, confirmar propiedad concreta antes de otra edición. No tocar ese worktree, procesos o recursos.

## Entorno del relevo inicial · histórico
Node 22.23.3; dependencias instaladas en este worktree. npm ci inicial pasó con aviso de engine por el Node 25 del shell: toda ejecución ERP usa Node22 explícito y PATH propio.
Compose: `inovatech-captura-20261011`, PostgreSQL puerto 55467; OIDC reservado 58097 (no requerido para pruebas API in-process con sesiones sintéticas); web/API reservados 3028/3128 si fueran necesarios, no iniciados. Servicios de performance observados usan 55465/58092, no se reutilizan.
TMPDIR propio: `/Users/dav/Documents/APPS IA/inovatech-captura-temporales`; evidencia `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia`.
Arnés `dev/erp/entorno-prueba.mjs` con caso propio y --sin-servidores. No reutilizar nombres de casos performance. Solo detener el proyecto propio tras terminar el relevo; sin down -v.

## Diagnóstico inicial (histórico; trabajo completado abajo)
Brecha confirmada por lectura: schema ya trim/min/max300; parse genera mensaje genérico en lugar del texto exacto V-030. No hay trabajo que repetir en el límite básico. Preparar prueba focal que falle por ese mensaje; luego corregir exclusivamente esa rama y volver a probar.
En ese punto las pruebas todavía no se habían ejecutado. Context7 consultado sobre Zod4 (instalado4.4.3); issue too_big/origin/path soportado. No hay fuente versionada exacta4.4.3 en resultados: contrato instalado y prueba real mandan.


### Avance 1 · rojo y corrección
Prueba nueva ejecutada con arnés propio: 3 casos, 2 pasan y 1 falla exclusivamente por mensaje genérico frente a V-030. Log `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/red.log`; base de prueba eliminada por arnés. Se implementó rama puntual en mensajeDatosInvalidos; no cambió límites, trim, HTTP400 ni DATOS_INVALIDOS. El subcódigo estructurado aún no existe en el contrato general: esta porción acredita mensaje/límite, no toda V-030/CA-034.
Siguiente: correr verde y regresiones existentes de UX/contratos. Implementadora todavía en curso.


### Punto de relevo · avance completado
Implementado: mensaje exacto V-030 para exceso de nombre, sin exponer nombre; 300 se conserva íntegro, 301 se rechaza, bordes se recortan sin alterar espacios internos. Código: 7 líneas nuevas en contracts.js. Prueba API nueva: 3/3 pasan en green.log, base propia eliminada. Build y lint exit0. npm test:189/189 pasan, 0 fallos/omitidas. Evidencia en build.log, lint.log, unit.log junto a red.log/green.log. No se ejecutaron suite API completa, navegador ni clúster de aislamiento: no se cambió SQL/esquema/UI; esta es una porción de F1, no el cierre de la fase entera.

## Acción del relevo ya ejecutada (histórico)

Completada con resultado abajo. No repetir automáticamente: servicios propios detenidos y alcance agotado. La siguiente acción actual es revisar esta porción; otra implementación requiere nuevo encargo.
Petición de continuación: recuperar este registro y contrastar Git/archivos; explicar brevemente el punto actual. El rol del relevo es VERIFICADOR, no implementador.
1. Confirmar worktree/rama/base anteriores y revisar diff de contracts.js y la nueva prueba.
2. Ejecutar únicamente esta comprobación pendiente de la misma tarea, desde production-board-v2 (Node22 explícito, servicios propios ya activos):

```sh
PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH ERP_COMPOSE_PROJECT=inovatech-captura-20261011 ERP_DB_PORT=55467 ERP_OIDC_PORT=58097 TMPDIR="/Users/dav/Documents/APPS IA/inovatech-captura-temporales" node dev/erp/entorno-prueba.mjs --caso cap_v030_relevo_20261011 --sin-servidores -- node --test --test-concurrency=1 apps/api/test-erp/captura-paciente-longitud.test.js tests/ux-etapa6.test.mjs tests/ux-resto-etapa6.test.mjs > "/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/relevo-pruebas.log" 2>&1
```

Leer primero el arnés, scripts pertinentes y pruebas; no ejecutar hooks, MCPs de cuentas ni servicios de performance. API in-process, sin puertos web/API ni Keycloak. La base propia de relevo se elimina por el arnés; logs propios quedan en TMPDIR/evidencia.
3. Actualizar SOLO este registro con resultado, comandos y prueba de recuperación, sin modificar fuentes/pruebas/otros documentos. Terminar; no iniciar otra porción ni integrar nada. Si falla, registrar evidencia y devolver al corrector, no corregir por defecto.

Esta sesión implementadora ya dejó de editar. Fuentes congeladas para comparar antes/después del relevo. No hay decisión de negocio pendiente para esta porción. La llave de comparación, subcódigo estructurado y otros puntos CA-034 no están autorizados automáticamente por este relevo.

## Resultado del relevo · 2026-10-11

- Recuperación comprobada: lectura de este registro y CONTINUIDAD-IA, contraste de rama `feat/captura-f1-validacion`, HEAD `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`, diff de contracts.js, prueba nueva e índice vacío. Revisados arnés, preparación de base, scripts, helpers, pruebas y referencias V-030/CA-034 de la SPEC antes de ejecutar.
- Comando de pruebas: exactamente el indicado en el punto 2 anterior, desde `production-board-v2`, con Node `v22.23.3`. Salida 0; **31 aprobadas, 0 fallidas, 0 canceladas, 0 omitidas, 0 pendientes**: 3 focales de captura y 28 regresiones UX/contratos.
- Evidencia: `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/relevo-pruebas.log`. El arnés confirmó creación/migración/semillas y eliminación de `innovatech_erp_local_test_cap_v030_relevo_20261011`; temporales propios en `/Users/dav/Documents/APPS IA/inovatech-captura-temporales/erp-prueba-cap_v030_relevo_20261011-3NxsoJ`. Una consulta adicional directa por Docker no pudo acceder al socket por permisos; la eliminación queda acreditada por el arnés con salida 0, sin una segunda consulta independiente.
- Fuentes congeladas acreditadas por SHA-256 idéntico antes/después: contracts.js `c2ba82218db0749807e187db7b5c77662353e5e5af8592761f326bf82951cb4f`; prueba nueva `28603f4dea0121e85dd8f9912e96efb46e02b4a54589b71adb1344d48561f7d0`. Rama, HEAD e índice se conservaron; solo este registro se actualizó.
- Limpieza autorizada: `PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH ERP_COMPOSE_PROJECT=inovatech-captura-20261011 ERP_DB_PORT=55467 ERP_OIDC_PORT=58097 node dev/erp/compose.mjs down`, salida 0. Contenedor PostgreSQL y red propios detenidos/eliminados; sin `down -v`. Los servicios propios ya no están activos.
- No ejecutadas en este relevo: build, lint y suite unitaria completa (resultados previos arriba), suite API completa, navegador y clúster de aislamiento. No se requieren para la comprobación limitada autorizada. Sin commits, push, integración ni cambios en fuentes/pruebas. No se declara cierre de F1 ni de CA-034; llave de comparación, duplicados y subcódigo estructurado siguen fuera de esta porción.

## Cierre de la sesión implementadora

Sesión independiente Codex CLI finalizada con salida 0 y evento turn.completed; recibió únicamente «Continúa con la tarea activa del proyecto», sin resume, fork ni historial heredado. Registro JSONL: `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/relevo-sesion.jsonl`. Comprobación independiente posterior: hashes de ambas fuentes iguales al punto de relevo y HEAD/base conservados. Recuperación real acreditada en Codex; el descubrimiento preparado por CLAUDE.md no se probó en otra sesión Claude.

Última lectura de performance: apareció también `production-board-v2/dev/erp/volumen/auditar-evidencia.mjs`, que pertenece a su alcance y no se tocó. Su sesión permanece separada. Cambios propios permanecen sin commit; no hay implementación activa ni integración autorizada. Contenedor/red propios detenidos; volumen y evidencia conservados.

## Traslado persistente · 2026-10-11

Worktree trasladado con `git worktree move` desde `/private/tmp/inovatech-captura-worktree` a `/Users/dav/Documents/APPS IA/inovatech-captura`. Rama, HEAD, índice y todos los cambios sin commit/archivos nuevos conservados. Comparación SHA-256 y enlaces de todos los archivos antes/después: igualdad, excepto `.git`, cuyo enlace administrativo cambia por Git. Evidencia y temporales propios trasladados a las carpetas persistentes indicadas arriba, con contenido idéntico; logs originales inmutables pueden mencionar las rutas históricas de /private/tmp. Los comandos históricos de este registro muestran ahora las ubicaciones persistentes equivalentes; no se volvieron a ejecutar.

Siguiente paso activo: revisar el diff de esta porción V-030 y su evidencia, sin modificar fuentes ni ampliar CA-034, ejecutar suites, hacer commit o integrar ramas. Confirmar Git y consultar este registro desde el nuevo worktree. La implementación y el relevo están terminados; no hay implementador escribiendo. Performance no se movió ni modificó. Servicios propios siguen detenidos. Recuperación independiente desde la ubicación nueva no ensayada: solo se comprueba conservación y acceso a los índices.

## Encargo vigente · construcción completa

David autorizó «continua hasta terminar utilizando todas las herramientas que ya probamos». Reemplaza el alcance de revisión anterior, conserva prohibiciones de commits, push, integración, despliegues y datos reales. La revisión externa anterior aprobó la porción V030 sin defectos materiales, sobre la misma base y hashes; evidencia comunicada por David, no una ejecución nueva de esta sesión.

Orden: F0 conciliación completa → F1 modelo/actores/límites → F2 líneas/odontograma → F3 cotización/paridad → F4 fechas y pruebas → F5 flujo → F6-F9 → F10 verificación. Mapa: docs/specs/CONCILIACION-CAPTURA-ORDEN.md. No se declaran fases completas por encontrar código.

Alcance inmediato antes de editar: migration096_captura_textos.sql (siguiente libre en ambos worktrees), privilegios si aplica, contracts.js y nuevos validadores/textos, AltaLocalPage.jsx, pruebas focales nuevas y este registro/mapa. Constructor exclusivo de esas fuentes: agente conciliar_f1_f2, dirigido por sesión raíz. Sesión raíz no edita sus fuentes. Otros agentes investigaron solo lectura; no implementan los mismos archivos.

Performance observado también modifica verificar-exportacion.mjs y tiene nuevos compactar-evidencia.mjs y auditar-evidencia.mjs. Todos quedan fuera. Compose propio PostgreSQL55467 arrancado; OIDC58097 reservado. Bases/casos y logs exclusivamente propios, sin repetir uso de casos históricos.

Decisión pendiente concreta: coordinación/autorización de integraciones de dueños vecinos según §14.12/guía; mientras falta, avanzar solo piezas propias y no inventar respuestas de interfaces. Exocad y criterio legal siguen externos. Próximo avance: CHECK/llave paciente y contadores/límites sin truncamiento, con pruebas API/navegador aisladas; después modelo de líneas.

## Avance verificado · textos y componente financiero

Propiedad actual de textos F1: sesión raíz (constructor anterior detenido antes de la corrección); financiero: conciliar_f3_f5, único editor de sus dos archivos; verificador conciliar_f6_f10 solo lectura. Ninguna nueva sesión puede asumir implementación mientras este registro diga activa.

F1 implementado en 096/shared/contracts/AltaLocalPage y pruebas: llave NFD/minúsculas/espacios Unicode calculada por servidor, sin padrón ni cambio de nombre; CHECK300/10000 incluso astrales, contadores4campos y bloqueo sin truncar; R221 recorta únicamente extremos antes de validar y guarda vacío explícito. APIa1 7/7; después correcciones API conjuntaa2 28/28 (8textos incluida prueba anterior y20financieras), navegadora1 1/1 y navegadora2 1/1 con4campos, envío válido300/10000, SQLpersistencia y recarga. Todos los casos del arnés eliminaron su base. Logs propios: f1-textos-api-a1.log, f1-textos-web-a1.log, f1-f3-api-a2.log, f1-textos-web-a2.log. No se declara F1/CA034/CA036 completas: CSV explícito, duplicados/casos y ediciónversiones están pendientes; subcódigo existe en ApiError, no sale por HTTP todavía.

F3 componente propio dominio/captura-cotizacion.js y test-erp/captura-cotizacion.test.js: SELECTnumeric parametrizado, precio/segmento/descuento/repetición/ajustes/dentista/urgencia porlínea/trabajo, políticas explícitas y resultados cerrados; no inserta cargos/reservas ni añade ruta HTTP. Focal inicial14/14; corrección metadatos/unidades/pendientes/overflow pasó20/20 en conjuntasa2. Verificador encontró booleanosegmento y trato incompleto:22tests ahora en reproducciónrojo antescorrección; no afirmar resultado previo sigue siendo versiónfinal.

Oráculo existente reproducido: subtotal/recargo/total/desglose70/70, sondas44/44, comprobaciones10/10; saldo69/70 por cancelación intencionalCASO037. Evidencia oraculo-base-20261011.json/.log. Esto no prueba paridad de nueva implementación. Faltantes de los fixtures (arcadas/motivos/estadoimplante) no se rellenan como datos históricos.

En curso: build/lint/unit, revisión/corrección financiero y pruebasampliadas. Pendiente coordinación enviada a David: autorización de las integraciones de dueños vecinos §14.12. Hasta respuesta no se editan esos módulos. Siguiente después del componente: modelo/actores F1 y líneasF2, dependientes de catálogo/CRM/accesos; no saltar aF5 con sidecars que oculten los efectos heredados. Exocad requiere pruebaexterna, no frena piezasindependientes pero impide declaración de verificacióncompleta.


## Coordinación vigente y autorización de comandos · 2026-10-11

La instrucción posterior de David autoriza todos los comandos necesarios dentro de la SPEC y las integraciones pertinentes de §14.12. Sustituye la espera de autorización de integraciones descrita en entradas anteriores, que se conservan como historial. No autoriza commits, push, integración de ramas, despliegues ni uso de datos reales. Las aprobaciones técnicas del sandbox son independientes de esa autorización y no pueden desactivarse desde las instrucciones del proyecto.

Implementación activa; NO disponible para otro implementador ni para relevo todavía. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`, cambios propios sin commit. Propietarios actuales: raíz, textos/core de errores/integración/flujo; conciliar_f1_f2, actores/097/customer-access/order-access; conciliar_f3_f5, catálogo/098; conciliar_f6_f10, líneas y odontograma/099. Cada agente debe congelar sus fuentes antes de la revisión e integración; ninguno ejecuta suites de base en paralelo. Migración100 reservada a raíz para flujo, sin modificar migraciones históricas.

Resultado financiero actualizado: `f3-contrato-green-a3.log`, salida0, 22 aprobadas, 0 fallidas/canceladas/omitidas/pendientes; la base propia fue eliminada por el arnés. Core R218: transporte cerrado de subcode/field_errors/work_errors/current_revision en errores, operaciones y recibos; 6 pruebas unitarias focales aprobadas. Todavía NO acredita funcionamiento HTTP integrado del nuevo contrato. Paginación de orders.js adaptada a los 8 parámetros de alcance del nuevo customerReadScope; requiere prueba API integrada cuando actores estén congelados.

Siguiente acción acotada de la implementadora: terminar e integrar modelos 097–099, comprobar migraciones y pruebas focales con recursos propios; construir el flujo nativo de borradores indicado en SPEC§5.3 (orders reales, submitted_* vacíos, sin folio ni demanda). No sustituirlo por tablas laterales de borradores. Después continuar las fases de la SPEC con evidencia por criterio. No declarar F1/F2/F3 completas por componentes internos.

Performance conserva su worktree `/private/tmp/inovatech-p5-worktree`, rama `feat/volumen-anual-26000`, scripts de volumen y ERP-ESCALA-IMPLEMENTACION.md; no se copian cambios ni se operan sus procesos/servicios. Recursos propios: Compose inovatech-captura-20261011, PostgreSQL55467, OIDC58097, web/API3028/3128 por caso; evidencia y temporales en las carpetas persistentes propias hermanas. Exocad físico y plazos legales pendientes externos: no inventar verificación ni reglas.


## Performance P6 y reserva de migraciones · 2026-10-11

Lectura actual de Git: dev avanzó por la otra sesión a626a2ca6702203cf4f7bcbbaf363cd1ad6db55c2; P5 está detached en ese commit, sin cambios salvo node_modules. Performance activa observada en `/private/tmp/inovatech-p6-worktree`, rama `feat/concurrencia-20-identidades`, misma base626a2ca. Captura conserva su rama y base4a4e4b9; no se incorporó ese trabajo.

P6 tiene cambios en consultas-lectura.js, dominio/corte-ordenes.js, corte-produccion.js, inteligencia.js, inventarios.js, salud-cache.js, salud-paralela.js, tablero-produccion.js; módulos finanzas-analisis.js, inteligencia.js, inventarios/diferencias.js, inventarios/operaciones.js, produccion.js, tablero-ordenes.js, tablero-produccion.js; shared/flujo/motor.js, pruebas de cortes/producción y nuevos scripts de volumen/concurrencia. Son de performance aunque algunos estén intactos en nuestra base. Se evitan mientras avanzamos en módulos nuevos de captura; cualquier futura coincidencia exige conciliación explícita del diff, no integración automática.

P6 reservó096_marcas_lecturas_temporales.sql. Nuestra096_captura_textos.sql se renombró111_captura_textos.sql junto a su contrato de privilegios; contenido SQL idéntico y exportMIGRACION actualizado.104 es independiente de097–103 y no modifica fechas/historia de las pruebas anteriores. Evidencia que menciona096 es histórica, no se reescribe.097actores/098catálogo/099odontograma/100ciclo/101finanzas/102calendario/103mensajes siguen reservadas a captura; comprobar de nuevo ambos alcances antes de integración futura.

Verificación actual: modelos097–099 aplican y semillas pasan tras corregir CASE099 y compatibilidad global lab_admin097. Corridaa3:13aprobadas,17fallidas por preparación de fixtures actores/catálogo,0omitidas; baseeliminada. F2SQL5/5 ytextos8/8 aprobados, incluido subcode TEXTO_DEMASIADO_LARGO en HTTP. No se afirma que actores/catálogo estén probados todavía. Componentes puros en corrida conjunta:25/25 aprobados. R108rojo:22/23aprobadas,1fallida exclusivamente por subtotal parcial; corrección aplicada, verde pendiente. Logs modelos-097-099-a1/a2/a3 yfinanzas-r108-red-a1 en evidencia propia.


## Integración de ciclo y calendario · 2026-10-11

Actores/catálogo comprobados:17/17 aprobadas en actores-catalogo-a5.log,0fallos/omitidas; base propia eliminada. Corrida anterior modelos-finanzas-a4.log:43aprobadas/10fallidas, incluía23/23 financieras conR108 corregida y13/13 odontograma/textos; no se presenta la corrida anterior como completamente verde. Se corrigió auditoría del catálogo a actionminúscula con operation:key; prueba403 ahora usa técnico sin permiso CRM (Recepción sí posee ese permiso en la semilla), sin rebajar expectativas.

Se incorporaron fuentes congeladas100ciclo y102calendario desde staging propio. Todavía no se declaran probadas: migraciones/guards nativos de borradores y camposwork_admin/calendario requieren primera corrida.105 cotizaciones reservado al constructor conciliar_f3_f5;101precios a raíz.103mensajes sigue en staging del constructor conciliar_f6_f10. Reviewer descartó omisión de boca actual al insertar nueva cabecera en099, pero propuso bypass nuevo por insertar línea vigente vinculada a cabecera histórica: regresión pendiente a cargo conciliar_f1_f2, único dueño099 mientras la escribe. No corregir basándose únicamente en sospecha.

Siguiente acción raíz: correr100/102 con arnés propio y corregir fallos atribuibles; integrar101precios y105cotizaciones con registros/configuración y nuevas rutas de captura, sin tocar consumidores activosP6. No disponible para relevo; tres constructores y coordinador siguen activos en superficies separadas.


## Estado vigente después de integración API y adjuntos · 2026-10-11

Objetivo activo: construir la SPEC completa en este worktree, sin integrar ni modificar el trabajo de performance. No disponible para relevo mientras siguen coordinador y agentes. Ruta, rama y base continúan /Users/dav/Documents/APPS IA/inovatech-captura, feat/captura-f1-validacion,4a4e4b9233ff5e6dc7406c0542daf59450083f2a; todos los cambios propios siguen sin commit y el índice se conserva. El alcance inicial V-030 se conserva arriba como antecedente; no limita la autorización posterior.

Integración real disponible: modelos097–107 (096 pertenece a performance; textos104), APIs nuevas para borrador nativo/actualización/consulta/envío/descarte/restauración, precios por clave, cotizaciones versionadas, calendario, mensajes y enlaces de escaneo. Editor en /captura/ordenes y /captura/ordenes/:id, con puerta OIDC y renovación existentes. No se declara módulo completo: faltan las integraciones, acciones y criterios descritos abajo.

Evidencia fresca en la carpeta propia inovatech-captura-evidencia:
- actores-catalogo-a5.log:17/17 aprobadas.
- api-completo-a10.log:30/30 aprobadas,0fallidas/canceladas/omitidas; incluye cuatro pruebas de API nativa,8chat,5escaneo,6precios,7registrocotización/autoridad.
- adjuntos-fotos-a11.log:12/12 aprobadas,0fallidas/canceladas/omitidas;5API,4reglas de clasificación y3fotos nativas. Se aplica orientación EXIF antes de eliminar metadatos, sin guardar original. Sharp0.35.5 exacta en API/lock, libvips8.18.7; instalación local ignore-scripts, sin servicios externos.
- privacidad-red-a13.log:4/5 aprobadas,1fallo material por acceso a borrador ajeno desde GET/orders/:id heredado.
- precio-conservado-red-a12.log:25/27 aprobadas,2fallos materiales por recotización indebida del precio inactivo.
- privacidad-finanzas-green-a14.log:32/32 aprobadas,0fallidas/canceladas/omitidas:5API nativa/privacidad+27financieras. Filtro de privacidad anterior a paginación y protección de detalle; precio inactivo conservado explícitamente sin reaplicar segmento ni cambiar su origen especial.
- ciclo y calendario:4/4 y6/6 aprobadas en modelos-green-a7.log, junto8/8odontograma; la corrida conjuntaa7 tuvo46/56 aprobadas y10fallos posteriormente corregidos. No presentar a7 como completamente verde.
- Pruebas puras editor6/6 con Node22.23.3 tras adaptación de payload; evidencia en salida de herramienta. No sustituyen navegador.

Todas las bases de esas corridas fueron eliminadas por el arnés. Solo Compose inovatech-captura-20261011, pg55467/OIDC58097 y temporales propios; navegador3028/API3128 cuando se ejecuta. Browser-nativo-a15 está en verificación: no declararlo aprobado hasta examinar salida y conservación SQL. No hay build/lint/suite global frescos posteriores a todos estos cambios.

Cambios relevantes propios: core commands/comun ofrece callback record después de autorización y antes de reservar INSERToperations; no se ampliaron privilegios UPDATE de metadatos. Hook de API nativa sólo cubre sus rutas exactas, no chat/escaneo. Configuración nueva en ajustes/captura.js sin defaults de negocio. Legacy configuración/precios queda limitada a price_key='unico', para evitar actualizaciones indiscriminadas de todas las claves nuevas. Las fuentes previas de puesta a punto se preservan.

Coordinación vigente: performance P6 /private/tmp/inovatech-p6-worktree, feat/concurrencia-20-identidades; última lectura observó inventarios/diferencias.js modificado. Sus ámbitos previamente registrados siguen reservados aunque no tengan diff local. No se copiaron ni integraron commits/cambios de P6. Posibles coincidencias futuras de productores de demanda/producción/lecturas se concilian documentalmente antes de integrar; nunca se opera su base/procesos.

Propietarios actuales: raíz integración, editor/API nativa congelada, motorfinanciero yprivacidad, documentación; conciliar_f1_f2 prepara108elementos/109pruebas sólo en staging; conciliar_f3_f5 dejó builder105 ampliado ytests en staging para integración; conciliar_f6_f10 prepara panelesweb de archivos/chat en staging,106/107 congelados integrados. Ninguno ejecuta suitesDB en paralelo. Scripts staging no son fuente activa ni evidencia funcional.

Siguiente acción concreta de raíz: completar navegador nativo a15; integrar builder105 congelado y comprobar lectura/guardado real; después incorporar108/109 con sus seams en el mismo comando y sus pruebas. Completar UI de cotización/archivos/chat y fases pendientes de casos, duplicados, archivo por persona, cancelación/repetición, producción/cobranza, ayuda y exportaciones. Paridad70casos/44sondas y verificación global pendientes. Exocad necesita prueba externa de apertura; no inventar aprobación. Reparto del cupo parcial de ganchos entre conceptos con precios diferentes no definido explícitamente: consultar identidad/orden confirmado en diseño y no elegir optimización comercial arbitraria.


## Navegador nativo comprobado · a17

Recorrido real OIDC/API/PostgreSQL: browser-nativo-a17.log,1 aprobada,0 fallidas/omitidas, salida0; creación privada sin folio, recarga, cantidades clínica/producción separadas, actualización conservando UUID, instrucciones vacías explícitas y envío con un único evento, sin demanda. Screenshot editor-nativo.png en evidencia propia. Corridas a15/a16 fallaron por selectores y fixture del test, conservadas como evidencia; a17 corrige identificación por contexto real de la semilla. El arnés eliminó su base y detuvo sus procesos. No acredita los paneles aún no integrados ni toda la SPEC.

Siguiente acción actual: integrar registro105 ampliado y comprobar9tests de registro+27motor; después108/109 y elementos/plan atómicos. Nuevos elementos modificarán los requisitos de envío: mantener R133 y actualizar fixtures con elementos o escaneo explícitos. Root integra; agentes sólo staging para UI elementos y modelos110casos/111comercial. Performance avanzó a c3b9e257 en su rama propia; no se incorporó. Implementación activa, relevo no disponible.


## Integración activa a32 · revisión y duplicados

Estado vigente: implementación activa, no disponible para relevo. Última evidencia focal a31:32/32 verdes; navegador paneles a24:1/1. Modelos097–112 y paneles están integrados;113 revisión/aceptación y detector duplicados se incorporan en este avance, aún sin acreditar sus pruebas. Cada fuente sigue sin commit en feat/captura-f1-validacion, base4a4e4b9. Próximo paso: ejecutar pruebas113 y envío/duplicados con arnés propio y corregir fallos atribuibles; después integrar114 repetición y115 cancelación. No declarar cerrado ningún CA por número de pruebas.

Vista sintética activa: http://127.0.0.1:3029/captura/ordenes; API3129, base propia innovatech_erp_local_test_cap_vista_20261011, sesión de proceso93391, helper /private/tmp/captura-vista.mjs. Mantenerla separada de pruebas3028/3128; su API refleja las fuentes al arranque y su esquema termina112. No tocar datos reales.

Performance P6 conserva /private/tmp/inovatech-p6-worktree, rama feat/concurrencia-20-identidades, HEADc3b9e257. Sus ámbitos siguen reservados. Conflicto numérico observado: P6 añadió098_mediciones_flujo_produccion.sql y captura ya tiene098 catálogo. Conciliar numeración antes de integrar ramas; no se integra ni modifica P6.


## Estado vigente a39 · ciclo integrado y paridad nueva

Modelos097–116 integrados sin commits. a39:77 pruebas,69 aprobadas,8 fallidas,0canceladas/omitidas; todos los fallos están en binding de casos/sondas financieras por anotación incluida sin work_line_key. No cambiar esperados para resolverlo. El ciclo focal pasó: envío concurrente dos actores200/409+replay/privacidad, edición atómica plan, publicar/convertir presupuesto sin cambios, aceptar sincargo/freeze, primera incorporación real con cargo único/freeze/UP y repetición con precio actual, cancelación antesUP/descancelación/historia. No prueba módulo completo ni cancelación con producción ni cada CA. Evidencia ciclo-paridad-a39.log, base propia eliminada. Paridad parcial nueva:28 casos+10sondas preparados,30/38aprobados en a39; faltan42 casos/34sondas y recorrido builder105/API. Corrección binding aplicadaa40, verde pendiente.

Próximo: correr a40 focal financiero; build/lint/unit actuales; integrar117 aprobación clínica desde staging congelado cuando constructor finalice, añadir paneles estado/incorporación y terminar cambios presupuestos. Estado IMPLEMENTACIÓN ACTIVA, no relevo. PerformanceP6 intacto y sus archivos reservados. Vista3029 sigue con base112 y API del arranque; su navegador puede recibir cambios de frontend víaVite, no demuestra disponibilidad de las APIs posteriores. Actualizar vista propia al cerrar tramo sin tocar performance.


## Integración activa a47 · estado, recuperación y paridad financiera

Estado vigente: implementación activa, NO disponible para relevo; la autorización sigue cubriendo la SPEC completa, sin commits/push/integración/despliegue/datos reales. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`. Cambios propios continúan sin commit y el índice no se utiliza.

Se integraron metadatos de acciones de estado y panel para cancelación/correcciones/incorporación. Los POST mantienen autoridad de servidor y validación completa; las capacidades GET no autorizan por sí mismas. Paneles de revisión, presupuesto y estado conservan el intento incierto, y diferencian acción confirmada de lectura fallida: recuperación sólo GET, sin repetir automáticamente el POST. La prueba de navegador de esta recuperación está en ejecución a47; NO declararla aprobada todavía.

Evidencia nueva: `inovatech-captura-evidencia/build-a42.log`, `lint-a42.log`: salida0; `unit-a42.log`:296/296 aprobadas,0 fallidas/canceladas/omitidas. Después se modificaron los controles de recuperación; nueva comprobación a47 en ejecución. `paridad-estado-a46.log`:99/99 aprobadas,0 fallidas/canceladas/omitidas, base propia eliminada. Comprende70 casos FINANCIEROS,27 sondas FINANCIERAS y2 metadatos de estado; no acredita70 capturas clínicas API ni44 sondas completas. CAS050 incluido de precio0 yCAS065 clasificación financiera se corrigieron según catálogo original, sin modificar resultados esperados. Los motivos ausentes de cuatro entradas se rotulan sintéticos sólo para ese cálculo. Las17 sondas restantes requieren estado/configuración/clínica; no simularlas como cobertura monetaria.

Fallos preservados: a42/a43 detuvieron antes de crear base por PATH incompleto (el arnés ejecuta Docker, no psql anfitrión); a44:97/99 con2 fallos de binding corregidos ena46. Cada log anterior permanece. Todos los recursos de prueba son Compose `inovatech-captura-20261011`,pg55467/OIDC58097,web3028/API3128; vista3029/API3129 sigue separada y conserva limitación de esquema/API al arranque112.

Performance permanece activa e intacta: P6HEAD `7cc2d0ee25a6f83fc2967d4c27bf660590081e2f`; lectura reciente muestra cambios en `dominio/salud-cache.js`, `test-erp/lectura-cache.test.js`, `dev/erp/volumen/api-concurrente.mjs`. No se copian ni modifican. Numeración actual P6:096_marcas_lecturas_temporales.sql y097_consultas_consumo_up.sql; captura097 colisiona al futuro integrar, no098 (el experimento098 de performance fue retirado). Conciliar antes de cualquier integración; ninguna integración autorizada aquí.

Coordinación concreta solicitada: cuatro consumidores reservados P6 necesitan excluir privados/presupuestos/espera clínica antes de paginar/contar: `modulos/tablero-ordenes.js`, `modulos/produccion.js`, `dominio/tablero-produccion.js`, `dominio/inteligencia.js`. Parches y hashes preparados en `/private/tmp/captura-privacidad-consumidores-stage`; NO aplicados, NO protección efectiva acreditada. Esperar asignación de archivos o incorporación por performance; continuar tareas independientes. No afirmar que privacidad integral ya cierra.

Siguiente acción: terminar prueba navegador a47 y corregir fallos atribuibles; integrar117 desde staging protegido por hashes y ejecutar approval real; después118 conversión con cambios. Tres agentes sólo preparan staging:117 privacidad/seams,118 referencia opaca/conversión,116 parcial/atomicidad y115 compensaciones. Raíz es la única escritora del worktree activo. Recuperar estado no autoriza convertir una revisión en implementación fuera de su petición.


## Estado vigente a60 · aprobación, conversión y documentos

IMPLEMENTACIÓN ACTIVA, no disponible para relevo. Worktree persistente `/Users/dav/Documents/APPS IA/inovatech-captura`, rama feat/captura-f1-validacion, base4a4e4b9233ff5e6dc7406c0542daf59450083f2a. Usuario reiteró autorización para todos comandos necesarios dentro alcance SPEC; sin commits, push, integración, despliegues ni datos reales. Raíz única escritora activa; agentes staging independientes.

117 aprobación clínica y118 referencias opacas conversión están integrados. a54 navegador recuperación1/1: POSTcancelación confirmado yGETfallido conserva una acción, recuperación únicamenteGET. a55 aprobación/incorporación8/8: espera privada antes duplicados, decisiónP14sincreate/economy, rechazo/replay/reenvío/aprobación real; incorporación parcial congela todos trabajos/cargo único, cero sincargo artificial, rollbackinyectado despuésfreeze/cargo antesUP, compensacionesreabrir/anular devolución. a56 conversión10/10: preview revierte propuesta, referencia sesiónactorcontext, precio cambiado rechaza atómicamente, nuevoacuerdo portal persiste cuota exacta; staff sinreferencia/importes invalidacotización vigente preservandohistórico. Bases propias eliminadas.

Build/lint/unit a58: salidas0,306/306 aprobadas,0fallidas/canceladas/omitidas; anteriores296 eran a47. a59 repetición8/8API+puras,0fail/skip/cancel, base propia eliminada. Panel114 integrado ydentista elegido actual (no exige originalvigente), nueva corrección requiere prueba explícita dentista sustituto aún pendiente. 121 impresión integrada en este avance: revisión sintaxis/lectura, NO API/navegador acreditado todavía. Guías/odontograma SVG/caso y clínica, ledger inmutable; no acreditan impresión física ni apertura DentalDB.

EXO-FMT localizado ahora en evidencia documental histórica LABDEN (solo lectura): git show22764fe:ops/research/exocad/DENTALPROJECT-FORMAT.md yREADME; no muestras/código/dumps. DiseñoDentalDB3.3 confirmado documentalmente; XML generado por esteERP aún no abierto DentalDB, WorkParams y materialmapping requierenconfiguración confirmada. No copiar implementación LABDEN.

Performance P6 y sus tres diffs previamente registrados intactos; cuatro consumidores siguen reservados y coordinación pendiente. No se infiere libertad porque estén limpios. No privacidad integral acreditada. Vista3029/API3129 aún arranque112; actualizar únicamente vista sintética propia cuando estable, no tocarperformance.

Siguiente acción raíz: verificar121 con arnés aislado, integrar120solicitudes/119retiro/122edición con callbacks reales124aceptación/avisos y123cotización; no usar callbacks ficticios ni afirmar CAcerrados por número tests. Agentes123pedidoportal,124actualizaciónaceptación,ayuda CA227/228 sólo staging. Después privacidadcoordinada,restoSPEC yverificación global.


## Estado vigente a70 · portal, concurrencia y solicitudes

Implementación ACTIVA; no disponible para relevo. Todos cambios continúan sin commit en worktree persistente/rama/base previos. Autorización reiterada de comandos dentroSPEC, sinpublish/commit/integración/P6. Tres agentes staging: validaciónRR/precios123, separación financiera125,17sondas clínicas.

Evidencia fresca: cambios-portal-a64:11/17aprobadas,6fallidas,0skip/cancel. Portal1235/5 (inclenvío real con precio cambiado/rechazo atómico/renovación server/acceptedprice/replay), impresión1213/3 yguardas1222/2 verdes; fallos120aliasSQL ambiguo,119fixturemotivos ypureimport. Cambios-a66:8/11aprobadas,3fallidas únicamente fixture119. Retiro-a67:3/3APIverde después atributos válidos porcatálogo, preservaversiones/historia/CAS/replay y último protegido. No accepted119completo.

Duplicados-a68:5/6verde,1fallo realconcurrencia200/200 porsnapshotRR tomadoantesesperaradvisory. Corregido126witness technical privado (sin grantsdetabla alruntime) tocado bajo misma claveadvisory: snapshotstale provoca40001 y runnerexistente revierte intento entero/reabre. Duplicados-a69:6/6verde,2actoresreales200/409/replay/auditoría/privacidadfueraalcance +mensajesV220221222. No extrapolar a toda concurrencia/precios hasta pruebas nuevas.

Build/lint/unit-a69:salidas0. Unit-a65antes315/317 porimportpuro ylistaexplícita nuevosavisos; ambas causas corregidas sin rebajarasserts. Ayuda actual25guías37anclas converificador buildtodoscomponentes; consulta sólo bundlelocal, noERP/nored. UI123/118 costo explícito yreferencia exacta, conversiónpropuestareal integrada; NO browsernuevo acreditado aún. Portal conserva recepción servidor enconversión si echoexacto, no permite fijarlacambiada; caso noNULL requiere prueba nueva.

120solicitudcrear/retiro/rechazo/historia probadoa66; aplicación aúnnocallbackreal. 119UI/metadata y120UI se integran eneste avance, NO probadoAPI/navegadorhasta ejecutar. 124actualizaciónaceptación+avisos congelado pendiente integración/adapter quotes ysolicitudcontrolada.125staging separación workrevision/financialpendiente.

Performance P6 conservaHEAD7cc2d0ee y ahoraobservadocuarto diff `production-board-v2/docs/ERP-ESCALA-IMPLEMENTACION.md` ademássalud-cache/test/volumen anteriores. Cuatro consumidores reservados siguen sinaplicar, falta coordinaciónpropiedad previamente solicitada; no inferirpermiso ni tocarpor estar limpios. Vista3029APIarranque112 limitada hasta renovación propia.

Siguiente raíz:124callbacks reales e integración119120122,UI pruebasactuales,17sondasclínicasfaltantes yresto244CAcon evidencia porcláusula; completarpresupuestoedición,noUPpartialworkcancel niEXOCADapruebasinventadas. Defectos funcionales se corrigen contraSPEC, no bajando oráculos.


## Estado vigente a78 · separación financiera, deducciones y solicitudes

IMPLEMENTACIÓN ACTIVA, no disponible para relevo. Worktree/rama/base y límites permanecen: captura aislada, sin commit/push/integración/despliegue/datos reales; performance intacta. Raíz escribe activos y agentes sólo staging delimitado.

Evidencia nueva: revision-financiera-a73.log 8/8 aprobadas; preserva cotización histórica exacta cuando edición no cambia entradas de precio, aceptación/incorporación reales sin recálculo extra; cambio cotizable sí recotiza. rr-a74.log 3/5 y rr-a75.log 7/10: fallos preservados de fixtures/barreras y registro contractual de solicitudes. Correcciones probadas en clinica-a77.log:14/14 aprobadas,0 fallidas/canceladas/omitidas; diez sondas clínicas API S04/S15/S16/S19/S24/S25/S29/S34/S35/S36, una prueba RR precio nuevo y tres solicitudes. Cada base propia fue eliminada. Las cinco RR individuales tienen verdes frescos repartidos a75/a77, no afirmar suite conjunta completa aún.

Deducción removible ahora se calcula en servidor con catálogo/celdas versionadas antes de comparación/persistencia, sin confiar en campos derivados de navegador. Guarda no admitida responde ARCADA_NO_ADMITIDA; cantidad numérica inválida llega a validación semántica CANTIDAD_INVALIDA, manteniendo bloqueo. No acredita presentación de todos avisos ni toda paridad clínica.

Aplicación120 enlaza propuesta inmutable→marcador124 autorizado→edición122 real→nueva aceptación y aviso en la misma transacción. Integrado documental/código; prueba positiva CA174 preparada en este avance, NO aprobada todavía. Solicitud sin propuesta permanece pendiente; cambios en producción siguen cerrados hasta adapter real. No se fingen unidades/grants ni se borra historia.

Siguiente acción: ejecutar prueba positiva CA174 y corregir fallos; completar UI119/122 y portal127/reenvío con referencia de propuesta actual; ejecutar navegador123/118 preparado. Cuatro consumidores P6 siguen reservados y parches privacidad no aplicados hasta coordinación; colisión097 al integrar futura pendiente. Vista3029 conserva limitación de API/esquema al arranque112 hasta actualización propia. No sustituir revisión por implementación al recuperar este estado.


## Estado vigente a91 · navegador real y edición monetaria

IMPLEMENTACIÓN ACTIVA, no disponible para relevo. Rama/worktree/base/límites previos siguen vigentes; índice vacío, no commits ni integración. Performance P6 permanece con sus cuatro cambios documentados, sin modificaciones por captura. La coordinación de cuatro consumidores reservados aún no se resolvió; no afirmar privacidad integral.

solicitud-a78 falló por referencia SQL a propiedad derivada inexistente capture_all_customers. Corregida a79 con campo real capture_duty: solicitud-a79 3/3 verdes, incluida CA174 propuesta portal→marcador→edición real→nueva aceptación enlazada y replay único, sin cargo/UP. portal-a80 3/5 por revoked_at inexistente; corregido NOT revoked. portal-a81 5/5 verdes: dos edición portal127 y sondas S22/S23/S30 circuito real. browser-a88 4/5 verdes: urgencia128 y reenvío devuelta2/2, reporte autorizado2/2; navegador falló comparación recepción ISO equivalente.

Corrección recepción compara instante exacto, no formato textual: no habilita fijar/cambiar recepción. Browser-a89 encontró pérdida de panel al convertir confirmado y GETfallido; corregido reteniendo estado mientras conversión está pendiente. browser-a90 1/1 real aprobado: OIDC123 costo/checkbox/guardado/rechazo precio/renovación/envío; 118cantidad2 con recepción noNULL y referencia económica, POSTconfirmado+GETfallido+recuperación sóloGET; personal clínico sin importes. Capturas en browser-a90/<UUID> bajo evidencia. Cada base propia eliminada.

128 conserva %laboratorio real en work_admin y representación portal sin recargo; witness source_urgency_pct interno noDTO, cotización portal urgente incompleta exige cotización LABcompleta antes113/116. Pruebas2/2 ena88, no regla ni importe fábrica. UI119 compromisos explícitos,122portal yLABaceptada, GETreporte clínico y navegación repetición integrados; prueba119/122navegador todavía pendiente. Build/lint/unit-a88:build0, lint1 por hook complexdep, unit350/352 (importfixture ylistaavisos); corregidosa89, verde global aúnpendiente.

En esteavance se integra adaptador115 cancelaciónproducción/finanzas actual, con bloqueoenvíos antesorden en solicitud120. Sin editarP6; no comportamiento conUP acreditado hasta prueba real. Longitud motivo heredada400 pendientecontraSPEC500, no truncar. Próximo: comprobar119/122UI, pruebas cancelaciónintegrada,130contratosclínicos,110casos/archivo, R219errores/motivos ycontinuar244CAcon evidencia porcláusula. No declarar SPECcompleta por número de pruebas.


## Estado vigente a100 · cancelación, casos y edición aceptada

IMPLEMENTACIÓN ACTIVA DE LA SPEC COMPLETA, no disponible para relevo. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, base4a4e4b9233ff5e6dc7406c0542daf59450083f2a. Cambios propios sin commit, índice vacío. Se mantiene autorización de todos los comandos necesarios y agentes dentro de SPEC, sin commit/push/merge/despliegue/datos reales. Raíz única escritora activa, agentes staging; nunca ejecutar sus candidatos completos encima de fuentes concurrentes.

Nuevas verificaciones: clinica-a95 6/7 (cuatro contratos S14/S17/S26/S33 + dos casos/filtros verdes; navegador faltaba motivos manuales de fecha). edicion-a96 7/7 verdes: solicitud120/aceptación124 y navegador119restauración→122edición aceptada con compromisos explícitos todos trabajos y cotización nueva real; ceroUP/cargos. cancelacion-a93 2/6, a94 4/6, a97 0/5, a98 6/7: fallos preservados de guardas frozen/history, fixturepolítica, variablePLpg ambiguar, columna vínculo duplicada y selectorUI. Corregidos sin rebajaroráculos:129permite sólo cancelación autorizada despejarimporte conservandofreeze/cotización histórica;133usa columna EXISTENTE120 change_request_id, no duplicación; actor/contexto/op/request/cancelpermission/sourceCAS validados. cancelacion-a99 7/7 verdes: cinco cancelacionesAPI nativas conUP/cargo real/rollback/Terminada/bulto sellado/solicitudclínica ydos131avisos/revocaciónconteo/marcado. Cada base propia eliminada.

Build/lint/unit-a98: build0,lint0,unit367/368; un fallo de lector de catálogo por emisión dinámica131. Se cerró tipo con ternaria explícita del catálogo, sin cambiarprueba ni audiencia. Prueba focal tests/avisos-catalogo.test.mjs exit0, logtemporal `/private/tmp/captura-avisos-unit-a99.log`; verdeunitglobalposterior pendiente. Browser-a90 ya1/1 portal123/118precio/referencia/conversión/recepción/recoveryGET, conservado.

130 contratos tipados yavisos reales implementados; total/subtipo comercial sigueconcepto libre, comportamiento clínico configurable sinvalor fábrica. 110casos/archivo/filtroactiva/archivada/descartada/todas aplicadosantespaginación, sinP6; dosAPIverdesena95. 131notificaciones vinculadas alcontextooriginal y revalidación anteslista/conteo/marcado; prueba revocar y restaurargrant confirma nolecturafalsa. 132R219motivos/reporte versionado y134plan de pruebas pública pendientes integración/verificación, no declararlos completados. UI130payloadmotivos aúnnointegrado hasta132schemareal; editorconfigurablemontaje preparado.

DEC88: SPEC6607–6618 exige mantener esquema2 hasta acordar contrato Inventarios. No activar esquema3 ni inferir consumo físico del precio/inclusión. Kernel de componentes sólo preparado en staging, no instalado: cantidades físicas por componente y compatibilidad de consumidor/proyección requieren acuerdo Inventarios. Distinguir esta dependencia explícita de código obligatorio confirmado. Motivos cancelación500 versus motorcompartido400+prefijos también requiere seam coordinado; no truncar ni afirmar soporte500.

PerformanceP6 `/private/tmp/inovatech-p6-worktree`, rama feat/concurrencia-20-identidades, HEAD7cc2d0ee25a6f83fc2967d4c27bf660590081e2f y cuatro diffs salud-cache/lectura-cache/api-concurrente/ERP-ESCALA-IMPLEMENTACION se preservan. Los cuatro consumidores privacidad reservados siguen sin aplicar hasta coordinación. Colisión de migración097 sólo al futuro integrar, sin autorización de integración. Vista propia3029/API3129 conserva API/esquema112 hasta renovación propia; no confundir hotreloadfrontend con APIs disponibles.

Siguiente acción acotada: integrar132R219+UI130 conhashes y probar resultados/replay/motivos; integrar134plan pública y pruebas; verificar completitud244CA porcláusula con evidencia, no porcentajes ni cierre por conteos. Después actualizar vista sintética propia y comprobacionesglobales al cerrar código. La revisión no debe tomar estas acciones como encargo nuevo automático.


## Estado vigente a111 · avisos con motivo, plan público y retiro parcial

IMPLEMENTACIÓN ACTIVA de SPEC completa, no disponible para relevo. Worktree persistente `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`; índice vacío, cambios propios sin commit. Autorización persistente todos comandos necesarios/agentes dentroSPEC; sin commits/push/merge/despliegues/datos reales. Raíz única integradora/escritora, agentes trabajan staging. Performance no tocado.

132 R219: motivos explícitos V107/108/109 por trabajo/línea/diente, rechazo422 lista completa/subcódigo, reportes históricos de solo alta conautor/contexto/op/revisión; retorno/replay cerrado. 134 CA137: edición pública agrega/cancela únicamente pruebas creadas conadapter109 real en mismaTX; prueba enviada conserva evidencia, errores revierten todo, solicitud120/124 funciona sin simular borrador. `motivos-plan-a102.log`:7/7 aprobadas,0fallidas/canceladas/omitidas, base propia eliminada.

130 UI tipo elegido/payloadmotivos/configmodo removible integrado. a105 build0lint0unit375/380: fixtureUI omitía elección de tipo; corregida conformeSPEC y agregada aserción de incompatibilidad, sin debilitar oráculos. Rutas import de pruebas nuevas corregidas; focal-a10613/13. `build/lint/unit-a108.log`:build0lint0unit381/381. `browser-a108.log`:0/2 por validador local no reconocer selected_type, descubierto y corregidoa109; no atribuir verdebrowser a estadoactual hasta rerun. Validador compartido reconoce y comprueba tipo; helpermotivosV108 usa papel verdadero diente_repuesto.

135 retiro parcial después primeraUP integrado: conserva quote/importe/cargo congelados y cobertura aceptada vigente. a1047/8 (fixture catálogo112 exigía atributo exige_orden_relacionada); fixture corregida sin schema/grants debilitados. `regresion-a107.log`:17/17 aprobadas,0fallidas/canceladas/omitidas:135 +127/123/118 +120/124; base aislada eliminada. Retiro con reservas no canceladas sigue pendiente adaptor granular Inventarios, falla explícita y no toca vecinos.

V020/posición integradoa109: edición pública sin cambios422 SIN_CAMBIOS revierte mismaTX; plan-only/reenvío siguen acciones reales; nuevos position=max de todosworks incluidos retirados. ImpresiónR190/ayuda: describe cotización guardada/autoridad actual/sinvalidezfiscal, no promete sinprecios en documento-clínica ni acredita impresiónfísica. PruebasAPI/noop/plan/browser a110 en ejecución alguardar; focal-a110 exit0.

Coordinación: P6 worktree `/private/tmp/inovatech-p6-worktree` HEAD093ba69d95c6e54775297b619580fcc70f5a0cbe ahora clean, no inferir liberación de propiedad. Geometría nuevo `/private/tmp/inovatech-geometria-worktree` HEAD4c491a88b6df8c7dcdf035990945644a06553b4b y testproduccion-conteos-elegibles sinversionar se preservan. Los cuatro consumidores privados tablero-ordenes/produccion/tablero-produccion/inteligencia siguen preparados sin aplicar hasta coordinación; P6scope completo yseamsmotivo500/granularcancelación no asumirliberados. No fusionar ni traer cambios ajenos. Migración097 colisión futura integración persiste, nointegraciónautorizada.

Siguiente acción concreta: finalizar a110 y corregir fallos atribuibles; integrar exportador exocad139 cuando listo y nueva aceptación de trabajos añadidos122/124; ampliar paridadclínicaAPI CA000 con referencias porcaso, conciliar244CA sin porcentajes/cierreporconteo. Agentes activos para esas tres superficies; raíz guarda continuidad antescualquierrelevo. DEC88 mantiene esquema2 hasta acuerdoInventarios; noactivar3. Vista3029/API3129 sigue esquema112 hasta refresh propio seguro, no confundir frontendhotreload conendpointactual. Puertos pruebas3028/3128/PG55467/OIDC58097 Composeinovatech-captura-20261011 exclusivos; no usar55465/58092/55451 ajenos.


## Estado vigente a135 · paridad clínica, validación y cancelación

IMPLEMENTACIÓN ACTIVA de la SPEC completa; no disponible para relevo mientras raíz integra. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`; índice vacío, cambios propios sin commit. Se conservan los demás worktrees. P6 `/private/tmp/inovatech-p6-worktree` en `feat/concurrencia-20-identidades`, HEAD `bb489287b06b971f5bd64427afd9e99fda60a518` al verificar worktree; cuatro consumidores privados siguen reservados. Nada se integró en dev ni main.

Avances integrados: 132 motivos/reportes; 134 plan público; 130 declaraciones/UI; 135 retiro parcial congelado; V020/posición; 122 compromisos de trabajos nuevos; 136 avisos e historia aprobación clínica; 137 guías y tonos sin valores de fábrica; 139 exocad con pendiente de DentalDB real; CA218 validación agrupada tras autoridad; CA020 cotización ligada a rol/contexto actual; cancelación nativa 500 íntegra en ledger y referencia a vecinos >400; matriz CA000 clínica API 70 casos/79 trabajos; documento clínico estado por UP real a135, aún sin prueba API. Archivos nuevos y cambios de fuentes permanecen sin commit. La prueba exocad browser a135 está ejecutándose; no declarar verde todavía.

Evidencia aislada: `integracion-a130.log` 9/9, 0 fallidas/omitidas/canceladas (CA218, CA020, cancelación 500); prueba pura motivo 3/3. `paridad70-a132.log` 71/71, 0 fallidas/omitidas/canceladas: 63 comparaciones API guardado/grafo/cotización/envío y siete rechazos por fuente clínica incompleta sin inferir datos. Bases propias `cap_a130` y `cap_paridad70_a132` eliminadas por arnés. `exocad-browser-a133.log` 0/1 por fixture Origin/CSRF omitido; cliente de prueba corregido, repetición a135 pendiente. Versiones anteriores `build/lint/unit-a125.log` sólo acreditan código anterior; reejecutar global al cerrar integración actual.

Pendientes concretos: completar aviso real de cancelación R193 (staging agente migración 141 y prueba privacidad); integrar material de diente repuesto R72 (staging agente migración 140); ejecutar documento impreso estado aceptada/en producción/terminada y navegador exocad; resolver fallos atribuibles; después build, lint, unit, regresión API y diff check. Por propiedad P6, consumidores `apps/api/src/modulos/{tablero-ordenes,produccion}.js` y `apps/api/src/dominio/{tablero-produccion,inteligencia}.js` continúan sin tocar; permisos efectivos de integración transversal no certificados. Cancelación granular de un trabajo con UP necesita coordinación P6/Inventarios. Los siete casos CA000 con datos fuente faltantes no acreditan su total/resultado final. Pilotos DentalDB reales, DEC88 esquema3 e integración Git quedan fuera de esta prueba y requieren decisiones/coordinación existentes; no inventar evidencias.

Siguiente acción autorizada: finalizar a135 navegador; probar estado impreso API en arnés propio; integrar 140/141 con hashes, probar y corregir; actualizar aquí resultados antes de relevo. Autoridad persistente: implementación/pruebas sintéticas de captura y agentes en staging, sin commits/push/merge/despliegues/datos reales.


## Estado vigente a157 · duplicación y verificación estructural

IMPLEMENTACIÓN ACTIVA de la SPEC completa; no disponible para relevo mientras raíz y agentes trabajan. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`, índice vacío y todos los cambios propios sin commit. P6 conserva worktree y rama separados; sus cuatro consumidores siguen reservados, incluso si su árbol aparece limpio. No copiar, editar ni integrar P6; sin datos reales, push, despliegues ni infraestructura ajena.

Desde a135 se integraron y comprobaron R193 aviso de cancelación dirigido con motivo íntegro, R72/R76 material de diente repuesto con migración140, migración141 avisos, GET119 trabajos de borrador, y CA212b duplicación API/editor. Evidencia aislada: exocad-browser-a135 1/1; estado-impreso-a136 2/2; aviso-cancelacion-a140 8/8; material-reposicion-a142 2/2 y puras2/2; duplicacion-material-a147 7/7 y pura1/1; aislamiento-a149 15/15; trabajos-ui-a151 3/3; duplicacion-browser-a155 1/1 (fuente aceptada readonly, precarga y creación sólo al guardar). Cada base de esas corridas fue eliminada por el arnés. La prueba browser a153 falló por respuesta de fecha omitida en fixture y a154 por comparar representación del odontograma con campos nullable normalizados; a155 corrige ambas sin cambiar producto. Esta prueba browser todavía no acredita fuente entregada, portal ni todo CA212b.

Build/lint/unit-a152: salidas0, 407/407 unitarias, 0 fallidas/canceladas/omitidas. Instalacion-a156: base nueva, todas migraciones y `npm run instalar` sin datos de ejemplo, salida0 y eliminación de base propia. Db-aislamiento-a157: clúster Docker `inovatech-captura-aislado-a157` con 37/37 privilegios, 4/4 instalación y 30/30 migrador, salida0, 0 fallidas/canceladas/omitidas; Docker retiró sólo ese clúster. Evidencia en `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/` con los nombres indicados.

La suite API completa a143 fue interrumpida después de 871 pruebas y 84 fallos: NO es un resultado final. Reveló fixtures compartidos que borraban grants, dependían de contadores globales y dejaban una reserva sintética sin demanda; los dos primeros se corrigieron y comprobaron conjuntamente en aislamiento-a149. Un agente prepara en staging la reserva legítima y aislamiento de configuración, sin tocar auditoría ni P6. La base propia `cap_full_a143` quedó marcada `entorno-prueba`; el próximo arnés con el mismo caso puede recrearla limpiamente, sin tocar bases ajenas. No repetir la suite hasta integrar y probar las correcciones de fixtures. También quedan por clasificar fallos de catálogo/duplicados/urgencia de fixtures compartidos. Ninguna de esas salidas acredita falla del producto sin reproducción focal.

Pendientes de SPEC no certificados: siete casos CA000 sin fuente clínica suficiente; CA212b portal, entregada y bloqueo V224 en navegador; apertura DentalDB/WorkParams con instalación real; DEC88 esquema3 acordado con Inventarios; cancelación granular con UP y consumidores P6 reservados. El inventario por criterio en `CONCILIACION-CAPTURA-ORDEN.md` sigue histórico y no debe usarse como certificado de 244 criterios cerrados. No inventar reglas de negocio ni afirmar paridad total.

Siguiente acción concreta: integrar fixture de reserva con demanda real tras revisar diff/hash, ejecutar pruebas focales de contaminación y repetir suite API completa en `cap_full_a143` con arnés aislado. Continuar casos CA212b y brechas independientes identificadas por agentes; después actualizar conciliación y verificación global conforme a las fuentes finales. Raíz única integradora; agentes sólo staging, ningún relevo mientras haya ediciones. No realizar commit, push, merge ni despliegue.


## Estado vigente a178 · estados, navegación y FK de sesión

IMPLEMENTACIÓN ACTIVA de la SPEC completa. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`; índice vacío, cambios propios sin commit. `dev` avanzó independientemente a `626a2ca6702203cf4f7bcbbaf363cd1ad6db55c2`; no se integró. P6 continúa separado en `/private/tmp/inovatech-p6-worktree`, rama `feat/concurrencia-20-identidades`, HEAD `bb489287b06b971f5bd64427afd9e99fda60a518`, con cuatro consumidores reservados. No editar/traer su trabajo. Raíz única integradora; agentes preparan staging en `/private/tmp`; sin relevo mientras se edita.

Desde a157: browser de duplicación V224/R225 pasó 1/1; reserva legítima de cancelación 9/9; fixtures catálogo/urgencia 22/22; duplicación restante 5/5; configuración seleccionada 26/26. La API monolítica `api-completa-a169.log` terminó 1309/1377, 68 fallidas, 0 omitidas/canceladas. No acredita una regresión única: comparte base entre archivos; hay hooks de dentista incompatible, settings globales y versiones históricas inmutables, además de casos reales por clasificar. Restaurar vínculo activo en fixture de duplicados no basta porque órdenes sintéticas persistentes contaminan pruebas heredadas: `cap_cross_a173` 15/19. `consultas-produccion.test.js` aislado en a178 pasó 11/11; no se tocó P6. Los fixtures de actores y aviso portal ahora comparan deltas de sus propios registros. No borrar historial ni desactivar protecciones para obtener verde.

Migración append-only `149_captura_previews_sesion_scope.sql`: FK compuesta `(laboratory_id,session_hash)` para tres previews, con validación antes de retirar FK simple. Base nueva/semillas `cap_fk142_a172` 5/5; instalación real sin semilla `cap_fk142_instalar_a177` 5/5. Ambas bases eliminadas por arnés. R180/R182/R184: lector derivado de estado de orden/trabajo y compromiso, autorizado y filtrado por laboratorio/orden; prueba API inicial 1/2 por fixture sin política duplicados, corregido explícitamente; `cap_estados_a176` 2/2. Aún falta matriz de estados por unidades/portal y vocabulario de ayuda. CA225: Data Router para `useBlocker`, diálogo SPA quedarse/descartar/guardar; browser `cap_spa_a175` 1/1 con POP real y cero alta automática. Build salida0, lint salida0, `npm test` 413/413 aprobadas, 0 fallidas/omitidas/canceladas. Las bases de browser/API citadas fueron eliminadas por el arnés; la captura de pantalla está en evidencia del caso. `git diff --check` pasó antes de SPA; repetir al cierre.

Pendientes inmediatos: CA226 acuse portal de envío (agente prepara staging independiente); clasificar y corregir `correccion.test.js`/oráculo R15 sin tocar P6; ejecutar regresiones de previews tras 142 y browser de estados; separar casos API que requieren configuración ausente de lectores heredados en bases propias; reparar fixtures de dentistas/versión histórica según invariantes, sin debilitar esquema. La conciliación por 244 criterios es inventario histórico, todavía no certificado. Permanecen dependencias de siete fuentes CA000, DentalDB/WorkParams real, DEC88 esquema3 con Inventarios y cancelación granular con UP/consumidores reservados. No declarar SPEC completa ni hacer commit/push/merge/despliegue; pruebas sólo con arnés y datos sintéticos.


## Estado vigente a186 · acuse de portal y circuito de estados

Sigue IMPLEMENTACIÓN ACTIVA sin relevo: worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, base/HEAD `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`, cambios propios sin commit/índice vacío. P6 y los otros worktrees siguen intactos; no tocar sus consumidores reservados. Alcance autorizado permanece SPEC Captura con pruebas sintéticas, sin commit, push, merge, despliegue ni datos reales.

CA226: acuse portal explícito con folio, trabajos, aviso de espera de aceptación y advertencias clínicas del reporte vigente; no muestra conclusión mientras haya acción/archivo o GET pendientes. Browser `cap_acuse_a184` 1/1 aprobada tras corregir fixture: la ruta de subida lleva query y el envío exige un escaneo sintético. Verifica 503 de archivo, reintento con la misma clave, POST real confirmado, fallo GET y recuperación sin segundo POST. Puras 3/3. Los intentos a182/a183 fallaron por esos datos de fixture, no se cuentan como verde. Build0, lint0, unitarias 416/416 tras acuse.

R180/R182/R184: `cap_estados_circuito_a186` 3/3, con aceptación/compromisos, incorporación parcial, UP real lista/entregada como fixture de lectura, portal sin economía y revocación403. Primer intento a185 2/3 por política portal no preparada; corregida. No certifica comandos de calidad/entrega. CA116 aviso financiero: el test revoca el contexto exacto asentado en el aviso; `cap_portal116_a181` 6/6. Oráculos obsoletos de restauración directa y clinic_admin alineados a R192/R25/R26, `cap_oraculos_a180` 20/20. `cap_preview142_a179` 10/11 por contexto del aviso revocado incorrectamente; tres rutas preview y privacidad pasaron, y el caso restante pasó aislado a181. Bases eliminadas por arnés.

Siguiente: integrar y probar R183 indicadores y vocabulario de ayuda R180 sólo tras revisar stages de agentes; clasificar suite API por bases propias, corregir fixtures que contradicen invariantes sin alterar permisos/producción P6; actualizar conciliación con evidencia por criterio. Pendencias externas anteriores (CA000 fuentes, DentalDB real, DEC88/Inventarios, cancelación granular/consumidores P6) siguen abiertas. No afirmar SPEC completa por los focales.


## Estado vigente a209 · cobertura, chat y motivos

IMPLEMENTACIÓN ACTIVA de la SPEC de Captura; sin relevo mientras esta sesión edita. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`; índice vacío y cambios propios sin commit. `dev` está en otro worktree; P6 `/private/tmp/inovatech-p6-worktree` conserva `feat/concurrencia-20-identidades` y sus cuatro consumidores reservados (`modulos/tablero-ordenes.js`, `modulos/produccion.js`, `dominio/tablero-produccion.js`, `dominio/inteligencia.js`). No se editó ni integró performance. Autorización: implementar Captura con datos sintéticos y arnés propio, sin commit, push, merge, despliegue ni datos reales.

Implementado desde a186: migración 143 añade cobertura de bitácora de Salud a tablas de laboratorio faltantes; sus cuatro archivos de pruebas pasaron 24/24 en `cap_salud143_a199`, instalación sin semillas 1/1 en `cap_salud143_instalar_a200` y `db-isolation-a203.log` salió 0. Se corrigieron fixtures de catálogo inmutable (`cap_cleanup_a201`, 32/32) y restauración de configuración entre pruebas (`cap_crossconfig_a198`, 22/22). CA212b tiene prueba portal real de duplicación `cap_dupportal_a197` 1/1, sin certificar todavía toda la regla de guardar. CA227 rechaza ayuda contradictoria; prueba pura 8/8. CA240 abre chat explícitamente y marca lectura sólo al abrir: `cap_chat240_a208` 1/1 navegador. CA220/V034 cuenta 501 caracteres sin truncar y bloquea motivos comerciales/cancelación: `motivos-longitud-a209.log` 2/2 navegador. La última comprobación de build, lint y `npm test` salió 0/0/423 de 423, sin fallidas, omitidas ni canceladas; no se guardó log propio de esos tres comandos, sólo salida de sesión. Todas las bases focales citadas fueron eliminadas por el arnés. Evidencia en `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/`.

La suite API completa `api-completa-a195.log` terminó 1345/1386 aprobadas, 41 fallidas, 0 omitidas/canceladas, con base propia eliminada. No está verde. El runner propuesto que adelanta dos archivos de test permanece sólo en `/private/tmp`: no integrarlo porque altera precondiciones de toda la base compartida y carece de agregado TAP. CA002 tiene reproducción roja aislada `cap_borradorprod_a202`: 0/1, Producción muestra dos borradores privados no enviados. La corrección directa corresponde a `modulos/produccion.js`, reservado por P6; no editar hasta coordinación concreta. CA220 mantiene discrepancia por caracteres astrales entre CHECK SQL `length` y Zod/UI UTF16. P6 conserva su worktree sin cambios locales al corte.

Siguiente acción concreta: revisar staging de fixtures de dentistas, foto y rutas; integrar sólo correcciones seguras con comparación de hashes y probarlas por arnés aislado. Luego resolver las fallas de API independientes y documentar el bloqueo exacto de `produccion.js` para coordinación con P6. El inventario histórico de 244 criterios en `CONCILIACION-CAPTURA-ORDEN.md` no certifica cierre. Permanecen siete oráculos CA000 sin fuente clínica, DentalDB/WorkParams real, DEC88 esquema3 dependiente de Inventarios y cancelación granular con consumidores P6. No afirmar SPEC completa ni habilitar relevo mientras se edita.


## Estado vigente a218 · regresión API y filtros CRM

IMPLEMENTACIÓN ACTIVA, sin relevo simultáneo. Ruta `/Users/dav/Documents/APPS IA/inovatech-captura`; rama `feat/captura-f1-validacion`; HEAD/base `4a4e4b9233ff5e6dc7406c0542daf59450083f2a`, índice vacío y cambios propios sin commit. P6 separado en `/private/tmp/inovatech-p6-worktree`, cuatro consumidores reservados sin editar. Ningún commit, push, merge, despliegue ni datos reales.

`api-completa-a214.log`: 1386 tests, 1373 aprobadas, 13 fallidas, 0 omitidas/canceladas; base propia eliminada. Las fallas son CA002 Producción #81, CA211 y CA136 por política ausente sobre base compartida #182/#479, vínculo de duplicados #185, paginación Producción #598, Dentistas borradores/paginación #716, ingreso y seis casos de precio por política compartida #868/#1216-1222. No hay gate verde. En base fresca CA211/CA136 pasaron 7/7 (`cap_absencia_a212`), y el fixture de vínculo ahora pasa 4/4 (`cap_dup_a217`). Correcciones de fotos/rutas 18/18 (`cap_fixtures_a210`); Dentistas R30 15/15 (`cap_dentistas_a211`); avisos/lecturas 15/15 (`cap_oraculos_a213`). Todas sus bases se eliminaron.

CA227/R240: guía de chat alineada con apertura y lectura individual; prueba pura 9/9. CA002 Dentistas/CRM: filtros explícitos de no enviado/no cancelado integrados fuera de archivos P6. Primer focal `cap_crm_a216` 15/16: prueba nueva falló porque el fixture no incluía trabajo, no por el filtro; fixture completado y `cap_crm_a218` en curso. No declarar CA002 completa: Producción sigue roja y logística/inteligencia/finanzas requieren matriz.

CA220/R220: SPEC exige puntos de código como `length` de PostgreSQL, tras trim; Zod/UI/CHECK actuales cuentan UTF16. Existe stage candidato en `/private/tmp/captura-longitud-sql-stage/production-board-v2`, NO integrado por migración 144 no probada, semántica de trim y 40 archivos afectados. CA212b: la acción de guardar una copia igual está pendiente; el detector se invoca al enviar y la excepción R211 para borrador exige acotar la solución a copia explícita.

Siguiente acción concreta: concluir `cap_crm_a218`, revisar resultado y corregir fixture/producto según evidencia; luego aislar/restaurar `comercial.precios` para regresión de precio sin cambiar el runner a un orden arbitrario. Probar migración y paridad CA220 por partes antes de integrar su stage. Coordinar los dos defectos de Producción con dueños P6; no editar sus cuatro archivos reservados. Revisar `CONCILIACION-CAPTURA-ORDEN.md` como mapa parcial, nunca como certificado de 244 criterios.

## Estado vigente 2026-10-12 · recuperación tras congelamiento y verificación a41

Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9`, índice vacío y cambios de Captura sin commit. La raíz `lab-inovatech-mancilla` continúa en `dev`; no se hizo commit, push, merge ni despliegue. Esta sección reemplaza las acciones pendientes de los cortes a218 y anteriores como estado operativo, sin borrar su evidencia histórica.

Se integraron migraciones 145–154 para límites de texto por puntos de código, motivos y configuración exocad; filtros CA-002 en Órdenes, CRM, Producción, Logística e Inteligencia; pruebas productivas lógicas R-142/R-143; CA-145 para límite absoluto de archivos y política con límite ausente; y CA-146 para miniatura, visor, impresión y descarga de fotos. La última suite API completa, antes de CA-145/CA-146, fue `cap_api_final_a39.log`: primeros grupos 4/4 y 3/3; grupo principal 1400/1401, una fallida por oráculo antiguo de borradores en `consultas-ordenes.test.js`, cero omitidas/canceladas. El oráculo se corrigió con `submitted_at IS NOT NULL` y pasó 7/7 en `cap_oracle605_a1.log`. CA-145 pasó 15/15 en `cap_ca145_a2.log`; CA-146 pasó 1/1 en navegador con foto sintética `Orientation=6` en `cap_fotos146_a2.log`. Las bases de esas pruebas fueron eliminadas por el arnés. `npm run build` y `npm run lint` salieron 0; `npm test` pasó 438/438, cero fallidas/omitidas/canceladas (`cap_build_a41.log`, `cap_lint_a41.log`, `cap_unit_a41.log`). Falta repetir la suite API completa, aislamiento de BD, instalación y navegador pertinente sobre el estado final.

ORD-02/R-172/R-175 está solo en `/private/tmp/captura-r172-stage`: migración candidata 155 y pruebas focales iniciales 5/5, **no integrado**. Una revisión independiente detectó que no incrementaba `production_units.revision` y que Producción no mostraba el contenido versionado; se están corrigiendo en el stage antes de integrarlo. No declarar CA-172/175 cerrado. R-143 solo tiene ciclo lógico y confirmación con motivo; DEC-1/RUT-04 no define salida/regreso físico ni exclusión del tiempo externo de estación. R-195 cancela una orden completa en producción, no todavía un trabajo individual con UP. R-178 mantiene demanda esquema 2 hasta contrato nuevo de Inventarios (DEC-CAP-88). CA-000 conserva 63 comparaciones completas y siete pruebas negativas sin fuentes clínicas aprobadas; exocad requiere prueba con DentalDB real. La matriz de 244 CA es inventario histórico, no certificado de cierre.

Siguiente acción: revisar y probar el stage ORD-02 corregido antes de integrarlo; repetir todas las verificaciones globales y suites de navegador de Captura con arnés aislado; actualizar la conciliación y `ERP-PENDIENTES.md` con evidencia y dependencias concretas. No inventar reglas clínicas, físicas ni de Inventarios para cerrar criterios.

## Estado vigente 2026-10-12 · ORD-02 integrado y aceptación final en curso

Este corte sustituye las acciones del corte anterior. Worktree `/Users/dav/Documents/APPS IA/inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9`; índice sin preparar, sin commit, push, merge ni despliegue. Las bases de prueba son sintéticas y el arnés las elimina. El stage ORD-02 ya se integró: migración 155, comandos de versión clínica y cabecera aprobados por el laboratorio, límite por paso no iniciado, incremento de revisión de UP, lectura efectiva en estación, aviso, panel de revisión y editor de odontograma clínico. Concepto, material, cantidad, dientes, papel y arcada cotizados permanecen congelados. El cambio de material en curso responde `CAMBIO_MATERIAL_PENDIENTE` hasta que Inventarios defina la reconciliación de reserva, surtido, consumo y cargo.

Evidencia del estado integrado: ORD-02 API 7/7 (`cap_ord02_int_a1.log`); navegador Captura→Producción 1/1 (`cap_ord02_ui_a51.log`), que ahora prueba también la edición de marca clínica y su lectura en estación; Salud migración 155 14/14 (`cap_salud155_a47.log`); V-142/K-06 `MATERIAL_INCLUIDO` API 11/11 (`cap_v142_a50.log`); instalación real sin semillas 1/1 (`cap_install_final_a57.log`); aislamiento de BD 37/37 + 4/4 + 30/30 (`cap_db_isolation_a56.log`). `npm ci --ignore-scripts --no-audit --no-fund`, build y lint salieron 0 (`cap_npmci_a58.log`, `cap_build_final_a59.log`, `cap_lint_final_a59.log`); unitarias 454/454 (`cap_unit_final_a60.log`). La regresión API completa anterior a V-142 pasó 1408/1408 (`cap_api_final_a49.log`); la final con V-142 pasó **1409/1409**, cero fallidas/omitidas/canceladas (`cap_api_final_a61.log`). Navegador: Captura nativa/textos/estados 5/5 (`cap_browser_core_a52.log`); fotos/exocad sintético/portal 3/3 (`cap_browser_files_a53.log`); duplicación y restauración 2/2 y motivos 1/2 en `cap_browser_edges_a54.log` por oráculo antiguo de emoji; oráculo corregido a puntos de código y motivos 2/2 en `cap_motivos_a55.log`. Cero omitidas/canceladas en las corridas verdes citadas. El fallo inicial de Salud en `cap_api_ord02_final_a46.log` (4/1408) se corrigió añadiendo los disparadores de las tres tablas nuevas; el focal y las corridas completas `a49`/`a61` comprobaron la reparación. `git diff --check` salió 0.

La auditoría de la definición de terminado halló cobertura todavía no acreditada para los siete casos CA-000 sin fuente clínica aprobada y para la paridad integral 44 sondas/10 K. Tras ese corte, `captura-paridad-clinica-api-70.test.js` se amplió: en stage aislado `cap_ca180_a4.log` pasó 71/71, con los 63 casos completos en su estado final por comandos reales (6 revisión, 6 aceptada, 16 producción, 5 terminada, 29 entregada, 1 cancelada) y lecturas de laboratorio/portal; los siete restantes son rechazos explícitos. La matriz pura de 70 estados pasó 1/1. Se integraron además siete pruebas financieras K (`cap_k_fin_a1`, 7/7) y siete pruebas puras parciales S/K; K-06/V-142 tiene API real. La prueba exacta CA-145 de DICOM 61 MiB y STL con política 40/45 MiB pasó 15/15 (`cap_ca145_exact_a2.log`). Unitarias integradas 455/455 (`cap_unit_a62.log`) y lint aprobado (`cap_lint_a62.log`). La suite API completa con estas pruebas está corriendo en `cap_api_integrated_a63.log`; no inferir verde global hasta su fin. El calculador independiente supera 70/70, 44/44 sondas y 10/10 K, pero eso no demuestra por sí solo paridad integral del producto. Sigue pendiente cerrar trazablemente los 244 CA. No usar el inventario histórico de `CONCILIACION-CAPTURA-ORDEN.md` como certificado.

Dependencias externas precisas: siete fuentes clínicas aprobadas CA-000 (cinco casos de entrega y dos de aceptación faltantes); ciclo físico de prueba R-143 según DEC-1/RUT-04 y exclusión del tiempo externo; contrato DEC-CAP-88 para demanda nueva R-178; cancelación de un trabajo individual con UP R-195; cambio de material ya surtido/consumido R-172/R-175; instalación real DentalDB/WorkParams para exocad. No inventar una regla para cerrar esas brechas. Las 44 sondas y diez K tienen pruebas nominales, varias sólo de cálculo/propiedades; falta comparar todos los campos esperados con el ERP y cerrar cada CA con prueba de aceptación y evidencia actual.

### Complemento de aceptación a66

La suite integrada `cap_api_integrated_a63.log` terminó 1415/1416: un KPI de Inteligencia leyó las 63 órdenes sintéticas CA-180 que el fixture había creado en la misma base; no se alteró el KPI ni su aserción. `dev/erp/test-api.mjs` ahora asigna CA-180 a una base propia, como los archivos que exigen configuración global ausente. La focal CA-180 con material de reposición por diente y comparación de instrucciones pasó 71/71 (`cap_ca180_stock_a64.log`); un concepto sintético `removible/material` incluido conserva las referencias de 29 dientes de siete prótesis parciales y no añade precio. Tres prótesis totales de la fuente no declaran cantidad de dientes. Build, lint y unitarias integradas pasaron 0/0/456 de 456 (`cap_build_a65.log`, `cap_lint_a65.log`, `cap_unit_a65.log`). La suite completa final `cap_api_final_a66.log` pasó **1423/1423** repartidas en cuatro bases independientes: duplicados 4/4, pruebas ausentes 3/3, CA-180 71/71 y ERP general 1345/1345; cero fallidas/omitidas/canceladas. Todas las bases fueron eliminadas por el arnés. El KPI de Inteligencia pasó en el grupo general.

Los registros finales citados se copiaron a `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/` para continuidad tras un reinicio. Ese directorio queda fuera del repositorio; no contiene datos reales ni credenciales de LABDEN.

### Auditoría de aceptación posterior a a66

Se inspeccionaron individualmente las aserciones de los 244 criterios de §11. La trazabilidad estática quedó en `docs/tareas/CAPTURA-TRAZABILIDAD-CA-001.md`, `CAPTURA-TRAZABILIDAD-CA-002.md` y `CAPTURA-TRAZABILIDAD-CA-003.md`; sus dictámenes parciales no acreditan aceptación completa ni sustituyen una ejecución de pruebas. CA-137 ya tiene prueba API del circuito real `enviada → cancelada` que conserva ambos eventos y la prueba, 4/4 en base desechable `api_ca137_final`. CA-161 tiene prueba API de rollback tardío con dos trabajos, plan y elemento, 1/1 en `api_ca161_atomic`. Ninguna de las dos pruebas certifica toda su fila de la SPEC.

Brecha de contrato CA-161: §4.14 sube archivos al borrador antes de enviar, mientras R-161/CA-161 exigen que un archivo inexistente en la lista del comando impida guardar cabecera y trabajos. El POST actual no acepta lista de archivos ni enlaces; se requiere conciliar staging de archivos, publicación y significado de «no se guarda nada» antes de afirmar ese escenario. La auditoría también detectó un incumplimiento de CA-206 en NC posterior a entrega y pertenencia de NC en repetición; su corrección y verificación se registran en el corte siguiente. Mantener las dependencias externas ya descritas y no declarar los 244 criterios completos.

### Cierre de verificación a67 · cambios de aceptación posteriores

CA-206 ya permite registrar una NC tras entregar una UP y exige que la NC o el retrabajo ligados a una repetición correspondan al trabajo original elegido; la migración 156 refuerza esa pertenencia en base. La focal pasó 4/4, incluido el rechazo de la NC de otro trabajo de la misma orden. CA-016/022: la lectura del catálogo exige `orders.read` o `orders.create` en el contexto seleccionado y un contexto portal no hereda la vista interna de un rol global; focal 1/1. K-10 tiene ahora prueba HTTP/BD de corona 400 + material 700 + encerado diagnóstico 150 = 1,250 y rechazo de segunda definitiva; focal 1/1. Estas pruebas certifican esos recorridos concretos, no las filas completas ni las 44 sondas S.

Verificación conjunta después de esos cambios: build y lint salida 0; `npm test` **456/456** (`cap_unit_post206.log`); `npm run test:api` **1427/1427** en cuatro bases aisladas, 4/4 + 4/4 + 71/71 + 1348/1348 (`cap_api_post206.log`); `npm run test:db-isolation` 37/37 + 4/4 + 30/30 (`cap_db_post206.log`); instalación sin semillas con migración 156, 1/1 (`cap_install_post206.log`). En las corridas verdes hubo cero fallidas, omitidas y canceladas; bases y clúster desechables eliminados. Un primer `npm test` dentro del sandbox falló por `EPERM` al borrar caché de Vite, no por aserción; la repetición autorizada pasó completa. Los cuatro registros están en `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/`. `git diff --check` pasó; rama `feat/captura-f1-validacion`, HEAD `4a4e4b9`, índice vacío, 523 rutas modificadas o nuevas sin commit, push, merge ni despliegue.

Pendiente adicional CA-027: el acceso a contextos antiguos de personal del laboratorio aún admite `capture_duty` implícito como compatibilidad, aunque DEC-CAP-66 pide recepción explícita. Retirarlo afecta la migración antigua y múltiples fixtures: reconciliar alcance de legado antes de afirmar la matriz completa. CA-161 conserva la contradicción de archivos/borrador descrita arriba. Además faltan las siete fuentes CA-000, ciclo físico R-143, contrato Inventarios DEC-CAP-88, cancelación individual con UP R-195, política de material surtido/consumido, exocad real y pruebas de aceptación completas de los 244 CA. La auditoría de sondas encontró 17/44 etiquetas S con HTTP directo identificable; es un mínimo conservador, no una medida de cobertura total.

### Corte a68 · guardas y Servicios; R-87 subgrupos en curso

CA-081 agregó el atajo de dos guardas por arcada, con trabajos, líneas, urgencia y fechas independientes: API 2/2, formulario puro 2/2 y navegador 1/1. El runner API le asigna una base propia. CA-085 verificó ajuste ligado a guarda, modelo de Servicios por arcada y gancho 17 cobrado una vez frente a 37 rechazado: API 2/2 en otra base propia. CA-087 ya tiene búsqueda de «hyrax», mensaje sin coincidencias y estado sin aparatos activos con enlace a Configuración: navegador 1/1. Falta todavía el subgrupo configurado por el laboratorio, por lo que CA-087 completo no está acreditado.

CA-089 añadió migración 157 para clasificación versionada de Servicios sin grupo supuesto en los conceptos antiguos, referencia a orden/trabajo original o descripción de aparato externo, validación V-184, lectura, impresión y pantalla de configuración. Focal API 3/3, pruebas puras 12/12, navegador 1/1. Los servicios históricos sin clasificación conservan lectura y requieren configuración antes de capturar una versión nueva. La API integrada posterior a 157 pasó **1435/1435** en seis bases aisladas: 4/4 + 4/4 + 71/71 + 2/2 + 2/2 + 1352/1352, cero fallidas/omitidas/canceladas (`cap_api_post157_a1.log`). Aislamiento de BD 37/37 + 4/4 + 30/30 (`cap_db_post157.log`) e instalación sin semillas 1/1 (`cap_install_post157.log`) también pasaron.

Build y lint finales salieron 0 (`cap_build_post157_a2.log`, `cap_lint_post157_a3.log`); unitarias **461/461**, cero fallidas/omitidas/canceladas (`cap_unit_post157_a2.log`). Tras una corrección del efecto React del selector de origen, el navegador CA-089 pasó 1/1 (`cap_ca089_ui_post157_a2.log`). El primer lint post-157 falló por dependencia omitida del hook y una primera repetición de navegador falló porque la selección se reiniciaba; ambos defectos se corrigieron y verificaron. La API y las migraciones no cambiaron después de la regresión integrada a1. Mantener como estado vigente los criterios parcialmente cubiertos del informe de 244 CA y las dependencias externas a67. El trabajo de subgrupos R-87 y matriz de permisos CA-015/016 está en curso y todavía no integra esa regresión.

### Corte a69 · ortodoncia, permisos y revisión de dos trabajos

CA-087: migración 158 incorpora subgrupos técnicos configurables y versionados para aparatos de Ortodoncia, sin taxonomía de fábrica. Configuración asigna el subgrupo a una nueva versión y Captura agrupa la búsqueda. Las versiones históricas sin grupo conservan lectura pero quedan deshabilitadas para nueva captura hasta clasificarlas. API focal 14/14, navegador 1/1, prueba pura de asignación 2/2 y navegador posterior al bloqueo 1/1. El fixture CA-000/CA-180 crea su propio subgrupo sintético; la primera suite post-158 falló 4/71 casos por esa omisión y se corrigió el fixture sin cambiar el requisito de producto. La siguiente suite integrada post-158 pasó **1437/1437** en siete bases aisladas, cero fallidas/omitidas/canceladas (`cap_api_post158_a2.log`).

CA-016: la prueba nueva de DTO usa cuatro contextos del mismo usuario, comprueba campos clínicos comunes, economía ausente para personal/dentista y revocación contextual; focal 1/1 y grupo propio en el runner. CA-170/171/207: prueba focal de aceptación de dos trabajos 3/3. Migración 159 permite aviso contextual dirigido tras la aceptación, uno por usuario autorizado, y `mapDbError` conserva `acceptance_errors` de `ApiError`. La primera focal 1/3 detectó ausencia de aviso y pérdida del detalle; la segunda reveló que el fixture no tenía destinatario autorizado. Tras corregir producto y fixture, 3/3. Prueba pura de errores 7/7. CA-169 todavía carece de devolución señalada por trabajo: §5.3 define persistencia, pero falta contrato de solicitud y su implementación.

Verificación con Node 22 tras esos cambios: build/lint salida 0, unitarias **463/463**, aislamiento de BD **37/37 + 4/4 + 30/30**, instalación sin semillas con migración 159 **1/1**, navegador CA-087 **1/1** y API completa **1441/1441** en ocho bases aisladas (`cap_api_post159_a1.log`); cero fallidas/omitidas/canceladas en esas corridas. Tres intentos unitarios previos corrieron por error con el Node del sistema y fallaron la comprobación de versión; no se cuentan como verde ni como regresión del producto. Mantener pendientes los siete casos CA-000 sin fuente aprobada, R-143 físico, DEC-CAP-88 y material de UP activa, R-195 granular, exocad real, CA-027/161 y la aceptación aún parcial de los 244 criterios. La integración posterior de CA-169 requiere su propia regresión y no está acreditada por este resultado.

### Corte a70 · devolución granular CA-169

La migración 160 permite registrar en `order_review_works` las filas inmutables de los trabajos señalados en una devolución, con pertenencia a la orden y revisión vigente verificadas en base. El comando `/devolucion` acepta `flagged_works`, rechaza observaciones vacías con 422 `CAMPO_OBLIGATORIO` y trabajo ajeno con 422 `TRABAJO_AJENO` sin escrituras. La lectura contextual expone la devolución vigente y sus notas; el revisor puede marcar trabajos en la pantalla y la clínica ve qué debe corregir. El reenvío de la prueba conserva la revisión del trabajo no modificado. No se añadió una regla clínica ni un subgrupo por defecto.

Focal API **4/4** y navegador **1/1** en bases desechables del arnés. Regresión posterior con Node 22: build y lint salida 0 (`cap_build_post160_a1.log`, `cap_lint_post160_a1.log`), unitarias **463/463** (`cap_unit_post160_a1.log`), API completa **1442/1442** en ocho bases aisladas (`cap_api_post160_a1.log`), aislamiento de BD **37/37 + 4/4 + 30/30** (`cap_db_post160_a1.log`) e instalación sin semillas **1/1** (`cap_install_post160_a1.log`). Todas esas corridas terminaron con cero fallidas/omitidas/canceladas; el arnés eliminó las bases y el clúster desechables. Este corte verifica recorridos específicos de CA-169/170/171/207; la auditoría estática de 244 CA conserva numerosas filas parciales.

Pendencias de cierre de SPEC: siete fuentes clínicas aprobadas CA-000; circuito físico de prueba R-143 (DEC-1/RUT-04); esquema nuevo de Inventarios DEC-CAP-88/R-178 y cambio de material surtido/consumido en UP activa R-172/R-175; cancelación de trabajo individual con UP R-195 (regla aprobada, implementación pendiente); validación exocad con DentalDB/WorkParams reales; contradicción del contrato de archivos CA-161 y compatibilidad implícita CA-027. R-195 ya no se describe como decisión comercial abierta: exige ingeniería coordinada y verificación. Además falta demostrar campo a campo las 44 sondas y diez K contra el ERP y cerrar con evidencia actual cada criterio de §11. No declarar la SPEC terminada por la suite verde.

Estado Git del corte: worktree `inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD `4a4e4b9`, índice vacío y 545 rutas modificadas o nuevas sin commit. `git diff --check` pasó. El worktree principal permanece en `dev` con cambios previos propios; esta sesión no hizo commit, merge, push ni despliegue. Los registros sintéticos aprobados de a70 se copiaron a `/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/` fuera del repositorio.

### Corte a71 · alta rápida y contrato de orden cerrada (en verificación integrada)

CA-032: Captura ofrece alta rápida al personal del laboratorio con `dentistas.gestionar` y cliente clínico elegido. Usa el comando idempotente existente de Dentistas, crea solo con nombre y vínculo, sin correo ni usuario inventados. Avisa y pide confirmar si el nombre coincide tras normalizar título/acentos o tiene distancia corta dentro de las opciones del cliente; tras el acuse relee referencias autorizadas y selecciona al nuevo dentista sin reiniciar el formulario. Si la lectura posterior falla, conserva el acuse para recuperar la selección o cerrar el panel sin repetir el alta. Prueba pura 1/1 y navegador real 1/1: dos dentistas sintéticos, confirmación de parecido, vínculo/correo nulo y paciente escrito sin cambios. El primer intento de navegador se atascó por la gestión del diálogo en la propia prueba y el segundo leyó la selección anterior antes de que terminara la respuesta; se corrigieron ambas esperas y la tercera corrida pasó. No extrapolar el aviso a dentistas fuera del alcance de las referencias de ese contexto; falta acreditar el caso de alcance personal restringido y sucursal obligatoria.

CA-185: los comandos revisados de exportación exocad, retiro/restauración, aceptación/devolución, ciclo de borrador, cabecera y cambio productivos y solicitudes de cambio priorizan 409 `ORDEN_CERRADA` en entregada/cancelada. La focal de cancelación real pasó 7/7, con snapshot sin escrituras; la focal de entrega operativa real pasó 3/3 y verificó exportación/devolución y snapshot. Esto aún no es la matriz completa de escrituras y excepciones de CA-185 ni la matriz de seis actores/estados de CA-188. Build, lint y unitarias tras CA-032/CA-185 pasaron; unitarias **464/464**, cero fallidas/omitidas/canceladas. Un intento unitario dentro del sandbox falló por `EPERM` al limpiar caché Vite; la repetición autorizada pasó. La suite API completa está en curso y no se cuenta hasta terminar.

CA-240: prueba HTTP nueva de cuatro personas (dos clínica, dos laboratorio) 1/1 en base desechable. Los avisos dirigidos a cada lado contienen folio y autor, no texto del mensaje; GET no marca lectura y abrir el chat la marca solo para la persona actual. Los dos eventos `mensaje_enviado` no contienen el texto; revocar el contexto oculta chat/aviso y bloquea la marca antigua, mientras el otro destinatario conserva lo suyo. No hubo cambio de producto en esta fila; es evidencia focal y no sustituye toda la matriz de visibilidad §9.9.

R-195 tiene diseño de ingeniería para cancelar solo el trabajo elegido con UP, conservando cargo y cotización y separando sus reservas/UP/historia de trabajos vecinos. Sigue en stage aislado; ningún archivo suyo está integrado. CA-216 también se prepara en stage separado. Permanecen las dependencias externas y criterios parciales enumerados en a70; no declarar la SPEC completa.


### Corte a72 · odontograma, usuarios del portal y confirmación de archivos

Implementación de Captura todavía activa en el worktree `inovatech-captura`, rama `feat/captura-f1-validacion`, HEAD/base `4a4e4b9`. El índice sigue vacío y los cambios continúan sin commit, push, merge ni despliegue. Este corte actualiza a71; no certifica la SPEC completa ni los 244 criterios de aceptación.

**Odontograma CA-049 a CA-054.** Se integraron las acciones de seleccionar dientes con Shift/arrastre, aplicar la línea a la selección con exclusiones explicadas, copiar atributos clínicos a destinos válidos, deshacer antes de guardar y advertir al cambiar de tipo cuando se pierden valores incompatibles. El navegador focal `captura-odontograma-acciones.e2e.mjs` pasó 1/1: incluyó el diente 13 ausente excluido de 2/3 destinos, copia, deshacer y puente. Es evidencia de esos recorridos; no equivale a una aceptación exhaustiva de todas las variantes de §6.3 y §11.

**CA-028.** La migración 166 agrega invitaciones, ciclo de vida y solicitudes de usuarios del portal. El laboratorio controla alta, suspensión, reactivación y baja con motivo; la clínica solicita el alta de su personal. Los contextos restringidos impiden economía y facultades internas. La guarda OIDC impide que un usuario suspendido reingrese con un inicio de sesión nuevo, además de revocar la sesión anterior; la reactivación permite entrar otra vez. La focal API/OIDC `captura-ca028-oidc-suspend.log` pasó 3/3. La migración 166 incorpora disparadores de bitácora de Salud en sus tres tablas nuevas. El diseño y su evidencia focal están en `CAPTURA-PORTAL-ALTA-DISENO.md`; la API integral pasó 1462/1462; falta un recorrido de navegador específico para alta, suspensión y baja de cuentas portal.

**CA-161.** Los comandos de enviar, publicar y convertir reciben las listas explícitas `attachment_ids` y `scan_link_ids`; dentro de la transacción comparan exactamente los medios visibles y activos. Ante una lista obsoleta, devuelven 422 `ARCHIVOS_DESACTUALIZADOS` con error de campo y no confirman la transición. La pantalla relee los identificadores autorizados inmediatamente antes de confirmar. La focal aislada `captura-ca161-focal2.log` pasó 2/2, incluida la lista de 202 medios; los fixtures API de envío declaran las listas. **Límite contractual pendiente:** R-161/CA-161 dice literalmente que, al fallar el registro por un archivo inexistente, no queda cabecera, trabajo, plan ni elemento. La arquitectura actual conserva el borrador privado previo a la subida; la transacción protege la publicación o el envío, no elimina ese borrador anterior. Falta conciliar explícitamente ese significado antes de declarar CA-161 completa.

**Verificación conocida después de migración 166 y la guarda OIDC.** `npm ci --ignore-scripts --no-audit --no-fund`, build y lint terminaron con salida 0; `npm test` pasó **473/473**, cero fallidas, omitidas o canceladas (`/private/tmp/captura-unit-final166.log`). La focal CA-028/OIDC pasó 3/3 y la CA-161 pasó 2/2 en arnés desechable. `npm run test:db-isolation` pasó **37/37 + 4/4 + 30/30** (`/private/tmp/captura-db-isolation-post166b.log`); instalación desde base nueva, migraciones y `npm run instalar` sin semillas pasó con salida 0 (`/private/tmp/captura-install-post166b.log`). La suite API completa `captura-api-final166.log` terminó con salida 0: **1462/1462** en once grupos aislados (bloque principal 1367/1367), cero fallidas, omitidas o canceladas; el arnés eliminó sus bases. La regresión de navegador de siete suites afectadas terminó **27/27**, cero fallidas, omitidas o canceladas: cancelación, devolución, duplicación, salida SPA, exocad, duplicación portal y cuarentena/resolución R03. Los cuatro fixtures que inicialmente recibían 403 por no declarar `capture_duty=reception` se corrigieron y repitieron 4/4 sin cambiar autorización del producto. Logs: `/private/tmp/ca161-browser.l3ylFZ/` y `/private/tmp/ca161-browser-rerun.ZZCssL/`. Esto no sustituye un E2E específico del ciclo CA-028.

**Dependencias restantes.** Persisten siete fuentes clínicas aprobadas CA-000 (cinco de entrega y dos de aceptación); ciclo físico de prueba R-143 con DEC-1/RUT-04 y exclusión de tiempo externo; contrato Inventarios DEC-CAP-88 para R-178 y reconciliación de material de UP R-172/R-175; cancelación individual con UP R-195; prueba exocad en DentalDB/WorkParams reales; alcance completo de CA-027 y la semántica literal de CA-161. CA-015 aún requiere la matriz de cada permiso de §3.3–§3.5, con autorización del servidor, acción de pantalla y texto de ayuda coherentes; las pruebas puntuales de CA-016 no la sustituyen. La trazabilidad estática de 244 CA y las pruebas nominales de 44 sondas/diez K requieren cotejo campo por campo y aceptación final. No inventar datos clínicos, reglas físicas ni contratos de Inventarios para cerrar estas brechas.


### Corte a73 · portal, permisos y conectores; API global verificada

Este corte complementa a72 en el mismo worktree y rama, sin commit, push, merge ni despliegue. La regresión de navegador de siete suites terminó **27/27** en bases aisladas, como se detalla en a72. Después, un E2E específico de CA-028 recorrió el ciclo de cuentas portal y pasó **1/1**. El primer intento reveló una petición del navegador sin el dato CSRF requerido; se corrigió el flujo y se repitió la prueba. Tras esa corrección, build y lint salieron 0 y `ux-etapa6.test.mjs` pasó **15/15**. Esta prueba acredita el recorrido focal; la matriz completa de permisos y roles de §3 conserva su aceptación pendiente.

**CA-026.** La matriz API nueva cubre las políticas `dentistas`, `solo_clinica`, `ambos` y ausencia de política, más el dentista independiente y la identidad de sesión. La focal pasó **2/2**. Es evidencia de R-26, no de todas las filas de permisos CA-015/016.

**CA-055/CA-057.** Se integraron validaciones de atributos según papel dental, conectores y exclusión de exportación exocad cuando falta tipo de póntico; la prueba pura `captura-ca055-057.test.mjs` pasó **3/3**. La regresión unitaria posterior pasó **476/476**, build y lint con salida 0. La aceptación completa de CA-057 sigue pendiente: al quitar el conector central, la SPEC pide proponer dos líneas y hace falta cerrar el contrato de esa separación antes de atribuirla al flujo de guardado. La prueba con DentalDB/WorkParams reales continúa pendiente para exocad.

**SPEC y CA-185.** Se corrigió el resumen L9 de cancelación en la SPEC para conservar la regla aprobada: Administración y Coordinación pueden cancelar; Recepción no. Existe un parche candidato de CA-185 fuera del repositorio para el consumidor de Producción reservado por P6. No está integrado ni verificado como parte de este worktree; no contar sus escrituras como cerradas.

**Estado de verificación.** La última API global terminada sigue siendo `captura-api-final166.log`, **1462/1462** antes de CA-026/CA-055/CA-057. La nueva corrida `/private/tmp/captura-api-final-ca026-ca055.log` terminó **1464/1464** en doce grupos aislados (bloque principal 1367/1367), cero fallidas, omitidas o canceladas, salida 0 y bases eliminadas. Los resultados de navegador **27/27**, CA-028 E2E **1/1**, CA-026 API **2/2**, pura CA-055/057 **3/3**, unitarias **476/476**, build/lint y UX **15/15** corresponden a sus corridas específicas. Siguen pendientes los contratos y fuentes externas descritos en a72, la matriz de 244 CA y el significado literal de CA-161.


### Corte a74 · L9 y cierre de API integrada

La corrida global `/private/tmp/captura-api-final-ca026-ca055.log` terminó con salida 0: **1464/1464** aprobadas en doce grupos aislados, cero fallidas, omitidas o canceladas; el bloque principal pasó 1367/1367 y el arnés eliminó las bases. Se ejecutó después de CA-026, la corrección de validación CA-055/057 y el ajuste CSRF de CA-028.

La contradicción L9 entre la regla detallada y el resumen de actores de la SPEC quedó corregida: Recepción no cancela; Administración y Coordinación sí tienen ese permiso con la semilla. La nueva prueba `captura-ca015-l9.test.js`, en grupo aislado `api_ca015_l9`, pasó **1/1** (`/private/tmp/captura-ca015-l9-focal.log`): Recepción lee, pero no ve la capacidad de cancelar y recibe 403 sin cambiar el estado; Coordinación cancela y queda el cierre asentado. Esta focal se añadió después de la corrida global, sin cambiar producto; no atribuirle un total global nuevo. La matriz completa L1–L22/P1–P15 de CA-015/016 sigue parcial, especialmente el vínculo por fila entre servidor, acción visible y ayuda.

Permanecen sin cierre literal CA-161 (borrador previo al archivo fallido), CA-055 (obligatoriedad visual del tipo de póntico según concepto), CA-057 (separación en dos líneas/trabajos y elección explícita del concepto del fragmento), CA-185 en archivo reservado por P6, R-195 con UP, siete oráculos clínicos CA-000, R-143 físico, DEC-CAP-88/Inventarios, material de UP y apertura exocad con DentalDB/WorkParams reales. Los 244 CA siguen siendo inventario de aceptación parcial; no declarar terminada la SPEC por las suites verdes.


### Corte a75 · matriz parcial CA-015/016

Se amplió la evidencia sin declarar completas las 37 filas L1–L22/P1–P15. La focal HTTP nueva L13/L14 pasó **2/2** en `api_ca015_l13_l14` (`/private/tmp/captura-ca015-l13l14-focal.log`): actor denegado recibe 403 sin evento ni escritura; los roles habilitados envían pruebas y suben, retiran o restauran archivos según su permiso. La prueba pura de portal P1/P2/P8/P10 pasó **3/3** (`/private/tmp/captura-ca015-portal-matriz-pura.log`). La ayuda y sus acciones para L4/L5/L9/L10 tienen un contrato declarativo parcial y una prueba que contrasta SPEC, guarda/ruta de API, capacidad, acción UI y texto; la focal pasó **14/14**. Tras integrarlas, `npm test` con Node 22 pasó **481/481**, cero fallidas, omitidas o canceladas. `git diff --check` pasó y el índice siguió vacío.

La trazabilidad de CA-015 y CA-016 cambió de N a P: hay pruebas útiles por filas, pero aún falta verificar cada fila con éxito, 403, DTO sin campos ocultos, acción visible y ayuda coherente. La API completa **1464/1464** de a74 precede a estos archivos de prueba y a la ayuda parcial; las focales aisladas anteriores acreditan L9/L13/L14 y no se atribuye un total API global nuevo. CA-161 alta directa sigue en implementación de contrato, sin resultado acreditado en este corte.


### Corte a76 · CA-161 alta directa y acciones R-160

En `feat/captura-f1-validacion` (base `4a4e4b9`, sin commit ni índice preparado) se implementó el alta directa `POST /captura/ordenes/alta-directa`. La preparación temporal vincula archivos y enlaces a persona, contexto, cliente y dentista; cada subida valida tipo/tamaño y usa idempotencia. El comando exige las listas exactas y, dentro de una transacción, guarda cabecera, trabajos, pruebas, elementos, medios y la acción `registrar`, `enviar`, `publicar` o `registrar_aceptar`. Un medio declarado inexistente devuelve 422 por campo antes de crear orden; la respuesta exitosa entrega folio y trabajos. El borrador guardado conserva su flujo anterior. La SPEC §4.14/R-144/R-161 distingue ambos caminos sin atribuir una orden al lote temporal.

La focal API final `/private/tmp/captura-ca161-direct-focal10.log` pasó **13/13**, cero fallidas/omitidas/canceladas. Comprueba rollback literal de cabecera, dos trabajos, plan y elementos; idempotencia, concurrencia, autoridad cruzada, lote ajeno o vencido, límites, publicación, envío portal y aceptación directa por revisor sin economía. Para el portal con importe, una referencia obsoleta devuelve 409 sin orden y una vigente genera una sola `aceptada_portal`; se eliminó una segunda comprobación redundante después de guardar la cotización aceptada en la misma transacción. Navegador de alta atómica **1/1** (`/private/tmp/captura-ca161-direct-browser4.log`) y acciones R-160 **1/1** (`/private/tmp/captura-ca161-actions-browser2.log`), cero fallidas/omitidas/canceladas en las repeticiones finales. La regresión CA-212b/CA-161 y salida SPA terminó **2/2**, cero fallidas/omitidas (`/var/folders/xs/ddyhmjv10g7crg6hj2l17yvc0000gn/T/erp-prueba-ca161_dup-d3fO9j`): duplicación idéntica 409 sin orden, copia editada 201 con folio y borrador antiguo preservado. El primer intento de duplicación terminó 422 por elemento obligatorio faltante en el fixture; se añadió un enlace sintético por pantalla y se repitió. Intentos focales previos de API/navegador detectaron fixtures y la doble validación de cotización; no se cuentan como verdes.

La API global `npm run test:api` terminó **1480/1480** en quince grupos aislados, cero fallidas/omitidas/canceladas, salida 0 y bases eliminadas (`/private/tmp/captura-ca161-api-global.log`; grupo principal 1367/1367). Con Node 22, `npm run build` y `npm run lint` salieron 0; `npm test` pasó **483/483**, cero fallidas/omitidas/canceladas. `npm run test:db-isolation` sobre migración 167 y la instalación desde base nueva sin semillas terminaron con salida 0 en arneses desechables. `git diff --check` salió 0; el índice sigue vacío. Estos resultados preceden a cualquier prueba o cambio del corte P10.

Límites operativos conocidos: los bytes de lotes vencidos se purgan oportunísticamente al crear otro lote, hasta 100 por ocasión; sin nuevas preparaciones pueden permanecer. Una subida reintentada tras consumir o descartar el lote responde 409, y el resultado del alta se recupera consultando la preparación. No se programó tarea de nube. Siguen parciales CA-015/016, CA-027, CA-055/057, CA-185 y la aceptación campo a campo de los 244 CA; además faltan siete fuentes clínicas aprobadas CA-000, circuito físico R-143, contrato Inventarios DEC-CAP-88/material UP, cancelación individual R-195 con UP y prueba exocad con DentalDB/WorkParams reales. El siguiente corte interno es la matriz P10 de visibilidad económica por contexto; no declarar terminada la SPEC.


### Corte a77 · matriz P10/L6/P9

Este corte sigue a a76 y precede cualquier integración CA-027. P10 añadió matriz HTTP de precios por contexto (preview, cotización guardada, detalle, revocación y presupuesto publicado con política R-231): focal **4/4**, sin defecto de producto hallado; las pruebas relacionadas de UI/política/ayuda pasaron **11/11**. P10 conserva alcance parcial: no monta una pantalla por cada combinación de actor y estado.

L6 reprodujo un defecto: `kind=recotizacion` aceptaba a una persona con economía o `finanzas.leer` pero sin `ordenes.revisar` (focal anterior **1/2**, caso indebido 201). La ruta ahora exige revisar además de economía solo para recotizar; guardar cotización inicial conserva el permiso económico. DTO `canRequote`, acción visible y ayuda siguen esa distinción. Focal API final **2/2** (`/private/tmp/captura-ca015-l6-focal5.log`), UI SSR **2/2** y navegador CA-220 **2/2** (`/private/tmp/captura-ca015-l6-motivos-browser.log`), sin fallidas/omitidas en las repeticiones finales. Un intento intermedio corrió con Node 25 y no acredita producto; la repetición Node 22 pasó.

P9 corrigió la pantalla: un presupuesto publicado aún en borrador oculta adjuntar, pero el pedido ya convertido en revisión vuelve a mostrarlo hasta la aceptación. Matriz API contextual final **1/1** para administración, personal y dentista de clínica, independiente con economía y solo lectura; incluye clases compartida/comercial/interna, lista y contenido. UI **8/8** y navegador real publicado → convertido → aceptado **1/1**, cero fallidas/omitidas finales. Los primeros intentos de navegador fallaron por fixtures de contexto, medios y calendario incompletos; se corrigieron sin alterar permisos.

Verificación integrada con Node 22: `npm run build` y `npm run lint` salida 0 (`/private/tmp/captura-a77-build.log`, `/private/tmp/captura-a77-lint.log`), `npm test` **486/486**, cero fallidas/omitidas/canceladas (`/private/tmp/captura-a77-unit.log`). `npm run test:api` **1487/1487** en dieciocho grupos aislados, grupo principal **1367/1367**, cero fallidas/omitidas/canceladas, salida 0 y bases eliminadas (`/private/tmp/captura-api-global-p10-l6-p9.log`). `git diff --check` salió 0. No hubo migración nueva en este corte; el aislamiento de BD y la instalación de a76 siguen siendo la evidencia de migración 167. La matriz CA-015/016 completa y la aceptación de los 244 criterios continúan pendientes. CA-027 se examina por separado y no está cubierto por este verde.


### Corte a78 · CA-027 contextos legados

Este corte sigue a a77 y precede la asignación administrativa de recepción global. La escritura del alta ya exigía `capture_duty='reception'`, pero `/captura/contextos`, `/order-contexts` y las pantallas todavía ofrecían contextos `lab_staff` legados con `orders.create` y sin ese deber: la acción terminaba 403. Ahora ambos listados indican `can_capture` efectivo; el contexto legado conserva lectura histórica (`can_capture:false`), pero referencias, solicitantes y catálogo de alta rechazan la captura. Captura de orden y Alta local no muestran el formulario o duplicación con ese contexto. Un contexto global explícito permite capturar para cliente nuevo y rechaza cliente inactivo, sin inferir permisos de un rol anterior. La creación administrativa del contexto en una instalación real continúa en diseño separado.

La focal API CA-027 pasó **2/2** (`/private/tmp/captura-ca027-focal1.log`) y el navegador **1/1** (`/private/tmp/captura-ca027-browser4.log`), bases aisladas eliminadas. Los tres intentos de navegador anteriores fallaron por usuario OIDC y selectores del fixture, antes de observar un defecto de producto; la repetición final pasó. Con Node 22, build/lint salieron 0 y `npm test` **486/486**, cero fallidas/omitidas/canceladas (`/private/tmp/captura-a78-{build,lint,unit}.log`). La API global post-CA-027 terminó **1489/1489** en diecinueve grupos aislados (principal **1367/1367**), cero fallidas/omitidas/canceladas, salida 0 y bases eliminadas (`/private/tmp/captura-api-global-ca027-rerun.log`). El primer arranque de esa global no ejecutó pruebas por puerto PostgreSQL predeterminado distinto del contenedor; se relanzó con el puerto publicado. Este verde no acredita la migración administrativa 168, aún no integrada en este corte.


### Corte a82 · recepción global, CA-033 y ruta legada

La migración 168 añadió la función controlada `admin_set_global_reception` para asignar, retirar y reactivar la recepción global desde Configuración de usuarios, con motivo, permiso `configuracion.usuarios`, una sola identidad de contexto por usuario y sin automodificación. La capacidad de capturar sigue exigiendo `ordenes.crear` de alcance laboratorio además de `orders.create` del contexto; leer órdenes exige `ordenes.leer`. Los contextos legados sin `capture_duty='reception'` conservan lectura histórica y no ofrecen alta. Referencias, catálogo, colores, solicitantes y preparación rechazan al actor sin permiso de creación. El navegador administrativo pasó **1/1**; las focales CA-027 finales pasaron **3/3** de asignación y **2/2** de permisos/preparación, en bases aisladas eliminadas.

CA-033 quedó probado tanto en alta nativa como en `POST /api/v1/orders`: el servidor toma la sucursal activa del vínculo del dentista, rechaza el campo elegido por navegador, responde 409 cuando falta la sucursal obligatoria o la decisión de política, y 422 `SUCURSAL_INVALIDA` cuando el vínculo apunta a una desactivada. En la ruta legada se corrigieron dos defectos reproducidos: un actor sin `ordenes.crear` podía obtener 201, y una clínica con sucursal obligatoria sin vínculo también obtenía 201. La focal final legado pasó **2/2**, incluido recibo idempotente tras desactivar una sucursal y 403 si se revoca el permiso. La focal nativa CA-033 pasó **4/4**; compatibilidad legado **26/26** y actores **5/5** en bases separadas. `captura-actores.test.js` tiene grupo propio porque cambia la política de sucursal de la clínica usada por otros tests. CA-032 alcance de alta rápida pasó en navegador aislado **1/1**: sucursal obligatoria, vínculo sin correo y ocultamiento en contexto restringido. La base se eliminó.

Verificación integrada final de este corte, Node 22: build y lint salida 0; unitarias **486/486**, cero fallidas/omitidas/canceladas (`/private/tmp/captura-a82-final-{build,lint,unit}.log`). API global **1499/1499** en **24** grupos aislados, principal **1362/1362**, cero fallidas/omitidas/canceladas, salida 0 y bases eliminadas (`/private/tmp/captura-api-global-a82.log`). `git diff --check` salió 0 y el índice siguió vacío. La migración 168 pasó aislamiento de BD y una instalación limpia sin semillas antes de este corte; las modificaciones posteriores no cambiaron SQL. La global a79 había fallado 5 casos por un fixture que duplicaba recepción global; la global a80 falló 5 por un helper de lectura con actor interno sin `grants`; ambas causas se corrigieron y las focales 5/5 y 10/10 pasaron. La global a81 fue 1497/1497 antes de incorporar la ruta legada y la separación de fixtures. No atribuir a a82 la matriz P7 ni los cambios posteriores de UI.

La SPEC sigue incompleta: CA-015/016 y la aceptación de los 244 CA requieren conciliación por fila; CA-034 se reconcilia con AUD-24; CA-055/057, CA-185 y R-195 conservan límites ya descritos. Faltan las siete fuentes clínicas CA-000, prueba física R-143, contrato Inventarios DEC-CAP-88/material UP y validación exocad con DentalDB/WorkParams reales. Sin commit, push, merge, PR ni despliegue.


### Corte a83 · matriz P7/L3/L12 y trazabilidad total

CA-015/016 sigue parcial. P7 añadió prueba HTTP de exportación sin `ordenes.exportar_pacientes` en grupo propio: 2/2; la SPEC reconcilió CA-034/R-34/V-323/L22/A11 con AUD-24: exportación general permitida omite Paciente, mientras la solicitud expresa de pacientes exige el permiso. L3/L12 ocultan alta rápida y repetición al usar un contexto legado de solo lectura; se alineó la ayuda. La prueba de presentación pasó 2/2 y el navegador CA-027 final 1/1 con base aislada eliminada. Los intentos de navegador anteriores fallaron por esperas de un fixture histórico inexistente; se retiró esa dependencia del test. No atribuir estas focales al cierre de toda la matriz.

Verificación integrada posterior: build/lint salida 0, `npm test` 488/488 sin fallas ni omisiones (`/private/tmp/captura-a83-{build,lint,unit}.log`); `npm run test:api` 1501/1501 en 25 grupos aislados, principal 1362/1362, sin fallas, omisiones ni cancelaciones, salida 0 y bases eliminadas (`/private/tmp/captura-api-global-a83.log`). `git diff --check` salió 0. La auditoría estática añadió `CAPTURA-TRAZABILIDAD-CA-004.md`: ya hay dictamen para los 244 criterios; eso no es aceptación integral. CA-154 sigue sin puente exportable por decisión de bloqueo hasta pruebas reales; CA-248 carece de tope configurable pese a la decisión aprobada DEC-CAP-97. Continúan pendientes los bloqueos clínicos y externos del corte a82. Sin commit, push, merge, PR ni despliegue.


### Corte a84 · CA-248 tope de cantidad por línea

CA-248 quedó implementado y verificado en la fila correspondiente de [la conciliación](../specs/CONCILIACION-CAPTURA-ORDEN.md). El ámbito versionado `captura.cantidades` admite un tope entero positivo o `null` para ausencia de tope; el servidor lee el ámbito del laboratorio al guardar. La pantalla presenta el límite y muestra exactamente «La cantidad máxima es 50.» al teclear 51 con tope 50, sin recortar. El validador aplica el tope solo a cantidades tecleadas por línea, no a las derivadas del odontograma. Si el tope baja, una edición de otro campo conserva una cantidad histórica sin cambio; una cantidad nueva superior se rechaza. No se creó migración: se usa el almacén genérico de ajustes versionados existente.

Verificación con Node 22 y arnés aislado: focal API **2/2** (alta, alta directa, edición, preservación histórica, 50/51, 120 sin tope y decimal), navegador **1/1** (50/51 y 120), pruebas puras/UI focales **12/12**, `npm run build` y `npm run lint` con salida 0. `npm test` global **493/493** (`/private/tmp/captura-a84-unit.log`); `npm run test:api` global **1503/1503** en **26** grupos, principal **1362/1362** (`/private/tmp/captura-a84-api.log`). En ambas globales: cero fallidas, omitidas y canceladas; salida 0. Las bases del arnés se eliminaron. Los primeros intentos focales detectaron el defecto de preservación histórica y dos problemas del fixture/selector de navegador; se corrigieron y repitieron hasta verde, sin ocultarlos. Aislamiento de BD e instalación sin semillas no se repitieron en a84 porque no hubo cambio de esquema; conservan la evidencia del corte a82. `git diff --check` salió 0. La SPEC integral sigue pendiente: solo CA-248 está marcado verificado en la tabla de 244; CA-154, fuentes clínicas y contratos/pruebas externos permanecen abiertos. Sin commit, push, merge, PR ni despliegue.


### Corte a85 · certificación por lote de criterios ya implementados

Se revisaron independientemente dieciocho criterios con evidencia directa o sustancial. Cinco filas adicionales quedaron verificadas en la matriz con aserciones y ejecución vigentes: CA-145 (límites de archivos), CA-146 (foto limpia y cuatro vistas), CA-182 (precedencia de estados), CA-212 (reenvío idempotente) y CA-218 (errores agregados sin escritura). Con CA-248 son **6/244 verificados; 238 pendientes**. El porcentaje de cierre formal es 2,5 % (6 ÷ 244); no representa el porcentaje de código construido. La auditoría estática conserva muchas piezas parciales. CA-160 requiere aserción de ambos eventos en una operación y presupuesto visible a clínica; los demás candidatos revisados tienen faltantes precisos en sus bloques de trazabilidad. No se cambió producto ni se ejecutaron nuevas suites por esta conciliación documental: la evidencia ejecutada usada es build/lint 0, unitarias 493/493, API 1503/1503 de a84 y navegador CA-146 1/1 del corte anterior. `git diff --check` y referencias documentales se verifican al cerrar este corte. Sin commit, push, merge, PR ni despliegue.


### Reorganización propuesta · 2026-10-13

El [plan de cierre por sprints](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) deja S1 (CA-149/246, enlaces de escaneo) definido para autorización. Esta intervención fue solo documental: ningún sprint ni tarea de implementación está en curso, y no se cambió código ni se ejecutaron suites. El corte a85 sigue siendo la última evidencia funcional.


### S1 · corte de diagnóstico antes del cierre (2026-10-13)

David autorizó ejecutar S1 y reiteró autorización para sus comandos. Tareas 1–5 implementadas o certificadas; única corrección funcional: el historial de enlaces muestra la fecha de alta con `<time>`. Se reforzaron los casos API de URL/código/mensaje/no persistencia, autor/fecha/retiro del primer enlace/eventos/versiones, envío usando solo enlace vigente y reemplazo/adicional; navegador aislado confirmó V-347, historial y fecha. Focales finales: validador puro 5/5, `captura-escaneo` 6/6, `captura-estados` 2/2 y navegador `erp-captura-nativa` 1/1; build/lint salida 0, unitarias con Node 22 493/493.

La primera API global terminó con 1362/1363 en el grupo principal (1 fallo), tras pasar los 25 grupos previos. La salida del comando quedó truncada; **no se atribuye aún el fallo**. La focal `captura-escaneo` repetida tras la global pasó 6/6. Se ejecuta de nuevo únicamente el grupo principal con salida íntegra en `/private/tmp/captura-s1-api-main2.log` para diagnosticar. CA-149/246 siguen pendientes en la matriz hasta resolver ese resultado. La primera invocación de `npm test` usó accidentalmente Node predeterminado distinto de 22 y falló por la guarda de versión; la repetición con Node 22 pasó 493/493. No se hizo commit, push, merge, PR ni despliegue.


### Cierre S1 · enlaces de escaneo (2026-10-13)

**Tareas terminadas frente a comprometidas: 5/5.** T1 precisó 422/400, código, mensaje y no persistencia para `http`, credenciales, puerto incluso 443, barra inversa, invisibles y 2,049 caracteres; T2 probó autor, fecha, retiro del primer enlace, eventos y revisiones sin cambio; T3 probó envío sin elementos declarados usando el enlace vigente y lectura posterior; T4 probó reemplazo por omisión, adicional, histórico 409, metadatos, eventos y versiones; T5 observó V-347, opción adicional e historial en navegador.

**Cambio funcional:** `CapturaArchivosPanel.jsx` enseña la fecha de alta junto al autor de cada enlace. Las otras cuatro tareas reforzaron o certificaron funciones existentes; no se atribuyen como construcción nueva. La matriz queda CA-149/246 `verificado` (8/244 formal, 236 pendientes; no es porcentaje de construcción).

**Pruebas ejecutadas:** `captura-escaneo.test.mjs` 5/5; `captura-escaneo.test.js` focal final 6/6; `captura-estados.test.js` 2/2; `erp-captura-nativa.e2e.mjs` final 1/1; `npm test` Node 22 493/493; build y lint Node 22 salida 0. En cada focal DB/navegador el arnés creó y eliminó base propia. La primera API global `npm run test:api` pasó sus 25 grupos aislados, pero el principal fue 1362/1363 con un fallo cuya identidad se perdió por truncamiento de la salida. La repetición diagnóstica exclusiva del principal guardó `/private/tmp/captura-s1-api-main2.log` y pasó 1363/1363, cero fallos/omitidas/canceladas. Esta evidencia **no equivale a una única corrida global completamente verde**; el fallo inicial es un riesgo no reproducido. La focal nueva de retiro fue ejecutada después y pasó. La primera invocación de unitarias usó Node distinto de 22 y falló por la guarda de versión; se repitió con Node 22 y pasó 493/493.

**No ejecutadas por alcance:** `test:db-isolation` e instalación limpia, porque S1 no cambió esquema ni migraciones. Sin commit, push, merge, PR, despliegue ni datos reales. La siguiente unidad es definir S2 (CA-015/016) con 3–5 tareas pequeñas y un único criterio operativo antes de editar código; los bloqueos externos del plan siguen separados.


### Cierre S2 · permisos L4/L5/L9/L10 (2026-10-13)

**Tareas terminadas frente a comprometidas: 3/3.** T1 L4/L5 agregó aserciones API para Recepción con lectura permitida y aceptación/devolución 403 sin `order_id` ni escritura; la misma suite conserva éxitos de Administración. T2 L9/L10 agregó contextos reales de Recepción y Coordinación: Recepción ve la orden pero no cancela; Coordinación cancela y recibe 403 sin datos ni cambio de estado para descancelar, reabrir y anular devolución; Administración descancela. Los éxitos existentes de reabrir/anular se ejecutaron en la API global. T3 añadió navegador de tres actores: Recepción sin revisión/cancelación, Coordinación con revisión/cancelación, Administración con revisión/cancelación y descancelación visible tras cancelar. La prueba de coherencia existente de SPEC, guarda, capacidades, acciones y texto de ayuda pasó 2/2. Se ejecutó una tarea a la vez.

**Cambio funcional:** ninguno en el producto; se certificó el comportamiento existente con aserciones más precisas. [La matriz](../specs/CONCILIACION-CAPTURA-ORDEN.md) conserva CA-015/016 en `pendiente` con evidencia parcial S2: faltan las demás filas de §3.3–3.5 y la batería por fila. S2 no suma filas integrales verificadas.

**Pruebas aprobadas:** focal revisión 6/6, focal estado/L9 4/4, navegador S2 1/1, coherencia de ayuda 2/2, unitarias 493/493 (`/private/tmp/captura-s2-unit.log`), build y lint salida 0 (`/private/tmp/captura-s2-{build,lint}.log`), API global 1504/1504 en 26 grupos, principal 1363/1363 (`/private/tmp/captura-s2-api.log`). Finales: cero fallidas, omitidas y canceladas. Cada base del arnés aislado se eliminó. El primer intento de la focal revisión falló al compilar por una variable duplicada del test; el primer navegador ampliado falló por selector ambiguo. Ambos defectos de prueba se corrigieron y sus focales se repitieron hasta verde. `git diff --check` salió 0; índice vacío y HEAD `4a4e4b9` en `feat/captura-f1-validacion`.

**No ejecutadas:** `npm ci` (dependencias ya instaladas, sin cambio de manifiesto), `test:db-isolation` e instalación sin semillas (sin cambio de esquema/migración). Bloqueo de aceptación: CA-015/016 completos exigen recorrer el resto de §3.3–3.5, fuera del recorte S2; no se abrió auditoría general. Sin commit, push, merge, PR, despliegue ni datos reales.


### S2-A · aceptación de CA-015/016 antes de S3 (2026-10-13)

David pidió priorizar los pendientes integrales de CA-015/016. [Inventario de las 64 filas de §3.3–3.5](CAPTURA-S2A-PERMISOS.md) terminado (tarea 1/5): 12 de datos de laboratorio, 15 de datos de portal, 22 acciones de laboratorio y 15 acciones de portal. Las pruebas existentes se clasificaron como evidencia parcial sin atribuirles cierre integral. Tarea 2/5, visibilidad de datos, en curso; ninguna otra tarea ni S3 se inició. Rama `feat/captura-f1-validacion`, HEAD `4a4e4b9`, índice vacío; 638 entradas previas en el estado del worktree, conservadas.

**Avance de tarea 2.** La focal [DTO contextual](../../production-board-v2/apps/api/test-erp/captura-permisos-dto-contextos.test.js) ahora revoca `orders.read` a los cuatro contextos de un mismo usuario y exige 403 sin campos ni texto clínico; pasó 1/1 en base desechable `s2a_dto`. La nueva [focal de notas](../../production-board-v2/apps/api/test-erp/captura-s2a-notas.test.js) pasó 1/1 en `s2a_notas`: cinco roles escriben, tres reciben 403 sin escritura, los ocho leen, y un usuario portal recibe 403 en lectura/escritura sin texto interno. Entró como grupo propio en `dev/erp/test-api.mjs`. Dos intentos de añadir Historia al mismo fixture dieron 404 por alcance; se usó el fixture de [CA-215](../../production-board-v2/apps/api/test-erp/captura-ca215-historia.test.js), donde el portal sí alcanza la orden, y su focal pasó 3/3 en `s2a_historia`: laboratorio ve el evento y su texto, personal y administrador de clínica no. Las tres bases fueron eliminadas por el arnés. CA-015/016 siguen pendientes y S2-A tarea 2 sigue en curso; estas focales no actualizan el total de API global de S2.

**VP12.** Nueva [focal de solicitantes](../../production-board-v2/apps/api/test-erp/captura-s2a-solicitantes.test.js) 1/1 en `s2a_solicitantes`: administrador ve solo dentistas de su clínica; personal restringido por dentista o por sucursal y el dentista ven solo el asignado; independiente ve el suyo; ningún actor portal entra al directorio general; revocar `orders.read` da 403 sin lista. La primera ejecución falló porque la semilla ya vinculaba más de un dentista a la clínica y el oráculo esperaba solo dos; se corrigió el oráculo para contar los vínculos activos reales, sin cambiar producto. La ampliación de sucursal también pasó 1/1. Base eliminada. Falta pantalla para VP12. La corrida API integrada que comenzó antes de añadir esta focal no la contiene; se acreditará por separado hasta una nueva integrada.

**Regresión de este corte.** `npm run test:api` con Node 22 y arnés aislado terminó **1506/1506** en **27 grupos**, principal **1364/1364**, cero fallidas/omitidas/canceladas (`/private/tmp/captura-s2a-api.log`); el arnés eliminó las bases. Incluye DTO, notas y la ampliación de Historia; no incluye la focal VP12, creada después del arranque del runner. `npm test` pasó **493/493** (`/private/tmp/captura-s2a-unit.log`); build y lint salieron 0 (`/private/tmp/captura-s2a-{build,lint}.log`). No se atribuye cierre integral a CA-015/016. `test:db-isolation` no se ejecutó por no haber esquema ni migración nuevos.

**Navegador VP12.** [Focal real OIDC/API/web](../../production-board-v2/tests/captura-s2a-solicitantes.e2e.mjs) pasó **1/1** con cuatro contextos del portal: el selector de solicitante mostró solo los dentistas permitidos para administrador, personal restringido, dentista de clínica e independiente. El arnés creó y eliminó `s2a_solicitantes_ui`, puertos 3027/3127. Sigue pendiente cotejar el texto de ayuda de esa fila y las demás pantallas de §3.3; el resto de `test:db-isolation` no se ejecutó por no haber esquema nuevo.

**Brecha funcional de aceptación en tarea 2.** VP07/P11 exigen cuenta de solo lectura del portal según política y actor. La ruta interna de `dentistas/estado-cuenta` exige permiso económico del laboratorio y la vista previa interna prueba esa política, pero no se encontró una ruta contextual de cuenta del portal de Captura. No se declara P11 probado ni CA-015/016 verificados. La tarea 2 sigue en curso; las tareas 3–5 y S3 no empezaron. No hay bloqueo de herramientas ni autorización pendiente.

**Corte VP07/P11, S2-A tarea 2 en curso (2026-10-13).** Se añadió `/api/v1/captura/cuenta` con cliente resuelto desde el contexto de la sesión, permiso `orders.read` y `orders.economy.read`, política confirmada `estado_cuenta` para administrador de clínica, y respuesta de solo lectura de saldo, órdenes con cargo, pagos y notas de crédito. La nueva vista `CuentaPortalCaptura` y su ayuda aparecen en Captura para administrador habilitado e independiente; personal y dentista de clínica no reciben el panel, aunque se les conceda economía por error. [Focal API](../../production-board-v2/apps/api/test-erp/captura-s2a-cuenta.test.js) **1/1**, base `s2a_cuenta` eliminada: 200 de ambos positivos, 403 sin DTO para ambos negativos, política apagada, revocación y contexto ajeno; saldo, vencido e importes por orden conciliados con la cuenta interna. [Navegador OIDC/API/DB](../../production-board-v2/tests/captura-s2a-cuenta.e2e.mjs) **1/1**, base `s2a_cuenta_ui` eliminada: cuatro contextos y panel visible solo en los positivos. Build y lint salida 0; unitarias con Node 22 **493/493**, cero fallas/omitidas/canceladas (`/private/tmp/captura-s2a-cuenta-unit.log`). Un primer intento de la focal API falló por editar directamente una política protegida en el fixture; se corrigió para usar el comando público y pasó. La primera corrida de unitarias con el Node del shell falló por requisitos de versión de `tests/config.test.mjs`; se repitió con Node 22 y pasó. `npm run test:api` con Node 22 y arnés aislado terminó **1508/1508** en **29 grupos**, principal **1364/1364**, cero fallidas/omitidas/canceladas; el arnés eliminó las bases. La focal API se repitió 1/1 después de añadir comparación por orden con la cuenta interna; el navegador se repitió 1/1 con filas de cargos y ayuda visibles. VP07/P11 quedan parciales por casos completos de nota de crédito y saldo por decidir; las otras filas de visibilidad aún requieren su propio cotejo. CA-015/016 siguen pendientes; tarea 2 continúa. Sin commit, push, merge, PR ni despliegue.

No ejecutadas en este corte: `npm ci` (dependencias y manifiestos sin cambio), `test:db-isolation` e instalación sin semillas (sin cambios de esquema o migración). Bloqueos externos: ninguno. El pendiente de VP07/P11 es funcional y verificable con la misma base sintética; no abre otra fase.

### S2-A · continuación de la tarea 2 (2026-10-13)

**Compromiso y estado:** 1/5 tareas terminadas (inventario); tarea 2/5 de visibilidad en curso; tareas 3–5 sin iniciar; S3 sin iniciar. [Inventario por fila](CAPTURA-S2A-PERMISOS.md) actualizado en el último corte: VL06–08, VL10–11, VP07–14 y P11 tienen aceptación API/DTO y UI/ayuda; CA-015/016 integrales siguen pendientes. El resto de §3.3–3.5 conserva sus brechas, sin abrir auditoría general.

Git al final de este tramo: rama `feat/captura-f1-validacion`, HEAD base `4a4e4b9`, índice vacío; 643 entradas modificadas o sin seguimiento en el worktree, incluidas las previas, conservadas. `git diff --check` salió 0.

La cuenta del portal ahora tiene prueba HTTP aislada **2/2** en `s2a_cuenta_pd`: suma, vencido y cargos se cotejan con la cuenta interna; una nota de crédito de Finanzas baja el saldo; pago, cancelación con saldo «en revisión» y decisión de cobrar recorren comandos reales. El navegador de cuenta anterior conserva **1/1** para cuatro actores, panel, cargos y ayuda. El selector de solicitantes tiene API **1/1** en `s2a_solicitantes_rev`, con revocación individual de los cuatro contextos, y navegador **1/1** en `s2a_solicitantes_help`, con opciones y texto de ayuda en los cuatro. El DTO contextual pasó **1/1** en `s2a_dto_independent`: independiente con orden propia, 404 sin datos fuera de cliente para cuatro portales y 403 sin DTO tras revocar `orders.read` a los cinco contextos. Cada base fue eliminada.

**Cambio funcional adicional:** Captura muestra las notas internas existentes al laboratorio en un panel propio, y su ayuda explica lectura/escritura y privacidad. El portal no recibe el panel. La focal HTTP de notas anterior conserva **1/1**; el navegador S2-A `s2a_notas_ui` pasó **1/1**: Recepción crea la nota, Coordinación y Administración la leen, el portal no ve panel ni texto y la ayuda coincide. La prueba de navegador S2 conserva sus comprobaciones de L4/L5/L9/L10. Build y lint salieron 0 tras el cambio; unitarias **493/493**, cero fallidas/omitidas/canceladas (`/private/tmp/captura-s2a-unit-next.log`).

La primera invocación de API global de este tramo usó el proyecto Docker predeterminado, cuyo contenedor estaba detenido: terminó antes de ejecutar pruebas. Se repitió con `ERP_COMPOSE_PROJECT=inovatech-captura-20261011`, base y OIDC del arnés; `/private/tmp/captura-s2a-api-next2.log` terminó **1509/1509** en **29 grupos**, principal **1364/1364**, cero fallidas/omitidas/canceladas, salida 0 y bases eliminadas. No hubo esquema o migración nuevos; `test:db-isolation` e instalación sin semillas siguen no ejecutadas por alcance. Sin commit, push, merge, PR, despliegue ni datos reales.

**Archivos en la misma tarea 2, después de la integrada.** Nueva focal `captura-s2a-archivos-visibilidad.test.js` **1/1** en `s2a_archivos_lab`, base eliminada: cuatro actores del portal leen archivo compartido propio; solo administrador e independiente leen comercial; ninguno recibe interno. Administración del laboratorio ve las tres clases; Técnico con solo `produccion.leer` y Calidad con solo `calidad.leer` leen los operativos/internos, y pierden la lista al revocar su última vía. Finanzas ve comercial y lo pierde al revocar ambos permisos económicos, sin perder lectura operativa. Lista y contenido se cotejan; otro cliente es 403 sin lista, revocar economía oculta comercial y revocar lectura da 403 sin lista. Se aisló como grupo `api_s2a_archivos` para la próxima integrada. Los intentos previos fallaron por un código de independiente supuesto, comparación de cuerpo binario con el tipo incorrecto y expectativa 404 en una ruta que responde 403; se corrigió el fixture/oráculo, no el producto. El navegador `s2a_archivos_ui2` pasó **1/1** con los cuatro portales y Administración del laboratorio: filas visibles de cada clase y ayuda coinciden con el servidor. El primer intento de navegador falló por selector ambiguo de nombre repetido en botones; se precisó y repitió. Ambas bases se eliminaron. VL07/08 y VP09–11 quedaron completas por API y UI en el inventario. Ninguna de estas focales está incluida en 1509/1509.

**Privacidad de notas VP08.** La focal API de notas se amplió a los cuatro tipos de portal con una orden alcanzable por el independiente: `s2a_notas_four` **1/1**, 403 sin lista ni texto y cero escritura en cada actor. El navegador de archivos se amplió con una nota interna real por orden y pasó **1/1** en `s2a_archivos_notas_ui`: laboratorio la lee, los cuatro portales no ven panel ni texto. Ambas bases se eliminaron. VP08 se completó por API y UI; L15 sigue parcial. Estas repeticiones tampoco están en la integrada 1509/1509.

**Historia VP13.** El navegador de archivos/notas se amplió con lectura HTTP y apertura real de Historia para cuatro portales; `s2a_historia_ui3` **1/1**, base eliminada. Cada portal recibe un evento de archivo compartido; solo administrador e independiente reciben además el comercial; nadie recibe nota interna ni bitácora de salidas. Otro cliente devuelve 404 sin lista y revocar `orders.read` da 403 sin DTO en los cuatro contextos. El panel muestra los eventos permitidos y nunca el texto privado. VP13 quedó completa en el inventario; VL10 requiere diferenciar `ordenes.leer` de `auditoria.leer`. Esta focal tampoco está incluida en la API integrada 1509/1509.

**Chat VP14 y P15 parcial.** La misma focal real OIDC/API/BD `s2a_chat_ui` pasó **1/1** y eliminó su base: cuatro portales leen el mensaje del laboratorio, escriben una respuesta, abren el panel y ven solo el hilo compartido. Fuera de cliente y al revocar lectura reciben 403 sin hilo; no llegan notas internas ni campos de costos/remuneración. VP14 quedó completa en visibilidad. P15 aún requiere probar cerrado en solo lectura para cada actor; no se inicia la tarea 4 mientras la 2 siga abierta.

**Datos operativos y clínicos, VP02–04 parciales.** La focal de navegador amplió su cotejo: los cuatro actores de portal y Administración del laboratorio ven la referencia del paciente y la instrucción común de su orden sintética. El primer intento leyó el formulario antes de completar la carga y falló; tras esperar la fila del archivo, `s2a_clinical_ui2` pasó **1/1** y el arnés eliminó la base. Las columnas UI de VP02–04 pasan de F a P; aún faltan campos operativos, detalle clínico estructurado y autor/versiones de instrucciones. No se declara cerrada la tarea 2.

**Historia y chat del laboratorio, VL10/VL11 parciales.** La focal API de archivos se amplió: los ocho roles sembrados leen y escriben chat; tras revocar `ordenes.leer` a Técnico y Calidad, lectura y escritura dan 403 sin nuevo mensaje. `s2a_lab_chat` pasó **1/1** y eliminó su base. La ampliación de navegador/API con órdenes nativas verifica que los ocho leen Historia con archivo y nota interna y leen el chat; Logística no entra a auditoría general (403), Administración sí (200), y revocar lectura a Logística retira Historia y chat sin DTO. `s2a_lab_native2` pasó **1/1** y eliminó su base. Dos intentos previos fallaron por fixtures: uno usó órdenes heredadas para Historia nativa; el otro intentó duplicar un contexto global de recepción. Se corrigió el fixture sin cambiar producto. VL10 queda API completa y UI parcial. La tarea 2 sigue en curso.

**Ampliación VL11.** En `s2a_lab_native6` **1/1**, los ocho roles leyeron y escribieron en chat de orden nativa; se comprobó el total de mensajes persistidos. Una segunda orden nativa en borrador privado rechazó el hilo para siete usuarios ajenos (403 sin lista); su dueño recibió 409 de chat no disponible. Revocar `ordenes.leer` quitó el hilo del rol probado. La base se eliminó. VL11 tiene API completa y UI parcial: solo Administración fue comprobada en pantalla. Los intentos previos del fixture fallaron por omitir valores nulos de envío y luego el trabajo obligatorio del borrador; se completó el fixture sintético y pasó, sin cambiar el producto.

**Costos prohibidos, VL12/VP15 parciales.** `s2a_cost_fields` **1/1** comprobó que el detalle nativo, Historia y chat carecen de claves `internal_cost` y `remuneration` para ocho roles del laboratorio y cuatro actores del portal. La base se eliminó. Falta cotejar las rutas económicas de Captura y la pantalla antes de cerrar ambas filas.

**VL01, Técnico y revocación.** Se sospechó un hueco en la comprobación de lectura del contexto Técnico. La reproducción aislada `s2a_tech_scope` pasó **2/2**: el Técnico asignado leyó la orden y, al revocar `ordenes.leer`, obtuvo 403 sin DTO. No hubo defecto funcional que corregir; VL01 continúa parcial porque faltan campos operativos y el resto de roles.

**VL09, directorio.** La focal `s2a_lab_directory` pasó **2/2**: Administración, Recepción, Coordinación, Finanzas, Logística y Dirección leen clientes y dentistas; Técnico y Calidad reciben 403 sin lista; revocar `dentistas.leer` a Logística cierra ambas listas con 403. La base se eliminó. VL09 sigue parcial porque faltan referencias y pantalla de Captura por cada rol.

**VL10/VL11, pantalla y ayuda.** `s2a_lab_ui_help` pasó **1/1** en navegador real OIDC: Administración, Recepción, Coordinación, Técnico, Calidad, Finanzas, Logística y Dirección abrieron Historia y chat de la orden nativa y vieron el evento privado y mensaje compartido; Administración cotejó los textos de ayuda de ambas funciones. La base se eliminó. Con la evidencia HTTP anterior, VL10 y VL11 quedan V/V en el inventario. L20 continúa en la tarea de acciones del laboratorio: faltan estado cerrado y escritura desde la pantalla.

**Importes y cotización parcial.** La focal `captura-ca015-p10.test.js` se amplió con orden y contexto independientes, cotización previa de pedido nuevo por renglón, precio guardado, revocación económica, presupuesto visible según política y laboratorio de Finanzas/Dirección frente a Recepción/Técnico. La primera corrida de la ampliación falló porque la semilla mantiene deshabilitado el portal independiente; se habilitó mediante configuración sintética de la base de prueba y `s2a_money_ind3` pasó **4/4**. La siguiente `s2a_money_lab` pasó **4/4** tras añadir los roles del laboratorio, con bases eliminadas. VL03, VP05 y VP06 siguen parciales por desglose/casos de pantalla; los resultados refuerzan su evidencia API. No se cambió el producto en este corte.

**VP01, sucursal.** La focal nativa/navegador `s2a_branch_scope` pasó **1/1** y eliminó su base. El personal de clínica con alcance asignado a otra sucursal recibió 404 sin cabecera ni trabajos; al restaurar su sucursal recibió 200 y abrió la orden en pantalla. Sumado al 404 fuera de cliente, 403 tras revocación y la política de presupuestos de la focal monetaria 4/4, VP01 queda API completa y UI parcial: falta cotejo de lista y ayuda de alcance.

**API integrada de este corte.** `npm run test:api` con proyecto Docker y puertos explícitos del arnés terminó con salida **0** en **30 grupos aislados**; el principal pasó **1364/1364**, cero fallidas, omitidas o canceladas. Los grupos nuevos de archivos, directorio, DTO y cotización pasaron dentro del runner; todas las bases se eliminaron. Esta corrida precede a la ampliación de navegador `s2a_branch_scope`, que se verificó 1/1 por separado. No implica cierre de S2-A ni de CA-015/016.

**VL05, cuenta interna.** La focal de cuenta se amplió según la ubicación que fija §3.3.1: Finanzas fuera de Captura. El primer intento esperó un campo `pagos` que el contrato real llama `movimientos`; se corrigió el oráculo. `s2a_lab_account2` pasó **3/3**: Administración, Finanzas y Dirección leen resumen/cargos/movimientos; Recepción, Técnico y Finanzas tras revocación de las dos vías económicas reciben 403 sin DTO. La base se eliminó. VL05 queda API completa y pantalla de Finanzas pendiente; no se agregó una cuenta interna a Captura.

**VL04, defecto de cotización previa.** La focal L6 reprodujo un **200 con desglose completo** para un actor de laboratorio con `finanzas.leer` pero sin `ordenes.revisar`, contrario a §3.3.1. Se añadió la comprobación de revisión en `GET /captura/ordenes/:id/cotizacion/preview` para contextos del laboratorio. `s2a_quote_fix` pasó **3/3**: Administración 200, Coordinación lee conceptos/faltantes sin importes en Revisión, Recepción 403 y economía sola 403 sin DTO previo. El portal conserva su autoridad independiente: `s2a_quote_portal` pasó **11/11** entre P10 y comercial. Bases eliminadas. VL04 queda API completa y pantalla/ayuda pendiente; esto se hizo después de la integrada de 30 grupos, así que aún no hay integrada posterior al cambio funcional.

**Verificación posterior al cambio funcional.** Build y lint salieron 0; `npm test` con Node 22 pasó **493/493**, cero fallidas/omitidas/canceladas. Git: misma rama y HEAD `4a4e4b9`, índice vacío; `git diff --check` 0. Hay 645 entradas modificadas o sin seguimiento en el worktree compartido, incluidas las anteriores; no se descartaron ni se incluyeron en un commit. El cambio de cotización sigue pendiente de API global posterior, aunque sus focales afectadas pasaron 3/3 y 11/11.

**Ayuda VL04.** El texto de cotización ahora explica que la vista previa del laboratorio requiere revisión y economía, y que Coordinación sin economía ve conceptos/faltantes sin precio. La focal de navegador `s2a_quote_help` pasó **1/1**: Revisión aparece a Coordinación y Administración, no a Recepción, y la ayuda actualizada coincide. Base eliminada. VL04 queda UI parcial hasta mostrar una cotización económica real en la pantalla de Administración y ausencia de importe en la de Coordinación.

**VP01, pantalla y ayuda.** Se añadió al navegador una navegación directa a una orden de otro cliente por cada uno de los cuatro actores de portal. El primer intento esperaba un aviso visual que la página no presenta y agotó 30 s; se corrigió el oráculo para esperar el 404 real de la API y comprobar ausencia de datos ajenos en pantalla. `s2a_scope_ui2` pasó **1/1**; los cuatro abren después su orden propia y Administración coteja la ayuda de alcance por contexto, sucursal y presupuestos. Base eliminada. VP01 queda V/V.

**VL04, pantalla económica real.** La API de cotización previa corrigió el hueco de revisión, y el DTO ahora indica `commercialAccess.canPreview` para que Finanzas, con economía pero sin `ordenes.revisar`, pueda consultar la cotización guardada sin lanzar una vista previa prohibida. El navegador `s2a_quote_ui4` pasó **1/1** en base aislada eliminada: Administración ve una vista previa real de $100.00, Coordinación y Recepción no ven el panel económico, Finanzas ve la cotización guardada sin vista previa ni error. Se cotejó la ayuda. El primer intento de la ampliación tuvo una configuración comercial sintética incompleta; después se completó el fixture. El siguiente falló por un selector ambiguo entre título y leyenda de tabla; se ajustó el selector. VL04 queda V/V.

**Regresión API posterior a la corrección de cotización.** `npm run test:api` terminó con salida **0** en **30 grupos aislados**; el principal pasó **1364/1364**, cero fallidas, omitidas o canceladas, y el arnés eliminó las bases. Build y lint posteriores salieron 0. La focal de Historia de instrucciones `s2a_instruction_history` pasó **3/3** en base eliminada: una edición real aplicada desde una solicitud clínica aparece a personal con diferencias antes/después, autor y fecha. VP04 sigue parcial; el corte siguiente amplió los actores.

**Ampliación clínica y de Historia.** `s2a_instruction_roles` pasó **3/3** en base aislada eliminada: administrador, personal y dentista de clínica leen el evento real de cambio de instrucciones con diferencia, autor y fecha. Independiente y pantalla siguen pendientes. `s2a_clinical_roles3` pasó **3/3**: ocho roles del laboratorio reciben el mismo detalle clínico que el dentista de clínica, incluido estado dental ausente y diente de la línea; el Técnico recuperó su lectura mediante concesión sintética después de la prueba previa que la revocaba. Un primer fixture de color arbitrario fue rechazado por `DETALLE_CLINICO_INVALIDO` al COMMIT, y se retiró; el segundo intento encontró la revocación previa del Técnico, corregida con la concesión explícita. VL01/02 siguen parciales hasta cubrir todos los campos y pantalla.

**VL05, pantalla de Finanzas parcial.** La focal de navegador `s2a_finance_account` pasó **1/1**: Finanzas muestra cargo, pago, nota de crédito, reverso y saldo conciliado del cliente sintético; base eliminada. La ejecución completa de `erp-finanzas.e2e.mjs` pasó **8/9** y falló en el caso no relacionado de economía del flujo al esperar `fin-flujo-tabla` 15 s; el caso de estado de cuenta sí pasó 1/1. Se registra la falla puntual sin convertirla en auditoría general. Quedan roles y ayuda de pantalla para VL05.

**VP06, cotización portal en navegador.** `s2a_quote_portal_ui3` pasó **1/1** en arnés aislado, base eliminada: administrador ve costo de 1100, recotización de 1150 y conversión de presupuesto de 2300; personal valida la propuesta sin tabla ni importes. El primer intento del fixture carecía del deber explícito `capture_duty='reception'` para el laboratorio; el segundo omitía confirmar los enlaces de escaneo vigentes al publicar. Se actualizaron fixture, calendario y políticas sintéticas; no hubo cambio funcional de producto. Independiente y dentista en pantalla siguen pendientes.

**VL09, directorio del laboratorio.** La focal de navegador `s2a_lab_directory_ui2` pasó **1/1**: seis roles con `dentistas.leer` abren el módulo Dentistas y cargan opciones; Técnico/Calidad no reciben el acceso visual. Combinada con la focal API 2/2, que niega listas a esos dos roles y a Logística revocada, VL09 queda V/V. El primer intento buscaba la navegación global dentro de la página independiente de Captura; se corrigió el recorrido para abrir la raíz del ERP antes de entrar al módulo. La base aislada se eliminó.

**VL12/VP15, costos internos ausentes.** `s2a_cost_quote` pasó **4/4** y `s2a_cost_ui` **1/1**, bases eliminadas. La cotización previa y guardada no entrega claves `internal_cost` o `remuneration` al laboratorio ni al portal, incluidos los actores que sí ven precio. En navegador, ocho roles del laboratorio y cuatro del portal carecen de rótulos de costo interno/remuneración en Captura. Sumado a la focal de detalle, Historia y chat, ambas prohibiciones de datos quedan V/V.

**VL01/02 y VP02/03, campos en pantalla.** El fixture de navegador ahora incluye fecha deseada, descripción e instrucción del trabajo. `s2a_clinical_all_lab` pasó **1/1**: cuatro actores del portal ven paciente, dentista, fecha y textos clínicos propios; ocho roles del laboratorio ven paciente, descripción e instrucciones. Los primeros intentos de la ampliación fallaron por leer valores antes de cargar y por esperar el paciente en un `input` cuando el componente usa `textarea`; se corrigió la espera y pasó. La API directa del contexto de Recepción también devolvió 200. Estas cuatro filas siguen parciales por los campos operativos y clínicos aún sin cotejar; no se cambió el producto.

**VP06, cuatro actores en cotización previa.** La focal `s2a_quote_ind_help` pasó **1/1** en navegador real OIDC/base aislada eliminada: administrador de clínica ve el precio previo y su recotización, personal no ve tabla de precio, dentista de clínica no recibe panel aun con economía concedida por error, e independiente ve $1150.00 vigente antes de guardar. La ayuda ahora nombra los cuatro alcances y se cotejó en pantalla. Combinada con la focal API 4/4 que prueba 403, revocación y ausencia de DTO, VP06 queda V/V.

**VP05, precio guardado en pantalla.** `s2a_saved_portal_ui` pasó **1/1** con OIDC/base aislada eliminada: administrador de clínica e independiente envían con precio sintético de $1150.00 y leen después la cotización guardada; personal y dentista de clínica abren la orden y carecen del panel monetario. La focal API 4/4 ya probó revocación y política de presupuesto. VP05 sigue parcial por descuentos, recargo y desglose congelado.

**VL03, desglose económico del laboratorio.** `s2a_money_roles_ui` pasó **1/1**: Administración guarda una cotización inicial, registra urgencia de 10 % y descuento real de $10.00, recotiza, y el DTO contiene origen de lista, descuento y recargo positivo. Administración, Finanzas y Dirección ven esos importes en Captura; los dos últimos solo consultan lo guardado. Un intento de fijar `frozen_at` directamente en el fixture fue rechazado correctamente por la base con `REVISION_PENDIENTE`; se retiró esa manipulación. VL03 queda parcial hasta recorrer incorporación real y consultar el precio congelado en pantalla.

**VL05, cuenta interna cerrada.** `s2a_account_roles_ui` pasó **1/1** en base aislada eliminada: Administración, Finanzas y Dirección pueden abrir la pestaña Estados de cuenta; Recepción y Técnico no la reciben. Junto al recorrido financiero con movimientos y saldo `s2a_finance_account` 1/1 y la focal API 3/3 con 403/revocación, VL05 queda V/V. La cuenta interna reside en Finanzas y no se añadió un panel de Captura.

**Unitarias después de la ayuda.** La primera corrida `npm test` pasó **492/493** porque el texto de cotización dejó de incluir dos frases exactas que comprueba la prueba de ayuda. Se restableció la redacción precisa sin cambiar permisos; la corrida siguiente pasó **493/493**, cero fallidas/omitidas/canceladas. Build, lint y `git diff --check` salieron 0 después de los cambios de código de esta unidad.

**VL03, precio congelado por circuito real.** La focal de navegador `s2a_frozen_real_ui3` pasó **1/1** en base aislada eliminada. Ejecutó completa la suite de incorporación real sobre esa misma base, encontró una orden con `frozen_at` y revisión de cotización congelada, y Administración consultó su total en Captura; el panel indicó precio congelado y no ofreció recotizar ni vista previa. El primer intento invocó recursivamente `node --test` y no ejecutó la suite hija; se usó el archivo de pruebas como proceso Node normal. El segundo solo falló por un selector de texto ambiguo y se precisó. Con los actores y el desglose de `s2a_money_roles_ui` más la focal HTTP 4/4, VL03 queda V/V.

**VL02/VP03, detalle clínico completo.** La focal API `s2a_clinical_matrix` pasó **3/3**: cuatro portales y ocho roles de laboratorio comparan instrucciones, estado ausente, implante y color A2 en el DTO propio; el laboratorio recibe el mismo detalle que el dentista. La prueba de guías reprodujo dos defectos: un contexto Técnico podía leer guías tras revocar `ordenes.leer`, y un rol de laboratorio con lectura pero sin captura recibía 403. Se corrigió la autorización de `/captura/colores` por contexto y permiso real; `s2a_colors_readonly_fix` pasó **5/5**, incluidos los casos CA-027. La pantalla de solo lectura ahora usa `details_schema_version` del trabajo guardado cuando no carga el catálogo de alta. `s2a_clinical_color_lab_ui` pasó **1/1** en navegador: los ocho roles del laboratorio y cuatro portales ven instrucciones, odontograma e input A2. Bases aisladas eliminadas. VL02 y VP03 quedan V/V.

## Corte S2-A · visibilidad cerrada; acciones de laboratorio en curso

La tarea 2 cerró **27/27 filas de visibilidad V/V** del inventario, sin cambiar CA-015/016 a verificadas. `s2a_ops_visibility5` pasó **1/1** en navegador y API de la misma base aislada: doce actores leen cabecera, dentista, sucursal, estado, versiones, renglón, urgencia, prueba planificada y elementos permitidos; los rechazos por alcance/revocación no entregan DTO. Se corrigió un defecto de pantalla: roles de solo lectura veían el selector del dentista vacío porque no cargaban referencias de captura. El detalle autorizado ahora entrega nombre del dentista y sucursal guardados, y la pantalla los muestra. Primeras corridas fallaron por expectativas del fixture y por ese defecto; la última pasó y la base se eliminó.

VP04: `s2a_instruction_ui5` **1/1** editó mediante comando real las instrucciones de una orden clínica y otra independiente, y comprobó para los cuatro portales la diferencia antes/después con autor y fecha en HTTP y en Historia abierta. La edición de solo cabecera incrementó `header_revision` a 2 sin incrementar `work_revision`, como verifica la prueba. Los primeros intentos exigieron completar clasificación digital y ventana de duplicados del fixture; no se relajó la validación. VP04 V/V.

VP05: `s2a_portal_breakdown2` **1/1** mostró al administrador descuento $10.00 y recargo urgente; `s2a_ind_breakdown1` **1/1** mostró al independiente descuento tras recotización y ocultó el panel a personal/dentista; `s2a_portal_frozen2` **1/1** mostró al administrador el total congelado por incorporación real, sin botón de recotizar. Todas las bases se eliminaron. El primer intento de desglose no tenía política de visibilidad sintética y el primer intento de congelación necesitaba una transacción para confirmar la operación del fixture; ambos quedaron corregidos. VP05 V/V.

S2-A mantiene **solo la tarea 3 activa**: acciones L1–L22. Tareas 4 (P1–P15) y 5 (regresión/decisión integral) no iniciadas; S3 no iniciado. Build, lint y `git diff --check` después de la corrección de dentista/sucursal salieron 0. Las unitarias 493/493 y API global 1364/1364 son anteriores a esa corrección y a las últimas focales; repetirlas en la tarea 5. Sin migración, commit, push, merge, PR ni despliegue.

**Avance tarea 3, archivo personal.** `s2a_l11_archive5` pasó **1/1** con API y navegador reales sobre base aislada eliminada. Los ocho roles del laboratorio archivaron y restauraron su vista; otro usuario conservó la suya, y un mismo usuario compartió el archivo entre sus contextos. Revocar lectura devolvió 403 sin evento nuevo. La pantalla ofrece la acción a los ocho; se añadió guía contextual sobre su alcance personal. Tres intentos previos de la focal fallaron por su fixture: Logística comparte usuario con el portal sintético y la columna del evento se llama `user_id`; se corrigieron las expectativas sin cambiar la guarda. L11 V/V. Tres subagentes trabajan subgrupos distintos de la misma tarea 3, sin abrir otra tarea activa.

**Focales parciales de la tarea 3.** El subgrupo L12–L16 ya obtuvo verde aislado **1/1** para cada una de las alternativas de escritura de notas (L15), respuesta presencial de prueba con dentista sin cuenta y rechazo si tiene portal (L13), y permisos separados de subir/retirar/restaurar archivos (L14). Las bases se eliminaron. Falta integrar el cotejo de pantalla y ayuda, además de L12/L16; estas filas siguen parciales hasta cumplir la tabla de aceptación.

**Regresión global interrumpida por cambio de esquema concurrente.** La corrida `npm run test:api` iniciada antes de las nuevas migraciones 169/170 encontró `ESQUEMA_PENDIENTE` en bases que el arnés había preparado con el conjunto anterior de archivos. Se detuvo con salida 130; esos fallos no acreditan un defecto funcional. La corrida global se repetirá en tarea 5 tras estabilizar migraciones y código, sin desactivar pruebas.

**Focal administrativa L7/L8.** Migración 169 añade una función controlada para cambiar compromiso sin conceder UPDATE directo al runtime. La focal `s2a_a_focal3` pasó **2/2** en base aislada borrada: Recepción cambia compromiso, Coordinación cambia prioridad y fechas, Administración cambia sede, y Técnico recibe 403 sin escritura; CAS desactualizado da 409 sin escritura. Se cotejaron motivo, versión y bitácora; smoke de migración **6/6**, build/lint 0 y coherencia de ayuda **2/2**. Las filas siguen parciales hasta navegador y estado de producción.

**Focal de políticas L18.** La ruta y el control SQL aceptaban `dentistas.gestionar`, en desacuerdo con `configuracion.gestionar` de §3.4. La migración 170 y la ruta ajustan ambos puntos; focal API **1/1** sobre base aislada confirmó cambio con motivo/versión y 403 sin escritura para el permiso equivocado. El panel de Configuración y su navegador siguen en verificación; L18 aún parcial.

**L17/L18/L19/L22 cerradas.** El subgrupo completó catálogo (API **20/20**, navegador **1/1**), políticas (API **1/1**, navegador **1/1**), usuarios del portal (API **3/3**, navegador OIDC **1/1**) y CSV/impresión/PDF con Paciente condicionado al permiso (CSV con revocación **1/1**, impresión **4/4**, navegador **1/1**). Las bases aisladas se eliminaron. Sus filas son V/V en el inventario; L20/L21 siguen en verificación. El corte anterior de L18 era parcial y queda superado por este.

**L12–L16 cerradas.** Repetición API **4/4** creó orden 201 ligada y rechazó Técnico con 403; focales de prueba presencial, archivos, notas y exocad pasaron **1/1** cada una con revocación y ausencia de escritura; exocad funcional **7/7** verificó archivo 201, hash y bitácora. Navegador por cinco tipos de actor `s2a_l12l16_ui5` **1/1**, archivos/notas `s2a_l14l15_ui` **1/1** y ayuda **20/20** cotejaron controles y guías. El oráculo anterior de ayuda prohibía mencionar exocad en cualquier guía; se actualizó para permitir la guía de exportación de laboratorio y mantenerla fuera del portal. Bases eliminadas. L12–L16 V/V. Los positivos de repetición/exportación se ejecutaron en API; sus clics de navegador no se recorrieron.

**L2/L7/L8 cerradas.** Captura/contextos **19/19** y focal administrativa **3/3** cubrieron presupuesto con economía, permisos alternativos, motivo, CAS y 403 sin escritura. La migración 169 protege el compromiso. Para orden con UP, `s2a_a_focal5` pasó **4/4** y regresión productiva **7/7** con dos permisos alternativos e impacto versionado; el navegador `s2a_a_browser4` pasó **1/1** y cotejó panel/ayuda en orden congelada. Build, lint e instalación aislada sin ejemplos salieron 0. B hará comprobación independiente de las migraciones 169/170. L2/L7/L8 V/V; L9 aún se revisa por estados.

**Migraciones 169/170 verificadas de forma independiente.** Caso aislado `s2a_m169170_seed3`: base nueva → **165 migraciones** → semillas sintéticas → auditoría **36/36**, cero errores, salida 0; dos avisos conocidos de datos de ejemplo (`COBERTURA_DUPLICADA`, `SOBRANTE_ENTREGADO`). Caso `s2a_m169170_install`: migraciones → instalación sin ejemplos, **165 migraciones**, 1 usuario no sistémico, 0 clientes/catálogo/versiones de ajustes de ejemplo, 10 roles, auditoría de inventario **36/36** sin error ni aviso, salida 0. Ambas bases eliminadas. Un intento anterior seeded falló por import inexistente en el guion temporal de verificación; se corrigió y la corrida completa pasó.

**L9 cerrada y revalidación L2/L7/L8.** `s2a_a_focal9` **4/4** cubre permisos exclusivos alternativos para cambios administrativos, rechazo sin versión para Técnico y caso de instrucciones que sigue requiriendo ambos permisos. El navegador `s2a_a_browser4` **1/1** mostró compromiso, fecha con/sin UP y ausencia de panel para Técnico. L9 pasó estados **5/5**, cancelación/descancelación integrada **3/3** y pura **4/4**: Coordinación cancela, Recepción no, Administración descancela; terminada/entregada no se cancelan. Build, lint y `git diff --check` salieron 0. L2/L7/L8/L9 V/V; de laboratorio faltan solo L20/L21.

**L20 cerrada.** `s2a_l20_ui6` **1/1** mostró el hilo real después de cancelar una orden nativa, aviso de solo lectura y ningún botón de enviar. API de estado cerrado rechaza nueva escritura con 409 sin evento y permite lectura; VL11 ya cubría ocho roles y revocación. Primer intento de navegador usó orden heredada no legible en Captura; el fixture nativo sintético pasó. L20 V/V; de laboratorio solo falta L21.

## Corte S2-A · tarea 3 cerrada, tarea 4 activa

L21 cerró con `s2a_l21_api` **2/2** y `s2a_l21_ui2` **1/1**: Recepción y Coordinación reclasifican con motivo e historial inmutable, Técnico recibe 403 sin registro, y la orden cerrada rechaza y oculta la acción. **Acciones de laboratorio L1–L22: 22/22 V/V.** La tarea 3 terminó; la tarea 4 (acciones del portal P1–P15) es la única en curso. Tarea 5 (regresión y aceptación integral) no iniciada. S3 no iniciado. CA-015/016 permanecen pendientes hasta las 15 filas P y la regresión.

**Tarea 4, focales iniciales.** P1–P5 inició con línea base aislada **16/16**; P6–P10 con **8/8** de pruebas existentes. P6 usa la ruta vigente de cancelación con motivo para retirar antes de aceptación; `descartar` corresponde solo al borrador. P12/P13/P15 añadió focal API `s2a_c_p12_p15` **2/2**: cuatro portales reciben 403 sin DTO/escritura para aceptar, fijar dinero o exportar, aun con permisos internos erróneos; tras cancelar cada orden, los cuatro hilos se leen y nuevas escrituras dan 409 sin mensaje. Faltan navegadores y P14. La matriz de P1/P5 prepara órdenes nativas por comandos reales porque las heredadas no son legibles en Captura; la guarda de aceptación incompleta rechazó correctamente un fixture manual.

**P12/P13/P15 cerradas.** La focal `s2a_c_p12_p15_ui` pasó **4/4** con Playwright para los cuatro contextos: sin acciones reservadas al laboratorio, hilo anterior visible y ayuda, sin formulario de envío tras cierre. Con la API **2/2** de 403/409 sin escritura y los recorridos previos de chat, estas tres filas quedan V/V. P14 se amplía para política ausente antes de cerrarse.

**P1–P10 en curso y migración 171.** `s2a_a_p1p5_10` **3/3** cubrió lectura/revocación, borrador urgente con fecha por trabajo sin porcentaje de portal, y solicitudes de cambio/cancelación de cuatro contextos; P4 y UI siguen. `s2a_p6_retiro7` **2/2** comprobó retiro con motivo antes de aceptación por los cuatro, 403 sin escritura tras revocar o salir del cliente. P9 encontró una brecha real: un archivo nuevo posterior a aceptación necesita vínculo inmutable con solicitud de cambio; se creó la migración 171. Su primer bootstrap falló `PERMISOS_INCOMPATIBLES` al faltar manifiesto runtime; se añadió manifiesto y `s2a_p9_171_boot1` pasó base nueva→migraciones→semillas, salida 0, base eliminada. P9 y el resto de pruebas continúan.

**P14 cerrada.** Tras estabilizar 171, `s2a_c_p12_p15_ui` pasó **4/4**, cero fallidas/omitidas. API permitió aprobación solo al administrador con política, dio 403 al personal, 404 sin DTO a dentista/independiente, 409 sin política y 422 al rechazo sin motivo; no creó aceptación, congelación, cargo, UP ni evento productivo. Navegador por los cuatro contextos mostró controles solo al administrador y espera al personal. P12–P15 quedan V/V, bases eliminadas.

**P10 cerrada.** `s2a_c_p10_baseline` **4/4** comprobó precio por renglón, cotización vigente, 403 sin DTO y revocación/presupuesto contextual. `s2a_c_p10_browser` **1/1** cotejó en navegador administrador/independiente con precio y personal/dentista sin él; matriz de interfaz/ayuda **2/2** cubrió política todos/designada, contexto inactivo y excepción de presupuesto sin economía. Bases aisladas eliminadas. P10 V/V. P1–P9 siguen en curso; `s2a_a_p1p5_10` pasó después de 171 con **4/4** API y navegador inicial **1/1**, aún ampliándose a aceptación real.

**P1–P5 cerradas.** `s2a_a_p1p5_17` pasó **5/5**: cuatro contextos, orden propia/ajena, revocación sin DTO, borrador con urgencia y fecha por trabajo sin porcentaje de portal, corrección/reenvío de devuelta y solicitudes de cambio/cancelación tras aceptación nativa real; rechazos sin escritura. Política CA-026 **2/2**. Navegador `s2a_a_p1p5_browser4` **1/1** mostró cuatro tipos, solicitud persistida, devolución, controles y ayuda; conversión/cotización P2 `s2a_a_p2_browser` **1/1** previa. Bases eliminadas. P1–P5 V/V; faltan P6–P9 de tarea 4.

**P9 y migración 171, evidencia parcial.** `s2a_p9_request3` pasó **3/3**: subida ligada a solicitud abierta, 409 de subida directa tras aceptar, 403 de actor ajeno o solicitud retirada sin vínculo y 413 por límite configurado sin vínculo. El runtime tiene SELECT/INSERT sobre la tabla nueva, sin UPDATE/DELETE. B comprobó base nueva→**166 migraciones**→semillas→auditoría **36/36**, cero errores/dos avisos sintéticos, e instalación sin ejemplos **36/36**, cero errores/avisos. A repitió ambos gates de forma independiente (`s2a_a_171_seed_audit`, `s2a_a_171_install_audit`) con salida 0 y bases eliminadas. P9 sigue parcial hasta orden cerrada y navegador.

**P7/P8 cerradas.** `s2a_c_p7_p8_ui` pasó **5/5** con API y Playwright: cuatro actores archivan/restauran antes de aceptar sin afectar a otros y reciben 409 sin evento después; dentista de clínica e independiente responden pruebas y piden ajuste con motivo, mientras administrador/personal reciben 403 sin evento y falta de motivo 422 sin escritura. Navegador cotejó acciones y ayuda por contexto. Base eliminada. P7/P8 V/V; quedan P6/P9 en tarea 4.

**P9 cerrada; P6 en último estado.** `s2a_p9_closed5` pasó **4/4**: PDF ligado a solicitud abierta, rechazo directo/ajeno/retirado, límite configurado y orden entregada sin adjunto/vínculo; la entregada se fijó sintéticamente para comprobar la guarda, sin recorrer la entrega real. `s2a_p6_p9_browser7` **1/1** retiró una orden nativa enviada con motivo y subió PDF en solicitud de cambio de otra orden nativa aceptada, con ayuda. Focal P6 **2/2** comprobó cuatro actores antes de aceptación y 403 revocado/ajeno sin escritura. `s2a_p6_after1` **2/2** recorrió solicitud posterior a aceptación aplicada por laboratorio y terminada real con 409 sin alterar cargo/UP. P9 V/V; P6 espera caso específico de entregada 409 sin escritura. Build, lint, ayuda **9/9** y `git diff --check` salieron 0 en el corte de B. Bases aisladas eliminadas.

## Corte S2-A · tarea 4 cerrada; regresión final activa

`s2a_p6_delivery1` **3/3** completó P6: orden entregada sintética responde 409 sin `order_id` ni cambio de estado/historia; base eliminada. La focal prueba la guarda terminal, mientras `s2a_p6_after1` recorrió una terminada real y una solicitud posterior a aceptación. **Acciones portal P1–P15: 15/15 V/V. Inventario total: 64/64 filas V/V o prohibición absoluta cotejada.** Tareas 1–4 cerradas; solo tarea 5 (regresión y decisión integral CA-015/016) está en curso. S3 sin iniciar.

**Tarea 5, regresión en curso.** `npm run build` y `npm run lint` terminaron con salida 0; `npm test` pasó **495/495**, cero fallidas/omitidas/canceladas. `npm run test:db-isolation` terminó con salida 0 en proyecto Docker desechable propio; la suite final de frontera de privilegios pasó **30/30**, sin fallos/omitidas, y el script retiró contenedores/red. API global `npm run test:api` sigue ejecutándose sobre el esquema final. Navegadores repetidos de solo lectura: P1–P5 **1/1**, L7/L8 **1/1**, P6/P9 **1/1**, archivos/historia **1/1**, P7/P8 **5/5**, P12–P15 **4/4**; total **13/13**, cero fallidas/omitidas y seis bases eliminadas. La focal L7/L8 solo espera el panel de estado L2, no prueba transición L2; el navegador nativo L2 ya tiene evidencia propia anterior. Inventario parseado: **64 filas**, ninguna pendiente; **123 enlaces** relativos de la matriz existen. Git: rama `feat/captura-f1-validacion`, HEAD `4a4e4b9`, índice vacío, `git diff --check` salida 0.

## Corte S2-A · cierre de tarea 5 y aceptación integral

**5/5 tareas comprometidas y terminadas; S2-A cerrado.** El inventario registra **64/64** filas completas: 27/27 visibilidad, 22/22 acciones de laboratorio y 15/15 de portal, incluidas P12/P13 como prohibiciones absolutas probadas. Las filas CA-015/016 de la matriz quedan `verificado`. No se abrió S3.

La primera API global de esta tarea terminó con **1349/1399** aprobadas, **47** fallidas, tres omitidas y cero canceladas. Mostró un defecto real en la migración 171: `order_change_request_attachments` no tenía los disparadores de Salud. Se añadieron ambos disparadores `ENABLE ALWAYS`; la focal `salud-captura-cobertura.test.js` pasó **1/1** en base nueva. También mostró interferencia de las pruebas S2-A que revocaban permisos de roles sembrados y afectaban archivos posteriores (403 en casos ajenos y eficiencia agregada). `dev/erp/test-api.mjs` ejecuta ahora esos archivos en bases propias; `estimaciones.test.js` pasó **2/2** de forma focal y dentro de la repetición global. Las fallas de la primera corrida quedan registradas, sin ocultarlas ni rebajar aserciones.

**Regresión final sobre el esquema corregido:** `npm ci --ignore-scripts --no-audit --no-fund` salida 0; `npm run build` y `npm run lint` repetidos tras instalar, salida 0; `npm test` repetido **495/495**, cero fallidas/omitidas/canceladas; `npm run test:api` salida 0 en **44 grupos**, **1547/1550** aprobadas, cero fallidas/canceladas y tres subpruebas Playwright omitidas por `--sin-servidores`; el grupo principal pasó **1364/1364**. Esas rutas de navegador se ejecutaron en los casos aislados P7/P8 y P12–P15; los seis casos repetidos sumaron **13/13**, cero fallidas/omitidas. `npm run test:db-isolation` se repitió tras el arreglo de 171: **30/30**, salida 0, contenedores/red retirados. La migración 171 se repitió en base nueva con semillas y auditoría, salida 0; instalación sin ejemplos y auditoría **36/36**, cero errores/avisos, salida 0. Todas las bases de los arneses se eliminaron. Logs finales: `/private/tmp/captura-s2a-t5-{npm-ci,build-after-ci,lint-after-ci,unit-after-ci,api-final,install-audit,dbiso-final}.log`.

La comprobación final de Git mantiene rama `feat/captura-f1-validacion`, HEAD `4a4e4b9` e índice vacío. `git diff --check` salió 0; los **128 enlaces relativos** de la matriz existen y el inventario parseado confirma **64/64** filas completas. Bloqueos de S2-A: ninguno. Sin commit, push, merge, PR ni despliegue; no se usaron recursos ni datos reales de LABDEN.

## Revisión del checkpoint y actualización sintética · 2026-10-13

El inventario expandido de Git registró **759 archivos** antes de esta verificación (108 modificados, 651 nuevos); la vista compacta mostraba 679 rutas porque agrupaba directorios nuevos. Las listas exactas de ese instante están en `/private/tmp/captura-checkpoint-20261013/`. Después de añadir el arnés focal, el inventario actualizado en `/private/tmp/captura-checkpoint-20261013-final/` contiene **763 archivos**: 737 rutas funcionales y de prueba, 16 documentales y 10 de configuración/agentes. Volver a comparar la lista con Git antes de seleccionar un commit. El índice permanece vacío.

El primer intento de actualización sintética 100→171, dentro de una base marcada del arnés, falló en 143 con PostgreSQL **55006**: 143 emitía `ENABLE ALWAYS TRIGGER` sobre `operations` aunque el disparador ya estaba en estado `A` y había eventos pendientes desde 101. La migración 143 ahora cambia a `ALWAYS` solo disparadores que aún no estén en ese estado. No se modificó la migración 086 ni se dividió la transacción del migrador.

La repetición independiente con Node 22 y proyecto local de Captura pasó con **salida 0**: el arnés aplicó 001–100, insertó un precio cero y una orden sintética con línea de 125.00, y el migrador real aplicó 101–171 en una sola transacción. La prueba `dev/erp/verificar-upgrade-101-105.mjs` pasó sus 24 aserciones: retiro del cero sin cambiar importe, revisión 2, actor de migración inactivo, operación confirmada y auditoría con conteo 1; cotización `legado`, línea y trabajo de 125.00 sin autor ni fecha inventados. La base `innovatech_erp_local_test_upg101105r` fue eliminada por el arnés. Esta prueba cubre esas dos conversiones con un fixture mínimo, no todas las variantes de datos históricos.

Tras la corrección de 143, `npm run test:db-isolation` pasó con salida 0, incluida su frontera final **30/30**, sin fallas/omisiones, y retiró contenedores y red. El arnés repitió migraciones→instalación sin datos de ejemplo→auditoría de Inventarios: salida 0, todas las comprobaciones `ok`, cero avisos, base eliminada. La revisión documental pasó `git diff --check` y **175 enlaces relativos** comprobados en los seis archivos de continuidad/plan/matriz/corte; la sintaxis de los cuatro scripts del arnés pasó con Node 22. No se repitieron build, lint, unitarias, API global ni navegador porque esta unidad cambió arnés, prueba y SQL de 143, no el código de aplicación o la interfaz. El checkpoint sigue sin commit ni staging.

## Checkpoint funcional versionado · 2026-10-13

En `feat/captura-f1-validacion` se creó el commit **`6251f9d22c00654d19713f8c46add92d0818ced6`** con exactamente **736 rutas funcionales y de prueba**; la selección se cotejó con `git diff-tree`. Índice vacío tras el commit. Quedaron fuera **26 rutas** de documentación y configuración/agentes (6 modificadas, 20 nuevas), para revisión separada; no hubo push, merge, PR ni despliegue. S3 no inició. `dev` tenía dos commits adicionales al momento del cierre y no se integró en esta rama.

Verificación del checkpoint con Node 22: build y lint salida 0, unitarias **495/495**. La focal `lecturas.test.js` pasó **9/9** con su aserción original de cero errores tras mover el archivo a una base propia. La segunda corrida de `npm run test:api` tuvo **183** aprobadas y **3** Playwright omitidas en los 43 grupos previos, pero salió 1 por timeout SQL 57014 en una consulta de `lecturas` (8/9); repetida la focal pasó 9/9 y el grupo principal separado pasó **1355/1355**, sin omisiones. Entre esas corridas aisladas se cubrieron **1547 pruebas aprobadas y 3 omitidas, cero fallidas en los grupos repetidos**; no se presenta como una sola ejecución global verde. La primera corrida global había sido interrumpida después de que una limpieza de formato cambió la huella de 105 mientras su base ya estaba preparada; no fue un defecto de producto. No se modificó el timeout ni se rebajó ninguna aserción. Aislamiento de BD **30/30**, actualización sintética 101/105 con 24 aserciones e instalación sin ejemplos con auditoría se acreditaron en el corte anterior. Navegador no se repitió para el commit; su último corte S2-A fue **13/13**. Logs: `/private/tmp/captura-checkpoint-{build,lint,test,api-stable,lecturas-r2,api-main}.log`.

## Checkpoint documental y de configuración · 2026-10-13

La configuración y las reglas compartidas de IA se revisaron y versionaron en el commit **`46f10ceba91069716e8504107f685de9110a31b0`** (diez rutas). Se corrigió la referencia de `myreview` al §5.3 del plan de construcción. Las 16 rutas documentales se revisaron aparte: 180 enlaces Markdown relativos existentes en este checkout, sin secretos detectados, y se corrigieron las dos celdas CA-015/016 que conservaban una frase de pendiente pese a estar `verificado`. El archivo histórico externo de radiografía puede faltar en otro clon, límite señalado en continuidad. No se ejecutaron suites del ERP por estas correcciones de texto. Consultar Git para el HEAD y estado del índice posteriores a este corte. S3 continúa sin iniciar; no hubo push, merge, PR ni despliegue.

## Inicio S3 · CA-086 · 2026-10-13

David autorizó iniciar y terminar S3. Git al inicio: `feat/captura-f1-validacion`, HEAD `9bbda230da8cf57afd305e54d1b4a69d0644a952`, índice y árbol de trabajo limpios; `dev` tiene dos commits no integrados en esta rama. S1, S2 y S2-A permanecen cerrados. [Plan S3](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md): **0/4 tareas terminadas; solo tarea 1 en curso**. CA-086 sigue `pendiente` en la matriz.

La inspección local encontró soporte de cantidad entera y tope en el validador compartido, el servidor y la pantalla; CA-248 ya tiene prueba de 50/51/120 aparatos. Brecha reproducible prevista: un trabajo de Ortodoncia sin líneas produce `DATOS_INVALIDOS` genérico, pero V-180 pide `TRABAJO_VACIO`. La focal S3 usará aparatos y precios sintéticos de CASO-048/064, sin la fecha histórica inválida de CASO-064. `roles` del concepto permite papeles dentales, pero no declara por sí solo dientes obligatorios; se documentará el alcance exacto de la aceptación sin inventar una regla clínica. No se modificó esquema ni se ejecutaron pruebas en este corte de inicio.

**S3 tarea 1 cerrada; solo tarea 2 en curso.** La nueva focal `captura-ca086-ortodoncia.test.js` se ejecutó con Node 22 en `s3_ca086_red2`, base migrada/sembrada y eliminada. Resultado **2/3 aprobadas, 1 fallida, 0 omitidas/canceladas**: CASO-048/064 cotizan 900/1,800 y cantidad cero/tope funcionan; el vacío devolvió `CAMPO_OBLIGATORIO` en vez de `TRABAJO_VACIO`, antes de persistir. Una primera invocación no ejecutó pruebas por puerto PostgreSQL predeterminado 55441; se repitió con la pila aislada de Captura en 55467/58097 y base propia. No se atribuye aún cierre a CA-086.

**S3 tarea 2 cerrada; solo tarea 3 en curso.** El validador compartido distingue el vacío de Ortodoncia y la declaración de principal devuelve `TRABAJO_VACIO` con el texto V-180. La focal API ampliada pasó **3/3**, cero fallidas/omitidas/canceladas, en `s3_ca086_api2`: 900/1,800 cotizados, cantidad positiva persistida, vacío/cero/51 rechazados sin orden parcial; los tres rechazos en edición preservaron revisión y cantidad 50. Base eliminada. La prueba CA-248 previa acredita 120 sin tope, pero aún falta repetirla en la regresión de S3. No hubo migración.

**S3 tarea 3 cerrada; solo tarea 4 en curso.** La prueba pura del formulario se escribió roja (9/10): sin aparato, Ortodoncia no mostraba V-180. El formulario ahora muestra el mismo texto que API y la repetición pasó **10/10**. El navegador `captura-ca248.e2e.mjs` ampliado pasó **1/1** en `s3_ca086_ui3`: mensaje V-180 en el odontograma, máximo 50 visible, 51 bloqueado sin orden, 50 guardado, edición real a 2 y 120 guardado sin tope. Dos intentos previos fallaron por un selector de texto ambiguo entre avisos duplicados; se acotó al panel clínico, sin cambiar producto. Base eliminada. La cotización 900/1,800 y su línea se comprobaron en la focal API; el navegador no ejecutó el botón de cotizar.

**Ajuste de evidencia S3: solo tarea 3 en curso.** La revisión independiente detectó que faltaba la lectura de detalle y cotización en navegador comprometida por la tarea 3. Se reabre esa tarea; la 4 queda pendiente hasta completar el recorrido. La focal de navegador incorpora precio sintético y cotización guardada tras editar cantidad 2, pendiente de ejecutar en el arnés aislado.

**S3 tarea 3 cerrada; solo tarea 4 en curso.** `s3_ca086_ui5` pasó **1/1**, cero fallidas/omitidas: con aparato y lista a 900 sintéticos, el navegador recargó el detalle tras editar a cantidad 2, comprobó la vista previa por 1,800, guardó cotización y leyó la línea con cantidad 2, precio unitario 900 e importe 1,800. La base se eliminó. `s3_ca086_ui4` había fallado por ausencia de configuración comercial explícita en el fixture; se agregó la misma política sintética de precios y descuento que utiliza la focal API, sin cambiar producto ni reglas de prueba. Falta cerrar regresión global y matriz.

## Cierre S3 · CA-086 · 2026-10-13

**4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** CA-086 pasó a `verificado` en la [matriz](../specs/CONCILIACION-CAPTURA-ORDEN.md). La focal API `s3_ca086_api2` y su repetición global pasaron **3/3**: CASO-048/064 sintéticos a 900/1,800, detalle con cantidad 1 y línea de precio, `TRABAJO_VACIO` sin aparato, `CANTIDAD_INVALIDA` con cero, y mensaje exacto con 51 frente a tope 50. Los rechazos en alta y edición no dejaron orden parcial ni cambiaron revisión/cantidad. La interfaz mostró V-180, tope y rechazo sin recorte; el navegador `s3_ca086_ui5` **1/1** guardó 50, editó a 2, recargó detalle, cotizó 2 × 900 = 1,800 y guardó 120 sin tope. La prueba pura del formulario pasó **10/10**.

**Regresión y alcance.** Node 22: build y lint salida 0; `npm test` **496/496**, cero fallidas/omitidas; `npm run test:api` **1550/1553 aprobadas en 46 grupos**, cero fallidas/canceladas, tres subpruebas Playwright omitidas por `--sin-servidores`. El navegador focal corrió aparte con OIDC, API y BD propios, pasó 1/1 y eliminó su base. No hubo cambios de esquema, por lo que aislamiento de BD e instalación sin ejemplos no se repitieron. `git diff --check` y enlaces relativos del plan/corte/matriz se comprobaron sin errores. La condición de dientes según concepto no se ejercitó porque estos aparatos no los piden; no se inventó una regla clínica para otros conceptos. Bloqueos de S3: ninguno. Logs: `/private/tmp/captura-s3-{npm-run-build,npm-run-lint,npm-test,api-global}.log`.

Git al cierre: `feat/captura-f1-validacion`, HEAD `9bbda230da8cf57afd305e54d1b4a69d0644a952`; cambios de S3 sin commit y sin staging. No hubo push, merge, PR ni despliegue, ni datos o recursos reales de LABDEN. S4 no inició.

## Inicio S4 · CA-167 · 2026-10-13

David indicó continuar tras el cierre S3. Sus diez rutas se revisaron, se añadieron de forma explícita y quedaron en el commit local **`3933b2074d121f8c4bd74cc9767dc48d7effd679`**; índice y trabajo limpios después. No hubo push, merge, PR ni despliegue. En esa base inicia el [plan S4](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md): **0/5 tareas terminadas; solo tarea 1 en curso**. CA-167 sigue `pendiente` en la matriz.

Lectura inicial: el servidor distingue conversión sin cambios, recálculo aceptado por actor con economía e invalidación de la cotización corriente para personal sin economía. Las pruebas existentes cambian dientes o cantidad y no acreditan literalmente el caso de 1,100 con trabajo adicional. La pantalla del portal solo ofrece «Editar propuesta y convertir presupuesto»; falta una acción de conversión sin editar. Esa brecha se reproducirá en el arnés antes de corregirla. No se inició otro sprint ni se modificó producto en este corte.

**S4 tarea 1 cerrada; solo tarea 2 en curso.** La focal API `s4_ca167_api_red` pasó **4/4** en base aislada: un presupuesto de 1,100 se convirtió sin cambios con la misma orden, folio y única cotización legible por la clínica. La nueva aserción de navegador en `s4_ca167_ui_red` falló **0/1** al esperar el POST de «Convertir presupuesto sin cambios»: el botón aún no existe en el portal. El código del panel confirma que solo ofrece editar y convertir; la base aislada se eliminó. El fallo se conserva como evidencia de la brecha antes del cambio.

**S4 tarea 2 cerrada; solo tarea 3 en curso.** El portal ofrece conversión sin cambios con confirmación explícita; la acción comparte comprobación de archivos/enlaces, intención idempotente y recuperación posterior con la conversión editada. El servidor anuncia `canEditOnConversion` conforme a su capacidad real. `s4_ca167_api2` pasó **4/4** y `s4_ca167_ui2` **1/1** con la orden de 1,100: mismo id/folio, única cotización guardada y visible, sin recálculo; ambas bases aisladas eliminadas. El navegador rojo previo quedó resuelto sin cambiar el contrato del servidor.

**S4 tareas 3 y 4 cerradas; solo tarea 5 en curso.** La focal `s4_ca167_added3` pasó **6/6**: administración agregó un trabajo al presupuesto de 1,100, aceptó una cotización nueva de 2,200 y leyó dos trabajos; personal agregó el mismo trabajo, recibió vista clínica sin importe ni referencia, convirtió con cotización corriente nula y el laboratorio guardó después 2,200. La cotización histórica de 1,100 quedó en ambos casos. Dos primeras corridas fallaron por el fixture: `work_id:null` no satisface el contrato y la cotización posterior exige motivo; se corrigieron solo esos datos. El navegador `s4_ca167_added_ui4` pasó **1/1** con ambos actores, tras seleccionar el segundo trabajo en el odontograma y capturar cantidad 1. Sus dos intentos anteriores fallaron por no seleccionar la línea activa del trabajo nuevo. Bases eliminadas. Se añadió además el rechazo 403 de conversión sin cambios por contexto sin `orders.create`; espera repetición en la tarea 5.

**Ajuste de evidencia S4: solo tarea 4 en curso.** La revisión independiente señaló que el navegador aún no comprueba el importe recalculado visible antes de aceptar ni ejecuta la cotización posterior del laboratorio para la propuesta del personal. Se reabre la tarea 4; la 5 queda pendiente hasta completar ese recorrido. El rechazo de referencia obsoleta sin escritura parcial ya se prueba en la focal API con el mismo comando de conversión, aunque su fixture cambia cantidad y precio en vez de añadir trabajo.

**S4 tarea 4 cerrada; solo tarea 5 en curso (2026-10-14).** `s4_ca167_added_ui5` pasó **1/1**, cero fallidas u omitidas, con base eliminada: administración vio $2,200 recalculados antes de aceptar; personal agregó trabajo sin precio, el laboratorio guardó después la cotización de $2,200 desde la pantalla, y el personal siguió sin ver importes tras recargar. Se conserva la limitación de la prueba de referencia obsoleta descrita en el ajuste anterior. Regresión global en ejecución.

## Cierre S4 · CA-167 · 2026-10-14

**5/5 tareas comprometidas y terminadas; ningún sprint ni tarea en curso.** [CA-167](../specs/CONCILIACION-CAPTURA-ORDEN.md) queda `verificado`. La clínica convierte sin editar y conserva el presupuesto de $1,100, la orden, el folio y su única cotización. Administración añade un segundo trabajo, ve $2,200 antes de confirmar y acepta esa cotización. Personal añade el trabajo y convierte sin importe ni referencia financiera; la cotización corriente queda nula hasta que el laboratorio guarda $2,200, que continúa oculto para el personal. El 403 del actor sin permiso y la referencia obsoleta sin escritura parcial se prueban en API. La prueba de referencia obsoleta usa cambio de cantidad/precio, no trabajo añadido; recorre el mismo comando y guarda de conversión.

Verificación con Node 22 y arnés aislado: build y lint salida 0 (`/private/tmp/captura-s4-{build,lint}.log`); unitarias **496/496** (`/private/tmp/captura-s4-unit.log`); API focal **6/6** (`/private/tmp/captura-s4-api-focal.log`); navegador real **1/1**, cero fallidas/omitidas (`s4_ca167_added_ui5`); API global completa repetida **1553/1556 aprobadas en 46 grupos**, **cero fallidas/canceladas**, tres Playwright omitidas por `--sin-servidores` (`/private/tmp/captura-s4-api-global-retry.log`). La primera global se detuvo tras 45 grupos con **194/198 aprobadas, una fallida y tres omitidas** por timeout SQL 57014 de `lecturas.test.js` fuera de Captura (`/private/tmp/captura-s4-api-global.log`). El grupo aislado repetido pasó **9/9** con su base eliminada, antes de repetir la global. Todas las bases del arnés se eliminaron. Sin cambio de esquema: `test:db-isolation` e instalación sin semillas no se ejecutaron en S4. Sin bloqueo funcional de CA-167; el timeout de la primera global queda registrado como incidencia de prueba resuelta por repetición.

Git al cierre de tareas, antes del checkpoint solicitado después: rama `feat/captura-f1-validacion`, HEAD `3933b2074d121f8c4bd74cc9767dc48d7effd679`; S4 estaba sin commit ni staging. Confirmar con Git el checkpoint local posterior. No hubo push, merge, PR ni despliegue, ni datos o recursos reales de LABDEN. S5 sigue provisional; no se inició.

## Inicio S5 · CA-174 · 2026-10-14

David indicó continuar. Git al inicio: `feat/captura-f1-validacion`, HEAD `5d57671d287ea3b9995255785047bc92aeb2f9f7`, índice y árbol limpios. El [plan S5](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **5 tareas**, 0 terminadas y solo tarea 1 en curso. CA-174 permanece `pendiente` en la matriz. La tabla y comandos de solicitudes ya existen; el panel actual registra el motivo pero no una propuesta clínica aplicable. Se comprobará con pruebas antes de modificar producto. Sin nuevo sprint simultáneo.

**S5 tarea 1 cerrada; solo tarea 2 en curso.** La API de solicitudes existente pasó **3/3** (`s5_ca174_baseline`) y el adaptador de aplicación real pasó **3/3** (`s5_ca174_apply_base`), ambos en arnés aislado con bases eliminadas. La focal pura nueva `captura-cambios-formulario.test.mjs` quedó **4/5**: la propuesta preparada no viaja como `requested_changes` en el cuerpo de solicitud; las demás aserciones pasaron. Es una brecha de interfaz reproducida antes del cambio. La pantalla actual solo permite registrar motivo y la aplicación necesita propuesta clínica. React instalado 18.3.1, Zod 4.4.3 y Playwright 1.63.0; Context7 de React 18 consultado para estado de formulario controlado. Aún no se cambió producto ni esquema.

**S5 tarea 2 cerrada; solo tarea 3 en curso.** El cuerpo de solicitud acepta la propuesta clínica opcional y conserva las solicitudes solo con motivo existentes; focales puras **11/11**. La API aislada `s5_ca174_request3` pasó **3/3**: 500 caracteres, esquema estricto, replay, revisión base intacta, retiro propio con CAS e historia inmutable; otro actor portal recibió 403 al intentar retirarla. `s5_ca174_request2` falló **2/3** por una expectativa ajena a la SPEC: varias solicitudes abiertas sí están permitidas. Se eliminó esa aserción y se corrigió el plan; no se impuso un límite no aprobado. Base de cada corrida eliminada. Sin cambio de esquema.

**S5 tarea 3 cerrada; solo tarea 4 en curso.** `s5_ca174_resolution2` pasó **3/3** en base aislada eliminada. En un pedido `captura-v1` aceptado: edición directa de clínica 409 `PEDIDO_ACEPTADO`; solicitud de 500 caracteres sin cambio de revisión; incorporación 409 `SOLICITUD_CAMBIO_ABIERTA` sin UP; retiro y comprobación del gate libre; nueva solicitud aplicada una sola vez con versión nueva aceptada y referencia a la solicitud; una tercera rechazada con motivo obligatorio sin cambiar versión. Los tres resultados generaron aviso contextual a la clínica; no nació cargo ni UP extra. El servidor y el adaptador existentes cumplieron sin cambio de fuente.

**S5 tarea 4 cerrada; solo tarea 5 en curso.** El navegador aislado `s5_ca174_ui2` pasó **1/1**, base eliminada. Clínica preparó una propuesta sobre la orden aceptada, envió motivo de 500 caracteres, vio bloqueo y retiró la solicitud. Laboratorio abrió la propuesta siguiente, la aplicó; una tercera fue rechazada con motivo. La clínica consultó versión, historia y avisos. La pantalla no ofrece guardar la propuesta como edición directa; la opción «Guardar y salir» también queda inhabilitada durante la preparación. `s5_ca174_ui1` falló **0/1** por un selector incorrecto del test tras llegar a la fila abierta; se corrigió el selector sin alterar reglas de producto.

**S5 tarea 5 y sprint cerrados: 5/5 comprometidas, 5/5 terminadas.** Build y lint, salida 0; unitarias **497/497**. API global `captura-s5-api-global.log` **1553/1556** aprobadas, **3 omitidas** (casos Playwright P12/P13/P15 y P7/P8 ejecutados en grupo sin servidores), 0 fallidas/canceladas; **46/46 bases eliminadas**, salida 0. Navegador final `s5_ca174_ui_final2` y repetición `s5_ca174_ui_repeat`, **1/1 cada una**, bases eliminadas, después de la última mejora de presentación clínica. La corrida `s5_ca174_ui_final` falló **0/1** porque no apareció el botón inicial mientras corría la API global; no se reprodujo en las dos ejecuciones secuenciales y no se atribuye una causa no comprobada. También constan el rojo de contrato **4/5**, la primera focal API **2/3** por expectativa incorrecta y el primer navegador **0/1** por selector del test; sus repeticiones pertinentes pasaron. CA-174 queda `verificado` en la matriz. No hubo migración: DB isolation e instalación sin ejemplos **no ejecutadas** conforme al plan. `git diff --check` y enlaces locales de los documentos modificados, correctos. Bloqueos de S5: ninguno; DEC-CAP-88/Inventarios sigue como dependencia de cancelación granular fuera de S5. Cambios de S5 sin commit, staging, push, merge, PR ni despliegue; confirmar Git antes del próximo sprint.

## Inicio S6 · CA-239 · 2026-10-14

David pidió commit de S5 y continuar. El checkpoint de S5 es `20d8c3020b252f50f6d5b7f2ff6669b8ab1bfffa`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de iniciar S6. El [plan S6](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-239 permanece `pendiente` en la matriz. Ya existen comando, tabla 103 con disparador inmutable y pantalla de chat; se comprobarán contra el caso exacto antes de modificar producto. React 18.3.1, Playwright 1.63.0 y pg 8.23.0 instalados; Context7 de React 18 y Playwright 1.63 consultado con preguntas públicas. No hay otro sprint activo.

**S6 tarea 1 cerrada; solo tarea 2 en curso.** API existente `captura-mensajes.test.js` **8/8** en `s6_ca239_baseline`, arnés aislado y base eliminada. `validarTextoMensaje` contempla 2,000 puntos de código; el servidor guarda nombre/papel y hora, y la migración 103 declara UPDATE/DELETE inmutables. Aún faltan pruebas HTTP precisas de 2,000/2,001/vacío, persistencia de autor tras cambiar perfil y rechazo real de UPDATE/DELETE. Esta es una brecha de evidencia, sin defecto de producto demostrado.

**S6 tarea 2 cerrada; solo tarea 3 en curso.** Se añadió el contrato HTTP/SQL CA-239 a `captura-mensajes.test.js`; `s6_ca239_contract1` pasó **9/9** en base aislada eliminada. En orden aceptada sintética, 2,000 emoji se guardan completos con lado, ID, nombre, papel y hora del servidor; misma clave/cuerpo devuelve idéntico acuse y una sola fila. 2,001 reciben 400 `TEXTO_DEMASIADO_LARGO` con cuenta 2001; espacios solos reciben 422 `CAMPO_OBLIGATORIO`; ninguno escribe. Tras cambiar el nombre en `users`, GET conserva el nombre y papel originales. No hubo cambio de producto ni esquema.

**S6 tarea 3 cerrada; solo tarea 4 en curso.** API `s6_ca239_immutable1` pasó **10/10** en base aislada eliminada: UPDATE y DELETE, incluso UPDATE sin cambio de texto, fallan por el disparador y la fila queda intacta. El navegador `s6_ca239_ui_red` quedó **0/1** al demostrar que 2,001 deshabilitaban el botón pero no mostraban V-342. Se añadió el mensaje visible junto al contador y se limpian errores anteriores al editar. `s6_ca239_ui_fix1` y `s6_ca239_ui_final` pasaron **1/1 cada una**, bases eliminadas: contador 0/2,000 y 2,001/2,000, V-342 visible, 2,000 enviado íntegro, autor/papel/lado/hora visibles y sin acciones de edición ni borrado. Sin migración.

**S6 tarea 4 y sprint cerrados: 4/4 comprometidas, 4/4 terminadas.** `npm ci --ignore-scripts --no-audit --no-fund`, build y lint, salida 0; unitarias **497/497**. API global `/private/tmp/captura-s6-api-global.log` **1555/1558 aprobadas**, **3 omitidas** (Playwright P12/P13/P15 y P7/P8 dentro de `--sin-servidores`), 0 fallidas/canceladas, 46/46 bases eliminadas, salida 0; los dos casos CA-239 nuevos pasaron también en la global. Navegador final después de `npm ci`, `s6_ca239_final_postci`, **1/1**, base eliminada. CA-239 queda `verificado` en la matriz. No se creó migración; DB isolation e instalación sin ejemplos **no ejecutadas** conforme al plan. El rojo de navegador **0/1** de V-342 fue reproducido y corregido; no hay bloqueo de S6. No se hizo commit de S6, push, merge, PR ni despliegue; confirmar Git antes del próximo sprint.

## Inicio S7 · CA-227 · 2026-10-14

David pidió commit de S6 y continuar. S6 quedó en `34155c9e8091c7ce1240a06acd13d8341abf7a59`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S7. El [plan S7](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**; CA-227 sigue pendiente. **Tarea 1 terminada; solo tarea 2 en curso.** Línea base: 12/12 pruebas focales de ayuda/estados, cero fallidas/omitidas; el verificador real del build acepta 35 guías y 45 anclas en 43 fuentes. Dos anclas de campo (`captura.trabajos.buscar` y `captura.trabajos.extra`) dependen hoy de cobertura por prefijo, sin referencia exacta en una guía. Esa brecha se abordará en la tarea 2; aún no se afirma cobertura completa de mensajes/estados.

**Tarea 2 terminada; solo tarea 3 en curso.** `captura-ca227-compilacion.test.mjs` pasó de **3/4** (ancla nueva aceptada por prefijo) a **4/4** tras exigir referencia exacta; las dos anclas de búsqueda y extra ya están en la guía de trabajos. Las mutaciones de tipo sin guía, referencia inexistente, texto de 200 frente al límite 300, regla, estado y permiso falsos hacen fallar la misma función que invoca Vite al compilar. No se modificó API ni esquema. La prueba de ayuda contextual y el navegador quedan en la tarea 3.

**Tarea 3 terminada; solo tarea 4 en curso.** La guía activa sigue al foco del campo mediante su ancla exacta. Las guías publicadas y el resultado del asistente tienen identificadores estables; la ayuda permanece disponible antes de elegir contexto. La focal pura conjunta de ayuda pasó **17/17** y el navegador aislado final `s7_ca227_ui7` pasó **1/1**, con base eliminada: versión `captura-v1`, paciente 300 caracteres, referencia estable y búsqueda de conceptos vinculada a la guía de trabajos. `ui1` falló por falta de contexto sintético, `ui2` por columna errónea del fixture, `ui3` por leer React antes del cambio de estado, y `ui4`/`ui5`/`ui6` por selector/espera del test; se corrigió el fixture y la espera, sin rebajar el criterio. La regresión y conciliación son la tarea 4.

**Cierre S7: 4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** La prueba final de navegador `s7_ca227_ui8` pasó **1/1**, cero fallidas/omitidas/canceladas, con respuesta del asistente identificada y base eliminada. Build y lint salida 0; `npm test` **502/502**, cero fallidas/omitidas/canceladas. La [matriz](../specs/CONCILIACION-CAPTURA-ORDEN.md) conserva CA-227 `pendiente` con evidencia parcial: la puerta valida 35 guías y 45 anclas declaradas, pero no acredita todos los campos, mensajes de error y estados de cada superficie ni todas las afirmaciones semánticas frente al servidor. Ese inventario completo es trabajo posterior, no un bloqueo para el recorte S7. No hubo cambio HTTP ni esquema: API global, aislamiento de BD e instalación sin ejemplos no se ejecutaron conforme al plan. El navegador sí utilizó el arnés de BD, API, web y OIDC propios; ninguna base quedó conservada. `git diff --check` y referencias locales de plan/matriz/corte se comprobaron. No hay bloqueo de S7. S7 queda sin commit ni staging; no hubo push, merge, PR ni despliegue, ni datos o recursos reales de LABDEN.

## Inicio S8 · completar CA-227 · 2026-10-14

David pidió commit de S7 y arrancar S8. S7 quedó en `8ec50832dfa5a122edb44483b95b29f3808d4cfd`; rama `feat/captura-f1-validacion`, índice y trabajo limpios tras el commit. El [plan S8](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **5 tareas**, 0 terminadas y solo tarea 1 en curso. CA-227 permanece pendiente en la matriz. La primera búsqueda halló 490 apariciones de controles, estados, errores y anclas en 41 de 72 fuentes del área; ese número es una cuenta léxica, aún no un inventario de nodos JSX. `@babel/parser` instalado 7.29.7; Context7 de Babel consultado con una pregunta pública sobre análisis JSX, solo para preparar el inventario, sin cambiar dependencias ni enviar código del ERP.

**S8 tarea 1 terminada; solo tarea 2 en curso.** El [inventario reproducible](CAPTURA-S8-AYUDA-INVENTARIO.md) analiza 43 archivos JSX: 176 campos, 49 errores y 40 estados. Carecen de ancla local 38 campos, 13 errores y 7 estados en 16 archivos; 60 declaraciones de ancla contienen 45 ids estáticos distintos y una declaración dinámica. Es una observación de fuente, no un dictamen de cada ruta renderizada. `@babel/parser` 7.29.7 se declaró como dependencia de desarrollo directa; `npm ci --ignore-scripts --no-audit --no-fund` salió 0 y el inventariador repitió las cuentas tras instalar. La puerta S7 sigue verificando referencias declaradas, pero no cada campo/error/estado. Ningún archivo de API, migración o producto clínico se tocó en esta tarea. CA-227 continúa pendiente.

**Autorización vigente de David:** desde S8, cada sprint terminado recibe su propio commit local sin esperar una orden adicional. El commit selecciona solo archivos revisados del sprint y se hace después de verificar su cierre; push, merge, PR y despliegue siguen sin autorización. S8 debe completar CA-227 antes de declararse terminado.

**Tarea 2 en curso, primer diagnóstico:** el inventario muestra que anclas de sección compartidas cubren decenas de campos (35 en odontograma; 11 en cotización y repetición). No se tratarán como ids individuales ni se declarará CA-227 verificada solo por dar nombre a las secciones. Se definirán ids estables por tipo de campo, error y estado y clave de instancia para filas repetidas, con puerta que detecte ausencias. Todavía no se cambió producto ni se ejecutó una prueba nueva de esta tarea.

**Tarea 2 en curso, corte de implementación:** se asignaron identificadores literales únicos a los 176 controles nativos, 49 nodos `role="alert"` y 40 nodos `role="status"` de las 43 fuentes JSX inventariadas; los 265 tienen una referencia de ayuda local o heredada. La puerta de Vite invoca ahora el inventario AST y falla ante identificadores ausentes o duplicados, además de las referencias de guía previas. Se incorporó `captura.solicitante` como referencia exacta de su guía. Mutaciones focales de las tres categorías y de duplicado pasan **6/6** en `captura-ca227-compilacion.test.mjs`; build y lint salen 0; `npm test` pasa **503/503**, cero fallidas/omitidas/canceladas. Estos resultados no cubren aún claves de instancia para controles renderizados por listas, mensajes sin rol, identificadores de pantalla ni la concordancia semántica completa; la tarea 2 y CA-227 siguen abiertas. API, base y navegador no se ejecutaron en este corte porque no se modificó contrato HTTP/esquema y todavía no se llegó al recorrido de aceptación. Índice vacío; no se creó commit de S8.

**S8 tarea 2 terminada; solo tarea 3 en curso · 2026-10-15.** El [inventario ampliado](CAPTURA-S8-AYUDA-INVENTARIO.md) cubre 44 fuentes: 186 campos, 56 errores, 46 estados, 155 mensajes condicionales y 53 pantallas. Todos tienen id literal y ayuda local o heredada; no hay brechas de clave de instancia en listas JSX. El verificador del build rechaza id ausente o duplicado, ancla sin guía y lista sin clave; mutaciones focales **9/9**, build y lint salida 0. El navegador aislado `s8_ca227_ui16` pasó **1/1**: laboratorio y portal, foco, límite, error, borrador guardado, ids compuestos y contenido reservado. La base se eliminó. Los intentos ui11–ui15 detectaron el contenedor detenido, preparación de catálogo fuera de transacción, selector y alcance de foco del test; corregidos antes de ui16. Sigue pendiente la revisión semántica completa y la regresión de cierre; CA-227 permanece pendiente mientras tanto.

**S8 tarea 3 terminada; solo tarea 4 en curso.** Las 35 guías y el asistente comparten `captura-v1`. La puerta compara tipos habilitados, vocabulario y nombres de nueve estados, referencias exactas, reglas por guía y filas L4/L5/L7/L8/L9/L10 con su contrato editorial; coteja 60 MiB, 500, 2 000 y 500 caracteres con fuentes de servidor, además de 300 y 10 000 con validadores compartidos. Las mutaciones sobre regla válida en guía ajena, fila ajena, límite falso, motivo de pruebas falso y ajuste después de Terminada fallan como se espera. Las pruebas de coherencia CA-015 y API S2-A cubren guardas de esas filas; la prueba API nueva comprueba `can_change=false` en Terminada aún no entregada. La revisión se limita a las afirmaciones comprobables de esas guías: texto editorial libre requiere cotejo al cambiarlo, por lo que el build no se presenta como demostración universal de prosa.

**S8 tarea 4 terminada; solo tarea 5 en curso.** `s8_ca227_ui16` pasó **1/1**, cero fallidas, omitidas o canceladas y base eliminada. Desde contextos sintéticos de laboratorio y personal de clínica abrió la ayuda inicial; el foco en paciente y búsqueda activó las guías publicadas, y el asistente devolvió respuesta de la misma versión. El laboratorio provocó errores, añadió un segundo trabajo y guardó un borrador; se verificaron el estado nuevo, el ancla de su pantalla y los ids compuestos sin duplicados. El portal provocó y vio el error de 301 caracteres con límite de 300, conservó ids únicos y no recibió la cotización interna. Sin errores de página. El recorrido no usa datos reales ni servicios externos.

**Cierre S8 · 2026-10-15: 5/5 tareas terminadas frente a 5 comprometidas; ningún sprint ni tarea en curso.** CA-227 queda `verificado` en la [matriz](../specs/CONCILIACION-CAPTURA-ORDEN.md). `npm ci --ignore-scripts --no-audit --no-fund`, build y lint salieron 0; `npm test` final **506/506**, cero fallidas, omitidas o canceladas. La puerta focal CA-227 pasó **9/9** dentro de esa suite. El navegador final `s8_ca227_ui_final` pasó **1/1**, cero fallidas/omitidas/canceladas y base eliminada, después de la última modificación de producto. La API global corrió 45 grupos aislados antes de detenerse: **194 aprobadas, 1 fallida y 3 omitidas**, 45 bases eliminadas. `api_lecturas` falló **8/9** por timeout SQL 57014 en búsqueda de folio de Producción, ajena a archivos de S8; el primer reintento focal repitió **8/9**. El segundo reintento focal pasó **9/9**, cero fallidas/omitidas, y el grupo principal separado pasó **1360/1360**, cero fallidas/omitidas. Así, las **últimas ejecuciones de los 46 grupos** suman **1555 aprobadas, 3 omitidas previstas, 0 fallidas**; no se describe la primera invocación global como verde. Las tres omisiones son casos Playwright P12/P13/P15 y P7/P8 ejecutados en modo sin servidores. Todas las bases de esos recorridos se eliminaron. El timeout intermitente de `lecturas` queda registrado como riesgo ajeno al cierre de CA-227; no se cambió ni silenció esa prueba.

**No ejecutadas por alcance:** `npm run test:db-isolation` e instalación sin ejemplos, porque S8 no creó migración ni cambió esquema. No se hizo auditoría general. El [inventario](CAPTURA-S8-AYUDA-INVENTARIO.md) es estático para 44 fuentes; el navegador focal no recorre todas las ramas condicionales. `git diff --check` y enlaces locales de los documentos editados pasaron. Cambios de S8 listos para commit local selectivo conforme a la autorización de David; sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S9 · privacidad del asistente CA-228 · 2026-10-15

S8 quedó en el commit local `f5e409c0f234d7625b455d025c461768d9fe9f26`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S9. El [plan](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-228 sigue pendiente. Línea base: `captura-ayuda`, `captura-ayuda-estados` y `captura-descripcion-documento` **15/15**, cero fallidas/omitidas/canceladas. `responderAyudaCaptura` recibe pregunta, versión y disponibilidad, consulta el catálogo estático `GUIAS_CAPTURA` y no tiene ruta a API/orden ni llamada de red. `AyudaCaptura` solo le pasa la pregunta y disponibilidad; las pruebas existentes ya cubren corpus/contexto inyectados y rechazo de preguntas sensibles, pero falta matriz ampliada por audiencia y navegador con datos visibles en la pantalla. No se ha cambiado producto.

**S9 tarea 1 terminada; solo tarea 2 en curso.** La línea base 15/15 y la lectura de `responderAyudaCaptura`/`AyudaCaptura` fijan la frontera: el asistente consume la pregunta, la versión y disponibilidad; devuelve `version`, `items` del catálogo y `message`. La pantalla no le pasa sesión, orden, paciente, precio ni notas. No se encontró una llamada de red del asistente en ese camino. React 18.3.1 y Playwright 1.63.0 instalados; Context7 de React 18 y Playwright 1.63 consultado con preguntas públicas antes de ampliar el recorrido.

**S9 tarea 2 terminada; solo tarea 3 en curso.** [Contrato puro](../../production-board-v2/tests/captura-ca228-privacidad.test.mjs) **3/3**, cero fallidas/omitidas: seis audiencias reciben idénticos extractos publicados; propiedades privadas con getters que lanzan no se leen; un marcador de paciente, precio y nota no aparece en respuesta, ni con preguntas sensibles, versión ajena o ayuda indisponible. El corpus no publicado tampoco entra por opción inyectada, como ya comprobaba la línea base. No hubo cambio de producto porque el contrato vigente pasó.

**S9 tarea 3 terminada; solo tarea 4 en curso.** Navegador aislado `s9_ca228_ui2` **1/1**, base eliminada: laboratorio con paciente sintético guardado y personal de clínica con paciente escrito preguntan algo sensible y algo general; la respuesta no contiene marcador, precio ni nota, y la consulta no dispara petición de red tras terminar la carga de la pantalla. Versiones y guías siguen publicadas y no hay error de página. `ui1` dio **0/1** por una carga de reporte clínico disparada por el guardado de orden que coincidió con la observación del tráfico; el test se ajustó para comenzar a observar después de la carga en reposo y `ui2` pasó. La tarea 4 hará regresión y decisión de matriz; CA-228 continúa pendiente hasta ese corte.

**Cierre S9 · 2026-10-15: 4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** [CA-228](../specs/CONCILIACION-CAPTURA-ORDEN.md) queda `verificado`: el asistente solo devuelve guías publicadas de `captura-v1` o mensaje fijo y no lee sesión/orden ni hace petición de red al consultar. No se modificó producto, API, esquema ni integración; la funcionalidad ya cumplía y S9 completó su prueba. Build y lint salida 0; `npm test` **509/509**, cero fallidas/omitidas/canceladas; focal pura CA-228 **3/3**. Navegador final `s9_ca228_ui_final` **1/1**, cero fallidas/omitidas/canceladas, base aislada eliminada. `ui1` falló **0/1** por la carga clínica concurrente, `ui2` y final pasaron **1/1** cada una. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/HTTP), DB isolation e instalación sin ejemplos (sin migración). Bloqueos de S9: ninguno. La nota de 67 brechas de instancia que aparecía después del cierre S8 era obsoleta y se retiró; el inventario final S8 reporta cero. `git diff --check` y enlaces locales se revisan antes del commit. No hay push, merge, PR, despliegue ni uso de datos o recursos reales de LABDEN.

## Inicio S10 · CA-240 · 2026-10-15

S9 quedó en `647dfa2adb94a51017fdb188878d19e33eede555`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de iniciar S10. El [plan S10](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-240 sigue `pendiente`. R-240 pide lectura por persona, avisos al otro lado con folio y autor sin texto y evento `mensaje_enviado` sin texto. La prueba HTTP existente cubre cuatro personas y revocación; falta aceptación de apertura real en pantalla. No se presupone defecto de producto ni migración.

**S10 tarea 1 terminada; solo tarea 2 en curso.** La línea base `s10_ca240_base` pasó **1/1** en base aislada eliminada. El contrato HTTP existente ya cubría dos usuarios de clínica y dos de laboratorio, avisos dirigidos, GET sin marca, evento sin texto y revocación. La brecha fue evidencia de apertura en pantalla y de la marca individual también en el lado laboratorio; no se reprodujo defecto de producto.

**S10 tarea 2 terminada; solo tarea 3 en curso.** Se amplió el caso HTTP para marcar lectura de una persona del laboratorio y demostrar que la otra conserva sus dos mensajes pendientes. `s10_ca240_contract` pasó **1/1**, cero fallidas/omitidas/canceladas, base eliminada. El mismo caso cubre el lado clínica y los avisos de ambos sentidos sin copiar el texto. No cambió producto ni esquema.

**S10 tarea 3 terminada; solo tarea 4 en curso.** `s10_ca240_ui5` pasó **1/1**, cero fallidas/omitidas/canceladas, base eliminada. Dos sesiones OIDC de laboratorio entraron a una orden nativa sintética: cargar la orden y consultar por GET conservó los pendientes; abrir el chat marcó solo a la persona actual, mostró el mensaje y luego la segunda persona abrió el suyo. El aviso consultado contenía folio y autor, no el texto. `ui1` falló **0/1** porque Recepción no es destinataria de `ordenes.revisar`; `ui2`–`ui4` fallaron **0/1 cada una** por fixtures que no cargaban la orden en el editor nativo. Se corrigió el fixture de prueba y `ui5` pasó; no se cambió producto.

**Cierre S10 · 2026-10-15: 4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** [CA-240](../specs/CONCILIACION-CAPTURA-ORDEN.md) queda `verificado`: prueba HTTP de cuatro personas y navegador de dos sesiones de laboratorio acreditan lectura individual; avisos dirigidos con folio y autor y eventos `mensaje_enviado` sin texto. Build y lint salida 0; `npm test` **509/509**, cero fallidas/omitidas/canceladas; API focal **1/1** y navegador final **1/1**, ambas bases eliminadas. La apertura clínica se acreditó por HTTP; el navegador focal recorre el lado laboratorio. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio de servidor ni contrato HTTP), DB isolation e instalación sin ejemplos (sin migración). Bloqueos de S10: ninguno. Sin datos reales ni recursos de LABDEN; el commit local selectivo se hace tras revisar diff y estado Git. No hay push, merge, PR ni despliegue.

## Inicio S11 · CA-238 · 2026-10-15

S10 quedó en el commit local `95f53c462b3c3a4fc26f9f066e74cfb8c200de88`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S11. El [plan S11](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-238 sigue `pendiente`. Las pruebas anteriores cubren fragmentos del chat, pero no la matriz completa de cuatro actores y estados en un recorrido.

**S11 tarea 1 terminada; solo tarea 2 en curso.** `s11_chat_base` pasó **10/10**, base aislada eliminada. El código autoriza laboratorio por `ordenes.leer` y portal por contexto; el chat se cierra con `delivered_at` o `cancelled_at`. Faltaban aserciones conjuntas de cuatro actores, otra clínica y entrega con los cuatro mensajes preservados.

**S11 tarea 2 terminada; solo tarea 3 en curso.** `s11_ca238_api4` pasó **2/2**, cero fallidas/omitidas/canceladas y base eliminada. Dentista, personal, administrador y laboratorio escribieron un mensaje cada uno; los cuatro leyeron los mismos cuatro en orden. Otra clínica obtuvo 403 para GET y POST sin ID en respuesta. Los intentos `api1`–`api3` tuvieron **1/2** cada uno por fixtures de borrador/entrega que violaban revisiones de la base; se corrigió el fixture, sin cambio de producto.

**S11 tarea 3 terminada; solo tarea 4 en curso.** El mismo API 2/2 demostró borrador privado 409 `TRANSICION_INVALIDA` y entrega 409 `ORDEN_CERRADA`, sin perder mensajes ni acceso de lectura. `s11_ca238_ui1` pasó **1/1** con cuatro mensajes de los tres perfiles clínicos y laboratorio visibles en una sesión OIDC; después de entregar la orden sintética, el hilo seguía completo y no había botón para enviar. Base eliminada. El comando solo escribe aviso interno mediante `notify`; no tiene ruta de correo o WhatsApp.

**Cierre S11 · 2026-10-15: 4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** [CA-238](../specs/CONCILIACION-CAPTURA-ORDEN.md) queda `verificado`. Build/lint salida 0, `npm test` **509/509**, API focal **2/2**, navegador **1/1**, cero fallidas/omitidas/canceladas en las ejecuciones finales y bases aisladas eliminadas. Fallaron los tres primeros fixtures API **1/2** cada uno por transiciones SQL inválidas; no se reprodujo defecto de producto. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/contrato HTTP), DB isolation e instalación sin ejemplos (sin migración). Sin bloqueo de S11 ni recursos reales de LABDEN. Se revisa diff/índice antes del commit local selectivo; sin push, merge, PR o despliegue.

## Inicio S12 · CA-216 · 2026-10-15

S11 quedó en el commit local `e2eefba1d2ce707fbcf20264814da0a649c5130c`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S12. El [plan S12](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **3 tareas**, 0 terminadas y solo tarea 1 en curso. CA-216 sigue `pendiente`; existe una focal API aislada para destinatarios y regla, pero aún no se ha conciliado el criterio completo de evento, reintento y canal.

**S12 tarea 1 terminada; solo tarea 2 en curso.** `s12_ca216_base` pasó **2/2**, cero fallidas/omitidas/canceladas, base eliminada. La focal existente comprueba tres avisos dirigidos (uno por remitente, dentista y administración) con los dos trabajos, ajena excluida, revocación y regla desactivada. Faltaba fijar el replay idempotente y comprobar que no duplica evento/avisos. El comando usa `notify` para el panel interno; no invoca correo ni WhatsApp.

**S12 tarea 2 terminada; solo tarea 3 en curso.** La misma aceptación se reintentó con la misma clave y cuerpo: respuesta idéntica, un evento `pedido_aceptado` y un aviso por destinatario con ambos trabajos. `s12_ca216_replay` pasó **2/2**, cero fallidas/omitidas/canceladas, base eliminada. La segunda prueba conserva aceptación al apagar el panel de este tipo y muestra que otra regla no cambió. No hubo cambio de producto.

**Cierre S12 · 2026-10-15: 3/3 tareas terminadas frente a 3 comprometidas; ningún sprint ni tarea en curso.** [CA-216](../specs/CONCILIACION-CAPTURA-ORDEN.md) queda `verificado`. Build/lint salida 0, `npm test` **509/509**, focal API **2/2**, cero fallidas/omitidas/canceladas y base eliminada. La aceptación se invocó directamente por API; no hizo falta navegador. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/contrato HTTP), navegador (sin cambio de pantalla), DB isolation e instalación sin ejemplos (sin migración). Bloqueos: ninguno. Se revisa diff e índice antes del commit local selectivo; sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S13 · CA-221 · 2026-10-15

S12 quedó en el commit local `4c7f6cf2d4f717e928404d060bc40b0bea628068`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S13. El [plan S13](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **3 tareas**, 0 terminadas y solo tarea 1 en curso. CA-221 sigue `pendiente`; la focal CA-218 ya prueba paciente de espacios solos dentro de un rechazo agregado, pero no el positivo que conserva dos espacios interiores.

**S13 tarea 1 terminada; solo tarea 2 en curso.** `s13_ca221_base` pasó **3/3** en base aislada eliminada. `textoCaptura(300)` quita bordes y el rechazo agregado ya clasifica espacios solos como `CAMPO_OBLIGATORIO`. Faltaba comprobar el caso aislado y la persistencia de espacios interiores.

**S13 tarea 2 terminada; solo tarea 3 en curso.** `s13_ca221_exact` pasó **4/4**, cero fallidas/omitidas/canceladas, base eliminada. Entrada de espacios solos: 400 con error de campo `CAMPO_OBLIGATORIO` y recuentos de órdenes/versiones sin cambio. Entrada `"  Ana  López  "`: 201 y lectura API/base `"Ana  López"`. No hubo cambio de producto.

**Cierre S13 · 2026-10-15: 3/3 tareas terminadas frente a 3 comprometidas; ningún sprint ni tarea en curso.** [CA-221](../specs/CONCILIACION-CAPTURA-ORDEN.md) `verificado`. Build/lint salida 0, `npm test` **509/509**, focal API **4/4**, cero fallidas/omitidas/canceladas y base eliminada. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/HTTP), navegador (sin cambio de pantalla), DB isolation e instalación sin ejemplos (sin migración). Bloqueos: ninguno. Diff e índice se revisan antes del commit local selectivo; sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S14 · CA-226 · 2026-10-15

S13 quedó en el commit local `d38e293e341614d9f10008e9d696ecc2e6510a82`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S14. El [plan S14](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **3 tareas**, 0 terminadas y solo tarea 1 en curso. CA-226 sigue `pendiente`. El navegador existente recorre una subida incierta, reintento, envío, recuperación y acuse; falta confirmar su ejecución actual y conciliar el criterio.

**S14 tarea 1 terminada; solo tarea 2 en curso.** R-226 y CA-226 piden que no haya éxito mientras un archivo falta, y que el pedido del portal muestre folio, trabajos, avisos y espera de aceptación. La prueba existente usa OIDC, API y PostgreSQL reales del arnés, con fallos sintéticos controlados de subida y lectura. `s14_ca226_ui_base` pasó **1/1**, cero fallidas/omitidas/canceladas y base eliminada. No apareció brecha funcional.

**S14 tarea 2 terminada; solo tarea 3 en curso.** El mismo recorrido comprueba botón de envío bloqueado con archivo 503 y nombre pendiente; reintento de subida con igual clave; envío contado una sola vez incluso después de 503 al leer; recuperación con folio, trabajo, avisos vigentes o ausencia explícita, estado «Esperando la aceptación del laboratorio» y sin importe para personal. No hubo cambio de producto ni de prueba porque el caso existente cubría el criterio.

**Cierre S14 · 2026-10-15: 3/3 tareas terminadas frente a 3 comprometidas; ningún sprint ni tarea en curso.** [CA-226](../specs/CONCILIACION-CAPTURA-ORDEN.md) `verificado`. Build/lint salida 0, `npm test` **509/509** y navegador aislado **1/1**, cero fallidas/omitidas/canceladas; base eliminada. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/HTTP), DB isolation e instalación sin ejemplos (sin migración). Bloqueos: ninguno. R-226 en canales distintos del pedido del portal conserva sus filas propias; S14 no los declara verificados. Solo documentación del sprint y matriz; se revisa diff/índice antes del commit local selectivo. Sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S15 · CA-225 · 2026-10-15

S14 quedó en el commit local `b4435c9010a83486acaebc2ee5dbda166a9e48c4`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S15. El [plan S15](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-225 sigue `pendiente`. Hay prueba pura de Enter y navegador SPA con quedarse, descartar y guardar, pero falta cierre de pestaña y cotejo de botones Cancelar/Volver.

**S15 tarea 1 terminada; tarea 2 en curso.** Línea base: prueba pura de Enter 2/2 y navegador SPA previo 1/1 en arnés. `CapturaOrdenPage` bloquea Enter en campos INPUT/SELECT, conserva Enter en TEXTAREA y muestra un botón explícito de guardar; usa `useBlocker` y `beforeunload` cuando hay cambios. Los botones «Cancelar» y «Volver» localizados en paneles son `type="button"`; aún falta ejecución en navegador con captura sucia.

**S15 tarea 2 parcial; tarea 3 en curso.** La ampliación del navegador pulsó Enter en el campo multilínea y comprobó cero POST de alta y ningún cambio en los conteos de órdenes/cotizaciones. Falta alcanzar y pulsar los controles literales «Cancelar» y «Volver» en el contexto sucio. La primera corrida falló por esperar que Enter no añadiera salto de línea a TEXTAREA; se corrigió la expectativa y se restauró el texto para los pasos siguientes. No hubo defecto de producto.

**S15 tarea 3 terminada; tarea 4 en curso.** La primera variante de cierre de página no emitió diálogo en Chromium; la variante de navegación se interrumpió por espera circular del diálogo. La focal final `s15_ca225_ui4` pasó **1/1** en base desechable: `beforeunload` al intentar salir de la pestaña sucia, cancelación que conserva pantalla y cero alta adicional; quedarse, descartar y guardar borrador de la navegación SPA, con exactamente un POST de alta al guardar explícitamente. Base eliminada.

**Cierre S15 · 2026-10-15: 3/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** CA-225 queda `pendiente`: tarea 2 conserva la brecha de botones «Cancelar»/«Volver» en navegador sucio. Build/lint salida 0, `npm test` **509/509**, navegador aislado final **1/1**, cero fallidas/omitidas/canceladas en las corridas finales; la primera corrida focal falló por expectativa de TEXTAREA, la segunda por no emitir diálogo de `page.close`, la tercera se interrumpió por espera circular y la cuarta pasó. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/HTTP), DB isolation e instalación sin ejemplos (sin migración). Sin cambio de producto; solo prueba y documentación. La brecha queda registrada para un sprint independiente; se continúa con otro criterio sin auditoría general. Sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S16 · CA-223 · 2026-10-15

S15 quedó en el commit local `ce7b120`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S16. El [plan S16](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **3 tareas**, 0 terminadas y solo tarea 1 en curso. CA-223 sigue `pendiente`; se comprobarán las dos audiencias y la ausencia de ventana con la API aislada.

**S16 tarea 1 terminada; tarea 2 en curso.** `comprobarDuplicadosCaptura` proyecta solo coincidencias que `autorizarVistaCaptura` permite; `mensajeDuplicadoCaptura` elige texto por contexto laboratorio/portal. Las pruebas existentes cubrían portal fuera de alcance y contexto mixto, pero no exigían ausencia de folio ajeno ni ausencia de ventana en portal. No hubo defecto de producto en la lectura focal.

**S16 tarea 2 terminada; tarea 3 en curso.** Nueva focal API para portal sin ventana: `409 CONFIGURACION_PENDIENTE`, sin id de laboratorio/cliente/dentista y sin `submitted_at`. Se reforzó el caso fuera de alcance con folio oculto. Primera focal 3/3; focal integrada final 7/7, bases desechables eliminadas.

**Cierre S16 · 2026-10-15: 3/3 tareas terminadas frente a 3 comprometidas; ningún sprint ni tarea en curso.** [CA-223](../specs/CONCILIACION-CAPTURA-ORDEN.md) `verificado`: portal sin ventana y fuera de alcance no recibe identidades ajenas; el laboratorio autorizado recibe folio y capturista visibles. API aislada final **7/7**, build/lint salida 0 y `npm test` **509/509**, cero fallidas/omitidas/canceladas. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio de servidor/HTTP), navegador (mensajes focales de respuesta API), DB isolation e instalación sin ejemplos (sin migración). Solo pruebas y documentación; ningún bloqueo funcional. Diff e índice revisados antes del commit local selectivo. Sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S17 · CA-224 · 2026-10-15

S16 quedó en el commit local `8612c9f0ec88d801a6049b9a0645c68f25be64de`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S17. El [plan S17](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **4 tareas**, 0 terminadas y solo tarea 1 en curso. CA-224 sigue `pendiente`; se comprobará en Removible, Fija y revisión sin abrir una auditoría general.

**S17 tarea 1 terminada; solo tarea 2 en curso.** R-224/CA-224 cotejados con `OdontogramaCaptura`, `RevisionOrdenPanel`, `AltaDirectaAceptacion` y `CotizacionCaptura`. Focales puras de deducciones, odontograma y fechas **28/28**; navegador base del odontograma **1/1**, base eliminada. Removible muestra arcada/extensión/piezas desde dientes, ganchos y diseño; Fija calcula orden de boca. Brecha concreta: revisión recibe `proposal_item_id`, `proposal_business_days` y `proposal_base_date`, pero no muestra el origen de la fecha propuesta.

**S17 tarea 2 terminada; solo tarea 3 en curso.** Navegador de odontograma ampliado **1/1** en `s17_ca224_ui_final`, base eliminada: puente infiere pilar de diente normal y póntico de ausente, permite cambiar el papel, muestra orden de boca sin campo editable; removible recalcula arcada, extensión, piezas y ganchos al cambiar dientes y diseño bilateral sin editar resultados. Se corrigió «1 piezas» y se mostró el origen del cálculo. Prueba pura del papel inicial **6/6** en su archivo.

**S17 tarea 3 terminada; solo tarea 4 en curso.** La revisión API entrega nombre, versión, plazo y fecha base del concepto más lento; focal `s17_ca224_review3` **4/4**. El cálculo de fechas aislado pasó **6/6** y componentes de revisión/cotización **2/2**: fecha propuesta y recargo calculado se muestran con origen fuera de campos editables. La focal de navegador `s17_ca224_review_ui_final` **1/1** abrió la revisión de una orden sintética con fecha de recepción, leyó el concepto de origen y cambió la fecha compromiso. Descubrió que el cliente permitía enviar sin motivo y recibía un error genérico; ahora exige motivo antes del POST y conserva la fecha elegida. La prueba pura del formulario cubre el rechazo y aceptación del motivo. Las dos primeras corridas de revisión API fallaron por operación sintética no terminal en el fixture; corregido, la final pasó. La primera corrida de navegador falló por el defecto de validación; dos intentos previos no abrieron el arnés por puerto/Node/PATH y no crearon evidencia funcional. El recargo no se recorrió de forma interactiva en navegador: su origen e importe no editable se comprobaron con renderizado React de 20% sobre $100.

**Cierre S17 · 2026-10-15: 4/4 tareas terminadas frente a 4 comprometidas; ningún sprint ni tarea en curso.** [CA-224](../specs/CONCILIACION-CAPTURA-ORDEN.md) `verificado`: resultados deducidos y su origen en Removible, Fija, revisión y cotización. Navegador aislado del odontograma **1/1** y de revisión **1/1**, ambas bases eliminadas; API focal de revisión **4/4**, fechas **6/6**; renderizado React **2/2**; build/lint salida 0 y `npm test` **513/513**. La API global inicial terminó 1362/1363 con una falla sin registro persistido; el reintento identificó 1362/1363 y la falla del caso CA-223 «sin ventana» en la base compartida. Se asignó una base propia a ese archivo en `dev/erp/test-api.mjs`; la corrida final pasó **48 grupos, 1560 aprobadas, 3 omitidas previstas, 0 fallidas/canceladas** (`/private/tmp/captura-s17-api-final.log`), grupo principal **1360/1360**. No se ejecutaron `npm ci` (manifiestos intactos), aislamiento de BD ni instalación sin ejemplos (sin migración). El recargo se verificó en paridad financiera y renderizado, sin interacción de navegador. Diff e índice revisados antes del commit selectivo. Sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S18 · CA-225 · 2026-10-15

S17 quedó en el commit local `aa41afb`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S18. El [plan S18](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) compromete **3 tareas**, 0 terminadas y solo tarea 1 en curso. No se repetirá Enter, SPA ni `beforeunload` ya verificados en S15; queda el recorrido de «Cancelar» y «Volver» con datos locales modificados.

**S18 tarea 1 terminada; solo tarea 2 en curso.** R-225 y la brecha S15 cotejados con `CapturaArchivosPanel` («Cancelar acción») y `PresupuestoAcciones` («Volver»). El primero tiene un motivo de retiro local; el segundo, canal y confirmante locales antes de convertir. La focal de navegador previa `s18_ca225_base` pasó **1/1** en base eliminada. Los dos botones son `type="button"` y están dentro de formularios o confirmaciones, por lo que el recorrido verifica su comportamiento real.

**S18 tarea 2 terminada; solo tarea 3 en curso.** `s18_ca225_cancel2` **1/1**: con motivo de retiro escrito, «Cancelar acción» cierra el formulario, conserva el enlace vigente y emite cero POST de retiro; la primera corrida falló por un selector accesible demasiado estrecho, se corrigió el selector sin cambiar producto. `s18_ca225_volver1` **1/1**: con canal y confirmante escritos, «Volver» cierra la confirmación, no emite POST de conversión y no crea revisión de la orden. Ambas bases desechables se eliminaron. Ningún defecto de producto reproducido.

**Cierre S18 · 2026-10-15: 3/3 tareas terminadas frente a 3 comprometidas; ningún sprint ni tarea en curso.** [CA-225](../specs/CONCILIACION-CAPTURA-ORDEN.md) `verificado` con la evidencia S15 de Enter, navegación SPA y `beforeunload`, más los controles «Cancelar acción» y «Volver» ejecutados en S18 con entradas locales. Focales aisladas **1/1 + 1/1**, build/lint salida 0, `npm test` **513/513**; cero fallidas/omitidas/canceladas en las corridas finales. Primera focal de «Cancelar acción» falló por selector, después pasó. **No ejecutadas por alcance:** `npm ci` (manifiestos intactos), API global (sin cambio servidor/HTTP), DB isolation e instalación sin ejemplos (sin migración). Solo pruebas y documentación; ningún bloqueo funcional. Diff e índice revisados antes del commit local selectivo. Sin push, merge, PR, despliegue, datos reales ni recursos de LABDEN.

## Inicio S19 · seis filas listas · 2026-10-15

S18 quedó en el commit local `a27366c16d4b9f9834a89e5a0c2872d344bbdbb6`; rama `feat/captura-f1-validacion`, índice y árbol limpios antes de S19. Otra sesión trabaja otro tema del ERP en su propio worktree; no se toca. El [plan](../specs/PLAN-CIERRE-CAPTURA-ORDEN.md) ordena los 220 pendientes por dependencia y propone S19–S30. S19 compromete **5 tareas**, 0 terminadas y solo tarea 1 en curso, sobre CA-160, CA-163, CA-183, CA-184, CA-198 y CA-219, que la trazabilidad estática marcó con aserción del núcleo.

**S19 tarea 1 terminada; solo tarea 2 en curso.** Línea base con Node 22 y arnés aislado, un caso propio por archivo (`s19_ca160`, `s19_ciclo`, `s19_ordenes`, `s19_dup`, `s19_indic`, `s19_estados`, `s19_cancel`, `s19_r219`): **38/38** API, cero fallidas/omitidas/canceladas, bases eliminadas; unitaria de estados **3/3**. Logs en `/private/tmp/captura-s19-t1/`. El cotejo con la SPEC, fila por fila, encontró que el dictamen «aserción del núcleo» de la trazabilidad no cubre todo el dado/cuando/entonces:
- CA-160: falta afirmar que la clínica no ve el borrador ni el presupuesto sin publicar, que sí ve el publicado, que «registrar» deja «Por aceptar» y que «registrar y aceptar» deja los dos eventos de la misma operación.
- CA-163: las pruebas son de dominio/base con un borrador del laboratorio; falta el borrador de la clínica invisible al laboratorio, fuera de «Por aceptar» y de duplicados, y el folio al enviar por HTTP. La «demanda al aceptar» remite a R-178 (externo DEC-CAP-88): solo se puede acreditar que no nace antes.
- CA-183: API acreditada (indicadores con etiquetas exactas, estado intacto, retiro al regreso); la pantalla ya los pinta, sin recorrido que lo observe.
- CA-184: API con dos trabajos del mismo tipo; la pantalla de Captura no muestra estado, urgencia ni compromiso por trabajo, y el detalle de producción muestra un compromiso único. Brecha de pantalla.
- CA-198: falta afirmar que la cancelación queda en la historia como no vigente y que su registro no cambió.
- CA-219: falta el removible con posiciones 1 a 7 y la sugerencia V-158 que no altera datos; el código se entrega como `DATOS_INVALIDOS` con subcódigo `AVISO_SIN_MOTIVO`.

**Cambio de modo de ejecución (David, 2026-10-15: «si puedes meter subagentes para acelerar las tareas, por favor hazlo»).** S19 sigue siendo el único sprint activo; sus tareas 2, 3 y 4 avanzan en paralelo con ejecutores Sonnet, cada uno con archivos propios y casos del arnés distintos (`s19t3_*`, `s19t4_*`). La tarea 5 (regresión y conciliación) empieza solo cuando cierren las tres.

**S19 tarea 2 terminada (CA-160/CA-163).** Dos pruebas nuevas al final de `apps/api/test-erp/captura-ca161-alta-directa.test.js`,
con un contexto de laboratorio sobre la misma clínica del portal (creado en la primera prueba S19, sin tocar fuentes):
- CA-160: el borrador del laboratorio da 404 al portal (lectura nativa y `/api/v1/orders`) y no sale en su lista; el
  presupuesto publicado sí lo ve la clínica (política «todos»); `registrar` deja `en_revision`, «Por aceptar» y la orden en
  la bandeja `estado=en-revision`, sin `pedido_aceptado`; `registrar_aceptar` es un solo comando (`operation_id` = clave) con
  `orden_registrada` y `pedido_aceptado` una vez cada uno, estado `aceptada` y fuera de la bandeja.
- CA-163: el borrador de la clínica no tiene folio, da 404 al laboratorio y no aparece en su lista ni en la bandeja; el del
  laboratorio da 404 al portal; ninguno genera `business_events`; un registro del laboratorio con el mismo paciente y
  dentista no lo toma como duplicado y recibe folio; al enviarse después el de la clínica, sí aplica la regla (409
  `DUPLICADO`); la demanda `orden_enviada` es 0 antes de aceptar y 1 después. La demanda positiva de R-178 sigue externa.
- Arnés: `s19t2_a` 0/2 (hook: el contexto dependía de otro `before`; error de la prueba), `s19t2_b` 2/2 (solo S19),
  `s19t2_c` 15/15 (archivo completo). Registros en `/private/tmp/captura-s19-t2/`.

**S19 tarea 4 terminada (CA-219), ejecutor Sonnet.** Caso nuevo en `captura-motivos-r219.test.js`: puente inferior con
póntico Normal y parcial superior 1–7 en ambos lados en la misma orden; sin motivo da 422 `DATOS_INVALIDOS`›`AVISO_SIN_MOTIVO`
con V-107 sobre el 35 y sin orden; con motivo da 201 y el motivo queda en el diente; V-158 sale una vez en `suggestions[]`
(`tipo:'sugerencia'`), no en `warnings`, no pide motivo ni bloquea, e ignorarla deja los 14 dientes `diente_repuesto` como se
enviaron (DTO, base y tras leer `reporte-clinico`). Arnés `s19t4_*`: 3/1, 3/1, 3/1 (errores de la prueba: orden de boca,
`sed` de macOS, tabla `order_works` inexistente) y 4/4; lint verde; `npm test` 513/0/0. Registros en `/private/tmp/captura-s19-t4/`.
Sin probar: aceptar la sugerencia (conversión a total).

**S19 tarea 3 terminada (CA-183/184/198), ejecutor Sonnet.** Producto: `CapturaOrdenPage.jsx` agrega en «Estado de la orden»
la lista «Estado de cada trabajo» (estado, Urgente/Normal, compromiso o «Compromiso por confirmar»), solo fuera de borrador;
sin cambio de API ni esquema. Pruebas: nueva API `captura-s19-estado-trabajos.test.js` (CA-184: fija en producción y
removible aceptado), nuevo navegador `tests/captura-s19-estados.e2e.mjs` (CA-183 y CA-184), y R197198 ampliado en
`captura-cancelacion.test.js` (CA-198: filas de cancelación idénticas tras descancelar, historia con ambas, vigencia por
`cycle.cancelled_at`). En la revisión quité una aserción que fijaba como requisito la ausencia de marca de vigencia en la
historia. Corridas del ejecutor en `/private/tmp/captura-s19-t3/` (API 0/1 ×3 y 1/1; navegador 0/1 ×2 y 1/1; errores de las
pruebas, no del producto). CA-163 se amplió en la tarea 5 con descartar/restaurar por HTTP y cero `stock_reservations`
(`s19t2_d` 15/15).

## Cierre S19 · 2026-10-15 · 5/5 tareas
Regresión con Node 22 (registros en `/private/tmp/captura-s19-t5/`): `npm run build` 0; `npm run lint` 0; `npm test`
**513/513**; `npm run test:api` en el arnés **48 grupos, 1564/1567 aprobadas, 0 fallidas/canceladas, 3 Playwright omitidas
por `--sin-servidores`**; navegador focal `s19t5_ui` (web 3027, API 3127) **1/1**. Sin migración: no se corrieron
`test:db-isolation` ni la instalación real. Matriz: CA-160, 183, 184, 198 y 219 → **verificado**; CA-163 sigue **pendiente**
solo por la demanda de material al aceptar (R-178, externa DEC-CAP-88). Siguiente: S20 (CA-010, CA-028) según la secuencia
provisional del PLAN; no se inicia sin definirlo.

## Inicio S20 · CA-010 y CA-028 · 2026-10-15
S19 cerrado en `f449ed1`. David: «inicia S20 con subagentes». Cuatro tareas (detalle en el PLAN): 1 línea base, 2 CA-010,
3 CA-028, 4 regresión y conciliación. **Solo la tarea 1 en curso**, con dos exploradores Sonnet de solo lectura.

**S20 línea base CA-028 (explorador).** Producto existente: migración 166 (`capture_prepare_portal_invitation`,
`capture_activate_portal_invitation`, `capture_change_portal_user`, `capture_request_portal_user`, guarda de permisos
internos), rutas de invitación, estado y solicitud, y pantallas `PortalUsuarios.jsx` y `SolicitudAltaPortal.jsx`.
`captura-usuarios-portal.test.js` ya afirma alta/suspensión/activación/baja con su acción en bitácora, restricción por
dentistas, concesiones sin economía del personal, rechazo de permisos internos y solicitud del administrador de clínica.
Brechas: motivo en la bitácora, restricción por sucursales, intento de economía para personal, independiente con portal
apagado, personal sobre independiente y administrador de clínica en la ruta de invitación. Tarea 3 asignada a un ejecutor
Sonnet (casos `s20t3_*`, solo pruebas); la línea base de CA-010 sigue en curso.

**S20 tarea 1 terminada; tareas 2 y 3 en curso en paralelo (ejecutores Sonnet).** Línea base CA-010 (explorador): no hay
prueba de terminología; ~25 textos visibles de Captura violan R-10 («Pilar» en hoja y cotización, «pilar» suelto en dos
mensajes del odontograma, «revisión» a secas en unas 18 frases, «cuenta» de acceso en 3); «sede» se usa solo para el
laboratorio y «sucursal» solo para la clínica. Se admiten «Tipo de pilar» (glosario de la SPEC, línea 353) y «sobre pilar
personalizado/prefabricado» (retenciones de la SPEC). Fuera de alcance: `components/produccion/` (`Resumen.jsx`,
`Actividad.jsx`), de producción y con otra sesión activa. Tarea 2: prueba nueva `tests/captura-ca010-terminos.test.mjs`,
corrección de textos y alineación de pruebas que esperan el texto viejo (casos `s20t2_*`).

**S20 tarea 3 terminada (CA-028), ejecutor Sonnet.** Seis pruebas nuevas en `captura-usuarios-portal.test.js`, sin cambio de
producto: motivo (`data->>'reason'`) en la bitácora de alta preparada, alta, suspensión, activación, baja y solicitud;
personal restringido a sucursales (`branch_scope_restricted` y `order_context_branch_scope`, sucursal sintética);
economía o permisos internos pedidos por HTTP (`role_ids`, `grants`, `permissions`) rechazados sin intención ni invitación,
y tras activar el rol de la API no puede conceder economía (`manual grant scope denied`) ni permisos internos
(`PERMISO_PROTEGIDO`); independiente con portal apagado 422 `OPCION_NO_DISPONIBLE`; personal sobre independiente 422
`ROL_INVALIDO`; administrador de clínica 403 en invitaciones y 201 en su solicitud, sin crear invitación. En la revisión
quité un bloque que insertaba economía como propietario de la base y solo emitía un diagnóstico: el propietario salta las
guardas por diseño y CA-028 exige el rechazo del comando. Corridas `s20t3_a` 6/3, `s20t3_b` 7/2 (errores de la prueba),
`s20t3_c` 9/9, `s20t3_d` 9/9 y, tras la revisión, `s20t3_e` 9/9; lint limpio. Registros en `/private/tmp/captura-s20-t3/`.

**S20 tarea 2 terminada (CA-010), ejecutor Sonnet; tarea 4 en curso.** Prueba nueva `tests/captura-ca010-terminos.test.mjs`
(extrae con `@babel/parser` literales, plantillas y JSXText de las fuentes de Captura; en la API solo mensajes en español):
33 violaciones con `f449ed1`, 0 después. Textos corregidos: «revisión» → «revisión del laboratorio» o «número de
revisión» en pantalla, ayuda, duplicados y cancelación (API); «cuenta» de acceso → «usuario» (3); «Pilar» → «Pilar de
puente» / «Tipo de pilar» en hoja y cotización, y «pilar de puente» en dos mensajes del odontograma. Pruebas de navegador
alineadas al texto nuevo. **Dudas para David** (listadas en `DUDAS_PARA_DAVID` de la prueba, sin cambiar): «en revisión» y
«En revisión» del saldo por decidir (AUD-73) en `CuentaPortalCaptura.jsx`, y «requiere revisión» del enlace de escaneo en
`CapturaArchivosPanel.jsx`; además la SPEC nombra «En revisión» como estado (líneas ~8835 y ~8921), en tensión con R-10.
Navegador del ejecutor: 6 focales 1/1. Dos fallas revisadas por mí: `captura-s2-permisos` esperaba «Urgencia: $» y S17
(`aa41afb`) cambió la etiqueta a «Urgencia calculada»; alineada, `s20t4_captura_s2_permisos` 1/1.
`captura-estado-recuperacion` falla por timeout del selector «Dentista solicitante» también sobre `f449ed1` (worktree
temporal desechable, caso `s20t4_head_recup`, 0/1): **falla previa a S20, ajena a CA-010**, queda como hallazgo abierto.
Regresión: build/lint 0, unitarias 516/516; `test:api` corriendo. Registros en `/private/tmp/captura-s20-t2/` y `-t4/`.

**Decisiones de David sobre las dudas de CA-010 (2026-10-15).** (2) «requiere revisión» del enlace de escaneo: «Nadie
debe revisarlo, quita eso» → `CapturaArchivosPanel.jsx` muestra «Enlace no disponible» y, si existe, el mensaje de
validación; retirado de `DUDAS_PARA_DAVID` (prueba 3/3). (3) Nombre de estado «En revisión» en la SPEC: «no es necesario,
quítalo» → un ejecutor Sonnet lo sustituye por «Por aceptar» solo donde nombra el estado (las citas de otros sistemas y
los identificadores quedan). (1) «en revisión» del saldo por decidir (AUD-73): David pidió opciones; queda pendiente de su
elección. **Incidencia de regresión:** `test:api` se detuvo en `api_lecturas` con 503 por timeout SQL 57014 en
`/api/v1/produccion/eventos` (también sola, `s20t4_lecturas` 8/1) mientras el clúster de escala de la otra sesión usaba
61 % de CPU; S20 no toca producción. El grupo `api` corre aparte (`s20t4_api`). Por indicación de David, el diagnóstico de
`captura-estado-recuperacion` (tarea pequeña de S21) avanza en paralelo, solo lectura, con un verificador Sonnet.

**SPEC sin el estado «En revisión» (decisión 3 aplicada).** 45 líneas cambiadas a «Por aceptar» (diagrama §5 alineado,
transiciones, matrices, CA-037/115/118/124/148/166/169/170/182/192/201, DEC-CAP-100 «Lectura aplicada») y nota fechada
junto a R-10. Quedan 14 menciones a propósito: evidencia de LABDEN, descripción del código actual de Inovatech, RL-221, el
identificador `en_revision` y la cita literal de David en DEC-CAP-100 (la nota nueva la precisa). Solo cambió la SPEC.

**Decisión 1 aplicada (David, 2026-10-15: «quítalo, no sirve de nada»).** `CuentaPortalCaptura.jsx` ya no muestra «Incluye
$X en revisión.» ni la columna «En revisión» del saldo por decidir; la API conserva `saldo_en_revision` (lo usan otras
pantallas). `DUDAS_PARA_DAVID` quedó vacía y se retiró de la prueba de términos (2/2). Navegador `captura-s2a-cuenta`
1/1 (caso `s21_captura_s2a_cuenta`). CA-010 queda sin dudas abiertas. Fuera de Captura sigue «saldo en revisión» en la
vista previa del portal de Dentistas (`PortalClinica.jsx`, AUD-89), decisión previa de David que no se tocó.

**Diagnóstico de `captura-estado-recuperacion` (verificador Sonnet, solo lectura).** H3 (falla la petición) y H2 (la
pantalla dejó de llenar el select) refutadas; H1 confirmada con otra causa: la prueba nació en `6251f9d` sembrando un
contexto `lab_staff` sin `capture_duty`, que el producto trata como solo lectura (`can_capture:false`,
`captura-ordenes.js:41`), así que nunca pide `/captura/referencias`. Defecto de la prueba, no del producto. Corrección
aplicada (opción 1, la de las demás pruebas de navegador): `capture_duty='reception'` en el INSERT. Navegador
`s21_captura_estado_recuperacion` **1/1**. Registros en `/private/tmp/captura-s21-diag/`.

### Corte de cierre S20 · 2026-10-15 · 4/4
Regresión: build/lint 0; unitarias 515/515 (una menos que antes: se retiró la prueba de dudas, ya resueltas); `test:api`
por grupos: 47 aislados verdes salvo `api_lecturas` (57014 por carga externa; repetido sin carga `s20t4_lecturas2` 9/9);
grupo `api` (`s20t4_api`) 1368/1368; 3 omitidas (Playwright con `--sin-servidores`); ninguna sin ejecutar. Navegador:
focales del texto, `captura-s2-permisos` 1/1, `captura-s2a-cuenta` 1/1, `captura-estado-recuperacion` 1/1. CA-010 y
CA-028 → verificado. Sin migración. Siguiente: definir S21 (CA-011/012/013 y §11.1) antes de iniciarlo.

### Inicio S21 · 2026-10-15 · HEAD `6f6b479`
David: «dale a S21». Filas CA-011, CA-012, CA-013 (§11.1). Tarea 1 (prueba de navegador de recuperación) ya hecha en el
cierre de S20. En curso: tarea 2, línea base y cotejo (explorador Sonnet, solo lectura, casos `s21t2_*`).

**S21 tarea 2 hecha (línea base, verificador Sonnet).** Suites existentes 15/15 (`s21t2_a`–`d`); sonda propia 3/3
(`s21t2_e`, `/private/tmp/captura-s21-t2/`). El producto cumple CA-011 y CA-013 salvo un hueco: `header.received_at` desde
el portal daba 400 `DATOS_INVALIDOS` sin nombrar el campo (V-086 exige `CAMPO_NO_PERMITIDO` con el campo) → corregido en
`dominio/captura-ordenes.js:92`. CA-012: orden real 401 → 403 → 400 → 404; con permiso, la orden de otra clínica responde
404 idéntico a una inexistente; se lee conforme a V-004 («el recurso no existe, ya autorizado el actor») y a «nunca 404
antes de 403»: no requiere decisión. Nombres de la API: no hay precio, descuento ni nota interna en el pedido (caen en
`CAMPO_NO_PERMITIDO`); la fecha de recepción es `header.received_at`. En curso: tareas 3 y 4 en un archivo nuevo
`captura-s21-autoridad.test.js` (ejecutor Sonnet, casos `s21t3_*`).

**S21 tareas 3 y 4 hechas.** Archivo nuevo `apps/api/test-erp/captura-s21-autoridad.test.js` (ejecutor Sonnet) con cuatro
pruebas: CA-011 (usuario con contexto de recepción y de clínica; campos de autoridad 400 `CAMPO_NO_PERMITIDO` con nombre;
cliente/dentista ajenos y contexto cruzado 403; conteos sin cambio; control de laboratorio), CA-012 (401 → 403 → 400 →
404; ajena e inexistente con cuerpo idéntico salvo `request_id`; sin datos ajenos en ningún cuerpo), CA-013 (19 campos ×
lugar y `header.received_at` con su nombre) y edición: borrador del portal 200 sin cambiar cliente, estado, folio,
aceptación ni congelado; orden aceptada → 409 `PEDIDO_ACEPTADO` (V-017/V-315) exacto en vista previa y edición, sin cambiar
fila, importe, cotizaciones ni instrucciones. Revisión propia: la prueba aceptaba «403 o 409» y «≥400»; sonda
`s21t3_sonda` mostró 409 `PEDIDO_ACEPTADO` y se fijó ese código. Límite: la orden aceptada no se incorporó al circuito,
así que el congelado real del importe (`frozen_at`) no se ejerce; queda anotado. Focal `s21t3_e` (S21 + ordenes + edición
portal + validación agregada) 16/16. En curso: tarea 5, regresión completa.

**Preparación de S22 (§11.2, CA-029–038), solo lectura, sin corridas; explorador Sonnet.** El dictamen previo quedó viejo:
CA-032 ya tiene aserciones (`captura-alta-rapida-dentista.e2e.mjs`, `.test.mjs`, `captura-alta-rapida-alcance.e2e.mjs`;
falta afirmar «sin usuario»), CA-033 y CA-034 están casi listas (falta la ausencia de cédula y la llave cruzada entre
dentistas). Parciales: CA-029 (CASO-057, edición de un trabajo sin tocar el otro, `quantity` no cobra), CA-030 (columnas
de quién/cuándo del pedido de portal y sucursal enviada inmutable), CA-035 (`CAMPO_NO_PERMITIDO` del folio externo,
impresión), CA-036 (versión con autor y motivo en cada edición de textos), CA-037 y CA-038 (4 000 se guarda y 4 001 se
rechaza: posible error genérico de la base en vez de `TEXTO_DEMASIADO_LARGO`). Contradicción interna de la SPEC en CA-031:
V-042 dice 422 `DENTISTA_REQUERIDO`, CA-031 dice 422 `CAMPO_OBLIGATORIO`, y el producto responde 400 `DATOS_INVALIDOS`
con `CAMPO_OBLIGATORIO` en `header.requesting_dentist_id`: decisión de David antes de afirmarla.

**Decisión de David sobre CA-031 (2026-10-15, «ale», leído como opción a).** El sistema queda como está: sin dentista
responde 400 `DATOS_INVALIDOS` con `CAMPO_OBLIGATORIO` en `header.requesting_dentist_id` y no guarda nada. Se corrigieron
V-042 y CA-031 en la SPEC con nota fechada. El oráculo de cálculo (`tests/oraculo/calc-spec.mjs:775`) conserva su bloqueo
interno `DENTISTA_REQUERIDO`: es un nombre del oráculo, no de la API. CA-031 entra en S22.

### Corte de cierre S21 · 2026-10-15 · 5/5
Regresión (`/private/tmp/captura-s21-t5/`): build/lint 0; unitarias 515/515; `test:api` 48 grupos, 1574 aprobadas, 0
fallidas, 3 omitidas (Playwright con `--sin-servidores`); ninguna sin ejecutar. CA-011, CA-012, CA-013 → verificado.
Pendiente anotado: congelado real del importe al editar tras incorporar al circuito (CA-013). Sin migración.

### Inicio S22 · 2026-10-15 · HEAD `1b59b3d`
David: «dale al que sigue». Tareas 1–4 en paralelo con cuatro ejecutores Sonnet, archivos nuevos
`captura-s22-{textos,folio,actores,trabajos}.test.js`, casos `s22t1_*`–`s22t4_*`.

**S22 tareas 1–4 (cuatro ejecutores Sonnet en paralelo).**
- T2 folio (`captura-s22-folio.test.js`): 1 prueba con 3 subpruebas, verde. CA-035: descartar no consume folio; folio
  externo 400 `CAMPO_NO_PERMITIDO`; hoja y documento solo con el folio del laboratorio. No cubre «ninguna pantalla pide
  folio externo».
- T4 paciente y trabajos (`captura-s22-trabajos.test.js`): 2/2. CA-029 con CASO-057 (3 800,00; editar fija no toca el
  `work_revision` de implantes; claves de línea conservadas; `quantity` 5 no mueve el total). CA-034: llave común entre
  dentistas y técnico ve el paciente sin economía. Observación sin violación de la SPEC: la edición de un borrador privado
  sube el `work_revision` de todos los trabajos (`dominio/captura-ordenes.js:126`); la de orden enviada no.
- T1 textos (`captura-s22-textos.test.js`): CA-036 y CA-038 verdes; tres fallos de producto reales, corregidos:
  (1) devolver con 2 001–4 000 caracteres daba **503**: el evento `pedido_devuelto` copiaba las observaciones a
  `order_events.detail` (CHECK ≤ 2 000, `022_flujo.sql:175`); ahora se recorta a 2 000 como en notas, calidad y logística
  (`dominio/captura-revision.js`); el texto completo sigue en `order_reviews`, que es lo que lee la clínica. (2–3) los
  mensajes de 4 001 eran genéricos; `textoCaptura` admite el texto de la SPEC por campo y ahora salen V-355 (observaciones
  al devolver) y V-033 (nota interna) literales (`contracts.js`, `captura-errors.js`, `modulos/captura-revision.js`,
  `modulos/tablero-ordenes.js`).
- T3 actores (`captura-s22-actores.test.js`): CA-030, CA-032 y cédula verdes. **CA-031 falla:** sin dentista la API
  responde 403 `NO_AUTORIZADO` (`authBody` en `modulos/captura-ordenes.js` exige el dentista para autorizar antes de
  validar). Corrección de mi parte: la línea base lo había dado como 400 y así se lo presenté a David al elegir la opción a;
  se le explicó y se le pidió elegir entre hacer el cambio (autorizar contexto y cliente, luego 400) o dejar 403 en la SPEC.
- Revisión propia: dos aserciones aceptaban «400 o 422»; sonda `s22_sonda` y se fijaron los códigos reales (400
  `DATOS_INVALIDOS`). Focal `s22_focal1` (S22 textos, folio, trabajos + textos, revisión dos trabajos, notas) 24/24.

**CA-031 con la opción a (David, 2026-10-15: «a»).** `authBody` (`modulos/captura-ordenes.js`): si el pedido trae
contexto y cliente pero no dentista (ausente o null), se autorizan contexto y cliente con la nueva
`autorizarContextoClienteCaptura` (extraída sin cambios de `autorizarActorCaptura`, `customer-access.js`) y se responde
la validación estricta: 400 `DATOS_INVALIDOS` con `CAMPO_OBLIGATORIO` en `header.requesting_dentist_id`. Sin permiso
sobre ese contexto o cliente sigue 403 sin detalle (aserción añadida con cliente ajeno e inexistente).
`captura-s22-actores.test.js` 4/4 aislado; se registra como grupo aislado `api_s22_actores` en `dev/erp/test-api.mjs`
porque activa la política de sucursal obligatoria, igual que `api_ca033_sucursal` (la corrida focal conjunta de ca033 con
`captura-ordenes` falla por esa política compartida; `captura-ordenes` solo 6/6). En curso: regresión completa.

**Preparación de S23 (CA-049, 051, 054, 056), solo lectura, explorador Sonnet.** El dictamen previo quedó viejo: ya
existen `tests/captura-odontograma-acciones.test.mjs`, su `.e2e.mjs` y `tests/captura-ca055-057.test.mjs`. Las cuatro
son parciales. Huecos: CA-049 sin aserción de «quitar una estructura» ni de versión nueva al cambiar lo guardado; CA-051
con texto distinto de V-127 (sin el concepto y en un solo renglón) y sin rechazos por rango/cuadrante/todos ni duplicado
entre trabajos; CA-054 sin afirmar que el 13 sigue ausente ni la copia de tipo de póntico/pilar; CA-056 sin precio
invariable con cofia, sin 422 `ATRIBUTO_NO_APLICA` por la API y con mensaje genérico frente a V-129. V-127 y V-129 fijan
el texto: se corrigen en producto, como V-033/V-355 en S22. Se abre al cerrar S22.

**Preparación de S24 (CA-064, 070, 081), solo lectura, explorador Sonnet.** CA-064 no tiene ninguna prueba, y no
existe una definición declarativa de bloques por tipo que se pueda comparar (despacho por `w.category` en
`CapturaOrdenPage.jsx`). CA-070 ya cubre la retención obligatoria y la `atornillada_directa` (API y unitaria). Le
falta el pilar personalizado en otra línea `anclaje_componente` del mismo diente, cobrado aparte, y la herencia de
sistema y conexión. CA-081 está casi lista (`captura-ca081-ambas-arcadas.test.js`, unitaria y e2e). Faltan los textos
de V-175 y V-171 que la SPEC fija palabra por palabra, el código `ARCADA_REQUERIDA` de V-170 cuando falta la arcada
(hoy sale `ARCADA_NO_ADMITIDA`) y afirmar que no se guarda material inferior. Los textos y el código se alinean al
producto con la SPEC, igual que en S22 y S23. Ninguna de las tres depende de las fuentes de CA-000.

### Cierre S22 · 2026-10-15
Regresión `/private/tmp/captura-s22-t5`: build 0, lint 0, unitarias 515/515, `test:api` 49 grupos 1 589 aprobadas,
0 fallidas, 3 omitidas (Playwright con `--sin-servidores`), ninguna sin ejecutar. Matriz: CA-029, 030, 031, 033, 034,
036, 037 y 038 verificadas; CA-032 y CA-035 parciales con el hueco escrito. Commit local sin push. Siguiente: S23.

### Inicio S23 · 2026-10-15 · HEAD `2063f24`
David: «dale al 24» (S22 se cerró primero; S23 y S24 en orden). Tareas 1–4 en paralelo con cuatro ejecutores Sonnet.

**S23 tareas 1–4 (cuatro ejecutores Sonnet en paralelo).**
- T1 CA-056 shared: ATRIBUTO_NO_APLICA por tipo de pilar fuera de un pilar de puente lleva V-129 literal
  (`shared/captura-odontograma.mjs`, `PAPEL_ETIQUETA`). Interpretación registrada: `{papel}` va con artículo («el 36 es
  un póntico») para que la frase sea gramatical. Póntico mal aplicado y valores fuera de catálogo conservan el mensaje
  genérico (V-129 no los cubre). Nueva `tests/captura-ca056-tipo-pilar.test.mjs` 4/4; unitarias 519/519.
- T2 CA-056 API (`captura-s23-pilar-api.test.js`, 2/2): puente 35-36-37; sin tipo, cofia o corona completa en el 35 →
  2 800,00 en los tres y el tipo guardado en la línea; cofia en el póntico → 422 `ATRIBUTO_NO_APLICA` (diente 36), sin
  escritura.
- T3 CA-051/054: aviso V-127 literal (`avisoAplicacionEditor` en `OdontogramaCaptura.jsx`, concepto y un renglón por
  diente) para aplicar y copiar; e2e ajustado; nueva `tests/captura-s23-seleccion-copia.test.mjs` 6/6 (rango, cuadrante,
  arcada, todos con rechazos informados; copiar deja el 13 ausente y copia tipo de póntico y de pilar). Arcada y «todos»
  se arman en el componente: la unitaria prueba la lógica pura que reciben.
- T4 CA-049 (`captura-s23-ca049-version.test.js`, 1/1): orden enviada; quitar el 13 crea `work_revision` 2 y la 1 sigue
  con 11-13; cambiar fija → implante crea la 3; la historia muestra dos `orden_editada` con motivo y antes/después.
  Hueco: «quitar una estructura» (R-49) no tiene acción propia en Captura; la SPEC no define «estructura».
En curso: e2e del odontograma con servidores (`s23_e2e_odonto`, web 3041/api 3141) y regresión completa.

### Cierre S23 · 2026-10-15
Regresión `/private/tmp/captura-s23-t5`: build 0, lint 0, unitarias 525/525; e2e del odontograma con servidores
(`--web 3027 --api 3127`; el arnés solo admite web 3021–3029) 1/1; `test:api` 49 grupos 1 592 aprobadas, 0 fallidas,
3 omitidas. Primera corrida cortada en `api_lecturas` (503 por tiempo agotado bajo carga; sola 9/9; repetida completa
verde). Matriz: CA-051, 054, 056 verificadas; CA-049 parcial. David (2026-10-15): de acuerdo con la secuencia por
sección S24–S47 y autoriza seguir sin supervisión hasta S47 con commit local por sprint; las decisiones de negocio se
anotan y se le entregan juntas.

### Inicio S24 · 2026-10-15 · HEAD `84f55a1`
Sin supervisión (autorización de David del mismo día). §11.4 (I): CA-064, 070, 081 con tres ejecutores Sonnet (`s24t1_*` a `s24t3_*`) y cinco vecinas de §11.4 elegidas por un explorador.
- S24-T3 CA-081: `ARCADA_REQUERIDA` con V-170 literal sin arcada; `ARCADA_NO_ADMITIDA` con V-171 («{concepto} no se hace
  para la arcada {arcada}. Admite: {lista}.», lista unida con « y », interpretación propia); aviso V-175 literal en
  `CapturaOrdenPage.jsx:300`. Nueva `tests/captura-s24-ca081-textos.test.mjs` 3/3; API ca081 con material por trabajo y
  sin columna de material inferior; arnés `s24t3_a` 3/3; unitarias 528/528, lint 0. CASO-046 usa un concepto que incluye
  material: el material propio por trabajo se prueba en la unitaria de ambas arcadas. Choque menor de la SPEC: V-170 dice
  «superior o inferior» y R-82 admite «ambas» en doble arcada; se usó V-170 tal cual.
- S24-T2 CA-070 (`captura-s24-ca070-pilar.test.js`, 2/2, `s24t2_c`): implante 46 con sistema y conexión; un trabajo con
  dos líneas (corona `atornillada_directa` y pilar `anclaje_componente` de clase `extra`, misma categoría) → 1 650,00 en
  dos filas de cobro (1 200 + 450); el anclaje no pide retención. Sistema o conexión propios en la línea del pilar → 400
  `DATOS_INVALIDOS` con cuatro `CAMPO_NO_PERMITIDO` en `works[0].lines[1].teeth[0].implant_*`: usa los del diente.
  Hallazgo: un `anclaje_componente` solo se cobra por `cantidad`, `gancho` o `aparato`, no por `pieza`.
- Línea base de vecinas de §11.4 (explorador; CA-076, 078 y 080 sin revisar). CA-059 está casi lista (falta el texto
  «concepto desactivado»). CA-060, 061, 063, 066, 067, 068, 069, 071, 073, 074, 075 y 077 son parciales. **Falta producto en
  CA-062** (aviso de nombre repetido o «está en Servicios»), **CA-072** (no hay catálogo ni campo de conector mayor) y
  **parte de CA-079** (V-160, V-162 y V-358 no existen; dependen de CA-072). CA-066 pide `TRABAJO_SIN_DIENTES`, que no
  existe; hoy sale `CANTIDAD_CLINICA_REQUERIDA`. La UI dice «Implantología» y la SPEC dice «Implantes». Lotes: S25 =
  CA-061, 062, 065, 066, 067, 068, 069, 075; S26 = CA-072, 076, 077, 078, 079, 080; S27 = CA-082 a 089 restantes.
- S24-T4 (CA-059, 060, 063) y S24-T5 (CA-071, 074) lanzadas: `s24t4_*` y `s24t5_*`.
- S24-T5 CA-071/074 (`captura-s24-removible.test.js`, 8/8, `s24t5_a`), con conceptos sintéticos que tienen los
  precios de la SPEC:
  - CA-071: dos totales con placa base → 5 800,00 (2 600 + 300 por arcada); sin variante en la inferior → 422
    `CAMPO_OBLIGATORIO`, sin copiar la superior; dientes de dos arcadas → 422 `DIENTE_DE_OTRA_ARCADA` (V-154).
  - CA-074: total sin dientes se guarda con tipo y arcada; V-158 sugiere sin imponer; gancho en el 18 → sin sugerencia,
    2 700; el 18 marcado para reponer → V-158 + V-159 y cuenta pieza; mensajes literales.
  - Las 70 fuentes de `captura-paridad-clinica-api-70` respaldan los importes de los CASO citados.
  - Queda sin prueba: «la pantalla propone dos prótesis» de CA-071, que solo se ve en navegador.
- S24-T4 CA-059/060/063 (`captura-s24-catalogo-tipos.test.js` 6/6 + `captura-catalogo` 14/14, `s24t4_a`; unitarias
  534/534; lint 0). Cambios de producto:
  - texto «concepto desactivado» de R-59 (`CotizacionCaptura.jsx:12`);
  - guarda activa sin arcadas → 409 `CONFIGURACION_PENDIENTE` con V-172 (`modulos/captura-catalogo.js`; antes era 422
    `CONCEPTO_INCOMPLETO` del CHECK), con la aserción vieja de `captura-catalogo.test.js` ajustada.
  CA-059: conserva precio y queda `concept_inactive`; nuevo pedido → 422 `CONCEPTO_INACTIVO`; DELETE → 404. CA-060: seis
  tipos; mover un concepto de tipo → 422 sin cambio. Pendiente: «Implantología» → «Implantes» (SPEC) en
  `CapturaOrdenPage.jsx:51`, `CapturaCatalogosCampos.jsx:2` y `AltaLocalPage.jsx:18`; se hace al terminar T1.
- S24-T1 CA-064: unitaria `captura-s24-ca064-definicion.test.mjs` 6/6 (alta, portal, presupuesto y edición son el mismo
  componente con los mismos `data-capture-id`; la guarda muestra sus 7 campos y ningún bloque de otro tipo; impresión sin
  despacho por tipo) y API `captura-s24-ca064-ida-vuelta.test.js` 2/2 (`s24t1_b`): crear, leer, editar y releer campo por
  campo, y la hoja de producción con lo editado. Divergencia que queda: dos juegos de etiquetas de campos clínicos,
  editor «Grosor objetivo en mm» / «Color del trabajo» frente a la hoja «Grosor» / «Color». La SPEC no fija esas
  etiquetas; se anota como hueco.
- Nombres de tipo según R-60/CA-060 («Fija, Implantes, Removible, Guarda, Ortodoncia y Servicios», en ese orden) en
  `TIPOS_EDITOR` y `TIPOS_CATALOGO_CAPTURA`. Fuera de Captura siguen «Implantología» y «Guardas» (AltaLocal,
  especialidades de dentistas, semillas de líneas): no son tipos de trabajo de la captura. Unitarias 534/534, lint 0.

### Cierre S24 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S24». Regresión en `/private/tmp/captura-s24-t5`. V-105 literal agregado al cierre
(`ESTADO_ETIQUETA` en `shared/captura-odontograma.mjs`; `tests/captura-s24-ca063-estado.test.mjs` 2/2). Siguiente: S25
(CA-061, 062, 065, 066, 067, 068, 069, 075), con la línea base ya hecha.

### Cierre S25 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S25». Regresión en `/private/tmp/captura-s25`. Decisiones acumuladas para David: umbral de
nombre parecido (CA-062), código y texto del rechazo del cambio de tipo después de enviar (CA-061), V-121 «pilar» frente
a CA-010 (CA-067). Siguiente: S26 (CA-072, 076–080) con la línea base ya hecha.

### Cierre S26 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S26». Regresión en `/private/tmp/captura-s26`. Decisiones nuevas para David: conector mayor
(forma y ORD-01), pieza adicional y reparto de ganchos incluidos (R-76), 409 de §5.12 frente a V-162 sin valor,
sobredentadura en Removible y unidad del aditamento (R-78), formato de la fórmula por línea (R-80). Siguiente: S27
(CA-082–085, 087–089) con la línea base ya hecha.

### Cierre S27 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S27». Regresión en `/private/tmp/captura-s27`. Siguiente: S28 (siguientes filas pendientes
por dependencia) con línea base nueva.

### Cierre S28 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S28». Regresión en `/private/tmp/captura-s28`. Siguiente: S29 (CA-106 en adelante) con línea
base nueva.

### Cierre S29 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S29». Regresión en `/private/tmp/captura-s29`. Siguiente: S30 (siguientes filas pendientes
de la matriz) con línea base nueva.

### Cierre S30 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S30». Regresión en `/private/tmp/captura-s30`. Siguiente: S31 (§11.7 elementos y pruebas,
CA-132 en adelante) con línea base nueva.

### Cierre S31 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S31». Regresión en `/private/tmp/captura-s31`. Siguiente: S32 (siguientes filas pendientes
de la matriz, CA-149 en adelante sin las ya verificadas) con línea base nueva.

### Cierre S32 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S32». Regresión en `/private/tmp/captura-s32`. Siguiente: S33 (§11.1 actores y acceso,
CA-001–009 y 014) con la línea base ya hecha.

### Cierre S33 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S33». Regresión en `/private/tmp/captura-s33`. Siguiente: S34 (§11.1 actores y acceso
II, CA-017–027, 229, 230) con la línea base ya hecha.

### Cierre S34 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S34». Regresión en `/private/tmp/captura-s34`. Siguiente: S35 (§11.4 restos CA-073 y
CA-250).

### Cierre S35 · 2026-10-15
Ver PLAN-CIERRE «Cierre de S35». Regresión en `/private/tmp/captura-s35`. Siguiente: S36 (§11.9, CA-159–181 salvo 175
y 178).

### Cierre S36 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S36». Regresión en `/private/tmp/captura-s36`. Siguiente: S37 (§11.10, CA-185–211 salvo
195).

### Cierre S37 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S37». Regresión en `/private/tmp/captura-s37`. Siguiente: S38 (§11.11, CA-213–215).

### Cierre S38 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S38». Regresión en `/private/tmp/captura-s38`. Migración 176 creada (siguiente libre: 177).
Siguiente: S39, parciales y pendientes que quedan en la matriz.

### Cierre S39 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S39». Regresión en `/private/tmp/captura-s39`. Sin migración (siguiente libre: 177).
Siguiente: S40 fundamentos (CSRF CA-004, textos CA-009/064).

### Cierre S40 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S40». Regresión en `/private/tmp/captura-s40`. Sin migración (siguiente libre: 177).
Siguiente: S41 pantalla de cotización (CA-113, 114, 115, 062).

### Cierre S41 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S41». Regresión en `/private/tmp/captura-s41`. Sin migración (siguiente libre: 177).
Siguiente: S42 compromiso y urgencia (CA-113 V-252, 123, 126, 127, 234, 130).

### Cierre S42 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S42». Regresión en `/private/tmp/captura-s42b`. Migraciones 177 y 178 (siguiente libre: 179).
Siguiente: S43 restante de fechas y compromiso.

### Cierre S43 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S43». Regresión en `/private/tmp/captura-s43`. Sin migración (siguiente libre: 179).
Siguiente: S44 repetición y cancelación en pantalla (CA-191, 203, 204, 205).

### Cierre S44 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S44». Regresión en `/private/tmp/captura-s44`. Sin migración (siguiente libre: 179).
Siguiente: S45 navegador (CA-032, 035, 071, 075, 082 y V-320).

### Cierre S45 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S45». Regresión en `/private/tmp/captura-s45`. Sin migración (siguiente libre: 179).
Siguiente: S46 parciales accionables restantes.

### Cierre S46 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S46». Regresión en `/private/tmp/captura-s46`. Sin migración (siguiente libre: 179).
Siguiente: S47 cierre con la lista consolidada de decisiones para David.

### Cierre S47 · 2026-10-16
Ver PLAN-CIERRE «Cierre de S47». Regresión en `/private/tmp/captura-s47b`. Sin migración (siguiente libre: 179).
Fin de la autorización S24–S47. Siguiente: respuestas de David a `docs/tareas/CAPTURA-DECISIONES-S24-S46.md`.

## Fusión con `dev` · 2026-10-17
- Se trajo `origin/dev` (`df21185`, P7 y flujos del tablero) a `feat/captura-f1-validacion` para subirla por PR a `dev`.
- **Migraciones renumeradas +7:** `dev` ya usaba 096–103, así que las de Captura 097–178 pasaron a 104–185 sin cambiar
  su contenido (nunca se habían subido). Los nombres de archivo citados en código, pruebas y matriz se actualizaron; los
  números que aparecen en los cierres anteriores de este documento son los de antes: sumar 7 a cualquiera entre 097 y 178.
- Siguiente libre: **187** (la 186 la usa la segunda fusión, abajo).
- Conflictos resueltos: `commands.js` (ganchos `alConfirmar/alRevertir` de P7 + `onRejected` y detalles de Captura),
  `dominio/tablero-produccion.js` y `modulos/tablero-ordenes.js` (estructura de P7 con el «hay órdenes» de Captura, que no
  cuenta borradores ni canceladas), `modulos/archivos.js` (almacenamiento externo de `dev` con contexto del portal, foto
  preparada y registro de descargas de Captura; con objeto externo, la descarga lo trae y verifica fuera de la transacción
  y después vuelve a autorizar, comprueba la huella y registra la entrega).

### Segunda fusión con `dev` (`9c154d3`) y marcas de P7 · 2026-10-18
- Se trajo `origin/dev` `9c154d3` (PR #36 frescura, #37 gitleaks, #38 CI) sin conflictos.
- `archivos.js`: la comprobación de orden abierta para escribir pasa del `authorize` al preflight y a `execute`, para que
  un rechazo por orden cerrada durante la transferencia deje recibo terminal (prueba de P7 `archivos-almacenamiento`).
- Fallaban pruebas de P7 (`historial-marcas`, `lectura-cache`, `refrescador-lecturas`, `ordenes-fuente-compartida`)
  porque los certificados de Historial (100) y Unidades (101) quedaban inválidos al terminar las migraciones:
  - La 150 ponía disparadores de Salud también en `unit_changes` y demás tablas de marcas; la firma de Unidades exige
    un único disparador ahí. La 150 (nunca subida a `dev`) excluye ahora la misma lista que `salud-cache.js`.
  - Las migraciones de Captura alteran tablas fuente después de 100/101. La nueva **186**
    (`186_captura_recertificar_marcas.sql`) quita disparadores de Salud sobrantes en tablas de marcas y vuelve a firmar
    ambos certificados; se detiene si un productor está incompleto.
- Las cuatro pruebas: 37/37 en el arnés. Siguiente libre: **187**.

### Integración en `dev` · PR #39 · 2026-10-18
- Con OK de David, `feat/captura-f1-validacion` entró a `dev` por el PR #39 (merge `3007fb8`). El CI corrió en local 5/5 porque
  los minutos de Actions están agotados; la evidencia está en el comentario del PR.
- `8337d6d`, ajustes que aparecieron al correr el CI completo:
  - El job api de `ci.yml` corre `npm run test:api` (particiones; timeout de 60 min) en lugar de `erp:test` en una sola
    base. Las pruebas de Captura que cambian configuración global (por ejemplo, desactivar una sucursal) se encadenaban
    con las siguientes: 252 fallas.
  - `instalacion-aprobacion.e2e.mjs`: el alta usa el contexto de recepción global (CA-027) en lugar de uno con cliente fijo.
  - `captura-consumidores-ca002`: lee Salud con `actualizar=1`, la lectura exacta de P7 frescura.
  - `salud-captura-cobertura`: excluye las mismas tablas que `salud-cache.js`.
  - `unidades-fuente` (de P7): `SET CONSTRAINTS ALL IMMEDIATE` antes del DDL, por el disparador diferido
    `check_capture_cycle_admin` sobre `order_admin`.
- Resultado: 105 bases propias 584 aprobadas y 0 fallidas; grupo común 1621/1628 con 0 fallidas; instalación 1/1 y 3/3;
  aislado sin fallas; gitleaks limpio; migraciones 104–186. Siguiente libre: **187**. P7 avisada.
- Siguiente: ninguna fase nueva sin las respuestas de David a `docs/tareas/CAPTURA-DECISIONES-S24-S46.md`.

### Decisiones de David sobre los pendientes S24–S46 · 2026-10-21
Ver PLAN-CIERRE «Decisiones de David sobre los pendientes S24–S46». Rama `feat/captura-decisiones-13` sin commit.
Migración 193 (siguiente libre: 195; 192 y 194 son de otras ramas y entran a `dev` en orden 192 → 193 → 194).
Siguiente: commit y PR cuando David lo pida.

### Cierre con las 48 decisiones de David · 2026-10-21/22
Ver PLAN-CIERRE «Cierre con las 48 decisiones de David». Rama `feat/captura-decisiones-cierre`, que sale de `dev` `e06dc4d`
(ya trae #71 → 192, #76 → 193 y #73 → 194). Se integró `origin/dev` dos veces: `2a01ebf` (#78, Material S4) y `2b97e87`
(#79, «Necesita atención»).
- Migraciones **195–199**: 195 sobredentadura, 196 conectores mayores, 197 pruebas exocad del piloto, 198 motivos
  confirmados, 199 origen de la copia (47 b). La 199 vuelve a firmar el certificado de Unidades, como la 194.
- Integración con Material: `orders.js` sigue sin emitir `orden_enviada` al crear (decisión 35) y conserva
  `avisarMaterialPorFaltarOrden`. La demanda heredada nace al aprobar en el tablero.
- Pruebas viejas ajustadas a las decisiones 1, 17, 21, 22, 23, 35 y 36. Corrección y material-correcciones parten de la
  demanda ya emitida (ayudante `emitirDemandaLegada`, estado anterior a la decisión 35 que el código conserva).
- Verificación (Node 22, arnés aislado):
  - build y lint 0; `npm test` 1011/1011.
  - `npm run test:api` exit 0: grupos aislados sin fallas; grupo común 1646/1648, 0 fallidas y 2 omitidas.
  - `npm run test:db-isolation` 72/72; instalación sin ejemplos hasta 199, exit 0.
  - e2e d23, d44 y d37: Chromium 4/4 y Firefox 4/4.
  - Aviso: `refrescador-tablero.test.js:161` falló 1 vez en una corrida focal de 13 archivos sobre la misma base
    (6 ≠ 5 versiones). En `test:api` pasa.
- Siguiente libre: **202** (200 y 201 son de Material).
