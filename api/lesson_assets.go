package api

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"zapohteh/constants"
	"zapohteh/internal/utils"
)

var lessonAssetPath = regexp.MustCompile(`^user_[0-9]+/(?:[^/]+/sounds/narration\.mp3|[^/]+/images/[^/]+\.(png|webp|jpg|jpeg|gif)|images/courses/[^/]+/[^/]+\.(png|webp|jpg|jpeg|gif)|images/audibles/[a-f0-9]{32}\.(png|jpg))$`)

// serveLessonAsset preserves existing public media URLs without publishing the
// database, source documents, directory listings, or executable uploaded content.
func serveLessonAsset(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	name := strings.TrimPrefix(r.URL.Path, constants.ROUTE_DATA_FILES)
	if !lessonAssetPath.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	for _, segment := range strings.Split(name, "/") {
		if strings.HasPrefix(segment, ".") || strings.ContainsAny(segment, `\`+"\x00") {
			http.NotFound(w, r)
			return
		}
	}
	// Keep existing lesson image URLs working after the files are moved.
	original := name
	parts := strings.Split(name, "/")
	if len(parts) == 4 && parts[2] == "images" {
		name = strings.Join([]string{parts[0], "images", "courses", parts[1], parts[3]}, "/")
	}
	root, err := os.OpenRoot(utils.ContentDir())
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer root.Close()
	if name != original {
		if _, err := root.Lstat(filepath.FromSlash(name)); os.IsNotExist(err) {
			name = original
		}
	}
	// Reject symlinks even if they would point elsewhere inside the content root.
	parts = strings.Split(name, "/")
	for i := range parts {
		info, err := root.Lstat(filepath.Join(parts[:i+1]...))
		if err != nil || info.Mode()&os.ModeSymlink != 0 {
			http.NotFound(w, r)
			return
		}
	}
	file, err := root.Open(filepath.FromSlash(name))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	header := make([]byte, 512)
	n, err := file.Read(header)
	if err != nil && err != io.EOF {
		http.NotFound(w, r)
		return
	}
	contentType := http.DetectContentType(header[:n])
	if strings.HasSuffix(name, "/sounds/narration.mp3") {
		if n < 3 || !(string(header[:3]) == "ID3" || header[0] == 0xff && header[1]&0xe0 == 0xe0) {
			http.NotFound(w, r)
			return
		}
		contentType = "audio/mpeg"
	} else if contentType != "image/png" && contentType != "image/jpeg" && contentType != "image/webp" && contentType != "image/gif" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}
