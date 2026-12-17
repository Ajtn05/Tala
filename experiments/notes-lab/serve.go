package main

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"maps"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const labDir = "experiments/notes-lab"
const dashboardAssets = "internal/dashboard/assets"
const maxCommentLength = 2000

type prompt struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	Instructions string `json:"instructions"`
}

type fixture struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Scenario   string   `json:"scenario"`
	Date       string   `json:"date"`
	Notes      string   `json:"notes"`
	Transcript string   `json:"transcript"`
	Rubric     []string `json:"rubric"`
}

type excerpt struct {
	Text  string `json:"text"`
	Quote string `json:"quote"`
}

type noteOutput struct {
	Markdown string    `json:"markdown"`
	Error    string    `json:"error,omitempty"`
	Evidence []excerpt `json:"evidence,omitempty"`
}

type candidateOutput struct {
	PromptID string `json:"promptId"`
	noteOutput
}

type runCase struct {
	fixture
	Outputs []candidateOutput `json:"outputs"`
}

type experimentRun struct {
	ID          string    `json:"id"`
	Model       string    `json:"model"`
	GeneratedAt string    `json:"generatedAt"`
	Prompts     []prompt  `json:"prompts"`
	Cases       []runCase `json:"cases"`
}

type comparison struct {
	ID          string     `json:"id"`
	CaseID      string     `json:"caseId"`
	Left        noteOutput `json:"left"`
	Right       noteOutput `json:"right"`
	leftPrompt  string
	rightPrompt string
}

type vote struct {
	Choice  string `json:"choice"`
	Comment string `json:"comment,omitempty"`
}

type voteRequest struct {
	ID    string `json:"id"`
	RunID string `json:"runId"`
	vote
}

type voteResponse struct {
	Vote      vote `json:"vote"`
	CanReveal bool `json:"canReveal"`
}

type labResponse struct {
	ID          string          `json:"id"`
	Model       string          `json:"model"`
	GeneratedAt string          `json:"generatedAt"`
	Cases       []fixture       `json:"cases"`
	Comparisons []comparison    `json:"comparisons"`
	Votes       map[string]vote `json:"votes"`
	CanReveal   bool            `json:"canReveal"`
}

type promptResult struct {
	prompt
	Wins     int `json:"wins"`
	Losses   int `json:"losses"`
	Ties     int `json:"ties"`
	Neithers int `json:"neithers"`
	Errors   int `json:"errors"`
}

type revealedComparison struct {
	Left  string `json:"left"`
	Right string `json:"right"`
}

type resultsResponse struct {
	Prompts  []promptResult                `json:"prompts"`
	Outcomes map[string]revealedComparison `json:"outcomes"`
	Total    int                           `json:"total"`
}

type lab struct {
	run         experimentRun
	fixtures    []fixture
	comparisons []comparison
	knownIDs    map[string]bool
	votePath    string
	mu          sync.Mutex
	votes       map[string]map[string]vote
}

func openLab(runPath, votePath string) (*lab, error) {
	var run experimentRun
	if err := readJSON(runPath, &run); err != nil {
		return nil, fmt.Errorf("load experiment run: %w", err)
	}
	if err := run.validate(); err != nil {
		return nil, fmt.Errorf("invalid experiment run %q: %w", runPath, err)
	}
	l := &lab{run: run, votePath: votePath, knownIDs: map[string]bool{}}
	for _, c := range run.Cases {
		c.Rubric = append([]string{}, c.Rubric...)
		l.fixtures = append(l.fixtures, c.fixture)
		l.comparisons = append(l.comparisons, compareOutputs(run.ID, c)...)
	}
	for _, comparison := range l.comparisons {
		l.knownIDs[comparison.ID] = true
	}
	if err := readJSON(votePath, &l.votes); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("load votes: %w", err)
	}
	if l.votes == nil {
		l.votes = map[string]map[string]vote{}
	}
	if l.votes[run.ID] == nil {
		l.votes[run.ID] = map[string]vote{}
	}
	for id, vote := range l.votes[run.ID] {
		if !l.knownIDs[id] || !vote.valid() {
			return nil, fmt.Errorf("invalid saved vote %q for run %q", id, run.ID)
		}
	}
	return l, nil
}

func readJSON(path string, value any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, value); err != nil {
		return fmt.Errorf("decode %q: %w", path, err)
	}
	return nil
}

func (run experimentRun) validate() error {
	if !validID(run.ID) || strings.TrimSpace(run.Model) == "" || strings.TrimSpace(run.GeneratedAt) == "" {
		return errors.New("missing run metadata")
	}
	if len(run.Prompts) < 2 || len(run.Cases) == 0 {
		return errors.New("need at least two prompts and one meeting")
	}
	promptIDs := map[string]bool{}
	for _, p := range run.Prompts {
		if !validID(p.ID) || promptIDs[p.ID] || strings.TrimSpace(p.Name) == "" || strings.TrimSpace(p.Instructions) == "" {
			return fmt.Errorf("invalid or duplicate prompt %q", p.ID)
		}
		promptIDs[p.ID] = true
	}
	caseIDs := map[string]bool{}
	for _, c := range run.Cases {
		if !validID(c.ID) || caseIDs[c.ID] || strings.TrimSpace(c.Title) == "" {
			return fmt.Errorf("invalid or duplicate meeting %q", c.ID)
		}
		caseIDs[c.ID] = true
		if len(c.Outputs) != len(run.Prompts) {
			return fmt.Errorf("meeting %q must have one output per prompt", c.ID)
		}
		outputIDs := map[string]bool{}
		for _, output := range c.Outputs {
			if !promptIDs[output.PromptID] || outputIDs[output.PromptID] {
				return fmt.Errorf("meeting %q has unknown or duplicate prompt output %q", c.ID, output.PromptID)
			}
			outputIDs[output.PromptID] = true
		}
	}
	return nil
}

func validID(id string) bool {
	return strings.TrimSpace(id) != "" && !strings.ContainsRune(id, '\x00')
}

func compareOutputs(runID string, c runCase) []comparison {
	var comparisons []comparison
	outputs := slices.Clone(c.Outputs)
	slices.SortFunc(outputs, func(a, b candidateOutput) int { return cmp.Compare(a.PromptID, b.PromptID) })
	for i, a := range outputs {
		for _, b := range outputs[i+1:] {
			digest := sha256.Sum256([]byte(strings.Join([]string{runID, c.ID, a.PromptID, b.PromptID}, "\x00")))
			left, right := a, b
			if digest[31]&1 != 0 {
				left, right = right, left
			}
			comparisons = append(comparisons, comparison{
				ID: hex.EncodeToString(digest[:16]), CaseID: c.ID,
				Left: left.noteOutput, Right: right.noteOutput,
				leftPrompt: left.PromptID, rightPrompt: right.PromptID,
			})
		}
	}
	slices.SortFunc(comparisons, func(a, b comparison) int { return cmp.Compare(a.ID, b.ID) })
	return comparisons
}

func (v vote) valid() bool {
	switch v.Choice {
	case "left", "right", "tie", "neither":
		return utf8.RuneCountInString(v.Comment) <= maxCommentLength
	default:
		return false
	}
}

func (l *lab) showLab(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	votes := l.votes[l.run.ID]
	l.mu.Unlock()
	writeJSON(w, http.StatusOK, labResponse{
		ID: l.run.ID, Model: l.run.Model, GeneratedAt: l.run.GeneratedAt,
		Cases: l.fixtures, Comparisons: l.comparisons, Votes: votes,
		CanReveal: len(votes) == len(l.comparisons),
	})
}

func (l *lab) saveVote(w http.ResponseWriter, r *http.Request) {
	if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+r.Host {
		writeError(w, http.StatusForbidden, "Open the voting app on its localhost address to save votes.")
		return
	}
	if contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); contentType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "Send votes as JSON.")
		return
	}
	var request voteRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32*1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil || decoder.Decode(new(any)) != io.EOF {
		writeError(w, http.StatusBadRequest, "This vote could not be read.")
		return
	}
	if request.RunID != l.run.ID {
		writeError(w, http.StatusConflict, "This experiment has changed. Reload the page to continue voting.")
		return
	}
	if !l.knownIDs[request.ID] || !request.vote.valid() {
		writeError(w, http.StatusBadRequest, "Choose a valid comparison and keep comments to 2,000 characters.")
		return
	}
	request.Comment = strings.TrimSpace(request.Comment)
	canReveal, err := l.commitVote(request.ID, request.vote)
	if err != nil {
		log.Printf("write votes: %v", err)
		writeError(w, http.StatusInternalServerError, "The vote could not be saved. Try again.")
		return
	}
	writeJSON(w, http.StatusOK, voteResponse{Vote: request.vote, CanReveal: canReveal})
}

func (l *lab) commitVote(id string, vote vote) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	allVotes := maps.Clone(l.votes)
	runVotes := maps.Clone(allVotes[l.run.ID])
	runVotes[id] = vote
	allVotes[l.run.ID] = runVotes
	if err := saveJSON(l.votePath, allVotes); err != nil {
		return false, err
	}
	// Published maps are immutable so readers can encode them outside the lock.
	l.votes = allVotes
	return len(runVotes) == len(l.comparisons), nil
}

func saveJSON(path string, value any) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(dir, ".votes-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	defer temp.Close()
	encoder := json.NewEncoder(temp)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(value); err != nil {
		return err
	}
	if err := temp.Sync(); err != nil {
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), path)
}

func (l *lab) showResults(w http.ResponseWriter, _ *http.Request) {
	l.mu.Lock()
	votes := l.votes[l.run.ID]
	l.mu.Unlock()
	if len(votes) != len(l.comparisons) {
		writeError(w, http.StatusForbidden, "Vote on every comparison to reveal the prompts.")
		return
	}
	results := resultsResponse{
		Total: len(votes), Prompts: make([]promptResult, len(l.run.Prompts)),
		Outcomes: make(map[string]revealedComparison, len(l.comparisons)),
	}
	byID := make(map[string]*promptResult, len(l.run.Prompts))
	for i, p := range l.run.Prompts {
		results.Prompts[i].prompt = p
		byID[p.ID] = &results.Prompts[i]
	}
	for _, c := range l.run.Cases {
		for _, output := range c.Outputs {
			if output.Error != "" {
				byID[output.PromptID].Errors++
			}
		}
	}
	for _, pair := range l.comparisons {
		results.Outcomes[pair.ID] = revealedComparison{Left: pair.leftPrompt, Right: pair.rightPrompt}
		left, right := byID[pair.leftPrompt], byID[pair.rightPrompt]
		switch votes[pair.ID].Choice {
		case "left":
			left.Wins++
			right.Losses++
		case "right":
			right.Wins++
			left.Losses++
		case "tie":
			left.Ties++
			right.Ties++
		case "neither":
			left.Neithers++
			right.Neithers++
		}
	}
	writeJSON(w, http.StatusOK, results)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func (l *lab) handler(port string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/lab", l.showLab)
	mux.HandleFunc("POST /api/vote", l.saveVote)
	mux.HandleFunc("GET /api/results", l.showResults)
	for route, path := range map[string]string{
		"/{$}": labDir + "/public/index.html", "/app.js": labDir + "/public/app.js",
		"/styles.css": labDir + "/public/styles.css", "/markdown-it.js": dashboardAssets + "/markdown-it.umd.min.js",
		"/plus-jakarta-sans.ttf": dashboardAssets + "/plus-jakarta-sans.ttf",
		"/plus-jakarta-sans-italic.ttf": dashboardAssets + "/plus-jakarta-sans-italic.ttf",
	} {
		mux.HandleFunc("GET "+route, func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, path) })
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, requestPort, err := net.SplitHostPort(r.Host)
		if err != nil {
			host, requestPort = strings.Trim(r.Host, "[]"), "80"
		}
		if !isLoopbackHost(host) || requestPort != port {
			writeError(w, http.StatusForbidden, "Open the app on its localhost address.")
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		mux.ServeHTTP(w, r)
	})
}

func isLoopbackHost(host string) bool {
	return strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback()
}

func serve(address, runPath, votePath string) error {
	host, port, err := net.SplitHostPort(address)
	if err != nil || !isLoopbackHost(host) {
		return errors.New("-addr must specify a loopback host and a port, such as 127.0.0.1:4317")
	}
	if strings.EqualFold(host, "localhost") {
		address = net.JoinHostPort("127.0.0.1", port)
	}
	l, err := openLab(runPath, votePath)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return err
	}
	_, port, _ = net.SplitHostPort(listener.Addr().String())
	log.Printf("Tala Notes Lab is ready at http://%s/ (%d comparisons)", listener.Addr(), len(l.comparisons))
	server := &http.Server{Handler: l.handler(port), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second}
	return server.Serve(listener)
}

func main() {
	address := flag.String("addr", "127.0.0.1:4317", "loopback address for the voting app")
	runPath := flag.String("run", labDir+"/.local/run.json", "experiment run JSON file")
	votePath := flag.String("votes", labDir+"/.local/votes.json", "file for saved votes across runs")
	flag.Parse()
	if err := serve(*address, *runPath, *votePath); err != nil {
		log.Fatal(err)
	}
}
