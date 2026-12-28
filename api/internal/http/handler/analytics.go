package handler

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/http/oapi"
	"github.com/alterbeken/corong/api/internal/repo/queries"
	"github.com/alterbeken/corong/api/internal/service"
)

type Analytics struct {
	analytics *service.Analytics
}

func reportFilter(from, to openapi_types.Date, source, partner *uuid.UUID, compare *oapi.Comparison) (service.ReportFilter, error) {
	if compare != nil && !compare.Valid() {
		return service.ReportFilter{}, unknownValue("compare", "previous")
	}
	return service.ReportFilter{
		From: from.Time, To: to.Time, SourceID: (*domain.SourceID)(source), PartnerID: (*domain.PartnerID)(partner),
		Compare: compare != nil,
	}, nil
}

func unknownValue(field string, allowed ...string) error {
	return domain.Invalid(field, "unknown_"+field, "must be "+strings.Join(allowed, " or "))
}

// sections maps both periods of a report with the same function, so they cannot
// come to look different.
func sections[T, B any](r service.Report[T], body func(from, to openapi_types.Date, numbers T) B) (current B, previous *B) {
	of := func(s service.Section[T]) B { return body(date(s.From), date(s.To), s.Numbers) }
	if r.Previous != nil {
		previous = new(of(*r.Previous))
	}
	return of(r.Current), previous
}

func (h Analytics) GetOverview(ctx context.Context, req oapi.GetOverviewRequestObject) (oapi.GetOverviewResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	report, err := h.analytics.Overview(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, overviewBody)
	return oapi.GetOverview200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func overviewBody(from, to openapi_types.Date, n queries.OverviewRow) oapi.Overview {
	return oapi.Overview{
		From: from, To: to, Leads: n.Leads, Contacted: n.Contacted, Qualified: n.Qualified, Won: n.Won, Lost: n.Lost,
		ContactedRate: domain.Ratio(n.Contacted, n.Leads), QualifiedRate: domain.Ratio(n.Qualified, n.Leads),
		WinRate: domain.Ratio(n.Won, n.Leads), ClosedWinRate: domain.Ratio(n.Won, n.Won+n.Lost),
		RevenueIdr: n.RevenueIdr, WonWithoutValue: n.WonWithoutValue, MedianSecondsToContact: n.MedianWait,
		WonInPeriod: &oapi.WonInPeriod{Leads: n.ClosedLeads, RevenueIdr: n.ClosedRevenueIdr, WithoutValue: n.ClosedWithoutValue},
	}
}

func (h Analytics) GetLostReasons(ctx context.Context, req oapi.GetLostReasonsRequestObject) (oapi.GetLostReasonsResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, nil)
	if err != nil {
		return nil, err
	}
	report, err := h.analytics.LostReasons(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	body := oapi.GetLostReasons200JSONResponse{
		Timezone: report.Timezone, From: date(report.Current.From), To: date(report.Current.To), Reasons: []oapi.LostReasonCount{},
	}
	for _, r := range report.Current.Numbers {
		body.Lost += r.Leads
		body.Reasons = append(body.Reasons, oapi.LostReasonCount{Reason: oapi.LostReasonFilter(r.Reason), Leads: r.Leads})
	}
	return body, nil
}

func (h Analytics) GetFunnel(ctx context.Context, req oapi.GetFunnelRequestObject) (oapi.GetFunnelResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	report, err := h.analytics.Funnel(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, funnelBody)
	return oapi.GetFunnel200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func funnelBody(from, to openapi_types.Date, rows []queries.FunnelRow) oapi.Funnel {
	body := oapi.Funnel{From: from, To: to, Stages: make([]oapi.FunnelStage, len(rows))}
	for i, r := range rows {
		body.Lost += r.LostHere
		body.Stages[i] = oapi.FunnelStage{
			Stage: oapi.FunnelStageStage(r.Stage), Reached: r.Reached, LostHere: r.LostHere, OpenHere: r.OpenHere,
			FromPrevious: domain.Ratio(r.Reached, r.ReachedBefore), FromFirst: domain.Ratio(r.Reached, r.Entered),
		}
	}
	return body
}

func (h Analytics) GetTimeseries(ctx context.Context, req oapi.GetTimeseriesRequestObject) (oapi.GetTimeseriesResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	if !p.Granularity.Valid() {
		return nil, unknownValue("granularity", "day", "week", "month")
	}
	if !p.Metric.Valid() {
		return nil, unknownValue("metric", "leads", "contacted_rate", "qualified_rate", "win_rate", "revenue_idr", "median_seconds_to_contact")
	}
	report, err := h.analytics.Timeseries(ctx, middleware.ActorFrom(ctx), filter, string(p.Granularity), service.Metric(p.Metric))
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, timeseriesBody)
	return oapi.GetTimeseries200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func timeseriesBody(from, to openapi_types.Date, buckets []service.Bucket) oapi.Timeseries {
	body := oapi.Timeseries{From: from, To: to, Buckets: make([]oapi.TimeseriesBucket, len(buckets))}
	for i, b := range buckets {
		body.Buckets[i] = oapi.TimeseriesBucket{Start: date(b.First), End: date(b.Last), Value: b.Value}
	}
	return body
}

func (h Analytics) GetBreakdown(ctx context.Context, req oapi.GetBreakdownRequestObject) (oapi.GetBreakdownResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	breakdown := h.analytics.BySource
	switch p.By {
	case oapi.GetBreakdownParamsBySource:
	case oapi.GetBreakdownParamsByPartner:
		breakdown = h.analytics.ByPartner
	default:
		return nil, unknownValue("by", "source", "partner")
	}
	report, err := breakdown(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, breakdownBody)
	return oapi.GetBreakdown200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func breakdownBody(from, to openapi_types.Date, items []service.BreakdownItem) oapi.Breakdown {
	body := oapi.Breakdown{From: from, To: to, Items: make([]oapi.BreakdownItem, len(items))}
	for i, item := range items {
		body.Items[i] = oapi.BreakdownItem{
			Id: item.ID, Name: item.Name, Leads: item.Leads, Share: item.Share, Contacted: item.Contacted, Won: item.Won, Lost: item.Lost,
			WinRate: domain.Ratio(item.Won, item.Leads), ClosedWinRate: domain.Ratio(item.Won, item.Won+item.Lost),
			RevenueIdr: item.RevenueIDR, WonWithoutValue: item.WonWithoutValue, MedianSecondsToContact: item.MedianWait,
		}
	}
	return body
}

func (h Analytics) GetResponseTime(ctx context.Context, req oapi.GetResponseTimeRequestObject) (oapi.GetResponseTimeResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	report, err := h.analytics.ResponseTime(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, responseTimeBody)
	return oapi.GetResponseTime200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func responseTimeBody(from, to openapi_types.Date, times service.ResponseTimes) oapi.ResponseTime {
	body := oapi.ResponseTime{
		From: from, To: to, Leads: times.Leads, NotContacted: times.NotContacted, LostWithoutContact: times.LostWithoutContact,
		MedianSeconds: times.Median, P90Seconds: times.P90, Buckets: make([]oapi.ResponseTimeBucket, len(times.Buckets)),
	}
	for i, b := range times.Buckets {
		body.Buckets[i] = oapi.ResponseTimeBucket{
			FromSeconds: b.FromSeconds, ToSeconds: b.ToSeconds, Leads: b.Leads, Won: b.Won, Lost: b.Lost, WinRate: domain.Ratio(b.Won, b.Leads),
		}
	}
	return body
}

func (h Analytics) GetHeatmap(ctx context.Context, req oapi.GetHeatmapRequestObject) (oapi.GetHeatmapResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	report, err := h.analytics.Heatmap(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, heatmapBody)
	return oapi.GetHeatmap200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func heatmapBody(from, to openapi_types.Date, rows []queries.HeatmapRow) oapi.Heatmap {
	body := oapi.Heatmap{From: from, To: to, Cells: make([]oapi.HeatmapCell, len(rows))}
	for i, r := range rows {
		body.Cells[i] = oapi.HeatmapCell{Weekday: r.Weekday, Hour: r.Hour, Leads: r.Leads}
	}
	return body
}

func (h Analytics) GetCohorts(ctx context.Context, req oapi.GetCohortsRequestObject) (oapi.GetCohortsResponseObject, error) {
	p := req.Params
	filter, err := reportFilter(p.From, p.To, p.SourceId, p.PartnerId, p.Compare)
	if err != nil {
		return nil, err
	}
	if p.Cohort != nil && !p.Cohort.Valid() {
		return nil, unknownValue("cohort", "week")
	}
	report, err := h.analytics.Cohorts(ctx, middleware.ActorFrom(ctx), filter)
	if err != nil {
		return nil, err
	}
	current, previous := sections(report, cohortsBody)
	return oapi.GetCohorts200JSONResponse{Timezone: report.Timezone, FirstLeadAt: report.FirstLeadAt, Current: current, Previous: previous}, nil
}

func cohortsBody(from, to openapi_types.Date, cohorts []service.Cohort) oapi.Cohorts {
	within := func(w service.WonWithin) oapi.WonWithin { return oapi.WonWithin{Count: w.Won, Share: w.Share} }
	body := oapi.Cohorts{From: from, To: to, Cohorts: make([]oapi.Cohort, len(cohorts))}
	for i, c := range cohorts {
		body.Cohorts[i] = oapi.Cohort{
			Start: date(c.First), End: date(c.Last), Leads: c.Leads,
			Won7d: within(c.Within7), Won14d: within(c.Within14), Won30d: within(c.Within30),
		}
	}
	return body
}

func date(t time.Time) openapi_types.Date { return openapi_types.Date{Time: t} }
