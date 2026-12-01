import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  API_GET_COURSES,
  ROUTE_LEARN,
  ROUTE_NOTIFICATIONS,
  lessonPath,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import zapohtehLogo from "../../../../public/logo.webp";

export const Topbar = ({ onMenuToggle, isMenuOpen = false, readingProgress }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { openLearnMenu, unreadNotifications } = useAppContext();
  const containerRef = useRef(null);
  const timeoutRef = useRef(null);
  const requestRef = useRef(null);
  const pendingSubmitRef = useRef(null);
  const isLearnRoute = location.pathname.startsWith(ROUTE_LEARN);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [showResults, setShowResults] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    requestRef.current?.abort();
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (!query.trim()) {
      setResults([]);
      setShowResults(false);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    requestRef.current = controller;
    setResults([]);
    setSearching(true);
    timeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_GET_COURSES}?search=${encodeURIComponent(query.trim())}`,
          { headers: authHeaders(), signal: controller.signal },
        );
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (json.success && Array.isArray(json.data)) {
          setResults(json.data.slice(0, 6));
        } else {
          setResults([]);
        }
        setShowResults(true);
      } catch {
        if (controller.signal.aborted) return;
        setResults([]);
        setShowResults(true);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => { clearTimeout(timeoutRef.current); controller.abort(); };
  }, [query]);

  useEffect(() => {
    const handleClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowResults(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => () => {
    clearTimeout(timeoutRef.current);
    requestRef.current?.abort();
  }, []);

  const handleSelect = (course) => {
    clearTimeout(timeoutRef.current);
    requestRef.current?.abort();
    setQuery("");
    setResults([]);
    setShowResults(false);
    setSearching(false);
    navigate(lessonPath(course.id, course.source));
  };

  const handleSearchSubmit = async (event) => {
    event.preventDefault();
    const search = query.trim();
    if (!search) return;
    if (pendingSubmitRef.current && !pendingSubmitRef.current.signal.aborted) return;
    if (!searching && results.length) {
      handleSelect(results[0]);
      return;
    }
    clearTimeout(timeoutRef.current);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    pendingSubmitRef.current = controller;
    setSearching(true);
    try {
      const res = await fetch(`${API_GET_COURSES}?search=${encodeURIComponent(search)}`, { headers: authHeaders(), signal: controller.signal });
      const json = await res.json();
      if (controller.signal.aborted) return;
      const matches = json.success && Array.isArray(json.data) ? json.data.slice(0, 6) : [];
      if (matches.length) handleSelect(matches[0]);
      else { setResults([]); setShowResults(true); }
    } catch {
      if (!controller.signal.aborted) { setResults([]); setShowResults(true); }
    } finally {
      if (pendingSubmitRef.current === controller) pendingSubmitRef.current = null;
      if (!controller.signal.aborted) setSearching(false);
    }
  };

  return (
    <header className='relative flex h-[72px] items-center justify-between gap-4 border-b border-dr-border bg-dr-surface px-4 lg:px-6'>
      {/* Mobile hamburger */}
      <div className='flex items-center gap-2 lg:hidden'>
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
      <div className='hidden items-center gap-4 lg:flex'>
        <form ref={containerRef} onSubmit={handleSearchSubmit} className='relative w-full max-w-xs'>
          <ion-icon
            name='search-outline'
            className='pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dr-text-muted'
          ></ion-icon>
          <input
            type='search'
            placeholder='Search Courses and Virtuals'
            value={query}
            onChange={(e) => {
              requestRef.current?.abort();
              clearTimeout(timeoutRef.current);
              setResults([]);
              setShowResults(false);
              setSearching(Boolean(e.target.value.trim()));
              setQuery(e.target.value);
            }}
            className='w-full rounded-xl border border-dr-border bg-dr-surface-light py-2 pl-9 pr-3 text-sm text-dr-text outline-none transition-colors placeholder:text-dr-text-muted focus:border-dr-accent'
          />
          {showResults && (
            <div className='absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-dr-border bg-dr-surface shadow-lg'>
              {searching ? (
                <div className='px-3 py-2 text-sm text-dr-text-muted'>Searching...</div>
              ) : results.length === 0 ? (
                <div className='px-3 py-2 text-sm text-dr-text-muted'>
                  No results
                </div>
              ) : (
                results.map((course) => (
                  <button
                    key={course.id}
                    type='button'
                    onClick={() => handleSelect(course)}
                    className='flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-dr-text hover:bg-dr-surface-light'
                  >
                    <ion-icon
                      name='book-outline'
                      className='text-dr-text-muted'
                    ></ion-icon>
                    <span className='truncate'>{course.name}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </form>
      </div>

      <div className='flex items-center gap-3'>
        <div className='flex items-center gap-2 lg:hidden'>
          <img src={zapohtehLogo} alt='Logo' className='h-8 w-8 rounded-lg object-contain' />
          <span className='hidden text-lg font-bold text-dr-text sm:inline'>Zapohteh</span>
        </div>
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
          <span className='hidden text-sm font-medium lg:inline'>Notifications</span>
        </button>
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
