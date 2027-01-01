/* eslint-disable react/prop-types */
import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  API_BASE,
  bookPath,
  ROUTE_AUDIBLES,
  ROUTE_COURSES,
  ROUTE_LEARN,
  ROUTE_LIBRARY_BOOKS,
  ROUTE_USERS_ME,
  ROUTE_VIRTUALS,
  lessonPath,
  getLayerZIndex,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { PopupMenu, PopupMenuItem, PopupMenuDivider } from "@ds";
import { avatars } from "@images";
import { NotificationsMenu } from "./NotificationsMenu";

// Inline-editable single-line text used for the content title/author in the
// header. Click the text to start editing.
function HeaderEditableText({ value, onSave, disabled = false, label, className = "" }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const done = useRef(false);

  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);

  const startEdit = () => {
    if (disabled) return;
    done.current = false;
    setDraft(value);
    setEditing(true);
  };

  const commit = () => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const next = draft.trim();
    if (next && next !== value) onSave(next);
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); commit(); }
          else if (event.key === "Escape") { done.current = true; setEditing(false); }
        }}
        aria-label={label}
        className='min-w-0 rounded-lg border border-dr-accent bg-dr-surface-light px-2 py-1 text-sm text-dr-text outline-none'
      />
    );
  }

  return (
    <button type='button' onClick={startEdit} disabled={disabled} title={value} className={`flex min-w-0 items-center gap-1 ${disabled ? "cursor-default" : ""} ${className}`}>
      <span className='min-w-0 truncate'>{value || "\u00a0"}</span>
    </button>
  );
}

export const Topbar = ({ onMenuToggle, isMenuOpen = false, readingProgress, contentHeader, isContentPage = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { openLearnMenu, state, logout } = useAppContext();
  const isVicarious = !!state?.isVicarious;
  const containerRef = useRef(null);
  const isLearnRoute = location.pathname.startsWith(ROUTE_LEARN);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [showResults, setShowResults] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const [searchActive, setSearchActive] = useState(false);
  const trimmedQuery = query.trim();
  const prefix = /^@(hl|n|q)(?:\s|$)/i.exec(trimmedQuery);
  const mode = prefix ? { n: "notes", hl: "highlights", q: "quotes" }[prefix[1].toLowerCase()] : "titles";
  const searchTerm = prefix ? trimmedQuery.slice(prefix[0].length).trim() : trimmedQuery;

  // Collapse the content-page search and clear the query when navigating away.
  useEffect(() => {
    setSearchActive(false);
    setQuery("");
    setShowResults(false);
    setDismissed(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!trimmedQuery) {
      setResults([]);
      setShowResults(false);
      setSearching(false);
      setSearchError("");
      return;
    }

    if (mode !== "courses" && !searchTerm) {
      setResults([]);
      setSearching(false);
      setSearchError("");
      setShowResults(true);
      return;
    }

    const controller = new AbortController();
    setResults([]);
    setSearchError("");
    setSearching(true);
    setShowResults(true);
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_BASE}/global-search?${new URLSearchParams({ kind: mode, q: searchTerm })}`,
          { headers: authHeaders(), signal: controller.signal },
        );
        const json = await res.json();
        if (!res.ok || !json.success || !Array.isArray(json.data)) throw new Error("Could not search. Please try again.");
        if (controller.signal.aborted) return;
        setResults(json.data.slice(0, 6));
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchError(err.message || "Could not search. Please try again.");
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => { clearTimeout(timeout); controller.abort(); };
  }, [trimmedQuery, mode, searchTerm]);

  useEffect(() => {
    const handleClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowResults(false);
        setDismissed(true);
        if (isContentPage) setSearchActive(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [isContentPage]);

  const handleSelect = (item) => {
    setQuery("");
    setResults([]);
    setShowResults(false);
    if (mode === "notes") navigate(item.bookId ? bookPath({ id: item.bookId, title: item.title }) : lessonPath(item.title, item.source), { state: { searchNoteId: item.id } });
    else if (mode === "highlights") navigate(lessonPath(item.title, item.source), { state: { searchHighlightId: item.id } });
    else if (mode === "quotes") navigate(bookPath({ id: item.bookId, title: item.title }), { state: { searchExcerptId: item.id } });
    else if (mode === "titles") {
      switch (item.type) {
        case "course":
        case "virtual":
          navigate(lessonPath(item.ref || item.title, item.source));
          break;
        case "book":
          navigate(bookPath({ id: item.id, title: item.title }));
          break;
        case "audible":
          navigate(`${ROUTE_AUDIBLES}/${item.id}/audioplayer`);
          break;
        case "garden":
          if (item.title === "@course") navigate(ROUTE_COURSES);
          else if (item.title === "@virtuals") navigate(ROUTE_VIRTUALS);
          else if (item.title === "@audibles") navigate(ROUTE_AUDIBLES);
          else if (item.title === "@book") navigate(ROUTE_LIBRARY_BOOKS);
          break;
        default:
          break;
      }
    }
    else navigate(lessonPath(item.id, item.source));
  };

  const notificationsButton = !isVicarious && <NotificationsMenu />;

  const user = state?.user || {};
  const userName = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Guest";
  const chosenAvatar = avatars.find((a) => a.pathName === user.avatar) || {};
  const accountMenu = !isVicarious && (
    <PopupMenu
      bordered={false}
      trigger={
        <button
          type='button'
          aria-label='Account menu'
          title='Account'
          className='flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light text-sm font-semibold text-dr-accent transition-opacity hover:opacity-90'
        >
          {chosenAvatar.image ? (
            <img src={chosenAvatar.image} alt={userName} className='h-full w-full object-cover' />
          ) : (
            userName.charAt(0).toUpperCase()
          )}
        </button>
      }
    >
      <PopupMenuItem icon={<ion-icon name='settings-outline' aria-hidden='true' />} onClick={() => navigate(ROUTE_USERS_ME)}>Settings</PopupMenuItem>
      <PopupMenuDivider />
      <PopupMenuItem icon={<ion-icon name='log-out-outline' aria-hidden='true' />} onClick={logout}>Log out</PopupMenuItem>
    </PopupMenu>
  );

  const contentTitle = isContentPage && !searchActive && contentHeader && (
    <div className='ml-2 flex min-w-0 flex-1 items-center gap-2'>
      {contentHeader.onEdit ? (
        <>
          <span className='min-w-0 truncate text-sm font-semibold text-dr-text' title={contentHeader.title}>{contentHeader.title}</span>
          {contentHeader.author ? <span className='min-w-0 truncate text-xs text-dr-text-muted' title={contentHeader.author}>{contentHeader.author}</span> : null}
        </>
      ) : (
        <>
          <HeaderEditableText value={contentHeader.title} onSave={contentHeader.onSaveTitle} disabled={!contentHeader.editable} label='Title' className='text-sm font-semibold text-dr-text' />
          {contentHeader.author ? <HeaderEditableText value={contentHeader.author} onSave={contentHeader.onSaveAuthor} disabled={!contentHeader.editable} label='Author' className='text-xs text-dr-text-muted' /> : null}
        </>
      )}
    </div>
  );

  const mobileContentTitle = isContentPage && !searchActive && contentHeader && (
    <div className='flex min-w-0 flex-1 items-center gap-1.5'>
      <span className='min-w-0 truncate text-xs font-semibold text-dr-text' title={contentHeader.title}>{contentHeader.title}</span>
      {contentHeader.author ? <span className='min-w-0 truncate text-[11px] text-dr-text-muted' title={contentHeader.author}>{contentHeader.author}</span> : null}
    </div>
  );

  const searchField = (
    <div ref={containerRef} className={`relative min-w-0 ${isContentPage && searchActive ? 'flex-1 max-w-[500px]' : 'w-full max-w-xs'}`}>
      <ion-icon
        name='search-outline'
        className='pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dr-text-muted'
      ></ion-icon>
      <input
        type='search'
        autoFocus={isContentPage && searchActive}
        aria-label='Search books, audibles, courses, virtuals, notes, highlights and quotes'
        title='Use @n for notes, @hl for highlights, or @q for book quotes'
        placeholder='Search books, audibles, courses, virtuals · @n @hl @q'
        aria-describedby='global-search-help'
        value={query}
        onChange={(e) => { setDismissed(false); setQuery(e.target.value); }}
        onFocus={() => { setDismissed(false); if (trimmedQuery) setShowResults(true); }}
        className={`w-full rounded-xl border border-dr-border bg-dr-surface-light py-2 pl-9 text-sm text-dr-text outline-none transition-colors placeholder:text-dr-text-muted focus:border-dr-accent ${isContentPage && searchActive ? 'pr-9' : 'pr-3'}`}
      />
      {isContentPage && searchActive && (
        <button
          type='button'
          onClick={() => { setSearchActive(false); setQuery(""); setShowResults(false); setDismissed(true); }}
          aria-label='Close search'
          className='absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full text-dr-text-muted hover:bg-dr-surface hover:text-dr-text'
        >
          <ion-icon name='close-outline' className='text-lg' aria-hidden='true' />
        </button>
      )}
      <span id='global-search-help' className='sr-only'>Search books, audibles, courses, and virtuals by title; use at n for notes, at h l for highlights, or at q for book quotes.</span>
      {showResults && !dismissed && (
        <div className='absolute left-0 right-0 top-full mt-2 overflow-hidden rounded-xl border border-dr-border bg-dr-surface shadow-lg' style={{ zIndex: getLayerZIndex("overlay") }}>
          {searching ? (
            <div className='px-3 py-2 text-sm text-dr-text-muted'>Searching...</div>
          ) : mode !== "titles" && !searchTerm ? (
            <div className='px-3 py-2 text-sm text-dr-text-muted'>Type words to search your {mode}.</div>
          ) : searchError ? (
            <div role='alert' className='px-3 py-2 text-sm text-dr-danger'>{searchError}</div>
          ) : results.length === 0 ? (
            <div className='px-3 py-2 text-sm text-dr-text-muted'>
              No results
            </div>
          ) : (
            results.map((item) => {
              const titleIcon = mode === "titles"
                ? item.type === "book" ? "book-outline" : item.type === "audible" ? "headset-outline" : item.type === "virtual" ? "newspaper-outline" : item.type === "garden" ? "pricetag-outline" : "book-outline"
                : mode === "notes" ? "document-text-outline" : mode === "highlights" ? "color-palette-outline" : "chatbox-ellipses-outline";
              const subtitle = mode === "titles"
                ? item.type === "garden" ? item.source : (item.author ? `${item.type} · ${item.author}` : item.type)
                : `${item.chapter ? `${item.chapter} · ` : ""}${item.snippet}`;
              return (
                <button
                  key={`${item.type || item.bookId || 'course'}-${item.id || item.title}`}
                  type='button'
                  onClick={() => handleSelect(item)}
                  className='flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-dr-text hover:bg-dr-surface-light'
                >
                  <ion-icon name={titleIcon} className='mt-0.5 shrink-0 text-dr-text-muted'></ion-icon>
                  <span className='min-w-0'><span className='block truncate font-medium'>{item.title}</span>{subtitle && <span className='block truncate text-xs text-dr-text-muted'>{subtitle}</span>}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );

  const searchArea = isContentPage && !searchActive ? (
    <button
      type='button'
      onClick={() => setSearchActive(true)}
      aria-label='Search books, audibles, courses, virtuals, notes, highlights and quotes'
      title='Search'
      className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text'
    >
      <ion-icon name='search-outline' className='text-xl'></ion-icon>
    </button>
  ) : searchField;

  return (
    <header className='relative flex h-[72px] items-center justify-between gap-4 border-b border-dr-border bg-dr-surface px-4 nav:px-6'>
      {/* Mobile hamburger + content title */}
      <div className='flex min-w-0 flex-1 items-center gap-2 nav:hidden'>
        <button
          type='button'
          onClick={onMenuToggle}
          aria-label='Open navigation'
          aria-expanded={isMenuOpen}
          aria-controls={isMenuOpen ? "main-navigation" : undefined}
          className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-dr-text transition-colors hover:bg-dr-surface-light'
        >
          <ion-icon name='menu-outline' className='text-2xl'></ion-icon>
        </button>
        {isLearnRoute && (
          <button
            type='button'
            onClick={openLearnMenu}
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-dr-text transition-colors hover:bg-dr-surface-light'
            aria-label='Open course menu'
          >
            <ion-icon name='pencil-outline' className='text-2xl'></ion-icon>
          </button>
        )}
        {mobileContentTitle}
      </div>

      {/* Desktop: notifications + search + content title */}
      <div className='hidden flex-1 items-center gap-1.5 nav:flex'>
        {notificationsButton}
        {searchArea}
        {contentTitle}
      </div>

      {/* Far right: notification bell (mobile) + account avatar */}
      <div className='flex shrink-0 items-center gap-1'>
        <div className='nav:hidden'>{notificationsButton}</div>
        {accountMenu}
      </div>
      {readingProgress && (
        <div
          role='progressbar'
          aria-label={readingProgress.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={readingProgress.value}
          aria-valuetext={readingProgress.description}
          title={readingProgress.description}
          className='absolute inset-x-0 bottom-0 h-1 bg-dr-border'
        >
          <div className={`h-full ${readingProgress.value >= 100 ? "bg-dr-success" : "bg-dr-accent"} transition-[width] motion-reduce:transition-none`} style={{ width: `${readingProgress.value}%` }} />
        </div>
      )}
    </header>
  );
};
