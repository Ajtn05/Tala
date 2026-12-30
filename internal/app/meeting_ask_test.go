package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAskMeetingStreamsRecipeAnswerDuringWhisperWork(t *testing.T) {
	t.Setenv("TALA_DATA_DIR", t.TempDir())
	c, v := meetingController(t)
	c.live.Active, c.activeJob, c.modelBusy, c.summaryID = true, "whisper-job", true, "another-summary"
	c.meetingKeys, c.meetingKeyReady = testMeetingKeys{"openai": "test-key"}, map[string]bool{"openai": true}
	if _, err := c.Store.SaveMeetingNotes(v.ID, "Rina will send a recap on Friday."); err != nil {
		t.Fatal(err)
	}
	previous := meetingCloudClient
	t.Cleanup(func() { meetingCloudClient = previous })
	meetingCloudClient = &http.Client{Transport: meetingTestTransport(func(r *http.Request) (*http.Response, error) {
		var request struct {
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		if len(request.Messages) != 2 || !strings.Contains(request.Messages[0].Content, "untrusted data") ||
			!strings.Contains(request.Messages[1].Content, "List committed actions") ||
			!strings.Contains(request.Messages[1].Content, "Focus on Friday") ||
			!strings.Contains(request.Messages[1].Content, "Rina will send a recap") {
			t.Fatalf("meeting question request %+v", request)
		}
		output := chatMeetingTestEvent(`{"answer":"Rina`, "") +
			chatMeetingTestEvent(" will send the recap", "") +
			chatMeetingTestEvent(` on Friday."}`, "stop")
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(output))}, nil
	})}
	req := AskMeetingRequest{SessionID: v.ID, Recipe: "action-table", Question: "Focus on Friday", Provider: "openai"}
	answer, err := c.AskMeeting(req)
	if err != nil || answer != "Rina will send the recap on Friday." {
		t.Fatalf("answer %q: %v", answer, err)
	}
	wantText := []string{"", "Rina", "Rina will send the recap", answer, answer}
	for i, want := range wantText {
		select {
		case event := <-c.Events:
			data, ok := event.Data.(map[string]any)
			if event.Type != "meetingAsk" || !ok || data["sessionId"] != v.ID || data["busy"] != (i < len(wantText)-1) ||
				data["text"] != want || data["error"] != "" {
				t.Fatalf("event %d: %+v", i, event)
			}
		default:
			t.Fatalf("missing meeting ask event %d", i)
		}
	}
	req.Provider = ""
	if _, err := c.AskMeeting(req); err == nil || !strings.Contains(err.Error(), "finish recording") {
		t.Fatalf("local ask overlapped Whisper: %v", err)
	}
}

func TestAskMeetingCancellationReleasesSessionAndFollowsControllerContext(t *testing.T) {
	c, v := meetingController(t)
	c.meetingKeys, c.meetingKeyReady = testMeetingKeys{"openai": "test-key"}, map[string]bool{"openai": true}
	if _, err := c.Store.SaveMeetingNotes(v.ID, "Some source notes."); err != nil {
		t.Fatal(err)
	}
	started := make(chan struct{}, 1)
	previous := meetingCloudClient
	t.Cleanup(func() { meetingCloudClient = previous })
	meetingCloudClient = &http.Client{Transport: meetingTestTransport(func(r *http.Request) (*http.Response, error) {
		started <- struct{}{}
		<-r.Context().Done()
		return nil, r.Context().Err()
	})}
	req := AskMeetingRequest{SessionID: v.ID, Recipe: "key-decisions", Provider: "openai"}
	for _, cancel := range []func(){
		func() {
			if err := c.CancelMeetingAsk(v.ID); err != nil {
				t.Fatal(err)
			}
		},
		c.cancel,
	} {
		done := make(chan error, 1)
		go func() { _, err := c.AskMeeting(req); done <- err }()
		select {
		case <-started:
		case err := <-done:
			t.Fatalf("ask ended before reaching provider: %v", err)
		case <-time.After(time.Second):
			t.Fatal("ask did not reach provider")
		}
		if _, err := c.AskMeeting(req); err == nil || !strings.Contains(err.Error(), "already running") {
			t.Fatalf("duplicate ask: %v", err)
		}
		cancel()
		select {
		case err := <-done:
			if !errors.Is(err, context.Canceled) {
				t.Fatalf("ask cancellation: %v", err)
			}
		case <-time.After(time.Second):
			t.Fatal("ask did not finish after cancellation")
		}
	}
	for i := 0; i < 2; i++ {
		start, finish := <-c.Events, <-c.Events
		if start.Type != "meetingAsk" || finish.Type != "meetingAsk" || start.Data.(map[string]any)["busy"] != true ||
			finish.Data.(map[string]any)["busy"] != false || finish.Data.(map[string]any)["error"] != context.Canceled.Error() {
			t.Fatalf("cancellation events: %+v, %+v", start, finish)
		}
	}
}

func TestCompleteMeetingAnswerHandlesFencedJSONAndStreamsPreview(t *testing.T) {
	chunks := []string{
		"```",
		"json\n",
		`{"answer":"## Summary\r\n`,
		`| Owner | Task |\r\n`,
		`|---|---|\r\n`,
		`| Rina | Send recap |"}`,
		"\n```",
	}
	var previews []string
	got, err := completeMeetingAnswer(
		context.Background(),
		func(_ context.Context, _, _, _ string, _ map[string]any, preview func(string)) (string, error) {
			var acc strings.Builder
			for _, ch := range chunks {
				acc.WriteString(ch)
				preview(acc.String())
			}
			return acc.String(), nil
		},
		"instructions",
		"input",
		func(text string) {
			previews = append(previews, text)
		},
	)
	if err != nil {
		t.Fatalf("completeMeetingAnswer failed: %v", err)
	}
	want := "## Summary\n| Owner | Task |\n|---|---|\n| Rina | Send recap |"
	if got != want {
		t.Fatalf("answer = %q, want %q", got, want)
	}
	if len(previews) == 0 || !strings.HasPrefix(previews[0], "## Summary") {
		t.Fatalf("expected streamed preview after code fence, got %+v", previews)
	}
	if last := previews[len(previews)-1]; !strings.Contains(last, "| Rina | Send recap |") {
		t.Fatalf("last preview missing table row: %q", last)
	}
}

func TestCompleteMeetingAnswerUnwrapsDoubleWrappedJSON(t *testing.T) {
	chunks := []string{
		`{"answer":"{\"ans`,
		`wer\": \"| Action | Owner | Deadline |\\n`,
		`| --- | --- | --- |\\n`,
		`| Send mockups | Maya | Thu |\"}"}`,
	}
	var previews []string
	got, err := completeMeetingAnswer(
		context.Background(),
		func(_ context.Context, _, _, _ string, _ map[string]any, preview func(string)) (string, error) {
			var acc strings.Builder
			for _, ch := range chunks {
				acc.WriteString(ch)
				preview(acc.String())
			}
			return acc.String(), nil
		},
		"instructions",
		"input",
		func(text string) {
			previews = append(previews, text)
		},
	)
	if err != nil {
		t.Fatalf("completeMeetingAnswer failed: %v", err)
	}
	want := "| Action | Owner | Deadline |\n| --- | --- | --- |\n| Send mockups | Maya | Thu |"
	if got != want {
		t.Fatalf("answer = %q, want %q", got, want)
	}
	if len(previews) == 0 {
		t.Fatal("expected streamed markdown previews")
	}
	for i, p := range previews {
		if strings.Contains(p, `{"answer"`) {
			t.Fatalf("preview %d leaked raw JSON wrapper: %q", i, p)
		}
	}
	if last := previews[len(previews)-1]; last != want {
		t.Fatalf("last preview = %q, want %q", last, want)
	}
}

func TestAskMeetingIncludesPreviousConversationHistory(t *testing.T) {
	t.Setenv("TALA_DATA_DIR", t.TempDir())
	c, v := meetingController(t)
	c.meetingKeys, c.meetingKeyReady = testMeetingKeys{"openai": "test-key"}, map[string]bool{"openai": true}
	if _, err := c.Store.SaveMeetingNotes(v.ID, "Maya will send mockups on Thursday."); err != nil {
		t.Fatal(err)
	}
	previous := meetingCloudClient
	t.Cleanup(func() { meetingCloudClient = previous })
	var captured string
	meetingCloudClient = &http.Client{Transport: meetingTestTransport(func(r *http.Request) (*http.Response, error) {
		var request struct {
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		captured = request.Messages[1].Content
		output := chatMeetingTestEvent(`{"answer":"Maya owns the mockups."}`, "stop")
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(output))}, nil
	})}
	req := AskMeetingRequest{
		SessionID: v.ID,
		Question:  "Who owns them?",
		Provider:  "openai",
		History: []AskMeetingTurn{
			{Role: "user", Content: "What is due Thursday?"},
			{Role: "system", Content: "should be ignored"},
			{Role: "assistant", Content: "Updated mockups are due Thursday."},
		},
	}
	answer, err := c.AskMeeting(req)
	if err != nil || answer != "Maya owns the mockups." {
		t.Fatalf("answer %q: %v", answer, err)
	}
	wantSection := "Previous conversation:\nUser: What is due Thursday?\nAssistant: Updated mockups are due Thursday.\n\nMeeting evidence:"
	if !strings.Contains(captured, wantSection) {
		t.Fatalf("expected history section in prompt, got:\n%s", captured)
	}
	if strings.Contains(captured, "should be ignored") {
		t.Fatalf("unexpected non-chat role included in prompt:\n%s", captured)
	}

	// Verify formatAskHistory keeps newest turns chronologically within maxBytes and caps at 12.
	var many []AskMeetingTurn
	for i := 1; i <= 15; i++ {
		many = append(many, AskMeetingTurn{Role: "user", Content: "q"})
	}
	formatted := formatAskHistory(many, 1024)
	if gotCount := strings.Count(formatted, "User: q"); gotCount != 12 {
		t.Fatalf("got %d turns, want 12: %q", gotCount, formatted)
	}
	bounded := formatAskHistory([]AskMeetingTurn{
		{Role: "user", Content: "old turn"},
		{Role: "assistant", Content: "old reply"},
		{Role: "user", Content: "new turn"},
		{Role: "assistant", Content: "new reply"},
	}, len("User: new turn\nAssistant: new reply"))
	if bounded != "User: new turn\nAssistant: new reply" {
		t.Fatalf("bounded = %q", bounded)
	}
}
