/* *************************************************************************************************
 * Splits assembled research markdown into an intro section (everything before the first chapter,
 * e.g. the "# Title" heading) and a list of chapters.
 *
 * For generated lessons a chapter starts at every level-2 heading ("## Chapter title").
 * Imported lessons preserve the heading structure of their source and pass their declared
 * chapter titles: a heading of any level then starts a chapter only when it matches the next
 * declared title, and every other heading stays in the flow and renders in place instead of
 * becoming a chapter of its own.
 *
 * The heading itself is dropped from the body because the view renders the title separately
 * so it can sit next to the action button.
 * *************************************************************************************************
 */
/* *************************************************************************************************
 * Splits AI course markdown into an intro section (everything before the first
 * level-two heading) and a list of chapters. Every "## Chapter title" heading
 * starts a new chapter; the heading itself is dropped from the body because the
 * view renders the title separately next to the chapter action button.
 * *************************************************************************************************
 */
export function splitChapters(markdown) {
  const lines = (markdown || "").split("\n");
  const intro = [];
  const chapters = [];
  let current = null;

  for (const line of lines) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) {
      if (current) chapters.push(current);
      current = { title: heading[1].trim(), body: "" };
      continue;
    }

    if (current) {
      current.body += line + "\n";
    } else {
      intro.push(line);
    }
  }

  if (current) chapters.push(current);

  return {
    intro: intro.join("\n").trim(),
    chapters: chapters.map((c) => ({ title: c.title, body: c.body.trim() })),
  };
}
