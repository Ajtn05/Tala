package app

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

var errIncompleteMeeting = errors.New("incomplete meeting response")

type meetingEventDecoder func(event []byte) (text string, done bool, err error)

func readMeetingStream(body io.Reader, decode meetingEventDecoder, preview func(string)) (string, error) {
	const maxEventBytes = 512 * 1024
	const maxOutputBytes = 256 * 1024
	scanner := bufio.NewScanner(io.LimitReader(body, 8*1024*1024))
	scanner.Buffer(make([]byte, 4096), maxEventBytes)
	var data, output strings.Builder
	for scanner.Scan() {
		line := scanner.Text()
		if field, ok := strings.CutPrefix(line, "data:"); ok {
			if data.Len()+len(field)+1 > maxEventBytes {
				return "", errIncompleteMeeting
			}
			data.WriteString(strings.TrimPrefix(field, " "))
			data.WriteByte('\n')
			continue
		}
		if line != "" || data.Len() == 0 {
			continue
		}
		event := data.String()
		data.Reset()
		if strings.TrimSpace(event) == "[DONE]" {
			break
		}
		text, done, err := decode([]byte(event))
		if err != nil {
			return "", err
		}
		if output.Len()+len(text) > maxOutputBytes {
			return "", errIncompleteMeeting
		}
		output.WriteString(text)
		if preview != nil && text != "" {
			preview(output.String())
		}
		if done && strings.TrimSpace(output.String()) != "" {
			return output.String(), nil
		}
		if done {
			break
		}
	}
	return "", errIncompleteMeeting
}

func chatMeetingEvent(body []byte) (string, bool, error) {
	var event struct {
		Choices []struct {
			FinishReason string `json:"finish_reason"`
			Delta        struct{ Content, Refusal string }
		}
		Error json.RawMessage
	}
	if json.Unmarshal(body, &event) != nil || event.Error != nil || len(event.Choices) > 1 {
		return "", false, errIncompleteMeeting
	}
	if len(event.Choices) == 0 {
		return "", false, nil
	}
	choice := event.Choices[0]
	if choice.Delta.Refusal != "" || (choice.FinishReason != "" && choice.FinishReason != "stop") {
		return "", false, errIncompleteMeeting
	}
	return choice.Delta.Content, choice.FinishReason == "stop", nil
}

func geminiMeetingEvent(body []byte) (string, bool, error) {
	var event struct {
		PromptFeedback struct{ BlockReason string }
		Candidates     []struct {
			FinishReason string
			Content      struct {
				Parts []struct {
					Text    string
					Thought bool
				}
			}
		}
		Error json.RawMessage
	}
	if json.Unmarshal(body, &event) != nil || event.Error != nil || len(event.Candidates) > 1 {
		return "", false, errIncompleteMeeting
	}
	if reason := event.PromptFeedback.BlockReason; reason != "" && reason != "BLOCK_REASON_UNSPECIFIED" {
		return "", false, meetingOutputError("blocked the request before generating notes. Review what was shared or choose another provider")
	}
	if len(event.Candidates) == 0 {
		return "", false, nil
	}
	candidate := event.Candidates[0]
	switch candidate.FinishReason {
	case "", "FINISH_REASON_UNSPECIFIED", "STOP":
	case "MAX_TOKENS":
		return "", false, meetingOutputError("reached its output limit before finishing the notes. Try a shorter transcript or another model")
	case "SAFETY", "RECITATION", "PROHIBITED_CONTENT", "SPII", "BLOCKLIST":
		return "", false, meetingOutputError("blocked the generated notes because of its content filters. Try another provider or the local model")
	default:
		return "", false, errIncompleteMeeting
	}
	var text strings.Builder
	for _, part := range candidate.Content.Parts {
		if !part.Thought {
			text.WriteString(part.Text)
		}
	}
	return text.String(), candidate.FinishReason == "STOP", nil
}

func claudeMeetingEvents() meetingEventDecoder {
	var stopReason string
	return func(body []byte) (string, bool, error) {
		var event struct {
			Type         string
			ContentBlock struct{ Type, Text string } `json:"content_block"`
			Delta        struct {
				Type, Text string
				StopReason string `json:"stop_reason"`
			}
		}
		if json.Unmarshal(body, &event) != nil || event.Type == "error" {
			return "", false, errIncompleteMeeting
		}
		switch event.Type {
		case "content_block_start":
			if event.ContentBlock.Type == "text" {
				return event.ContentBlock.Text, false, nil
			}
		case "content_block_delta":
			if event.Delta.Type == "text_delta" {
				return event.Delta.Text, false, nil
			}
		case "message_delta":
			if event.Delta.StopReason != "" {
				stopReason = event.Delta.StopReason
			}
		case "message_stop":
			if stopReason != "end_turn" {
				return "", false, errIncompleteMeeting
			}
			return "", true, nil
		}
		return "", false, nil
	}
}

func meetingMarkdownPreview(publish func(string)) func(string) {
	return meetingStringPreview("markdown", publish)
}

func extractPartialJSONString(content, field string) string {
	var out string
	meetingStringPreview(field, func(s string) { out = s })(content)
	return out
}

// meetingStringPreview reads a top-level JSON string from cumulative stream output.
func meetingStringPreview(field string, publish func(string)) func(string) {
	if publish == nil {
		return nil
	}
	var decoded strings.Builder
	offset := 0
	finished := false
	return func(content string) {
		if finished {
			return
		}
		if len(content) < offset {
			offset = 0
			decoded.Reset()
			finished = false
		}
		if offset == 0 {
			offset = meetingStringOffset(content, field)
			if offset == 0 {
				return
			}
		}
		previous := decoded.Len()
		for offset < len(content) {
			rest := content[offset:]
			if rest[0] == '"' {
				finished = true
				break
			}
			var r rune
			var size int
			if rest[0] == '\\' {
				r, size = meetingStringEscape(rest)
			} else if utf8.FullRuneInString(rest) {
				r, size = utf8.DecodeRuneInString(rest)
			}
			if size <= 0 {
				finished = size < 0
				break
			}
			decoded.WriteRune(r)
			offset += size
		}
		if decoded.Len() != previous {
			publish(decoded.String())
		}
	}
}

func meetingStringOffset(content, field string) int {
	prefixLen := 0
	for prefixLen < len(content) && strings.ContainsRune(" \r\n\t", rune(content[prefixLen])) {
		prefixLen++
	}
	if strings.HasPrefix(content[prefixLen:], "```") {
		nl := strings.IndexByte(content[prefixLen:], '\n')
		if nl < 0 {
			return 0
		}
		prefixLen += nl + 1
	}
	slice := content[prefixLen:]
	decoder := json.NewDecoder(strings.NewReader(slice))
	if start, err := decoder.Token(); err != nil || start != json.Delim('{') {
		return 0
	}
	for decoder.More() {
		key, err := decoder.Token()
		if err != nil {
			return 0
		}
		if key == field {
			start := int(decoder.InputOffset())
			rest := strings.TrimLeft(slice[start:], " \r\n\t")
			if rest, ok := strings.CutPrefix(rest, ":"); ok {
				rest = strings.TrimLeft(rest, " \r\n\t")
				if strings.HasPrefix(rest, "\"") {
					return prefixLen + len(slice) - len(rest) + 1
				}
			}
			return 0
		}
		if err := decoder.Decode(new(json.RawMessage)); err != nil {
			return 0
		}
	}
	return 0
}

// A zero size waits for more input. A negative size stops a malformed preview.
func meetingStringEscape(s string) (rune, int) {
	if len(s) < 2 {
		return 0, 0
	}
	switch s[1] {
	case '"', '\\', '/':
		return rune(s[1]), 2
	case 'b':
		return '\b', 2
	case 'f':
		return '\f', 2
	case 'n':
		return '\n', 2
	case 'r':
		return '\r', 2
	case 't':
		return '\t', 2
	case 'u':
		if len(s) < 6 {
			return 0, 0
		}
		value, err := strconv.ParseUint(s[2:6], 16, 16)
		if err != nil {
			return 0, -1
		}
		r := rune(value)
		if !utf16.IsSurrogate(r) {
			return r, 6
		}
		if r < 0xDC00 && (strings.HasPrefix(s[6:], "\\u") || strings.HasPrefix("\\u", s[6:])) {
			if len(s) < 12 {
				return 0, 0
			}
			low, err := strconv.ParseUint(s[8:12], 16, 16)
			if err == nil && low >= 0xDC00 && low <= 0xDFFF {
				return utf16.DecodeRune(r, rune(low)), 12
			}
		}
		return unicode.ReplacementChar, 6
	default:
		return 0, -1
	}
}

// Preview complete strings and list entries from a JSON object that is still
// arriving. Final decoding separately requires the entire response and schema.
func meetingJSONPreview[T any](publish func(T)) func(string) {
	if publish == nil {
		return nil
	}
	var last []byte
	previousLength := 0
	return func(content string) {
		tail := content[min(previousLength, len(content)):]
		previousLength = len(content)
		if !strings.ContainsAny(tail, `"}]`) {
			return
		}
		decoder := json.NewDecoder(strings.NewReader(content))
		if start, err := decoder.Token(); err != nil || start != json.Delim('{') {
			return
		}
		fields := map[string]any{}
	fieldsLoop:
		for decoder.More() {
			key, err := decoder.Token()
			name, ok := key.(string)
			if err != nil || !ok {
				break
			}
			value, err := decoder.Token()
			if err != nil {
				break
			}
			if text, ok := value.(string); ok {
				fields[name] = text
				continue
			}
			if value != json.Delim('[') {
				break
			}
			items := []json.RawMessage{}
			for decoder.More() {
				var item json.RawMessage
				if err := decoder.Decode(&item); err != nil {
					fields[name] = items
					break fieldsLoop
				}
				items = append(items, item)
			}
			fields[name] = items
			if end, err := decoder.Token(); err != nil || end != json.Delim(']') {
				break
			}
		}
		data, _ := json.Marshal(fields)
		if bytes.Equal(data, last) {
			return
		}
		var result T
		if json.Unmarshal(data, &result) == nil {
			last = data
			publish(result)
		}
	}
}
