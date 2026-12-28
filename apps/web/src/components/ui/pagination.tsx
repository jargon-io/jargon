import type { ComponentProps, ReactNode } from "react";
import { buttonVariants, type Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";

// shadcn/ui's Pagination. The repo has no icon package, so lucide's chevron and ellipsis paths are inlined.
// The nav takes its label from the caller, since a page can hold more than one list.
// It sits at the start of its row, under a table set flush with the text, rather than centred.
// A link marked `aria-disabled` fades and takes no clicks, for the first page's Previous and the last page's Next.
// The nav is a container, and its width, not the screen's, picks the row's size: under 34rem, beside a side well or on a
// phone, Previous and Next drop their names, every item is 32px tall, the button's `sm` height, and items sit 2px apart.
// A page number is at least square and grows with its label, so a five-digit page fits its button. `pagerRows` in
// `App.tsx` holds these widths; change both together.

function Icon({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

function Pagination({ className, ...props }: ComponentProps<"nav">) {
  return <nav data-slot="pagination" className={cn("@container flex w-full", className)} {...props} />;
}

function PaginationContent({ className, ...props }: ComponentProps<"ul">) {
  return <ul data-slot="pagination-content" className={cn("flex flex-row flex-wrap items-center gap-1 @max-[34rem]:gap-0.5", className)} {...props} />;
}

function PaginationItem({ ...props }: ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />;
}

type PaginationLinkProps = {
  isActive?: boolean;
} & Pick<ComponentProps<typeof Button>, "size"> &
  ComponentProps<"a">;

function PaginationLink({ className, isActive, size = "icon", ...props }: PaginationLinkProps) {
  return (
    <a
      aria-current={isActive ? "page" : undefined}
      data-slot="pagination-link"
      data-active={isActive}
      className={cn(
        buttonVariants({ variant: isActive ? "outline" : "ghost", size: size === "icon" ? null : size }),
        "aria-disabled:pointer-events-none aria-disabled:opacity-50",
        size === "icon" ? "h-9 min-w-9 px-1 @max-[34rem]:h-8 @max-[34rem]:min-w-8" : "@max-[34rem]:size-8",
        className,
      )}
      {...props}
    />
  );
}

function PaginationPrevious({ className, ...props }: ComponentProps<typeof PaginationLink>) {
  return (
    <PaginationLink aria-label="Go to previous page" size="default" className={cn("gap-1 px-2.5 sm:pl-2.5 @max-[34rem]:px-0 @max-[34rem]:has-[>svg]:px-0", className)} {...props}>
      <Icon>
        <path d="m15 18-6-6 6-6" />
      </Icon>
      <span className="hidden @min-[34rem]:block">Previous</span>
    </PaginationLink>
  );
}

function PaginationNext({ className, ...props }: ComponentProps<typeof PaginationLink>) {
  return (
    <PaginationLink aria-label="Go to next page" size="default" className={cn("gap-1 px-2.5 sm:pr-2.5 @max-[34rem]:px-0 @max-[34rem]:has-[>svg]:px-0", className)} {...props}>
      <span className="hidden @min-[34rem]:block">Next</span>
      <Icon>
        <path d="m9 18 6-6-6-6" />
      </Icon>
    </PaginationLink>
  );
}

function PaginationEllipsis({ className, ...props }: ComponentProps<"span">) {
  return (
    <span aria-hidden data-slot="pagination-ellipsis" className={cn("flex size-9 items-center justify-center @max-[34rem]:size-8", className)} {...props}>
      <Icon className="size-4">
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
        <circle cx="5" cy="12" r="1" />
      </Icon>
      <span className="sr-only">More pages</span>
    </span>
  );
}

export {
  Pagination,
  PaginationContent,
  PaginationLink,
  PaginationItem,
  PaginationPrevious,
  PaginationNext,
  PaginationEllipsis,
};
