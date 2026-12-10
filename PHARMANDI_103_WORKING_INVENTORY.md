# The 103 items with no per-item source: the working inventory

Wave two. Every ID below exists only as an ID inside a range sentence in the mission, or in a
family whose bullets carry no IDs at all. None of them has an audit record here: no severity, no
evidence, no file and line, no reproduction, no fix. The mission forbids inventing those, so each
one is assessed from the code and the deployed objects, and the assessment is labelled mine.

Counts are the baseline table (PHARMANDI_BASELINE_AND_RECONCILIATION.md section 6.3): 166 scoped,
63 with at least a one-line description, 103 without.

| Family | Scoped | Without a per-item source | IDs to assess |
|---|---|---|---|
| PHM-001...062 | 62 | 24 | PHM-004, PHM-005, PHM-006, PHM-007, PHM-008, PHM-012, PHM-013, PHM-014, PHM-015, PHM-020, PHM-023, PHM-026, PHM-027, PHM-028, PHM-030, PHM-032, PHM-033, PHM-034, PHM-035, PHM-037, PHM-038, PHM-039, PHM-051, PHM-054 |
| QA-001...020 | 20 | 4 | QA-011, QA-014, QA-015, QA-016 |
| BIZ-001...015 | 15 | 6 | BIZ-007, BIZ-008, BIZ-010, BIZ-012, BIZ-013, BIZ-014 |
| UX-001...020 | 20 | 20 | UX-001, UX-002, UX-003, UX-004, UX-005, UX-006, UX-007, UX-008, UX-009, UX-010, UX-011, UX-012, UX-013, UX-014, UX-015, UX-016, UX-017, UX-018, UX-019, UX-020 |
| SEO-001...008 | 8 | 8 | SEO-001, SEO-002, SEO-003, SEO-004, SEO-005, SEO-006, SEO-007, SEO-008 |
| PERF-001...006 | 6 | 6 | PERF-001, PERF-002, PERF-003, PERF-004, PERF-005, PERF-006 |
| PRIV-001...012 | 12 | 12 | PRIV-001, PRIV-002, PRIV-003, PRIV-004, PRIV-005, PRIV-006, PRIV-007, PRIV-008, PRIV-009, PRIV-010, PRIV-011, PRIV-012 |
| BKP-001...011 | 11 | 11 | BKP-001, BKP-002, BKP-003, BKP-004, BKP-005, BKP-006, BKP-007, BKP-008, BKP-009, BKP-010, BKP-011 |
| INFRA-001...012 | 12 | 12 | INFRA-001, INFRA-002, INFRA-003, INFRA-004, INFRA-005, INFRA-006, INFRA-007, INFRA-008, INFRA-009, INFRA-010, INFRA-011, INFRA-012 |
| **Total** | **166** | **103** | |

Counted: 103 IDs in this file.

## How each one will be assessed

For every ID: name what the family covers, then check the system against that theme and
record the exact file and line or the deployed object read, the payload or request used where
one applies, the status from the mission vocabulary, and one line saying what was checked. An
ID whose theme cannot be checked in this environment is recorded NOT VERIFIED with the missing
source named, never left blank and never guessed.
