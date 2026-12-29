"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CheckoutResponse, CheckoutStatus } from "@/app/api/checkout/route";
import { useCart } from "@/lib/cart-context";
import { CONTACT_FIELDS, contactError, contactErrors, EMPTY_CONTACT, type Contact, type ContactErrors } from "@/lib/checkout/contact";
import type { LineIssue } from "@/lib/checkout/pricing";
import type { ShippingRate } from "@/lib/checkout/shipping";
import type { SalesTaxRule } from "@/lib/checkout/tax";
import { orderTotals } from "@/lib/checkout/totals";
import { formatCents } from "@/lib/money";
import { CardFields } from "./CardFields";
import { CARD_FIELDS, type CardErrors, type CardForm, type CloverSettings, type TokenResult } from "./clover-sdk";
import { ContactForm } from "./ContactForm";
import { OrderSummary } from "./OrderSummary";

interface CheckoutSettings {
  testMode: boolean;
  clover: CloverSettings;
  shippingRates: ShippingRate[];
  salesTax: SalesTaxRule[];
}

/** Remembers an order whose payment hasn't been confirmed, so a refresh can't lead to paying twice. */
const UNCONFIRMED_KEY = "otp-unconfirmed-order";

const MESSAGES: Partial<Record<CheckoutStatus, string>> = {
  declined: "Your card wasn't accepted, and you haven't been charged. Check the card details or use a different card.",
  unpaid: "The payment didn't go through, and you haven't been charged. Please try again.",
  too_many_tries: "Too many payment attempts. You haven't been charged. Please wait an hour before trying again.",
  total_changed: "The total changed while this page was open. You haven't been charged. Refresh the page to see the new total.",
  closed: "Online checkout just closed. You haven't been charged.",
};
const NOT_CHARGED = "We couldn't take the payment. You haven't been charged. Please try again in a minute.";
const UNCONFIRMED =
  "We can't confirm your payment yet. Please don't pay again. Refresh this page in a few minutes to check.";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function readUnconfirmed(): string | null {
  try {
    return window.localStorage.getItem(UNCONFIRMED_KEY);
  } catch {
    return null;
  }
}

function saveUnconfirmed(orderId: string | null) {
  try {
    if (orderId) window.localStorage.setItem(UNCONFIRMED_KEY, orderId);
    else window.localStorage.removeItem(UNCONFIRMED_KEY);
  } catch {
    // storage unavailable: the server still recognises a repeated order while this page is open
  }
}

/** Asks our server, which asks Clover, until there's a definite answer or four minutes have passed. */
async function findOutcome(orderId: string): Promise<CheckoutStatus> {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(`/api/checkout/status?order=${orderId}`, { cache: "no-store" });
      const { status } = (await response.json()) as CheckoutResponse;
      if (status === "paid" || status === "unpaid") return status;
    } catch {
      // offline or a bad connection
    }
    await wait(3000);
  }
  return "processing";
}

function describeIssue(issue: LineIssue): string {
  if (issue.kind === "price_changed") return `is now ${formatCents(issue.unitPriceCents ?? 0)}.`;
  if (issue.kind === "unavailable") return "can't be bought online right now.";
  return issue.available ? `has only ${issue.available} left.` : "just sold out.";
}

export function CheckoutFlow({ settings, setupNeeded }: { settings: CheckoutSettings | null; setupNeeded: string[] }) {
  const router = useRouter();
  const { lines, subtotalCents, hydrated, applyIssues } = useCart();
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT);
  const [fieldErrors, setFieldErrors] = useState<ContactErrors>({});
  const [cardErrors, setCardErrors] = useState<CardErrors>({});
  const [cardForm, setCardForm] = useState<CardForm | null>(null);
  const [shippingId, setShippingId] = useState(settings?.shippingRates[0].id);
  const [phase, setPhase] = useState<"ready" | "paying" | "confirming" | "unconfirmed">("ready");
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<LineIssue[]>([]);
  // The same purchase keeps its order id across retries. A different cart or address gets a new one.
  const order = useRef<{ id: string; contents: string } | null>(null);

  function showOutcome(orderId: string, { status, issues: changes }: CheckoutResponse) {
    if (status === "paid") {
      saveUnconfirmed(null);
      router.push(`/checkout/success?order=${orderId}`);
      return; // stay disabled until the receipt opens
    }
    if (status === "processing") {
      setPhase("unconfirmed");
      setError(UNCONFIRMED);
      return;
    }
    saveUnconfirmed(null);
    if (status === "order_changed") order.current = null;
    if (changes) setIssues(changes);
    else setError(MESSAGES[status] ?? NOT_CHARGED);
    setPhase("ready");
  }

  async function confirm(orderId: string) {
    setPhase("confirming");
    showOutcome(orderId, { status: await findOutcome(orderId) });
  }

  const resume = useEffectEvent((orderId: string, status: CheckoutStatus) => {
    if (status !== "unpaid") return showOutcome(orderId, { status });
    saveUnconfirmed(null); // nothing was charged, so there's nothing to tell them
    setPhase("ready");
  });

  const open = settings !== null;
  useEffect(() => {
    const unconfirmed = open && readUnconfirmed();
    if (!unconfirmed) return;
    // Someone who refreshed or came back mid-payment: find out before letting them pay again.
    let left = false;
    void (async () => {
      setPhase("confirming");
      const status = await findOutcome(unconfirmed);
      if (left) return;
      resume(unconfirmed, status);
    })();
    return () => {
      left = true;
    };
  }, [open]);

  if (!hydrated) return <div className="py-24" aria-busy="true" />;

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <h1 className="font-display text-xl font-bold text-ink">Your cart is empty.</h1>
        <p className="font-body text-sm text-ink-soft">Add a book before checking out.</p>
        <Link
          href="/"
          className="inline-flex h-12 items-center bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange"
        >
          Shop books
        </Link>
      </div>
    );
  }

  const shipping = settings?.shippingRates.find((rate) => rate.id === shippingId);
  const totals = settings && shipping ? orderTotals(lines, shipping, contact.state, settings.salesTax) : null;
  const changed = issues.flatMap((issue) => {
    const line = lines.find((l) => l.lineId === issue.lineId);
    return line ? [{ issue, title: line.title }] : [];
  });
  const busy = phase !== "ready";

  async function pay(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !cardForm || !shipping || !totals) return;
    setError(null);

    const invalid = contactErrors(contact);
    setFieldErrors(invalid);
    const firstInvalid = CONTACT_FIELDS.find((field) => invalid[field]);
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }

    setPhase("paying");
    const card = await Promise.race<TokenResult>([cardForm.createToken().catch(() => null), wait(90_000).then(() => null)]);
    if (!card?.token) {
      const problems = card?.errors ?? {};
      setCardErrors(problems);
      const shown = CARD_FIELDS.find(({ type }) => problems[type]);
      if (shown) document.getElementById(shown.id)?.scrollIntoView({ block: "center" });
      else setError("Clover couldn't read that card. You haven't been charged. Check the card details and try again.");
      setPhase("ready");
      return;
    }

    const purchase = {
      lines: lines.map(({ lineId, quantity, unitPriceCents }) => ({ lineId, quantity, unitPriceCents })),
      contact,
      shippingId: shipping.id,
      totalCents: totals.totalCents,
    };
    const contents = JSON.stringify(purchase);
    if (order.current?.contents !== contents) order.current = { id: crypto.randomUUID(), contents };
    const orderId = order.current.id;

    saveUnconfirmed(orderId);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...purchase, orderId, cardToken: card.token }),
      });
      const result = (await response.json()) as Partial<CheckoutResponse>;
      if (!result.status || result.status === "processing") throw new Error("no definite answer");
      showOutcome(orderId, { ...result, status: result.status });
    } catch {
      // The payment may have gone through all the same. Never assume it didn't.
      await confirm(orderId);
    }
  }

  return (
    <form onSubmit={pay} noValidate className="mx-auto flex max-w-[640px] flex-col gap-6">
      <div>
        <h1 className="mb-1 font-display text-2xl font-bold text-ink">Review your order</h1>
        {settings && (
          <p className="font-body text-sm text-ink-soft">Clover processes your card. We never see the number.</p>
        )}
      </div>

      {(phase === "confirming" || phase === "unconfirmed") && (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          {phase === "confirming" ? "We're checking whether your payment went through. Please don't pay again." : UNCONFIRMED}
        </p>
      )}

      {settings?.testMode && (
        <p role="note" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Test checkout. Nobody is charged and nothing ships. Pay with Clover&apos;s test card 4242 4242 4242 4242, any
          future date and any security code.
        </p>
      )}

      <OrderSummary
        lines={lines}
        subtotalCents={subtotalCents}
        quote={totals && shipping ? { totals, shipping, stateChosen: contact.state !== "" } : null}
      />

      {settings ? (
        <>
          <section aria-labelledby="shipping-heading" className="flex flex-col gap-4">
            <h2 id="shipping-heading" className="font-display text-xl font-bold text-ink">
              Contact and shipping
            </h2>
            <ContactForm
              contact={contact}
              errors={fieldErrors}
              onChange={(field, value) => {
                setContact((current) => ({ ...current, [field]: value }));
                if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: contactError(field, value) }));
              }}
              onBlur={(field) => {
                if (contact[field]) setFieldErrors((current) => ({ ...current, [field]: contactError(field, contact[field]) }));
              }}
            />
            {settings.shippingRates.length > 1 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 font-body text-xs font-semibold uppercase tracking-wide text-ink-soft">Shipping</legend>
                {settings.shippingRates.map((rate) => (
                  <label key={rate.id} className="flex min-h-12 items-center gap-3 border border-line bg-cream px-3 font-body text-sm text-ink">
                    <input
                      type="radio"
                      name="shipping"
                      value={rate.id}
                      checked={rate.id === shippingId}
                      onChange={() => setShippingId(rate.id)}
                      className="accent-teal"
                    />
                    <span className="flex-1">{rate.label}</span>
                    <span className="tabular font-semibold">{formatCents(rate.amountCents)}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </section>

          <section aria-labelledby="card-heading" className="flex flex-col gap-4">
            <h2 id="card-heading" className="font-display text-xl font-bold text-ink">
              Card
            </h2>
            <CardFields settings={settings.clover} errors={cardErrors} onErrors={setCardErrors} onReady={setCardForm} />
          </section>

          {changed.length > 0 && (
            <div role="alert" className="flex flex-col gap-3 border border-tomato-red bg-cream-high px-4 py-3">
              <ul className="flex flex-col gap-1 font-body text-sm text-ink">
                {changed.map(({ issue, title }) => (
                  <li key={issue.lineId}>
                    <strong>{title}</strong> {describeIssue(issue)}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  applyIssues(issues);
                  setIssues([]);
                }}
                className="h-11 self-start border border-ink px-5 font-body text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-cream"
              >
                Update my cart
              </button>
            </div>
          )}

          {error && (
            <p role="alert" className="font-body text-sm font-semibold text-tomato-red">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !cardForm || changed.length > 0}
            className="h-12 bg-ink px-8 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange disabled:opacity-60"
          >
            {phase === "paying" ? "Taking your payment…"
              : phase === "confirming" ? "Confirming your payment…"
              : `Pay ${formatCents(totals?.totalCents ?? subtotalCents)}`}
          </button>
        </>
      ) : (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Online checkout isn&apos;t open yet. Your cart will stay saved on this device.
          {setupNeeded.length > 0 && (
            <span className="mt-1 block text-ink-soft">Preview only. Still missing: {setupNeeded.join(", ")}.</span>
          )}
        </p>
      )}
    </form>
  );
}
