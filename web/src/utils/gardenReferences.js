// Garden IDs are decimal strings: converting them to JavaScript numbers loses
// precision for valid BIGINT values. Positions in this module are UTF-16 offsets.
const MAX_ID = "9223372036854775807";
const PARTS = new Set(["whole", "body", "quote", "commentary"]);
const KINDS = new Set(["book", "course", "virtual", "audible", "note", "highlight", "verse"]);
const MAX_QUERY_LENGTH = 200;

export function isGardenId(id) {
  return typeof id === "string" && /^[1-9][0-9]{0,18}$/.test(id) &&
    (id.length < MAX_ID.length || id <= MAX_ID);
}

function escapedAt(text, position) {
  let index = position - 1;
  while (index >= 0 && text[index] === "\\") index--;
  return (position - index - 1) % 2 === 1;
}

// Mirrors graph/mentions.go, but returns browser selection offsets rather than
// UTF-8 byte positions. Never alter or normalize the original text.
export function parseGardenReferences(text) {
  const references = [];
  const marker = /@\[([1-9][0-9]{0,18})\|([a-z]{1,10})\]/g;
  let match;
  while ((match = marker.exec(text)) !== null) {
    if (!escapedAt(text, match.index) && isGardenId(match[1]) && PARTS.has(match[2])) {
      references.push({ id: match[1], part: match[2], start: match.index, end: marker.lastIndex });
    }
  }
  return references;
}

// Native Scripture callouts are not Garden references. While one is open, an
// @ inside it belongs to the callout rather than to this picker.
function insideNativeCallout(text, position) {
  let open = false;
  for (let i = 0; i < position; i++) {
    if (!open && text[i] === "@" && text[i + 1] === "(" && !escapedAt(text, i)) {
      open = true;
      i++;
    } else if (open && text[i] === ")") {
      open = false;
    }
  }
  return open;
}

// Only a collapsed selection can trigger a picker. The result describes the
// exact range to replace if the user explicitly selects a result.
export function gardenTriggerAtCaret(text, start, end = start) {
  if (typeof text !== "string" || !Number.isInteger(start) || start !== end || start <= 0 || start > text.length) return null;
  const at = text.lastIndexOf("@", start - 1);
  if (at < 0 || escapedAt(text, at) || insideNativeCallout(text, at)) return null;
  if (text[at + 1] === "(" || text[at + 1] === "[") return null;
  const previous = at > 0 ? Array.from(text.slice(0, at)).pop() : "";
  if (previous && /[\p{L}\p{N}\p{M}_+.-]/u.test(previous)) return null;
  if (parseGardenReferences(text).some((reference) => at >= reference.start && start <= reference.end)) return null;
  const value = text.slice(at + 1, start);
  if (value.length > MAX_QUERY_LENGTH || /[\r\n@[\]()]/u.test(value)) return null;
  const command = /^([a-z]+)(?:\s+([\s\S]*))?$/iu.exec(value);
  const commandKind = command?.[1].toLowerCase();
  const kind = KINDS.has(commandKind) ? commandKind : "all";
  const query = kind === "all" ? value : command[2] || "";
  return { start: at, end: start, kind, query };
}