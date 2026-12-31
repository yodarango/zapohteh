/* eslint-disable react/prop-types */
import { useState } from "react";

const optionButton =
  "rounded-xl border border-dr-border px-4 py-2 text-sm font-medium text-dr-text hover:border-dr-accent hover:bg-dr-accent-light disabled:opacity-50";
const optionButtonSelected = "border-dr-accent bg-dr-accent-light text-dr-accent";

// Inline shelf/section picker shared by the book edit modal and the bulk
// "Move to shelf" action. Shelves with sections open an in-place section list
// (no nested modal); shelves without sections select immediately.
export function ShelfPicker({
  shelves = [],
  shelfId,
  shelfSectionId,
  onChange,
  disabled = false,
  allowClear = false,
  legacyLocation = "",
  emptyText = "No shelves yet. Create a shelf in My Library first.",
}) {
  const [openShelf, setOpenShelf] = useState(null);

  const currentShelf = shelves.find((item) => item.id === shelfId);
  const currentSection =
    currentShelf && shelfSectionId
      ? (currentShelf.sections || []).find((item) => item.id === shelfSectionId)
      : null;

  if (openShelf) {
    const isCurrent = openShelf.id === shelfId;
    return (
      <div className='space-y-3'>
        <div className='flex items-center gap-2'>
          <button
            type='button'
            disabled={disabled}
            onClick={() => setOpenShelf(null)}
            aria-label='Back to shelves'
            title='Back to shelves'
            className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light disabled:opacity-50'
          >
            <ion-icon name='chevron-back-outline' className='text-lg' aria-hidden='true' />
          </button>
          <p className='flex min-w-0 items-center gap-2 text-sm text-dr-text-muted'>
            <ion-icon
              name={openShelf.icon || "library-outline"}
              style={{ color: openShelf.color || "#2f6bff" }}
              className='shrink-0 text-lg'
              aria-hidden='true'
            />
            Choose a section in <span className='truncate font-semibold text-dr-text'>{openShelf.name}</span>.
          </p>
        </div>
        <div className='flex flex-col gap-2'>
          {(openShelf.sections || []).map((section) => {
            const selected = isCurrent && currentSection?.id === section.id;
            return (
              <button
                key={section.id}
                type='button'
                disabled={disabled}
                onClick={() => {
                  onChange({ shelfId: openShelf.id, shelfSectionId: section.id });
                  setOpenShelf(null);
                }}
                className={`${optionButton} ${selected ? optionButtonSelected : ""}`}
              >
                {section.name}
              </button>
            );
          })}
          {!(openShelf.sections || []).length && (
            <p className='text-sm text-dr-text-muted'>This shelf has no sections.</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className='space-y-3'>
      <div className='flex flex-col gap-2'>
        {shelves.map((shelf) => {
          const hasSections = (shelf.sections || []).length > 0;
          const isCurrent = shelf.id === shelfId;
          return (
            <button
              key={shelf.id}
              type='button'
              disabled={disabled}
              onClick={() => {
                if (hasSections) setOpenShelf(shelf);
                else onChange({ shelfId: shelf.id, shelfSectionId: null });
              }}
              className={`${optionButton} flex items-center justify-between gap-2 ${isCurrent ? optionButtonSelected : ""}`}
            >
              <span className='flex min-w-0 items-center gap-2'>
                <ion-icon
                  name={shelf.icon || "library-outline"}
                  style={{ color: shelf.color || "#2f6bff" }}
                  className='shrink-0 text-lg'
                  aria-hidden='true'
                />
                <span className='truncate'>{shelf.name}</span>
                {isCurrent && currentSection && (
                  <span className='shrink-0 text-xs text-dr-text-muted'>· {currentSection.name}</span>
                )}
              </span>
              {hasSections ? (
                <ion-icon name='chevron-forward-outline' className='shrink-0' aria-hidden='true' />
              ) : null}
            </button>
          );
        })}
        {!shelves.length && <p className='text-sm text-dr-text-muted'>{emptyText}</p>}
      </div>

      {allowClear && (
        <button
          type='button'
          disabled={disabled}
          onClick={() => onChange({ shelfId: null, shelfSectionId: null })}
          className={`${optionButton} w-full text-left ${!shelfId ? optionButtonSelected : ""}`}
        >
          No shelf (unassigned)
        </button>
      )}

      {!shelfId && legacyLocation && (
        <p className='text-xs text-dr-text-muted'>Previous free-text location: {legacyLocation}</p>
      )}
    </div>
  );
}
