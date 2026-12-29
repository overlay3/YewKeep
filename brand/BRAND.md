# Yewkeep brand

**Every grave, accounted for.**

Yewkeep keeps the record for cemeteries. The people who use it are clerks, sextons, volunteers and funeral directors, and the people who read it are families. So the brand is calm, exact and easy to read.

The look comes from one place: a cemetery in the early morning, before the first burial of the day. Pale sky, wet grass, a dark yew, and the plot map on the clerk's desk.

Values live in `tokens.css`. Change them there, then run `python3 brand/build.py`, which copies them into the site and the app and repaints the images.

## Logo

- The wordmark and sprig are fixed. Don't redraw, stretch, outline or recolor them.
- On sky, frost and white: `wordmark.svg`. On yew: `wordmark-light.svg`, in white.
- Clear space on every side: the height of the "w". Smallest width: 96px on screen, 1 inch in print.
- The sprig stands alone where there's no room for the name: the app icon, the chat button, an avatar.

## Color

| Name | Value | Use |
|---|---|---|
| Yew | `#0B3A2C` | Text on sky, headings, everyday buttons, dark bands |
| Sky | `#CBDCE1` | The ground a page opens on; the selected or featured thing |
| Frost | `#F0F5F6` | Quiet sections; the app's desk |
| White | `#FFFFFF` | Records, forms, tables |
| Berry | `#A43A30` | The next step. Nothing else |
| Stone | `#3F5F7A` | Rights held |
| Moss | `#7F9B4E` | Available |
| Granite | `#AFBBB8` | Interred |
| Hatched | white and sky gray | Unknown |

**The berry rule.** The logo has one berry, and so does a screen. Berry marks the one thing to do next: the main button, the step you're on, the grave you searched for. If two things in view are berry, one of them is wrong. Other buttons are yew or outlined. In a list where every row has the same next step, use yew. A button that removes something is outlined, never berry.

**The four states.** A grave is interred, rights held, available or unknown. Those four colors mean the same thing on every map, list, chip and drawing. Each has its own lightness, so they can be told apart without color, and the state is always written next to it.

## Type

- **Besley** for headlines, names of cemeteries and large numbers. It's a Clarendon, the letter on old cemetery gates and section signs. Medium weight (500) at large sizes, semibold (600) under 24px. Never bold, never all caps.
- **Atkinson Hyperlegible Next** for everything else. The Braille Institute drew it so that similar letters and numbers can't be mistaken for each other. That matters when the difference between B-01-10 and B-10-01 is somebody's grave.
- Site text is 18px and app text is 17px. Nothing goes below 14px, apart from labels inside a drawing.
- Sentence case everywhere. No tracked-out capitals and no small label above a heading.

## Shape

- A **lot** is an upright rectangle with 2px corners. It marks steps, checks, states and counts.
- Tags have 3px corners, controls 5px and sheets 6px. There are no pills. The only round things are switches and the ring that points at a grave on a map.
- Groups of items are **plat sheets**: one ruled grid that shares its lines, not separate floating cards.
- Shadow is only for things that really sit on top: menus, dialogs, the live demo and the sheet of paper on a form page.

## Pattern

The pattern is a plat map: back-to-back rows of graves, a lane bending through them, room for the tree, and one berry lot. `site/src/lib/plat.js` draws it from the page's address, so every page header is its own ground. Use it on sky for page headers and on yew for closing bands. Don't put text over it.

## Illustration and photography

- The yew tree drawing is the hero. It sits on sky (`build.py` paints it) and bleeds off the edge of the page.
- Photos show grounds, tools and records in real light: early, overcast or frosty. No mourners, no staged hands on laptops, no readable names on real stones.

## Voice

- Plain words for clerks and sextons: "grave", "rights holder", "work order". Second person, active verbs, no exclamation marks.
- Say what a button does: "Save changes", "Issue a certificate", "Download the PDF".
- Never claim a feature that isn't built.
- With families, be direct and kind. Say what to do next, and don't sell.

| Say | Not |
|---|---|
| The right to a grave | Ownership of a plot |
| Interred | Occupied, filled |
| Unknown | Empty, probably free |
| Start for $0 | Sign up now! |

## Access

- Text has at least 4.5:1 contrast. The tightest pairs in use are the berry button edge on sky (4.6:1) and gray text on sky (5.5:1).
- Every control shows a 3px yew focus ring, white on yew grounds.
- Motion only answers something a person did, and stops when they ask for reduced motion.
