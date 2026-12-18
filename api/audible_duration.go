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
		sendJobResponse(w, 200, map[string]any{"durationSeconds": cached}, "")
		return
	}
	dir, err := audibleDir(user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Audio storage unavailable")
		return
	}
	select {
	case audibleProbeSlots <- struct{}{}:
		defer func() { <-audibleProbeSlots }()
	case <-r.Context().Done():
		sendJobResponse(w, 503, nil, "Audio duration unavailable")
		return
	}
	if cached, ok := audibleDurations.Load(key); ok {
		sendJobResponse(w, 200, map[string]any{"durationSeconds": cached}, "")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	output, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filepath.Join(dir, key)).Output()
	seconds, parseErr := strconv.ParseFloat(strings.TrimSpace(string(output)), 64)
	if err != nil || parseErr != nil || seconds <= 0 || math.IsNaN(seconds) || math.IsInf(seconds, 0) {
		sendJobResponse(w, 503, nil, "Audio duration unavailable")
		return
	}
	audibleDurations.Store(key, seconds)
	sendJobResponse(w, 200, map[string]any{"durationSeconds": seconds}, "")
}
