package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestBlindVoteAndReveal(t *testing.T) {
	dir := t.TempDir()
	runPath := filepath.Join(dir, "run.json")
	votePath := filepath.Join(dir, "votes.json")
	run := testRun()
	if err := saveJSON(runPath, run); err != nil {
		t.Fatal(err)
	}
	previous := map[string]vote{"prior-pair": {Choice: "neither"}}
	if err := saveJSON(votePath, map[string]map[string]vote{"previous": previous}); err != nil {
		t.Fatal(err)
	}
	l, err := openLab(runPath, votePath)
	if err != nil {
		t.Fatal(err)
	}
	handler := l.handler("4317")
	page := labRequest(handler, http.MethodGet, "/api/lab", nil, "")
	if page.Code != http.StatusOK {
		t.Fatalf("load lab: %d %s", page.Code, page.Body)
	}
	for _, name := range []string{"promptId", "my-secret", "Secret prompt instructions"} {
		if strings.Contains(page.Body.String(), name) {
			t.Fatalf("blind payload revealed %q: %s", name, page.Body)
		}
	}
	if locked := labRequest(handler, http.MethodGet, "/api/results", nil, ""); locked.Code != http.StatusForbidden {
		t.Fatalf("results before vote: %d %s", locked.Code, locked.Body)
	}
	if got := len(l.comparisons); got != 3 {
		t.Fatalf("got %d comparisons, want 3", got)
	}
	for i, pair := range l.comparisons {
		choice := []string{"left", "tie", "neither"}[i]
		body, err := json.Marshal(voteRequest{RunID: run.ID, ID: pair.ID, vote: vote{Choice: choice, Comment: " source checked "}})
		if err != nil {
			t.Fatal(err)
		}
		res := labRequest(handler, http.MethodPost, "/api/vote", body, "http://127.0.0.1:4317")
		var saved voteResponse
		if res.Code != http.StatusOK || json.Unmarshal(res.Body.Bytes(), &saved) != nil {
			t.Fatalf("save vote: %d %s", res.Code, res.Body)
		}
		if saved.Vote.Choice != choice || saved.Vote.Comment != "source checked" || saved.CanReveal != (i == 2) {
			t.Fatalf("unexpected vote response: %+v", saved)
		}
	}

	// Reload the data to verify vote persistence and stable side assignment.
	l, err = openLab(runPath, votePath)
	if err != nil {
		t.Fatal(err)
	}
	if got := l.votes["previous"]["prior-pair"]; got.Choice != "neither" {
		t.Fatalf("previous run vote was lost: %+v", got)
	}
	revealed := labRequest(l.handler("4317"), http.MethodGet, "/api/results", nil, "")
	var results resultsResponse
	if revealed.Code != http.StatusOK || json.Unmarshal(revealed.Body.Bytes(), &results) != nil {
		t.Fatalf("reveal: %d %s", revealed.Code, revealed.Body)
	}
	if results.Total != 3 || len(results.Outcomes) != 3 || len(results.Prompts) != 3 {
		t.Fatalf("unexpected result: %+v", results)
	}
	wins, losses, ties, neithers, generationErrors := 0, 0, 0, 0, 0
	for _, p := range results.Prompts {
		wins += p.Wins
		losses += p.Losses
		ties += p.Ties
		neithers += p.Neithers
		generationErrors += p.Errors
		if p.Wins == 1 && p.ID != l.comparisons[0].leftPrompt {
			t.Fatalf("win went to wrong side: %+v", p)
		}
	}
	if wins != 1 || losses != 1 || ties != 2 || neithers != 2 || generationErrors != 1 {
		t.Fatalf("unexpected result counts: %+v", results.Prompts)
	}
}

func TestRejectInvalidAndCrossOriginVotes(t *testing.T) {
	dir := t.TempDir()
	runPath := filepath.Join(dir, "run.json")
	if err := saveJSON(runPath, testRun()); err != nil {
		t.Fatal(err)
	}
	l, err := openLab(runPath, filepath.Join(dir, "votes.json"))
	if err != nil {
		t.Fatal(err)
	}
	handler := l.handler("4317")
	for _, tt := range []struct {
		name, runID, choice, origin string
		status                      int
	}{
		{"cross origin", l.run.ID, "left", "http://other.test", http.StatusForbidden},
		{"stale run", "stale", "left", "", http.StatusConflict},
		{"invalid choice", l.run.ID, "other", "", http.StatusBadRequest},
	} {
		t.Run(tt.name, func(t *testing.T) {
			body, err := json.Marshal(voteRequest{RunID: tt.runID, ID: l.comparisons[0].ID, vote: vote{Choice: tt.choice}})
			if err != nil {
				t.Fatal(err)
			}
			if got := labRequest(handler, http.MethodPost, "/api/vote", body, tt.origin); got.Code != tt.status {
				t.Fatalf("got %d, want %d: %s", got.Code, tt.status, got.Body)
			}
		})
	}
	badHost := httptest.NewRequest(http.MethodGet, "http://other.test:4317/api/lab", nil)
	result := httptest.NewRecorder()
	handler.ServeHTTP(result, badHost)
	if result.Code != http.StatusForbidden {
		t.Fatalf("non-loopback host received status %d", result.Code)
	}
	if count := len(l.votes[l.run.ID]); count != 0 {
		t.Fatalf("invalid requests recorded %d votes", count)
	}
}

func labRequest(handler http.Handler, method, path string, body []byte, origin string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "http://127.0.0.1:4317"+path, bytes.NewReader(body))
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/json")
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	result := httptest.NewRecorder()
	handler.ServeHTTP(result, req)
	return result
}

func testRun() experimentRun {
	return experimentRun{
		ID: "demo-run", Model: "Local Qwen", GeneratedAt: "2026-12-04T00:00:00Z",
		Prompts: []prompt{
			{ID: "my-secret-1", Name: "Secret prompt 1", Instructions: "Secret prompt instructions 1"},
			{ID: "my-secret-2", Name: "Secret prompt 2", Instructions: "Secret prompt instructions 2"},
			{ID: "my-secret-3", Name: "Secret prompt 3", Instructions: "Secret prompt instructions 3"},
		},
		Cases: []runCase{{
			fixture: fixture{ID: "demo", Title: "Demo meeting"},
			Outputs: []candidateOutput{
				{PromptID: "my-secret-1", noteOutput: noteOutput{Markdown: "# A"}},
				{PromptID: "my-secret-2", noteOutput: noteOutput{Markdown: "# B"}},
				{PromptID: "my-secret-3", noteOutput: noteOutput{Error: "Generation failed"}},
			},
		}},
	}
}
