# Reviewing remedy sources

Each remedy source has a status: `verified`, `needs_review`, or `disputed`.

- `verified`: a reviewer checked that the source supports the linked claim on that date. It does not mean the remedy works.
- `needs_review`: not yet checked.
- `disputed`: the claim is contested or conflicts with other sources. The reviewer's note is shown.

## How to change a status

1. Open `src/data/sources.json` and find the source.
2. Set `status` to `verified`, `needs_review`, or `disputed`.
3. For `verified` or `disputed`, fill `reviewed_by` (your name), `reviewed_on` (ISO date, YYYY-MM-DD), and `review_note`.
4. For `disputed`, `review_note` is required.
5. Open a pull request. CI must pass.

Run `npm run sources:review-report` to see counts and all `needs_review` items.

Do not mark a source `verified` without a reviewer name and date. The build fails if `verified` appears without them.
