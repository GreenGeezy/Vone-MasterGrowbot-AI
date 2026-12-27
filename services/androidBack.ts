/** Buttons that already leave a page, close a window, or go one step back. */
const BACK_TARGETS = '[data-back], [aria-label="Back"], [aria-label^="Back to"], [aria-label^="Close"]';

function isShown(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

/**
 * The phone's Back button presses the same button a person would tap: an open window first, then the page.
 * Returns true when something was there to press, even if it is busy right now.
 */
export function pressOnScreenBack(root: Document = document): boolean {
  const windows = Array.from(root.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]')).filter(isShown);
  const scope: ParentNode = windows[windows.length - 1] || root;
  const targets = Array.from(scope.querySelectorAll<HTMLButtonElement>(BACK_TARGETS)).filter(isShown);
  const target = targets[targets.length - 1];
  if (target) {
    // A finished report that was never saved is not thrown away by one swipe.
    const question = target.dataset.backConfirm;
    if (!target.disabled && (!question || window.confirm(question))) target.click();
    return true;
  }
  return windows.length > 0;
}
