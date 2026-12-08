package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/tools/types"
)

func init() {
	m.Register(createBrandKnowledge, nil)
}

var brandKnowledgeCategories = []string{
	"business", "offerings", "audience", "positioning", "voice", "visual", "channels", "proof", "rules", "learned",
}

type brandKnowledgeSeed struct {
	title, category, content string
}

// Sourced from https://thob.studio. Pricing, brand colours and typefaces are not published
// there, so they are deliberately absent rather than guessed.
var brandKnowledgeSeeds = []brandKnowledgeSeed{
	{"What thob is", "business", `thob 3D studios private limited, based in Pune, India, serving brands in the US and Europe. A 3D studio that builds "phygital" experiences (online, in store and at home) for premium brands. Core idea: one 3D master model of each product feeds every customer touchpoint. The team describes itself as 3D specialists, commerce engineers and creative directors.
thob is NOT a clothing or menswear brand. Menswear and furniture are industries thob serves.`},
	{"Marketing goal", "rules", `Every campaign must support thob's own sales and marketing: generate qualified inbound leads from premium brands and retailers and move them toward the primary conversion, booking a consultation (contact-sales page). Plan content and phases around lead generation and conversion for thob's services, never around selling a client's products.`},
	{"Offerings", "offerings", `1. 3D configurator: customers choose materials, colours and options and see the result in real time. Best for made-to-measure and multi-variant products.
2. 3D visualiser: photorealistic, interactive product views that replace or extend product photography.
3. Retail kiosk: interactive showroom screens carrying the full range, updated across stores at once. Menswear and furniture versions exist.
4. Marketing renders: campaign-ready images and video made from the same 3D asset, for launches, catalogues and ads.
5. Nimbus: turns configurations into structured orders, with staff and customer management.
6. AR: customers place products in their own space before buying. Listed as coming soon.
7. Virtual try-on: planned, not live. Do not promote it as available.
Platform for in-house teams and agencies: Builder, Market (template library), AI in Builder (first draft of a configurator), Nimbus.
Integrations: Shopify app, WooCommerce plugin, PrestaShop module, custom embed/SDK.`},
	{"Target audience", "audience", `Online and D2C brands; showrooms and multi-store retailers; made-to-measure and bespoke houses; manufacturers; agencies and creative partners.
Buyers are founders, e-commerce and digital heads, retail and merchandising leads, and creative directors at premium brands. Primary markets: US and Europe.`},
	{"Positioning and USPs", "positioning", `Tagline (use exactly): "phygital 3D experiences for premium brands." Hero line: premium 3D experiences for retail commerce. Promise: studio-grade 3D combined with commerce technology; precision and faithfulness to the physical product.
USPs: one 3D master drives every touchpoint (web, kiosk, AR, campaigns, orders); studio-as-production-partner, so clients get 3D without building an internal 3D team; works with existing stores; self-serve platform plus custom assets made exclusively for a brand.
Pricing is not published; prospects are directed to book a consultation. Never state prices.`},
	{"Voice and tone", "voice", `Confident and concise. Short declarative lines, sentence fragments, lowercase-leaning headlines for a modern, understated feel. Benefit-led ("fall for your product before they can touch it"). Craft vocabulary: precision, faithful, bespoke, made-for-you. Avoid hype, exclamation marks, generic marketing clichés and buzzwords.`},
	{"Visual style", "visual", `Inferred from the site: dark, moody imagery with product-first 3D renders and photography (for example a perfume bottle on a dark stage with red light and smoke), store-floor photos for the kiosk, simple monochrome-leaning client logos, minimal lowercase headlines with a thin underline rule. Exact brand colours and typefaces are not documented yet; an admin should add them.`},
	{"Channels and calls to action", "channels", `Social: LinkedIn (linkedin.com/company/thob.studio), Instagram (@thob.studio), Facebook, X (@thobstudio). Blog: blogs.thob.studio. Template library: market.thob.studio.
Primary CTA: "book a consultation →". Secondary: "partner with thob →", "explore configurators →", "explore the retail kiosk →", "explore marketing renders →", "browse templates →".`},
	{"Proof and clients", "proof", `Named clients: The Shirt Dandy, Loomiere, Ethaza, Brooks, Sartoria Vienna, Boingg, Velocitta, Yale. Testimonials: Ethaza's Viren Mehta, "the 3D interactive preview turned hesitation into excitement"; Boingg's Dhruvan Barar praised seeing furniture in different styles and colours; Loomiere's Nikhil John Verghese described the 3D customizer as a clear, interactive way to personalise choices; clients also credit the kiosk with improving sales conversations. No published metrics or case-study numbers: never invent statistics.`},
}

// createBrandKnowledge adds the admin-only memory store that campaign planning reads from.
func createBrandKnowledge(app core.App) error {
	if _, err := app.FindCollectionByNameOrId("brand_knowledge"); err == nil {
		return nil
	}
	collection := core.NewBaseCollection("brand_knowledge")
	collection.Fields.Add(
		&core.TextField{Name: "title", Required: true, Max: 200},
		&core.SelectField{Name: "category", Values: brandKnowledgeCategories, MaxSelect: 1, Required: true},
		&core.TextField{Name: "content", Required: true, Max: 20_000},
		&core.SelectField{Name: "source", Values: []string{"website", "manual", "learned"}, MaxSelect: 1},
		&core.BoolField{Name: "is_active"},
		&core.NumberField{Name: "sort_order"},
		&core.AutodateField{Name: "created", OnCreate: true},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	// Admin only; the campaign planner reads it server-side.
	rule := types.Pointer(adminRoleRule)
	collection.ListRule, collection.ViewRule = rule, rule
	collection.CreateRule, collection.UpdateRule, collection.DeleteRule = rule, rule, rule
	if err := app.Save(collection); err != nil {
		return fmt.Errorf("create brand_knowledge collection: %w", err)
	}

	for i, seed := range brandKnowledgeSeeds {
		record := core.NewRecord(collection)
		record.Set("title", seed.title)
		record.Set("category", seed.category)
		record.Set("content", seed.content)
		record.Set("source", "website")
		record.Set("is_active", true)
		record.Set("sort_order", i*10)
		if err := app.Save(record); err != nil {
			return fmt.Errorf("seed brand knowledge %q: %w", seed.title, err)
		}
	}
	return nil
}
