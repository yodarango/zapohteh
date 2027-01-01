import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { ContentRating, CompletionButton, ContentCardBadge, ContentCardLinks, ContentDuration, ContentProgress, SubjectTagMarquee, useContentSelection } from "@components/shared";
import { Link } from "react-router-dom";
import {
  Loading,
  Thumbnail,
  Tooltip,
  ConfirmationModal,
  Button,
} from "@ds";
import {
  API_GET_COURSES,
  API_DELETE_COURSE,
  API_GET_SUBJECTS,
  API_GET_SHARED_COURSES,
  API_POST_COURSE_LEAVE,
  ROUTE_CREATE,
  lessonPath,
  isVirtualSource,
  VIRTUAL_MATERIAL_TYPES,
} from "@constants";
import { useGet, formatLocalTime, getAuthToken, usePreserveScroll } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { useContentFilters } from "../useContentFilters";
import { FilterSyncStatus } from "../FilterSyncStatus";
import { ContentFilters, ContentTabs } from "../ContentFilters";
import { BulkActions } from "../BulkActions";
import { matchesContentFilters, parseContentFilters, parseContentSorts, sortContentItems } from "../contentFilterUtils";
import { bulkStatusPatch, revertPatch } from "../bulkChanges";
import { CourseEditModal } from "./CourseEditModal";

// Soft background tints rotated across the course cards to echo the reference
// design's colorful thumbnails.
const TINTS = [
  "bg-amber-100 text-amber-700",
  "bg-teal-100 text-teal-700",
  "bg-rose-100 text-rose-700",
  "bg-indigo-100 text-indigo-700",
  "bg-emerald-100 text-emerald-700",
  "bg-fuchsia-100 text-fuchsia-700",
];

const LANGUAGE_FLAGS = {
  english: "🇬🇧",
  spanish: "🇪🇸",
  italian: "🇮🇹",
  german: "🇩🇪",
  "koine greek": "🇬🇷",
};

// Badge shown on each course card indicating how the lesson was created.
const SOURCE_BADGES = { ai: "AI", doc: "PDF", web: "Web" };

// Icons shown beside each Virtual material type tab.
const VIRTUAL_TAB_ICONS = {
  book: "book-outline",
  article: "newspaper-outline",
  essay: "document-text-outline",
  blog: "globe-outline",
};

const languageFlag = (language) => {
  if (!language) return null;
  return LANGUAGE_FLAGS[language.toLowerCase()] || "🏳️";
};

const ReadingProgress = ({ course, completed }) => {
  const virtual = isVirtualSource(course.source);
  const percent = completed ? 100 : virtual ? (course.checkpointPercent ?? 0) : course.totalChapters > 0
    ? Math.round(course.readChapters * 100 / course.totalChapters)
    : 0;

  return <ContentProgress label='Reading progress' percent={percent} />;
};

/* *************************************************************************************************
 * A single course card, shared by the All and Shared tabs. Cards of courses shared with the
 * caller (role "collaborator") show the owner and a Leave action instead of Delete; the caller's
 * own shared courses carry a small people marker.
 * *************************************************************************************************
 */
const CourseCard = ({ course, index, onDelete, onLeave, onEdit, sharedMarker, selection }) => {
  const [completed, setCompleted] = useState(course.isRead ?? false);
  const selectId = String(course.databaseId || course.id);
  // eslint-disable-next-line react/prop-types -- CourseCard follows the existing untyped course shape.
  const deleteLabel = `Delete ${course.name}`;
  if (course.reviewRequired) return <div data-select-id={selectId} className={selection.cardClass(selectId, "flex flex-col gap-3 rounded-2xl border border-amber-300 bg-dr-surface p-4")}>
    <span className='self-start rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900'>Review required</span>
    <Link to={lessonPath(course.id, course.source)} className='font-semibold text-dr-text'>{course.name}</Link>
    <p className='text-sm text-dr-text-muted'>Creation needs attention. Open this item to review it or retry failed steps from the creation queue.</p>
    {course.authorReviewRequired && <p className='text-sm font-semibold text-amber-900'>To review: author required</p>}
    <div className='mt-auto flex'><ContentDuration minutes={course.wordCount / 238} estimated /></div>
  </div>;
  return (
  <div data-select-id={selectId} className={selection.cardClass(selectId, "group relative flex flex-col gap-3 rounded-2xl border border-dr-border bg-dr-surface p-4 transition-colors hover:border-dr-accent")}>
    {course.authorReviewRequired && course.role !== "collaborator" && <button type='button' onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit?.(course); }} className='self-start rounded-lg bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900'>To review: add author</button>}
    <CompletionButton kind={isVirtualSource(course.source) ? "virtual" : "course"} id={course.databaseId || course.id} byTitle={!course.databaseId} initialCompleted={course.databaseId ? course.isRead : undefined} initialStarted={course.databaseId ? course.readingStarted : undefined} onStatusChange={setCompleted} className='absolute right-6 top-6 z-10' />
    {course.role !== "collaborator" && <button type='button' onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit?.(course); }} aria-label={`Edit ${course.name}`} title={isVirtualSource(course.source) ? "Edit Virtual" : "Edit course"} className='absolute right-18 top-6 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-dr-accent shadow-sm transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name='create-outline' className='text-xl' aria-hidden='true' /></button>}
    <ContentCardBadge label={isVirtualSource(course.source) ? course.materialType : "Course"} className='right-6 top-[4.5rem]' />
    <Link
      to={lessonPath(course.id, course.source)}
      className='flex flex-col gap-3'
    >
      {course.coverImagePath ? (
        <Thumbnail
          src={course.coverImagePath}
          alt={course.name}
          className='h-28 w-full rounded-xl'
        />
      ) : (
        <div
          className={`flex h-28 items-center justify-center rounded-xl text-3xl ${
            TINTS[index % TINTS.length]
          }`}
        >
          <ion-icon name='book-outline'></ion-icon>
        </div>
      )}
      <div className='flex items-center justify-between gap-2'>
        <span className='flex min-w-0 items-center gap-2 font-semibold text-dr-text'>
          {course.language && (
            <span className='shrink-0' title={course.language}>{languageFlag(course.language)}</span>
          )}
          <Tooltip hoverTrigger={course.name} className='min-w-0'>
            {course.name}
          </Tooltip>
        </span>
        <span className='flex shrink-0 items-center gap-1.5'>
          {sharedMarker && (
            <span
              className='flex items-center text-dr-text-muted'
              title='Shared with collaborators'
            >
              <ion-icon name='people-outline'></ion-icon>
            </span>
          )}
          <span className='rounded-full border border-dr-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-dr-text-muted'>
            {SOURCE_BADGES[course.source] || "AI"}
          </span>
        </span>
      </div>
	  {isVirtualSource(course.source) && course.author && <span className='text-sm text-dr-text-muted'>{course.author}</span>}

      {course.role === "collaborator" && course.owner && (
        <span className='text-xs text-dr-text-muted'>by @{course.owner}</span>
      )}

      <div className='flex flex-col gap-0.5 text-xs text-dr-text-muted'>
        <span>Created: {formatLocalTime(course.createdAt)}</span>

        {!isVirtualSource(course.source) && !(course.totalChapters > 0 && course.readChapters === course.totalChapters) && (
          <span>
            Last read:{" "}
            {course.lastReadAt
              ? formatLocalTime(course.lastReadAt)
              : "Not started"}
          </span>
        )}

        {!isVirtualSource(course.source) && course.completedAt && (
          <span className='text-dr-success'>
            Completed: {formatLocalTime(course.completedAt)}
          </span>
        )}
      </div>

      <ReadingProgress course={course} completed={completed} />

    </Link>
    <SubjectTagMarquee subjects={course.subjects} />

    {/* eslint-disable-next-line react/prop-types -- CourseCard follows the existing untyped course shape. */}
    {course.databaseId > 0 && <ContentRating contentType={isVirtualSource(course.source) ? "virtual" : "course"} contentId={course.databaseId} label={`Your rating for ${course.name}`} initialRating={course.rating} />}

    <div className='mt-auto flex items-center justify-start gap-1'>
      {/* eslint-disable-next-line react/prop-types -- CourseCard follows the existing untyped course shape. */}
      <ContentCardLinks kind={isVirtualSource(course.source) ? "virtual" : "course"} id={course.databaseId} title={course.name} links={course.links} includeLinked={course.role !== "collaborator"} />
      {onLeave ? (
        <Button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onLeave(course);
          }}
          className='w-auto'
          secondary
        >
          <ion-icon name='exit-outline' className='text-lg' />
          Leave
        </Button>
      ) : (
        <button
          type='button'
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(course);
          }}
          className='flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-dr-danger shadow-none focus-visible:outline-2 focus-visible:outline-dr-danger'
          aria-label={deleteLabel}
          title={deleteLabel}
        >
          <ion-icon name='trash-outline' className='text-lg' aria-hidden='true' />
        </button>
      )}
      <ContentDuration minutes={course.wordCount / 238} estimated />
    </div>
  </div>
  );
};

/* *************************************************************************************************
 * Lists researched topics returned by the backend as a grid of course cards,
 * each linking to its assembled markdown at /learn/:courseId.
 * *************************************************************************************************
 */
export const CoursesView = ({ virtuals = false }) => {
  const { showToast } = useAppContext();
  const library = virtuals ? "virtuals" : "courses";
  const createLabel = virtuals ? "Import a Virtual" : "Create a course";
  const { values: filters, update: updateFilter, ready: filtersReady, error: filterError, retry: retryFilters } = useContentFilters(library, { query: "", sortBy: virtuals ? "created" : "lastRead" });
  const selection = useContentSelection();
  const query = typeof filters.query === "string" ? filters.query : "";
  // Keep the viewport on the filter input when a filter commit re-renders the
  // course/virtual list below (the browser can otherwise jump to the bottom).
  usePreserveScroll(query);

  const {
    data: subjectsData,
    loading: subjectsLoading,
    refetch: refetchSubjects,
  } = useGet({ url: API_GET_SUBJECTS, avoidFirstFetch: true });
  const subjects = useMemo(() => subjectsData || [], [subjectsData]);

  // Fetch subjects on demand: the first time the subject filter popup or the bulk
  // subject picker needs them, instead of when the page first renders.
  const ensureSubjects = useCallback(() => {
    if (subjectsData || subjectsLoading) return;
    refetchSubjects();
  }, [subjectsData, subjectsLoading, refetchSubjects]);

  useEffect(() => {
    if (selection.selecting) ensureSubjects();
  }, [selection.selecting, ensureSubjects]);

  const searchUrl = `${API_GET_COURSES}?library=${library}`;

  const {
    data,
    loading,
    error,
    refetch: refetchCourses,
    setData: setCoursesData,
  } = useGet({
    url: searchUrl,
  });
  const courses = useMemo(() => data || [], [data]);
  const [readOverrides, setReadOverrides] = useState({});

  useEffect(() => {
    const sync = (event) => {
      if (event.detail.kind !== (virtuals ? "virtual" : "course")) return;
      const { id, topic, completed, firstCompletion } = event.detail;
      const key = id != null ? `id:${id}` : `topic:${topic}`;
      const override = { completed, finishedAt: completed && firstCompletion ? new Date().toISOString() : null };
      setReadOverrides((current) => ({ ...current, [key]: override, ...(topic ? { [`topic:${topic}`]: override } : {}) }));
    };
    window.addEventListener("asset-completion-saved", sync);
    return () => window.removeEventListener("asset-completion-saved", sync);
  }, [virtuals]);

  const [courseToDelete, setCourseToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [courseToEdit, setCourseToEdit] = useState(null);

  const openCourseEdit = useCallback((course) => {
    ensureSubjects();
    setCourseToEdit(course);
  }, [ensureSubjects]);

  // "all" lists every own course with filters; "shared" lists the courses that
  // involve collaborators (mine with accepted collaborators + shared with me)
  const [activeTab, setActiveTab] = useState("all");
  const materialTab = virtuals && activeTab !== "all" && activeTab !== "shared" ? activeTab : "";
  const hasFilters = !!query.trim() || !!materialTab;

  const {
    data: sharedData,
    loading: sharedLoading,
    error: sharedError,
    refetch: refetchShared,
    setData: setSharedData,
  } = useGet({ url: `${API_GET_SHARED_COURSES}?library=${library}`, avoidFirstFetch: true });
  const sharedCourses = useMemo(() => sharedData || [], [sharedData]);
  const coursesRef = useRef(courses);
  coursesRef.current = courses;
  const sharedRef = useRef(sharedCourses);
  sharedRef.current = sharedCourses;

  // Auto-saved edits from the course/virtual modal patch the matching card in
  // place so the grid stays current without a full refetch (which would flash
  // the loading state). `previousId` is the topic the modal saved to, which may
  // change when a title is renamed.
  const applyCourseSaved = useCallback((saved) => {
    const patch = (course) =>
      String(course.id) === String(saved.previousId)
        ? {
            ...course,
            id: saved.id,
            name: saved.title,
            language: saved.language,
            ...(saved.materialType != null ? { materialType: saved.materialType } : {}),
            ...(saved.author != null ? { author: saved.author, authorReviewRequired: !saved.author } : {}),
            ...(saved.subjectIds
              ? { subjects: saved.subjectIds.map((id) => subjects.find((subject) => subject.id === id)).filter(Boolean) }
              : {}),
          }
        : course;
    setCoursesData((current) => (Array.isArray(current) ? current.map(patch) : current));
    setSharedData((current) => (Array.isArray(current) ? current.map(patch) : current));
  }, [subjects, setCoursesData, setSharedData]);

  // fetch the shared list the first time the Shared tab is opened
  useEffect(() => {
    if (activeTab === "shared") refetchShared();
  }, [activeTab, refetchShared]);

  useEffect(() => {
    if (sharedError) {
      showToast({ type: "danger", message: String(sharedError) });
    }
  }, [sharedError, showToast]);

  // Removes the caller's own collaboration from a course shared with them.
  const leaveCourse = async (course) => {
    try {
      const response = await fetch(
        `${API_POST_COURSE_LEAVE}/${encodeURIComponent(course.id)}/leave`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + getAuthToken(),
          },
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.errors || result.error || "Failed to leave course");
      }
      showToast({ type: "success", message: "Left course" });
      refetchShared();
    } catch (err) {
      showToast({ type: "danger", message: err.message });
    }
  };

  const parsed = parseContentFilters(query);
  const sortClauses = parseContentSorts(parsed);
  const matchesCourseFilters = (course) => {
    const override = readOverrides[`id:${course.databaseId}`] ?? readOverrides[`topic:${course.id}`];
    const isRead = override?.completed ?? course.isRead;
    const finishedAt = override ? (isRead ? (course.finishedAt || override.finishedAt) : null) : course.finishedAt;
    return matchesContentFilters({ ...course, title: course.name, isRead, finishedAt, started: course.readingStarted, subjectIds: (course.subjects || []).map((subject) => subject.id) }, parsed, subjects, { allowSort: true });
  };
  const filterCourses = (list) => list.filter((course) => matchesCourseFilters(course) && (!virtuals || !materialTab || course.materialType === materialTab));
  const defaultSort = [{ field: virtuals ? "createdAt" : "lastReadOrCreatedAt", direction: "desc" }];
  const sorts = sortClauses.some((sort) => sort.field) ? sortClauses : filters.sortBy === "title" ? [{ field: "name", direction: "asc" }] : filters.sortBy === "created" ? [{ field: "createdAt", direction: "desc" }] : defaultSort;
  const sortedCourses = sortContentItems(filterCourses(courses), sorts);
  const filteredShared = sortContentItems(filterCourses(sharedCourses), sorts);
  const matchingOwn = courses.filter(matchesCourseFilters);
  const matchingShared = sharedCourses.filter(matchesCourseFilters);
  const tabCounts = {
    all: matchingOwn.length,
    shared: matchingShared.length,
    ...(virtuals ? Object.fromEntries(VIRTUAL_MATERIAL_TYPES.map((type) => [type, matchingOwn.filter((course) => course.materialType === type).length])) : {}),
  };

  // Applies a bulk action optimistically to the local course lists and read overrides,
  // returning a function that reverts just this item if its request fails.
  const applyCourseOptimistic = (item, change) => {
    if (!change) return undefined;
    const same = (course) => (item.databaseId ? String(course.databaseId) === String(item.databaseId) : String(course.id) === String(item.id));
    const mapList = (setter, transform) => setter((current) => (Array.isArray(current) ? current.map(transform) : current));
    if (change.action === "delete") {
      const inOwn = coursesRef.current.some(same);
      const inShared = sharedRef.current.some(same);
      setCoursesData((current) => (Array.isArray(current) ? current.filter((course) => !same(course)) : current));
      setSharedData((current) => (Array.isArray(current) ? current.filter((course) => !same(course)) : current));
      return () => {
        if (inOwn) setCoursesData((current) => (Array.isArray(current) && !current.some(same) ? [item, ...current] : current));
        if (inShared) setSharedData((current) => (Array.isArray(current) && !current.some(same) ? [item, ...current] : current));
      };
    }
    let patch = null;
    let override = null;
    if (change.action === "status") {
      patch = bulkStatusPatch(item, change.status, "readingStarted");
      override = { completed: change.status === "complete", finishedAt: change.status === "complete" ? patch.finishedAt : null };
    } else if (change.action === "subjects") {
      patch = { subjects: change.subjectIds.map((id) => subjects.find((subject) => subject.id === id)).filter(Boolean) };
    } else {
      return undefined;
    }
    const apply = (course) => (same(course) ? { ...course, ...patch } : course);
    mapList(setCoursesData, apply);
    mapList(setSharedData, apply);
    const restore = revertPatch(item, patch);
    const keys = [item.databaseId ? `id:${item.databaseId}` : null, item.id ? `topic:${item.id}` : null].filter(Boolean);
    const setOverride = (value) => setReadOverrides((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = value;
      return next;
    });
    if (override) setOverride(override);
    return () => {
      const undo = (course) => (same(course) ? { ...course, ...restore } : course);
      mapList(setCoursesData, undo);
      mapList(setSharedData, undo);
      if (override) setOverride({ completed: !!item.isRead, finishedAt: item.finishedAt || null });
    };
  };

  useEffect(() => {
    if (error) {
      showToast({ type: "danger", message: String(error) });
    }
  }, [error, showToast]);

  const handleDelete = async () => {
    if (!courseToDelete) return;
    setIsDeleting(true);
    try {
      const response = await fetch(
        `${API_DELETE_COURSE}/${encodeURIComponent(courseToDelete.id)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: "Bearer " + getAuthToken(),
          },
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error || "Failed to delete course");
      }
      showToast({ type: "success", message: "Course deleted" });
      refetchCourses();
      // keep the shared list in sync when deleting from the Shared tab
      if (sharedData) refetchShared();
    } catch (err) {
      showToast({ type: "danger", message: err.message });
    } finally {
      setIsDeleting(false);
      setCourseToDelete(null);
    }
  };

  if (!filtersReady) return filterError ? <FilterSyncStatus error={filterError} retry={retryFilters} /> : <p role='status' className='py-12 text-center text-dr-text-muted'>Loading saved filters…</p>;

  const selectedCourses = (activeTab === "shared" ? filteredShared : sortedCourses).filter((course) => selection.selected.has(String(course.databaseId || course.id)));

  return (
    <section>
      <div className={selection.selecting ? "sticky top-[72px] z-20 bg-dr-bg pb-3" : undefined}>
        <div className='mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between'>
          <div>
            <div className='mb-1 flex items-center gap-2'>
              <h1 className='text-2xl font-bold text-dr-text'>{virtuals ? "Virtuals" : "Courses"}</h1>
              <Link
                to={`${ROUTE_CREATE}/${library}`}
                aria-label={createLabel}
                title={createLabel}
                className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'
              >
                <ion-icon name='add-outline' className='text-2xl' aria-hidden='true' />
              </Link>
              {selection.selecting && selection.selected.size > 0 && <BulkActions entity='courses' items={selectedCourses} subjects={subjects} onOptimisticChange={applyCourseOptimistic} onComplete={() => selection.finish()} />}
            </div>
            <p className='text-sm text-dr-text-muted'>
              {virtuals ? "Read and annotate your imported PDFs and web articles." : "Your AI-generated lessons."}
            </p>
          </div>
        </div>

        <div className='mb-6'><ContentTabs label={virtuals ? "Virtual categories" : "Course visibility"} value={activeTab} onChange={setActiveTab} options={[{ value: "all", label: `All (${tabCounts.all})`, icon: "grid-outline" }, ...(virtuals ? VIRTUAL_MATERIAL_TYPES.map((type) => ({ value: type, label: `${type[0].toUpperCase() + type.slice(1)} (${tabCounts[type] ?? 0})`, icon: VIRTUAL_TAB_ICONS[type] })) : []), { value: "shared", label: `Shared (${tabCounts.shared})`, icon: "people-outline" }]} /></div>
        <div className='mb-4'><ContentFilters label={virtuals ? "Filter virtuals" : "Filter courses"} value={query} onChange={(value) => updateFilter("query", value)} allowSort subjects={subjects} subjectsLoading={subjectsLoading} onNeedSubjects={ensureSubjects} selectionPhase={selection.phase} onCycleSelecting={() => selection.cycleSelecting((activeTab === "shared" ? filteredShared : sortedCourses).map((course) => course.databaseId || course.id))} /></div>
      </div>
      <FilterSyncStatus error={filterError} retry={retryFilters} />

      {activeTab === "shared" && (
        <>
          {sharedLoading && (
            <div className='flex justify-center py-20'>
              <Loading size={40} />
            </div>
          )}

          {!sharedLoading && filteredShared.length === 0 && (
            <p className='py-20 text-center text-dr-text-muted'>
              {sharedCourses.length ? "No shared items match these filters." : "No shared lessons yet. Invite collaborators from a lesson page, or accept an invitation from the notifications bell."}
            </p>
          )}

          {!sharedLoading && filteredShared.length > 0 && (
            <div className='grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4' onClickCapture={selection.selectCapture}>
              {filteredShared.map((course, index) => (
                <CourseCard
                  key={`${course.role || "owner"}-${course.id}`}
                  course={course}
                  index={index}
                  selection={selection}
                  sharedMarker={course.role === "owner"}
                  onEdit={course.role !== "collaborator" ? openCourseEdit : undefined}
                  onDelete={
                    course.role === "owner"
                      ? (c) => setCourseToDelete(c)
                      : undefined
                  }
                  onLeave={
                    course.role === "collaborator" ? leaveCourse : undefined
                  }
                />
              ))}
            </div>
          )}
        </>
      )}

      {activeTab !== "shared" && (
        <>
      {loading && (
        <div className='flex justify-center py-20'>
          <Loading size={40} />
        </div>
      )}

      {!loading && sortedCourses.length === 0 && (
        <p className='py-20 text-center text-dr-text-muted'>
          {hasFilters ? "No matching items found. Try clearing your filters." : virtuals ? "No Virtuals found. Import a PDF or web article to get started." : "No courses found. Research a topic to get started."}
        </p>
      )}

      {!loading && sortedCourses.length > 0 && (
        <div className='grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4' onClickCapture={selection.selectCapture}>
          {sortedCourses.map((course, index) => (
            <CourseCard
              key={course.id}
              course={course}
              index={index}
              selection={selection}
              onEdit={openCourseEdit}
              onDelete={(c) => setCourseToDelete(c)}
            />
          ))}
        </div>
      )}
        </>
      )}

      <ConfirmationModal
        open={!!courseToDelete}
        onClose={() => setCourseToDelete(null)}
        onConfirm={handleDelete}
        title={virtuals ? "Delete Virtual" : "Delete course"}
        message={
          courseToDelete
            ? `Are you sure you want to delete "${courseToDelete.name}"? This action cannot be undone.`
            : ""
        }
        confirmText='Delete'
        cancelText='Cancel'
        confirmVariant='danger'
        isLoading={isDeleting}
      />

      {courseToEdit && (
        <CourseEditModal
          course={courseToEdit}
          subjects={subjects}
          onClose={() => setCourseToEdit(null)}
          onSaved={applyCourseSaved}
        />
      )}
    </section>
  );
};
