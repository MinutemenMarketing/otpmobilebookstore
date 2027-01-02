"use server";

import { addSubscriber, type SubscribeResult } from "./brevo";

export interface NewsletterState {
  status: SubscribeResult;
  /** What they typed, so a failed try doesn't empty the box. */
  email: string;
}

/** The signup form's action. It says "saved" only after Brevo shows the address on the list. */
export async function subscribeToNewsletter(
  _prev: NewsletterState | null,
  form: FormData,
): Promise<NewsletterState> {
  const typed = form.get("email");
  const email = typeof typed === "string" ? typed.slice(0, 254) : "";
  // People can't see this box. Bots fill it in.
  if (form.get("leave_blank")) return { status: "failed", email };
  return { status: await addSubscriber(typed), email };
}
