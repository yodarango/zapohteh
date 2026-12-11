import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Loading } from "@ds";
import { ROUTE_LIBRARY_BOOKS } from "@constants";
import { GroupForm } from "../library/GroupForm";
import { libraryRequest } from "../library/libraryApi";

export function OrganizationLists() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState(null);

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      setData(await libraryRequest("", { signal }));
    } catch (err) {
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return <section aria-label='Book lists' className='space-y-4'>
    <header className='flex flex-wrap items-center justify-between gap-4'>
      <p className='max-w-xl text-sm text-dr-text-muted'>Organize books into lists such as Favorites or To Buy.</p>
      <Button primary type='button' disabled={!data || loading} onClick={() => setEditor({})}>New list</Button>
    </header>
    {error && <p role='alert' className='rounded-xl bg-dr-danger/10 p-3 text-sm text-dr-danger'>{error} <button type='button' onClick={() => load()} className='underline'>Retry</button></p>}
    {loading && <div role='status' aria-label='Loading lists' className='flex justify-center py-12'><Loading size={40} /></div>}
    {!loading && data && <>
      {data.lists.length ? <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'>
        {[...data.lists].sort((a, b) => a.name.localeCompare(b.name)).map((list) => <article key={list.id} className='rounded-2xl border border-dr-border bg-dr-surface p-4'>
          <div className='flex items-start gap-3'>
            <ion-icon name={list.icon} className='mt-0.5 shrink-0 text-xl text-dr-accent' aria-hidden='true' />
            <div className='min-w-0 flex-1'>
              <h2 className='break-words font-semibold text-dr-text'>{list.name}</h2>
              {list.description && <p className='mt-2 whitespace-pre-wrap break-words text-sm text-dr-text-muted'>{list.description}</p>}
            </div>
          </div>
          <footer className='mt-4 flex justify-end gap-3 text-sm text-dr-accent'>
            <Link to={`${ROUTE_LIBRARY_BOOKS}?list=${encodeURIComponent(list.id)}`}>View books</Link>
            <button type='button' onClick={() => setEditor({ item: list })} aria-label={`Edit ${list.name}`}>Edit</button>
          </footer>
        </article>)}
      </div> : <p className='py-12 text-center text-dr-text-muted'>No lists yet. Create one above.</p>}
    </>}
    {editor && data && <GroupForm kind='lists' group={editor.item} categories={data.categories} icons={data.icons} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); load(); }} />}
  </section>;
}