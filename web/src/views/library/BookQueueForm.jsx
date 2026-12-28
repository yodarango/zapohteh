import { useEffect, useRef, useState } from "react";
import { Button, FileInput, Switch, SwitchInfo, TextArea } from "@ds";
import { API_BASE } from "@constants";
import { ContentTabs } from "@views/ContentFilters";
import { authHeaders } from "@utils";
import { BookForm } from "./BookForm";
import { libraryRequest } from "./libraryApi";
import { prepareBookCover } from "./prepareBookCover";

/* eslint-disable react/prop-types */
export function BookQueueForm({ onQueued }) {
  const [mode, setMode] = useState("cover");
  const [references, setReferences] = useState("");
  const [autoSubjects, setAutoSubjects] = useState(true);
  const [autoChapters, setAutoChapters] = useState(true);
  const [artistic, setArtistic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [library, setLibrary] = useState(null);
  // Keep keys across ambiguous network failures so resubmission is idempotent.
  const pending = useRef(new Map());
  useEffect(() => {
    if (mode !== "manual" || library) return;
    const controller = new AbortController();
    libraryRequest("", { signal: controller.signal })
      .then(setLibrary)
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message);
      });
    return () => controller.abort();
  }, [mode, library]);

  const add = async (sources) => {
    if (busy || !sources.length) return;
    if (
      mode === "cover" &&
      sources.some(
        (file) =>
          !["image/jpeg", "image/png"].includes(file.type) || !file.size,
      )
    ) {
      setError(
        "Choose nonempty JPEG or PNG photos. Export HEIC photos as JPEG first.",
      );
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    let added = 0;
    const failures = [];
    try {
      for (let index = 0; index < sources.length; index++) {
        const source = sources[index];
        const signature = JSON.stringify([
          mode,
          typeof source === "string"
            ? source
            : [source.name, source.size, source.lastModified],
          index,
          autoSubjects,
          autoChapters,
          artistic,
        ]);
        const requestKey =
          pending.current.get(signature) || crypto.randomUUID();
        pending.current.set(signature, requestKey);
        try {
          let body;
          if (typeof source === "string")
            body = JSON.stringify({
              reference: source,
              requestKey,
              autoSubjects,
              autoChapters,
              artistic: false,
            });
          else {
            const prepared = await prepareBookCover(source);
            body = new FormData();
            body.append("file", prepared);
            body.append("requestKey", requestKey);
            body.append("autoSubjects", String(autoSubjects));
            body.append("autoChapters", String(autoChapters));
            body.append("artistic", String(artistic));
          }
          const response = await fetch(`${API_BASE}/creation-jobs/books`, {
            method: "POST",
            headers: authHeaders(
              body instanceof FormData ? null : "application/json",
            ),
            body,
          });
          const result = await response.json();
          if (!response.ok || !result.success)
            throw new Error(result.errors || "Could not queue book");
          added++;
        } catch (err) {
          failures.push(err.message || "Could not queue book");
        }
      }
      if (failures.length) {
        setError(
          `${added} ${added === 1 ? "book" : "books"} added, ${failures.length} failed. ${failures[0]}. Retry to avoid duplicates.`,
        );
      } else {
        pending.current.clear();
        if (mode === "reference") setReferences("");
        setMessage(
          `${added} ${added === 1 ? "book" : "books"} added to the queue. You can leave this page.`,
        );
      }
    } catch (err) {
      setError(
        `${added ? `${added} already accepted. ` : ""}${err.message || "Connection failed"}. Retry the same selection to avoid duplicate jobs.`,
      );
    } finally {
      onQueued();
      setBusy(false);
    }
  };

  return (
    <section className='space-y-4'>
      <div className='flex flex-col gap-2'>
        <ContentTabs
          label='Book source'
          value={mode}
          disabled={busy}
          onChange={(value) => {
            setMode(value);
            setError("");
            setMessage("");
          }}
          options={[
            { value: "cover", label: "AI from cover", icon: "camera-outline" },
            {
              value: "reference",
              label: "From reference",
              icon: "document-text-outline",
            },
            { value: "manual", label: "Manual entry", icon: "create-outline" },
          ]}
        />
      </div>
      {mode === "manual" ? (
        library ? (
          <BookForm
            inline
            queueManual
            categories={library.categories}
            lists={library.lists}
            shelves={library.shelves || []}
            onClose={() => setMode("cover")}
            onSaved={onQueued}
            onQueued={() => {
              onQueued();
              setMode("cover");
            }}
          />
        ) : (
          <p className='text-sm text-dr-text-muted'>
            {error || "Loading book form…"}
          </p>
        )
      ) : (
        <>
          <div className='flex items-center gap-3 text-sm'>
            <SwitchInfo title='Chapters' label='About automatic chapters' description='Automatically generate chapter summaries with AI. The title, author and edition details are sent to the configured AI provider for research.'>
              <Switch
                id='queue-book-chapters'
                size='small'
                checked={autoChapters}
                disabled={busy}
                onChange={setAutoChapters}
              />
            </SwitchInfo>
            <label htmlFor='queue-book-chapters'>
              Automatically generate chapter summaries with AI
            </label>
          </div>
          <div className='flex items-center gap-3 text-sm'>
            <SwitchInfo title='Subjects' label='About automatic subjects' description='Automatically select subjects with AI after the book is saved.'>
              <Switch
                id='queue-book-subjects'
                size='small'
                checked={autoSubjects}
                disabled={busy}
                onChange={setAutoSubjects}
              />
            </SwitchInfo>
            <label htmlFor='queue-book-subjects'>
              Automatically select subjects with AI
            </label>
          </div>
          {mode === "cover" && (
            <div className='flex items-center gap-3 text-sm'>
              <SwitchInfo title='Artistic' label='About artistic AI covers' description='Allow artistic AI covers that adapt classical nudity or reinterpret artwork that cannot be copied.'>
                <Switch
                  id='queue-book-artistic'
                  size='small'
                  checked={artistic}
                  disabled={busy}
                  onChange={setArtistic}
                />
              </SwitchInfo>
              <label htmlFor='queue-book-artistic'>
                Allow artistic AI covers (adapt classical nudity or
                reinterpret artwork that cannot be copied).
              </label>
            </div>
          )}

          {mode === "cover" ? (
            <div className='space-y-3 rounded-xl border border-dashed border-dr-border p-4'>
              <FileInput
                id='queue-book-cover-upload'
                accept='image/jpeg,image/png'
                multiple
                label='Choose or drop one or more cover photos'
                disabled={busy}
                onDrop={(files) => add(files)}
                onChange={(event) => {
                  add(Array.from(event.target.files));
                  event.target.value = "";
                }}
              />
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                add(
                  references
                    .split(/\r\n|\n|\r/)
                    .map((line) => line.trim())
                    .filter(Boolean),
                );
              }}
              className='space-y-3 rounded-xl border border-dashed border-dr-border p-4'
            >
              <label
                htmlFor='queue-book-references'
                className='text-sm font-semibold'
              >
                Book references, one per line
              </label>
              <TextArea
                id='queue-book-references'
                required
                minRows={4}
                maxCharacters={10000}
                value={references}
                onChange={(event) => setReferences(event.target.value)}
              />
              <p className='text-xs text-dr-text-muted'>
                A likely web cover is retrieved and reconstructed. Editions and
                generated covers may be inaccurate.
              </p>
              <Button
                secondary
                type='submit'
                disabled={busy || !references.trim()}
              >
                Add references to queue
              </Button>
            </form>
          )}
          {busy && (
            <p role='status' className='text-sm text-dr-text-muted'>
              Preparing photos, uploading and adding jobs; keep this page open
              until confirmed.
            </p>
          )}
          {message && (
            <p role='status' className='text-sm text-dr-success'>
              {message}
            </p>
          )}
          {error && (
            <p role='alert' className='text-sm text-dr-danger'>
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
