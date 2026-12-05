import { Button } from '@/components/ui/button';

// Presentación de valores de las consultas de cuarentena. Todo se renderiza como TEXTO (JSX escapa);
// nunca como HTML. Se distinguen explícitamente: valor, sin valor (null del contrato), valor
// inválido y fuera de contrato. Un null nunca se muestra como cero.
export function Valor({ value, field, invalid = [], ooc = [], empty = 'Sin valor' }) {
  if (field && ooc.includes(field)) return <span data-value-state="fuera_de_contrato" className="font-medium text-amber-800">Fuera de contrato</span>;
  if (field && invalid.includes(field)) return <span data-value-state="invalido" className="font-medium text-red-700">Valor inválido</span>;
  if (value === null || value === undefined) return <span data-value-state="nulo" className="text-muted-foreground">{empty}</span>;
  return <span data-value-state="valor">{String(value)}</span>;
}
const fechaHora = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const legible = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : fechaHora.format(d); };
export const Instante = ({ value, empty = 'Sin valor' }) => (value ? <span data-value-state="valor"><time dateTime={value} title={value}>{legible(value)}</time></span> : <Valor value={null} empty={empty} />);
export const ErrorProyectado = ({ error }) => (error ? <span title={`Código técnico: ${error.code}`}>{error.message}</span> : <Valor value={null} empty="Sin error registrado" />);
export const Naturaleza = ({ children }) => <p className="text-xs uppercase tracking-wide text-muted-foreground">{children}</p>;

// Tabla paginada de una sección. La consulta es bajo demanda: nada se descarga hasta que el
// usuario la pide, y solo página a página.
export function SeccionPaginada({ titulo, naturaleza, paginator, paginatorName, headerToken, consultar, vacio, columnas, fila, onRetry }) {
  const p = paginator;
  const stale = headerToken ? p.tokens.some((t) => t !== headerToken) : false;
  return <section aria-label={titulo} className="cuarentena-seccion">
    <h3 className="font-semibold">{titulo}</h3>
    <Naturaleza>{naturaleza}</Naturaleza>
    {!p.loaded && !p.loading && !p.error && <Button variant="outline" onClick={p.load}>{consultar}</Button>}
    {p.loading === 'first' && <p role="status">Consultando…</p>}
    {p.page?.evaluated_at && <p className="cuarentena-nota">Consultada: <Instante value={p.page.evaluated_at} /></p>}
    {stale && <p role="alert" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm">Estas páginas se leyeron en otro estado del evento; actualiza el evento.</p>}
    {p.error && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 p-2 text-sm text-red-700">
      <span>{p.error}</span><Button variant="outline" onClick={onRetry ?? (p.loaded ? p.more : p.load)}>Reintentar</Button>
    </div>}
    {p.loaded && (p.items.length === 0 ? <p className="cuarentena-vacio">{vacio}</p> : <div className="cuarentena-tabla"><table>
      <thead><tr>{columnas.map((c) => <th key={c} scope="col" className="text-left">{c}</th>)}</tr></thead>
      <tbody>{p.items.map(fila)}</tbody>
    </table></div>)}
    {p.loaded && p.next && <Button variant="outline" data-paginator={paginatorName} disabled={p.loading === 'more'} aria-busy={p.loading === 'more'} onClick={p.more}>
      {p.loading === 'more' ? 'Cargando…' : `Cargar más · ${titulo}`}
    </Button>}
    {p.loaded && !p.next && p.items.length > 0 && <p className="text-xs text-muted-foreground">Fin de la sección.</p>}
  </section>;
}
