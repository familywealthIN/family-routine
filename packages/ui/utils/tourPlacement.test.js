/* eslint-env jest */
/**
 * Where the tour card lands. The rule that matters: it is always fully inside
 * the safe area, whatever it is pointing at, or its buttons cannot be reached.
 */
const { placeTourCard } = require('./tourPlacement');

const phone = {
  left: 0, top: 47, width: 390, height: 763,
};
const desktop = {
  left: 0, top: 0, width: 1440, height: 900,
};
const card = { width: 340, height: 200 };
const box = (left, top, width, height) => ({
  left, top, width, height,
});

describe('placeTourCard', () => {
  it('centres a step that points at nothing', () => {
    expect(placeTourCard(null, card, desktop)).toEqual({ left: 550, top: 350, side: 'center' });
  });

  it('goes below the target when there is room', () => {
    expect(placeTourCard(box(130, 180, 130, 130), card, phone))
      .toEqual({ left: 25, top: 322, side: 'below' });
  });

  it('goes above a target at the foot of the screen', () => {
    expect(placeTourCard(box(10, 700, 370, 76), card, phone))
      .toEqual({ left: 25, top: 488, side: 'above' });
  });

  it('goes beside a target as tall as the screen', () => {
    expect(placeTourCard(box(0, 100, 260, 780), card, desktop)).toMatchObject({ left: 272, side: 'right' });
    expect(placeTourCard(box(1180, 100, 260, 780), card, desktop)).toMatchObject({ left: 828, side: 'left' });
  });

  it('sits over the bottom of a target with no room on any side', () => {
    const place = placeTourCard(box(10, 134, 370, 588), card, phone);
    expect(place).toEqual({ left: 25, top: 594, side: 'over' });
  });

  it('never leaves the safe area', () => {
    const targets = [
      box(-6, 58, 402, 80), box(287, 774, 109, 76), box(0, 0, 390, 844), box(380, 400, 10, 10),
    ];
    targets.forEach((target) => {
      const { left, top } = placeTourCard(target, card, phone);
      expect(left).toBeGreaterThanOrEqual(16);
      expect(left + card.width).toBeLessThanOrEqual(390 - 16);
      expect(top).toBeGreaterThanOrEqual(47 + 16);
      expect(top + card.height).toBeLessThanOrEqual(47 + 763 - 16);
    });
  });
});
