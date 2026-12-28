import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { meQuery } from '../../app/queries'
import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { t } from '../../lib/i18n'

// Turns on the storage of phone numbers next to the field for one. Later is too late: a number
// that was not kept does not come back. It takes a click, because these are other people's numbers.
export function StorePhones({ api }: { api: Api }) {
  const { organization } = useMe()
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const done = useRef<HTMLParagraphElement>(null)
  const store = useMutation({
    mutationFn: async () =>
      unwrap(await api.PATCH('/api/v1/org', { headers, body: { store_contact_phones: true } })),
    // Only the profile, so that what was typed into the form stays.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: meQuery(api).queryKey }),
  })
  const isStored = organization.store_contact_phones
  // The button that had the focus is gone.
  useEffect(() => {
    if (store.isSuccess && document.activeElement === document.body) done.current?.focus()
  }, [store.isSuccess, isStored])

  if (store.isSuccess) {
    return (
      <p ref={done} tabIndex={-1} role="status" className="text-label font-semibold">
        {t('newLead.phonesOn')}
      </p>
    )
  }
  if (isStored) return null
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button
        variant="secondary"
        busy={store.isPending}
        onClick={() => {
          store.mutate()
        }}
      >
        {t(store.isPending ? 'action.saving' : 'newLead.storePhones')}
      </Button>
      <p className="text-label text-redup">{t('newLead.storePhonesWhy')}</p>
      {store.error !== null && (
        <p role="alert" className="text-label text-buruk">
          {failureMessage(store.error)}
        </p>
      )}
    </div>
  )
}
