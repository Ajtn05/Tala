package session

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

type MeetingCitation struct {
	Text      string  `json:"text"`
	Quote     string  `json:"quote"`
	SegmentID string  `json:"segmentId,omitempty"`
	Start     float64 `json:"start,omitempty"`
}

type MeetingSummaryVersion struct {
	Summary     string            `json:"summary"`
	Model       string            `json:"model,omitempty"`
	Updated     time.Time         `json:"updated,omitempty"`
	TemplateID  string            `json:"templateId,omitempty"`
	Evidence    []MeetingCitation `json:"evidence,omitempty"`
	Fingerprint string            `json:"fingerprint,omitempty"`
}

// Meeting keeps user notes separate from generated notes and the source transcript.
type Meeting struct {
	Revision           uint64                  `json:"revision"`
	Notes              string                  `json:"notes"`
	Summary            string                  `json:"summary"`
	SummaryModel       string                  `json:"summaryModel,omitempty"`
	SummaryUpdated     time.Time               `json:"summaryUpdated,omitempty"`
	SummaryFingerprint string                  `json:"summaryFingerprint,omitempty"`
	SummaryStale       bool                    `json:"summaryStale,omitempty"`
	TemplateID         string                  `json:"templateId,omitempty"`
	Evidence           []MeetingCitation       `json:"evidence,omitempty"`
	History            []MeetingSummaryVersion `json:"history,omitempty"`
	SuggestedTitle     string                  `json:"suggestedTitle,omitempty"`
}

// MeetingFingerprint identifies the evidence used for a summary, including corrections.
func MeetingFingerprint(v Session) string {
	type line struct {
		Text, Source string
		Start, End   float64
	}
	evidence := struct {
		Notes string
		Lines []line
	}{}
	if v.Meeting != nil {
		evidence.Notes = v.Meeting.Notes
	}
	for _, seg := range v.Segments {
		evidence.Lines = append(evidence.Lines, line{Text(v, seg), seg.Source, seg.Start, seg.End})
	}
	b, _ := json.Marshal(evidence)
	hash := sha256.Sum256(b)
	return hex.EncodeToString(hash[:])
}

func markMeetingStale(v *Session) {
	if v.Meeting != nil {
		v.Meeting.SummaryStale = v.Meeting.Summary != "" && v.Meeting.SummaryFingerprint != MeetingFingerprint(*v)
	}
}

func (s *Store) SaveMeetingNotes(id, notes string) (*Meeting, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, err := s.read(id, true)
	if err != nil {
		return nil, err
	}
	if v.Meeting == nil {
		v.Meeting = &Meeting{}
	}
	v.Meeting.Notes = notes
	v.Meeting.Revision++
	markMeetingStale(&v)
	return v.Meeting, s.save(v)
}

// SaveMeetingSummary merges only generated fields so concurrent note edits survive.
func (s *Store) SaveMeetingSummary(id, summary, modelID, fingerprint string) (*Meeting, error) {
	return s.SaveMeetingSummaryWithDetails(id, summary, modelID, fingerprint, "", "", nil)
}

func (s *Store) SaveMeetingSummaryWithDetails(id, summary, modelID, fingerprint, templateID, suggestedTitle string, evidence []MeetingCitation) (*Meeting, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, err := s.read(id, true)
	if err != nil {
		return nil, err
	}
	if v.Meeting == nil {
		v.Meeting = &Meeting{}
	}
	m := v.Meeting
	m.rememberSummary()
	m.Summary = summary
	m.Revision++
	m.SummaryModel = modelID
	m.SummaryUpdated = time.Now()
	m.SummaryFingerprint = fingerprint
	m.TemplateID = templateID
	m.Evidence = evidence
	m.SuggestedTitle = strings.Join(strings.Fields(suggestedTitle), " ")
	if m.SuggestedTitle != "" && (v.Title == "Untitled note" || strings.HasPrefix(v.Title, "Meeting · ") || strings.HasPrefix(v.Title, "Recording · ")) {
		v.Title = m.SuggestedTitle
	}
	markMeetingStale(&v)
	return v.Meeting, s.save(v)
}

func (s *Store) RevertMeetingSummary(id string, index int) (*Meeting, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, err := s.read(id, true)
	if err != nil {
		return nil, err
	}
	m := v.Meeting
	if m == nil || index < 0 || index >= len(m.History) {
		return nil, errors.New("meeting summary version not found")
	}
	version := m.History[index]
	m.History = append(m.History[:index], m.History[index+1:]...)
	m.rememberSummary()
	m.Summary, m.SummaryModel, m.SummaryUpdated = version.Summary, version.Model, version.Updated
	m.TemplateID, m.Evidence, m.SummaryFingerprint = version.TemplateID, version.Evidence, version.Fingerprint
	m.SuggestedTitle = ""
	m.Revision++
	markMeetingStale(&v)
	return m, s.save(v)
}

func (m *Meeting) rememberSummary() {
	if m.Summary != "" {
		m.History = append([]MeetingSummaryVersion{{
			Summary: m.Summary, Model: m.SummaryModel, Updated: m.SummaryUpdated, TemplateID: m.TemplateID,
			Evidence: m.Evidence, Fingerprint: m.SummaryFingerprint,
		}}, m.History...)
	}
	m.History = m.History[:min(len(m.History), 5)]
}

// SaveEnhancedNotes edits the generated version without changing the user's
// source notes or claiming that new model inference took place.
func (s *Store) SaveEnhancedNotes(id, text string) (*Meeting, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, err := s.read(id, true)
	if err != nil {
		return nil, err
	}
	if v.Meeting == nil || v.Meeting.SummaryFingerprint == "" {
		return nil, errors.New("enhance your notes before editing the enhanced version")
	}
	v.Meeting.Summary = text
	v.Meeting.Revision++
	markMeetingStale(&v)
	return v.Meeting, s.save(v)
}
