import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

// shadcn/ui's Tooltip is Radix's, which opens from script. The pages send none, so this one opens from CSS: `Tooltip`
// is a group around the trigger and the content, and the content shows on the group's hover or on focus inside it.
// The content keeps shadcn's colours, padding and type; its open and close animations, its portal and its arrow are left out.
function Tooltip({ className, ...props }: ComponentProps<"span">) {
  return <span data-slot="tooltip" className={cn("group/tooltip relative inline-flex", className)} {...props} />;
}

// Edit: placed by `side` and `align` against the group, instead of by Radix's positioner, which keeps it on screen.
// A trigger at the start of a line aligns its tooltip to its own start, so the tooltip can't run off the left edge.
const sides = { top: "bottom-full mb-1.5", bottom: "top-full mt-1.5" } as const;
const aligns = { center: "left-1/2 -translate-x-1/2", start: "left-0" } as const;

function TooltipContent({
  className,
  side = "top",
  align = "center",
  ...props
}: ComponentProps<"span"> & { side?: keyof typeof sides; align?: keyof typeof aligns }) {
  return (
    <span
      role="tooltip"
      data-slot="tooltip-content"
      className={cn(
        "bg-foreground text-background z-50 w-max max-w-48 rounded-md px-3 py-1.5 text-xs text-balance",
        // Edit: hidden until the group is hovered or holds focus, and never in the way of the pointer.
        "pointer-events-none invisible absolute opacity-0 transition-opacity group-hover/tooltip:visible group-hover/tooltip:opacity-100 group-focus-within/tooltip:visible group-focus-within/tooltip:opacity-100",
        sides[side],
        aligns[align],
        className,
      )}
      {...props}
    />
  );
}

export { Tooltip, TooltipContent };
