import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Checkbox, ConfirmationModal, Loading, Select, Tabs, TabItem, Tooltip } from "@ds";
import { API_NOTIFICATIONS, ROUTE_CREATE, lessonPath, isVirtualSource } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { CollaborateModal } from "../learn/CollaborateModal";

const views = ["all", "unread", "archived"];

/* eslint-disable react/prop-types */
function IconAction({ label, icon, onClick, disabled, tone = "default" }) {
  const color = tone === "danger" ? "text-dr-danger hover:bg-dr-danger/10" : tone === "success" ? "text-dr-success hover:bg-dr-success/10" : "text-dr-text-muted hover:bg-dr-accent-light hover:text-dr-accent";
  return <Tooltip align='auto' hoverTrigger={<Button secondary type='button' aria-label={label} disabled={disabled} onClick={onClick} className={`!h-9 !w-9 !rounded-xl !border-transparent !p-0 disabled:cursor-not-allowed disabled:opacity-40 ${color}`}><ion-icon name={icon} className='text-lg' aria-hidden='true' /></Button>}>{label}</Tooltip>;
}

function notificationAppearance(item) {
  if (item.type === "invitation" || item.type === "collaboration_request") return { icon: "people-outline", category: "Collaboration", color: "bg-violet-500/10 text-violet-600" };
  if (item.type === "course_failed" || item.type === "course_interrupted") return { icon: "alert-circle-outline", category: "Creation update", color: "bg-dr-danger/10 text-dr-danger" };
  return { icon: "book-outline", category: "Creation update", color: "bg-dr-success/10 text-dr-success" };
}
/* eslint-enable react/prop-types */

function labelFor(item) {
  switch (item.type) {
    case "course_succeeded":
      return `Your ${isVirtualSource(item.source) ? "Virtual" : "course"} “${item.courseTitle}” is ready.`;
    case "course_failed":
      return `Creation of “${item.courseTitle}” failed.`;
    case "course_interrupted":
      return `Creation of “${item.courseTitle}” was interrupted.`;
    case "invitation":
      return `@${item.actorUsername} invited you to collaborate on “${item.courseTitle}”.`;
    case "collaboration_request":
      return `@${item.actorUsername} requested to collaborate on “${item.courseTitle}”.`;
    default:
      return "Notification";
  }
}

function displayTime(value) {
  const date = new Date(
    value.includes("T") ? value : value.replace(" ", "T") + "Z",
  );
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export const NotificationsView = () => {
  const navigate = useNavigate();
  const { showToast, refreshNotifications } = useAppContext();
  const [view, setView] = useState("all");
  const [type, setType] = useState("all");
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestLesson, setRequestLesson] = useState(null);
  const [deleteIds, setDeleteIds] = useState(null);
  const requestVersion = useRef(0);
  const markReadOnOpen = useRef(null);
  const markReadErrorReported = useRef(false);

  const load = useCallback(
    async (before = null, silent = false) => {
      const version = ++requestVersion.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams({ view, type });
        if (before) params.set("before", String(before));
        const response = await fetch(`${API_NOTIFICATIONS}?${params}`, {
          headers: authHeaders(),
        });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(result.errors || result.error || "Could not load notifications");
        if (version !== requestVersion.current) return;
        setItems((previous) =>
          before ? [...previous, ...result.data.items] : result.data.items,
        );
        setCursor(result.data.nextCursor);
        setError("");
      } catch (err) {
        if (version === requestVersion.current)
          setError(err.message || "Could not load notifications");
      } finally {
        if (version === requestVersion.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [view, type],
  );

  useEffect(() => { setDeleteIds(null); }, [view, type]);

  useEffect(() => {
    setSelected([]);
    let active = true;
    if (!markReadOnOpen.current) {
      markReadOnOpen.current = fetch(`${API_NOTIFICATIONS}/actions`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action: "read_all" }),
      }).then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.errors || result.error || "Could not mark notifications as read");
        }
      });
    }
    const initialize = async () => {
      try {
        await markReadOnOpen.current;
        if (active) await refreshNotifications();
      } catch (err) {
        if (active && !markReadErrorReported.current) {
          markReadErrorReported.current = true;
          showToast({ type: "danger", message: err.message || "Could not mark notifications as read" });
        }
      }
      if (active) load();
    };
    void initialize();
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, refreshNotifications, showToast]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (
        !busy &&
        !loading &&
        !refreshing &&
        selected.length === 0 &&
        items.length <= 30
      )
        load(null, true);
    }, 15000);
    return () => clearInterval(timer);
  }, [load, busy, loading, refreshing, selected.length, items.length]);

  const action = async (name, ids = []) => {
    requestVersion.current += 1;
    setRefreshing(false);
    setBusy(true);
    try {
      const response = await fetch(`${API_NOTIFICATIONS}/actions`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action: name, ids }),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not update notifications");
      setSelected([]);
      await Promise.all([load(), refreshNotifications()]);
      return true;
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Could not update notifications",
      });
      await load();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const respond = async (item, responseAction) => {
    requestVersion.current += 1;
    setRefreshing(false);
    setBusy(true);
    try {
      const response = await fetch(`${API_NOTIFICATIONS}/${item.id}/respond`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ action: responseAction }),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not respond to invitation");
      showToast({
        type: "success",
        message:
          responseAction === "accept"
            ? "Invitation accepted"
            : "Invitation declined",
      });
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "Could not respond to invitation",
      });
    } finally {
      setSelected([]);
      await Promise.all([load(), refreshNotifications()]);
      setBusy(false);
    }
  };

  const openItem = async (item) => {
    if (!item.read && !(await action("read", [item.id]))) return;
    if (item.type === "course_succeeded" || item.type === "collaboration_request")
      navigate(lessonPath(item.courseTitle, item.source));
    else navigate(`${ROUTE_CREATE}?type=${isVirtualSource(item.source) ? "virtuals" : "courses"}`);
  };

  const selectedItems = items.filter((item) => selected.includes(item.id));
  const includesPending = selectedItems.some(
    (item) => item.type === "invitation" && item.invitationStatus === "pending",
  );

  return (
    <section className='mx-auto w-full max-w-5xl space-y-5 pb-10'>
      <header className='flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dr-border bg-dr-surface p-5 shadow-sm sm:p-6'>
        <div className='flex min-w-0 items-center gap-4'>
          <div className='flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-dr-accent-light text-dr-accent'><ion-icon name='mail-unread-outline' className='text-2xl' aria-hidden='true' /></div>
          <div><h1 className='text-2xl font-bold text-dr-text'>Inbox</h1><p className='mt-1 text-sm text-dr-text-muted'>Your course updates and collaboration activity, all in one place.</p></div>
        </div>
        <IconAction label='Mark all notifications as read' icon='checkmark-done-outline' disabled={busy} onClick={() => action("read_all")} />
      </header>
      <div className='rounded-2xl border border-dr-border bg-dr-surface p-4 shadow-sm'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <Tabs aria-label='Notification views' activeIndex={views.indexOf(view)} onChange={(index) => setView(views[index])} compact className='sm:!w-auto'>
            <TabItem>All</TabItem><TabItem>Unread</TabItem><TabItem>Archived</TabItem>
          </Tabs>
          <Select aria-label='Filter notification type' value={type} onChange={setType} options={[{ value: "all", label: "All types" }, { value: "course", label: "Course creation" }, { value: "invitation", label: "Collaboration" }]} className='w-full sm:w-48' />
        </div>
        {items.length > 0 && <div className='mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-dr-border pt-4'>
          <div className='flex flex-wrap items-center gap-3'>
            <Checkbox disabled={busy} checked={selected.length === items.length} indeterminate={selected.length > 0 && selected.length < items.length} onChange={(event) => setSelected(event.target.checked ? items.map((item) => item.id) : [])}>Select loaded</Checkbox>
            <span className='text-xs text-dr-text-muted'>{selected.length ? `${selected.length} selected` : `${items.length} loaded`}</span>
          </div>
          <div className='flex flex-wrap items-center gap-1' role='group' aria-label='Selected notification actions'>
            <IconAction label='Mark selected as read' icon='mail-open-outline' disabled={busy || !selected.length || selected.length > 100} onClick={() => action("read", selected)} />
            <IconAction label='Mark selected as unread' icon='mail-unread-outline' disabled={busy || !selected.length || selected.length > 100} onClick={() => action("unread", selected)} />
            <IconAction label={view === "archived" ? "Restore selected" : "Archive selected"} icon={view === "archived" ? "arrow-undo-outline" : "archive-outline"} disabled={busy || !selected.length || selected.length > 100 || (view !== "archived" && includesPending)} onClick={() => action(view === "archived" ? "restore" : "archive", selected)} />
            <IconAction label='Delete selected' icon='trash-outline' tone='danger' disabled={busy || !selected.length || selected.length > 100 || includesPending} onClick={() => setDeleteIds([...selected])} />
          </div>
          {selected.length > 100 && <p className='w-full text-xs text-dr-danger'>Select at most 100 notifications at a time.</p>}
          {includesPending && <p className='w-full text-xs text-dr-text-muted'>Respond to pending invitations before archiving or deleting.</p>}
        </div>}
      </div>
      {error && <div role='alert' className='flex items-center justify-between gap-3 rounded-xl border border-dr-danger/20 bg-dr-danger/10 p-4 text-sm text-dr-danger'><span>{error}</span><IconAction label='Try loading notifications again' icon='refresh-outline' onClick={() => load()} /></div>}
      {!loading && !error && items.length === 0 && <div className='rounded-2xl border border-dashed border-dr-border bg-dr-surface px-6 py-16 text-center'><div className='mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-dr-accent-light text-dr-accent'><ion-icon name={view === "archived" ? "archive-outline" : "mail-open-outline"} className='text-2xl' aria-hidden='true' /></div><h2 className='mt-4 text-lg font-semibold text-dr-text'>{view === "archived" ? "No archived notifications" : view === "unread" ? "All caught up" : "Your inbox is clear"}</h2><p className='mt-1 text-sm text-dr-text-muted'>No notifications match this view.</p></div>}
      <div className='flex flex-col gap-3'>
        {items.map((item) => {
          const pending = item.type === "invitation" && item.invitationStatus === "pending";
          const appearance = notificationAppearance(item);
          const unavailable = (item.type === "course_succeeded" || item.type === "collaboration_request") && !item.courseAvailable;
          return (
            <article
              key={item.id}
              className={`relative flex items-start gap-3 rounded-2xl border bg-dr-surface p-4 shadow-sm transition-colors sm:gap-4 sm:p-5 ${item.read ? "border-dr-border" : "border-dr-accent/50 bg-dr-accent-light/20"}`}
            >
              <Checkbox
                aria-label={`Select ${labelFor(item)}`}
                disabled={busy}
                checked={selected.includes(item.id)}
                onChange={(event) =>
                  setSelected((prev) =>
                    event.target.checked
                      ? [...prev, item.id]
                      : prev.filter((id) => id !== item.id),
                  )
                }
                className='mt-1 shrink-0 self-start'
              />
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${appearance.color}`}><ion-icon name={appearance.icon} className='text-xl' aria-hidden='true' /></div>
              <div className='min-w-0 flex-1'>
                <div className='flex flex-wrap items-center gap-2'><span className='text-xs font-semibold uppercase tracking-wide text-dr-text-muted'>{appearance.category}</span>{!item.read && <span className='rounded-full bg-dr-accent-light px-2 py-0.5 text-xs font-semibold text-dr-accent'>Unread</span>}{pending && <span className='rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800'>Needs response</span>}{item.type === "invitation" && !pending && item.invitationStatus && <span className='rounded-full bg-dr-surface-light px-2 py-0.5 text-xs font-semibold capitalize text-dr-text-muted'>{item.invitationStatus}</span>}</div>
                <p className='mt-2 break-words text-sm font-semibold leading-6 text-dr-text'>{labelFor(item)}</p>
                <p className='mt-1 flex items-center gap-1.5 text-xs text-dr-text-muted'><ion-icon name='time-outline' aria-hidden='true' />{displayTime(item.createdAt)}</p>
                {unavailable && <p className='mt-2 text-xs text-dr-text-muted'>This lesson is no longer available.</p>}
                {pending && <p className='mt-2 text-xs text-dr-text-muted'>Accept or decline before archiving or deleting this invitation.</p>}
                <div className='mt-3 flex flex-wrap items-center gap-1' role='group' aria-label='Notification actions'>
                  {pending && <><IconAction label='Accept invitation' icon='checkmark-outline' tone='success' disabled={busy} onClick={() => respond(item, "accept")} /><IconAction label='Decline invitation' icon='close-outline' tone='danger' disabled={busy} onClick={() => respond(item, "decline")} /></>}
                  {item.type === "collaboration_request" && item.courseAvailable && <IconAction label={`Invite @${item.actorUsername}`} icon='person-add-outline' disabled={busy} onClick={() => setRequestLesson({ title: item.courseTitle, username: item.actorUsername })} />}
                  {item.type !== "invitation" && <IconAction label={item.type === "course_succeeded" || item.type === "collaboration_request" ? "Open lesson" : "View creation"} icon='open-outline' disabled={busy || unavailable} onClick={() => openItem(item)} />}
                  <IconAction label={item.read ? "Mark unread" : "Mark read"} icon={item.read ? "mail-unread-outline" : "mail-open-outline"} disabled={busy} onClick={() => action(item.read ? "unread" : "read", [item.id])} />
                  <IconAction label={item.archived ? "Restore" : "Archive"} icon={item.archived ? "arrow-undo-outline" : "archive-outline"} disabled={busy || pending} onClick={() => action(item.archived ? "restore" : "archive", [item.id])} />
                  <IconAction label='Delete notification' icon='trash-outline' tone='danger' disabled={busy || pending} onClick={() => setDeleteIds([item.id])} />
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {loading && <div role='status' className='flex items-center justify-center gap-3 py-6 text-sm text-dr-text-muted'><Loading size={24} /><span>Loading notifications…</span></div>}
      {cursor && !loading && <div className='flex justify-center'><IconAction label='Load more notifications' icon='chevron-down-outline' disabled={busy} onClick={() => load(cursor)} /></div>}
      <ConfirmationModal open={!!deleteIds} onClose={() => setDeleteIds(null)} onConfirm={async () => { if (!busy && deleteIds?.length && await action("delete", deleteIds)) setDeleteIds(null); }} title='Delete notifications?' message='This action cannot be undone.' confirmText='Delete' confirmVariant='danger' isLoading={busy} />
      {requestLesson && <CollaborateModal open onClose={() => setRequestLesson(null)} topic={requestLesson.title} initialSearch={requestLesson.username} />}
    </section>
  );
};
