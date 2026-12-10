package session

import (
	"strings"
	"testing"
)

func TestMeetingNotesSummaryAndCorrectionsSurviveReopen(t *testing.T) {
	s, v := sample(t)
	seg, err := s.Append(v.ID, Segment{Text: "ship Tuesday", Start: 1, End: 2, Source: "Microphone"})
	if err != nil {
		t.Fatal(err)
	}
	meeting, err := s.SaveMeetingNotes(v.ID, "Discuss launch · pakisend")
	if err != nil || meeting.Revision != 1 {
		t.Fatalf("save notes: %+v %v", meeting, err)
	}
	v, _ = s.Get(v.ID)
	fingerprint := MeetingFingerprint(v)
	meeting, err = s.SaveMeetingSummary(v.ID, "## Decisions\n\n- Ship Tuesday", "local", fingerprint)
	if err != nil || meeting.SummaryStale || meeting.Revision != 2 {
		t.Fatalf("save summary: %+v %v", meeting, err)
	}
	correction := "ship Wednesday"
	if err := s.Correct(v.ID, seg.ID, &correction); err != nil {
		t.Fatal(err)
	}
	reopened := &Store{Dir: s.Dir}
	got, err := reopened.Get(v.ID)
	if err != nil || got.Meeting == nil || !got.Meeting.SummaryStale || got.Meeting.Revision != 3 || !strings.Contains(got.Meeting.Notes, "pakisend") {
		t.Fatalf("meeting data lost: %+v %v", got.Meeting, err)
	}
	if err := s.Correct(v.ID, seg.ID, nil); err != nil {
		t.Fatal(err)
	}
	got, _ = reopened.Get(v.ID)
	if got.Meeting.SummaryStale || got.Meeting.Revision != 4 {
		t.Fatalf("restoring evidence did not restore freshness: %+v", got.Meeting)
	}
}

func TestMeetingSummaryMergesConcurrentNotesAndPreservesJournal(t *testing.T) {
	s, v := sample(t)
	_, _ = s.Append(v.ID, Segment{Text: "original evidence", Start: 1, End: 2})
	_, _ = s.SaveMeetingNotes(v.ID, "first notes")
	v, _ = s.Get(v.ID)
	fingerprint := MeetingFingerprint(v)
	_, _ = s.SaveMeetingNotes(v.ID, "edited during generation")
	_, _ = s.Append(v.ID, Segment{Text: "later evidence", Start: 2, End: 3})
	meeting, err := s.SaveMeetingSummary(v.ID, "Generated from first notes", "local", fingerprint)
	if err != nil || meeting.Notes != "edited during generation" || !meeting.SummaryStale || meeting.Revision != 3 {
		t.Fatalf("concurrent notes overwritten: %+v %v", meeting, err)
	}
	got, _ := s.Get(v.ID)
	if len(got.Segments) != 2 {
		t.Fatalf("journal changed: %+v", got.Segments)
	}
}

func TestMeetingAcceptedReviewUpdatesFreshnessAndRevision(t *testing.T) {
	s, v := sample(t)
	seg, _ := s.Append(v.ID, Segment{Text: "ship Tuesday", Start: 1, End: 2})
	_, _ = s.SaveMeetingNotes(v.ID, "launch")
	v, _ = s.Get(v.ID)
	_, _ = s.SaveMeetingSummary(v.ID, "summary", "local", MeetingFingerprint(v))
	_, _ = s.Suggest(v.ID, seg.ID, "ship Wednesday")
	if _, err := s.ResolveSuggestion(v.ID, seg.ID, true); err != nil {
		t.Fatal(err)
	}
	v, _ = s.Get(v.ID)
	if !v.Meeting.SummaryStale || v.Meeting.Revision != 3 {
		t.Fatalf("accepted review did not invalidate summary: %+v", v.Meeting)
	}
}

func TestEnhancedNotesEditsPreserveOriginalNotesAndGenerationProvenance(t *testing.T) {
	s, v := sample(t)
	const original = "## Budget\n- Not approved yet.\n\n## Launch\n- Ask about the date."
	_, _ = s.SaveMeetingNotes(v.ID, original)
	_, _ = s.Append(v.ID, Segment{Text: "Launch is Wednesday.", Start: 1, End: 2})
	v, _ = s.Get(v.ID)
	generated, err := s.SaveMeetingSummary(v.ID, "generated", "local-qwen", MeetingFingerprint(v))
	if err != nil {
		t.Fatal(err)
	}
	edited, err := s.SaveEnhancedNotes(v.ID, "## Budget\n- Not approved yet.\n\n## Launch\n- Wednesday; ask Mira.")
	if err != nil || edited.Notes != original || edited.Summary == generated.Summary || edited.Revision != generated.Revision+1 {
		t.Fatalf("enhanced edit changed original or lost revision: %+v %v", edited, err)
	}
	if edited.SummaryModel != generated.SummaryModel || edited.SummaryFingerprint != generated.SummaryFingerprint || !edited.SummaryUpdated.Equal(generated.SummaryUpdated) || edited.SummaryStale {
		t.Fatalf("editing changed generation provenance: before=%+v after=%+v", generated, edited)
	}
	reopened := &Store{Dir: s.Dir}
	got, _ := reopened.Get(v.ID)
	if got.Meeting.Notes != original || got.Meeting.Summary != edited.Summary {
		t.Fatal("separate source and enhanced versions were not persisted")
	}
	_, _ = s.SaveMeetingNotes(v.ID, original+"\n- New question")
	edited, err = s.SaveEnhancedNotes(v.ID, edited.Summary+"\n- Follow up.")
	if err != nil || !edited.SummaryStale || edited.SummaryFingerprint != generated.SummaryFingerprint {
		t.Fatalf("editing incorrectly refreshed stale source evidence: %+v %v", edited, err)
	}
}

func TestMeetingSummaryHistoryRestoresEvidenceAndFreshness(t *testing.T) {
	s := &Store{Dir: t.TempDir()}
	v, err := s.CreateBlankMeeting("", "")
	if err != nil {
		t.Fatal(err)
	}
	seg, err := s.Append(v.ID, Segment{Text: "Launch is Thursday.", Start: 12, End: 14})
	if err != nil {
		t.Fatal(err)
	}
	v, err = s.Get(v.ID)
	if err != nil {
		t.Fatal(err)
	}
	citation := MeetingCitation{Text: "Thursday launch", Quote: seg.Text, SegmentID: seg.ID, Start: seg.Start}
	first, err := s.SaveMeetingSummaryWithDetails(v.ID, "First", "local", MeetingFingerprint(v), "standup", " Project\nlaunch ", []MeetingCitation{citation})
	if err != nil || first.SummaryStale || first.SuggestedTitle != "Project launch" {
		t.Fatalf("first summary %+v: %v", first, err)
	}
	v, err = s.Get(v.ID)
	if err != nil || v.Title != "Project launch" {
		t.Fatalf("automatic title %+v: %v", v, err)
	}
	if _, err := s.SaveMeetingNotes(v.ID, "A new note"); err != nil {
		t.Fatal(err)
	}
	v, err = s.Get(v.ID)
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.SaveMeetingSummaryWithDetails(v.ID, "Second", "cloud", MeetingFingerprint(v), "topic-refined", "Another title", nil)
	if err != nil || second.SummaryStale || len(second.History) != 1 {
		t.Fatalf("second summary %+v: %v", second, err)
	}
	reopened := &Store{Dir: s.Dir}
	restored, err := reopened.RevertMeetingSummary(v.ID, 0)
	if err != nil || restored.Summary != "First" || restored.SummaryModel != "local" || restored.TemplateID != "standup" ||
		!restored.SummaryUpdated.Equal(first.SummaryUpdated) || len(restored.Evidence) != 1 || restored.Evidence[0] != citation ||
		!restored.SummaryStale || restored.Revision != second.Revision+1 || len(restored.History) != 1 || restored.History[0].Summary != "Second" {
		t.Fatalf("restored summary %+v: %v", restored, err)
	}
	redone, err := reopened.RevertMeetingSummary(v.ID, 0)
	if err != nil || redone.Summary != "Second" || redone.SummaryStale {
		t.Fatalf("redone summary %+v: %v", redone, err)
	}
	got, err := reopened.Get(v.ID)
	if err != nil || got.Title != "Project launch" || got.Meeting.Notes != "A new note" {
		t.Fatalf("session after revert %+v: %v", got, err)
	}
}

func TestMeetingSummaryHistoryCapsAndRejectsInvalidIndices(t *testing.T) {
	s, v := sample(t)
	for _, text := range []string{"one", "two", "three", "four", "five", "six", "seven"} {
		if _, err := s.SaveMeetingSummary(v.ID, text, "model", MeetingFingerprint(v)); err != nil {
			t.Fatal(err)
		}
	}
	for _, index := range []int{-1, 5} {
		if _, err := s.RevertMeetingSummary(v.ID, index); err == nil {
			t.Fatalf("accepted history index %d", index)
		}
	}
	got, err := s.RevertMeetingSummary(v.ID, 4)
	if err != nil || got.Summary != "two" || len(got.History) != 5 || got.History[0].Summary != "seven" || got.History[4].Summary != "three" {
		t.Fatalf("version cap and order %+v: %v", got, err)
	}
}
