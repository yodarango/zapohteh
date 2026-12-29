import { useEffect, useState } from "react";
import { API_USERS, ROUTE_LIBRARY_BOOKS } from "@constants";
import { Button, Loading } from "@ds";
import { avatars } from "@images";
import { authHeaders } from "@utils";

const formatLastSeen = (value) => {
  if (!value) return "Last seen: unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Last seen: unknown";
  return `Last seen ${date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
};

export const UsersView = () => {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState("");
  const [visitingId, setVisitingId] = useState(null);
  const [visitError, setVisitError] = useState("");

  const startVisit = async (user) => {
    if (visitingId) return;
    setVisitingId(user.id);
    setVisitError("");
    try {
      const response = await fetch(`${API_USERS}/${user.id}/visit`, {
        method: "POST",
        headers: authHeaders(),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.errors || "Could not start library visit");
      }
      const token = String(result.data?.AuthToken || "").replace(/^Bearer\s+/, "");
      if (!token) throw new Error("Could not start library visit");
      localStorage.setItem("auth_vicarious", token);
      window.location.assign(ROUTE_LIBRARY_BOOKS);
    } catch (err) {
      setVisitError(err.message || "Could not start library visit");
      setVisitingId(null);
    }
  };

  useEffect(() => {
    let controller;
    let active = true;
    const load = async () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch(API_USERS, {
          headers: authHeaders(),
          cache: "no-store",
          signal: request.signal,
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.errors || "Could not load users");
        if (!active || request.signal.aborted) return;
        setUsers((result.data.users || []).filter((user) => Number(user.id) !== 777));
        setError("");
      } catch (err) {
        if (active && !request.signal.aborted) setError(err.message || "Could not load users");
      }
    };
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      controller?.abort();
    };
  }, []);

  return (
    <section className='mx-auto w-full max-w-[800px]'>
      <h1 className='mb-1 text-2xl font-bold text-dr-text'>Users</h1>
      <p className='mb-6 text-sm text-dr-text-muted'>
        Everyone registered in Zapohteh{users ? ` (${users.length})` : ""}
      </p>
      {error && <p className='mb-4 text-sm text-dr-danger' role='alert'>{error}</p>}
      {visitError && <p className='mb-4 text-sm text-dr-danger' role='alert'>{visitError}</p>}
      {!users && !error && <div className='flex justify-center py-12'><Loading size={64} color='var(--color-dr-accent)' aria-label='Loading users' /></div>}
      {users?.length === 0 && <p className='text-sm text-dr-text-muted'>No users registered yet.</p>}
      {users?.length > 0 && (
        <div className='flex flex-col gap-4'>
          {users.map((user) => {
            const avatar = avatars.find((item) => item.pathName === user.avatar);
            const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username;
            return (
              <article key={user.id} className='w-full max-w-[700px] rounded-2xl border border-dr-border bg-dr-surface p-6'>
                <div className='flex items-center justify-end'>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${user.is_online ? "bg-dr-success/10 text-dr-success" : "border border-dr-border bg-dr-surface-light text-dr-text-muted"}`}>
                    <span aria-hidden='true' className={`inline-block h-2 w-2 rounded-full ${user.is_online ? "bg-dr-success" : "bg-dr-text-muted"}`} />
                    {user.is_online ? "Online" : "Offline"}
                  </span>
                </div>
                <div className='flex items-start gap-4'>
                  <div className='flex w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-dr-accent-light'>
                    {avatar ? (
                      <img src={avatar.image} alt={`${name}'s avatar`} className='aspect-square w-full object-cover' />
                    ) : (
                      <div className='flex aspect-square w-full items-center justify-center text-2xl font-bold text-dr-accent'>{name.charAt(0).toUpperCase()}</div>
                    )}
                  </div>
                  <div className='min-w-0 flex-1 text-left'>
                    <h2 className='break-words text-lg font-semibold text-dr-text'>{name}{user.is_self && <span className='ml-2 text-xs font-normal text-dr-text-muted'>(You)</span>}</h2>
                    <p className='break-all text-sm font-medium text-dr-accent'>@{user.username}</p>
                    <p className='mt-1 text-xs text-dr-text-muted'>{formatLastSeen(user.last_seen)}</p>
                  </div>
                </div>
                {user.can_visit && (
                  <div className='mt-4'>
                    <Button
                      type='button'
                      secondary
                      className='w-full'
                      isLoading={visitingId === user.id}
                      disabled={Boolean(visitingId)}
                      onClick={() => startVisit(user)}
                    >
                      Visit library
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};