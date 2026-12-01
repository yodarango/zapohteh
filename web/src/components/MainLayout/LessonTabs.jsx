/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ROUTE_HOME, ROUTE_LEARN, ROUTE_VIRTUAL_READER } from "@constants";

const storageKey = (userId) => `zapohteh-open-lessons-${userId}`;

function readTabs(userId) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey(userId)) || "[]");
    return Array.isArray(stored) ? stored.filter((item) => item && typeof item.path === "string" && typeof item.title === "string" && (item.path.startsWith(`${ROUTE_LEARN}/`) || item.path.startsWith(`${ROUTE_VIRTUAL_READER}/`))) : [];
  } catch {
    return [];
  }
}

export function LessonTabs({ userId, pathname, topic }) {
  const navigate = useNavigate();
  const [tabs, setTabs] = useState(() => readTabs(userId));
  const activeRef = useRef(null);

  useEffect(() => {
    if (!topic) return;
    setTabs((current) => current.some((item) => item.path === pathname) ? current : [...current, { path: pathname, title: topic }]);
  }, [pathname, topic]);

  useEffect(() => {
    try { sessionStorage.setItem(storageKey(userId), JSON.stringify(tabs)); } catch { /* Storage may be unavailable. */ }
  }, [tabs, userId]);

  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [pathname]);

  const close = (path) => {
    const index = tabs.findIndex((item) => item.path === path);
    const remaining = tabs.filter((item) => item.path !== path);
    setTabs(remaining);
    if (pathname === path) navigate(remaining[Math.max(0, index - 1)]?.path || remaining[0]?.path || ROUTE_HOME);
  };

  const activeTabs = tabs.some((item) => item.path === pathname) ? tabs : topic ? [...tabs, { path: pathname, title: topic }] : tabs;
  if (!activeTabs.length) return null;
  return <nav aria-label='Open lessons' className='flex h-12 min-w-0 items-stretch gap-1 overflow-x-auto border-b border-dr-border bg-dr-surface px-2'>
    {activeTabs.map((tab) => <div key={tab.path} ref={tab.path === pathname ? activeRef : undefined} className={`flex max-w-64 shrink-0 items-center rounded-t-lg border-b-2 ${tab.path === pathname ? "border-dr-accent bg-dr-accent-light text-dr-accent" : "border-transparent text-dr-text-muted hover:bg-dr-surface-light"}`}>
      <Link to={tab.path} aria-current={tab.path === pathname ? "page" : undefined} title={tab.title} className='min-w-0 truncate px-3 py-2 text-sm font-medium'>{tab.title}</Link>
      <button type='button' aria-label={`Close ${tab.title}`} title={`Close ${tab.title}`} onClick={() => close(tab.path)} className='flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-dr-surface'><ion-icon name='close-outline' className='text-lg' aria-hidden='true' /></button>
    </div>)}
  </nav>;
}