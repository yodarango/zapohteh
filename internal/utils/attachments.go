package utils

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// AttachmentDir must never be inside the publicly served content tree.
func AttachmentDir() (string, error) {
	content, err := filepath.Abs(ContentDir())
	if err != nil {
		return "", err
	}
	dir := strings.TrimSpace(os.Getenv("ATTACHMENT_DIR"))
	if dir == "" {
		dir = filepath.Join(filepath.Dir(content), "sandbox")
	}
	dir, err = filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	// Resolve existing parent symlinks before checking containment.
	resolve := func(p string) string {
		var suffix []string
		for {
			if real, e := filepath.EvalSymlinks(p); e == nil {
				for i := len(suffix) - 1; i >= 0; i-- {
					real = filepath.Join(real, suffix[i])
				}
				return real
			}
			parent := filepath.Dir(p)
			if parent == p {
				return p
			}
			suffix = append(suffix, filepath.Base(p))
			p = parent
		}
	}
	dir, content = resolve(dir), resolve(content)
	rel, err := filepath.Rel(content, dir)
	if err != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))) {
		return "", fmt.Errorf("ATTACHMENT_DIR must be outside CONTENT_DIR")
	}
	return dir, nil
}

func LessonAttachmentDir(ownerID uint, courseID int) (string, error) {
	root, err := AttachmentDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, fmt.Sprintf("user_%d", ownerID), fmt.Sprintf("lesson_%d", courseID)), nil
}

// BookExcerptDir stores excerpt photos alongside, but separate from, lesson files.
func BookExcerptDir(ownerID uint, bookID int64) (string, error) {
	root, err := AttachmentDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, fmt.Sprintf("user_%d", ownerID), fmt.Sprintf("book_%d", bookID), "excerpts"), nil
}
