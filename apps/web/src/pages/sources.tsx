import type { SourceList } from "@jargon/db";
import { Link } from "../components/ui/link.tsx";

const kindNames = { source: "Stated by the source", rule: "Derived by a rule", model: "Made by a model" } as const;

export function SourcesPage({ sources }: SourceList) {
  return (
    <>
      <h1 className="text-3xl font-medium">Sources</h1>
      {sources.map((source) => (
        <article id={source.id} key={source.id} className="scroll-mt-4 space-y-4 rounded-xl border p-4 sm:p-6">
          <h2 className="text-xl font-medium">{source.name}</h2>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Made by</dt><dd>{kindNames[source.kind]}</dd>
            {source.producer?.modelName && <>
              <dt className="text-muted-foreground">Model</dt><dd>{source.producer.modelName}</dd>
            </>}
            {source.version && <>
              <dt className="text-muted-foreground">Version</dt><dd className="wrap-anywhere">{source.version}</dd>
            </>}
            {source.url && <>
              <dt className="text-muted-foreground">Website</dt><dd className="wrap-anywhere"><Link href={source.url}>{source.url}</Link></dd>
            </>}
            <dt className="text-muted-foreground">License</dt>
            <dd>{source.licenseUrl ? <Link href={source.licenseUrl}>{source.license}</Link> : source.license}</dd>
            {source.rows.length > 0 && <>
              <dt className="text-muted-foreground">Rows</dt>
              <dd>{source.rows.map(({ rows, table }) => `${rows.toLocaleString("en")} ${table.replaceAll("_", " ")}`).join(", ")}</dd>
            </>}
          </dl>
          {source.attribution && <p className="text-sm leading-relaxed wrap-anywhere text-muted-foreground">{source.attribution}</p>}
        </article>
      ))}
    </>
  );
}
