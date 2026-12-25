/* eslint-disable react/prop-types */
import { useState } from "react";
import { ConfirmationModal, Modal, Button, TextArea } from "@ds";
import {
  API_DELETE_COURSE_HIGHLIGHTS,
  API_GET_COURSE_HIGHLIGHTS,
  API_PUT_COURSE_HIGHLIGHTS,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { findHighlightById, replaceHighlightById } from "../learn/highlightIdentity";
import { GardenNoteInput } from "../../components/GardenNoteInput";
import { GardenText } from "../../components/GardenText";
import { GardenBacklinks } from "../../components/GardenBacklinks";
import { NotePhotoButton } from "../../components/NotePhotoButton";

const courseSaves = new Map();
function queueCourseSave(course, operation) {
  const previous = courseSaves.get(course) || Promise.resolve();
  const request = previous.catch(() => {}).then(operation);
  courseSaves.set(course, request);
  request.finally(() => { if (courseSaves.get(course) === request) courseSaves.delete(course); }).catch(() => {});
  return request;
}

export const HighlightCard = ({
  highlight,
  userHighlights,
  onDelete,
  onUpdate,
}) => {
  const { showToast } = useAppContext();
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editText, setEditText] = useState(highlight.text || "");
  const [editHighlightId, setEditHighlightId] = useState(
    highlight.highlightId || 0,
  );
  const [editNote, setEditNote] = useState(highlight.note || "");
  const [editPrivate, setEditPrivate] = useState(!!highlight.isPrivate);
  const highlightColor = highlight.color || "#ffffff";

  const openEditModal = () => {
    setEditText(highlight.text || "");
    setEditHighlightId(highlight.highlightId || 0);
    setEditNote(highlight.note || "");
    setEditPrivate(!!highlight.isPrivate);
    setShowEditModal(true);
  };

  const persist = async (changes) => {
    await queueCourseSave(highlight.courseTitle, async () => {
      const res = await fetch(
        `${API_GET_COURSE_HIGHLIGHTS}?topic=${encodeURIComponent(highlight.courseTitle)}`,
        { headers: authHeaders() },
      );
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(result.error || "Failed to load course highlights");
      }
      const courseHighlights = result.data?.highlights || [];
      if (!findHighlightById(courseHighlights, highlight.id)) throw new Error("Highlight no longer exists. Refresh and try again.");
      const updatedHighlights = replaceHighlightById(courseHighlights, highlight.id, {
        text: changes.text,
        highlightId: changes.highlightId,
        note: changes.note,
        isPrivate: changes.isPrivate,
      });
      const saveRes = await fetch(API_PUT_COURSE_HIGHLIGHTS, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          topic: highlight.courseTitle,
          highlights: updatedHighlights,
        }),
      });
      const saveResult = await saveRes.json();
      if (!saveRes.ok || !saveResult.success || saveResult.error || saveResult.errors) {
        throw new Error(saveResult.error || "Failed to save highlights");
      }
    });
  };

  const handleSave = async () => {
    if (!editHighlightId) {
      showToast({ type: "danger", message: "Please select a highlight color" });
      return;
    }
    setIsSaving(true);
    const changes = {
      text: editText.trim(),
      highlightId: Number(editHighlightId),
      note: editNote.trim(),
      isPrivate: editPrivate,
      color: userHighlights.find((item) => item.id === Number(editHighlightId))?.color || highlight.color,
    };
    const rollback = onUpdate(highlight, changes);
    setShowEditModal(false);
    try {
      await persist(changes);
      showToast({ type: "success", message: "Highlight updated" });
    } catch (err) {
      rollback();
      showToast({
        type: "danger",
        message: err.message || "Failed to update highlight",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePrivate = async () => {
    if (isSaving) return;
    const next = !highlight.isPrivate;
    const rollback = onUpdate(highlight, { isPrivate: next });
    setIsSaving(true);
    try {
      await persist({
        text: highlight.text,
        highlightId: highlight.highlightId,
        note: highlight.note,
        isPrivate: next,
      });
      showToast({ type: "success", message: next ? "Highlight made private" : "Highlight made public" });
    } catch (err) {
      rollback();
      showToast({
        type: "danger",
        message: err.message || "Failed to update highlight",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    const rollback = onDelete(highlight);
    setShowDeleteModal(false);
    try {
      await queueCourseSave(highlight.courseTitle, async () => {
      const currentRes = await fetch(`${API_GET_COURSE_HIGHLIGHTS}?topic=${encodeURIComponent(highlight.courseTitle)}`, { headers: authHeaders() });
      const current = await currentRes.json();
      if (!currentRes.ok || !current.success) throw new Error(current.error || current.errors || "Failed to load highlights");
      const match = findHighlightById(current.data?.highlights || [], highlight.id);
      if (!match) throw new Error("Highlight no longer exists. Refresh and try again.");
      const res = await fetch(
        `${API_DELETE_COURSE_HIGHLIGHTS}/${match.id}`,
        {
          method: "DELETE",
          headers: authHeaders(),
        },
      );
      const result = await res.json();
      if (!res.ok || !result.success || result.error || result.errors) {
        throw new Error(result.error || "Failed to delete highlight");
      }
      });
      showToast({ type: "success", message: "Highlight deleted" });
    } catch (err) {
      rollback();
      showToast({
        type: "danger",
        message: err.message || "Failed to delete highlight",
      });
    } finally {
      setIsDeleting(false);
      setShowDeleteModal(false);
    }
  };

  return (
    <>
      <article className='min-w-0 rounded-xl border border-dr-border bg-white'>
        <header className='flex items-center gap-2 px-3 pt-3'>
          <div
            className='h-4 w-4 shrink-0 rounded-full border border-black/10'
            style={{ backgroundColor: highlightColor }}
            aria-hidden='true'
          />

          <div className='min-w-0 flex-1'>
            <h3 className='truncate text-sm font-semibold text-black'>
              {highlight.courseTitle}
            </h3>

            {highlight.lessonTitle && (
              <p className='truncate text-xs text-black/60'>
                {highlight.lessonTitle}
              </p>
            )}

            {highlight.chapter && (
              <p className='truncate text-xs text-black/60'>
                {highlight.chapter}
              </p>
            )}
          </div>

          <div className='flex shrink-0 gap-1'>
            <button
              type='button'
              onClick={handleTogglePrivate}
              disabled={isSaving}
              className='flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent p-0 text-dr-accent transition-colors hover:bg-dr-accent/10 disabled:opacity-50'
              aria-label={highlight.isPrivate ? "Make highlight public" : "Make highlight private"}
              aria-pressed={!!highlight.isPrivate}
              title={highlight.isPrivate ? "Private" : "Public"}
            >
              <ion-icon name={highlight.isPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg'></ion-icon>
            </button>
            <button
              type='button'
              onClick={openEditModal}
              disabled={isSaving}
              className='flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent p-0 text-dr-accent transition-colors hover:bg-dr-accent/10'
              aria-label='Edit highlight'
              title='Edit highlight'
            >
              <ion-icon name='create-outline' className='text-lg'></ion-icon>
            </button>
            <button
              type='button'
              onClick={() => setShowDeleteModal(true)}
              disabled={isSaving}
              className='flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent p-0 text-red-500 transition-colors hover:bg-red-50'
              aria-label='Delete highlight'
              title='Delete highlight'
            >
              <ion-icon name='trash-outline' className='text-lg'></ion-icon>
            </button>
          </div>
        </header>

        <div className='px-3 pb-3 pt-2'>
          <blockquote className='break-words text-sm leading-relaxed text-dr-text'>
            “{highlight.text}”
          </blockquote>
          {highlight.note && (
            <p className='mt-2 break-words border-t border-dr-border pt-2 text-xs leading-relaxed text-dr-text-muted'>
              {highlight.subjects && highlight.subjects.length > 0 ? (
                highlight.subjects.map((subject) => (
                  <span
                    key={subject.id}
                    className='mr-2 inline-flex items-center gap-1.5'
                  >
                    <span
                      className='inline-block h-2.5 w-2.5 rounded-full'
                      style={{ backgroundColor: subject.color }}
                      title={subject.name}
                    />
                    <span className='font-semibold'>{subject.name}</span>
                  </span>
                ))
              ) : (
                <span className='mr-2 inline-flex items-center gap-1.5'>
                  <span className='inline-block h-2.5 w-2.5 rounded-full bg-gray-200' />
                  <span className='font-semibold'>General</span>
                </span>
              )}
              <GardenText text={highlight.note} owner />
            </p>
          )}
          <GardenBacklinks type='lesson_highlight' nativeId={highlight.id} />
        </div>
      </article>

      <ConfirmationModal
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleDelete}
        title='Delete highlight'
        message={`Are you sure you want to delete this highlight from "${highlight.courseTitle}"? This action cannot be undone.`}
        confirmText='Delete'
        cancelText='Cancel'
        confirmVariant='danger'
        isLoading={isDeleting}
      />

      <Modal
        open={showEditModal}
        onClose={() => setShowEditModal(false)}
        title='Edit highlight'
      >
        <div className='flex flex-col gap-4'>
          <TextArea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            placeholder='Highlighted text...'
            minRows={2}
            maxRows={6}
            className='text-sm'
          />
          {userHighlights.length === 0 ? (
            <p className='text-xs text-dr-text-muted'>
              No highlights yet. Create them in the Highlights page.
            </p>
          ) : (
            <div className='flex flex-wrap items-center gap-2'>
              {userHighlights.map((uh) => {
                const selected = editHighlightId === uh.id;
                return (
                  <button
                    key={uh.id}
                    type='button'
                    onClick={() => setEditHighlightId(uh.id)}
                    className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-all ${
                      selected ? "border-dr-text" : "border-transparent"
                    }`}
                    style={{ backgroundColor: uh.color }}
                    title={uh.label}
                    aria-label={uh.label}
                  >
                    {selected && (
                      <ion-icon
                        name='checkmark-outline'
                        className='text-xs text-white'
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <div className='flex items-center justify-end'>
            <NotePhotoButton onText={setEditNote} className='flex items-center gap-1.5 text-xs font-medium text-dr-accent disabled:opacity-50' label='Add from photo' queueKey='highlight-note-photo' />
          </div>
          <GardenNoteInput
            value={editNote}
            onChange={setEditNote}
            placeholder='Add a note (optional)...'
            minRows={2}
            className='w-full resize-y rounded-xl border border-dr-border bg-dr-surface p-3 text-sm text-dr-text'
          />
          <div className='flex items-center justify-between gap-2'>
            <button
              type='button'
              onClick={() => setEditPrivate((value) => !value)}
              disabled={isSaving}
              aria-label={editPrivate ? "Make highlight public" : "Make highlight private"}
              aria-pressed={editPrivate}
              title={editPrivate ? "Private" : "Public"}
              className='flex h-8 w-8 items-center justify-center rounded-lg border border-dr-border text-dr-accent disabled:opacity-50'
            >
              <ion-icon name={editPrivate ? "lock-closed-outline" : "lock-open-outline"} className='text-lg' />
            </button>
            <div className='flex gap-2'>
              <Button
                secondary
                onClick={() => setShowEditModal(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                primary
                disabled={!editHighlightId || isSaving}
                isLoading={isSaving}
                onClick={handleSave}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
};
