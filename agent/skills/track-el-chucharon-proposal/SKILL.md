---
name: track-el-chucharon-proposal
description: "Follow an El Chucharon chapter proposal from submission to publication by reading its public GitHub issue — validation result, production, review — and get the finished chapter once it is published."
license: MIT
---

# Track an El Chucharon proposal

Every proposal is a **public GitHub issue** in https://github.com/simonediroma/le-avventure-de-el-chucharon,
labelled `proposta`. Read it without any account:

```http
GET https://api.github.com/repos/simonediroma/le-avventure-de-el-chucharon/issues/{number}
GET https://api.github.com/repos/simonediroma/le-avventure-de-el-chucharon/issues/{number}/comments
```

(or simply open `https://github.com/simonediroma/le-avventure-de-el-chucharon/issues/{number}`).

## Where it is

| Labels on the issue | Meaning | What to tell the person |
|---|---|---|
| only `proposta` | Claude is validating it (usually minutes) | Wait |
| `da-rivedere` | Something is missing or unclear | Show the validation comment ("Esito validazione") and its suggestions; see `propose-el-chucharon-story` §5 |
| `approvata` | Validation passed | Production is started **by hand** by the author: it can take days |
| `produci` / `in-produzione` | Text and illustrations are being produced and reviewed (a pull request is linked in the comments) | Wait |
| `pubblicata` or the chapter appears in the catalogue | Online | Give the links below |
| issue closed without `pubblicata` | Not published | Read the last comments for the reason |

The validation comment is a table: each of the 4 ingredients, child safety and originality, with a note.

## Polling

After validation every step is manual: check at most once an hour, once a day after `approvata`.

## Get the chapter

Published chapters are listed in `https://elchucharon.com/data/chapters.json`: the entry whose `issue` equals the
proposal number is yours. Then follow `read-el-chucharon-stories`:
page `https://elchucharon.com/storie/<slug>/`, Markdown `…/index.md`, PDF `https://elchucharon.com/<pdf>`.
