import { expect, test as base } from '@playwright/test'

// What Chromium writes to the console with every violation.
export const policyComplaint = 'Content Security Policy'

// Every page has to come with a Content-Security-Policy, and none may break it.
// The dev server sends none, so these tests need the production build: make e2e.
export const test = base.extend<{ policy: undefined }>({
  policy: [
    async ({ context }, use) => {
      const broken: string[] = []
      // The console says nothing about eval, there is only an event.
      await context.addInitScript((complaint) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(`${complaint}: ${event.effectiveDirective} refused ${event.blockedURI}`)
        })
      }, policyComplaint)
      context.on('console', (message) => {
        if (message.text().includes(policyComplaint)) broken.push(message.text())
      })
      context.on('response', (response) => {
        const isPage = response.request().resourceType() === 'document'
        if (isPage && response.headers()['content-security-policy'] === undefined) {
          broken.push(`${response.url()} came without a Content Security Policy`)
        }
      })
      await use(undefined)
      expect(broken).toEqual([])
    },
    { auto: true },
  ],
})
