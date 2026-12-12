package lib

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

type OpenAIModel struct {
	ID string `json:"id"`
}

var openAIModelCache struct {
	sync.Mutex
	key    string
	until  time.Time
	models []OpenAIModel
}

// ListModels returns the current account's model IDs without exposing its key.
func (s *OpenAIService) ListModels(ctx context.Context) ([]OpenAIModel, error) {
	if s.APIKey == "" {
		return nil, fmt.Errorf("OpenAI API key is not configured")
	}
	base, err := url.Parse(getOpenAIResponsesURL())
	if err != nil || base.Host == "" {
		return nil, fmt.Errorf("invalid OpenAI Responses URL")
	}
	base.Path = strings.TrimSuffix(strings.TrimRight(base.Path, "/"), "/responses") + "/models"
	base.RawPath = ""
	base.RawQuery, base.Fragment = "", ""
	key := base.String() + "\x00" + s.APIKey
	openAIModelCache.Lock()
	if openAIModelCache.key == key && time.Now().Before(openAIModelCache.until) {
		models := append([]OpenAIModel{}, openAIModelCache.models...)
		openAIModelCache.Unlock()
		return models, nil
	}
	openAIModelCache.Unlock()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+s.APIKey)
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("could not retrieve OpenAI models: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("model list returned HTTP %d", resp.StatusCode)
	}
	var result struct {
		Data *[]OpenAIModel `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&result); err != nil {
		return nil, fmt.Errorf("invalid model list response: %w", err)
	}
	if result.Data == nil {
		return nil, fmt.Errorf("invalid model list response")
	}
	models := make([]OpenAIModel, 0, len(*result.Data))
	seen := make(map[string]bool)
	for _, model := range *result.Data {
		if model.ID != "" && len(model.ID) <= 255 && !seen[model.ID] {
			models = append(models, model)
			seen[model.ID] = true
		}
	}
	sort.Slice(models, func(i, j int) bool { return models[i].ID < models[j].ID })
	openAIModelCache.Lock()
	openAIModelCache.key, openAIModelCache.until, openAIModelCache.models = key, time.Now().Add(5*time.Minute), append([]OpenAIModel{}, models...)
	openAIModelCache.Unlock()
	return models, nil
}

func (s *OpenAIService) ValidateModel(ctx context.Context, id string) error {
	if id == "" || len(id) > 255 {
		return fmt.Errorf("select an OpenAI model")
	}
	models, err := s.ListModels(ctx)
	if err != nil {
		return err
	}
	for _, model := range models {
		if model.ID == id {
			return nil
		}
	}
	return fmt.Errorf("selected model is not available to this OpenAI account")
}
