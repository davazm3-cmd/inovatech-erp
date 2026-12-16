# Inventarios · decisiones de negocio que siguen abiertas (2026-10-04)

> **Estado al 2026-12-03:** ninguna decisión de esta ficha queda abierta. El nombre del archivo se conserva porque otros
> documentos lo enlazan. David decidió el resto el 2026-10-30 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3)
> y D16 el 2026-11-10 (§4 de ese archivo). D4, D19 y D23 se quedan como hoy; D6 está construida (CX-02). D5, D10,
> D12, D21 y D22 están decididas y por construir (D13 se construyó el 2026-12-16, migración 273) (D16 está construida; D25 se construyó el 2026-12-16, migración 272).
> D14 quedó cerrada el 2026-12-16: el laboratorio no paga fletes ni importa (David), así que no hay nada que construir. Lo que sigue esperando al laboratorio está en
> `docs/PREGUNTAS-LABORATORIO.md` §4 (INV-49, INV-51, REC-18, REC-20 y SUP-23; INV-54 la contestó el laboratorio el 2026-12-04: sí quieren mínimos, se queda D22).

Revisión de cada pendiente de `ERP-AUDITORIA-INVENTARIOS.md` §6 y de `ERP-DECISIONES-PENDIENTES.md` §4.6 frente a las
instrucciones más recientes de David: la política de material entregado (INV-10), la autorización de construcción del
2026-10-04 y la autorización consolidada de esta fase. Aquí solo quedan las que nadie ha decidido. Lo aprobado y ya
construido está en `ERP-PENDIENTES.md` §11. Lo aprobado y aún sin construir es un pendiente técnico y figura en §11.10.

**Ya decidido; no se vuelve a preguntar:**
- surtir frente a consumir (DEC-INV-1): custodia de producción;
- compras con aprobación y permisos separados (DEC-INV-12, parte de compras; DEF-INV-07);
- devolución según la demanda vigente (DEC-INV-6 (c); DEF-INV-09);
- material entregado al corregir (DEC-INV-6 (e));
- condición de lo devuelto: cuarentena y evaluación (DEC-INV-6 (b));
- costo congelado por movimiento (DEC-INV-5 (b));
- evaluación manual, cuarentena y baja;
- consumo distinto de lo estimado en la receta (D20, aprobada el 2026-10-04 con E1-2, E2-1, E3-2, E4-2 y E5-2; construida en
  la fase 14 y completada en la 15: `ERP-PENDIENTES.md` §11.12 y §11.13);
- material de clientes (2026-10-04): el laboratorio nunca custodia material de clientes. Todo material que consume un
  trabajo es propio; el ERP no tiene causa, registro ni flujo para material ajeno. Cierra D24 y la parte de clínicas de
  DEC-INV-10 (`ERP-PENDIENTES.md` §11.14);
- decisiones del 2026-10-04 sobre el bloque siguiente (`ERP-PENDIENTES.md` §11.15), construidas en la fase 17 (§11.16):
  - D1, D2 (a y b), D3, D7, D8, D9, D11, D17, D18 y D26;
  - D15; la corrección de recepciones contra OC y de consumos se completó el 2026-10-05 (§11.21, migración 051);
  - las recetas investigadas de fija, removible, implante y guarda, cargadas como «referencia» por confirmar con el
    laboratorio;
  - DEC-INV-10 no aplica: no hay consignación ni fresado externo;
  - requisito de David: toda pantalla que necesite datos que solo el laboratorio puede dar muestra un recuadro que lo
    dice, para que nadie se extrañe de que no haya nada precargado.
- D27 (2026-10-05): cancelar una orden en producción, opción 1, construida el mismo día (§11.22, migración 052). Una orden
  terminada NO se cancela (David, 2026-10-05).
- D28 (2026-10-05): el cargo al cancelar, opción 3 («según el avance»), construida el mismo día (§11.24).
- Decisiones del 2026-10-06, tras la auditoría técnica (`ERP-DECISIONES-PENDIENTES.md` §4.13), aún sin construir:
  - AUD-01: la cantidad de un trabajo admite como máximo dos decimales;
  - AUD-03: Almacén no ve costos de compra;
  - AUD-09: la política de conteos lleva un permiso propio fuera de Almacén, y el ajuste lo aprueba otra persona;
  - AUD-11: una marca en la orden hace que la receta no reserve los componentes de implante que manda la clínica;
  - AUD-14 (a): la devolución por excedente registra «no fue necesario» (D20) y no vuelve a reponerse;
  - AUD-16: en el rendimiento de un disco manda la receta; el perfil del artículo es un valor sugerido.

Cada decisión indica:
- cómo funciona hoy, con un ejemplo;
- el problema;
- las opciones y sus consecuencias;
- la recomendación, que **no** está aprobada;
- qué cambiaría si se aprueba;
- qué bloquea.

Van agrupadas por dependencia, primero cantidades, disponibilidad, reservas, discos y costos.

---

## Grupo 1 · Cantidades, disponibilidad y reservas

### D1 · ¿Cuándo nace la reserva? (DEC-INV-2 (a)) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** la reserva nace al aprobar la orden. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
> - Consecuencia: una orden aprobada no vuelve a corrección, así que una orden nueva ya no llega a corregirse con material
>   entregado. Esa lógica (040) se conserva para datos previos y para correcciones después de aprobar, si se deciden.
- **Hoy:** nace al capturar la orden, antes de que Coordinación la revise.
  - Ejemplo: Recepción captura 3 coronas a las 9:00 y desde ese momento quedan comprometidos 3 discos.
  - Si la orden se devuelve y nadie la corrige, los discos siguen comprometidos.
- **Problema:** se compromete existencia de órdenes que quizá nunca se aprueben. Otros trabajos ven menos disponible del real.
- **Opciones:**
  1. Al capturar (hoy). Protege pronto, pero compromete de más.
  2. Al aprobar. Coincide con la revisión obligatoria y SPEC-02. Entre la captura y la aprobación otro trabajo podría tomar ese
     material.
  3. Al incorporar a producción. Compromete lo mínimo, pero el faltante se descubre tarde.
- **Recomendación:** al aprobar. Es el punto en que la orden ya es firme y aún queda tiempo para comprar.
- **Si se aprueba:**
  - el despachador reservaría con el evento de aprobación;
  - las órdenes en revisión mostrarían su demanda sin comprometerla;
  - una migración cancelaría, con acción registrada, las reservas de órdenes aún no aprobadas.
- **Bloquea:** no bloquea desarrollo ni operación. Afecta la exactitud del disponible.

### D2 · Órdenes abandonadas y cancelación de orden (DEC-INV-2 (b)) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04 (a):** Coordinación cancela la orden, con **aviso inmediato** y sin liberación
> automática. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
> - Lectura aplicada: en esta fase se cancela una orden sin unidades de producción. Cancelar una orden en producción exige
>   cerrar sus unidades, y eso aún no existe; también falta decidir qué pasa con su destajo y su cargo.
> - El cargo de una orden cancelada no cambia: Finanzas recibe el aviso y decide la nota de crédito.
> - David preguntó por qué «N días». El plazo no era para la cancelación: era para detectar las órdenes que nadie cancela.
>   Abandonar una orden no es un evento que el sistema pueda avisar en el momento; solo el tiempo sin avance lo revela.
> - Lectura aplicada: el aviso sale al cancelar y va a Almacén, con las reservas liberadas y el material entregado por
>   resolver.
> - **(b) decidida por David el 2026-10-04:** «de acuerdo en que se manejen días para detectar órdenes que nadie cancela».
>   - Lectura aplicada: el laboratorio configura los días sin avance.
>   - Una orden aprobada con reservas que pase ese plazo sin avanzar se avisa a Coordinación y se lista para que decida si
>     cancela.
>   - Nada se libera solo.
>   - Construida: no hay planificador en este entorno, así que el aviso sale con «Evaluar y avisar», como en Logística y
>     Finanzas: uno por orden y día. La lista siempre está al día.
> - **Quién la ve, confirmado por el laboratorio (CAP-05, 2026-11-06):** se queda como está. La lista la ven quienes revisan
>   o cancelan órdenes y el aviso va a quien puede cancelar. Ver
>   [`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`](../../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md) §1.
- **Hoy:** al entregar se liberan las reservas (DEF-INV-03, corregido), pero no existe cancelar una orden.
  - Ejemplo: una orden devuelta hace 40 días conserva sus reservas indefinidamente.
- **Problema:** compromiso permanente de material sin un trabajo vivo.
- **Opciones:**
  1. Comando «cancelar orden», con permiso de Coordinación. Libera las reservas y deja a la vista de Almacén el material
     entregado.
  2. Liberación automática a los N días.
  3. Solo un aviso a los N días.
- **Recomendación:** la 1 más un aviso a los N días, sin liberación automática. Así nada desaparece sin una persona
  responsable.
- **Si se aprueba:**
  - un comando y una pantalla de cancelación;
  - un aviso programado;
  - al cancelar, el material entregado sigue el mismo flujo que hoy tiene un trabajo retirado.
- **Bloquea:** solo esa función.

### D3 · Existencia utilizable menor que lo comprometido (DEC-INV-2 (c)) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** las reservas con la fecha compromiso más lejana pasan solas a «faltante» y se avisa a
> Almacén. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
> - Se aplica al registrar mermas, bajas, retenciones, recalls y correcciones de captura. La caducidad, que no tiene un
>   evento propio, la detecta «Revisar reservas» en Inventarios → Reservas.
- **Hoy:** si una retención, una caducidad o una merma deja la existencia por debajo de lo reservado, el sistema bloquea las
  salidas que afectarían reservas protegidas. No avisa a nadie.
  - Ejemplo: hay 5 discos, 5 reservados, y se bloquea un lote de 2. El disponible queda en 3 contra 5 comprometidos y ningún
    surtido de otro trabajo procede.
- **Opciones:**
  1. Mantener el bloqueo y avisar.
  2. Pasar a «faltante», automáticamente, las reservas con la fecha compromiso más lejana, y avisar.
  3. Pedir una decisión manual, con aviso.
- **Recomendación:** la 2, con aviso a Almacén. Coincide con cómo ya se manejan los faltantes al reservar.
- **Si se aprueba:**
  - una regla al registrar retenciones, bajas y caducidades;
  - una acción registrada en cada reserva degradada.
- **Bloquea:** solo esa función.

### D27 · Cancelar una orden en producción (nace de D2 (a), fase 17) — decidida y construida (2026-10-05)
> **Decidida por David el 2026-10-05:** «D27, de acuerdo con 1». Se construye la opción 1, «Cerrar y que Finanzas decida»:
> - las unidades pasan a «cancelada» y salen del tablero, de Calidad y de Logística, con su historia;
> - el destajo de los pasos hechos se paga normal;
> - el cargo no cambia: Finanzas recibe el aviso y decide la nota de crédito;
> - el material sigue la regla de D2 (a).
>
> Construida el mismo día (`ERP-PENDIENTES.md` §11.22, migración 052). Además, sus retrabajos abiertos se cancelan y sus
> partidas en envíos abiertos salen del envío; una unidad en ruta o en un bulto sellado no se cancela hasta que Logística la
> retire.
>
> **Una orden terminada NO se cancela** (David, 2026-10-05: «Una orden terminada NO se cancela»), ni una entregada.
> - D27 aplica solo mientras la orden está en producción, como ya decía R-192 de la SPEC de captura (DEC-CAP-37).
> - Terminada es la orden incorporada sin unidades en flujo: todas listas o entregadas.
> - El servidor responde 409 `ORDEN_TERMINADA` y la ficha no ofrece «Cancelar orden».
>
> **El cargo lo precisó D28 (opción 3, David, 2026-10-05):** en producción, como aquí, decide Finanzas. Sin unidades en
> producción y sin pagos, una nota de crédito automática deja el saldo en cero (DP7).
- **Antes de construirla:** Coordinación cancelaba una orden sin unidades de producción (D2 (a)). Si la orden ya tenía
  unidades, la cancelación se rechazaba: cerrar unidades no existía.
  - Ejemplo: el dentista no vuelve con una corona que está en la estación de diseño. Su unidad sigue en el tablero y su
    material sigue reservado o entregado.
- **Problema:** las unidades de una orden abandonada siguen en el tablero de producción y no hay forma de cerrarlas.
- **Hoy también:** el cargo de la orden nace al aprobarla, así que toda orden en producción ya tiene cargo. El destajo se
  registra por cada paso hecho y se paga en la nómina del periodo.
- **Opciones para elegir (2026-10-05).** David pidió opciones para solo escoger una. Las tres comparten esta base:
  - Coordinación cancela con motivo, como hoy;
  - las unidades pasan a un estado nuevo, «cancelada»: salen del tablero, de Calidad y de Logística, y conservan su
    historia (pasos, tiempos, consumos y destajo). Las unidades ya entregadas no se tocan;
  - el material, como en D2 (a): las reservas se cancelan, lo entregado queda por resolver para Almacén y lo consumido se
    queda como costo de la orden cancelada.

  Cambian el destajo y el cargo:

  | Opción | Destajo de los pasos hechos | Cargo de la orden |
  |---|---|---|
  | 1 · Cerrar y que Finanzas decida | Se paga normal: el trabajo se hizo | No cambia. Finanzas recibe el aviso y decide la nota de crédito, como hoy al cancelar sin unidades |
  | 2 · Cerrar con revisión del destajo | Queda en revisión: quien aprueba la nómina decide, participación por participación, si se paga | Como en la 1 |
  | 3 · Cerrar sin cobrar | Se paga normal | Al cancelar se emite sola una nota de crédito por el saldo: el cliente no paga nada |

  - Cobrar en proporción al avance no está entre las opciones: necesita que el laboratorio diga cuánto vale cada etapa.
    Puede agregarse después.
  - Las tres cancelan la orden completa. Cancelar un solo trabajo que ya está en producción sería otra decisión.
- **Recomendación:** la 1, que David aprobó el 2026-10-05. Es la regla que ya rige al cancelar sin unidades, paga lo que sí
  se trabajó y deja el dinero en manos de Finanzas, que conoce el trato con cada cliente.
- **Bloquea:** solo la cancelación de órdenes en producción.

### D28 · El cargo al cancelar una orden: DP7 frente a D2 (a) y D27 (nace de D27) — decidida y construida (2026-10-05)
> **Decidida por David el 2026-10-05:** «en D28 opción 3». Construida el mismo día (`ERP-PENDIENTES.md` §11.24):
> - si la orden no llegó a producción (sin unidades) y su cargo no tiene pagos, al cancelar se emite una nota de crédito
>   «Orden … cancelada antes de producción» por todo el saldo, que queda en cero;
> - si tiene pagos, o si llegó a producción, el cargo no cambia y Finanzas decide la nota de crédito.
- **Hoy, con lo construido:** al cancelar una orden, con o sin unidades en producción, el cargo no cambia. Finanzas recibe
  el aviso y decide la nota de crédito (total, parcial o ninguna). Mientras no la emite, el saldo sigue en cuentas por
  cobrar, en la antigüedad de saldos y en los indicadores.
  - Para la orden en producción lo eligió David el 2026-10-05 (D27, opción 1).
  - Para la orden sin unidades fue una lectura de la fase 17: D2 (a) no hablaba del cargo. D27 lo citó como «como hoy».
- **Lo que dice la SPEC de captura:** DP7 (David, 2026-10-04): «La orden cancelada no cuenta para finanzas ni contabilidad:
  no conserva importe ni saldo. Su desglose queda en la historia; si tenía pagos, decide cobranza». R-194 lo aplica así:
  - sin pagos, el saldo queda en cero con una nota de crédito automática «orden cancelada»;
  - con pagos, se avisa a cobranza y no se toca el dinero;
  - ventas, rentabilidad, antigüedad de saldos e indicadores dejan fuera las órdenes canceladas.
- **Choque:** con pagos, las dos reglas coinciden: decide Finanzas. Sin pagos, DP7 deja el saldo en cero automáticamente y
  D27 lo deja en manos de Finanzas.
- **Opciones:**
  1. Como hoy: Finanzas decide siempre. R-194 se ajusta a esto.
  2. Como DP7: sin pagos, nota de crédito automática por el saldo; con pagos, decide Finanzas. Vale también en producción,
     así que cambia el cargo de D27 (sin pagos equivale a su opción 3).
  3. Según el avance: sin unidades en producción, como DP7, porque no hubo trabajo; en producción, como D27, porque hubo
     trabajo y Finanzas decide si cobra una parte.
- **Recomendación:** la 3, que David aprobó el 2026-10-05. Cumple lo que pidió DP7 (una orden cancelada sin trabajo no infla
  lo que se cobra) y lo que David eligió en D27 para el trabajo ya hecho.
- **Bloquea:** el dinero de la cancelación. La SPEC de captura lo necesita resuelto antes de construir R-194.

### D4 · ¿Se pueden modificar las reservas? (DEC-INV-3)
- **Hoy:** solo se cancelan, al corregir, retirar o entregar. No se ajusta la cantidad ni se pasa una reserva a otro trabajo.
- **Opciones:**
  1. Ajustar la cantidad con motivo.
  2. Reasignar a otro trabajo o almacén.
  3. Protección parcial.
- **Recomendación:** solo la 1, con permiso de Almacén y la acción registrada.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** opción A — [texto de la opción: ver artefacto]; la auditoría la lee como «solo cancelar, como hoy» (rótulo por confirmar). Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D5 · Precisión de las unidades discretas (DEC-INV-7)
- **Hoy:** toda cantidad admite 4 decimales. Se puede consumir 0.5 de un tornillo o de un disco sin abrir una unidad.
- **Recomendación:** las unidades discretas solo se fraccionan mediante una unidad abierta.
- **Si se aprueba:**
  - el perfil del artículo marcaría si es discreto;
  - los comandos rechazarían las fracciones fuera de una unidad abierta.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** opción B — marca «pieza entera»; fracción solo con unidad abierta. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.
**Construida el 2026-12-10 (migración 266):** casilla «Pieza entera» en el perfil del artículo, sin valor de fábrica; sin unidad abierta se rechaza toda fracción con 409 `PIEZA_ENTERA` (consumo, traspaso, merma, devolución, surtido, recepción, OC, solicitud, carga inicial, correcciones de recepción, conteos, devolución de material en custodia y liberación apta de cuarentena).

**Regla de David (2026-12-13):** «En un artículo de pieza entera se acepta una fracción en un lote solo hasta lo que queda de su unidad abierta en ese almacén: el conteo puede registrar 0,75, el recall y la merma pueden dar de baja ese resto. Sin unidad abierta, nada fraccionario.» El resto vale solo en el conteo (captura, conteo móvil y ajuste), la merma, la baja de lo no apto y el cierre de recall (David, 2026-12-14); el traspaso, el consumo directo, la custodia (devolución y evaluación de cuarentena, apta o no apta), las correcciones y los demás comandos siguen sin aceptar ninguna fracción fuera de una unidad abierta. Una baja tampoco pasa de la parte fraccionaria de la existencia del lote en su almacén: el mismo resto no se da de baja dos veces (David, 2026-12-14). Dar de baja todo el saldo ya no exime. Cerrar una unidad abierta acota el remanente al saldo vigente del lote en su almacén.

### D6 · Roles todavía sin decidir (resto de DEC-INV-12)
La parte de compras ya está decidida y construida. Quedan tres preguntas:
- (a) **Consumo por estación:** ¿el técnico consume para cualquier unidad de producción (hoy) o solo para las de su estación?
  Restringirlo evita errores de captura, pero estorba cuando un técnico cubre otra estación.
- (b) **Traspasos y devoluciones:** ¿Coordinación, que tiene `inventario.surtir`, debe poder traspasar y devolver (hoy sí)?
  - Recomendación: devolver sí; traspasar, solo Almacén.
- (c) **Conteo ciego real:** **decidida por David (2026-10-06) y construida** (`ERP-PENDIENTES.md` §12).
  - Mientras un conteo ciego está abierto, quien lo abrió o capturó alguna línea no ve la existencia de esos artículos:
    - las listas los omiten y avisan por qué conteo (Existencias, búsqueda de lotes, por caducar, kardex, saldos,
      reorden, valor y sus CSV);
    - la lista de artículos y Recepción los muestran sin la cantidad;
    - el detalle del lote o del artículo responde «Conteo ciego en curso».
  - El conteo desde el celular no tiene periodo abierto (INV-11): para ese hueco se recomendó al laboratorio encender
    «Aprobador distinto».
- (d) **Costos de compra y conteos (decididos por David el 2026-10-06):** Almacén no ve costos de compra (AUD-03). La
  política de conteos lleva un permiso propio fuera de Almacén, y el ajuste de un conteo lo aprueba otra persona (AUD-09).
  - AUD-21 (2026-10-06; construida el 2026-10-07): quien aprueba compras ve el precio y el total de lo que aprueba, la
    cotización la elige quien ve precios y «Pagos y costos» entra a Compras.
  - AUD-22 (2026-10-06; construida el 2026-10-07): la carga inicial de Almacén no lleva costos; el costo sale del permiso
    de costos o de la referencia del artículo.
  - AUD-33 a AUD-36 (2026-10-07; construidas el mismo día, migración 067) las ajustan (`ERP-DECISIONES-PENDIENTES.md`
    §4.13; `ERP-PENDIENTES.md` §13.6.2):
    - con «aprobador distinto», quien eligió la cotización no aprueba la solicitud;
    - los totales de compras de Inteligencia siguen pidiendo el permiso de costos;
    - «Pagos y costos» fija el costo de referencia sin configurar Inventarios;
    - una referencia cero deja el lote «sin costo» también en la valuación, nunca en cero.
- **Bloquea:** no bloquea. Es control interno.
**Decidida por David el 2026-10-30:** opción B — consumo libre; Coordinación devuelve pero no traspasa; traspaso solo Almacén. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D20 · Consumo distinto de lo estimado en la receta — decidida (2026-10-04)
> **Estado:** aprobada por David el 2026-10-04 con E1-2, E2-1, E3-2, E4-2 y E5-2 y sus reglas: aceptación y permisos,
> consumo cero, devoluciones y sobrantes, consumo superior, sustituciones, requisitos técnicos, trazabilidad y
> concurrencia, y efectos del cierre. La instrucción sustituye la propuesta que había aquí. Construida y verificada en la
> fase 14 (migración 045): reglas, interpretaciones y evidencia en `ERP-PENDIENTES.md` §11.12.
> No aprueba D7. No define tolerancias, equivalencias, rendimientos ni propiedades técnicas de materiales.
> La regla 3 (material del cliente) se retiró en la fase 16: el laboratorio nunca custodia material de clientes
> (`ERP-PENDIENTES.md` §11.14).
>
> **Fase 15** (`ERP-PENDIENTES.md` §11.13):
> - el consumo posterior a una aceptación se distingue del exceso (cobertura duplicada, con constancia; qué hacer con la
>   aceptación es D25);
> - la custodia que impide aceptar es la de la línea y la del material sustituto;
> - las líneas de unidad abierta quedan fuera de D20 (D7) y la interfaz lo muestra;
> - la corrección técnica reevalúa con reserva y trazabilidad, y la administrativa conserva lo aceptado (criterio pendiente
>   D26);
> - «no confirmada» reemplaza a «devuelta» para la revisión técnica.
> Nacen D25 y D26.

### D25 · Aceptación contradicha por un consumo posterior (cobertura duplicada) — nace de D20 (fase 15)
> **Pregunta de David (2026-10-04):** ¿por qué la revisión va en un registro nuevo y no en el mismo?
> - La aceptación ya se usó: cerró la línea y liberó reservas, y Reportes y costos la tomaron como era. Si se reescribe, se
>   pierde lo que se decidió entonces y por qué se movieron las reservas.
> - La contradicción puede repetirse: se ratifica y después otro consumo la vuelve a cubrir. Un registro guarda una sola
>   revisión; la segunda borraría la primera.
> - Lo que pasa una sola vez sí va en el mismo registro: la revisión técnica de D20 (la base permite ese único cambio).
> - En pantalla se ve como una sola diferencia con su historial (aceptada → contradicha → ratificada o revocada).
> - Si se prefiere el mismo registro, funciona solo si la revisión ocurre una vez.
> **Decidida por David el 2026-10-30 (opción B, revisión obligatoria) y construida el 2026-12-16 (migración 272):**
> - Al registrarse el consumo que la contradice, quien aceptó cada diferencia recibe un aviso
>   («Un consumo contradice una diferencia aceptada») y la línea queda «por revisar».
> - Quien tiene «Producción · Aceptar diferencias de material» la ratifica o la revoca con motivo, en un registro nuevo e
>   inmutable (`inventory_difference_reviews`). La diferencia no se edita: en pantalla se ve su historial.
> - Ratificar: sigue contando su parte vigente. Si otro consumo la vuelve a cubrir más, la línea vuelve a «por revisar».
> - Revocar: deja de contar como aceptada (material, reservas, abastecimiento y auditoría); lo que la línea vuelva a
>   necesitar se reserva, y se puede aceptar de nuevo por la vía normal. Una diferencia se revoca una sola vez.
> - «Por revisar» no bloquea consumos ni aceptaciones: es un aviso con su filtro en Diferencias y en la auditoría.
- **Hoy** (fase 15, regla 8):
  - un consumo que cubre material que una diferencia aceptada declaró no consumido solo se registra con la constancia de
    quien consume (409 `CUBRE_DIFERENCIA_ACEPTADA` sin ella). No es un exceso: el exceso es solo lo que supera el estimado;
  - la diferencia no cambia, porque es historia. La línea muestra el aceptado registrado, la parte vigente (lo aceptado que
    el consumo real aún no cubre) y la cobertura duplicada;
  - Reportes la lista, la auditoría la avisa y aparece en «Salud del dato». Planificar usa la parte vigente: no se reabre
    nada ni se reserva.
- **Ejemplo:** estimado 10 g, consumido 8, aceptado 2 (menor consumo) y después 1 g más.
  - Real 9; aceptado registrado 2; vigente 1; cobertura duplicada 1; pendiente 0; exceso 0.
  - Reservas: ninguna se reabre. El consumo salió de existencia libre, respetando las reservas de otros trabajos.
  - Costos: los 9 g reales. Reportes: «cobertura duplicada vigente».
  - Si después se consumen 2 g más: real 11, exceso 1 (con motivo), cobertura duplicada 2 (con constancia).
- **Problema:** nadie decide qué vale la aceptación contradicha. Puede ser una declaración prematura, un retoque o un
  registro tardío.
- **Opciones:**
  1. Ajuste derivado sin acción (hoy): la parte vigente rige la planificación y la contradicción solo se informa.
  2. Revisión obligatoria por quien tiene `produccion.aceptar_diferencias`. La línea queda «por revisar» hasta registrar,
     con motivo, una de dos salidas:
     - ratificar: queda el vigente;
     - revocar: el vigente deja de contar; si el real queda por debajo del estimado, el pendiente se reabre y se reserva
       por la vía normal.

     Es un registro nuevo ligado a la diferencia; nada se edita ni se borra.
  3. Revocación automática completa: reabre el pendiente y reserva material que quizá ya no se necesita.
  4. Bloquear el consumo posterior: impide registrar consumo real. No es aceptable.
- **Recomendación** (no aprobada): la 2. Mientras no se revise, rige el ajuste derivado de la 1 (como hoy) y se avisa a
  quien aceptó.
- **Bloquea:** no bloquea; afecta la exactitud de lo aceptado como no consumido.
**Decidida por David el 2026-10-30:** opción B — revisión obligatoria: ratificar o revocar con motivo. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D26 · Correcciones del trabajo que no afectan el material (nace del punto 4 de la fase 15) — decidida y probada (2026-10-04)
> **Decidida por David el 2026-10-04:** opción 1. Todo cambio del contenido del trabajo reevalúa lo aceptado, también el de
> solo la descripción; es el comportamiento actual. Se revisa si las correcciones de solo texto resultan frecuentes. La
> prueba del caso de solo descripción con una diferencia aceptada se hizo en la fase 17 (`ERP-PENDIENTES.md` §11.16).
- **Hoy:**
  - las correcciones administrativas no crean una versión nueva del trabajo, así que lo aceptado sigue aplicando. Son las de
    cabecera (paciente, dentista, origen), fechas (`registrarCambioCabecera`, con cada trabajo cubierto como «no
    afectado») y prioridad, sede o fecha compromiso;
  - toda corrección del contenido del trabajo crea una versión nueva y reevalúa lo aceptado: variante, cantidad,
    descripción, instrucciones o datos dentales. Lo que había liberado se reserva otra vez y la corrección registra qué se
    reevalúa.
- **Criterio que falta:** si un cambio solo de la descripción libre del trabajo (sin instrucciones, datos dentales,
  variante ni cantidad) puede tratarse como administrativo. La captura la recaptura junto con instrucciones y datos
  dentales, y puede contener información técnica.
- **Opciones:**
  1. Ninguno es administrativo: todo cambio de contenido reevalúa (hoy, conservador).
  2. Solo la descripción, como administrativa.
  3. Declaración por trabajo de quien corrige, «afecta» o «no afecta» al material, con justificación auditada (como el
     cambio de fechas). Con «no afecta», lo aceptado se conserva con constancia.
- **Recomendación** (no aprobada): la 1 mientras no haya operación real. Si las correcciones de solo texto resultan
  frecuentes, la 3.
- **Bloquea:** no bloquea; reevaluar es seguro y queda trazado.

### D22 · Reposición: tiempo de entrega, inventario de seguridad y abastecimiento interno (DEF-INV-10 d–e, C10.05)
- **Hoy** (desde la fase 13):
  - la sugerencia de compra es máximo − posición por artículo y almacén; Almacén captura el mínimo y el máximo;
  - el reorden informa la cobertura del almacén, la del artículo en todos los almacenes y el tiempo de entrega del
    proveedor habitual, y marca cuando la cobertura del artículo no alcanza ese tiempo;
  - el traspaso entre almacenes es manual.
  - Ejemplo: PRINCIPAL abastece a PRODUCCION por traspasos. PRINCIPAL no consume y su cobertura propia aparece como «—»;
    la del artículo es de 40 días y el proveedor entrega en 45. El reorden lo marca, pero la sugerencia no cambia.
- **Problema:** la regla no usa el tiempo de entrega ni un inventario de seguridad, y no está definido qué almacén compra
  para lo que se consume en otro.
- **Opciones:**
  1. Mantener la regla; el tiempo de entrega solo informa (hoy).
  2. Mínimo sugerido = consumo diario × tiempo de entrega + inventario de seguridad (en días configurables). Almacén lo
     acepta o lo ajusta; la sugerencia sigue siendo máximo − posición.
  3. Además de la 2, abastecimiento interno: el almacén de proceso se repone por traspaso desde el principal, con su
     propio mínimo, y solo el principal compra.
- **Recomendación:** la 1 hasta tener consumo real; después, la 2. La 3 solo si se opera con almacén de proceso.
- **Si se aprueba:** la 2 agregaría los días de seguridad a `inventario.reorden` y una propuesta de mínimo en el punto de
  reorden. La 3 agregaría sugerencias de traspaso.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** opción B — mínimo calculado = consumo diario × entrega + días de seguridad; Almacén acepta o ajusta. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D23 · FEFO: ¿sugerencia u obligación? (C7.08, C12.15 b)
- **Hoy** (desde la fase 13):
  - el consumo directo, los traspasos y la apertura de unidades ordenan los lotes por vencimiento y marcan como sugerido
    el elegible con existencia libre que vence primero;
  - el servidor no exige ese orden; `lotes-elegibles` y el surtido heredado también ordenan por vencimiento.
  - Ejemplo: hay dos lotes vigentes de una resina. El técnico usa el que vence después porque es el que tiene a mano, y
    registra ese lote.
- **Problema:** FEFO solo existe como sugerencia. Si debe ser una regla, falta definir sus excepciones.
- **Opciones:**
  1. Sugerencia (hoy).
  2. Obligatorio con excepción: usar un lote que no es el sugerido exige un motivo, que queda registrado.
  3. Obligatorio sin excepción.
- **Recomendación:** la 1 mientras no haya operación real; la 2 si Calidad lo requiere. La 3 impediría registrar el lote
  que realmente se usó.
- **Si se aprueba la 2:** el consumo y el traspaso aceptarían un motivo y el servidor lo exigiría cuando el lote no sea el
  primero en vencer.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** opción A — FEFO solo sugerencia, como hoy. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

## Grupo 2 · Discos y rendimiento (DEC-INV-4)

### D7 · ¿Cómo se expresa la demanda de discos? (a) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** la demanda de discos se expresa en fracción de disco (1 ÷ rendimiento por pieza).
> El rendimiento por disco y producto lo da el laboratorio, y Producción lo captura en la receta (D9). El sistema no lo
> supone. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
- **Hoy:** la receta pide 1 disco entero por corona, aunque un disco rinda 8.
  - Ejemplo: 8 coronas reservan 8 discos.
  - La corrección mínima de DEF-INV-08 ya hace que Calidad acepte la reserva atendida por una unidad abierta y que su resto se
    libere al entregar.
  - Mientras tanto, los 8 discos siguen comprometidos.
- **Opciones:**
  1. En fracción de disco (1 ÷ rendimiento por pieza).
  2. En piezas, con conversión por rendimiento.
  3. En discos enteros (hoy).
- **Recomendación:** la 1 (o la 2). La reserva representaría el material realmente necesario.
- **Si se aprueba:**
  - las recetas y la demanda congelada usarían fracciones;
  - las reservas de discos serían fraccionarias y se atenderían por unidad abierta;
  - el surtido de discos sería por unidad.
- **Bloquea:** la exactitud del disponible de discos. No bloquea otros materiales.

### D8 · El remanente de un disco al cerrar la unidad abierta (b) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** opción 2. La unidad abierta tiene un «remanente reutilizable» con las piezas que el
> técnico estima posibles, rotulado como estimación y nunca como existencia genérica. Al cerrar, solo lo que no se
> reutiliza pasa a merma. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
- **Hoy:** se registra como merma el remanente contable (1 − lo atribuido), y la interfaz lo etiqueta como calculado, no
  medido. Lo físicamente aprovechable no se registra («sin medir»).
- **Opciones:**
  1. Merma (hoy).
  2. Un estado «remanente reutilizable» de la unidad abierta, con las piezas que el técnico estima posibles. Se etiquetaría
     como estimación y nunca como existencia genérica.
- **Recomendación:** la 2.
- **Si se aprueba:**
  - un estado nuevo en la unidad abierta;
  - una captura de la estimación o medición, con método;
  - al cerrar, solo lo que no se reutiliza pasa a merma.
- **Bloquea:** solo esa función.

### D9 · Identidad del disco y mantenimiento de recetas (c, d) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** recetas editables y versionadas a cargo de Producción; Almacén las consulta. Cada
> orden conserva la receta con la que se envió. El identificador por disco queda para el caso en que se rastree pieza por
> pieza y no se construye mientras no se pida. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
- **Hoy:**
  - el disco se identifica por lote; no hay un identificador por disco antes de abrirlo;
  - las recetas existen solo por semilla y nadie puede editarlas.
- **Problema:** sin recetas reales no hay demanda real de material.
- **Recomendación:**
  - recetas editables y versionadas por Producción o Almacén;
  - identificador por disco solo si se rastrea por pieza.
- **Bloquea:** las recetas bloquean **operar con productos reales**, porque sin ellas no hay demanda. El identificador no
  bloquea nada.

## Grupo 3 · Costos

### D10 · Correcciones de valor posteriores (nueva, del punto 7 de esta fase)
- **Hoy:**
  - cada movimiento conserva el costo con que se registró;
  - lo desconocido se muestra como «sin costo» y nunca vale cero;
  - no existe forma de corregir un costo ya registrado.
  - Ejemplo: se reciben 10 discos sin costo y después llega la factura a $1,200 cada uno. Hoy no hay dónde registrarlo.
- **Opciones:**
  1. **Prospectiva:** un registro de corrección fija el costo del movimiento corregido y del lote, en el método por lote, y
     ajusta el promedio desde ese momento. Los consumos anteriores conservan su base y la diferencia queda como un ajuste de
     valor trazable.
  2. **Retroactiva:** recalcula todos los movimientos posteriores. Cambia márgenes ya informados, aunque queda la traza.
  3. **Solo variación:** registra la diferencia como ajuste o gasto sin tocar los costos.
- **Recomendación:** la 1, con permiso específico (p. ej. `inventario.corregir_costos`) y la referencia del documento como
  requisito. No reescribe lo ya informado.
- **Si se aprueba:**
  - una tabla de correcciones y un comando;
  - la función de costos aplicaría la corrección desde su fecha;
  - en Valor inventario, la procedencia se vería «corregida».
- **Bloquea:** solo esa función.
**Decidida por David el 2026-10-30:** opción A — corrección hacia adelante. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D11 · Método de costeo y su cambio (INV-01, DEC-INV-5 (a)) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** promedio ponderado como valor inicial, y **el laboratorio elige su método en
> Configuración**. David lo corrigió el mismo día, al saber que esa elección ya existía: «decido que sí pueda escoger su
> método». Esto sustituye la lectura anterior, que fijaba el método.
> - **Requisito de David:** antes de que empiecen a capturar, una nota que explique cómo va a funcionar.
> - Lectura aplicada: la nota está en Configuración → Método de costeo. Explica los tres métodos y advierte que cambiarlo
>   después de capturar cambia las cifras ya informadas. Sin configuración, el formulario propone promedio ponderado.
>
> **Texto de la nota** (describe el cálculo vigente, `042_costos_congelados.sql`):
> - Cada artículo tiene un solo costo promedio para todos los almacenes.
> - Cuando entra material con su costo de compra, el promedio se recalcula: (existencia × promedio + cantidad que entra ×
>   su costo) ÷ (existencia + cantidad que entra). Ejemplo ilustrativo: hay 10 discos a $1,000 y entran 10 a $1,200; el
>   promedio queda en $1,100.
> - Lo que sale o se consume toma el promedio de ese momento, y el promedio no cambia.
> - Lo que vuelve desde producción regresa al costo con el que salió.
> - Una entrada sin costo de compra toma el promedio vigente o, si no lo hay, el costo de referencia del artículo. Si no
>   hay ninguno, queda «sin costo», nunca en cero, y el promedio no cambia.
> - El costo de cada movimiento queda fijo al registrarse: cambiar después el costo de referencia no reescribe lo
>   registrado.
> - Si el laboratorio prefiere otro método (costo estándar o identificado por lote), debe pedirlo antes de empezar a
>   capturar: el cambio se hace en el sistema antes de la primera captura. Después, cambiarlo alteraría cifras ya
>   registradas.
- **Hoy:**
  - el laboratorio elige el método en Configuración;
  - cada movimiento conserva su costo en los tres métodos;
  - cambiar de método presenta la existencia y los consumos con el método nuevo.
- **Pregunta:** ¿qué método se usa? ¿Se permite cambiarlo una vez que se opera?
- **Recomendación:** promedio ponderado, salvo que existan costos estándar confiables. Una vez cerrado el primer periodo,
  cambiarlo solo con cierre.
- **Bloquea:** el valor por orden con datos reales no es definitivo sin esta decisión.

### D12 · Cierre de periodos (DEC-INV-5 (c))
- **Hoy:** no hay cierre. Ningún movimiento se registra con fecha pasada, pero cambiar de método o, en el futuro, corregir un
  costo cambiaría las cifras de periodos ya informados.
- **Recomendación:** cierre mensual que congele los reportes del periodo, coordinado con Finanzas.
- **Valor a una fecha (C9.07):** desde la fase 13, el saldo por posición a una fecha se consulta en Reportes (y en CSV),
  reconstruido desde el libro. El valor a una fecha depende de esta decisión y de D11:
  - con promedio ponderado, cada movimiento conserva el promedio vigente después de él;
  - con el método estándar, el costo de referencia vigente en una fecha pasada no se conserva como historial propio.
- **Bloquea:** no bloquea. Solo el valor a una fecha y el cierre.
**Decidida por David el 2026-10-30:** opción B — cierre mensual. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

### D13 · A quién se imputan la merma y el remanente de disco (DEC-INV-5 (d))
- **Hoy:** la merma no se carga a ninguna orden; es un gasto general implícito.
- **Opciones:**
  1. Prorratearla entre las unidades de producción que usaron el disco.
  2. Cargarla a la estación.
  3. Dejarla como gasto general.
- **Recomendación:** la 1.
- **Bloquea:** no bloquea. Cambia la rentabilidad por orden.
**Decidida por David el 2026-10-30:** opción B — repartir la merma entre los trabajos que usaron el disco. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.
**Base del reparto (David, 2026-12-16):** «por lo que usó cada uno», es decir, la fracción atribuida de cada trabajo. El remanente
reutilizable no se reparte, solo la merma. **Construida el 2026-12-16 (migración 273):**
- Al cerrar la unidad, la merma se reparte en registros inmutables (`inventory_loss_allocations`). El reparto es acumulado y la suma es exacta.
- Cada parte entra al costo de la orden como cargo «merma_repartida» (Rentabilidad, Reportes, Consumo).
- La merma sigue en «Merma por motivo» con su nota de lo repartido. Sin atribuciones queda como merma de almacén.
- No es retroactiva.

### D14 · Fletes y gastos de importación (DEC-INV-5 (e))
- **Hoy:** no se capitalizan.
- **Recomendación:** solo si son relevantes y constan en un documento.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** opción B — sumar fletes e importación al costo si son relevantes y hay documento. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.
**Cerrada por David el 2026-12-16:** «D14 NO maneja el laboratorio ni fletes ni temas de importación». No se construye
nada; el costo del artículo sigue siendo el de compra (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`, fila del 2026-12-16).

## Grupo 4 · Correcciones y devoluciones (DEC-INV-6)

### D15 · Reversión controlada de recepciones, mermas y traspasos (a) — decidida y construida (2026-10-04 y 2026-10-05)
> **Decidida por David el 2026-10-04:** los errores de captura se pueden corregir después de capturados, por alguien con
> privilegios. Construida en parte en la fase 17 (`ERP-PENDIENTES.md` §11.16) y completada el 2026-10-05 (§11.21, migración 051).
> - Fase 17: recepción general, carga inicial, merma y traspaso.
> - 2026-10-05: la recepción contra OC y los consumos.
>   - La OC baja lo recibido de su línea y vuelve a parcial. La factura no cambia: Finanzas recibe un aviso y la conciliación
>     muestra la diferencia. Si el proveedor cobró de más, eso es D16.
>   - Lo corregido de un consumo deja de ser consumo. Regresa al almacén (directo) o a la custodia del trabajo; si el trabajo
>     ya no lo usará, queda por resolver. El consumo real (D20), los cargos y la unidad abierta cuentan solo lo neto.
> - Lectura aplicada:
>   - se corrige desde el registro original;
>   - por dentro queda un contramovimiento ligado y la captura corregida, con motivo y responsable; nada se borra;
>   - solo se corrige lo que queda: si una parte ya se consumió, se corrige el resto;
>   - el privilegio es el permiso de ajuste (`inventario.ajustar`), que se asigna por rol;
>   - aplica a toda captura de movimientos de Inventarios: recepciones, mermas, traspasos y consumos.
- **Hoy:** un error de captura en una recepción solo se corrige con un ajuste por conteo, que pierde el vínculo con el error.
- **Recomendación:** contramovimiento ligado, con `inventario.ajustar` y solo con saldo suficiente. Si ya hubo consumo, se
  revierte solo lo que queda.
- **Bloquea:** la corrección limpia de errores. Conviene decidirla antes de operar con datos reales (P1 en la auditoría,
  C3.11).

### D16 · Devolución a proveedor (d)
- **Hoy:** no existe.
- **Recomendación:** ligada a la OC y a CxP, solo si el laboratorio devuelve material a proveedores.
- **Bloquea:** no bloquea.
**Decidida por David el 2026-10-30:** respondió «no hay devoluciones a proveedor»; choca con el laboratorio del 2026-11-09 §5; decide David. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.
**Choque resuelto por David el 2026-11-10:** opción A, «sí existen; el proveedor descuenta sobre la factura y el sistema lo registra» (manda el laboratorio del 2026-11-09 §5). Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §4. Por construir: nota de crédito o devolución al proveedor, ligada a la OC y a CxP.
**Forma decidida por David el 2026-12-10:** devolución de material. Almacén registra lote y cantidad que regresan de una OC; salen del inventario y el sistema genera la nota de crédito (cantidad × precio de la OC) que baja el saldo por pagar de la factura de esa OC (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`, 2026-12-10).

**Construida el 2026-12-10 (migración 268):** tablas inmutables `inventory_supplier_returns`, `inventory_supplier_return_voids`, `supplier_credit_notes`, `supplier_credit_note_applications` y `supplier_credit_note_refunds`; comando `devolverMaterialProveedor` (`POST /api/v1/inventario/compras/ordenes/:id/devoluciones`, permiso `inventario.recibir`). Sale del inventario lo devuelto (de un almacén o de cuarentena pendiente, que pasa a «devuelta») y se genera la nota (cantidad × precio de la OC) que se aplica a la factura vigente de la OC; lo que no alcance o sin factura queda «por aplicar» y se aplica al registrar la factura. El saldo de la factura resta las notas en CxP (lista, detalle, pagable, excedente, antigüedad). Ver INV-FR-150. Decisiones de David del 2026-12-11 (A y B) y del 2026-12-12 (persona distinta en el reembolso, saldo liberado y «solo con algo pagado»): (A) una persona con `finanzas.cxp`, distinta de quien registró la devolución, puede anularla completa con motivo obligatorio; el material regresa al lote y almacén de origen, la nota se cancela quitando sus aplicaciones y se avisa a Almacén; si la devolución salió de cuarentena, el regreso reabre una partida nueva «en evaluación» (la original queda «devuelta» como historia). (B) Con la factura ya pagada la nota queda como saldo a favor con el proveedor, visible en CxP, y se aplica sola a la siguiente factura de esa OC; `finanzas.cxp`, una persona distinta de quien registró la devolución, puede marcarla «reembolsada» (fecha, referencia, nota), solo por el total pendiente en ese momento. El estado de la nota se deriva de importes (aplicado y reembolsado), no es un candado: lo que se libera después de un reembolso (al anular la factura donde estaba aplicada) vuelve a ser saldo a favor normal, que se aplica sola a la siguiente factura de esa OC o se reembolsa otra vez (otro registro de reembolso; David, 2026-12-12). Solo se reembolsa lo que a ese proveedor ya se le pagó por esa OC (David, 2026-12-12): sin factura, o con factura sin pagos, la nota espera a la factura y se descuenta de ella (409 `NOTA_SIN_PAGO`; el disparador lo repite: lo reembolsado de las notas de la OC no excede lo pagado a facturas vigentes). El reverso de un pago no «libera» notas: sube el saldo de la factura y las notas pendientes se le aplican. Con cualquier reembolso la devolución ya no se puede anular (`NOTA_REEMBOLSADA`): el dinero ya regresó. El material de una devolución anulada que volvió a cuarentena se puede devolver otra vez al proveedor.

### D21 · Diferencias en la recepción (C3.05)
- **Hoy:**
  - la recepción contra OC registra lo que llega; una OC se cierra con faltante y motivo, y la sobre-recepción respeta la
    tolerancia configurada;
  - la recepción general registra solo lo que entra;
  - desde la fase 13, la recepción general y la OC admiten evidencias (fotos, PDF);
  - no hay registro de lo que la remisión dice y no llegó, ni de lo que llegó dañado.
  - Ejemplo: la remisión dice 10 discos. Llegan 9, y uno de ellos con el empaque roto.
- **Problema:** cada diferencia tiene efectos que nadie ha definido:
  - lo dañado, ¿entra al inventario (cuarentena y después liberación o baja) o se rechaza en la puerta?
  - lo faltante o rechazado, ¿sigue pendiente en la OC (el proveedor lo repone) o se cierra?
  - ¿cómo se reclama al proveedor (D16) y cómo cambia el costo (D10)?
- **Opciones:**
  1. Solo documental: una línea de diferencia (tipo, cantidad, motivo y evidencia) ligada a la recepción, sin efecto en
     existencias ni en la OC.
  2. Documental con efectos: lo dañado que se acepta entra a CUARENTENA para que Calidad lo evalúe; lo rechazado no entra
     y sigue pendiente en la OC hasta que se reciba o se cierre con motivo.
  3. La 2, ligada a la devolución a proveedor y a la nota de crédito (D16, CxP).
- **Recomendación:** la 2. La 3 cuando se decida D16.
- **Si se aprueba:** una tabla de diferencias por línea de recepción, su comando y su pantalla. Con la 2, la recepción
  enviaría lo dañado aceptado a CUARENTENA.
- **Bloquea:** no bloquea. Mientras tanto, la evidencia se adjunta a la recepción o a la OC.
**Decidida por David el 2026-10-30:** opción B — diferencias con efectos (dañado aceptado a cuarentena; rechazado queda pendiente). Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

**Construida el 2026-12-10 (migración 267):** tabla inmutable `inventory_receipt_differences`; `recibirOrdenCompra` acepta por línea `damaged_accepted` (entra a cuarentena con su evaluación de Calidad y cuenta como recibido), `rejected` y `missing` (no entran, siguen pendientes), cada uno con motivo obligatorio. Sin almacén de cuarentena activo: 409 `ALMACEN_CUARENTENA_PENDIENTE`. El detalle de la OC muestra «Diferencias al recibir». Ver INV-FR-149. La reposición o la nota de crédito del rechazado esperan D16.

### D19 · ¿El sobrante devuelto desde producción pasa por los criterios de reutilización?
- **Hoy:** hay dos vías para devolver lo entregado a un trabajo.
  - La resolución en «Material entregado» crea una devolución. Almacén la recibe con medición y aplica el criterio del
    material: sin criterio, o si el criterio lo exige, entra a cuarentena para que la evalúe Calidad.
  - La devolución por UP (Movimientos) entra directamente al almacén que elija Almacén. Si elige CUARENTENA, queda en
    evaluación; si elige otro almacén, queda disponible.
  - Ejemplo: sobra 1 disco sellado de un trabajo. Por la segunda vía vuelve disponible al instante.
- **Problema:** la política aprobada (INV-10 y la autorización del 2026-10-04) fija los criterios para el material de
  trabajos corregidos o retirados. Para el sobrante de un trabajo normal no dice nada, y las dos vías tienen controles
  distintos.
- **Opciones:**
  1. Mantener la elección de Almacén (hoy).
  2. Aplicar a la devolución por UP el criterio configurado: si el criterio exige evaluación, cuarentena obligatoria; sin
     criterio, decide Almacén.
  3. Igualarla a la recepción de devoluciones: sin criterio, también cuarentena.
- **Recomendación:** la 2. Respeta los criterios cuando existen sin obligar a Calidad a evaluar cada disco sellado mientras no
  haya criterios reales.
- **Si se aprueba:** la devolución por UP consultaría el criterio del material y rechazaría un destino que no sea cuarentena
  cuando el criterio lo exija.
- **Bloquea:** no bloquea. Hoy todavía no hay criterios configurados.
**Decidida por David el 2026-10-30:** opción A — elige Almacén el destino del sobrante, como hoy. Ver `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3.

## Grupo 5 · Datos de arranque

### D17 · Carga inicial de inventario (DEC-INV-9) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** importación CSV validada, con el costo explícito o «desconocido» (nunca cero) y ligada
> a su documento de origen cuando exista. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16).
- **Hoy:** solo existe la recepción general, una por una.
- **Opciones:**
  1. Importación CSV validada, con costo explícito o «desconocido», nunca cero.
  2. Captura por recepción general.
  3. Un conteo inicial.
- **Recomendación:** la 1, con el documento de origen cuando exista.
- **Bloquea:** **operar con datos reales.**

### D18 · Artículos sin caducidad (INV-02, que reabre 016) — decidida y construida (2026-10-04)
> **Decidida por David el 2026-10-04:** «no caduca» explícito por categoría configurada, distinto de «sin dato». Las
> categorías que caducan siguen exigiendo fecha. Construida en la fase 17 (`ERP-PENDIENTES.md` §11.16). Los números de serie (INV-02) no se decidieron:
> solo harían falta si hay obligación de trazabilidad.
- **Hoy:**
  - todo lote exige caducidad (016, aprobada);
  - un lote sin ella no es elegible;
  - desde esta fase, la evaluación lo trata como «información insuficiente».
  - Herramientas y otros insumos que no caducan no tienen cómo registrarse.
- **Opciones:**
  1. Mantener la regla.
  2. Marcar «no caduca» explícitamente por categoría configurada. Sería distinto de «sin dato».
- **Recomendación:** la 2.
- **Bloquea:** **operar** con artículos que no caducan.

## Grupo 6 · Alcance y extensiones

### D24 · Cerrada por decisión (2026-10-04)
- David decidió que el laboratorio nunca custodia material de clientes. No queda nada que decidir ni construir: la propuesta
  que había aquí se retiró y el número no se reutiliza (`ERP-PENDIENTES.md` §11.14).

- **DEC-INV-10 · Material que no es del laboratorio:** no aplica (decisiones de David del 2026-10-04).
  - El laboratorio nunca custodia material de clientes, y no hay consignación de proveedores ni fresado externo.
  - C2.08, C2.09, C4.07, C6.02 y C14.09 pasan a «No aplica».
- **DEC-INV-11 · Extensiones:**
  - atributos técnicos;
  - compatibilidad material–máquina;
  - vida útil tras la apertura;
  - ubicaciones con saldo;
  - multisede y tránsito;
  - básculas;
  - herramientas.
  - Recomendación: solo atributos técnicos y vida útil tras la apertura. Sin básculas integradas, las mediciones externas se
    capturan a mano (esta fase).
  - No bloquea.
- **Ya registradas en `ERP-DECISIONES-PENDIENTES.md` §4.6:**
  - INV-03: el técnico que cierra una unidad con merma;
  - INV-04 y E-13: aviso externo de recall;
  - INV-05 a INV-09: envío de la OC, ventanas, calendario de conteos, SKU crítico y valores;
  - E-09: escáner;
  - E-15: refacciones de mantenimiento.
  - Ninguna bloquea el código.


## Respuestas del laboratorio del 2026-11-09 (compras)

El documento [`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`](../../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md)
(§5, mapa en §9.3) **prevalece** sobre este. Lo que cambia aquí:

- **D6:** las aprobaciones de compra son solo de los dos directores, sin suplentes. Falta crear esos roles (N5).
- **D16 y D21:** el proveedor hace el descuento sobre la factura cuando hay devolución o reposición. Hace falta la nota de
  crédito o devolución al proveedor, que hoy no existe (`supplier_invoices.amount > 0`).
- **D22:** cada proveedor lleva un segmento (de un día para otro, más de un día, retrasos recurrentes) y sus días
  habituales (`lead_time_days`), y hay alarma cuando un pedido rebasa esos días. Datos en el Excel COM-01.
- **D24 y DEC-INV-10:** nada se hace en otro taller. Queda por decidir si el mantenimiento externo de equipos se oculta (N6).
- **Nuevo:** compras de emergencia (COM-02), compras ordinarias del director 1 y extraordinarias de la asistente de
  dirección (COM-03), confirmación y factura previa del proveedor por WhatsApp, precio con fecha de inicio, y compras que
  no son de producción, como el mobiliario (N7).

## Fuera de Inventarios

Rutas y Logística, y los demás módulos, se mantienen en sus secciones de `ERP-DECISIONES-PENDIENTES.md` y no se tocaron en esta
fase.
