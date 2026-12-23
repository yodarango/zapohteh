import { avatars } from "@images";
import { useAppContext } from "@views/context/appContextProvider";

export const VicariousBanner = () => {
  const { state, exitVicarious } = useAppContext();
  if (!state.isVicarious) return null;
  const user = state.user || {};
  const name =
    [user.first_name, user.last_name].filter(Boolean).join(" ") ||
    user.username ||
    "another user";
  const avatar = avatars.find((item) => item.pathName === user.avatar);

  return (
    <div
      role='status'
      aria-live='polite'
      className='flex w-full items-center justify-between gap-3 border-b border-dr-accent/20 bg-dr-accent-light px-4 py-2 text-dr-text'
    >
      <div className='flex min-w-0 items-center gap-2'>
        <div className='flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-dr-surface text-xs font-bold text-dr-accent'>
          {avatar?.image ? (
            <img
              src={avatar.image}
              alt={`${name}'s avatar`}
              className='h-full w-full object-cover'
            />
          ) : (
            name.charAt(0).toUpperCase()
          )}
        </div>
        <p className='min-w-0 truncate text-sm'>
          <span className='text-dr-text-muted'>Visiting </span>
          <span className='font-semibold'>{name}</span>
          <span className='text-dr-text-muted'>&apos;s library (read-only)</span>
        </p>
      </div>
      <button
        type='button'
        onClick={exitVicarious}
        className='flex shrink-0 items-center gap-2 rounded-lg border border-dr-accent/30 bg-dr-surface px-3 py-1.5 text-sm font-semibold text-dr-accent transition-colors hover:bg-dr-surface-light'
      >
        <ion-icon name='log-out-outline' aria-hidden='true' className='text-base' />
        <span>Log out</span>
      </button>
    </div>
  );
};
