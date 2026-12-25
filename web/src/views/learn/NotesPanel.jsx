/* eslint-disable react/prop-types */
import { useState, useEffect, useMemo, useRef } from 'react';
import {
  API_GET_NOTES,
  API_POST_NOTES,
  API_PUT_NOTES,
  API_DELETE_NOTES,
  API_GET_HIGHLIGHTS,
  API_GET_COURSE_HIGHLIGHTS,
  API_LIBRARY,
  API_AUDIBLES,
  API_NOTES_CORRECT,
} from '@constants';
import { GardenNoteInput } from '../../components/GardenNoteInput';
import { GardenText } from '../../components/GardenText';
import { GardenBacklinks } from '../../components/GardenBacklinks';
import { NotePhotoButton } from '../../components/NotePhotoButton';
import { Tabs, TabItem } from '@ds';
import { authHeaders } from '@utils';
import { noteColorStyle } from '../../utils/noteColor';
import { lineDiff, trimBlankEdges } from '../../utils/lineDiff';
import { useAppContext } from '@views/context/appContextProvider';
import { avatars } from '@images';

const DEBOUNCE_MS = 3000;

export const NotesPanel = ({ topic, bookId, audibleId, searchNoteId }) => {
  const { showToast, state } = useAppContext();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [highlights, setHighlights] = useState([]);
  const [passages, setPassages] = useState([]);
  const [passagesLoading, setPassagesLoading] = useState(false);
  const [passagesError, setPassagesError] = useState('');
  const [passagesVersion, setPassagesVersion] = useState(0);
  const [filter, setFilter] = useState(0);
  const [choosingColor, setChoosingColor] = useState(false);
  const [newColor, setNewColor] = useState('');
  const [newPrivate, setNewPrivate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [corrections, setCorrections] = useState({});
  const [correctingIds, setCorrectingIds] = useState(new Set());
  const [correctingAll, setCorrectingAll] = useState(false);
  const notesRef = useRef(null);
  const savesRef = useRef(new Map());
  const creationsRef = useRef(new Map());
  const confirmedRef = useRef(new Map());
  const currentNotes = useRef(notes);
  currentNotes.current = notes;
  const kind = bookId ? 'book' : audibleId ? 'audible' : 'course';
  const notesURL = bookId
    ? `${API_LIBRARY}/books/${encodeURIComponent(bookId)}/notes`
    : audibleId
      ? `${API_AUDIBLES}/${encodeURIComponent(audibleId)}/notes`
      : API_GET_NOTES;
  const collectionURL = bookId || audibleId ? notesURL : `${API_GET_NOTES}?course=${encodeURIComponent(topic)}`;

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(API_GET_HIGHLIGHTS, { headers: authHeaders(), signal: controller.signal });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.error || result.errors || 'Failed to load highlight colors');
        setHighlights(Array.isArray(result.data) ? result.data : []);
      } catch (err) {
        if (err.name !== 'AbortError') showToast({ type: 'danger', message: err.message || 'Failed to load highlight colors' });
      }
    })();
    return () => controller.abort();
  }, [showToast]);

  useEffect(() => {
    if (searchNoteId) setFilter(0);
  }, [searchNoteId]);

  useEffect(() => {
    if (!searchNoteId || loading || (!bookId && filter === 2)) return;
    const target = [...(notesRef.current?.querySelectorAll('[data-note-id]') || [])].find((item) => item.dataset.noteId === String(searchNoteId));
    target?.scrollIntoView({ block: 'center' });
  }, [bookId, filter, loading, searchNoteId]);

  useEffect(() => {
    if (bookId || audibleId || !topic) return;
    const refresh = (event) => {
      if (event.detail?.topic === topic) setPassagesVersion((version) => version + 1);
    };
    window.addEventListener('course-highlights-saved', refresh);
    return () => window.removeEventListener('course-highlights-saved', refresh);
  }, [bookId, audibleId, topic]);

  useEffect(() => {
    if (bookId || audibleId || !topic) return;
    const controller = new AbortController();
    setPassagesLoading(true);
    setPassagesError('');
    (async () => {
      try {
        const res = await fetch(`${API_GET_COURSE_HIGHLIGHTS}?topic=${encodeURIComponent(topic)}`, { headers: authHeaders(), signal: controller.signal });
        const result = await res.json();
        if (!res.ok || !result.success || result.error || result.errors || !Array.isArray(result.data?.highlights)) {
          throw new Error(result.error || result.errors || 'Failed to load highlights');
        }
        if (!controller.signal.aborted) setPassages(result.data.highlights);
      } catch (err) {
        if (!controller.signal.aborted) setPassagesError(err.message || 'Failed to load highlights');
      } finally {
        if (!controller.signal.aborted) setPassagesLoading(false);
      }
    })();
    return () => controller.abort();
  }, [bookId, audibleId, topic, passagesVersion]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(
          collectionURL,
          { headers: authHeaders() },
        );
        const result = await res.json();
        if (!res.ok || !result.success || result.error || result.errors) {
          throw new Error(result.error || result.errors || 'Failed to load notes');
        }
        if (!cancelled) {
          const loaded = Array.isArray(result.data) ? result.data : [];
          confirmedRef.current = new Map(loaded.map((note) => [note.id, note]));
          setNotes(loaded);
        }
      } catch (err) {
        if (!cancelled) {
          showToast({
            type: 'danger',
            message: err.message || 'Failed to load notes',
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [collectionURL, showToast]);

  const createNote = async (body = '') => {
    if (creating || loading) return;
    setCreating(true);
    const newNote = { body, color: newColor, comment: '', isPrivate: newPrivate };
    const temporaryId = `pending-${Date.now()}-${Math.random()}`;
    const now = new Date().toISOString();
    confirmedRef.current.set(temporaryId, newNote);
    setNotes((prev) => [{ ...newNote, id: temporaryId, clientKey: temporaryId, userId: state.user?.id, authorUsername: state.user?.username || '', authorAvatar: state.user?.avatar || '', createdAt: now, updatedAt: now }, ...prev]);
    setChoosingColor(false);
    setNewColor('');
    setNewPrivate(false);
    let resolveCreation;
    const creation = new Promise((resolve) => { resolveCreation = resolve; });
    creationsRef.current.set(temporaryId, creation);
    try {
      const res = await fetch(
        bookId || audibleId ? notesURL : `${API_POST_NOTES}?course=${encodeURIComponent(topic)}`,
        {
          method: 'POST',
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify(newNote),
        },
      );
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(
          result.error || result.errors || 'Failed to create note',
        );
      }
      if (!result.data) {
        throw new Error('Failed to create note');
      }
      // the create response carries no author join, so augment it with the
      // current user so the header renders without a refetch
      const created = {
        ...result.data,
        createdAt: result.data.createdAt?.startsWith('0001-') ? new Date().toISOString() : result.data.createdAt,
        updatedAt: result.data.updatedAt?.startsWith('0001-') ? new Date().toISOString() : result.data.updatedAt,
        authorUsername: state.user?.username || '',
        authorAvatar: state.user?.avatar || '',
      };
      setNotes((prev) => prev.map((note) => note.id === temporaryId ? { ...created, body: note.body, comment: note.comment, color: note.color, isPrivate: newNote.isPrivate, clientKey: temporaryId } : note));
      confirmedRef.current.set(created.id, newNote);
      resolveCreation(created.id);
      showToast({ type: 'success', message: 'Note added' });
    } catch (err) {
      setNotes((prev) => prev.filter((note) => note.id !== temporaryId));
      resolveCreation(null);
      showToast({
        type: 'danger',
        message: err.message || 'Failed to create note',
      });
    } finally { setCreating(false); }
  };

  const updateNote = (id, changes) => {
    const key = currentNotes.current.find((note) => note.id === id || note.clientKey === id)?.clientKey || id;
    setNotes((prev) => prev.map((note) => note.id === id || note.clientKey === id ? { ...note, ...changes } : note));
    const previous = savesRef.current.get(key) || Promise.resolve();
    const request = previous.then(async () => {
      try {
        const resolvedId = creationsRef.current.has(key) ? await creationsRef.current.get(key) : id;
        if (!resolvedId) return false;
        const res = await fetch(`${bookId || audibleId ? notesURL : API_PUT_NOTES}/${resolvedId}`, {
          method: 'PUT',
          headers: { ...authHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify(changes),
        });
        const result = await res.json();
        if (!res.ok || !result.success || result.error || result.errors) {
          throw new Error(result.error || result.errors || 'Failed to save note');
        }
        const confirmed = { ...confirmedRef.current.get(resolvedId), ...changes };
        confirmedRef.current.set(resolvedId, confirmed);
        confirmedRef.current.set(id, confirmed);
        confirmedRef.current.set(key, confirmed);
        return true;
      } catch (err) {
        const before = confirmedRef.current.get(key) || {};
        setNotes((prev) => prev.map((note) => {
          if (note.id !== id && note.clientKey !== key) return note;
          const restored = { ...note };
          for (const key of Object.keys(changes)) if (restored[key] === changes[key]) restored[key] = before[key] ?? '';
          restored.rollback = { body: restored.body, comment: restored.comment };
          return restored;
        }));
        showToast({
          type: 'danger',
          message: err.message || 'Failed to save note',
        });
        return false;
      }
    });
    savesRef.current.set(key, request);
    request.finally(() => { if (savesRef.current.get(key) === request) savesRef.current.delete(key); });
    return request;
  };

  const storeCorrections = (result) => {
    const next = {};
    for (const correction of Array.isArray(result) ? result : []) {
      if (!correction || !/^[1-9][0-9]*$/.test(String(correction.id))) continue;
      next[correction.id] = {
        correctedBody: correction.correctedBody || '',
        edits: Array.isArray(correction.edits) ? correction.edits : [],
        segments: trimBlankEdges(lineDiff(
          currentNotes.current.find((note) => note.id === correction.id || note.clientKey === correction.id)?.body || '',
          correction.correctedBody || '',
        )),
      };
    }
    setCorrections((current) => ({ ...current, ...next }));
  };

  const requestCorrection = async (ids) => {
    const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => /^[1-9][0-9]*$/.test(String(id)));
    if (!list.length) return;
    if (list.length === 1) {
      setCorrectingIds((current) => new Set(current).add(list[0]));
    } else {
      setCorrectingAll(true);
      setCorrectingIds(new Set(list));
    }
    try {
      const res = await fetch(API_NOTES_CORRECT, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, noteIds: list }),
      });
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(result.error || result.errors || 'Could not correct notes');
      }
      storeCorrections(result.data);
    } catch (err) {
      showToast({ type: 'danger', message: err.message || 'Could not correct notes' });
    } finally {
      setCorrectingIds(new Set());
      setCorrectingAll(false);
    }
  };

  const applyCorrection = (id, correctedBody) => {
    updateNote(id, { body: correctedBody });
    setCorrections((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    showToast({ type: 'success', message: 'Correction applied' });
  };

  const dismissCorrection = (id) => {
    setCorrections((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const deleteNote = async (id) => {
    const snapshot = currentNotes.current.find((note) => note.id === id);
    const index = currentNotes.current.findIndex((note) => note.id === id);
    const key = snapshot?.clientKey || id;
    setNotes((prev) => prev.filter((note) => note.id !== id));
    let resolvedId = id;
    try {
      await savesRef.current.get(key);
      resolvedId = creationsRef.current.has(key) ? await creationsRef.current.get(key) : id;
      if (!resolvedId) return true;
      const res = await fetch(`${bookId || audibleId ? notesURL : API_DELETE_NOTES}/${resolvedId}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(
          result.error || result.errors || 'Failed to delete note',
        );
      }
      showToast({ type: 'success', message: 'Note deleted' });
      return true;
    } catch (err) {
      if (snapshot) setNotes((prev) => { const next = [...prev]; next.splice(Math.max(0, index), 0, { ...snapshot, id: resolvedId || id }); return next; });
      showToast({
        type: 'danger',
        message: err.message || 'Failed to delete note',
      });
      return false;
    }
  };

  return (
    <div className='flex flex-col gap-3 px-1 pb-4 pt-2'>
      {!bookId && !audibleId && <Tabs aria-label='Filter notes and highlights' activeIndex={filter} onChange={setFilter} compact>
        <TabItem>All</TabItem><TabItem>Notes</TabItem><TabItem>Highlights</TabItem>
      </Tabs>}
      <div className={!bookId && !audibleId && filter === 2 ? 'hidden' : 'flex flex-col gap-3'}>
      <div className='flex w-full items-center justify-between gap-2'>
        {notes.some((note) => /^[1-9][0-9]*$/.test(String(note.id)) && note.body?.trim()) && (
          <button
            type='button'
            onClick={() => requestCorrection(notes.filter((note) => /^[1-9][0-9]*$/.test(String(note.id)) && note.body?.trim()).map((note) => note.id))}
            disabled={correctingAll || loading}
            className='flex items-center gap-2 text-sm font-medium text-dr-accent disabled:opacity-50'
          >
            <ion-icon name='sparkles-outline' className='text-lg'></ion-icon>
            {correctingAll ? 'Correcting…' : 'Correct all'}
          </button>
        )}
        <div className='ml-auto flex items-center justify-end gap-2'>
          <NotePhotoButton
            onText={(text) => createNote(text)}
            disabled={creating || loading}
            className='flex items-center gap-2 text-sm font-medium text-dr-accent disabled:opacity-50'
            title='Add note from photo'
            label='Photo'
            queueKey={`note-photo-${bookId || audibleId || topic || "course"}`}
          />
          <button
            type='button'
            onClick={() => setChoosingColor((value) => !value)}
            disabled={loading}
            className='flex items-center justify-end gap-2 text-sm font-medium text-dr-accent disabled:opacity-50'
          >
            <ion-icon name='add-outline' className='text-lg'></ion-icon>
            Add note
          </button>
        </div>
      </div>

      {choosingColor && <div className='space-y-3 rounded-xl border border-dr-border bg-dr-surface p-3'>
        <p className='text-sm font-semibold'>Choose a note color</p>
        <div className='flex items-center justify-between gap-3'>
          <ColorPicker highlights={highlights} value={newColor} onChange={setNewColor} />
          <button
            type='button'
            onClick={() => setNewPrivate((value) => !value)}
            aria-label={newPrivate ? 'Make note public' : 'Make note private'}
            aria-pressed={newPrivate}
            title={newPrivate ? 'Private' : 'Public'}
            className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dr-border text-dr-accent'
          >
            <ion-icon name={newPrivate ? 'lock-closed-outline' : 'lock-open-outline'} className='text-lg' />
          </button>
        </div>
        {!highlights.length && <p className='text-xs text-dr-text-muted'>Create colors on the Highlights page, or use the default.</p>}
        <div className='flex justify-end gap-3 text-sm'>
          <button type='button' onClick={() => { setChoosingColor(false); setNewPrivate(false); }} disabled={creating}>Cancel</button>
          <button type='button' onClick={() => createNote()} disabled={creating || loading} className='font-semibold text-dr-accent disabled:opacity-50'>{creating ? 'Adding…' : 'Add note'}</button>
        </div>
      </div>}

      {loading && notes.length === 0 && (
        <p className='text-center text-xs text-dr-text-muted'>
          Loading notes...
        </p>
      )}

      <div ref={notesRef} className='flex flex-col gap-3'>
        {notes.map((note) => (
          <NoteCard
            key={note.clientKey || note.id}
            note={note}
            selected={String(note.id) === String(searchNoteId)}
            currentUserId={state.user?.id}
            bookId={bookId}
            highlights={highlights}
            onDraft={(id, changes) => setNotes((prev) => prev.map((item) => item.id === id || item.clientKey === id ? { ...item, ...changes } : item))}
            onUpdate={updateNote}
            onDelete={deleteNote}
            correction={corrections[note.id] || corrections[note.clientKey]}
            correcting={correctingIds.has(note.id) || correctingIds.has(note.clientKey)}
            onCorrect={() => requestCorrection([note.id])}
            onApplyCorrection={(id, body) => applyCorrection(id, body)}
            onDismissCorrection={dismissCorrection}
          />
        ))}
      </div>
      </div>
      {!bookId && !audibleId && filter !== 1 && <div className='flex flex-col gap-3'>
        {passagesLoading && passages.length === 0 && <p role='status' className='text-center text-xs text-dr-text-muted'>Loading highlights...</p>}
        {passagesError && <div role='alert' className='text-sm text-dr-danger'>
          <p>Could not load highlights: {passagesError}</p>
          <button type='button' onClick={() => setPassagesVersion((version) => version + 1)} className='underline'>Try again</button>
        </div>}
        {!passagesLoading && !passagesError && passages.length === 0 && <p className='text-center text-xs text-dr-text-muted'>No highlights yet.</p>}
        {passages.map((passage, index) => {
          const color = highlights.find((item) => item.id === passage.highlightId)?.color;
          return <article key={passage.id || `${passage.chapter}-${index}`} style={{ backgroundColor: color || '#fff' }} className='min-w-0 rounded-xl border border-black/10 p-3 shadow-sm'>
            {passage.chapter && <p className='mb-2 break-words text-xs font-semibold text-black/60'>{passage.chapter}</p>}
            <blockquote className='whitespace-pre-wrap break-words text-sm italic text-black/80'>{passage.text}</blockquote>
            {passage.note && <p className='mt-3 whitespace-pre-wrap break-words border-t border-black/10 pt-2 text-sm text-black'><GardenText text={passage.note} owner /></p>}
            {passage.id && passage.userId === state.user?.id && <GardenBacklinks type='lesson_highlight' nativeId={passage.id} />}
          </article>;
        })}
      </div>}
    </div>
  );
};

const ColorPicker = ({ highlights, value, onChange }) => (
  <div role='group' aria-label='Note color' className='flex flex-wrap items-center gap-2'>
    <button type='button' onClick={() => onChange('')} aria-label='Default note color' aria-pressed={!value} title='Default' className={`h-8 w-8 rounded-full border-2 bg-dr-surface ${!value ? 'border-dr-accent' : 'border-dr-border'}`} />
    {highlights.map((highlight) => <button key={highlight.id} type='button' onClick={() => onChange(highlight.color)} aria-label={highlight.label} aria-pressed={value === highlight.color} title={highlight.label} style={{ backgroundColor: highlight.color }} className={`h-8 w-8 rounded-full border-2 ${value === highlight.color ? 'border-dr-text' : 'border-transparent'}`} />)}
  </div>
);

const NoteCard = ({ note, selected, currentUserId, bookId, highlights, onDraft, onUpdate, onDelete, correction, correcting, onCorrect, onApplyCorrection, onDismissCorrection }) => {
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [body, setBody] = useState(note.body || '');
  const [comment, setComment] = useState(note.comment || '');
  const [editingComment, setEditingComment] = useState(false);
  const [editingColor, setEditingColor] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState(false);
  const debounceTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const copyTimer = useRef(null);
  const textareaRef = useRef(null);

  // only the author manages (collapse/edit/delete) their note; notes of other
  // participants render read-only
  const isOwn = note.userId === currentUserId;
  const chosenAvatar = avatars.find((a) => a.pathName === note.authorAvatar);
  const colorStyle = useMemo(() => noteColorStyle(note.color), [note.color]);
  const { showToast } = useAppContext();

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(body || "");
      clearTimeout(copyTimer.current);
      setCopied(true);
      copyTimer.current = setTimeout(() => setCopied(false), 3000);
    } catch {
      showToast({ type: "danger", message: "Could not copy note to clipboard" });
    }
  };

  useEffect(() => {
    if (!note.rollback) return;
    setBody(note.rollback.body || '');
    setComment(note.rollback.comment || '');
  }, [note.rollback]);

  useEffect(() => {
    return () => {
      clearTimeout(copyTimer.current);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (pendingSaveRef.current) {
        const { save, id, value } = pendingSaveRef.current;
        pendingSaveRef.current = null;
        save(id, value);
      }
    };
  }, []);

  const scheduleSave = (changes) => {
    onDraft(note.id, changes);
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    pendingSaveRef.current = { save: onUpdate, id: note.id, value: { ...pendingSaveRef.current?.value, ...changes } };
    debounceTimerRef.current = setTimeout(() => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      debounceTimerRef.current = null;
      if (pending) pending.save(pending.id, pending.value);
    }, DEBOUNCE_MS);
  };

  const onBodyChange = (value) => {
    setBody(value);
    scheduleSave({ body: value });
  };

  // Autogrow the textarea up to 70vh, then scroll.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const maxHeight = window.innerHeight * 0.7;
    textarea.style.height = Math.min(textarea.scrollHeight, maxHeight) + 'px';
    textarea.style.overflowY =
      textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [body, expanded]);

  const handleBlur = () => {
    setExpanded(false);
  };

  const expand = () => {
    // editing is limited to the note's author
    if (isOwn) setExpanded(true);
  };

  return (
    <div data-note-id={note.id} style={colorStyle} className={`rounded-xl border bg-dr-surface p-3 shadow-sm transition-shadow hover:shadow-md ${selected ? 'border-dr-accent ring-2 ring-dr-accent/30' : 'border-dr-border'}`}>
      <div className='mb-2 flex items-center justify-between'>
        <div className='flex min-w-0 items-center gap-2'>
          <div className='flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light text-[10px] font-semibold text-dr-accent'>
            {chosenAvatar?.image ? (
              <img
                src={chosenAvatar.image}
                alt={note.authorUsername}
                className='h-full w-full object-cover'
              />
            ) : (
              (note.authorUsername || '?').charAt(0).toUpperCase()
            )}
          </div>
          {note.authorUsername && (
            <span className={`truncate text-xs font-medium ${colorStyle ? 'text-inherit' : 'text-dr-text'}`}>
              @{note.authorUsername}
            </span>
          )}
          <span className={`shrink-0 text-xs ${colorStyle ? 'text-inherit opacity-70' : 'text-dr-text-muted'}`}>
            {new Date(note.updatedAt).toLocaleDateString()}
          </span>
        </div>
        {isOwn && (
          <div className='flex items-center gap-1'>
            <button
              type='button'
              onClick={copyBody}
              aria-label={copied ? 'Note copied' : 'Copy note'}
              title={copied ? 'Copied' : 'Copy note'}
              className={`flex h-6 w-6 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}
            >
              <ion-icon name={copied ? 'checkmark-outline' : 'copy-outline'} />
            </button>
            <button
              type='button'
              onClick={() => onUpdate(note.id, { isPrivate: !note.isPrivate })}
              disabled={deleting}
              aria-label={note.isPrivate ? 'Make note public' : 'Make note private'}
              aria-pressed={!!note.isPrivate}
              title={note.isPrivate ? 'Private' : 'Public'}
              className={`flex h-6 w-6 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}
            >
              <ion-icon name={note.isPrivate ? 'lock-closed-outline' : 'lock-open-outline'} />
            </button>
            <button type='button' onClick={() => setEditingColor((value) => !value)} disabled={deleting} aria-label='Change note color' aria-expanded={editingColor} title='Change note color' className={`flex h-6 w-6 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}><ion-icon name='color-palette-outline' /></button>
            {body.trim() && /^[1-9][0-9]*$/.test(String(note.id)) && (
              <button
                type='button'
                onClick={() => onCorrect(note.id)}
                disabled={deleting || correcting}
                aria-label='Correct note with AI'
                title='Correct note with AI'
                className={`flex h-6 w-6 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}
              >
                <ion-icon name={correcting ? 'hourglass-outline' : 'sparkles-outline'} />
              </button>
            )}
            <button
              type='button'
              onClick={(e) => {
                e.stopPropagation();
                setCollapsed((prev) => !prev);
              }}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-black/10 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}
              aria-label={collapsed ? 'Open note' : 'Collapse note'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Open note' : 'Collapse note'}
            >
              <ion-icon
                name={collapsed ? 'eye-outline' : 'eye-off-outline'}
                className='text-base'
                aria-hidden='true'
              />
            </button>
            <button
              type='button'
              onClick={async (e) => {
                e.stopPropagation();
                if (deleting) return;
                setDeleting(true);
                if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
                const pending = pendingSaveRef.current;
                pendingSaveRef.current = null;
                const deleted = await onDelete(note.id);
                if (!deleted) {
                  if (pending) pending.save(pending.id, pending.value);
                  setDeleting(false);
                }
              }}
              disabled={deleting}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-danger'}`}
              aria-label='Delete note'
              title='Delete note'
            >
              <ion-icon name='trash-outline' className='text-base' aria-hidden='true' />
            </button>
          </div>
        )}
      </div>
      {editingColor && isOwn && <div className='mb-3'><ColorPicker highlights={highlights} value={note.color || ''} onChange={(color) => { onUpdate(note.id, { color }); setEditingColor(false); }} /></div>}
      {!collapsed &&
        (expanded && isOwn ? (
          <GardenNoteInput
            textareaRef={textareaRef}
            value={body}
            onChange={onBodyChange}
            onBlur={handleBlur}
            disabled={deleting}
            placeholder='Write your note...'
            className='min-h-[8rem] w-full resize-none rounded-lg bg-dr-surface-light p-2 text-sm text-dr-text outline-none focus:ring-2 focus:ring-dr-accent/25'
            autoFocus
          />
        ) : (
          <div onClick={expand} className={isOwn ? 'cursor-pointer' : ''}>
            {body ? (
              <div className={`research-content text-sm ${colorStyle ? 'text-inherit' : 'text-dr-text'}`}><GardenText text={body} owner={isOwn} markdown /></div>
            ) : (
              <span className={`text-sm ${colorStyle ? 'text-inherit opacity-70' : 'text-dr-text-muted'}`}>Empty note</span>
            )}
          </div>
        ))}
      {!collapsed && correction && <DiffView correction={correction} busy={correcting} onApply={() => onApplyCorrection(note.id, correction.correctedBody)} onDismiss={() => onDismissCorrection(note.id)} />}
      {!collapsed && (isOwn || comment) && <footer className={`mt-3 flex items-start gap-2 border-t pt-2 ${colorStyle ? 'border-current text-inherit' : 'border-dr-border text-dr-text'}`}>
        {editingComment && isOwn ? <GardenNoteInput autoFocus aria-label='Note comment' maxLength={10000} rows={2} value={comment} disabled={deleting} onChange={(value) => { setComment(value); scheduleSave({ comment: value }); }} onBlur={() => setEditingComment(false)} placeholder='Add a comment…' className='min-w-0 w-full resize-y border-0 bg-transparent p-0 text-sm italic opacity-70 outline-none focus:ring-0' /> : <p className='min-w-0 flex-1 whitespace-pre-wrap break-words text-sm italic opacity-70'><GardenText text={comment} owner={isOwn} /></p>}
        {isOwn && !editingComment && <button type='button' disabled={deleting} onClick={() => setEditingComment(true)} aria-label={comment ? 'Edit comment' : 'Add comment'} title={comment ? 'Edit comment' : 'Add comment'} className={`ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}><ion-icon name={comment ? 'create-outline' : 'add-outline'} /></button>}
      </footer>}
      {!collapsed && isOwn && /^[1-9][0-9]*$/.test(String(note.id)) && <GardenBacklinks type={bookId ? 'book_note' : 'lesson_note'} nativeId={note.id} />}
    </div>
  );
};

const DiffView = ({ correction, busy, onApply, onDismiss }) => (
  <div className='mt-3 rounded-lg border border-dr-border bg-dr-surface-light p-2'>
    <p className='mb-1 text-xs font-semibold text-dr-accent'>Suggested correction</p>
    <div className='max-h-64 overflow-y-auto rounded-md border border-dr-border bg-dr-surface p-2 text-sm'>
      {(correction.segments || []).map((segment, index) => (
        <div
          key={`${segment.type}-${index}`}
          className={
            segment.type === 'removed'
              ? 'whitespace-pre-wrap break-words bg-red-50 text-red-700 line-through'
              : segment.type === 'added'
                ? 'whitespace-pre-wrap break-words bg-green-50 text-green-700'
                : 'whitespace-pre-wrap break-words text-dr-text'
          }
        >
          {segment.text || '\u00a0'}
        </div>
      ))}
      {(!correction.segments || correction.segments.length === 0) && <p className='text-dr-text-muted'>No changes needed.</p>}
    </div>
    {Array.isArray(correction.edits) && correction.edits.length > 0 && (
      <ul className='mt-2 space-y-1 text-xs text-dr-text-muted'>
        {correction.edits.map((edit, index) => (
          <li key={index}>{edit.note}</li>
        ))}
      </ul>
    )}
    <div className='mt-2 flex justify-end gap-2 text-sm'>
      <button type='button' onClick={onDismiss} disabled={busy} className='text-dr-text-muted disabled:opacity-50'>Dismiss</button>
      <button type='button' onClick={onApply} disabled={busy} className='font-semibold text-dr-accent disabled:opacity-50'>Apply</button>
    </div>
  </div>
);
