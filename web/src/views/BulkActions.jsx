/* eslint-disable react/prop-types */
import { useState } from "react";
import { Modal, PopupMenu, PopupMenuItem } from "@ds";
import { CategoryTree } from "@components/shared/CategoryTree";
import { API_BASE, API_LIBRARY, isVirtualSource } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

const STATUS_OPTIONS = {
  books: [{ value: "complete", label: "Complete" }, { value: "in-progress", label: "In progress" }, { value: "not-started", label: "Not started" }],
  default: [{ value: "complete", label: "Complete" }, { value: "not-started", label: "Not started" }],
};

async function apiRequest(url, options = {}) {
  const response = await fetch(url, { ...options, headers: authHeaders() });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.errors || result?.error || "Request failed");
  return result.data;
}

const fetchBook = (id) => apiRequest(`${API_LIBRARY}/books/${id}`).then((data) => data.book);
const bookPayload = async (book, changes) => {
  const full = await fetchBook(book.id);
  return JSON.stringify({
    title: full.title,
    author: full.author,
    description: full.description || "",
    isbn: full.isbn || "",
    publicationDate: full.publicationDate || "",
    shelfId: "shelfId" in changes ? changes.shelfId : full.shelfId ?? null,
    shelfSectionId: "shelfSectionId" in changes ? changes.shelfSectionId : full.shelfSectionId ?? null,
    coverImageId: full.coverImageId || "",
    originalImageId: full.originalImageId || "",
    categoryIds: changes.categoryIds ?? full.categoryIds ?? [],
    listIds: changes.listIds ?? full.listIds ?? [],
  });
};

const completionPath = (entity, item) => {
  if (entity === "books") return `${API_BASE}/completion/book/${item.id}`;
  if (entity === "audibles") return `${API_BASE}/completion/audible/${item.id}`;
  const kind = isVirtualSource(item.source) ? "virtual" : "course";
  return item.databaseId
    ? `${API_BASE}/completion/${kind}/${item.databaseId}`
    : `${API_BASE}/completion/${kind}/${encodeURIComponent(item.id)}?byTitle=1`;
};

const entityLabel = (entity, count) => {
  const name = entity === "books" ? "book" : entity === "audibles" ? "audible" : "item";
  return `${count} ${name}${count === 1 ? "" : "s"}`;
};

export function BulkActions({ entity, items, subjects = [], lists = [], shelves = [], onComplete, onOptimisticChange }) {
  const { showToast } = useAppContext();
  const [modal, setModal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [subjectSelection, setSubjectSelection] = useState(() => new Set());
  const [selectedShelf, setSelectedShelf] = useState(null);
  const closeModal = () => { if (busy) return; setModal(""); setError(""); setSelectedShelf(null); };

  const notifyStatus = (item, status) => {
    const kind = entity === "books" ? "book" : entity === "audibles" ? "audible" : (isVirtualSource(item.source) ? "virtual" : "course");
    const id = entity === "courses" ? item.databaseId : item.id;
    window.dispatchEvent(new CustomEvent("asset-completion-saved", {
      detail: {
        kind,
        id: id ?? undefined,
        ...(entity === "courses" ? { topic: item.id } : {}),
        completed: status === "complete",
        started: status !== "not-started",
        firstCompletion: false,
      },
    }));
  };

  const run = async (operation, successMessage, changeFor) => {
    if (busy || !items.length) return;
    setBusy(true);
    setError("");
    const failures = [];
    for (const item of items) {
      const change = changeFor?.(item);
      let revert;
      try {
        revert = onOptimisticChange?.(item, change);
        await operation(item);
        if (change?.action === "status") notifyStatus(item, change.status);
      } catch (err) {
        revert?.();
        failures.push(err);
      }
    }
    setBusy(false);
    setModal("");
    setSelectedShelf(null);
    if (failures.length === items.length) {
      const message = failures[0]?.message || "Could not update the selected items";
      showToast({ type: "danger", message });
    } else if (failures.length) {
      showToast({ type: "danger", message: `${failures.length} of ${items.length} items failed: ${failures[0]?.message || "Request failed"}` });
    } else {
      showToast({ type: "success", message: successMessage(items.length) });
    }
    onComplete?.();
  };

  const deleteContent = () => run((item) => {
    if (entity === "books") return apiRequest(`${API_LIBRARY}/books/${item.id}`, { method: "DELETE" });
    if (entity === "audibles") return apiRequest(`${API_BASE}/audibles/${item.id}`, { method: "DELETE" });
    return apiRequest(`${API_BASE}/courses/${encodeURIComponent(item.id)}`, { method: "DELETE" });
  }, (count) => `${entityLabel(entity, count)} deleted.`, () => ({ action: "delete" }));

  const applyStatus = (status) => run((item) => {
    const method = status === "complete" ? "PUT" : status === "in-progress" ? "PATCH" : "DELETE";
    return apiRequest(completionPath(entity, item), { method });
  }, (count) => `Status updated for ${entityLabel(entity, count)}.`, () => ({ action: "status", status }));

  const applySubjects = () => {
    const ids = [...subjectSelection];
    return run(async (item) => {
      if (entity === "books") return apiRequest(`${API_LIBRARY}/books/${item.id}`, { method: "PUT", body: await bookPayload(item, { categoryIds: ids }) });
      if (entity === "audibles") return apiRequest(`${API_BASE}/audibles/${item.id}`, { method: "PUT", body: JSON.stringify({ title: item.title, author: item.author || "", materialType: item.materialType, subjectIds: ids }) });
      return apiRequest(`${API_BASE}/courses/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        body: JSON.stringify({
          title: item.name,
          language: item.language || "",
          ...(isVirtualSource(item.source) ? { materialType: item.materialType, author: item.author || "" } : {}),
          subjectIds: ids,
        }),
      });
    }, (count) => `Subjects updated for ${entityLabel(entity, count)}.`, () => ({ action: "subjects", subjectIds: ids }));
  };

  const applyList = (listId) => run(async (item) => apiRequest(`${API_LIBRARY}/books/${item.id}`, {
    method: "PUT",
    body: await bookPayload(item, { listIds: listId ? [listId] : [] }),
  }), (count) => `${entityLabel("books", count)} moved.`, () => ({ action: "lists", listIds: listId ? [listId] : [] }));

  const applyShelf = (shelfId, shelfSectionId = null) => {
    const shelf = shelves.find((item) => item.id === shelfId);
    if (shelf && (shelf.sections || []).length && !shelfSectionId) {
      setError("Choose a section for this shelf.");
      return;
    }
    return run(async (item) => apiRequest(`${API_LIBRARY}/books/${item.id}`, {
      method: "PUT",
      body: await bookPayload(item, { shelfId, shelfSectionId }),
    }), (count) => `${entityLabel("books", count)} moved.`, () => ({ action: "shelf", shelfId, shelfSectionId }));
  };

  const chooseShelf = (shelf) => {
    setError("");
    if ((shelf.sections || []).length) {
      setSelectedShelf(shelf);
      return;
    }
    return applyShelf(shelf.id);
  };

  const toggleSubject = (subjectId) => setSubjectSelection((current) => {
    const next = new Set(current);
    if (next.has(subjectId)) next.delete(subjectId);
    else next.add(subjectId);
    return next;
  });

  const optionButton = "rounded-xl border border-dr-border px-4 py-2 text-sm font-medium text-dr-text hover:border-dr-accent hover:bg-dr-accent-light disabled:opacity-50";

  return <div className='relative'>
    <PopupMenu trigger={<button type='button' aria-label='Bulk actions for selected items' title='Bulk actions' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name='ellipsis-vertical-outline' className='text-2xl' aria-hidden='true' /></button>}>
      <PopupMenuItem icon={<ion-icon name='trash-outline' aria-hidden='true' />} onClick={deleteContent}>Delete content</PopupMenuItem>
      <PopupMenuItem icon={<ion-icon name='checkmark-done-outline' aria-hidden='true' />} onClick={() => { setError(""); setModal("status"); }}>Change status</PopupMenuItem>
      <PopupMenuItem icon={<ion-icon name='pricetags-outline' aria-hidden='true' />} onClick={() => { setError(""); setSubjectSelection(new Set()); setModal("subjects"); }}>Change subject category</PopupMenuItem>
      {entity === "books" && <PopupMenuItem icon={<ion-icon name='list-outline' aria-hidden='true' />} onClick={() => { setError(""); setModal("lists"); }}>Move to list</PopupMenuItem>}
      {entity === "books" && <PopupMenuItem icon={<ion-icon name='library-outline' aria-hidden='true' />} onClick={() => { setError(""); setSelectedShelf(null); setModal("shelves"); }}>Move to shelf</PopupMenuItem>}
    </PopupMenu>

    <Modal open={modal === "status"} onClose={closeModal} title='Change status'>
      <p className='mb-4 text-center text-sm text-dr-text-muted'>Apply a status to {entityLabel(entity, items.length)}.</p>
      <div className='mx-auto flex max-w-sm flex-col gap-2'>
        {(STATUS_OPTIONS[entity] || STATUS_OPTIONS.default).map((option) => <button key={option.value} type='button' disabled={busy} onClick={() => applyStatus(option.value)} className={optionButton}>{option.label}</button>)}
      </div>
      {busy && <p role='status' className='mt-4 text-center text-sm text-dr-text-muted'>Updating…</p>}
      {error && <p role='alert' className='mt-4 text-center text-sm text-dr-danger'>{error}</p>}
    </Modal>

    <Modal open={modal === "subjects"} onClose={closeModal} title='Change subject category'>
      <p className='mb-3 text-center text-sm text-dr-text-muted'>Choose subjects for {entityLabel(entity, items.length)}. This replaces their current subjects.</p>
      <CategoryTree categories={subjects} selectedIds={subjectSelection} onToggle={toggleSubject} autoFocusSearch stickySearch />
      {!subjects.length && <p className='mt-2 text-center text-sm text-dr-text-muted'>No subjects available.</p>}
      <div className='mt-4 flex flex-wrap items-center justify-end gap-2'>
        {busy && <span role='status' className='mr-auto text-sm text-dr-text-muted'>Saving…</span>}
        <button type='button' disabled={busy} onClick={closeModal} className='rounded-xl px-4 py-2 text-sm font-semibold text-dr-text-muted disabled:opacity-50'>Cancel</button>
        <button type='button' disabled={busy} onClick={applySubjects} className='rounded-xl bg-dr-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50'>Apply subjects</button>
      </div>
      {error && <p role='alert' className='mt-4 text-center text-sm text-dr-danger'>{error}</p>}
    </Modal>

    {entity === "books" && <Modal open={modal === "lists"} onClose={closeModal} title='Move to list'>
      <p className='mb-4 text-center text-sm text-dr-text-muted'>Move {entityLabel("books", items.length)} into a list.</p>
      {lists.length ? <div className='mx-auto flex max-w-sm flex-col gap-2'>
        {lists.map((list) => <button key={list.id} type='button' disabled={busy} onClick={() => applyList(list.id)} className={optionButton}>{list.name}</button>)}
      </div> : <p className='text-center text-sm text-dr-text-muted'>No lists yet. Create a list in My Library first.</p>}
      {busy && <p role='status' className='mt-4 text-center text-sm text-dr-text-muted'>Moving…</p>}
      {error && <p role='alert' className='mt-4 text-center text-sm text-dr-danger'>{error}</p>}
    </Modal>}

    {entity === "books" && <Modal open={modal === "shelves"} onClose={closeModal} title='Move to shelf'>
      {selectedShelf ? <>
        <div className='mb-4 flex items-center justify-center gap-2'>
          <button type='button' disabled={busy} onClick={() => { setError(""); setSelectedShelf(null); }} aria-label='Back to shelves' title='Back to shelves' className='rounded-lg p-1 text-dr-accent hover:bg-dr-accent-light disabled:opacity-50'><ion-icon name='chevron-back-outline' className='text-lg' aria-hidden='true' /></button>
          <p className='flex items-center gap-2 text-center text-sm text-dr-text-muted'><ion-icon name={selectedShelf.icon || "library-outline"} style={{ color: selectedShelf.color || "#2f6bff" }} className='shrink-0 text-lg' aria-hidden='true' />Choose a section in <span className='font-semibold text-dr-text'>{selectedShelf.name}</span>.</p>
        </div>
        <div className='mx-auto flex max-w-sm flex-col gap-2'>
          {(selectedShelf.sections || []).map((section) => <button key={section.id} type='button' disabled={busy} onClick={() => applyShelf(selectedShelf.id, section.id)} className={optionButton}>{section.name}</button>)}
        </div>
      </> : <>
        <p className='mb-4 text-center text-sm text-dr-text-muted'>Move {entityLabel("books", items.length)} to a shelf. Shelves with sections ask you to choose a section next.</p>
        {shelves.length ? <div className='mx-auto flex max-w-sm flex-col gap-2'>
          {shelves.map((shelf) => <button key={shelf.id} type='button' disabled={busy} onClick={() => chooseShelf(shelf)} className={`${optionButton} flex items-center justify-between gap-2`}><span className='flex min-w-0 items-center gap-2'><ion-icon name={shelf.icon || "library-outline"} style={{ color: shelf.color || "#2f6bff" }} className='shrink-0 text-lg' aria-hidden='true' /><span className='truncate'>{shelf.name}</span></span>{(shelf.sections || []).length ? <ion-icon name='chevron-forward-outline' aria-hidden='true' /> : null}</button>)}
        </div> : <p className='text-center text-sm text-dr-text-muted'>No shelves yet. Create a shelf in My Library first.</p>}
      </>}
      {busy && <p role='status' className='mt-4 text-center text-sm text-dr-text-muted'>Moving…</p>}
      {error && <p role='alert' className='mt-4 text-center text-sm text-dr-danger'>{error}</p>}
    </Modal>}
  </div>;
}

