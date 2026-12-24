import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { API_BASE, ROUTE_AUDIBLES, getLayerZIndex } from "@constants";
import { authHeaders } from "@utils";
import { notifyLinkedCompletion } from "@components/shared/linkedStatus";
import { NotesPanel } from "./NotesPanel";

const formatTime = (value) => {
  const seconds = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
};

const assetUrl = (path) => path?.startsWith("/data/") ? `${API_BASE.replace(/\/api\/?$/, "")}${path}` : path;
const iconButton = "flex h-12 w-12 items-center justify-center rounded-full text-2xl transition hover:bg-dr-accent-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent disabled:opacity-40";

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, headers: authHeaders() });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error || result.errors || "Something went wrong.");
  return result.data;
}

export const AudioPlayerView = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const audio = useRef(null);
  const bookmarkDialog = useRef(null);
  const savedAt = useRef(0);
  const progressQueue = useRef(Promise.resolve());
  const completionPending = useRef(false);
  const [player, setPlayer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [completionError, setCompletionError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesDialog = useRef(null);
  const [privateAudio, setPrivateAudio] = useState(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [deletingAudible, setDeletingAudible] = useState(false);
  const topicQuery = `audibleId=${encodeURIComponent(id)}`;

  useEffect(() => {
    if (!bookmarksOpen) return;
    const dialog = bookmarkDialog.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [bookmarksOpen]);

  useEffect(() => {
    if (!notesOpen) return;
    const dialog = notesDialog.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [notesOpen]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPlayer(null);
    setError("");
    request(`${API_BASE}/audio-player?${topicQuery}`, { signal: controller.signal })
      .then((data) => { setPlayer(data); setPosition(data.position || 0); })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [topicQuery]);

  useEffect(() => {
    if (!player?.audioUrl || !player.audioKey) return undefined;
    const controller = new AbortController();
    let url;
    setPrivateAudio(null);
    setAudioLoading(true);
    fetch(`${API_BASE}${player.audioUrl}?v=${encodeURIComponent(player.audioKey)}`, { headers: authHeaders(null), signal: controller.signal })
      .then((response) => {
        if (response.status === 409) throw new Error("The recording changed. Reload the player.");
        if (!response.ok) throw new Error("Could not load audio.");
        return response.blob();
      })
      .then((blob) => { if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setPrivateAudio({ id, key: player.audioKey, url }); } })
      .catch((err) => { if (err.name !== "AbortError") setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setAudioLoading(false); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, player?.audioUrl, player?.audioKey]);

  const saveProgress = useCallback((seconds, keepalive = false) => {
    if (!player?.audioKey || !Number.isFinite(seconds)) return;
    const body = JSON.stringify({ audioKey: player.audioKey, position: Math.max(0, seconds) });
    // Serialize writes so an older, slower request cannot overwrite a newer position.
    progressQueue.current = progressQueue.current.catch(() => {}).then(() =>
      request(`${API_BASE}/audio-progress?${topicQuery}`, { method: "PUT", body, keepalive })
    ).catch((err) => setNotice(`Listening progress could not be saved: ${err.message}`));
  }, [player?.audioKey, topicQuery]);

  const completeAudible = async () => {
    if (completionPending.current) return;
    completionPending.current = true;
    setCompletionError("");
    try {
      const result = await request(`${API_BASE}/completion/audible/${encodeURIComponent(id)}`, { method: "PUT", keepalive: true });
      const source = { ...result, kind: "audible" };
      if (result.targets?.length) notifyLinkedCompletion(result.targets, result.completed, source);
      else window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail: source }));
    } catch (err) {
      setCompletionError(`Could not mark this audible complete: ${err.message}`);
    } finally {
      completionPending.current = false;
    }
  };

  useEffect(() => {
    if (!player?.audioKey || loading) return;
    const persist = () => { const element = audio.current; if (element?.readyState >= 1) saveProgress(element.currentTime, true); };
    const visibility = () => { if (document.visibilityState === "hidden") persist(); };
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      persist();
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [player?.audioKey, loading, saveProgress]);

  const seek = (seconds) => {
    if (!audio.current || !duration) return;
    const next = Math.max(0, Math.min(duration, seconds));
    audio.current.currentTime = next;
    setPosition(next);
    saveProgress(next);
  };

  const togglePlayback = async () => {
    if (!audio.current) return;
    if (!audio.current.paused) { audio.current.pause(); return; }
    try { setNotice(""); await audio.current.play(); }
    catch { setNotice("Playback could not start. Please try again."); }
  };

  const addBookmark = async (event) => {
    event.preventDefault();
    if (saving || !player?.audioKey || !audio.current || audio.current.readyState < 1) return;
    setSaving(true);
    try {
      const bookmark = await request(`${API_BASE}/audio-bookmarks?${topicQuery}`, {
        method: "POST", body: JSON.stringify({ audioKey: player.audioKey, position: audio.current.currentTime, label }),
      });
      setPlayer((current) => ({ ...current, bookmarks: [...current.bookmarks, bookmark].sort((a, b) => a.position - b.position) }));
      setLabel("");
      setNotice("Bookmark saved.");
    } catch (err) { setNotice(err.message); }
    finally { setSaving(false); }
  };

  const deleteBookmark = async (id) => {
    setDeleting(id);
    try {
      await request(`${API_BASE}/audio-bookmarks/${id}?${topicQuery}`, { method: "DELETE" });
      setPlayer((current) => ({ ...current, bookmarks: current.bookmarks.filter((bookmark) => bookmark.id !== id) }));
      setNotice("Bookmark deleted.");
    } catch (err) { setNotice(err.message); }
    finally { setDeleting(null); }
  };

  const audioSrc = privateAudio?.id === id && privateAudio?.key === player?.audioKey ? privateAudio.url : "";
  const deleteAudible = async () => {
    if (deletingAudible || !window.confirm(`Delete “${player.title}”?`)) return;
    setDeletingAudible(true);
    try {
      await request(`${API_BASE}/audibles/${encodeURIComponent(id)}`, { method: "DELETE" });
      navigate(ROUTE_AUDIBLES);
    } catch (err) { setNotice(err.message); setDeletingAudible(false); }
  };

  const downloadText = async () => {
    try {
      const response = await fetch(`${API_BASE}/audibles/${encodeURIComponent(id)}/text`, { headers: authHeaders(null) });
      if (!response.ok) throw new Error("Could not download narration text.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = "narration.txt"; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { setNotice(err.message); }
  };

  return (
    <main className='min-h-[100dvh] bg-dr-bg text-dr-text' style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className='mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col px-5 pb-8 sm:px-10'>
        <header className='flex items-center justify-between py-4'>
          <Link to={ROUTE_AUDIBLES} aria-label='Back to audibles' className={iconButton}><ion-icon name='chevron-down-outline' /></Link>
          <div className='text-center'><p className='text-[10px] font-bold uppercase tracking-[0.22em] text-dr-text-muted'>Your listening space</p><p className='mt-1 text-sm font-semibold'>Now playing</p></div>
          <Link to={`${ROUTE_AUDIBLES}/${encodeURIComponent(id)}/edit`} aria-label='Edit audible' className={iconButton}><ion-icon name='create-outline' /></Link>
        </header>
        {error ? (
          <div className='my-auto rounded-3xl bg-dr-surface p-8 text-center'><h1 className='text-xl font-bold'>Unable to open player</h1><p className='mt-3 text-dr-text-muted'>{error}</p><Link className='mt-6 inline-block font-semibold text-dr-accent' to={ROUTE_AUDIBLES}>Back to audibles</Link></div>
        ) : loading || (player?.audioUrl && (audioLoading || !audioSrc)) ? <p className='my-auto py-20 text-center text-dr-text-muted' role='status'>Loading your audio…</p>
        : !audioSrc ? (
          <div className='my-auto rounded-3xl bg-dr-surface p-8 text-center'><ion-icon name='headset-outline' className='text-5xl text-dr-accent' /><h1 className='mt-4 text-xl font-bold'>No audio available</h1><p className='mt-3 text-dr-text-muted'>This audible does not have a saved recording.</p><Link className='mt-6 inline-block font-semibold text-dr-accent' to={ROUTE_AUDIBLES}>Back to audibles</Link></div>
        ) : (
          <>
            <audio ref={audio} hidden preload='metadata' src={audioSrc}
              onLoadedMetadata={(event) => {
                const element = event.currentTarget;
                const length = Number.isFinite(element.duration) ? element.duration : 0;
                setDuration(length);
                const start = Math.min(player.position || 0, length || 0);
                if (start > 0) element.currentTime = start;
                setPosition(start);
                element.playbackRate = speed;
              }}
              onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
              onTimeUpdate={(event) => {
                const current = event.currentTarget.currentTime;
                setPosition(current);
                if (Date.now() - savedAt.current > 10000 && !event.currentTarget.paused) { savedAt.current = Date.now(); saveProgress(current); }
              }}
              onPlay={() => setPlaying(true)} onPlaying={() => setBuffering(false)} onWaiting={() => setBuffering(true)}
              onPause={(event) => { setPlaying(false); setBuffering(false); if (event.currentTarget.readyState >= 1) saveProgress(event.currentTarget.currentTime); }}
              onEnded={() => { setPlaying(false); setBuffering(false); completeAudible(); }}
              onError={() => { setBuffering(false); setNotice("This audio could not be loaded. Try opening the player again."); }} />
            <section className='flex flex-1 flex-col items-center pt-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:pt-8 md:pb-0' aria-label='Audio controls'>
              <div className='relative w-full max-w-[150px] sm:max-w-[min(72vw,330px)] overflow-hidden rounded-[2rem] bg-gradient-to-br from-dr-accent-light via-white to-[#cbd8ff] shadow-[0_20px_60px_rgba(47,107,255,0.18)] aspect-square'>
                {player.coverImagePath ? <img src={assetUrl(player.coverImagePath)} alt='' className='h-full w-full object-cover' /> : <div className='flex h-full items-center justify-center text-8xl text-dr-accent/60'><ion-icon name='headset-outline' /></div>}
              </div>
              <div className='mt-8 w-full text-center'><p className='text-xs font-bold uppercase tracking-[0.2em] text-dr-accent'>Full narration</p><h1 className='mt-2 break-words text-2xl font-bold leading-tight sm:text-3xl'>{player.title}</h1><p className='mt-2 text-sm text-dr-text-muted'>Your audible, ready to listen</p><button type='button' disabled={deletingAudible} onClick={deleteAudible} className='mt-3 text-sm text-dr-danger disabled:opacity-50'>Delete audible</button></div>
              {player.hasText && <button type='button' onClick={downloadText} className='mt-3 text-sm font-semibold text-dr-accent underline'>Download narration text</button>}
              <div className='mt-8 w-full'>
                <input type='range' min='0' max={duration || 0} step='0.1' value={Math.min(position, duration || 0)} disabled={!duration} onChange={(event) => seek(Number(event.target.value))} aria-label='Playback position' aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`} className='h-2 w-full cursor-pointer accent-dr-accent disabled:cursor-not-allowed' />
                <div className='mt-2 flex justify-between text-xs font-medium tabular-nums text-dr-text-muted'><span>{formatTime(position)}</span><span>−{formatTime(Math.ceil(Math.max(0, duration - position)))}</span></div>
              </div>
              <div className='mt-5 flex w-full items-center justify-center gap-7 sm:gap-12'>
                <button type='button' className={iconButton} aria-label='Back 15 seconds' onClick={() => seek(position - 15)} disabled={!duration}><span className='relative flex items-center justify-center'><ion-icon name='play-back-outline' /><span className='absolute -bottom-2 rounded bg-dr-bg px-0.5 text-[10px] font-bold'>15</span></span></button>
                <button type='button' onClick={togglePlayback} aria-label={playing ? "Pause" : "Play"} className='flex h-20 w-20 items-center justify-center rounded-full bg-dr-accent text-4xl text-white shadow-lg shadow-dr-accent/25 transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-dr-accent'><ion-icon name={playing ? "pause" : "play"} /></button>
                <button type='button' className={iconButton} aria-label='Forward 30 seconds' onClick={() => seek(position + 30)} disabled={!duration}><span className='relative flex items-center justify-center'><ion-icon name='play-forward-outline' /><span className='absolute -bottom-2 rounded bg-dr-bg px-0.5 text-[10px] font-bold'>30</span></span></button>
              </div>
              <p className='mt-4 min-h-5 text-xs text-dr-text-muted' role='status'>{buffering ? "Buffering…" : playing ? "Playing" : "Paused"}</p>
              <div className='fixed inset-x-0 bottom-0 z-[var(--layer-layout)] border-t border-dr-border bg-dr-bg/95 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-10 md:static md:z-auto md:mt-4 md:w-full md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none'>
                <div className='mx-auto grid w-full max-w-xl grid-cols-2 gap-3'>
                <label className='flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-dr-border bg-dr-surface px-3 text-sm font-semibold'><ion-icon name='speedometer-outline' className='text-xl text-dr-accent' /><span className='sr-only'>Playback speed</span><select value={speed} onChange={(event) => { const value = Number(event.target.value); setSpeed(value); if (audio.current) audio.current.playbackRate = value; }} className='cursor-pointer bg-transparent outline-none' aria-label='Playback speed'>{[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((value) => <option key={value} value={value}>{value}× speed</option>)}</select></label>
                <button type='button' onClick={() => setBookmarksOpen(true)} aria-haspopup='dialog' aria-controls='audio-bookmarks' className='flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-dr-border bg-dr-surface px-3 text-sm font-semibold hover:bg-dr-surface-light'><ion-icon name='bookmark-outline' className='text-xl text-dr-accent' /> Bookmarks <span className='text-dr-text-muted'>{player.bookmarks.length}</span></button>
                <button type='button' onClick={() => setNotesOpen(true)} aria-haspopup='dialog' aria-controls='audio-notes' className='flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-dr-border bg-dr-surface px-3 text-sm font-semibold hover:bg-dr-surface-light'><ion-icon name='document-text-outline' className='text-xl text-dr-accent' /> Notes</button>
                <div className='hidden' />
                </div>
              </div>
              {notice && !bookmarksOpen && <p role='status' className='mt-4 w-full rounded-xl bg-dr-accent-light p-3 text-sm text-dr-text'>{notice}</p>}
              {completionError && <div role='alert' className='mt-4 w-full rounded-xl bg-dr-accent-light p-3 text-sm text-dr-text'>{completionError} <button type='button' onClick={completeAudible} className='font-semibold text-dr-accent underline'>Retry</button></div>}
              <dialog ref={bookmarkDialog} id='audio-bookmarks' aria-labelledby='audio-bookmarks-title' onCancel={(event) => { event.preventDefault(); setBookmarksOpen(false); }} onClick={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) setBookmarksOpen(false); }} style={{ zIndex: getLayerZIndex("modal") }} className='fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-3xl border border-dr-border bg-dr-surface p-5 text-dr-text shadow-xl backdrop:bg-dr-text/50 sm:p-6'>
                <div className='flex items-start justify-between gap-3'><div><h2 id='audio-bookmarks-title' className='text-lg font-bold'>Bookmarks</h2><p className='mt-1 text-xs text-dr-text-muted'>Save a moment to come back to it later.</p></div><button type='button' onClick={() => setBookmarksOpen(false)} aria-label='Close bookmarks' className={iconButton}><ion-icon name='close-outline' /></button></div>
                <form onSubmit={addBookmark} className='mt-4 flex flex-col gap-2 sm:flex-row'><label className='sr-only' htmlFor='bookmark-label'>Bookmark label (optional)</label><input id='bookmark-label' maxLength={100} value={label} onChange={(event) => setLabel(event.target.value)} placeholder='Add a note (optional)' className='min-w-0 flex-1 rounded-xl border border-dr-border bg-dr-surface-light px-4 py-3 text-sm outline-none focus:border-dr-accent' /><button type='submit' disabled={saving || !duration} className='min-h-12 rounded-xl bg-dr-accent px-4 text-sm font-semibold text-white disabled:opacity-50'>{saving ? "Saving…" : `Save at ${formatTime(position)}`}</button></form>
                {notice && <p role='status' className='mt-4 rounded-xl bg-dr-accent-light p-3 text-sm text-dr-text'>{notice}</p>}
                {player.bookmarks.length === 0 ? <p className='py-7 text-center text-sm text-dr-text-muted'>No bookmarks yet. Save your first moment above.</p> : <ul className='mt-4 divide-y divide-dr-border'>{player.bookmarks.map((bookmark) => <li key={bookmark.id} className='flex items-center gap-2 py-2'><button type='button' onClick={() => seek(bookmark.position)} className='flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left hover:bg-dr-surface-light'><span className='rounded-lg bg-dr-accent-light px-2 py-1 text-xs font-bold tabular-nums text-dr-accent'>{formatTime(bookmark.position)}</span><span className='truncate text-sm font-medium'>{bookmark.label || "Bookmark"}</span></button><button type='button' disabled={deleting !== null} onClick={() => deleteBookmark(bookmark.id)} aria-label={`Delete bookmark at ${formatTime(bookmark.position)}`} className={`${iconButton} text-dr-text-muted hover:text-dr-danger`}><ion-icon name='trash-outline' /></button></li>)}</ul>}
              </dialog>
              <dialog ref={notesDialog} id='audio-notes' aria-labelledby='audio-notes-title' onCancel={(event) => { event.preventDefault(); setNotesOpen(false); }} onClick={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) setNotesOpen(false); }} style={{ zIndex: getLayerZIndex("modal") }} className='fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-3xl border border-dr-border bg-dr-surface p-5 text-dr-text shadow-xl backdrop:bg-dr-text/50 sm:p-6'>
                <div className='flex items-start justify-between gap-3'><div><h2 id='audio-notes-title' className='text-lg font-bold'>Notes</h2><p className='mt-1 text-xs text-dr-text-muted'>Capture your thoughts while you listen.</p></div><button type='button' onClick={() => setNotesOpen(false)} aria-label='Close notes' className={iconButton}><ion-icon name='close-outline' /></button></div>
                <div className='mt-4 min-h-0'>
                  <NotesPanel audibleId={id} />
                </div>
              </dialog>
            </section>
          </>
        )}
      </div>
    </main>
  );
};