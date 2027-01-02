"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { paymentMode } from "@/lib/checkout/config";
import { saveMeasured } from "@/lib/checkout/measurements";
import { parseWeight } from "@/lib/checkout/shipping";
import { isOwner, signInOwner, signOutOwner } from "@/lib/owner/access";
import { updateFulfillment } from "@/lib/owner/orders";
import { sellableProducts } from "@/lib/owner/products";

/** What a form shows after saving. */
export interface SaveResult {
  saved: boolean;
  message: string;
}

const problem = (message: string): SaveResult => ({ saved: false, message });
const SIGNED_OUT = problem("You've been signed out. Refresh the page and sign in again.");
const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

export async function signIn(form: FormData) {
  const result = await signInOwner(form.get("code"));
  redirect(result === "ok" ? "/owner" : `/owner?${result}=1`);
}

export async function signOut() {
  await signOutOwner();
  redirect("/owner");
}

export async function saveWeight(sku: string, _previous: SaveResult | null, form: FormData): Promise<SaveResult> {
  if (!(await isOwner())) return SIGNED_OUT;
  const product = sellableProducts().find((p) => p.sku === sku);
  if (!product) return problem("This product isn't in the shop.");

  const weight = text(form, "weight");
  const weightOz = weight ? parseWeight(weight) : undefined;
  if (weightOz === null) return problem("Type the weight like 1 lb 4 oz, 20 oz or 567 g.");
  const sizes = ["length", "width", "height"].map((name) => text(form, name));
  const given = sizes.filter(Boolean).length;
  if (given !== 0 && given !== 3) return problem("Fill in all three sizes, or leave all three empty.");
  const inches = sizes.map((size) => (size ? Number(size) : undefined));
  if (inches.some((n) => n !== undefined && !(n >= 0.01 && n <= 108))) return problem("Type sizes in inches, like 8.25.");

  const [lengthIn, widthIn, heightIn] = inches;
  const mediaMail = product.isBook && form.get("mediaMail") === "on";
  try {
    await saveMeasured(sku, { weightOz, lengthIn, widthIn, heightIn, mediaMail });
  } catch (err) {
    console.error("[owner] could not save a weight", err);
    return problem("That didn't save. Please try again.");
  }
  refresh(); // so a row that's filtered away and back shows what was saved
  return { saved: true, message: weightOz ? `Saved: ${weightOz} oz, ${mediaMail ? "Media Mail OK" : "no Media Mail"}` : "Saved without a weight" };
}

export async function saveOrder(reference: string, _previous: SaveResult | null, form: FormData): Promise<SaveResult> {
  if (!(await isOwner())) return SIGNED_OUT;
  const mode = paymentMode();
  const status = text(form, "status");
  if (!mode || (status !== "to_pack" && status !== "ready" && status !== "done")) return problem("That didn't save. Please try again.");

  const tracking = text(form, "tracking").replace(/\s+/g, "").toUpperCase();
  if (tracking && !/^[0-9A-Z]{8,40}$/.test(tracking)) return problem("Check the tracking number. It should be only letters and numbers.");
  const needsTracking = form.has("tracking") && status === "done";
  if (needsTracking && !tracking) return problem("Add the tracking number before marking it shipped.");
  const packed = text(form, "packed");
  const packedOz = packed ? parseWeight(packed) : undefined;
  if (packedOz === null) return problem("Type the packed weight like 1 lb 4 oz, 20 oz or 567 g.");

  try {
    const found = await updateFulfillment(mode, reference, { status, trackingNumber: tracking || null, packedOz: packedOz ?? null });
    if (!found) return problem("This order isn't paid, so it can't be updated.");
  } catch (err) {
    console.error("[owner] could not update an order", err);
    return problem("That didn't save. Please try again.");
  }
  refresh(); // the order may move to the finished list
  return { saved: true, message: "Saved" };
}
