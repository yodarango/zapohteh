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

// KeyID is a decimal string so APIs never round signed BIGINT values in JS.
type KeyID = string

// These decimal IDs are stable protocol identities; database labels may be
// renamed independently and are never used for dispatch.
const (
	KeyWhole      = "1"
	KeyBody       = "2"
	KeyQuote      = "3"
	KeyCommentary = "4"
)

type sourceSpec struct {
	fields map[string]bool
	parts  map[string]bool
}

var sourceRegistry = map[string]sourceSpec{
	"zapohteh/book":             {parts: map[string]bool{KeyWhole: true}},
	"zapohteh/lesson":           {parts: map[string]bool{KeyWhole: true}},
	"zapohteh/audible":          {parts: map[string]bool{KeyWhole: true}},
	"zapohteh/lesson_note":      {fields: map[string]bool{"body": true, "comment_text": true}, parts: map[string]bool{KeyWhole: true, KeyBody: true, KeyCommentary: true}},
	"zapohteh/book_note":        {fields: map[string]bool{"body": true, "comment_text": true}, parts: map[string]bool{KeyWhole: true, KeyBody: true, KeyCommentary: true}},
	"zapohteh/lesson_highlight": {fields: map[string]bool{"note": true}, parts: map[string]bool{KeyWhole: true, KeyQuote: true, KeyCommentary: true}},
	"zapohteh/book_excerpt":     {fields: map[string]bool{"comment_text": true}, parts: map[string]bool{KeyWhole: true, KeyQuote: true, KeyCommentary: true}},
	"bennana/annotation":        {fields: map[string]bool{"note": true}, parts: map[string]bool{KeyWhole: true, KeyQuote: true, KeyCommentary: true}},
	"bennana/passage":           {parts: map[string]bool{KeyWhole: true}},
	"bennana/bible_book":        {parts: map[string]bool{KeyWhole: true}},
	"zapohteh/author":           {parts: map[string]bool{KeyWhole: true}},
	"pineapple/note":            {fields: map[string]bool{"body": true}, parts: map[string]bool{KeyWhole: true, KeyBody: true}},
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
		return validLegacyPassageKey(identity.SourceKey)
	}
	if identity.App == "bennana" && identity.SourceType == "bible_book" {
		return canonicalBooks[identity.SourceKey]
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
// Coordinates are checked against the fixed canonical KJV count reference.
func PassageKey(book string, chapter, verse, endVerse int) (string, error) {
	if !canonicalBooks[book] || chapter <= 0 || verse < 0 || endVerse < 0 || (verse == 0 && endVerse != 0) || (endVerse != 0 && endVerse <= verse) {
		return "", ErrUnavailable
	}
	var count int
	for _, candidate := range BibleBooks {
		if candidate.ID == book && chapter <= len(candidate.Verses) {
			count = candidate.Verses[chapter-1]
			break
		}
	}
	if count == 0 || verse > count || endVerse > count {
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
	return validPassageKeyWithBounds(key, true)
}

// Existing historical passages can contain coordinates that were accepted by
// earlier releases. Preserve their identity but do not offer them as targets.
func validLegacyPassageKey(key string) bool { return validPassageKeyWithBounds(key, false) }

func validPassageKeyWithBounds(key string, bounds bool) bool {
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
	if bounds {
		canonical, err := PassageKey(book, chapter, verse, end)
		return err == nil && canonical == key
	}
	if !canonicalBooks[book] || (verse == 0 && end != 0) || (end != 0 && end <= verse) {
		return false
	}
	return true
}
