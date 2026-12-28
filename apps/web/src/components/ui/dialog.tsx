import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

// shadcn/ui's Dialog is Radix's, which opens from script and renders nothing until it has run. This one is the
// browser's `<dialog>`, in the server's HTML, closed. `Dialog` is the `<dialog>` with shadcn's `DialogContent` classes,
// and `DialogClose` a form with `method="dialog"`, whose button closes it with no script of the page's. Script opens it
// as a modal with `showModal()` (the picture controller), and the browser then traps focus, dims the page behind it
// and closes it on Escape. Only the root and the close button are copied: there's no trigger, portal, overlay, header,
// footer, title or description. A caller names the dialog with `aria-label`.

function Dialog({ className, ...props }: ComponentProps<"dialog">) {
  return (
    <dialog
      data-slot="dialog"
      className={cn(
        // Edit: the browser centres a modal `<dialog>` given `m-auto`, in place of Radix's fixed position and transform.
        // Its open and close animations are left out. It scrolls when its content is taller than the screen. The
        // backdrop is the page's own colour, translucent, in place of shadcn's black: every colour is a theme token.
        "bg-background text-foreground relative m-auto max-h-[calc(100%-2rem)] w-full max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border p-6 shadow-lg backdrop:bg-background/80 sm:max-w-lg",
        className,
      )}
      {...props}
    />
  );
}

function DialogClose({ className, ...props }: ComponentProps<"button">) {
  return (
    // Edit: a form that closes its dialog, in place of Radix's `Close`. The repo has no icon package, so lucide's `X`
    // is inlined. The ring shows on keyboard focus only: a modal dialog focuses this button as it opens.
    <form method="dialog" className="absolute top-4 right-4">
      <button
        type="submit"
        data-slot="dialog-close"
        className={cn(
          "ring-offset-background focus-visible:ring-ring block rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-offset-2 focus:outline-hidden [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          className,
        )}
        {...props}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
        <span className="sr-only">Close</span>
      </button>
    </form>
  );
}

export { Dialog, DialogClose };
