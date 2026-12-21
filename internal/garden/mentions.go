// Package garden implements the shared, private reference graph.
package garden

import (
	"strconv"
	"strings"
)

// Target identifies a part of an item in the current owner's graph.
type Target struct {
	ID   int64
	Part KeyID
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

// ParseMentions scans for @[<neuron ID>|<key ID>] markers. Both IDs are
// canonical positive int64 decimals. An odd backslash run escapes a marker.
func ParseMentions(text string) Mentions { return parseMentions(text, false) }

// ParseLegacyMentions is for pre-cutover inspection only; it recognizes the old
// label-based grammar and must not be used to create new links.
func ParseLegacyMentions(text string) Mentions { return parseMentions(text, true) }

func parseMentions(text string, legacy bool) Mentions {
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
		if legacy {
			for j < len(text) && text[j] >= 'a' && text[j] <= 'z' && j-partStart < len("commentary") {
				j++
			}
		} else {
			if j >= len(text) || text[j] < '1' || text[j] > '9' {
				i++
				continue
			}
			for j < len(text) && text[j] >= '0' && text[j] <= '9' && j-partStart < 20 {
				j++
			}
		}
		if j >= len(text) || text[j] != ']' {
			i++
			continue
		}
		part := text[partStart:j]
		if legacy {
			switch part {
			case "whole", "body", "quote", "commentary":
			default:
				i++
				continue
			}
		} else if key, err := strconv.ParseInt(part, 10, 64); err != nil || key <= 0 || strconv.FormatInt(key, 10) != part {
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

// NumericResetResult describes a text-only preview for the link-reset
// transition. It never updates native content or graph edges. A caller applying
// it must freeze writers, back up data, and reconcile edges transactionally.
type NumericResetResult struct {
	Text           string
	RemovedLegacy  int
	EscapedNumeric int
}

// PrepareNumericMarkerReset removes active legacy Garden markers and escapes
// numeric-marker-shaped literal text before a numeric parser is enabled.
// Escaped legacy markers and all surrounding text are preserved. The numeric
// scan runs after legacy removal because removing a marker can bring a literal
// marker next to an existing backslash run and change its escape status.
func PrepareNumericMarkerReset(text string) NumericResetResult {
	// Preserve escape status for literal legacy markers when removing a nearby
	// active marker would otherwise merge two backslash runs.
	escapedLegacy := map[int]bool{}
	for _, occurrence := range parseMentionsIgnoringEscapes(text, true) {
		backslashes := 0
		for i := occurrence.Start - 1; i >= 0 && text[i] == '\\'; i-- {
			backslashes++
		}
		if backslashes%2 == 1 {
			escapedLegacy[occurrence.Start] = true
		}
	}
	legacy := ParseLegacyMentions(text).Occurrences
	var stripped strings.Builder
	last := 0
	for _, occurrence := range legacy {
		writeLegacyLiteral(&stripped, text, last, occurrence.Start, escapedLegacy)
		last = occurrence.End
	}
	writeLegacyLiteral(&stripped, text, last, len(text), escapedLegacy)
	value := stripped.String()
	var output strings.Builder
	backslashes := 0
	escaped := 0
	for i := 0; i < len(value); {
		if value[i] == '\\' {
			backslashes++
			output.WriteByte(value[i])
			i++
			continue
		}
		if value[i] == '@' && backslashes%2 == 0 && numericMarkerEnd(value, i) > i {
			output.WriteByte('\\')
			escaped++
		}
		backslashes = 0
		output.WriteByte(value[i])
		i++
	}
	return NumericResetResult{Text: output.String(), RemovedLegacy: len(legacy), EscapedNumeric: escaped}
}

// parseMentionsIgnoringEscapes locates syntactically valid markers for the
// transition scanner without changing their offsets in the original text.
func parseMentionsIgnoringEscapes(text string, legacy bool) []Occurrence {
	var result []Occurrence
	for i := 0; i < len(text); i++ {
		if text[i] != '@' || i+2 >= len(text) || text[i+1] != '[' {
			continue
		}
		end := strings.IndexByte(text[i+2:min(len(text), i+67)], ']')
		if end < 0 || end > 64 {
			continue
		}
		end += i + 3
		parsed := parseMentions(text[i:end], legacy)
		if len(parsed.Occurrences) > 0 && parsed.Occurrences[0].Start == 0 {
			occ := parsed.Occurrences[0]
			occ.Start = i
			occ.End += i
			result = append(result, occ)
			i = occ.End - 1
		}
	}
	return result
}

func writeLegacyLiteral(out *strings.Builder, text string, start, end int, escaped map[int]bool) {
	for i := start; i < end; i++ {
		if escaped[i] {
			value := out.String()
			slashes := 0
			for j := len(value) - 1; j >= 0 && value[j] == '\\'; j-- {
				slashes++
			}
			if slashes%2 == 0 {
				out.WriteByte('\\')
			}
		}
		out.WriteByte(text[i])
	}
}

// numericMarkerEnd recognizes the new grammar without accepting padded,
// overflowing or nonpositive IDs. It returns start when no marker is present.
func numericMarkerEnd(text string, start int) int {
	if start+2 >= len(text) || text[start] != '@' || text[start+1] != '[' {
		return start
	}
	readID := func(pos int) int {
		if pos >= len(text) || text[pos] < '1' || text[pos] > '9' {
			return -1
		}
		end := pos + 1
		for end < len(text) && text[end] >= '0' && text[end] <= '9' {
			end++
		}
		if _, err := strconv.ParseInt(text[pos:end], 10, 64); err != nil {
			return -1
		}
		return end
	}
	end := readID(start + 2)
	if end < 0 || end >= len(text) || text[end] != '|' {
		return start
	}
	end = readID(end + 1)
	if end < 0 || end >= len(text) || text[end] != ']' {
		return start
	}
	return end + 1
}
