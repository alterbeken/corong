package domain

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestRoleMatrix(t *testing.T) {
	tests := []struct {
		perm    Permission
		allowed []Role
	}{
		{PermOrgRead, []Role{RoleOwner, RoleAdmin, RoleViewer}},
		{PermOrgUpdate, []Role{RoleOwner, RoleAdmin}},
		{PermMembersRead, []Role{RoleOwner, RoleAdmin}},
		{Permission("made:up"), nil},
	}
	for _, tt := range tests {
		for _, role := range []Role{RoleOwner, RoleAdmin, RoleViewer, "", "root"} {
			t.Run(string(tt.perm)+" as "+string(role), func(t *testing.T) {
				err := Actor{Role: role}.Require(tt.perm)
				if slices.Contains(tt.allowed, role) {
					assert.NoError(t, err)
				} else {
					assert.ErrorIs(t, err, ErrForbidden)
				}
			})
		}
	}
}
