"use client";

import { useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";

export default function ContactForm({ strings: t }: { strings: UiStrings }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: data.get("name"), email: data.get("email"), message: data.get("message") }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; stored?: boolean; error?: string };
      if (res.ok && body.ok && body.stored !== false) {
        setStatus(t.contactStored);
        form.reset();
      } else if (res.status === 400) {
        setStatus(t.contactInvalid);
      } else {
        setStatus(t.contactFailed);
      }
    } catch {
      setStatus(t.contactFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ss-form" onSubmit={send} data-shipsite-contact>
      <div className="ss-field">
        <label htmlFor="contact-email">{t.contactEmail}</label>
        <input id="contact-email" name="email" type="email" required autoComplete="email" />
      </div>
      <div className="ss-field">
        <label htmlFor="contact-message">{t.contactMessage}</label>
        <textarea id="contact-message" name="message" rows={6} required />
      </div>
      <div className="ss-form-actions">
        <button className="ss-button ss-primary" type="submit" disabled={busy} aria-busy={busy}>
          {busy ? t.contactSending : t.contactSend}
        </button>
        <p data-shipsite-status role="status" aria-live="polite" className="ss-form-status">{status ?? ""}</p>
      </div>
    </form>
  );
}
