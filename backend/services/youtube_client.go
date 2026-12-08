package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	defaultYouTubeAPIBase  = "https://www.googleapis.com/youtube/v3"
	defaultYouTubeTokenURL = "https://oauth2.googleapis.com/token"
	youtubeVideoBatchSize  = 50
)

var (
	// ErrReconnectRequired marks a platform answer that rejects the saved token.
	ErrReconnectRequired = errors.New("the platform rejected the saved token; reconnect required")
	ErrNoYouTubeChannel  = errors.New("this Google account has no YouTube channel")
)

// YouTubeClient calls the YouTube Data API and the Google token endpoint.
type YouTubeClient struct {
	APIBase  string
	TokenURL string
	HTTP     *http.Client
}

type YouTubeChannel struct{ ID, Title, UploadsPlaylistID string }

// YouTubeVideo counts are pointers because YouTube omits a count the owner hides.
type YouTubeVideo struct {
	ID, Title, Description, PublishedAt, Duration, PrivacyStatus, LiveBroadcastContent, ThumbnailURL string
	ViewCount, LikeCount, CommentCount                                                               *int
}

func NewYouTubeClient() *YouTubeClient {
	return &YouTubeClient{
		APIBase:  defaultYouTubeAPIBase,
		TokenURL: defaultYouTubeTokenURL,
		HTTP:     &http.Client{Timeout: 15 * time.Second},
	}
}

// ExchangeCode trades the OAuth code for an access token and a refresh token.
func (c *YouTubeClient) ExchangeCode(ctx context.Context, code, clientID, clientSecret, redirectURI string) (accessToken, refreshToken string, err error) {
	var out struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
	}
	err = c.postToken(ctx, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"redirect_uri":  {redirectURI},
	}, &out)
	if err != nil {
		return "", "", err
	}
	if out.AccessToken == "" || out.RefreshToken == "" {
		return "", "", errors.New("google returned no access token or refresh token")
	}
	return out.AccessToken, out.RefreshToken, nil
}

// AccessToken trades the refresh token for a fresh access token.
func (c *YouTubeClient) AccessToken(ctx context.Context, clientID, clientSecret, refreshToken string) (string, error) {
	var out struct {
		AccessToken string `json:"access_token"`
	}
	err := c.postToken(ctx, url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {refreshToken},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
	}, &out)
	if err != nil {
		return "", err
	}
	if out.AccessToken == "" {
		return "", errors.New("google returned no access token")
	}
	return out.AccessToken, nil
}

func (c *YouTubeClient) Channel(ctx context.Context, accessToken string) (YouTubeChannel, error) {
	var out struct {
		Items []struct {
			ID      string `json:"id"`
			Snippet struct {
				Title string `json:"title"`
			} `json:"snippet"`
			ContentDetails struct {
				RelatedPlaylists struct {
					Uploads string `json:"uploads"`
				} `json:"relatedPlaylists"`
			} `json:"contentDetails"`
		} `json:"items"`
	}
	q := url.Values{"part": {"snippet,contentDetails"}, "mine": {"true"}}
	if err := c.get(ctx, accessToken, "/channels", q, &out); err != nil {
		return YouTubeChannel{}, err
	}
	if len(out.Items) == 0 {
		return YouTubeChannel{}, ErrNoYouTubeChannel
	}
	it := out.Items[0]
	return YouTubeChannel{ID: it.ID, Title: it.Snippet.Title, UploadsPlaylistID: it.ContentDetails.RelatedPlaylists.Uploads}, nil
}

// AllUploadIDs returns every video ID of the uploads playlist, following nextPageToken.
// A failure on any page returns an error and no IDs.
func (c *YouTubeClient) AllUploadIDs(ctx context.Context, accessToken, playlistID string) ([]string, error) {
	var ids []string
	pageToken := ""
	for {
		q := url.Values{"part": {"contentDetails"}, "playlistId": {playlistID}, "maxResults": {"50"}}
		if pageToken != "" {
			q.Set("pageToken", pageToken)
		}
		var page struct {
			Items []struct {
				ContentDetails struct {
					VideoID string `json:"videoId"`
				} `json:"contentDetails"`
			} `json:"items"`
			NextPageToken string `json:"nextPageToken"`
		}
		if err := c.get(ctx, accessToken, "/playlistItems", q, &page); err != nil {
			return nil, err
		}
		for _, it := range page.Items {
			ids = append(ids, it.ContentDetails.VideoID)
		}
		if page.NextPageToken == "" {
			return ids, nil
		}
		pageToken = page.NextPageToken
	}
}

// Videos loads video details in batches of 50 IDs.
func (c *YouTubeClient) Videos(ctx context.Context, accessToken string, ids []string) ([]YouTubeVideo, error) {
	var videos []YouTubeVideo
	for start := 0; start < len(ids); start += youtubeVideoBatchSize {
		end := min(start+youtubeVideoBatchSize, len(ids))
		var page struct {
			Items []struct {
				ID      string `json:"id"`
				Snippet struct {
					Title                string `json:"title"`
					Description          string `json:"description"`
					PublishedAt          string `json:"publishedAt"`
					LiveBroadcastContent string `json:"liveBroadcastContent"`
					Thumbnails           map[string]struct {
						URL string `json:"url"`
					} `json:"thumbnails"`
				} `json:"snippet"`
				Statistics struct {
					ViewCount    string `json:"viewCount"`
					LikeCount    string `json:"likeCount"`
					CommentCount string `json:"commentCount"`
				} `json:"statistics"`
				ContentDetails struct {
					Duration string `json:"duration"`
				} `json:"contentDetails"`
				Status struct {
					PrivacyStatus string `json:"privacyStatus"`
				} `json:"status"`
			} `json:"items"`
		}
		q := url.Values{"part": {"snippet,statistics,contentDetails,status"}, "id": {strings.Join(ids[start:end], ",")}}
		if err := c.get(ctx, accessToken, "/videos", q, &page); err != nil {
			return nil, err
		}
		for _, it := range page.Items {
			thumb := ""
			for _, size := range []string{"maxres", "standard", "high", "medium", "default"} {
				if t, ok := it.Snippet.Thumbnails[size]; ok && t.URL != "" {
					thumb = t.URL
					break
				}
			}
			videos = append(videos, YouTubeVideo{
				ID: it.ID, Title: it.Snippet.Title, Description: it.Snippet.Description,
				PublishedAt: it.Snippet.PublishedAt, Duration: it.ContentDetails.Duration,
				PrivacyStatus: it.Status.PrivacyStatus, LiveBroadcastContent: it.Snippet.LiveBroadcastContent,
				ThumbnailURL: thumb,
				ViewCount:    parseCount(it.Statistics.ViewCount),
				LikeCount:    parseCount(it.Statistics.LikeCount),
				CommentCount: parseCount(it.Statistics.CommentCount),
			})
		}
	}
	return videos, nil
}

// parseCount returns nil for a count YouTube leaves out.
func parseCount(s string) *int {
	n, err := strconv.Atoi(s)
	if err != nil {
		return nil
	}
	return &n
}

func (c *YouTubeClient) postToken(ctx context.Context, form url.Values, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return c.do(req, out)
}

func (c *YouTubeClient) get(ctx context.Context, accessToken, path string, q url.Values, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(c.APIBase, "/")+path+"?"+q.Encode(), nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	return c.do(req, out)
}

func (c *YouTubeClient) do(req *http.Request, out any) error {
	resp, err := c.HTTP.Do(req)
	if err != nil {
		// url.Error repeats the request URL, which can carry the code and client secret.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fmt.Errorf("call youtube: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("read youtube response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return youtubeError(resp.StatusCode, body)
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("decode youtube response: %w", err)
	}
	return nil
}

// youtubeError reads both error shapes: the token endpoint sends a string, the Data API sends an object.
func youtubeError(status int, body []byte) error {
	var g struct {
		Error json.RawMessage `json:"error"`
	}
	_ = json.Unmarshal(body, &g)
	var oauth string
	var api struct {
		Message string `json:"message"`
		Errors  []struct {
			Reason string `json:"reason"`
		} `json:"errors"`
	}
	if json.Unmarshal(g.Error, &oauth) != nil {
		_ = json.Unmarshal(g.Error, &api)
	}
	if status == http.StatusUnauthorized || oauth == "invalid_grant" {
		return fmt.Errorf("youtube returned HTTP %d: %w", status, ErrReconnectRequired)
	}
	quota := len(api.Errors) > 0 && (api.Errors[0].Reason == "quotaExceeded" || api.Errors[0].Reason == "rateLimitExceeded")
	if status == http.StatusTooManyRequests || quota {
		return fmt.Errorf("youtube returned HTTP %d: %w", status, ErrRateLimited)
	}
	return fmt.Errorf("youtube returned HTTP %d: %s%s", status, oauth, api.Message)
}
