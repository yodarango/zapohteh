import { Button } from "../Button/Button";
import { Portal } from "../Portal/Portal";
import { getLayerZIndex } from "@constants";

export const ConfirmationModal = ({
  open,
  onClose,
  onConfirm,
  title = "Confirm",
  message = "Are you sure?",
  confirmText = "Confirm",
  cancelText = "Cancel",
  confirmVariant = "danger",
  cancelVariant = "secondary",
  isLoading = false,
  // eslint-disable-next-line react/prop-types
  layer = "confirmation",
}) => {
  if (!open) return null;

  const zIndex = getLayerZIndex(layer);

  const handleBackdropClick = () => {
    if (onClose && !isLoading) onClose();
  };

  const handleContentClick = (e) => {
    e.stopPropagation();
  };

  return (
    <Portal>
      <div
        className='fixed inset-0 flex items-center justify-center bg-dr-accent/40 p-4'
        style={{ zIndex }}
        onClick={handleBackdropClick}
      >
        <div
          className='relative w-full max-w-[28rem] overflow-hidden rounded-2xl border border-dr-border bg-dr-surface p-6 shadow-lg'
          onClick={handleContentClick}
        >
          <h4 className='mb-2 text-center text-lg font-bold text-dr-text'>
            {title}
          </h4>
          <p className='mb-6 text-center text-sm text-dr-text-muted'>
            {message}
          </p>
          <div className='flex items-center justify-center gap-3'>
            <Button
              onClick={onClose}
              disabled={isLoading}
              className='w-1/2'
              {...{ [cancelVariant]: true }}
            >
              {cancelText}
            </Button>
            <Button
              onClick={onConfirm}
              isLoading={isLoading}
              className='w-1/2'
              {...{ [confirmVariant]: true }}
            >
              {confirmText}
            </Button>
          </div>
        </div>
      </div>
    </Portal>
  );
};
