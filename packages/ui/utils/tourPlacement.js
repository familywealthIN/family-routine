/**
 * Where a guided-tour card goes, given the control it is explaining.
 *
 * Pure geometry, in viewport pixels, so the placement can be tested without a
 * layout engine. Below the target is the natural reading order; above, right and
 * left follow. When the target is too big for any side to have room (the phone's
 * focus card), the card sits over it at the bottom of the screen: in thumb reach,
 * and clear of the top of the target, which is what names it.
 */

const clamp = (value, min, max) => Math.max(min, Math.min(value, Math.max(min, max)));

/**
 * @param {?{left, top, width, height}} target null centres the card
 * @param {{width, height}} card
 * @param {{left, top, width, height}} safe the area the card may use, with the
 *   notch and home indicator already taken off
 * @param {{gap?: number, margin?: number}} [options]
 * @returns {{left: number, top: number, side: string}}
 */
export function placeTourCard(target, card, safe, { gap = 12, margin = 16 } = {}) {
  const minX = safe.left + margin;
  const minY = safe.top + margin;
  const maxX = safe.left + safe.width - margin;
  const maxY = safe.top + safe.height - margin;
  const atX = (left) => clamp(left, minX, maxX - card.width);
  const atY = (top) => clamp(top, minY, maxY - card.height);

  if (!target) {
    return {
      left: atX((minX + maxX - card.width) / 2),
      top: atY((minY + maxY - card.height) / 2),
      side: 'center',
    };
  }

  const right = target.left + target.width;
  const bottom = target.top + target.height;
  const centredLeft = atX(target.left + (target.width - card.width) / 2);
  const centredTop = atY(target.top + (target.height - card.height) / 2);

  if (bottom + gap + card.height <= maxY) {
    return { left: centredLeft, top: bottom + gap, side: 'below' };
  }
  if (target.top - gap - card.height >= minY) {
    return { left: centredLeft, top: target.top - gap - card.height, side: 'above' };
  }
  if (right + gap + card.width <= maxX) {
    return { left: right + gap, top: centredTop, side: 'right' };
  }
  if (target.left - gap - card.width >= minX) {
    return { left: target.left - gap - card.width, top: centredTop, side: 'left' };
  }
  return { left: centredLeft, top: atY(maxY - card.height), side: 'over' };
}

export default placeTourCard;
