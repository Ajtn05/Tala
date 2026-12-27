//go:build darwin

package dashboard

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"tala/internal/app"
	"tala/internal/session"
)

func TestDashboardHTMLFromFSPrefersDistBundle(t *testing.T) {
	files := map[string][]byte{
		"assets/dist/index.html": []byte("<!doctype html><html><body>React</body></html>"),
		"assets/index.html":      []byte("<!doctype html><html><body>Legacy</body></html>"),
	}
	got := dashboardHTMLFromFS(func(name string) ([]byte, error) {
		b, ok := files[name]
		if !ok {
			return nil, errors.New("not found")
		}
		return b, nil
	})
	if !strings.Contains(got, "React") {
		t.Fatalf("expected dist index.html, got %q", got)
	}
}

func TestDashboardHTMLFromFSFallsBackWhenDistEmptyOrMissing(t *testing.T) {
	for _, tc := range []struct {
		name string
		dist []byte
		ok   bool
	}{
		{name: "missing", ok: false},
		{name: "whitespace", dist: []byte("   \n\t "), ok: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := dashboardHTMLFromFS(func(name string) ([]byte, error) {
				if name == "assets/dist/index.html" {
					if !tc.ok {
						return nil, errors.New("not found")
					}
					return tc.dist, nil
				}
				return nil, errors.New("not found")
			})
			if !strings.Contains(got, "Tala UI bundle missing") {
				t.Fatalf("expected fallback notice, got %q", got)
			}
		})
	}
}

func TestDecodeCalendarJSON(t *testing.T) {
	fallback := map[string]any{"status": "notDetermined"}
	got, err := decodeCalendarJSON("  ", fallback)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if m, ok := got.(map[string]any); !ok || m["status"] != "notDetermined" {
		t.Fatalf("expected fallback map, got %#v", got)
	}

	got, err = decodeCalendarJSON(`{"status":"authorized"}`, fallback)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if m, ok := got.(map[string]any); !ok || m["status"] != "authorized" {
		t.Fatalf("expected authorized status, got %#v", got)
	}

	got, err = decodeCalendarJSON(`[{"id":"evt-1","title":"Standup","attendees":["Alice"]}]`, []any{})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	list, ok := got.([]any)
	if !ok || len(list) != 1 {
		t.Fatalf("expected 1 event, got %#v", got)
	}

	if _, err := decodeCalendarJSON(`{invalid`, fallback); err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}

func TestCreateMeetingNoteWithAttendees(t *testing.T) {
	store := &session.Store{Dir: t.TempDir()}
	ctrl := &app.Controller{
		Store:  store,
		Events: make(chan app.Event, 8),
	}
	h := New(ctrl)
	raw, err := json.Marshal(map[string]any{
		"title":     "Design Review",
		"folder":    "Product",
		"attendees": []string{"  Alice  ", "alice", "Bob", ""},
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	res, err := h.dispatch(request{ID: 1, Action: "createMeetingNote", Data: raw})
	if err != nil {
		t.Fatalf("dispatch createMeetingNote: %v", err)
	}
	v, ok := res.(session.Session)
	if !ok {
		t.Fatalf("expected session.Session, got %T", res)
	}
	if v.Title != "Design Review" || v.Folder != "Product" {
		t.Fatalf("unexpected title/folder: %q / %q", v.Title, v.Folder)
	}
	if len(v.Attendees) != 2 || v.Attendees[0] != "Alice" || v.Attendees[1] != "Bob" {
		t.Fatalf("unexpected attendees: %#v", v.Attendees)
	}
	persisted, err := store.Get(v.ID)
	if err != nil {
		t.Fatalf("store.Get: %v", err)
	}
	if len(persisted.Attendees) != 2 || persisted.Attendees[0] != "Alice" || persisted.Attendees[1] != "Bob" {
		t.Fatalf("persisted attendees mismatch: %#v", persisted.Attendees)
	}
}

func TestCalendarStatusReturnsValidStatus(t *testing.T) {
	h := New(&app.Controller{})
	res, err := h.dispatch(request{ID: 1, Action: "calendarStatus"})
	if err != nil {
		t.Fatalf("dispatch calendarStatus: %v", err)
	}
	m, ok := res.(map[string]any)
	if !ok {
		t.Fatalf("expected map, got %T", res)
	}
	status, _ := m["status"].(string)
	switch status {
	case "notDetermined", "authorized", "denied", "restricted":
	default:
		t.Fatalf("unexpected calendar status: %q", status)
	}
}
