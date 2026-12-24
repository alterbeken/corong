import { queryOptions } from '@tanstack/react-query'

// The chart library is about 115 kB compressed and only one page needs it, so it
// is a file of its own. As a query it has the same loading and failed states as
// the numbers, and a page can start it together with them.
export const lineChartCode = queryOptions({
  queryKey: ['code', 'line-chart'],
  queryFn: async () => ({ LineChart: (await import('./LineChart')).LineChart }),
  staleTime: 'static',
  structuralSharing: false,
})
