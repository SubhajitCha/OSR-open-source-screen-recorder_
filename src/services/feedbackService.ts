export interface FeedbackPayload {
  name: string;
  email: string;
  topic: string;
  subject: string;
  message: string;
  honeypot?: string;
}

export interface FeedbackResult {
  ok: boolean;
  error?: string;
}

const FEEDBACK_ENDPOINT = (
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_FEEDBACK_SCRIPT_URL || ''
).trim();

/**
 * Submits feedback to a Google Apps Script Web App.
 * Uses `text/plain` + `mode: 'no-cors'` because Apps Script responds with a
 * 302 redirect that standard CORS preflight blocks on static sites.
 */
export async function submitFeedbackToAppsScript(
  payload: FeedbackPayload
): Promise<FeedbackResult> {
  // Silently ignore bot submissions that fill the hidden honeypot field
  if (payload.honeypot && payload.honeypot.trim().length > 0) {
    return { ok: true };
  }

  if (!FEEDBACK_ENDPOINT) {
    return {
      ok: false,
      error:
        'Feedback endpoint is not configured yet (missing VITE_FEEDBACK_SCRIPT_URL).',
    };
  }

  try {
    await fetch(FEEDBACK_ENDPOINT, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        name: payload.name.trim(),
        email: payload.email.trim(),
        topic: payload.topic,
        subject: payload.subject.trim(),
        message: payload.message.trim(),
        pageUrl: typeof window !== 'undefined' ? window.location.href : '',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        submittedAt: new Date().toISOString(),
      }),
    });

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Network error while sending feedback. Please try again.',
    };
  }
}
