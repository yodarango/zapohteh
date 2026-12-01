import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ROUTE_CREATE } from "@constants";
import { Button, Select } from "@ds";
import { ContentRating, CompletionButton } from "@components/shared";
import { BookForm } from "./BookForm";
import { GroupForm } from "./GroupForm";
import { LibraryDialog, libraryControl } from "./LibraryDialog";
import { LibraryImage } from "./LibraryImage";
import { categoryPath, descendantIds, libraryRequest } from "./libraryApi";

const empty = { books: [], categories: [], lists: [], icons: [] };

export function LibraryView() {
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [list, setList] = useState("");
  const [location, setLocation] = useState("");
  const [sort, setSort] = useState("recent");
  const [tab, setTab] = useState("books");
  const [editor, setEditor] = useState(null);
  const [detail, setDetail] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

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

  const saved = () => {
    setEditor(null);
    setNotice("Saved to My Library.");
    load();
  };
  const selectedCategory = data.categories.find(
    (item) => String(item.id) === category,
  );
  const selectedList = data.lists.find((item) => String(item.id) === list);
  const locations = [
    ...new Set(data.books.map((book) => book.location).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const filtered = useMemo(() => {
    const descendants = category
      ? descendantIds(category, data.categories)
      : null;
    const search = query.trim().toLocaleLowerCase();
    return data.books
      .filter(
        (book) =>
          (!search ||
            [
              book.title,
              book.author,
              book.description,
              book.isbn,
              book.location,
            ].some((value) => value.toLocaleLowerCase().includes(search))) &&
          (!descendants ||
            book.categoryIds.some((id) => descendants.has(id))) &&
          (!list || book.listIds.includes(Number(list))) &&
          (!location ||
            (location === "__none__"
              ? !book.location
              : book.location === location)),
      )
      .sort((a, b) =>
        sort === "title"
          ? a.title.localeCompare(b.title)
          : sort === "author"
            ? a.author.localeCompare(b.author)
            : b.id - a.id,
      );
  }, [data, query, category, list, location, sort]);

  const remove = async () => {
    if (busy || !deleting) return;
    setBusy(true);
    setDeleteError("");
    try {
      await libraryRequest(
        deleting.kind === "books"
          ? `/books/${deleting.item.id}`
          : `/groups/${deleting.kind}/${deleting.item.id}`,
        { method: "DELETE" },
      );
      if (deleting.kind === "lists" && list === String(deleting.item.id))
        setList("");
      setDeleting(null);
      setNotice("Deleted. Books are preserved when a list is removed.");
      load();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const askDelete = (kind, item) => {
    setDeleteError("");
    setDeleting({ kind, item });
  };
  const editBook = (book) => {
    setDetail(null);
    setEditor({ kind: "books", item: book });
  };

  return (
    <div className='space-y-6'>
      <header className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <div className='flex items-center gap-2'>
            <h1 className='text-3xl font-bold text-dr-text'>My Library</h1>
            <Link
              to={`${ROUTE_CREATE}?type=books`}
              aria-label='Add book'
              title='Add book'
              className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-accent hover:bg-dr-accent-light'
            >
              <ion-icon
                name='add-outline'
                className='text-2xl'
                aria-hidden='true'
              />
            </Link>
          </div>
          <p className='mt-2 text-sm text-dr-text-muted'>
            {data.books.length} {data.books.length === 1 ? "book" : "books"}{" "}
            cataloged · A place for every book, and every book in its place.
          </p>
        </div>
      </header>
      <div className='flex flex-wrap gap-2 border-b border-dr-border pb-3'>
        {[
          { id: "books", label: "Books", icon: "book-outline" },
          { id: "lists", label: "Lists", icon: "list-outline" },
        ].map((item) => (
          <button
            key={item.id}
            type='button'
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${tab === item.id ? "bg-dr-accent-light text-dr-accent" : "text-dr-text-muted hover:bg-dr-surface-light"}`}
          >
            <ion-icon name={item.icon} aria-hidden='true' />
            {item.label}
          </button>
        ))}
      </div>
      {error && (
        <div
          role='alert'
          className='rounded-xl bg-dr-danger/10 p-4 text-sm text-dr-danger'
        >
          {error}
          <button
            type='button'
            onClick={() => load()}
            className='ml-3 underline'
          >
            Retry
          </button>
        </div>
      )}
      {notice && (
        <p
          role='status'
          className='flex items-center justify-between gap-3 rounded-xl bg-dr-accent-light p-3 text-sm'
        >
          {notice}
          <button
            type='button'
            aria-label='Dismiss notice'
            onClick={() => setNotice("")}
          >
            <ion-icon name='close-outline' aria-hidden='true' />
          </button>
        </p>
      )}
      {loading ? (
        <p role='status' className='py-12 text-center text-dr-text-muted'>
          Loading your library…
        </p>
      ) : tab === "books" ? (
        <div>
          <section className='min-w-0 space-y-4'>
            <div className='flex flex-wrap gap-3'>
              <input
                type='search'
                aria-label='Search books'
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder='Search title, author, ISBN, description…'
                className={`${libraryControl} min-w-48 flex-1`}
              />
              <Select
                aria-label='Filter by subjects'
                placeholder='Subjects'
                value={category}
                onChange={setCategory}
                options={[
                  { value: "", label: "All subjects" },
                  ...data.categories.map((item) => ({
                    value: String(item.id),
                    label: categoryPath(item, data.categories),
                    color: item.color,
                  })),
                ]}
                className='sm:w-48'
              />
              <Select
                aria-label='Filter by lists'
                placeholder='Lists'
                value={list}
                onChange={setList}
                options={[
                  { value: "", label: "All lists" },
                  ...data.lists.map((item) => ({
                    value: String(item.id),
                    label: item.name,
                  })),
                ]}
                className='sm:w-48'
              />
              <select
                aria-label='Filter by physical location'
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                className={`${libraryControl} sm:w-48`}
              >
                <option value=''>All locations</option>
                <option value='__none__'>No location</option>
                {locations.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <select
                aria-label='Sort books'
                value={sort}
                onChange={(event) => setSort(event.target.value)}
                className={`${libraryControl} sm:w-40`}
              >
                <option value='recent'>Recently added</option>
                <option value='title'>Title A–Z</option>
                <option value='author'>Author A–Z</option>
              </select>
            </div>
            {(selectedCategory || selectedList) && (
              <div className='rounded-xl border border-dr-border bg-dr-surface p-3 text-sm'>
                {selectedCategory && (
                  <div className='mb-1'>
                    <span className='font-semibold'>
                      {categoryPath(selectedCategory, data.categories)}
                    </span>
                    <span className='ml-2 text-xs text-dr-text-muted'>
                      (includes subsubjects)
                    </span>
                    {selectedCategory.description && (
                      <p className='mt-1 whitespace-pre-wrap text-dr-text-muted'>
                        {selectedCategory.description}
                      </p>
                    )}
                  </div>
                )}
                {selectedList && (
                  <div>
                    <span className='font-semibold'>{selectedList.name}</span>
                    {selectedList.description && (
                      <p className='mt-1 whitespace-pre-wrap text-dr-text-muted'>
                        {selectedList.description}
                      </p>
                    )}
                  </div>
                )}
                <button
                  type='button'
                  onClick={() => {
                    setCategory("");
                    setList("");
                  }}
                  className='mt-2 text-dr-accent'
                >
                  Clear collection filters
                </button>
              </div>
            )}
            <p className='text-xs text-dr-text-muted'>
              {filtered.length} {filtered.length === 1 ? "book" : "books"} shown
            </p>
            <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3'>
              {filtered.map((book) => (
                <article
                  key={book.id}
                  className='relative flex flex-col overflow-hidden rounded-2xl border border-dr-border bg-dr-surface p-4'
                >
                  <CompletionButton
                    kind='book'
                    id={book.id}
                    className='absolute right-6 top-6 z-10'
                  />
                  <button
                    type='button'
                    onClick={() => setDetail(book)}
                    className='min-w-0 text-left'
                  >
                    <LibraryImage
                      id={book.coverImageId}
                      alt={`Cover of ${book.title}`}
                      className='mb-4 h-60 w-full rounded-xl bg-dr-bg p-2'
                    />
                    <h2 className='break-words font-bold text-dr-text'>
                      {book.title}
                    </h2>
                    <p className='mt-1 break-words text-sm text-dr-text-muted'>
                      {book.author}
                    </p>
                  </button>
                  <div className='mt-3'>
                    <ContentRating
                      contentType='book'
                      contentId={book.id}
                      label={`Your rating for ${book.title}`}
                    />
                  </div>
                  {book.location && (
                    <p className='mt-3 flex items-start gap-1.5 text-xs text-dr-text-muted'>
                      <ion-icon
                        name='location-outline'
                        className='mt-0.5 shrink-0'
                        aria-hidden='true'
                      />
                      {book.location}
                    </p>
                  )}
                  <div className='mt-3 flex flex-wrap gap-1.5'>
                    {book.categoryIds.map((id) => {
                      const item = data.categories.find(
                        (value) => value.id === id,
                      );
                      return (
                        item && (
                          <button
                            key={id}
                            type='button'
                            title={categoryPath(item, data.categories)}
                            onClick={() => setCategory(String(id))}
                            className='flex items-center gap-1.5 rounded-full border border-dr-border px-2 py-1 text-xs'
                          >
                            <span
                              className='h-2 w-2 rounded-full'
                              style={{ backgroundColor: item.color }}
                            />
                            {item.name}
                          </button>
                        )
                      );
                    })}
                  </div>
                  <footer className='mt-auto flex justify-end gap-2 pt-4'>
                    <button
                      type='button'
                      onClick={() => editBook(book)}
                      className='rounded-lg px-3 py-1.5 text-sm text-dr-accent hover:bg-dr-accent-light'
                    >
                      Edit
                    </button>
                    <button
                      type='button'
                      aria-label={`Delete ${book.title}`}
                      onClick={() => askDelete("books", book)}
                      className='rounded-lg p-2 text-dr-text-muted hover:text-dr-danger'
                    >
                      <ion-icon name='trash-outline' aria-hidden='true' />
                    </button>
                  </footer>
                </article>
              ))}
            </div>
            {!filtered.length && (
              <div className='rounded-2xl border border-dashed border-dr-border px-6 py-16 text-center'>
                <ion-icon
                  name='book-outline'
                  className='text-4xl text-dr-accent'
                  aria-hidden='true'
                />
                <h2 className='mt-4 text-lg font-semibold'>
                  {data.books.length
                    ? "No matching books"
                    : "Your shelves start here"}
                </h2>
                <p className='mx-auto mt-2 max-w-md text-sm text-dr-text-muted'>
                  {data.books.length
                    ? "Try another search or clear your filters."
                    : "Add a book manually or photograph its cover. Organize your physical library with locations, nested subjects, and personal lists."}
                </p>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className='space-y-4'>
          <header className='flex items-center justify-between gap-4'>
            <p className='max-w-xl text-sm text-dr-text-muted'>
              Create flexible, icon-based lists such as Favorites or To Buy. A
              book can belong to any number of lists.
            </p>
            <Button
              secondary
              type='button'
              onClick={() => setEditor({ kind: "lists" })}
            >
              New list
            </Button>
          </header>
          <div className='grid gap-4 md:grid-cols-2'>
            {[...data.lists]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((item) => (
                <article
                  key={item.id}
                  className='rounded-2xl border border-dr-border bg-dr-surface p-5'
                >
                  <div className='flex items-start gap-3'>
                    <ion-icon
                      name={item.icon}
                      className='mt-0.5 shrink-0 text-xl text-dr-accent'
                      aria-hidden='true'
                    />
                    <div className='min-w-0 flex-1'>
                      <h2 className='break-words font-semibold'>{item.name}</h2>
                      <p className='mt-2 whitespace-pre-wrap break-words text-sm text-dr-text-muted'>
                        {item.description || "No description yet."}
                      </p>
                    </div>
                  </div>
                  <footer className='mt-4 flex flex-wrap justify-end gap-2'>
                    <button
                      type='button'
                      onClick={() => {
                        setList(String(item.id));
                        setCategory("");
                        setTab("books");
                      }}
                      className='rounded-lg px-3 py-2 text-sm text-dr-accent'
                    >
                      View books
                    </button>
                    <button
                      type='button'
                      onClick={() => setEditor({ kind: "lists", item })}
                      className='rounded-lg px-3 py-2 text-sm text-dr-accent'
                    >
                      Edit
                    </button>
                    <button
                      type='button'
                      aria-label={`Delete ${item.name}`}
                      onClick={() => askDelete("lists", item)}
                      className='rounded-lg p-2 text-dr-text-muted hover:text-dr-danger'
                    >
                      <ion-icon name='trash-outline' aria-hidden='true' />
                    </button>
                  </footer>
                </article>
              ))}
          </div>
          {!data.lists.length && (
            <p className='rounded-2xl border border-dashed border-dr-border py-16 text-center text-dr-text-muted'>
              No lists yet. Create your first one above.
            </p>
          )}
        </section>
      )}

      {editor?.kind === "books" && (
        <BookForm
          book={editor.item}
          categories={data.categories}
          lists={data.lists}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {editor && editor.kind !== "books" && (
        <GroupForm
          kind={editor.kind}
          group={editor.item}
          categories={data.categories}
          icons={data.icons}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}
      {detail && (
        <LibraryDialog title={detail.title} onClose={() => setDetail(null)}>
          <div className='grid gap-6 sm:grid-cols-[12rem_1fr]'>
            <div>
              <LibraryImage
                id={detail.coverImageId}
                alt={`Cover of ${detail.title}`}
                className='h-72 w-full rounded-xl bg-dr-bg'
              />
              {detail.coverKind && (
                <p className='mt-2 text-xs text-dr-text-muted'>
                  {detail.coverKind === "photo"
                    ? "Uploaded photograph / thumbnail"
                    : detail.coverKind === "artistic"
                      ? "Original AI artwork, not an authentic historical cover"
                      : "AI-reconstructed cover; may differ from original"}
                </p>
              )}
              {detail.originalImageId &&
                detail.originalImageId !== detail.coverImageId && (
                  <div className='mt-4'>
                    <p className='mb-2 text-xs font-semibold'>Original photo</p>
                    <LibraryImage
                      id={detail.originalImageId}
                      className='h-40 w-full rounded-lg bg-dr-bg'
                    />
                  </div>
                )}
            </div>
            <div className='min-w-0 space-y-4'>
              <p className='text-lg font-semibold'>{detail.author}</p>
              <p className='whitespace-pre-wrap break-words text-sm text-dr-text-muted'>
                {detail.description || "No description."}
              </p>
              <dl className='space-y-2 text-sm'>
                {[
                  ["ISBN", detail.isbn || "Not recorded"],
                  [
                    "Publication date",
                    detail.publicationDate || "Not recorded",
                  ],
                  ["Location", detail.location || "Not assigned"],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className='font-semibold'>{label}</dt>
                    <dd className='break-words text-dr-text-muted'>{value}</dd>
                  </div>
                ))}
              </dl>
              <ContentRating
                contentType='book'
                contentId={detail.id}
                label={`Your rating for ${detail.title}`}
              />
              <div>
                <h3 className='text-sm font-semibold'>Subjects</h3>
                {detail.categoryIds.map((id) => {
                  const item = data.categories.find((value) => value.id === id);
                  return (
                    item && (
                      <p
                        key={id}
                        className='mt-1 flex items-start gap-2 text-sm'
                      >
                        <span
                          className='mt-1.5 h-2 w-2 shrink-0 rounded-full'
                          style={{ backgroundColor: item.color }}
                        />
                        {categoryPath(item, data.categories)}
                      </p>
                    )
                  );
                })}
                {!detail.categoryIds.length && (
                  <p className='text-sm text-dr-text-muted'>None</p>
                )}
              </div>
              <div>
                <h3 className='text-sm font-semibold'>Lists</h3>
                {detail.listIds.map((id) => {
                  const item = data.lists.find((value) => value.id === id);
                  return (
                    item && (
                      <p
                        key={id}
                        className='mt-1 flex items-center gap-2 text-sm'
                      >
                        <ion-icon name={item.icon} aria-hidden='true' />
                        {item.name}
                      </p>
                    )
                  );
                })}
                {!detail.listIds.length && (
                  <p className='text-sm text-dr-text-muted'>None</p>
                )}
              </div>
            </div>
          </div>
          <footer className='mt-6 flex justify-end'>
            <Button primary type='button' onClick={() => editBook(detail)}>
              Edit book
            </Button>
          </footer>
        </LibraryDialog>
      )}
      {deleting && (
        <LibraryDialog
          title={`Delete ${deleting.kind === "books" ? "book" : "list"}?`}
          busy={busy}
          onClose={() => setDeleting(null)}
        >
          <p className='text-sm'>
            Delete “{deleting.item.title || deleting.item.name}”?{" "}
            {deleting.kind === "books"
              ? "This removes the catalog record, not your physical book."
              : "Books will remain in your library."}
          </p>
          {deleteError && (
            <p role='alert' className='mt-4 text-sm text-dr-danger'>
              {deleteError}
            </p>
          )}
          <footer className='mt-6 flex justify-end gap-3'>
            <Button
              secondary
              type='button'
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button danger type='button' disabled={busy} onClick={remove}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </footer>
        </LibraryDialog>
      )}
    </div>
  );
}
