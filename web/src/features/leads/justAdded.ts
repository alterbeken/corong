// Goes along with the address from the form to the page of the new lead.
export const justAdded = { added: true }

export const isJustAdded = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'added' in state && state.added === true

// Goes along from the page of a lead that was deleted to the list.
export const justDeleted = (name: string) => ({ deleted: name })

export const deletedName = (state: unknown): string | undefined =>
  typeof state === 'object' &&
  state !== null &&
  'deleted' in state &&
  typeof state.deleted === 'string'
    ? state.deleted
    : undefined
