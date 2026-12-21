/* eslint-disable react/prop-types */
import { useState } from "react";
import { LibraryField, libraryControl } from "./LibraryDialog";

const popularIcons = "heart-outline star-outline bookmark-outline cart-outline book-outline library-outline list-outline time-outline checkmark-circle-outline school-outline bulb-outline leaf-outline globe-outline people-outline gift-outline briefcase-outline home-outline flame-outline ribbon-outline telescope-outline".split(" ");

export function IconPicker({ icons, icon, onChange, searchLabel = "Search list icons" }) {
  const [iconQuery, setIconQuery] = useState("");
  const search = iconQuery.trim().toLowerCase().replace(/\s+/g, "-");
  const matchingIcons = search ? icons.filter((name) => name.includes(search)) : popularIcons.filter((name) => icons.includes(name));

  return <div className='space-y-3'>
    <LibraryField label={searchLabel}><input type='search' value={iconQuery} onChange={(event) => setIconQuery(event.target.value)} placeholder='Search icons, e.g. planet or music' className={libraryControl} /></LibraryField>
    <p className='flex items-center gap-2 text-sm text-dr-text-muted'><ion-icon name={icon} className='text-xl text-dr-accent' aria-hidden='true' />Selected: {icon.replaceAll("-", " ")}</p>
    <div role='group' aria-label='Choose an icon' className='grid max-h-60 grid-cols-5 gap-2 overflow-y-auto sm:grid-cols-10'>
      {matchingIcons.map((name) => <button key={name} type='button' title={name.replaceAll("-", " ")} aria-label={name.replaceAll("-", " ")} aria-pressed={icon === name} onClick={() => onChange(name)} className={`flex h-11 items-center justify-center rounded-xl border text-xl ${icon === name ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-dr-border"}`}><ion-icon name={name} aria-hidden='true' /></button>)}
    </div>
    {!matchingIcons.length && <p role='status' className='text-sm text-dr-text-muted'>No icons found. Try another search.</p>}
  </div>;
}
