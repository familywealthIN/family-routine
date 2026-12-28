/**
 * Whether this account still has the Home tour coming.
 *
 * The setup wizard owes it and Home settles it once the user finishes or skips
 * it, so accounts older than the tour never see it uninvited (About has a link).
 * The value is the account's email, not a flag: another account signing in on
 * the same device must not inherit it.
 */
export const HOME_TOUR_KEY = 'home-tour-owed-to';

export function oweHomeTour(email) {
  if (!email) return;
  try {
    localStorage.setItem(HOME_TOUR_KEY, email);
  } catch (e) { /* no storage: the tour is a nicety, the wizard must still finish */ }
}

export function isHomeTourOwed(email) {
  try {
    return !!email && localStorage.getItem(HOME_TOUR_KEY) === email;
  } catch (e) {
    return false;
  }
}

export function settleHomeTour() {
  try {
    localStorage.removeItem(HOME_TOUR_KEY);
  } catch (e) { /* best effort */ }
}
