# Studio design rules

For `/compose` and everything in `src/studio/`. The rest of the site follows `README.md` and `DECISIONS.md`.

## The standard

Someone who sells kitchens for a living should look at the room and talk about the kitchen, not the software.
Judge every visual change from the `room` camera at 16:9, next to real Woodoo photos. Change one thing, look again.

## The room

- Light first, then shapes, then surfaces. A wrong light makes good wood look fake.
- The room is always closed: walls, ceiling, windows. Daylight needs something to bounce off.
- Lights share one scale. Windows are the main light. Lamps stay warm and weak by day. Do not tint a light to fix a finish.
- Cabinets are drawn at true size: 24 inch bases, 2 mm gaps, real rail widths from `src/config/site.ts`.
- Wood comes from Woodoo's own door photos (`scripts/make-studio-textures.py`). Grain runs up doors and along drawers.
- Verticals stay vertical, like an architectural photo.
- While something moves, speed wins. When it stops, the picture sharpens over a second or two, then drawing stops.

## The plan

- Positions come from the planner. Never type one by hand.
- Every edit goes through `planWithEdits`. If a piece does not fit, do not offer the move.
- A look changes the finishes. It never changes the visitor's walls.
- The link in the address bar always holds the whole kitchen. Old links must keep opening.

## Controls

- Tap a thing to change that thing. Choices for the whole room live in five tabs.
- Touch targets are 44 px or more. The room stays on screen while a phone visitor changes it.
- Text is at least 12 px and passes 4.5:1. Every choice works from a keyboard, including picking one piece (Cabinets, One piece at a time).
- Amber marks the selected piece and measurements. Nothing else.
- Say what changed in plain words. No invented prices, lead times or stock.
- With no 3D, the floor plan takes its place and everything except the photo and the 3D model still works.

## Before you ship

1. `npm run test:planner` and `npm run test:studio`.
2. Open all five layouts from the `room` camera, plus one evening room.
3. Try a real phone. Automated browsers have no graphics chip, so they cannot tell you how fast it feels.
