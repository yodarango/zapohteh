/* eslint-disable react/prop-types */
import { Input, Portal, TextArea } from "@ds";
import { getLayerZIndex } from "@constants";
import { ContentLinks } from "@components/shared";
import { LibraryField } from "./LibraryDialog";
import { BookLocationSelect } from "./BookLocationSelect";

export function BookEditModal({
  open,
  onClose,
  book,
  editor,
  shelves = [],
  shelvesLoading = false,
  onDelete,
}) {
  const { draft, change } = editor;
  if (!open) return null;

  return (
    <Portal>
      <div
        className='fixed inset-0 flex justify-center overflow-y-auto bg-dr-accent/40 p-4'
        style={{ zIndex: getLayerZIndex("modal") }}
        onClick={onClose}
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
              aria-label='Close'
              className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface-light hover:text-dr-text'
            >
              <ion-icon name='close-outline' className='text-xl' aria-hidden='true' />
            </button>
          </div>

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
                <BookLocationSelect
                  shelves={shelves}
                  shelfId={draft.shelfId}
                  shelfSectionId={draft.shelfSectionId}
                  legacyLocation={draft.location}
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
