package app

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"tala/internal/models"
	"tala/internal/session"
)

func TestCustomMeetingTemplatesPersistAndRejectBuiltInIDs(t *testing.T) {
	t.Setenv("TALA_DATA_DIR", t.TempDir())
	c, _ := meetingController(t)
	builtins := BuiltinMeetingTemplates()
	if len(builtins) != 7 || builtins[0].ID != "topic-refined" || builtins[2].ID != "outline" {
		t.Fatalf("built-in templates %+v", builtins)
	}
	templates, err := c.SaveCustomTemplate(models.MeetingTemplate{Name: " Project updates ", Style: "topic-document-v2", Prompt: " Capture blockers. "})
	if err != nil || len(templates) != len(builtins)+1 {
		t.Fatalf("create template %+v: %v", templates, err)
	}
	template := templates[len(builtins)]
	if template.ID == "" || template.Name != "Project updates" || template.Prompt != "Capture blockers." {
		t.Fatalf("custom template %+v", template)
	}
	reopened, _ := meetingController(t)
	if got := reopened.AllMeetingTemplates(); len(got) != len(templates) || got[len(builtins)] != template {
		t.Fatalf("reopened templates %+v", got)
	}
	template.Name = "Weekly updates"
	if got, err := reopened.SaveCustomTemplate(template); err != nil || len(got) != len(templates) || got[len(builtins)].Name != template.Name {
		t.Fatalf("update template %+v: %v", got, err)
	}
	event := <-c.Events
	if event.Type != "settings" || event.Data.(models.Settings).CustomTemplates[0].ID != template.ID {
		t.Fatalf("missing settings event: %+v", event)
	}
	for _, id := range []string{"outline", "bad id"} {
		if _, err := c.SaveCustomTemplate(models.MeetingTemplate{ID: id, Name: "Invalid"}); err == nil {
			t.Fatalf("accepted custom template ID %q", id)
		}
	}
	if _, err := c.DeleteCustomTemplate("outline"); err == nil {
		t.Fatal("deleted a built-in template")
	}
	if got, err := c.DeleteCustomTemplate(template.ID); err != nil || len(got) != len(builtins) {
		t.Fatalf("delete template %+v: %v", got, err)
	}
}

func TestCloudMeetingSummaryDuringRecordingSavesTemplateTitleAndEvidence(t *testing.T) {
	t.Setenv("TALA_DATA_DIR", t.TempDir())
	c, _ := meetingController(t)
	v, err := c.Store.CreateBlankMeeting("", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Store.Update(v.ID, func(v *session.Session) error {
		v.Status = "recording"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	seg, err := c.Store.Append(v.ID, session.Segment{Text: "Ship Thursday.", Start: 10, End: 11})
	if err != nil {
		t.Fatal(err)
	}
	c.live.Active, c.activeJob, c.modelBusy = true, "whisper-job", true
	c.meetingKeys, c.meetingKeyReady = testMeetingKeys{}, map[string]bool{}
	if _, err := c.ConfigureMeetingProvider("openai", "test-model", "test-key", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := c.SaveCustomTemplate(models.MeetingTemplate{ID: "launch", Name: "Launch", Style: "topic-document-v2", Prompt: "Capture the launch date."}); err != nil {
		t.Fatal(err)
	}
	previous := meetingCloudClient
	t.Cleanup(func() { meetingCloudClient = previous })
	meetingCloudClient = &http.Client{Transport: meetingTestTransport(func(r *http.Request) (*http.Response, error) {
		var request struct {
			Messages []struct{ Role, Content string }
			Format   struct {
				JSONSchema struct {
					Schema struct {
						Required []string
					}
				} `json:"json_schema"`
			} `json:"response_format"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		if len(request.Messages) != 2 || request.Messages[0].Content != "Capture the launch date." ||
			!strings.Contains(request.Messages[1].Content, "Ship Thursday.") ||
			len(request.Format.JSONSchema.Schema.Required) != 3 {
			t.Fatalf("cloud document request %+v", request)
		}
		output := chatMeetingTestEvent(`{"markdown":"## Launch\n- Thursday","evidence":[{"text":"Launch date","quote":"SHIP Thursday."}],"suggestedTitle":"Thursday launch"}`, "stop")
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(output))}, nil
	})}
	req := MeetingSummaryRequest{ID: v.ID, Provider: "openai", Model: "test-model", TemplateID: "launch"}
	got, err := c.GenerateMeetingSummary(req)
	if err != nil || got.TemplateID != "launch" || got.SuggestedTitle != "Thursday launch" || got.Summary != "## Launch\n- Thursday" ||
		len(got.Evidence) != 1 || got.Evidence[0].SegmentID != seg.ID || got.Evidence[0].Start != 10 {
		t.Fatalf("generated meeting %+v: %v", got, err)
	}
	v, err = c.Store.Get(v.ID)
	if err != nil || v.Title != "Thursday launch" || v.Status != "recording" {
		t.Fatalf("session after enhancement %+v: %v", v, err)
	}
	if err := c.Store.Update(v.ID, func(v *session.Session) error {
		v.Status = "processing"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GenerateMeetingSummary(req); err == nil || !strings.Contains(err.Error(), "transcription") {
		t.Fatalf("accepted processing meeting: %v", err)
	}
}
