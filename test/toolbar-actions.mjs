/** Follow the disclosure's aria-controls link in either the classic or grouped layout. */
export async function showToolbarAction(page, selector) {
  const action = page.locator(selector);
  const panel = await action.evaluate(button => button.closest('.toolbar-panel[hidden], #settings[hidden]')?.id);
  if (panel) await page.locator(`[aria-controls="${panel}"]`).click();
  await action.waitFor({ state: 'visible' });
  return action;
}

export async function clickToolbarAction(page, selector) {
  const action = await showToolbarAction(page, selector);
  await action.click();
}
