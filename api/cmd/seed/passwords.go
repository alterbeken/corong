package main

import (
	"errors"
	"fmt"

	"github.com/alterbeken/corong/api/internal/auth"
	"github.com/alterbeken/corong/api/internal/config"
)

// Public, so it is only used where nobody else can sign in.
const localPassword = "kopi tubruk pagi" //nolint:gosec // see above

type passwords struct{ owner, viewer string }

// readPasswords wants two different ones in prod. The one of the read-only accounts
// is shown to everyone who tries the demo, and with it nobody may get in as an owner.
func readPasswords(env config.Env, getenv func(string) string) (passwords, error) {
	p := passwords{owner: getenv("SEED_PASSWORD"), viewer: getenv("SEED_VIEWER_PASSWORD")}
	if env == config.EnvDev && p == (passwords{}) {
		return passwords{owner: localPassword, viewer: localPassword}, nil
	}
	if p.owner == "" || p.viewer == "" {
		return p, errors.New("SEED_PASSWORD and SEED_VIEWER_PASSWORD: both are required, the first for the owners and the second for the read-only accounts")
	}
	if p.owner == p.viewer {
		return p, errors.New("SEED_VIEWER_PASSWORD: must not be the same as SEED_PASSWORD, or everyone who tries the demo can sign in as an owner")
	}
	if env != config.EnvDev && p.owner == localPassword {
		return p, errors.New("SEED_PASSWORD: must not be the public password of the local demo")
	}
	for name, password := range map[string]string{"SEED_PASSWORD": p.owner, "SEED_VIEWER_PASSWORD": p.viewer} {
		if err := auth.CheckPassword(password, ""); err != nil {
			return p, fmt.Errorf("%s: %w", name, err)
		}
	}
	return p, nil
}
