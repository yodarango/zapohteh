/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { API_BASE, ROUTE_AUDIBLES, bookPath, lessonPath } from "@constants";
import { authHeaders } from "@utils";

const icons = { book: "book-outline", course: "school-outline", virtual: "albums-outline", audible: "headset-outline" };

export function useContentCardLinks() {
  const [groups, setGroups] = useState({});
  useEffect(() => {
    let controller;
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      fetch(`${API_BASE}/content-link-groups`, { headers: authHeaders(), signal })
        .then(async (response) => {
          const result = await response.json();
          if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error("Could not load linked content");
          const next = {};
          for (const group of result.data) for (const item of group) next[`${item.kind}:${item.id}`] = group;
          if (!signal.aborted) setGroups(next);
        })
        .catch((error) => { if (!signal.aborted && error.name !== "AbortError") setGroups({}); });
    };
    load();
    window.addEventListener("linked-status-refresh", load);
    return () => { controller?.abort(); window.removeEventListener("linked-status-refresh", load); };
  }, []);
  return groups;
}

export function ContentCardLinks({ kind, id, title, groups, currentPath, includeLinked = true }) {
  const current = { kind, id, title };
  const group = (includeLinked && groups[`${kind}:${id}`]) || [current];
  return <nav aria-label={`Content formats for ${title}`} className='flex items-center justify-center gap-1'>
    {group.map((item) => {
      const path = item.kind === kind && String(item.id) === String(id) ? currentPath
        : item.kind === "book" ? bookPath(item)
          : item.kind === "audible" ? `${ROUTE_AUDIBLES}/${item.id}/audioplayer`
            : lessonPath(item.title, item.kind === "virtual" ? "doc" : "ai");
      return <Link key={`${item.kind}:${item.id}`} to={path} aria-label={`Open ${item.kind}: ${item.title}`} title={`Open ${item.kind}: ${item.title}`} className='flex h-9 w-9 items-center justify-center rounded-lg border border-dr-border bg-transparent text-dr-text-muted transition-colors hover:border-dr-accent hover:text-dr-accent focus-visible:outline-2 focus-visible:outline-dr-accent'><ion-icon name={icons[item.kind]} className='text-lg' aria-hidden='true' /></Link>;
    })}
  </nav>;
}