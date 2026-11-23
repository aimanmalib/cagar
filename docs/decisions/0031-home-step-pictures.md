# 0031 — Pictures on the home page's judge steps

Date: 2026-11-23 · Status: accepted

## Context

The home page (`/`) had text, icons and the drawn hold slip, but no image of the product. A visitor reading the three
judge steps could not see what each button leads to until they clicked, and a home page with no picture at all reads
like an operations dashboard rather than a product.

## Decision

- **Each step shows a 4:3 crop of the real screen it opens**: the checkout's "Deposit held" card, the receipt history
  with the in-browser `itemsHash` check, and the agent console refusing a hold at a merchant outside the mandate.
- **The crops are cut by `tools/step-shots.py` from the README screenshots** (`docs/images/`), so there is one capture
  of each screen and re-taking the README screenshots followed by the script refreshes the home page too. The checkout
  and receipt come from the live site on Aevum testnet; the agent console is the local-fork capture, and its alt text
  does not claim Aevum. The script stops if a crop leaves its source or a file passes 60 KB (all three are under 30 KB).
- **Static imports in `JudgeSteps.tsx`**, so Next serves them under content-hashed URLs and a new crop is never served
  from a cached copy. Plain `<img>` with width, height, `loading="lazy"` and alt text from `locales/{en,ms}.json`.
- Desktop: number, text and button on the left, the picture on the right (at most 300 px). At 720 px and below the
  picture sits between the text and the full-width button.
- **`web/src/types/static-images.d.ts` references Next's image module types.** Next writes the same reference into
  `next-env.d.ts`, which is generated and not committed, so a clean checkout failed the web typecheck without it.
  That failure did not stop the gate, because `scripts/gerbang-ujian.sh` ran `pnpm -r typecheck && tsc -p e2e` and
  `set -e` ignores a failing left side of `&&`; the two now run as separate commands that fail the gate.
- `scripts/lib/step-shots.test.ts` checks the three files, their imports and the alt text in both languages;
  `e2e/pages.spec.ts` checks on every browser project that the three pictures load with the alt text of the page
  language.

## How to undo

Remove the `<img>` and the three imports from `web/src/components/home/JudgeSteps.tsx`, the `shot` keys from both
locale files, the `.step-shot` rules and grid areas from `web/src/app/globals.css`, the folder
`web/src/components/home/shots/`, `tools/step-shots.py`, the unit test and the `homeReady` check in
`e2e/pages.spec.ts`. Redeploy.
