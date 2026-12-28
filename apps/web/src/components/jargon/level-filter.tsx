import type { NodeListFacets } from "@/api.ts";
import { badgeVariants } from "@/components/ui/badge.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { levels, toggleLevel, type Level } from "@/levels.ts";
import { cn } from "@/lib/utils.ts";
import { Dots } from "./frequency.tsx";
import { listLink } from "./list-frame.tsx";
import { FieldLabel } from "./text.tsx";

export function levelFilterLabel(selected: readonly Level[]): string {
  if (selected.length === 0) return "Any level";
  return `${selected.length === 1 ? "Level" : "Levels"} ${selected.join(", ")}`;
}

const dots = (level: Level) => <Dots level={level} label={`Level ${level} of ${levels.length}`} decorative className="mt-0 self-center" />;

/** Each link toggles one level. The count beside it describes that level with the other facets applied. */
export function LevelFilter({
  values,
  selected,
  href,
  open,
}: {
  values: NodeListFacets["level"]["values"];
  selected: readonly Level[];
  href: (levels: readonly Level[]) => string;
  open?: boolean;
}) {
  const active = selected.length > 0;
  return (
    <div className="flex flex-col items-start gap-2">
      <FieldLabel>Level</FieldLabel>
      <DropdownMenu data-level-filter="" open={open}>
        <DropdownMenuTrigger
          className={cn(
            badgeVariants({ variant: active ? "default" : "outline" }),
            "gap-2 px-2.5 py-1 text-base font-normal",
            active ? "hover:bg-chip-hover" : "hover:bg-accent hover:text-accent-foreground",
          )}
        >
          <span>{levelFilterLabel(selected)}</span>
          {selected.length === 1 && dots(selected[0]!)}
          <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/dropdown-menu:rotate-180">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="grid w-max min-w-48 grid-cols-[auto_1fr_auto_max-content] gap-x-2">
          {levels.map((level) => {
            const value = values.find((v) => v.value === level);
            const on = selected.includes(level);
            if (!value && !on) return null;
            return (
              <DropdownMenuItem key={level} asChild className="col-span-full grid grid-cols-subgrid text-base">
                <a href={href(toggleLevel(selected, level))} {...listLink} data-level-option={level}>
                  <span aria-hidden="true" className={cn("flex size-4 shrink-0 items-center justify-center rounded-sm border text-xs", on && "border-chip-border bg-chip text-chip-foreground")}>
                    {on ? "✓" : ""}
                  </span>
                  <span>
                    {`Level\u00A0${level}`}
                    {on && <span className="sr-only">, selected</span>}
                  </span>
                  {dots(level)}
                  <span className="min-w-6 text-right text-sm whitespace-nowrap tabular-nums text-muted-foreground">
                    <span className="sr-only">, items: </span>
                    {(value?.count ?? 0).toLocaleString("en")}
                  </span>
                </a>
              </DropdownMenuItem>
            );
          })}
          <div className="col-span-full my-1 border-t" />
          {active ? (
            <DropdownMenuItem asChild className="col-span-full text-base text-muted-foreground">
              <a href={href([])} {...listLink}>Clear</a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem asChild data-disabled="" className="col-span-full text-base text-muted-foreground">
              <button type="button" disabled>Clear</button>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
