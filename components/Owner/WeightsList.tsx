"use client";

import { startTransition, useActionState, useState } from "react";
import { saveWeight, type SaveResult } from "@/app/owner/actions";
import type { OwnerProduct } from "@/lib/owner/products";

const FIELD = "h-11 w-full min-w-0 border border-line bg-cream px-2.5 font-body text-base text-ink focus:border-teal";
const LABEL = "flex min-w-0 flex-col gap-1 font-body text-xs font-semibold text-ink-soft";

function ImportedNote({ product }: { product: OwnerProduct }) {
  const found = product.imported;
  if (!found || product.measured?.weightOz) return null;
  const size = found.lengthIn ? `, ${found.lengthIn} x ${found.widthIn} x ${found.heightIn} in` : "";
  return (
    <p className="font-body text-xs text-ink-soft">
      {found.source} lists {found.weightOz ? `${found.weightOz} oz` : "no weight"}{size}.{" "}
      {found.verified ? "Checkout uses this." : "Nobody has checked it, so checkout ignores it."}
    </p>
  );
}

function WeightRow({ product }: { product: OwnerProduct }) {
  const [result, save, saving] = useActionState<SaveResult | null, FormData>(saveWeight.bind(null, product.sku), null);
  const { measured } = product;
  return (
    <li className="border-b border-line py-4">
      <form
        // Keeps what was typed if saving fails. A plain `action` would empty the form.
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          startTransition(() => save(form));
        }}
        aria-label={`${product.title}, ${product.detail}`}
        className="flex flex-col gap-3"
      >
        <div>
          <p className="font-body text-sm font-semibold text-ink">{product.title}</p>
          <p className="tabular font-body text-xs text-ink-soft">{product.detail}</p>
          <ImportedNote product={product} />
        </div>
        <div className="grid grid-cols-3 items-end gap-3 sm:grid-cols-[1.6fr_1fr_1fr_1fr_auto]">
          <label className={`${LABEL} col-span-3 sm:col-span-1`}>
            Weight
            <input name="weight" defaultValue={measured?.weightOz ? `${measured.weightOz} oz` : ""} placeholder="1 lb 4 oz" autoComplete="off" className={FIELD} />
          </label>
          {(["length", "width", "height"] as const).map((side) => (
            <label key={side} className={LABEL}>
              {{ length: "Length (in)", width: "Width (in)", height: "Thickness (in)" }[side]}
              <input name={side} inputMode="decimal" defaultValue={measured?.[`${side}In`] ?? ""} autoComplete="off" className={FIELD} />
            </label>
          ))}
          <button type="submit" disabled={saving} className="col-span-3 h-11 bg-ink px-5 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange disabled:opacity-60 sm:col-span-1">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          {product.isBook ? (
            <label className="flex min-h-11 items-center gap-2.5 font-body text-sm text-ink">
              <input type="checkbox" name="mediaMail" defaultChecked={measured?.mediaMail ?? product.suggestMediaMail} className="h-5 w-5 accent-teal" />
              Media Mail OK
            </label>
          ) : (
            <span className="font-body text-sm text-ink-soft">Shirts can&apos;t go by Media Mail.</span>
          )}
          {result && (
            <p role="status" className={`font-body text-sm font-semibold ${result.saved ? "text-teal" : "text-tomato-red"}`}>{result.message}</p>
          )}
        </div>
      </form>
    </li>
  );
}

const needsWeight = (p: OwnerProduct) => !p.measured?.weightOz && !(p.imported?.verified && p.imported.weightOz);

export function WeightsList({ products }: { products: OwnerProduct[] }) {
  const missing = products.filter(needsWeight).length;
  // Fixed when the page opens, so a row doesn't jump away the moment it's saved.
  const [missingAtFirst] = useState(() => new Set(products.filter(needsWeight).map((p) => p.sku)));
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [search, setSearch] = useState("");

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = products.filter((p) =>
    (!onlyMissing || missingAtFirst.has(p.sku)) && words.every((word) => `${p.title} ${p.detail}`.toLowerCase().includes(word)));

  return (
    <>
      <p role="status" className="mt-6 font-body text-sm font-semibold text-ink">
        {missing === 0 ? "Everything has a weight." : `${missing} of ${products.length} still need a weight.`}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Find a title or ISBN"
          placeholder="Title or ISBN"
          className="h-11 w-full border border-line bg-cream px-3 font-body text-base text-ink focus:border-teal sm:w-[320px]"
        />
        <label className="flex min-h-11 items-center gap-2.5 font-body text-sm text-ink">
          <input type="checkbox" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} className="h-5 w-5 accent-teal" />
          Only show what&apos;s missing
        </label>
      </div>
      {shown.length > 0 ? (
        <ul className="mt-4 border-t border-line">
          {shown.map((product) => <WeightRow key={product.sku} product={product} />)}
        </ul>
      ) : (
        <p className="mt-6 font-body text-sm text-ink-soft">Nothing matches.</p>
      )}
    </>
  );
}
