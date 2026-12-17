async function readAuditSession(page) {
  return page.evaluate(async () => {
    if (typeof db === "undefined" || !db.auth || typeof db.auth.getSession !== "function") {
      throw new Error("Audit session cleanup could not access Supabase Auth.");
    }
    const result = await db.auth.getSession();
    if (result.error) throw result.error;
    const session = result.data && result.data.session;
    if (!session) return null;
    if (!session.refresh_token || !db.supabaseUrl || !db.supabaseKey) {
      throw new Error("Audit session cleanup could not capture the refresh-token verification inputs.");
    }
    return {
      refreshToken: session.refresh_token,
      supabaseUrl: db.supabaseUrl,
      apiKey: db.supabaseKey
    };
  });
}

async function verifyRefreshTokenRevoked(session) {
  if (!session) return { checked: false, reason: "no-session-before-logout" };

  let response;
  let payload = null;
  try {
    response = await fetch(
      session.supabaseUrl.replace(/\/$/, "") + "/auth/v1/token?grant_type=refresh_token",
      {
        method: "POST",
        headers: {
          apikey: session.apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ refresh_token: session.refreshToken })
      }
    );
    payload = await response.json().catch(() => null);
  } catch (error) {
    throw new Error("Could not verify server-side audit-session revocation: " + error.message);
  }

  if (response.ok) {
    let cleanupStatus = null;
    if (payload && payload.access_token) {
      try {
        const cleanup = await fetch(
          session.supabaseUrl.replace(/\/$/, "") + "/auth/v1/logout?scope=local",
          {
            method: "POST",
            headers: {
              apikey: session.apiKey,
              Authorization: "Bearer " + payload.access_token
            }
          }
        );
        cleanupStatus = cleanup.status;
      } catch {
        cleanupStatus = "request-failed";
      }
    }
    throw new Error(
      "Audit logout cleared browser storage but the previous refresh token remained usable " +
      "(HTTP " + response.status + "). Follow-up cleanup status: " + cleanupStatus
    );
  }

  if (![400, 401].includes(response.status)) {
    throw new Error(
      "Audit refresh-token revocation could not be confirmed (HTTP " + response.status + ")."
    );
  }

  return { checked: true, revoked: true, status: response.status };
}

async function logoutAuditSession(page) {
  if (page.url() === "about:blank") return false;

  const sessionBeforeLogout = await readAuditSession(page);
  const loginForm = page.locator("#loginForm");
  if (await loginForm.isVisible().catch(() => false)) {
    if (sessionBeforeLogout) {
      throw new Error("Audit login form is visible while Supabase still has an active session.");
    }
    return false;
  }

  const logoutButton = page.locator(".logout-action:visible").first();
  if (await logoutButton.count() === 0) {
    throw new Error("Audit session cleanup could not find a visible logout control.");
  }

  const logoutResult = await page.evaluate(async () => {
    if (typeof handleLogout !== "function") {
      throw new Error("Audit session cleanup could not access the application logout handler.");
    }
    return await handleLogout();
  });

  if (logoutResult !== true) {
    throw new Error("Application logout handler did not confirm successful sign-out.");
  }

  await loginForm.waitFor({ state: "visible", timeout: 15000 });

  const stillAuthenticated = await page.evaluate(async () => {
    const result = await db.auth.getSession();
    if (result.error) throw result.error;
    return Boolean(result.data && result.data.session);
  });

  if (stillAuthenticated) {
    throw new Error("Supabase still reports an authenticated session after audit logout.");
  }

  await verifyRefreshTokenRevoked(sessionBeforeLogout);
  return true;
}

module.exports = { logoutAuditSession, verifyRefreshTokenRevoked };
