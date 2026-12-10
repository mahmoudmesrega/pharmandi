# Pharmandi page: dependency and boot-order map

Measured on `site/index.html` at commit f901d95, the page that serves. Written for the PageSpeed
work; nothing here is deployed.

## The document

- `site/index.html` is 940,453 bytes. The built artifact is 1,069,312 bytes and is what GitHub
  Pages serves, compressed by Cloudflare on the way out.
- Inline JavaScript is 762,605 bytes in four blocks:
  - 725,506 bytes, one block, no attributes (the whole application),
  - 18,986 bytes, `type="module"` (the Firebase SDK loader; already deferred to the load event),
  - 10,307 bytes,
  - 7,357 bytes.
- Inline CSS is 120,216 bytes in four `<style>` blocks.

Nothing on the page paints until the 940 KB document is downloaded and the 725 KB block is parsed,
because every screen is inside that one block.

## Regions inside the 725,506-byte block, in source order

| bytes | region |
| --- | --- |
| 50,227 | DATA |
| 325,434 | I18N (twelve languages, all inline) |
| 553 | TICKER |
| 43,187 | EXPLORER (Production) |
| 16,551 | QUALITY EXPLORER |
| 3,315 | AD APPROVAL SYSTEM |
| 11,968 | MARKETPLACE / QUALITY / SUPPLIES |
| 578 | HERO CATEGORIES |
| 2,527 | FEATURED PANEL / SHOP CATEGORIES / MANUFACTURERS |
| 28,763 | COMPANIES / JOBS / APIS |
| 81,756 | APIs DRAFT (sample manufacturer data) |
| 10,045 | APPROVALS PANEL |
| 14,467 | DIALOGS |
| 8,183 | Photo/CV uploads to R2 |
| 15,886 | Marketplace listing form |
| 34,187 | CVs |
| 7,966 | SEARCH |
| 401 | NAV (mobile) |
| 10,665 | ACCOUNT / FAVORITES / CART |
| 14,269 | REAL-LOOKING ACCOUNTS |
| 4,570 | FIREBASE BACKEND GLUE |
| 344 | visit counting (removed on his instruction) |
| 8,727 | OWNER (demo) |
| 342 | INIT |
| 5,720 | LIST / GRID TOGGLE |
| 4,935 | PLANS |
| 2,690 | PLAN REQUESTS |
| 17,249 | VIEWS |

## Boot order, as it actually runs

1. The document parses; each `<script>` runs where it sits. The 725,506-byte block runs in full
   during parsing.
2. `applyLang()` runs at the end of that block and calls, in this order:
   `renderMarket()`, `renderLabIpc()`, `renderSupplies()`, `renderCompanies()`, `renderJobs()`,
   `renderApis()`, `renderApiGate()`, `renderCvs()`, `renderCvAdmin()`, `cvStatsRender()`,
   `renderApprovals()`, `fillJobSelects()`.
   So **every view is rendered at load**, not when it is opened. Fourteen hidden sections are built
   before anything is on screen, on the same thread that is trying to paint the home page.
3. `showView()` runs and shows only the current view; the others are already built and hidden.
4. Only after the `load` event does the Firebase module (18,986 bytes) fetch and initialise the SDK.

## What this means for a deferred split

A script split alone will not move Total Blocking Time. Every large region is called from the boot
list above, so moving its bytes into a deferred file only moves the failure: the boot would call a
function that is not defined yet.

Cross-references out of each candidate region (names referenced outside the region):

- APIs DRAFT (81,756 bytes): `renderApis` is in the boot list; `APIX` is walked by the SEARCH
  index builder at boot; `PM_SUP_READY` and `loadSuppliers` are used by the search path and by
  `showView()` when the APIs view opens.
- EXPLORER (43,187 bytes): `renderBrands`, `renderCountries`, `renderModels`, `PARTS`, `PL`,
  `BRAND_AR`, `MODEL_AR`, `arModel`, `selBN`, `selProc`. `renderBrands` is wrapped and called at
  boot.
- QUALITY EXPLORER (16,551 bytes): `renderQC`, `renderQCCountries`, `qcC`. `renderQC` is wrapped
  and called at boot.
- I18N (325,434 bytes): needed for the first paint of every string on the page, so it cannot be
  deferred as a whole.

## The two changes that would actually move the numbers

1. **Render on first view, not at load.** Make `applyLang()` translate the static markup and render
   only the current view; render a view the first time it becomes visible, and mark the rest dirty
   so a language change re-renders only what has been seen. This targets TBT and LCP directly and
   needs no file split. It touches one function and the `showView()` switch, and it has to be
   checked on all fifteen views in both languages, plus the search path, because the search index
   builder walks `APIX` at boot today.
2. **Split I18N per language.** Keep English inline (it is the default), load `js/i18n-<lang>.js`
   on demand when a visitor picks another language, and make the language button wait for the file
   before calling `applyLang()`. That removes roughly 300 KB from the initial document. The switch
   becomes asynchronous, which is the one behaviour change, and it has to be checked on the twelve
   languages in the switcher.

Neither is a one-line change. Both are measurable with the harness already used for the baseline
(Lighthouse 13.8.0 on this machine, local build served on localhost, default mobile profile, twice
for variance).
