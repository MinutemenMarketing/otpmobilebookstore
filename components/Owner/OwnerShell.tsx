import Link from "next/link";
import { signIn, signOut } from "@/app/owner/actions";

const BUTTON = "h-12 bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange";

/** The heading and links shared by the store's private pages. */
export function OwnerShell({ page, title, children }: { page: "orders" | "weights"; title: string; children: React.ReactNode }) {
  const link = (name: typeof page, href: string, label: string) => (
    <Link href={href} aria-current={page === name ? "page" : undefined} className="inline-flex h-11 items-center font-body text-sm font-semibold text-ink underline-offset-4 hover:underline aria-[current=page]:underline">
      {label}
    </Link>
  );
  return (
    <div className="mx-auto max-w-[900px] px-4 py-8 md:px-12 md:py-12">
      <nav aria-label="Store pages" className="mb-6 flex items-center gap-6 border-b border-line">
        {link("orders", "/owner", "Orders")}
        {link("weights", "/owner/weights", "Weights")}
        <form action={signOut} className="ml-auto">
          <button type="submit" className="h-11 font-body text-sm text-ink-soft underline-offset-4 hover:underline">Sign out</button>
        </form>
      </nav>
      <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
      {children}
    </div>
  );
}

export function OwnerSignIn({ error }: { error: "wrong" | "wait" | null }) {
  return (
    <form action={signIn} className="mx-auto flex max-w-[400px] flex-col gap-4 px-4 py-16">
      <h1 className="font-display text-2xl font-bold text-ink">Store sign-in</h1>
      <label htmlFor="code" className="font-body text-sm font-semibold text-ink">Store code</label>
      <input
        id="code"
        name="code"
        type="password"
        autoComplete="current-password"
        required
        aria-describedby={error ? "code-error" : undefined}
        className="h-12 border border-line bg-cream px-3 font-body text-base text-ink"
      />
      {error && (
        <p id="code-error" role="alert" className="font-body text-sm font-semibold text-tomato-red">
          {error === "wait" ? "Too many wrong codes. Try again in 15 minutes." : "That code isn't right."}
        </p>
      )}
      <button type="submit" className={BUTTON}>Sign in</button>
    </form>
  );
}
