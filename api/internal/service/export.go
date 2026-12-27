package service

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// The columns of an import, and the stage for people who read the file. An import
// works it out from the times.
var exportColumns = append(slices.Clone(ingest.Columns), "stage")

// Without the mark Excel reads the file in the character set of the computer.
const byteOrderMark = "\ufeff"

// Export returns the leads of the whole list as a CSV file, with times in the
// timezone of the organization. Limit and Cursor do not count.
func (s *Leads) Export(ctx context.Context, actor domain.Actor, f LeadFilter) ([]byte, error) {
	if err := actor.Require(domain.PermLeadsRead); err != nil {
		return nil, err
	}
	params, err := s.listParams(actor, f)
	if err != nil {
		return nil, err
	}
	// One more than allowed tells that there are too many.
	params.MaxRows = int32(s.MaxExportRows) + 1 //nolint:gosec // config keeps it far below the limit

	var file []byte
	// The entry comes with the leads or there is no file. The stages of a lead and
	// their times are two reads, and a move may be undone in between.
	err = s.Store.InSnapshot(ctx, func(q *queries.Queries) error {
		loc, err := locationOf(ctx, q, actor.OrgID)
		if err != nil {
			return err
		}
		rows, err := listLeads(ctx, q, params, f.Order, position{})
		if err != nil {
			return fmt.Errorf("list leads: %w", err)
		}
		if len(rows) > s.MaxExportRows {
			return domain.Invalid("rows", "too_many_rows",
				fmt.Sprintf("must be at most %d, choose a shorter period or another filter", s.MaxExportRows))
		}
		for i := range rows {
			maskFor(actor, &rows[i].Lead)
		}
		times, err := stageTimes(ctx, q, actor.OrgID, rows)
		if err != nil {
			return err
		}
		if file, err = exportFile(rows, times, loc); err != nil {
			return err
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "leads.exported", "organization", uuid.UUID(actor.OrgID), exportMeta(f, len(rows)))
	})
	return file, err
}

// stageTimes says when each lead reached the stages after new.
func stageTimes(ctx context.Context, q *queries.Queries, org domain.OrgID, rows []queries.GetLeadRow) (map[domain.LeadID]map[domain.Stage]time.Time, error) {
	ids := make([]uuid.UUID, len(rows))
	times := make(map[domain.LeadID]map[domain.Stage]time.Time, len(rows))
	for i, row := range rows {
		ids[i] = uuid.UUID(row.Lead.ID)
		times[row.Lead.ID] = map[domain.Stage]time.Time{}
	}
	events, err := q.ListStageTimes(ctx, queries.ListStageTimesParams{OrgID: org, LeadIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list stage times: %w", err)
	}
	for _, e := range events {
		times[e.LeadID][e.StageTo] = e.OccurredAt
	}
	return times, nil
}

func exportFile(rows []queries.GetLeadRow, times map[domain.LeadID]map[domain.Stage]time.Time, loc *time.Location) ([]byte, error) {
	var file bytes.Buffer
	file.WriteString(byteOrderMark)
	w := csv.NewWriter(&file)
	w.UseCRLF = true
	// Errors stay in the writer until the end.
	_ = w.Write(exportColumns)
	at := func(t time.Time) string {
		if t.IsZero() {
			return ""
		}
		t = t.Truncate(time.Second)
		text := t.In(loc).Format(time.DateTime)
		// When the clocks go back an hour comes twice. Only the offset tells which.
		if back, err := time.ParseInLocation(time.DateTime, text, loc); err != nil || !back.Equal(t) {
			return t.In(loc).Format(time.RFC3339)
		}
		return text
	}
	for _, row := range rows {
		l := row.Lead
		value := ""
		if l.ValueIdr != nil {
			value = strconv.FormatInt(*l.ValueIdr, 10)
		}
		reached := times[l.ID]
		cells := []string{
			textOf(l.ExternalID), at(l.CreatedAt), l.ContactName, phoneOf(l.ContactPhone), row.SourceName, textOf(row.PartnerName),
			value, at(reached[domain.StageContacted]), at(reached[domain.StageQualified]), at(reached[domain.StageProposal]),
			at(reached[domain.StageWon]), at(reached[domain.StageLost]), string(l.CurrentStage),
		}
		for i := range cells {
			cells[i] = harmless(cells[i])
		}
		_ = w.Write(cells)
	}
	w.Flush()
	if err := w.Error(); err != nil {
		return nil, fmt.Errorf("write csv: %w", err)
	}
	return file.Bytes(), nil
}

// phoneOf writes numbers from other countries with 00. An import takes one that starts
// with 8 for an Indonesian one that lost its zero, and 81 is also Japan.
func phoneOf(phone *string) string {
	digits := textOf(phone)
	// A masked number does not start with a digit.
	if digits == "" || digits[0] < '0' || digits[0] > '9' || strings.HasPrefix(digits, "62") {
		return digits
	}
	return "00" + digits
}

func textOf(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// A spreadsheet runs a cell that starts like this as a formula, and may look past
// spaces, quotes and characters nobody sees. One that is set to Indonesian also
// starts a new cell at every semicolon, quoted or not, because that is its
// separator. The last four signs are the wide ones of Asian keyboards.
var formula = regexp.MustCompile(`(^|;|[\r\n]+)([\s"\p{Z}\p{Cf}]*[=+\-@＝＋－＠]|[\t\r\n])`)

// harmless puts an apostrophe before anything a spreadsheet would run. Names come
// from forms that strangers fill in.
func harmless(cell string) string { return formula.ReplaceAllString(cell, "$1'$2") }

// exportMeta says what was in the file. The search text is left out, it can be a
// name or a phone number.
func exportMeta(f LeadFilter, rows int) map[string]any {
	meta := map[string]any{"rows": rows}
	if f.Stage != nil {
		meta["stage"] = *f.Stage
	}
	// Without a lead there is no telling whether the ID belongs to this organization.
	if f.SourceID != nil && rows > 0 {
		meta["source_id"] = f.SourceID.String()
	}
	if f.PartnerID != nil && rows > 0 {
		meta["partner_id"] = f.PartnerID.String()
	}
	if f.ImportID != nil && rows > 0 {
		meta["import_id"] = f.ImportID.String()
	}
	if f.From != nil {
		meta["from"] = f.From.Format(time.DateOnly)
	}
	if f.To != nil {
		meta["to"] = f.To.Format(time.DateOnly)
	}
	if f.Search != "" {
		meta["searched"] = true
	}
	return meta
}
