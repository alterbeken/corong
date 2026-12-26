// For a button that takes away the filters, and itself with them. On phones the quarters are
// folded away and only the button for them can take the focus, on wide screens it is the other
// way round. Not the search field: phones would open their keyboard.
export function focusPeriod(bar: HTMLElement | null) {
  for (const name of ['aria-pressed', 'aria-expanded']) {
    bar?.querySelector<HTMLElement>(`[${name}]`)?.focus()
  }
}
