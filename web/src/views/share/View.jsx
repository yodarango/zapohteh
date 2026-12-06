/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { marked } from "marked";
import { Button, Loading, Modal, Thumbnail } from "@ds";
import { API_BASE, API_GET_SHARED_LESSON, lessonPath } from "@constants";
import { authHeaders } from "@utils";
import { avatars } from "@images";
import { useAppContext } from "@views/context/appContextProvider";
import { LoginForm } from "../auth/components/LoginForm/LoginForm";
import { SignupForm } from "../auth/components/SignupForm/SignupForm";
import { CollaborateModal } from "../learn/CollaborateModal";
import { findHighlightMatches } from "../learn/highlightMatches";
import logo from "../../../public/logo.webp";
import "./share.css";

// Build the outline from the rendered document, so Setext headings, inline
// formatting, repeated titles and headings inside imported lessons all work.
function renderLesson(lesson) {
  const doc = new DOMParser().parseFromString(marked.parse(lesson?.content || "", { async: false }), "text/html");
  if (lesson?.bibliography) {
    const section = doc.createElement("section");
    section.innerHTML = `<h2>Bibliography</h2>${marked.parse(lesson.bibliography, { async: false })}`;
    doc.body.appendChild(section);
  }
  const headings = [...doc.body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((heading, index) => {
    const id = `shared-heading-${index + 1}`;
    heading.id = id;
    return { id, title: heading.textContent.trim() || "Untitled", level: Number(heading.tagName.slice(1)) };
  });
  const groups = new Map();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let chapter = "";
  let nextTitle = 0;
  let node;
  while ((node = walker.nextNode())) {
    const heading = node.parentElement?.closest("h1,h2,h3,h4,h5,h6");
    if (heading && !heading.dataset.sharedVisited) {
      heading.dataset.sharedVisited = "true";
      const title = heading.textContent.trim();
      if (lesson?.imported && Array.isArray(lesson.chapters)) {
        if (title === lesson.chapters[nextTitle]) { chapter = title; nextTitle++; }
      } else if (heading.tagName === "H2") chapter = title;
    }
    if (heading || node.parentElement?.closest("script,style")) continue;
    if (!groups.has(chapter)) groups.set(chapter, { text: "", nodes: [], previousBlock: null });
    const group = groups.get(chapter);
    const block = node.parentElement?.closest("p,li,blockquote,pre,td,th");
    if (group.previousBlock && block !== group.previousBlock) group.text += "\n";
    const start = group.text.length;
    group.text += node.textContent;
    group.nodes.push({ node, start, end: group.text.length });
    group.previousBlock = block;
  }
  doc.body.querySelectorAll("[data-shared-visited]").forEach((heading) => heading.removeAttribute("data-shared-visited"));
  // Work backwards so splitting text nodes does not invalidate later offsets.
  const pieces = [];
  (lesson?.highlights || []).forEach((highlight) => {
    const group = groups.get(highlight.chapter || "");
    if (!group || !highlight.text) return;
    findHighlightMatches(group.text, highlight.text).flat().forEach(({ start, end }) => {
      group.nodes.forEach((entry) => {
        if (entry.start < end && entry.end > start) pieces.push({ ...entry, start: Math.max(start, entry.start) - entry.start, end: Math.min(end, entry.end) - entry.start, highlight });
      });
    });
  });
  pieces.reverse().forEach(({ node: textNode, start, end, highlight }) => {
    if (!textNode.parentNode || end > textNode.length) return;
    textNode.splitText(end);
    const selected = textNode.splitText(start);
    const mark = doc.createElement("mark");
    mark.className = "highlight rounded-md px-1 py-0.5 box-decoration-clone font-normal";
    mark.style.backgroundColor = highlight.color || "#ffeb3b";
    if (highlight.note) mark.title = highlight.note;
    selected.replaceWith(mark);
    mark.appendChild(selected);
  });
  return { html: doc.body.innerHTML, headings };
}

function outlineTree(headings) {
  const roots = [];
  const stack = [];
  headings.forEach((heading, index) => {
    const item = { ...heading, index, children: [] };
    while (stack.length && stack[stack.length - 1].level >= item.level) stack.pop();
    (stack.length ? stack[stack.length - 1].children : roots).push(item);
    stack.push(item);
  });
  return roots;
}

function OutlineItems({ items, open, onSelect }) {
  return items.map((heading) => <li key={heading.id}>
    <a href={`#${heading.id}`} onClick={(event) => onSelect(event, heading.id)} title={heading.title} aria-label={`${heading.index + 1}. ${heading.title}`} className='share-heading-link'>
      <span className='share-heading-number'>{heading.index + 1}</span>{open && <span className='min-w-0 truncate'>{heading.title}</span>}
    </a>
    {open && heading.children.length > 0 && <ol className='share-outline-children'><OutlineItems items={heading.children} open={open} onSelect={onSelect} /></ol>}
  </li>);
}

function NoteCard({ note }) {
  const avatar = avatars.find((item) => item.pathName === note.authorAvatar);
  return (
    <article className='rounded-xl border border-dr-border bg-dr-surface p-3 shadow-sm'>
      <div className='mb-2 flex min-w-0 items-center gap-2'>
        <div className='flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light text-xs font-semibold text-dr-accent'>
          {avatar?.image ? <img src={avatar.image} alt='' className='h-full w-full object-cover' /> : (note.author || "?").charAt(0).toUpperCase()}
        </div>
        <span className='min-w-0 truncate text-xs font-semibold text-dr-text'>@{note.author || "Unknown"}</span>
        {note.updatedAt && <time className='ml-auto shrink-0 text-xs text-dr-text-muted' dateTime={note.updatedAt}>{new Date(note.updatedAt).toLocaleDateString()}</time>}
      </div>
      {note.chapter && <p className='mb-1 text-xs text-dr-text-muted'>{note.chapter}</p>}
      {note.text && <blockquote className='mb-2 border-l-2 border-dr-accent pl-2 text-xs italic text-dr-text-muted'>{note.text}</blockquote>}
      <div className='research-content text-sm text-dr-text' dangerouslySetInnerHTML={{ __html: marked.parse(note.body || "", { async: false }) }} />
    </article>
  );
}

export const ShareView = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const { state, showToast } = useAppContext();
  const [lesson, setLesson] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notesOpen, setNotesOpen] = useState(() => window.matchMedia("(min-width: 1000px)").matches);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [collaboratorsOpen, setCollaboratorsOpen] = useState(false);
  const contentRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setLesson(null);
    fetch(`${API_GET_SHARED_LESSON}/${encodeURIComponent(token)}`, { headers: authHeaders(null), signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success || !result.data) throw new Error(String(result.error || "This share link is invalid or has been disabled."));
        setLesson(result.data);
      })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message || "Could not load this shared lesson."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, state.isAuthenticated]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1000px)");
    const change = (event) => { setNotesOpen(event.matches); setOutlineOpen(false); };
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => { if (state.isAuthenticated) setAuthOpen(false); }, [state.isAuthenticated]);

  const rendered = useMemo(() => renderLesson(lesson), [lesson]);
  const tree = useMemo(() => outlineTree(rendered.headings), [rendered.headings]);
  const notes = useMemo(() => [
    ...(lesson?.notes || []).filter((note) => (note.body || "").trim()),
    ...(lesson?.highlights || []).filter((highlight) => (highlight.note || "").trim()).map((highlight) => ({
      author: lesson.owner, body: highlight.note, text: highlight.text, chapter: highlight.chapter,
    })),
  ], [lesson]);

  const openHeading = (event, id) => {
    event.preventDefault();
    contentRef.current?.querySelector(`#${id}`)?.scrollIntoView({ block: "start" });
    if (window.matchMedia("(max-width: 999px)").matches) setOutlineOpen(false);
  };

  const collaborate = () => {
    if (!state.isAuthenticated) setAuthOpen(true);
    else if (lesson.access === "owner") setCollaboratorsOpen(true);
    else if (lesson.access === "collaborator") navigate(lessonPath(lesson.title, lesson.source));
    else setPermissionsOpen(true);
  };

  const download = () => {
    const win = window.open("", "_blank");
    if (!win) { showToast({ type: "danger", message: "Allow pop-ups to download this lesson." }); return; }
    const doc = win.document;
    doc.title = lesson.title;
    const style = doc.createElement("style");
    style.textContent = "body{font:16px/1.7 system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:1rem;color:#1d2333} img{max-width:100%;height:auto} pre{white-space:pre-wrap} table{border-collapse:collapse} td,th{border:1px solid #ccc;padding:.4rem} blockquote{border-left:3px solid #ccc;padding-left:1rem}";
    doc.head.appendChild(style);
    if (lesson.coverImagePath) {
      const image = doc.createElement("img");
      image.src = new URL(lesson.coverImagePath, API_BASE.startsWith("http") ? new URL(API_BASE).origin : window.location.origin).href;
      image.alt = lesson.title;
      doc.body.appendChild(image);
    }
    const body = doc.createElement("div");
    body.innerHTML = rendered.html;
    body.querySelectorAll('img[src^="/data/"]').forEach((image) => { image.src = new URL(image.getAttribute("src"), API_BASE.startsWith("http") ? new URL(API_BASE).origin : window.location.origin).href; });
    doc.body.appendChild(body);
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 500);
  };

  return (
    <div className='share-view bg-dr-bg text-dr-text'>
      <header className='share-header border-b border-dr-border bg-dr-surface'>
        <div className='flex min-w-0 items-center gap-2'><img src={logo} alt='' className='h-8 w-8 rounded-lg object-contain' /><span className='font-bold'>Zapohteh</span></div>
        {lesson && <div className='flex min-w-0 items-center gap-2 sm:gap-4'>
          <span className='truncate text-sm text-dr-text-muted' title={lesson.owner}>@{lesson.owner}</span>
          <button type='button' onClick={download} className='share-icon-button' aria-label='Download lesson as PDF' title='Download lesson as PDF'><ion-icon name='download-outline' /></button>
          <button type='button' onClick={collaborate} className='flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-dr-accent hover:bg-dr-surface-light'><ion-icon name='create-outline' className='text-xl' /><span>Collaborate</span></button>
        </div>}
      </header>
      {loading ? <div className='flex justify-center py-20'><Loading size={40} /></div> : error ? <div role='alert' className='m-6 rounded-xl border border-dr-border bg-dr-surface p-6'>{error}</div> : lesson && (
        <div className='share-grid'>
          <aside className={`share-notes ${notesOpen ? "is-open" : "is-closed"}`} aria-label='Lesson notes'>
            <div className='share-panel-header'>
              {notesOpen && <h2 className='text-sm font-semibold'>Notes</h2>}
              <button type='button' className='share-icon-button' onClick={() => setNotesOpen(!notesOpen)} aria-expanded={notesOpen} aria-controls='shared-notes-list' aria-label={notesOpen ? "Close notes" : "Open notes"} title={notesOpen ? "Close notes" : "Open notes"}><ion-icon name={notesOpen ? "close-outline" : "chatbox-ellipses-outline"} /></button>
            </div>
            {notesOpen && <div id='shared-notes-list' className='share-panel-scroll space-y-3'>{notes.length ? notes.map((note, index) => <NoteCard key={`${note.author}-${index}`} note={note} />) : <p className='py-6 text-center text-sm text-dr-text-muted'>No notes yet.</p>}</div>}
          </aside>
          <main ref={contentRef} className='share-reader'>
            <div className='share-reader-content'>
              {lesson.coverImagePath && <Thumbnail src={lesson.coverImagePath} alt={lesson.title} className='mb-6 h-48 w-full rounded-2xl' />}
              <div className='research-content' dangerouslySetInnerHTML={{ __html: rendered.html }} />
            </div>
          </main>
          <nav className={`share-outline ${outlineOpen ? "is-open" : "is-closed"}`} aria-label='Lesson headings'>
            <div className='share-panel-header'>
              {outlineOpen && <h2 className='text-sm font-semibold'>Contents</h2>}
              <button type='button' className='share-icon-button' onClick={() => setOutlineOpen(!outlineOpen)} aria-expanded={outlineOpen} aria-controls='shared-outline-list' aria-label={outlineOpen ? "Close contents" : "Open contents"} title={outlineOpen ? "Close contents" : "Open contents"}><ion-icon name={outlineOpen ? "close-outline" : "list-outline"} /></button>
            </div>
            <ol id='shared-outline-list' className='share-panel-scroll'>
              <OutlineItems items={outlineOpen ? tree : rendered.headings.map((heading, index) => ({ ...heading, index, children: [] }))} open={outlineOpen} onSelect={openHeading} />
            </ol>
          </nav>
        </div>
      )}
      <Modal open={authOpen} onClose={() => setAuthOpen(false)} title={authMode === "login" ? "Sign In" : "Create Account"}>
        <div className='flex flex-col gap-4'><p className='text-sm text-dr-text-muted'>Sign in to collaborate on this lesson. The owner must invite you first.</p>{authMode === "login" ? <LoginForm /> : <SignupForm />}<Button secondary onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}>{authMode === "login" ? "Sign Up Instead" : "Sign In Instead"}</Button></div>
      </Modal>
      <Modal open={permissionsOpen} onClose={() => setPermissionsOpen(false)} title='Collaboration access'>
        <p className='text-sm text-dr-text'>Ask @{lesson?.owner} to invite you as a collaborator, then accept the invitation to edit this lesson.</p>
      </Modal>
      {lesson?.access === "owner" && <CollaborateModal open={collaboratorsOpen} onClose={() => setCollaboratorsOpen(false)} topic={lesson.title} />}
    </div>
  );
};