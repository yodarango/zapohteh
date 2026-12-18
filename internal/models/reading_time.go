package models

import (
	"regexp"
	"strings"
)

var readingImages = regexp.MustCompile(`!\[([^]]*)\]\([^)]*\)`)
var readingLinks = regexp.MustCompile(`\[([^]]+)\]\([^)]*\)`)
var readingHTML = regexp.MustCompile(`<[^>]*>`)
var readingURLs = regexp.MustCompile(`https?://\S+`)

// Count the readable text, not image paths, Markdown link destinations or HTML tags.
func (r *Research) readableWordCount() int {
	content, err := r.ReadContent()
	if err != nil {
		return 0
	}
	content = readingImages.ReplaceAllString(content, " ")
	content = readingLinks.ReplaceAllString(content, "$1")
	content = readingHTML.ReplaceAllString(content, " ")
	content = readingURLs.ReplaceAllString(content, " ")
	count := 0
	for _, word := range strings.Fields(content) {
		if strings.Trim(word, "#*_~`>|-+=[](){}\\") != "" {
			count++
		}
	}
	return count
}
