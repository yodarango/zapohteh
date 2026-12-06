/* eslint-disable react/prop-types */
import { useState } from "react";
import { Button, Input, Loading } from "@ds";
import { API_POST_HIGHLIGHTS } from "@constants";
import { authHeaders } from "@utils";

export function TouchHighlightPanel({ highlights, selectedId, onSelect, onCreated, onReady }) {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#ffeb3b");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const create = async (event) => {
    event.preventDefault();
    if (creating) return;
    if (!label.trim()) { setError("Enter a label for your highlight category."); return; }
    setCreating(true);
    setError("");
    try {
      const response = await fetch(API_POST_HIGHLIGHTS, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ label: label.trim(), color, description: "" }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.data?.id) throw new Error(result.error || result.errors || "Could not create highlight category.");
      onCreated({ id: result.data.id, label: label.trim(), color });
      setLabel("");
    } catch (err) {
      setError(String(err.message || "Could not create highlight category."));
    } finally {
      setCreating(false);
    }
  };

  return <div className='flex flex-col gap-4 pb-6'>
    <p className='text-sm text-dr-text-muted'>Choose your highlight and tap the first word of your text. Drag the handles to adjust the selection within the same chapter.</p>
    {highlights.length > 0 ? <>
      <div role='group' aria-label='Highlight categories' className='flex flex-col gap-2'>
        {highlights.map((highlight) => <button type='button' key={highlight.id} onClick={() => onSelect(highlight.id)} aria-pressed={selectedId === highlight.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm ${selectedId === highlight.id ? "border-dr-accent bg-dr-accent-light" : "border-dr-border"}`}>
          <span className='h-6 w-6 shrink-0 rounded-full border border-dr-border' style={{ backgroundColor: highlight.color }} />
          <span className='min-w-0 truncate'>{highlight.label}</span>
          {selectedId === highlight.id && <ion-icon name='checkmark-outline' className='ml-auto text-xl text-dr-accent' />}
        </button>)}
      </div>
      {selectedId && <Button type='button' primary onClick={onReady}>Start highlighting</Button>}
    </> : <form onSubmit={create} className='flex flex-col gap-3'>
      <h3 className='text-sm font-semibold'>Create a new highlight category</h3>
      <label className='text-sm font-medium' htmlFor='touch-highlight-label'>Label</label>
      <Input id='touch-highlight-label' value={label} onChange={(event) => setLabel(event.target.value)} placeholder='e.g. Important' />
      <label className='text-sm font-medium' htmlFor='touch-highlight-color'>Color</label>
      <input id='touch-highlight-color' type='color' value={color} onChange={(event) => setColor(event.target.value)} className='h-10 w-16 rounded-lg border border-dr-border' />
      {error && <p role='alert' className='text-sm text-dr-danger'>{error}</p>}
      <Button type='submit' primary disabled={creating}>{creating ? <Loading size={20} /> : "Create category"}</Button>
    </form>}
  </div>;
}