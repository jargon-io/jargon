// A reference box at the side of a page, the way an encyclopedia's infobox sits to the right of its article, and the
// one layout every node page sets its header, article and well in.
import type { ReactNode } from "react";
import { cn } from "../../lib/utils.ts";

/**
 * One part of a well, with a small label over it when it has a title. A part with no title takes `label` as its name,
 * which no one sees. `data-well` marks it for a group of tiles inside, which sits in three columns across the part's
 * width (`tileGrid` in `structure.tsx`).
 */
export function WellSection({ title, label, children, className }: { title?: ReactNode; label?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={label} data-well className={cn("flex flex-col gap-3 p-4", className)}>
      {title && <h2 className="pb-1 text-xs font-medium text-muted-foreground">{title}</h2>}
      {children}
    </section>
  );
}

/**
 * A node's page: its header and article on the left, its well at the top right beside the header. On a phone they
 * stack in one column: the header, the well's `lead`, the article, then the rest of the well, then the `tail`. `lead`
 * and `well` are the well's sections; with neither, the page has no well and the article takes the width.
 */
export function NodeLayout({
  header,
  label,
  wellBeforeArticle,
  lead,
  well,
  tail,
  children,
}: {
  /** The headword, glyph or pattern, with what leads its meaning. */
  header?: ReactNode;
  /** The well's name. */
  label: string;
  /** The whole well, ahead of the article in reading and tab order. Use on pages with one card in place of `lead`, `well` and `tail`. */
  wellBeforeArticle?: ReactNode;
  /** The sections that open the well, and on a phone follow the header: the node's level. */
  lead?: ReactNode;
  /** The well's other sections, after the article on a phone. */
  well?: ReactNode;
  /** What closes the article: under it on a wide screen, and after the well on a phone. */
  tail?: ReactNode;
  children: ReactNode;
}) {
  const columns = "md:grid md:grid-cols-[minmax(0,1fr)_17rem] md:items-start md:gap-x-8 md:gap-y-10";
  if (wellBeforeArticle) {
    return (
      <article className={cn("flex flex-col gap-10", columns, header && "md:grid-rows-[min-content_1fr]")}>
        {header && <header className="min-w-0 md:col-start-1 md:row-start-1">{header}</header>}
        <aside aria-label={label} className={cn("flex flex-col divide-y rounded-xl border bg-card text-card-foreground md:col-start-2", header ? "md:row-[1/span_2]" : "md:row-start-1")}>
          {wellBeforeArticle}
        </aside>
        <div className={cn("flex min-w-0 flex-col gap-10 md:col-start-1", header ? "md:row-start-2" : "md:row-start-1")}>{children}</div>
      </article>
    );
  }

  const hasWell = Boolean(lead || well);
  // On a phone the columns and the well's box are `contents`, so their parts take their place in one column by `order`.
  const part = "flex flex-col divide-y max-md:rounded-xl max-md:border max-md:bg-card max-md:text-card-foreground";
  return (
    <article className={cn("flex flex-col gap-10", hasWell && columns, hasWell && tail && "md:grid-rows-[auto_1fr]")}>
      <div className="contents md:flex md:min-w-0 md:flex-col md:gap-10">
        {header && <header className="order-1 min-w-0">{header}</header>}
        {children && <div className="order-3 flex min-w-0 flex-col gap-10">{children}</div>}
      </div>
      {hasWell && (
        <aside aria-label={label} className={cn("contents md:flex md:flex-col md:rounded-xl md:border md:bg-card md:text-card-foreground", tail && "md:row-span-2")}>
          {lead && <div className={cn(part, "order-2")}>{lead}</div>}
          {well && <div className={cn(part, "order-4", lead && "md:border-t")}>{well}</div>}
        </aside>
      )}
      {/* After the well, so a phone reads and tabs through them in the order it shows them; on a wide screen, under the
          article, the well spanning both. */}
      {tail && <div className="order-5 flex min-w-0 flex-col gap-10 md:col-start-1">{tail}</div>}
    </article>
  );
}
