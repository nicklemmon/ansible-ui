/**
 * Where a select menu attaches. Inside a PatternFly modal it attaches to the
 * modal's focus trap (the parent of the `role="dialog"` box), so the trap lets
 * the menu's search input keep focus; WebKit otherwise moves focus back into
 * the modal and typed text is lost. The focus trap fills the viewport, so the
 * menu is not clipped by the modal box. Elsewhere it attaches to the body.
 *
 * It starts from the toggle element itself, not from its id: select ids are
 * not unique (toolbar filters use the filter key), so a lookup by id can find
 * a toggle on the page behind the modal.
 */
export function getMenuAppendTarget(toggle: Element | null | undefined): HTMLElement {
  const dialog = toggle?.closest('[role="dialog"]');
  return dialog?.parentElement ?? document.body;
}
