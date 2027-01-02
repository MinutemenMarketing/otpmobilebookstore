import type { Cents, Measurements } from "../types";

/**
 * Works out postage from weights. Pure, so the same cart always gets the same answer.
 *
 * Postage depends on the packed parcel: the books, the packaging around them and the parcel's outside
 * size. Anything unknown means "can't ship", never a guess and never $0.00.
 */
export type UspsService = "media-mail" | "ground-advantage";

/** A box or mailer the store really uses, measured packed and from the outside. */
export interface Package {
  id: string;
  name: string;
  /** Pirate Ship needs boxes and mailers in separate spreadsheets. */
  kind: "box" | "mailer";
  /** The empty package with its padding and tape. */
  weightOz: number;
  lengthIn: number;
  widthIn: number;
  /** For a mailer, how thick it can get. */
  heightIn: number;
  /** The most books or shirts that go in it. */
  maxItems: number;
}

export interface Rate {
  /** Applies to parcels up to and including this weight. */
  upToOz: number;
  cents: Cents;
}

export interface ShippingRule {
  kind: "shipping";
  id: string;
  label: string;
  details?: string;
  service: UspsService;
  /** What the shopper pays. Lightest first. */
  rates: Rate[];
}

/** What gets handed to USPS. Saved with the order. */
export interface Parcel {
  packageName: string;
  packageKind: Package["kind"];
  weightOz: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
}

export interface ParcelItem {
  title: string;
  quantity: number;
  measurements: Measurements;
}

/**
 * USPS's Media Mail prices for 1 to 20 pounds: one price for the whole country, the same at the counter
 * and online, and Pirate Ship adds nothing. From Notice 123, effective October 4, 2026.
 * https://pe.usps.com/text/dmm300/Notice123.htm
 *
 * USPS changes its prices on January 17, 2027. Check these against Notice 123 that day.
 */
const USPS_MEDIA_MAIL_CENTS = [
  439, 513, 586, 660, 734, 808, 881, 955, 1029, 1102, 1176, 1250, 1323, 1397, 1471, 1544, 1618, 1692, 1765, 1839,
];

export const MEDIA_MAIL_RATES: Rate[] = USPS_MEDIA_MAIL_CENTS.map((cents, i) => ({ upToOz: (i + 1) * 16, cents }));

/** Hundredths of an ounce, so 15.9 + 0.1 is exactly a pound and not a hair over it. */
const tidy = (n: number) => Math.round(n * 100) / 100;
const volume = (...sides: number[]) => sides.reduce((a, b) => a * b, 1);
const longestFirst = (...sides: number[]) => sides.sort((a, b) => b - a);

/** Leaves out sizes nobody has measured: weight alone sets the price, and `maxItems` limits the rest. */
function fits(items: ParcelItem[], box: Package): boolean {
  const inside = longestFirst(box.lengthIn, box.widthIn, box.heightIn);
  let used = 0;
  for (const { quantity, measurements: m } of items) {
    if (!m.lengthIn || !m.widthIn || !m.heightIn) continue;
    if (longestFirst(m.lengthIn, m.widthIn, m.heightIn).some((side, i) => side > inside[i])) return false;
    used += volume(m.lengthIn, m.widthIn, m.heightIn) * quantity;
  }
  return used <= volume(...inside);
}

/** Picks the first package that holds everything. Null if none does. Every item needs a weight. */
export function packParcel(items: ParcelItem[], packages: Package[]): Parcel | null {
  const count = items.reduce((n, item) => n + item.quantity, 0);
  const box = packages.find((p) => count <= p.maxItems && fits(items, p));
  if (!box) return null;
  const contentsOz = items.reduce((sum, { quantity, measurements }) => sum + measurements.weightOz! * quantity, 0);
  return {
    packageName: box.name, packageKind: box.kind, weightOz: tidy(contentsOz + box.weightOz),
    lengthIn: box.lengthIn, widthIn: box.widthIn, heightIn: box.heightIn,
  };
}

/** USPS won't take a parcel over 70 pounds, or over 108 inches in length plus girth without extra charges. */
function mailable({ weightOz, lengthIn, widthIn, heightIn }: Parcel): boolean {
  const [length, width, height] = longestFirst(lengthIn, widthIn, heightIn);
  return weightOz <= 70 * 16 && length + 2 * (width + height) <= 108;
}

/**
 * Ground Advantage charges a parcel over one cubic foot by its size if that comes to more than its weight.
 * Media Mail only ever goes by weight. https://pe.usps.com/text/dmm300/283.htm
 */
export function billedOz(service: UspsService, parcel: Parcel): number {
  const cubicInches = volume(...[parcel.lengthIn, parcel.widthIn, parcel.heightIn].map(Math.ceil));
  if (service === "media-mail" || cubicInches <= 1728) return parcel.weightOz;
  return Math.max(parcel.weightOz, Math.ceil(cubicInches / 139) * 16);
}

export function postageFor(rule: ShippingRule, parcel: Parcel): Cents | null {
  if (!mailable(parcel)) return null;
  const weight = billedOz(rule.service, parcel);
  const cents = rule.rates.find((rate) => weight <= rate.upToOz)?.cents;
  return cents && cents > 0 ? cents : null;
}

/** Scales show pounds and ounces, ounces or grams. Takes all three and answers in ounces. Null if unclear. */
export function parseWeight(typed: string): number | null {
  const text = typed.trim().toLowerCase();
  const number = String.raw`(\d{1,5}(?:\.\d+)?|\.\d+)`;
  const ounces = text.match(new RegExp(`^${number}\\s*(?:oz|ounces?)?$`));
  const grams = text.match(new RegExp(`^${number}\\s*(?:g|grams?)$`));
  const pounds = text.match(new RegExp(`^${number}\\s*(?:lbs?|pounds?)(?:[\\s,]*${number}\\s*(?:oz|ounces?)?)?$`));
  const oz = ounces ? Number(ounces[1]) : grams ? Number(grams[1]) / 28.349523125 : pounds ? Number(pounds[1]) * 16 + Number(pounds[2] ?? 0) : 0;
  const rounded = tidy(oz);
  return rounded > 0 && rounded <= 70 * 16 ? rounded : null;
}
