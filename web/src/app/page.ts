import type { ReactElement } from 'react'

export class PageCodeError extends Error {
  constructor(options: ErrorOptions) {
    super('The code of this page did not load', options)
  }
}

// Every page is a file of its own, loaded when it is first opened.
export const page = (load: () => Promise<ReactElement>) => async () => {
  try {
    return { element: await load() }
  } catch (error) {
    throw new PageCodeError({ cause: error })
  }
}
