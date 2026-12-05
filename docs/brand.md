# Crib brand

<img src="brand/logo-on-light.svg" height="56" alt="crib">

## The idea

Crib is your home before you change it. You draw it, furnish it and walk through it on your own
computer, and nothing leaves that computer.

The look comes from that: a dark drawing board (ink) with a warm light left on (lamp).

## Name

- Write **Crib** in sentences. The wordmark is lowercase: **crib**.
- Never CRIB, C.R.I.B. or "the Crib app".

## Tagline

> Draw your home. Furnish it. Walk through it.

Short line, for a store listing or a social bio:

> Plans, furniture and photoreal renders, on your own machine.

## Logo

The mark is a house drawn the way a floor plan draws it, with its door ajar. The walls are lamp
amber. The door swing is blueprint blue: it is the one plan symbol in the drawing.

| File | Use |
|---|---|
| `brand/mark.svg` | App icon and favicon. The house on an ink tile. |
| `brand/logo-on-dark.svg` | Mark and wordmark, light text. For dark backgrounds. |
| `brand/logo-on-light.svg` | Mark and wordmark, ink text. For light backgrounds. |
| `brand/wordmark.svg` | "crib" on its own, outlined, using `currentColor`. |
| `brand/social-card.png` | 1280×640 link preview (GitHub: Settings → Social preview). |

Rules:

- Leave space around the logo at least as wide as the door (a quarter of the mark).
- Keep the wordmark at 69% of the mark's height, next to it, as in the files.
- Don't recolour, rotate, outline or add effects. On a photo, put the logo on an ink tile.
- Below 20 px, use the mark alone.

`apps/web/scripts/brand-assets.mjs` rebuilds the app icons, logos and social card from
`mark.svg` and `wordmark.svg`. In the app, use `<Logo>`, `<Mark>` and `<Wordmark>` from
`apps/web/src/ui/Logo.tsx`.

## Colour

| Name | Hex | Use |
|---|---|---|
| Ink | `#0F1115` | Background, the drawing board |
| Graphite | `#171A21` | Panels |
| Slate | `#1F232C` | Buttons and fields on panels |
| Line | `#2A2F3A` | Borders, grid |
| Paper | `#E8EAF0` | Text |
| Fog | `#9AA3B2` | Secondary text |
| **Lamp** | `#F5B942` | The brand colour. Primary actions, the current selection |
| **Blueprint** | `#4FB3FF` | Measurements, plan symbols, focus rings |
| Plaster | `#F4F1EA` | Light surfaces; also the default wall colour |
| Ok | `#5BD69A` | Success |
| Danger | `#F26D6D` | Destructive actions, errors |

Use lamp sparingly: one primary action per screen. Text on lamp is ink, never white.
The tokens live in `apps/web/src/index.css`.

## Type

- **Bricolage Grotesque** (ExtraBold, tracking −2%) for the wordmark, headlines and big numbers.
  *Bricolage* is French for DIY, which is what the app is for.
- **Inter** for everything else.

Both are open source (SIL OFL) and bundled with the app, so they work offline.

## Voice

Write like a friend who knows buildings.

- Plain words and real units: "2.4 m", "11 m²", not "spacious".
- Say what happens: "Saved", "Couldn't read this plan: set the scale first".
- No hype, no exclamation marks, no "magic".
- English and French are both first-class. Write the French first if you're adding UI text: it is
  the translation key (see `apps/web/src/lib/i18n.ts`).
