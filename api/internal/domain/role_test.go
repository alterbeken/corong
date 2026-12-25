package domain

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestMayAppoint(t *testing.T) {
	allowed := map[Role][]Role{
		RoleOwner: {RoleOwner, RoleAdmin, RoleViewer},
		RoleAdmin: {RoleAdmin, RoleViewer},
	}
	for _, role := range []Role{RoleOwner, RoleAdmin, RoleViewer, "", "root"} {
		for _, other := range []Role{RoleOwner, RoleAdmin, RoleViewer, "", "root"} {
			assert.Equal(t, slices.Contains(allowed[role], other), role.MayAppoint(other), "%q appoints %q", role, other)
		}
	}
}

func TestRoleMatrix(t *testing.T) {
	tests := []struct {
		perm    Permission
		allowed []Role
	}{
		{PermOrgRead, []Role{RoleOwner, RoleAdmin, RoleViewer}},
		{PermOrgUpdate, []Role{RoleOwner, RoleAdmin}},
		{PermMembersRead, []Role{RoleOwner, RoleAdmin}},
		{PermMembersManage, []Role{RoleOwner, RoleAdmin}},
		{PermAuditRead, []Role{RoleOwner, RoleAdmin}},
		{PermReferenceRead, []Role{RoleOwner, RoleAdmin, RoleViewer}},
		{PermReferenceWrite, []Role{RoleOwner, RoleAdmin}},
		{PermLeadsRead, []Role{RoleOwner, RoleAdmin, RoleViewer}},
		{PermLeadsWrite, []Role{RoleOwner, RoleAdmin}},
		{PermLeadsDelete, []Role{RoleOwner, RoleAdmin}},
		{PermImport, []Role{RoleOwner, RoleAdmin}},
		{PermAnalyticsRead, []Role{RoleOwner, RoleAdmin, RoleViewer}},
		{PermPhonesRead, []Role{RoleOwner, RoleAdmin}},
		{PermAPIKeysManage, []Role{RoleOwner, RoleAdmin}},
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
