// Package config reads the API's settings from the environment once, at startup.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/mail"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

type Env string

// HS256 wants a key at least as long as its output. The same goes for the
// HMACs made with the data secret.
const minSecretLen = 32

// The values in docker-compose.yml. They are public, so anyone could sign
// tokens and requests for a deployment that copied them.
const (
	localJWTSecret  = "local-stack-only-local-stack-only-0000"
	localDataSecret = "local-stack-only-local-stack-only-1111"

	localDatabasePassword = "corong"
)

// What a spreadsheet can open. An export is in memory as a whole.
const maxExportRows = 1_000_000

// Where the dev server runs.
const localAppURL = "http://localhost:5173"

const (
	EnvDev  Env = "dev"
	EnvProd Env = "prod"
)

type Config struct {
	Env              Env
	HTTPAddr         string
	DatabaseURL      string
	JWTSecret        []byte
	DataSecret       []byte
	ImportMaxRows    int
	ImportMaxRunning int
	ImportMaxUploads int
	ImportTimeout    time.Duration
	ExportMaxRows    int
	IngestMaxRunning int
	PasswordHashes   int
	RateLimits       RateLimits
	TrustedProxies   []netip.Prefix
	// ProxySecret is what the only proxy that may use the API sends along. Empty if
	// the API is not reachable from outside anyway.
	ProxySecret    []byte
	AllowedOrigins []string
	// RegistrationClosed leaves invites as the only way to get an account.
	RegistrationClosed bool
	// AppURL is where people open the web app, without a slash at the end.
	AppURL          string
	Mail            Mail
	LogLevel        slog.Level
	ShutdownTimeout time.Duration
}

// RateLimits are requests per minute.
type RateLimits struct {
	SignIn, Refresh, Ingest, User, Invite, Export int
}

// Mail is the server that sends invites. Without Addr nobody can be invited, which
// is only allowed in dev and while registration is closed.
type Mail struct {
	Addr, Username, Password string
	From                     mail.Address
}

// reader collects what is wrong with the variables instead of stopping at the first,
// so a broken deploy can be fixed in one pass.
type reader struct {
	getenv   func(string) string
	env      Env
	problems []string
}

func newReader(getenv func(string) string) *reader {
	r := &reader{getenv: getenv}
	r.env = Env(r.get("APP_ENV", ""))
	// No default: a deployment that forgot it would run as dev and accept the
	// public secrets.
	switch r.env {
	case EnvDev, EnvProd:
	case "":
		r.problems = append(r.problems, fmt.Sprintf("APP_ENV: required, %q or %q", EnvDev, EnvProd))
	default:
		r.problems = append(r.problems, fmt.Sprintf("APP_ENV: must be %q or %q, got %q", EnvDev, EnvProd, r.env))
	}
	return r
}

func (r *reader) get(key, fallback string) string {
	if v := strings.TrimSpace(r.getenv(key)); v != "" {
		return v
	}
	return fallback
}

func (r *reader) databaseURL() string {
	value := r.get("DATABASE_URL", "")
	switch u, err := url.Parse(value); {
	case value == "":
		r.problems = append(r.problems, "DATABASE_URL: required")
	case err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql"):
		r.problems = append(r.problems, "DATABASE_URL: must be a postgres:// URL")
	default:
		// The driver finds the password wherever it may be, in the URL, among its
		// parameters or in PGPASSWORD. Its error stays out, it can quote the URL.
		conn, err := pgconn.ParseConfig(value)
		if err != nil {
			r.problems = append(r.problems, "DATABASE_URL: must be a valid Postgres connection URL")
		} else if r.env != EnvDev && conn.Password == localDatabasePassword {
			r.problems = append(r.problems, "DATABASE_URL: must not have the password from docker-compose.yml outside dev")
		}
	}
	return value
}

func (r *reader) secret(key string) []byte {
	value := r.get(key, "")
	switch n := len(value); {
	case n == 0:
		r.problems = append(r.problems, key+": required")
	case n < minSecretLen:
		r.problems = append(r.problems, fmt.Sprintf("%s: must be at least %d bytes, got %d", key, minSecretLen, n))
	case r.env != EnvDev && (value == localJWTSecret || value == localDataSecret):
		r.problems = append(r.problems, key+": must not be a value from docker-compose.yml outside dev")
	}
	return []byte(value)
}

func (r *reader) err() error {
	if len(r.problems) == 0 {
		return nil
	}
	return errors.New("invalid configuration:\n  " + strings.Join(r.problems, "\n  "))
}

// Seed is what cmd/seed needs. The rest of the settings only exist where the API runs.
type Seed struct {
	Env         Env
	DatabaseURL string
	DataSecret  []byte
}

func LoadSeed(getenv func(string) string) (Seed, error) {
	r := newReader(getenv)
	cfg := Seed{Env: r.env, DatabaseURL: r.databaseURL(), DataSecret: r.secret("DATA_SECRET")}
	if err := r.err(); err != nil {
		return Seed{}, err
	}
	return cfg, nil
}

// Load builds a Config from getenv, usually os.Getenv. It reports every
// missing or invalid variable in one error.
func Load(getenv func(string) string) (Config, error) {
	r := newReader(getenv)
	get := r.get
	cfg := Config{Env: r.env, HTTPAddr: get("HTTP_ADDR", ":8080"), DatabaseURL: r.databaseURL()}
	if _, _, err := net.SplitHostPort(cfg.HTTPAddr); err != nil {
		r.problems = append(r.problems, fmt.Sprintf("HTTP_ADDR: %v", err))
	}

	cfg.JWTSecret = r.secret("JWT_SECRET")
	cfg.DataSecret = r.secret("DATA_SECRET")
	if len(cfg.DataSecret) > 0 && string(cfg.DataSecret) == string(cfg.JWTSecret) {
		r.problems = append(r.problems, "DATA_SECRET: must not be the same as JWT_SECRET")
	}

	count := func(key, fallback string) int {
		n, err := strconv.Atoi(get(key, fallback))
		if err != nil || n < 1 {
			r.problems = append(r.problems, fmt.Sprintf("%s: must be a whole number above 0, such as %s", key, fallback))
		}
		return n
	}
	cfg.ImportMaxRows = count("IMPORT_MAX_ROWS", "20000")
	cfg.ImportMaxRunning = count("IMPORT_MAX_RUNNING", "2")
	cfg.ImportMaxUploads = count("IMPORT_MAX_UPLOADS", "8")
	cfg.ExportMaxRows = count("EXPORT_MAX_ROWS", "20000")
	if cfg.ExportMaxRows > maxExportRows {
		r.problems = append(r.problems, fmt.Sprintf("EXPORT_MAX_ROWS: must be at most %d", maxExportRows))
	}
	cfg.IngestMaxRunning = count("INGEST_MAX_RUNNING", "32")
	cfg.PasswordHashes = count("PASSWORD_HASHES", "4")
	cfg.RateLimits = RateLimits{
		SignIn:  count("RATE_LIMIT_SIGN_IN", "10"),
		Refresh: count("RATE_LIMIT_REFRESH", "120"),
		Ingest:  count("RATE_LIMIT_INGEST", "60"),
		User:    count("RATE_LIMIT_USER", "300"),
		Invite:  count("RATE_LIMIT_INVITE", "10"),
		Export:  count("RATE_LIMIT_EXPORT", "5"),
	}

	for _, entry := range list(get("TRUSTED_PROXIES", "")) {
		prefix, err := parsePrefix(entry)
		switch {
		case err != nil:
			r.problems = append(r.problems, fmt.Sprintf("TRUSTED_PROXIES: %q is not an IP address or a range such as 10.0.0.0/8", entry))
		case prefix.Bits() == 0:
			// Then every visitor could choose the address that is counted.
			r.problems = append(r.problems, fmt.Sprintf("TRUSTED_PROXIES: %q trusts everyone", entry))
		}
		cfg.TrustedProxies = append(cfg.TrustedProxies, prefix)
	}

	if get("PROXY_SECRET", "") != "" {
		cfg.ProxySecret = r.secret("PROXY_SECRET")
		if value := string(cfg.ProxySecret); value == string(cfg.JWTSecret) || value == string(cfg.DataSecret) {
			r.problems = append(r.problems, "PROXY_SECRET: must not be the same as JWT_SECRET or DATA_SECRET")
		}
		if len(cfg.TrustedProxies) > 0 {
			r.problems = append(r.problems, "PROXY_SECRET and TRUSTED_PROXIES: set only one, both say who may name the client")
		}
	}

	for _, origin := range list(get("CORS_ALLOWED_ORIGINS", "")) {
		if !isOrigin(origin) {
			r.problems = append(r.problems, fmt.Sprintf("CORS_ALLOWED_ORIGINS: %q is not an origin such as https://reports.example.com", origin))
		}
		cfg.AllowedOrigins = append(cfg.AllowedOrigins, origin)
	}

	// Links in emails start with it. The Host header of a request would let whoever
	// sends it choose where they lead.
	cfg.AppURL = get("APP_URL", "")
	switch {
	case cfg.AppURL == "" && cfg.Env == EnvDev:
		cfg.AppURL = localAppURL
	case cfg.AppURL == "":
		r.problems = append(r.problems, "APP_URL: required outside dev")
	case !isOrigin(cfg.AppURL):
		r.problems = append(r.problems, fmt.Sprintf("APP_URL: %q is not an origin such as https://corong.example.com", cfg.AppURL))
	case cfg.Env != EnvDev && !strings.HasPrefix(cfg.AppURL, "https://"):
		r.problems = append(r.problems, "APP_URL: must start with https:// outside dev")
	}
	switch registration := get("REGISTRATION", "open"); registration {
	case "open":
	case "closed":
		cfg.RegistrationClosed = true
	default:
		r.problems = append(r.problems, fmt.Sprintf(`REGISTRATION: must be "open" or "closed", got %q`, registration))
	}
	var mailProblems []string
	cfg.Mail, mailProblems = loadMail(get, cfg.Env != EnvDev && !cfg.RegistrationClosed)
	r.problems = append(r.problems, mailProblems...)

	if err := cfg.LogLevel.UnmarshalText([]byte(get("LOG_LEVEL", "info"))); err != nil {
		r.problems = append(r.problems, "LOG_LEVEL: must be debug, info, warn or error")
	}

	duration := func(key, fallback string) time.Duration {
		d, err := time.ParseDuration(get(key, fallback))
		switch {
		case err != nil:
			r.problems = append(r.problems, fmt.Sprintf("%s: must be a duration such as %s", key, fallback))
		case d <= 0:
			r.problems = append(r.problems, key+": must be positive")
		}
		return d
	}
	cfg.ImportTimeout = duration("IMPORT_TIMEOUT", "50s")
	cfg.ShutdownTimeout = duration("SHUTDOWN_TIMEOUT", "15s")

	if err := r.err(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// loadMail reports a missing mail server if one is required. Without it every
// invite would fail, and nobody would notice until someone waits for theirs.
func loadMail(get func(key, fallback string) string, required bool) (m Mail, problems []string) {
	m = Mail{Addr: get("SMTP_ADDR", ""), Username: get("SMTP_USERNAME", ""), Password: get("SMTP_PASSWORD", "")}
	if m.Addr == "" {
		if required {
			problems = append(problems, "SMTP_ADDR: required outside dev while REGISTRATION is open, or invites cannot be sent")
		}
	} else if host, port, err := net.SplitHostPort(m.Addr); err != nil || host == "" || port == "" {
		problems = append(problems, "SMTP_ADDR: must be host:port, such as smtp.example.com:587")
	} else if port == "465" {
		problems = append(problems, "SMTP_ADDR: port 465 is not supported, use the port for STARTTLS, usually 587")
	}
	if (m.Username == "") != (m.Password == "") {
		problems = append(problems, "SMTP_USERNAME and SMTP_PASSWORD: set both or neither")
	}
	switch from, err := mail.ParseAddress(get("MAIL_FROM", "")); {
	case err == nil:
		m.From = *from
	case get("MAIL_FROM", "") != "":
		problems = append(problems, "MAIL_FROM: must be an address, such as Corong <undangan@corong.example.com>")
	case m.Addr != "" || required:
		problems = append(problems, "MAIL_FROM: required to send mail")
	}
	return m, problems
}

// list splits values separated by commas.
func list(value string) []string {
	var entries []string
	for entry := range strings.SplitSeq(value, ",") {
		if entry = strings.TrimSpace(entry); entry != "" {
			entries = append(entries, entry)
		}
	}
	return entries
}

// isOrigin is strict, because the Origin header is compared as text: browsers
// write the host in lower case and leave out the usual port. There are no
// wildcards.
func isOrigin(s string) bool {
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || s != u.Scheme+"://"+strings.ToLower(u.Host) {
		return false
	}
	usual, ok := map[string]string{"https": "443", "http": "80"}[u.Scheme]
	return ok && u.Port() != usual && !strings.HasSuffix(u.Host, ":") && !strings.Contains(u.Host, "*")
}

func parsePrefix(s string) (netip.Prefix, error) {
	prefix, err := netip.ParsePrefix(s)
	if addr, addrErr := netip.ParseAddr(s); addrErr == nil {
		addr = addr.WithZone("")
		prefix, err = netip.PrefixFrom(addr, addr.BitLen()), nil
	}
	// ::ffff:10.0.0.0/104 means 10.0.0.0/8, which is what clients are compared with.
	if addr := prefix.Addr(); addr.Is4In6() && prefix.Bits() >= 96 {
		prefix = netip.PrefixFrom(addr.Unmap(), prefix.Bits()-96)
	}
	return prefix.Masked(), err
}
