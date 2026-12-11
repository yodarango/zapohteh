package logger

import (
	"fmt"
	stdlog "log"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	fileLayout  = "01.02.06_15.04.05"
	dateLayout  = "2006-01-02"
	retention   = 30
	maxBodySize = 4096
)

// ErrorLogger writes only error events to one timestamped file per calendar day.
// It implements io.Writer so the standard library log package can be routed here.
type ErrorLogger struct {
	mu          sync.Mutex
	dir         string
	currentDate string
	file        *os.File
}

func New(dir string) (*ErrorLogger, error) {
	if strings.TrimSpace(dir) == "" {
		dir = "logs"
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		return nil, fmt.Errorf("resolve log directory: %w", err)
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, fmt.Errorf("create log directory %s: %w", dir, err)
	}
	return &ErrorLogger{dir: dir}, nil
}

func (l *ErrorLogger) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	if err := l.rotateLocked(time.Now()); err != nil {
		return 0, err
	}
	return l.file.Write(p)
}

func (l *ErrorLogger) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return nil
	}
	err := l.file.Close()
	l.file = nil
	return err
}

func (l *ErrorLogger) rotateLocked(now time.Time) error {
	date := now.Format(dateLayout)
	if l.file != nil && l.currentDate == date {
		return nil
	}
	if l.file != nil {
		if err := l.file.Close(); err != nil {
			return fmt.Errorf("close previous log file: %w", err)
		}
		l.file = nil
	}

	name, err := l.dailyFileNameLocked(now)
	if err != nil {
		return err
	}
	file, err := os.OpenFile(filepath.Join(l.dir, name), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return fmt.Errorf("open log file: %w", err)
	}
	l.file = file
	l.currentDate = date
	if err := l.pruneLocked(now); err != nil {
		// Keep the current log usable even when retention cleanup fails.
		_, _ = fmt.Fprintf(l.file, "retention cleanup failed: %v\n", err)
	}
	return nil
}

func (l *ErrorLogger) dailyFileNameLocked(now time.Time) (string, error) {
	prefix := now.Format("01.02.06") + "_"
	entries, err := os.ReadDir(l.dir)
	if err != nil {
		return "", fmt.Errorf("read log directory: %w", err)
	}
	var names []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasPrefix(entry.Name(), prefix) {
			if _, err := time.ParseInLocation(fileLayout, entry.Name(), now.Location()); err == nil {
				names = append(names, entry.Name())
			}
		}
	}
	if len(names) > 0 {
		sort.Strings(names)
		return names[len(names)-1], nil
	}
	return now.Format(fileLayout), nil
}

func (l *ErrorLogger) pruneLocked(now time.Time) error {
	entries, err := os.ReadDir(l.dir)
	if err != nil {
		return fmt.Errorf("read log directory: %w", err)
	}
	cutoff := now.AddDate(0, 0, -(retention - 1)).Truncate(24 * time.Hour)
	for _, entry := range entries {
		if entry.IsDir() || entry.Name() == filepath.Base(l.file.Name()) {
			continue
		}
		created, err := time.ParseInLocation(fileLayout, entry.Name(), now.Location())
		if err != nil {
			continue
		}
		if created.Before(cutoff) {
			// This maintenance event is intentionally recorded because the user
			// requested visibility into log deletion and retention decisions.
			_, _ = fmt.Fprintf(l.file, "deleting expired log file %s\n", entry.Name())
			if err := os.Remove(filepath.Join(l.dir, entry.Name())); err != nil {
				return fmt.Errorf("delete expired log file %s: %w", entry.Name(), err)
			}
		}
	}
	return nil
}

// Middleware logs every client/server error response and recovers panics.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tracked := &responseWriter{ResponseWriter: w}
		defer func() {
			if recovered := recover(); recovered != nil {
				Logf("panic serving %s %s: %v\n%s", r.Method, r.URL.RequestURI(), recovered, debug.Stack())
				if !tracked.wroteHeader {
					http.Error(tracked, "Internal server error", http.StatusInternalServerError)
				}
				return
			}
			if tracked.status >= http.StatusBadRequest {
				Logf("HTTP %d %s %s: %s", tracked.status, r.Method, r.URL.RequestURI(), tracked.body())
			}
		}()
		next.ServeHTTP(tracked, r)
	})
}

type responseWriter struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
	response    []byte
}

func (w *responseWriter) WriteHeader(status int) {
	if w.wroteHeader {
		return
	}
	w.status = status
	w.wroteHeader = true
	w.ResponseWriter.WriteHeader(status)
}

func (w *responseWriter) Write(p []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if len(w.response) < maxBodySize {
		remaining := maxBodySize - len(w.response)
		captured := p
		if len(captured) > remaining {
			captured = captured[:remaining]
		}
		w.response = append(w.response, captured...)
	}
	return w.ResponseWriter.Write(p)
}

func (w *responseWriter) Flush() {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	if flusher, ok := w.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (w *responseWriter) body() string {
	body := strings.TrimSpace(string(w.response))
	if body == "" {
		return "(empty response)"
	}
	return body
}

func Logf(format string, args ...interface{}) {
	stdlog.Printf(format, args...)
}

// Files returns log filenames in sorted order, useful for operational checks.
func (l *ErrorLogger) Files() ([]string, error) {
	entries, err := os.ReadDir(l.dir)
	if err != nil {
		return nil, err
	}
	files := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() {
			files = append(files, entry.Name())
		}
	}
	sort.Strings(files)
	return files, nil
}
