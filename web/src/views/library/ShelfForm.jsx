/* eslint-disable react/prop-types */
import { useState } from "react";
import { Button } from "@ds";
import { LibraryDialog, LibraryField, libraryControl } from "./LibraryDialog";
import { IconPicker } from "./IconPicker";
import { libraryRequest } from "./libraryApi";

export function ShelfForm({ shelf, icons, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: shelf?.name || "",
    description: shelf?.description || "",
    icon: shelf?.icon || "library-outline",
    sections: (shelf?.sections || []).map((section) => ({ id: section.id, name: section.name })),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const updateSection = (index, value) => update("sections", form.sections.map((section, i) => (i === index ? { ...section, name: value } : section)));
  const addSection = () => update("sections", [...form.sections, { name: "" }]);
  const removeSection = (index) => update("sections", form.sections.filter((_, i) => i !== index));

  const save = async (event) => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError("");
    try {
      const payload = {
        name: form.name,
        description: form.description,
        icon: form.icon,
        sections: form.sections.map((section) => ({ ...(section.id ? { id: section.id } : {}), name: section.name })),
      };
      await libraryRequest(`/groups/shelves${shelf ? `/${shelf.id}` : ""}`, { method: shelf ? "PUT" : "POST", body: JSON.stringify(payload) });
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const sectionsReady = form.sections.every((section) => section.name.trim());

  return <LibraryDialog title={`${shelf ? "Edit" : "New"} shelf`} onClose={onClose} busy={busy}>
    <form onSubmit={save} className='space-y-4'>
      <fieldset disabled={busy} className='space-y-4'>
        <LibraryField label='Label *'><input autoFocus required maxLength={255} value={form.name} onChange={(event) => update("name", event.target.value)} className={libraryControl} /></LibraryField>
        <LibraryField label='Description' hint='Describe this physical shelf or bookcase.'><textarea maxLength={15000} rows={3} value={form.description} onChange={(event) => update("description", event.target.value)} className={libraryControl} /></LibraryField>
        <IconPicker icons={icons} icon={form.icon} onChange={(icon) => update("icon", icon)} searchLabel='Search shelf icons' />
        <div className='space-y-2'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div>
              <h3 className='text-sm font-semibold'>Sections</h3>
              <p className='text-xs text-dr-text-muted'>Optional divisions such as Top shelf or Bay 2. Add as many as you need.</p>
            </div>
            <button type='button' disabled={form.sections.length >= 500} onClick={addSection} className='text-sm font-medium text-dr-accent disabled:opacity-40'>Add section</button>
          </div>
          {form.sections.map((section, index) => (
            <div key={index} className='flex items-center gap-2'>
              <input aria-label={`Section ${index + 1} name`} required maxLength={255} value={section.name} onChange={(event) => updateSection(index, event.target.value)} placeholder={`Section ${index + 1}`} className={libraryControl} />
              <button type='button' onClick={() => removeSection(index)} aria-label={`Remove section ${index + 1}`} title='Remove section' className='flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:text-dr-danger'><ion-icon name='trash-outline' aria-hidden='true' /></button>
            </div>
          ))}
          {!form.sections.length && <p className='rounded-xl border border-dashed border-dr-border p-3 text-sm text-dr-text-muted'>No sections yet. Books can still be placed directly on this shelf.</p>}
        </div>
      </fieldset>
      {error && <p role='alert' className='rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
      <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'><Button secondary type='button' disabled={busy} onClick={onClose}>Cancel</Button><Button primary type='submit' disabled={busy || !form.name.trim() || !sectionsReady}>{busy ? "Saving…" : "Save"}</Button></footer>
    </form>
  </LibraryDialog>;
}
