/** Patterns that hurt deliverability or look like phishing */
const SUSPICIOUS_MEET_LOOKUP =
  /https?:\/\/meet\.google\.com\/lookup\/[^\s)]+/gi;

/**
 * Replace fake Meet "lookup" URLs (often flagged as spam) with a legitimate link.
 */
export function sanitizeEmailBody(body) {
  let text = String(body || "")
    .replace(SUSPICIOUS_MEET_LOOKUP, "https://meet.google.com/new")
    .replace(/\r\n/g, "\n")
    .trim();

  const lines = text.split("\n");
  const nonEmpty = lines.filter((l) => l.trim());
  const onlyLink =
    nonEmpty.length <= 2 &&
    nonEmpty.every((l) => /^https?:\/\//i.test(l.trim()) || !l.trim());

  if (onlyLink && nonEmpty.length) {
    text = [
      "Hello,",
      "",
      "I wanted to follow up with you. Please reply to this email when you have a moment.",
      "",
      "If you would like to meet by video, you can use Google Meet:",
      "https://meet.google.com/new",
      "",
      "Best regards",
    ].join("\n");
  }

  return text;
}

export function buildDefaultCompose({ displayName, recipientName, senderName }) {
  const who = recipientName || displayName || "there";
  const sign = senderName?.trim() || "Best regards";

  return {
    subject: `Following up — ${who}`,
    body: [
      `Hi ${who},`,
      "",
      "I hope you are doing well. I am reaching out after finding your contact through GitHub.",
      "",
      "I would appreciate the chance to connect briefly. Please reply to this email at your convenience.",
      "",
      sign,
    ].join("\n"),
  };
}

export function textToSimpleHtml(text) {
  const escaped = String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222;">${escaped
    .split("\n")
    .map((line) => (line.trim() ? `<p>${line}</p>` : "<br/>"))
    .join("")}</div>`;
}

export function formatFromHeader(email, displayName) {
  const addr = String(email || "").trim();
  if (!addr) return addr;
  const name = String(displayName || "")
    .replace(/[<>"\r\n]/g, "")
    .trim();
  if (!name) return addr;
  return `"${name}" <${addr}>`;
}
