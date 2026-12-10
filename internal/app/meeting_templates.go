package app

import (
	"errors"
	"regexp"
	"slices"
	"strings"

	"tala/internal/models"
	"tala/internal/session"
)

func BuiltinMeetingTemplates() []models.MeetingTemplate {
	return []models.MeetingTemplate{
		{ID: "topic-refined", Name: "Auto · Topic notes", Description: "Organize the meeting into concise topics.", Style: "topic-document-v2", Prompt: meetingDocumentRefinedInstructions},
		{ID: "topic-document", Name: "Topic notes (detailed)", Description: "Organize topics with supporting details.", Style: "topic-document", Prompt: meetingDocumentInstructions},
		{ID: "outline", Name: "Keep my outline", Description: "Add transcript details to your original notes."},
		{
			ID: "one-on-one", Name: "1:1 Check-in", Description: "Capture updates, feedback, and next steps.", Style: "topic-document-v2",
			Prompt: meetingDocumentRefinedInstructions + "\n\nFor a 1:1 check-in, prioritize updates, blockers, two-way feedback, growth goals, and agreed next steps. Attribute feedback and commitments only when the source identifies the person.",
		},
		{
			ID: "standup", Name: "Standup / Sync", Description: "Capture progress, plans, blockers, and decisions.", Style: "topic-document-v2",
			Prompt: meetingDocumentRefinedInstructions + "\n\nFor a standup or sync, prioritize completed work, planned work, blockers, dependencies, and confirmed decisions. Identify owners and next steps where stated.",
		},
		{
			ID: "interview", Name: "User / Research Interview", Description: "Capture what the participant said and what needs follow-up.", Style: "topic-document-v2",
			Prompt: meetingDocumentRefinedInstructions + "\n\nFor a research interview, prioritize the participant's background, workflows, insights, pain points, notable verbatim quotes, and open research questions. Distinguish participant statements from interviewer hypotheses.",
		},
		{
			ID: "lecture", Name: "Lecture / Study Guide", Description: "Capture concepts, examples, and review questions.", Style: "topic-document-v2",
			Prompt: meetingDocumentRefinedInstructions + "\n\nFor a lecture, prioritize core concepts, explanations, worked examples, and key terms. Include review questions that can be answered from the source and tie each topic to supporting evidence.",
		},
	}
}

func (c *Controller) AllMeetingTemplates() []models.MeetingTemplate {
	return append(BuiltinMeetingTemplates(), c.Models.Settings().CustomTemplates...)
}

var meetingTemplateID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)

func (c *Controller) SaveCustomTemplate(t models.MeetingTemplate) ([]models.MeetingTemplate, error) {
	t.ID = strings.TrimSpace(t.ID)
	t.Name = strings.TrimSpace(t.Name)
	t.Description = strings.TrimSpace(t.Description)
	t.Prompt = strings.TrimSpace(t.Prompt)
	if t.ID == "" {
		t.ID = "custom-" + session.ID()
	}
	if !meetingTemplateID.MatchString(t.ID) {
		return nil, errors.New("invalid meeting template ID")
	}
	if findMeetingTemplate(BuiltinMeetingTemplates(), t.ID) >= 0 {
		return nil, errors.New("built-in meeting templates cannot be changed")
	}
	if t.Name == "" {
		return nil, errors.New("enter a meeting template name")
	}
	switch t.Style {
	case "", "topic-document", "topic-document-v2":
	default:
		return nil, errors.New("choose an available meeting note style")
	}

	c.settingsMu.Lock()
	defer c.settingsMu.Unlock()
	settings := c.Models.Settings()
	if index := findMeetingTemplate(settings.CustomTemplates, t.ID); index >= 0 {
		settings.CustomTemplates[index] = t
	} else {
		settings.CustomTemplates = append(settings.CustomTemplates, t)
	}
	return c.saveMeetingTemplates(settings)
}

func (c *Controller) DeleteCustomTemplate(id string) ([]models.MeetingTemplate, error) {
	if findMeetingTemplate(BuiltinMeetingTemplates(), id) >= 0 {
		return nil, errors.New("built-in meeting templates cannot be deleted")
	}
	c.settingsMu.Lock()
	defer c.settingsMu.Unlock()
	settings := c.Models.Settings()
	index := findMeetingTemplate(settings.CustomTemplates, id)
	if index < 0 {
		return nil, errors.New("meeting template not found")
	}
	settings.CustomTemplates = slices.Delete(settings.CustomTemplates, index, index+1)
	return c.saveMeetingTemplates(settings)
}

func (c *Controller) saveMeetingTemplates(settings models.Settings) ([]models.MeetingTemplate, error) {
	if err := c.Models.Save(settings); err != nil {
		return nil, err
	}
	c.Emit("settings", settings)
	return append(BuiltinMeetingTemplates(), settings.CustomTemplates...), nil
}

func findMeetingTemplate(templates []models.MeetingTemplate, id string) int {
	return slices.IndexFunc(templates, func(t models.MeetingTemplate) bool { return t.ID == id })
}

func resolveMeetingTemplate(settings models.Settings, id string) (models.MeetingPrompts, string, error) {
	if id == "" {
		return settings.MeetingPrompts, "", nil
	}
	for _, templates := range [][]models.MeetingTemplate{settings.CustomTemplates, BuiltinMeetingTemplates()} {
		if index := findMeetingTemplate(templates, id); index >= 0 {
			t := templates[index]
			return models.MeetingPrompts{DocumentStyle: t.Style, Summary: t.Prompt, Enhancement: t.Prompt}, t.Prompt, nil
		}
	}
	return models.MeetingPrompts{}, "", errors.New("meeting template not found")
}
