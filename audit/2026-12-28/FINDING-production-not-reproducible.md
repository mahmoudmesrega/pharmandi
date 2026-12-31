# Finding: production is not reproducible from the repository (28 Dec 2026)

Recorded on the parent's instruction, not chased. Same disease as the homepage drift: what is serving the
site cannot be rebuilt from the branch the repository calls the live source.

## The evidence

| what | identifier |
| --- | --- |
| live Firestore ruleset (from the project itself) | `f66041d5-4ba9-4f7b-a1a9-79a5eca3f561`, saved verbatim at `audit/2026-12-28/live-rules-f66041d5-...rules`, sha256 `46f2780017468bef…`, 1,202 lines |
| `cut/seal-dashboard` at `98b1fcbd` | rules file byte-identical to the live ruleset above, same sha256, 1,202 lines |
| `release/live-source` at `d92fa7d6` | rules file sha256 `1dc8d3a4a0a844e5…`, 1,202 lines, **not** the live ruleset: still carries `counters/pendingGlobal` and the 17 Dec deploy header |
| `gh-pages` tip | `084e908` |

128 changed lines between the two rules files, every one of them the live-source branch being older.

## What it means

- The branch named `release/live-source` does not hold the rules that serve the site. A CI run on it tests
  old rules and passes: run `52281177030` was green on build parity and on the rules security suite, while
  the same suite on `cut/seal-dashboard` (rules identical to what is live) was red: run `52280736601`.
- So "main builds exactly what is served" can be green while the rules it builds are not the rules that are
  live. The gate that was supposed to catch drift cannot see rules drift at all.

## The next measurement (decided, not yet run)

Cross test, both directions, to decide whether the red belongs to the rules text or to the test harness:

1. live-source tree, `RULES_FILE` pointed at the cut's rules;
2. cut tree, `RULES_FILE` pointed at the live-source rules.

If the failure follows the rules file, the red is the deployed rules and the cut is innocent. If it follows
the tree, the cut's fixtures are old and the harness on live-source is newer. If both, nothing ships until
the fixtures are current.
