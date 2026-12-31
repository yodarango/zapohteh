/* eslint-disable react/prop-types */
import { Input, Portal, TextArea } from "@ds";
import { getLayerZIndex } from "@constants";
import { ContentLinks } from "@components/shared";
import { LibraryField } from "./LibraryDialog";
import { ShelfPicker } from "./ShelfPicker";
import { BookListPicker } from "./BookPageEditor";
import { SubjectFilter } from "../../components/shared/SubjectFilter";

export function BookEditModal({
  open,
  onClose,
  book,
  editor,
  shelves = [],
  shelvesLoading = false,
  isSmall = false,
  lists = [],
  categories = [],
  listsLoading = false,
  categoriesLoading = false,
  onLoadLists,
  onDelete,
}) {
  const { draft, change, status } = editor;
  const saving = status === "Saving…";
  if (!open) return null;

  const listIds = draft.listIds || [];
  const categoryIds = draft.categoryIds || [];

  return (
    <Portal>
      <div
        className='fixed inset-0 flex justify-center overflow-y-auto bg-dr-accent/40 p-4'
        style={{ zIndex: getLayerZIndex("modal") }}
        onClick={saving ? undefined : onClose}
      >
        <div
          className='my-8 h-fit w-full max-w-xl rounded-2xl border border-dr-border bg-dr-surface p-6 shadow-lg'
          onClick={(event) => event.stopPropagation()}
        >
          <div className='mb-4 flex items-center justify-between gap-3'>
            <h3 className='text-lg font-bold text-dr-text'>Book details</h3>
            <button
              type='button'
              onClick={onClose}
              disabled={saving}
              aria-label={saving ? 'Saving' : 'Close'}
              className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text disabled:opacity-40'
            >
              <ion-icon name={saving ? 'sync-outline' : 'close-outline'} className={`text-xl ${saving ? 'animate-spin' : ''}`} aria-hidden='true' />
            </button>
          </div>

          {editor.error && <p role='alert' className='mb-4 text-sm text-dr-danger'>{editor.error} <button type='button' onClick={editor.save} className='underline'>Retry</button></p>}
          {isSmall && <section className='mb-6 space-y-3' aria-label='Lists and subjects'>
            <div className='flex flex-wrap gap-2'>
              <BookListPicker lists={lists} selectedIds={listIds} onChange={(ids) => change({ listIds: ids }, true)} onOpen={onLoadLists} loading={listsLoading} modalOnMobile modalLayer='nestedModal' />
              <SubjectFilter icon modalOnMobile modalLayer='nestedModal' subjects={categories} selectedIds={categoryIds} onChange={(ids) => change({ categoryIds: [...ids] }, true)} />
            </div>
            {(listsLoading || categoriesLoading) && <p role='status' className='text-sm text-dr-text-muted'>Loading lists and subjects…</p>}
            <div className='flex flex-wrap gap-2'>
              {listIds.map((id) => {
                const list = lists.find((item) => item.id === id);
                const name = list?.name || `List ${id}`;
                return <span key={`list-${id}`} className='inline-flex max-w-full items-center gap-1 rounded-full bg-dr-accent-light px-3 py-1 text-sm text-dr-accent'>
                  <span className='truncate'>{name}</span>
                  <button type='button' onClick={() => change({ listIds: listIds.filter((item) => item !== id) }, true)} aria-label={`Remove list ${name}`} className='flex shrink-0 items-center rounded-full hover:bg-dr-accent/20'><ion-icon name='close-outline' aria-hidden='true' /></button>
                </span>;
              })}
              {categoryIds.map((id) => {
                const category = categories.find((item) => item.id === id);
                const name = category?.name || `Subject ${id}`;
                return <span key={`subject-${id}`} className='inline-flex max-w-full items-center gap-1 rounded-full bg-dr-accent-light px-3 py-1 text-sm text-dr-accent'>
                  <span className='truncate'>{name}</span>
                  <button type='button' onClick={() => change({ categoryIds: categoryIds.filter((item) => item !== id) }, true)} aria-label={`Remove subject ${name}`} className='flex shrink-0 items-center rounded-full hover:bg-dr-accent/20'><ion-icon name='close-outline' aria-hidden='true' /></button>
                </span>;
              })}
            </div>
          </section>}

          <section className='space-y-4'>
            <h4 className='text-sm font-semibold'>Other details</h4>
            <LibraryField label='Description'>
              <TextArea
                minRows={4}
                maxCharacters={15000}
                value={draft.description || ""}
                onChange={(event) => change({ description: event.target.value })}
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
                onChange={(event) => change({ totalPages: event.target.value })}
              />
            </LibraryField>
          </section>

          <section className='mt-6'>
            <h4 className='mb-2 text-sm font-semibold'>Linked content</h4>
            <ContentLinks kind='book' id={book.id} autoSave />
          </section>

          <button
            type='button'
            onClick={onDelete}
            className='mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-dr-danger text-sm font-semibold text-white transition-colors hover:bg-dr-danger/90'
          >
            <ion-icon name='trash-outline' className='text-xl' aria-hidden='true' />
            Delete
          </button>
        </div>
      </div>
    </Portal>
  );
}
