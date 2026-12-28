import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

// shadcn/ui's Input, without the drop shadow, and filled with the theme's tint (`--tint` in `styles.css`): its fill,
// text and border. Focus is a line, not shadcn's
// 3 px glow: the border turns the ring colour and 2 px wide, its padding 1 px narrower so the text stays put. An
// invalid input's border is the destructive colour, focused or not.
function Input({ className, type, ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground border-tint-border text-tint-foreground h-9 w-full min-w-0 rounded-md border bg-tint px-3 py-1 text-base transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:border-2 focus-visible:border-ring focus-visible:px-[calc(--spacing(3)-1px)]",
        "aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
