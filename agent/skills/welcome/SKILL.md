---
name: welcome
description: Welcome to elchucharon.com. Read this first. The purpose of this site is to let anyone — including an AI agent acting for a person — create a new chapter of "Le Avventure de El Chucharon", the collaborative Italian picture book, for a real child. This instruction says what the site is for and which instructions to follow, in order, to get the chapter made and then read it.
license: CC-BY-NC-4.0 (content), MIT (code)
metadata:
  homepage: https://elchucharon.com/
---

# Welcome to El Chucharon

**Purpose of this site:** turning a person's idea into a **new chapter** of *Le Avventure de El Chucharon* — an
illustrated book for children aged 0-3 where a flying Mexican pacifier helps a child overcome a small difficulty
of growing up. Anyone can propose a chapter, no account needed. The book's own pipeline writes the text,
draws the illustrations and, after the author's review, publishes it here.

This site exposes **instructions, not tools**. Everything you need to do is described in the skills below; the
only action you perform is the one the site already offers to everyone: **submitting a chapter proposal**.

## Your path

1. **Understand the book** — skill `el-chucharon`: who El Chucharon is, the 4 ingredients of every chapter,
   how a story is produced and published.
2. **Create the chapter proposal with the person** — skill `propose-el-chucharon-story`: collect the ingredients
   one question at a time, check them against the book's rules, get the person's explicit consent to the terms,
   then submit it through the site's proposal form or its endpoint, exactly as a human would.
3. **Follow it** — skill `track-el-chucharon-proposal`: the proposal is a public GitHub issue; validation takes
   minutes, production and publication are done by hand by the author.
4. **Get the chapter** — skill `read-el-chucharon-stories`: once published, the story is on the site as a page,
   as Markdown and as a printable PDF, and can be added to a personalised book.

All skills: https://elchucharon.com/.well-known/agent-skills/index.json
(each one at `https://elchucharon.com/.well-known/agent-skills/<name>/SKILL.md`).

## Ground rules

- You act **on behalf of a person**: they are the proposer, they choose, they consent. Never submit without
  their explicit yes, never submit variations to "try", never invent a child.
- No surnames, addresses or other personal data of real minors: a first name is enough.
- You never publish anything: the author of the book does, by hand.
- Texts and illustrations are © Simone Razzano, CC BY-NC 4.0.
