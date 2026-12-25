package config

import (
	"log/slog"
	"maps"
	"net/mail"
	"net/netip"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var (
	testSecret     = strings.Repeat("s", minSecretLen)
	testDataSecret = strings.Repeat("d", minSecretLen)
)

// What prod needs and dev does not.
var prodOnly = map[string]string{
	"APP_URL": "https://corong.example", "SMTP_ADDR": "smtp.example:587", "MAIL_FROM": "undangan@corong.example",
}

func envFrom(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := Load(envFrom(map[string]string{
		"APP_ENV":      "dev",
		"DATABASE_URL": "postgres://localhost:5432/corong",
		"JWT_SECRET":   testSecret,
		"DATA_SECRET":  testDataSecret,
	}))
	require.NoError(t, err)

	assert.Equal(t, EnvDev, cfg.Env)
	assert.Equal(t, ":8080", cfg.HTTPAddr)
	assert.Equal(t, 20_000, cfg.ImportMaxRows)
	assert.Equal(t, 2, cfg.ImportMaxRunning)
	assert.Equal(t, 8, cfg.ImportMaxUploads)
	assert.Equal(t, 50*time.Second, cfg.ImportTimeout)
	assert.Equal(t, 4, cfg.PasswordHashes)
	assert.Equal(t, RateLimits{SignIn: 10, Refresh: 120, Ingest: 60, User: 300, Invite: 10, Export: 5}, cfg.RateLimits)
	assert.Equal(t, 20_000, cfg.ExportMaxRows)
	assert.Equal(t, "http://localhost:5173", cfg.AppURL)
	assert.Zero(t, cfg.Mail)
	assert.Empty(t, cfg.TrustedProxies)
	assert.Empty(t, cfg.ProxySecret)
	assert.Empty(t, cfg.AllowedOrigins)
	assert.False(t, cfg.RegistrationClosed)
	assert.Equal(t, slog.LevelInfo, cfg.LogLevel)
	assert.Equal(t, 15*time.Second, cfg.ShutdownTimeout)
}

func TestLoadReadsEveryVariable(t *testing.T) {
	cfg, err := Load(envFrom(map[string]string{
		"APP_ENV":          "prod",
		"HTTP_ADDR":        "0.0.0.0:9000",
		"DATABASE_URL":     "postgresql://db.internal/corong?sslmode=require",
		"JWT_SECRET":       testSecret,
		"DATA_SECRET":      testDataSecret,
		"IMPORT_MAX_ROWS":  "5000",
		"LOG_LEVEL":        "warn",
		"SHUTDOWN_TIMEOUT": "30s",

		"IMPORT_MAX_RUNNING": "5",
		"IMPORT_MAX_UPLOADS": "6",
		"IMPORT_TIMEOUT":     "2m",
		"PASSWORD_HASHES":    "7",
		"RATE_LIMIT_SIGN_IN": "1",
		"RATE_LIMIT_REFRESH": "2",
		"RATE_LIMIT_INGEST":  "3",
		"RATE_LIMIT_USER":    "4",
		"TRUSTED_PROXIES":    "10.1.2.3/8, 192.0.2.7,,fd00::/8",

		"CORS_ALLOWED_ORIGINS": "https://laporan.example, http://localhost:3000",

		"RATE_LIMIT_INVITE": "5",
		"RATE_LIMIT_EXPORT": "6",
		"EXPORT_MAX_ROWS":   "7",
		"APP_URL":           "https://corong.example",
		"SMTP_ADDR":         "smtp.example:587",
		"SMTP_USERNAME":     "corong",
		"SMTP_PASSWORD":     "rahasia",
		"MAIL_FROM":         "Corong <undangan@corong.example>",
		"REGISTRATION":      "closed",
	}))
	require.NoError(t, err)

	assert.Equal(t, EnvProd, cfg.Env)
	assert.Equal(t, "0.0.0.0:9000", cfg.HTTPAddr)
	assert.Equal(t, []byte(testSecret), cfg.JWTSecret)
	assert.Equal(t, []byte(testDataSecret), cfg.DataSecret)
	assert.Equal(t, 5_000, cfg.ImportMaxRows)
	assert.Equal(t, 5, cfg.ImportMaxRunning)
	assert.Equal(t, 6, cfg.ImportMaxUploads)
	assert.Equal(t, 2*time.Minute, cfg.ImportTimeout)
	assert.Equal(t, 7, cfg.PasswordHashes)
	assert.Equal(t, RateLimits{SignIn: 1, Refresh: 2, Ingest: 3, User: 4, Invite: 5, Export: 6}, cfg.RateLimits)
	assert.Equal(t, 7, cfg.ExportMaxRows)
	assert.Equal(t, "https://corong.example", cfg.AppURL)
	assert.Equal(t, Mail{
		Addr: "smtp.example:587", Username: "corong", Password: "rahasia",
		From: mail.Address{Name: "Corong", Address: "undangan@corong.example"},
	}, cfg.Mail)
	assert.Equal(t, []netip.Prefix{
		netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("192.0.2.7/32"), netip.MustParsePrefix("fd00::/8"),
	}, cfg.TrustedProxies)
	assert.Equal(t, []string{"https://laporan.example", "http://localhost:3000"}, cfg.AllowedOrigins)
	assert.True(t, cfg.RegistrationClosed)
	assert.Equal(t, slog.LevelWarn, cfg.LogLevel)
	assert.Equal(t, 30*time.Second, cfg.ShutdownTimeout)
}

func TestLoadRejects(t *testing.T) {
	valid := map[string]string{"APP_ENV": "dev", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret}

	tests := []struct {
		name    string
		key     string
		value   string
		message string
	}{
		{"missing database url", "DATABASE_URL", "", "DATABASE_URL: required"},
		{"mysql url", "DATABASE_URL", "mysql://localhost/corong", "DATABASE_URL: must be a postgres:// URL"},
		{"missing secret", "JWT_SECRET", "", "JWT_SECRET: required"},
		{"short secret", "JWT_SECRET", testSecret[1:], "JWT_SECRET: must be at least 32 bytes"},
		{"missing data secret", "DATA_SECRET", "", "DATA_SECRET: required"},
		{"one secret for both", "DATA_SECRET", testSecret, "DATA_SECRET: must not be the same as JWT_SECRET"},
		{"missing env", "APP_ENV", "", "APP_ENV: required"},
		{"blank env", "APP_ENV", " ", "APP_ENV: required"},
		{"unknown env", "APP_ENV", "staging", `APP_ENV: must be "dev" or "prod"`},
		{"addr without port", "HTTP_ADDR", "localhost", "HTTP_ADDR:"},
		{"import rows with a separator", "IMPORT_MAX_ROWS", "20.000", "IMPORT_MAX_ROWS: must be a whole number"},
		{"no import rows", "IMPORT_MAX_ROWS", "0", "IMPORT_MAX_ROWS: must be a whole number above 0"},
		{"no running imports", "IMPORT_MAX_RUNNING", "0", "IMPORT_MAX_RUNNING: must be a whole number above 0"},
		{"no uploads", "IMPORT_MAX_UPLOADS", "0", "IMPORT_MAX_UPLOADS: must be a whole number above 0"},
		{"import timeout without a unit", "IMPORT_TIMEOUT", "50", "IMPORT_TIMEOUT: must be a duration such as 50s"},
		{"no password hashes", "PASSWORD_HASHES", "0", "PASSWORD_HASHES: must be a whole number above 0"},
		{"no sign-ins", "RATE_LIMIT_SIGN_IN", "0", "RATE_LIMIT_SIGN_IN: must be a whole number above 0"},
		{"refreshes in words", "RATE_LIMIT_REFRESH", "many", "RATE_LIMIT_REFRESH: must be a whole number"},
		{"negative ingest limit", "RATE_LIMIT_INGEST", "-1", "RATE_LIMIT_INGEST: must be a whole number above 0"},
		{"user limit with a unit", "RATE_LIMIT_USER", "5/s", "RATE_LIMIT_USER: must be a whole number"},
		{"a host as proxy", "TRUSTED_PROXIES", "10.0.0.1,caddy", `TRUSTED_PROXIES: "caddy" is not an IP address`},
		{"everyone as proxy", "TRUSTED_PROXIES", "0.0.0.0/0", "trusts everyone"},
		{"everyone on IPv6 as proxy", "TRUSTED_PROXIES", "::/0", "trusts everyone"},
		{"every IPv4 address, written as IPv6", "TRUSTED_PROXIES", "::ffff:0.0.0.0/96", "trusts everyone"},
		{"every origin", "CORS_ALLOWED_ORIGINS", "*", `CORS_ALLOWED_ORIGINS: "*" is not an origin`},
		{"the null origin", "CORS_ALLOWED_ORIGINS", "null", `"null" is not an origin`},
		{"origin with a path", "CORS_ALLOWED_ORIGINS", "https://laporan.example/", "is not an origin"},
		{"origin in capitals", "CORS_ALLOWED_ORIGINS", "https://Laporan.example", "is not an origin"},
		{"origin with a sign-in", "CORS_ALLOWED_ORIGINS", "https://a@laporan.example", "is not an origin"},
		{"origin with the usual port", "CORS_ALLOWED_ORIGINS", "https://laporan.example:443", "is not an origin"},
		{"http origin with the usual port", "CORS_ALLOWED_ORIGINS", "http://localhost:80", "is not an origin"},
		{"origin with an empty port", "CORS_ALLOWED_ORIGINS", "https://laporan.example:", "is not an origin"},
		{"every subdomain", "CORS_ALLOWED_ORIGINS", "https://*.laporan.example", "is not an origin"},
		{"no invites", "RATE_LIMIT_INVITE", "0", "RATE_LIMIT_INVITE: must be a whole number above 0"},
		{"no exports", "RATE_LIMIT_EXPORT", "0", "RATE_LIMIT_EXPORT: must be a whole number above 0"},
		{"endless export", "EXPORT_MAX_ROWS", "1000001", "EXPORT_MAX_ROWS: must be at most 1000000"},
		{"app url with a slash", "APP_URL", "https://corong.example/", "APP_URL:"},
		{"mail server without a port", "SMTP_ADDR", "smtp.example", "SMTP_ADDR: must be host:port"},
		{"mail server without a host", "SMTP_ADDR", ":587", "SMTP_ADDR: must be host:port"},
		{"mail server with TLS from the start", "SMTP_ADDR", "smtp.example:465", "SMTP_ADDR: port 465 is not supported"},
		{"mail server without a sender", "SMTP_ADDR", "smtp.example:587", "MAIL_FROM: required"},
		{"mail password without a user", "SMTP_PASSWORD", "rahasia", "SMTP_USERNAME and SMTP_PASSWORD: set both or neither"},
		{"sender without a domain", "MAIL_FROM", "Corong", "MAIL_FROM: must be an address"},
		{"short proxy secret", "PROXY_SECRET", "rahasia", "PROXY_SECRET: must be at least 32 bytes"},
		{"proxy secret that signs tokens too", "PROXY_SECRET", testSecret, "PROXY_SECRET: must not be the same as JWT_SECRET"},
		{"registration by another word", "REGISTRATION", "off", `REGISTRATION: must be "open" or "closed", got "off"`},
		{"bad log level", "LOG_LEVEL", "loud", "LOG_LEVEL:"},
		{"bad timeout", "SHUTDOWN_TIMEOUT", "soon", "SHUTDOWN_TIMEOUT: must be a duration"},
		{"negative timeout", "SHUTDOWN_TIMEOUT", "-1s", "SHUTDOWN_TIMEOUT: must be positive"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := map[string]string{}
			for k, v := range valid {
				env[k] = v
			}
			env[tt.key] = tt.value

			_, err := Load(envFrom(env))
			require.Error(t, err)
			assert.Contains(t, err.Error(), tt.message)
		})
	}
}

func TestLoadRefusesLocalSecretInProd(t *testing.T) {
	compose, err := os.ReadFile("../../../docker-compose.yml")
	require.NoError(t, err)
	require.Contains(t, string(compose), "JWT_SECRET: "+localJWTSecret+"\n", "docker-compose.yml and config.go have to agree")
	require.Contains(t, string(compose), "DATA_SECRET: "+localDataSecret+"\n", "docker-compose.yml and config.go have to agree")

	env := map[string]string{"APP_ENV": "dev", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": localJWTSecret, "DATA_SECRET": localDataSecret}
	_, err = Load(envFrom(env))
	require.NoError(t, err, "the local stack runs as dev")

	swapped := map[string]string{"DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": localDataSecret, "DATA_SECRET": localJWTSecret}
	for _, secrets := range []map[string]string{env, swapped} {
		for _, value := range []string{"prod", ""} {
			secrets["APP_ENV"] = value
			_, err = Load(envFrom(secrets))
			assert.ErrorContains(t, err, "JWT_SECRET: must not be a value from docker-compose.yml", "APP_ENV=%q", value)
			assert.ErrorContains(t, err, "DATA_SECRET: must not be a value from docker-compose.yml", "APP_ENV=%q", value)
		}
	}
}

func TestLoadRefusesLocalDatabasePasswordInProd(t *testing.T) {
	compose, err := os.ReadFile("../../../docker-compose.yml")
	require.NoError(t, err)
	require.Contains(t, string(compose), "POSTGRES_PASSWORD: "+localDatabasePassword+"\n", "docker-compose.yml and config.go have to agree")

	load := func(env, url string) error {
		vars := maps.Clone(prodOnly)
		maps.Copy(vars, map[string]string{"APP_ENV": env, "DATABASE_URL": url, "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret})
		_, err := Load(envFrom(vars))
		return err
	}
	const refusal = "DATABASE_URL: must not have the password from docker-compose.yml"
	for _, url := range []string{
		"postgres://corong:corong@db:5432/corong",
		"postgres://corong:c%6frong@db:5432/corong",
		"postgres://other:corong@db:5432/corong",
		"postgresql://db:5432/corong?user=corong&password=corong",
	} {
		assert.NoError(t, load("dev", url), url)
		assert.ErrorContains(t, load("prod", url), refusal, url)
		assert.ErrorContains(t, load("", url), refusal, url)
	}
	assert.NoError(t, load("prod", "postgres://corong:something-else@db:5432/corong"))

	t.Setenv("PGPASSWORD", "corong")
	assert.ErrorContains(t, load("prod", "postgres://corong@db:5432/corong"), refusal)
}

// Otherwise invites would fail one by one, and only the people waiting for them
// would know.
func TestLoadWantsAMailServerOutsideDev(t *testing.T) {
	load := func(changes map[string]string) error {
		vars := map[string]string{
			"APP_ENV": "prod", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret,
		}
		maps.Copy(vars, prodOnly)
		maps.Copy(vars, changes)
		_, err := Load(envFrom(vars))
		return err
	}
	require.NoError(t, load(nil))
	assert.ErrorContains(t, load(map[string]string{"SMTP_ADDR": ""}), "SMTP_ADDR: required outside dev")
	assert.ErrorContains(t, load(map[string]string{"MAIL_FROM": ""}), "MAIL_FROM: required")
	noMail := map[string]string{"SMTP_ADDR": "", "MAIL_FROM": "", "REGISTRATION": "closed"}
	assert.NoError(t, load(noMail), "nobody can start an organization here")
	noMail["REGISTRATION"] = "open"
	assert.ErrorContains(t, load(noMail), "SMTP_ADDR: required outside dev")
	assert.ErrorContains(t, load(map[string]string{"MAIL_FROM": "", "REGISTRATION": "closed"}), "MAIL_FROM: required",
		"a mail server still needs a sender")
	assert.ErrorContains(t, load(map[string]string{"APP_URL": ""}), "APP_URL: required outside dev")
	assert.ErrorContains(t, load(map[string]string{"APP_URL": "http://corong.example"}), "APP_URL: must start with https://")
}

func TestLoadSeed(t *testing.T) {
	env := map[string]string{ //nolint:gosec // not a real address
		"APP_ENV": "prod", "DATABASE_URL": "postgres://corong:x@db.example/corong", "DATA_SECRET": testDataSecret,
	}
	cfg, err := LoadSeed(envFrom(env))
	require.NoError(t, err, "it runs where the API does not")
	assert.Equal(t, Seed{Env: EnvProd, DatabaseURL: env["DATABASE_URL"], DataSecret: []byte(testDataSecret)}, cfg)

	for key, value := range map[string]string{ //nolint:gosec // not a real address
		"APP_ENV": "", "DATABASE_URL": "postgres://corong:corong@db.example/corong", "DATA_SECRET": localDataSecret,
	} {
		broken := maps.Clone(env)
		broken[key] = value
		_, err := LoadSeed(envFrom(broken))
		assert.ErrorContains(t, err, key+": ")
	}
}

func TestLoadProxySecret(t *testing.T) {
	env := map[string]string{
		"APP_ENV": "dev", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret,
		"PROXY_SECRET": strings.Repeat("p", minSecretLen),
	}
	cfg, err := Load(envFrom(env))
	require.NoError(t, err)
	assert.Equal(t, []byte(env["PROXY_SECRET"]), cfg.ProxySecret)

	env["TRUSTED_PROXIES"] = "10.0.0.0/8"
	_, err = Load(envFrom(env))
	assert.ErrorContains(t, err, "PROXY_SECRET and TRUSTED_PROXIES: set only one")
}

func TestLoadDoesNotRepeatTheDatabaseURL(t *testing.T) {
	password := strings.Repeat("p", 12)
	_, err := Load(envFrom(map[string]string{"DATABASE_URL": "postgres://corong:" + password + "@db:5432/corong?sslmode=maybe"}))
	require.ErrorContains(t, err, "DATABASE_URL: must be a valid Postgres connection URL")
	assert.NotContains(t, err.Error(), password)
}

func TestLoadReportsAllProblemsAtOnce(t *testing.T) {
	_, err := Load(envFrom(map[string]string{"APP_ENV": "staging", "LOG_LEVEL": "loud"}))
	require.Error(t, err)

	for _, key := range []string{"APP_ENV", "DATABASE_URL", "JWT_SECRET", "DATA_SECRET", "LOG_LEVEL"} {
		assert.Contains(t, err.Error(), key)
	}
}

// Browsers write IPv6 hosts in brackets and leave out only the usual port.
func TestLoadTakesUnusualOrigins(t *testing.T) {
	cfg, err := Load(envFrom(map[string]string{
		"APP_ENV": "dev", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret,
		"CORS_ALLOWED_ORIGINS": "http://[::1]:3000,https://laporan.example:8443,http://laporan.example:443",
	}))
	require.NoError(t, err)
	assert.Equal(t, []string{"http://[::1]:3000", "https://laporan.example:8443", "http://laporan.example:443"}, cfg.AllowedOrigins)
}

// The address of a request is compared without its zone and as plain IPv4. An
// entry that can never match has to stop the start, or the proxy is ignored.
func TestLoadTrustedProxiesCanMatch(t *testing.T) {
	for entry, peer := range map[string]string{
		"fe80::2%eth0":        "fe80::2",
		"::ffff:10.0.0.2":     "10.0.0.2",
		"::ffff:10.0.0.0/104": "10.0.0.2",
	} {
		cfg, err := Load(envFrom(map[string]string{
			"APP_ENV": "dev", "DATABASE_URL": "postgres://localhost/corong", "JWT_SECRET": testSecret, "DATA_SECRET": testDataSecret,
			"TRUSTED_PROXIES": entry,
		}))
		if err != nil {
			assert.ErrorContains(t, err, "TRUSTED_PROXIES", entry)
			continue
		}
		if assert.Len(t, cfg.TrustedProxies, 1, entry) {
			assert.True(t, cfg.TrustedProxies[0].Contains(netip.MustParseAddr(peer)), "%s does not trust %s", entry, peer)
		}
	}
}
