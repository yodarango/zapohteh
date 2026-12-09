package utils

import (
	"fmt"
	"path/filepath"
	"strings"
)

// UserImageDir separates private images from the publicly served course images.
func UserImageDir(userID uint) string {
	return filepath.Join(ContentDir(), fmt.Sprintf("user_%d", userID), "images")
}

func CourseImageDir(userID uint, title string) string {
	return filepath.Join(UserImageDir(userID), "courses", SanitizeFilename(title))
}

func LessonImageDir(userID uint, courseID int) string {
	return filepath.Join(UserImageDir(userID), "private", fmt.Sprintf("lesson_%d", courseID))
}

func LibraryImageDir(userID uint) string {
	return filepath.Join(UserImageDir(userID), "private", "library")
}

func IsImageExtension(ext string) bool {
	switch strings.ToLower(ext) {
	case ".png", ".webp", ".jpg", ".jpeg", ".gif", ".svg":
		return true
	}
	return false
}
