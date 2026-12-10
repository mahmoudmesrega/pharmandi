# Package image inventory (working note)

Every picture below is a real render of the branch preview, taken with headless Chrome at the
stated size. Files live in the sandbox under /tmp and are attached to the package message when the
set is complete. Nothing here has been deployed.

| Item | Change | Pictures |
| --- | --- | --- |
| PH-14 | CV card no longer prints "Added on Invalid Date" | ph14-en-desktop.png, ph14-ar-desktop.png, ph14-en-phone.png, ph14-ar-phone.png |
| PH-16 | the one-ad-a-minute refusal says the real thing, with the seconds left | ph16-en-desktop.png, ph16-ar-desktop.png, ph16-en-phone.png, ph16-ar-phone.png |
| D1 | company and supplier addresses moved out of the page into one file each, read when that company is opened | d1-before-en-desktop.png (before), d1-after-en-desktop.png, d1-after-ar-desktop.png, d1-after-en-phone.png, d1-reveal-en-desktop.png (after the click), d1-loading-en-desktop.png (weak connection), d1-fail-en-desktop.png and d1-fail-ar-desktop.png (the fetch did not come back) |
| D2 | retention is twelve months with a yearly review | d2-en-desktop.png, d2-ar-desktop.png |
| D3 | 90-day expiry, one-click renewal, expiry notice | d4d3-en-desktop.png, d4d3-ar-desktop.png, d4d3-en-phone.png, d4d3-ar-phone.png |
| D4 | an ad naming an unverified company carries غير موثقة | same four d4d3 pictures (the two changes render on the same cards) |
| CV gate pair | badge gate in the rules plus the page's lock | no picture: the visible surface is a company opening a CV, which needs a signed-in badged account. Covered by cv-gate.test.mjs 12/12 instead. |
| CV notice (needs his approval) | the privacy line shown as text, wording untouched | cvnotice-en-desktop.png, cvnotice-ar-desktop.png |

## Still to capture

- D5 quote request: d5-en-desktop.png, d5-ar-desktop.png (captured; phone size still to take).
- D6 test account: no picture, it is a report line (address and how it was verified).
- D7 candidate opens their own CV: needs a signed-in candidate render.

## Notes to carry into the package text

- Emulator pin: firebase-tools 13.35.1, because the latest needs Java 21 and this box has Java 11.
  Command: cd firebase && npx firebase emulators:start --only firestore --project pharmandi-test,
  then node cv-gate.test.mjs, node ad-payload.test.mjs, node test.mjs, node security-tests.mjs.
- Pairs: the badge gate and the server-clock day proof each ship as a page commit plus a ruleset id,
  recorded together, never one half alone.
- Where the branch differs from the P0 spec: nowhere now. The gate reads accounts/<uid>.badge with
  the spec's shape; the earlier cvBadge field and the extra verified condition are gone.
- 103-of-166 stays exact with its method attached (see the baseline document).
