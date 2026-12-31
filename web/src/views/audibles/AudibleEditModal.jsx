/* eslint-disable react/prop-types */
import { Input, Modal, Select } from "@ds";
import { AuthorInput, CategoryTree, ContentLinks } from "@components/shared";
import { API_BASE } from "@constants";
import { authHeaders, useAutosave } from "@utils";

async function audibleRequest(path = "", options = {}) {
  const response = await fetch(`${API_BASE}/audibles${path}`, {
    ...options,
    headers: authHeaders(options.body instanceof FormData ? null : "application/json"),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(result?.errors || result?.error || "Could not process audible request.");
  }
  return result.data;
}

// Owner edit dialog for an Audible, opened in place from the audibles grid.
export function AudibleEditModal({ item, categories = [], onClose, onSaved }) {
  const { draft, change, flush, error, status, saving } = useAutosave({
    value: {
      title: item.title || "",
      author: item.author || "",
      materialType: item.materialType || "",
      subjectIds: item.subjectIds || [],
    },
    delay: 3000,
    validate: (snapshot) => {
      if (!(snapshot.title || "").trim()) return "Choose a name.";
      if (!snapshot.materialType) return "Choose a type.";
      if ((snapshot.author || "").trim().length > 500) {
        return "Author must be at most 500 characters.";
      }
      return null;
    },
    save: async (snapshot) => {
      const updated = await audibleRequest(`/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: snapshot.title.trim(),
          author: snapshot.author.trim(),
          materialType: snapshot.materialType,
          subjectIds: snapshot.subjectIds,
        }),
      });
      onSaved?.(updated);
    },
  });

  return (
    <Modal open busy={saving} onClose={onClose} title='Edit audible'>
      <div className='space-y-5'>
        <Select
          label='Type *'
          placeholder='Choose a type'
          value={draft.materialType}
          onChange={(value) => change({ materialType: value }, true)}
          options={[
            { value: "book", label: "Book" },
            { value: "article", label: "Article" },
            { value: "blog", label: "Blog" },
          ]}
        />
        <label className='block space-y-1'>
          <span className='font-semibold'>Name *</span>
          <Input
            maxLength={500}
            value={draft.title}
            onChange={(event) => change({ title: event.target.value })}
          />
        </label>
        <label className='block space-y-1'>
          <span className='font-semibold'>Author</span>
          <AuthorInput
            maxLength={500}
            value={draft.author}
            onChange={(event) => change({ author: event.target.value })}
            placeholder='Required to complete review'
          />
          <span className='text-sm text-dr-text-muted'>
            Without an author, this audible remains marked to review.
          </span>
        </label>
        <fieldset className='space-y-2'>
          <legend className='font-semibold'>Subjects</legend>
          {categories.length ? (
            <CategoryTree
              categories={categories}
              selectedIds={draft.subjectIds}
              onToggle={(value) =>
                change(
                  {
                    subjectIds: draft.subjectIds.includes(value)
                      ? draft.subjectIds.filter((id) => id !== value)
                      : [...draft.subjectIds, value],
                  },
                  true,
                )
              }
            />
          ) : (
            <p className='text-sm text-dr-text-muted'>
              Create subjects in Organization to organize audibles.
            </p>
          )}
        </fieldset>
        <ContentLinks kind='audible' id={item.id} autoSave />
        {status !== "Saved" && !error && (
          <p role='status' className='text-sm text-dr-text-muted'>
            {saving ? "Saving…" : status}
          </p>
        )}
        {error && (
          <p role='alert' className='text-sm text-dr-danger'>
            {error}{" "}
            <button type='button' onClick={flush} className='underline'>
              Retry
            </button>
          </p>
        )}
      </div>
    </Modal>
  );
}
