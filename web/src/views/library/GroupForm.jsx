/* eslint-disable react/prop-types */
import { useState } from "react";
import { Button } from "@ds";
import { LibraryDialog, LibraryField, libraryControl } from "./LibraryDialog";
import { IconPicker } from "./IconPicker";
import { categoryPath, descendantIds, libraryRequest } from "./libraryApi";

export function GroupForm({ kind, group, categories, icons, onClose, onSaved }) {
  const category = kind === "categories";
  const [form, setForm] = useState({ name: group?.name || "", description: group?.description || "", color: group?.color || (category ? "#6366f1" : "#2f6bff"), icon: group?.icon || "heart-outline", parentId: group?.parentId || null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const excluded = group ? descendantIds(group.id, categories) : new Set();
  const parents = categories.filter((item) => !excluded.has(item.id)).sort((a, b) => categoryPath(a, categories).localeCompare(categoryPath(b, categories)));

  const save = async (event) => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError("");
    try {
      const payload = { name: form.name, description: form.description, ...(category ? { color: form.color, parentId: form.parentId } : { icon: form.icon, color: form.color }) };
      await libraryRequest(`/groups/${kind}${group ? `/${group.id}` : ""}`, { method: group ? "PUT" : "POST", body: JSON.stringify(payload) });
      onSaved();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return <LibraryDialog title={`${group ? "Edit" : "New"} ${category ? "category" : "list"}`} onClose={onClose} busy={busy}>
    <form onSubmit={save} className='space-y-4'>
      <fieldset disabled={busy} className='space-y-4'>
        <LibraryField label='Name *'><input autoFocus required maxLength={255} value={form.name} onChange={(event) => update("name", event.target.value)} className={libraryControl} /></LibraryField>
        <LibraryField label='Description' hint='Describe what belongs in this collection.'><textarea maxLength={15000} rows={3} value={form.description} onChange={(event) => update("description", event.target.value)} className={libraryControl} /></LibraryField>
        {category ? <>
          <LibraryField label='Parent category'><select value={form.parentId || ""} onChange={(event) => update("parentId", event.target.value ? Number(event.target.value) : null)} className={libraryControl}><option value=''>None — top-level category</option>{parents.map((item) => <option key={item.id} value={item.id}>{categoryPath(item, categories)}</option>)}</select></LibraryField>
          <LibraryField label='Category color'><input type='color' value={form.color} onChange={(event) => update("color", event.target.value)} className='h-11 w-20 cursor-pointer rounded-lg border border-dr-border bg-dr-surface p-1' /></LibraryField>
        </> : <IconPicker icons={icons} icon={form.icon} color={form.color} onChange={(icon) => update("icon", icon)} onColorChange={(color) => update("color", color)} searchLabel='Search list icons' />}
      </fieldset>
      {error && <p role='alert' className='rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error}</p>}
      <footer className='flex justify-end gap-3 border-t border-dr-border pt-4'><Button secondary type='button' disabled={busy} onClick={onClose}>Cancel</Button><Button primary type='submit' disabled={busy || !form.name.trim()}>{busy ? "Saving…" : "Save"}</Button></footer>
    </form>
  </LibraryDialog>;
}