"use client";

import { startTransition, useActionState } from "react";
import { saveOrder, type SaveResult } from "@/app/owner/actions";
import type { FulfillmentStatus } from "@/lib/owner/orders";

const FIELD = "h-11 w-full border border-line bg-cream px-3 font-body text-base text-ink focus:border-teal";
const LABEL = "flex flex-col gap-1 font-body text-xs font-semibold text-ink-soft";

export function OrderForm({
  reference,
  kind,
  status,
  tracking,
  packedOz,
}: {
  reference: string;
  kind: "shipping" | "pickup" | "delivery";
  status: FulfillmentStatus;
  tracking: string;
  packedOz: string;
}) {
  const [result, save, saving] = useActionState<SaveResult | null, FormData>(saveOrder.bind(null, reference), null);
  const options: Array<[FulfillmentStatus, string]> =
    kind === "shipping" ? [["to_pack", "To pack"], ["done", "Shipped"]]
    : kind === "pickup" ? [["to_pack", "To pack"], ["ready", "Ready for pickup"], ["done", "Picked up"]]
    : [["to_pack", "To pack"], ["done", "Delivered"]];
  return (
    <form
      // Keeps what was typed if saving fails. A plain `action` would empty the form.
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => save(form));
      }}
      className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-end"
    >
      <label className={LABEL}>
        Status
        <select name="status" defaultValue={status} className={FIELD}>
          {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {kind === "shipping" && (
        <>
          <label className={LABEL}>
            Packed weight
            <input name="packed" defaultValue={packedOz} placeholder="1 lb 4 oz" autoComplete="off" className={FIELD} />
          </label>
          <label className={LABEL}>
            Tracking number
            <input name="tracking" defaultValue={tracking} autoComplete="off" className={FIELD} />
          </label>
        </>
      )}
      <button type="submit" disabled={saving} className="h-11 bg-ink px-5 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange disabled:opacity-60">
        {saving ? "Saving…" : "Save"}
      </button>
      {result && (
        <p role="status" className={`font-body text-sm font-semibold sm:col-span-full ${result.saved ? "text-teal" : "text-tomato-red"}`}>
          {result.message}
        </p>
      )}
    </form>
  );
}
