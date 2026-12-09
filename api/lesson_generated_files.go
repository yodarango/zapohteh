package api

import (
	"crypto/sha256"
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"zapohteh/internal/utils"
)

type generatedLessonFile struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Extension string `json:"extension"`
	Size      int64  `json:"size"`
	Generated bool   `json:"generated"`
	path      string
}

// Only enumerate known lesson media, not arbitrary content or private attachments.
func generatedLessonFiles(root *os.Root, owner uint, topic string) ([]generatedLessonFile, error) {
	user := fmt.Sprintf("user_%d", owner)
	title := utils.SanitizeFilename(topic)
	dirs := []string{
		filepath.Join(user, "images", "courses", title),
		filepath.Join(user, title, "images"),
		filepath.Join(user, title, "sounds"),
	}
	files := []generatedLessonFile{}
	for index, dir := range dirs {
		// Reject symlinks in every component, even when they stay inside the content root.
		parts := strings.Split(dir, string(filepath.Separator))
		missing := false
		for i := range parts {
			info, err := root.Lstat(filepath.Join(parts[:i+1]...))
			if os.IsNotExist(err) {
				missing = true
				break
			}
			if err != nil {
				return nil, err
			}
			if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
				missing = true
				break
			}
		}
		if missing {
			continue
		}
		directory, err := root.Open(dir)
		if err != nil {
			return nil, err
		}
		entries, err := directory.ReadDir(-1)
		directory.Close()
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			name := entry.Name()
			ext := strings.ToLower(filepath.Ext(name))
			if strings.HasPrefix(name, ".") || (index == 2 && name != "narration.mp3") || (index != 2 && ext != ".png" && ext != ".jpg" && ext != ".jpeg" && ext != ".webp" && ext != ".gif") {
				continue
			}
			info, err := root.Lstat(filepath.Join(dir, name))
			if err != nil || !info.Mode().IsRegular() {
				continue
			}
			path := filepath.Join(dir, name)
			id := fmt.Sprintf("%x", sha256.Sum256([]byte(path)))
			files = append(files, generatedLessonFile{ID: id, Name: name, Extension: ext, Size: info.Size(), Generated: true, path: path})
		}
	}
	return files, nil
}

func LessonGeneratedFilesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	owner, _, _, ok := lessonFileAccess(w, r)
	if !ok {
		return
	}
	root, err := os.OpenRoot(utils.ContentDir())
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not open lesson media")
		return
	}
	defer root.Close()
	files, err := generatedLessonFiles(root, owner, r.URL.Query().Get("topic"))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load lesson media")
		return
	}
	id := r.PathValue("id")
	if id == "" {
		sendJobResponse(w, 200, files, "")
		return
	}
	for _, item := range files {
		if item.ID != id {
			continue
		}
		file, err := root.Open(item.path)
		if err != nil {
			break
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			break
		}
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": item.Name}))
		http.ServeContent(w, r, item.Name, info.ModTime(), file)
		return
	}
	sendJobResponse(w, 404, nil, "File not found")
}
