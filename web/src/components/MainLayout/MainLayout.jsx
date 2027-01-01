import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useMatch } from "react-router-dom";
import { ROUTE_LEARN, ROUTE_LIBRARY, ROUTE_VIRTUAL_READER } from "@constants";
import { Sidebar } from "./Sidebar/Sidebar";
import { Topbar } from "./Topbar/Topbar";

const MIN_SIDEBAR_WIDTH = 230;
const MAX_SIDEBAR_WIDTH = 600;
const DEFAULT_NOTES_WIDTH = 350;

const clampWidth = (width, maxWidth = MAX_SIDEBAR_WIDTH) =>
  Math.max(Math.min(MIN_SIDEBAR_WIDTH, maxWidth), Math.min(maxWidth, width));

const ResizeHandle = ({ width, onResize, mobile = false, compact = false }) => {
  const drag = useRef(null);
  const maxWidth = mobile
    ? Math.min(MAX_SIDEBAR_WIDTH, window.innerWidth - 16)
    : MAX_SIDEBAR_WIDTH;
  const currentWidth = compact ? 64 : clampWidth(width, maxWidth);

  const resize = (nextWidth) => {
    if (compact && nextWidth <= 64) return;
    onResize(clampWidth(nextWidth, maxWidth));
  };

  return (
    <div
      role='separator'
      aria-label='Resize study sidebar'
      aria-orientation='vertical'
      aria-valuemin={compact ? 64 : Math.min(MIN_SIDEBAR_WIDTH, maxWidth)}
      aria-valuemax={maxWidth}
      aria-valuenow={currentWidth}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { x: event.clientX, width: currentWidth };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        if (drag.current)
          resize(drag.current.width + event.clientX - drag.current.x);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          resize(currentWidth + (event.key === "ArrowRight" ? 10 : -10));
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          resize(
            event.key === "Home"
              ? compact
                ? 64
                : MIN_SIDEBAR_WIDTH
              : maxWidth,
          );
        }
      }}
      className='group absolute inset-y-0 right-0 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center outline-none hover:bg-dr-accent/20 focus-visible:bg-dr-accent/30'
    >
      <span
        aria-hidden='true'
        className='h-10 w-0.5 rounded-full bg-dr-border group-hover:bg-dr-accent group-focus-visible:bg-dr-accent'
      />
    </div>
  );
};

export const MainLayout = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopNotesOpen, setDesktopNotesOpen] = useState(false);
  const [mobileNotesOpen, setMobileNotesOpen] = useState(false);
  const [desktopNavExpanded, setDesktopNavExpanded] = useState(false);
  const [mobileNavExpanded, setMobileNavExpanded] = useState(false);
  const [desktopNotesWidth, setDesktopNotesWidth] =
    useState(DEFAULT_NOTES_WIDTH);
  const [mobileNotesWidth, setMobileNotesWidth] = useState(DEFAULT_NOTES_WIDTH);
  const [desktopNavWidth, setDesktopNavWidth] = useState(MIN_SIDEBAR_WIDTH);
  const [mobileNavWidth, setMobileNavWidth] = useState(MIN_SIDEBAR_WIDTH);
  const [readingProgress, setReadingProgress] = useState(null);
  const [contentHeader, setContentHeader] = useState(null);
  const [touchDevice, setTouchDevice] = useState(
    () => window.matchMedia("(any-pointer: coarse)").matches,
  );
  const [touchPanelOpen, setTouchPanelOpen] = useState(false);
  const [touchHighlightActive, setTouchHighlightActive] = useState(false);
  const [touchHighlightData, setTouchHighlightData] = useState({
    highlights: [],
    selectedId: null,
  });
  const { pathname, state: locationState, key: locationKey } = useLocation();
  const studyMatch = useMatch(`${ROUTE_LEARN}/:topic`);
  const virtualMatch = useMatch(`${ROUTE_VIRTUAL_READER}/:topic`);
  const libraryMatch = useMatch(`${ROUTE_LIBRARY}/:bookName`);
  const libraryBookMatch =
    libraryMatch && /^[1-9]\d*-/.test(libraryMatch.params.bookName);
  const isStudyPage = !!(studyMatch || virtualMatch || libraryBookMatch);
  const isLessonPage = !!(studyMatch || virtualMatch);

  useEffect(() => {
    const media = window.matchMedia("(any-pointer: coarse)");
    const change = (event) => setTouchDevice(event.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    setTouchPanelOpen(false);
    setTouchHighlightActive(false);
    setTouchHighlightData({ highlights: [], selectedId: null });
    setContentHeader(null);
  }, [pathname]);

  useEffect(() => {
    if (!isStudyPage) {
      setDesktopNotesOpen(false);
      setMobileNotesOpen(false);
      setDesktopNavExpanded(false);
      setMobileNavExpanded(false);
    }
  }, [isStudyPage]);

  useEffect(() => {
    if (isStudyPage && locationState?.searchNoteId) {
      setDesktopNotesOpen(true);
      if (window.matchMedia("(max-width: 767px)").matches) {
        setMobileNotesOpen(true);
        setMobileMenuOpen(true);
      }
    }
  }, [locationKey, locationState, isStudyPage]);

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    setMobileNotesOpen(false);
    setMobileNavExpanded(false);
    setTouchPanelOpen(false);
  };

  // The course reading view owns its right-hand navigation panel; ask it to close
  // whenever the touch highlighter takes over so the two panels never overlap.
  const closeCourseNavigation = () => {
    window.dispatchEvent(new CustomEvent("zapohteh-close-course-nav"));
  };

  const touchHighlight =
    isLessonPage && touchDevice
      ? {
          ...touchHighlightData,
          open: touchPanelOpen,
          active: touchHighlightActive,
          onToggle: () => {
            if (touchHighlightActive) {
              setTouchHighlightActive(false);
              return;
            }
            closeCourseNavigation();
            setTouchPanelOpen((open) => !open);
            setDesktopNotesOpen(false);
            setMobileNotesOpen(false);
          },
          onSelect: (id) => {
            setTouchHighlightData((current) => ({ ...current, selectedId: id }));
            touchHighlightData.onSelect?.(id);
            closeCourseNavigation();
            setTouchHighlightActive(true);
            setTouchPanelOpen(false);
            setMobileMenuOpen(false);
            setDesktopNotesOpen(false);
          },
          onCreated: (highlight) => {
            setTouchHighlightData((current) => ({ ...current, selectedId: highlight.id }));
            touchHighlightData.onCreated?.(highlight);
            closeCourseNavigation();
            setTouchHighlightActive(true);
            setTouchPanelOpen(false);
            setMobileMenuOpen(false);
            setDesktopNotesOpen(false);
          },
        }
      : null;
  const desktopPanelOpen = desktopNotesOpen || touchPanelOpen;
  const mobilePanelOpen = mobileNotesOpen || touchPanelOpen;

  return (
    <div className='min-h-screen bg-dr-bg'>
      <div className='flex min-h-screen'>
        {/* Desktop sidebar */}
        <div
          className='sticky top-0 z-[var(--layer-layout)] hidden h-screen shrink-0 self-start nav:block'
          style={{
            width: isStudyPage
              ? desktopPanelOpen
                ? desktopNotesWidth
                : desktopNavExpanded
                  ? desktopNavWidth
                  : 64
              : 280,
          }}
        >
          <Sidebar
            compact={isStudyPage && !desktopNavExpanded}
            notesOpen={desktopNotesOpen}
            searchNoteId={locationState?.searchNoteId}
            onNotesToggle={() => {
              setTouchPanelOpen(false);
              setDesktopNotesOpen((open) => !open);
            }}
            onExpandToggle={() => {
              setDesktopNavExpanded((expanded) => !expanded);
              if (desktopNavExpanded) setDesktopNotesOpen(false);
            }}
            touchHighlight={touchHighlight}
          />
          {isStudyPage && (
            <ResizeHandle
              compact={!desktopPanelOpen && !desktopNavExpanded}
              width={
                desktopPanelOpen
                  ? desktopNotesWidth
                  : desktopNavExpanded
                    ? desktopNavWidth
                    : 64
              }
              onResize={(width) => {
                if (desktopPanelOpen) setDesktopNotesWidth(width);
                else {
                  setDesktopNavWidth(width);
                  setDesktopNavExpanded(true);
                }
              }}
            />
          )}
        </div>

        {/* Mobile drawer */}
        {mobileMenuOpen && (
          <>
            <div
              className='fixed inset-0 z-[var(--layer-drawer)] bg-dr-text/50 backdrop-blur-sm nav:hidden'
              onClick={closeMobileMenu}
            />
            <div
              id='main-navigation'
              className={`fixed left-0 top-0 z-[var(--layer-drawer)] h-full nav:hidden ${mobileNotesOpen ? "w-full" : "max-w-[calc(100vw-1rem)]"}`}
              style={
                mobileNotesOpen
                  ? undefined
                  : {
                      width: isStudyPage
                        ? mobilePanelOpen
                          ? mobileNotesWidth
                          : mobileNavExpanded
                            ? mobileNavWidth
                            : 64
                        : 256,
                    }
              }
            >
              <Sidebar
                onClose={closeMobileMenu}
                compact={isStudyPage && !mobileNavExpanded}
                notesOpen={mobileNotesOpen}
                searchNoteId={locationState?.searchNoteId}
                onNotesToggle={() => {
                  setTouchPanelOpen(false);
                  setMobileNotesOpen((open) => !open);
                }}
                onExpandToggle={() => {
                  setMobileNavExpanded((expanded) => !expanded);
                  if (mobileNavExpanded) setMobileNotesOpen(false);
                }}
                touchHighlight={touchHighlight}
              />
              {isStudyPage && !mobileNotesOpen && (
                <ResizeHandle
                  mobile
                  compact={!mobilePanelOpen && !mobileNavExpanded}
                  width={
                    mobilePanelOpen
                      ? mobileNotesWidth
                      : mobileNavExpanded
                        ? mobileNavWidth
                        : 64
                  }
                  onResize={(width) => {
                    if (mobilePanelOpen) setMobileNotesWidth(width);
                    else {
                      setMobileNavWidth(width);
                      setMobileNavExpanded(true);
                    }
                  }}
                />
              )}
            </div>
          </>
        )}

        <div className='flex min-w-0 flex-1 flex-col'>
          <div className='sticky top-0 z-[var(--layer-layout)]'>
            <Topbar
              onMenuToggle={() => {
                if (!mobileMenuOpen) setMobileNavExpanded(true);
                setMobileMenuOpen((open) => !open);
              }}
              isMenuOpen={mobileMenuOpen}
              readingProgress={
                isStudyPage && readingProgress?.pathname === pathname
                  ? readingProgress
                  : null
              }
              contentHeader={contentHeader}
              isContentPage={isStudyPage}
            />
          </div>
          <main
            className={
              isStudyPage
                ? "w-full min-w-0 flex-1"
                : "mx-auto w-full max-w-[100rem] min-w-0 flex-1 px-4 py-6 lg:px-8"
            }
          >
            <Outlet
              context={{
                setReadingProgress,
                setContentHeader,
                mobileMenuOpen,
                touchHighlightActive: touchDevice && touchHighlightActive,
                setTouchHighlightActive,
                setTouchHighlightData,
              }}
            />
          </main>
        </div>
      </div>
    </div>
  );
};
