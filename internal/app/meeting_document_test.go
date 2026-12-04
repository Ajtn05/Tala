package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"tala/internal/session"
)

func TestMeetingDocumentPreservesLabContract(t *testing.T) {
	input := session.Session{
		Meeting:  &session.Meeting{Notes: "- Launch date?"},
		Segments: []session.Segment{{Start: 1, Source: "Microphone", Text: "We launch Thursday."}},
	}
	var preview string
	complete := meetingCompletion(func(ctx context.Context, name, instructions, source string, schema map[string]any, onPartial func(string)) (string, error) {
		if name != "enhanced_document" || instructions != meetingDocumentInstructions {
			t.Fatalf("unexpected document prompt %q %q", name, instructions)
		}
		want := "Original notes:\n- Launch date?\n\nTranscript:\n[00:01 · Microphone] We launch Thursday.\n"
		if source != want {
			t.Fatalf("source differs from lab contract: %q", source)
		}
		properties := schema["properties"].(map[string]any)
		if properties["markdown"] == nil || properties["evidence"] == nil {
			t.Fatal("missing document schema fields")
		}
		return `{"markdown":"## Launch\n- Thursday","evidence":[{"text":"Thursday","quote":"We launch Thursday."}]}`, nil
	})
	got, err := enhanceMeetingDocument(context.Background(), input, complete, meetingDocumentInstructions, func(markdown string) { preview = markdown })
	if err != nil || got != "## Launch\n- Thursday" || preview != got || input.Meeting.Notes != "- Launch date?" {
		t.Fatalf("enhance returned %q, preview %q, error %v", got, preview, err)
	}
}

func TestMeetingDocumentRejectsInvalidEvidence(t *testing.T) {
	input := session.Session{Segments: []session.Segment{{Text: "The plan is tentative."}}}
	for _, content := range []string{
		`{"markdown":"","evidence":[{"text":"Plan","quote":"The plan is tentative."}]}`,
		`{"markdown":"Plan","evidence":[]}`,
		`{"markdown":"Approved","evidence":[{"text":"Approved","quote":"The plan is approved."}]}`,
		`{"markdown":"Plan","evidence":[{"text":"","quote":"The plan is tentative."}]}`,
		`{"markdown":"Plan","evidence":[{"text":"Plan","quote":" "}]}`,
		`{"markdown":"Plan","evidence":null}`,
		`{"markdown":"Plan","evidence":[],"unexpected":true}`,
		`{"markdown":"Plan","evidence":[{"text":"Plan","quote":"The plan is tentative."}]}{}`,
	} {
		t.Run(content, func(t *testing.T) {
			complete := meetingCompletion(func(context.Context, string, string, string, map[string]any, func(string)) (string, error) {
				return content, nil
			})
			if _, err := enhanceMeetingDocument(context.Background(), input, complete, meetingDocumentRefinedInstructions, nil); err == nil {
				t.Fatal("accepted invalid model output")
			}
		})
	}
}

func TestMeetingDocumentLongSourcesAreBoundedAndMerged(t *testing.T) {
	input := session.Session{
		Meeting:  &session.Meeting{Notes: "- Preserve the evidence"},
		Segments: []session.Segment{{Text: strings.Repeat("evidence ", 2000)}},
	}
	extracts, merges := 0, 0
	complete := meetingCompletion(func(ctx context.Context, name, instructions, source string, schema map[string]any, preview func(string)) (string, error) {
		if len(source)+len(instructions) > 15*1024 {
			t.Fatal("unbounded completion request")
		}
		var document any
		if schema["properties"].(map[string]any)["evidence"] != nil {
			extracts++
			// Two ordinary four-kilobyte drafts should fit beside the full
			// style instructions without triggering the oversized-input guard.
			document = meetingDocument{Markdown: "## Partial\n- " + strings.Repeat("detail ", 600), Evidence: []meetingDocumentEvidence{{Text: "Evidence", Quote: "evidence"}}}
		} else {
			merges++
			if !strings.Contains(source, "Earlier partial notebook:") || !strings.Contains(source, "Later partial notebook:") {
				t.Fatal("merge lost source order")
			}
			document = map[string]string{"markdown": "## Merged\n- Evidence"}
		}
		data, _ := json.Marshal(document)
		return string(data), nil
	})
	got, err := enhanceMeetingDocument(context.Background(), input, complete, meetingDocumentInstructions, nil)
	if err != nil || got != "## Merged\n- Evidence" || extracts < 2 || merges != extracts-1 {
		t.Fatalf("result %q, extractions %d, merges %d, error %v", got, extracts, merges, err)
	}
}

func TestMeetingDocumentCancellationAndNoTranscript(t *testing.T) {
	input := session.Session{Meeting: &session.Meeting{Notes: "- My own note"}}
	complete := meetingCompletion(func(context.Context, string, string, string, map[string]any, func(string)) (string, error) {
		t.Fatal("model called without transcript or after cancellation")
		return "", nil
	})
	got, err := enhanceMeetingDocument(context.Background(), input, complete, meetingDocumentInstructions, nil)
	if err != nil || got != input.Meeting.Notes {
		t.Fatalf("empty transcript returned %q, %v", got, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := enhanceMeetingDocument(ctx, input, complete, meetingDocumentInstructions, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation returned %v", err)
	}
}

func TestMeetingDocumentOversizedMergeFailsWithoutTruncation(t *testing.T) {
	input := session.Session{Segments: []session.Segment{{Text: strings.Repeat("evidence ", 1000)}}}
	complete := meetingCompletion(func(context.Context, string, string, string, map[string]any, func(string)) (string, error) {
		data, _ := json.Marshal(meetingDocument{
			Markdown: strings.Repeat("Substantive detail. ", 600),
			Evidence: []meetingDocumentEvidence{{Text: "Evidence", Quote: "evidence"}},
		})
		return string(data), nil
	})
	if _, err := enhanceMeetingDocument(context.Background(), input, complete, meetingDocumentInstructions, nil); err == nil || !strings.Contains(err.Error(), "too detailed") {
		t.Fatalf("oversized merge returned %v", err)
	}
}
