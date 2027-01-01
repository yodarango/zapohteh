package api

import (
	"context"
	"math"
	"net/http"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Audio storage keys change whenever a recording is replaced.
var audibleDurations sync.Map
var audibleProbeSlots = make(chan struct{}, 4)

func audibleDurationSeconds(ctx context.Context, dir, key string) (float64, bool) {
	if cached, ok := audibleDurations.Load(key); ok {
		if seconds, ok := cached.(float64); ok {
			return seconds, true
		}
	}
	select {
	case audibleProbeSlots <- struct{}{}:
		defer func() { <-audibleProbeSlots }()
	case <-ctx.Done():
		return 0, false
	}
	if cached, ok := audibleDurations.Load(key); ok {
		if seconds, ok := cached.(float64); ok {
			return seconds, true
		}
	}
	probeCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	output, err := exec.CommandContext(probeCtx, "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filepath.Join(dir, key)).Output()
	seconds, parseErr := strconv.ParseFloat(strings.TrimSpace(string(output)), 64)
	if err != nil || parseErr != nil || seconds <= 0 || math.IsNaN(seconds) || math.IsInf(seconds, 0) {
		return 0, false
	}
	audibleDurations.Store(key, seconds)
	return seconds, true
}

// audibleDurationsForKeys probes and caches durations for the given storage keys
// concurrently, bounded by the global ffprobe slot limit.
func audibleDurationsForKeys(ctx context.Context, dir string, keys []string) map[string]float64 {
	durations := make(map[string]float64, len(keys))
	if len(keys) == 0 {
		return durations
	}
	type result struct {
		key     string
		seconds float64
		ok      bool
	}
	results := make(chan result, len(keys))
	for _, key := range keys {
		key := key
		go func() {
			seconds, ok := audibleDurationSeconds(ctx, dir, key)
			results <- result{key: key, seconds: seconds, ok: ok}
		}()
	}
	for range keys {
		res := <-results
		if res.ok {
			durations[res.key] = res.seconds
		}
	}
	return durations
}

func AudibleDurationHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	user := libraryUser(r)
	var key string
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT storage_key FROM audibles WHERE id=? AND user_id=?`, id, user).Scan(&key); err != nil {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	if cached, ok := audibleDurations.Load(key); ok {
		if seconds, ok := cached.(float64); ok {
			sendJobResponse(w, 200, map[string]any{"durationSeconds": seconds}, "")
			return
		}
	}
	dir, err := audibleDir(user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Audio storage unavailable")
		return
	}
	if seconds, ok := audibleDurationSeconds(r.Context(), dir, key); ok {
		sendJobResponse(w, 200, map[string]any{"durationSeconds": seconds}, "")
		return
	}
	sendJobResponse(w, 503, nil, "Audio duration unavailable")
}
