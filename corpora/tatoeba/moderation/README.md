# Explicit sentence review

The review covers Japanese sentences and their English translations. The word
list collects candidates for a contextual judgment. It cannot catch every
wording, and many matches are harmless in context.

[`terms.json`](terms.json) adapts the Japanese and English lists from
[LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words/tree/5faf2ba42d7b1c0977169ec3611df25a3c08eb13),
licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Jargon
selected terms relevant to sexual content and added spelling variants,
anatomical terms, and adult site names. The adapted list is CC BY 4.0.

Run `pnpm screen:tatoeba <snapshot.jsonl.gz> > candidates.jsonl`. Give a model
the candidates as data and ask it to return their IDs and verdicts. Review
linked translations of marked candidates for wording the screen missed.
Mark graphic descriptions of sexual acts or sexualized anatomy, and references
to specific pornography sites. Keep non-graphic uses such as medical,
historical or legal discussion, as well as profanity by itself. Review a
sample of marked rows, retained candidates and rows outside the screen.
Report misses and false hits by ID.

Record the SHA-256 of the gzip, the model ID and provider, review date, sorted IDs of all
reviewed candidates and sorted IDs with an explicit verdict in
[`review.json`](review.json). Additional reviewed translations can be listed
alongside keyword candidates. The pack build checks for a matching snapshot
and a verdict for every keyword candidate. The build reads the file without
calling a model. Keep input sentences and model transcripts out of the review
file.
