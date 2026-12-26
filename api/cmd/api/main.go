package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata" // imports need timezones, and the host may not have them

	"github.com/alterbeken/corong/api/db"
	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/config"
	"github.com/alterbeken/corong/api/internal/http/handler"
	"github.com/alterbeken/corong/api/internal/http/middleware"
	"github.com/alterbeken/corong/api/internal/platform"
	"github.com/alterbeken/corong/api/internal/repo"
	"github.com/alterbeken/corong/api/internal/service"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	logger := platform.NewLogger(os.Stdout, cfg.Env, cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := platform.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	if cfg.Env == config.EnvProd && len(cfg.ProxySecret) == 0 && len(cfg.TrustedProxies) == 0 {
		logger.Warn("neither PROXY_SECRET nor TRUSTED_PROXIES is set, behind a proxy all visitors share one rate limit")
	}

	store := repo.NewStore(pool)
	// A host that checks new versions before it switches keeps the old one then.
	if err := store.CheckMigrations(ctx, db.LatestMigration()); err != nil {
		return err
	}
	timezones, err := store.Timezones(ctx)
	if err != nil {
		return err
	}
	authService := service.NewAuth(service.AuthConfig{
		Store:  store,
		Tokens: auth.NewAccessTokens(cfg.JWTSecret, time.Now),
		Logger: logger,
		Now:    time.Now,
		NewID:  platform.NewID,

		MaxHashes: cfg.PasswordHashes,
		HashWait:  service.HashWait,

		RegistrationClosed: cfg.RegistrationClosed,
	})

	leads := service.LeadsConfig{
		Store: store, Secret: auth.DataSecret(cfg.DataSecret), Now: time.Now, NewID: platform.NewID,
		MaxExportRows: cfg.ExportMaxRows,
	}

	limits := middleware.NewLimits(middleware.RateLimits(cfg.RateLimits), cfg.TrustedProxies, time.Now, logger)
	router, err := handler.NewRouter(handler.Deps{
		Logger: logger,
		DB:     pool,
		Auth:   authService,
		Orgs: service.NewOrganizations(service.OrganizationsConfig{
			Store: store, Timezones: timezones, Now: time.Now, NewID: platform.NewID,
		}),
		Invites: service.NewInvites(service.InvitesConfig{
			Store: store, Auth: authService, Mailer: newMailer(cfg, logger), NoMail: cfg.Mail.Addr == "", AppURL: cfg.AppURL,
			TakeRecipient: limits.TakeRecipient, Logger: logger, Now: time.Now, NewID: platform.NewID,
		}),
		Reference: service.NewReference(store, time.Now, platform.NewID),
		Leads:     service.NewLeads(leads),
		Ingestion: service.NewIngestion(leads),
		Imports: service.NewImports(service.ImportsConfig{
			LeadsConfig: leads, MaxRows: cfg.ImportMaxRows, MaxRunning: cfg.ImportMaxRunning,
			MaxUploads: cfg.ImportMaxUploads, Timeout: cfg.ImportTimeout,
		}),
		Analytics: service.NewAnalytics(store, time.Now),
		Limits:    limits,
		Origins:   cfg.AllowedOrigins,

		MaxIngests:  cfg.IngestMaxRunning,
		ProxySecret: cfg.ProxySecret,
	})
	if err != nil {
		return err
	}

	srv := newServer(cfg, router, logger)

	serveErr := make(chan error, 1)
	go func() {
		logger.Info("listening", slog.String("addr", cfg.HTTPAddr), slog.String("env", string(cfg.Env)))
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		return fmt.Errorf("http server: %w", err)
	case <-ctx.Done():
	}

	logger.Info("shutting down", slog.Duration("timeout", cfg.ShutdownTimeout))
	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("shutdown: %w", err)
	}
	return nil
}

func newMailer(cfg config.Config, logger *slog.Logger) platform.Mail {
	if cfg.Mail.Addr == "" {
		logger.Warn("SMTP_ADDR is not set, nobody can be invited")
	}
	return platform.Mail{
		Addr: cfg.Mail.Addr, Username: cfg.Mail.Username, Password: cfg.Mail.Password, From: cfg.Mail.From,
		RequireTLS: cfg.Env != config.EnvDev,
	}
}

// How long a client may take to send a request, a file included.
const readTimeout = 30 * time.Second

func newServer(cfg config.Config, router http.Handler, logger *slog.Logger) *http.Server {
	return &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       readTimeout,
		// Counted from the start of the request. The slowest one uploads a file, runs
		// into the timeout for imports and still has to get its answer.
		WriteTimeout: readTimeout + cfg.ImportTimeout + 10*time.Second,
		IdleTimeout:  120 * time.Second,
		ErrorLog:     slog.NewLogLogger(logger.Handler(), slog.LevelWarn),
	}
}
