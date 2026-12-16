async function logoutAuditSession(page) {
  if (page.url() === 'about:blank') return false;

  const loginForm = page.locator('#loginForm');
  if (await loginForm.isVisible().catch(() => false)) return false;

  const logoutButton = page.locator('.logout-action:visible').first();
  if (await logoutButton.count() === 0) {
    throw new Error('Audit session cleanup could not find a visible logout control.');
  }

  const logoutResult = await page.evaluate(async () => {
    if (typeof handleLogout !== 'function') {
      throw new Error('Audit session cleanup could not access the application logout handler.');
    }
    return await handleLogout();
  });

  if (logoutResult !== true) {
    throw new Error('Application logout handler did not confirm successful sign-out.');
  }

  await loginForm.waitFor({ state: 'visible', timeout: 15000 });

  const stillAuthenticated = await page.evaluate(async () => {
    if (typeof db === 'undefined' || !db.auth || typeof db.auth.getSession !== 'function') {
      throw new Error('Audit session cleanup could not verify the Supabase auth state.');
    }
    const result = await db.auth.getSession();
    if (result.error) throw result.error;
    return Boolean(result.data && result.data.session);
  });

  if (stillAuthenticated) {
    throw new Error('Supabase still reports an authenticated session after audit logout.');
  }

  return true;
}

module.exports = { logoutAuditSession };
