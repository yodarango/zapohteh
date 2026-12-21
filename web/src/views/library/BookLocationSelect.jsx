/* eslint-disable react/prop-types */
import { Select } from "@ds";

// Books point at a fixed shelf and optional shelf section; the value encodes both.
export function BookLocationSelect({ shelves = [], shelfId, shelfSectionId, onChange, disabled = false, legacyLocation = "", ariaLabel = "Physical location" }) {
  const options = [{ value: "", label: "No shelf (unassigned)" }];
  for (const shelf of shelves) {
    options.push({ value: String(shelf.id), label: shelf.name, icon: shelf.icon });
    for (const section of shelf.sections || []) {
      options.push({ value: `${shelf.id}:${section.id}`, label: `${shelf.name} · ${section.name}` });
    }
  }
  const shelf = shelves.find((item) => item.id === shelfId);
  const sectionKnown = shelf && shelfSectionId && (shelf.sections || []).some((section) => section.id === shelfSectionId);
  const value = shelf ? (sectionKnown ? `${shelfId}:${shelfSectionId}` : String(shelfId)) : "";
  const select = (raw) => {
    if (!raw) {
      onChange({ shelfId: null, shelfSectionId: null });
      return;
    }
    const [shelfPart, sectionPart] = String(raw).split(":");
    onChange({ shelfId: Number(shelfPart), shelfSectionId: sectionPart ? Number(sectionPart) : null });
  };

  return <div className='space-y-1.5'>
    <Select
      aria-label={ariaLabel}
      value={value}
      onChange={select}
      options={options}
      placeholder='No shelf (unassigned)'
      disabled={disabled}
      className='w-full'
    />
    {!shelves.length && <p className='text-xs text-dr-text-muted'>Create shelves in My Library → Shelves to assign a fixed location.</p>}
    {!value && legacyLocation && <p className='text-xs text-dr-text-muted'>Previous free-text location: {legacyLocation}</p>}
  </div>;
}
