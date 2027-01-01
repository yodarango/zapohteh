package models

import (
	"fmt"
	"strings"

	"zapohteh/internal/lib"
)

// virtualCleanupPrompt instructs the model to preserve PDF fidelity while only
// repairing extraction artifacts. The output feeds the page model, so wording,
// headings, page numbers, chapter titles, references, footnotes and image
// markers must all survive unchanged.
const virtualCleanupPrompt = `You clean up text extracted from a PDF so it reads as the original printed page. Preserve the exact wording, spelling, punctuation, capitalization, headings, page numbers, chapter titles, references, footnotes, and image markers (such as [IMAGE_1]) in their original order. Do not paraphrase, summarize, reorder, add, or remove any content. Only repair extraction artifacts: join hyphenated words that were broken across a line, remove stray spaces inside words, restore paragraph breaks, and fix obvious OCR glyph errors. Return only the cleaned text with no commentary, no code fences, and no added headings.`

// CleanVirtualText cleans a single extracted page with the app's own model.
// It is the local replacement for Tangereen cleanup and never calls an
// external service.
func CleanVirtualText(content string) (string, error) {
	if strings.TrimSpace(content) == "" {
		return "", fmt.Errorf("cannot clean an empty page")
	}
	service := lib.NewOpenAIService()
	result, err := service.Ask(virtualCleanupPrompt, content)
	if err != nil {
		return "", err
	}
	result = trimCodeFence(result)
	if strings.TrimSpace(result) == "" {
		return "", fmt.Errorf("cleanup returned empty text")
	}
	return result, nil
}

// CleanVirtualPages cleans each page independently so page boundaries and the
// per-page text volume stay intact.
func CleanVirtualPages(pages []VirtualPage, progress func(done, total int)) ([]VirtualPage, error) {
	cleaned := make([]VirtualPage, 0, len(pages))
	for i, page := range pages {
		if progress != nil {
			progress(i, len(pages))
		}
		if strings.TrimSpace(page.Content) == "" {
			// Blank or image-only pages keep their placeholder so page numbering
			// still matches the source PDF exactly.
			cleaned = append(cleaned, VirtualPage{PageNumber: page.PageNumber, Content: ""})
			continue
		}
		text, err := CleanVirtualText(page.Content)
		if err != nil {
			return nil, fmt.Errorf("page %d: %w", page.PageNumber, err)
		}
		cleaned = append(cleaned, VirtualPage{PageNumber: page.PageNumber, Content: text})
	}
	if progress != nil {
		progress(len(pages), len(pages))
	}
	return cleaned, nil
}

func trimCodeFence(text string) string {
	text = strings.TrimSpace(text)
	if strings.HasPrefix(text, "```") {
		if newline := strings.IndexByte(text, '\n'); newline >= 0 {
			text = text[newline+1:]
		}
	}
	text = strings.TrimSpace(strings.TrimSuffix(text, "```"))
	return strings.TrimSpace(text)
}
