# RoutinePointsSheet

Organism: takes points from other routines, so that one routine fits into a full day.

A day has 100 points for all routines together. When they are given out, a new routine cannot be saved, and one that is already there cannot get more. This sheet opens over `RoutineEditorSheet` and makes the room without leaving it: the points this routine should get on top, every other routine below with a stepper, and a split that already works filled in.

## Props

| Prop | Type | Description |
| --- | --- | --- |
| `open` | Boolean | Shows the sheet. Every open starts over. |
| `shell` | String | `phone`, `tablet` or `desktop`: a bottom sheet on a phone, a 480px dialog otherwise. |
| `routineName` | String | The routine that needs the points. May be empty while it has no name yet. |
| `points` | Number | How many it should get. Can be changed in the sheet. |
| `room` | Number | What the day has for it before anything is taken. Below 0 when the day is over 100 already. |
| `routines` | Array | Every **other** routine: `{ id, name, time, points }`. |
| `taken` | Object | A split chosen earlier, `{ [id]: points }`, to go on from. |
| `saves` | Boolean | Confirming also saves the routine; the button says "Save routine" instead of "Use these points". |

## Events

| Event | Payload | When |
| --- | --- | --- |
| `confirm` | `{ points, moved: [{ id, name, from, to }] }` | The split is agreed. `moved` holds only the routines that change. |
| `close` | none | Closed without a choice. |

## Rules

- It only takes. A routine goes down to 1 point, and back up to what it had.
- The suggested split (`takePoints` in `utils/dayDial.js`) takes from the routines worth the most.
- Changing the wanted points makes a new suggestion until a row is set by hand. After that the rows stay, and "Suggest a split" appears.
- The button is off while points are missing, and the line beside it says how many.
- It saves nothing. `RoutineItemEditorContainer` lowers the other routines and then saves the routine.
