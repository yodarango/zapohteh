/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Button, Input } from "@ds";
import { LibraryDialog, LibraryField, libraryControl } from "./LibraryDialog";
import { IconPicker } from "./IconPicker";
import { libraryRequest } from "./libraryApi";
import { useAppContext } from "@views/context/appContextProvider";

const sectionPayload = (sections) => sections.map((section) => ({ ...(section.id ? { id: section.id } : {}), name: section.name }));

export function ShelfForm({ shelf, icons, onClose, onSaved, onChanged }) {
  const { showToast } = useAppContext();
  const [shelfId, setShelfId] = useState(shelf?.id || null);
  const [form, setForm] = useState({
    name: shelf?.name || "",
    description: shelf?.description || "",
    icon: shelf?.icon || "library-outline",
    color: shelf?.color || "#2f6bff",
    sections: (shelf?.sections || []).map((section) => ({ id: section.id, name: section.name })),
  });
  const [newSection, setNewSection] = useState("");
  const [busy, setBusy] = useState(false);
  const [sectionBusy, setSectionBusy] = useState(false);
  const [error, setError] = useState("");
  const newSectionRef = useRef(null);
  const refocusNewSection = useRef(false);
  const working = busy || sectionBusy;

  // Refocus the section input only after a new section has been appended successfully.
  useEffect(() => {
    if (sectionBusy || !refocusNewSection.current) return;
    refocusNewSection.current = false;
    newSectionRef.current?.focus();
  }, [sectionBusy]);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const updateSection = (index, value) => update("sections", form.sections.map((section, i) => (i === index ? { ...section, name: value } : section)));
  const canAddSection = !!newSection.trim() && !!form.name.trim() && form.sections.length < 500 && !working;

  // Sections save immediately against the shelf, so only the shelf fields need the Save button.
  const persistSections = async (sections, successMessage) => {
    setSectionBusy(true);
    setError("");
    try {
      const payload = { name: form.name, description: form.description, icon: form.icon, color: form.color, sections: sectionPayload(sections) };
      const saved = await libraryRequest(`/groups/shelves${shelfId ? `/${shelfId}` : ""}`, { method: shelfId ? "PUT" : "POST", body: JSON.stringify(payload) });
      if (!shelfId && saved?.id) setShelfId(saved.id);
      setForm((current) => ({
        ...current,
        ...(saved?.name !== undefined ? { name: saved.name, description: saved.description, icon: saved.icon, color: saved.color || current.color } : {}),
        sections: (saved?.sections || sections).map((section) => ({ id: section.id, name: section.name })),
      }));
      showToast({ type: "success", message: successMessage });
      onChanged?.();
      return true;
    } catch (err) {
      showToast({ type: "danger", message: err.message });
      return false;
    } finally {
      setSectionBusy(false);
    }
  };

  const appendSection = async () => {
    const name = newSection.trim();
    if (working || !name) return;
    if (!form.name.trim()) {
      showToast({ type: "danger", message: "Enter the shelf label before adding sections." });
      return;
    }
    if (form.sections.some((section) => !section.name.trim())) {
      showToast({ type: "danger", message: "Give every existing section a name before adding another." });
      return;
    }
    if (form.sections.some((section) => section.name.trim().toLowerCase() === name.toLowerCase())) {
      showToast({ type: "danger", message: "This shelf already has a section with that name." });
      return;
    }
    if (await persistSections([...form.sections, { name }], "Section added.")) {
      refocusNewSection.current = true;
      setNewSection("");
    }
  };

  const removeSection = async (index) => {
    if (working) return;
    const sections = form.sections.filter((_, i) => i !== index);
    if (!shelfId) {
      update("sections", sections);
      return;
    }
    await persistSections(sections, "Section removed.");
  };

  const save = async (event) => {
    event.preventDefault(); if (working) return;
    setBusy(true); setError("");
    try {
      const payload = {
        name: form.name,
        description: form.description,
        icon: form.icon,
        color: form.color,
        sections: sectionPayload(form.sections),
      };
      await libraryRequest(`/groups/shelves${shelfId ? `/${shelfId}` : ""}`, { method: shelfId ? "PUT" : "POST", body: JSON.stringify(payload) });
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const sectionsReady = form.sections.every((section) => section.name.trim());

  return <LibraryDialog title={`${shelfId ? "Edit" : "New"} shelf`} onClose={onClose} busy={working}>
    <form onSubmit={save} className='space-y-4'>
      <fieldset disabled={working} className='space-y-4'>
        <LibraryField label='Label *'><input autoFocus required maxLength={255} value={form.name} onChange={(event) => update("name", event.target.value)} className={libraryControl} /></LibraryField>
        <LibraryField label='Description' hint='Describe this physical shelf or bookcase.'><textarea maxLength={15000} rows={3} value={form.description} onChange={(event) => update("description", event.target.value)} className={libraryControl} /></LibraryField>
        <IconPicker icons={icons} icon={form.icon} color={form.color} onChange={(icon) => update("icon", icon)} onColorChange={(color) => update("color", color)} searchLabel='Search shelf icons' />
        <div className='space-y-2'>
          <div>
            <h3 className='text-sm font-semibold'>Sections</h3>
            <p className='text-xs text-dr-text-muted'>Optional divisions such as Top shelf or Bay 2. Each section saves as soon as you add it.</p>
          </div>
          <div className='flex items-center gap-2'>
            <Input
              ref={newSectionRef}
              aria-label='New section name'
              maxLength={255}
              value={newSection}
              onChange={(event) => setNewSection(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); appendSection(); } }}
              placeholder='e.g. Top shelf'
            />
            <button
              type='button'
              onClick={appendSection}
              disabled={!canAddSection}
              aria-label='Add section'
              title={!form.name.trim() ? "Enter the shelf label first" : newSection.trim() ? "Add section" : "Type a section name first"}
              className='flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-dr-border text-dr-accent transition-colors hover:bg-dr-accent-light disabled:cursor-not-allowed disabled:opacity-40'
            >
              <ion-icon name={sectionBusy ? "sync-outline" : "add-outline"} className={sectionBusy ? "animate-spin text-xl" : "text-2xl"} aria-hidden='true' />
            </button>
          </div>
          {!form.name.trim() && <p className='text-xs text-dr-text-muted'>Enter the shelf label to enable adding sections.</p>}
          {form.sections.map((section, index) => (
            <div key={section.id ?? index} className='flex items-center gap-2'>
              <input aria-label={`Section ${index + 1} name`} required maxLength={255} value={section.name} onChange={(event) => updateSection(index, event.target.value)} placeholder={`Section ${index + 1}`} className={libraryControl} />
              <button type='button' onClick={() => removeSection(index)} aria-label={`Remove section ${index + 1}`} title='Remove section' className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:text-dr-danger'><ion-icon name='trash-outline' aria-hidden='true' /></button>
            </div>
          ))}
          {!form.sections.length && <p className='rounded-xl border border-dashed border-dr-border p-3 text-sm text-dr-text-muted'>No sections yet. Books can still be placed directly on this shelf.</p>}
        </div>
      </fieldset>
      {error && <p role='alert' className='rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
      <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'><Button secondary type='button' disabled={working} onClick={onClose}>Cancel</Button><Button primary type='submit' disabled={working || !form.name.trim() || !sectionsReady}>{busy ? "Saving…" : "Save"}</Button></footer>
    </form>
  </LibraryDialog>;
}
