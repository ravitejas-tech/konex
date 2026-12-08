package handlers

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

const defaultCompanyStamp = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><circle cx="80" cy="80" r="74" fill="none" stroke="%231e293b" stroke-width="4" stroke-dasharray="8 4"/><circle cx="80" cy="80" r="66" fill="none" stroke="%231e293b" stroke-width="2"/><text x="80" y="76" font-family="Arial, sans-serif" font-weight="bold" font-size="12" fill="%231e293b" text-anchor="middle">THOB 3D STUDIOS</text><text x="80" y="94" font-family="Arial, sans-serif" font-weight="bold" font-size="10" fill="%231e293b" text-anchor="middle">OFFICIAL SEAL</text></svg>`

func RegisterSignatureRoutes(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		group := e.Router.Group("/api")
		group.GET("/signatures", listUserSignatures).Bind(apis.RequireAuth("users"))
		group.POST("/signatures", createUserSignature).Bind(apis.RequireAuth("users"))
		group.DELETE("/signatures/{id}", deleteUserSignature).Bind(apis.RequireAuth("users"))
		group.GET("/signatures/stamps", listCompanyStamps).Bind(apis.RequireAuth("users"))
		group.POST("/signatures/stamps", createCompanyStamp).Bind(apis.RequireAuth("users"))
		return e.Next()
	})
}

func listUserSignatures(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "proposals"); err != nil {
		return err
	}
	records, err := e.App.FindRecordsByFilter(
		"user_signatures",
		"username = {:username}",
		"-created",
		0,
		0,
		dbx.Params{"username": e.Auth.GetString("username")},
	)
	if err != nil {
		return e.InternalServerError("Failed to load signatures.", err)
	}
	return e.JSON(http.StatusOK, records)
}

func createUserSignature(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "proposals"); err != nil {
		return err
	}
	var input struct {
		Title     string `json:"title"`
		ImageData string `json:"image_data"`
		IsDefault bool   `json:"is_default"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid signature data.", err)
	}
	if !strings.HasPrefix(input.ImageData, "data:image/") || len(input.ImageData) > 10_000_000 {
		return e.BadRequestError("Signature image must be a valid image data URI under 10 MB.", nil)
	}
	if strings.TrimSpace(input.Title) == "" {
		input.Title = "My Digital Signature"
	}

	var signature *core.Record
	if err := e.App.RunInTransaction(func(txApp core.App) error {
		if input.IsDefault {
			records, err := txApp.FindRecordsByFilter(
				"user_signatures",
				"username = {:username} && is_default = true",
				"",
				0,
				0,
				dbx.Params{"username": e.Auth.GetString("username")},
			)
			if err != nil {
				return fmt.Errorf("find existing default signatures: %w", err)
			}
			for _, record := range records {
				record.Set("is_default", false)
				if err := txApp.Save(record); err != nil {
					return fmt.Errorf("unset previous default signature: %w", err)
				}
			}
		}
		collection, err := txApp.FindCollectionByNameOrId("user_signatures")
		if err != nil {
			return fmt.Errorf("find signature collection: %w", err)
		}
		signature = core.NewRecord(collection)
		signature.Set("username", e.Auth.GetString("username"))
		signature.Set("title", input.Title)
		signature.Set("image_data", input.ImageData)
		signature.Set("is_default", input.IsDefault)
		return txApp.Save(signature)
	}); err != nil {
		return e.InternalServerError("Could not save signature.", err)
	}
	return e.JSON(http.StatusCreated, signature)
}

func deleteUserSignature(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "proposals"); err != nil {
		return err
	}
	record, err := e.App.FindRecordById("user_signatures", e.Request.PathValue("id"))
	if err != nil || record.GetString("username") != e.Auth.GetString("username") {
		return e.NotFoundError("Signature not found.", err)
	}
	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Could not delete signature.", err)
	}
	return e.NoContent(http.StatusNoContent)
}

func listCompanyStamps(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "proposals"); err != nil {
		return err
	}
	var records []*core.Record
	if err := e.App.RunInTransaction(func(txApp core.App) error {
		var err error
		records, err = txApp.FindRecordsByFilter("company_stamps", "is_active = true", "-created", 0, 0)
		if err != nil || len(records) > 0 {
			return err
		}
		collection, err := txApp.FindCollectionByNameOrId("company_stamps")
		if err != nil {
			return fmt.Errorf("find company stamp collection: %w", err)
		}
		record := core.NewRecord(collection)
		record.Set("title", "THOB 3D Studios Official Seal")
		record.Set("image_data", defaultCompanyStamp)
		record.Set("is_active", true)
		record.Set("created_by", "system")
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("save default company stamp: %w", err)
		}
		records = []*core.Record{record}
		return nil
	}); err != nil {
		return e.InternalServerError("Failed to load company stamps.", err)
	}
	return e.JSON(http.StatusOK, records)
}

func createCompanyStamp(e *core.RequestEvent) error {
	if err := RequireUserModule(e, "proposals"); err != nil {
		return err
	}
	if err := RequireAdminRole(e); err != nil {
		return err
	}
	var input struct {
		Title     string `json:"title"`
		ImageData string `json:"image_data"`
	}
	if err := e.BindBody(&input); err != nil {
		return e.BadRequestError("Invalid company stamp data.", err)
	}
	if strings.TrimSpace(input.Title) == "" || !strings.HasPrefix(input.ImageData, "data:image/") || len(input.ImageData) > 10_000_000 {
		return e.BadRequestError("A title and valid image data URI under 10 MB are required.", nil)
	}
	collection, err := e.App.FindCollectionByNameOrId("company_stamps")
	if err != nil {
		return e.InternalServerError("Could not load the company stamp collection.", err)
	}
	record := core.NewRecord(collection)
	record.Set("title", strings.TrimSpace(input.Title))
	record.Set("image_data", input.ImageData)
	record.Set("is_active", true)
	record.Set("created_by", e.Auth.GetString("username"))
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Could not save company stamp.", err)
	}
	return e.JSON(http.StatusCreated, record)
}
