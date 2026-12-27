package service

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// Two years, one of them a leap year. It also limits how many buckets a report
// can have.
const maxPeriodDays = 731

// Analytics answers questions about the leads that came in during a period.
// docs/analytics.md says how each number is counted.
type Analytics struct {
	store *repo.Store
	now   func() time.Time
}

func NewAnalytics(store *repo.Store, now func() time.Time) *Analytics {
	return &Analytics{store: store, now: now}
}

// ReportFilter picks the leads. From and To are days in the organization's
// timezone, and both count.
type ReportFilter struct {
	From, To  time.Time
	SourceID  *domain.SourceID
	PartnerID *domain.PartnerID
	// Compare adds the same number of days right before From.
	Compare bool
}

// Report has the same numbers for both periods. Previous is nil unless the
// filter asked for it.
type Report[T any] struct {
	Timezone string
	// FirstLeadAt is when the first lead of the organization came in, whatever the filter.
	FirstLeadAt *time.Time
	Current     Section[T]
	Previous    *Section[T]
}

type Section[T any] struct {
	From, To time.Time
	Numbers  T
}

// window is a filter with everything the queries need to know.
type window struct {
	queries.GetPeriodBoundsRow
	org      domain.OrgID
	from, to time.Time
	// firstDay is the first day of the previous period, or from without one.
	firstDay          time.Time
	sourceID, partner *uuid.UUID
}

func (s *Analytics) open(ctx context.Context, actor domain.Actor, f ReportFilter) (window, error) {
	if err := actor.Require(domain.PermAnalyticsRead); err != nil {
		return window{}, err
	}
	days := int(f.To.Sub(f.From).Hours()/24) + 1
	switch {
	case f.From.Year() < 2000:
		return window{}, domain.Invalid("from", "too_old", "must not be before the year 2000")
	case days < 1:
		return window{}, domain.Invalid("to", "before_from", "must not be before from")
	case days > maxPeriodDays:
		return window{}, domain.Invalid("to", "too_long", fmt.Sprintf("must be at most %d days after from", maxPeriodDays-1))
	}
	w := window{
		org: actor.OrgID, from: f.From, to: f.To, firstDay: f.From,
		sourceID: (*uuid.UUID)(f.SourceID), partner: (*uuid.UUID)(f.PartnerID),
	}
	if f.Compare {
		w.firstDay = f.From.AddDate(0, 0, -days)
	}
	var err error
	w.GetPeriodBoundsRow, err = s.store.GetPeriodBounds(ctx, queries.GetPeriodBoundsParams{
		OrgID: w.org, FirstDay: w.firstDay, FromDate: w.from, ToDate: w.to,
	})
	if err != nil {
		return window{}, fmt.Errorf("get period bounds: %w", err)
	}
	return w, nil
}

// split sorts the rows of a query into the two periods and turns each half into
// the numbers of the report.
func split[Row, T any](w window, rows []Row, isCurrent func(Row) bool, numbers func([]Row) T) Report[T] {
	previous := func(row Row) bool { return !isCurrent(row) }
	report := Report[T]{Timezone: w.Timezone, FirstLeadAt: w.FirstLeadAt, Current: Section[T]{
		From: w.from, To: w.to, Numbers: numbers(slices.DeleteFunc(slices.Clone(rows), previous)),
	}}
	if w.firstDay.Before(w.from) {
		report.Previous = &Section[T]{
			From: w.firstDay, To: w.from.AddDate(0, 0, -1), Numbers: numbers(slices.DeleteFunc(slices.Clone(rows), isCurrent)),
		}
	}
	return report
}

func (s *Analytics) Overview(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[queries.OverviewRow], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[queries.OverviewRow]{}, err
	}
	rows, err := s.store.Overview(ctx, queries.OverviewParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
	})
	if err != nil {
		return Report[queries.OverviewRow]{}, fmt.Errorf("overview: %w", err)
	}
	return split(w, rows, func(r queries.OverviewRow) bool { return r.IsCurrent },
		func(period []queries.OverviewRow) queries.OverviewRow { return period[0] }), nil
}

func (s *Analytics) Funnel(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]queries.FunnelRow], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]queries.FunnelRow]{}, err
	}
	rows, err := s.store.Funnel(ctx, queries.FunnelParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
	})
	if err != nil {
		return Report[[]queries.FunnelRow]{}, fmt.Errorf("funnel: %w", err)
	}
	return split(w, rows, func(r queries.FunnelRow) bool { return r.IsCurrent },
		func(period []queries.FunnelRow) []queries.FunnelRow { return period }), nil
}

// LostReasons says why leads were lost. Previous is never there.
func (s *Analytics) LostReasons(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]queries.LostReasonsRow], error) {
	f.Compare = false
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]queries.LostReasonsRow]{}, err
	}
	rows, err := s.store.LostReasons(ctx, queries.LostReasonsParams{
		OrgID: w.org, ScanFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
	})
	if err != nil {
		return Report[[]queries.LostReasonsRow]{}, fmt.Errorf("lost reasons: %w", err)
	}
	return split(w, rows, func(queries.LostReasonsRow) bool { return true },
		func(period []queries.LostReasonsRow) []queries.LostReasonsRow { return period }), nil
}

// Metric is one number of the overview, followed over time.
type Metric string

const (
	MetricLeads         Metric = "leads"
	MetricContactedRate Metric = "contacted_rate"
	MetricQualifiedRate Metric = "qualified_rate"
	MetricWinRate       Metric = "win_rate"
	MetricRevenue       Metric = "revenue_idr"
	MetricMedianWait    Metric = "median_seconds_to_contact"
)

// Bucket is a day, week or month. Value is nil when there is nothing to divide
// by or to take the median of.
type Bucket struct {
	First, Last time.Time
	Value       *float64
}

// Timeseries takes day, week or month as granularity.
func (s *Analytics) Timeseries(ctx context.Context, actor domain.Actor, f ReportFilter, granularity string, metric Metric) (Report[[]Bucket], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]Bucket]{}, err
	}
	if metric == MetricMedianWait {
		rows, err := s.store.TimeseriesWait(ctx, queries.TimeseriesWaitParams{
			OrgID: w.org, SourceID: w.sourceID, PartnerID: w.partner,
			FirstDay: w.firstDay, FromDate: w.from, ToDate: w.to, Timezone: w.Timezone, Granularity: granularity,
		})
		if err != nil {
			return Report[[]Bucket]{}, fmt.Errorf("timeseries of the time to contact: %w", err)
		}
		return split(w, rows, func(r queries.TimeseriesWaitRow) bool { return r.IsCurrent },
			func(period []queries.TimeseriesWaitRow) []Bucket {
				buckets := make([]Bucket, len(period))
				for i, r := range period {
					buckets[i] = Bucket{First: r.FirstDay, Last: r.LastDay, Value: ifAny(r.Contacted, r.MedianWait)}
				}
				return buckets
			}), nil
	}
	rows, err := s.store.TimeseriesCounts(ctx, queries.TimeseriesCountsParams{
		OrgID: w.org, SourceID: w.sourceID, PartnerID: w.partner,
		FirstDay: w.firstDay, FromDate: w.from, ToDate: w.to, Timezone: w.Timezone, Granularity: granularity,
		WithQualified: metric == MetricQualifiedRate,
	})
	if err != nil {
		return Report[[]Bucket]{}, fmt.Errorf("timeseries: %w", err)
	}
	return split(w, rows, func(r queries.TimeseriesCountsRow) bool { return r.IsCurrent },
		func(period []queries.TimeseriesCountsRow) []Bucket {
			buckets := make([]Bucket, len(period))
			for i, r := range period {
				buckets[i] = Bucket{First: r.FirstDay, Last: r.LastDay, Value: metric.of(r)}
			}
			return buckets
		}), nil
}

func (m Metric) of(r queries.TimeseriesCountsRow) *float64 {
	switch m {
	case MetricContactedRate:
		return domain.Ratio(r.Contacted, r.Leads)
	case MetricQualifiedRate:
		return domain.Ratio(r.Qualified, r.Leads)
	case MetricWinRate:
		return domain.Ratio(r.Won, r.Leads)
	case MetricRevenue:
		return new(float64(r.RevenueIdr))
	}
	return new(float64(r.Leads))
}

// BreakdownItem is one source or partner. ID and Name are nil for the leads
// without a partner.
type BreakdownItem struct {
	ID         *uuid.UUID
	Name       *string
	Leads      int64
	Share      float64
	Contacted  int64
	Won, Lost  int64
	RevenueIDR int64
	// WonWithoutValue are won leads that add nothing to RevenueIDR.
	WonWithoutValue int64
	MedianWait      *float64
}

func (s *Analytics) BySource(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]BreakdownItem], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]BreakdownItem]{}, err
	}
	rows, err := s.store.BreakdownBySource(ctx, queries.BreakdownBySourceParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
	})
	if err != nil {
		return Report[[]BreakdownItem]{}, fmt.Errorf("breakdown by source: %w", err)
	}
	return split(w, rows, func(r queries.BreakdownBySourceRow) bool { return r.IsCurrent },
		func(period []queries.BreakdownBySourceRow) []BreakdownItem {
			items := make([]BreakdownItem, len(period))
			for i, r := range period {
				items[i] = BreakdownItem{
					ID: new(uuid.UUID(r.ID)), Name: &r.Name, Leads: r.Leads, Share: r.Share, Contacted: r.Contacted, Won: r.Won, Lost: r.Lost,
					RevenueIDR: r.RevenueIdr, WonWithoutValue: r.WonWithoutValue, MedianWait: ifAny(r.Contacted, r.MedianWait),
				}
			}
			return items
		}), nil
}

func (s *Analytics) ByPartner(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]BreakdownItem], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]BreakdownItem]{}, err
	}
	rows, err := s.store.BreakdownByPartner(ctx, queries.BreakdownByPartnerParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
	})
	if err != nil {
		return Report[[]BreakdownItem]{}, fmt.Errorf("breakdown by partner: %w", err)
	}
	return split(w, rows, func(r queries.BreakdownByPartnerRow) bool { return r.IsCurrent },
		func(period []queries.BreakdownByPartnerRow) []BreakdownItem {
			items := make([]BreakdownItem, len(period))
			for i, r := range period {
				items[i] = BreakdownItem{
					ID: r.PartnerID, Name: r.Name, Leads: r.Leads, Share: r.Share, Contacted: r.Contacted, Won: r.Won, Lost: r.Lost,
					RevenueIDR: r.RevenueIdr, WonWithoutValue: r.WonWithoutValue, MedianWait: ifAny(r.Contacted, r.MedianWait),
				}
			}
			return items
		}), nil
}

// ifAny drops the median of a group in which nobody was contacted.
func ifAny(contacted int64, seconds float64) *float64 {
	if contacted == 0 {
		return nil
	}
	return &seconds
}

// The seconds at which each bucket of the response times starts. The last one
// has no end.
var responseStarts = []float64{0, 5 * 60, 15 * 60, 60 * 60, 4 * 60 * 60, 24 * 60 * 60}

type ResponseTimes struct {
	Leads, NotContacted int64
	// LostWithoutContact is the part of NotContacted that nobody has to contact any more.
	LostWithoutContact int64
	Median, P90        *float64
	Buckets            []ResponseBucket
}

type ResponseBucket struct {
	FromSeconds int64
	// ToSeconds is nil for the last bucket. The end itself is in the next one.
	ToSeconds        *int64
	Leads, Won, Lost int64
}

func (s *Analytics) ResponseTime(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[ResponseTimes], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[ResponseTimes]{}, err
	}
	rows, err := s.store.ResponseTime(ctx, queries.ResponseTimeParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
		Starts: responseStarts,
	})
	if err != nil {
		return Report[ResponseTimes]{}, fmt.Errorf("response time: %w", err)
	}
	return split(w, rows, func(r queries.ResponseTimeRow) bool { return r.IsCurrent }, responseTimes), nil
}

// responseTimes also fills in the buckets without leads, which the query leaves
// out.
func responseTimes(rows []queries.ResponseTimeRow) ResponseTimes {
	times := ResponseTimes{Buckets: make([]ResponseBucket, len(responseStarts))}
	for i, start := range responseStarts {
		times.Buckets[i].FromSeconds = int64(start)
		if i > 0 {
			times.Buckets[i-1].ToSeconds = new(int64(start))
		}
	}
	for _, r := range rows {
		switch {
		case r.IsTotal:
			times.Leads, times.NotContacted = r.Leads, r.Leads-r.Contacted
			times.Median, times.P90 = ifAny(r.Contacted, r.MedianWait), ifAny(r.Contacted, r.P90Wait)
		case r.Bucket == 0:
			times.LostWithoutContact = r.Lost
		default:
			bucket := &times.Buckets[r.Bucket-1]
			bucket.Leads, bucket.Won, bucket.Lost = r.Leads, r.Won, r.Lost
		}
	}
	return times
}

func (s *Analytics) Heatmap(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]queries.HeatmapRow], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]queries.HeatmapRow]{}, err
	}
	rows, err := s.store.Heatmap(ctx, queries.HeatmapParams{
		OrgID: w.org, ScanFrom: w.ScanFrom, CurrentFrom: w.CurrentFrom, ScanTo: w.ScanTo, SourceID: w.sourceID, PartnerID: w.partner,
		Timezone: w.Timezone,
	})
	if err != nil {
		return Report[[]queries.HeatmapRow]{}, fmt.Errorf("heatmap: %w", err)
	}
	return split(w, rows, func(r queries.HeatmapRow) bool { return r.IsCurrent },
		func(period []queries.HeatmapRow) []queries.HeatmapRow { return period }), nil
}

// Cohort is the leads of one week.
type Cohort struct {
	First, Last                 time.Time
	Leads                       int64
	Within7, Within14, Within30 WonWithin
}

// WonWithin has no share while some leads of the week have not had their days
// yet, because a young week would look worse than it is.
type WonWithin struct {
	Won   int64
	Share *float64
}

func (s *Analytics) Cohorts(ctx context.Context, actor domain.Actor, f ReportFilter) (Report[[]Cohort], error) {
	w, err := s.open(ctx, actor, f)
	if err != nil {
		return Report[[]Cohort]{}, err
	}
	rows, err := s.store.Cohorts(ctx, queries.CohortsParams{
		OrgID: w.org, SourceID: w.sourceID, PartnerID: w.partner,
		FirstDay: w.firstDay, FromDate: w.from, ToDate: w.to, Timezone: w.Timezone,
	})
	if err != nil {
		return Report[[]Cohort]{}, fmt.Errorf("cohorts: %w", err)
	}
	now := s.now()
	within := func(r queries.CohortsRow, days int, won int64) WonWithin {
		result := WonWithin{Won: won}
		if !r.EndsAt.Add(time.Duration(days) * 24 * time.Hour).After(now) {
			result.Share = domain.Ratio(won, r.Leads)
		}
		return result
	}
	return split(w, rows, func(r queries.CohortsRow) bool { return r.IsCurrent },
		func(period []queries.CohortsRow) []Cohort {
			cohorts := make([]Cohort, len(period))
			for i, r := range period {
				cohorts[i] = Cohort{
					First: r.FirstDay, Last: r.LastDay, Leads: r.Leads,
					Within7: within(r, 7, r.Won7d), Within14: within(r, 14, r.Won14d), Within30: within(r, 30, r.Won30d),
				}
			}
			return cohorts
		}), nil
}
