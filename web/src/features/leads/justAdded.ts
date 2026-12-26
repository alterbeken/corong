// Goes along with the address from the form to the page of the new lead.
export const justAdded = { added: true }

export const isJustAdded = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'added' in state && state.added === true
