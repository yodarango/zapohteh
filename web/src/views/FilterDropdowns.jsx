import { Select } from "@ds";
import { SubjectFilter } from "@components/shared/SubjectFilter";

const MONTHS = [
  { value: 1, label: "Jan" },
  { value: 2, label: "Feb" },
  { value: 3, label: "Mar" },
  { value: 4, label: "Apr" },
  { value: 5, label: "May" },
  { value: 6, label: "Jun" },
  { value: 7, label: "Jul" },
  { value: 8, label: "Aug" },
  { value: 9, label: "Sep" },
  { value: 10, label: "Oct" },
  { value: 11, label: "Nov" },
  { value: 12, label: "Dec" },
];

export const FilterDropdowns = ({
  subjects,
  availableYears,
  selectedSubjects,
  setSelectedSubjects,
  selectedStatus,
  showStatus = true,
  setSelectedStatus,
  unreadOnly,
  setUnreadOnly,
  selectedYears,
  setSelectedYears,
  selectedMonths,
  setSelectedMonths,
  hasFilters,
  clearFilters,
}) => (
  <div className='mb-6 flex flex-wrap items-center gap-2'>
    <SubjectFilter
      subjects={subjects}
      selectedIds={selectedSubjects}
      onChange={setSelectedSubjects}
      className='w-[calc(50%-0.25rem)] sm:w-40'
    />
    {showStatus && <Select
      aria-label='Filter by course status'
      value={selectedStatus}
      onChange={setSelectedStatus}
      options={[
        { value: "", label: "All statuses" },
        { value: "complete", label: "Complete" },
        { value: "incomplete", label: "Incomplete" },
      ]}
      className='w-[calc(50%-0.25rem)] sm:w-40'
    />}
    {setUnreadOnly && <Select
      aria-label='Filter by read status'
      value={unreadOnly ? "unread" : "all"}
      onChange={(value) => setUnreadOnly(value === "unread")}
      options={[
        { value: "all", label: "All reading states" },
        { value: "unread", label: "Unread / unfinished" },
      ]}
      className='w-[calc(50%-0.25rem)] sm:w-48'
    />}
    <Select
      aria-label='Filter by years'
      placeholder='Years'
      multiple
      value={[...selectedYears]}
      onChange={(values) => setSelectedYears(new Set(values))}
      options={[...new Set([...availableYears, ...selectedYears])]
        .sort((a, b) => a - b)
        .map((year) => ({ value: year, label: String(year) }))}
      className='w-[calc(50%-0.25rem)] sm:w-40'
    />
    <Select
      aria-label='Filter by months'
      placeholder='Months'
      multiple
      value={[...selectedMonths]}
      onChange={(values) => setSelectedMonths(new Set(values))}
      options={MONTHS}
      className='w-[calc(50%-0.25rem)] sm:w-40'
    />
    {hasFilters && (
      <button
        type='button'
        onClick={clearFilters}
        className='inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm font-medium text-dr-accent shadow-none hover:border-0 hover:bg-transparent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dr-accent'
      >
        <ion-icon name='close-outline' aria-hidden='true' className='text-lg' />Clear
      </button>
    )}
  </div>
);