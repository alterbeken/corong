import { render } from '@testing-library/react'
import { expect, it } from 'vitest'

import { Change } from './Change'

it('says in words whether the change is good, not only in color', () => {
  const { container, rerender } = render(<Change value="+9 lambat" direction="worse" />)
  expect(container).toHaveTextContent('+9 lambat memburuk')

  rerender(<Change value="+11,2%" direction="better" />)
  expect(container).toHaveTextContent('+11,2% membaik')

  rerender(<Change value="0,0%" direction="same" />)
  expect(container).toHaveTextContent(/^0,0%$/)

  rerender(<Change value={'\u22124,4 poin'} />)
  expect(container).toHaveTextContent(/^\u22124,4 poin$/)
  expect(container.querySelector('[class]')).toBeNull()
})
