package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type meetingCompletion func(ctx context.Context, name, instructions, evidence string, schema map[string]any, preview func(string)) (string, error)

func (r *cleanupRuntime) completeMeeting(ctx context.Context, name, instructions, evidence string, schema map[string]any, preview func(string)) (string, error) {
	if err := r.ready(ctx); err != nil {
		return "", err
	}
	payload := map[string]any{
		"messages": chatMeetingMessages(instructions, evidence), "stream": true,
		"temperature": 0, "max_tokens": 2048, "response_format": chatMeetingFormat(name, schema),
	}
	return postMeeting(ctx, r.client.Do, "http://tala.local/v1/chat/completions", "The local model", nil, payload, chatMeetingEvent, preview)
}

var meetingCloudClient = &http.Client{
	Timeout: 120 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func openAIReasoningEffort(level string) string {
	if level == "off" {
		return "none"
	}
	return level
}

func customChatCompletionsURL(baseURL string) string {
	trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if strings.HasSuffix(trimmed, "/chat/completions") {
		return trimmed
	}
	return trimmed + "/chat/completions"
}

func cloudMeetingCompletion(client *http.Client, target meetingTarget, key string) meetingCompletion {
	provider, _ := lookupMeetingProvider(target.Provider)
	return func(ctx context.Context, name, instructions, evidence string, schema map[string]any, preview func(string)) (string, error) {
		switch provider.ID {
		case "gemini":
			maxTokens := 8192
			if target.Reasoning == "medium" || target.Reasoning == "high" || target.Reasoning == "xhigh" {
				maxTokens = 16384
			}
			config := map[string]any{
				"responseMimeType": "application/json", "responseJsonSchema": cloudMeetingSchema(schema), "maxOutputTokens": maxTokens,
			}
			if target.Reasoning == "" {
				if target.Model == "gemini-3.8-flash" {
					config["thinkingConfig"] = map[string]string{"thinkingLevel": "LOW"}
				}
			} else if strings.HasPrefix(target.Model, "gemini-2.5") {
				budget := 0
				switch target.Reasoning {
				case "off":
					budget = 0
				case "low":
					budget = 1024
				case "medium":
					budget = 4096
				case "high":
					budget = 16384
				case "xhigh":
					budget = 24576
				}
				config["thinkingConfig"] = map[string]int{"thinkingBudget": budget}
			} else {
				level := "LOW"
				switch target.Reasoning {
				case "off":
					level = "MINIMAL"
				case "low":
					level = "LOW"
				case "medium":
					level = "MEDIUM"
				case "high", "xhigh":
					level = "HIGH"
				}
				config["thinkingConfig"] = map[string]string{"thinkingLevel": level}
			}
			payload := map[string]any{
				"systemInstruction": map[string]any{"parts": []map[string]string{{"text": instructions}}},
				"contents":          []map[string]any{{"role": "user", "parts": []map[string]string{{"text": evidence}}}},
				"generationConfig":  config,
			}
			endpoint := "https://generativelanguage.googleapis.com/v1beta/models/" + target.Model + ":streamGenerateContent?alt=sse"
			return postMeeting(ctx, func(req *http.Request) (*http.Response, error) {
				return sendGeminiMeeting(client, req)
			}, endpoint, provider.Name, map[string]string{"x-goog-api-key": key}, payload, geminiMeetingEvent, preview)
		case "openai":
			maxTokens := 8192
			if target.Reasoning == "medium" || target.Reasoning == "high" || target.Reasoning == "xhigh" {
				maxTokens = 16384
			}
			payload := map[string]any{
				"model": target.Model, "messages": chatMeetingMessages(instructions, evidence), "stream": true,
				"max_completion_tokens": maxTokens, "response_format": chatMeetingFormat(name, strictMeetingSchema(cloudMeetingSchema(schema))),
			}
			if target.Reasoning != "" {
				payload["reasoning_effort"] = openAIReasoningEffort(target.Reasoning)
			}
			return postMeeting(ctx, client.Do, "https://api.openai.com/v1/chat/completions", provider.Name,
				map[string]string{"Authorization": "Bearer " + key}, payload, chatMeetingEvent, preview)
		case "anthropic":
			maxTokens := 4096
			if target.Reasoning == "medium" || target.Reasoning == "high" || target.Reasoning == "xhigh" {
				maxTokens = 16384
			}
			outputConfig := map[string]any{"format": map[string]any{"type": "json_schema", "schema": cloudMeetingSchema(schema)}}
			if target.Reasoning != "" && target.Reasoning != "off" {
				effort := target.Reasoning
				if effort == "xhigh" {
					effort = "max"
				}
				outputConfig["effort"] = effort
			}
			payload := map[string]any{
				"model": target.Model, "system": instructions, "max_tokens": maxTokens, "stream": true,
				"messages":      []map[string]string{{"role": "user", "content": evidence}},
				"output_config": outputConfig,
			}
			return postMeeting(ctx, client.Do, "https://api.anthropic.com/v1/messages", provider.Name,
				map[string]string{"x-api-key": key, "anthropic-version": "2023-06-01"}, payload, claudeMeetingEvents(), preview)
		case "custom":
			maxTokens := 8192
			if target.Reasoning == "medium" || target.Reasoning == "high" || target.Reasoning == "xhigh" {
				maxTokens = 16384
			}
			payload := map[string]any{
				"model": target.Model, "messages": chatMeetingMessages(instructions, evidence), "stream": true,
				"max_completion_tokens": maxTokens, "response_format": chatMeetingFormat(name, strictMeetingSchema(cloudMeetingSchema(schema))),
			}
			if target.Reasoning != "" {
				payload["reasoning_effort"] = openAIReasoningEffort(target.Reasoning)
			}
			var headers map[string]string
			if key != "" {
				headers = map[string]string{"Authorization": "Bearer " + key}
			}
			return postMeeting(ctx, client.Do, customChatCompletionsURL(target.BaseURL), customDisplayName(target),
				headers, payload, chatMeetingEvent, preview)
		default:
			return "", errors.New("choose an available meeting notes provider")
		}
	}
}

func sendGeminiMeeting(client *http.Client, req *http.Request) (*http.Response, error) {
	const maxRetries = 2
	ctx := req.Context()
	for attempt := 0; ; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		res, err := client.Do(req)
		if err != nil || res.StatusCode != http.StatusServiceUnavailable || attempt == maxRetries || req.GetBody == nil {
			return res, err
		}
		backoff := (time.Second << attempt) + time.Duration(rand.IntN(500))*time.Millisecond
		delay := geminiRetryDelay(res.Header.Get("Retry-After"), backoff)
		if delay > 15*time.Second {
			return res, nil
		}
		res.Body.Close()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(delay):
		}
		req = req.Clone(ctx)
		req.Body, err = req.GetBody()
		if err != nil {
			return nil, err
		}
	}
}

func geminiRetryDelay(header string, backoff time.Duration) time.Duration {
	header = strings.TrimSpace(header)
	if seconds, err := strconv.ParseUint(header, 10, 64); err == nil {
		// Clamp before converting so a provider-supplied value cannot overflow.
		return time.Duration(min(seconds, 60)) * time.Second
	}
	if date, err := http.ParseTime(header); err == nil {
		return max(0, time.Until(date))
	}
	return backoff
}

func cloudMeetingSchema(schema map[string]any) map[string]any {
	result := make(map[string]any, len(schema))
	for key, value := range schema {
		switch key {
		case "type", "description", "required", "additionalProperties":
			result[key] = value
		case "items", "properties":
			child := value.(map[string]any)
			if key == "items" {
				result[key] = cloudMeetingSchema(child)
			} else {
				properties := make(map[string]any, len(child))
				for name, property := range child {
					properties[name] = cloudMeetingSchema(property.(map[string]any))
				}
				result[key] = properties
			}
		}
	}
	return result
}

func chatMeetingMessages(instructions, evidence string) []map[string]string {
	return []map[string]string{{"role": "system", "content": instructions}, {"role": "user", "content": evidence}}
}

func chatMeetingFormat(name string, schema map[string]any) map[string]any {
	return map[string]any{"type": "json_schema", "json_schema": map[string]any{"name": name, "strict": true, "schema": schema}}
}

// OpenAI's strict formats require every declared property. A null title
// carries the same meaning as an omitted title in the shared document schema.
func strictMeetingSchema(schema map[string]any) map[string]any {
	properties, _ := schema["properties"].(map[string]any)
	title, ok := properties["suggestedTitle"].(map[string]any)
	if !ok {
		return schema
	}
	result := maps.Clone(schema)
	fields := maps.Clone(properties)
	optionalTitle := maps.Clone(title)
	optionalTitle["type"] = []string{"string", "null"}
	fields["suggestedTitle"] = optionalTitle
	result["properties"] = fields
	required, _ := schema["required"].([]string)
	result["required"] = append(append([]string(nil), required...), "suggestedTitle")
	return result
}

func strictMeetingCompletion(complete meetingCompletion) meetingCompletion {
	return func(ctx context.Context, name, instructions, evidence string, schema map[string]any, preview func(string)) (string, error) {
		return complete(ctx, name, instructions, evidence, strictMeetingSchema(schema), preview)
	}
}

func postMeeting(ctx context.Context, send func(*http.Request) (*http.Response, error), endpoint, source string, headers map[string]string, payload any, decode meetingEventDecoder, preview func(string)) (string, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	res, err := send(req)
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", fmt.Errorf("could not reach %s for note enhancement", source)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		// Provider error bodies can echo private input. Only report the status.
		switch res.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden:
			return "", fmt.Errorf("%s denied access. Check your API key and model access in Meeting notes settings", source)
		case http.StatusBadRequest, http.StatusNotFound:
			return "", fmt.Errorf("%s rejected the request (HTTP %d). Choose a text model with structured output support", source, res.StatusCode)
		case http.StatusPaymentRequired, http.StatusTooManyRequests:
			return "", fmt.Errorf("%s quota or billing limit reached (HTTP %d). Check your provider account or use the local model", source, res.StatusCode)
		case http.StatusServiceUnavailable:
			return "", fmt.Errorf("%s is temporarily unavailable (HTTP %d). Try again later or choose another model in Meeting notes settings", source, res.StatusCode)
		default:
			return "", fmt.Errorf("%s failed to enhance notes (HTTP %d)", source, res.StatusCode)
		}
	}
	content, err := readMeetingStream(res.Body, decode, preview)
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		var feedback meetingOutputError
		if errors.As(err, &feedback) {
			return "", fmt.Errorf("%s %w", source, feedback)
		}
		return "", fmt.Errorf("%s returned an incomplete or invalid enhancement. Try again or choose another model", source)
	}
	return content, nil
}

// Only report known completion outcomes. Provider responses can contain meeting text.
type meetingOutputError string

func (e meetingOutputError) Error() string { return string(e) }
