import { useEffect, useMemo, useState } from "react";
import { useContentFilters } from "./useContentFilters";

export function useSyncedFilters(kind) {
  const { values, update, ready, error, retry } = useContentFilters(kind, {
    query: "", selectedSubjects: [], selectedStatus: "", unreadOnly: false,
    selectedYears: [], selectedMonths: [], sortBy: kind === "virtuals" ? "created" : "lastRead",
  });
  const query = typeof values.query === "string" ? values.query : "";
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 1000);
    return () => clearTimeout(timer);
  }, [query]);
  const selectedSubjects = useMemo(() => new Set(Array.isArray(values.selectedSubjects) ? values.selectedSubjects.filter(Number.isInteger) : []), [values.selectedSubjects]);
  const selectedYears = useMemo(() => new Set(Array.isArray(values.selectedYears) ? values.selectedYears.filter(Number.isInteger) : []), [values.selectedYears]);
  const selectedMonths = useMemo(() => new Set(Array.isArray(values.selectedMonths) ? values.selectedMonths.filter((month) => Number.isInteger(month) && month >= 1 && month <= 12) : []), [values.selectedMonths]);
  const selectedStatus = ["complete", "incomplete"].includes(values.selectedStatus) ? values.selectedStatus : "";
  const unreadOnly = kind !== "courses" && values.unreadOnly === true;
  const setSet = (field, value) => update(field, [...value]);
  const clearFilters = () => {
    update("query", ""); setDebouncedQuery("");
    update("selectedSubjects", []); update("selectedStatus", ""); update("unreadOnly", false);
    update("selectedYears", []); update("selectedMonths", []);
  };
  return {
    query, setQuery: (value) => update("query", value), debouncedQuery,
    selectedSubjects, setSelectedSubjects: (value) => setSet("selectedSubjects", value),
    selectedStatus, setSelectedStatus: (value) => update("selectedStatus", value),
    unreadOnly, setUnreadOnly: (value) => update("unreadOnly", value),
    selectedYears, setSelectedYears: (value) => setSet("selectedYears", value),
    selectedMonths, setSelectedMonths: (value) => setSet("selectedMonths", value),
    sortBy: values.sortBy, setSortBy: (value) => update("sortBy", value),
    hasFilters: Boolean(query || debouncedQuery || selectedSubjects.size || selectedStatus || unreadOnly || selectedYears.size || selectedMonths.size),
    clearFilters, ready, error, retry,
  };
}