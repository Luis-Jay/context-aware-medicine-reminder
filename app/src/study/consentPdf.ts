import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { CONSENT_SECTIONS, CONSENT_VERSION, MEDICATION_DISCLAIMER } from "./consentContent";

/**
 * Executed-consent PDF (Ch.III E "Copy of the executed consent form"):
 * consent text version, participant code, typed name, and consent timestamp.
 */

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

export function consentHtml(args: { participantCode: string; typedName: string; consentedAt: number }): string {
  const sections = CONSENT_SECTIONS.map((s) => `<h2>${escapeHtml(s.heading)}</h2><p>${escapeHtml(s.body)}</p>`).join("");
  const when = new Date(args.consentedAt);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; font-size: 12pt; color: #111; margin: 32px; line-height: 1.45; }
    h1 { font-size: 18pt; margin-bottom: 4px; } h2 { font-size: 13pt; margin: 18px 0 4px; }
    .meta { border: 1px solid #999; padding: 12px; margin: 16px 0; }
    .meta td { padding: 2px 12px 2px 0; vertical-align: top; }
    .disclaimer { font-style: italic; }
  </style></head><body>
    <h1>Executed Informed Consent Form</h1>
    <div>University of Santo Tomas · College of Information and Computing Sciences · Department of Computer Science</div>
    <table class="meta">
      <tr><td><b>Consent text version</b></td><td>${escapeHtml(CONSENT_VERSION)}</td></tr>
      <tr><td><b>Participant code</b></td><td>${escapeHtml(args.participantCode)}</td></tr>
      <tr><td><b>Typed name</b></td><td>${escapeHtml(args.typedName)}</td></tr>
      <tr><td><b>Consent recorded</b></td><td>${escapeHtml(when.toString())} (${when.toISOString()})</td></tr>
    </table>
    ${sections}
    <h2>Medication reminder disclaimer</h2><p class="disclaimer">${escapeHtml(MEDICATION_DISCLAIMER)}</p>
    <h2>Agreement</h2>
    <p>I have read this form, answered the comprehension questions correctly, and agree to take part. I typed my full name and tapped "I agree".</p>
  </body></html>`;
}

/** Renders the executed consent form to a PDF and opens the system share sheet to save it. */
export async function downloadConsentPdf(args: { participantCode: string; typedName: string; consentedAt: number }): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html: consentHtml(args) });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Save your consent form", UTI: "com.adobe.pdf" });
  }
}
