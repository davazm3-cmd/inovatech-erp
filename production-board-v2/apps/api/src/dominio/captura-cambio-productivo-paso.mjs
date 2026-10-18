// ORD-02: un contenido nuevo nunca se aplica a un paso que ya se inició, incluso si
// la UP regresó a ese paso. `visitedNodes` reúne las salidas e inicios del libro
// inmutable de eventos; el estado actual cubre un inicio aún sin evento de salida.
export function siguientePasoNoIniciado({nodes, currentNode, startedAt, visitedNodes = [], status}) {
  if (status !== 'en_flujo' || !Number.isInteger(currentNode)) return null;
  const complete = Math.max(0, ...visitedNodes);
  const floor = Math.max(complete, startedAt === null ? currentNode - 1 : currentNode);
  return nodes.filter(n => Number.isInteger(n.ordinal) && n.ordinal > floor && n.ordinal >= currentNode)
    .sort((a, b) => a.ordinal - b.ordinal)[0] ?? null;
}
