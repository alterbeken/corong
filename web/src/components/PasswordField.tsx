import { useState, type ComponentProps } from 'react'

import { t } from '../lib/i18n'
import { TextField } from './TextField'

// A password typed blind on a phone is easy to get wrong, so it can be shown.
export function PasswordField(props: Omit<ComponentProps<typeof TextField>, 'type'>) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="flex flex-col gap-2">
      <TextField {...props} type={visible ? 'text' : 'password'} spellCheck={false} />
      <label className="flex min-h-6 max-md:min-h-11 w-fit cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={visible}
          onChange={(event) => {
            setVisible(event.target.checked)
          }}
          className="size-4.5 accent-aksen"
        />
        {t('password.show')}
      </label>
    </div>
  )
}
