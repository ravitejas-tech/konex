package services

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func newTestYouTubeClient(srv *httptest.Server) *YouTubeClient {
	return &YouTubeClient{APIBase: srv.URL, TokenURL: srv.URL + "/token", HTTP: srv.Client()}
}

func TestYouTubeAccessToken(t *testing.T) {
	status, body := 200, `{"access_token":"AT"}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if r.Method != http.MethodPost || r.PostForm.Get("grant_type") != "refresh_token" || r.PostForm.Get("refresh_token") != "RT" {
			t.Errorf("bad request: %s %v", r.Method, r.PostForm)
		}
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	defer srv.Close()
	c := newTestYouTubeClient(srv)

	tok, err := c.AccessToken(context.Background(), "id", "secret", "RT")
	if err != nil || tok != "AT" {
		t.Fatalf("got %q, %v", tok, err)
	}
	status, body = 400, `{"error":"invalid_grant"}`
	if _, err := c.AccessToken(context.Background(), "id", "secret", "RT"); !errors.Is(err, ErrReconnectRequired) {
		t.Errorf("want ErrReconnectRequired, got %v", err)
	}
}

func TestYouTubeExchangeCode(t *testing.T) {
	body := `{"access_token":"AT","refresh_token":"RT"}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if r.PostForm.Get("grant_type") != "authorization_code" || r.PostForm.Get("code") != "CODE" || r.PostForm.Get("redirect_uri") != "http://cb" {
			t.Errorf("bad form: %v", r.PostForm)
		}
		fmt.Fprint(w, body)
	}))
	defer srv.Close()
	c := newTestYouTubeClient(srv)

	at, rt, err := c.ExchangeCode(context.Background(), "CODE", "id", "secret", "http://cb")
	if err != nil || at != "AT" || rt != "RT" {
		t.Fatalf("got %q %q %v", at, rt, err)
	}
	body = `{"access_token":"AT","refresh_token":""}`
	if _, _, err := c.ExchangeCode(context.Background(), "CODE", "id", "secret", "http://cb"); err == nil {
		t.Error("want error for empty refresh token")
	}
}

func TestYouTubeChannel(t *testing.T) {
	body := `{"items":[{"id":"UC1","snippet":{"title":"My Channel"},"contentDetails":{"relatedPlaylists":{"uploads":"UU1"}}}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/channels" || q.Get("part") != "snippet,contentDetails" || q.Get("mine") != "true" {
			t.Errorf("bad request: %s", r.URL)
		}
		if r.Header.Get("Authorization") != "Bearer AT" {
			t.Errorf("bad auth header: %q", r.Header.Get("Authorization"))
		}
		fmt.Fprint(w, body)
	}))
	defer srv.Close()
	c := newTestYouTubeClient(srv)

	ch, err := c.Channel(context.Background(), "AT")
	if err != nil || ch != (YouTubeChannel{ID: "UC1", Title: "My Channel", UploadsPlaylistID: "UU1"}) {
		t.Fatalf("got %+v, %v", ch, err)
	}
	body = `{"items":[]}`
	if _, err := c.Channel(context.Background(), "AT"); !errors.Is(err, ErrNoYouTubeChannel) {
		t.Errorf("want ErrNoYouTubeChannel, got %v", err)
	}
}

func TestYouTubeAllUploadIDsFollowsPageToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/playlistItems" || q.Get("playlistId") != "UU1" || q.Get("maxResults") != "50" || q.Get("part") != "contentDetails" {
			t.Errorf("bad request: %s", r.URL)
		}
		if q.Get("pageToken") == "" {
			fmt.Fprint(w, `{"items":[{"contentDetails":{"videoId":"a"}},{"contentDetails":{"videoId":"b"}}],"nextPageToken":"P2"}`)
			return
		}
		fmt.Fprint(w, `{"items":[{"contentDetails":{"videoId":"c"}}]}`)
	}))
	defer srv.Close()

	ids, err := newTestYouTubeClient(srv).AllUploadIDs(context.Background(), "AT", "UU1")
	if err != nil || strings.Join(ids, ",") != "a,b,c" {
		t.Fatalf("got %v, %v", ids, err)
	}
}

func TestYouTubeVideosBatches(t *testing.T) {
	var sizes []int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/videos" || q.Get("part") != "snippet,statistics,contentDetails,status" {
			t.Errorf("bad request: %s", r.URL)
		}
		ids := strings.Split(q.Get("id"), ",")
		sizes = append(sizes, len(ids))
		items := make([]string, 0, len(ids))
		for _, id := range ids {
			item := fmt.Sprintf(`{"id":%q,"snippet":{"title":"T","description":"D","publishedAt":"2024-01-02T03:04:05Z","liveBroadcastContent":"none","thumbnails":{"default":{"url":"d"},"high":{"url":"h"}}},"statistics":{"viewCount":"123","commentCount":"4"},"contentDetails":{"duration":"PT1M"},"status":{"privacyStatus":"public"}}`, id)
			items = append(items, item)
		}
		fmt.Fprintf(w, `{"items":[%s]}`, strings.Join(items, ","))
	}))
	defer srv.Close()

	ids := make([]string, 120)
	for i := range ids {
		ids[i] = fmt.Sprintf("v%d", i)
	}
	vids, err := newTestYouTubeClient(srv).Videos(context.Background(), "AT", ids)
	if err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(sizes) != "[50 50 20]" || len(vids) != 120 {
		t.Fatalf("batches %v, videos %d", sizes, len(vids))
	}
	v := vids[0]
	if v.ViewCount == nil || *v.ViewCount != 123 || v.CommentCount == nil || *v.CommentCount != 4 {
		t.Errorf("bad counts: %+v", v)
	}
	if v.LikeCount != nil {
		t.Errorf("absent likeCount must stay nil, got %d", *v.LikeCount)
	}
	if v.ThumbnailURL != "h" || v.Duration != "PT1M" || v.PrivacyStatus != "public" || v.PublishedAt != "2024-01-02T03:04:05Z" || v.LiveBroadcastContent != "none" {
		t.Errorf("bad fields: %+v", v)
	}
}

func TestYouTubeTransportErrorsDoNotLeakSecrets(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	c := newTestYouTubeClient(srv)
	srv.Close()

	checks := map[string]error{}
	_, checks["channel"] = c.Channel(context.Background(), "SECRET-TOKEN")
	_, checks["refresh"] = c.AccessToken(context.Background(), "id", "SECRET-CLIENT", "SECRET-REFRESH")
	_, _, checks["exchange"] = c.ExchangeCode(context.Background(), "SECRET-CODE", "id", "SECRET-CLIENT", "http://cb")
	for name, err := range checks {
		if err == nil {
			t.Fatalf("%s: want error", name)
		}
		for _, s := range []string{"SECRET-TOKEN", "SECRET-CLIENT", "SECRET-REFRESH", "SECRET-CODE", srv.URL} {
			if strings.Contains(err.Error(), s) {
				t.Errorf("%s: error leaks %q: %v", name, s, err)
			}
		}
	}
}

func TestYouTubeUnauthorizedNeedsReconnect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()
	if _, err := newTestYouTubeClient(srv).Channel(context.Background(), "AT"); !errors.Is(err, ErrReconnectRequired) {
		t.Errorf("want ErrReconnectRequired, got %v", err)
	}
}
