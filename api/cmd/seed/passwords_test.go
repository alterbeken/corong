package main

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/alterbeken/corong/api/internal/config"
)

func TestReadPasswords(t *testing.T) {
	const owner, viewer = "sebelas gajah menari", "lihat lihat saja dulu"
	tests := []struct {
		name          string
		env           config.Env
		owner, viewer string
		want          passwords
		problem       string
	}{
		{"nothing set in dev", config.EnvDev, "", "", passwords{localPassword, localPassword}, ""},
		{"two in dev", config.EnvDev, owner, viewer, passwords{owner, viewer}, ""},
		{"two in prod", config.EnvProd, owner, viewer, passwords{owner, viewer}, ""},
		{"nothing set in prod", config.EnvProd, "", "", passwords{}, "both are required"},
		{"no owner", config.EnvProd, "", viewer, passwords{}, "both are required"},
		{"no viewer", config.EnvProd, owner, "", passwords{}, "both are required"},
		{"no viewer in dev", config.EnvDev, owner, "", passwords{}, "both are required"},
		{"the same in prod", config.EnvProd, viewer, viewer, passwords{}, "must not be the same"},
		{"the same in dev", config.EnvDev, viewer, viewer, passwords{}, "must not be the same"},
		{"the local one for owners", config.EnvProd, localPassword, viewer, passwords{}, "public password"},
		{"a short one", config.EnvProd, owner, "demo", passwords{}, "SEED_VIEWER_PASSWORD: invalid input"},
		{"a common one", config.EnvProd, "1234567890", viewer, passwords{}, "SEED_PASSWORD: invalid input"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := map[string]string{"SEED_PASSWORD": tt.owner, "SEED_VIEWER_PASSWORD": tt.viewer}
			got, err := readPasswords(tt.env, func(key string) string { return env[key] })
			if tt.problem == "" {
				assert.NoError(t, err)
				assert.Equal(t, tt.want, got)
				return
			}
			assert.ErrorContains(t, err, tt.problem)
			assert.NotContains(t, err.Error(), owner)
		})
	}
}
