import { useState } from "react";
import { Link, NavLink, useLocation, useNavigate, useMatch } from "react-router-dom";
import {
  ROUTE_CREATE,
  ROUTE_HOME,
  ROUTE_LEARN,
  ROUTE_VIRTUALS,
  ROUTE_AUDIBLES,
  ROUTE_LIBRARY,
  ROUTE_LIBRARY_BOOKS,
  ROUTE_LIBRARY_LISTS,
  ROUTE_LIBRARY_SHELVES,
  ROUTE_VIRTUAL_READER,
  ROUTE_SUBJECTS,
  ROUTE_HIGHLIGHTS,
  ROUTE_USERS_ME,
  ROUTE_USERS,
} from "@constants";
import { useAppContext } from "@views/context/appContextProvider";
import { NotesPanel } from "@views/learn/NotesPanel";
import { TouchHighlightPanel } from "@views/learn/TouchHighlightPanel";
import { avatars } from "@images";
import zapohtehLogo from "../../../../public/logo.webp";

// Primary navigation, grouped the same way as the reference dashboard.
const GENERAL = [
  { label: "Courses", icon: "book-outline", to: ROUTE_HOME },
  { label: "Virtuals", icon: "albums-outline", to: ROUTE_VIRTUALS },
  { label: "Audibles", icon: "headset-outline", to: ROUTE_AUDIBLES },
  { label: "My Library", icon: "library-outline", base: ROUTE_LIBRARY, children: [
    { label: "Books", icon: "book-outline", to: ROUTE_LIBRARY_BOOKS },
    { label: "Lists", icon: "list-outline", to: ROUTE_LIBRARY_LISTS },
    { label: "Shelves", icon: "layers-outline", to: ROUTE_LIBRARY_SHELVES },
  ] },
  { label: "Create", icon: "add-circle-outline", base: ROUTE_CREATE, children: [
    { label: "Books", icon: "book-outline", to: `${ROUTE_CREATE}/books` },
    { label: "Audibles", icon: "headset-outline", to: `${ROUTE_CREATE}/audibles` },
    { label: "Virtuals", icon: "albums-outline", to: `${ROUTE_CREATE}/virtuals` },
    { label: "Courses", icon: "school-outline", to: `${ROUTE_CREATE}/courses` },
  ] },
  { label: "Organization", icon: "albums-outline", to: ROUTE_SUBJECTS },
  { label: "Highlights", icon: "color-palette-outline", to: ROUTE_HIGHLIGHTS },
  { label: "Users", icon: "people-outline", to: ROUTE_USERS },
];

const NavItem = ({ item, onClick, compact }) => {
  const base = `flex items-center gap-3 rounded-xl py-2 text-sm font-medium transition-colors ${compact ? "justify-center px-0" : "px-3"}`;

  if (!item.to) {
    return (
      <div
        className={`${base} cursor-default text-dr-text-muted hover:bg-dr-surface-light`}
        title={compact ? item.label : undefined}
      >
        <ion-icon name={item.icon} className='text-lg'></ion-icon>
        <span className={compact ? "sr-only" : ""}>{item.label}</span>
      </div>
    );
  }

  return (
    <NavLink
      to={item.to}
      end
      onClick={onClick}
      title={compact ? item.label : undefined}
      className={({ isActive }) =>
        `${base} ${
          isActive
            ? "bg-dr-accent-light text-dr-accent"
            : "text-dr-text-muted hover:bg-dr-surface-light"
        }`
      }
    >
      <ion-icon name={item.icon} className='text-lg'></ion-icon>
      <span className={compact ? "sr-only" : ""}>{item.label}</span>
    </NavLink>
  );
};

const SectionLabel = ({ children }) => (
  <p className='px-3 pb-2 pt-4 text-xs font-semibold uppercase tracking-wide text-dr-text-muted/70'>
    {children}
  </p>
);

export const SidebarNav = ({ onClose, showCloseButton = false, compact = false, notesOpen = false, onNotesToggle, onExpandToggle, touchHighlight }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuState, setMenuState] = useState({});
  const isMenuActive = (item) => pathname === item.base || pathname.startsWith(`${item.base}/`);
  const isMenuOpen = (item) => {
    const saved = menuState[item.label];
    if (saved?.pathname === pathname) return saved.open;
    return isMenuActive(item);
  };
  const toggleMenu = (item) => setMenuState((current) => ({ ...current, [item.label]: { pathname, open: !isMenuOpen(item) } }));
  const courseMatch = useMatch(`${ROUTE_LEARN}/:topic`);
  const virtualMatch = useMatch(`${ROUTE_VIRTUAL_READER}/:topic`);
  const libraryMatch = useMatch(`${ROUTE_LIBRARY}/:bookName`);
  const libraryBookMatch = libraryMatch && /^[1-9]\d*-/.test(libraryMatch.params.bookName);
  const studyMatch = courseMatch || virtualMatch || libraryBookMatch;
  const notesMatch = studyMatch;
  const backLabel = libraryBookMatch ? "Back to My Library" : virtualMatch ? "Back to Virtuals" : "Back to courses";
  const backTo = libraryBookMatch ? ROUTE_LIBRARY_BOOKS : virtualMatch ? ROUTE_VIRTUALS : ROUTE_HOME;
  const { state, logout } = useAppContext();
  const isVicarious = !!state?.isVicarious;
  const generalItems = isVicarious ? GENERAL.filter((item) => item.label !== "Create") : GENERAL;
  const user = state?.user || {};
  const name =
    [user.first_name, user.last_name].filter(Boolean).join(" ") || "Guest";
  const chosenAvatar = avatars.find((a) => a.pathName === user.avatar) || {};

  return (
    <>
      {showCloseButton && onClose && (
        <div className={`flex items-center justify-end pt-4 ${compact ? "px-2" : "px-5"}`}>
          <button
            type='button'
            onClick={onClose}
            aria-label='Close navigation'
            className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light'
          >
            <ion-icon name='close-outline' className='text-xl'></ion-icon>
          </button>
        </div>
      )}

      {/* Brand */}
      <div className={`flex items-center gap-2 py-5 ${compact ? "justify-center px-2" : "px-5"}`}>
        <img
          src={zapohtehLogo}
          alt='Logo'
          className='h-8 w-8 rounded-lg object-contain'
        />
        <span className={compact ? "sr-only" : "text-lg font-bold text-dr-text"}>Zapohteh</span>
      </div>

      <nav className='min-h-0 flex-1 overflow-y-auto px-3'>
        {studyMatch && (
          <Link
            to={backTo}
            onClick={onClose}
            aria-label={backLabel}
            title={backLabel}
            className={`mb-2 flex items-center gap-3 rounded-xl py-2 text-sm font-medium text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text ${compact ? "justify-center" : "px-3"}`}
          >
            <ion-icon name='chevron-back-outline' className='text-lg'></ion-icon>
            <span className={compact ? "sr-only" : ""}>{backLabel}</span>
          </Link>
        )}
        {!compact && <SectionLabel>General</SectionLabel>}
        <div className='flex flex-col gap-1'>
          {generalItems.map((item) => {
            if (!item.children) return <NavItem key={item.label} item={item} onClick={onClose} compact={compact} />;
            const open = isMenuOpen(item);
            return (
              <div key={item.label}>
                <button
                  type='button'
                  onClick={() => toggleMenu(item)}
                  aria-expanded={open}
                  title={compact ? item.label : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl py-2 text-left text-sm font-medium transition-colors ${compact ? "justify-center px-0" : "px-3"} ${isMenuActive(item) ? "text-dr-accent" : "text-dr-text-muted hover:bg-dr-surface-light"}`}
                >
                  <ion-icon name={item.icon} className='text-lg' aria-hidden='true' />
                  <span className={compact ? "sr-only" : "flex-1"}>{item.label}</span>
                  {!compact && <ion-icon name={open ? "chevron-down-outline" : "chevron-forward-outline"} aria-hidden='true' />}
                </button>
                {open && <div className={`mt-1 flex flex-col gap-1 ${compact ? "" : "ml-4 border-l border-dr-border pl-2"}`}>
                  {item.children.map((child) => <NavItem key={child.label} item={child} onClick={onClose} compact={compact} />)}
                </div>}
              </div>
            );
          })}
        </div>
        {notesMatch && (
          <div className='mt-4 border-t border-dr-border pt-3'>
            <button
              type='button'
              onClick={onNotesToggle}
              aria-expanded={notesOpen}
              title={libraryBookMatch ? 'Book notes' : 'Course notes'}
              className={`flex w-full items-center gap-3 rounded-xl py-2 text-left text-sm font-medium text-dr-text-muted transition-colors hover:bg-dr-surface-light ${compact ? "justify-center px-0" : "px-3"}`}
            >
              <ion-icon name='document-text-outline' className='text-lg'></ion-icon>
              <span className={compact ? "sr-only" : "flex-1"}>{libraryBookMatch ? 'Book notes' : 'Course notes'}</span>
            </button>
            {touchHighlight && <button type='button' onClick={touchHighlight.onToggle} aria-label='Touch highlighter' aria-expanded={touchHighlight.open} title='Touch highlighter' className={`flex w-full items-center gap-3 rounded-xl py-2 text-left text-sm font-medium text-dr-text-muted transition-colors hover:bg-dr-surface-light ${compact ? "justify-center px-0" : "px-3"}`}>
              <ion-icon name='color-wand-outline' className='text-lg' />
              <span className={compact ? "sr-only" : "flex-1"}>Touch highlighter</span>
            </button>}
          </div>
        )}
      </nav>

      <div className='border-t border-dr-border px-3 py-3'>
        {!isVicarious && (
          <>
            <NavItem item={{ label: "Settings", icon: "settings-outline" }} compact={compact} />
            <button
              type='button'
              aria-label={compact ? `Account: ${name}` : undefined}
              title={compact ? "Account" : undefined}
              onClick={() => {
                if (onClose) onClose();
                navigate(ROUTE_USERS_ME);
              }}
              className={`mt-2 flex w-full items-center gap-3 rounded-xl py-2 text-left transition-colors hover:bg-dr-surface-light ${compact ? "justify-center px-0" : "px-3"}`}
            >
              <div className='flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light text-sm font-semibold text-dr-accent'>
                {chosenAvatar.image ? (
                  <img
                    src={chosenAvatar.image}
                    alt={name}
                    className='h-full w-full object-cover'
                  />
                ) : (
                  name.charAt(0).toUpperCase()
                )}
              </div>
              <div className={compact ? "sr-only" : "min-w-0"}>
                <p className='truncate text-sm font-semibold text-dr-text'>
                  {name}
                </p>
                <p className='truncate text-xs text-dr-text-muted'>
                  {user.username || "Not signed in"}
                </p>
              </div>
            </button>

            <button
              type='button'
              onClick={logout}
              title={compact ? "Log out" : undefined}
              className={`mt-2 flex w-full items-center gap-3 rounded-xl py-2 text-left text-sm font-medium text-dr-danger transition-colors hover:bg-dr-danger/10 ${compact ? "justify-center px-0" : "px-3"}`}
            >
              <ion-icon name='log-out-outline' className='text-base'></ion-icon>
              <span className={compact ? "sr-only" : ""}>Log out</span>
            </button>
          </>
        )}
        {studyMatch && (
          <button
            type='button'
            onClick={onExpandToggle}
            aria-label={compact ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!compact}
            title={compact ? "Expand navigation" : "Collapse navigation"}
            className={`mt-2 flex w-full items-center gap-3 rounded-xl py-2 text-sm font-medium text-dr-text-muted transition-colors hover:bg-dr-surface-light ${compact ? "justify-center px-0" : "px-3"}`}
          >
            <span className='flex items-center' aria-hidden='true'>
              <ion-icon name={compact ? "chevron-forward-outline" : "chevron-back-outline"} className='text-base'></ion-icon>
              <ion-icon name={compact ? "chevron-forward-outline" : "chevron-back-outline"} className='-ml-2 text-base'></ion-icon>
            </span>
            {!compact && <span>Collapse navigation</span>}
          </button>
        )}
      </div>
    </>
  );
};

export const Sidebar = ({ onClose, compact = false, notesOpen = false, searchNoteId, onNotesToggle, onExpandToggle, touchHighlight }) => {
  const courseMatch = useMatch(`${ROUTE_LEARN}/:topic`);
  const virtualMatch = useMatch(`${ROUTE_VIRTUAL_READER}/:topic`);
  const libraryMatch = useMatch(`${ROUTE_LIBRARY}/:bookName`);
  const libraryBookMatch = libraryMatch && /^[1-9]\d*-/.test(libraryMatch.params.bookName);
  const studyMatch = courseMatch || virtualMatch;
  const bookId = libraryBookMatch ? /^([1-9]\d*)-/.exec(libraryMatch.params.bookName)?.[1] : null;
  const notesMatch = studyMatch || bookId;

  return (
    <aside className='flex h-full w-full shrink-0 flex-col overflow-hidden border-r border-dr-border bg-dr-surface'>
      {notesMatch && (notesOpen || touchHighlight?.open) ? (
        <>
          <div className='flex shrink-0 items-center gap-2 border-b border-dr-border px-4 py-4'>
            <button
              type='button'
              onClick={touchHighlight?.open ? touchHighlight.onToggle : onNotesToggle}
              aria-label='Back to navigation'
              title='Back to navigation'
              className='flex h-9 w-9 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text'
            >
              <ion-icon name='chevron-back-outline' className='text-xl'></ion-icon>
            </button>
            <h2 className='flex-1 font-semibold text-dr-text'>{touchHighlight?.open ? "Touch highlighter" : bookId ? "Book notes" : "Course notes"}</h2>
            {onClose && (
              <button
                type='button'
                onClick={onClose}
                aria-label='Close navigation'
                className='flex h-9 w-9 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light'
              >
                <ion-icon name='close-outline' className='text-xl'></ion-icon>
              </button>
            )}
          </div>
          <div className='min-h-0 flex-1 overflow-y-auto px-3 pt-3'>
            {touchHighlight?.open ? <TouchHighlightPanel highlights={touchHighlight.highlights} selectedId={touchHighlight.selectedId} onSelect={touchHighlight.onSelect} onCreated={touchHighlight.onCreated} onReady={touchHighlight.onReady} /> : <NotesPanel key={bookId ? `book-${bookId}` : `course-${studyMatch.params.topic}`} bookId={bookId} topic={studyMatch?.params.topic} searchNoteId={searchNoteId} />}
          </div>
        </>
      ) : (
        <SidebarNav onClose={onClose} showCloseButton compact={compact} notesOpen={notesOpen} onNotesToggle={onNotesToggle} onExpandToggle={onExpandToggle} touchHighlight={touchHighlight} />
      )}
    </aside>
  );
};
