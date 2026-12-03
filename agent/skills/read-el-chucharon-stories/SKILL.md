---
name: read-el-chucharon-stories
description: "Find, read and download the published stories of \"Le Avventure de El Chucharon\" (Italian picture book for children 0-3) — catalogue, full text in Markdown, illustrated PDFs per chapter and the whole book. Use to read a story aloud, recommend one for a child's difficulty, or prepare a printable book."
license: CC-BY-NC-4.0 (content)
---

# Read El Chucharon stories

All content is in Italian, CC BY-NC 4.0 (non-commercial use, credit "Simone Razzano, Le Avventure de El Chucharon").

## Catalogue

- `https://elchucharon.com/llms.txt` — list of stories with the difficulty each one addresses.
- `https://elchucharon.com/data/chapters.json` — machine-readable catalogue: `chapters[]` with `slug`, `title`,
  `child`, `pain_point`, `mexico_hook`, `parents`, `author`, `pdf`, `pages[].image`; `pdf.completo` is the whole book.
- `https://elchucharon.com/llms-full.txt` — the text of every story in one file.

## One story

- Page: `https://elchucharon.com/storie/<slug>/`
- Markdown: `https://elchucharon.com/storie/<slug>/index.md` (or the page URL with `Accept: text/markdown`)
- Illustrated PDF: `https://elchucharon.com/pdf/<slug>.pdf`
- Page images: `https://elchucharon.com/media/<id>/pNN.jpg`

The prologue (`cap1-prologo`) and the epilogue (`cap5-epilogo`) frame the book; the other chapters can be read in
any order.

## Recommend a story

Match the child's difficulty with `pain_point` (e.g. teething → "I dentini di Sofia"). If no story fits, offer to
propose a new one for that child with `propose-el-chucharon-story`.

## Printable book

- Whole book: `https://elchucharon.com/pdf/libro-completo.pdf`
- Custom book: the person can choose chapters at https://elchucharon.com/#crea (the PDF is built in the browser).
  An agent can do the same by concatenating, in order, `chapters.json → pdf.inizio` (cover + prologue), the
  chosen chapters' `pdf` and `pdf.fine` (epilogue).
- Print copy: https://www.amazon.it/dp/B0H63PYG5S
