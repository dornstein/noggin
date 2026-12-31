---
title: Animation types
slug: "contributors/animation-types/"
---

# Animation types

> **In force since 2026-12-31.** Only David can agree to add, change, or remove a
> type. When he does, update this page and
> [words.md](https://github.com/dornstein/noggin/blob/main/docs/words.md) in the
> same change as the code.

When something in a noggin changes, an animation shows what changed. There are
six types. Each one tells the user a different thing, so choose by what
happened, not by how it looks.

## The six types

| Type | What it tells the user | What they see | What it needs |
|---|---|---|---|
| **Leave** | This is gone | It draws together where it is, and disappears | The thing itself |
| **Arrive** | This is new, and it came from there | Something comes out of a thing that stays where it is, crosses the panel, and opens out | A start and an end |
| **Travel** | This was there, and now it's here | It draws together in one place, crosses the panel, and opens out in another | A start and an end |
| **Replace** | This is now that | One thing turns into another without going anywhere | One place |
| **Slide** | These rows have a new place in the list | Rows glide from their old place to their new one | An old place and a new place |
| **React** | Something happened to this | A quick swell or spring, where it is | The thing itself |

Travel is a leave followed by an arrive, played as one. It has its own name
because it means something different: nothing is new, and nothing is gone.

Travel and arrive can also end at something that's already there. A travel that
ends at a state button or a chip doesn't open out: the thing takes it in, and
reacts. An arrive that ends at an item points out what caused its change, as when
finishing one item frees another.

Leave, arrive, and replace look different in each effect (Neuron, Living cell,
and Droplet). So does travel, because it's made of the first two. Slide and
react look the same in every effect.

## Choosing a type

Take the first one that fits:

1. **Is the same thing now somewhere else?** If it's a row that changed its
   place in the tree, slide. Otherwise, travel.
2. **Is it something new?** Arrive, out of whatever caused it.
3. **Is it gone?** Leave.
4. **Is it in the same place, but different?** Replace. If something else caused
   it, an arrive from that can come first.
5. **Is it unchanged, but part of what happened?** React.

Then add the supporting ones. If other rows have to make room or close a gap,
they slide. If something took in what travelled, or gave out what arrived, it
can react.

## Rules for every type

- **The change comes first.** The panel already shows the new state. An
  animation covers part of it for a moment, and always puts the page back when it
  ends, even if it's cut short.
- **One animation for each thing.** A new one about the same thing takes over
  from the last. If something changes again almost at once, it just changes.
- **Out of sight still counts.** If a start or an end is scrolled away, the edge
  of the list stands in for it.
- **The user's own chip never crosses the panel.** They know where they just
  acted, so it fades in. Everyone else's does cross.
- **Rows wait their turn.** Rows below something that's leaving don't slide until
  it has gone.
- **Nothing repeats what the user just did.** An item they dragged doesn't slide,
  because they already carried it there.
- **Looking at something else plays nothing.** That covers choosing another view
  and searching. Hiding or showing a state is the exception, because the state's
  button takes its items in or gives them back.
- **Only so many at once.** In a big change, the first few items animate. The rest
  just appear, change, or go.
- **Off means off.** Nothing plays when Animations is Off, or when the system
  asks for reduced motion.

The limits and timings are named constants in
[`ui/src/internal/effects/`](https://github.com/dornstein/noggin/tree/main/ui/src/internal/effects).

## What plays for each case

Each case is a demo in the panel, listed here by its title. "Also" is what
supports the main type. Other views can differ a little, because some have no
chips or no tree.

### Adding

| Demo | Main type | Also |
|---|---|---|
| Add an item above, below, last, or inside another | **Arrive**: a blank row, out of the item it was added from. Then **replace**: the field becomes the item once it's named | Slide |
| Change your mind about a new item | **Leave**: the blank row | Slide |
| Quick add an item, inside the selected item, or after it | **Travel**: the typed words, to the new row | Slide |
| Quick add an item you've hidden | **Travel**: the typed words, to the state's button | React: the button |
| Quick add into a folded item | **Travel**: the typed words, to the folded item | React: its icon |
| Paste a link to an item | **Arrive**: the link, out of the item it shows | Slide |

### Changing

| Demo | Main type | Also |
|---|---|---|
| Start an item | **Replace**: the state icon | |
| Rename an item | None. The user typed it, so they've seen it | |
| A chat renames an item | **Replace**: the title | React: a tint on the row |
| Move an item | **Slide** | |
| Finish an item another is waiting for | **Replace**: the finished item's icon. Then **arrive**: from it to each item it frees. Then **replace**: each freed item's icon | |
| Finish an item while done items are hidden; hide done items | **Travel**: the rows, to the state's button | React: the button. Slide |
| Show done items | **Arrive**: the rows, out of the state's button | Slide |
| Delete an item | **Leave** | Slide |

### Chats

"The strip" is the row of people and chats.

| Demo | Main type | Also |
|---|---|---|
| A new chat starts an item | **Arrive**: its chip, out of the strip | React: the strip's chip |
| A chat goes to another item | **Travel**: its chip only | |
| A chat adds an item | **Travel**: its chip leaves the old row, and opens out as the whole new row | Slide |
| A new chat adds an item | **Arrive**: the row, out of the strip | React: the strip's chip. Slide |
| A chat deletes the item it's on | **Travel**: the whole row draws together, and the chip opens out on the item it was on before | Slide |
| A chat goes quiet; a chat is archived | **Travel**: its chip, to the strip | React: the strip's chip |
| Start a new chat from an item | **Arrive**: a new chip in the strip, out of the item | React: the new chip |

### Cards

| Demo | Main type | Also |
|---|---|---|
| Run a skill on an item | **Arrive**: the card, out of the item | Slide |
| Run a skill on the whole noggin | **Arrive**: the card, out of the menu | |
| A chat asks about an item | **Arrive**: the card, out of the chat's chip | React: the chip. Slide |
| A new chat asks about an item; a chat asks about the whole noggin | **Arrive**: the card, out of the strip | React: the strip's chip. Slide, if it's in the list |
| Answer a chat's question; dismiss a card; a chat takes back its question | **Travel**: the card, to its chat's chip or the strip | React: the chip. Slide |

## Names in the code

A `Journey` is one leave, arrive, travel, or replace being played. `moments.ts`
decides which one a change needs, `stage.ts` plays it, and each effect draws it.

| Type | In the code |
|---|---|
| Leave | A `Journey` with a `leave`. Each effect draws it in its own `leave` |
| Arrive | A `Journey` with an `arrive`. Each effect draws it in its own `arrive` |
| Travel | A `Journey` with both. It has no code of its own |
| Replace | A `Journey` with a `replace`. Each effect draws it in its own `replace` |
| Slide | `slideRow` and `slideAway`, in `moves.ts` |
| React | `react`, in `page.ts`: `'spring'` for something that has just arrived, `'swell'` for something that takes in or gives off something else, `'tint'` for a renamed row |

Simple uses the same `Moments` and `Journey` framework, drawing its journeys in
the page instead of with WebGL.

## What doesn't follow this yet

- **The folder label at the top of the panel.** Also a replace and a react, done
  separately in CSS.

Motion that doesn't show a change to the noggin, such as the pulse on a chat
that's working or a menu fading in, isn't covered here.
