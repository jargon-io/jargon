import { Slot } from "@radix-ui/react-slot";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

// shadcn/ui's DropdownMenu is Radix's, which opens from script and renders nothing until it has run. This one is a
// `<details>` disclosure, so it works before any script: `DropdownMenu` is the `<details>`, `DropdownMenuTrigger` its
// `<summary>`, which the browser opens and closes on a click, a tap, Enter or Space, and `DropdownMenuContent` shows while
// it's open. Only the root, trigger, content and item are copied. Its controller closes it
// on a click outside it and on Escape. There's no roving focus or typeahead: Tab moves through the items.

function DropdownMenu({ className, ...props }: ComponentProps<"details">) {
  // Edit: the root is placed, so the content can be placed against it, and attaches its controller.
  return <details data-slot="dropdown-menu" data-controller="dropdown-menu" data-action="click@document->dropdown-menu#outside keydown.esc@document->dropdown-menu#escape" className={cn("group/dropdown-menu relative", className)} {...props} />;
}

function DropdownMenuTrigger({ className, ...props }: ComponentProps<"summary">) {
  // Edit: the summary drops the browser's disclosure marker. The base layer gives it the pointer (`styles.css`).
  return (
    <summary
      data-slot="dropdown-menu-trigger"
      className={cn("list-none [&::-webkit-details-marker]:hidden", className)}
      {...props}
    />
  );
}

// Edit: placed by `align` under the root, 4px below (Radix's `sideOffset` default), instead of by Radix's positioner.
// `end` lines the content's right edge up with the trigger's, so a trigger at the end of the bar keeps its menu on screen.
const aligns = { start: "left-0", end: "right-0" } as const;

function DropdownMenuContent({
  className,
  align = "start",
  ...props
}: ComponentProps<"div"> & { align?: keyof typeof aligns }) {
  return (
    <div
      data-slot="dropdown-menu-content"
      className={cn(
        // Edit: Radix's open and close animations, its available-height cap and its transform origin are left out.
        "bg-popover text-popover-foreground absolute top-full z-50 mt-1 min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md",
        aligns[align],
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuItem({
  className,
  asChild = false,
  variant = "default",
  ...props
}: ComponentProps<"div"> & { asChild?: boolean; variant?: "default" | "destructive" }) {
  // Edit: `asChild` lets an item be a form's submit button, which posts with no script.
  const Comp = asChild ? Slot : "div";
  return (
    <Comp
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(
        // Edit: Radix moves focus onto an item and styles `focus:`; here the item takes the same fill on hover and on
        // keyboard focus, fills the content's width, and shows the focus as a 2 px line just inside it, on its fill, where
        // the content's edge would clip the button's line outside. shadcn's `cursor-default` is left out: an
        // item that is a button or a link shows the pointer, as each does elsewhere.
        "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-[variant=destructive]:text-destructive data-[variant=destructive]:hover:bg-destructive/10 data-[variant=destructive]:focus-visible:bg-destructive/10 relative flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem };
