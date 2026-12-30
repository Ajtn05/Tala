//go:build darwin

// Package dashboard hosts bundled assets in AppKit/WKWebView. The bridge has no network listener.
package dashboard

/*
#cgo darwin CFLAGS: -x objective-c
#cgo darwin LDFLAGS: -framework Cocoa -framework WebKit -framework AVKit -framework AVFoundation -framework CoreMedia -framework EventKit -framework Carbon
#include <stdlib.h>
#include "dashboard.h"
#include "calendar_darwin.h"
*/
import "C"
import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"unsafe"

	"tala/internal/app"
	"tala/internal/audio"
	"tala/internal/media"
	"tala/internal/models"
	"tala/internal/session"
)

//go:embed all:assets/dist
var assets embed.FS
var current *Host
var currentMu sync.Mutex
var ready func()

// AppKit must run on the process's original thread, before main can migrate.
func init() { runtime.LockOSThread() }

// Run starts AppKit before opening Documents storage so permission prompts work.
func Run(initialize func()) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ready = initialize
	C.dashboardRun()
}

//export goDashboardReady
func goDashboardReady() { go ready() }

func Stop() { C.dashboardStop() }
func StartupError(message string) {
	p := str(message)
	defer C.free(unsafe.Pointer(p))
	C.dashboardStartupError(p)
}

type Host struct {
	Controller *app.Controller
	OnEvent    func(app.Event)
	OnQuit     func()
	sendMu     sync.Mutex
}

func New(c *app.Controller) *Host { return &Host{Controller: c} }
func str(s string) *C.char        { return C.CString(s) }
func dashboardHTMLFromFS(readFile func(string) ([]byte, error)) string {
	if dist, err := readFile("assets/dist/index.html"); err == nil && len(strings.TrimSpace(string(dist))) > 0 {
		return string(dist)
	}
	return `<!doctype html><html lang="en"><body style="font-family:-apple-system,sans-serif;padding:32px"><h2>Tala UI bundle missing</h2><p>Run <code>make web-build</code> before building Tala.</p></body></html>`
}

const (
	defaultCalendarLookaheadDays = 1
	maxCalendarLookaheadDays     = 30
)

func clampCalendarLookaheadDays(days int) int {
	if days < 1 {
		return defaultCalendarLookaheadDays
	}
	if days > maxCalendarLookaheadDays {
		return maxCalendarLookaheadDays
	}
	return days
}

func decodeCalendarLookaheadDays(raw json.RawMessage) (int, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return defaultCalendarLookaheadDays, nil
	}
	var direct int
	if err := json.Unmarshal(raw, &direct); err == nil {
		return clampCalendarLookaheadDays(direct), nil
	}
	var payload struct {
		Days int `json:"days"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return 0, err
	}
	return clampCalendarLookaheadDays(payload.Days), nil
}

func decodeCalendarJSON(raw string, fallback any) (any, error) {
	if strings.TrimSpace(raw) == "" {
		return fallback, nil
	}
	var out any
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (h *Host) Init() {
	currentMu.Lock()
	current = h
	currentMu.Unlock()
	page := dashboardHTMLFromFS(assets.ReadFile)
	p := str(page)
	C.dashboardInit(p)
	C.free(unsafe.Pointer(p))
	h.SyncMenuBar()
	go func() {
		for e := range h.Controller.Events {
			if h.OnEvent != nil {
				h.OnEvent(e)
			}
			h.Send(e)
			h.Controller.AfterEvent()
		}
	}()
}
func (h *Host) Show() { C.dashboardShow() }
func (h *Host) Quit() { C.dashboardQuit() }
func (h *Host) SyncMenuBar() {
	v := h.Controller.LiveState()
	var enabled, active C.int
	if h.Controller.Models.Settings().MenuBarIcon {
		enabled = 1
	}
	if v.Active {
		active = 1
	}
	C.dashboardMenuBar(enabled, active, C.int(v.Mode))
}
func (h *Host) Send(v any) {
	h.sendMu.Lock()
	defer h.sendMu.Unlock()
	b, e := json.Marshal(v)
	if e != nil {
		return
	}
	p := str(string(b))
	C.dashboardSend(p)
	C.free(unsafe.Pointer(p))
}

//export goDashboardMessage
func goDashboardMessage(raw *C.char) {
	b := C.GoString(raw)
	currentMu.Lock()
	h := current
	currentMu.Unlock()
	if h != nil {
		go h.handle(b)
	}
}

type request struct {
	ID     int             `json:"id"`
	Action string          `json:"action"`
	Data   json.RawMessage `json:"data"`
}

func decode(raw json.RawMessage, v any) error {
	if len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, v)
}
func decodeStartPayload(raw json.RawMessage) (string, *audio.Mode, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return "", nil, nil
	}
	if strings.HasPrefix(trimmed, "\"") {
		var id string
		err := json.Unmarshal(raw, &id)
		return id, nil, err
	}
	var payload struct {
		ModelID string `json:"modelId"`
		Mode    *int   `json:"mode"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return "", nil, err
	}
	var mode *audio.Mode
	if payload.Mode != nil {
		m := audioMode(*payload.Mode)
		mode = &m
	}
	return payload.ModelID, mode, nil
}
func (h *Host) handle(raw string) {
	var r request
	if json.Unmarshal([]byte(raw), &r) != nil {
		return
	}
	data, err := h.dispatch(r)
	if r.ID < 0 && err != nil {
		h.Controller.Emit("error", err.Error())
		h.Show()
		return
	}
	reply := map[string]any{"id": r.ID, "result": data}
	if err != nil {
		reply["error"] = err.Error()
		if media.RequiresURLSignIn(err) {
			reply["errorCode"] = "urlSignInRequired"
		}
	}
	h.Send(app.Event{Type: "reply", Data: reply})
}
func (h *Host) dispatch(r request) (any, error) {
	c := h.Controller
	switch r.Action {
	case "diagnostic":
		var message string
		_ = decode(r.Data, &message)
		log.Printf("dashboard: %s", message)
		return nil, nil
	case "quit":
		if h.OnQuit != nil {
			go h.OnQuit()
		}
		return nil, nil
	case "dependencies":
		return media.Dependencies(), nil
	case "snapshot":
		return c.Snapshot(), nil
	case "search":
		var q string
		_ = decode(r.Data, &q)
		if strings.TrimSpace(q) == "" {
			items, e := c.Store.List()
			if e != nil {
				return nil, e
			}
			ids := make([]string, 0, len(items))
			for _, item := range items {
				ids = append(ids, item.ID)
			}
			return ids, nil
		}
		hits, e := c.Store.Search(q)
		if e != nil {
			return nil, e
		}
		ids := make([]string, 0, len(hits))
		seen := make(map[string]bool, len(hits))
		for _, hit := range hits {
			if !seen[hit.SessionID] {
				seen[hit.SessionID] = true
				ids = append(ids, hit.SessionID)
			}
		}
		return ids, nil
	case "searchRich":
		var q string
		if err := decode(r.Data, &q); err != nil {
			return nil, err
		}
		return c.Store.Search(q)
	case "start":
		id, mode, err := decodeStartPayload(r.Data)
		if err != nil {
			return nil, err
		}
		if r.ID < 0 && (c.Models.Settings().AskModel || c.ModelState().Path == "") {
			h.Show()
			h.Send(app.Event{Type: "chooseRecordingModel"})
			return nil, nil
		}
		return nil, c.StartWithOptions(id, mode)
	case "startMeeting":
		id, mode, err := decodeStartPayload(r.Data)
		if err != nil {
			return nil, err
		}
		if r.ID < 0 && (c.Models.Settings().AskModel || c.ModelState().Path == "") {
			h.Show()
			h.Send(app.Event{Type: "chooseRecordingModel"})
			return nil, nil
		}
		return nil, c.StartMeetingWithOptions(id, mode)
	case "createMeetingNote":
		var d struct {
			Title     string   `json:"title"`
			Folder    string   `json:"folder"`
			Attendees []string `json:"attendees"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		v, err := c.CreateBlankMeeting(d.Title, d.Folder)
		if err != nil {
			return nil, err
		}
		if len(d.Attendees) > 0 {
			updated, err := c.Store.UpdateMetadata(v.ID, nil, nil, nil, &d.Attendees)
			if err != nil {
				return nil, err
			}
			v = updated
			c.Emit("sessions", nil)
		}
		if r.ID < 0 {
			h.Show()
			h.Send(app.Event{Type: "openSession", Data: v.ID})
		}
		return v, nil
	case "calendarStatus":
		raw := C.calendarStatusJSON()
		if raw == nil {
			return map[string]any{"status": "notDetermined"}, nil
		}
		defer C.free(unsafe.Pointer(raw))
		return decodeCalendarJSON(C.GoString(raw), map[string]any{"status": "notDetermined"})
	case "calendarRequestAccess":
		days, err := decodeCalendarLookaheadDays(r.Data)
		if err != nil {
			return nil, err
		}
		raw := C.calendarRequestAccessJSON(C.int(days))
		if raw == nil {
			return map[string]any{"status": "notDetermined", "events": []any{}}, nil
		}
		defer C.free(unsafe.Pointer(raw))
		return decodeCalendarJSON(C.GoString(raw), map[string]any{"status": "notDetermined", "events": []any{}})
	case "calendarUpcoming":
		days, err := decodeCalendarLookaheadDays(r.Data)
		if err != nil {
			return nil, err
		}
		raw := C.calendarUpcomingJSON(C.int(days))
		if raw == nil {
			return []any{}, nil
		}
		defer C.free(unsafe.Pointer(raw))
		return decodeCalendarJSON(C.GoString(raw), []any{})
	case "setGlobalHotkeys":
		var enabled bool
		if err := decode(r.Data, &enabled); err != nil {
			return nil, err
		}
		if enabled {
			C.dashboardSetGlobalHotkeys(1)
		} else {
			C.dashboardSetGlobalHotkeys(0)
		}
		return nil, nil
	case "startInSession":
		var d struct {
			ID      string `json:"id"`
			ModelID string `json:"modelId"`
			Mode    *int   `json:"mode"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		var mode *audio.Mode
		if d.Mode != nil {
			m := audioMode(*d.Mode)
			mode = &m
		}
		return nil, c.StartRecordingInSession(d.ID, d.ModelID, mode)
	case "pause":
		return nil, c.PauseRecording()
	case "resume":
		return nil, c.ResumeRecording()
	case "listMicrophones":
		return c.ListMicrophones()
	case "updateSessionMeta":
		var d struct {
			ID            string    `json:"id"`
			Folder        *string   `json:"folder"`
			Tags          *[]string `json:"tags"`
			PreferredView *string   `json:"preferredView"`
			Attendees     *[]string `json:"attendees"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		v, err := c.Store.UpdateMetadata(d.ID, d.Folder, d.Tags, d.PreferredView, d.Attendees)
		if err == nil {
			c.Emit("sessions", nil)
		}
		return v, err
	case "saveMeetingNotes":
		var d struct{ ID, Notes string }
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return c.SaveMeetingNotes(d.ID, d.Notes)
	case "saveEnhancedNotes":
		var d struct{ ID, Text string }
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return c.SaveEnhancedNotes(d.ID, d.Text)
	case "summarizeMeeting":
		var d app.MeetingSummaryRequest
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return c.GenerateMeetingSummary(d)
	case "meetingProvider":
		var d app.MeetingProviderConfig
		if err := decode(r.Data, &d); err != nil {
			return nil, errors.New("invalid meeting provider settings")
		}
		return c.ConfigureMeetingProviderOptions(d)
	case "antigravityAccount":
		var d struct{ Operation string }
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return c.ChangeAntigravityAccount(d.Operation)
	case "cancelAntigravityConnection":
		c.CancelAntigravityConnection()
		return nil, nil
	case "openAntigravityDocs":
		return nil, openSignIn("https://antigravity.google/docs/getting-started", "other")
	case "meetingPrompts":
		var prompts models.MeetingPrompts
		if err := decode(r.Data, &prompts); err != nil {
			return nil, err
		}
		return c.ConfigureMeetingPrompts(prompts)
	case "chatGPTAccount":
		var d struct{ Operation, Account string }
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return c.ChangeChatGPTAccount(d.Operation, d.Account, func(url string) error { return openSignIn(url, "other") })
	case "cancelChatGPTConnection":
		c.CancelChatGPTConnection()
		return nil, nil
	case "manageChatGPTUsage":
		return nil, openSignIn("https://chatgpt.com/settings/usage", "other")
	case "chatGPTPrivacy":
		return nil, openSignIn("https://openai.com/policies/privacy-policy/", "other")
	case "removeMeetingProviderKey":
		var provider string
		if err := decode(r.Data, &provider); err != nil {
			return nil, err
		}
		return c.RemoveMeetingProviderKey(provider)
	case "cancelMeetingSummary":
		var id string
		if err := decode(r.Data, &id); err != nil {
			return nil, err
		}
		return nil, c.CancelMeetingSummary(id)
	case "saveMeetingTemplate":
		var t models.MeetingTemplate
		if err := decode(r.Data, &t); err != nil {
			return nil, err
		}
		return c.SaveCustomTemplate(t)
	case "deleteMeetingTemplate":
		var id string
		if err := decode(r.Data, &id); err != nil {
			return nil, err
		}
		return c.DeleteCustomTemplate(id)
	case "revertMeetingSummary":
		var d struct {
			ID    string `json:"id"`
			Index int    `json:"index"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		m, err := c.Store.RevertMeetingSummary(d.ID, d.Index)
		if err == nil {
			c.Emit("meeting", map[string]any{"sessionId": d.ID, "meeting": m})
			c.Emit("sessions", nil)
		}
		return m, err
	case "askMeeting":
		var req app.AskMeetingRequest
		if err := decode(r.Data, &req); err != nil {
			return nil, err
		}
		return c.AskMeeting(req)
	case "cancelMeetingAsk":
		var id string
		if err := decode(r.Data, &id); err != nil {
			return nil, err
		}
		return nil, c.CancelMeetingAsk(id)
	case "stop":
		c.Stop()
		return nil, nil
	case "mode":
		var mode int
		if e := decode(r.Data, &mode); e != nil {
			return nil, e
		}
		return nil, c.SetMode(audioMode(mode))
	case "get":
		var id string
		_ = decode(r.Data, &id)
		return c.Store.Get(id)
	case "liveReview":
		var d struct {
			Enabled bool
			ModelID string
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return nil, c.ConfigureLiveReview(d.Enabled, d.ModelID)
	case "resolveReviewSuggestion":
		var d struct {
			ID, Segment string
			Accept      bool
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return nil, c.ResolveReviewSuggestion(d.ID, d.Segment, d.Accept)
	case "rename":
		var d struct{ ID, Title string }
		_ = decode(r.Data, &d)
		if strings.TrimSpace(d.Title) == "" {
			return nil, errors.New("enter a session title")
		}
		e := c.Store.Update(d.ID, func(v *session.Session) error { v.Title = strings.TrimSpace(d.Title); return nil })
		c.Emit("sessions", nil)
		return nil, e
	case "delete":
		var id string
		_ = decode(r.Data, &id)
		e := c.Delete(id)
		c.Emit("sessions", nil)
		return nil, e
	case "correct":
		var d struct {
			ID, Segment string
			Text        *string
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return nil, c.CorrectSegment(d.ID, d.Segment, d.Text)
	case "enqueue":
		var d struct {
			Sources []string
			Kind    string
			Retain  bool
			Range   media.TimeRange
			Title   string
			ModelID string
		}
		if e := decode(r.Data, &d); e != nil {
			return nil, e
		}
		for _, p := range d.Sources {
			if _, e := c.EnqueueWithOptions(p, d.Kind, app.ImportOptions{Retain: d.Retain, Range: d.Range, Title: d.Title, ModelID: d.ModelID}); e != nil {
				return nil, e
			}
		}
		return nil, nil
	case "clearQueue":
		return nil, c.ClearQueue()
	case "cancel", "retry":
		var id string
		_ = decode(r.Data, &id)
		if r.Action == "cancel" {
			return nil, c.CancelJob(id)
		}
		return nil, c.Retry(id)
	case "probe", "metadata":
		kind := "file"
		if r.Action == "metadata" {
			kind = "url"
		}
		if err := media.Dependencies().Require(kind); err != nil {
			return nil, err
		}
		var source string
		_ = decode(r.Data, &source)
		ctx, cancel := contextTimeout()
		defer cancel()
		if r.Action == "probe" {
			return probe(ctx, source)
		}
		return media.FetchWithAuth(ctx, source, c.URLAuth())
	case "urlAuth":
		var auth media.URLAuth
		if e := decode(r.Data, &auth); e != nil {
			return nil, e
		}
		return nil, c.SetURLAuth(auth)
	case "openSignIn":
		var d struct {
			URL     string
			Browser string
		}
		if e := decode(r.Data, &d); e != nil {
			return nil, e
		}
		return nil, openSignIn(d.URL, d.Browser)
	case "openSystemSettings":
		var pane string
		if e := decode(r.Data, &pane); e != nil {
			return nil, e
		}
		return nil, openSystemSettings(pane)
	case "copyText":
		var d struct {
			Text  string `json:"text"`
			Toast string `json:"toast"`
		}
		if e := decode(r.Data, &d); e != nil {
			return nil, e
		}
		if strings.TrimSpace(d.Text) == "" {
			return nil, errors.New("nothing to copy")
		}
		toast := strings.TrimSpace(d.Toast)
		if toast == "" {
			toast = "Copied to clipboard"
		}
		p, t := str(d.Text), str(toast)
		defer C.free(unsafe.Pointer(p))
		defer C.free(unsafe.Pointer(t))
		C.dashboardCopyWithToast(p, t)
		return nil, nil
	case "pickFiles":
		C.dashboardPickFiles(0)
		return nil, nil
	case "pickModel":
		C.dashboardPickFiles(1)
		return nil, nil
	case "pickCookies":
		C.dashboardPickFiles(2)
		return nil, nil
	case "copySignInURL":
		var raw string
		if e := decode(r.Data, &raw); e != nil {
			return nil, e
		}
		if e := media.ValidateURL(raw); e != nil {
			return nil, e
		}
		p := str(raw)
		defer C.free(unsafe.Pointer(p))
		C.dashboardCopyURL(p)
		return nil, nil
	case "settings", "recognitionSettings", "modelFileSettings":
		var s models.Settings
		if e := decode(r.Data, &s); e != nil {
			return nil, e
		}
		var err error
		switch r.Action {
		case "recognitionSettings":
			err = c.ConfigureRecognition(s.Language, s.Prompt, s.SkipQuietImports)
		case "modelFileSettings":
			err = c.ConfigureModelFiles(s.ModelPath, s.ModelDir)
		default:
			err = c.Configure(s)
		}
		if err != nil {
			return nil, err
		}
		return c.Models.Settings(), nil
	case "menuBarIcon":
		var enabled bool
		if e := decode(r.Data, &enabled); e != nil {
			return nil, e
		}
		return nil, c.SetMenuBarIcon(enabled)
	case "downloadModel", "removeModel":
		var id string
		if err := decode(r.Data, &id); err != nil {
			return nil, err
		}
		if r.Action == "removeModel" {
			return nil, c.RemoveModel(id)
		}
		return nil, c.DownloadModel(id)
	case "modelPreference":
		var d struct {
			ID  string
			Ask bool
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		return nil, c.SetModelPreference(d.ID, d.Ask)
	case "verifyModel":
		go c.Discover()
		return nil, nil
	case "audioSettings":
		var d struct {
			AudioDevice      string `json:"audioDevice"`
			RetainLiveAudio  bool   `json:"retainLiveAudio"`
			SkipCloudConfirm bool   `json:"skipCloudConfirm"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		if err := c.ConfigureAudioSettings(d.AudioDevice, d.RetainLiveAudio, d.SkipCloudConfirm); err != nil {
			return nil, err
		}
		return c.Models.Settings(), nil
	case "copyRich":
		var d struct {
			HTML  string `json:"html"`
			Plain string `json:"plain"`
			Toast string `json:"toast"`
		}
		if err := decode(r.Data, &d); err != nil {
			return nil, err
		}
		toast := strings.TrimSpace(d.Toast)
		if toast == "" {
			toast = "Notes copied"
		}
		hStr, pStr, tStr := str(d.HTML), str(d.Plain), str(toast)
		defer C.free(unsafe.Pointer(hStr))
		defer C.free(unsafe.Pointer(pStr))
		defer C.free(unsafe.Pointer(tStr))
		C.dashboardCopyRich(hStr, pStr, tStr)
		return nil, nil
	case "export", "copy":
		var d struct{ ID, Format, Mode string }
		_ = decode(r.Data, &d)
		v, e := c.Store.Get(d.ID)
		if e != nil {
			return nil, e
		}
		text, e := session.Export(v, d.Format, d.Mode)
		if e != nil {
			return nil, e
		}
		p := str(text)
		defer C.free(unsafe.Pointer(p))
		copyToast, saveToast := "Transcript copied", "Transcript exported"
		if d.Mode == "meeting" {
			copyToast, saveToast = "Enhanced notes copied", "Enhanced notes exported"
		} else if d.Mode == "meeting-original" {
			copyToast, saveToast = "Notes copied", "Notes exported"
		}
		if r.Action == "copy" {
			t := str(copyToast)
			defer C.free(unsafe.Pointer(t))
			C.dashboardCopyWithToast(p, t)
		} else {
			name := strings.Map(func(r rune) rune {
				if strings.ContainsRune("/:\\\x00", r) {
					return '-'
				}
				return r
			}, v.Title)
			if d.Mode == "meeting" {
				name += " - meeting notes"
			} else if d.Mode == "meeting-original" {
				name += " - original notes"
			}
			name += "." + d.Format
			n := str(name)
			t := str(saveToast)
			defer C.free(unsafe.Pointer(n))
			defer C.free(unsafe.Pointer(t))
			C.dashboardSaveWithToast(n, p, t)
		}
		return nil, nil
	case "top":
		var enabled bool
		_ = decode(r.Data, &enabled)
		if enabled {
			C.dashboardTop(1)
		} else {
			C.dashboardTop(0)
		}
		return nil, nil
	case "play":
		var d struct {
			ID      string
			Seconds float64
		}
		_ = decode(r.Data, &d)
		v, e := c.Store.Get(d.ID)
		if e != nil {
			return nil, e
		}
		if v.MediaPath == "" {
			return nil, errors.New("local media was not retained; the original source is listed above")
		}
		if _, e = os.Stat(v.MediaPath); e != nil {
			return nil, e
		}
		p := str(v.MediaPath)
		defer C.free(unsafe.Pointer(p))
		C.dashboardPlay(p, C.double(max(0, d.Seconds)))
		return nil, nil
	case "reveal":
		var id string
		_ = decode(r.Data, &id)
		path := c.Store.Dir
		if id != "" {
			v, e := c.Store.Get(id)
			if e != nil {
				return nil, e
			}
			if v.MediaPath != "" {
				path = v.MediaPath
			} else if strings.HasPrefix(v.Source, "https://") || strings.HasPrefix(v.Source, "http://") {
				path = v.Source
			}
		}
		return nil, exec.Command("open", path).Start()
	}
	return nil, fmt.Errorf("unknown action: %s", r.Action)
}

func NotifyExisting() { C.dashboardActivate() }
