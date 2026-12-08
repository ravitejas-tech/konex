package services

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

func newTestInstagramClient(srv *httptest.Server) *InstagramClient {
	return &InstagramClient{GraphBase: srv.URL, LoginBase: srv.URL, HTTP: srv.Client()}
}

func TestInstagramExchangeCode(t *testing.T) {
	for name, body := range map[string]string{
		"data wrapped": `{"data":[{"access_token":"short"}]}`,
		"flat":         `{"access_token":"short"}`,
	} {
		t.Run(name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/oauth/access_token" {
					t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
				}
				r.ParseForm()
				if r.PostForm.Get("grant_type") != "authorization_code" || r.PostForm.Get("code") != "c" ||
					r.PostForm.Get("client_id") != "id" || r.PostForm.Get("client_secret") != "sec" ||
					r.PostForm.Get("redirect_uri") != "http://cb" {
					t.Errorf("unexpected form %v", r.PostForm)
				}
				w.Write([]byte(body))
			}))
			defer srv.Close()
			got, err := newTestInstagramClient(srv).ExchangeCode(context.Background(), "c", "id", "sec", "http://cb")
			if err != nil || got != "short" {
				t.Fatalf("got %q, %v", got, err)
			}
		})
	}
}

func TestInstagramLongLivedToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/access_token" || q.Get("grant_type") != "ig_exchange_token" ||
			q.Get("client_secret") != "sec" || q.Get("access_token") != "short" {
			t.Errorf("unexpected request %s", r.URL)
		}
		w.Write([]byte(`{"access_token":"long","token_type":"bearer","expires_in":5184000}`))
	}))
	defer srv.Close()
	tok, ttl, err := newTestInstagramClient(srv).LongLivedToken(context.Background(), "short", "sec")
	if err != nil || tok != "long" || ttl != 5184000*time.Second {
		t.Fatalf("got %q %v %v", tok, ttl, err)
	}
}

func TestInstagramRefreshToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.URL.Path != "/refresh_access_token" || q.Get("grant_type") != "ig_refresh_token" || q.Get("access_token") != "old" {
			t.Errorf("unexpected request %s", r.URL)
		}
		w.Write([]byte(`{"access_token":"new","expires_in":5184000}`))
	}))
	defer srv.Close()
	tok, ttl, err := newTestInstagramClient(srv).RefreshToken(context.Background(), "old")
	if err != nil || tok != "new" || ttl != 5184000*time.Second {
		t.Fatalf("got %q %v %v", tok, ttl, err)
	}
}

func TestInstagramAccount(t *testing.T) {
	for name, body := range map[string]string{
		"data wrapped": `{"data":[{"user_id":"17","username":"thob"}]}`,
		"flat":         `{"user_id":"17","username":"thob"}`,
	} {
		t.Run(name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/v26.0/me" || r.URL.Query().Get("fields") != "user_id,username" || r.URL.Query().Get("access_token") != "tok" {
					t.Errorf("unexpected request %s", r.URL)
				}
				w.Write([]byte(body))
			}))
			defer srv.Close()
			got, err := newTestInstagramClient(srv).Account(context.Background(), "tok")
			if err != nil || got != (InstagramAccount{UserID: "17", Username: "thob"}) {
				t.Fatalf("got %+v, %v", got, err)
			}
		})
	}
}

func TestInstagramAllMediaFollowsPaging(t *testing.T) {
	const wantFields = "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count"
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v26.0/17/media":
			if r.URL.Query().Get("fields") != wantFields {
				t.Errorf("fields = %q", r.URL.Query().Get("fields"))
			}
			w.Write([]byte(`{"data":[
			 {"id":"a","caption":"one","media_type":"VIDEO","media_product_type":"REELS","permalink":"p/a","timestamp":"2026-10-01T10:00:00+0000","like_count":5,"comments_count":2},
			 {"id":"b","media_type":"IMAGE","timestamp":"2026-10-02T10:00:00+0000"}
			],"paging":{"next":"` + srv.URL + `/page2"}}`))
		case "/page2":
			w.Write([]byte(`{"data":[{"id":"c","timestamp":"2026-10-03T10:00:00+0000"}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()
	got, err := newTestInstagramClient(srv).AllMedia(context.Background(), "17", "tok")
	if err != nil || len(got) != 3 {
		t.Fatalf("got %d items, %v", len(got), err)
	}
	if got[0].ID != "a" || got[1].ID != "b" || got[2].ID != "c" {
		t.Errorf("order wrong: %v %v %v", got[0].ID, got[1].ID, got[2].ID)
	}
	if got[0].LikeCount == nil || *got[0].LikeCount != 5 || got[0].CommentsCount == nil || *got[0].CommentsCount != 2 {
		t.Errorf("counts wrong: %+v", got[0])
	}
	if got[1].LikeCount != nil || got[1].CommentsCount != nil {
		t.Errorf("missing counts must stay nil: %+v", got[1])
	}
	if want := time.Date(2026, 10, 1, 10, 0, 0, 0, time.UTC); !got[0].Timestamp.Equal(want) {
		t.Errorf("timestamp = %v", got[0].Timestamp)
	}
	if got[0].MediaProductType != "REELS" || got[0].Caption != "one" || got[0].Permalink != "p/a" {
		t.Errorf("fields not mapped: %+v", got[0])
	}
}

func TestInstagramAllMediaFailsMidway(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/page2" {
			w.WriteHeader(http.StatusInternalServerError)
			w.Write([]byte(`{"error":{"message":"boom","code":2}}`))
			return
		}
		w.Write([]byte(`{"data":[{"id":"a"}],"paging":{"next":"` + srv.URL + `/page2"}}`))
	}))
	defer srv.Close()
	got, err := newTestInstagramClient(srv).AllMedia(context.Background(), "17", "tok")
	if err == nil || got != nil {
		t.Fatalf("want error and nil slice, got %v, %v", got, err)
	}
}

func TestInstagramInsights(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v26.0/m1/insights" || r.URL.Query().Get("access_token") != "tok" {
			t.Errorf("unexpected request %s", r.URL)
		}
		w.Write([]byte(`{"data":[
		 {"name":"reach","values":[{"value":9800}]},
		 {"name":"saved","values":[{"value":96}]},
		 {"name":"shares","values":[{"value":58}]},
		 {"name":"views","values":[{"value":12400}]},
		 {"name":"likes","values":[]}
		]}`))
	}))
	defer srv.Close()
	got, err := newTestInstagramClient(srv).Insights(context.Background(), "m1", "tok")
	want := map[string]int{"reach": 9800, "saves": 96, "shares": 58, "views": 12400}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, %v", got, err)
	}
}

func TestInstagramInvalidTokenRequiresReconnect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		w.Write([]byte(`{"error":{"message":"Error validating access token","code":190}}`))
	}))
	defer srv.Close()
	_, err := newTestInstagramClient(srv).AllMedia(context.Background(), "acct", "tok")
	if !errors.Is(err, ErrReconnectRequired) {
		t.Fatalf("want ErrReconnectRequired, got %v", err)
	}
}

func TestInstagramInsightsRateLimit(t *testing.T) {
	cases := map[string]struct {
		status int
		body   string
	}{
		"code 4":   {400, `{"error":{"message":"limit","code":4}}`},
		"code 17":  {400, `{"error":{"code":17}}`},
		"code 32":  {400, `{"error":{"code":32}}`},
		"code 613": {400, `{"error":{"code":613}}`},
		"429":      {429, `{}`},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				w.Write([]byte(tc.body))
			}))
			defer srv.Close()
			_, err := newTestInstagramClient(srv).Insights(context.Background(), "m1", "tok")
			if !errors.Is(err, ErrRateLimited) {
				t.Fatalf("want ErrRateLimited, got %v", err)
			}
		})
	}
}

func TestInstagramTransportErrorsDoNotLeakSecrets(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	c := newTestInstagramClient(srv)
	srv.Close()

	_, _, err := c.LongLivedToken(context.Background(), "SHORT-TOKEN", "APP-SECRET")
	if err == nil {
		t.Fatal("want error")
	}
	if strings.Contains(err.Error(), "SHORT-TOKEN") || strings.Contains(err.Error(), "APP-SECRET") {
		t.Errorf("error leaks a secret: %v", err)
	}
	if _, err := c.Account(context.Background(), "SECRET-TOKEN"); err == nil || strings.Contains(err.Error(), "SECRET-TOKEN") {
		t.Errorf("error missing or leaks the token: %v", err)
	}
}
