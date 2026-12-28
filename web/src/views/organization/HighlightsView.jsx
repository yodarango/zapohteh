/* eslint-disable react/prop-types */
import { useState, useEffect } from "react";
import { Button, Input, TextArea, Loading, ConfirmationModal, Modal } from "@ds";
import {
  API_GET_HIGHLIGHTS,
  API_POST_HIGHLIGHTS,
  API_PUT_HIGHLIGHTS,
  API_DELETE_HIGHLIGHTS,
} from "@constants";
import { useGet, authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";

const isValidColor = (color) => {
  const trimmed = color.trim();
  if (!trimmed) return false;
  const s = new Option().style;
  s.color = trimmed;
  if (s.color !== "") return true;
  return /^cmyk\(\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*){3,4}\s*\)$/i.test(trimmed);
};

// A round swatch that triggers the hidden native color picker, mirroring the
// shelf icon color picker, so the color input no longer shows an ugly HTML
// color control.
const ColorInput = ({ value, onChange }) => {
  const fallback = isValidColor(value) ? value : "#000000";
  return (
    <label
      title='Color'
      className='relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-dr-border'
      style={{ backgroundColor: fallback }}
    >
      <input
        type='color'
        value={fallback}
        onChange={(event) => onChange(event.target.value)}
        aria-label='Color'
        className='absolute inset-0 h-full w-full cursor-pointer rounded-full opacity-0'
      />
    </label>
  );
};

export const OrganizationHighlightsView = () => {
  const { showToast } = useAppContext();
  const [label, setLabel] = useState("");
  const [highlightDescription, setHighlightDescription] = useState("");
  const [highlightColor, setHighlightColor] = useState("");
  const [editingHighlightId, setEditingHighlightId] = useState(null);
  const [savingHighlight, setSavingHighlight] = useState(false);
  const [deletingHighlightId, setDeletingHighlightId] = useState(null);
  const [isDeletingHighlight, setIsDeletingHighlight] = useState(false);
  const [highlightChanges, setHighlightChanges] = useState({});
  const [formOpen, setFormOpen] = useState(false);

  const {
    data: highlightsData,
    loading: highlightsLoading,
    error: highlightsError,
  } = useGet({ url: API_GET_HIGHLIGHTS });
  const highlights = (highlightsData || []).map((item) => highlightChanges[item.id] === undefined ? item : highlightChanges[item.id]).filter(Boolean).concat(Object.values(highlightChanges).filter((item) => item && !(highlightsData || []).some((existing) => existing.id === item.id)));

  useEffect(() => {
    if (highlightsError) {
      showToast({ type: "danger", message: String(highlightsError) });
    }
  }, [highlightsError, showToast]);

  const resetHighlightForm = () => {
    setLabel("");
    setHighlightDescription("");
    setHighlightColor("");
    setEditingHighlightId(null);
  };

  const openAddForm = () => {
    resetHighlightForm();
    setFormOpen(true);
  };

  const openEditForm = (highlight) => {
    setLabel(highlight.label);
    setHighlightDescription(highlight.description || "");
    setHighlightColor(highlight.color);
    setEditingHighlightId(highlight.id);
    setFormOpen(true);
  };

  const closeForm = () => {
    if (savingHighlight) return;
    setFormOpen(false);
  };

  const handleHighlightSubmit = async (e) => {
    e.preventDefault();
    if (!label.trim() || !highlightColor.trim() || savingHighlight) {
      showToast({
        type: "danger",
        message: "Please enter a label and a color",
      });
      return;
    }
    if (!isValidColor(highlightColor)) {
      showToast({
        type: "danger",
        message: "Please enter a valid color (hex, rgb, rgba, hsl, cmyk)",
      });
      return;
    }

    setSavingHighlight(true);
    const isEditing = editingHighlightId != null;
    const id = isEditing ? editingHighlightId : `pending-${Date.now()}`;
    const previous = highlights.find((item) => item.id === id);
    const optimistic = { ...previous, id, label: label.trim(), color: highlightColor.trim(), description: highlightDescription.trim() };
    setHighlightChanges((current) => ({ ...current, [id]: optimistic }));
    try {
      const url = isEditing
        ? `${API_PUT_HIGHLIGHTS}/${editingHighlightId}`
        : API_POST_HIGHLIGHTS;
      const res = await fetch(url, {
        method: isEditing ? "PUT" : "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          label: label.trim(),
          color: highlightColor.trim(),
          description: highlightDescription.trim(),
        }),
      });
      const result = await res.json();
      if (!res.ok || result.error || !result.success || (!isEditing && !result.data?.id)) {
        setHighlightChanges((current) => { const next = { ...current }; if (previous) next[id] = previous; else delete next[id]; return next; });
        showToast({
          type: "danger",
          message: String(result.error || "Failed to save highlight"),
        });
      } else {
        if (!isEditing) setHighlightChanges((current) => { const next = { ...current }; delete next[id]; next[result.data.id] = { ...optimistic, id: result.data.id }; return next; });
        showToast({
          type: "success",
          message: isEditing ? "Highlight updated" : "Highlight created",
        });
        resetHighlightForm();
        setFormOpen(false);
      }
    } catch (err) {
      setHighlightChanges((current) => { const next = { ...current }; if (previous) next[id] = previous; else delete next[id]; return next; });
      showToast({
        type: "danger",
        message: err.message || "Something went wrong",
      });
    } finally {
      setSavingHighlight(false);
    }
  };

  const handleHighlightDelete = async () => {
    if (!deletingHighlightId) return;
    const id = deletingHighlightId;
    const previous = highlights.find((item) => item.id === id);
    setHighlightChanges((current) => ({ ...current, [id]: null }));
    setDeletingHighlightId(null);
    setIsDeletingHighlight(true);
    try {
      const res = await fetch(
        `${API_DELETE_HIGHLIGHTS}/${id}`,
        {
          method: "DELETE",
          headers: authHeaders(),
        },
      );
      const result = await res.json();
      if (!res.ok || result.error || !result.success) {
        setHighlightChanges((current) => ({ ...current, [id]: previous }));
        showToast({
          type: "danger",
          message: String(result.error || "Failed to delete highlight"),
        });
      } else {
        showToast({ type: "success", message: "Highlight deleted" });
        if (editingHighlightId === id) {
          resetHighlightForm();
          setFormOpen(false);
        }
      }
    } catch (err) {
      setHighlightChanges((current) => ({ ...current, [id]: previous }));
      showToast({
        type: "danger",
        message: err.message || "Something went wrong",
      });
    } finally {
      setIsDeletingHighlight(false);
      setDeletingHighlightId(null);
    }
  };

  return (
    <section>
      <div className='mb-1 flex items-center gap-2'>
        <h1 className='text-2xl font-bold text-dr-text'>Highlights</h1>
        <button
          type='button'
          onClick={openAddForm}
          aria-label='Add highlight'
          title='Add highlight'
          className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent transition-colors hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-dr-accent'
        >
          <ion-icon name='add-outline' className='text-2xl' aria-hidden='true' />
        </button>
      </div>
      <p className='mb-6 text-sm text-dr-text-muted'>
        Manage reusable highlight styles for your reading.
      </p>

      <ConfirmationModal
        open={deletingHighlightId != null}
        onClose={() => setDeletingHighlightId(null)}
        onConfirm={handleHighlightDelete}
        title='Delete highlight'
        message='Are you sure you want to delete this highlight? This action cannot be undone.'
        confirmText='Delete'
        cancelText='Cancel'
        confirmVariant='danger'
        isLoading={isDeletingHighlight}
      />

      {highlightsLoading && (
        <div className='flex justify-center py-12'>
          <Loading size={40} />
        </div>
      )}

      {!highlightsLoading && !highlightsError && highlights.length === 0 && (
        <p className='py-12 text-center text-dr-text-muted'>
          No highlights yet. Click the + button to create your first highlight style.
        </p>
      )}

      {!highlightsLoading && !highlightsError && highlights.length > 0 && (
        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
          {highlights.map((highlight) => (
            <div
              key={highlight.id}
              className='rounded-2xl border border-dr-border bg-dr-surface p-4'
            >
              <div className='mb-3 flex items-center justify-between gap-2'>
                <div className='flex min-w-0 items-center gap-2'>
                  <span
                    className='inline-block h-3 w-3 shrink-0 rounded-full'
                    style={{ backgroundColor: highlight.color }}
                  />
                  <span className='truncate font-semibold text-dr-text'>
                    {highlight.label}
                  </span>
                </div>
                <div className='flex shrink-0 items-center gap-1'>
                  <button
                    type='button'
                    disabled={savingHighlight || isDeletingHighlight || typeof highlight.id === "string"}
                    onClick={() => openEditForm(highlight)}
                    className='flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-dr-accent transition-colors hover:bg-dr-accent-light'
                    aria-label='Edit highlight'
                    title='Edit highlight'
                  >
                    <ion-icon name='create-outline' className='text-xl' />
                  </button>
                  <button
                    type='button'
                    disabled={savingHighlight || isDeletingHighlight || typeof highlight.id === "string"}
                    onClick={() => setDeletingHighlightId(highlight.id)}
                    className='flex h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-dr-danger transition-colors hover:bg-dr-danger/10'
                    aria-label='Delete highlight'
                    title='Delete highlight'
                  >
                    <ion-icon name='trash-outline' className='text-xl' />
                  </button>
                </div>
              </div>
              {highlight.description && (
                <p className='text-sm text-dr-text-muted'>
                  {highlight.description}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingHighlightId != null ? "Edit highlight" : "New highlight"}
      >
        <form onSubmit={handleHighlightSubmit} className='flex flex-col gap-4'>
          <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
            <Input
              label='Label'
              placeholder='e.g. Important'
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <div>
              <label className='mb-1 block text-sm font-medium text-dr-text'>
                Color
              </label>
              <div className='flex items-center gap-3'>
                <ColorInput value={highlightColor} onChange={setHighlightColor} />
                <Input
                  placeholder='#3b82f6, rgb(...), hsl(...), cmyk(...)'
                  value={highlightColor}
                  onChange={(e) => setHighlightColor(e.target.value)}
                  className='flex-1'
                />
              </div>
            </div>
          </div>
          <div>
            <TextArea
              label='Description'
              placeholder='Optional description of when to use this highlight'
              value={highlightDescription}
              onChange={(e) => setHighlightDescription(e.target.value)}
            />
          </div>
          <div className='flex items-center justify-end gap-3'>
            <Button type='button' secondary onClick={closeForm} disabled={savingHighlight}>
              Cancel
            </Button>
            <Button primary disabled={savingHighlight} isLoading={savingHighlight}>
              {editingHighlightId != null ? "Update highlight" : "Create highlight"}
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
};

