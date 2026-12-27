export const contentId = 'isi'

// The title says which page this is. Screen readers read out what gets the focus. Also for
// links that stay on the page and go away with the click.
export function focusTitle() {
  const content = document.getElementById(contentId)
  const title = content?.querySelector('h1')
  if (title) title.tabIndex = -1
  ;(title ?? content)?.focus({ preventScroll: true })
}
