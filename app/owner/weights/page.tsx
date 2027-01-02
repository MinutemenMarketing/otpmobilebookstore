import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { OwnerShell } from "@/components/Owner/OwnerShell";
import { WeightsList } from "@/components/Owner/WeightsList";
import { isOwner, ownerCode } from "@/lib/owner/access";
import { listOwnerProducts } from "@/lib/owner/products";

export const metadata: Metadata = { title: "Weights", robots: { index: false, follow: false } };

/** Where the store types in what its scale says. Checkout can't ship a product without a weight. */
export default async function WeightsPage() {
  await connection();
  if (!ownerCode()) notFound();
  if (!(await isOwner())) redirect("/owner");
  return (
    <OwnerShell page="weights" title="Weights and sizes">
      <div className="mt-3 flex max-w-[62ch] flex-col gap-2 font-body text-sm text-ink-soft">
        <p>
          Put the book or shirt on the scale by itself. Checkout adds the packaging. A cart can&apos;t ship until everything in it has a
          weight. Sizes are optional and help pick the right box.
        </p>
        <p>
          Leave &quot;Media Mail OK&quot; on only for a book with at least 8 printed pages to read and no ads. USPS can open Media Mail to check.
          Turn it off for journals, coloring books, puzzles and anything packed with a toy.
        </p>
      </div>
      <WeightsList products={await listOwnerProducts()} />
    </OwnerShell>
  );
}
