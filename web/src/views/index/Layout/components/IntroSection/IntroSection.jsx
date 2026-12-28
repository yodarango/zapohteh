import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Autocomplete,
  Button,
  FileInput,
  Input,
  Loading,
  Switch,
  SwitchInfo,
  TextArea,
} from "@ds";
import { AuthorInput, CategoryTree } from "@components/shared";
import { ContentTabs } from "@views/ContentFilters";
import {
  API_COURSE_JOBS,
  API_GET_SUBJECTS,
  VIRTUAL_MATERIAL_TYPES,
} from "@constants";
import { useGet, getAuthToken } from "@utils";
import {
  readStoredJSON,
  removeStoredItem,
  writeStoredJSON,
} from "@utils/localStorage";
import { useAppContext } from "@views/context/appContextProvider";
import { BookQueueForm } from "@views/library/BookQueueForm";
import { AudibleCreateForm } from "@views/audibles/AudibleCreateForm";
import { CreationQueue } from "./CreationQueue";

const FORM_STATE_KEY = "zapohteh-lesson-form";

// Available research depth levels for a topic
const RESEARCH_LEVELS = [
  { value: "low", label: "Low", icon: "cafe-outline" },
  { value: "medium", label: "Medium", icon: "search-outline" },
  { value: "high", label: "High", icon: "flask-outline" },
];

const LANGUAGES = ["English", "Italian", "Spanish", "German"];

const MATERIAL_TYPE_ICONS = {
  book: "book-outline",
  article: "newspaper-outline",
  essay: "document-text-outline",
  blog: "globe-outline",
};

const WRITING_STYLES = [
  { value: "academic", label: "Academic", icon: "school-outline" },
  { value: "professional", label: "Professional", icon: "briefcase-outline" },
  { value: "casual", label: "Casual", icon: "cafe-outline" },
];

// Lesson creation modes: AI research, PDF document import or web article import
const MODES = [
  { value: "ai", label: "AI", icon: "sparkles-outline" },
  { value: "pdf", label: "PDF", icon: "document-text-outline" },
  { value: "url", label: "URL", icon: "link-outline" },
];

export const IntroSection = () => {
  const navigate = useNavigate();
  const { contentType } = useParams();
  const [params] = useSearchParams();
  const requestedType = contentType || params.get("type");
  const contentKind = ["courses", "virtuals", "books", "audibles"].includes(
    requestedType,
  )
    ? requestedType
    : "courses";
  const virtuals = contentKind === "virtuals";
  const books = contentKind === "books";
  const audibles = contentKind === "audibles";
  const { showToast } = useAppContext();
  const [saved] = useState(() => readStoredJSON(FORM_STATE_KEY) || {});
  const [importMode, setImportMode] = useState(() =>
    saved.mode === "url" ? "url" : "pdf",
  );
  const mode = virtuals ? importMode : "ai";
  const [titles, setTitles] = useState(() => {
    if (saved.titles && typeof saved.titles === "object") {
      return {
        ai: typeof saved.titles.ai === "string" ? saved.titles.ai : "",
        pdf: typeof saved.titles.pdf === "string" ? saved.titles.pdf : "",
        url: typeof saved.titles.url === "string" ? saved.titles.url : "",
      };
    }
    return {
      ai: "",
      pdf: "",
      url: "",
      [saved.mode || "ai"]: typeof saved.title === "string" ? saved.title : "",
    };
  });
  const [input, setInput] = useState(() =>
    typeof saved.input === "string" ? saved.input : "",
  );
  const [level, setLevel] = useState(() =>
    RESEARCH_LEVELS.some((option) => option.value === saved.level)
      ? saved.level
      : "medium",
  );
  const [language, setLanguage] = useState(() =>
    LANGUAGES.includes(saved.language) ? saved.language : "English",
  );
  const [translateTo, setTranslateTo] = useState(() =>
    LANGUAGES.includes(saved.translateTo) ? saved.translateTo : "",
  );
  const [materialType, setMaterialType] = useState(() =>
    VIRTUAL_MATERIAL_TYPES.includes(saved.materialType)
      ? saved.materialType
      : "",
  );
  const [author, setAuthor] = useState("");
  const [writingStyle, setWritingStyle] = useState(() =>
    WRITING_STYLES.some((option) => option.value === saved.writingStyle)
      ? saved.writingStyle
      : "academic",
  );
  const [searchWeb, setSearchWeb] = useState(() => saved.searchWeb === true);
  const [loading, setLoading] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [jobsError, setJobsError] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(
    () => saved.notifyEmail === true,
  );
  const [autoSubjects, setAutoSubjects] = useState(true);
  const [cleanText, setCleanText] = useState(true);
  const requestRef = useRef(null);
  const [selectedSubjects, setSelectedSubjects] = useState(
    () =>
      new Set(
        Array.isArray(saved.selectedSubjects)
          ? saved.selectedSubjects.filter(Number.isInteger)
          : [],
      ),
  );
  const [url, setUrl] = useState(() =>
    typeof saved.url === "string" ? saved.url : "",
  );
  // the selected PDF file is intentionally not persisted to localStorage
  const [pdfFile, setPdfFile] = useState(null);
  const title = titles[mode];

  // Persist form state to localStorage whenever it changes
  useEffect(() => {
    const state = {
      titles,
      input,
      level,
      language,
      translateTo,
      materialType,
      writingStyle,
      searchWeb,
      notifyEmail,
      mode: importMode,
      url,
      selectedSubjects: Array.from(selectedSubjects),
    };
    writeStoredJSON(FORM_STATE_KEY, state);
  }, [
    titles,
    input,
    level,
    language,
    translateTo,
    materialType,
    writingStyle,
    searchWeb,
    notifyEmail,
    importMode,
    url,
    selectedSubjects,
  ]);

  const {
    data: subjects,
    loading: subjectsLoading,
    error: subjectsError,
  } = useGet({ url: API_GET_SUBJECTS });

  useEffect(() => {
    if (subjectsError) {
      showToast({
        type: "danger",
        message: String(subjectsError),
      });
    }
  }, [subjectsError, showToast]);

  const toggleSubject = (id) => {
    setSelectedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectPDF = (file) => {
    if (loading || !file) return;
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      showToast({ type: "danger", message: "Please choose a PDF file" });
      return;
    }
    setPdfFile(file);
  };

  const loadJobs = useCallback(async () => {
    try {
      const response = await fetch(`${API_COURSE_JOBS}?limit=50&offset=0`, {
        headers: { Authorization: "Bearer " + getAuthToken() },
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not load jobs");
      const next = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      setJobs(next);
      setOffset(next.length);
      setHasMore(!!result.data?.hasMore);
      setJobsError("");
    } catch (err) {
      setJobsError(err.message || "Could not load jobs");
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const response = await fetch(
        `${API_COURSE_JOBS}?limit=50&offset=${offset}`,
        {
          headers: { Authorization: "Bearer " + getAuthToken() },
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not load jobs");
      const next = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      setJobs((current) => [...current, ...next]);
      setOffset((current) => current + next.length);
      setHasMore(!!result.data?.hasMore);
    } catch (err) {
      setJobsError(err.message || "Could not load more jobs");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, offset]);

  const refreshStatuses = useCallback(async () => {
    try {
      const response = await fetch(`${API_COURSE_JOBS}?limit=50&offset=0`, {
        headers: { Authorization: "Bearer " + getAuthToken() },
      });
      const result = await response.json();
      if (!response.ok || !result.success) return;
      const fresh = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      const byKey = new Map(
        fresh.map((job) => [`${job.type || "creation"}:${job.id}`, job]),
      );
      setJobs((current) =>
        current.map(
          (job) => byKey.get(`${job.type || "creation"}:${job.id}`) || job,
        ),
      );
    } catch {
      // Polling stays quiet on transient failures; the next tick retries.
    }
  }, []);

  useEffect(() => {
    loadJobs();
    const timer = setInterval(refreshStatuses, 5000);
    return () => clearInterval(timer);
  }, [loadJobs, refreshStatuses]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (mode === "ai" && (!title.trim() || !input.trim())) {
      showToast({
        type: "danger",
        message: "Please enter a title and a topic",
      });
      return;
    }
    if (mode === "pdf" && !pdfFile) {
      showToast({
        type: "danger",
        message: "Please choose a PDF file",
      });
      return;
    }
    if (mode === "url" && !url.trim()) {
      showToast({
        type: "danger",
        message: "Please enter a URL",
      });
      return;
    }
    if (mode !== "ai" && !VIRTUAL_MATERIAL_TYPES.includes(materialType)) {
      showToast({ type: "danger", message: "Choose a Virtual material type" });
      return;
    }

    setLoading(true);
    const body = {
      source: mode === "ai" ? "ai" : mode === "pdf" ? "doc" : "web",
      title: title.trim(),
      author: mode === "ai" ? "" : author.trim(),
      input: input.trim(),
      url: url.trim(),
      level,
      language: mode === "ai" ? language : translateTo,
      translateTo: mode === "ai" ? "" : translateTo,
      cleanText: mode === "pdf" && cleanText,
      materialType: mode === "ai" ? "" : materialType,
      writingStyle,
      searchWeb,
      notifyEmail,
      autoSubjects,
      subjectIds: Array.from(selectedSubjects),
    };
    const signature = JSON.stringify(body);
    if (
      !requestRef.current ||
      requestRef.current.signature !== signature ||
      requestRef.current.file !== pdfFile
    ) {
      requestRef.current = {
        signature,
        file: pdfFile,
        key: crypto.randomUUID(),
      };
    }
    body.requestKey = requestRef.current.key;
    try {
      let payload = JSON.stringify(body);
      const headers = { Authorization: "Bearer " + getAuthToken() };
      if (mode === "pdf") {
        payload = new FormData();
        payload.append("file", pdfFile);
        payload.append("title", body.title);
        payload.append("author", body.author);
        payload.append("language", body.language);
        payload.append("translateTo", body.translateTo);
        payload.append("cleanText", String(body.cleanText));
        payload.append("materialType", body.materialType);
        payload.append("writingStyle", writingStyle);
        payload.append("subjectIds", body.subjectIds.join(","));
        payload.append("notifyEmail", String(notifyEmail));
        payload.append("autoSubjects", String(autoSubjects));
        payload.append("requestKey", body.requestKey);
      } else {
        headers["Content-Type"] = "application/json";
      }
      const response = await fetch(API_COURSE_JOBS, {
        method: "POST",
        headers,
        body: payload,
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(
          result.error || result.errors || "Could not queue course",
        );
      requestRef.current = null;
      removeStoredItem(FORM_STATE_KEY);
      setPdfFile(null);
      if (mode === "pdf") setCleanText(true);
      if (mode !== "ai") {
        setMaterialType("");
        setAuthor("");
      }
      showToast({
        type: "success",
        message: `${virtuals ? "Virtual" : "Course"} queued. You can safely leave this page.`,
      });
      await loadJobs();
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Something went wrong",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section>
      <h1 className='mb-1 text-2xl font-bold text-dr-text'>
        {books
          ? "Add a book"
          : audibles
            ? "Create an audible"
            : virtuals
              ? "Import a Virtual"
              : "Create a course"}
      </h1>
      <p className='mb-6 text-sm text-dr-text-muted'>
        {books
          ? "Add a physical book to your library."
          : audibles
            ? "Add an audiobook, article, or blog recording."
            : virtuals
              ? "Upload a PDF or import a web article."
              : "Describe the topic you want to learn about."}
      </p>

      <div className='grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,25rem)]'>
        <div className='min-w-0 lg:rounded-2xl lg:border lg:border-dr-border lg:bg-dr-surface-light lg:p-6'>
          {books ? (
            <BookQueueForm onQueued={loadJobs} />
          ) : audibles ? (
            <AudibleCreateForm onQueued={loadJobs} />
          ) : (
            <>
              <form onSubmit={handleSubmit} className='flex flex-col gap-4'>
                <fieldset
                  disabled={loading}
                  className='flex min-w-0 flex-col gap-3'
                >
                  {/* Lesson source selector */}
                  {virtuals && (
                    <div className='flex flex-col gap-2'>
                      <span className='text-sm font-medium text-dr-text'>
                        Import source
                      </span>
                      <ContentTabs
                        label='Import source'
                        value={importMode}
                        onChange={setImportMode}
                        options={MODES.filter(
                          (option) => option.value !== "ai",
                        )}
                      />
                    </div>
                  )}

                  {virtuals && (
                    <div className='flex flex-col gap-2'>
                      <span className='text-sm font-medium text-dr-text'>
                        Material type <span className='text-dr-danger'>*</span>
                      </span>
                      <ContentTabs
                        label='Material type'
                        value={materialType}
                        onChange={setMaterialType}
                        options={VIRTUAL_MATERIAL_TYPES.map((type) => ({
                          value: type,
                          label: type[0].toUpperCase() + type.slice(1),
                          icon: MATERIAL_TYPE_ICONS[type],
                        }))}
                      />
                    </div>
                  )}

                  {/* Title only names the storage folder, nothing else; imports fall
                back to the file name or article title when left empty */}
                  <Input
                    value={title}
                    onChange={(e) =>
                      setTitles((previous) => ({
                        ...previous,
                        [mode]: e.target.value,
                      }))
                    }
                    placeholder={
                      mode === "ai"
                        ? "TItle for this lesson"
                        : "Optional title for this lesson"
                    }
                  />

                  {mode !== "ai" && (
                    <label className='block space-y-1'>
                      <span className='text-sm font-medium text-dr-text'>
                        Author
                      </span>
                      <AuthorInput
                        maxLength={500}
                        value={author}
                        onChange={(event) => setAuthor(event.target.value)}
                        placeholder='Author, if known'
                      />
                    </label>
                  )}

                  {mode === "ai" && (
                    <TextArea
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder='Describe everythiing you want to know about it...'
                      minRows={3}
                    />
                  )}

                  {mode === "pdf" && (
                    <div className='flex flex-col gap-2'>
                      <FileInput
                        id='lesson-pdf-upload'
                        accept='application/pdf,.pdf'
                        label='Drag and drop a PDF here, or click to choose a file'
                        disabled={loading}
                        onDrop={(files) => selectPDF(files[0])}
                        onChange={(e) => {
                          selectPDF(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                      {pdfFile && (
                        <p className='text-xs text-dr-text-muted'>
                          Selected: {pdfFile.name}
                        </p>
                      )}
                    </div>
                  )}

                  {mode === "url" && (
                    <Input
                      type='url'
                      required
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder='https://example.com/article'
                    />
                  )}

                  {/* Research depth selector */}
                  {mode === "ai" && (
                    <div className='flex flex-col gap-2'>
                      <span className='text-sm font-medium text-dr-text'>
                        Research Intensity
                      </span>
                      <ContentTabs
                        label='Research Intensity'
                        value={level}
                        onChange={setLevel}
                        options={RESEARCH_LEVELS}
                      />
                    </div>
                  )}

                  {/* Language selector */}
                  {mode === "ai" && (
                    <Autocomplete
                      label='Language'
                      value={language}
                      onChange={setLanguage}
                      options={LANGUAGES.map((option) => ({
                        value: option,
                        label: option,
                      }))}
                      placeholder='Search or choose a language'
                    />
                  )}
                  {mode !== "ai" && (
                    <div className='flex flex-col gap-2'>
                      <Autocomplete
                        label='Translate imported content'
                        value={translateTo}
                        onChange={setTranslateTo}
                        options={[
                          { value: "", label: "Original (no translation)" },
                          ...LANGUAGES.map((value) => ({
                            value,
                            label: value,
                          })),
                        ]}
                        placeholder='Keep original language'
                      />
                    </div>
                  )}

                  {/* Writing style applies only to AI research. */}
                  {mode === "ai" && (
                    <div className='flex flex-col gap-2'>
                      <span className='text-sm font-medium text-dr-text'>
                        Writing style
                      </span>
                      <ContentTabs
                        label='Writing style'
                        value={writingStyle}
                        onChange={setWritingStyle}
                        options={WRITING_STYLES}
                      />
                    </div>
                  )}

                  {/* Options — all creation toggles grouped together */}
                  <div className='flex flex-col gap-3 rounded-xl border border-dr-border bg-dr-surface p-4'>
                    <span className='text-sm font-medium text-dr-text'>
                      Options
                    </span>

                    {mode === "pdf" && (
                      <div className='flex flex-col gap-1'>
                        <div className='flex items-center justify-between gap-3'>
                          <label
                            htmlFor='clean-pdf-text'
                            className='text-sm font-medium text-dr-text'
                          >
                            Cleaning
                          </label>
                          <SwitchInfo
                            title='Cleaning'
                            label='About cleaning extracted text'
                            description='The extracted text is sent to Tanjreen for AI cleanup before translation and saving. Cleanup may take time and can alter formatting or wording.'
                          >
                            <Switch
                              id='clean-pdf-text'
                              primary
                              size='small'
                              checked={cleanText}
                              onChange={setCleanText}
                              disabled={loading}
                            />
                          </SwitchInfo>
                        </div>
                      </div>
                    )}

                    {mode === "ai" && (
                      <div className='flex items-center justify-between gap-3'>
                        <label
                          htmlFor='search-web'
                          className='text-sm font-medium text-dr-text'
                        >
                          Search
                        </label>
                        <SwitchInfo
                          title='Search'
                          label='About searching the web'
                          description='Allow the AI to search the web while it elaborates the chapters of this lesson.'
                        >
                          <Switch
                            id='search-web'
                            primary
                            size='small'
                            checked={searchWeb}
                            onChange={setSearchWeb}
                            disabled={loading}
                          />
                        </SwitchInfo>
                      </div>
                    )}

                    <div className='flex items-center justify-between gap-3'>
                      <label
                        htmlFor='notify-email'
                        className='text-sm font-medium text-dr-text'
                      >
                        Notify
                      </label>
                      <SwitchInfo
                        title='Notify'
                        label='About email notifications'
                        description='Send you an email when this course finishes creating.'
                      >
                        <Switch
                          id='notify-email'
                          primary
                          size='small'
                          checked={notifyEmail}
                          onChange={setNotifyEmail}
                          disabled={loading}
                        />
                      </SwitchInfo>
                    </div>

                    <div className='flex items-center justify-between gap-3'>
                      <label
                        htmlFor='auto-subjects'
                        className='text-sm font-medium text-dr-text'
                      >
                        Subjects
                      </label>
                      <SwitchInfo
                        title='Subjects'
                        label='About automatic subjects'
                        description='After creation, AI selects up to five leaf subjects. Your manual selections are kept. Subject names and lesson details are sent to the configured AI provider.'
                      >
                        <Switch
                          id='auto-subjects'
                          primary
                          size='small'
                          checked={autoSubjects}
                          onChange={setAutoSubjects}
                          disabled={loading}
                        />
                      </SwitchInfo>
                    </div>
                  </div>
                  <div className='flex flex-col gap-2'>
                    <span className='text-sm font-medium text-dr-text'>
                      Subjects
                    </span>
                    {subjectsLoading ? (
                      <Loading size={18} />
                    ) : subjectsError ? (
                      <p className='text-xs text-dr-text-muted'>
                        Failed to load subjects
                      </p>
                    ) : subjects?.length === 0 ? (
                      <p className='text-xs text-dr-text-muted'>
                        No subjects yet. Create some in the subjects page.
                      </p>
                    ) : (
                      <CategoryTree
                        categories={subjects || []}
                        selectedIds={selectedSubjects}
                        onToggle={toggleSubject}
                        disabled={loading}
                      />
                    )}
                  </div>
                </fieldset>
                {loading ? (
                  <div className='flex items-center justify-center gap-2 py-2.5 text-dr-text-muted animate-pulse'>
                    <ion-icon
                      name='book-outline'
                      className='text-dr-accent'
                    ></ion-icon>
                    <span>Submitting your course...</span>
                  </div>
                ) : (
                  <Button type='submit' primary className='w-full'>
                    Submit
                  </Button>
                )}
              </form>
            </>
          )}
        </div>
        <CreationQueue
          jobs={jobs}
          error={jobsError}
          navigate={navigate}
          onRefresh={loadJobs}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
        />
      </div>
    </section>
  );
};
