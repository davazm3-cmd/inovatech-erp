# Decisiones pendientes de David · hoja de ruta (noche 2026-10-21)

Lo construido esa noche no fija ninguna de estas reglas: donde falta el dato queda configuración sin valor de fábrica.
Cada ficha dice primero lo que ya existe hoy.

## HR-1 · Paso 9 «elementos devueltos»: ¿se construye?
- **Hoy:** los elementos que envía la clínica (modelos, impresiones, registros, componentes de implante) se registran en
  Captura solo como constancia (`order_sent_items`, R-132–R-135). No hay campo «devuelto» ni aviso en Entrega.
- **Choque:** R-134 de la SPEC y tu decisión del 2026-10-04 («el laboratorio nunca va a custodiar material de clientes»,
  ERP-PENDIENTES §11.14) excluyen expresamente recepción, custodia, valor, consumo **y devolución** de lo que manda la
  clínica. Por eso el paso 9 no se construyó.
- **Opciones:**
  a) No construirlo: se queda como hoy (recomendada: respeta R-134 y la decisión vigente).
  b) Solo una constancia en Entrega: casilla «se regresa a la clínica con el trabajo» por elemento, sin inventario, sin
     custodia ni bloqueo; exige enmendar R-134 en la SPEC.
  c) Aviso informativo en Entrega que lista los elementos enviados («revisa si va algo de regreso»), sin marca por
     elemento; tampoco toca Inventarios, pero también requiere tu OK sobre R-134.

## HR-2 · Paquetería: ¿cuándo se da por entregada la orden?
- **Hoy (construido en el paso 7):** un envío por paquetería se registra con paquetería y guía al entregarlo a la
  paquetería («salida»), y la orden se da por **entregada al confirmar la recepción** en la clínica (nombre de quien
  recibe). Mientras tanto la orden sigue «lista».
- **Opciones:** a) como está (recomendada: no declara entregado lo que aún viaja); b) entregada al dar la guía a la
  paquetería.

## HR-3 · Paqueterías y recogida en el laboratorio
- **Hoy:** Configuración → Logística → «Paqueterías» está vacía (sin valor de fábrica; la semilla de ejemplo trae una
  sintética). Los métodos posibles son ruta propia, paquetería y «recoge la clínica».
- **Falta del laboratorio:** qué paqueterías usan (nombre y liga de rastreo) y si alguna clínica recoge.

## HR-4 · Días en revisión antes de alertar
- **Hoy:** el ajuste «Días en Por aceptar antes de avisar» (Configuración → Órdenes) ya existía sin valor; ahora también
  alimenta la alerta «Pedidos en revisión sin aceptar» de la bandeja «Necesita atención». Sin valor, la alerta aparece como
  «sin configurar», no se inventa.
- **Falta:** el número de días. También «Órdenes por vencer» lleva sus días (la semilla de ejemplo usa 2, sintético).

## HR-5 · Minutos sin actividad de la tablet (sigue abierta desde el piloto de Diseño)
- **Hoy:** la tablet conserva al técnico hasta el siguiente gafete; sin valor de fábrica.

## Respuestas de David (2026-10-22)
- **HR-1:** se construye, pero solo como constancia, sin custodia. Recepción ya marca en el alta lo que deja la clínica (`order_sent_items`, R-132–R-135). Las 12 casillas del formato «Material que deja» se cargan en el catálogo `elementos_enviados`. Antes de que salga el envío, Logística registra por cada pieza si «se regresa» o «va dentro del trabajo»; sin ese registro el envío no se carga en la ruta ni se entrega. Palabras de David: «Recepción debe dar clic en check: "lo que deja" y Logística debe habilitar que se regresa; si no, no lo deja capturar su envío». Se hace en la migración 202, acordada con Captura.
- **HR-2:** la orden se da por entregada al confirmar la llegada.
- **HR-3:** «Solo dejar ruta propia, este LAB no usa paquetería externa, tiene sus propios mensajeros». Se quitaron la paquetería y «recoge la clínica»; el manifiesto del día se queda. Las columnas de la 201 se quedan en la base sin uso.
- **HR-4:** se empieza con 1 día en «Por aceptar» y 2 días para «Órdenes por vencer». La semilla de ejemplo ya los trae. En la instalación real se capturan en Configuración al ponerla en marcha.
- **HR-5:** se mide en el piloto de Diseño.
