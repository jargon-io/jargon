import type { ReactNode } from "react";

export function FactList({ facts }: { facts: { label: string; value: ReactNode }[] }) {
  if (!facts.length) return null;
  return (
    <dl className="space-y-2 text-sm">
      {facts.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
