package garden

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
)

// ErrUnavailable intentionally does not distinguish nonexistent and forbidden
// references. Database errors are returned separately.
var ErrUnavailable = errors.New("reference unavailable")

var ErrRetired = errors.New("source identity is retired")

type sourceSpec struct {
	fields map[string]bool
	parts  map[string]bool
}

var sourceRegistry = map[string]sourceSpec{
	"zapohteh/book":             {parts: map[string]bool{"whole": true}},
	"zapohteh/lesson":           {parts: map[string]bool{"whole": true}},
	"zapohteh/audible":          {parts: map[string]bool{"whole": true}},
	"zapohteh/lesson_note":      {fields: map[string]bool{"body": true, "comment_text": true}, parts: map[string]bool{"whole": true, "body": true, "commentary": true}},
	"zapohteh/book_note":        {fields: map[string]bool{"body": true, "comment_text": true}, parts: map[string]bool{"whole": true, "body": true, "commentary": true}},
	"zapohteh/lesson_highlight": {fields: map[string]bool{"note": true}, parts: map[string]bool{"whole": true, "quote": true, "commentary": true}},
	"zapohteh/book_excerpt":     {fields: map[string]bool{"comment_text": true}, parts: map[string]bool{"whole": true, "quote": true, "commentary": true}},
	"bennana/annotation":        {fields: map[string]bool{"note": true}, parts: map[string]bool{"whole": true, "quote": true, "commentary": true}},
	"bennana/passage":           {parts: map[string]bool{"whole": true}},
	"pineapple/note":            {fields: map[string]bool{"body": true}, parts: map[string]bool{"whole": true, "body": true}},
}

// Identity is an app-owned, stable native record key. Callers must first verify
// the native row and its ownership in their transaction.
type Identity struct {
	UserID     int64
	App        string
	SourceType string
	SourceKey  string
}

func (identity Identity) valid() bool {
	if identity.UserID <= 0 || len(identity.SourceKey) == 0 || len(identity.SourceKey) > 512 {
		return false
	}
	if identity.App != "zapohteh" && identity.App != "bennana" && identity.App != "pineapple" {
		return false
	}
	if _, ok := sourceRegistry[identity.App+"/"+identity.SourceType]; !ok {
		return false
	}
	if identity.App == "bennana" && identity.SourceType == "passage" {
		return validPassageKey(identity.SourceKey)
	}
	id, err := strconv.ParseInt(identity.SourceKey, 10, 64)
	return err == nil && id > 0 && strconv.FormatInt(id, 10) == identity.SourceKey
}

var canonicalBooks = func() map[string]bool {
	books := strings.Fields("genesis exodus leviticus numbers deuteronomy joshua judges ruth 1samuel 2samuel 1kings 2kings 1chronicles 2chronicles ezra nehemiah esther job psalms proverbs ecclesiastes songofsolomon isaiah jeremiah lamentations ezekiel daniel hosea joel amos obadiah jonah micah nahum habakkuk zephaniah haggai zechariah malachi matthew mark luke john acts romans 1corinthians 2corinthians galatians ephesians philippians colossians 1thessalonians 2thessalonians 1timothy 2timothy titus philemon hebrews james 1peter 2peter 1john 2john 3john jude revelation")
	result := make(map[string]bool, len(books))
	for _, book := range books {
		result[book] = true
	}
	return result
}()

// PassageKey constructs an address from a verified canonical book ID. Verse 0
// denotes chapter context. A range must be ordered and within one chapter.
// The caller verifies the book's chapter and verse bounds using Bennana's
// existing reference data; this function does not infer them from file content.
func PassageKey(book string, chapter, verse, endVerse int) (string, error) {
	if !canonicalBooks[book] || chapter <= 0 || verse < 0 || endVerse < 0 || (verse == 0 && endVerse != 0) || (endVerse != 0 && endVerse <= verse) {
		return "", ErrUnavailable
	}
	selector := "chapter"
	if verse > 0 {
		selector = strconv.Itoa(verse)
		if endVerse > 0 {
			selector += "-" + strconv.Itoa(endVerse)
		}
	}
	return "v1/" + url.PathEscape(book) + "/" + strconv.Itoa(chapter) + "/" + selector, nil
}

func validPassageKey(key string) bool {
	parts := strings.Split(key, "/")
	if len(parts) != 4 || parts[0] != "v1" {
		return false
	}
	book, err := url.PathUnescape(parts[1])
	if err != nil || url.PathEscape(book) != parts[1] {
		return false
	}
	chapter, err := strconv.Atoi(parts[2])
	if err != nil || chapter <= 0 || strconv.Itoa(chapter) != parts[2] {
		return false
	}
	verse, end := 0, 0
	if parts[3] != "chapter" {
		span := strings.Split(parts[3], "-")
		if len(span) < 1 || len(span) > 2 {
			return false
		}
		verse, err = strconv.Atoi(span[0])
		if err != nil || verse <= 0 || strconv.Itoa(verse) != span[0] {
			return false
		}
		if len(span) == 2 {
			end, err = strconv.Atoi(span[1])
			if err != nil || strconv.Itoa(end) != span[1] {
				return false
			}
		}
	}
	canonical, err := PassageKey(book, chapter, verse, end)
	return err == nil && canonical == key
}
