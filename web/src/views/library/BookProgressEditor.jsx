/* eslint-disable react/prop-types */
import { useState } from "react";
import { iconButton } from "./BookPageEditor";

function PageInput({ label, value, onChange, autoFocus }) {
  return <span className='inline-grid items-center'>
    <span aria-hidden='true' className='invisible col-start-1 row-start-1 whitespace-pre px-2'>{value || "0"}</span>
    <input
      type='text'
      inputMode='numeric'
      pattern='[0-9]*'
      aria-label={label}
      autoFocus={autoFocus}
      value={value}
      onChange={(event) => { if (/^\d*$/.test(event.target.value)) onChange(event.target.value); }}
      className='col-start-1 row-start-1 w-full min-w-0 border-0 border-b border-blue-500 bg-transparent px-2 py-0 text-dr-text outline-none'
    />
  </span>;
}

export function BookProgressEditor({ currentPage, totalPages, onChange }) {
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState("");
  const [total, setTotal] = useState("");
  const [error, setError] = useState("");
  const start = () => { setCurrent(String(currentPage ?? 0)); setTotal(totalPages == null ? "" : String(totalPages)); setError(""); setEditing(true); };
  const cancel = () => { setEditing(false); setError(""); };
  const commit = () => {
    const currentNumber = Number(current), totalNumber = total === "" ? null : Number(total);
    if (!current || !Number.isSafeInteger(currentNumber) || currentNumber > 1000000 || (totalNumber === null && currentNumber !== 0) || (totalNumber !== null && (!Number.isSafeInteger(totalNumber) || totalNumber < 1 || totalNumber > 1000000 || currentNumber > totalNumber))) {
      setError("Enter a current page between 0 and the total, and a total between 1 and 1,000,000. The total can be blank when the current page is 0.");
      return;
    }
    onChange({ currentPage: currentNumber, totalPages: totalNumber });
    setEditing(false); setError("");
  };
  return <div className='mt-2 text-sm text-dr-text-muted'>
    <div className='flex flex-wrap items-center gap-1' onKeyDown={(event) => { if (editing && event.key === "Enter") { event.preventDefault(); commit(); } else if (editing && event.key === "Escape") cancel(); }}>
      <span>Current page</span>
      {editing ? <PageInput label='Current page' value={current} onChange={setCurrent} autoFocus /> : <span className='text-dr-text'>{currentPage ?? 0}</span>}
      <span>of</span>
      {editing ? <PageInput label='Total pages' value={total} onChange={setTotal} /> : <span className='text-dr-text'>{totalPages ?? "unknown"}</span>}
      {editing ? <><button type='button' onClick={commit} aria-label='Save reading progress' title='Save reading progress' className={`${iconButton} text-green-600`}><ion-icon name='checkmark-outline' className='text-xl' aria-hidden='true' /></button><button type='button' onClick={cancel} aria-label='Cancel editing reading progress' title='Cancel' className={iconButton}><ion-icon name='close-outline' className='text-xl' aria-hidden='true' /></button></> : <button type='button' onClick={start} aria-label='Edit reading progress' title='Edit reading progress' className={iconButton}><ion-icon name='pencil-outline' aria-hidden='true' /></button>}
    </div>
    {error && <p role='alert' className='text-dr-danger'>{error}</p>}
  </div>;
}