// The contact form posts to the contact-submit Netlify function, which is
// the only writer of contact_submissions (#126). There is deliberately no
// direct-insert fallback: anon INSERT was dropped in migration 018, and a
// browser-side insert would bypass the function's origin check, rate
// limit, Turnstile check and email alert.
export const submitContactForm = async (data) => {
  let response;
  try {
    response = await fetch('/.netlify/functions/contact-submit', {
      method: 'POST',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...data,
        turnstileToken: data.turnstileToken || '',
      }),
    });
  } catch {
    // Timeout/network failure is ambiguous: the function may already have
    // saved the message; report failure and let the visitor retry.
    return { success: false, error: 'Network error. Please check your connection and try again.' };
  }

  if (response.ok) {
    return { success: true };
  }

  const payload = await response.json().catch(() => ({}));
  return {
    success: false,
    error: payload.error || 'Failed to send message. Please try again.',
    code: payload.code || '',
    field: payload.field || '',
  };
};
