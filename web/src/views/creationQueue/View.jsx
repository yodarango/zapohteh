import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { API_COURSE_JOBS } from "@constants";
import { getAuthToken } from "@utils";
import { CreationQueue } from "./CreationQueue";

export const CreationQueueView = () => {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [jobsError, setJobsError] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadJobs = useCallback(async () => {
    try {
      const response = await fetch(`${API_COURSE_JOBS}?limit=50&offset=0`, {
        headers: { Authorization: "Bearer " + getAuthToken() },
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not load jobs");
      const next = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      setJobs(next);
      setOffset(next.length);
      setHasMore(!!result.data?.hasMore);
      setJobsError("");
    } catch (err) {
      setJobsError(err.message || "Could not load jobs");
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const response = await fetch(
        `${API_COURSE_JOBS}?limit=50&offset=${offset}`,
        {
          headers: { Authorization: "Bearer " + getAuthToken() },
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.errors || result.error || "Could not load jobs");
      const next = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      setJobs((current) => [...current, ...next]);
      setOffset((current) => current + next.length);
      setHasMore(!!result.data?.hasMore);
    } catch (err) {
      setJobsError(err.message || "Could not load more jobs");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, offset]);

  const refreshStatuses = useCallback(async () => {
    try {
      const response = await fetch(`${API_COURSE_JOBS}?limit=50&offset=0`, {
        headers: { Authorization: "Bearer " + getAuthToken() },
      });
      const result = await response.json();
      if (!response.ok || !result.success) return;
      const fresh = Array.isArray(result.data?.jobs) ? result.data.jobs : [];
      const byKey = new Map(
        fresh.map((job) => [`${job.type || "creation"}:${job.id}`, job]),
      );
      setJobs((current) =>
        current.map(
          (job) => byKey.get(`${job.type || "creation"}:${job.id}`) || job,
        ),
      );
    } catch {
      // Polling stays quiet on transient failures; the next tick retries.
    }
  }, []);

  useEffect(() => {
    loadJobs();
    const timer = setInterval(refreshStatuses, 5000);
    return () => clearInterval(timer);
  }, [loadJobs, refreshStatuses]);

  return (
    <section className='mx-auto w-full max-w-[1000px]'>
      <h1 className='mb-1 text-2xl font-bold text-dr-text'>Creation queue</h1>
      <p className='mb-6 text-sm text-dr-text-muted'>
        Track the progress of your courses, Virtuals, books, and audibles.
      </p>
      <CreationQueue
        jobs={jobs}
        error={jobsError}
        navigate={navigate}
        onRefresh={loadJobs}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={loadMore}
      />
    </section>
  );
};
