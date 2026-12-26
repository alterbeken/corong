interface SourceNameProps {
  name: string
  // From useSourceColor. Without one the square is hollow.
  color: string | undefined
}

// Wherever a source is named in a list. The name says which one it is, the color only
// makes it quick to find again. In a button or link the name takes over its underline.
export function SourceName({ name, color }: SourceNameProps) {
  return (
    <span className="inline-flex max-w-full items-baseline gap-2 [text-decoration:inherit]">
      <span
        aria-hidden="true"
        className={`size-3 shrink-0 rounded-titik ${color === undefined ? 'border border-tepi' : ''}`}
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0 wrap-anywhere [text-decoration:inherit]">{name}</span>
    </span>
  )
}
