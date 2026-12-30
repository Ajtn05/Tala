package app

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestParseAntigravityModelsAndResolveArgs(t *testing.T) {
	raw := "\r\x1b[32m⠋ Fetching available models...\x1b[0m\r" +
		"gemini-4-neon-high            Gemini Neon (High)\n" +
		"gemini-4-neon-xhigh           Gemini Neon (XHigh)\n" +
		"gemini-4-neon-medium          Gemini Neon (Medium)\n" +
		"gemini-4-neon-low             Gemini Neon (Low)\n" +
		"gemini-4-carbon-high          Gemini Carbon (High)\n" +
		"gemini-4-carbon-low           Gemini Carbon (Low)\n" +
		"gemini-pro-orchestrator-neon  Orchestrator (Neon)\n"

	got := parseAntigravityModels(raw)
	if len(got) != 3 {
		t.Fatalf("parsed %d models, want 3: %+v", len(got), got)
	}
	if got[0].Name != "Gemini Neon" || got[0].ID != "gemini-4-neon-medium" || !got[0].SupportsEffort {
		t.Fatalf("unexpected first model: %+v", got[0])
	}
	wantVariants := map[string]string{
		"low":    "gemini-4-neon-low",
		"medium": "gemini-4-neon-medium",
		"high":   "gemini-4-neon-high",
		"xhigh":  "gemini-4-neon-xhigh",
	}
	if !reflect.DeepEqual(got[0].Variants, wantVariants) {
		t.Fatalf("variants = %+v, want %+v", got[0].Variants, wantVariants)
	}
	if got[2].Name != "Orchestrator (Neon)" || got[2].ID != "gemini-pro-orchestrator-neon" || got[2].SupportsEffort {
		t.Fatalf("unexpected orchestrator model: %+v", got[2])
	}

	if slug, effort := resolveAntigravityModelArgs(got, "gemini-4-neon-medium", "xhigh"); slug != "gemini-4-neon-xhigh" || effort != "" {
		t.Fatalf("resolve variant xhigh = (%q, %q)", slug, effort)
	}
	if slug, effort := resolveAntigravityModelArgs(got, "gemini-4-neon-high", "off"); slug != "gemini-4-neon-low" || effort != "" {
		t.Fatalf("resolve off fallback = (%q, %q)", slug, effort)
	}
	if slug, effort := resolveAntigravityModelArgs(got, "gemini-pro-orchestrator-neon", "high"); slug != "gemini-pro-orchestrator-neon" || effort != "" {
		t.Fatalf("orchestrator should never pass --effort, got (%q, %q)", slug, effort)
	}

	if acc := parseAntigravityAccount("Signed in as alice@gmail.com (Google OAuth).\n"); acc != "alice@gmail.com" {
		t.Fatalf("parsed account = %q, want alice@gmail.com", acc)
	}
}

func TestAntigravityCompleteStreamsPreviewsAndSanitizesErrors(t *testing.T) {
	plan := &antigravityPlan{
		bin: "/mock/agy",
		status: antigravityStatus{
			Installed:  true,
			BinaryPath: "/mock/agy",
			SignedIn:   true,
			Account:    "alice@gmail.com",
			Models: []antigravityModel{
				{
					ID:             "gemini-helium-medium",
					Name:           "Gemini Helium",
					Variants:       map[string]string{"low": "gemini-helium-low", "medium": "gemini-helium-medium", "high": "gemini-helium-high"},
					SupportsEffort: true,
				},
			},
		},
		run: func(_ context.Context, bin, dir string, stdin []byte, args []string, onLine func(string)) (string, string, error) {
			if bin != "/mock/agy" {
				t.Errorf("unexpected bin: %s", bin)
			}
			for _, wantFlag := range []string{"--input-format", "stream-json", "--output-format", "stream-json", "--mode", "plan", "--disable-slash-commands", "--model", "gemini-helium-high"} {
				if !slices.Contains(args, wantFlag) {
					t.Errorf("missing flag/arg %q in %v", wantFlag, args)
				}
			}
			if slices.Contains(args, "--effort") {
				t.Errorf("unexpected --effort when variant slug matched: %v", args)
			}
			schemaIdx := slices.Index(args, "--json-schema")
			if schemaIdx < 0 || schemaIdx+1 >= len(args) {
				t.Fatal("missing --json-schema file path")
			}
			if filepath.Dir(args[schemaIdx+1]) != dir {
				t.Errorf("schema file not inside isolated dir: %s vs %s", args[schemaIdx+1], dir)
			}
			if _, err := os.Stat(args[schemaIdx+1]); err != nil {
				t.Errorf("schema file missing: %v", err)
			}
			if strings.Contains(strings.Join(args, " "), "SECRET_TRANSCRIPT_TEXT") {
				t.Fatal("transcript leaked into argv")
			}
			if !strings.Contains(string(stdin), "SECRET_TRANSCRIPT_TEXT") {
				t.Fatal("transcript missing from stdin NDJSON")
			}
			if !strings.Contains(string(stdin), "do not wrap string values in nested JSON objects") {
				t.Fatal("structured-output instruction missing from stdin NDJSON")
			}
			onLine(`{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"{\"overview\":\"Hi"}}`)
			onLine(`{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":" there\"}"}}`)
			onLine(`{"event":"result","result":{"status":"SUCCESS","response":"ignored","structured_output":{"overview":"Hi there"}}}`)
			return "", "", nil
		},
	}

	var previews []string
	complete := plan.complete(meetingTarget{
		Provider:  antigravityMeetingProvider,
		Model:     "gemini-helium-medium",
		Reasoning: "high",
	})
	got, err := complete(context.Background(), "meeting_notes", "instructions", "SECRET_TRANSCRIPT_TEXT", meetingDigestSchema(), func(text string) {
		previews = append(previews, text)
	})
	if err != nil {
		t.Fatalf("complete failed: %v", err)
	}
	if got != `{"overview":"Hi there"}` {
		t.Fatalf("structured output = %q", got)
	}
	if len(previews) != 2 || previews[1] != `{"overview":"Hi there"}` {
		t.Fatalf("unexpected previews: %+v", previews)
	}

	// Verify errors are sanitized and do not echo transcript contents.
	plan.run = func(_ context.Context, _, _ string, _ []byte, _ []string, onLine func(string)) (string, string, error) {
		onLine(`{"event":"result","result":{"status":"ERROR","error":"quota exceeded while processing SECRET_TRANSCRIPT_TEXT"}}`)
		return "", "", nil
	}
	_, err = complete(context.Background(), "meeting_notes", "instructions", "SECRET_TRANSCRIPT_TEXT", meetingDigestSchema(), nil)
	if err == nil || !strings.Contains(err.Error(), "usage limit") || strings.Contains(err.Error(), "SECRET_TRANSCRIPT_TEXT") {
		t.Fatalf("expected sanitized quota error, got %v", err)
	}
}

func TestAntigravityResetsOutputOnNewAgentResponseStep(t *testing.T) {
	plan := &antigravityPlan{
		bin: "/mock/agy",
		status: antigravityStatus{
			Installed:  true,
			BinaryPath: "/mock/agy",
			SignedIn:   true,
			Models:     []antigravityModel{{ID: "gemini-helium-medium", Name: "Gemini Helium"}},
		},
		run: func(_ context.Context, _, _ string, _ []byte, _ []string, onLine func(string)) (string, string, error) {
			onLine(`{"event":"step_update","step_update":{"step_index":0,"step_type":"agent_response","text_delta":"Let me check the transcript..."}}`)
			onLine(`{"event":"step_update","step_update":{"step_index":2,"step_type":"agent_response","text_delta":"{\"answer\":\"Final"}}`)
			onLine(`{"event":"step_update","step_update":{"step_index":2,"step_type":"agent_response","text_delta":" answer\"}"}}`)
			onLine(`{"event":"result","result":{"status":"SUCCESS","response":"{\"answer\":\"Final answer\"}"}}`)
			return "", "", nil
		},
	}

	var previews []string
	complete := plan.complete(meetingTarget{
		Provider: antigravityMeetingProvider,
		Model:    "gemini-helium-medium",
	})
	got, err := complete(context.Background(), "meeting_answer", "instructions", "evidence", map[string]any{"type": "object"}, func(text string) {
		previews = append(previews, text)
	})
	if err != nil {
		t.Fatalf("complete failed: %v", err)
	}
	if got != `{"answer":"Final answer"}` {
		t.Fatalf("got = %q", got)
	}
	if len(previews) != 3 {
		t.Fatalf("expected 3 previews, got %+v", previews)
	}
	if previews[1] != `{"answer":"Final` || previews[2] != `{"answer":"Final answer"}` {
		t.Fatalf("expected step_index change to reset output buffer, got %+v", previews)
	}
}
