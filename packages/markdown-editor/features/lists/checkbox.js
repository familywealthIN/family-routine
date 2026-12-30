/** The to-do's box, the same element in the editor and in the view. */

export const BOX = 'rn-md-todo__box';

/**
 * A box is 16px and a finger can hit it from this far around it: 40px in all,
 * as in style.css. Less on the left, where the editor ends 10px from the box.
 */
const REACH = { left: 10, right: 14, up: 12, down: 12 };

/** What a screen reader calls the box: the text beside it. */
export const boxLabel = text => text.replace(/\s+/g, ' ').trim() || 'To-do';

/**
 * Lines are closer together than 40px, so the areas around two boxes overlap
 * and the browser gives a tap to the lower one. This gives it to the box that
 * is nearest. Call it for every click on a box; true means it was handled.
 */
export function passToNearest(event, root) {
  // Zero for a press of Space, and for the click made below.
  if (!event.detail) return false;
  const boxes = Array.from(root.querySelectorAll(`.${BOX}`)).map((box) => {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    return {
      box,
      isNear: x >= left - REACH.left && x <= right + REACH.right
        && y >= top - REACH.up && y <= bottom + REACH.down,
      distance: Math.abs(x - (left + right) / 2) + Math.abs(y - (top + bottom) / 2),
    };
  }).filter(({ isNear }) => isNear);
  if (!boxes.length) return false;
  const { box } = boxes.reduce((best, each) => (each.distance < best.distance ? each : best));
  if (box === event.target) return false;
  event.preventDefault();
  box.click();
  return true;
}
