package app

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"tala/internal/models"
	"tala/internal/session"
)

type notesLabPrompt struct {
	Mode         string `json:"mode,omitempty"`
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	Instructions string `json:"instructions"`
}

type notesLabCase struct {
	ID         string           `json:"id"`
	Title      string           `json:"title"`
	Scenario   string           `json:"scenario"`
	Date       string           `json:"date"`
	Notes      string           `json:"notes"`
	Transcript string           `json:"transcript"`
	Rubric     []string         `json:"rubric"`
	Outputs    []notesLabOutput `json:"outputs,omitempty"`
}

type notesLabOutput struct {
	PromptID string             `json:"promptId"`
	Markdown string             `json:"markdown"`
	Error    string             `json:"error,omitempty"`
	Evidence []notesLabEvidence `json:"evidence,omitempty"`
}

type notesLabEvidence struct {
	Text  string `json:"text"`
	Quote string `json:"quote"`
}

type notesLabRun struct {
	ID          string           `json:"id"`
	Model       string           `json:"model"`
	GeneratedAt time.Time        `json:"generatedAt"`
	Prompts     []notesLabPrompt `json:"prompts"`
	Cases       []notesLabCase   `json:"cases"`
}

var notesLabTurn = regexp.MustCompile(`^\[(\d{2}):([0-5]\d)\] (\S.*)$`)

// This opt-in experiment exercises the same completion, chunking, evidence
// validation, and notebook renderer as the built-in local enhancement.
func TestMeetingNotesLab(t *testing.T) {
	resultPath := os.Getenv("TALA_NOTES_LAB_RESULT")
	if resultPath == "" {
		t.Skip("run make notes-lab-generate to generate comparison outputs")
	}
	model, executable := os.Getenv("TALA_TEST_SUMMARY_MODEL"), os.Getenv("TALA_TEST_SUMMARY_RUNTIME")
	for _, path := range []string{model, executable} {
		if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
			t.Fatalf("set TALA_TEST_SUMMARY_MODEL and TALA_TEST_SUMMARY_RUNTIME to installed files (invalid path %q)", path)
		}
	}

	run := notesLabRun{ID: session.ID(), Model: filepath.Base(model), GeneratedAt: time.Now().UTC()}
	sourceDir := filepath.Join("..", "..", "experiments", "notes-lab")
	readNotesLabJSON(t, filepath.Join(sourceDir, "prompts.json"), &run.Prompts)
	readNotesLabJSON(t, filepath.Join(sourceDir, "fixtures.json"), &run.Cases)
	var previous notesLabRun
	if path := os.Getenv("TALA_NOTES_LAB_PREVIOUS"); path != "" {
		readNotesLabJSON(t, path, &previous)
	}
	if len(run.Cases) == 0 || len(run.Prompts) < 2 {
		t.Fatal("the lab needs at least one fixture and two prompts")
	}
	promptIDs := map[string]bool{}
	for i := range run.Prompts {
		prompt := &run.Prompts[i]
		if prompt.ID == "" || prompt.Name == "" || promptIDs[prompt.ID] {
			t.Fatalf("invalid or duplicate prompt %q", prompt.ID)
		}
		promptIDs[prompt.ID] = true
		if prompt.ID == "baseline" {
			prompt.Instructions = enhancementInstructions
		}
		if strings.TrimSpace(prompt.Instructions) == "" {
			t.Fatalf("prompt %q has no instructions", prompt.ID)
		}
	}

	caseIDs := map[string]bool{}
	inputs := make([]session.Session, len(run.Cases))
	for i := range run.Cases {
		fixture := &run.Cases[i]
		if fixture.ID == "" || caseIDs[fixture.ID] || strings.TrimSpace(fixture.Notes) == "" {
			t.Fatalf("invalid or duplicate fixture %q, typed notes are required", fixture.ID)
		}
		caseIDs[fixture.ID] = true
		inputs[i] = notesLabSession(t, *fixture)
		transcript := inputs[i]
		transcript.Meeting = nil
		fixture.Transcript = strings.TrimSpace(meetingEvidence(transcript))
		fixture.Outputs = nil
	}

	ctx := t.Context()
	runtime, err := startLocalRuntime(ctx, executable, model, 16384)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.close()
	startup, cancel := context.WithTimeout(ctx, time.Minute)
	err = runtime.ready(startup)
	cancel()
	if err != nil {
		t.Fatalf("load the local model: %v", err)
	}

	complete := meetingCompletion(runtime.completeMeeting)
	for i := range run.Cases {
		fixture := &run.Cases[i]
		for _, prompt := range run.Prompts {
			if err := ctx.Err(); err != nil {
				t.Fatal(err)
			}
			if output := reuseNotesLabOutput(previous, run.Model, *fixture, prompt); output != nil {
				t.Logf("Reusing %s / %s", fixture.ID, prompt.ID)
				fixture.Outputs = append(fixture.Outputs, *output)
				continue
			}
			t.Logf("Generating %s / %s", fixture.ID, prompt.ID)
			cell, cancel := context.WithTimeout(ctx, 3*time.Minute)
			output := generateNotesLabOutput(cell, inputs[i], complete, prompt)
			cancel()
			if output.Error != "" {
				t.Logf("%s / %s: %s", fixture.ID, prompt.ID, output.Error)
			}
			fixture.Outputs = append(fixture.Outputs, output)
		}
	}

	data, err := json.MarshalIndent(run, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := models.AtomicWrite(resultPath, append(data, '\n')); err != nil {
		t.Fatal(err)
	}
	t.Logf("Wrote %d outputs for run %s to %s", len(run.Cases)*len(run.Prompts), run.ID, resultPath)
}

// Explicitly supplied prior runs can preserve the control outputs between ballots.
// Match the actual model inputs and prompt before reusing a successful generation.
func reuseNotesLabOutput(previous notesLabRun, model string, fixture notesLabCase, prompt notesLabPrompt) *notesLabOutput {
	if previous.Model != model {
		return nil
	}
	matched := false
	for _, prior := range previous.Prompts {
		if prior.ID == prompt.ID && prior.Mode == prompt.Mode && prior.Instructions == prompt.Instructions {
			matched = true
		}
	}
	if !matched {
		return nil
	}
	for _, prior := range previous.Cases {
		if prior.ID != fixture.ID || prior.Notes != fixture.Notes || prior.Transcript != fixture.Transcript {
			continue
		}
		for _, output := range prior.Outputs {
			if output.PromptID == prompt.ID && output.Error == "" && strings.TrimSpace(output.Markdown) != "" {
				return &output
			}
		}
	}
	return nil
}

func TestNotesLabReuseRequiresMatchingInputs(t *testing.T) {
	prompt := notesLabPrompt{ID: "control", Mode: "document", Instructions: "Keep source details"}
	fixture := notesLabCase{ID: "meeting", Notes: "My notes", Transcript: "The transcript"}
	priorCase := fixture
	priorCase.Outputs = []notesLabOutput{{PromptID: prompt.ID, Markdown: "Saved output"}}
	previous := notesLabRun{Model: "model.gguf", Prompts: []notesLabPrompt{prompt}, Cases: []notesLabCase{priorCase}}
	if output := reuseNotesLabOutput(previous, previous.Model, fixture, prompt); output == nil || output.Markdown != "Saved output" {
		t.Fatal("matching control output was not reused")
	}
	changedPrompt := prompt
	changedPrompt.Instructions += " differently"
	changedFixture := fixture
	changedFixture.Transcript += " corrected"
	for _, output := range []*notesLabOutput{
		reuseNotesLabOutput(previous, "different.gguf", fixture, prompt),
		reuseNotesLabOutput(previous, previous.Model, fixture, changedPrompt),
		reuseNotesLabOutput(previous, previous.Model, changedFixture, prompt),
	} {
		if output != nil {
			t.Fatal("reused an output after model, prompt, or transcript changed")
		}
	}
}

func readNotesLabJSON(t *testing.T, path string, dest any) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(data, dest)
	}
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
}

func notesLabSession(t *testing.T, fixture notesLabCase) session.Session {
	t.Helper()
	v := session.Session{Title: fixture.Title, Meeting: &session.Meeting{Notes: fixture.Notes}}
	for _, line := range strings.Split(strings.TrimSpace(fixture.Transcript), "\n") {
		turn := notesLabTurn.FindStringSubmatch(line)
		if turn == nil {
			t.Fatalf("fixture %s has an invalid transcript line %q", fixture.ID, line)
		}
		minutes, _ := strconv.Atoi(turn[1])
		seconds, _ := strconv.Atoi(turn[2])
		start := float64(minutes*60 + seconds)
		// Speaker names are explicit transcript text in the synthetic cases.
		v.Segments = append(v.Segments, session.Segment{ID: strconv.Itoa(len(v.Segments)), Start: start, Source: "System Audio", Text: turn[3], Final: true})
	}
	return v
}

func generateNotesLabOutput(ctx context.Context, input session.Session, complete meetingCompletion, prompt notesLabPrompt) notesLabOutput {
	if prompt.Mode == "document" {
		return generateNotesLabDocument(ctx, input, complete, prompt)
	}
	output := notesLabOutput{PromptID: prompt.ID}
	seen := map[notesLabEvidence]bool{}
	record := func(text, quote string) {
		entry := notesLabEvidence{Text: text, Quote: quote}
		if !seen[entry] {
			output.Evidence = append(output.Evidence, entry)
			seen[entry] = true
		}
	}
	markdown, err := enhanceMeeting(ctx, input, func(ctx context.Context, source string, onPartial func(noteEnhancement)) (noteEnhancement, error) {
		result, err := complete.enhanceNotes(ctx, prompt.Instructions, source, onPartial)
		if err == nil {
			for _, addition := range result.Additions {
				record(addition.Text, addition.Evidence)
			}
			for _, extra := range result.Extras {
				record(extra.Text, extra.Evidence)
			}
		}
		return result, err
	}, nil)
	if err != nil {
		return notesLabOutput{PromptID: prompt.ID, Error: err.Error()}
	}
	output.Markdown = markdown
	return output
}

func generateNotesLabDocument(ctx context.Context, input session.Session, complete meetingCompletion, prompt notesLabPrompt) notesLabOutput {
	output := notesLabOutput{PromptID: prompt.ID}
	text := map[string]any{"type": "string"}
	schema := map[string]any{
		"type": "object", "additionalProperties": false, "required": []string{"markdown", "evidence"},
		"properties": map[string]any{
			"markdown": text,
			"evidence": map[string]any{"type": "array", "items": map[string]any{
				"type": "object", "additionalProperties": false, "required": []string{"text", "quote"},
				"properties": map[string]any{"text": text, "quote": text},
			}},
		},
	}
	transcript := input
	transcript.Meeting = nil
	evidence := meetingEvidence(transcript)
	source := "Original notes:\n" + input.Meeting.Notes + "\n\nTranscript:\n" + evidence
	content, err := complete(ctx, "enhanced_document", prompt.Instructions, source, schema, nil)
	var document struct {
		Markdown string             `json:"markdown"`
		Evidence []notesLabEvidence `json:"evidence"`
	}
	if err == nil {
		err = json.Unmarshal([]byte(content), &document)
	}
	if err != nil {
		output.Error = err.Error()
		return output
	}
	if strings.TrimSpace(document.Markdown) == "" || len(document.Evidence) == 0 {
		output.Error = "The model returned an empty document or no transcript evidence."
		return output
	}
	for _, item := range document.Evidence {
		if strings.TrimSpace(item.Text) == "" || strings.TrimSpace(item.Quote) == "" || !strings.Contains(evidence, item.Quote) {
			output.Error = "The model returned document evidence without a matching transcript quote."
			return output
		}
	}
	output.Markdown, output.Evidence = document.Markdown, document.Evidence
	return output
}
