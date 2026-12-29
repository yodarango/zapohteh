/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { Button, Input, Modal, Select } from "@ds";
import { AuthorInput, CategoryTree, ContentLinks } from "@components/shared";
import {
  API_GET_COURSE_IMAGES,
  API_PUT_COURSE,
  API_PUT_COURSE_COVER,
  isVirtualSource,
  VIRTUAL_MATERIAL_TYPES,
} from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

const LANGUAGE_OPTIONS = [
  { value: "", label: "Select language" },
  { value: "english", label: "English" },
  { value: "spanish", label: "Spanish" },
  { value: "italian", label: "Italian" },
  { value: "german", label: "German" },
  { value: "koine greek", label: "Koine Greek" },
];

// Owner edit dialog for a course or Virtual, opened in place from the courses /
// virtuals grid. It mirrors the edit modal shown on the lesson page so both
// surfaces stay in sync.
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
  const [courseImages, setCourseImages] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_GET_COURSE_IMAGES}?topic=${encodeURIComponent(topic)}`, {
      headers: authHeaders(),
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((result) => {
        if (result.data?.images) setCourseImages(result.data.images);
      })
      .catch(() => {
        // Ignore image loading errors; the thumbnail picker simply stays hidden.
      });
    return () => controller.abort();
  }, [topic]);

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
            ...(isVirtual
              ? { materialType, author: author.trim() }
              : {}),
            subjectIds: Array.from(subjectIds),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        throw new Error(result.error || "Failed to update");
      }

      if (coverImage && coverImage !== course.coverImagePath) {
        const coverRes = await fetch(API_PUT_COURSE_COVER, {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify({ topic, coverImagePath: coverImage }),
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
        <div>
          <label className='mb-1 block text-sm font-medium text-dr-text'>
            Language
          </label>
          <Select
            value={language}
            onChange={setLanguage}
            options={LANGUAGE_OPTIONS}
          />
        </div>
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
        {courseImages.length > 0 && (
          <div>
            <label className='mb-1 block text-sm font-medium text-dr-text'>
              Thumbnail
            </label>
            <div className='grid grid-cols-3 gap-2'>
              {courseImages.map((image) => {
                const selected = coverImage === image;
                return (
                  <button
                    key={image}
                    type='button'
                    onClick={() => setCoverImage(image)}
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
