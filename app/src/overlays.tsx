/** Base UI's dialog, popover and toast. */
import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { Toast } from "@base-ui/react/toast";

export function DialogProof() {
  return (
    <Dialog.Root>
      <Dialog.Trigger>Open dialog</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className="popup dialog">
          <Dialog.Title>A dialog</Dialog.Title>
          <Dialog.Description>
            It holds the focus until it is closed.
          </Dialog.Description>
          <Dialog.Close>Close dialog</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function PopoverProof() {
  return (
    <Popover.Root>
      <Popover.Trigger>Open popover</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8}>
          <Popover.Popup className="popup">
            <Popover.Title>A popover</Popover.Title>
            <Popover.Description>
              It is placed beside its button.
            </Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ToastButton() {
  const { add } = Toast.useToastManager();
  return (
    <button
      type="button"
      onClick={() =>
        add({ title: "A toast", description: "It goes away by itself." })
      }
    >
      Show toast
    </button>
  );
}

function ToastList() {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root key={toast.id} toast={toast} className="popup toast">
      <Toast.Title />
      <Toast.Description />
      <Toast.Close>Dismiss toast</Toast.Close>
    </Toast.Root>
  ));
}

export function ToastProof() {
  return (
    <Toast.Provider>
      <ToastButton />
      <Toast.Portal>
        <Toast.Viewport className="toasts">
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
