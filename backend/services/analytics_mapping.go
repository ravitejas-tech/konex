package services

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	maxPostTitleRunes = 120
	// ponytail: the Data API has no Shorts flag, so any upload of 3 minutes or less counts as a Short.
	// A short landscape video gets the wrong label. Upgrade if the API adds a flag or the label drives decisions.
	maxShortSeconds = 180
)

// AnalyticsPost is the platform-neutral shape of one published post.
// A metric key missing from Metrics means the platform did not report it.
type AnalyticsPost struct {
	Platform, ExternalID, ContentType, Title, Caption, Permalink, ThumbnailURL string
	PostedAt                                                                   time.Time
	Metrics                                                                    map[string]int
}

func MapInstagramMedia(m InstagramMedia) AnalyticsPost {
	contentType := "video"
	switch {
	case m.MediaProductType == "REELS":
		contentType = "reel"
	case m.MediaType == "IMAGE":
		contentType = "image"
	case m.MediaType == "CAROUSEL_ALBUM":
		contentType = "carousel"
	}
	thumb := m.ThumbnailURL
	if thumb == "" {
		thumb = m.MediaURL
	}
	title, _, _ := strings.Cut(m.Caption, "\n")
	if r := []rune(title); len(r) > maxPostTitleRunes {
		title = string(r[:maxPostTitleRunes])
	}
	return AnalyticsPost{
		Platform: "instagram", ExternalID: m.ID, ContentType: contentType, Title: title,
		Caption: m.Caption, Permalink: m.Permalink, ThumbnailURL: thumb, PostedAt: m.Timestamp,
		Metrics: presentMetrics(map[string]*int{"likes": m.LikeCount, "comments": m.CommentsCount}),
	}
}

// MapYouTubeVideo returns false for videos that are not public and finished.
func MapYouTubeVideo(v YouTubeVideo) (AnalyticsPost, bool) {
	if v.PrivacyStatus != "public" || v.LiveBroadcastContent == "upcoming" || v.LiveBroadcastContent == "live" {
		return AnalyticsPost{}, false
	}
	contentType := "video"
	if secs, ok := ParseISODuration(v.Duration); ok && secs <= maxShortSeconds {
		contentType = "short"
	}
	postedAt, _ := time.Parse(time.RFC3339, v.PublishedAt)
	return AnalyticsPost{
		Platform: "youtube", ExternalID: v.ID, ContentType: contentType, Title: v.Title,
		Caption: v.Description, Permalink: "https://www.youtube.com/watch?v=" + v.ID,
		ThumbnailURL: v.ThumbnailURL, PostedAt: postedAt,
		Metrics: presentMetrics(map[string]*int{"views": v.ViewCount, "likes": v.LikeCount, "comments": v.CommentCount}),
	}, true
}

func presentMetrics(counts map[string]*int) map[string]int {
	metrics := map[string]int{}
	for k, n := range counts {
		if n != nil {
			metrics[k] = *n
		}
	}
	return metrics
}

var isoDuration = regexp.MustCompile(`^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$`)

// ParseISODuration reads the time part of an ISO 8601 duration such as PT5M30S.
// Day forms such as P0D, which YouTube sends for live streams, return false.
func ParseISODuration(s string) (seconds int, ok bool) {
	m := isoDuration.FindStringSubmatch(s)
	if m == nil || s == "PT" {
		return 0, false
	}
	for i, unit := range []int{3600, 60, 1} {
		n, _ := strconv.Atoi(m[i+1])
		seconds += n * unit
	}
	return seconds, true
}
