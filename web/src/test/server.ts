import { setupServer } from 'msw/node'

export const apiUrl = (path: string) => `${window.location.origin}${path}`

export const server = setupServer()
