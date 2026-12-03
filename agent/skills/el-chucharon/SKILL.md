---
name: el-chucharon
description: What "Le Avventure de El Chucharon" is — a collaborative Italian picture book for small children about a flying Mexican pacifier — its characters, its fixed chapter structure and how anyone (including an AI agent on behalf of a person) can read the stories or propose a new one. Start here before using the other el-chucharon skills.
license: CC-BY-NC-4.0 (content), MIT (code)
metadata:
  homepage: https://elchucharon.com/
  source: https://github.com/simonediroma/le-avventure-de-el-chucharon
---

# Le Avventure de El Chucharon

An illustrated, **collaborative** book for children aged 0-3, read aloud by mum and dad. Written in **Italian**.
Site: https://elchucharon.com/ · Print copy: https://www.amazon.it/dp/B0H63PYG5S

## The story

El Chucharon is Elena's favourite pacifier ("ciuccio"). She loses it in the tall grass of the park; he wakes up
with one mission, finding his *Elenita*, but on the way he can't help stopping whenever a child is in trouble.
At the end of every chapter he disappears again: Elena is not there yet, the journey goes on.

**Who he is (canon, every chapter must respect it):**
- A pacifier: the mouth shield looks like a colourful sombrero, the ring like two very long moustaches.
- He **flies** ("arrivò volando El Chucharon").
- He **transforms**: he moves the sombrero onto his shoulders and becomes **El Chucharito** (moustaches up, lively
  eyes, beaming); transformed, he draws in the air with the sombrero (rainbows, pyramids, magic) to solve the problem.
- **Grown-ups never see him**: only children notice him; parents always look elsewhere.
- He is summoned when a parent, without knowing it, says something "Mexican".
- He sings to the tune of *La Cucaracha*: "El Chucharito, El Chucharito / …" (a new verse for every child).
- He speaks *quasi spagnolo*, half Italian and half Spanish: "¿Dónde está Elenita?", "¡Vamos a ver!",
  "Yo soy muy stanchito… ai ai ai aiaiai…".

## Every chapter has 4 ingredients

1. A **protagonist with a name** (0 to 18 years old).
2. A **Mexican hook** said by a parent, which makes El Chucharon arrive (e.g. "la tartaruga messicana").
3. A **small difficulty** of growing up that El Chucharito helps to overcome (tummy time, teething, not eating…).
4. The **parents** (or only mum, or only dad), who make the scene funny.

A chapter is 10 pages: cover with the child's name, a colouring page, full-page watercolour illustrations and
text pages. Text, song and illustrations are produced by the project's pipeline in the style of the book — the
proposer only provides the idea.

## What an agent can do

| Goal | Skill |
|---|---|
| Read the published stories, download PDFs | `read-el-chucharon-stories` |
| Propose a new story for a child | `propose-el-chucharon-story` |
| Follow a proposal until it is published | `track-el-chucharon-proposal` |

Skill catalog: https://elchucharon.com/.well-known/agent-skills/index.json
API: https://api.elchucharon.com/ (OpenAPI: https://api.elchucharon.com/openapi.json)

## How a story gets published

1. **Proposal** — via the site form or `POST https://api.elchucharon.com/proposte`; it becomes a public GitHub issue.
2. **Validation** — Claude checks the 4 ingredients, safety for small children and originality (minutes).
3. **Production** — started **by hand** by the book's author: Claude writes the text, Gemini the illustrations.
4. **Review and publication** — the author reviews and publishes **by hand**. Then the story is on the site.

No step after validation is automatic: an agent can propose and follow, never publish directly.

## Licence

Texts and illustrations © Simone Razzano, CC BY-NC 4.0. Proposers grant the author the right to publish and sell
the chapter (also in print) and are credited by the name they sign with. Terms:
https://github.com/simonediroma/le-avventure-de-el-chucharon/blob/master/LICENSE-CONTENT.md
