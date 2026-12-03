---
name: track-el-chucharon-proposal
description: Follow an El Chucharon story proposal from submission to publication — read its validation result, know which step it is in and get the finished story (web page, Markdown, PDF) once it is published.
license: MIT
metadata:
  api: https://api.elchucharon.com/openapi.json
---

# Track an El Chucharon proposal

```http
GET https://api.elchucharon.com/proposte/{number}
```

Response:

```json
{
  "number": 42,
  "stage": "approvata",
  "next": "What happens next, in Italian",
  "url": "https://github.com/simonediroma/le-avventure-de-el-chucharon/issues/42",
  "validation": "Markdown table with the validation result and suggestions, or null",
  "published": null
}
```

| `stage` | Meaning | What to do |
|---|---|---|
| `in_validazione` | Claude is validating (usually minutes) | Check again later |
| `da_rivedere` | Something is missing or unclear | Show `validation` to the person; resubmit with `propose-el-chucharon-story` and `"sostituisce": <number>` |
| `approvata` | Validation passed | Wait: production is started **by hand** by the author (can take days) |
| `in_coda_produzione` / `in_produzione` | Text and illustrations are being produced / reviewed | Wait |
| `pubblicata` | Online | Give the person `published.url` (page), `published.pdf` (illustrated PDF) |
| `chiusa` | Closed without publication | Tell the person; read the issue for the reason |

## Polling

The steps after validation are manual. Don't poll more than once an hour; once a day is plenty after `approvata`.
If you can, tell the person you will check back instead of waiting.

## Getting the story

When `stage` is `pubblicata`:
- Page: `published.url` · Markdown text: `published.markdown` · PDF to print: `published.pdf`
- A custom book with this and other chapters can be composed at https://elchucharon.com/#crea
  (see `read-el-chucharon-stories`).
