/**
 * Where a select menu attaches. Inside a PatternFly modal it attaches to the
 * modal's focus trap (the parent of the `role="dialog"` box), so the trap lets
 * the menu's search input keep focus; WebKit otherwise moves focus back into
 * the modal and typed text is lost. The focus trap fills the viewport, so the
 * menu is not clipped by the modal box. Elsewhere it attaches to the body.
 */
export function getMenuAppendTarget(toggleId: string | undefined): HTMLElement {
  if (!toggleId) return document.body;
  const dialog = document.getElementById(toggleId)?.closest('[role="dialog"]');
  return dialog?.parentElement ?? document.body;
}
