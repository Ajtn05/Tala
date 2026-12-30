package app

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const antigravityMeetingProvider = "antigravity"

type antigravityModel struct {
	ID             string            `json:"id"`
	Name           string            `json:"name"`
	Variants       map[string]string `json:"variants,omitempty"`
	SupportsEffort bool              `json:"supportsEffort,omitempty"`
}

type antigravityStatus struct {
	Installed  bool               `json:"installed"`
	BinaryPath string             `json:"binaryPath,omitempty"`
	SignedIn   bool               `json:"signedIn"`
	Account    string             `json:"account,omitempty"`
	Models     []antigravityModel `json:"models,omitempty"`
	Error      string             `json:"error,omitempty"`
}

type antigravityCommandFunc func(ctx context.Context, bin string, dir string, stdin []byte, args []string, onStdoutLine func(string)) (stdout string, stderr string, err error)

type antigravityPlan struct {
	mu     sync.Mutex
	bin    string
	status antigravityStatus
	run    antigravityCommandFunc
}

func newAntigravityPlan() *antigravityPlan {
	bin := findAntigravityBinary()
	return &antigravityPlan{
		bin: bin,
		status: antigravityStatus{
			Installed:  bin != "",
			BinaryPath: bin,
		},
		run: runAntigravityCommand,
	}
}

func findAntigravityBinary() string {
	if path, err := exec.LookPath("agy"); err == nil {
		if isExecutableFile(path) {
			return path
		}
	}
	home, _ := os.UserHomeDir()
	candidates := []string{
		"/opt/homebrew/bin/agy",
		"/usr/local/bin/agy",
	}
	if home != "" {
		candidates = append([]string{filepath.Join(home, ".local", "bin", "agy")}, candidates...)
	}
	for _, path := range candidates {
		if isExecutableFile(path) {
			return path
		}
	}
	return ""
}

func isExecutableFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Mode()&0111 != 0
}

func runAntigravityCommand(ctx context.Context, bin, dir string, stdin []byte, args []string, onStdoutLine func(string)) (string, string, error) {
	cmd := exec.CommandContext(ctx, bin, args...)
	if dir != "" {
		cmd.Dir = dir
	}
	var stderrBuf bytes.Buffer
	cmd.Stderr = &limitedWriter{w: &stderrBuf, remaining: 64 * 1024}

	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}

	if onStdoutLine == nil {
		var stdoutBuf bytes.Buffer
		cmd.Stdout = &limitedWriter{w: &stdoutBuf, remaining: 4 * 1024 * 1024}
		err := cmd.Run()
		return stdoutBuf.String(), stderrBuf.String(), err
	}

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return "", "", err
	}
	if err := cmd.Start(); err != nil {
		return "", "", err
	}
	scanner := bufio.NewScanner(io.LimitReader(stdoutPipe, 16*1024*1024))
	scanner.Buffer(make([]byte, 4096), 4*1024*1024)
	for scanner.Scan() {
		onStdoutLine(scanner.Text())
	}
	scanErr := scanner.Err()
	waitErr := cmd.Wait()
	if waitErr != nil {
		return "", stderrBuf.String(), waitErr
	}
	return "", stderrBuf.String(), scanErr
}

type limitedWriter struct {
	w         io.Writer
	remaining int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	total := len(p)
	if l.remaining <= 0 {
		return total, nil
	}
	if len(p) > l.remaining {
		p = p[:l.remaining]
	}
	n, err := l.w.Write(p)
	l.remaining -= n
	if err != nil {
		return total, err
	}
	return total, nil
}

func (p *antigravityPlan) installed() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.bin != ""
}

func (p *antigravityPlan) snapshot() antigravityStatus {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := p.status
	if len(p.status.Models) > 0 {
		out.Models = make([]antigravityModel, len(p.status.Models))
		for i, m := range p.status.Models {
			copyModel := m
			if len(m.Variants) > 0 {
				copyModel.Variants = make(map[string]string, len(m.Variants))
				for k, v := range m.Variants {
					copyModel.Variants[k] = v
				}
			}
			out.Models[i] = copyModel
		}
	}
	return out
}

func (p *antigravityPlan) hasModel(id string) bool {
	if id == "" {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, m := range p.status.Models {
		if m.ID == id {
			return true
		}
		for _, v := range m.Variants {
			if v == id {
				return true
			}
		}
	}
	return false
}

var (
	ansiEscapePattern    = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)
	agyModelLinePattern  = regexp.MustCompile(`^([a-z0-9][a-z0-9._-]{1,127})\s+(.+?)\s*$`)
	agyEffortSuffixRe    = regexp.MustCompile(`^(.*?)\s+\((Low|Medium|High|XHigh|Extra|Max)\)\s*$`)
	agySignedInAsPattern = regexp.MustCompile(`(?i)signed in as\s+([^\s(]+)`)
)

func stripANSI(s string) string {
	return ansiEscapePattern.ReplaceAllString(s, "")
}

func parseAntigravityAccount(output string) string {
	clean := stripANSI(output)
	match := agySignedInAsPattern.FindStringSubmatch(clean)
	if len(match) >= 2 {
		return strings.Trim(strings.TrimSpace(match[1]), ".,")
	}
	return ""
}

func normalizeAgyEffortLabel(label string) string {
	switch strings.ToLower(label) {
	case "low":
		return "low"
	case "medium":
		return "medium"
	case "high":
		return "high"
	case "xhigh", "extra", "max":
		return "xhigh"
	default:
		return ""
	}
}

func parseAntigravityModels(output string) []antigravityModel {
	clean := stripANSI(output)
	lines := strings.FieldsFunc(clean, func(r rune) bool { return r == '\n' || r == '\r' })
	var result []antigravityModel
	indexByName := map[string]int{}
	defaultRank := map[string]string{}

	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		m := agyModelLinePattern.FindStringSubmatch(line)
		if len(m) < 3 {
			continue
		}
		slug, display := m[1], strings.TrimSpace(m[2])
		if suffix := agyEffortSuffixRe.FindStringSubmatch(display); len(suffix) == 3 {
			baseName := strings.TrimSpace(suffix[1])
			effortKey := normalizeAgyEffortLabel(suffix[2])
			if baseName != "" && effortKey != "" {
				if idx, ok := indexByName[baseName]; ok {
					entry := &result[idx]
					if entry.Variants == nil {
						entry.Variants = map[string]string{}
					}
					entry.Variants[effortKey] = slug
					entry.SupportsEffort = true
					// Prefer medium as default slug, then high.
					if effortKey == "medium" || (effortKey == "high" && defaultRank[baseName] != "medium") {
						entry.ID = slug
						defaultRank[baseName] = effortKey
					}
				} else {
					indexByName[baseName] = len(result)
					defaultRank[baseName] = effortKey
					result = append(result, antigravityModel{
						ID:             slug,
						Name:           baseName,
						Variants:       map[string]string{effortKey: slug},
						SupportsEffort: true,
					})
				}
				continue
			}
		}
		if _, exists := indexByName[display]; !exists {
			indexByName[display] = len(result)
			result = append(result, antigravityModel{
				ID:             slug,
				Name:           display,
				SupportsEffort: false,
			})
		}
	}
	return result
}

func resolveAntigravityModelArgs(models []antigravityModel, modelID, reasoning string) (slug string, effort string) {
	var matched *antigravityModel
	for i := range models {
		m := &models[i]
		if m.ID == modelID {
			matched = m
			break
		}
		for _, variantSlug := range m.Variants {
			if variantSlug == modelID {
				matched = m
				break
			}
		}
		if matched != nil {
			break
		}
	}
	if matched == nil {
		return modelID, ""
	}
	if reasoning == "" {
		return modelID, ""
	}
	mappedKey := reasoning
	if mappedKey == "off" {
		if _, hasOff := matched.Variants["off"]; !hasOff {
			mappedKey = "low"
		}
	}
	if len(matched.Variants) > 0 {
		if variantSlug, ok := matched.Variants[mappedKey]; ok {
			return variantSlug, ""
		}
		return matched.ID, ""
	}
	if matched.SupportsEffort {
		if reasoning == "off" {
			return modelID, "none"
		}
		return modelID, reasoning
	}
	return modelID, ""
}

func (p *antigravityPlan) refresh(ctx context.Context) antigravityStatus {
	p.mu.Lock()
	bin := p.bin
	if bin == "" {
		bin = findAntigravityBinary()
		p.bin = bin
	}
	run := p.run
	p.mu.Unlock()

	next := antigravityStatus{
		Installed:  bin != "",
		BinaryPath: bin,
	}
	if bin == "" {
		p.mu.Lock()
		p.status = next
		p.mu.Unlock()
		return next
	}

	statusCtx, cancelStatus := context.WithTimeout(ctx, 10*time.Second)
	stdout, stderr, err := run(statusCtx, bin, "", nil, []string{"login", "--status"}, nil)
	cancelStatus()
	if err != nil {
		if ctx.Err() != nil {
			next.Error = ctx.Err().Error()
		}
		p.mu.Lock()
		p.status = next
		p.mu.Unlock()
		return next
	}
	next.SignedIn = true
	next.Account = parseAntigravityAccount(stdout + "\n" + stderr)

	modelsCtx, cancelModels := context.WithTimeout(ctx, 20*time.Second)
	modelsOut, _, modelsErr := run(modelsCtx, bin, "", nil, []string{"models"}, nil)
	cancelModels()
	if modelsErr != nil {
		next.Error = "Could not load Google Antigravity models. Try refreshing."
	} else {
		next.Models = parseAntigravityModels(modelsOut)
	}

	p.mu.Lock()
	p.status = next
	p.mu.Unlock()
	return p.snapshot()
}

func (p *antigravityPlan) signIn(ctx context.Context) (antigravityStatus, error) {
	p.mu.Lock()
	bin := p.bin
	if bin == "" {
		bin = findAntigravityBinary()
		p.bin = bin
	}
	run := p.run
	p.mu.Unlock()
	if bin == "" {
		return p.snapshot(), errors.New("install the official Google Antigravity CLI (agy) first, or use a Gemini API key")
	}

	signInCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	_, _, err := run(signInCtx, bin, "", nil, []string{"login"}, nil)
	cancel()
	status := p.refresh(ctx)
	if err != nil {
		if ctx.Err() != nil {
			return status, ctx.Err()
		}
		return status, errors.New("Google Antigravity sign-in did not complete")
	}
	if !status.SignedIn {
		return status, errors.New("Google Antigravity sign-in did not complete")
	}
	return status, nil
}

func (p *antigravityPlan) signOut(ctx context.Context) (antigravityStatus, error) {
	p.mu.Lock()
	bin := p.bin
	run := p.run
	p.mu.Unlock()
	if bin == "" {
		return p.snapshot(), errors.New("Google Antigravity CLI (agy) is not installed")
	}
	outCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	_, _, err := run(outCtx, bin, "", nil, []string{"logout"}, nil)
	cancel()
	status := p.refresh(ctx)
	if err != nil {
		if ctx.Err() != nil {
			return status, ctx.Err()
		}
		return status, errors.New("could not sign out of Google Antigravity")
	}
	return status, nil
}

func sanitizeAntigravityError(raw string) error {
	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "auth") || strings.Contains(lower, "sign in") || strings.Contains(lower, "login"):
		return errors.New("sign in to Google Antigravity in AI Notes settings")
	case strings.Contains(lower, "quota") || strings.Contains(lower, "limit") || strings.Contains(lower, "rate"):
		return errors.New("Google Antigravity usage limit reached")
	case strings.Contains(lower, "invalid model") || strings.Contains(lower, "not recognized"):
		return errors.New("selected Google Antigravity model is unavailable. Refresh models in AI Notes settings")
	default:
		return errors.New("Google Antigravity could not complete note enhancement")
	}
}

func stripCodeFences(s string) string {
	trimmed := strings.TrimSpace(s)
	if !strings.HasPrefix(trimmed, "```") {
		return trimmed
	}
	if idx := strings.IndexByte(trimmed, '\n'); idx >= 0 {
		trimmed = trimmed[idx+1:]
	}
	if end := strings.LastIndex(trimmed, "```"); end >= 0 {
		trimmed = trimmed[:end]
	}
	return strings.TrimSpace(trimmed)
}

func (p *antigravityPlan) complete(target meetingTarget) meetingCompletion {
	return func(ctx context.Context, _ string, instructions, evidence string, schema map[string]any, preview func(string)) (string, error) {
		p.mu.Lock()
		bin := p.bin
		run := p.run
		models := append([]antigravityModel(nil), p.status.Models...)
		p.mu.Unlock()
		if bin == "" {
			return "", errors.New("Google Antigravity CLI (agy) is not installed")
		}

		dir, err := os.MkdirTemp("", "tala-agy-*")
		if err != nil {
			return "", errors.New("could not prepare Google Antigravity workspace")
		}
		defer os.RemoveAll(dir)

		schemaPath := filepath.Join(dir, "schema.json")
		schemaBytes, err := json.Marshal(cloudMeetingSchema(schema))
		if err != nil {
			return "", err
		}
		if err := os.WriteFile(schemaPath, schemaBytes, 0600); err != nil {
			return "", err
		}

		slug, effort := resolveAntigravityModelArgs(models, target.Model, target.Reasoning)
		args := []string{
			"--input-format", "stream-json",
			"--output-format", "stream-json",
			"--json-schema", schemaPath,
			"--mode", "plan",
			"--disable-slash-commands",
			"--model", slug,
		}
		if effort != "" {
			args = append(args, "--effort", effort)
		}

		prompt := instructions + "\n\n" + evidence + "\n\nProvide the final response directly via the structured output matching the provided JSON schema. Put plain Markdown text directly inside string fields (do not wrap string values in nested JSON objects or outer code fences), and do not invoke workspace tools."
		stdinPayload, err := json.Marshal(map[string]any{
			"event": "user",
			"message": map[string]string{
				"content": prompt,
			},
		})
		if err != nil {
			return "", err
		}
		stdinPayload = append(stdinPayload, '\n')

		var output strings.Builder
		lastStepIndex := -1
		var finalResult struct {
			hasResult        bool
			status           string
			response         string
			errorMsg         string
			structuredOutput json.RawMessage
		}
		_, stderr, runErr := run(ctx, bin, dir, stdinPayload, args, func(line string) {
			var envelope struct {
				Event      string `json:"event"`
				StepUpdate struct {
					StepIndex int    `json:"step_index"`
					StepType  string `json:"step_type"`
					TextDelta string `json:"text_delta"`
				} `json:"step_update"`
				Result struct {
					Status           string          `json:"status"`
					Response         string          `json:"response"`
					Error            string          `json:"error"`
					StructuredOutput json.RawMessage `json:"structured_output"`
				} `json:"result"`
			}
			if json.Unmarshal([]byte(line), &envelope) != nil {
				return
			}
			switch envelope.Event {
			case "step_update":
				if envelope.StepUpdate.StepType == "agent_response" && envelope.StepUpdate.TextDelta != "" {
					if lastStepIndex != -1 && envelope.StepUpdate.StepIndex != lastStepIndex {
						output.Reset()
					}
					lastStepIndex = envelope.StepUpdate.StepIndex
					output.WriteString(envelope.StepUpdate.TextDelta)
					if preview != nil {
						preview(output.String())
					}
				}
			case "result":
				finalResult.hasResult = true
				finalResult.status = envelope.Result.Status
				finalResult.response = envelope.Result.Response
				finalResult.errorMsg = envelope.Result.Error
				finalResult.structuredOutput = envelope.Result.StructuredOutput
			}
		})
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if finalResult.hasResult && finalResult.status != "SUCCESS" {
			return "", sanitizeAntigravityError(finalResult.errorMsg + "\n" + stderr)
		}
		if runErr != nil {
			return "", sanitizeAntigravityError(stderr)
		}
		if !finalResult.hasResult {
			return "", errors.New("Google Antigravity ended before returning enhanced notes")
		}
		structured := strings.TrimSpace(string(finalResult.structuredOutput))
		if structured != "" && structured != "null" {
			return structured, nil
		}
		if trimmed := stripCodeFences(finalResult.response); trimmed != "" {
			return trimmed, nil
		}
		return "", errors.New("Google Antigravity returned an empty enhancement")
	}
}
