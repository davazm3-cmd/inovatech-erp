# Plan · Captura simplificada (rama `feat/captura-simplificada`)

Origen: maqueta aprobada por David el 2026-10-30 (v6, «captura-simple») y sus respuestas del mismo día. Todo es **solo
local** hasta que David diga otra cosa: sin PR, sin `dev`, sin `main` y sin Railway. Se hace un commit local por cada
etapa terminada (autorización de AGENTS, «Tarea activa de captura»).

## Lo que pide David
- Doctor y paciente se capturan una vez por orden. El cliente sale del doctor.
- Cada trabajo lleva, en este orden:
  1. tipo (Fija, Removible o Implante);
  2. instrucciones;
  3. material y odontograma adulto (solo se tocan dientes);
  4. pruebas (casilla «requiere pruebas», número de 1 a 3 y una prueba por renglón: lista del material más «Otra»);
     va después del material porque la lista sale de él (David, 2026-10-30);
  5. lo que envía la clínica;
  6. archivos.
- «Agregar trabajo» va arriba y abajo de la lista. A la derecha: cotización en vista previa por trabajo, total y
  «Revise antes de guardar».
- Ortodoncia, Guardas y Servicios se quitan del código.
- Las notas internas solo las ve el laboratorio. La misma pantalla sirve al laboratorio y al portal de la clínica.

## Lo que ya existe y se reutiliza
- Contrato de la API v2 (`captura-ordenes-contrato.js`): cabecera, trabajos, líneas, dientes, pruebas por trabajo
  (`order_proofs`), cotización previa, enviar y alta directa.
- Validación compartida del odontograma (`shared/captura-odontograma.mjs`).
- Papel inferido del concepto (`papelInferidoEditor`).
- Notas internas ya ocultas a la clínica en la web.

## Etapas

### E1 · Pantalla nueva con el contrato actual (solo web)
- **Meta:**
  - Reemplazar la parte editable de `CapturaOrdenPage` por las tarjetas de la maqueta.
  - El odontograma queda adulto, sin estados de boca ni copiar diente. El papel se infiere del concepto.
  - Dentición fija en `adulta`.
  - El material es el concepto principal del tipo.
  - Pruebas del catálogo `pruebas` más «Otra», con máximo 3.
  - «Lo que envía» y los archivos se ven por trabajo, pero mientras no exista E2 se guardan como la unión del pedido.
  - Se quitan de la pantalla editable: búsqueda de concepto, extras, colores, fechas y urgencia.
  - Se conservan los paneles posteriores a guardar: estado, revisión, chat y los demás.
- **Decisión de David (2026-10-30, «lo deduce el tipo»):**
  - Fija: toque = corona.
  - Corona sobre implante: toque = implante.
  - Barra: arcada + toque = implante.
  - Removible: arcada; 1 toque = diente que falta, 2 = gancho o apoyo, 3 = quitar.
  - Placa total y guarda: solo arcada.
  - Los estados en boca se deducen de los toques.
- **Recuperado (2026-10-30):** sistema y conexión de cada implante (R9, David 2026-10-22) bajo el odontograma del trabajo,
  con el alta de sistema o conexión para quien captura en el laboratorio; prueba `captura-s2b-implante-alta` adaptada.
- **Formato de prótesis sobre implante** vuelve dentro del trabajo de implante (David, 2026-10-30).
- **Cantidad:** solo si el material principal se cobra por cantidad (hoy, los modelos impresos).
- **Ajuste a la maqueta:** la corona sobre implante pide «Retención». Es una regla existente del odontograma y el
  servidor la exige.
- **Puerta de abandono:**
  - Si un concepto real exige elegir papel (admite más de uno para diente normal), se detiene y se le pregunta a David
    cómo resolverlo.
  - Lo mismo si un concepto exige datos que la pantalla ya no pide (material aparte, retención en implante, arcada) y
    el servidor rechaza el guardado.
- **Verificación:** build, lint, `npm test`, e2e de captura afectados con el arnés y prueba a mano en local.

### E2 · Lo que envía la clínica y archivos por trabajo (migración 217)
- **Meta:**
  - Agregar `work_id` en `order_sent_items` y en el vínculo de adjuntos.
  - El contrato acepta `works[].sent_items`.
  - Logística (candado HR-1) y el tablero agrupan por objeto: lo que se marcó en varios trabajos se regresa una sola vez.
- **Puerta de abandono:** si cambiar la llave de `logistics_sent_item_outcomes` obliga a reescribir resultados ya
  registrados, se detiene y se le presentan opciones a David.
- **Hecho (2026-10-30):**
  - La puerta no se activó: la llave de `order_sent_items` y de `logistics_sent_item_outcomes` no cambia. Cada objeto
    sigue siendo un renglón por cabecera y Logística lo registra y regresa una vez.
  - Migración 217: `order_sent_item_works` (en qué trabajos se marcó cada objeto) y `order_attachment_works` (para qué
    trabajo se subió un archivo). Sin renglón, vale para toda la orden, como las órdenes anteriores.
  - Contrato: `works[].sent_items`; mandar también `sent_items` de la orden es 400. La lectura trae `sent_items[].work_ids`.
  - Logística (Despacho) y el resumen de la orden dicen «· trabajos 1 y 2» por objeto.
  - Archivos: con más de un trabajo, la orden guardada pide «Trabajo de los archivos a agregar» (o toda la orden) y la
    lista dice el trabajo. Los archivos preparados antes del primer guardado (alta directa) quedan de toda la orden.
  - Una corrección de lo enviado tras la recepción es por orden: esa cabecera queda sin vínculos por trabajo.

### E3 · Quitar Ortodoncia, Guardas y Servicios
- **Meta:**
  - Quitar los tres tipos del enum compartido, del zod, de la web, de la API y de las semillas.
  - Una migración nueva restringe `category`.
  - Se quitan las pruebas automatizadas de esas funciones (se quita la función, no se debilita la prueba).
- **Puerta de abandono:** si una base (portal o Railway) tiene órdenes o conceptos con esos tipos, se detiene antes de
  la migración.

### E4 · Pruebas por material (migración 216)
- **Decisiones de David (2026-10-30):** el material que «no lleva pruebas» lo dice y no las ofrece; la prueba de resina
  se cobra ya, con precio editable en Precios; cargar en el portal local las respuestas del laboratorio.
- **Hecho:**
  - Migración 216: `no_proofs` (solo principal, sin sugeridas) y `charged_proof_code` (solo extra por cantidad, prueba
    activa del mismo tipo) en `catalog_item_versions`; `captura_guardar_concepto` los valida.
  - API: agregar una prueba rechaza `SIN_PRUEBAS` y `PRUEBA_NO_SUGERIDA`.
  - Configuración › Conceptos: casilla «No lleva pruebas» y selector «Cobra la prueba».
  - Captura: la lista de pruebas sale del material; al elegir una prueba cobrada se agrega o ajusta la línea del extra
    (cantidad = pruebas elegidas) y el resumen dice dónde se cobra.
  - Máximo 3 sigue siendo valor del laboratorio (`ordenes.pruebas.maximo_por_trabajo`), nunca de fábrica; no puede bajar de 2 (CAP-02, 2026-11-09).
  - Portal local: `_privado/portal-local/cargar-pruebas-20261030.mjs` (7 pruebas, 30 materiales, cobro en «Prueba de
    resina» $100 de la lista general).
- **Verificación:** prueba de API `captura-216-pruebas-material.test.js` 6/6; s31, catálogo y s24 pasan; captura de
  una orden con resina en la vista aislada (201, el resumen muestra el extra).
- **Pendiente del laboratorio:** pruebas de implante y de placa total. El MXP se quitó (David: «nadie sabe qué es»).
- **Reglas comerciales sin programar:** dispensa de Emmanuel, cobro de aditamento comprado y conteo de repetición.

### E5 · Cierre
- **Meta:**
  - Suite de captura completa con el arnés.
  - Comprobar en el servidor que un usuario del portal no lee notas internas.
  - Agregar P-00N en las pruebas de David en el portal.
  - Actualizar el portal local con la rama solo si David lo pide.
