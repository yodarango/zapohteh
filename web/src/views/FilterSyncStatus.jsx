/* eslint-disable react/prop-types */
export function FilterSyncStatus({ error, retry }) {
  return error ? <p role='alert' className='mb-4 text-sm text-dr-danger'>{error} <button type='button' onClick={retry} className='underline'>Retry</button></p> : null;
}