// Package garden implements the shared, private reference graph.
package garden

import (
	"strconv"
	"strings"
)

// Target identifies a part of an item in the current owner's graph.
type Target struct {
	ID   int64
	Part string
}

// Occurrence gives the byte range of an active marker in the original text.
type Occurrence struct {
	Target
	Start int
	End   int
}

// Mentions contains distinct targets, in first-occurrence order, and every
// occurrence, in text order. Offsets never refer to a modified copy of text.
type Mentions struct {
	Targets     []Target
	Occurrences []Occurrence
}

// ParseMentions scans for @[<positive int64>|<part>] markers. An odd number of
// immediately preceding backslashes escapes a marker. It never changes text.
func ParseMentions(text string) Mentions {
	var result Mentions
	seen := make(map[Target]struct{})
	backslashes := 0
	for i := 0; i < len(text); {
		if text[i] == '\\' {
			backslashes++
			i++
			continue
		}
		escaped := backslashes%2 != 0
		backslashes = 0
		if text[i] != '@' || escaped || i+2 >= len(text) || text[i+1] != '[' {
			i++
			continue
		}
		start := i
		j := i + 2
		if text[j] < '1' || text[j] > '9' {
			i++
			continue
		}
		for j < len(text) && text[j] >= '0' && text[j] <= '9' && j-(i+2) < 20 {
			j++
		}
		if j >= len(text) || text[j] != '|' {
			i++
			continue
		}
		id, err := strconv.ParseInt(text[i+2:j], 10, 64)
		if err != nil || id <= 0 {
			i++
			continue
		}
		j++
		partStart := j
		for j < len(text) && text[j] >= 'a' && text[j] <= 'z' && j-partStart < len("commentary") {
			j++
		}
		if j >= len(text) || text[j] != ']' {
			i++
			continue
		}
		part := text[partStart:j]
		switch part {
		case "whole", "body", "quote", "commentary":
		default:
			i++
			continue
		}
		target := Target{ID: id, Part: part}
		result.Occurrences = append(result.Occurrences, Occurrence{Target: target, Start: start, End: j + 1})
		if _, ok := seen[target]; !ok {
			seen[target] = struct{}{}
			result.Targets = append(result.Targets, target)
		}
		i = j + 1
	}
	return result
}

// RedactMentions removes graph IDs and part names from active markers at an
// outbound privacy boundary. Escaped and malformed text is left unchanged.
func RedactMentions(text string) string {
	occurrences := ParseMentions(text).Occurrences
	if len(occurrences) == 0 {
		return text
	}
	var output strings.Builder
	last := 0
	for _, occurrence := range occurrences {
		output.WriteString(text[last:occurrence.Start])
		output.WriteString("[reference]")
		last = occurrence.End
	}
	output.WriteString(text[last:])
	return output.String()
}
