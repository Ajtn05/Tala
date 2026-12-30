package app

import (
	"context"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

type meetingTarget struct {
	Provider  string `json:"provider"`
	Model     string `json:"model"`
	Account   string `json:"account,omitempty"`
	Reasoning string `json:"reasoning,omitempty"`
	BaseURL   string `json:"baseUrl,omitempty"`
	Label     string `json:"label,omitempty"`
}

type meetingProvider struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Category        string `json:"category,omitempty"`
	DefaultModel    string `json:"defaultModel"`
	Description     string `json:"description,omitempty"`
	SupportsBaseURL bool   `json:"supportsBaseUrl,omitempty"`
	HasKey          bool   `json:"hasKey"`
}

type MeetingProviderConfig struct {
	Provider  string `json:"provider"`
	Model     string `json:"model"`
	Key       string `json:"key"`
	Account   string `json:"account"`
	Reasoning string `json:"reasoning"`
	BaseURL   string `json:"baseUrl"`
	Label     string `json:"label"`
}

var meetingProviders = []meetingProvider{
	{
		ID:          chatGPTMeetingProvider,
		Name:        "ChatGPT plan",
		Category:    "plan",
		Description: "Use an eligible ChatGPT Plus, Pro, or Business plan",
	},
	{
		ID:          antigravityMeetingProvider,
		Name:        "Google Antigravity",
		Category:    "plan",
		Description: "Use your Google account via the official Antigravity CLI (agy)",
	},
	{
		ID:           "openai",
		Name:         "OpenAI API",
		Category:     "api",
		DefaultModel: "gpt-5.4-mini",
		Description:  "Pay-as-you-go OpenAI Platform API key",
	},
	{
		ID:           "gemini",
		Name:         "Google Gemini API",
		Category:     "api",
		DefaultModel: "gemini-3.8-flash",
		Description:  "Google AI Studio / Gemini Developer API key",
	},
	{
		ID:           "anthropic",
		Name:         "Anthropic Claude API",
		Category:     "api",
		DefaultModel: "claude-haiku-5-5",
		Description:  "Anthropic Console API key",
	},
	{
		ID:              "custom",
		Name:            "Custom / Other API",
		Category:        "api",
		DefaultModel:    "",
		Description:     "Any OpenAI-compatible provider or API key (OpenRouter, Groq, DeepSeek, local)",
		SupportsBaseURL: true,
	},
}

var (
	meetingModelID       = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$`)
	customMeetingModelID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,159}$`)
)

func validCustomModelID(model string) bool {
	return customMeetingModelID.MatchString(model) && !strings.Contains(model, "..") && !strings.HasSuffix(model, "/")
}

func validMeetingReasoning(level string) bool {
	switch level {
	case "", "off", "low", "medium", "high", "xhigh":
		return true
	default:
		return false
	}
}

func isLocalhostBaseURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

func validateCustomBaseURL(raw string) (string, error) {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	if trimmed == "" {
		return "", errors.New("enter the base URL for your custom API provider")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("enter a valid API base URL (for example, https://openrouter.ai/api/v1)")
	}
	switch strings.ToLower(parsed.Scheme) {
	case "https":
	case "http":
		if !isLocalhostBaseURL(trimmed) {
			return "", errors.New("custom API base URLs must use https:// (http:// is allowed only for localhost)")
		}
	default:
		return "", errors.New("custom API base URLs must use https:// (http:// is allowed only for localhost)")
	}
	return trimmed, nil
}

func customDisplayName(target meetingTarget) string {
	if label := strings.TrimSpace(target.Label); label != "" {
		return label
	}
	if parsed, err := url.Parse(target.BaseURL); err == nil && parsed.Host != "" {
		return parsed.Host
	}
	return "Custom API"
}

func isValidAPIKey(key string) bool {
	return len(key) <= 4096 && !strings.ContainsFunc(key, func(r rune) bool { return r < 33 || r > 126 })
}

func lookupMeetingProvider(id string) (meetingProvider, bool) {
	for _, provider := range meetingProviders {
		if provider.ID == id {
			return provider, true
		}
	}
	return meetingProvider{}, false
}

type meetingKeyStore interface {
	Has(provider string) bool
	Load(provider string) (string, error)
	Save(provider, key string) error
	Remove(provider string) error
}

type meetingProviderState struct {
	meetingTarget
	Providers       []meetingProvider `json:"providers"`
	ChatGPTAccounts []chatGPTAccount  `json:"chatGPTAccounts,omitempty"`
	Antigravity     antigravityStatus `json:"antigravity"`
}

func (c *Controller) loadMeetingProviders() {
	c.antigravity = newAntigravityPlan()
	c.antigravityState = c.antigravity.snapshot()
	c.meetingKeys = newMeetingKeyStore()
	if c.meetingKeys != nil {
		c.meetingKeyReady = make(map[string]bool, len(meetingProviders))
		for _, provider := range meetingProviders {
			if provider.Category == "api" {
				c.meetingKeyReady[provider.ID] = c.meetingKeys.Has(provider.ID)
			}
		}
		c.chatGPT = loadChatGPTPlan(c.meetingKeys, c.Models.Root())
		c.chatGPTAccounts = c.chatGPT.accounts()
		c.chatGPTLimited = make(map[string]bool)
	}
	s := c.Models.Settings()
	reasoning := s.MeetingReasoning
	if !validMeetingReasoning(reasoning) {
		reasoning = ""
	}
	if provider, ok := lookupMeetingProvider(s.MeetingProvider); ok {
		model := s.MeetingModel
		if provider.ID == "custom" {
			if !validCustomModelID(model) {
				model = ""
			}
		} else if provider.ID != antigravityMeetingProvider && !meetingModelID.MatchString(model) {
			model = provider.DefaultModel
		}
		c.meetingTarget = meetingTarget{
			Provider:  provider.ID,
			Model:     model,
			Reasoning: reasoning,
		}
		if provider.ID == chatGPTMeetingProvider {
			c.meetingTarget.Account = s.MeetingAccount
		} else if provider.ID == "custom" {
			c.meetingTarget.BaseURL = s.MeetingBaseURL
			c.meetingTarget.Label = s.MeetingProviderLabel
		}
	}
	if !c.headless && c.antigravity.installed() {
		go c.refreshAntigravityInitial()
	}
}

func (c *Controller) refreshAntigravityInitial() {
	if c.antigravity == nil || c.ctx.Err() != nil {
		return
	}
	status := c.antigravity.refresh(c.ctx)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.ctx.Err() != nil {
		return
	}
	c.antigravityState = status
	c.emitMeetingSummaryLocked()
	c.emitLocked("meetingProviders", c.meetingProvidersLocked())
}

func (c *Controller) meetingProvidersLocked() meetingProviderState {
	state := meetingProviderState{
		meetingTarget:   c.meetingTarget,
		ChatGPTAccounts: c.chatGPTAccounts,
		Antigravity:     c.antigravityState,
	}
	if c.antigravity != nil {
		state.Antigravity = c.antigravity.snapshot()
	}
	if c.meetingKeys != nil {
		state.Providers = append([]meetingProvider(nil), meetingProviders...)
		for i := range state.Providers {
			state.Providers[i].HasKey = c.meetingKeyReady[state.Providers[i].ID]
		}
	} else {
		// Still surface Antigravity when no Keychain store is available.
		state.Providers = append([]meetingProvider(nil), meetingProviders...)
	}
	return state
}

func (c *Controller) ConfigureMeetingProvider(providerID, model, key, account string) (any, error) {
	return c.ConfigureMeetingProviderOptions(MeetingProviderConfig{
		Provider: providerID,
		Model:    model,
		Key:      key,
		Account:  account,
	})
}

func (c *Controller) ConfigureMeetingProviderOptions(cfg MeetingProviderConfig) (any, error) {
	providerID := strings.TrimSpace(cfg.Provider)
	model := strings.TrimSpace(cfg.Model)
	key := strings.TrimSpace(cfg.Key)
	account := strings.TrimSpace(cfg.Account)
	reasoning := strings.TrimSpace(cfg.Reasoning)
	baseURL := strings.TrimSpace(cfg.BaseURL)
	label := strings.TrimSpace(cfg.Label)

	if !validMeetingReasoning(reasoning) {
		return nil, errors.New("choose a supported reasoning level")
	}

	c.settingsMu.Lock()
	defer c.settingsMu.Unlock()
	c.mu.Lock()
	busy := c.summaryID != "" || c.chatGPTDone != nil || c.antigravityDone != nil
	var chatGPT chatGPTAccount
	if providerID == chatGPTMeetingProvider {
		chatGPT = c.chatGPTAccountLocked(account)
	} else {
		account = ""
	}
	c.mu.Unlock()
	if busy {
		return nil, errors.New("finish or cancel enhancement before changing its provider")
	}

	switch providerID {
	case "":
		model, account, reasoning, baseURL, label = "", "", "", "", ""
	case chatGPTMeetingProvider:
		if !chatGPT.Authorized {
			return nil, errors.New("connect an account and allow ChatGPT plan usage first")
		}
		if !chatGPT.hasModel(model) {
			return nil, errors.New("choose a model available to this ChatGPT account")
		}
		baseURL, label = "", ""
	case antigravityMeetingProvider:
		if c.antigravity == nil {
			return nil, errors.New("Google Antigravity is unavailable in this build")
		}
		status := c.antigravity.snapshot()
		if !status.Installed {
			return nil, errors.New("install the official Google Antigravity CLI (agy) first")
		}
		if !status.SignedIn {
			return nil, errors.New("sign in to Google Antigravity in AI Notes settings first")
		}
		if !c.antigravity.hasModel(model) {
			return nil, errors.New("choose a model available to your Google Antigravity account")
		}
		account, baseURL, label = "", "", ""
	case "custom":
		if c.meetingKeys == nil {
			return nil, errors.New("choose an available meeting notes provider")
		}
		validatedURL, err := validateCustomBaseURL(baseURL)
		if err != nil {
			return nil, err
		}
		baseURL = validatedURL
		if model == "" || !validCustomModelID(model) {
			return nil, errors.New("enter the model ID from your custom API provider")
		}
		if len([]rune(label)) > 60 {
			label = string([]rune(label)[:60])
		}
		if key == "" {
			if !c.meetingKeys.Has(providerID) && !isLocalhostBaseURL(baseURL) {
				return nil, errors.New("enter an API key for your custom provider")
			}
		} else {
			if !isValidAPIKey(key) {
				return nil, errors.New("enter a valid provider API key")
			}
			if err := c.meetingKeys.Save(providerID, key); err != nil {
				return nil, err
			}
			c.mu.Lock()
			c.meetingKeyReady[providerID] = true
			c.mu.Unlock()
		}
		account = ""
	default:
		provider, ok := lookupMeetingProvider(providerID)
		if !ok || c.meetingKeys == nil {
			return nil, errors.New("choose an available meeting notes provider")
		}
		if model == "" {
			model = provider.DefaultModel
		}
		if !meetingModelID.MatchString(model) {
			return nil, errors.New("enter the model ID from your provider’s API")
		}
		if key == "" {
			if !c.meetingKeys.Has(providerID) {
				return nil, errors.New("enter an API key for " + provider.Name)
			}
		} else {
			if !isValidAPIKey(key) {
				return nil, errors.New("enter a valid provider API key")
			}
			if err := c.meetingKeys.Save(providerID, key); err != nil {
				return nil, err
			}
		}
		c.mu.Lock()
		c.meetingKeyReady[providerID] = true
		c.mu.Unlock()
		account, baseURL, label = "", "", ""
	}

	s := c.Models.Settings()
	s.MeetingProvider = providerID
	s.MeetingModel = model
	s.MeetingAccount = account
	s.MeetingReasoning = reasoning
	s.MeetingBaseURL = baseURL
	s.MeetingProviderLabel = label
	if err := c.Models.Save(s); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.meetingTarget = meetingTarget{
		Provider:  providerID,
		Model:     model,
		Account:   account,
		Reasoning: reasoning,
		BaseURL:   baseURL,
		Label:     label,
	}
	c.emitMeetingSummaryLocked()
	return c.meetingProvidersLocked(), nil
}

func (c *Controller) RemoveMeetingProviderKey(providerID string) (any, error) {
	c.settingsMu.Lock()
	defer c.settingsMu.Unlock()
	if _, ok := lookupMeetingProvider(providerID); !ok || providerID == chatGPTMeetingProvider || providerID == antigravityMeetingProvider || c.meetingKeys == nil {
		return nil, errors.New("choose a provider with a saved API key")
	}
	c.mu.Lock()
	busy := c.summaryID != ""
	c.mu.Unlock()
	if busy {
		return nil, errors.New("finish or cancel enhancement before removing an API key")
	}
	if err := c.meetingKeys.Remove(providerID); err != nil {
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.meetingKeyReady[providerID] = false
	c.emitMeetingSummaryLocked()
	return c.meetingProvidersLocked(), nil
}

func (c *Controller) chatGPTAccountLocked(id string) chatGPTAccount {
	for _, account := range c.chatGPTAccounts {
		if account.ID == id {
			return account
		}
	}
	return chatGPTAccount{}
}

func (a chatGPTAccount) hasModel(id string) bool {
	return slices.ContainsFunc(a.Models, func(model chatGPTModel) bool { return model.ID == id })
}

type chatGPTSettingsResult struct {
	meetingProviderState
	Selected string `json:"selected"`
	Welcome  bool   `json:"welcome,omitempty"`
	Notice   string `json:"notice,omitempty"`
}

func (c *Controller) ChangeChatGPTAccount(operation, account string, openBrowser func(string) error) (any, error) {
	c.settingsMu.Lock()
	c.mu.Lock()
	c.settingsMu.Unlock()
	if c.chatGPT == nil || c.ctx.Err() != nil || c.summaryID != "" || c.chatGPTDone != nil || c.antigravityDone != nil {
		c.mu.Unlock()
		return nil, errors.New("finish active enhancement or account changes first")
	}
	timeout := 25 * time.Second
	if operation == "signIn" {
		timeout = 5 * time.Minute
	}
	ctx, cancel := context.WithTimeout(c.ctx, timeout)
	done := make(chan struct{})
	c.chatGPTDone, c.chatGPTCancel = done, cancel
	c.emitMeetingSummaryLocked()
	c.mu.Unlock()
	defer cancel()

	var result chatGPTSettingsResult
	var err error
	result.Selected = account
	switch operation {
	case "signIn":
		result.Selected, result.Welcome, result.Notice, err = c.chatGPT.signIn(ctx, account, openBrowser)
	case "signOut":
		result.Notice, err = c.chatGPT.signOut(ctx, account)
	case "refresh":
		result.Welcome, err = c.chatGPT.refreshModels(ctx, account)
	default:
		err = errors.New("choose a ChatGPT account action")
	}
	accounts := c.chatGPT.accounts()
	c.mu.Lock()
	defer c.mu.Unlock()
	c.chatGPTAccounts = accounts
	c.chatGPTDone, c.chatGPTCancel = nil, nil
	if err == nil {
		delete(c.chatGPTLimited, result.Selected)
	}
	c.emitMeetingSummaryLocked()
	result.meetingProviderState = c.meetingProvidersLocked()
	c.emitLocked("meetingProviders", result.meetingProviderState)
	close(done)
	return result, err
}

func (c *Controller) CancelChatGPTConnection() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.chatGPTCancel != nil {
		c.chatGPTCancel()
	}
}

func (c *Controller) ChangeAntigravityAccount(operation string) (any, error) {
	c.settingsMu.Lock()
	c.mu.Lock()
	c.settingsMu.Unlock()
	if c.antigravity == nil || c.ctx.Err() != nil || c.summaryID != "" || c.chatGPTDone != nil || c.antigravityDone != nil {
		c.mu.Unlock()
		return nil, errors.New("finish active enhancement or account changes first")
	}
	timeout := 30 * time.Second
	if operation == "signIn" {
		timeout = 5 * time.Minute
	}
	ctx, cancel := context.WithTimeout(c.ctx, timeout)
	done := make(chan struct{})
	c.antigravityDone, c.antigravityCancel = done, cancel
	c.emitMeetingSummaryLocked()
	c.mu.Unlock()
	defer cancel()

	var status antigravityStatus
	var err error
	switch operation {
	case "refresh":
		status = c.antigravity.refresh(ctx)
	case "signIn":
		status, err = c.antigravity.signIn(ctx)
	case "signOut":
		status, err = c.antigravity.signOut(ctx)
	default:
		err = errors.New("choose a Google Antigravity action")
		status = c.antigravity.snapshot()
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	c.antigravityState = status
	c.antigravityDone, c.antigravityCancel = nil, nil
	c.emitMeetingSummaryLocked()
	state := c.meetingProvidersLocked()
	c.emitLocked("meetingProviders", state)
	close(done)
	return state, err
}

func (c *Controller) CancelAntigravityConnection() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.antigravityCancel != nil {
		c.antigravityCancel()
	}
}
