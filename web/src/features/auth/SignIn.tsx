import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { useLocation } from 'react-router'
import * as z from 'zod'

import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { PasswordField } from '../../components/PasswordField'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import { ApiError } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import type { Session } from '../../lib/api/session'
import { demoAccount, registrationClosed } from '../../lib/deployment'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { AuthLayout } from './AuthLayout'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { WakingNotice } from './WakingNotice'

// Only what is missing. Whether the rest is right is for the API to say.
const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') }),
  password: z.string().min(1, { error: () => t('field.required') }),
})

type Credentials = z.infer<typeof schema>

export function SignIn({ session }: { session: Session }) {
  const { search } = useLocation()
  const { register, handleSubmit, setError, clearErrors, setFocus, formState } =
    useForm<Credentials>({
      resolver: zodResolver(schema),
      defaultValues: { email: '', password: '' },
    })
  const { errors, isSubmitting, isSubmitSuccessful } = formState
  // After a success the router still has to load the next page.
  const busy = isSubmitting || isSubmitSuccessful
  const account = demoAccount()
  const demo = useMutation({
    mutationFn: (credentials: Credentials) => session.signIn(credentials),
  })
  const demoBusy = demo.isPending || demo.isSuccess

  const state = session.current()
  const expired = state.status === 'signedOut' && state.reason === 'expired'

  async function submit(credentials: Credentials) {
    demo.reset()
    try {
      await session.signIn(credentials)
    } catch (error) {
      if (showFieldErrors(error, ['email', 'password'], setError)) return
      const status = error instanceof ApiError ? error.status : undefined
      let message = failureMessage(error)
      if (status === 401) message = t('signIn.wrong')
      if (status === 403) message = t('signIn.noOrganization')
      setError('root.server', { message })
      if (status === 401) setFocus('password')
    }
  }

  return (
    <AuthLayout title={t('signIn.title')}>
      {expired && errors.root?.server === undefined && <Notice>{t('signIn.expired')}</Notice>}
      <WakingNotice session={session} busy={busy || demoBusy} />
      {account !== undefined && (
        <div className="flex flex-col items-start gap-3 rounded-unsur bg-info p-4 sm:px-5">
          <p className="max-w-prose">{t('signIn.demoAbout')}</p>
          {demo.error !== null && (
            <Notice tone="error">
              {demo.error instanceof ApiError && [401, 403].includes(demo.error.status)
                ? t('signIn.demoRefused')
                : failureMessage(demo.error)}
            </Notice>
          )}
          <Button
            busy={demoBusy}
            disabled={busy}
            onClick={() => {
              clearErrors()
              demo.mutate(account)
            }}
          >
            {t(demoBusy ? 'signIn.busy' : 'signIn.demo')}
          </Button>
        </div>
      )}
      <form
        // Keeps the password out of the address if the page ever submits by itself.
        method="post"
        noValidate
        onSubmit={(event) => void handleSubmit(submit)(event)}
        className="flex flex-col gap-5"
      >
        {errors.root?.server !== undefined && (
          <Notice tone="error">{errors.root.server.message}</Notice>
        )}
        <TextField
          label={t('field.email')}
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label={t('field.password')}
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div>
          <Button
            type="submit"
            // Most people at a demo have no account, so there it is the second choice.
            variant={account === undefined ? 'primary' : 'secondary'}
            busy={busy}
            disabled={demoBusy}
          >
            {busy ? t('signIn.busy') : t('signIn.submit')}
          </Button>
        </div>
      </form>
      {!registrationClosed() && (
        <p>
          {t('signIn.noAccount')}{' '}
          <TextLink inline to={{ pathname: '/daftar', search }}>
            {t('signIn.register')}
          </TextLink>
        </p>
      )}
    </AuthLayout>
  )
}
