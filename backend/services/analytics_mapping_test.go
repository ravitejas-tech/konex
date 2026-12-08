package services

import (
	"strings"
	"testing"
	"time"
)

func intPtr(n int) *int { return &n }

func TestMapInstagramMediaTypes(t *testing.T) {
	cases := []struct{ product, mediaType, want string }{
		{"REELS", "VIDEO", "reel"},
		{"FEED", "IMAGE", "image"},
		{"FEED", "CAROUSEL_ALBUM", "carousel"},
		{"FEED", "VIDEO", "video"},
	}
	for _, c := range cases {
		got := MapInstagramMedia(InstagramMedia{MediaProductType: c.product, MediaType: c.mediaType})
		if got.ContentType != c.want || got.Platform != "instagram" {
			t.Errorf("%s/%s: got %q on %q, want %q", c.product, c.mediaType, got.ContentType, got.Platform, c.want)
		}
	}
}

func TestMapInstagramMediaTitle(t *testing.T) {
	long := strings.Repeat("é", 300)
	cases := []struct{ caption, want string }{
		{"Line one\nLine two", "Line one"},
		{long + "\nrest", strings.Repeat("é", 120)},
		{"", ""},
	}
	for _, c := range cases {
		if got := MapInstagramMedia(InstagramMedia{Caption: c.caption}).Title; got != c.want {
			t.Errorf("caption %.20q: got %q, want %q", c.caption, got, c.want)
		}
	}
}

func TestMapInstagramMediaMetrics(t *testing.T) {
	ts := time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)
	m := MapInstagramMedia(InstagramMedia{ID: "1", Permalink: "p", MediaURL: "media", Timestamp: ts, LikeCount: intPtr(830), CommentsCount: intPtr(41)})
	if len(m.Metrics) != 2 || m.Metrics["likes"] != 830 || m.Metrics["comments"] != 41 {
		t.Errorf("bad metrics: %v", m.Metrics)
	}
	if m.ThumbnailURL != "media" || m.ExternalID != "1" || m.Permalink != "p" || !m.PostedAt.Equal(ts) {
		t.Errorf("bad fields: %+v", m)
	}
	m = MapInstagramMedia(InstagramMedia{ThumbnailURL: "thumb", MediaURL: "media"})
	if len(m.Metrics) != 0 || m.ThumbnailURL != "thumb" {
		t.Errorf("nil counts must be absent: %+v", m)
	}
}

func TestMapYouTubeVideo(t *testing.T) {
	base := YouTubeVideo{ID: "abc", Title: "T", Description: "D", PublishedAt: "2024-01-02T03:04:05Z", Duration: "PT45S", PrivacyStatus: "public", LiveBroadcastContent: "none", ThumbnailURL: "th", ViewCount: intPtr(10), CommentCount: intPtr(2)}
	p, ok := MapYouTubeVideo(base)
	if !ok || p.ContentType != "short" || p.Platform != "youtube" || p.ExternalID != "abc" || p.Caption != "D" || p.Title != "T" || p.ThumbnailURL != "th" {
		t.Fatalf("bad post: %+v ok=%v", p, ok)
	}
	if p.Permalink != "https://www.youtube.com/watch?v=abc" || !p.PostedAt.Equal(time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)) {
		t.Errorf("bad permalink or time: %+v", p)
	}
	if _, has := p.Metrics["likes"]; has || p.Metrics["views"] != 10 || p.Metrics["comments"] != 2 {
		t.Errorf("bad metrics: %v", p.Metrics)
	}

	for duration, want := range map[string]string{"PT3M1S": "video", "PT3M": "short", "P0D": "video"} {
		v := base
		v.Duration = duration
		if p, ok := MapYouTubeVideo(v); !ok || p.ContentType != want {
			t.Errorf("%s: got %q ok=%v, want %q", duration, p.ContentType, ok, want)
		}
	}
	for name, mutate := range map[string]func(*YouTubeVideo){
		"unlisted": func(v *YouTubeVideo) { v.PrivacyStatus = "unlisted" },
		"private":  func(v *YouTubeVideo) { v.PrivacyStatus = "private" },
		"upcoming": func(v *YouTubeVideo) { v.LiveBroadcastContent = "upcoming" },
		"live":     func(v *YouTubeVideo) { v.LiveBroadcastContent = "live" },
	} {
		v := base
		mutate(&v)
		if _, ok := MapYouTubeVideo(v); ok {
			t.Errorf("%s: want ok == false", name)
		}
	}
}

func TestParseISODuration(t *testing.T) {
	cases := []struct {
		in   string
		want int
		ok   bool
	}{
		{"PT5M30S", 330, true},
		{"PT1H", 3600, true},
		{"PT59S", 59, true},
		{"P0D", 0, false},
		{"", 0, false},
	}
	for _, c := range cases {
		if got, ok := ParseISODuration(c.in); got != c.want || ok != c.ok {
			t.Errorf("%q: got (%d,%v), want (%d,%v)", c.in, got, ok, c.want, c.ok)
		}
	}
}
