# Explicit sentence review

The `2026-12-05` snapshot judgment covered 241 candidates (89 Japanese sentences and 152 English translations).

Have a model mark sexually explicit sentences and translations among the
candidates. Spot-check marked and unmarked candidates. Pin the snapshot SHA-256,
model, provider, date, candidate scope (`given`) and marked IDs in [`review.json`](review.json).
The pack build requires a matching snapshot hash and partitions rows by those IDs.
