package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/alterbeken/corong/api/internal/domain"
	"github.com/alterbeken/corong/api/internal/ingest"
	"github.com/alterbeken/corong/api/internal/places"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/repo/queries"
)

const (
	// The report covers this many bad rows. A file with more has one problem in
	// every row, and the first thousand show it.
	reportedRows   = 1000
	maxFilenameLen = 255
	// How many unknown sources or partners a preview names. The length is the longest
	// name that one of them can have.
	namedUnknown   = 20
	maxUnknownName = 80
	// How often an import looks again after another one took the file it was about to take.
	claimTries = 3
	// From this many new leads on, Postgres counts them right after the import.
	manyLeads    = 1000
	countTimeout = 5 * time.Second
)

type ImportsConfig struct {
	LeadsConfig
	// MaxRows is how many rows one file may have.
	MaxRows int
	// MaxRunning is how many imports may run at once. Each holds a database
	// connection for its whole transaction. All organizations share the pool, so
	// this counts for all of them together.
	MaxRunning int
	// MaxUploads is how many files may be on their way at once, for all
	// organizations together. Each can take up 4 MB of memory.
	MaxUploads int
	// Timeout stops an import that takes longer. Without it, one that hangs would
	// keep its place.
	Timeout time.Duration
}

type Imports struct {
	ImportsConfig
	// Full when no more imports may start.
	running chan struct{}

	uploads *places.Places
}

func NewImports(cfg ImportsConfig) *Imports {
	return &Imports{ImportsConfig: cfg, running: make(chan struct{}, cfg.MaxRunning), uploads: places.New(cfg.MaxUploads)}
}

// StartUpload has to come before reading a file, and done after it.
func (s *Imports) StartUpload(actor domain.Actor) (done func(), err error) {
	if err := actor.Require(domain.PermImport); err != nil {
		return nil, err
	}
	done, ok := s.uploads.Take(actor.OrgID)
	if !ok {
		return nil, domain.ErrTooManyImports
	}
	return done, nil
}

// start takes one of the few places for work on many leads, and limits how long it takes.
func (s *Imports) start(ctx context.Context) (limited context.Context, done func(), err error) {
	select {
	case s.running <- struct{}{}:
	default:
		return nil, nil, domain.ErrTooManyImports
	}
	limited, cancel := context.WithTimeout(ctx, s.Timeout)
	return limited, func() { cancel(); <-s.running }, nil
}

type ImportError struct {
	Row     int    `json:"row"`
	Field   string `json:"field"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

// ImportReport has no ID and no time when it is a preview.
type ImportReport struct {
	ID                           *domain.ImportID
	Filename                     string
	Total, OK, Duplicate, Failed int
	Errors                       []ImportError
	CreatedAt                    *time.Time
	// Left is only there for an import that is looked up.
	Left *ImportedLeads
	// Notices are only in a preview.
	Notices *ImportNotices
}

// ImportedLeads counts the leads of an import that are still there. WorkedOn are those that
// somebody moved or corrected since, took a move back of, wrote a note about or picked a
// follow-up day for.
type ImportedLeads struct{ Leads, WorkedOn, Won int }

// ImportNotices is what an import allows, but the sender may not have meant.
type ImportNotices struct {
	WithoutExternalID, WithoutClock int
	IgnoredColumns                  []string
	UnknownSources, UnknownPartners UnknownNames
}

// UnknownNames are names in a file that the organization does not have yet. Names has
// the first ones, Total counts all.
type UnknownNames struct {
	Names []string
	Total int
}

func (r ImportReport) Truncated() bool { return r.Failed > reportedRows }

// Run imports a CSV file, or only says what would happen. Rows without a
// problem are added in one transaction and the others are reported. Previews
// count towards MaxRunning as well, they parse the same file.
func (s *Imports) Run(ctx context.Context, actor domain.Actor, filename string, content []byte, dryRun bool) (ImportReport, error) {
	if err := actor.Require(domain.PermImport); err != nil {
		return ImportReport{}, err
	}
	ctx, done, err := s.start(ctx)
	if err != nil {
		return ImportReport{}, err
	}
	defer done()
	id := domain.ImportID(s.NewID())
	hash := sha256.Sum256(content)
	now := s.Now()

	var report ImportReport
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		if err := claimFile(ctx, q, actor.OrgID, hash[:], dryRun); err != nil {
			return err
		}
		loc, err := locationOf(ctx, q, actor.OrgID)
		if err != nil {
			return err
		}
		file, err := ingest.ParseCSV(content, loc, s.MaxRows)
		if err != nil {
			return err
		}
		in, err := openIntake(ctx, q, actor.OrgID, origin{byImport, uuid.UUID(id)}, s.Secret, s.NewID)
		if err != nil {
			return err
		}
		var leads []newLead
		leads, report = check(in, file.Rows, now)
		report.Filename = cleanFilename(filename)

		if dryRun {
			report.Notices = notices(file, in)
			report.Duplicate, err = countKnown(ctx, q, actor.OrgID, leads)
			report.OK = len(leads) - report.Duplicate
			return err
		}
		created, err := insertLeads(ctx, q, leads)
		if err != nil {
			return err
		}
		for _, isNew := range created {
			if isNew {
				report.OK++
			}
		}
		report.Duplicate = len(leads) - report.OK
		report.ID, report.CreatedAt = &id, &now
		return saveImport(ctx, q, actor, report, hash[:])
	})
	// Two uploads of one file at the same moment both pass the first check.
	if repo.Violates(err, "import_jobs_file_once_idx") {
		earlier, lookupErr := importOfFile(ctx, s.Store.Queries, actor.OrgID, hash[:])
		switch {
		case lookupErr != nil:
			err = lookupErr
		case earlier != nil && earlier.LeadsLeft > 0:
			err = earlier
		default:
			// The leads of the other one were deleted already, so the next try gets in.
			err = domain.ErrTooManyImports
		}
	}
	// Sending the same file again would most likely take as long.
	if errors.Is(err, context.DeadlineExceeded) {
		err = domain.Invalid("file", "took_too_long", "took too long to import, split it into smaller files")
	}
	if err == nil && !dryRun && report.OK >= manyLeads {
		s.countNewRows(ctx)
	}
	return report, err
}

// countNewRows keeps the next requests quick after many leads came in at once. The import is
// done by then, so it does not matter if this fails: Postgres does the same a little later.
func (s *Imports) countNewRows(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, countTimeout)
	defer cancel()
	_ = s.Store.CountNewRows(ctx)
}

// importOfFile finds the import that keeps this file from being imported again, or nil.
func importOfFile(ctx context.Context, q *queries.Queries, org domain.OrgID, hash []byte) (*domain.FileImportedError, error) {
	earlier, err := q.GetImportOfFile(ctx, queries.GetImportOfFileParams{OrgID: org, FileHash: hash})
	if repo.IsNotFound(err) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("look for an earlier import: %w", err)
	}
	return &domain.FileImportedError{ImportID: earlier.ID, LeadsLeft: int(earlier.LeadsLeft)}, nil
}

// claimFile refuses a file while a lead from an earlier import of it is left. Once they
// are all deleted, that import gives the file up. Two uploads that both want it take
// turns there, and the second one looks again at what the first one left. A preview
// changes nothing.
func claimFile(ctx context.Context, q *queries.Queries, org domain.OrgID, hash []byte, dryRun bool) error {
	for range claimTries {
		earlier, err := importOfFile(ctx, q, org, hash)
		if err != nil || earlier == nil {
			return err
		}
		if earlier.LeadsLeft > 0 {
			return earlier
		}
		if dryRun {
			return nil
		}
		released, err := q.ReleaseImportedFile(ctx, queries.ReleaseImportedFileParams{OrgID: org, ID: earlier.ImportID, FileHash: hash})
		if err != nil {
			return fmt.Errorf("release the file: %w", err)
		}
		if released > 0 {
			return nil
		}
	}
	return domain.ErrTooManyImports
}

func notices(file ingest.File, in *intake) *ImportNotices {
	n := &ImportNotices{IgnoredColumns: file.Ignored}
	sources, partners := make([]string, len(file.Rows)), make([]string, len(file.Rows))
	for i, row := range file.Rows {
		sources[i], partners[i] = row.Draft.Source, row.Draft.Partner
	}
	n.UnknownSources, n.UnknownPartners = unknownNames(in.sources, sources), unknownNames(in.partners, partners)
	for _, row := range file.Rows {
		if row.Draft.ExternalID == "" {
			n.WithoutExternalID++
		}
		if len(row.NoClock) > 0 {
			n.WithoutClock++
		}
	}
	return n
}

// unknownNames lists the names that are not known, each once and in the order of the file.
func unknownNames[ID comparable](known directory[ID], names []string) UnknownNames {
	unknown := UnknownNames{Names: []string{}}
	seen := map[string]bool{"": true}
	for _, name := range names {
		plain := ingest.PlainName(name)
		key := strings.ToLower(plain)
		if _, ok := known.find(name); ok || seen[key] {
			continue
		}
		seen[key] = true
		unknown.Total++
		if len(unknown.Names) < namedUnknown {
			unknown.Names = append(unknown.Names, ingest.Shown(plain, maxUnknownName))
		}
	}
	return unknown
}

// check separates the rows that can be stored from the ones that cannot.
func check(in *intake, rows []ingest.Row, now time.Time) ([]newLead, ImportReport) {
	report := ImportReport{Total: len(rows), Errors: []ImportError{}}
	var leads []newLead
	for _, row := range rows {
		lead, wrong := in.fromDraft(row.Draft, now)
		// A cell that could not be read says more than what follows from it.
		unreadable := map[string]bool{}
		for _, e := range row.Errors {
			unreadable[e.Field] = true
		}
		problems := row.Errors
		for _, e := range wrong {
			// A file has one column for the reason and its text.
			if e.Field == "lost_reason_text" {
				e.Field = "lost_reason"
			}
			// Midnight was not in the file, so it should not sound as if it was.
			if e.Code == "out_of_order" && row.NoClock[e.Field] {
				e.Code, e.Message = "out_of_order_midnight", e.Message+", and a date without a time is read as midnight"
			}
			if len(row.Errors) == 0 || (!unreadable[e.Field] && !strings.HasSuffix(e.Field, "_at")) {
				problems = append(problems, e)
			}
		}
		if len(problems) == 0 {
			leads = append(leads, lead)
			continue
		}
		report.Failed++
		if report.Failed > reportedRows {
			continue
		}
		for _, p := range problems {
			report.Errors = append(report.Errors, ImportError{Row: row.Number, Field: p.Field, Code: p.Code, Message: p.Message})
		}
	}
	return leads, report
}

// countKnown finds how many leads have an external_id the organization, or an
// earlier row, already has.
func countKnown(ctx context.Context, q *queries.Queries, org domain.OrgID, leads []newLead) (int, error) {
	var ids []string
	for _, lead := range leads {
		if lead.row.ExternalID != nil {
			ids = append(ids, *lead.row.ExternalID)
		}
	}
	existing, err := q.ListExistingExternalIDs(ctx, queries.ListExistingExternalIDsParams{OrgID: org, ExternalIds: ids})
	if err != nil {
		return 0, fmt.Errorf("list existing leads: %w", err)
	}
	known := make(map[string]bool, len(ids))
	for _, id := range existing {
		known[id] = true
	}
	count := 0
	for _, id := range ids {
		if known[id] {
			count++
		}
		known[id] = true
	}
	return count, nil
}

func saveImport(ctx context.Context, q *queries.Queries, actor domain.Actor, r ImportReport, hash []byte) error {
	problems, err := json.Marshal(r.Errors)
	if err != nil {
		return fmt.Errorf("write import errors: %w", err)
	}
	//nolint:gosec // ingest.MaxFileBytes keeps the counts far below the limit
	_, err = q.CreateImportJob(ctx, queries.CreateImportJobParams{
		OrgID: actor.OrgID, ID: *r.ID, Filename: r.Filename, FileHash: hash,
		TotalRows: int32(r.Total), OkRows: int32(r.OK), DuplicateRows: int32(r.Duplicate), ErrorRows: int32(r.Failed),
		Errors: problems, CreatedBy: actor.UserID, CreatedAt: *r.CreatedAt,
	})
	if err != nil {
		return fmt.Errorf("create import job: %w", err)
	}
	return nil
}

func (s *Imports) Get(ctx context.Context, actor domain.Actor, id domain.ImportID) (ImportReport, error) {
	if err := actor.Require(domain.PermImport); err != nil {
		return ImportReport{}, err
	}
	job, err := s.Store.GetImportJob(ctx, queries.GetImportJobParams{OrgID: actor.OrgID, ID: id})
	if repo.IsNotFound(err) {
		return ImportReport{}, domain.ErrNotFound
	}
	if err != nil {
		return ImportReport{}, fmt.Errorf("get import job: %w", err)
	}
	report := ImportReport{
		ID: &job.ID, Filename: job.Filename, Total: int(job.TotalRows), OK: int(job.OkRows),
		Duplicate: int(job.DuplicateRows), Failed: int(job.ErrorRows), CreatedAt: &job.CreatedAt,
	}
	if err := json.Unmarshal(job.Errors, &report.Errors); err != nil {
		return ImportReport{}, fmt.Errorf("read import errors: %w", err)
	}
	left, err := importedLeads(ctx, s.Store.Queries, actor.OrgID, id)
	if err != nil {
		return ImportReport{}, err
	}
	report.Left = &left
	return report, nil
}

func importedLeads(ctx context.Context, q *queries.Queries, org domain.OrgID, id domain.ImportID) (ImportedLeads, error) {
	left, err := q.CountImportedLeads(ctx, queries.CountImportedLeadsParams{OrgID: org, ImportID: uuid.UUID(id)})
	if err != nil {
		return ImportedLeads{}, fmt.Errorf("count imported leads: %w", err)
	}
	return ImportedLeads{Leads: int(left.Leads), WorkedOn: int(left.WorkedOn), Won: int(left.Won)}, nil
}

// DeleteLeads deletes whatever is left of the leads of an import and says how many that
// were. The import itself stays, and its file can be imported again. It counts towards
// MaxRunning, or many who wait for the same import would hold all database connections.
func (s *Imports) DeleteLeads(ctx context.Context, actor domain.Actor, id domain.ImportID) (int, error) {
	if err := errors.Join(actor.Require(domain.PermImport), actor.Require(domain.PermLeadsDelete)); err != nil {
		return 0, err
	}
	ctx, done, err := s.start(ctx)
	if err != nil {
		return 0, err
	}
	defer done()
	deleted := 0
	err = s.Store.InTx(ctx, func(q *queries.Queries) error {
		if _, err := q.LockImportJob(ctx, queries.LockImportJobParams{OrgID: actor.OrgID, ID: id}); repo.IsNotFound(err) {
			return domain.ErrNotFound
		} else if err != nil {
			return fmt.Errorf("lock import job: %w", err)
		}
		// Whoever is moving one of them goes first, or it would be counted as it was before.
		if err := q.LockImportedLeads(ctx, queries.LockImportedLeadsParams{OrgID: actor.OrgID, ImportID: uuid.UUID(id)}); err != nil {
			return fmt.Errorf("lock imported leads: %w", err)
		}
		left, err := importedLeads(ctx, q, actor.OrgID, id)
		if err != nil {
			return err
		}
		if err := q.PlanWithoutOrganization(ctx); err != nil {
			return fmt.Errorf("choose how to plan: %w", err)
		}
		rows, err := q.DeleteImportedLeads(ctx, queries.DeleteImportedLeadsParams{OrgID: actor.OrgID, ImportID: uuid.UUID(id)})
		if err != nil {
			return fmt.Errorf("delete imported leads: %w", err)
		}
		if deleted = int(rows); deleted == 0 {
			return nil
		}
		return audit(ctx, q, actor, s.NewID(), s.Now(), "import.leads_deleted", "import", uuid.UUID(id),
			map[string]any{"leads": deleted, "worked_on": left.WorkedOn, "won": left.Won})
	})
	// Nothing was deleted, and somebody else may just have held it up.
	if errors.Is(err, context.DeadlineExceeded) {
		return 0, domain.ErrTooManyImports
	}
	return deleted, err
}

// Template returns the empty CSV file.
func (s *Imports) Template(actor domain.Actor) (string, error) {
	if err := actor.Require(domain.PermImport); err != nil {
		return "", err
	}
	return ingest.Template(), nil
}

// cleanFilename keeps only what is safe to show. The name comes from the
// sender's computer and is never used as a path.
func cleanFilename(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == unicode.ReplacementChar {
			return -1
		}
		return r
	}, strings.ToValidUTF8(name, "")))
	if runes := []rune(name); len(runes) > maxFilenameLen {
		name = string(runes[:maxFilenameLen])
	}
	if name == "" {
		return "import.csv"
	}
	return name
}
