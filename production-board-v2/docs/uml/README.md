# Diseño de los módulos del ERP en UML

Un documento por módulo con los diagramas UML de su diseño. Los diagramas están en **Mermaid** dentro de Markdown,
de modo que GitHub los dibuja sin herramientas extra y viven junto al código que describen.

Estos documentos describen el código de `dev` en la fecha de cada archivo; no crean reglas ni deciden nada. Si un
diagrama y el código no coinciden, manda el código y el diagrama se corrige. Las reglas de construcción siguen en
`../ERP-GUIA-MODULOS.md` y la arquitectura general en `../ERP-DISENO.md`.

## Índice

| # | Módulo | Documento | Código principal |
|---|---|---|---|
| 00 | Plataforma (núcleo transversal) | [00-plataforma.md](00-plataforma.md) | `apps/api/src/app.js`, `oidc.js`, `security.js`, `commands.js`, `dispatcher.js` |
| 01 | Captura de orden | [01-captura.md](01-captura.md) | `modulos/captura-*.js`, `dominio/captura-*.js`, `pages/CapturaOrdenPage.jsx` |
| 02 | Órdenes | [02-ordenes.md](02-ordenes.md) | `orders.js`, `modulos/tablero-ordenes.js`, `modulos/correccion-ordenes.js` |
| 03 | Producción y calidad | [03-produccion.md](03-produccion.md) | `modulos/produccion.js`, `tablero-produccion.js`, `calidad.js`, `recetas.js`, `tiempos.js`, `destajo.js`, `escaneo.js` |
| 04 | Inventarios | [04-inventarios.md](04-inventarios.md) | `modulos/inventarios*`, `surtido.js`, `recepcion.js`, `resolutions.js`, `dominio/reservas.js` |
| 05 | Equipos | [05-equipos.md](05-equipos.md) | `modulos/equipos.js` |
| 06 | Logística y rutas | [06-logistica.md](06-logistica.md) | `modulos/logistica*`, `modulos/rutas.js` |
| 07 | Finanzas | [07-finanzas.md](07-finanzas.md) | `modulos/finanzas*.js`, `manual-payment-grants.js` |
| 08 | Dentistas y clientes | [08-dentistas.md](08-dentistas.md) | `modulos/dentistas.js`, `captura-clientes.js`, `clientes-importacion.js`, `dominio/crm.js` |
| 09 | Configuración y cuenta | [09-configuracion.md](09-configuracion.md) | `modulos/configuracion.js`, `catalogos.js`, `ajustes.js`, `cuenta.js`, `avisos.js`, `archivos.js` |
| 10 | Inteligencia de negocios | [10-inteligencia.md](10-inteligencia.md) | `modulos/inteligencia.js`, `dominio/inteligencia*.js` |

Rutas relativas a `production-board-v2/apps/api/src/` salvo que se indique otra.

## Vista de paquetes del sistema

```mermaid
flowchart LR
  subgraph Navegador["«subsystem» Portal web (React + Vite)"]
    UI[DashboardPage y páginas de módulo]
  end
  subgraph API["«subsystem» API Fastify (monolito modular)"]
    NUC["«package» Plataforma<br/>OIDC · CSRF · commandRoute · permisos"]
    CAP["«package» Captura"]
    ORD["«package» Órdenes"]
    PRO["«package» Producción"]
    INV["«package» Inventarios"]
    EQU["«package» Equipos"]
    LOG["«package» Logística"]
    FIN["«package» Finanzas"]
    DEN["«package» Dentistas"]
    CFG["«package» Configuración"]
    BI["«package» Inteligencia"]
  end
  DB[("«database» PostgreSQL")]
  IDP["«external» Keycloak (OIDC)"]
  S3["«external» Almacén de archivos (disco o S3)"]
  UI -->|/api| NUC
  NUC --> CAP & ORD & PRO & INV & EQU & LOG & FIN & DEN & CFG & BI
  CAP --> ORD
  ORD --> PRO
  PRO --> INV
  ORD --> FIN
  LOG --> ORD
  BI -.lee.-> ORD & PRO & INV & FIN
  API --> DB
  NUC --> IDP
  CFG --> S3
```

La dirección de las flechas es «usa» o «depende de». El detalle de cada dependencia está en el documento del módulo.

## Convenciones de los diagramas

Cada documento de módulo sigue este orden. Una sección se omite solo si el módulo no tiene ese aspecto, y se dice.

1. **Propósito y alcance**: qué resuelve el módulo y qué no, en tres a seis líneas.
2. **Casos de uso**: actores (roles del ERP) y sus casos. Mermaid no tiene diagrama de casos de uso; se usa
   `flowchart LR` con actores como nodos `([Rol])` y casos como `(Caso)`.
3. **Componentes**: rutas (`modulos/`), reglas (`dominio/`), funciones de base y páginas del portal. Mermaid no tiene
   diagrama de componentes; se usa `flowchart` con estereotipos «route», «domain», «db function», «page».
4. **Modelo de datos** (`classDiagram`): tablas como clases con sus campos clave, multiplicidades en las relaciones y
   el estereotipo `<<appendOnly>>` en históricos. Se omiten `laboratory_id` y las columnas de auditoría salvo que
   expliquen algo; todas las claves son compuestas `(laboratory_id, id)`.
5. **Estados** (`stateDiagram-v2`): ciclo de vida de las entidades con transiciones declaradas; cada transición lleva
   el comando o evento que la provoca.
6. **Secuencias** (`sequenceDiagram`): uno a tres flujos principales, del portal a la base, con códigos de rechazo
   relevantes (401, 403, 409 `REVISION_CAMBIO`, 409 `CONFIGURACION_PENDIENTE`…).
7. **Decisiones y pendientes**: reglas que el diagrama refleja con su fuente (migración, decisión fechada) y lo que
   sigue sin decidir. Nada se inventa: lo que no está en el código o en una decisión registrada se marca pendiente.
8. **Fuentes**: archivos y migraciones leídos para el documento.

Patrones comunes que no se repiten en cada módulo (ver [00-plataforma.md](00-plataforma.md)): sesión OIDC con cookie,
CSRF, `Idempotency-Key`, doble autorización en `commandRoute`, lecturas `REPEATABLE READ READ ONLY`, revisión
optimista y configuración versionada.

## Mantenimiento

- Un cambio de código que altere tablas, estados, rutas o flujos de un módulo actualiza su documento en el mismo PR.
- Los diagramas se comprueban con Mermaid CLI antes de subirlos (`npx -p @mermaid-js/mermaid-cli mmdc -i archivo.md -o
  /tmp/salida.md`, fuera del repositorio); GitHub los dibuja en la vista del archivo.
- Trampas de sintaxis vistas: en `classDiagram` el estereotipo no admite guiones (`<<appendOnly>>`, no
  `<<append-only>>`); en `sequenceDiagram` el punto y coma corta el mensaje; en `stateDiagram-v2` los identificadores
  van sin espacios ni guiones (`state "en revisión" as en_revision`).
