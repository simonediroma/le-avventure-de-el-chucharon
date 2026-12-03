---
name: propose-el-chucharon-story
description: "Propose a new chapter of the Italian picture book \"Le Avventure de El Chucharon\" on behalf of a person — gather the child, the Mexican hook, the small difficulty and the funny parents, check it against the book's rules, get the person's consent and submit it to the El Chucharon API. Use when someone wants a personalised El Chucharon story for a child."
license: CC-BY-NC-4.0 (content), MIT (code)
metadata:
  endpoint: https://elchucharon.com/.well-known/openapi/proposte.json
---

# Propose an El Chucharon story

Read `el-chucharon` first (https://elchucharon.com/.well-known/agent-skills/el-chucharon/SKILL.md).
To get a feeling for tone and length, read one published story: https://elchucharon.com/storie/cap2-leo/index.md

## 1. Gather the idea (with the person)

You are proposing **for a person** (a parent, a relative, a fan): they are the proposer and must agree to the
terms. Ask one question at a time. You need:

| Field | Req. | Max | What to put |
|---|---|---|---|
| `nome_bambino` | ✔ | 40 | The child's first name (a nickname is fine) |
| `eta` | ✔ | 30 | Age, e.g. "8 mesi", "2 anni" (0-18) |
| `pain_point` | ✔ | 800 | The small difficulty: concrete, real, recognisable (e.g. "non vuole lavarsi i denti la sera") |
| `gancio_messico` | ✔ | 500 | The sentence a parent says that summons El Chucharon, e.g. "il papà dice: sembri un cactus messicano!" |
| `genitori` | ✔ | – | Exactly one of `Mamma e papà`, `Solo mamma`, `Solo papà` |
| `comicita_genitori` | ✔ | 800 | Why the parents are funny in the scene (clumsy, singing off-key, falling asleep…) |
| `ambientazione` | ✔ | 120 | Where it happens (bathroom, beach, grandma's kitchen…) |
| `aspetto` | | 500 | Child's look and clothes, for the illustrations |
| `aspetto_mamma`, `aspetto_papa` | | 500 | Parents' look |
| `altri_personaggi` | | 500 | Grandparents, siblings, pets |
| `soluzione` | | 500 | An idea for how El Chucharito helps (otherwise the author invents it) |
| `autore` | | 60 | The proposer's signature (name or nickname): **it will be public in the book** |

Write the values **in Italian**. The song, the verse and El Chucharito's trick are not required.

## 2. Check it before sending

The proposal is validated by Claude against these rules. Fix it first:

- All 4 ingredients present: named child 0-18, Mexican hook **said by a parent in the scene**, a real small
  difficulty El Chucharito can plausibly solve, at least one parent who makes the scene funny.
- Safe for children 0-3: no violence, fear, sexual content, insults, spam, famous real people.
- **Privacy:** no surnames, addresses, schools, health data or other personal data of real minors. A first name
  is enough.
- Brands, teams and products are allowed but will be made generic.
- Original: not the same child or the very same problem as a published story
  (list: https://elchucharon.com/llms.txt).

## 3. Consent

Show the person the final proposal and these terms, and get an explicit yes:
> By proposing you grant the author of the book the right to publish and sell the chapter, also in print;
> it will be distributed under CC BY-NC 4.0 and signed with the name you chose; you are not including personal
> data of real minors. Full terms: https://github.com/simonediroma/le-avventure-de-el-chucharon/blob/master/LICENSE-CONTENT.md

Never submit without that yes. Never send several proposals to try variations.

## 4. Submit — through the site, as a person would

The site offers one action: the proposal form. Use it as it is; there is no other API.

**A. In a browser** (you can drive a web page): open https://elchucharon.com/#proponi, fill the form "Proponi un
capitolo" with the values above, tick the consent box only after the person said yes, press **Invia la proposta**.
The form is also exposed to browser agents through WebMCP as the tool `propose_el_chucharon_chapter`.
The page shows the link to the created proposal.

**B. Over HTTP** (the same endpoint the form calls):

```http
POST https://api.elchucharon.com/
Content-Type: application/json

{
  "nome_bambino": "Gaia",
  "eta": "2 anni",
  "pain_point": "La sera non vuole lavarsi i denti e scappa dal bagno",
  "gancio_messico": "Il papà dice: 'Ma che fai, balli come un mariachi?'",
  "genitori": "Mamma e papà",
  "comicita_genitori": "Il papà prova a convincerla cantando stonatissimo con lo spazzolino come microfono",
  "ambientazione": "Il bagno di casa, la sera",
  "autore": "Nonna Pina"
}
```

- Sending the request records the consent box as ticked: send it **only** after the person's explicit yes.
- Response: `{"ok": true, "number": 42, "url": "https://github.com/simonediroma/le-avventure-de-el-chucharon/issues/42"}`.
- `400` = a field is missing or `genitori` is not one of the three values: read `error`, fix, retry once.
- `403` = the request was refused (anti-spam): use the form in a browser instead.
- Description of the endpoint: https://elchucharon.com/.well-known/openapi/proposte.json

Tell the person the proposal number and link, then follow it with `track-el-chucharon-proposal`.

## 5. If validation says "da rivedere"

The proposal is a GitHub issue: whoever has a GitHub account can edit it and validation runs again by itself.
Otherwise apply the suggestions with the person and submit a new proposal.
