import { useForm } from 'react-hook-form'
import { useLocation } from 'react-router'
import * as z from 'zod'

import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { PasswordField } from '../../components/PasswordField'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import { ApiError } from '../../lib/api/errors'
import { registrationClosed } from '../../lib/deployment'
import { failureMessage } from '../../lib/api/failureMessage'
import type { Session } from '../../lib/api/session'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { AuthLayout } from './AuthLayout'
import { WakingNotice } from './WakingNotice'
import { showFieldErrors } from '../../lib/api/showFieldErrors'

const requiredText = z
  .string()
  .trim()
  .min(1, { error: () => t('field.required') })

// The mistakes people make while typing. The API checks these again, and knows
// the length limits and the list of common passwords.
const schema = z.object({
  organization_name: requiredText,
  display_name: requiredText,
  email: requiredText.pipe(z.email({ error: () => t('field.invalidEmail') })),
  // Counted in characters, as the API does. length would count an emoji twice.
  password: z
    .string()
    .min(1, { error: () => t('field.required') })
    .refine((value) => Array.from(value).length >= 10, {
      error: () => t('field.passwordTooShort'),
    }),
})

type Registration = z.infer<typeof schema>

const names = ['organization_name', 'display_name', 'email', 'password'] as const

export function Register({ session }: { session: Session }) {
  return registrationClosed() ? <Closed session={session} /> : <RegisterForm session={session} />
}

function Closed({ session }: { session: Session }) {
  const { search } = useLocation()
  return (
    <AuthLayout title={t('register.closed')}>
      <WakingNotice session={session} busy={false} />
      <p className="max-w-prose">{t('register.closedAdvice')}</p>
      <p>
        <TextLink to={{ pathname: '/masuk', search }}>{t('register.signIn')}</TextLink>
      </p>
    </AuthLayout>
  )
}

function RegisterForm({ session }: { session: Session }) {
  const { search } = useLocation()
  const { register, handleSubmit, setError, formState } = useForm<Registration>({
    resolver: zodResolver(schema),
    defaultValues: { organization_name: '', display_name: '', email: '', password: '' },
  })
  const { errors, isSubmitting, isSubmitSuccessful } = formState
  // After a success the router still has to load the next page.
  const busy = isSubmitting || isSubmitSuccessful

  async function submit(registration: Registration) {
    try {
      await session.register(registration)
    } catch (error) {
      if (showFieldErrors(error, names, setError)) return
      if (error instanceof ApiError && error.status === 409) {
        setError('email', { message: t('register.emailTaken') }, { shouldFocus: true })
        return
      }
      const closed = error instanceof ApiError && error.status === 403
      setError('root.server', {
        message: closed ? t('register.closedAdvice') : failureMessage(error),
      })
    }
  }

  return (
    <AuthLayout title={t('register.title')}>
      <WakingNotice session={session} busy={busy} />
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
          label={t('field.organizationName')}
          autoComplete="organization"
          error={errors.organization_name?.message}
          {...register('organization_name')}
        />
        <TextField
          label={t('field.displayName')}
          autoComplete="name"
          error={errors.display_name?.message}
          {...register('display_name')}
        />
        <TextField
          label={t('field.email')}
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label={t('field.password')}
          autoComplete="new-password"
          hint={t('register.passwordHint')}
          error={errors.password?.message}
          {...register('password')}
        />
        <div>
          <Button type="submit" busy={busy}>
            {busy ? t('register.busy') : t('register.submit')}
          </Button>
        </div>
      </form>
      <p>
        {t('register.hasAccount')}{' '}
        <TextLink inline to={{ pathname: '/masuk', search }}>
          {t('register.signIn')}
        </TextLink>
      </p>
    </AuthLayout>
  )
}
