const steps = [1, 2, 2.5, 5, 10]

// Round numbers from 0 to just above the highest value, about four steps.
export function axisTicks(highest: number, whole = false): number[] {
  if (highest <= 0) return [0, 1]
  const rough = highest / 4
  const size = 10 ** Math.floor(Math.log10(rough))
  let step = (steps.find((one) => one * size >= rough) ?? 10) * size
  if (whole) step = Math.max(1, Math.ceil(step))
  const count = Math.ceil(highest / step - 1e-9)
  // Rounded, because 3 * 0.1 is not quite 0.3.
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)))
}
