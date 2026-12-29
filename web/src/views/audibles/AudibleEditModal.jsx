/* eslint-disable react/prop-types */
import { useState } from "react";
import { Button, Input, Modal, Select } from "@ds";
import { AuthorInput, CategoryTree, ContentLinks } from "@components/shared";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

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
  const { showToast } = useAppContext();
  const [title, setTitle] = useState(item.title || "");
  const [author, setAuthor] = useState(item.author || "");
  const [materialType, setMaterialType] = useState(item.materialType || "");
  const [subjectIds, setSubjectIds] = useState(item.subjectIds || []);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!materialType) {
      showToast({ type: "danger", message: "Choose a type." });
      return;
    }
    setBusy(true);
    try {
      await audibleRequest(`/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: title.trim(),
          author: author.trim(),
          materialType,
          subjectIds,
        }),
      });
      showToast({ type: "success", message: "Audible updated" });
      onSaved?.({
        title: title.trim(),
        author: author.trim(),
        materialType,
        subjectIds,
      });
    } catch (err) {
      showToast({ type: "danger", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title='Edit audible'>
      <form onSubmit={submit} className='space-y-5'>
        <Select
          label='Type *'
          placeholder='Choose a type'
          value={materialType}
          onChange={setMaterialType}
          disabled={busy}
          options={[
            { value: "book", label: "Book" },
            { value: "article", label: "Article" },
            { value: "blog", label: "Blog" },
          ]}
        />
        <label className='block space-y-1'>
          <span className='font-semibold'>Name *</span>
          <Input
            required
            maxLength={500}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className='block space-y-1'>
          <span className='font-semibold'>Author</span>
          <AuthorInput
            maxLength={500}
            value={author}
            onChange={(event) => setAuthor(event.target.value)}
            placeholder='Required to complete review'
            disabled={busy}
          />
          <span className='text-sm text-dr-text-muted'>
            Without an author, this audible remains marked to review.
          </span>
        </label>
        <fieldset disabled={busy} className='space-y-2'>
          <legend className='font-semibold'>Subjects</legend>
          {categories.length ? (
            <CategoryTree
              categories={categories}
              selectedIds={subjectIds}
              onToggle={(value) =>
                setSubjectIds((current) =>
                  current.includes(value)
                    ? current.filter((id) => id !== value)
                    : [...current, value],
                )
              }
              disabled={busy}
            />
          ) : (
            <p className='text-sm text-dr-text-muted'>
              Create subjects in Organization to organize audibles.
            </p>
          )}
        </fieldset>
        <ContentLinks kind='audible' id={item.id} />
        <Button primary type='submit' disabled={busy}>
          {busy ? "Saving…" : "Save audible"}
        </Button>
      </form>
    </Modal>
  );
}
