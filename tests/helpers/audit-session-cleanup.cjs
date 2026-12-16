async function logoutAuditSession(page) {
  const logoutButton = page.getByRole('button', { name: '登出' });
  const isVisible = await logoutButton.isVisible().catch(() => false);
  if (!isVisible) return false;

  await logoutButton.click();
  await page.locator('#loginForm').waitFor({ state: 'visible', timeout: 15000 });
  return true;
}

module.exports = { logoutAuditSession };
