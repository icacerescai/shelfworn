// Request the shelf in the same page turn that verifies it can accept the request.
/** @param {any} cds @param {{ open: boolean } | null} panel @param {number} volumes */
export function startComics(cds, panel, volumes) {
  if (!cds || !panel || panel.open || cds.state.then || cds.comics?.state().volumes !== volumes) return false
  cds.showCollection('comics')
  return true
}
