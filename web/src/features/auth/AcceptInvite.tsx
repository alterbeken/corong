import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useLoaderData, useLocation, useNavigate } from 'react-router'
import * as z from 'zod'

import type { ShellData } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { PasswordField } from '../../components/PasswordField'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import { ApiError } from '../../lib/api/errors'
import { failureMessage, signOutFailure } from '../../lib/api/failureMessage'
import type { Session } from '../../lib/api/session'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import { AuthLayout } from './AuthLayout'

type Accept = (answer: { display_name?: string; password?: string }) => Promise<void>

interface FormProps {
  accept: Accept
  // Why this form is here instead of the other one, if the person did not choose it.
  reason?: string
  // It took the place of something that had the focus.
  takeFocus: boolean
  onOther: (reason?: string) => void
}

const isRefusal = (error: unknown, status: number) =>
  error instanceof ApiError && error.status === status

const newAccountSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') }),
  // Counted in characters, as the API does. length would count an emoji twice.
  password: z
    .string()
    .min(1, { error: () => t('field.required') })
    .refine((value) => Array.from(value).length >= 10, {
      error: () => t('field.passwordTooShort'),
    }),
})

function NewAccount({ accept, reason, takeFocus, onOther }: FormProps) {
  const { register, handleSubmit, setError, setFocus, formState } = useForm<
    z.infer<typeof newAccountSchema>
  >({
    resolver: zodResolver(newAccountSchema),
    defaultValues: { display_name: '', password: '' },
  })
  const { errors, isSubmitting, isSubmitSuccessful } = formState
  const busy = isSubmitting || isSubmitSuccessful
  useEffect(() => {
    if (takeFocus) setFocus('display_name')
  }, [takeFocus, setFocus])

  async function submit(answer: z.infer<typeof newAccountSchema>) {
    try {
      await accept(answer)
    } catch (error) {
      if (showFieldErrors(error, ['display_name', 'password'], setError)) return
      if (isRefusal(error, 409)) onOther(t('invite.accountFound'))
      else setError('root.server', { message: failureMessage(error) })
    }
  }

  return (
    <>
      {reason === undefined ? <p>{t('invite.newAccount')}</p> : <Notice>{reason}</Notice>}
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
          label={t('field.displayName')}
          autoComplete="name"
          error={errors.display_name?.message}
          {...register('display_name')}
        />
        <PasswordField
          label={t('field.password')}
          autoComplete="new-password"
          hint={t('register.passwordHint')}
          error={errors.password?.message}
          {...register('password')}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" busy={busy}>
            {t(busy ? 'invite.joining' : 'invite.create')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              onOther()
            }}
          >
            {t('invite.haveAccount')}
          </Button>
        </div>
      </form>
    </>
  )
}

const passwordSchema = z.object({
  password: z.string().min(1, { error: () => t('field.required') }),
})

function ExistingAccount({ accept, reason, takeFocus, onOther }: FormProps) {
  const { register, handleSubmit, setError, setFocus, formState } = useForm<
    z.infer<typeof passwordSchema>
  >({
    resolver: zodResolver(passwordSchema),
    defaultValues: { password: '' },
  })
  const { errors, isSubmitting, isSubmitSuccessful } = formState
  const busy = isSubmitting || isSubmitSuccessful
  useEffect(() => {
    if (takeFocus) setFocus('password')
  }, [takeFocus, setFocus])

  async function submit(answer: z.infer<typeof passwordSchema>) {
    try {
      await accept(answer)
    } catch (error) {
      if (isRefusal(error, 401)) {
        setError('password', { message: t('invite.wrongPassword') }, { shouldFocus: true })
        return
      }
      if (
        error instanceof ApiError &&
        error.fields.some(({ field, code }) => field === 'display_name' && code === 'required')
      ) {
        onOther(t('invite.accountMissing'))
        return
      }
      if (showFieldErrors(error, ['password'], setError)) return
      setError('root.server', { message: failureMessage(error) })
    }
  }

  return (
    <>
      {reason === undefined ? <p>{t('invite.existingAccount')}</p> : <Notice>{reason}</Notice>}
      <form
        method="post"
        noValidate
        onSubmit={(event) => void handleSubmit(submit)(event)}
        className="flex flex-col gap-5"
      >
        {errors.root?.server !== undefined && (
          <Notice tone="error">{errors.root.server.message}</Notice>
        )}
        <PasswordField
          label={t('field.password')}
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" busy={busy}>
            {t(busy ? 'invite.joining' : 'invite.join')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              onOther()
            }}
          >
            {t('invite.noAccount')}
          </Button>
        </div>
      </form>
    </>
  )
}

function SignedOut({ accept, takeFocus }: { accept: Accept; takeFocus: boolean }) {
  const [form, setForm] = useState<{ existing: boolean; reason?: string; takeFocus: boolean }>({
    existing: false,
    takeFocus,
  })
  const Form = form.existing ? ExistingAccount : NewAccount
  return (
    <Form
      accept={accept}
      reason={form.reason}
      takeFocus={form.takeFocus}
      onOther={(reason) => {
        setForm({ existing: !form.existing, reason, takeFocus: true })
      }}
    />
  )
}

interface SignedInProps {
  email: string
  accept: Accept
  onSignOut: () => Promise<void>
}

function SignedIn({ email, accept, onSignOut }: SignedInProps) {
  const join = useMutation({ mutationFn: () => accept({}) })
  const leave = useMutation({ mutationFn: onSignOut })
  const otherEmail = isRefusal(join.error, 403)
  const busy = join.isPending || join.isSuccess
  // The button that was pressed is gone then.
  const signOut = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (otherEmail) signOut.current?.focus()
  }, [otherEmail])

  return (
    <>
      <p className="wrap-anywhere">{t('invite.signedInAs', { email })}</p>
      {join.error !== null && (
        <Notice tone="error">
          {otherEmail ? t('invite.otherEmail') : failureMessage(join.error)}
        </Notice>
      )}
      {leave.error !== null && <Notice tone="error">{signOutFailure(leave.error)}</Notice>}
      <div className="flex flex-wrap gap-3">
        {!otherEmail && (
          <Button
            busy={busy}
            onClick={() => {
              join.mutate()
            }}
          >
            {t(busy ? 'invite.joining' : 'invite.title')}
          </Button>
        )}
        <Button
          ref={signOut}
          variant="secondary"
          busy={leave.isPending}
          disabled={busy}
          onClick={() => {
            leave.mutate()
          }}
        >
          {t(leave.isPending ? 'signOut.busy' : 'invite.signOut')}
        </Button>
      </div>
    </>
  )
}

function DeadEnd({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthLayout title={title} focusTitle>
      <p>{children}</p>
      <p>
        <TextLink to="/">{t('notFound.home')}</TextLink>
      </p>
    </AuthLayout>
  )
}

export function AcceptInvite({ session }: { session: Session }) {
  const data = useLoaderData<ShellData | null>()
  const navigate = useNavigate()
  // Behind the #, because browsers do not send that part to any server.
  const token = useLocation().hash.slice(1)
  const [refused, setRefused] = useState<string>()
  const [signedOutHere, setSignedOutHere] = useState(false)

  if (token === '')
    return <DeadEnd title={t('invite.noToken')}>{t('invite.noTokenAdvice')}</DeadEnd>
  if (refused === token)
    return <DeadEnd title={t('invite.invalid')}>{t('invite.invalidAdvice')}</DeadEnd>

  const accept: Accept = async (answer) => {
    try {
      await session.acceptInvite(token, answer)
    } catch (error) {
      if (isRefusal(error, 404)) setRefused(token)
      throw error
    }
    await navigate('/', { replace: true })
  }

  return (
    <AuthLayout title={t('invite.title')}>
      {data === null ? (
        <SignedOut accept={accept} takeFocus={signedOutHere} />
      ) : (
        <SignedIn
          // Someone else may sign in from another tab.
          key={data.sessionId}
          email={data.me.user.email}
          accept={accept}
          onSignOut={async () => {
            await session.signOut()
            setSignedOutHere(true)
          }}
        />
      )}
    </AuthLayout>
  )
}
