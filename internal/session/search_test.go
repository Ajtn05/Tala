package session

import (
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestBlankMeetingAndMetadataUpdates(t *testing.T) {
	s := &Store{Dir: t.TempDir()}
	v, err := s.CreateBlankMeeting(" \n ", " Work ")
	if err != nil || v.Title != "Untitled note" || v.Folder != "Work" || v.Type != "meeting" || v.Status != "draft" ||
		v.PreferredView != "notes" || v.Meeting == nil || v.Created.IsZero() {
		t.Fatalf("blank meeting %+v: %v", v, err)
	}
	folder, view := " Team ", "split"
	tags := []string{" Launch ", "", "launch", "Planning"}
	attendees := []string{" Mira ", "mira", "Ben", " "}
	v, err = s.UpdateMetadata(v.ID, &folder, &tags, &view, &attendees)
	if err != nil || v.Folder != "Team" || v.PreferredView != "split" ||
		!reflect.DeepEqual(v.Tags, []string{"Launch", "Planning"}) || !reflect.DeepEqual(v.Attendees, []string{"Mira", "Ben"}) {
		t.Fatalf("updated metadata %+v: %v", v, err)
	}
	bad := "wide"
	if _, err := s.UpdateMetadata(v.ID, &bad, nil, &bad, nil); err == nil {
		t.Fatal("accepted an unknown preferred view")
	}
	v, err = s.UpdateMetadata(v.ID, nil, &[]string{}, nil, nil)
	if err != nil || len(v.Tags) != 0 || v.Folder != "Team" || v.PreferredView != "split" || len(v.Attendees) != 2 {
		t.Fatalf("clearing tags %+v: %v", v, err)
	}
}

func TestSearchFieldsAndRefreshesMetadataAndJournal(t *testing.T) {
	dir := t.TempDir()
	s, other := &Store{Dir: dir}, &Store{Dir: dir}
	v, err := s.CreateBlankMeeting("Örbit agenda", "Örbit team")
	if err != nil {
		t.Fatal(err)
	}
	tags := []string{"Örbit"}
	if _, err := s.UpdateMetadata(v.ID, nil, &tags, nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveMeetingNotes(v.ID, "Notes about Örbit"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveMeetingSummary(v.ID, "Summary of Örbit", "", ""); err != nil {
		t.Fatal(err)
	}
	check := func(query string, fields ...string) []SearchHit {
		t.Helper()
		hits, err := s.Search(query)
		if err != nil || hits == nil || len(hits) != len(fields) {
			t.Fatalf("search %q: %+v, %v; want %v", query, hits, err, fields)
		}
		for i, h := range hits {
			if h.SessionID != v.ID || h.Title != v.Title || h.Folder != v.Folder || h.Type != "meeting" || h.MatchField != fields[i] ||
				!strings.Contains(strings.ToLower(h.Snippet), strings.TrimSpace(strings.ToLower(query))) {
				t.Fatalf("search %q, hit %d: %+v", query, i, h)
			}
		}
		return hits
	}
	check("  ÖRBIT  ", "title", "folder", "tag", "notes", "summary")
	check("  ")
	seg, err := other.Append(v.ID, Segment{Text: strings.Repeat("背景 ", 100) + "\nÖrbit transcript " + strings.Repeat("後続 ", 100)})
	if err != nil {
		t.Fatal(err)
	}
	hit := check("örbit transcript", "transcript")[0]
	if !utf8.ValidString(hit.Snippet) || utf8.RuneCountInString(hit.Snippet) > 122 || !strings.HasPrefix(hit.Snippet, "…") ||
		!strings.HasSuffix(hit.Snippet, "…") || strings.Contains(hit.Snippet, "\n") {
		t.Fatalf("invalid excerpt: %q", hit.Snippet)
	}
	corrected := "Corrected transcript"
	if err := other.Correct(v.ID, seg.ID, &corrected); err != nil {
		t.Fatal(err)
	}
	check("örbit transcript")
	check("corrected transcript", "transcript")
	if _, err := s.SaveMeetingNotes(v.ID, "Updated source notes"); err != nil {
		t.Fatal(err)
	}
	check("notes about")
	check("updated source", "notes")
	if err := other.Delete(v.ID); err != nil {
		t.Fatal(err)
	}
	check("örbit")
}
