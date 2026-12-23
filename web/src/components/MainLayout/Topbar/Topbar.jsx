import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  API_GET_COURSES,
  API_BASE,
  bookPath,
  ROUTE_LEARN,
  ROUTE_NOTIFICATIONS,
  lessonPath,
  getLayerZIndex,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import zapohtehLogo from "../../../../public/logo.webp";

export const Topbar = ({ onMenuToggle, isMenuOpen = false, readingProgress }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { openLearnMenu, unreadNotifications, state } = useAppContext();
  const isVicarious = !!state?.isVicarious;
  const containerRef = useRef(null);
  const isLearnRoute = location.pathname.startsWith(ROUTE_LEARN);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [showResults, setShowResults] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const trimmedQuery = query.trim();
  const prefix = /^@(hl|n|q)(?:\s|$)/i.exec(trimmedQuery);
  const mode = prefix ? { n: "notes", hl: "highlights", q: "quotes" }[prefix[1].toLowerCase()] : "courses";
  const searchTerm = prefix ? trimmedQuery.slice(prefix[0].length).trim() : trimmedQuery;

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
          mode === "courses" ? `${API_GET_COURSES}?search=${encodeURIComponent(searchTerm)}` : `${API_BASE}/global-search?${new URLSearchParams({ kind: mode, q: searchTerm })}`,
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
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const handleSelect = (item) => {
    setQuery("");
    setResults([]);
    setShowResults(false);
    if (mode === "notes") navigate(item.bookId ? bookPath({ id: item.bookId, title: item.title }) : lessonPath(item.title, item.source), { state: { searchNoteId: item.id } });
    else if (mode === "highlights") navigate(lessonPath(item.title, item.source), { state: { searchHighlightId: item.id } });
    else if (mode === "quotes") navigate(bookPath({ id: item.bookId, title: item.title }), { state: { searchExcerptId: item.id } });
    else navigate(lessonPath(item.id, item.source));
  };

  return (
    <header className='relative flex h-[72px] items-center justify-between gap-4 border-b border-dr-border bg-dr-surface px-4 nav:px-6'>
      {/* Mobile hamburger */}
      <div className='flex items-center gap-2 nav:hidden'>
        <button
          type='button'
          onClick={onMenuToggle}
          aria-label='Open navigation'
          aria-expanded={isMenuOpen}
          aria-controls={isMenuOpen ? "main-navigation" : undefined}
          className='flex h-10 w-10 items-center justify-center rounded-xl text-dr-text transition-colors hover:bg-dr-surface-light'
        >
          <ion-icon name='menu-outline' className='text-2xl'></ion-icon>
        </button>
        {isLearnRoute && (
          <button
            type='button'
            onClick={openLearnMenu}
            className='flex h-10 w-10 items-center justify-center rounded-xl text-dr-text transition-colors hover:bg-dr-surface-light'
            aria-label='Open course menu'
          >
            <ion-icon name='pencil-outline' className='text-2xl'></ion-icon>
          </button>
        )}
      </div>

      {/* Desktop search + notifications */}
      <div className='hidden items-center gap-4 nav:flex'>
        <div ref={containerRef} className='relative w-full max-w-xs'>
          <ion-icon
            name='search-outline'
            className='pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dr-text-muted'
          ></ion-icon>
          <input
            type='search'
            aria-label='Search courses, virtuals, notes, highlights and quotes'
            title='Use @n for notes, @hl for highlights, or @q for book quotes'
            placeholder='Search courses, virtuals · @n @hl @q'
            aria-describedby='global-search-help'
            value={query}
            onChange={(e) => { setDismissed(false); setQuery(e.target.value); }}
            onFocus={() => { setDismissed(false); if (trimmedQuery) setShowResults(true); }}
            className='w-full rounded-xl border border-dr-border bg-dr-surface-light py-2 pl-9 pr-3 text-sm text-dr-text outline-none transition-colors placeholder:text-dr-text-muted focus:border-dr-accent'
          />
          <span id='global-search-help' className='sr-only'>Search notes with at n, highlights with at h l, or book quotes with at q.</span>
          {showResults && !dismissed && (
            <div className='absolute left-0 right-0 top-full mt-2 overflow-hidden rounded-xl border border-dr-border bg-dr-surface shadow-lg' style={{ zIndex: getLayerZIndex("overlay") }}>
              {searching ? (
                <div className='px-3 py-2 text-sm text-dr-text-muted'>Searching...</div>
              ) : mode !== "courses" && !searchTerm ? (
                <div className='px-3 py-2 text-sm text-dr-text-muted'>Type words to search your {mode}.</div>
              ) : searchError ? (
                <div role='alert' className='px-3 py-2 text-sm text-dr-danger'>{searchError}</div>
              ) : results.length === 0 ? (
                <div className='px-3 py-2 text-sm text-dr-text-muted'>
                  No results
                </div>
              ) : (
                results.map((item) => (
                  <button
                    key={`${item.bookId || 'course'}-${item.id}`}
                    type='button'
                    onClick={() => handleSelect(item)}
                    className='flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-dr-text hover:bg-dr-surface-light'
                  >
                    <ion-icon
                      name={mode === "notes" ? "document-text-outline" : mode === "highlights" ? "color-palette-outline" : mode === "quotes" ? "chatbox-ellipses-outline" : "book-outline"}
                      className='mt-0.5 shrink-0 text-dr-text-muted'
                    ></ion-icon>
                    <span className='min-w-0'><span className='block truncate font-medium'>{mode === "courses" ? item.name : item.title}</span>{mode !== "courses" && <span className='block truncate text-xs text-dr-text-muted'>{item.chapter ? `${item.chapter} · ` : ""}{item.snippet}</span>}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className='flex items-center gap-3'>
        <div className='flex items-center gap-2 nav:hidden'>
          <img src={zapohtehLogo} alt='Logo' className='h-8 w-8 rounded-lg object-contain' />
          <span className='hidden text-lg font-bold text-dr-text sm:inline'>Zapohteh</span>
        </div>
        {!isVicarious && (
          <button
            type='button'
            onClick={() => navigate(ROUTE_NOTIFICATIONS)}
            className='flex h-10 items-center gap-2 rounded-xl px-2 text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text'
            aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : "Notifications"}
          >
            <span className='relative flex'>
              <ion-icon name='notifications-outline' className='text-xl'></ion-icon>
              {unreadNotifications > 0 && <span className='absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-dr-danger' />}
            </span>
            <span className='hidden text-sm font-medium nav:inline'>Notifications</span>
          </button>
        )}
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
