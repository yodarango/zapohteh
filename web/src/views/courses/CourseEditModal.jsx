/* eslint-disable react/prop-types */
import { useRef, useState } from "react";
import { Autocomplete, Button, Input, Modal, Select, Thumbnail } from "@ds";
import { AuthorInput, CategoryTree, ContentLinks } from "@components/shared";
import {
  API_POST_COURSE_COVER_IMAGE,
  API_POST_COURSE_COVER_UPLOAD,
  API_PUT_COURSE,
  isVirtualSource,
  VIRTUAL_MATERIAL_TYPES,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

const LANGUAGES = ["English", "Italian", "Spanish", "German"];

const iconButton =
  "flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-dr-surface text-dr-accent shadow-sm disabled:opacity-50";

// Course/virtual cover editor: shows the current cover with in-thumbnail upload
// and regenerate buttons, mirroring the book cover editor.
function CourseCoverEditor({ topic, title, coverImage, onCoverChange, disabled }) {
  const { showToast } = useAppContext();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const upload = async (file) => {
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type) || !file.size) {
      setError("Choose a nonempty JPEG or PNG image.");
      return;
    }
    setBusy("Uploading cover…");
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("topic", topic);
      const res = await fetch(API_POST_COURSE_COVER_UPLOAD, {
        method: "POST",
        headers: authHeaders(null),
        body,
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.errors || result.error || "Could not upload cover image");
      }
      onCoverChange(result.data?.coverImagePath || "");
      showToast({ type: "success", message: "Cover image updated" });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const regenerate = async () => {
    if (busy) return;
    setBusy("Regenerating cover…");
    setError("");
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
      onCoverChange(result.data?.coverImagePath || "");
      showToast({ type: "success", message: "Cover image recreated" });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className='flex w-full justify-center'>
      <div className='relative w-fit'>
        {coverImage ? (
          <Thumbnail
            src={coverImage}
            alt={title}
            className='h-44 w-full min-w-[200px] max-w-[280px] rounded-xl'
          />
        ) : (
          <div className='flex h-44 w-full min-w-[200px] max-w-[280px] items-center justify-center rounded-xl bg-dr-surface-light'>
            <ion-icon name='book-outline' className='text-5xl text-dr-text-muted' aria-hidden='true' />
          </div>
        )}
        {!disabled && (
          <>
            <input
              ref={fileRef}
              type='file'
              accept='image/jpeg,image/png'
              className='hidden'
              onChange={(event) => {
                upload(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <div className='absolute right-2 top-2 flex gap-1'>
              <button
                type='button'
                onClick={() => fileRef.current?.click()}
                disabled={!!busy}
                aria-label='Upload course cover'
                title='Upload course cover'
                className={iconButton}
              >
                <ion-icon name='cloud-upload-outline' className='text-xl' aria-hidden='true' />
              </button>
              <button
                type='button'
                onClick={regenerate}
                disabled={!!busy}
                aria-label='Regenerate course cover'
                title='Regenerate course cover'
                className={iconButton}
              >
                <ion-icon
                  name={busy === "Regenerating cover…" ? "sync-outline" : "refresh-outline"}
                  className={busy === "Regenerating cover…" ? "animate-spin text-xl" : "text-xl"}
                  aria-hidden='true'
                />
              </button>
            </div>
          </>
        )}
        {busy && <p role='status' className='mt-1 text-xs text-dr-text-muted'>{busy}</p>}
        {error && <p role='alert' className='mt-1 text-xs text-dr-danger'>{error}</p>}
      </div>
    </div>
  );
}

export function CourseEditModal({ course, subjects = [], onClose, onSaved }) {
  const { showToast } = useAppContext();
  const isVirtual = isVirtualSource(course.source);
  const topic = course.id;

  const [title, setTitle] = useState(course.name || "");
  const [language, setLanguage] = useState(course.language || "");
  const [materialType, setMaterialType] = useState(course.materialType || "");
  const [author, setAuthor] = useState(course.author || "");
  const [subjectIds, setSubjectIds] = useState(
    () => new Set((course.subjects || []).map((subject) => subject.id)),
  );
  const [coverImage, setCoverImage] = useState(course.coverImagePath || "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      showToast({ type: "danger", message: "Title is required" });
      return;
    }
    if (isVirtual && !VIRTUAL_MATERIAL_TYPES.includes(materialType)) {
      showToast({ type: "danger", message: "Choose a Virtual material type" });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(
        `${API_PUT_COURSE}/${encodeURIComponent(topic)}`,
        {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify({
            title: trimmed,
            language,
            ...(isVirtual ? { materialType, author: author.trim() } : {}),
            subjectIds: Array.from(subjectIds),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error || "Failed to update");
      }

      showToast({
        type: "success",
        message: isVirtual ? "Virtual updated" : "Course updated",
      });
      onSaved?.();
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Failed to update",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={isVirtual ? "Edit Virtual" : "Edit course"}>
      <div className='flex flex-col gap-4'>
        <CourseCoverEditor
          topic={topic}
          title={title}
          coverImage={coverImage}
          onCoverChange={setCoverImage}
          disabled={saving}
        />

        <div>
          <label className='mb-1 block text-sm font-medium text-dr-text'>
            Title
          </label>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder='Course title'
          />
        </div>

        {isVirtual && (
          <label className='block space-y-1'>
            <span className='text-sm font-medium text-dr-text'>Author</span>
            <AuthorInput
              maxLength={500}
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              placeholder='Required to complete review'
            />
            <span className='text-xs text-dr-text-muted'>
              Without an author, this Virtual remains marked to review.
            </span>
          </label>
        )}
        {isVirtual && (
          <Select
            label='Material type'
            value={materialType}
            onChange={setMaterialType}
            placeholder='Choose a material type'
            options={VIRTUAL_MATERIAL_TYPES.map((type) => ({
              value: type,
              label: type.charAt(0).toUpperCase() + type.slice(1),
            }))}
          />
        )}

        <ContentLinks
          kind={isVirtual ? "virtual" : "course"}
          id={topic}
          byTitle
        />

        <Autocomplete
          label='Language'
          value={language}
          onChange={setLanguage}
          options={LANGUAGES.map((option) => ({ value: option, label: option }))}
          placeholder='Search or choose a language'
        />

        <div>
          <label className='mb-1 block text-sm font-medium text-dr-text'>
            Subjects
          </label>
          <CategoryTree
            categories={subjects}
            selectedIds={subjectIds}
            onToggle={(id) =>
              setSubjectIds((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        </div>

        <div className='flex justify-end gap-2'>
          <Button secondary onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button primary onClick={save} isLoading={saving} disabled={saving}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}
