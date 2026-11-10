# Plan de construcción · Captura de orden (Inovatech)

> **Ejecución vigente:** [Plan de cierre por sprints](PLAN-CIERRE-CAPTURA-ORDEN.md). Este documento conserva el roadmap de construcción y sus puertas de fase.

**Fecha:** 2026-10-05 · **Fuente única:** `docs/specs/SPEC-CAPTURA-ORDEN.md` v1.0, aprobada por David el 2026-10-05.
Este plan dice **cómo** construirla: en qué orden, con qué reglas, con qué agentes y con qué instrucciones.
**Qué** construir lo dice la SPEC. Si este plan y la SPEC difieren, vale la SPEC.

---

## 1. Reglas para quien construye (personas y agentes)

### 1.1 Fuente y fidelidad
1. **La SPEC manda.** Cada cambio cita la regla que implementa (R-nn) y el criterio que la prueba (CA-nn). Si algo no
   está en la SPEC, no se construye. Se anota como pregunta para David (§7).
2. **Las marcas [I] se construyen tal como están escritas.** Son interpretaciones aprobadas con la SPEC. Si al
   construir una resulta imposible o contradictoria, no se improvisa: se detiene esa parte y se pregunta.
3. **No se vuelve a preguntar lo que David ya decidió:** §15, la radiografía §9.0 y §9.3, y las decisiones C1 a C19.
   Antes de preguntar, se busca en la SPEC.
4. **No se inventan valores de negocio.**
   - Todo lo configurable vive en `settings_versions` o en los catálogos técnicos, **sin valor de fábrica** (R-05, R-08).
   - Única excepción: la lista general de motivos de DEC-CAP-83 (R-05), cuyo contenido inicial es propuesta [I] que
     David confirma al revisar la pantalla.
5. **LABDEN es solo lectura y solo como evidencia.**
   - No se copia su código.
   - No se ejecuta nada en su repositorio ni se usa git ahí.
   - No se consulta su base de producción.
   - **Nunca se abre `ops/incidents/dumps`.**
   - Los precios de Vértice son de ejemplo; no se copian precios de ningún laboratorio real.

### 1.2 Reglas técnicas (las de `production-board-v2/docs/ERP-GUIA-MODULOS.md`, que se leen antes de empezar)
- **Dinero:**
  - siempre en `numeric` o como texto decimal, nunca en flotante;
  - redondeo al centavo por línea, mitad hacia arriba (DP1);
  - el porcentaje de urgencia admite hasta 2 decimales (DEC-CAP-62).
- **Aislamiento por laboratorio** (`labScope`):
  - llaves compuestas con `laboratory_id`;
  - ninguna consulta sin el laboratorio;
  - ningún 404 antes de un 403 (R-12).
- **Comandos idempotentes** (`commandRoute`):
  - con revisión esperada;
  - 409 `REVISION_CAMBIO` si la orden cambió entretanto.
- **Historia de solo alta:**
  - versiones inmutables de cabecera, trabajo y línea;
  - retiros, reclasificaciones, cambios de estado, mensajes, impresiones y descargas, en tablas de solo alta.
  - Nunca `UPDATE` ni `DELETE` sobre la historia.
- **Sin JSON libre** para dientes, líneas, precios, elementos enviados ni respuestas por trabajo: todo en tablas.
- **Sin reglas fiscales:** ni IVA ni CFDI.
- **Sin servicios externos nuevos** (correo, WhatsApp, push, IA de pago) si la SPEC no lo dice.
- **Migraciones:**
  - numeradas a partir de la **siguiente libre al momento de crearla**, inspeccionando migraciones y cambios de otras
    sesiones. La 052 era la última al redactar este plan el 2026-10-05; es un antecedente, no el número actual.
  - Una migración por tema.
  - La instalación desde cero debe pasar siempre: base nueva → todas las migraciones → todas las semillas → auditoría.

### 1.3 Ramas y trabajo en paralelo (AGENTS.md)
- **Git (decisiones de David del 2026-10-05):** repositorio nuevo y privado `davazm3-cmd/inovatech-erp`, rama principal
  `main`. La limpieza y primera subida son antecedentes concluidos según §3, «Paso 0» (2026-10-06);
  el estado de cada sesión se confirma con Git, no se deduce de esa etapa histórica.
- Ramas:
  - siempre existen `main` y `dev`, y todo cambio va a `dev`;
  - cada fase o subfase trabaja en su worktree;
  - al terminar la característica, cada worktree se fusiona en `dev` y se elimina;
  - a `main` solo se pasa con el OK de David.
- **Sesiones (D7, David, 2026-10-05):** durante la limpieza escribe **una sola sesión**; las demás están en pausa.
  Después de la primera subida, como máximo 2 o 3 sesiones en paralelo, cada una con su área y su rama.
  - Antes de cada fase se lee `production-board-v2/docs/ERP-PENDIENTES.md` para saber qué cambió.
  - No se tocan módulos de otra sesión: lo que la captura necesita de ellos está en la SPEC §14.12 y se pide, no se edita.

### 1.4 Definición de terminado (para cada fase)
1. Todas las reglas de la fase implementadas, con su comando, su validación (V-nnn) con el mensaje de §8 y su pantalla
   (§10).
2. **Cada CA de la fase convertido en prueba automática que pasa.** El «dado / cuando / entonces» de §11 es la prueba.
3. **El dinero cuadra con el oráculo.** `production-board-v2/tests/oraculo/calc-spec.mjs` (v2) da:
   - total 70/70;
   - sondas 44/44;
   - comprobaciones K 10/10.

   La implementación debe dar **el mismo importe y el mismo desglose** que la calculadora en los 70 casos y en las
   sondas, con una prueba que compara los dos.
4. Pasan las comprobaciones de §5.3, desde `production-board-v2` y después de leer sus scripts:
   - la suite de API dentro de `dev/erp/entorno-prueba.mjs` (equivalente al wrapper `npm run test:api`);
   - `npm run test:db-isolation`, en su clúster desechable;
   - la base nueva migrada y sembrada por el arnés y la instalación sin datos de ejemplo con `--instalar`;
   - y, en las fases con pantalla, las suites de navegador pertinentes dentro del mismo arnés.
   Nunca se ejecutan `erp:test` ni `erp:e2e` directamente contra la base de trabajo.
5. Ninguna prueba anterior se rompe ni se borra para «hacer pasar» la fase.
6. Se documentan:
   - en `ERP-PENDIENTES.md`, una sección nueva de la fase con lo hecho, la verificación y lo pendiente;
   - en `ERP-MATRIZ-COBERTURA.md`, las filas que cambian (chat, aprobación por la clínica, portal y demás);
   - en la SPEC, solo si David aprueba un cambio.

---

## 2. Mapa de dependencias

```
Paso 0 · git (main y dev) y limpieza
   │
F0 Preparación ─┬─> F1 Base: acceso, datos, catálogo ──> F2 Odontograma y tipos ──> F3 Precio y cotización ─┐
                │                                                                                            v
                └─> (investigación de módulos vecinos) ─────────────────> F4 Fechas, urgencia, enviados, pruebas
                                                                                                             │
F5 Flujo: alta, pedido, presupuesto, revisión, edición, producción, estados <──────────────────────────────┘
   │
   ├─> F6 Cancelación, archivo, repetición, caso, duplicados
   ├─> F7 Archivos, enlaces y exocad              (en paralelo con F6, con worktrees)
   └─> F8 Portal de clínica, chat, avisos, bitácora (después de F5; en paralelo con F6 y F7)
            └─> F9 Validaciones globales, límites, ayuda y asistente
                     └─> F10 Integración con módulos vecinos, recorrido completo y entrega
```

Se puede trabajar en paralelo solo donde el diagrama lo dice, con un worktree por fase, y nunca dos agentes sobre la
misma migración o el mismo archivo.

---

## 3. Roadmap por fases

Cada fase lista **qué** (secciones de la SPEC), **pruebas** (criterios) y **salida**. Los números son de la SPEC v1.0.

### Paso 0 · Git y limpieza previa a la primera subida (autorizado por David el 2026-10-05; terminado el 2026-10-06)
Decisiones de David del 2026-10-05:
- repositorio **nuevo** y privado `davazm3-cmd/inovatech-erp`, con GitHub Pro para proteger `main`;
- rama principal `main` (AGENTS.md ajustado);
- `_analisis/`, `_respaldos/` y la radiografía de LABDEN quedan **fuera** del repositorio, archivados en
  `../lab-inovatech-archivo/` (D6);
- los casos de Vértice entran como datos de prueba en `production-board-v2/tests/oraculo/vertice/`, con las fechas
  desplazadas 52 semanas (D5); el oráculo vive en `production-board-v2/tests/oraculo/`;
- antes de subir se limpia lo que está mal (entre otras cosas, que el esquema solo admita datos sintéticos) y se agrega CI;
- una sola sesión escribe durante la limpieza (D7).

Pasos:
1. Archivar fuera lo que no se versiona y completar `.gitignore`. Hecho el 2026-10-05.
2. `git init` local con `main`; primer commit con el estado de partida; `dev` desde `main`.
3. Limpieza L1 a L7 en `dev`, cada una en su rama: material sensible, «solo sintético» y credenciales, migraciones, defectos,
   perfiles heredados, restos de plantilla y documentos, CI.
4. Con el OK de David: crear el remoto privado, subir `main` y `dev` y proteger `main` con el CI obligatorio. Hecho el
   2026-10-06: `davazm3-cmd/inovatech-erp`, `main` protegida (pull request desde `dev`, sin forzar ni borrar y con los
   cinco jobs de CI obligatorios). Resultado en `production-board-v2/docs/ERP-PENDIENTES.md` §12.

### F0 · Preparación (sin código del producto)
- **Con David:** confirmar quién opera la otra sesión y cómo se reparten los archivos.
- **Conciliar lo que ya existe** contra la SPEC. La otra sesión ya hizo parte:
  - 049: archivos de 60 MiB;
  - 052: cancelar en producción.
  - Salida prevista: tabla «regla → ya existe / falta / choca» en `docs/specs/CONCILIACION-CAPTURA-ORDEN.md`.
    **Continuidad (2026-10-10):** ese documento no se encontró en este checkout. Falta localizar la evidencia o producir
    la salida cuando se autorice esa conciliación; su ausencia no demuestra que el trabajo no se haya realizado.
- **Investigar los módulos vecinos** (SPEC §14.0, punto 7):
  - DEC-1 (rutas y ciclo de prueba en Producción);
  - DEC-3 (destajo);
  - TRV-04 (cuentas en Keycloak);
  - D1 y D2 (reservas de Inventarios).

  Salida: cómo se conecta la captura a cada uno: evento, comando o tabla, con su archivo:línea.
- **Arnés de pruebas:**
  - Cargar los 70 casos de Vértice como datos de prueba descartables (`erp:base-prueba`).
  - Preparar la prueba que compara cada cotización con `calc-spec.mjs`.

### F1 · Base: actores, acceso, datos de la orden y catálogo
- **SPEC:**
  - §3 (L1 a L22, P1 a P15, A1 a A11);
  - R-01 a R-38 y R-229 (políticas del portal, solo clínicas);
  - modelo §5.1 a §5.5 y §5.12;
  - conceptos del catálogo R-59 a R-66;
  - permisos nuevos: `ordenes.administrar`, `ordenes.exportar`, `ordenes.exportar_pacientes`.
- **Puntos delicados:**
  - Sin cédula profesional ni folio externo (DEC-CAP-72, DEC-CAP-81): `origin_reference` deja de escribirse.
  - El dentista queda fijo en su sucursal (DEC-CAP-55).
  - Sin valores de fábrica.
- **Pruebas:** CA-001 a CA-038, CA-059 a CA-066, CA-229 y las de aislamiento.

### F2 · Odontograma y tipos de trabajo
- **SPEC:**
  - R-39 a R-58: dentición, estado y papel por diente, y las funciones estilo exocad (multiselección, rango, cuadrante,
    copiar a, conectores);
  - R-67 a R-89 por tipo: Fija, Implantes, Removible (celda deducida), Guardas, Ortodoncia y Servicios;
  - R-250 (guías quirúrgicas);
  - pantallas §10.7 a §10.14.
- **Pruebas:** CA-039 a CA-089, CA-250 y §10.24.

### F3 · Precio y cotización
- **SPEC:** R-90 a R-120, R-233 (guardar es aceptar el costo en el portal), R-235 y cálculo §7.
  - Segmento como regla con excepciones (**retirado por C1, David 2026-11-09:** una sola lista).
  - «Incluido» sin renglones de $0.
  - Sin precio manual.
  - Descuento del dentista solo si el laboratorio lo activa.
  - Urgencia al final, por trabajo.
  - Cotización inicial frente a la nueva antes de producción.
  - Congelamiento completo al primer paso a producción.
  - Un solo cargo por orden (DEC-CAP-36).
  - *(Implementado en el ERP (2026-10-08, AUD-07; nota de H-100): mientras el cargo nazca al aprobar, el anticipo que el
    sistema aplicó a una orden que se cancela antes de producción se desaplica y vuelve a saldo a favor. Con DEC-CAP-36
    (cargo al pasar a producción), esa desaplicación y la rama automática de D28 dejan de tener caso antes de producción:
    la aplicación de anticipos pasa al comando que congela y crea el cargo. Revisarlo aquí y en F10.)*
- **Pruebas:**
  - CA-090 a CA-120, CA-233 y CA-235;
  - **paridad con `calc-spec.mjs` en los 70 casos y las 44 sondas**, que no se negocia.

### F4 · Fechas, urgencia, lo que envía la clínica y pruebas
- **SPEC:**
  - fechas y urgencia R-121 a R-131, R-234 (urgente primero, puede adelantar su fecha), R-236 (motivos) y R-237 (fecha
    deseada por trabajo, ventana solo con varios trabajos);
  - elementos enviados R-132 a R-135 (constancia, nunca material de inventario);
  - pruebas R-136 a R-143 (solo el dentista con portal responde; textos libres del laboratorio).
- **Pruebas:** CA-121 a CA-143, CA-234, CA-236 y CA-237.

### F5 · Flujo de la orden
- **SPEC:**
  - comandos y alta R-159 a R-163;
  - presupuesto R-164 a R-168 y R-231;
  - revisión y aceptación R-169 a R-171 (devolución por trabajo; aceptar antes de que llegue el trabajo);
  - edición con versiones R-172 a R-175 (ORD-02: el cambio en curso se aplica desde el siguiente paso no iniciado);
  - paso a producción R-176 a R-178 (la demanda nace al aceptar, DEC-CAP-38);
  - estados R-179 a R-188 y §9 completa (T01 a T21);
  - impresión R-189 (registro de impresiones y descargas, CLI-04);
  - R-230 (la matriz aprueba órdenes; **solo el laboratorio aprueba cargos**). **Retirada por decisión de David
    (2026-11-09, CAP-12):** la clínica ya no aprueba pedidos; R-231 sigue solo la casilla del administrador.
- **Pruebas:** CA-159 a CA-190, CA-230 y CA-231; AC-FLU-01 a AC-FLU-22.

### F6 · Cancelación, archivo, repetición, caso y duplicados
- **SPEC:** R-191 a R-212b.
  - **Una orden terminada no se cancela por ningún camino (V-348).**
  - Cerrada = entregada o cancelada: no se hace nada, tampoco reclasificar.
  - Archivo por usuario, en cada lado.
  - Repeticiones.
  - Caso agrupado.
  - Duplicados por ventana configurable.
- **Pruebas:** CA-191 a CA-212b.

### F7 · Archivos, enlaces de escaneo y exocad
- **SPEC:**
  - R-144 a R-158 y R-246: 60 MiB (ya hecho en la 049; conciliar), fotos derechas y sin metadatos, retiro y
    restauración, reclasificación solo del laboratorio y nunca en orden cerrada, un enlace con reemplazo o «agregar
    como adicional»;
  - exportación `.dentalProject` solo con los tipos verificados.
- **Pendiente técnico:** la prueba de apertura en exocad (DEC-CAP-58, 59 y 108). Necesita una instalación de exocad y
  la hace David o alguien con exocad; mientras tanto, el botón lleva «pendiente de verificación».
- **Pruebas:** CA-144 a CA-158 y CA-246.

### F8 · Portal de la clínica, chat, avisos y bitácora
- **SPEC:**
  - pantallas del portal §10.17 a §10.21 (pedido, presupuesto, «Por aprobar», detalle);
  - precios a la vista solo para quien ve dinero;
  - chat R-238 a R-240;
  - historia y avisos R-213 a R-216 (§9.8 y §9.9).
- **Cuentas:** por TRV-04, según lo que encuentre F0. TRV-04 la resolvió David el 2026-10-06 (AUD-18): alta por
  invitación y segundo factor para Administración y para quien ve dinero o costos.
- **Pruebas:** CA-213 a CA-216, CA-238 a CA-240 y recorridos de navegador.

### F9 · Validaciones globales, límites, ayuda y asistente
- **SPEC:**
  - R-217 a R-228 y R-248 (tope de cantidad del laboratorio);
  - §8 completa: cada V-nnn con su código y su mensaje exacto;
  - ayuda y asistente: R-227 y R-228, sin datos de órdenes, pacientes ni precios.
- **Pruebas:** CA-217 a CA-228, CA-248 y §8.20.

### F10 · Integración, recorrido completo y entrega
- **SPEC:** §14 completo.
  - Los eventos hacia Producción (UP por trabajo, urgentes primero), Inventarios (demanda al aceptar, liberar al
    cancelar o reabrir) y Cobranza (un cargo al pasar a producción) se conectan como dice la investigación de F0.
  - Lo que esos módulos deben construir se pide a su dueño (§14.12).
  - *(Nota de H-100 (2026-10-08, AUD-07): al conectar Cobranza, la aplicación de anticipos va con el cargo que nace al
    pasar a producción; ver la nota de F3.)*
- **Pruebas:**
  - §14.13;
  - el recorrido de los 70 casos hasta su estado final (CA-180, AC-FLU-01);
  - la instalación desde cero.
- **Entrega:** resumen a David con lo construido, las pruebas y lo pendiente. Las filas de la matriz pasan a
  «funciona».

---

## 4. Qué subagentes lanzar y cuándo

Cada fase usa el mismo ciclo de cuatro papeles. **Investigar y verificar se pueden repetir; construir, nunca en
paralelo sobre los mismos archivos.**

| Papel | Tipo de agente | Cuándo | Qué entrega |
|---|---|---|---|
| **Investigador** | `Explore` (solo lectura) | Al iniciar la fase | Lista «regla → código que ya existe (archivo:línea) / falta / choca», con las migraciones y pruebas que hay que tocar |
| **Constructor** | `general-purpose`, con `isolation: worktree` cuando ya haya git | Después del investigador | Migración, comandos, validaciones, pantallas y las pruebas de cada CA de la fase |
| **Verificador adversarial** | `general-purpose` (inspección y pruebas aisladas; sin modificar fuentes) | Al terminar el constructor | Problemas reales con evidencia: regla mal implementada, CA que pasa por accidente, dinero distinto del oráculo, aislamiento roto |
| **Corrector** | `general-purpose` | Si el verificador encuentra algo | Correcciones y nueva corrida de pruebas; repite hasta que el verificador no encuentre nada |

**Paralelismo permitido:**
- F0: los investigadores de conciliación y de módulos vecinos, juntos.
- F6, F7 y F8: después de F5, con un worktree cada una. Sin git, en secuencia.
- Dentro de una fase, varios investigadores o verificadores en paralelo (por bloque de reglas), pero **un solo
  constructor** por archivo.

**Para orquestar muchas fases o agentes** se puede pedir explícitamente un *workflow* (escribir «ultracode» o «usa un
workflow»): investigador → constructor → verificador → corrector, por fase.

---

## 5. Prompts para copiar

Se usan tal cual, cambiando lo que va entre {llaves}.

### 5.1 Arranque de una fase (para el hilo principal)
```
Construye la fase {Fn · nombre} de la Captura de orden.
Lee primero:
- docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md (§1 reglas, §3 la fase);
- docs/specs/SPEC-CAPTURA-ORDEN.md (las secciones que nombra la fase);
- production-board-v2/docs/ERP-GUIA-MODULOS.md;
- production-board-v2/docs/ERP-PENDIENTES.md (qué cambió en otros módulos).
Sigue el ciclo investigador → constructor → verificador → corrector del §4.
No preguntes lo que la SPEC ya decide. No toques módulos de otros dueños.
Al terminar, cumple la definición de terminado del §1.4 y dame el resumen.
```

### 5.2 Investigador
```
Eres investigador, solo lectura. Fase {Fn}. Reglas de la SPEC: {R-a a R-b} (docs/specs/SPEC-CAPTURA-ORDEN.md).
Para cada regla, busca en production-board-v2 si ya existe (archivo:línea), si falta o si choca con el código.
Revisa también las migraciones 046 en adelante, que hizo otra sesión.
No abras el repositorio de LABDEN ni ops/incidents/dumps.
Devuelve una tabla: regla | estado | evidencia | qué hay que hacer | migración y pruebas afectadas.
```

### 5.3 Constructor
```
Eres constructor. Fase {Fn}. Implementa las reglas {R-a a R-b} de docs/specs/SPEC-CAPTURA-ORDEN.md, según el informe
del investigador: {ruta o texto}.
Reglas no negociables: §1 de docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md (dinero exacto, labScope, comandos
idempotentes, historia de solo alta, sin valores de fábrica, sin JSON libre, migración con el siguiente número libre).
- Cada validación usa el código y el mensaje exactos de §8.
- Cada criterio CA de §11 de estas reglas se vuelve una prueba automática.
- Si una regla [I] resulta imposible, detente en esa parte y repórtala; no improvises.
Antes de ejecutar pruebas, lee los scripts y production-board-v2/docs/ERP-LOCAL-MAC.md §5.
Desde production-board-v2, usa el arnés; estos ejemplos se ejecutan en secuencia:
node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso cap_f3_s1_api --sin-servidores -- npm run erp:test
npm run test:db-isolation
node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso cap_f3_s1_inst --web 3022 --api 3122 --instalar -- node --test tests/instalacion.e2e.mjs
En fases con pantalla, además:
node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso cap_f3_s1_web --web 3022 --api 3122 -- npm run erp:e2e
Sustituye los casos de ejemplo por identificadores propios de tu fase, sesión y corrida ([a-z0-9_], máximo 40 caracteres),
sin reutilizar casos de otra sesión. El primer comando crea una base nueva, migrada y sembrada; --instalar comprueba
la instalación sin datos de ejemplo. No ejecutes erp:test ni erp:e2e fuera del arnés, ni anides npm run test:api dentro
de él: ese script ya es un wrapper del arnés. Las otras suites pertinentes se ejecutan una por una según ERP-LOCAL-MAC §5,
con --instalar cuando requieran una instalación sin datos de ejemplo y con pares de puertos libres de los rangos
web 3021–3029 / API 3121–3129. Si falta la pila local o los puertos están ocupados, informa el bloqueo; no detengas
procesos ajenos ni crees infraestructura de nube. No cambies archivos fuera de tu alcance para obtener verde.
En la fase de precio, además, la prueba de paridad con tests/oraculo/calc-spec.mjs; si requiere base o navegador,
ejecútala también dentro del arnés.
Devuelve: archivos cambiados, pruebas nuevas, comandos y resultados (aprobadas, fallidas, omitidas y no ejecutadas).
```

### 5.4 Verificador adversarial
```
Eres verificador adversarial de la fase {Fn}. Supón que hay errores y conserva la separación entre verificar y corregir.
Inspecciona archivos, diffs y evidencia existente. Puedes ejecutar pruebas pertinentes después de leer sus scripts:
usa los comandos y el arnés de §5.3, con casos propios y puertos libres; test:db-isolation usa su clúster desechable.
Solo puedes generar resultados, logs, capturas y temporales propios de las pruebas en rutas previstas e ignoradas o
en un temporal propio. No operes sobre datos reales, la base de trabajo ni procesos ajenos. No actualices snapshots
esperados ni definiciones de pruebas. Si falta evidencia, registra «no ejecutada» o «no verificable» y el bloqueo.
Para cambios exclusivamente documentales, revisa texto, referencias y diff; no ejecutes suites del ERP.
Compara el código con las reglas {R-a a R-b} y los criterios {CA-a a CA-b} de docs/specs/SPEC-CAPTURA-ORDEN.md.
Busca:
- reglas a medias;
- pruebas que podrían pasar sin comprobar la regla: inspecciona sus aserciones y explica el hueco con evidencia;
- dinero distinto del oráculo calc-spec.mjs;
- consultas sin laboratorio;
- un 404 antes de un 403;
- UPDATE o DELETE sobre la historia;
- valores de fábrica;
- mensajes distintos a los de §8;
- textos de pantalla distintos a §10.
No modifiques código fuente, pruebas ni planes; no debilites aserciones ni corrijas hallazgos. Conserva el trabajo de
otras sesiones. Alterar deliberadamente una regla para comprobar si una prueba falla requiere otro alcance autorizado
y un entorno aislado. Entrega los problemas al corrector; el verificador no hace la corrección.
Devuelve cada problema con evidencia (archivo:línea, prueba o resultado existente si lo hay) y la regla que viola.
Distingue hallazgos estáticos de comportamiento probado; no inventes una corrida ni declares aprobado lo no ejecutado.
```

### 5.5 Corrector
```
Eres corrector de la fase {Fn}. Corrige solo estos problemas, confirmados por el verificador: {lista}.
No cambies decisiones de la SPEC. Vuelve a correr todas las pruebas y dime qué quedó.
```

---

## 6. Puntos que vigilar

- **Concurrencia con la otra sesión.** Comparten base, migraciones y documentos. Siempre:
  - numerar la migración al final;
  - releer `ERP-PENDIENTES.md`;
  - no reescribir documentos compartidos completos, solo ediciones pequeñas.
- **Cosas ya hechas por la otra sesión** que se concilian, no se rehacen:
  - 049: 60 MiB;
  - 052: cancelar en producción. Revisar que cumpla V-348: una terminada no se cancela.
- **Lo que no se puede verificar sin David o sin equipo externo:**
  - la apertura en exocad;
  - la retención de datos del paciente, que espera criterio legal (TRV-05);
  - la lista inicial de motivos (DEC-CAP-83), que David confirma al verla en pantalla.
- **Las interpretaciones [I] más visibles** se le enseñan a David en la primera pantalla que las muestre, para que las
  vea funcionando:
  - precios al capturar;
  - «la matriz aprueba órdenes» (retirada por CAP-12, David 2026-11-09: ya no se enseña);
  - un enlace con «agregar como adicional»;
  - la ventana de fecha deseada por trabajo;
  - las solicitudes de cancelación que quedan abiertas en una orden terminada.

## 7. Cómo preguntar a David

Una sola lista por fase, al final, con:
- lo que la SPEC no resuelve;
- la regla afectada;
- opciones y recomendación.

Nunca se repite una pregunta ya contestada.
