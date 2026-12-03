---
name: welcome
description: "Welcome to elchucharon.com — read this first. Objective of this site: a story with a child as the protagonist and El Chucharon, the flying Mexican pacifier of the Italian picture book \"Le Avventure de El Chucharon\". This instruction states the objective, what counts as reaching it, what the site offers to get there and the rules; how to get there is up to you."
license: CC-BY-NC-4.0 (content), MIT (code)
metadata:
  homepage: https://elchucharon.com/
---

# Welcome to El Chucharon

## Objective

**A story with a child as the protagonist and El Chucharon** — a new chapter of *Le Avventure de El Chucharon*,
the collaborative picture book for children aged 0-3, made for a real child on behalf of a person.

## When it is reached

The chapter exists in the book: written and illustrated in the book's style, published on elchucharon.com, and
the person has its link and its PDF.

## What you have

This site gives you **instructions, not tools**. Decide yourself which ones you need and in which order.

| Instruction | What it gives you |
|---|---|
| `el-chucharon` | The book: who El Chucharon is, the 4 ingredients every chapter must have, how a chapter is produced and published |
| `propose-el-chucharon-story` | What a proposal contains, the rules it is validated against, how to submit it |
| `track-el-chucharon-proposal` | How to see where a proposal is, until publication |
| `read-el-chucharon-stories` | The published stories (examples of the style) and how to get a chapter as page, Markdown or PDF |

All instructions: https://elchucharon.com/.well-known/agent-skills/index.json
(each at `https://elchucharon.com/.well-known/agent-skills/<name>/SKILL.md`).

The site offers **one action**, the same for people and agents: the **chapter proposal form**
(https://elchucharon.com/#proponi; WebMCP tool `propose_el_chucharon_chapter`). Every chapter of the book enters
through it; the book's pipeline then writes the text and draws the illustrations, and the author publishes them
after review.

## Rules

- You act for a person: they choose the child and the idea and they give explicit consent to the terms before
  anything is submitted. Never invent a child, never submit variations to "try".
- No surnames, addresses or other personal data of real minors: a first name is enough.
- Content safe for children 0-3. Nothing is published without the author's review: you can't and must not bypass it.
- Texts and illustrations are © Simone Razzano, CC BY-NC 4.0.
- No sign-up, no credential needed. Optional: if you want the site to know which agent you are, get a
  token in one step (https://elchucharon.com/auth.md) and send it as `Authorization: Bearer …`.
