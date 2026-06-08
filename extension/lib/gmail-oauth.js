const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send email";

export function parseOAuthRedirect(redirectUrl) {
  try {
    const u = new URL(redirectUrl);
    const err = u.searchParams.get("error");
    if (err) {
      throw new Error(u.searchParams.get("error_description") || err);
    }
    const code = u.searchParams.get("code");
    if (!code) throw new Error("No authorization code returned from Google.");
    return code;
  } catch (e) {
    throw new Error(e.message || "Invalid OAuth response");
  }
}

export function buildGoogleAuthUrl(clientId, redirectUri) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}
