# Diseño pendiente: odontograma CA-049 a CA-054

Fecha: 2026-10-12. Estado: propuesta, sin implementación. Fuente: SPEC-CAPTURA-ORDEN §6.3.1–6.3.2 y §11 (CA-049–CA-054). No acredita aceptación.

## Estado comprobado

`apps/web/src/components/captura/OdontogramaCaptura.jsx` aplica un clic directamente a la línea activa; `Agregar rango` y `Agregar cuadrante` agregan dientes de inmediato y omiten posiciones ocupadas en silencio. `Quitar selección de esta línea` borra dientes y conectores sin confirmación. Hay deshacer/rehacer para cambios emitidos, selector de tipo de póntico/pilar, conectores, estado implante y color. No hay selección visual separada de aplicación, Shift, arrastre, arcada, todos ni «Copiar a». La ruta de alta usa este componente en `apps/web/src/pages/CapturaOrdenPage.jsx`.

## Contrato propuesto

1. Mantener un conjunto local de dientes seleccionados, separado de `value.works[].lines[].teeth`. Clic alterna un diente; Shift + clic selecciona el rango según `seleccionarRango` y nunca cruza arcada. Arrastre selecciona los dientes por los que pasa. Los botones de cuadrante, arcada y todos seleccionan posiciones de la dentición vigente. En mixta, una posición conserva el número temporal/permanente que ya eligió el usuario o que figura en la orden; sin elección explícita, se debe decidir y mostrar una convención antes de implementar «Todos».
2. «Aplicar a la selección» toma concepto, material y modalidad de la línea activa. Para cada diente valida dentición, posición mixta, arcada, papel, estado, variante, duplicado y reglas clínicas con el validador compartido. Construye un único cambio reversible con los dientes admitidos. Muestra «Se aplicó a X de Y dientes» y lista número y motivo de cada excluido. Para CA-051, 13 ausente se excluye de Corona; 14 y 15 se agregan. Si faltan material o modalidad de la línea, se informa antes de aplicar, sin inventar datos ni precio.
3. «Copiar a» exige un diente origen de la línea y destinos seleccionados. Copia papel y atributos propios del diente (tipo de póntico/pilar, color y marca), conserva el estado de boca y pasa los destinos por la misma validación; CA-054 excluye 13 ausente e informa por qué. No copia ni modifica precios.
4. Antes de «Limpiar», quitar una estructura, quitar un diente o cambiar tipo con contenido, mostrar qué dientes, conectores y atributos se perderían y pedir confirmación. La cancelación no muta nada; la confirmación emite un único cambio que «Deshacer» restaura mientras no se guarde. Al guardar, el servidor crea revisión nueva y mantiene la anterior en historia.
5. Dibujar un puente unido según los conectores persistidos y el símbolo/color declarados por concepto; evitar un color fijo para todos los conceptos. Revalidar papel y conectores si se copia o quita un diente.

## Pruebas de cierre

- Prueba pura de selección: 13→23 con Shift da 13,12,11,21,22,23; cruce de arcada no salta; arrastre agrega solo dientes atravesados; mixta usa un número por posición.
- Prueba pura de aplicación: 13 ausente/14 y 15 normales con Corona admiten 2/3, dejan intacto el 13, dan motivo visible y se revierten en un deshacer. Incluye posiciones ocupadas y material/modalidad ausentes.
- Prueba real de navegador, con arnés aislado `dev/erp/entorno-prueba.mjs`: seleccionar con clic/Shift/arrastre y botones de zona, aplicar, ver recuento y motivos, copiar a, confirmar/quitar y deshacer; comprobar que Enter ni los botones del odontograma envían el formulario.
- Verificar build, lint, unitarias y focal navegador tras el cambio. No declarar CA-049/050/051 completos por la sola prueba pura: la SPEC también exige puente unido, símbolos/colores, herramientas por diente y versión anterior en historia.

## Dependencia de implementación

El repositorio usa React 18.3.1. Se consultó Context7 React v18 para eventos `onPointerDown`, `onPointerEnter`, `onPointerUp` y semántica de botones; la API permite implementar arrastre con eventos pointer y mantener botones accesibles para teclado. No se cambió integración ni versión.
