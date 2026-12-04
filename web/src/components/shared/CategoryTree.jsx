/* eslint-disable react/prop-types */
import { useMemo, useState } from "react";

function hasSelectedDescendant(id, childrenByParent, selected, seen = new Set()) {
  if (seen.has(id)) return false;
  seen.add(id);
  return (childrenByParent.get(id) || []).some((child) => selected.has(child.id) || hasSelectedDescendant(child.id, childrenByParent, selected, seen));
}

function CategoryRow({ category, childrenByParent, selected, onToggle, onEdit, onDelete, disabled, ancestors = [] }) {
  const [expanded, setExpanded] = useState(() => hasSelectedDescendant(category.id, childrenByParent, selected));
  if (ancestors.includes(category.id)) return null;
  const children = childrenByParent.get(category.id) || [];
  const nextAncestors = [...ancestors, category.id];
  const Label = onToggle ? "label" : "div";

  return <li className='min-w-0'>
    <div className='flex w-full min-w-0 items-center gap-2 rounded-lg border bg-dr-surface px-3 py-2 text-sm text-dr-text' style={{ borderColor: category.color }}>
      <Label className={`flex min-w-0 flex-1 items-center gap-2 ${onToggle && !disabled ? "cursor-pointer" : ""}`} title={category.description}>
        {onToggle && <input type='checkbox' checked={selected.has(category.id)} onChange={() => onToggle(category.id)} disabled={disabled} className='shrink-0 accent-dr-accent' />}
        <span aria-hidden='true' className='flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border-2' style={{ borderColor: category.color }}>
          <span className='h-1.5 w-1.5 rounded-full' style={{ backgroundColor: category.color }} />
        </span>
        <span className='min-w-0 flex-1 break-words'>
          <span className='block font-medium'>{category.name}</span>
          {onEdit && category.description && <span className='block text-xs text-dr-text-muted'>{category.description}</span>}
        </span>
      </Label>
      {onEdit && <button type='button' disabled={disabled} onClick={() => onEdit(category)} aria-label={`Edit ${category.name}`} title='Edit subject' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light disabled:opacity-40'><ion-icon name='create-outline' aria-hidden='true' /></button>}
      {onDelete && <button type='button' disabled={disabled} onClick={() => onDelete(category)} aria-label={`Delete ${category.name}`} title='Delete subject' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-danger hover:bg-dr-danger/10 disabled:opacity-40'><ion-icon name='trash-outline' aria-hidden='true' /></button>}
      {children.length > 0 && <button type='button' onClick={() => setExpanded((open) => !open)} aria-label={`${expanded ? "Collapse" : "Expand"} ${category.name} subcategories`} aria-expanded={expanded} className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light'><ion-icon name={expanded ? "chevron-down-outline" : "chevron-forward-outline"} aria-hidden='true' /></button>}
    </div>
    {children.length > 0 && expanded && <ul className='mt-2 space-y-2 pl-3'>
      {children.map((child) => <CategoryRow key={child.id} category={child} childrenByParent={childrenByParent} selected={selected} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} disabled={disabled} ancestors={nextAncestors} />)}
    </ul>}
  </li>;
}

export function CategoryTree({ categories, selectedIds = [], onToggle, onEdit, onDelete, disabled = false }) {
  const childrenByParent = useMemo(() => {
    const result = new Map();
    const ids = new Set(categories.map((category) => category.id));
    categories.forEach((category) => {
      const parent = ids.has(category.parentId) ? category.parentId : null;
      if (!result.has(parent)) result.set(parent, []);
      result.get(parent).push(category);
    });
    result.forEach((children) => children.sort((a, b) => a.name.localeCompare(b.name)));
    return result;
  }, [categories]);
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  return <ul className='space-y-2'>
    {(childrenByParent.get(null) || []).map((category) => <CategoryRow key={category.id} category={category} childrenByParent={childrenByParent} selected={selected} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} disabled={disabled} />)}
  </ul>;
}