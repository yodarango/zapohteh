import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Portal } from "@ds";
import { API_NOTIFICATIONS, ROUTE_CREATE, ROUTE_NOTIFICATIONS, getLayerZIndex, isVirtualSource, lessonPath } from "@constants";
import { authHeaders } from "@utils";
import { useAppContext } from "@views/context/appContextProvider";
import { notificationAppearance, labelFor, displayTime } from "@views/notifications/notificationFormat";

export function NotificationsMenu() {
  const navigate = useNavigate();
  const { showToast, refreshNotifications, unreadNotifications } = useAppContext();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState({ top: 0, left: 0, width: 352 });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const loadUnread = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_NOTIFICATIONS}?view=unread`, { headers: authHeaders() });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not load notifications");
      setItems((result.data?.items || []).slice(0, 8));
    } catch (err) {
      setError(err.message || "Could not load notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(352, Math.max(0, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    setPosition({ top: rect.bottom + 8, left, width });
  }, []);

  const openMenu = () => {
    if (unreadNotifications > 0) {
      updatePosition();
      setOpen(true);
      loadUnread();
    } else {
      navigate(ROUTE_NOTIFICATIONS);
    }
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onOutside = (event) => { if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); } };
    const onScroll = () => updatePosition();
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, updatePosition]);

  const markRead = async (id) => {
    const response = await fetch(`${API_NOTIFICATIONS}/actions`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ action: "read", ids: [id] }),
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.errors || result.error || "Could not mark notification as read");
  };

  const openItem = async (item) => {
    setOpen(false);
    try {
      if (!item.read) await markRead(item.id);
      await refreshNotifications();
    } catch (err) {
      showToast({ type: "danger", message: err.message || "Could not open notification" });
      return;
    }
    if (item.type === "course_succeeded" || item.type === "collaboration_request") {
      if (item.courseAvailable) navigate(lessonPath(item.courseTitle, item.source));
      else navigate(ROUTE_NOTIFICATIONS);
    } else {
      navigate(`${ROUTE_CREATE}/${isVirtualSource(item.source) ? "virtuals" : "courses"}`);
    }
  };

  return (
    <div className='relative'>
      <button
        ref={triggerRef}
        type='button'
        onClick={openMenu}
        className='flex h-10 shrink-0 items-center gap-2 rounded-xl px-2 text-dr-text-muted hover:bg-dr-surface-light hover:text-dr-text'
        aria-label={unreadNotifications > 0 ? `Notifications, ${unreadNotifications} unread` : "Notifications"}
        aria-haspopup='menu'
        aria-expanded={open}
      >
        <span className='relative flex'>
          <ion-icon name='notifications-outline' className='text-xl' />
          {unreadNotifications > 0 && <span className='absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-dr-danger' />}
        </span>
      </button>
      {open && (
        <Portal>
          <div
            ref={menuRef}
            className='fixed overflow-hidden rounded-xl border border-dr-border bg-dr-surface shadow-lg'
            style={{ zIndex: getLayerZIndex("overlay"), top: position.top, left: position.left, width: position.width }}
          >
            <div className='flex items-center justify-between gap-3 border-b border-dr-border px-4 py-3'>
              <span className='text-sm font-semibold text-dr-text'>New notifications</span>
              <button type='button' onClick={() => { setOpen(false); navigate(ROUTE_NOTIFICATIONS); }} className='text-sm font-medium text-dr-accent hover:underline'>
                View all
              </button>
            </div>
            <div className='max-h-[60vh] overflow-y-auto'>
              {loading ? (
                <p className='px-4 py-6 text-center text-sm text-dr-text-muted'>Loading…</p>
              ) : error ? (
                <p role='alert' className='px-4 py-6 text-center text-sm text-dr-danger'>{error}</p>
              ) : items.length === 0 ? (
                <p className='px-4 py-6 text-center text-sm text-dr-text-muted'>No new notifications.</p>
              ) : (
                items.map((item) => {
                  const appearance = notificationAppearance(item);
                  return (
                    <button
                      key={item.id}
                      type='button'
                      onClick={() => openItem(item)}
                      className='flex w-full items-start gap-3 border-b border-dr-border px-4 py-3 text-left last:border-b-0 hover:bg-dr-surface-light'
                    >
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${appearance.color}`}>
                        <ion-icon name={appearance.icon} className='text-lg' aria-hidden='true' />
                      </span>
                      <span className='min-w-0 flex-1'>
                        <span className='block break-words text-sm font-medium leading-5 text-dr-text'>{labelFor(item)}</span>
                        <span className='mt-0.5 flex items-center gap-1 text-xs text-dr-text-muted'>
                          <ion-icon name='time-outline' aria-hidden='true' />{displayTime(item.createdAt)}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}

