import { useState, useEffect, useRef } from 'react';
import {
  API_GET_NOTES,
  API_POST_NOTES,
  API_PUT_NOTES,
  API_DELETE_NOTES,
} from '@constants';
import { marked } from 'marked';
import { authHeaders } from '@utils';
import { useAppContext } from '@views/context/appContextProvider';
import { avatars } from '@images';

const DEBOUNCE_MS = 3000;

export const NotesPanel = ({ topic, searchNoteId }) => {
  const { showToast, state } = useAppContext();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const notesRef = useRef(null);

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
          `${API_GET_NOTES}?course=${encodeURIComponent(topic)}`,
          { headers: authHeaders() },
        );
        const result = await res.json();
        if (!cancelled && result.success && Array.isArray(result.data)) {
          setNotes(result.data);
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
  }, [topic, showToast]);

  const createNote = async () => {
    const newNote = { body: '' };
    try {
      const res = await fetch(
        `${API_POST_NOTES}?course=${encodeURIComponent(topic)}`,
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
        authorUsername: state.user?.username || '',
        authorAvatar: state.user?.avatar || '',
      };
      setNotes((prev) => [created, ...prev]);
    } catch (err) {
      showToast({
        type: 'danger',
        message: err.message || 'Failed to create note',
      });
    }
  };

  const updateNote = async (id, body) => {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    const updated = { ...note, body };
    try {
      const res = await fetch(`${API_PUT_NOTES}/${id}`, {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(result.error || result.errors || 'Failed to save note');
      }
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? result.data || updated : n)),
      );
    } catch (err) {
      showToast({
        type: 'danger',
        message: err.message || 'Failed to save note',
      });
    }
  };

  const deleteNote = async (id) => {
    try {
      const res = await fetch(`${API_DELETE_NOTES}/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(
          result.error || result.errors || 'Failed to delete note',
        );
      }
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      showToast({
        type: 'danger',
        message: err.message || 'Failed to delete note',
      });
    }
  };

  return (
    <div className='flex flex-col gap-3 px-1 pb-4 pt-2'>
      <button
        type='button'
        onClick={createNote}
        className='flex w-full items-center justify-end gap-2 text-sm font-medium text-dr-accent'
      >
        <ion-icon name='add-outline' className='text-lg'></ion-icon>
        Add note
      </button>

      {loading && notes.length === 0 && (
        <p className='text-center text-xs text-dr-text-muted'>
          Loading notes...
        </p>
      )}

      <div ref={notesRef} className='flex flex-col gap-3'>
        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            selected={String(note.id) === String(searchNoteId)}
            currentUserId={state.user?.id}
            onUpdate={updateNote}
            onDelete={deleteNote}
          />
        ))}
      </div>
    </div>
  );
};

const NoteCard = ({ note, selected, currentUserId, onUpdate, onDelete }) => {
  const [expanded, setExpanded] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [body, setBody] = useState(note.body || '');
  const debounceTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);
  const textareaRef = useRef(null);

  // only the author manages (collapse/edit/delete) their note; notes of other
  // participants render read-only
  const isOwn = note.userId === currentUserId;
  const chosenAvatar = avatars.find((a) => a.pathName === note.authorAvatar);

  useEffect(() => {
    setBody(note.body || '');
  }, [note.body]);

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

  const onBodyChange = (e) => {
    const value = e.target.value;
    setBody(value);
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    pendingSaveRef.current = { save: onUpdate, id: note.id, value };
    debounceTimerRef.current = setTimeout(() => {
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      debounceTimerRef.current = null;
      if (pending) pending.save(pending.id, pending.value);
    }, DEBOUNCE_MS);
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
    <div data-note-id={note.id} className={`rounded-xl border bg-dr-surface p-3 shadow-sm transition-shadow hover:shadow-md ${selected ? 'border-dr-accent ring-2 ring-dr-accent/30' : 'border-dr-border'}`}>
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
            <span className='truncate text-xs font-medium text-dr-text'>
              @{note.authorUsername}
            </span>
          )}
          <span className='shrink-0 text-xs text-dr-text-muted'>
            {new Date(note.updatedAt).toLocaleDateString()}
          </span>
        </div>
        {isOwn && (
          <div className='flex items-center gap-1'>
            <button
              type='button'
              onClick={(e) => {
                e.stopPropagation();
                setCollapsed((prev) => !prev);
              }}
              className='flex h-6 w-6 items-center justify-center rounded text-dr-accent transition-colors hover:bg-dr-surface-light'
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
              onClick={(e) => {
                e.stopPropagation();
                if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
                pendingSaveRef.current = null;
                onDelete(note.id);
              }}
              className='flex h-6 w-6 items-center justify-center rounded text-dr-danger transition-colors hover:bg-dr-surface-light'
              aria-label='Delete note'
              title='Delete note'
            >
              ×
            </button>
          </div>
        )}
      </div>
      {!collapsed &&
        (expanded && isOwn ? (
          <textarea
            ref={textareaRef}
            value={body}
            onChange={onBodyChange}
            onBlur={handleBlur}
            placeholder='Write your note...'
            className='min-h-[8rem] w-full resize-none rounded-lg bg-dr-surface-light p-2 text-sm text-dr-text outline-none focus:ring-2 focus:ring-dr-accent/25'
            autoFocus
          />
        ) : (
          <div onClick={expand} className={isOwn ? 'cursor-pointer' : ''}>
            {body ? (
              <div
                className='research-content text-sm text-dr-text'
                dangerouslySetInnerHTML={{ __html: renderedMarkdown }}
              />
            ) : (
              <span className='text-sm text-dr-text-muted'>Empty note</span>
            )}
          </div>
        ))}
    </div>
  );
};
