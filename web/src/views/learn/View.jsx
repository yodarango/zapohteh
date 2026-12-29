/* eslint-disable react/prop-types */
import { memo, useState, useEffect, useRef, useCallback, useMemo } from "react";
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
  CategoryTree,
  ContentLinks,
  AuthorInput,
} from "@components/shared";
import {
  Button,
  Confetti,
  Loading,
  Thumbnail,
  ConfirmationModal,
  Modal,
  Input,
  Select,
  TextArea,
  Tooltip,
} from "@ds";
import {
  API_GET_TOPIC,
  API_POST_COURSE_COVER_IMAGE,
  API_POST_CHAPTER_IMAGE,
  API_GET_READING_PROGRESS,
  API_VIRTUAL_CHECKPOINT,
  API_POST_READING_PROGRESS,
  API_GET_SUBJECTS,
  API_GET_COURSE_SUBJECTS,
  API_DELETE_COURSE,
  API_PUT_COURSE,
  API_GET_COURSE_IMAGES,
  API_PUT_COURSE_COVER,
  API_GET_COURSE_HIGHLIGHTS,
  API_PUT_COURSE_HIGHLIGHTS,
  API_GET_HIGHLIGHTS,
  API_POST_COURSE_SHARE,
  API_BASE,
  ROUTE_VIRTUAL_READER,
  ROUTE_COURSES,
  ROUTE_VIRTUALS,
  ROUTE_CREATE,
  ROUTE_CREATE_QUEUE,
  isVirtualSource,
  VIRTUAL_MATERIAL_TYPES,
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
import { LessonAssets } from "./LessonAssets";
import { TouchHighlighter } from "./TouchHighlighter";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

// turns a chapter title into a DOM id that can be used as an anchor target
const chapterSlug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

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
  virtual = false,
  assets,
  completion,
  onCompletionChange,
}) => {
  const [activeTab, setActiveTab] = useState("chapters");

  return (
    <div
      className={`flex min-h-0 flex-1 flex-col gap-3 ${isOpen ? "w-full" : "w-12 shrink-0"}`}
    >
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
            {isOpen && <span>{tab.label}</span>}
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
  // declared chapter titles and whether the lesson was imported from a source;
  // imported lessons use the titles to split chapters (see splitChapters)
  const [chapterTitles, setChapterTitles] = useState(null);
  const [isImportedLesson, setIsImportedLesson] = useState(false);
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
  // titles of chapters whose images are currently being generated
  const [generating, setGenerating] = useState(new Set());
  // zero-based indices of chapters that have been marked as read
  const [readChapters, setReadChapters] = useState(new Set());
  // all available subjects and the ids currently assigned to this course
  const [subjects, setSubjects] = useState([]);
  const [courseSubjectIds, setCourseSubjectIds] = useState(new Set());
  const [coverImageLoading, setCoverImageLoading] = useState(false);
  // token of the public share link when the lesson is shared, "" otherwise
  const [shareToken, setShareToken] = useState("");
  // caller's role on this lesson: "owner" or "collaborator" (drives which
  // management controls are rendered)
  const [role, setRole] = useState("owner");
  const [showCollaborateModal, setShowCollaborateModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isChaptersOpen, setIsChaptersOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editLanguage, setEditLanguage] = useState("");
  const [editMaterialType, setEditMaterialType] = useState("");
  const [editAuthor, setEditAuthor] = useState("");
  const [editSubjectIds, setEditSubjectIds] = useState(new Set());
  const [courseImages, setCourseImages] = useState([]);
  const [selectedCoverImage, setSelectedCoverImage] = useState("");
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

  const topic = routeTopic || "";
  const isAuthenticated = state.isAuthenticated;
  const isVirtual = isVirtualSource(source) || (!source && isImportedLesson);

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
      ? "Waiting for Tangereen…"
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
            setChapterTitles(updated.data.chapters || null);
            setCheckpoint(null);
            setSelectedCheckpoint(null);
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
          "Cleanup started in Tangereen. You can leave this page while it runs.",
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

  const { intro, chapters } = useMemo(
    () => splitChapters(content, isImportedLesson ? chapterTitles : null),
    [content, isImportedLesson, chapterTitles],
  );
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
      setIsImportedLesson(false);
      setReadChapters(new Set());
      setHighlights([]);
      const session = {
        topic: routeTopic,
        confirmed: [],
        pending: [],
        running: false,
        ready: false,
      };
      highlightSession.current = session;
      try {
        const [topicRes, progressRes, subjectsRes, courseSubjectsRes] =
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
          ]);
        const topicResult = await topicRes.json();
        const progressResult = await progressRes.json();
        const subjectsResult = await subjectsRes.json();
        const courseSubjectsResult = await courseSubjectsRes.json();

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
          setRole(topicResult.data?.role || "owner");
          setChapterTitles(topicResult.data?.chapters || null);
          setIsImportedLesson(!!topicResult.data?.imported);
          setSource(topicResult.data?.source || "");
          setRevision(topicResult.data?.revision || "");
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
  }, [routeTopic, showToast, isAuthenticated]);

  const openEditModal = useCallback(async () => {
    setEditTitle(topic);
    setEditLanguage(courseLanguage);
    setEditMaterialType(materialType);
    setEditAuthor(author);
    setEditSubjectIds(new Set(courseSubjectIds));
    setSelectedCoverImage(coverImagePath);
    setShowEditModal(true);
    try {
      const res = await fetch(
        `${API_GET_COURSE_IMAGES}?topic=${encodeURIComponent(topic)}`,
        { headers: authHeaders() },
      );
      const result = await res.json();
      if (res.ok && result.data?.images) {
        setCourseImages(result.data.images);
      }
    } catch {
      // ignore image loading errors
    }
  }, [topic, courseLanguage, materialType, author, courseSubjectIds, coverImagePath]);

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

  const createCoverImage = async () => {
    setCoverImageLoading(true);
    try {
      const res = await fetch(API_POST_COURSE_COVER_IMAGE, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ topic }),
      });
      const result = await res.json();
      if (!res.ok || result.error) {
        throw new Error(result.error || "Failed to create cover image");
      }
      if (result.data?.coverImagePath) {
        setCoverImagePath(result.data.coverImagePath);
      }
      showToast({
        type: "success",
        message: coverImagePath
          ? "Cover image recreated"
          : "Cover image created",
      });
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to create cover image",
      });
    } finally {
      setCoverImageLoading(false);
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
          <div class="research-content">${introHtml}${chaptersHtml}${bibliography ? `<h2>Bibliography</h2>${marked.parse(bibliography)}` : ""}</div>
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

  const handleSaveEdit = async () => {
    const title = editTitle.trim();
    if (!title) {
      showToast({ type: "danger", message: "Title is required" });
      return;
    }
    if (isVirtual && !VIRTUAL_MATERIAL_TYPES.includes(editMaterialType)) {
      showToast({ type: "danger", message: "Choose a Virtual material type" });
      return;
    }
    setIsSavingEdit(true);
    try {
      const response = await fetch(
        `${API_PUT_COURSE}/${encodeURIComponent(topic)}`,
        {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify({
            title,
            language: editLanguage,
            ...(isVirtual ? { materialType: editMaterialType, author: editAuthor.trim() } : {}),
            subjectIds: Array.from(editSubjectIds),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error || "Failed to update course");
      }

      if (selectedCoverImage && selectedCoverImage !== coverImagePath) {
        const coverRes = await fetch(API_PUT_COURSE_COVER, {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify({
            topic,
            coverImagePath: selectedCoverImage,
          }),
        });
        const coverResult = await coverRes.json();
        if (!coverRes.ok || coverResult.error) {
          throw new Error(coverResult.error || "Failed to update cover image");
        }
      }

      showToast({
        type: "success",
        message: isVirtual ? "Virtual updated" : "Course updated",
      });
      setShowEditModal(false);
      // Navigate to the new course URL if the title changed.
      const newId = result.data?.id;
      if (newId && newId !== topic) {
        navigate(lessonPath(newId, source), {
          replace: true,
        });
      } else {
        // Refresh the current page so the updated subjects/language/cover are reflected.
        window.location.reload();
      }
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to update course",
      });
    } finally {
      setIsSavingEdit(false);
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
    if (canCheckpoint && readingRef.current) {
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
    }
  };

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
          </div>

          <div className='mb-6'>
            <ContentRating
              contentType={isVirtual ? "virtual" : "course"}
              contentId={routeTopic}
              byTitle
              label={`Your rating for ${topic}`}
            />
          </div>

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
                    <NotePhotoButton onText={setHighlightNote} className='flex items-center gap-1.5 text-xs font-medium text-dr-accent disabled:opacity-50' label='Add from photo' queueKey='highlight-note-photo' />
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
              className='flex items-center gap-2 rounded-xl border border-dr-border bg-dr-surface px-3 py-2 text-sm font-semibold text-dr-text shadow-sm transition-colors hover:bg-dr-surface-light'
              aria-label='Close menu'
            >
              <ion-icon name='close-outline'></ion-icon>
              <span>Close</span>
            </button>
          </div>
        )}
        <CourseNavigation
          key={routeTopic}
          virtual={isVirtual}
          chapters={chapters}
          readChapters={readChapters}
          onChapterClick={scrollToChapter}
          isOpen={isChaptersOpen}
          onToggle={() => setIsChaptersOpen((open) => !open)}
          completion={routeTopic}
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
                    label: "Share lesson",
                    icon: "share-social-outline",
                    onClick: shareCourse,
                  },
                  {
                    label: "Unshare",
                    icon: "eye-off-outline",
                    onClick: unshareCourse,
                    disabled: !shareToken,
                  },
                  {
                    label: "Collaborate",
                    icon: "people-outline",
                    onClick: () => setShowCollaborateModal(true),
                  },
                  {
                    label: isVirtual ? "Edit Virtual" : "Edit course",
                    icon: "create-outline",
                    onClick: openEditModal,
                  },
                  {
                    label: coverImagePath
                      ? "Recreate cover image"
                      : "Create cover image",
                    icon: "image-outline",
                    onClick: createCoverImage,
                    disabled: coverImageLoading,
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
                      )
                        setShowNarrationSettings(true);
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

        <Modal
          open={showEditModal}
          onClose={() => setShowEditModal(false)}
          title={isVirtual ? "Edit Virtual" : "Edit course"}
        >
          <div className='flex flex-col gap-4'>
            <div>
              <label className='mb-1 block text-sm font-medium text-dr-text'>
                Title
              </label>
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder='Course title'
              />
            </div>
            {isVirtual && (
              <label className='block space-y-1'><span className='text-sm font-medium text-dr-text'>Author</span><AuthorInput maxLength={500} value={editAuthor} onChange={(event) => setEditAuthor(event.target.value)} placeholder='Required to complete review' /><span className='text-xs text-dr-text-muted'>Without an author, this Virtual remains marked to review.</span></label>
            )}
            {isVirtual && (
              <Select
                label='Material type'
                value={editMaterialType}
                onChange={setEditMaterialType}
                placeholder='Choose a material type'
                options={VIRTUAL_MATERIAL_TYPES.map((type) => ({
                  value: type,
                  label: type.charAt(0).toUpperCase() + type.slice(1),
                }))}
              />
            )}
            {showEditModal && (
              <ContentLinks
                kind={isVirtual ? "virtual" : "course"}
                id={routeTopic}
                byTitle
              />
            )}
            <div>
              <label className='mb-1 block text-sm font-medium text-dr-text'>
                Language
              </label>
              <Select
                value={editLanguage}
                onChange={(val) => setEditLanguage(val)}
                options={[
                  { value: "", label: "Select language" },
                  { value: "english", label: "English" },
                  { value: "spanish", label: "Spanish" },
                  { value: "italian", label: "Italian" },
                  { value: "german", label: "German" },
                  { value: "koine greek", label: "Koine Greek" },
                ]}
              />
            </div>
            <div>
              <label className='mb-1 block text-sm font-medium text-dr-text'>
                Subjects
              </label>
              <CategoryTree
                categories={subjects}
                selectedIds={editSubjectIds}
                onToggle={(id) =>
                  setEditSubjectIds((current) => {
                    const next = new Set(current);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
              />
            </div>
            {courseImages.length > 0 && (
              <div>
                <label className='mb-1 block text-sm font-medium text-dr-text'>
                  Thumbnail
                </label>
                <div className='grid grid-cols-3 gap-2'>
                  {courseImages.map((image) => {
                    const selected = selectedCoverImage === image;
                    return (
                      <button
                        key={image}
                        type='button'
                        onClick={() => setSelectedCoverImage(image)}
                        className={`relative overflow-hidden rounded-xl border-2 transition-all ${
                          selected
                            ? "border-dr-accent"
                            : "border-transparent hover:border-dr-border"
                        }`}
                      >
                        <img
                          src={image}
                          alt='Course thumbnail option'
                          className='aspect-square w-full object-cover'
                        />
                        {selected && (
                          <div className='absolute right-1 top-1 rounded-full bg-dr-accent p-1 text-white'>
                            <ion-icon name='checkmark-outline' />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className='flex justify-end gap-2'>
              <Button
                secondary
                onClick={() => setShowEditModal(false)}
                disabled={isSavingEdit}
              >
                Cancel
              </Button>
              <Button
                primary
                onClick={handleSaveEdit}
                isLoading={isSavingEdit}
                disabled={isSavingEdit}
              >
                Save
              </Button>
            </div>
          </div>
        </Modal>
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
