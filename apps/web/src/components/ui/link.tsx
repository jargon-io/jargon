import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.ts";

// Languages written in Han characters or kana, unless the tag says Latin script. An underline under them reads as part of the character.
const cjk = /^(ja|zh|cmn|yue|ko)(?!.*-latn(-|$))(-|$)/i;

// shadcn/ui ships no link component. This is a plain anchor with a half-strength underline that turns solid on hover.
// A link in a CJK language, by its `lang`, has no underline and dims on hover instead.
function Link({ className, lang, ...props }: ComponentProps<"a">) {
  return (
    <a
      className={cn(
        "underline decoration-foreground/50 underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        lang && cjk.test(lang) && "no-underline hover:text-muted-foreground",
        className,
      )}
      {...props}
      lang={lang}
    />
  );
}

export { Link };
