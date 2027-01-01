import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getCheckoutConfig } from "@/lib/checkout/config";
import { admitTester } from "@/lib/checkout/tester";

export const metadata: Metadata = {
  title: "Private checkout test",
  robots: { index: false, follow: false },
};

async function enter(form: FormData) {
  "use server";
  redirect((await admitTester(form.get("code"))) ? "/checkout" : "/checkout/test?wrong=1");
}

/** Where the store's own people unlock live checkout before launch. It doesn't exist unless a test is on. */
export default async function TesterPage({ searchParams }: { searchParams: Promise<{ wrong?: string }> }) {
  await connection(); // settings are read per request, not baked in at build time
  if (!getCheckoutConfig()?.testersOnly) notFound();
  const { wrong } = await searchParams;
  return (
    <form action={enter} className="mx-auto flex max-w-[400px] flex-col gap-4 px-4 py-16">
      <h1 className="font-display text-2xl font-bold text-ink">Private checkout test</h1>
      <p className="font-body text-sm text-ink-soft">Enter the test code to open checkout in this browser for a day. Payments are real.</p>
      <label htmlFor="code" className="font-body text-sm font-semibold text-ink">Test code</label>
      <input
        id="code"
        name="code"
        type="password"
        autoComplete="off"
        required
        aria-describedby={wrong ? "code-error" : undefined}
        className="h-12 border border-line bg-cream px-3 font-body text-base text-ink"
      />
      {wrong && <p id="code-error" role="alert" className="font-body text-sm font-semibold text-tomato-red">That code isn&apos;t right.</p>}
      <button type="submit" className="h-12 bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange">
        Open checkout
      </button>
    </form>
  );
}
