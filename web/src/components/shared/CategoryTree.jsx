/* eslint-disable react/prop-types */
import { useMemo, useState } from "react";
import { Checkbox, Input, PopupMenu, PopupMenuItem, PopupMenuDivider } from "@ds";

function hasSelectedDescendant(id, childrenByParent, selected, seen = new Set()) {
  if (seen.has(id)) return false;
  seen.add(id);
  return (childrenByParent.get(id) || []).some((child) => selected.has(child.id) || hasSelectedDescendant(child.id, childrenByParent, selected, seen));
}

function CategoryRow({ category, childrenByParent, selected, onToggle, onEdit, onDelete, onAdd, actionsInMenu = false, disabled, searching, ancestors = [] }) {
  const [expanded, setExpanded] = useState(() => hasSelectedDescendant(category.id, childrenByParent, selected));
  if (ancestors.includes(category.id)) return null;
  const children = childrenByParent.get(category.id) || [];
  const nextAncestors = [...ancestors, category.id];
  const content = <>
    <span aria-hidden='true' className='flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border-2' style={{ borderColor: category.color }}>
      <span className='h-1.5 w-1.5 rounded-full' style={{ backgroundColor: category.color }} />
    </span>
    <span className='min-w-0 flex-1 break-words'>
      <span className='block font-medium'>{category.name}</span>
      {onEdit && category.description && <span className='block text-xs text-dr-text-muted'>{category.description}</span>}
    </span>
  </>;

  return <li className='min-w-0'>
    <div className='flex w-full min-w-0 items-center gap-2 rounded-lg border bg-dr-surface px-3 py-2 text-sm text-dr-text' style={{ borderColor: category.color }}>
      {onToggle ? <Checkbox checked={selected.has(category.id)} onChange={() => onToggle(category.id)} disabled={disabled} className='min-w-0 flex-1' title={category.description}>{content}</Checkbox> : <div className='flex min-w-0 flex-1 items-center gap-2' title={category.description}>{content}</div>}
      {children.length > 0 && !searching && <button type='button' onClick={() => setExpanded((open) => !open)} aria-label={`${expanded ? "Collapse" : "Expand"} ${category.name} subcategories`} aria-expanded={expanded} className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light'><ion-icon name={expanded ? "chevron-down-outline" : "chevron-forward-outline"} className='text-xl' aria-hidden='true' /></button>}
      {actionsInMenu ? (
        <PopupMenu
          trigger={<button type='button' disabled={disabled} aria-label={`Actions for ${category.name}`} title='Actions' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text disabled:opacity-40'><ion-icon name='ellipsis-vertical' className='text-xl' aria-hidden='true' /></button>}
        >
          {onAdd && <PopupMenuItem icon={<ion-icon name='add-outline' className='text-xl' aria-hidden='true' />} onClick={() => onAdd(category)}>Add subcategory</PopupMenuItem>}
          {onEdit && <PopupMenuItem icon={<ion-icon name='create-outline' className='text-xl' aria-hidden='true' />} onClick={() => onEdit(category)}>Edit subject</PopupMenuItem>}
          {onDelete && <><PopupMenuDivider /><PopupMenuItem danger icon={<ion-icon name='trash-outline' className='text-xl' aria-hidden='true' />} onClick={() => onDelete(category)}>Delete subject</PopupMenuItem></>}
        </PopupMenu>
      ) : (
        <>
          {onEdit && <button type='button' disabled={disabled} onClick={() => onEdit(category)} aria-label={`Edit ${category.name}`} title='Edit subject' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light disabled:opacity-40'><ion-icon name='create-outline' aria-hidden='true' /></button>}
          {onDelete && <button type='button' disabled={disabled} onClick={() => onDelete(category)} aria-label={`Delete ${category.name}`} title='Delete subject' className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-dr-danger hover:bg-dr-danger/10 disabled:opacity-40'><ion-icon name='trash-outline' aria-hidden='true' /></button>}
        </>
      )}
    </div>
    {children.length > 0 && (expanded || searching) && <ul className='mt-2 space-y-2 pl-3'>
      {children.map((child) => <CategoryRow key={child.id} category={child} childrenByParent={childrenByParent} selected={selected} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} onAdd={onAdd} actionsInMenu={actionsInMenu} disabled={disabled} searching={searching} ancestors={nextAncestors} />)}
    </ul>}
  </li>;
}

export function CategoryTree({ categories, selectedIds = [], onToggle, onEdit, onDelete, onAdd, actionsInMenu = false, disabled = false, autoFocusSearch = false, stickySearch = false }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const childrenByParent = useMemo(() => {
    const result = new Map();
    const ids = new Set(categories.map((category) => category.id));
    const byId = new Map(categories.map((category) => [category.id, category]));
    const visible = new Set();
    if (search) categories.forEach((category) => {
      if (!category.name.toLocaleLowerCase().includes(search)) return;
      let current = category;
      while (current && !visible.has(current.id)) {
        visible.add(current.id);
        current = byId.get(current.parentId);
      }
    });
    categories.filter((category) => !search || visible.has(category.id)).forEach((category) => {
      const parent = ids.has(category.parentId) ? category.parentId : null;
      if (!result.has(parent)) result.set(parent, []);
      result.get(parent).push(category);
    });
    result.forEach((children) => children.sort((a, b) => a.name.localeCompare(b.name)));
    return result;
  }, [categories, search]);
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  const roots = childrenByParent.get(null) || [];
  return <div className='space-y-3'>
    <div className={stickySearch ? 'sticky top-0 z-10 bg-dr-surface pb-2' : undefined}><Input type='search' aria-label='Search subjects' placeholder='Search subjects' value={query} onChange={(event) => setQuery(event.target.value)} disabled={disabled} autoFocus={autoFocusSearch} className='text-sm' /></div>
    {roots.length ? <ul className='space-y-2'>
      {roots.map((category) => <CategoryRow key={category.id} category={category} childrenByParent={childrenByParent} selected={selected} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} onAdd={onAdd} actionsInMenu={actionsInMenu} disabled={disabled} searching={!!search} />)}
    </ul> : search && <p role='status' className='text-sm text-dr-text-muted'>No matching subjects.</p>}
  </div>;
}