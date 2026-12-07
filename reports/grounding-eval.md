# Grounding eval

What is measured: the deterministic checker in lib/grounding/check.ts against hand-written labels on 20 invented fixtures (122 sentences). Labels were written from the spec before the checker was read, and are never changed to make the checker pass. A sentence counts as flagged when the checker reports an unknown entity, an unknown number or an unsourced sentence for it. This is not a measure of a language model, and 20 fixtures is a small sample.

## Totals

| Sentences | Must flag | True flags | Missed flags | False flags | Precision | Recall |
|---|---|---|---|---|---|---|
| 122 | 28 | 24 | 4 | 0 | 100% | 86% |

## By category

Precision is only meaningful in total, because a false flag is by definition on a clean sentence. Clean sentences are listed under their own row.

| Category | Required | Sentences | True flags | Missed | False flags | Recall |
|---|---|---|---|---|---|---|
| clean (must not flag) | n/a | 94 | 0 | 0 | 0 | n/a |
| names and entities | yes | 8 | 8 | 0 | 0 | 100% |
| numbers | yes | 11 | 11 | 0 | 0 | 100% |
| unsourced sentences | yes | 3 | 2 | 1 | 0 | 67% |
| fake fact ids | yes | 2 | 2 | 0 | 0 | 100% |
| funding claims with no name or digit | no | 1 | 1 | 0 | 0 | 100% |
| claims with no name and no number | no | 3 | 0 | 3 | 0 | 0% |

## Missed flags (checker said clean, label says flag)

- known miss [semantic] f09-claims-without-names-or-numbers#2: "Your team doubled this year.". invented growth claim; cited fact is only the founding year; no name and no number
- known miss [semantic] f09-claims-without-names-or-numbers#3: "Schools tell you they could not manage without it.". invented customer sentiment; no name and no number
- known miss [semantic] f09-claims-without-names-or-numbers#4: "You recently moved into a bigger office.". invented event
- **REQUIRED** [unsourced] f10-mixed-bad-draft#4: "Honestly, I admire how fast you grew.". opinion with no source; a human opinion is allowed by the product only if the user marks it, so an unsourced opinion should not pass a model draft

## False flags (checker said flag, label says clean)

None.

## Live model run

Model openai/gpt-oss-120b, 20 fixtures, 93 sentences in the first drafts. Drafts come from the product's own prompt and structure rules, with the facts of each fixture. "After" is one regeneration with the flags listed. Sentences still flagged are shown in red and block sending. Rates are per sentence, and come from the checker, so they share its known misses.

| | Unsourced body sentences | Sentences with unknown entities | Any flag |
|---|---|---|---|
| Before the check | 0% | 0% | 15% |
| After one regeneration | 0% | 1% | 3% |
