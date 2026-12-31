/* eslint-disable react/prop-types */
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  CategoryTree,
  CompletionButton,
  ContentLinks,
} from "@components/shared";
import { Input, TextArea } from "@ds";
import { BookCoverEditor } from "./BookCoverEditor";
import { LibraryField } from "./LibraryDialog";
import { ShelfPicker } from "./ShelfPicker";
import { bookLocationLabel, libraryRequest } from "./libraryApi";
import { BookListPicker, iconButton } from "./BookPageEditor";

export function BookPageDetails({
  book,
  editor,
  categories,
  lists,
  shelves = [],
  onDelete,
  onReview,
  onChaptersGenerated,
  onChapterStatus,
  chapterSaving,
  modal = false,
  onBusyChange,
  ref,
  onNeedMeta,
  categoriesLoading = false,
  listsLoading = false,
  shelvesLoading = false,
}) {
  const { draft, change, error, status } = editor;
  const [open, setOpen] = useState(false),
    [section, setSection] = useState(""),
    [width, setWidth] = useState(600);
  const [busy, setBusy] = useState(""),
    [localError, setLocalError] = useState("");
  const panel = useRef(null),
    drag = useRef(null);
  useEffect(() => {
    onBusyChange?.(!!busy || !!chapterSaving);
  }, [busy, chapterSaving, onBusyChange]);
  const resize = (next) => {
    const available =
      panel.current?.parentElement?.clientWidth || window.innerWidth;
    setWidth(
      Math.max(
        Math.min(260, available - 56),
        Math.min(700, available - 56, next),
      ),
    );
  };
  const generateChapters = async () => {
    if (busy || chapterSaving) return;
    if (
      draft.chapters.length &&
      !window.confirm(
        "Replace the current chapter summaries with AI suggestions?",
      )
    )
      return;
    setBusy("Researching chapter summaries…");
    setLocalError("");
    onChapterStatus("Researching chapter summaries…");
    try {
      const result = await libraryRequest("/ai/chapters", {
        method: "POST",
        body: JSON.stringify({
          title: draft.title,
          author: draft.author,
          isbn: draft.isbn || "",
          publicationDate: draft.publicationDate || "",
        }),
      });
      if (result.chapters.length)
        await onChaptersGenerated(result.chapters, result.warning);
      else
        onChapterStatus(
          result.warning ||
            "AI could not reliably identify chapters for this edition.",
        );
    } catch (err) {
      setLocalError(err.message);
      onChapterStatus(`Chapter generation failed: ${err.message}`);
    } finally {
      setBusy("");
    }
  };
  useImperativeHandle(ref, () => ({
    createSummary: generateChapters,
    openSubjects() {
      setOpen(true);
      onNeedMeta?.("categories");
      setSection("subjects");
    },
  }));
  const expanded = modal || open;
  return (
    <aside
      ref={panel}
      aria-label='Book details'
      className={
        modal
          ? "flex min-w-0 flex-col"
          : `relative sticky top-0 flex h-[calc(100vh-72px)] shrink-0 flex-col border-l border-dr-border bg-dr-surface ${open ? "p-3" : "w-14 p-[3px]"}`
      }
      style={
        !modal && open ? { width, maxWidth: "calc(100% - 56px)" } : undefined
      }
    >
      {!modal && open && (
        <div
          role='separator'
          aria-label='Resize book details'
          aria-orientation='vertical'
          aria-valuemin={260}
          aria-valuemax={700}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            drag.current = {
              x: event.clientX,
              width: panel.current.getBoundingClientRect().width,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
          }}
          onPointerMove={(event) => {
            if (drag.current)
              resize(drag.current.width + drag.current.x - event.clientX);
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
            if (
              ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
            ) {
              event.preventDefault();
              resize(
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? 700
                    : width + (event.key === "ArrowLeft" ? 10 : -10),
              );
            }
          }}
          className='group absolute inset-y-0 -left-1 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center hover:bg-dr-accent/20'
        >
          <span className='h-10 w-0.5 rounded-full bg-dr-border' />
        </div>
      )}
      <header
        className={`flex shrink-0 items-center gap-1 ${expanded ? "mb-3" : "justify-center"}`}
      >
        {expanded && (
          <>
            {section && (
              <button
                type='button'
                onClick={() => setSection("")}
                aria-label='Back to book details'
                className={iconButton}
              >
                <ion-icon
                  name='chevron-back-outline'
                  className='text-xl'
                  aria-hidden='true'
                />
              </button>
            )}
            <BookListPicker
              lists={lists}
              selectedIds={draft.listIds}
              disabled={book.reviewRequired}
              onChange={(listIds) => change({ listIds }, true)}
              onOpen={() => onNeedMeta?.("lists")}
              loading={listsLoading}
            />
            <div className='min-w-0 flex-1 text-sm font-semibold'>
              {section &&
                {
                  details: "Other details",
                  subjects: "Subjects",
                  links: "Linked content",
                }[section]}
            </div>
            {!book.reviewRequired && (
              <>
                <CompletionButton
                  kind='book'
                  id={book.id}
                  action
                  showLabel={false}
                  initialCompleted={book.isRead}
                  initialStarted={book.readingStarted}
                />
                <button
                  type='button'
                  onClick={onDelete}
                  disabled={
                    !!busy ||
                    chapterSaving ||
                    (modal &&
                      (status === "Unsaved changes" || status === "Saving…"))
                  }
                  aria-label='Delete book'
                  className={`${iconButton} hover:text-dr-danger`}
                >
                  <ion-icon
                    name='trash-outline'
                    className='text-xl'
                    aria-hidden='true'
                  />
                </button>
              </>
            )}
          </>
        )}
        {!modal && (
          <button
            type='button'
            onClick={() => setOpen(!open)}
            aria-label={open ? "Collapse book details" : "Expand book details"}
            aria-expanded={open}
            className={iconButton}
          >
            <ion-icon
              name={open ? "chevron-forward-outline" : "chevron-back-outline"}
              className='text-xl'
              aria-hidden='true'
            />
          </button>
        )}
      </header>
      {expanded && (
        <div className={modal ? "min-w-0" : "min-h-0 flex-1 overflow-y-auto"}>
          {modal && (
            <div className='mb-4 flex justify-center'>
              <BookCoverEditor
                draft={draft}
                disabled={book.reviewRequired}
                onSave={change}
                forceInline
                coverClassName='h-[200px] w-[133.333px] rounded-lg aspect-[2/3]'
              />
            </div>
          )}
          {(busy || status) && (
            <p role='status' className='mb-3 text-sm text-dr-text-muted'>
              {busy || status}
            </p>
          )}
          {(localError || error) && (
            <p role='alert' className='mb-3 text-sm text-dr-danger'>
              {localError || error}
              {error && (
                <button
                  type='button'
                  onClick={editor.save}
                  className='ml-2 underline'
                >
                  Retry
                </button>
              )}
            </p>
          )}
          {book.reviewRequired && (
            <div className='mb-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900'>
              <p>
                Review the book information and chapter summaries before
                continuing. Other actions are unavailable until you review this
                book.
              </p>
              {book.reviewWarning && <p>{book.reviewWarning}</p>}
              <button
                type='button'
                onClick={onReview}
                className='font-semibold underline'
              >
                Mark as reviewed
              </button>
            </div>
          )}
          {!section && (
            <div className='space-y-4'>
              {bookLocationLabel(book, shelves) && (
                <p className='flex items-center gap-1.5 text-xs text-dr-text-muted'>
                  <ion-icon name='location-outline' aria-hidden='true' />
                  <span>{bookLocationLabel(book, shelves)}</span>
                </p>
              )}
              {[
                ["details", "Other details"],
                ["subjects", "Subjects"],
                ["links", "Linked content"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  disabled={book.reviewRequired && id === "links"}
                  onClick={() => {
                    if (id === "details") onNeedMeta?.("shelves");
                    else if (id === "subjects") onNeedMeta?.("categories");
                    setSection(id);
                  }}
                  className='flex w-full items-center justify-between rounded-xl border border-dr-border p-4 text-left font-semibold hover:bg-dr-surface-light disabled:opacity-50'
                >
                  <span>{label}</span>
                  <ion-icon
                    name={
                      book.reviewRequired
                        ? "chevron-forward-outline"
                        : "pencil-outline"
                    }
                    aria-hidden='true'
                  />
                </button>
              ))}
            </div>
          )}
          {section === "details" && (
            <fieldset disabled={book.reviewRequired} className='space-y-4'>
              <LibraryField label='Description'>
                <TextArea
                  minRows={4}
                  maxCharacters={15000}
                  value={draft.description || ""}
                  onChange={(event) =>
                    change({ description: event.target.value })
                  }
                />
              </LibraryField>
              <LibraryField label='ISBN'>
                <Input
                  maxLength={20}
                  value={draft.isbn || ""}
                  onChange={(event) => change({ isbn: event.target.value })}
                />
              </LibraryField>
              <LibraryField
                label='Publication date'
                hint='YYYY, YYYY-MM, or YYYY-MM-DD'
              >
                <Input
                  maxLength={10}
                  value={draft.publicationDate || ""}
                  onChange={(event) =>
                    change({ publicationDate: event.target.value })
                  }
                />
              </LibraryField>
              <LibraryField
                label='Location'
                hint='Choose a shelf and optional section from My Library → Shelves.'
              >
                {shelvesLoading ? (
                  <p className='text-sm text-dr-text-muted'>Loading shelves…</p>
                ) : (
                  <ShelfPicker
                    shelves={shelves}
                    shelfId={draft.shelfId}
                    shelfSectionId={draft.shelfSectionId}
                    legacyLocation={draft.location}
                    allowClear
                    onChange={(location) => change(location)}
                  />
                )}
              </LibraryField>
              <LibraryField label='Total pages'>
                <Input
                  type='number'
                  min='1'
                  max='1000000'
                  value={draft.totalPages ?? ""}
                  onChange={(event) =>
                    change({ totalPages: event.target.value })
                  }
                />
              </LibraryField>
            </fieldset>
          )}
          {section === "subjects" &&
            (categoriesLoading ? (
              <p role='status' className='text-sm text-dr-text-muted'>
                Loading subjects…
              </p>
            ) : (
              <CategoryTree
                categories={categories}
                disabled={book.reviewRequired}
                selectedIds={draft.categoryIds}
                onToggle={(id) =>
                  change({
                    categoryIds: draft.categoryIds.includes(id)
                      ? draft.categoryIds.filter((value) => value !== id)
                      : [...draft.categoryIds, id],
                  })
                }
              />
            ))}
          <div hidden={section !== "links"}>
            {expanded && !book.reviewRequired && (
              <ContentLinks kind='book' id={book.id} autoSave />
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
