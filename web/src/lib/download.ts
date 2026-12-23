// Saves a blob under a name, the way a link with a download attribute does.
export function saveAs(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  // The browser has to start reading before the URL goes away.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 10_000)
}
