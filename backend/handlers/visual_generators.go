package handlers

import (
	"slices"
	"strings"
)

// visualOptions is what the user picks for one generation. The server turns it into a request
// body through the generator's build function, so callers never send raw Higgsfield parameters.
type visualOptions struct {
	Generator          string `json:"generator"`
	Tier               string `json:"tier"` // images: draft or final
	Duration           int    `json:"duration"`
	Resolution         string `json:"resolution"`
	Audio              bool   `json:"audio"`
	UseBrandReferences bool   `json:"use_brand_references"`
	UseCurrentVisual   bool   `json:"use_current_visual"`
	Instruction        string `json:"instruction"`
}

type generatorInput struct {
	Prompt     string
	Images     []string // reference image URLs, already uploaded to Higgsfield
	Videos     []string // reference video URLs
	StartImage string   // first frame for image-to-video
	Aspect     string
	Audience   string
	Options    visualOptions
}

type visualGenerator struct {
	Key         string   `json:"key"`
	Label       string   `json:"label"`
	Description string   `json:"description"`
	Kind        string   `json:"kind"` // image or video
	Formats     []string `json:"formats"`
	Tiers       bool     `json:"tiers"`
	Durations   []int    `json:"durations,omitempty"`
	Resolutions []string `json:"resolutions,omitempty"`
	Audio       bool     `json:"audio"`
	StartImage  bool     `json:"needs_start_image"`
	NeedsRefs   bool     `json:"needs_reference"`
	MaxImages   int      `json:"max_images"`
	MaxVideos   int      `json:"max_videos"`
	endpoint    string
	build       func(generatorInput) map[string]any
}

var videoFormats = []string{"story", "reel"}

// Image quality tiers. Draft is the cheap default for review; final is for the approved concept.
var imageTiers = map[string][2]string{"draft": {"medium", "1k"}, "final": {"high", "2k"}}

func marketingStudioImage(key, label, description, endpoint string) visualGenerator {
	return visualGenerator{
		Key: key, Label: label, Description: description, Kind: "image", Tiers: true, MaxImages: 8,
		endpoint: endpoint,
		build: func(in generatorInput) map[string]any {
			tier := imageTiers[in.Options.Tier]
			body := map[string]any{"prompt": in.Prompt, "aspect_ratio": in.Aspect, "quality": tier[0], "resolution": tier[1]}
			if len(in.Images) > 0 {
				body["image_urls"] = in.Images
			}
			return body
		},
	}
}

// visualGenerators lists only Higgsfield endpoints whose request schemas are documented.
var visualGenerators = []visualGenerator{
	marketingStudioImage("ms-flare", "Marketing Studio 2.5 Flare", "Newest Marketing Studio image model. Campaign and product images.", "/marketing-studio/image/flare"),
	marketingStudioImage("ms-sunburst", "Marketing Studio 2.5 Sunburst", "Alternative 2.5 look for campaign images. Try it when Flare misses the mood.", "/marketing-studio/image/sunburst"),
	marketingStudioImage("ms-alpha", "Marketing Studio 2.0 Alpha", "Earlier Marketing Studio model. Good at editing from reference images.", "/marketing-studio/image"),
	{
		Key: "ads-studio", Label: "Ads Studio", Description: "Turns the brief into a finished ad concept. Fixed 2k, high quality.",
		Kind: "image", MaxImages: 8, endpoint: "/higgsfield/ads-studio/v1.0",
		build: func(in generatorInput) map[string]any {
			body := map[string]any{
				"prompt": in.Prompt, "aspect_ratio": in.Aspect, "batch_size": 1, "language": "en",
				"niche": "Photoreal 3D, product configurators and retail kiosks for premium brands",
			}
			if in.Audience != "" {
				body["target_audience"] = truncate(in.Audience, 2_000)
			}
			if len(in.Images) > 0 {
				body["image_urls"] = in.Images
			}
			return body
		},
	},
	{
		Key: "seedance-i2v", Label: "Seedance 2.0 · image to video", Description: "Animates a start frame (the current visual or a reference image) into a short clip.",
		Kind: "video", Formats: videoFormats, Durations: []int{5, 8, 10, 15}, Resolutions: []string{"480p", "720p", "1080p"}, Audio: true, StartImage: true,
		endpoint: "/bytedance/seedance-2.0/image-to-video",
		build: func(in generatorInput) map[string]any {
			return map[string]any{
				"image_url": in.StartImage, "prompt": in.Prompt, "duration": in.Options.Duration,
				"resolution": in.Options.Resolution, "generate_audio": in.Options.Audio,
			}
		},
	},
	{
		Key: "seedance-ref", Label: "Seedance 2.0 · from references", Description: "Builds a clip from your reference images and videos.",
		Kind: "video", Formats: videoFormats, Durations: []int{5, 8, 10, 15}, Resolutions: []string{"480p", "720p", "1080p"}, Audio: true, NeedsRefs: true,
		MaxImages: 9, MaxVideos: 3, endpoint: "/bytedance/seedance-2.0/reference-to-video",
		build: func(in generatorInput) map[string]any {
			body := map[string]any{
				"prompt": in.Prompt, "duration": in.Options.Duration, "resolution": in.Options.Resolution,
				"aspect_ratio": in.Aspect, "generate_audio": in.Options.Audio,
			}
			if len(in.Images) > 0 {
				body["image_urls"] = in.Images
			}
			if len(in.Videos) > 0 {
				body["video_urls"] = in.Videos
			}
			return body
		},
	},
	{
		Key: "kling-turbo-i2v", Label: "Kling 2.5 Turbo · image to video", Description: "Fast, simple animation of a start frame. 5 or 10 seconds.",
		Kind: "video", Formats: videoFormats, Durations: []int{5, 10}, StartImage: true,
		endpoint: "/kling-video/v2.5-turbo/standard/image-to-video",
		build: func(in generatorInput) map[string]any {
			return map[string]any{"prompt": in.Prompt, "image_url": in.StartImage, "duration": in.Options.Duration}
		},
	},
}

func findGenerator(key string) (visualGenerator, bool) {
	for _, generator := range visualGenerators {
		if generator.Key == key {
			return generator, true
		}
	}
	return visualGenerator{}, false
}

func (g visualGenerator) offeredFor(format string) bool {
	return len(g.Formats) == 0 || slices.Contains(g.Formats, format)
}

// defaultGenerator is the cheapest sensible choice for a format: images for feed posts, video for reels.
func defaultGenerator(format string) string {
	if format == "reel" {
		return "seedance-i2v"
	}
	return "ms-flare"
}

// normalize fills defaults and clamps every option to what the generator allows.
func (g visualGenerator) normalize(options visualOptions) visualOptions {
	if g.Tiers {
		if _, ok := imageTiers[options.Tier]; !ok {
			options.Tier = "draft"
		}
	} else {
		options.Tier = ""
	}
	if len(g.Durations) > 0 {
		if !slices.Contains(g.Durations, options.Duration) {
			options.Duration = g.Durations[0]
		}
	} else {
		options.Duration = 0
	}
	if len(g.Resolutions) > 0 {
		if !slices.Contains(g.Resolutions, options.Resolution) {
			options.Resolution = "720p"
		}
	} else {
		options.Resolution = ""
	}
	options.Audio = g.Audio && options.Audio
	options.Instruction = truncate(strings.TrimSpace(options.Instruction), 1_000)
	return options
}
