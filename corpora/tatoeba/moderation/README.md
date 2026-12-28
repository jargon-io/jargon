# Explicit sentence review

For a new snapshot, have a model read each Japanese sentence and English
translation and return the IDs it judges sexually explicit. Check a sample of
marked and unmarked IDs. Pin the snapshot SHA-256, model, provider, date and
marked IDs in [`review.json`](review.json). The pack build requires a matching
snapshot hash and uses the pinned IDs to partition the rows.
