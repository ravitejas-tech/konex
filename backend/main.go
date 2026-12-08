package main

import (
	"log"
	"os"

	"github.com/joho/godotenv"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/osutils"

	"github.com/thob/scoutr/backend/handlers"
	_ "github.com/thob/scoutr/backend/migrations"
	"github.com/thob/scoutr/backend/services"
)

func main() {
	// Local development only (`go run`): pick up backend/.env. Real env vars win; built binaries never read it.
	if osutils.IsProbablyGoRun() {
		_ = godotenv.Load()
	}

	dataDir := os.Getenv("PB_DATA_DIR")
	if dataDir == "" {
		dataDir = "./pb_data"
	}
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: dataDir})

	handlers.RegisterVPIRoutes(app)
	handlers.RegisterDomainRoutes(app)
	handlers.RegisterSenderRoutes(app)
	handlers.RegisterSignatureRoutes(app)
	handlers.RegisterPipelineRoutes(app)
	handlers.RegisterAITemplateRoutes(app)
	handlers.RegisterCampaignAIRoutes(app)
	handlers.RegisterCampaignLearningRoutes(app)
	handlers.RegisterCampaignSkillRoutes(app)
	handlers.RegisterCampaignCalendarRoutes(app)
	handlers.RegisterCalendarApproval(app)
	handlers.RegisterPostGenerationRoutes(app)
	handlers.RegisterPostVisualRoutes(app)
	handlers.RegisterEmailRoutes(app)
	handlers.RegisterEmailListRoutes(app)
	handlers.RegisterProposalRoutes(app)
	handlers.RegisterExpleeRoutes(app)
	handlers.RegisterAnalyticsRoutes(app)
	handlers.RegisterUserHooks(app)
	handlers.RegisterLeadHooks(app)
	services.RegisterReminderScheduler(app)
	services.RegisterSampleData(app)
	services.RegisterExpleeSync(app)
	services.RegisterAnalyticsSync(app)

	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		Automigrate: osutils.IsProbablyGoRun(),
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
