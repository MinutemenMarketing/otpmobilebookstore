"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { OptionsResponse } from "@/app/api/checkout/options/route";
import type { CheckoutResponse, CheckoutStatus } from "@/app/api/checkout/route";
import { useCart } from "@/lib/cart-context";
import { contactError, contactErrors, contactFields, EMPTY_CONTACT, type Contact, type ContactErrors } from "@/lib/checkout/contact";
import { deliversTo, needsAddress } from "@/lib/checkout/fulfillment";
import type { LineIssue } from "@/lib/checkout/pricing";
import type { PaymentState } from "@/lib/checkout/shopper";
import { orderTotals, type TaxRate } from "@/lib/checkout/totals";
import { formatCents } from "@/lib/money";
import { wasReceiptShown } from "./ClearCart";
import { ContactForm } from "./ContactForm";
import { OrderSummary } from "./OrderSummary";

interface CheckoutSettings {
  testMode: boolean;
  /** Live checkout, opened only for this browser. */
  privateTest: boolean;
  salesTax: TaxRate[];
}

export interface LastOrder {
  state: PaymentState;
  reference: string;
  /** What they typed before leaving Clover's page without paying. */
  unfinished: { contact: Contact; methodId: string | null } | null;
}

const RECEIPT = "/checkout/success";
const OUT_OF_AREA = "We don't deliver to this ZIP code.";
const MESSAGES: Partial<Record<CheckoutStatus, string>> = {
  processing: "We're waiting for Clover to confirm your last payment. Please don't pay again.",
  too_many_tries: "You've started too many checkouts. Please wait an hour before trying again.",
  total_changed: "The total changed while this page was open. Refresh the page to see the new total.",
  closed: "Online checkout just closed. You haven't been charged.",
};
const NO_PAGE = "We couldn't open Clover's payment page. You haven't been charged. Please try again in a minute.";
const NO_OPTIONS = "We couldn't work out shipping just now.";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function describeIssue(issue: LineIssue): string {
  if (issue.kind === "price_changed") return `is now ${formatCents(issue.unitPriceCents ?? 0)}.`;
  if (issue.kind === "unavailable") return "can't be bought online right now.";
  return issue.available ? `has only ${issue.available} left.` : "just sold out.";
}

export function CheckoutFlow({
  settings,
  lastOrder,
  setupNeeded,
}: {
  settings: CheckoutSettings | null;
  lastOrder: LastOrder | null;
  setupNeeded: string[];
}) {
  const router = useRouter();
  const { lines, subtotalCents, hydrated, applyIssues } = useCart();
  const [contact, setContact] = useState<Contact>(lastOrder?.unfinished?.contact ?? EMPTY_CONTACT);
  const [fieldErrors, setFieldErrors] = useState<ContactErrors>({});
  const [methodId, setMethodId] = useState(lastOrder?.unfinished?.methodId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<LineIssue[]>([]);
  // The same purchase keeps its order id across retries. A different cart or address gets a new one.
  const order = useRef<{ id: string; contents: string } | null>(null);
  // Shipping depends on what's in the cart, so the answer is kept with the cart it's for.
  const [options, setOptions] = useState<{ cart: string; answer: OptionsResponse } | null>(null);
  const [lookups, setLookups] = useState(0);

  // They paid, but closed the tab before seeing the receipt. Show it before they buy the same cart again.
  const unseenReceipt = lastOrder?.state === "paid" ? lastOrder.reference : null;
  useEffect(() => {
    if (unseenReceipt && !wasReceiptShown(unseenReceipt)) router.replace(RECEIPT);
  }, [unseenReceipt, router]);

  // Coming back from Clover with the Back button can restore this page as it was, with the button off.
  useEffect(() => {
    const wake = (event: PageTransitionEvent) => event.persisted && setBusy(false);
    window.addEventListener("pageshow", wake);
    return () => window.removeEventListener("pageshow", wake);
  }, []);

  const checkoutOpen = settings !== null;
  const cart = JSON.stringify(lines.map(({ lineId, quantity, unitPriceCents }) => ({ lineId, quantity, unitPriceCents })));
  useEffect(() => {
    if (!checkoutOpen || !hydrated || cart === "[]") return;
    let current = true;
    fetch("/api/checkout/options", { method: "POST", headers: { "Content-Type": "application/json" }, body: `{"lines":${cart}}` })
      .then((response) => response.json() as Promise<OptionsResponse>)
      .catch((): OptionsResponse => ({ status: "unavailable" }))
      .then((answer) => {
        if (!current) return;
        setOptions({ cart, answer });
        if (answer.status === "cart_changed") setIssues(answer.issues);
      });
    return () => {
      current = false;
    };
  }, [cart, checkoutOpen, hydrated, lookups]);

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

  const answer = options?.cart === cart ? options.answer : null;
  const { methods, shippingProblem } = answer?.status === "ok" ? answer : { methods: [], shippingProblem: null };
  const method = methods.find((m) => m.id === methodId) ?? methods[0];
  const withAddress = !method || needsAddress(method);
  const totals = settings && method ? orderTotals(lines, method, contact.state, settings.salesTax) : null;
  const changed = issues.flatMap((issue) => {
    const line = lines.find((l) => l.lineId === issue.lineId);
    return line ? [{ issue, title: line.title }] : [];
  });
  const changes = changed.length > 0 && (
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
  );
  const confirming = lastOrder?.state === "confirming";

  const fieldError = (field: keyof Contact, value: string) =>
    contactError(field, value) ?? (field === "zip" && method && !deliversTo(method, value) ? OUT_OF_AREA : undefined);

  async function submit(purchase: object, again: boolean): Promise<CheckoutResponse> {
    const contents = JSON.stringify(purchase);
    if (order.current?.contents !== contents) order.current = { id: crypto.randomUUID(), contents };
    let result: CheckoutResponse = { status: "unavailable" };
    for (let tries = 0; tries < 10; tries++) {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...purchase, orderId: order.current.id, again }),
      });
      result = (await response.json()) as CheckoutResponse;
      if (result.status === "starting") await wait(1500);
      else if (result.status === "order_changed") order.current = { id: crypto.randomUUID(), contents };
      else if (result.status === "paid" && result.reference && !again && wasReceiptShown(result.reference)) again = true;
      else return result;
    }
    return { status: "unavailable" };
  }

  async function goToPayment(event: React.FormEvent) {
    event.preventDefault();
    if (busy || confirming || !method || !totals) return;
    setError(null);

    const invalid = contactErrors(contact, withAddress);
    if (withAddress && !invalid.zip && !deliversTo(method, contact.zip)) invalid.zip = OUT_OF_AREA;
    setFieldErrors(invalid);
    const firstInvalid = contactFields(withAddress).find((field) => invalid[field]);
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }

    setBusy(true);
    const result = await submit(
      {
        lines: JSON.parse(cart),
        contact,
        methodId: method.id,
        totalCents: totals.totalCents,
      },
      false,
    ).catch((): CheckoutResponse => ({ status: "unavailable" }));

    // Both leave this page, so the button stays off.
    if (result.status === "redirect" && result.url) return window.location.assign(result.url);
    if (result.status === "paid") return router.push(RECEIPT);
    if (result.issues) setIssues(result.issues);
    else setError(MESSAGES[result.status] ?? NO_PAGE);
    setBusy(false);
  }

  return (
    <form onSubmit={goToPayment} noValidate className="mx-auto flex max-w-[640px] flex-col gap-6">
      <div>
        <h1 className="mb-1 font-display text-2xl font-bold text-ink">Review your order</h1>
        {settings && (
          <p className="font-body text-sm text-ink-soft">You&apos;ll pay on Clover&apos;s page. We never see your card number.</p>
        )}
      </div>

      {confirming && (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          {MESSAGES.processing}{" "}
          <Link href={RECEIPT} className="font-semibold underline">
            Check your order
          </Link>
        </p>
      )}

      {settings?.testMode && (
        <p role="note" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Test checkout. Nobody is charged and nothing ships. Pay with Clover&apos;s test card 4242 4242 4242 4242, any
          future date and any security code.
        </p>
      )}
      {settings?.privateTest && (
        <p role="note" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Private test. Your card will be charged for real. Other shoppers still see that checkout isn&apos;t open.
        </p>
      )}

      <OrderSummary
        lines={lines}
        subtotalCents={subtotalCents}
        quote={totals && method ? { totals, method, taxKnown: !withAddress || contact.state !== "" } : null}
      />

      {shippingProblem && (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">{shippingProblem}</p>
      )}
      {settings && !answer && <p role="status" className="font-body text-sm text-ink-soft">Working out shipping…</p>}
      {answer?.status === "closed" && <p role="alert" className="font-body text-sm font-semibold text-tomato-red">{MESSAGES.closed}</p>}
      {(answer?.status === "unavailable" || answer?.status === "invalid") && (
        <div role="alert" className="flex flex-wrap items-center gap-4 border border-tomato-red bg-cream-high px-4 py-3 font-body text-sm text-ink">
          {NO_OPTIONS}
          <button
            type="button"
            onClick={() => {
              setOptions(null);
              setLookups((n) => n + 1);
            }}
            className="h-11 border border-ink px-5 font-semibold text-ink transition-colors hover:bg-ink hover:text-cream"
          >
            Try again
          </button>
        </div>
      )}

      {!method && changes}

      {settings && method && (
        <>
          {(methods.length > 1 || shippingProblem) && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-3 font-display text-xl font-bold text-ink">How you&apos;ll get your books</legend>
              {methods.map((m) => (
                <label key={m.id} className="flex min-h-12 items-center gap-3 border border-line bg-cream px-3 py-2 font-body text-sm text-ink">
                  <input
                    type="radio"
                    name="fulfillment"
                    value={m.id}
                    checked={m.id === method.id}
                    onChange={() => {
                      setMethodId(m.id);
                      setFieldErrors({});
                    }}
                    className="accent-teal"
                  />
                  <span className="flex-1">
                    {m.label}
                    {m.details && <span className="block text-xs text-ink-soft">{m.details}</span>}
                  </span>
                  <span className="tabular font-semibold">{m.amountCents > 0 ? formatCents(m.amountCents) : "Free"}</span>
                </label>
              ))}
            </fieldset>
          )}

          <section aria-labelledby="contact-heading" className="flex flex-col gap-4">
            <h2 id="contact-heading" className="font-display text-xl font-bold text-ink">
              {withAddress ? "Contact and shipping" : "Contact"}
            </h2>
            {methods.length === 1 && !shippingProblem && method.details && (
              <p className="font-body text-sm text-ink-soft">{method.details}</p>
            )}
            <ContactForm
              contact={contact}
              withAddress={withAddress}
              errors={fieldErrors}
              onChange={(field, value) => {
                setContact((current) => ({ ...current, [field]: value }));
                if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: fieldError(field, value) }));
              }}
              onBlur={(field) => {
                if (contact[field]) setFieldErrors((current) => ({ ...current, [field]: fieldError(field, contact[field]) }));
              }}
            />
          </section>

          {changes}

          {error && (
            <p role="alert" className="font-body text-sm font-semibold text-tomato-red">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || confirming || changed.length > 0}
            className="h-12 bg-ink px-8 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange disabled:opacity-60"
          >
            {busy ? "Opening Clover…" : "Continue to payment"}
          </button>
        </>
      )}
      {!settings && (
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
