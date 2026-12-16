# Company pages

The template that renders one Pharmandi company page from one company record, the harness it draws
with, and the records it renders. This directory is the single home of the page work: it was written
in a scratch directory with no history, and is committed here so it cannot be lost.

## What is here

- `template/co_page.py` - the page. `render(record)` returns one complete page in Arabic and English:
  header, logo, hero photo, fact strip, about, capability, products, photographs, contact details,
  the claim path and the data sources. Nothing in it knows any company's name.
- `template/co_edit.py` - the screen a claimed company lands on. **Preview only: it saves nothing.**
  It renders the same record as editable fields; there is no write path in it yet.
- `template/build.py`, `template/chip.py` - the harness both of the above import: the site CSS, the
  bilingual `T()` helper, the icon set and the footer.
- `records/` - the 161 company records, one JSON per company. This is the same data the company cards
  are built from. It is the single source: if a card and a page disagree, one of them is reading a copy.
- `samples/` - the three records the first pages were made from by hand (Amoun, EVA, Sigma). They are
  richer than most of `records/` because their sections were sourced one by one from the companies' own
  sites. They are kept as the reference of what a full page looks like.

## Rules the template already follows

- A block whose fields are empty is left out entirely, so a company with no published phone gets a
  shorter page, not a page with gaps. Nothing is filled in to make a page look complete.
- A page draws the badge only when the record carries one, and no record in `records/` does. The badge
  is the owner's to give; a record cannot grant it.
- Every fact on a page comes from the company's own site, and the sources block lists the URLs.

## Rendering

```
python3 company-pages/template/co_page.py \
  --records company-pages/records --out /tmp/company-pages-preview --prefix ""
```

`--prefix` defaults to `co-` (the preview filenames); the site build passes an empty prefix so the page
lands at `co/<slug>.html`. The script prints, per company, which blocks it produced and which were
missing - that list is how we know what a company's page will actually contain.

## Where the renders are

`/downloads/company-pages-preview/83-...png` through `91-company-edit-screen-ar-1280.png`.
