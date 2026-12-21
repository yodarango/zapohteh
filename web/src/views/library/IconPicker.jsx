/* eslint-disable react/prop-types */
import { useState } from "react";
import { LibraryField, libraryControl } from "./LibraryDialog";

const popularIcons = "heart-outline star-outline bookmark-outline cart-outline book-outline library-outline list-outline time-outline checkmark-circle-outline school-outline bulb-outline leaf-outline globe-outline people-outline gift-outline briefcase-outline home-outline flame-outline ribbon-outline telescope-outline".split(" ");

export function IconPicker({ icons, icon, color = "#2f6bff", onChange, onColorChange, searchLabel = "Search list icons" }) {
  const [iconQuery, setIconQuery] = useState("");
  const search = iconQuery.trim().toLowerCase().replace(/\s+/g, "-");
  const matchingIcons = search ? icons.filter((name) => name.includes(search)) : popularIcons.filter((name) => icons.includes(name));

  return <div className='space-y-3'>
    <div className='flex items-end gap-2'>
      <div className='min-w-0 flex-1'>
        <LibraryField label={searchLabel}><input type='search' value={iconQuery} onChange={(event) => setIconQuery(event.target.value)} placeholder='Search icons, e.g. planet or music' className={libraryControl} /></LibraryField>
      </div>
      {onColorChange && <label title='Icon color' className='relative mb-px flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-dr-border' style={{ backgroundColor: color }}>
        <input type='color' value={color} onChange={(event) => onColorChange(event.target.value)} aria-label='Icon color' className='absolute inset-0 h-full w-full cursor-pointer rounded-full opacity-0' />
      </label>}
    </div>
    <div role='group' aria-label='Choose an icon' className='grid max-h-60 grid-cols-5 gap-2 overflow-y-auto sm:grid-cols-10'>
      {matchingIcons.map((name) => <button key={name} type='button' title={name.replaceAll("-", " ")} aria-label={name.replaceAll("-", " ")} aria-pressed={icon === name} onClick={() => onChange(name)} className={`flex h-11 items-center justify-center rounded-xl border text-xl ${icon === name ? "border-dr-accent bg-dr-accent-light" : "border-dr-border"}`}><ion-icon name={name} style={{ color }} aria-hidden='true' /></button>)}
    </div>
    {!matchingIcons.length && <p role='status' className='text-sm text-dr-text-muted'>No icons found. Try another search.</p>}
  </div>;
}
