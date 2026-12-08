package handlers

import (
	"database/sql"
	"errors"
	"fmt"
	"slices"

	"github.com/pocketbase/pocketbase/core"
)

func UserRole(app core.App, user *core.Record) (*core.Record, error) {
	if user == nil || user.GetString("role") == "" {
		return nil, sql.ErrNoRows
	}
	return app.FindRecordById("roles", user.GetString("role"))
}

func RequireAdminRole(e *core.RequestEvent) error {
	role, err := UserRole(e.App, e.Auth)
	if errors.Is(err, sql.ErrNoRows) {
		return e.ForbiddenError("An admin role is required.", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not resolve your role.", err)
	}
	if role.GetString("name") != "admin" {
		return e.ForbiddenError("An admin role is required.", nil)
	}
	return nil
}

func UserHasModule(app core.App, user *core.Record, module string) (bool, error) {
	role, err := UserRole(app, user)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return slices.Contains(role.GetStringSlice("modules"), module), nil
}

func RequireUserModule(e *core.RequestEvent, module string) error {
	if e.Auth == nil {
		return e.UnauthorizedError("Authentication is required.", nil)
	}
	allowed, err := UserHasModule(e.App, e.Auth, module)
	if err != nil {
		return e.InternalServerError("Could not resolve module access from role permissions.", err)
	}
	if allowed {
		return nil
	}
	return e.ForbiddenError(
		fmt.Sprintf("Access denied: module %q is not available for role %q.", module, e.Auth.GetString("role")),
		nil,
	)
}
