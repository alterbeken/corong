package service

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

// The names an import uses too, as far as it has the column.
var exportColumns = []string{
	"external_id", "created_at", "contact_name", "contact_phone", "source", "partner", "value_idr", "stage",
	"first_contacted_at", "closed_at",
}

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
	// The entry comes with the leads or there is no file.
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		org, err := q.GetOrganization(ctx, actor.OrgID)
		if err != nil {
			return fmt.Errorf("get organization: %w", err)
		}
		loc, err := time.LoadLocation(org.Timezone)
		if err != nil {
			return fmt.Errorf("load timezone: %w", err)
		}
		rows, err := listLeads(ctx, q, params, f.Oldest)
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
		if file, err = exportFile(rows, loc); err != nil {
			return err
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "leads.exported", "organization", uuid.UUID(actor.OrgID), exportMeta(f, len(rows)))
	})
	return file, err
}

func exportFile(rows []queries.GetLeadRow, loc *time.Location) ([]byte, error) {
	var file bytes.Buffer
	file.WriteString(byteOrderMark)
	w := csv.NewWriter(&file)
	w.UseCRLF = true
	// Errors stay in the writer until the end.
	_ = w.Write(exportColumns)
	at := func(t *time.Time) string {
		if t == nil {
			return ""
		}
		return t.In(loc).Format(time.DateTime)
	}
	for _, row := range rows {
		l := row.Lead
		value := ""
		if l.ValueIdr != nil {
			value = strconv.FormatInt(*l.ValueIdr, 10)
		}
		cells := []string{
			textOf(l.ExternalID), at(&l.CreatedAt), l.ContactName, phoneOf(l.ContactPhone), row.SourceName, textOf(row.PartnerName),
			value, string(l.CurrentStage), at(l.FirstContactedAt), at(l.ClosedAt),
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
