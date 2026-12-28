# Record the next sentences

Set `DATABASE_URL` to a loaded dataset with the Tatoeba pack. Load the speech
pack too if you have it. The command also reads the pinned recordings so that it
skips sentences already covered by the pin even when that pack is absent. Set
`JARGON_SOURCE_DIR` to use a local copy of the pinned file. Set
`ELEVENLABS_API_KEY` in the environment for the default provider.

1. Price the run with a ceiling in credits. The command prints the dataset ID,
   the account's used and remaining credits, and the estimated sentence count,
   character count and cost. The estimate only reads the subscription. It
   prioritizes earlier pages of the grammar and word lists, then takes unlisted
   sentences in order of difficulty. The Eleven v4 estimate uses 0.441 credits
   per character for Japanese. Before sending a request, the command budgets a
   full credit per UTF-16 code unit and keeps 5,000 account credits in reserve.
   Run one batch at a time per account so the balance snapshot stays valid.

   ```sh
   pnpm speech:record --dir ../speech-run --limit 1000 --estimate
   ```

2. To rate who would say the next sentences, add
   `--rating-batch ../ratings.batch.json` to the estimate. Set
   `--rating-count` to change the maximum number of items from 100. Give the
   batch's `system`, `user` and `answerSchema` to the model or tool you use
   for annotation. Save its answer as `../ratings.answer.json`. Supply that
   file via `--ratings-answer` and repeat with new batch filenames to cover
   more sentences. Pass `--ratings-answer` once per answer you want to use.
   The two Japanese voices, Kazuha and Ryu, are selected by the rating and a
   stable draw. Unrated sentences use a stable even draw.

3. Run the same command without `--estimate` or `--rating-batch`. Include the
   same `--ratings-answer` options for every invocation that records. Reuse
   the directory and dataset ID to resume. The limit applies to the entire
   directory, including previous invocations. Increase it explicitly if you
   want to continue past the original limit. The command saves each request
   before sending and saves the response and its charge before measuring the
   waveform. A request with no usable MP3 is reported as unresolved on
   resume. It counts against the budget at the known charge, or the maximum
   when the charge is unknown. If the provider can recover the same response
   as a decodable MP3, save it under the reported key as `audio/<key>.mp3` in
   the run directory. After an unclean exit, remove an orphaned `recording.lock`
   directory only after checking that the original process is gone.

4. Upload the files after reviewing the manifest and audio. Install AWS CLI
   v2, FFmpeg with `libmp3lame` and the Rubber Band CLI with the R3 engine.
   Set `JARGON_MEDIA_BUCKET`, plus `JARGON_S3_ENDPOINT` for a custom S3
   endpoint. AWS CLI reads `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and
   the normal AWS profile, region and session-token settings. The bucket
   needs to allow `s3:ListBucket`, `s3:GetObject` and `s3:PutObject` for
   object checks and conditional writes. The command verifies
   local files against the manifest and skips objects the bucket already
   holds. It writes the original and the 0.75× and 0.5× variants.

   ```sh
   pnpm speech:upload --recordings ../speech-run/recordings.jsonl.gz
   ```

5. Submit `recordings.jsonl.gz` and the new `audio/` files for review.
   Publish the approved manifest as a release asset and update the release
   date, asset URL and SHA-256 in `corpora/speech/src/pin.ts` in the pull request.
   The generated manifest already includes the earlier sections from the
   pin. To continue from a newer manifest still under review, pass
   `--from <recordings.jsonl.gz>` in a new run directory. To check a pack
   against a mirror, set `JARGON_MEDIA_BASE_URL` to its public media URL.
   The player uses it for both the original and the two slow files.

## Other speech providers

Pass `--provider ./your-provider.ts` to use a module that default-exports
the `SpeechProvider` interface in `corpora/speech/src/provider.ts`. Supply
the provider's name, MP3 output format, voices and cost unit. Use a whole
unit such as credits or cents for the limit and each maximum quote. A quote
must run locally and return an expected cost and a conservative maximum for
one request. Synthesis must return MP3 bytes without retrying automatically
and can report actual cost in the same units. An optional read-only balance
supplies an account limit and reserve. Keep provider credentials in the
environment.
