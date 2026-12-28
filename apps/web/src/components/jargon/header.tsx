import { Input } from "../ui/input.tsx";
import { cn } from "../../lib/utils.ts";

export function Header({ query = "", width }: { query?: string; width: string }) {
  return (
    <header aria-label="Jargon" className="border-b">
      <div className={cn("mx-auto flex h-14 items-center gap-4 px-4 sm:gap-6", width)}>
        <a href="/" className="flex shrink-0 items-center gap-2.5 text-xl font-medium">
          <img src="/favicon.png" alt="" width={24} height={24} className="size-6" />
          <span className="relative -top-[0.07em]">Jargon</span>
        </a>
        <form role="search" action="/search" method="get" className="ml-auto flex min-w-0 flex-1 gap-2 md:max-w-md">
          <label htmlFor="search-q" className="sr-only">Search by kanji, kana or English</label>
          <Input id="search-q" type="search" name="q" placeholder="Kanji, kana or English" autoComplete="off" defaultValue={query} />
          <button className="rounded-md border border-fill-border bg-fill px-3 text-sm font-medium text-fill-foreground hover:bg-fill-hover">Search</button>
        </form>
      </div>
    </header>
  );
}
