import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ROUTE_LIBRARY, bookPath } from "@constants";
import { libraryRequest } from "./libraryApi";
import { useBookPageEditor } from "./BookPageEditor";
import { ReadingMode } from "./ReadingMode";

export function BookReadingView() {
  const { bookName = "" } = useParams();
  const id = /^([1-9]\d*)-/.exec(bookName)?.[1];
  const navigate = useNavigate();
  const [book, setBook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    libraryRequest(`/books/${id}`, { signal: controller.signal })
      .then((result) => setBook(result.book))
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);

  const editor = useBookPageEditor(book, () => {});

  const handlePage = (page) => {
    if (!book) return;
    if (!Number.isInteger(page) || page < 0) return;
    const total = book.totalPages > 0 ? book.totalPages : 800;
    const next = Math.max(0, Math.min(total, page));
    editor.change(
      { currentPage: next, ...(book.totalPages > 0 ? {} : { totalPages: total }) },
      false,
      2000,
    );
  };

  const goBack = () => {
    if (book) navigate(bookPath(book), { replace: true });
    else navigate(ROUTE_LIBRARY, { replace: true });
  };

  if (loading) {
    return <p role='status' className='p-6 text-center text-dr-text-muted'>Loading book…</p>;
  }
  if (error) {
    return (
      <div role='alert' className='p-6 text-dr-danger'>
        {error}
        <button type='button' onClick={() => navigate(-1)} className='ml-2 underline'>Back</button>
      </div>
    );
  }
  if (!book) {
    return (
      <div className='p-6'>
        <p>Book not found in your library.</p>
        <button type='button' onClick={() => navigate(ROUTE_LIBRARY)} className='mt-2 text-dr-accent underline'>Back to My Library</button>
      </div>
    );
  }

  return <ReadingMode book={book} onPageChange={handlePage} onClose={goBack} />;
}
