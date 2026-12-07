# Repository keepalive

Last updated: 2026-12-07

This file exists for one reason: GitHub automatically disables scheduled workflows in a public
repository after 60 days with no repository activity. One dated line here, committed once a
month, keeps the nightly Firestore backup schedule alive.

Nothing reads this file, and nothing in the site build or deploy depends on it.
