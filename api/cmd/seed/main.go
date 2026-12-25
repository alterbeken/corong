// seed fills a database with two demo businesses, or renews them.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"time"
	_ "time/tzdata" // Windows has none

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/config"
	"github.com/alterbeken/corong/api/internal/platform"
	"github.com/alterbeken/corong/api/internal/seed"
)

var scales = map[string]int{"small": 50_000, "large": 1_000_000}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	number := flag.Uint64("seed", 1, "the same number and date give the same leads")
	scale := flag.String("scale", "small", "small (50,000 leads) or large (1,000,000)")
	untilText := flag.String("until", time.Now().Format(time.DateOnly), "first day without leads, the history covers the 18 months before it")
	replace := flag.Bool("replace", false, "delete the two demo organizations and make them again, so that their history ends today")
	flag.Parse()

	leads, ok := scales[*scale]
	if !ok {
		return fmt.Errorf("unknown scale %q", *scale)
	}
	until, err := time.Parse(time.DateOnly, *untilText)
	if err != nil {
		return fmt.Errorf("until: %w", err)
	}
	cfg, err := config.LoadSeed(os.Getenv)
	if err != nil {
		return err
	}
	passwords, err := readPasswords(cfg.Env, os.Getenv)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	pool, err := platform.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	start := time.Now()
	accounts, err := seed.Run(ctx, pool, seed.Options{
		Seed: *number, Leads: leads, Until: until, Secret: auth.DataSecret(cfg.DataSecret),
		OwnerPassword: passwords.owner, ViewerPassword: passwords.viewer, Replace: *replace,
	})
	if errors.Is(err, seed.ErrAlreadySeeded) {
		fmt.Println("The demo organizations are already there, nothing changed. To renew them, add -replace.")
		return nil
	}
	if err != nil {
		return err
	}
	fmt.Printf("Added %d leads in %s. Demo accounts:\n", leads, time.Since(start).Round(time.Second))
	for _, a := range accounts {
		fmt.Printf("  %-14s %-7s %s\n", a.Organization, a.Role, a.Email)
	}
	if passwords.owner == localPassword {
		fmt.Printf("Password: %s\n", localPassword)
	}
	return nil
}
