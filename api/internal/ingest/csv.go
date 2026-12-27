package ingest

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/alterbeken/corong/api/internal/domain"
)

const (
	// Vercel refuses requests over 4.5 MB before the API sees them, see docs/deploy.md.
	MaxFileBytes = 4 << 20
	// More than any real file has. The CSV reader keeps a whole row in memory,
	// and every separator costs it many times its own size.
	maxSeparators = 1000
	// How many unknown columns are named, and how much of each name.
	maxIgnored     = 20
	maxIgnoredName = 60
)

// Columns of the CSV file, in the order of the template. The stage of a lead is
// the last one that has a time.
var (
	Columns      = []string{"external_id", "created_at", "contact_name", "contact_phone", "source", "partner", "value_idr", "contacted_at", "qualified_at", "proposal_at", "won_at", "lost_at", "lost_reason"}
	required     = []string{"created_at", "contact_name", "source"}
	stageColumns = []domain.Stage{domain.StageContacted, domain.StageQualified, domain.StageProposal, domain.StageWon, domain.StageLost}
)

// FollowUpColumn is only in exported files. An import does not read it.
const FollowUpColumn = "follow_up_on"

// Row is one line of the file. Number counts like a spreadsheet does, so the
// first line below the header is 2.
type Row struct {
	Number int
	Draft  domain.LeadDraft
	Errors []domain.FieldError
	// Dates without a time of day, by column. They are read as midnight.
	NoClock map[string]bool
}

// File is what a CSV file has to say.
type File struct {
	Rows []Row
	// Ignored has the names of columns that were not read, as the file writes them.
	Ignored []string
}

// ParseCSV reads the whole file. It returns an error only if the file as a whole
// cannot be used, for example because it has more than maxRows rows. What is
// wrong with single rows is in their Errors.
func ParseCSV(content []byte, loc *time.Location, maxRows int) (File, error) {
	content = bytes.TrimPrefix(content, []byte("\ufeff"))
	if len(bytes.TrimSpace(content)) == 0 {
		return File{}, domain.Invalid("file", "empty_file", "is empty")
	}
	if !utf8.Valid(content) {
		return File{}, domain.Invalid("file", "not_utf8", "must be saved as UTF-8 text")
	}

	comma := separator(content)
	if tooWide(content, comma) {
		return File{}, domain.Invalid("file", "invalid_csv", "has a row with too many columns")
	}
	r := csv.NewReader(bytes.NewReader(content))
	r.Comma = rune(comma)
	r.FieldsPerRecord = -1
	header, err := r.Read()
	if err != nil {
		return File{}, unreadable(err)
	}
	index, err := columnIndex(header)
	if err != nil {
		return File{}, err
	}

	var rows []Row
	stage, stageDiffers := slices.IndexFunc(header, isStage), false
	followUp, hasFollowUps := slices.IndexFunc(header, isFollowUp), false
	for number := 2; ; number++ {
		record, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return File{}, unreadable(err)
		}
		if !slices.ContainsFunc(record, func(cell string) bool { return strings.TrimSpace(cell) != "" }) {
			continue
		}
		if len(rows) == maxRows {
			return File{}, domain.Invalid("file", "too_many_rows", fmt.Sprintf("must have at most %d rows", maxRows))
		}
		row := parseRow(number, record, index, loc)
		if stage >= 0 && stage < len(record) {
			said := strings.TrimSpace(record[stage])
			stageDiffers = stageDiffers || (said != "" && !strings.EqualFold(said, string(row.stage())))
		}
		hasFollowUps = hasFollowUps || (followUp >= 0 && followUp < len(record) && strings.TrimSpace(record[followUp]) != "")
		rows = append(rows, row)
	}
	if len(rows) == 0 {
		return File{}, domain.Invalid("file", "no_rows", "has no rows below the header")
	}
	return File{Rows: rows, Ignored: ignored(header, stageDiffers, hasFollowUps)}, nil
}

// isStage finds the column of an exported file that repeats what the times say.
func isStage(name string) bool { return strings.EqualFold(columnName(name), "stage") }

func isFollowUp(name string) bool { return strings.EqualFold(columnName(name), FollowUpColumn) }

// stage is where the times leave the lead.
func (r Row) stage() domain.Stage {
	if len(r.Draft.Later) == 0 {
		return domain.StageNew
	}
	return r.Draft.Later[len(r.Draft.Later)-1].Stage
}

// ignored lists the columns an import does not read. One called stage is only
// worth a word if the times say something else, and the one for follow-up days if it has any.
func ignored(header []string, stageDiffers, hasFollowUps bool) []string {
	names := []string{}
	for _, name := range header {
		// Shortened first, because a header can be as long as the file.
		name = Shown(name, maxIgnoredName)
		if name == "" || slices.Contains(Columns, strings.ToLower(name)) || (isStage(name) && !stageDiffers) || (isFollowUp(name) && !hasFollowUps) {
			continue
		}
		if !slices.Contains(names, name) {
			names = append(names, name)
		}
		if len(names) == maxIgnored {
			break
		}
	}
	return names
}

// PlainName is a name as it looks: without invisible characters, and with single spaces.
func PlainName(name string) string { return strings.Join(strings.Fields(columnName(name)), " ") }

// Shown is a cell that can stand in a sentence, with at most as many characters.
func Shown(cell string, most int) string {
	return columnName(shorten(strings.TrimSpace(cell), most))
}

func columnName(cell string) string { return strings.TrimSpace(strings.Map(visible, cell)) }

// visible takes out line breaks and what could change how the text around it looks.
func visible(r rune) rune {
	switch {
	case unicode.IsControl(r):
		return ' '
	case unicode.Is(unicode.Cf, r):
		return -1
	}
	return r
}

func shorten(text string, most int) string {
	count := 0
	for i := range text {
		if count == most {
			return text[:i] + "…"
		}
		count++
	}
	return text
}

// tooWide counts separators per row, not per line: a quoted cell can contain line
// breaks, and the row goes on after it.
func tooWide(content []byte, comma byte) bool {
	count, quoted := 0, false
	for _, c := range content {
		switch {
		case c == '"':
			quoted = !quoted
		case quoted:
		case c == '\n':
			count = 0
		case c == comma:
			if count++; count > maxSeparators {
				return true
			}
		}
	}
	return false
}

// separator looks at the header line. Spreadsheets set to Indonesian write
// semicolons, because the comma is the decimal sign.
func separator(content []byte) byte {
	line, _, _ := bytes.Cut(content, []byte("\n"))
	if bytes.Count(line, []byte(";")) > bytes.Count(line, []byte(",")) {
		return ';'
	}
	return ','
}

func unreadable(err error) error {
	message := "is not a valid CSV file"
	var parse *csv.ParseError
	if errors.As(err, &parse) {
		message = fmt.Sprintf("is not a valid CSV file, see line %d", parse.Line)
	}
	return domain.Invalid("file", "invalid_csv", message)
}

func columnIndex(header []string) (map[string]int, error) {
	index := map[string]int{}
	var wrong []domain.FieldError
	reported := map[string]bool{}
	for i, name := range header {
		name = strings.ToLower(columnName(name))
		if _, twice := index[name]; twice && !reported[name] {
			reported[name] = true
			wrong = append(wrong, domain.FieldError{Field: name, Code: "duplicate_column", Message: "appears twice in the header"})
		}
		if slices.Contains(Columns, name) {
			index[name] = i
		}
	}
	for _, name := range required {
		if _, ok := index[name]; !ok {
			wrong = append(wrong, domain.FieldError{Field: name, Code: "missing_column", Message: "is missing from the header"})
		}
	}
	if len(wrong) > 0 {
		return nil, &domain.ValidationError{Fields: wrong}
	}
	return index, nil
}

// A line break in a cell looks like a space.
var oneLine = strings.NewReplacer("\r\n", " ", "\n", " ", "\t", " ")

func parseRow(number int, record []string, index map[string]int, loc *time.Location) Row {
	row := Row{Number: number}
	cell := func(name string) string {
		i, ok := index[name]
		if !ok || i >= len(record) {
			return ""
		}
		return strings.TrimSpace(record[i])
	}
	instant := func(name string) time.Time {
		t, clock, ok := parseTime(cell(name), loc)
		if !ok {
			row.Errors = append(row.Errors, domain.FieldError{
				Field: name, Code: "invalid_time", Message: "must look like 2026-12-23 14:05 or 23/12/2026 14:05",
			})
		}
		if ok && !clock {
			if row.NoClock == nil {
				row.NoClock = map[string]bool{}
			}
			row.NoClock[name] = true
		}
		return t
	}

	row.Draft = domain.LeadDraft{
		ExternalID:  cell("external_id"),
		ContactName: cell("contact_name"),
		Phone:       cell("contact_phone"),
		Source:      oneLine.Replace(cell("source")),
		Partner:     oneLine.Replace(cell("partner")),
	}
	if cell("created_at") == "" {
		row.Errors = append(row.Errors, domain.FieldError{Field: "created_at", Code: "required", Message: "is required"})
	} else {
		row.Draft.CreatedAt = instant("created_at")
	}
	for _, stage := range stageColumns {
		if name := string(stage) + "_at"; cell(name) != "" {
			row.Draft.Later = append(row.Draft.Later, domain.StageTime{Stage: stage, At: instant(name)})
		}
	}
	if text := oneLine.Replace(cell("lost_reason")); text != "" {
		lost, ok := domain.ParseLost(text)
		if !ok {
			row.Errors = append(row.Errors, domain.FieldError{
				Field: "lost_reason", Code: "unknown_reason", Message: "must be one of the reasons of the web app, a text is only possible after Lainnya:",
			})
		}
		row.Draft.Lost = lost
	}
	if text := cell("value_idr"); text != "" {
		value, ok := parseRupiah(text)
		if !ok {
			row.Errors = append(row.Errors, domain.FieldError{
				Field: "value_idr", Code: "invalid_amount", Message: "must be whole rupiah, such as 1275000 or 1.275.000",
			})
		}
		row.Draft.ValueIDR = &value
	}
	return row
}

// Day before month, as people in Indonesia write it.
var timeLayouts = []string{
	"2006-01-02 15:04", "2006-01-02 15:04:05", "2006-01-02T15:04", "2006-01-02T15:04:05", "2006-01-02",
	"2/1/2006 15:04", "2/1/2006 15:04:05", "2/1/2006 15.04", "2/1/2006",
}

// parseTime also says whether the text has a time of day.
func parseTime(text string, loc *time.Location) (t time.Time, clock, ok bool) {
	if t, err := time.Parse(time.RFC3339, text); err == nil {
		return t.UTC(), true, true
	}
	for _, layout := range timeLayouts {
		if t, err := time.ParseInLocation(layout, text, loc); err == nil {
			return t.UTC(), strings.Contains(layout, "15"), true
		}
	}
	return time.Time{}, false, false
}

// Either plain digits or thousands in groups of three. "1.275,50" and "1.5" do
// not match, because guessing what was meant could be off by a factor of 1000.
var rupiah = regexp.MustCompile(`^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$`)

func parseRupiah(text string) (int64, bool) {
	if len(text) > 2 && strings.EqualFold(text[:2], "rp") {
		text = strings.TrimSpace(strings.TrimPrefix(text[2:], "."))
	}
	if !rupiah.MatchString(text) {
		return 0, false
	}
	value, err := strconv.ParseInt(strings.NewReplacer(".", "", ",", "").Replace(text), 10, 64)
	return value, err == nil
}

// Template is a file with only the header.
func Template() string { return strings.Join(Columns, ",") + "\r\n" }
