# Tatoeba

Japanese sentences and their English translations from [Tatoeba](https://tatoeba.org).

## Build and load

First [build the Japanese dictionary packs](../../languages/ja/README.md).
Then run these commands from the repository root with the same `DATABASE_URL`.
They build the Japanese sentences and their direct English translations.
The build downloads the [pinned snapshot](src/pin.ts), its Japanese
sentences' tags and the usage label check from GitHub Releases, and verifies
each SHA-256. Set `JARGON_SOURCE_DIR` to a directory containing the three
gzips under their pinned filenames, or set `JARGON_SOURCE_MIRROR` to an HTTP
mirror that serves each at `sha256/<digest>`. Both overrides use the pins'
SHA-256. `sources` in [`pin.ts`](src/pin.ts) lists the three files, and the
release workflow downloads that list.

```sh
pnpm pack:tatoeba ./pack-tatoeba
pnpm --filter @jargon/db dataset:load ./pack-ja ./pack-ja-kanjivg ./pack-ja-kradfile ./pack-tatoeba
pnpm --filter @jargon/web dev
```

The build keeps `CC-BY-2.0-FR` and `CC0-1.0` sentences, including those with no
contributor on record. CC BY 2.0 requires the author's name when one is supplied.
If the contributor is absent, the page credits Tatoeba with a link to the
sentence and shows the license. The build skips sentences with a missing or
unrecognized license. It removes links to skipped sentences and includes an
English sentence only when it translates an included Japanese sentence. A
Japanese sentence can have zero English translations.

The base pack excludes marked sentences, their links, and English translations
linked only to a marked sentence. To build the opt-in pack as well, run
`pnpm pack:tatoeba ./pack-tatoeba ./pack-tatoeba-explicit` and load both.
See [the review process](moderation/README.md) and
[pack options](../../docs/packs.md#explicit-sentences).

## Usage labels

Tatoeba's contributors tag sentences: `colloquial`, `formal`, `old-fashioned`,
`Kansai dialect`. The build writes each Japanese sentence's tags as
`sentence_tag` rows of the `tatoeba-tags` source. [`usage/tags.jsonl`](usage/tags.jsonl)
maps a tag to a register, a currency, an attitude or a variety of
[`usage/varieties.jsonl`](usage/varieties.jsonl), and the build writes those as
`tag_usage` rows. A sentence's labels are a join from its tags. A tag with no
mapping labels nothing.

Some tags don't fit their sentence. The pinned check holds language models'
answers to whether each mapped tag's label fits its sentence, with the prompt
and every answer. No person has checked them. When every judge the check names
answered a label and each said it does not fit, the build writes that tag as a
`sentence_tag` row of the `tatoeba-usage-check` source in place of
`tatoeba-tags`. The tag stays on the sentence, and no mapping reads it.

The tag list and the check are made from the pinned snapshot. The build
refuses a list or a check from another snapshot, and a check row whose
sentence text or tag differs from the list's. Moving the snapshot pin needs a
new tag list, and labels added after the check are shown unjudged.

## Refresh the snapshot

Install `bzip2` and run this command from the repository root.

```sh
pnpm snapshot:tatoeba ./snapshots
```

The command downloads the current [Tatoeba exports](https://tatoeba.org/en/downloads).
It uses the date of the Japanese detailed export's `Last-Modified` header and
requires the other four files to be dated that day or the next day. If Tatoeba
is replacing the exports, run the command after the files agree. The snapshot
records the five export file digests, credits Tatoeba, and preserves sentence
IDs, text, direct links, licenses and contributor credits. The same exports
produce the same JSONL. To replay archived exports, set `TATOEBA_EXPORTS` to an
HTTP server that serves the same `jpn/` and `eng/` paths with the original
`Last-Modified` dates. The pack uses the exported sentences and translations
without tokenization.

The command prints the snapshot's path and SHA-256. Complete
[explicit sentence review](moderation/README.md) for the new snapshot.
Publish that gzip as a
GitHub release asset under `tatoeba-<yyyy-mm-dd>`. Credit Tatoeba and its
contributors in the release notes, and include the export date and licenses.
In [`pin.ts`](src/pin.ts), set `release` to that date, set
`pin.sha256` to the printed digest and update the five input hashes from the
first JSONL record. Run `pnpm pack:tatoeba` into a new directory to verify the pin.

The snapshot tests also use `bzip2`. The [test excerpt](samples/exports) comes from the December 26,
2026 Tatoeba export. Its sentences retain their Tatoeba contributor credits and
their [CC BY 2.0 France](https://creativecommons.org/licenses/by/2.0/fr/) or
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) licenses.
