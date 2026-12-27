import { queryOptions } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'
import { granularityOf, type ReportFilters } from './filters'
import { comparable } from './recorded'
import type { Metric } from './metrics'

export type Breakdown = components['schemas']['Breakdown']
export type BreakdownItem = components['schemas']['BreakdownItem']
export type BreakdownReport = components['schemas']['BreakdownReport']
export type Heatmap = components['schemas']['Heatmap']
export type HeatmapReport = components['schemas']['HeatmapReport']
export type Cohort = components['schemas']['Cohort']
export type CohortsReport = components['schemas']['CohortsReport']
export type LostReasonsReport = components['schemas']['LostReasonsReport']
export type OverviewReport = components['schemas']['OverviewReport']
export type Overview = components['schemas']['Overview']
export type Funnel = components['schemas']['Funnel']
export type FunnelReport = components['schemas']['FunnelReport']
export type ResponseTime = components['schemas']['ResponseTime']
export type ResponseTimeReport = components['schemas']['ResponseTimeReport']
export type TimeseriesReport = components['schemas']['TimeseriesReport']

// All of them leave out a period before that was only partly recorded, see recorded.ts.
// The keys start with leads, so a changed lead also refreshes the reports.
export const overviewQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'overview', filters],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/overview', {
            params: { query: { ...filters, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const funnelQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'funnel', filters],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/funnel', {
            params: { query: { ...filters, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const lostReasonsQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'lost-reasons', filters],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/api/v1/analytics/lost-reasons', {
          params: { query: { ...filters } },
          signal,
        }),
      ),
  })

export const breakdownQuery = (api: Api, filters: ReportFilters, by: 'source' | 'partner') =>
  queryOptions({
    queryKey: ['leads', 'breakdown', filters, by],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/breakdown', {
            params: { query: { ...filters, by, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const responseTimeQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'response-time', filters],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/response-time', {
            params: { query: { ...filters, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const cohortsQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'cohorts', filters],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/cohorts', {
            params: { query: { ...filters, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const heatmapQuery = (api: Api, filters: ReportFilters) =>
  queryOptions({
    queryKey: ['leads', 'heatmap', filters],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/heatmap', {
            params: { query: { ...filters, compare: 'previous' } },
            signal,
          }),
        ),
      ),
  })

export const timeseriesQuery = (api: Api, filters: ReportFilters, metric: Metric) =>
  queryOptions({
    queryKey: ['leads', 'timeseries', filters, metric],
    queryFn: async ({ signal }) =>
      comparable(
        unwrap(
          await api.GET('/api/v1/analytics/timeseries', {
            params: {
              query: {
                ...filters,
                metric,
                granularity: granularityOf(filters),
                compare: 'previous',
              },
            },
            signal,
          }),
        ),
      ),
  })
