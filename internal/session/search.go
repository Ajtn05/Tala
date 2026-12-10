package session

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type SearchHit struct {
	SessionID  string    `json:"sessionId"`
	Title      string    `json:"title"`
	Type       string    `json:"type"`
	Folder     string    `json:"folder"`
	Created    time.Time `json:"created"`
	MatchField string    `json:"matchField"`
	Snippet    string    `json:"snippet"`
}

type searchField struct {
	name, text, folded string
}

type searchEntry struct {
	metadata, journal os.FileInfo
	session           SearchHit
	fields            []searchField
}

// Search returns the first matching excerpt per field, newest sessions first.
func (s *Store) Search(query string) ([]SearchHit, error) {
	hits := []SearchHit{}
	query = searchText(query)
	if query == "" {
		return hits, nil
	}
	query = strings.ToLower(query)
	s.mu.Lock()
	defer s.mu.Unlock()
	files, err := filepath.Glob(filepath.Join(s.Dir, "sessions", "*.json"))
	if err != nil {
		return nil, err
	}
	cache := make(map[string]searchEntry, len(files))
	for _, file := range files {
		id := strings.TrimSuffix(filepath.Base(file), ".json")
		if !safeID.MatchString(id) {
			continue
		}
		metadata, err := os.Stat(file)
		if err != nil {
			continue
		}
		journal, err := os.Stat(strings.TrimSuffix(file, ".json") + ".jsonl")
		if err != nil && !os.IsNotExist(err) {
			continue
		}
		entry, ok := s.searchCache[id]
		if !ok || !sameSearchFile(entry.metadata, metadata) || !sameSearchFile(entry.journal, journal) {
			v, err := s.read(id, true)
			if err != nil {
				continue
			}
			entry = makeSearchEntry(v, metadata, journal)
		}
		cache[id] = entry
		matched := map[string]bool{}
		for _, field := range entry.fields {
			if matched[field.name] {
				continue
			}
			if offset := strings.Index(field.folded, query); offset >= 0 {
				hit := entry.session
				hit.MatchField = field.name
				hit.Snippet = searchSnippet(field.text, utf8.RuneCountInString(field.folded[:offset]), utf8.RuneCountInString(query))
				hits = append(hits, hit)
				matched[field.name] = true
			}
		}
	}
	s.searchCache = cache
	slices.SortStableFunc(hits, func(a, b SearchHit) int {
		if order := b.Created.Compare(a.Created); order != 0 {
			return order
		}
		return strings.Compare(a.SessionID, b.SessionID)
	})
	return hits, nil
}

func sameSearchFile(a, b os.FileInfo) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return a.Size() == b.Size() && a.ModTime().Equal(b.ModTime()) && os.SameFile(a, b)
}

func makeSearchEntry(v Session, metadata, journal os.FileInfo) searchEntry {
	entry := searchEntry{
		metadata: metadata, journal: journal,
		session: SearchHit{SessionID: v.ID, Title: v.Title, Type: v.Type, Folder: v.Folder, Created: v.Created},
	}
	add := func(name, text string) {
		if text = searchText(text); text != "" {
			entry.fields = append(entry.fields, searchField{name, text, strings.ToLower(text)})
		}
	}
	add("title", v.Title)
	add("folder", v.Folder)
	for _, tag := range v.Tags {
		add("tag", tag)
	}
	if v.Meeting != nil {
		add("notes", v.Meeting.Notes)
		add("summary", v.Meeting.Summary)
	}
	for _, seg := range v.Segments {
		add("transcript", Text(v, seg))
	}
	return entry
}

func searchText(text string) string {
	return strings.Join(strings.Fields(text), " ")
}

func searchSnippet(text string, offset, matchLength int) string {
	const width = 120
	runes := []rune(text)
	start := min(max(0, offset-(width-min(width, matchLength))/2), max(0, len(runes)-width))
	end := min(len(runes), start+width)
	snippet := strings.TrimSpace(string(runes[start:end]))
	if start != 0 {
		snippet = "…" + snippet
	}
	if end != len(runes) {
		snippet += "…"
	}
	return snippet
}
