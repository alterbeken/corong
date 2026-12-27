export const buttonVariants = {
  primary: 'border-transparent bg-aksen text-kartu not-disabled:hover:bg-aksen/90',
  secondary: 'border-transparent bg-lembut text-aksen not-disabled:hover:bg-aksen/16',
  // For something small that is there many times, such as below every note.
  text: 'border-transparent text-aksen underline underline-offset-2 not-disabled:hover:decoration-2',
  // For what cannot be undone. The label has to say what it does.
  danger: 'border-transparent bg-buruk text-kartu not-disabled:hover:bg-buruk/90',
}

// Shared by buttons and by links that look like one.
export const buttonClass =
  'min-h-10 rounded-unsur border px-4 py-1.5 font-semibold transition-colors max-md:min-h-11'
