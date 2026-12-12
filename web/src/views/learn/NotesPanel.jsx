import { useState, useEffect, useMemo, useRef } from 'react';
import {
  API_GET_NOTES,
  API_POST_NOTES,
  API_PUT_NOTES,
  API_DELETE_NOTES,
  API_GET_HIGHLIGHTS,
  API_LIBRARY,
} from '@constants';
import { marked } from 'marked';
import { authHeaders } from '@utils';
import { noteColorStyle } from '../../utils/noteColor';
import { useAppContext } from '@views/context/appContextProvider';
import { avatars } from '@images';

const DEBOUNCE_MS = 3000;

export const NotesPanel = ({ topic, bookId, searchNoteId }) => {
  const { showToast, state } = useAppContext();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [highlights, setHighlights] = useState([]);
  const [choosingColor, setChoosingColor] = useState(false);
  const [newColor, setNewColor] = useState('');
  const [creating, setCreating] = useState(false);
  const notesRef = useRef(null);
  const savesRef = useRef(new Map());
  const creationsRef = useRef(new Map());
  const confirmedRef = useRef(new Map());
  const currentNotes = useRef(notes);
  currentNotes.current = notes;
  const notesURL = bookId ? `${API_LIBRARY}/books/${encodeURIComponent(bookId)}/notes` : API_GET_NOTES;
  const collectionURL = bookId ? notesURL : `${API_GET_NOTES}?course=${encodeURIComponent(topic)}`;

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
    if (!searchNoteId || loading) return;
    const target = notesRef.current?.querySelector(`[data-note-id="${Number(searchNoteId)}"]`);
    target?.scrollIntoView({ block: 'center' });
  }, [loading, searchNoteId]);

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

  const createNote = async () => {
    if (creating || loading) return;
    setCreating(true);
    const newNote = { body: '', color: newColor, comment: '' };
    const temporaryId = `pending-${Date.now()}-${Math.random()}`;
    const now = new Date().toISOString();
    confirmedRef.current.set(temporaryId, newNote);
    setNotes((prev) => [{ ...newNote, id: temporaryId, clientKey: temporaryId, userId: state.user?.id, authorUsername: state.user?.username || '', authorAvatar: state.user?.avatar || '', createdAt: now, updatedAt: now }, ...prev]);
    setChoosingColor(false);
    setNewColor('');
    let resolveCreation;
    const creation = new Promise((resolve) => { resolveCreation = resolve; });
    creationsRef.current.set(temporaryId, creation);
    try {
      const res = await fetch(
        bookId ? notesURL : `${API_POST_NOTES}?course=${encodeURIComponent(topic)}`,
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
      setNotes((prev) => prev.map((note) => note.id === temporaryId ? { ...created, body: note.body, comment: note.comment, color: note.color, clientKey: temporaryId } : note));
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
        const res = await fetch(`${bookId ? notesURL : API_PUT_NOTES}/${resolvedId}`, {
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
      const res = await fetch(`${bookId ? notesURL : API_DELETE_NOTES}/${resolvedId}`, {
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
      <button
        type='button'
        onClick={() => setChoosingColor((value) => !value)}
        disabled={loading}
        className='flex w-full items-center justify-end gap-2 text-sm font-medium text-dr-accent disabled:opacity-50'
      >
        <ion-icon name='add-outline' className='text-lg'></ion-icon>
        Add note
      </button>

      {choosingColor && <div className='space-y-3 rounded-xl border border-dr-border bg-dr-surface p-3'>
        <p className='text-sm font-semibold'>Choose a note color</p>
        <ColorPicker highlights={highlights} value={newColor} onChange={setNewColor} />
        {!highlights.length && <p className='text-xs text-dr-text-muted'>Create colors on the Highlights page, or use the default.</p>}
        <div className='flex justify-end gap-3 text-sm'>
          <button type='button' onClick={() => setChoosingColor(false)} disabled={creating}>Cancel</button>
          <button type='button' onClick={createNote} disabled={creating || loading} className='font-semibold text-dr-accent disabled:opacity-50'>{creating ? 'Adding…' : 'Add note'}</button>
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
            highlights={highlights}
            onDraft={(id, changes) => setNotes((prev) => prev.map((item) => item.id === id || item.clientKey === id ? { ...item, ...changes } : item))}
            onUpdate={updateNote}
            onDelete={deleteNote}
          />
        ))}
      </div>
    </div>
  );
};

const ColorPicker = ({ highlights, value, onChange }) => (
  <div role='group' aria-label='Note color' className='flex flex-wrap items-center gap-2'>
    <button type='button' onClick={() => onChange('')} aria-label='Default note color' aria-pressed={!value} title='Default' className={`h-8 w-8 rounded-full border-2 bg-dr-surface ${!value ? 'border-dr-accent' : 'border-dr-border'}`} />
    {highlights.map((highlight) => <button key={highlight.id} type='button' onClick={() => onChange(highlight.color)} aria-label={highlight.label} aria-pressed={value === highlight.color} title={highlight.label} style={{ backgroundColor: highlight.color }} className={`h-8 w-8 rounded-full border-2 ${value === highlight.color ? 'border-dr-text' : 'border-transparent'}`} />)}
  </div>
);

const NoteCard = ({ note, selected, currentUserId, highlights, onDraft, onUpdate, onDelete }) => {
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [body, setBody] = useState(note.body || '');
  const [comment, setComment] = useState(note.comment || '');
  const [editingComment, setEditingComment] = useState(false);
  const [editingColor, setEditingColor] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const debounceTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const textareaRef = useRef(null);

  // only the author manages (collapse/edit/delete) their note; notes of other
  // participants render read-only
  const isOwn = note.userId === currentUserId;
  const chosenAvatar = avatars.find((a) => a.pathName === note.authorAvatar);
  const colorStyle = useMemo(() => noteColorStyle(note.color), [note.color]);

  useEffect(() => {
    if (!note.rollback) return;
    setBody(note.rollback.body || '');
    setComment(note.rollback.comment || '');
  }, [note.rollback]);

  useEffect(() => {
    return () => {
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

  const onBodyChange = (e) => {
    setBody(e.target.value);
    scheduleSave({ body: e.target.value });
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

  const renderedMarkdown = marked.parse(body || '', { async: false });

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
            <button type='button' onClick={() => setEditingColor((value) => !value)} disabled={deleting} aria-label='Change note color' aria-expanded={editingColor} title='Change note color' className={`flex h-6 w-6 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}><ion-icon name='color-palette-outline' /></button>
            <button
              type='button'
              onClick={(e) => {
                e.stopPropagation();
                setCollapsed((prev) => !prev);
              }}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-black/10 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}
              aria-label={collapsed ? 'Open note' : 'Collapse note'}
              title={collapsed ? 'Open note' : 'Collapse note'}
            >
              <ion-icon
                name={collapsed ? 'add-outline' : 'remove-outline'}
                className='text-base'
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
              ×
            </button>
          </div>
        )}
      </div>
      {editingColor && isOwn && <div className='mb-3'><ColorPicker highlights={highlights} value={note.color || ''} onChange={(color) => { onUpdate(note.id, { color }); setEditingColor(false); }} /></div>}
      {!collapsed &&
        (expanded && isOwn ? (
          <textarea
            ref={textareaRef}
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
              <div
                className={`research-content text-sm ${colorStyle ? 'text-inherit' : 'text-dr-text'}`}
                dangerouslySetInnerHTML={{ __html: renderedMarkdown }}
              />
            ) : (
              <span className={`text-sm ${colorStyle ? 'text-inherit opacity-70' : 'text-dr-text-muted'}`}>Empty note</span>
            )}
          </div>
        ))}
      {!collapsed && (isOwn || comment) && <footer className={`mt-3 flex items-start gap-2 border-t pt-2 ${colorStyle ? 'border-current text-inherit' : 'border-dr-border text-dr-text'}`}>
        {editingComment && isOwn ? <textarea autoFocus aria-label='Note comment' maxLength={10000} rows={2} value={comment} disabled={deleting} onChange={(event) => { setComment(event.target.value); scheduleSave({ comment: event.target.value }); }} onBlur={() => setEditingComment(false)} placeholder='Add a comment…' className='min-w-0 flex-1 resize-y border-0 bg-transparent p-0 text-sm italic opacity-70 outline-none focus:ring-0' /> : <p className='min-w-0 flex-1 whitespace-pre-wrap break-words text-sm italic opacity-70'>{comment}</p>}
        {isOwn && !editingComment && <button type='button' disabled={deleting} onClick={() => setEditingComment(true)} aria-label={comment ? 'Edit comment' : 'Add comment'} title={comment ? 'Edit comment' : 'Add comment'} className={`ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-black/10 disabled:opacity-50 ${colorStyle ? 'text-inherit' : 'text-dr-accent'}`}><ion-icon name={comment ? 'create-outline' : 'add-outline'} /></button>}
      </footer>}
    </div>
  );
};
