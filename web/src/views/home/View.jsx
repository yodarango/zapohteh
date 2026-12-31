/* eslint-disable react/prop-types */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { API_BASE, API_HOME_CONTINUE, ROUTE_AUDIBLES, bookPath, lessonPath } from "@constants";
import { useAudibleDuration } from "@components/shared";
import { useGet } from "@utils";
import { LibraryImage } from "../library/LibraryImage";

const assetUrl = (path) =>
  path?.startsWith("/data/") ? API_BASE.replace(/\/api\/?$/, "") + path : path;

const homeItemPath = (item) => {
  switch (item.kind) {
    case "book":
      return bookPath({ id: item.id, title: item.title });
    case "course":
    case "virtual":
      return lessonPath(item.id, item.source);
    case "audible":
      return `${ROUTE_AUDIBLES}/${item.id}/audioplayer`;
    default:
      return "/";
  }
};

function HomeThumb({ item }) {
  if (item.kind === "book") {
    return (
      <div className='aspect-square w-full overflow-hidden rounded-xl bg-dr-accent-light'>
        <LibraryImage id={item.coverImageId} alt={item.title} className='h-full w-full' />
      </div>
    );
  }
  const src = item.kind === "audible" ? assetUrl(item.coverImagePath) : item.coverImagePath;
  if (src) {
    return (
      <img
        src={src}
        alt={item.title}
        className='aspect-square w-full rounded-xl bg-dr-surface object-cover'
      />
    );
  }
  return (
    <div className='flex aspect-square w-full items-center justify-center rounded-xl bg-dr-accent-light text-dr-accent'>
      <ion-icon name={item.kind === "audible" ? "headset-outline" : "book-outline"} className='text-4xl' aria-hidden='true' />
    </div>
  );
}

function HomeCard({ item }) {
  const audibleSeconds = useAudibleDuration(item.kind === "audible" ? item.id : null);
  const percent =
    item.kind === "audible"
      ? audibleSeconds > 0
        ? Math.max(0, Math.min(100, Math.round(((item.positionSeconds || 0) * 100) / audibleSeconds)))
        : 0
      : item.progress;

  return (
    <Link
      to={homeItemPath(item)}
      className='group block min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-dr-accent'
    >
      <HomeThumb item={item} />
      <h2 className='mt-2 truncate font-bold text-dr-text' title={item.title}>
        {item.title}
      </h2>
      <p className='truncate text-sm text-dr-text opacity-60' title={item.author}>
        {item.author || "\u00A0"}
      </p>
      <div className='mt-1.5 flex items-center gap-2'>
        <span className='w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-dr-text-muted'>
          {percent}%
        </span>
        <div
          role='progressbar'
          aria-label={`${item.title} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className='h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-dr-border'
        >
          <div
            className={`h-full rounded-full ${percent === 100 ? "bg-dr-success" : "bg-dr-accent"}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </Link>
  );
}

export const HomeView = () => {
  const { data, loading, error } = useGet({ url: API_HOME_CONTINUE });
  const items = useMemo(() => (Array.isArray(data) ? data : []), [data]);

  if (loading) {
    return <p role='status' className='py-12 text-center text-dr-text-muted'>Loading your reading list…</p>;
  }
  if (error) {
    return <p role='alert' className='py-12 text-center text-dr-danger'>{String(error)}</p>;
  }

  return (
    <section className='space-y-6'>
      <header>
        <h1 className='text-2xl font-bold text-dr-text'>Continue reading</h1>
        <p className='text-sm text-dr-text-muted'>Pick up where you left off.</p>
      </header>
      {items.length === 0 ? (
        <p className='rounded-2xl border border-dashed border-dr-border px-6 py-16 text-center text-dr-text-muted'>
          Nothing in progress yet. Start a book, course, Virtual, or Audible and it will show up here.
        </p>
      ) : (
        <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'>
          {items.map((item) => (
            <HomeCard key={`${item.kind}-${item.id}`} item={item} />
          ))}
        </div>
      )}
    </section>
  );
};
