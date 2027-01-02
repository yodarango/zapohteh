/* eslint-disable react/prop-types */
import { memo, useState, useEffect, useRef, useCallback, useMemo, useLayoutEffect } from "react";
import {
  useParams,
  useNavigate,
  useLocation,
  useOutletContext,
} from "react-router-dom";
import { marked } from "marked";
import {
  ContentRating,
  CompletionButton,
} from "@components/shared";
import {
  Button,
  Confetti,
  Loading,
  Thumbnail,
  ConfirmationModal,
  Modal,
  TextArea,
  Tooltip,
} from "@ds";
import {
  API_GET_TOPIC,
  API_POST_CHAPTER_IMAGE,
  API_GET_READING_PROGRESS,
  API_VIRTUAL_CHECKPOINT,
  API_VIRTUAL_PAGES,
  API_VIRTUAL_READING_POSITION,
  API_POST_READING_PROGRESS,
  API_GET_SUBJECTS,
  API_GET_COURSE_SUBJECTS,
  API_DELETE_COURSE,
  API_GET_COURSE_HIGHLIGHTS,
  API_PUT_COURSE_HIGHLIGHTS,
  API_GET_HIGHLIGHTS,
  API_POST_COURSE_SHARE,
  API_BASE,
  ROUTE_VIRTUAL_READER,
  ROUTE_COURSES,
  ROUTE_VIRTUALS,
  ROUTE_CREATE_QUEUE,
  isVirtualSource,
  lessonPath,
  getLayerZIndex,
  // Narrate feature disabled for now — unused
  // TANJREEN_API_URL,
  // TANJREEN_API_KEY,
} from "@constants";
import { splitChapters } from "./splitChapters";
import { indexVirtualWords } from "./virtualWords";
import { GardenNoteInput } from "../../components/GardenNoteInput";
import { GardenText } from "../../components/GardenText";
import { GardenBacklinks } from "../../components/GardenBacklinks";
import { NotePhotoButton } from "../../components/NotePhotoButton";
import { findHighlightMatches } from "./highlightMatches";
import { findHighlightById, removeHighlightById, replaceHighlightById } from "./highlightIdentity";
import { ChatWidget } from "./ChatWidget";
import { CollaborateModal } from "./CollaborateModal";
import { NarrationSettingsModal } from "./NarrationSettingsModal";
import { CourseEditModal } from "../courses/CourseEditModal";
import { LessonAssets } from "./LessonAssets";
import { TouchHighlighter } from "./TouchHighlighter";
import { NotesPanel } from "./NotesPanel";
import { ReaderSettings } from "./reader/ReaderSettings";
import { loadReaderSettings, readerThemeVars } from "./reader/readerPrefs";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

// Number of stored pages fetched at a time for the paged Virtual reader.
const PAGE_SIZE = 50;

// turns a chapter title into a DOM id that can be used as an anchor target
const chapterSlug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Plain text used for in-book search: renders markdown then strips markup.
const markdownPlainText = (markdown) => {
  if (!markdown) return "";
  const doc = new DOMParser().parseFromString(marked.parse(markdown), "text/html");
  return doc.body.textContent || "";
};

// The reader scroller uses `scroll-behavior: smooth`, but resume/prepend jumps
// must land instantly so the reader never visibly slides from page one to the
// saved page. Temporarily switch the scroller to auto for a single assignment.
const setScrollLeftInstant = (scroller, left) => {
  if (!scroller) return;
  scroller.style.scrollBehavior = "auto";
  scroller.scrollLeft = left;
  scroller.style.scrollBehavior = "";
};

// Keep the reading DOM in place when unrelated state (such as a toast) changes.
const ReadingMarkdown = memo(function ReadingMarkdown({ html }) {
  return (
    <div
      className='research-content'
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});

const ReadingHeading = memo(function ReadingHeading({ title }) {
  return (
    <h4
      data-reading-heading
      className='mb-2 text-xl font-bold text-blue-500/80'
    >
      {title}
    </h4>
  );
});

const CourseNavigation = ({
  chapters,
  readChapters,
  onChapterClick,
  actions,
  isOpen,
  onToggle,
  showToggle = true,
  virtual = false,
  assets,
  completion,
  onCompletionChange,
}) => {
  const [activeTab, setActiveTab] = useState("chapters");

  return (
    <div
      className={`course-nav flex min-h-0 flex-1 flex-col gap-3 ${isOpen ? "w-full" : "w-12 shrink-0"}`}
    >
      {showToggle && (
        <button
          type='button'
          onClick={onToggle}
          aria-label={isOpen ? "Collapse course panel" : "Expand course panel"}
          aria-expanded={isOpen}
          title={isOpen ? "Collapse course panel" : "Expand course panel"}
          className={`flex h-10 shrink-0 items-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light ${isOpen ? "justify-end px-3" : "justify-center"}`}
        >
          <ion-icon
            name={isOpen ? "chevron-forward-outline" : "chevron-back-outline"}
            className='text-xl'
          />
        </button>
      )}
      <div
        aria-label='Course panel sections'
        className={`flex shrink-0 gap-1 ${isOpen ? "flex-row" : "flex-col"}`}
      >
        {[
          {
            id: "chapters",
            label: virtual ? "Sections" : "Chapters",
            icon: "list-outline",
          },
          {
            id: "actions",
            label: "Actions",
            icon: "ellipsis-horizontal-outline",
          },
          ...(assets
            ? [{ id: "assets", label: "Assets", icon: "attach-outline" }]
            : []),
        ].map((tab) => (
          <button
            key={tab.id}
            type='button'
            onClick={() => {
              setActiveTab(tab.id);
              if (!isOpen) onToggle();
            }}
            aria-label={tab.label}
            aria-pressed={activeTab === tab.id}
            title={tab.label}
            className={`flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors ${isOpen ? "flex-1 px-0.5" : "w-full"} ${activeTab === tab.id ? "bg-dr-accent-light text-dr-accent" : "text-dr-text-muted hover:bg-dr-surface-light"}`}
          >
            <ion-icon name={tab.icon} className='shrink-0 text-base' />
            {isOpen && <span className='course-nav-tab-label'>{tab.label}</span>}
          </button>
        ))}
      </div>
      {completion && (
        <CompletionButton
          kind={virtual ? "virtual" : "course"}
          id={completion}
          byTitle
          action
          visible={activeTab === "actions"}
          showLabel={isOpen}
          onStatusChange={onCompletionChange}
        />
      )}
      {activeTab === "chapters" ? (
        <ul className='flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'>
          {chapters.map((chapter, index) => {
            const isRead = !virtual && readChapters.has(index);
            return (
              <li key={index}>
                <button
                  type='button'
                  onClick={() => onChapterClick(index)}
                  aria-label={`${virtual ? "Section" : "Chapter"} ${index + 1}: ${chapter.title}${isRead ? ", read" : ""}`}
                  title={chapter.title}
                  className={`flex w-full items-center gap-2 rounded-lg py-1.5 text-left text-sm text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text ${isOpen ? "px-2" : "justify-center"}`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs ${isRead ? "bg-dr-success font-bold text-white" : "border border-dr-border bg-dr-surface font-medium text-dr-text-muted"}`}
                  >
                    {index + 1}
                  </span>
                  {isOpen && (
                    <span className='min-w-0 break-words'>{chapter.title}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : activeTab === "assets" ? (
        <div hidden={!isOpen} className='min-h-0 flex-1 overflow-y-auto'>
          {assets}
        </div>
      ) : (
        <div className='flex flex-col gap-2'>
          {actions.map((action) => (
            <button
              key={action.id || action.label}
              type='button'
              onClick={action.onClick}
              disabled={action.disabled}
              aria-label={`${action.label}${action.completed ? ", previously completed" : ""}${action.description ? `, ${action.description}` : ""}`}
              aria-busy={action.progress !== undefined || undefined}
              title={
                action.description
                  ? `${action.label} — ${action.description}`
                  : action.label
              }
              className={`relative isolate flex min-h-10 items-center gap-2 overflow-hidden rounded-xl border text-sm font-semibold transition-colors ${action.progress !== undefined ? "disabled:opacity-100" : "disabled:opacity-50"} ${isOpen ? "w-full px-3 py-2" : "w-12 justify-center"} ${action.danger ? "border-dr-danger text-dr-danger hover:bg-dr-danger/10" : "border-dr-border bg-dr-surface text-dr-text hover:bg-dr-surface-light"}`}
            >
              {action.progress !== undefined && (
                <span
                  role='progressbar'
                  aria-label='Virtual cleanup progress'
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={action.progress}
                  aria-valuetext={action.description}
                  className='pointer-events-none absolute inset-0 -z-10'
                >
                  <span
                    className='absolute inset-y-0 left-0 bg-green-100 transition-[width] duration-700 ease-out motion-reduce:transition-none'
                    style={{ width: `${action.progress}%` }}
                  />
                </span>
              )}
              <span className='relative shrink-0 leading-none'>
                <ion-icon name={action.icon} className='text-lg' />
                {action.completed && !isOpen && <span aria-hidden='true' className='absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-dr-success text-white'><ion-icon name='checkmark-outline' className='text-xs' /></span>}
              </span>
              {isOpen && (
                <span className='relative min-w-0 text-left'>
                  <span className='block'>{action.label}</span>
                  {action.description && (
                    <span className='block text-xs font-normal text-dr-text-muted'>
                      {action.description}
                    </span>
                  )}
                </span>
              )}
              {isOpen && action.completed && <span aria-hidden='true' className='ml-auto flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-dr-success text-white'><ion-icon name='checkmark-outline' className='text-xs' /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/* *************************************************************************************************
 * Renders the assembled markdown research for a single topic, split into chapters so each chapter
 * heading can carry a "Create summary image" button. Clicking the button asks the backend to
 * generate a summarizing image and returns the updated content, which is re-rendered in place.
 * *************************************************************************************************
 */
export const LearnView = () => {
  const { topic: routeTopic } = useParams();
  const navigate = useNavigate();
  const { pathname, state: locationState, key: locationKey } = useLocation();
  const outletContext = useOutletContext();
  const setReadingProgress = outletContext?.setReadingProgress;
  const setContentHeader = outletContext?.setContentHeader;
  const {
    touchHighlightActive,
    setTouchHighlightActive,
    setTouchHighlightData,
  } = outletContext || {};
  const { showToast, state, closeLearnMenu } = useAppContext();
  const isVicarious = !!state?.isVicarious;

  // tracks whether the "x" key is currently held down, so the user can
  // press x while selecting text to copy it without opening the note modal
  const xKeyHeld = useRef(false);

  const [content, setContent] = useState("");
  const [courseDatabaseId, setCourseDatabaseId] = useState(null);
  const [creationReview, setCreationReview] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [bibliography, setBibliography] = useState("");
  const [coverImagePath, setCoverImagePath] = useState("");
  const [courseLanguage, setCourseLanguage] = useState("");
  const [materialType, setMaterialType] = useState("");
  const [author, setAuthor] = useState("");
  const [source, setSource] = useState("");
  const [revision, setRevision] = useState("");
  const [checkpoint, setCheckpoint] = useState(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState(null);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [cleanupJob, setCleanupJob] = useState(null);
  const [startingCleanup, setStartingCleanup] = useState(false);
  const cleanupSubmitting = useRef(false);
  const observedCleanup = useRef(null);
  const [narrationJob, setNarrationJob] = useState(null);
  const [startingNarration, setStartingNarration] = useState(false);
  const [narrationStatusLoaded, setNarrationStatusLoaded] = useState(false);
  const [showNarrationSettings, setShowNarrationSettings] = useState(false);
  const narrationSubmitting = useRef(false);
  const observedNarration = useRef(null);
  const readingRef = useRef(null);
  const checkpointRequest = useRef(null);
  const [showCompletionConfetti, setShowCompletionConfetti] = useState(false);
  const [assetCompleted, setAssetCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lessonError, setLessonError] = useState("");
  const loadedTopic = useRef(null);
  const openedEditLocation = useRef(null);
  // topic we have already auto-scrolled to its first unread chapter for
  const autoScrolledTopic = useRef(null);
  // titles of chapters whose images are currently being generated
  const [generating, setGenerating] = useState(new Set());
  // zero-based indices of chapters that have been marked as read
  const [readChapters, setReadChapters] = useState(new Set());
  // all available subjects and the ids currently assigned to this course
  const [subjects, setSubjects] = useState([]);
  const [courseSubjectIds, setCourseSubjectIds] = useState(new Set());
  // token of the public share link when the lesson is shared, "" otherwise
  const [shareToken, setShareToken] = useState("");
  // pending + accepted collaborators, loaded alongside the lesson domain data
  const [collaboratorCount, setCollaboratorCount] = useState(0);
  // caller's role on this lesson: "owner" or "collaborator" (drives which
  // management controls are rendered)
  const [role, setRole] = useState("owner");
  const [showCollaborateModal, setShowCollaborateModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isChaptersOpen, setIsChaptersOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [highlights, setHighlights] = useState([]);
  const highlightSession = useRef({
    topic: null,
    confirmed: [],
    pending: [],
    running: false,
    ready: false,
  });
  const [userHighlights, setUserHighlights] = useState([]);
  const [touchHighlightId, setTouchHighlightId] = useState(null);
  const [showHighlightPopup, setShowHighlightPopup] = useState(false);
  const [highlightValidationAttempted, setHighlightValidationAttempted] =
    useState(false);
  const [pendingHighlight, setPendingHighlight] = useState(null);
  const [highlightNote, setHighlightNote] = useState("");
  const [editingHighlight, setEditingHighlight] = useState(null);
  const [viewingNote, setViewingNote] = useState(null);
  const chapterRefs = useRef([]);
  // Page-based e-book state for Virtuals.
  const [virtualPages, setVirtualPages] = useState([]);
  const [virtualChapters, setVirtualChapters] = useState([]);
  const [virtualPageCount, setVirtualPageCount] = useState(0);
  const [virtualPDFPageCount, setVirtualPDFPageCount] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const pageRefs = useRef([]);
  // Windowed loading state: only PAGE_SIZE pages are mounted at once and the
  // window grows as the reader approaches either edge.
  const windowStartRef = useRef(1);
  const pendingScrollAdjustRef = useRef(0);
  const pendingJumpRef = useRef(null);
  const pageLoadBusyRef = useRef(false);
  const pagesTopicRef = useRef(null);

  // Immersive reader preferences (persisted) and UI state for Virtuals.
  const [readerPrefs, setReaderPrefs] = useState(loadReaderSettings);
  const [readerChrome, setReaderChrome] = useState(true);
  const [readerPanel, setReaderPanel] = useState(null); // null | "aa" | "toc" | "notes" | "search" | "more"
  const [readerInfoOpen, setReaderInfoOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchCleanupRef = useRef(null);
  const setReaderPref = useCallback((patch) => {
    setReaderPrefs((current) => ({ ...current, ...patch }));
  }, []);

  const topic = routeTopic || "";
  const isAuthenticated = state.isAuthenticated;
  const isVirtual = isVirtualSource(source);
  // The Virtual reader lives outside the dashboard chrome (no sidebar/topbar), so
  // detect it from the route rather than from the not-yet-loaded source field.
  const isVirtualReaderPage = pathname.startsWith(`${ROUTE_VIRTUAL_READER}/`);

  // Returns the table-of-contents title that owns a stored page number.
  const chapterTitleForPage = (pageNumber) => {
    const chapter = virtualChapters.find(
      (entry) => pageNumber >= entry.startPage && pageNumber <= entry.endPage,
    );
    return chapter ? chapter.title : `Page ${pageNumber}`;
  };
  const isPageReader = isVirtual && virtualPages.length > 0;

  // Persist reader preferences (theme/font/size/spacing/margins) locally.
  useEffect(() => {
    try {
      localStorage.setItem("zapohteh-virtual-reader", JSON.stringify(readerPrefs));
    } catch {
      // ignore storage failures
    }
  }, [readerPrefs]);

  // Reset reader-only UI when a different topic is opened.
  useEffect(() => {
    setReaderChrome(true);
    setReaderPanel(null);
    setReaderInfoOpen(false);
    setSearchQuery("");
    searchCleanupRef.current?.();
    searchCleanupRef.current = null;
  }, [routeTopic]);

  // Fetch one window of pages. mode "append" grows the end of the loaded window,
  // "prepend" grows the beginning (adjusting scroll so the visible page stays
  // put), and "replace" swaps the window (used for resume and jumps).
  const fetchWindow = useCallback(
    async (offset, { mode = "append", jumpToPage = null, signal = null } = {}) => {
      if (pageLoadBusyRef.current) return;
      pageLoadBusyRef.current = true;
      try {
        const response = await fetch(
          `${API_VIRTUAL_PAGES}?topic=${encodeURIComponent(routeTopic)}&offset=${offset}&limit=${PAGE_SIZE}`,
          { headers: authHeaders(), signal },
        );
        const result = await response.json();
        if (pagesTopicRef.current !== routeTopic) return;
        if (!response.ok || !result.success || !result.data) {
          throw new Error(result.error || "Could not load pages");
        }
        const incoming = result.data.pages || [];
        if (mode === "replace") {
          if (incoming.length) windowStartRef.current = incoming[0].pageNumber;
          setVirtualPages(incoming);
          if (jumpToPage) pendingJumpRef.current = jumpToPage;
        } else if (mode === "prepend") {
          if (!incoming.length) return;
          const scroller = readingRef.current;
          const width = scroller?.clientWidth || 1;
          pendingScrollAdjustRef.current += incoming.length * width;
          windowStartRef.current = incoming[0].pageNumber;
          setVirtualPages((current) => [...incoming, ...current]);
        } else {
          setVirtualPages((current) => {
            const seen = new Set(current.map((page) => page.pageNumber));
            return [
              ...current,
              ...incoming.filter((page) => !seen.has(page.pageNumber)),
            ];
          });
        }
      } catch (error) {
        if (error.name !== "AbortError")
          showToast({ type: "danger", message: error.message });
      } finally {
        pageLoadBusyRef.current = false;
      }
    },
    [routeTopic, showToast],
  );

  // Turn to a specific (absolute) page, loading its window first if necessary.
  const goToPage = useCallback(
    (pageNumber) => {
      const total = virtualPageCount || 1;
      const target = Math.max(1, Math.min(total, pageNumber));
      closeLearnMenu();
      setReaderPanel(null);

      const index = target - windowStartRef.current;
      const scroller = readingRef.current;
      const element = pageRefs.current[target];
      if (index >= 0 && index < virtualPages.length && scroller && element) {
        element.scrollTop = 0;
        scroller.scrollTo({ left: element.offsetLeft, behavior: "smooth" });
        setCurrentPage(target);
        return;
      }
      const offset = Math.max(
        0,
        Math.floor((target - 1) / PAGE_SIZE) * PAGE_SIZE,
      );
      fetchWindow(offset, { mode: "replace", jumpToPage: target });
    },
    [virtualPageCount, virtualPages.length, closeLearnMenu, fetchWindow],
  );

  // Keep the current page in sync as the reader scrolls between pages. The
  // loaded window may start after page one, so map the visual index back to an
  // absolute page number.
  const handleReaderScroll = useCallback(() => {
    const scroller = readingRef.current;
    if (!scroller) return;
    const width = scroller.clientWidth || 1;
    const index = Math.max(1, Math.round(scroller.scrollLeft / width) + 1);
    const page = Math.max(
      1,
      Math.min(virtualPageCount || 1, windowStartRef.current + index - 1),
    );
    setCurrentPage(page);
  }, [virtualPageCount]);

  // Adjust horizontal scroll after prepending pages so the visible page stays put.
  useLayoutEffect(() => {
    const scroller = readingRef.current;
    const delta = pendingScrollAdjustRef.current;
    if (scroller && delta) {
      setScrollLeftInstant(scroller, scroller.scrollLeft + delta);
      pendingScrollAdjustRef.current = 0;
    }
  });

  // After a window swap (resume or TOC/search jump), land on the requested page.
  useLayoutEffect(() => {
    const target = pendingJumpRef.current;
    if (!target || loading) return;
    const scroller = readingRef.current;
    const element = pageRefs.current[target];
    if (!scroller || !element) return;
    pendingJumpRef.current = null;
    element.scrollTop = 0;
    setScrollLeftInstant(scroller, element.offsetLeft);
    setCurrentPage(target);
  }, [virtualPages, loading]);

  // Extend the loaded window as the reader approaches either edge.
  useEffect(() => {
    if (!isPageReader || loading) return;
    const windowStart = windowStartRef.current;
    const windowEnd = windowStart + virtualPages.length;
    // Only extend when the reader is actually inside the loaded range.
    if (currentPage < windowStart || currentPage >= windowEnd) return;
    const hasMore = virtualPageCount > 0 && windowEnd <= virtualPageCount;
    const hasEarlier = windowStart > 1;
    if (hasMore && currentPage >= windowEnd - 2) {
      fetchWindow(windowEnd - 1);
    } else if (hasEarlier && currentPage <= windowStart + 1) {
      fetchWindow(Math.max(0, windowStart - 1 - PAGE_SIZE), {
        mode: "prepend",
      });
    }
  }, [
    isPageReader,
    loading,
    virtualPages.length,
    virtualPageCount,
    currentPage,
    fetchWindow,
  ]);

  // Remember the last-read page so a later visit resumes where the reader left off.
  useEffect(() => {
    if (!isPageReader || isVicarious || !currentPage) return;
    const timer = setTimeout(() => {
      fetch(
        `${API_VIRTUAL_READING_POSITION}?topic=${encodeURIComponent(topic)}`,
        {
          method: "PUT",
          headers: { ...authHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ pageNumber: currentPage }),
        },
      ).catch(() => {
        // A transient save failure must not interrupt reading.
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [isPageReader, isVicarious, currentPage, topic]);

  useEffect(() => {
    setTouchHighlightId(null);
  }, [routeTopic]);

  useEffect(() => {
    if (!setTouchHighlightData) return;
    setTouchHighlightData({
      highlights: userHighlights,
      selectedId: touchHighlightId,
      onSelect: setTouchHighlightId,
      onCreated: (highlight) => {
        setUserHighlights((current) => [...current, highlight]);
        setTouchHighlightId(highlight.id);
      },
    });
  }, [setTouchHighlightData, userHighlights, touchHighlightId]);

  useEffect(() => {
    setShowCompletionConfetti(false);
    setAssetCompleted(false);
  }, [routeTopic]);

  useEffect(() => {
    if (!showCompletionConfetti) return;
    const timer = setTimeout(() => setShowCompletionConfetti(false), 5000);
    return () => clearTimeout(timer);
  }, [showCompletionConfetti]);

  useEffect(() => {
    if (
      !loading &&
      routeTopic &&
      isVirtualSource(source) &&
      !pathname.startsWith(`${ROUTE_VIRTUAL_READER}/`)
    ) {
      navigate(lessonPath(routeTopic, source), { replace: true });
    }
  }, [loading, routeTopic, source, pathname, navigate]);
  const canCheckpoint = isVirtual && !!revision;
  const currentCheckpoint =
    canCheckpoint && checkpoint?.revision === revision ? checkpoint : null;
  const checkpointPercent = currentCheckpoint
    ? Math.floor(
        ((currentCheckpoint.wordIndex + 1) * 100) / currentCheckpoint.wordCount,
      )
    : 0;
  const checkpointUrl = `${API_VIRTUAL_CHECKPOINT}?topic=${encodeURIComponent(topic)}`;

  const cleanupUrl = `${API_BASE}/virtual-cleanup?topic=${encodeURIComponent(topic)}`;
  const cleanupRunning = startingCleanup || cleanupJob?.status === "running";
  const cleanupProgress = Math.max(
    0,
    Math.min(100, Number(cleanupJob?.progress) || 0),
  );
  const cleanupRemaining = Number.isFinite(cleanupJob?.remainingSeconds)
    ? cleanupJob.remainingSeconds
    : null;
  const cleanupTimeLeft =
    cleanupRemaining === null
      ? "Estimating time left…"
      : cleanupRemaining < 60
        ? `~${cleanupRemaining}s left`
        : `~${Math.ceil(cleanupRemaining / 60)} min left`;
  const cleanupDescription = startingCleanup
    ? "Starting…"
    : cleanupJob?.phase === "queued"
      ? "Preparing cleanup…"
      : cleanupJob?.phase === "finalizing"
        ? "Saving cleaned content…"
        : `${cleanupProgress}% complete · ${cleanupTimeLeft}`;

  useEffect(() => {
    setCleanupJob(null);
    setStartingCleanup(false);
    observedCleanup.current = null;
    if (!isVirtual || role !== "owner" || isVicarious) return;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      const previousRequest = observedCleanup.current;
      try {
        const response = await fetch(cleanupUrl, {
          headers: authHeaders(),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(
            result.errors || result.error || "Could not check cleanup status",
          );
        if (cleanupSubmitting.current || observedCleanup.current !== previousRequest) {
          if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
          return;
        }
        const job = result.data;
        setCleanupJob(job);
        const previous = observedCleanup.current;
        if (
          previous?.id === job.id &&
          previous.status === "running" &&
          job.status !== "running"
        ) {
          if (job.status === "completed") {
            const topicResponse = await fetch(
              `${API_GET_TOPIC}?name=${encodeURIComponent(topic)}`,
              { headers: authHeaders(), signal: controller.signal },
            );
            const updated = await topicResponse.json();
            if (!topicResponse.ok || !updated.success)
              throw new Error(
                "Cleanup finished. Reload to see the cleaned content.",
              );
            setContent(updated.data.content || "");
            setBibliography(updated.data.bibliography || "");
            setRevision(updated.data.revision || "");
            setCheckpoint(null);
            setSelectedCheckpoint(null);
            try {
              const pagesResponse = await fetch(
                `${API_VIRTUAL_PAGES}?topic=${encodeURIComponent(topic)}&offset=0&limit=${PAGE_SIZE}`,
                { headers: authHeaders(), signal: controller.signal },
              );
              const pagesData = await pagesResponse.json();
              if (pagesResponse.ok && pagesData.success && pagesData.data) {
                setVirtualPages(pagesData.data.pages || []);
                setVirtualChapters(pagesData.data.chapters || []);
                setVirtualPageCount(pagesData.data.pageCount || 0);
                setVirtualPDFPageCount(pagesData.data.pdfPageCount ?? null);
                windowStartRef.current = 1;
                pendingJumpRef.current = 1;
                setCurrentPage(1);
              }
            } catch {
              // A transient pages refresh must not hide the success toast.
            }
            showToast({
              type: "success",
              message: "Virtual cleaned up. Your reading checkpoint was reset.",
            });
          } else {
            showToast({
              type: "danger",
              message:
                job.error ||
                "Cleanup failed. Your original content was preserved.",
            });
          }
        }
        observedCleanup.current = job;
      } catch (error) {
        if (error.name === "AbortError") return;
        // A temporary status failure must not stop monitoring an active job.
        if (observedCleanup.current?.status === "running")
          showToast({ type: "danger", message: error.message });
      }
      if (!controller.signal.aborted)
        timer = setTimeout(
          poll,
          observedCleanup.current?.status === "running" ? 1000 : 4000,
        );
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [cleanupUrl, isVirtual, role, topic, showToast, isVicarious]);

  const cleanUpVirtual = async () => {
    if (cleanupSubmitting.current || cleanupRunning) return;
    cleanupSubmitting.current = true;
    setStartingCleanup(true);
    try {
      const response = await fetch(cleanupUrl, {
        method: "POST",
        headers: authHeaders(),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.errors || result.error || "Could not start cleanup",
        );
      setCleanupJob(result.data);
      observedCleanup.current = result.data;
      showToast({
        type: "success",
        message:
          "Cleanup started. You can leave this page while it runs.",
      });
    } catch (error) {
      showToast({ type: "danger", message: error.message });
    } finally {
      cleanupSubmitting.current = false;
      setStartingCleanup(false);
    }
  };

  const narrationUrl = `${API_BASE}/virtual-narration?topic=${encodeURIComponent(topic)}`;
  const narrationRunning =
    startingNarration || narrationJob?.status === "running";
  const narrationProgress = Math.max(
    0,
    Math.min(100, Number(narrationJob?.progress) || 0),
  );
  const narrationSeconds = narrationJob?.remainingSeconds;
  const narrationTime = Number.isFinite(narrationSeconds)
    ? narrationSeconds < 60
      ? `~${narrationSeconds}s left`
      : `~${Math.ceil(narrationSeconds / 60)} min left`
    : "Estimating time left…";
  const narrationDescription =
    startingNarration || narrationJob?.phase === "queued"
      ? "Starting in Tangereen…"
      : narrationJob?.phase === "sanitizing"
        ? "Sanitizing text for narration…"
        : narrationJob?.phase === "translating"
          ? "Translating text for narration…"
          : narrationJob?.phase === "concatenating"
            ? "Joining the full MP3…"
            : narrationJob?.phase === "saving"
              ? "Saving the finished MP3…"
              : `${narrationProgress}% complete · ${narrationTime}`;
  const narrationAudioUrl = narrationJob?.audioUrl
    ? `${API_BASE.replace(/\/api\/?$/, "")}${narrationJob.audioUrl}?v=${encodeURIComponent(narrationJob.id || "saved")}`
    : "";

  useEffect(() => {
    setNarrationJob(null);
    setStartingNarration(false);
    setNarrationStatusLoaded(false);
    setShowNarrationSettings(false);
    narrationSubmitting.current = false;
    observedNarration.current = null;
    if (!isVirtual) return;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      const previousRequest = observedNarration.current;
      try {
        const response = await fetch(narrationUrl, {
          headers: authHeaders(),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(
            result.error || result.errors || "Could not check narration status",
          );
        // A poll started before submission must not overwrite the newly accepted job.
        if (
          narrationSubmitting.current ||
          observedNarration.current !== previousRequest
        ) {
          if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
          return;
        }
        const job = result.data;
        setNarrationJob(job);
        setNarrationStatusLoaded(true);
        const previous = observedNarration.current;
        if (
          previous?.id === job.id &&
          previous.status === "running" &&
          job.status !== "running"
        ) {
          showToast({
            type: job.status === "completed" ? "success" : "danger",
            message:
              job.status === "completed"
                ? "Full narration saved to this Virtual’s sounds folder."
                : job.error || "Narration failed. Please try again.",
          });
        }
        observedNarration.current = job;
      } catch (error) {
        if (error.name === "AbortError") return;
        // Keep monitoring across transient network/server restarts.
      }
      if (!controller.signal.aborted)
        timer = setTimeout(
          poll,
          observedNarration.current?.status === "running" ? 1000 : 4000,
        );
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [narrationUrl, isVirtual, showToast]);

  const narrateVirtual = async (settings) => {
    if (
      narrationSubmitting.current ||
      observedNarration.current?.status === "running" ||
      narrationRunning ||
      cleanupRunning
    )
      return;
    narrationSubmitting.current = true;
    setStartingNarration(true);
    try {
      const response = await fetch(narrationUrl, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(settings),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.error || result.errors || "Could not start narration",
        );
      setNarrationJob(result.data);
      observedNarration.current = result.data;
      setShowNarrationSettings(false);
      showToast({
        type: "success",
        message:
          "Narration started in Tangereen with your selected settings. You can leave this page while it runs.",
      });
    } catch (error) {
      showToast({ type: "danger", message: error.message });
    } finally {
      narrationSubmitting.current = false;
      setStartingNarration(false);
    }
  };

  useEffect(() => {
    setIsChaptersOpen(false);
  }, [routeTopic]);

  // The touch highlighter (launched from the sidebar) asks the reading view to
  // close its right-hand navigation panel so the two panels never overlap.
  useEffect(() => {
    const close = () => {
      setIsChaptersOpen(false);
      closeLearnMenu();
    };
    window.addEventListener("zapohteh-close-course-nav", close);
    return () => window.removeEventListener("zapohteh-close-course-nav", close);
  }, [closeLearnMenu]);

  const renderMarkdownWithHighlights = useCallback(
    (markdown, chapter = "") => {
      if (!markdown) return "";
      const html = marked.parse(markdown);
      if (!highlights.length) return html;

      const relevant = chapter
        ? highlights.filter((h) => h.chapter === chapter)
        : highlights.filter((h) => !h.chapter);
      if (!relevant.length) return html;

      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");
      const body = doc.body;

      relevant.forEach(
        ({
          id,
          text,
          highlightId,
          chapter: chapterName,
          note,
          color: directColor,
          label,
        }) => {
          if (!text) return;
          const userHighlight = userHighlights.find(
            (h) => h.id === highlightId,
          );
          const color = directColor || userHighlight?.color || "#ffeb3b";
          const highlightLabel = label || userHighlight?.label || "";
          const walker = doc.createTreeWalker(
            body,
            NodeFilter.SHOW_TEXT,
            null,
            false,
          );
          const textNodes = [];
          let contentText = "";
          let previousBlock = null;
          let node;
          while ((node = walker.nextNode())) {
            if (node.parentElement?.closest("mark.highlight, script, style")) {
              contentText += "\0";
              continue;
            }
            const block = node.parentElement?.closest(
              "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th",
            );
            if (previousBlock && block !== previousBlock) contentText += "\n";
            const start = contentText.length;
            contentText += node.textContent;
            textNodes.push({ node, start, end: contentText.length });
            previousBlock = block;
          }

          const pieces = [];
          findHighlightMatches(contentText, text).forEach((ranges) => {
            const matchPieces = [];
            ranges.forEach(({ start, end }) => {
              textNodes.forEach((entry) => {
                if (entry.start >= end || entry.end <= start) return;
                matchPieces.push({
                  node: entry.node,
                  start: Math.max(start, entry.start) - entry.start,
                  end: Math.min(end, entry.end) - entry.start,
                });
              });
            });
            if (matchPieces.length) {
              matchPieces[matchPieces.length - 1].showActions = true;
              pieces.push(...matchPieces);
            }
          });

          // Process backwards so offsets in each original text node stay valid.
          pieces
            .reverse()
            .forEach(({ node: textNode, start, end, showActions }) => {
              textNode.splitText(end);
              const selected = textNode.splitText(start);
              const mark = doc.createElement("mark");
              mark.className =
                "highlight rounded-md px-1 py-0.5 box-decoration-clone font-normal";
              if (id) mark.setAttribute("data-course-highlight-id", String(id));
              mark.style.backgroundColor = color;
              selected.parentNode.replaceChild(mark, selected);
              mark.appendChild(selected);
              if (note) mark.setAttribute("title", note);
              if (!showActions) return;

              const actions = doc.createElement("span");
              actions.className =
                "ml-1 inline-flex whitespace-nowrap align-middle items-center gap-1";

              {
                const editBtn = doc.createElement("button");
                editBtn.className =
                  "highlight-edit inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-dr-accent text-white text-[10px] leading-none";
                if (id) editBtn.setAttribute("data-course-highlight-id", String(id));
                else editBtn.disabled = true;
                editBtn.setAttribute("aria-label", "Edit highlight");
                editBtn.setAttribute("title", id ? "Edit highlight" : "Wait for the highlight to save");
                editBtn.innerHTML =
                  "<ion-icon name='create-outline'></ion-icon>";
                actions.appendChild(editBtn);
              }

              if (note) {
                const noteBtn = doc.createElement("button");
                noteBtn.className =
                  "highlight-note inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-dr-accent text-white text-[10px] leading-none";
                noteBtn.setAttribute("data-highlight-note", note);
                noteBtn.setAttribute("data-highlight-text", text);
                noteBtn.setAttribute(
                  "data-highlight-chapter",
                  chapterName || "",
                );
                noteBtn.setAttribute("data-highlight-label", highlightLabel);
                noteBtn.setAttribute("aria-label", "View note");
                noteBtn.setAttribute("title", "View note");
                noteBtn.innerHTML =
                  "<ion-icon name='document-outline'></ion-icon>";
                actions.appendChild(noteBtn);
              }

              {
                const deleteBtn = doc.createElement("button");
                deleteBtn.className =
                  "highlight-delete inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-dr-text text-dr-surface text-[10px] leading-none";
                if (id) deleteBtn.setAttribute("data-course-highlight-id", String(id));
                else deleteBtn.disabled = true;
                deleteBtn.setAttribute("aria-label", "Remove highlight");
                deleteBtn.setAttribute("title", id ? "Remove highlight" : "Wait for the highlight to save");
                deleteBtn.textContent = "×";
                actions.appendChild(deleteBtn);
              }

              mark.appendChild(actions);
            });
        },
      );

      return body.innerHTML;
    },
    [highlights, userHighlights],
  );

  const { intro, chapters } = useMemo(() => splitChapters(content), [content]);
  const renderedIntro = useMemo(
    () => renderMarkdownWithHighlights(intro),
    [intro, renderMarkdownWithHighlights],
  );
  const renderedChapters = useMemo(
    () =>
      chapters.map((chapter) =>
        renderMarkdownWithHighlights(chapter.body, chapter.title),
      ),
    [chapters, renderMarkdownWithHighlights],
  );

  // Pre-rendered page payloads for the paged Virtual reader. Keeping all pages
  // mounted is what lets the reading checkpoint and highlights index the whole
  // document while still presenting one page at a time.
  const renderedPages = useMemo(() => {
    if (!isPageReader) return [];
    return virtualPages.map((page) => {
      const chapter = virtualChapters.find(
        (entry) =>
          page.pageNumber >= entry.startPage && page.pageNumber <= entry.endPage,
      );
      const label = chapter ? chapter.title : `Page ${page.pageNumber}`;
      return {
        pageNumber: page.pageNumber,
        chapter: label,
        html: renderMarkdownWithHighlights(page.content, label),
      };
    });
  }, [isPageReader, virtualPages, virtualChapters, renderMarkdownWithHighlights]);

  // Precomputed plain text per page so in-book search stays fast while typing.
  const pagePlainTexts = useMemo(() => {
    if (!isPageReader) return [];
    return virtualPages.map((page) => markdownPlainText(page.content));
  }, [isPageReader, virtualPages]);

  // In-book search results (page + snippet), computed from the page model.
  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q || !isPageReader) return [];
    const lower = q.toLowerCase();
    const results = [];
    for (let i = 0; i < virtualPages.length; i++) {
      const page = virtualPages[i];
      const text = pagePlainTexts[i] || "";
      const hay = text.toLowerCase();
      let from = 0;
      let at;
      while ((at = hay.indexOf(lower, from)) !== -1) {
        const chapter = virtualChapters.find(
          (entry) =>
            page.pageNumber >= entry.startPage && page.pageNumber <= entry.endPage,
        );
        results.push({
          pageNumber: page.pageNumber,
          chapter: chapter ? chapter.title : `Page ${page.pageNumber}`,
          snippet: text.slice(Math.max(0, at - 60), at + q.length + 80),
        });
        from = at + q.length;
        if (results.length >= 200) break;
      }
      if (results.length >= 200) break;
    }
    return results;
  }, [searchQuery, isPageReader, virtualPages, virtualChapters, pagePlainTexts]);

  // Arrow keys turn pages in the paged reader.
  useEffect(() => {
    if (!isVirtual || !isPageReader) return undefined;
    const onKey = (event) => {
      const target = event.target;
      if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (event.shiftKey) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToPage(currentPage - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goToPage(currentPage + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVirtual, isPageReader, goToPage, currentPage]);

  const locatedSearchHighlight = useRef("");
  useEffect(() => {
    if (loading || !locationState?.searchHighlightId || !readingRef.current)
      return;
    if (locatedSearchHighlight.current === locationKey) return;
    const highlight = highlights.find(
      (item) => String(item.id) === String(locationState.searchHighlightId),
    );
    if (!highlight) return;
    const marker = [
      ...readingRef.current.querySelectorAll("mark[data-course-highlight-id]"),
    ].find(
      (item) =>
        item.getAttribute("data-course-highlight-id") === String(highlight.id),
    );
    if (marker) {
      marker.scrollIntoView({ block: "center" });
      locatedSearchHighlight.current = locationKey;
    } else if (highlight.chapter) {
      const index = chapters.findIndex(
        (chapter) => chapter.title === highlight.chapter,
      );
      if (chapterRefs.current[index]) {
        chapterRefs.current[index].scrollIntoView({ block: "start" });
        locatedSearchHighlight.current = locationKey;
      }
    }
  }, [
    loading,
    locationKey,
    locationState,
    highlights,
    chapters,
    renderedIntro,
    renderedChapters,
    renderedPages,
  ]);

  useEffect(() => {
    setCheckpoint(null);
    setSelectedCheckpoint(null);
    checkpointRequest.current = null;
    if (!canCheckpoint) return;
    const controller = new AbortController();
    fetch(checkpointUrl, { signal: controller.signal, headers: authHeaders() })
      .then((response) => response.json())
      .then((result) => {
        if (controller.signal.aborted || checkpointRequest.current) return;
        if (!result.success)
          throw new Error(result.error || "Could not load reading checkpoint");
        setCheckpoint(result.data);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          showToast({ type: "danger", message: error.message });
      });
    return () => {
      controller.abort();
      checkpointRequest.current?.abort();
    };
  }, [canCheckpoint, checkpointUrl, revision, showToast]);

  const getCheckpointRange = useCallback((saved) => {
    if (!readingRef.current || !saved) return null;
    const words = indexVirtualWords(readingRef.current);
    return words.count === saved.wordCount
      ? words.rangeFor(saved.wordIndex)
      : null;
  }, []);

  useEffect(() => {
    if (loading || !currentCheckpoint) return;
    const range = getCheckpointRange(currentCheckpoint);
    if (!range) return;
    const marker = document.createElement("ion-icon");
    marker.setAttribute("name", "bookmark");
    marker.setAttribute("role", "img");
    marker.setAttribute("aria-label", "Reading checkpoint");
    marker.setAttribute("title", "Reading checkpoint");
    marker.setAttribute("data-virtual-bookmark", "");
    marker.className = "virtual-bookmark";

    const end = range.endContainer;
    // Only split when the word ends inside a node; keep the original node for React.
    const tail =
      range.endOffset < end.length ? end.splitText(range.endOffset) : null;
    end.after(marker);
    return () => {
      marker.remove();
      if (tail && end.nextSibling === tail) {
        end.appendData(tail.data);
        tail.remove();
      }
    };
  }, [
    loading,
    currentCheckpoint,
    getCheckpointRange,
    renderedIntro,
    renderedChapters,
    renderedPages,
    bibliography,
  ]);

  const resumeCheckpoint = () => {
    const range = getCheckpointRange(currentCheckpoint);
    const reader = readingRef.current;
    if (!reader || !range) {
      showToast({
        type: "danger",
        message:
          "This checkpoint no longer matches the document. Set a new checkpoint to continue.",
      });
      return;
    }

    // In the paged reader the checkpoint lives inside a single page section;
    // turn to that page, then scroll the page vertically to the word.
    const node =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : range.startContainer;
    const pageSection = node?.closest?.("section[data-page-number]");
    if (isVirtual && pageSection) {
      const pageNumber = Number(pageSection.dataset.pageNumber);
      goToPage(pageNumber);
      requestAnimationFrame(() => {
        const rect = range.getBoundingClientRect();
        const pageRect = pageSection.getBoundingClientRect();
        const top =
          pageSection.scrollTop + (rect.top - pageRect.top) - pageSection.clientHeight / 3;
        pageSection.scrollTo?.({ top, behavior: "smooth" });
      });
      return;
    }

    reader.scrollTop +=
      range.getBoundingClientRect().top -
      reader.getBoundingClientRect().top -
      reader.clientHeight / 3;
  };

  const saveCheckpoint = async () => {
    if (!selectedCheckpoint || savingCheckpoint) return;
    const controller = new AbortController();
    checkpointRequest.current = controller;
    setSavingCheckpoint(true);
    try {
      const response = await fetch(checkpointUrl, {
        method: "PUT",
        signal: controller.signal,
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(selectedCheckpoint),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !result.success)
        throw new Error(result.error || "Could not save reading checkpoint");
      setCheckpoint(result.data);
      if (result.data?.firstCompletion) {
        window.dispatchEvent(
          new CustomEvent("asset-completion-saved", {
            detail: { kind: "virtual", topic: routeTopic, completed: true },
          }),
        );
        for (const target of result.data.targets || [])
          window.dispatchEvent(
            new CustomEvent("asset-completion-saved", {
              detail: {
                ...target,
                completed: true,
                started: target.kind === "book",
              },
            }),
          );
      }
      if (
        result.data?.firstCompletion &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        setShowCompletionConfetti(true);
      cancelPendingHighlight();
      showToast({ type: "success", message: "Reading checkpoint saved" });
    } catch (error) {
      if (!controller.signal.aborted)
        showToast({ type: "danger", message: error.message });
    } finally {
      setSavingCheckpoint(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "x" || e.key === "X") xKeyHeld.current = true;
    };
    const handleKeyUp = (e) => {
      if (e.key === "x" || e.key === "X") xKeyHeld.current = false;
    };
    // reset if the window loses focus so the state can't get stuck
    const handleBlur = () => {
      xKeyHeld.current = false;
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  useEffect(() => {
    if (!routeTopic) return;

    const controller = new AbortController();
    (async () => {
      setLoading(true);
      loadedTopic.current = null;
      setLessonError("");
      setContent("");
      setCourseDatabaseId(null);
      setCreationReview(null);
      setBibliography("");
      setRevision("");
      setSource("");
      setReadChapters(new Set());
      setCollaboratorCount(0);
      setHighlights([]);
      setVirtualPages([]);
      setVirtualChapters([]);
      setVirtualPageCount(0);
      setVirtualPDFPageCount(null);
      setCurrentPage(1);
      pageRefs.current = [];
      windowStartRef.current = 1;
      pendingScrollAdjustRef.current = 0;
      pendingJumpRef.current = null;
      pageLoadBusyRef.current = false;
      pagesTopicRef.current = routeTopic;
      const session = {
        topic: routeTopic,
        confirmed: [],
        pending: [],
        running: false,
        ready: false,
      };
      highlightSession.current = session;
      try {
        const [topicRes, progressRes, subjectsRes, courseSubjectsRes, pagesRes] =
          await Promise.all([
            fetch(`${API_GET_TOPIC}?name=${encodeURIComponent(routeTopic)}`, {
              signal: controller.signal,
              headers: authHeaders(),
            }),
            fetch(
              `${API_GET_READING_PROGRESS}?course=${encodeURIComponent(routeTopic)}`,
              { signal: controller.signal, headers: authHeaders() },
            ),
            fetch(API_GET_SUBJECTS, {
              signal: controller.signal,
              headers: authHeaders(),
            }),
            fetch(
              `${API_GET_COURSE_SUBJECTS}?course=${encodeURIComponent(routeTopic)}`,
              { signal: controller.signal, headers: authHeaders() },
            ),
            fetch(
              `${API_VIRTUAL_PAGES}?topic=${encodeURIComponent(routeTopic)}&offset=0&limit=${PAGE_SIZE}`,
              { signal: controller.signal, headers: authHeaders() },
            ),
          ]);
        const topicResult = await topicRes.json();
        const progressResult = await progressRes.json();
        const subjectsResult = await subjectsRes.json();
        const courseSubjectsResult = await courseSubjectsRes.json();
        const pagesResult = await pagesRes.json();

        if (!topicRes.ok || !topicResult.success || !topicResult.data) {
          throw new Error(
            String(
              topicResult.errors ||
                topicResult.error ||
                "Could not load this lesson",
            ),
          );
        } else {
          setContent(topicResult.data?.content || "");
          setCourseDatabaseId(topicResult.data?.databaseId || null);
          setBibliography(topicResult.data?.bibliography || "");
          setCoverImagePath(topicResult.data?.coverImagePath || "");
          setCourseLanguage(topicResult.data?.language || "");
          setMaterialType(topicResult.data?.materialType || "");
          setAuthor(topicResult.data?.author || "");
          setShareToken(topicResult.data?.shareToken || "");
          setCollaboratorCount(topicResult.data?.collaboratorCount ?? 0);
          setRole(topicResult.data?.role || "owner");
          setSource(topicResult.data?.source || "");
          setRevision(topicResult.data?.revision || "");
          if (pagesRes.ok && pagesResult.success && pagesResult.data) {
            const pageData = pagesResult.data;
            setVirtualPages(pageData.pages || []);
            setVirtualChapters(pageData.chapters || []);
            setVirtualPageCount(pageData.pageCount || 0);
            setVirtualPDFPageCount(pageData.pdfPageCount ?? null);
            windowStartRef.current = 1;
            const totalPages = pageData.pageCount || 0;
            const resumePage = Math.max(
              1,
              Math.min(totalPages || 1, pageData.lastPage || 1),
            );
            if (resumePage <= (pageData.pages || []).length) {
              setCurrentPage(resumePage);
              pendingJumpRef.current = resumePage;
            } else if (totalPages > 0) {
              await fetchWindow(
                Math.max(0, Math.floor((resumePage - 1) / PAGE_SIZE) * PAGE_SIZE),
                {
                  mode: "replace",
                  jumpToPage: resumePage,
                  signal: controller.signal,
                },
              );
            } else {
              setCurrentPage(1);
            }
          }
		  if (topicResult.data?.reviewRequired) {
		    setCreationReview({ id: topicResult.data.databaseId });
		    loadedTopic.current = routeTopic;
		    return;
		  }
        }

        if (progressResult.data && Array.isArray(progressResult.data)) {
          setReadChapters(new Set(progressResult.data.map((i) => Number(i))));
        }

        if (subjectsResult.data && Array.isArray(subjectsResult.data)) {
          setSubjects(subjectsResult.data);
        }

        if (
          courseSubjectsResult.data &&
          Array.isArray(courseSubjectsResult.data)
        ) {
          setCourseSubjectIds(
            new Set(courseSubjectsResult.data.map((s) => s.id)),
          );
        }

        // Load saved course highlights and user-defined highlights.
        try {
          const [highlightsRes, userHighlightsRes] = await Promise.all([
            fetch(
              `${API_GET_COURSE_HIGHLIGHTS}?topic=${encodeURIComponent(routeTopic)}`,
              { signal: controller.signal, headers: authHeaders() },
            ),
            fetch(API_GET_HIGHLIGHTS, {
              signal: controller.signal,
              headers: authHeaders(),
            }),
          ]);
          const highlightsResult = await highlightsRes.json();
          const userHighlightsResult = await userHighlightsRes.json();
          if (highlightsRes.ok && highlightsResult.data?.highlights) {
            session.confirmed = highlightsResult.data.highlights;
            session.ready = true;
            if (highlightSession.current === session)
              setHighlights(
                session.pending.reduce(
                  (items, operation) => operation.change(items),
                  session.confirmed,
                ),
              );
          }
          if (
            userHighlightsRes.ok &&
            Array.isArray(userHighlightsResult.data)
          ) {
            setUserHighlights(userHighlightsResult.data);
          }
        } catch {
          // ignore highlights loading errors
        }
        if (!controller.signal.aborted) loadedTopic.current = routeTopic;
      } catch (err) {
        if (err.name !== "AbortError") {
          setLessonError(err.message || "Could not load this lesson");
          showToast({
            type: "danger",
            message: err.message || "Something went wrong",
          });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [routeTopic, showToast, isAuthenticated, fetchWindow]);

  // When a course is reopened, scroll the reading pane to the first chapter that
  // still needs reading so the reader resumes where they left off.
  useEffect(() => {
    if (loading || isVirtual || loadedTopic.current !== routeTopic) return;
    // A deep link to a specific highlight takes priority over resuming reading.
    if (locationState?.searchHighlightId) return;
    if (autoScrolledTopic.current === routeTopic) return;
    autoScrolledTopic.current = routeTopic;
    if (readChapters.size === 0) return;
    const firstUnread = chapters.findIndex(
      (_, index) => !readChapters.has(index),
    );
    const target = chapterRefs.current[firstUnread];
    if (firstUnread >= 0 && target) {
      target.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, [loading, isVirtual, routeTopic, chapters, readChapters, locationState]);

  const openEditModal = useCallback(() => {
    setEditingCourse({
      id: topic,
      name: topic,
      source,
      language: courseLanguage,
      materialType,
      author,
      coverImagePath,
      subjects: subjects.filter((subject) => courseSubjectIds.has(subject.id)),
    });
  }, [topic, source, courseLanguage, materialType, author, coverImagePath, subjects, courseSubjectIds]);

  const handleCourseSaved = useCallback((saved) => {
    setCourseLanguage(saved.language || courseLanguage);
    if (saved.materialType != null) setMaterialType(saved.materialType);
    if (saved.author != null) setAuthor(saved.author);
    if (saved.subjectIds) setCourseSubjectIds(new Set(saved.subjectIds));
    if (saved.id && saved.id !== saved.previousId) {
      setEditingCourse(null);
      navigate(lessonPath(saved.id, source), { replace: true });
    }
  }, [courseLanguage, source, navigate]);

  useEffect(() => {
    if (loading || lessonError || loadedTopic.current !== routeTopic || role !== "owner" || !locationState?.openEdit || openedEditLocation.current === locationKey) return;
    openedEditLocation.current = locationKey;
    openEditModal();
  }, [loading, lessonError, routeTopic, role, locationState, locationKey, openEditModal]);

  // Report the lesson title/author to the header; the pencil opens the owner edit modal.
  useEffect(() => {
    if (loading || lessonError || !topic) { setContentHeader?.(null); return; }
    setContentHeader?.({
      kind: "course",
      title: topic,
      author: isVirtual ? author : "",
      editable: role === "owner" && !isVicarious && !creationReview,
      onEdit: openEditModal,
    });
  }, [setContentHeader, loading, lessonError, topic, isVirtual, author, role, isVicarious, creationReview, openEditModal]);

  const createImage = async (chapter) => {
    setGenerating((prev) => new Set(prev).add(chapter));
    try {
      const res = await fetch(API_POST_CHAPTER_IMAGE, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ topic, chapter }),
      });
      const result = await res.json();
      if (result.errors || !result.success) {
        const message = result.errors || "Failed to create summary image";
        showToast({
          type: "danger",
          message: String(message),
        });
      } else {
        const newContent = result.data?.content;
        if (newContent) setContent(newContent);
        showToast({
          type: "success",
          message: `Summary image created for "${chapter}"`,
        });
      }
    } catch (err) {
      const message = err.message || "Something went wrong";
      showToast({
        type: "danger",
        message: message,
      });
    } finally {
      setGenerating((prev) => {
        const next = new Set(prev);
        next.delete(chapter);
        return next;
      });
    }
  };

  const saveHighlights = (change, message = "Highlight saved") => {
    const session = highlightSession.current;
    if (!session.ready) {
      showToast({
        type: "danger",
        message:
          "Highlights could not be loaded. Reload the lesson before editing them.",
      });
      return false;
    }
    session.pending.push({ change, message });
    const render = () => {
      if (highlightSession.current === session)
        setHighlights(
          session.pending.reduce(
            (items, operation) => operation.change(items),
            session.confirmed,
          ),
        );
    };
    render();
    if (session.running) return true;
    session.running = true;
    (async () => {
      while (session.pending.length) {
        const operation = session.pending[0];
        const next = operation.change(session.confirmed);
        try {
          const res = await fetch(API_PUT_COURSE_HIGHLIGHTS, {
            method: "PUT",
            headers: authHeaders(),
            body: JSON.stringify({ topic: session.topic, highlights: next }),
          });
          const result = await res.json();
          if (!res.ok || !result.success || result.error || result.errors)
            throw new Error(
              result.error || result.errors || "Failed to save highlights",
            );
          session.confirmed = result.data?.highlights || next;
          window.dispatchEvent(
            new CustomEvent("course-highlights-saved", {
              detail: { topic: session.topic },
            }),
          );
        } catch (err) {
          showToast({
            type: "danger",
            message: err.message || "Failed to save highlights",
          });
        }
        session.pending.shift();
        render();
      }
      session.running = false;
    })();
    return true;
  };

  const savePendingHighlight = (withNote) => {
    setHighlightValidationAttempted(true);
    if (!pendingHighlight?.text?.trim() || !pendingHighlight?.highlightId)
      return;
    const newHighlight = {
      ...pendingHighlight,
      note: withNote ? highlightNote.trim() : "",
      isPrivate: !!pendingHighlight.isPrivate,
    };

    const original = editingHighlight;
    const change = original
      ? (items) => replaceHighlightById(items, original.id, newHighlight)
      : (items) => [...items, newHighlight];

    const accepted = saveHighlights(
      change,
      editingHighlight
        ? "Highlight updated"
        : withNote
          ? "Highlight and note saved"
          : "Highlight saved",
    );
    if (!accepted) return;
    setShowHighlightPopup(false);
    setEditingHighlight(null);
    setPendingHighlight(null);
    setHighlightNote("");
    setHighlightValidationAttempted(false);
  };

  const cancelPendingHighlight = () => {
    setSelectedCheckpoint(null);
    setShowHighlightPopup(false);
    setEditingHighlight(null);
    setPendingHighlight(null);
    setHighlightNote("");
    setHighlightValidationAttempted(false);
  };

  useEffect(() => {
    if (!showHighlightPopup) return;

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        cancelPendingHighlight();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showHighlightPopup]);

  const visibleReadCount = chapters.filter((_, index) =>
    readChapters.has(index),
  ).length;
  const progress = chapters.length
    ? Math.floor((visibleReadCount / chapters.length) * 100)
    : 0;

  useEffect(() => {
    if (
      !setReadingProgress ||
      loading ||
      (!assetCompleted && !isVirtual && chapters.length === 0)
    )
      return;
    const description = assetCompleted
      ? "Marked as read (100%)"
      : isVirtual
        ? checkpoint && !currentCheckpoint
          ? "This document changed. Select a word to set a new checkpoint."
          : currentCheckpoint
            ? `Reading checkpoint: ${checkpointPercent}%`
            : "Select a word in the document to set a reading checkpoint."
        : `${visibleReadCount} of ${chapters.length} chapters read (${progress}%)`;
    setReadingProgress({
      pathname,
      value: assetCompleted ? 100 : isVirtual ? checkpointPercent : progress,
      label: isVirtual ? "Virtual reading progress" : "Reading progress",
      description,
    });
    return () => setReadingProgress(null);
  }, [
    setReadingProgress,
    loading,
    isVirtual,
    assetCompleted,
    chapters.length,
    checkpoint,
    currentCheckpoint,
    checkpointPercent,
    visibleReadCount,
    progress,
    pathname,
  ]);

  if (isVirtualReaderPage) {
    const readerVars = readerThemeVars(readerPrefs);
    const backToVirtuals = (
      <button
        type='button'
        onClick={() => navigate(ROUTE_VIRTUALS)}
        className='mt-1 rounded-lg px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-80'
        style={{ color: "var(--vr-accent)", border: "1px solid var(--vr-border)" }}
      >
        Back to Virtuals
      </button>
    );

    if (loading) {
      return (
        <div
          className='virtual-reader fixed inset-0 flex items-center justify-center'
          style={readerVars}
          role='status'
          aria-live='polite'
        >
          <div className='flex flex-col items-center gap-4'>
            <span
              aria-hidden='true'
              className='block h-10 w-10 animate-spin rounded-full border-2'
              style={{ borderColor: "var(--vr-muted)", borderTopColor: "transparent" }}
            />
            <span className='text-sm font-medium' style={{ color: "var(--vr-muted)" }}>
              Loading…
            </span>
          </div>
        </div>
      );
    }

    if (lessonError) {
      return (
        <div
          className='virtual-reader fixed inset-0 flex items-center justify-center px-6'
          style={readerVars}
          role='alert'
        >
          <div className='flex max-w-md flex-col items-center gap-4 text-center'>
            <h1 className='text-xl font-bold' style={{ color: "var(--vr-text)" }}>
              Unable to load Virtual
            </h1>
            <p className='text-sm' style={{ color: "var(--vr-muted)" }}>
              {lessonError}
            </p>
            {backToVirtuals}
          </div>
        </div>
      );
    }

    if (isVirtual && !isPageReader) {
      return (
        <div
          className='virtual-reader fixed inset-0 flex items-center justify-center px-6'
          style={readerVars}
        >
          <div className='flex max-w-md flex-col items-center gap-4 text-center'>
            <h1 className='text-xl font-bold' style={{ color: "var(--vr-text)" }}>
              Content not available
            </h1>
            <p className='text-sm' style={{ color: "var(--vr-muted)" }}>
              This Virtual uses an older format that the reader no longer supports.
            </p>
            {backToVirtuals}
          </div>
        </div>
      );
    }
  }

  if (loading) {
    return (
      <div className='flex justify-center py-20'>
        <Loading size={40} />
      </div>
    );
  }

  if (lessonError) {
    return (
      <div
        role='alert'
        className='m-6 rounded-2xl border border-dr-border bg-dr-surface p-6'
      >
        <h1 className='text-xl font-bold'>Unable to load lesson</h1>
        <p className='mt-3 text-sm text-dr-text-muted'>{lessonError}</p>
        <Button
          type='button'
          secondary
          className='mt-4'
          onClick={() => window.location.reload()}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (creationReview) {
    const markReviewed = async () => {
      setReviewBusy(true);
      try {
        const response = await fetch(`${API_BASE}/creation-review/${creationReview.id}`, { method: "POST", headers: authHeaders() });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.errors || "Could not mark reviewed");
        window.location.reload();
      } catch (err) { showToast({ type: "danger", message: err.message }); }
      finally { setReviewBusy(false); }
    };
    return <section className='m-6 space-y-4 rounded-2xl border border-amber-300 bg-dr-surface p-6'>
      <h1 className='text-xl font-bold'>{routeTopic}</h1>
      <p className='text-sm'>Creation had a failed or interrupted step. Review the available content and check the creation queue before unlocking actions.</p>
      <div className='flex flex-wrap gap-3'><Button primary type='button' disabled={reviewBusy} onClick={markReviewed}>Mark as reviewed</Button><Button secondary type='button' onClick={() => navigate(ROUTE_CREATE_QUEUE)}>Open creation queue</Button></div>
      {content && <div className='research-content' dangerouslySetInnerHTML={{ __html: marked.parse(content) }} />}
    </section>;
  }

  const usedChapterIds = new Set();
  const chapterIds = chapters.map((chapter) => {
    const base = chapterSlug(chapter.title) || "chapter";
    let id = base;
    let suffix = 1;
    while (usedChapterIds.has(id)) id = `${base}-${suffix++}`;
    usedChapterIds.add(id);
    return id;
  });

  const toggleRead = async (chapterIndex) => {
    if (isVirtual) return;
    const nextRead = !readChapters.has(chapterIndex);
    setReadChapters((prev) => {
      const next = new Set(prev);
      if (nextRead) next.add(chapterIndex);
      else next.delete(chapterIndex);
      return next;
    });

    try {
      const response = await fetch(API_POST_READING_PROGRESS, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          course: topic,
          chapterIndex,
          read: nextRead,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.errors || "Failed to save reading progress");
      }
      if (result.data?.firstCompletion) {
        window.dispatchEvent(
          new CustomEvent("asset-completion-saved", {
            detail: { kind: "course", topic: routeTopic, completed: true },
          }),
        );
        for (const target of result.data.targets || [])
          window.dispatchEvent(
            new CustomEvent("asset-completion-saved", {
              detail: {
                ...target,
                completed: true,
                started: target.kind === "book",
              },
            }),
          );
      }
      if (
        result.data?.firstCompletion &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        setShowCompletionConfetti(true);
      showToast({
        type: "success",
        message: nextRead ? "Marked as read" : "Marked as unread",
      });
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to save reading progress",
      });
      // revert on error
      setReadChapters((prev) => {
        const next = new Set(prev);
        if (nextRead) next.delete(chapterIndex);
        else next.add(chapterIndex);
        return next;
      });
    }
  };

  const scrollToChapter = (chapterIndex) => {
    const element = chapterRefs.current[chapterIndex];
    if (element) {
      element.scrollIntoView({ behavior: "auto", block: "start" });
    }
    closeLearnMenu();
  };

  const toggleReaderPanel = (id) => {
    setReaderPanel((current) => (current === id ? null : id));
    setReaderChrome(true);
  };

  const clearSearchMarks = () => {
    searchCleanupRef.current?.();
    searchCleanupRef.current = null;
  };

  // Highlights every occurrence of a query on one page and scrolls to the first
  // hit. Temporary marks are cleaned up before the next search.
  const highlightSearchInPage = (pageNumber, query) => {
    clearSearchMarks();
    const q = query.trim();
    if (!q) return;
    const section = pageRefs.current[pageNumber];
    const root = section?.querySelector?.(".research-content");
    if (!root) return;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let contentText = "";
    let previousBlock = null;
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest?.("mark.highlight, mark.reader-search-hit, script, style")) {
        contentText += "\0";
        continue;
      }
      const block = node.parentElement?.closest?.(
        "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th",
      );
      if (previousBlock && block !== previousBlock) contentText += "\n";
      const start = contentText.length;
      contentText += node.textContent;
      textNodes.push({ node, start, end: contentText.length });
      previousBlock = block;
    }

    const needle = q.toLowerCase();
    const lower = contentText.toLowerCase();
    const pieces = [];
    let from = 0;
    let at;
    while ((at = lower.indexOf(needle, from)) !== -1) {
      pieces.push({ start: at, end: at + q.length });
      from = at + q.length;
      if (pieces.length > 200) break;
    }
    if (!pieces.length) return;

    pieces.reverse().forEach(({ start, end }) => {
      textNodes.forEach((entry) => {
        if (entry.start >= end || entry.end <= start) return;
        const s = Math.max(start, entry.start) - entry.start;
        const e = Math.min(end, entry.end) - entry.start;
        if (s >= e) return;
        entry.node.splitText(e);
        const selected = entry.node.splitText(s);
        const mark = document.createElement("mark");
        mark.className = "reader-search-hit";
        selected.parentNode.replaceChild(mark, selected);
        mark.appendChild(selected);
      });
    });

    const firstHit = root.querySelector("mark.reader-search-hit");
    if (firstHit) {
      const rect = firstHit.getBoundingClientRect();
      const pageRect = section.getBoundingClientRect();
      section.scrollTo?.({
        top:
          section.scrollTop + (rect.top - pageRect.top) - section.clientHeight / 3,
        behavior: "smooth",
      });
    }

    searchCleanupRef.current = () => {
      root.querySelectorAll("mark.reader-search-hit").forEach((mark) => {
        mark.replaceWith(document.createTextNode(mark.textContent));
      });
    };
  };

  const goToSearchResult = (result) => {
    goToPage(result.pageNumber);
    requestAnimationFrame(() => {
      highlightSearchInPage(result.pageNumber, searchQuery);
    });
  };

  // Enables the public share link for this lesson and copies it to the
  // clipboard. Sharing an already shared lesson copies the existing link.
  const shareCourse = async () => {
    try {
      const res = await fetch(
        `${API_POST_COURSE_SHARE}/${encodeURIComponent(topic)}/share`,
        { method: "POST", headers: authHeaders() },
      );
      const result = await res.json();
      if (!result.success || !result.data?.shareToken) {
        throw new Error(result.error || "Failed to create share link");
      }
      const token = result.data.shareToken;
      setShareToken(token);
      const link = `${window.location.origin}/share/${token}`;
      try {
        await navigator.clipboard.writeText(link);
        showToast({
          type: "success",
          message: "Share link copied to clipboard",
        });
      } catch {
        // clipboard is unavailable (e.g. insecure origin): show the link instead
        showToast({ type: "success", message: link });
      }
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to create share link",
      });
    }
  };

  // Disables the public share link for this lesson.
  const unshareCourse = async () => {
    try {
      const res = await fetch(
        `${API_POST_COURSE_SHARE}/${encodeURIComponent(topic)}/share`,
        { method: "DELETE", headers: authHeaders() },
      );
      const result = await res.json();
      if (!result.success) {
        throw new Error(result.error || "Failed to disable share link");
      }
      setShareToken("");
      showToast({ type: "success", message: "Share link disabled" });
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to disable share link",
      });
    }
  };

  const backendOrigin = API_BASE.startsWith("http")
    ? new URL(API_BASE).origin
    : window.location.origin;

  const downloadPDF = () => {
    const cover = coverImagePath
      ? `<img src="${coverImagePath.startsWith("/data/") ? backendOrigin + coverImagePath : coverImagePath}" alt="${topic}" style="max-width:100%; border-radius:0.75rem; margin:1rem 0;">`
      : "";
    const introHtml = intro ? marked.parse(intro) : "";
    const chaptersHtml = chapters
      .map(
        (chapter) => `
          <h2>${chapter.title}</h2>
          ${marked.parse(chapter.body)}
        `,
      )
      .join("");
    const bodyHtml = isPageReader
      ? virtualPages.map((page) => marked.parse(page.content)).join("")
      : `${introHtml}${chaptersHtml}`;
    const html = `
      <html>
        <head>
          <title>${topic}</title>
          <style>
            body { font-family: system-ui, sans-serif; color: #1d2333; max-width: 800px; margin: 2rem auto; padding: 1rem; }
            .research-content h1 { font-size: 2rem; font-weight: 700; margin: 1.5rem 0 0.75rem; }
            .research-content h2 { font-size: 1.5rem; font-weight: 700; margin: 1.25rem 0 0.5rem; }
            .research-content h3 { font-size: 1.25rem; font-weight: 600; margin: 1rem 0 0.5rem; }
            .research-content p { margin: 0.5rem 0; line-height: 1.7; }
            .research-content ul, .research-content ol { margin: 0.5rem 0; padding-left: 1.5rem; list-style: revert; }
            .research-content a { color: #2f6bff; text-decoration: underline; }
            .research-content code { background: rgba(15,23,42,0.06); padding: 0.1rem 0.3rem; border-radius: 0.25rem; }
            .research-content blockquote { border-left: 3px solid rgba(15,23,42,0.15); padding-left: 1rem; margin: 0.75rem 0; opacity: 0.85; }
            .research-content img { display: block; max-width: 100%; height: auto; border-radius: 0.75rem; margin: 1rem 0; }
            .research-content pre { background: rgba(15,23,42,0.06); padding: 0.75rem 1rem; border-radius: 0.5rem; overflow-x: auto; margin: 0.75rem 0; }
            .research-content pre code { background: transparent; padding: 0; }
            .research-content table { width: 100%; border-collapse: collapse; margin: 0.75rem 0; }
            .research-content th, .research-content td { border: 1px solid rgba(15,23,42,0.15); padding: 0.4rem 0.75rem; text-align: left; }
            .research-content th { background: rgba(15,23,42,0.05); font-weight: 600; }
            .research-content hr { border: none; border-top: 1px solid rgba(15,23,42,0.15); margin: 1rem 0; }
          </style>
        </head>
        <body>
          <h1>${topic}</h1>
          ${cover}
          <div class="research-content">${bodyHtml}${bibliography ? `<h2>Bibliography</h2>${marked.parse(bibliography)}` : ""}</div>
        </body>
      </html>
    `.replace(/src="\/data\//g, `src="${backendOrigin}/data/`);

    const win = window.open("", "_blank");
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
      win.close();
    }, 500);
  };

  /* Narrate feature disabled for now — unused
  const narrate = () => {
    if (!TANJREEN_API_KEY) {
      showToast({
        type: "danger",
        message: "Tanjreen API key is not configured",
      });
      return;
    }

    const text = content
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();

    const form = new FormData();
    form.append("bookTitle", topic || "Untitled");
    form.append("voice", "echo");
    form.append("text", text);

    const url = `${TANJREEN_API_URL}?apiKey=${encodeURIComponent(TANJREEN_API_KEY)}`;

    fetch(url, {
      method: "POST",
      mode: "no-cors",
      body: form,
    });

    showToast({ type: "info", message: "Narration request sent" });
  };
  */

  const handleDeleteCourse = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(
        `${API_DELETE_COURSE}/${encodeURIComponent(topic)}`,
        {
          method: "DELETE",
          headers: authHeaders(),
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error || "Failed to delete course");
      }
      showToast({ type: "success", message: "Course deleted" });
      navigate(isVirtual ? ROUTE_VIRTUALS : ROUTE_COURSES);
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to delete course",
      });
    } finally {
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  const deleteHighlight = (id) => {
    saveHighlights(
      (items) => removeHighlightById(items, id),
      "Highlight removed",
    );
  };

  const getChapterFromSelection = (selection) => {
    if (!selection.rangeCount) return "";
    const range = selection.getRangeAt(0);
    let node = range.commonAncestorContainer;
    if (node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }
    const pageSection = node.closest("section[data-page-number]");
    if (pageSection) {
      const pageNumber = Number(pageSection.dataset.pageNumber);
      return chapterTitleForPage(pageNumber);
    }
    const section = node.closest("section[data-chapter-index]");
    if (!section) return "";
    const chapter = chapters[Number(section.dataset.chapterIndex)];
    return chapter?.title || "";
  };

  const isSelectionInLesson = (selection) => {
    if (!selection.rangeCount) return false;
    const range = selection.getRangeAt(0);
    const startEl =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : range.startContainer;
    const endEl =
      range.endContainer.nodeType === Node.TEXT_NODE
        ? range.endContainer.parentElement
        : range.endContainer;
    return !!(
      startEl?.closest(".research-content") &&
      endEl?.closest(".research-content")
    );
  };

  const handleTextSelection = (e) => {
    if (touchHighlightActive) return;
    // hold x while selecting to copy text without opening the note modal
    if (xKeyHeld.current) return;

    const target =
      e.target.nodeType === Node.TEXT_NODE ? e.target.parentElement : e.target;
    if (target.closest(".highlight-delete")) return;
    if (target.closest(".highlight-edit")) return;
    if (target.closest(".highlight-note")) return;

    const selection = window.getSelection();
    const text = selection.toString().trim();
    if (!text) return;

    let word = null;
    if (canCheckpoint && readingRef.current && virtualPages.length >= virtualPageCount) {
      const words = indexVirtualWords(readingRef.current);
      const wordIndex = words.selectedWord(selection);
      if (wordIndex >= 0)
        word = { revision, wordIndex, wordCount: words.count };
    }
    if (!word && !isSelectionInLesson(selection)) return;
    setSelectedCheckpoint(word);

    const chapter = getChapterFromSelection(selection);

    setPendingHighlight({ text, chapter, highlightId: null, isPrivate: false });
    setHighlightNote("");
    setEditingHighlight(null);
    setHighlightValidationAttempted(false);
    setShowHighlightPopup(true);
  };

  const handleContentClick = (e) => {
    const target =
      e.target.nodeType === Node.TEXT_NODE ? e.target.parentElement : e.target;
    const deleteBtn = target.closest(".highlight-delete");
    const editBtn = target.closest(".highlight-edit");
    const noteBtn = target.closest(".highlight-note");

    if (deleteBtn) {
      const id = deleteBtn.getAttribute("data-course-highlight-id");
      if (id) deleteHighlight(id);
      return;
    }

    if (editBtn) {
      setSelectedCheckpoint(null);
      const id = editBtn.getAttribute("data-course-highlight-id");
      const highlight = id && findHighlightById(highlights, id);
      if (!highlight) {
        showToast({ type: "danger", message: "Highlight no longer exists. Refresh and try again." });
        return;
      }
      setEditingHighlight(highlight);
      setPendingHighlight({ ...highlight });
      setHighlightNote(highlight.note || "");
      setHighlightValidationAttempted(false);
      setShowHighlightPopup(true);
      return;
    }

    if (noteBtn) {
      const note = noteBtn.getAttribute("data-highlight-note") || "";
      const text = noteBtn.getAttribute("data-highlight-text") || "";
      const chapter = noteBtn.getAttribute("data-highlight-chapter") || "";
      const label = noteBtn.getAttribute("data-highlight-label") || "";

      setViewingNote({ note, text, chapter, label });
      return;
    }

    // Virtual paged reader: tap the left/right edge to turn the page, tap the
    // middle to show or hide the reader chrome. Selection and interactive
    // elements never trigger a page turn.
    if (isVirtual && !touchHighlightActive) {
      if (target.closest("button, a, mark.highlight, input, textarea, [contenteditable]")) return;
      if (window.getSelection()?.toString().trim()) return;
      const scroller = readingRef.current;
      if (!scroller) return;
      const rect = scroller.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x < rect.width * 0.2) goToPage(currentPage - 1);
      else if (x > rect.width * 0.8) goToPage(currentPage + 1);
      else setReaderChrome((visible) => !visible);
    }
  };

  if (isVirtual && isPageReader) {
    return (
      <div
        className='virtual-reader fixed inset-0 z-[var(--layer-layout)] flex flex-col overflow-hidden'
        style={readerThemeVars(readerPrefs)}
      >
        {showCompletionConfetti && <Confetti />}
        <div
          className={`virtual-reader-topbar relative z-[var(--layer-drawer)] flex h-14 shrink-0 items-center gap-1 border-b px-2 sm:px-3 ${
            readerChrome ? "" : "virtual-reader-topbar-hidden"
          }`}
          style={{ background: "var(--vr-surface)", borderColor: "var(--vr-border)", color: "var(--vr-text)" }}
        >
          <button
            type='button'
            onClick={() => navigate(ROUTE_VIRTUALS)}
            aria-label='Back to Virtuals'
            title='Back to Virtuals'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl'
            style={{ color: "var(--vr-text)" }}
          >
            <ion-icon name='chevron-back-outline' />
          </button>
          <button
            type='button'
            onClick={() => setReaderInfoOpen(true)}
            className='flex min-w-0 flex-1 flex-col items-start justify-center text-left'
            title={topic}
          >
            <span className='block w-full truncate text-sm font-semibold'>{topic}</span>
            {author && (
              <span className='block w-full truncate text-xs' style={{ color: "var(--vr-muted)" }}>
                {author}
              </span>
            )}
          </button>
          <button
            type='button'
            onClick={() => toggleReaderPanel("aa")}
            aria-label='Reading settings'
            aria-pressed={readerPanel === "aa"}
            title='Reading settings'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold'
            style={{ color: "var(--vr-text)" }}
          >
            Aa
          </button>
          <button
            type='button'
            onClick={() => toggleReaderPanel("toc")}
            aria-label='Contents'
            aria-pressed={readerPanel === "toc"}
            title='Contents'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl'
            style={{ color: "var(--vr-text)" }}
          >
            <ion-icon name='list-outline' />
          </button>
          <button
            type='button'
            onClick={() => toggleReaderPanel("search")}
            aria-label='Find in book'
            aria-pressed={readerPanel === "search"}
            title='Find in book'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl'
            style={{ color: "var(--vr-text)" }}
          >
            <ion-icon name='search-outline' />
          </button>
          <button
            type='button'
            onClick={() => toggleReaderPanel("notes")}
            aria-label='Notes and highlights'
            aria-pressed={readerPanel === "notes"}
            title='Notes and highlights'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl'
            style={{ color: "var(--vr-text)" }}
          >
            <ion-icon name='document-text-outline' />
          </button>
          <button
            type='button'
            onClick={() => toggleReaderPanel("more")}
            aria-label='More'
            aria-pressed={readerPanel === "more"}
            title='More'
            className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl'
            style={{ color: "var(--vr-text)" }}
          >
            <ion-icon name='ellipsis-horizontal-outline' />
          </button>
        </div>
        <div className='relative min-h-0 flex-1'>
          <div
            ref={readingRef}
            onScroll={handleReaderScroll}
            onMouseUp={handleTextSelection}
            onKeyUp={(event) => {
              if (event.shiftKey && event.key.startsWith("Arrow"))
                handleTextSelection(event);
            }}
            onClick={handleContentClick}
            className='virtual-reader-scroller relative flex h-full overflow-x-auto'
          >
            {renderedPages.map(({ pageNumber, chapter, html }) => {
              const startsChapter = virtualChapters.some(
                (entry) => entry.startPage === pageNumber,
              );
              return (
                <section
                  key={pageNumber}
                  data-page-number={pageNumber}
                  ref={(element) => {
                    pageRefs.current[pageNumber] = element;
                  }}
                  className='virtual-reader-page'
                >
                  <div className='virtual-reader-page-inner'>
                    {startsChapter && (
                      <h2 data-reading-heading className='virtual-reader-chapter-heading'>
                        {chapter}
                      </h2>
                    )}
                    <ReadingMarkdown html={html} />
                    <footer className='virtual-reader-page-footer' style={{ color: "var(--vr-muted)" }}>
                      {pageNumber}
                    </footer>
                  </div>
                </section>
              );
            })}
          </div>

          <div
            className='absolute inset-x-0 bottom-0 flex h-10 items-center gap-3 border-t px-4 text-xs'
            style={{ background: "var(--vr-surface)", borderColor: "var(--vr-border)", color: "var(--vr-muted)" }}
          >
            <span className='max-w-[45%] truncate'>
              {chapterTitleForPage(currentPage)}
            </span>
            <span className='relative min-w-0 flex-1'>
              <span className='block h-1 w-full overflow-hidden rounded-full' style={{ background: "var(--vr-border)" }}>
                <span
                  className='block h-full rounded-full transition-[width] duration-300'
                  style={{
                    width: `${Math.floor((currentPage / (virtualPageCount || 1)) * 100)}%`,
                    background: "var(--vr-accent)",
                  }}
                />
              </span>
            </span>
            <span className='shrink-0'>
              {currentPage} / {virtualPageCount || 1}
              {virtualPDFPageCount ? ` · ${virtualPDFPageCount} PDF pages` : ""}
            </span>
          </div>
        </div>
        {readerPanel === "toc" && (
          <div className='virtual-reader-sheet virtual-reader-sheet-left' role='dialog' aria-label='Contents'>
            <div className='virtual-reader-sheet-backdrop' onClick={() => setReaderPanel(null)} aria-hidden='true' />
            <div className='virtual-reader-sheet-panel'>
              <header className='flex items-center justify-between border-b px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                <span className='text-sm font-semibold'>Contents</span>
                <button type='button' onClick={() => setReaderPanel(null)} aria-label='Close contents' className='text-2xl' style={{ color: "var(--vr-text)" }}>×</button>
              </header>
              <div className='flex flex-col gap-1 px-3 py-3'>
                <button
                  type='button'
                  onClick={() => setReaderInfoOpen(true)}
                  className='flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:opacity-70'
                >
                  <ion-icon name='information-circle-outline' className='text-lg' />
                  <span className='min-w-0'>About this Virtual</span>
                </button>
                {virtualChapters.map((entry) => (
                  <button
                    key={entry.chapterIndex}
                    type='button'
                    onClick={() => goToPage(entry.startPage)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:opacity-70 ${
                      currentPage >= entry.startPage && currentPage <= entry.endPage ? "font-semibold" : ""
                    }`}
                    style={currentPage >= entry.startPage && currentPage <= entry.endPage ? { color: "var(--vr-accent)" } : undefined}
                  >
                    <span className='w-6 shrink-0 text-right text-xs opacity-70'>{entry.startPage}</span>
                    <span className='min-w-0 flex-1'>{entry.title}</span>
                  </button>
                ))}
                {!virtualChapters.length && (
                  <p className='px-3 py-2 text-sm opacity-70'>No sections found.</p>
                )}
                {bibliography && (
                  <button
                    type='button'
                    onClick={() => setReaderInfoOpen(true)}
                    className='flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:opacity-70'
                  >
                    <ion-icon name='book-outline' className='text-lg' />
                    <span className='min-w-0'>Bibliography</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {readerPanel === "notes" && (
          <div className='virtual-reader-sheet virtual-reader-sheet-right' role='dialog' aria-label='Notes and highlights'>
            <div className='virtual-reader-sheet-backdrop' onClick={() => setReaderPanel(null)} aria-hidden='true' />
            <div className='virtual-reader-sheet-panel'>
              <header className='flex items-center justify-between border-b px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                <span className='text-sm font-semibold'>Notes & Highlights</span>
                <button type='button' onClick={() => setReaderPanel(null)} aria-label='Close notes' className='text-2xl' style={{ color: "var(--vr-text)" }}>×</button>
              </header>
              <div className='min-h-0 flex-1 overflow-y-auto px-3 pt-3'>
                <NotesPanel key={`virtual-${topic}`} topic={topic} />
              </div>
            </div>
          </div>
        )}

        {readerPanel === "search" && (
          <div className='virtual-reader-sheet virtual-reader-sheet-bottom' role='dialog' aria-label='Find in book'>
            <div className='virtual-reader-sheet-backdrop' onClick={() => setReaderPanel(null)} aria-hidden='true' />
            <div className='virtual-reader-sheet-panel'>
              <header className='flex items-center gap-2 border-b px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                <ion-icon name='search-outline' className='text-lg' style={{ color: "var(--vr-muted)" }} />
                <input
                  autoFocus
                  type='search'
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder='Find in book…'
                  className='min-w-0 flex-1 bg-transparent text-sm outline-none'
                  style={{ color: "var(--vr-text)" }}
                />
                <button type='button' onClick={() => setReaderPanel(null)} aria-label='Close search' className='text-2xl' style={{ color: "var(--vr-text)" }}>×</button>
              </header>
              <div className='max-h-[50vh] overflow-y-auto px-3 py-3'>
                {!searchQuery.trim() ? (
                  <p className='px-1 text-sm opacity-70'>Type to search this Virtual.</p>
                ) : searchResults.length === 0 ? (
                  <p className='px-1 text-sm opacity-70'>No matches.</p>
                ) : (
                  <div className='flex flex-col gap-1'>
                    <p className='px-1 pb-1 text-xs opacity-70'>{searchResults.length} match{searchResults.length === 1 ? "" : "es"}</p>
                    {searchResults.map((result, index) => (
                      <button
                        key={`${result.pageNumber}-${index}`}
                        type='button'
                        onClick={() => goToSearchResult(result)}
                        className='rounded-lg px-2 py-2 text-left hover:opacity-70'
                      >
                        <span className='block text-xs font-semibold opacity-70'>
                          {result.chapter} · page {result.pageNumber}
                        </span>
                        <span className='block truncate text-sm'>{result.snippet}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {readerPanel === "more" && (
          <div className='virtual-reader-sheet virtual-reader-sheet-bottom' role='dialog' aria-label='More actions'>
            <div className='virtual-reader-sheet-backdrop' onClick={() => setReaderPanel(null)} aria-hidden='true' />
            <div className='virtual-reader-sheet-panel'>
              <header className='flex items-center justify-between border-b px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                <span className='text-sm font-semibold'>More</span>
                <button type='button' onClick={() => setReaderPanel(null)} aria-label='Close' className='text-2xl' style={{ color: "var(--vr-text)" }}>×</button>
              </header>
              <div className='flex flex-col gap-1 px-3 py-3'>
                <button type='button' onClick={() => { setReaderPanel(null); setReaderInfoOpen(true); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                  <ion-icon name='information-circle-outline' className='text-lg' /> About this Virtual
                </button>
                {currentCheckpoint && (
                  <button type='button' onClick={() => { setReaderPanel(null); resumeCheckpoint(); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                    <ion-icon name='bookmark-outline' className='text-lg' /> Resume reading
                  </button>
                )}
                <button type='button' onClick={() => { setReaderPanel(null); downloadPDF(); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                  <ion-icon name='download-outline' className='text-lg' /> Download PDF
                </button>
                {role === "owner" && !isVicarious && (
                  <button type='button' onClick={() => { setReaderPanel(null); shareToken ? unshareCourse() : shareCourse(); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                    <ion-icon name={shareToken ? "eye-off-outline" : "share-social-outline"} className='text-lg' /> {shareToken ? "Unshare" : "Share Virtual"}
                  </button>
                )}
                {role === "owner" && !isVicarious && (
                  <button type='button' onClick={() => { setReaderPanel(null); setShowCollaborateModal(true); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                    <ion-icon name='people-outline' className='text-lg' /> Collaborate{collaboratorCount > 0 ? ` (${collaboratorCount})` : ""}
                  </button>
                )}
                {isVirtual && role === "owner" && !isVicarious && (
                  <button
                    type='button'
                    onClick={cleanUpVirtual}
                    disabled={cleanupRunning || narrationRunning}
                    className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70 disabled:opacity-50'
                  >
                    <ion-icon name='brush-outline' className='text-lg' />
                    <span className='min-w-0 flex-1'>
                      {cleanupRunning ? "Cleaning up…" : cleanupJob?.textCleaned ? "Clean again" : "Clean up text"}
                      {cleanupRunning && <span className='block text-xs opacity-70'>{cleanupDescription}</span>}
                    </span>
                  </button>
                )}
                {isVirtual && role === "owner" && !isVicarious && (
                  <button
                    type='button'
                    onClick={() => {
                      if (!narrationSubmitting.current && observedNarration.current?.status !== "running") {
                        if (cleanupJob?.textCleaned !== true) {
                          showToast({ type: "danger", message: "Clean up this Virtual first before narrating." });
                        } else {
                          setReaderPanel(null);
                          setShowNarrationSettings(true);
                        }
                      }
                    }}
                    disabled={!narrationStatusLoaded || typeof cleanupJob?.textCleaned !== "boolean" || narrationRunning || cleanupRunning}
                    className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70 disabled:opacity-50'
                  >
                    <ion-icon name='volume-high-outline' className='text-lg' />
                    <span className='min-w-0 flex-1'>
                      {narrationRunning ? "Narrating…" : narrationAudioUrl ? "Narrate again" : "Narrate"}
                      {narrationRunning && <span className='block text-xs opacity-70'>{narrationDescription}</span>}
                    </span>
                  </button>
                )}
                {role === "owner" && !isVicarious && (
                  <button type='button' onClick={() => { setReaderPanel(null); openEditModal(); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:opacity-70'>
                    <ion-icon name='create-outline' className='text-lg' /> Edit Virtual
                  </button>
                )}
                {role === "owner" && !isVicarious && (
                  <button type='button' onClick={() => { setReaderPanel(null); setShowDeleteModal(true); }} className='flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm' style={{ color: "var(--vr-accent)" }}>
                    <ion-icon name='trash-outline' className='text-lg' /> Delete Virtual
                  </button>
                )}
              </div>
              <div className='border-t px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                <p className='mb-2 text-xs font-semibold uppercase tracking-wide opacity-60'>Reading status</p>
                <div className='flex flex-col gap-3'>
                  <ContentRating contentType='virtual' contentId={routeTopic} byTitle label={`Your rating for ${topic}`} />
                  <CompletionButton kind='virtual' id={routeTopic} byTitle action showLabel onStatusChange={setAssetCompleted} />
                </div>
              </div>
              {role === "owner" && !isVicarious && (
                <div className='border-t px-4 py-3' style={{ borderColor: "var(--vr-border)" }}>
                  <p className='mb-2 text-xs font-semibold uppercase tracking-wide opacity-60'>Assets</p>
                  <LessonAssets topic={topic} canManage />
                </div>
              )}
            </div>
          </div>
        )}

        {readerPanel === "aa" && (
          <ReaderSettings settings={readerPrefs} onChange={setReaderPref} onClose={() => setReaderPanel(null)} />
        )}
        <Modal open={readerInfoOpen} onClose={() => setReaderInfoOpen(false)} title={topic}>
          <div className='flex flex-col gap-4'>
            {coverImagePath ? (
              <Thumbnail src={coverImagePath} alt={topic} className='h-48 w-full rounded-2xl' />
            ) : (
              <div className='flex h-40 w-full items-center justify-center rounded-2xl' style={{ background: "var(--vr-bg)" }}>
                <ion-icon name='image-outline' className='text-4xl opacity-50' />
              </div>
            )}
            {author && <p className='text-center text-sm opacity-70'>{author}</p>}
            <ContentRating contentType='virtual' contentId={routeTopic} byTitle label={`Your rating for ${topic}`} />
            <CompletionButton kind='virtual' id={routeTopic} byTitle action showLabel onStatusChange={setAssetCompleted} />
            {role === "owner" && !isVicarious && courseDatabaseId && <GardenBacklinks type='lesson' nativeId={courseDatabaseId} />}
            {bibliography && (
              <section>
                <h3 className='mb-2 text-sm font-semibold'>Bibliography</h3>
                <ReadingMarkdown html={marked.parse(bibliography)} />
              </section>
            )}
            <div className='flex justify-end gap-2'>
              {currentCheckpoint && (
                <Button secondary onClick={() => { setReaderInfoOpen(false); resumeCheckpoint(); }}>
                  <ion-icon name='bookmark-outline' className='mr-2' /> Resume
                </Button>
              )}
              <Button primary onClick={() => { setReaderInfoOpen(false); goToPage(1); }}>
                Start reading
              </Button>
            </div>
          </div>
        </Modal>

        <TouchHighlighter
          readerRef={readingRef}
          active={!!touchHighlightActive && !!touchHighlightId && !loading}
          color={userHighlights.find((item) => item.id === touchHighlightId)?.color || "#ffeb3b"}
          saving={false}
          onCancel={() => setTouchHighlightActive?.(false)}
          onSave={(text, chapterIndex, note, isPrivate, pageNumber) => {
            if (!touchHighlightId) return false;
            const chapter = isVirtual && pageNumber != null
              ? chapterTitleForPage(pageNumber)
              : chapterIndex == null
                ? ""
                : chapters[Number(chapterIndex)]?.title || "";
            const item = {
              text,
              chapter,
              highlightId: touchHighlightId,
              note,
              isPrivate: !!isPrivate,
            };
            return saveHighlights(
              (items) => [...items, item],
              note ? "Highlight and note saved" : "Highlight saved",
            );
          }}
        />

        {showHighlightPopup && (
          <div className='fixed inset-0 flex items-center justify-center' style={{ zIndex: getLayerZIndex("modal") }}>
            <div className='absolute inset-0 bg-dr-accent/40' onClick={cancelPendingHighlight} />
            <div className='relative z-10 w-[90vw] max-w-[60rem] max-h-[90vh] overflow-y-auto rounded-2xl bg-dr-surface p-6 shadow-lg'>
              <div className='relative z-20 mb-6 flex items-center justify-between px-4'>
                <h4 className='flex items-center gap-2 text-xl font-bold'>
                  {editingHighlight ? "Edit highlight" : "Highlight"}
                  <Tooltip label='How to use ellipses in highlights'>
                    Use ... between excerpts to avoid highlighting the entire text
                  </Tooltip>
                </h4>
                <button type='button' onClick={cancelPendingHighlight} className='border-none bg-transparent text-2xl text-dr-text' aria-label='Close'>×</button>
              </div>
              <div className='flex w-full flex-col gap-3'>
                {userHighlights.length === 0 ? (
                  <p className='text-xs text-dr-text-muted'>No highlights yet. Create them in the Highlights page.</p>
                ) : (
                  <>
                    <TextArea
                      value={pendingHighlight?.text || ""}
                      onChange={(e) => setPendingHighlight((prev) => ({ ...prev, text: e.target.value }))}
                      placeholder='Highlighted text...'
                      aria-label='Highlighted text'
                      aria-invalid={highlightValidationAttempted && !pendingHighlight?.text?.trim()}
                      aria-describedby={highlightValidationAttempted && !pendingHighlight?.text?.trim() ? "highlight-text-error" : undefined}
                      minHeight={56}
                      maxHeight={160}
                      className='w-full text-sm'
                    />
                    {highlightValidationAttempted && !pendingHighlight?.text?.trim() && (
                      <p id='highlight-text-error' role='alert' className='text-sm text-dr-danger'>Highlighted text is required.</p>
                    )}
                    <div role='group' aria-label='Highlight color' className='flex flex-wrap items-center gap-2'>
                      {userHighlights.map((highlight) => {
                        const selected = pendingHighlight?.highlightId === highlight.id;
                        return (
                          <button
                            key={highlight.id}
                            type='button'
                            onClick={() => setPendingHighlight((prev) => ({ ...prev, highlightId: highlight.id }))}
                            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-all ${selected ? "border-dr-text" : "border-transparent"}`}
                            style={{ backgroundColor: highlight.color }}
                            title={highlight.label}
                            aria-label={highlight.label}
                            aria-pressed={selected}
                          >
                            {selected && <span className='text-xs text-white'>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                    <div className='flex items-center justify-end'>
                      <NotePhotoButton onText={setHighlightNote} label='Add from photo' queueKey='highlight-note-photo' />
                    </div>
                    <GardenNoteInput
                      value={highlightNote}
                      onChange={setHighlightNote}
                      placeholder='Add a note (optional)...'
                      minHeight={150}
                      maxHeight={400}
                      autoFocus={!editingHighlight}
                      className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface p-3 text-dr-text overscroll-contain text-sm'
                    />
                  </>
                )}
                {highlightValidationAttempted && !pendingHighlight?.highlightId && (
                  <p id='highlight-color-error' role='alert' className='text-sm text-dr-danger'>
                    {userHighlights.length === 0 ? "Create a highlight color in the Highlights page before saving." : "Please select a highlight color."}
                  </p>
                )}
                <div className='flex flex-wrap items-center justify-end gap-2'>
                  <button type='button' onClick={() => setPendingHighlight((prev) => ({ ...prev, isPrivate: !prev?.isPrivate }))} aria-label={pendingHighlight?.isPrivate ? "Make highlight public" : "Make highlight private"} aria-pressed={!!pendingHighlight?.isPrivate} title={pendingHighlight?.isPrivate ? "Private" : "Public"} className='mr-auto flex h-8 w-8 items-center justify-center rounded-lg border border-dr-border text-dr-accent'>
                    <ion-icon name={pendingHighlight?.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' />
                  </button>
                  {selectedCheckpoint && (
                    <Button type='button' secondary disabled={savingCheckpoint} onClick={saveCheckpoint}>
                      <ion-icon name='bookmark-outline' className='mr-2' /> Set reading checkpoint
                    </Button>
                  )}
                  <Button secondary className='px-3 py-1.5 text-xs' onClick={cancelPendingHighlight}>Cancel</Button>
                  <Button primary className='px-3 py-1.5 text-xs' onClick={() => savePendingHighlight(!!highlightNote.trim())}>Save</Button>
                </div>
              </div>
            </div>
          </div>
        )}

        <NarrationSettingsModal
          open={showNarrationSettings}
          onClose={() => { if (!narrationSubmitting.current) setShowNarrationSettings(false); }}
          onStart={narrateVirtual}
          busy={startingNarration}
          disabled={narrationRunning || cleanupRunning || typeof cleanupJob?.textCleaned !== "boolean"}
          initialSettings={narrationJob?.settings}
          textCleaned={cleanupJob?.textCleaned === true}
        />

        <ConfirmationModal
          open={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteCourse}
          title='Delete Virtual'
          message={`Are you sure you want to delete "${topic}"? This action cannot be undone.`}
          confirmText='Delete'
          cancelText='Cancel'
          confirmVariant='danger'
          isLoading={isDeleting}
        />

        <Modal open={viewingNote != null} onClose={() => setViewingNote(null)} title={viewingNote?.label ? `Note: ${viewingNote.label}` : "Note"}>
          <div className='flex flex-col gap-4'>
            {viewingNote?.chapter && (
              <p className='text-xs font-medium text-dr-text-muted'>{viewingNote.chapter}</p>
            )}
            {viewingNote?.text && (
              <div className='rounded-xl border-l-4 border-dr-accent bg-dr-surface-light p-3'>
                <p className='text-sm italic text-dr-text'>&quot;{viewingNote.text}&quot;</p>
              </div>
            )}
            <div className='rounded-xl bg-dr-surface-light p-3'>
              <p className='text-sm text-dr-text'>{viewingNote?.note ? <GardenText text={viewingNote.note} owner /> : "No note"}</p>
            </div>
            <div className='flex justify-end'>
              <Button secondary onClick={() => setViewingNote(null)}>Close</Button>
            </div>
          </div>
        </Modal>

        {editingCourse && (
          <CourseEditModal course={editingCourse} subjects={subjects} onClose={() => setEditingCourse(null)} onSaved={handleCourseSaved} />
        )}

        {role === "owner" && !isVicarious && (
          <CollaborateModal open={showCollaborateModal} onClose={() => setShowCollaborateModal(false)} topic={topic} />
        )}

        {!isVicarious && <ChatWidget topic={topic} />}
      </div>
    );
  }

  return (
    <div className='flex h-full min-w-0 overflow-x-hidden'>
      {showCompletionConfetti && <Confetti />}
      <div
        ref={readingRef}
        onMouseUp={handleTextSelection}
        onKeyUp={(event) => {
          if (event.shiftKey && event.key.startsWith("Arrow"))
            handleTextSelection(event);
        }}
        onClick={handleContentClick}
        className='min-w-0 flex-1 h-[calc(100vh-72px)] overflow-auto px-4 py-6 lg:px-8 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'
      >
        <div className='mx-auto w-full max-w-[800px]'>
          <div className='relative mb-6'>
            {coverImagePath ? (
              <Thumbnail
                src={coverImagePath}
                alt={topic}
                className='h-48 w-full rounded-2xl'
              />
            ) : (
              <div className='flex h-48 w-full items-center justify-center rounded-2xl bg-dr-accent/20'>
                <ion-icon
                  name='image-outline'
                  className='text-4xl text-dr-accent/60'
                />
              </div>
            )}
            {!isVirtual && !isVicarious && (
              <div className='absolute right-3 top-3 z-10 flex items-center gap-2'>
                <button
                  type='button'
                  onClick={openEditModal}
                  className='flex h-10 w-10 items-center justify-center rounded-full bg-white text-dr-accent shadow-sm transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'
                  aria-label='Edit course'
                  title='Edit course'
                >
                  <ion-icon name='create-outline' className='text-xl' aria-hidden='true' />
                </button>
                <CompletionButton
                  kind='course'
                  id={routeTopic}
                  byTitle
                  onStatusChange={setAssetCompleted}
                />
              </div>
            )}
          </div>

          <div className='mb-6'>
            <ContentRating
              contentType={isVirtual ? "virtual" : "course"}
              contentId={routeTopic}
              byTitle
              label={`Your rating for ${topic}`}
            />
          </div>

          {isPageReader ? (
            <>
              <div className='mb-6 flex items-center justify-between gap-3 rounded-xl border border-dr-border bg-dr-surface px-4 py-3'>
                <button
                  type='button'
                  onClick={() => goToPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage <= 1}
                  className='flex items-center gap-1 rounded-lg border border-dr-border px-3 py-1.5 text-sm font-semibold text-dr-text disabled:opacity-40'
                >
                  <ion-icon name='arrow-back-outline' />
                  <span>Prev</span>
                </button>
                <span className='text-sm font-semibold text-dr-text-muted'>
                  Page {currentPage} of {virtualPageCount}
                  {virtualPDFPageCount
                    ? ` · ${virtualPDFPageCount} PDF pages`
                    : ""}
                </span>
                <button
                  type='button'
                  onClick={() =>
                    goToPage(Math.min(virtualPageCount, currentPage + 1))
                  }
                  disabled={currentPage >= virtualPageCount}
                  className='flex items-center gap-1 rounded-lg border border-dr-border px-3 py-1.5 text-sm font-semibold text-dr-text disabled:opacity-40'
                >
                  <span>Next</span>
                  <ion-icon name='arrow-forward-outline' />
                </button>
              </div>

              {virtualPages.map((page) => {
                const startsChapter = virtualChapters.some(
                  (entry) => entry.startPage === page.pageNumber,
                );
                const pageHtml = renderMarkdownWithHighlights(
                  page.content,
                  chapterTitleForPage(page.pageNumber),
                );
                return (
                  <section
                    key={page.pageNumber}
                    data-page-number={page.pageNumber}
                    ref={(element) => {
                      pageRefs.current[page.pageNumber] = element;
                    }}
                    className='mt-8 scroll-mt-6 border-t border-dr-border/60 pt-6'
                  >
                    {startsChapter && (
                      <ReadingHeading
                        title={chapterTitleForPage(page.pageNumber)}
                      />
                    )}
                    <div className='mb-2 text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>
                      Page {page.pageNumber}
                    </div>
                    <ReadingMarkdown html={pageHtml} />
                  </section>
                );
              })}
            </>
          ) : (
            <>
          {intro && <ReadingMarkdown html={renderedIntro} />}

          {chapters.map((chapter, chapterIndex) => {
            const isGenerating = generating.has(chapter.title);
            return (
              <section
                key={chapterIndex}
                id={chapterIds[chapterIndex]}
                data-chapter-index={chapterIndex}
                ref={(element) => {
                  chapterRefs.current[chapterIndex] = element;
                }}
                className='mt-8 scroll-mt-6'
              >
                <ReadingHeading title={chapter.title} />

                <ReadingMarkdown html={renderedChapters[chapterIndex]} />
                {/* chapter heading with its summary image action */}
                {!isVirtual && (
                  <div className='mb-3 flex items-start justify-between gap-4'>
                    <div className='flex shrink-0 items-center gap-2'>
                      <button
                        type='button'
                        onClick={() => toggleRead(chapterIndex)}
                        className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                          readChapters.has(chapterIndex)
                            ? "border-dr-success bg-dr-success/10 text-dr-success"
                            : "border-dr-border bg-dr-surface text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text"
                        }`}
                      >
                        <ion-icon
                          name={
                            readChapters.has(chapterIndex)
                              ? "checkmark-circle"
                              : "ellipse-outline"
                          }
                        ></ion-icon>
                        <span>Mark read</span>
                      </button>
                      {role === "owner" && !isVicarious && (
                        <Button
                          secondary
                          className='shrink-0 text-sm'
                          disabled={isGenerating}
                          onClick={() => createImage(chapter.title)}
                        >
                          {isGenerating ? (
                            <Loading size={18} />
                          ) : (
                            <>
                              <ion-icon name='image-outline'></ion-icon>
                              <span className='ml-2'>Menmonic summary</span>
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
            </>
          )}
          {role === "owner" && !isVicarious && courseDatabaseId && <GardenBacklinks type='lesson' nativeId={courseDatabaseId} />}
          {bibliography && (
            <section className='mt-8'>
              <ReadingHeading title='Bibliography' />
              <ReadingMarkdown html={marked.parse(bibliography)} />
            </section>
          )}
        </div>
      </div>

      <TouchHighlighter
        readerRef={readingRef}
        active={!!touchHighlightActive && !!touchHighlightId && !loading}
        color={
          userHighlights.find((item) => item.id === touchHighlightId)?.color ||
          "#ffeb3b"
        }
        saving={false}
        onCancel={() => setTouchHighlightActive?.(false)}
        onSave={(text, chapterIndex, note, isPrivate) => {
          if (!touchHighlightId) return false;
          const item = {
            text,
            chapter:
              chapterIndex == null
                ? ""
                : chapters[Number(chapterIndex)]?.title || "",
            highlightId: touchHighlightId,
            note,
            isPrivate: !!isPrivate,
          };
          return saveHighlights(
            (items) => [...items, item],
            note ? "Highlight and note saved" : "Highlight saved",
          );
        }}
      />

      {showHighlightPopup && (
        <div className='fixed inset-0 flex items-center justify-center' style={{ zIndex: getLayerZIndex("modal") }}>
          <div
            className='absolute inset-0 bg-dr-accent/40'
            onClick={cancelPendingHighlight}
          />
          <div className='relative z-10 w-[90vw] max-w-[60rem] max-h-[90vh] overflow-y-auto rounded-2xl bg-dr-surface p-6 shadow-lg'>
            <div className='relative z-20 mb-6 flex items-center justify-between px-4'>
              <h4 className='flex items-center gap-2 text-xl font-bold'>
                {editingHighlight ? "Edit highlight" : "Highlight"}
                <Tooltip label='How to use ellipses in highlights'>
                  Use ... between excerpts to avoid highlighting the entire text
                </Tooltip>
              </h4>
              <button
                type='button'
                onClick={cancelPendingHighlight}
                className='border-none bg-transparent text-2xl text-dr-text'
                aria-label='Close'
              >
                ×
              </button>
            </div>
            <div className='flex w-full flex-col gap-3'>
              {userHighlights.length === 0 ? (
                <p className='text-xs text-dr-text-muted'>
                  No highlights yet. Create them in the Highlights page.
                </p>
              ) : (
                <>
                  <TextArea
                    value={pendingHighlight?.text || ""}
                    onChange={(e) =>
                      setPendingHighlight((prev) => ({
                        ...prev,
                        text: e.target.value,
                      }))
                    }
                    placeholder='Highlighted text...'
                    aria-label='Highlighted text'
                    aria-invalid={
                      highlightValidationAttempted &&
                      !pendingHighlight?.text?.trim()
                    }
                    aria-describedby={
                      highlightValidationAttempted &&
                      !pendingHighlight?.text?.trim()
                        ? "highlight-text-error"
                        : undefined
                    }
                    minHeight={56}
                    maxHeight={160}
                    className='w-full text-sm'
                  />
                  {highlightValidationAttempted &&
                    !pendingHighlight?.text?.trim() && (
                      <p
                        id='highlight-text-error'
                        role='alert'
                        className='text-sm text-dr-danger'
                      >
                        Highlighted text is required.
                      </p>
                    )}
                  <div
                    role='group'
                    aria-label='Highlight color'
                    aria-describedby={
                      highlightValidationAttempted &&
                      !pendingHighlight?.highlightId
                        ? "highlight-color-error"
                        : undefined
                    }
                    className='flex flex-wrap items-center gap-2'
                  >
                    {userHighlights.map((highlight) => {
                      const selected =
                        pendingHighlight?.highlightId === highlight.id;
                      return (
                        <button
                          key={highlight.id}
                          type='button'
                          onClick={() =>
                            setPendingHighlight((prev) => ({
                              ...prev,
                              highlightId: highlight.id,
                            }))
                          }
                          className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-all ${
                            selected ? "border-dr-text" : "border-transparent"
                          }`}
                          style={{ backgroundColor: highlight.color }}
                          title={highlight.label}
                          aria-label={highlight.label}
                          aria-pressed={selected}
                        >
                          {selected && (
                            <span className='text-xs text-white'>✓</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className='flex items-center justify-end'>
                    <NotePhotoButton onText={setHighlightNote} label='Add from photo' queueKey='highlight-note-photo' />
                  </div>
                  <GardenNoteInput
                    value={highlightNote}
                    onChange={setHighlightNote}
                    placeholder='Add a note (optional)...'
                    minHeight={150}
                    maxHeight={400}
                    autoFocus={!editingHighlight}
                    className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface p-3 text-dr-text overscroll-contain text-sm'
                  />
                </>
              )}
              {highlightValidationAttempted &&
                !pendingHighlight?.highlightId && (
                  <p
                    id='highlight-color-error'
                    role='alert'
                    className='text-sm text-dr-danger'
                  >
                    {userHighlights.length === 0
                      ? "Create a highlight color in the Highlights page before saving."
                      : "Please select a highlight color."}
                  </p>
                )}
              <div className='flex flex-wrap items-center justify-end gap-2'>
                <button
                  type='button'
                  onClick={() => setPendingHighlight((prev) => ({ ...prev, isPrivate: !prev?.isPrivate }))}
                  aria-label={pendingHighlight?.isPrivate ? "Make highlight public" : "Make highlight private"}
                  aria-pressed={!!pendingHighlight?.isPrivate}
                  title={pendingHighlight?.isPrivate ? "Private" : "Public"}
                  className='mr-auto flex h-8 w-8 items-center justify-center rounded-lg border border-dr-border text-dr-accent'
                >
                  <ion-icon name={pendingHighlight?.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' />
                </button>
                {selectedCheckpoint && (
                  <Button
                    type='button'
                    secondary
                    disabled={savingCheckpoint}
                    onClick={saveCheckpoint}
                  >
                    <ion-icon name='bookmark-outline' className='mr-2' />
                    Set reading checkpoint
                  </Button>
                )}
                <Button
                  secondary
                  className='px-3 py-1.5 text-xs'
                  onClick={cancelPendingHighlight}
                >
                  Cancel
                </Button>
                <Button
                  primary
                  className='px-3 py-1.5 text-xs'
                  onClick={() => savePendingHighlight(!!highlightNote.trim())}
                >
                  Save
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        className={`${state.isLearnMenuOpen ? "fixed inset-0 z-[var(--layer-drawer)] flex flex-col p-4" : "hidden"} overflow-hidden bg-dr-surface md:sticky md:top-0 md:z-auto md:flex md:h-[calc(100vh-72px)] md:shrink-0 md:self-start md:border-l md:border-dr-border ${isChaptersOpen ? "md:w-[min(30%,400px)] md:p-3" : "md:w-14 md:p-[3px]"}`}
      >
        {state.isLearnMenuOpen && (
          <div className='mb-4 flex shrink-0 items-center justify-between md:hidden'>
            <h3 className='text-sm font-semibold uppercase tracking-wide text-dr-text-muted'>
              Menu
            </h3>
            <button
              type='button'
              onClick={closeLearnMenu}
              className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-dr-text transition-colors hover:bg-dr-surface-light'
              aria-label='Close menu'
            >
              <ion-icon name='close-outline' className='text-2xl'></ion-icon>
            </button>
          </div>
        )}
        <CourseNavigation
          key={routeTopic}
          virtual={isVirtual}
          chapters={
            isPageReader
              ? virtualChapters.map((entry) => ({ title: entry.title }))
              : chapters
          }
          readChapters={readChapters}
          onChapterClick={
            isPageReader
              ? (index) => {
                  const entry = virtualChapters[index];
                  if (entry) goToPage(entry.startPage);
                }
              : scrollToChapter
          }
          isOpen={state.isLearnMenuOpen ? true : isChaptersOpen}
          onToggle={() => setIsChaptersOpen((open) => !open)}
          showToggle={!state.isLearnMenuOpen}
          completion={isVirtual ? routeTopic : undefined}
          onCompletionChange={setAssetCompleted}
          assets={<LessonAssets topic={topic} canManage={role === "owner" && !isVicarious} />}
          actions={[
            {
              label: "Download PDF",
              icon: "download-outline",
              onClick: downloadPDF,
            },
            ...(role === "owner" && !isVicarious
              ? [
                  {
                    label: shareToken ? "Unshare" : "Share lesson",
                    icon: shareToken ? "eye-off-outline" : "share-social-outline",
                    onClick: shareToken ? unshareCourse : shareCourse,
                  },
                  {
                    label:
                      collaboratorCount > 0
                        ? `Collaborate (${collaboratorCount})`
                        : "Collaborate",
                    icon: "people-outline",
                    onClick: () => setShowCollaborateModal(true),
                  },
                ]
              : []),
            ...(isVirtual && role === "owner" && !isVicarious
              ? [
                  {
                    id: "cleanup",
                    label: cleanupRunning ? "Cleaning up…" : cleanupJob?.textCleaned ? "Clean again" : "Clean up text",
                    icon: "brush-outline",
                    completed: !!cleanupJob?.textCleaned,
                    onClick: cleanUpVirtual,
                    disabled: cleanupRunning || narrationRunning,
                    progress: cleanupRunning ? cleanupProgress : undefined,
                    description: cleanupRunning
                      ? cleanupDescription
                      : undefined,
                  },
                  {
                    id: "narration",
                    label: narrationRunning
                      ? "Narrating…"
                      : narrationAudioUrl
                        ? "Narrate again"
                        : "Narrate",
                    icon: "volume-high-outline",
                    completed: !!narrationAudioUrl,
                    onClick: () => {
                      if (
                        !narrationSubmitting.current &&
                        observedNarration.current?.status !== "running"
                      ) {
                        if (cleanupJob?.textCleaned !== true) {
                          showToast({
                            type: "danger",
                            message:
                              "Clean up this Virtual first before narrating.",
                          });
                          return;
                        }
                        setShowNarrationSettings(true);
                      }
                    },
                    disabled:
                      !narrationStatusLoaded ||
                      typeof cleanupJob?.textCleaned !== "boolean" ||
                      narrationRunning ||
                      cleanupRunning,
                    progress: narrationRunning ? narrationProgress : undefined,
                    description: narrationRunning
                      ? narrationDescription
                      : undefined,
                  },
                ]
              : []),
            ...(currentCheckpoint
              ? [
                  {
                    label: "Resume reading",
                    icon: "bookmark-outline",
                    onClick: () => {
                      closeLearnMenu();
                      resumeCheckpoint();
                    },
                  },
                ]
              : []),
            ...(role === "owner" && !isVicarious
              ? [
                  {
                    label: isVirtual ? "Delete Virtual" : "Delete course",
                    icon: "trash-outline",
                    onClick: () => setShowDeleteModal(true),
                    danger: true,
                  },
                ]
              : []),
          ]}
        />

        <NarrationSettingsModal
          open={showNarrationSettings}
          onClose={() => {
            if (!narrationSubmitting.current) setShowNarrationSettings(false);
          }}
          onStart={narrateVirtual}
          busy={startingNarration}
          disabled={narrationRunning || cleanupRunning || typeof cleanupJob?.textCleaned !== "boolean"}
          initialSettings={narrationJob?.settings}
          textCleaned={cleanupJob?.textCleaned === true}
        />

        <ConfirmationModal
          open={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteCourse}
          title={isVirtual ? "Delete Virtual" : "Delete course"}
          message={`Are you sure you want to delete "${topic}"? This action cannot be undone.`}
          confirmText='Delete'
          cancelText='Cancel'
          confirmVariant='danger'
          isLoading={isDeleting}
        />

        <Modal
          open={viewingNote != null}
          onClose={() => setViewingNote(null)}
          title={viewingNote?.label ? `Note: ${viewingNote.label}` : "Note"}
        >
          <div className='flex flex-col gap-4'>
            {viewingNote?.chapter && (
              <p className='text-xs font-medium text-dr-text-muted'>
                {viewingNote.chapter}
              </p>
            )}
            {viewingNote?.text && (
              <div className='rounded-xl border-l-4 border-dr-accent bg-dr-surface-light p-3'>
                <p className='text-sm italic text-dr-text'>
                  &quot;{viewingNote.text}&quot;
                </p>
              </div>
            )}
            <div className='rounded-xl bg-dr-surface-light p-3'>
              <p className='text-sm text-dr-text'>
                {viewingNote?.note ? <GardenText text={viewingNote.note} owner /> : "No note"}
              </p>
            </div>
            <div className='flex justify-end'>
              <Button secondary onClick={() => setViewingNote(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>

        {editingCourse && (
          <CourseEditModal
            course={editingCourse}
            subjects={subjects}
            onClose={() => setEditingCourse(null)}
            onSaved={handleCourseSaved}
          />
        )}
      </div>

      {!isVicarious && <ChatWidget topic={topic} />}

      {role === "owner" && !isVicarious && (
        <CollaborateModal
          open={showCollaborateModal}
          onClose={() => setShowCollaborateModal(false)}
          topic={topic}
        />
      )}
    </div>
  );
};
