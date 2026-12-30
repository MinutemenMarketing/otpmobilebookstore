export interface Contact {
  firstName: string;
  lastName: string;
  email: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
}

export type ContactErrors = Partial<Record<keyof Contact, string>>;

export const EMPTY_CONTACT: Contact = { firstName: "", lastName: "", email: "", address1: "", address2: "", city: "", state: "", zip: "" };

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const RULES: Record<keyof Contact, { valid: (value: string) => boolean; message: string }> = {
  firstName: { valid: (v) => v.length >= 1, message: "Enter your first name." },
  lastName: { valid: (v) => v.length >= 1, message: "Enter your last name." },
  email: { valid: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), message: "Enter a valid email address." },
  address1: { valid: (v) => v.length >= 3, message: "Enter a street address." },
  address2: { valid: () => true, message: "" },
  city: { valid: (v) => v.length >= 2, message: "Enter a city." },
  state: { valid: (v) => Object.hasOwn(US_STATES, v), message: "Choose a state." },
  zip: { valid: (v) => /^\d{5}(-\d{4})?$/.test(v), message: "Enter a valid ZIP code." },
};

/** Every field, in the order the form shows them. */
export const CONTACT_FIELDS = Object.keys(RULES) as Array<keyof Contact>;

/** All that a pickup order asks for. */
export const PICKUP_FIELDS: Array<keyof Contact> = ["firstName", "lastName", "email"];

export const contactFields = (withAddress: boolean) => (withAddress ? CONTACT_FIELDS : PICKUP_FIELDS);

export function contactError(field: keyof Contact, value: string): string | undefined {
  return RULES[field].valid(value.trim()) ? undefined : RULES[field].message;
}

export function contactErrors(contact: Contact, withAddress: boolean): ContactErrors {
  return Object.fromEntries(
    contactFields(withAddress).flatMap((field) => {
      const message = contactError(field, contact[field]);
      return message ? [[field, message]] : [];
    }),
  );
}

/** Reads what the browser sent, keeping only the needed fields. Null if one is missing, invalid or absurdly long. */
export function parseContact(input: unknown, withAddress: boolean): Contact | null {
  const raw = (input ?? {}) as Record<string, unknown>;
  const contact = { ...EMPTY_CONTACT };
  for (const field of contactFields(withAddress)) {
    const value = raw[field] ?? "";
    if (typeof value !== "string" || value.length > 200) return null;
    contact[field] = value.trim();
  }
  return Object.keys(contactErrors(contact, withAddress)).length === 0 ? contact : null;
}

/** The details typed for an earlier order, to fill the form in again. */
export function contactFromOrder(order: {
  customer_name: string | null;
  customer_email: string | null;
  shipping_address: { line1: string; line2: string | null; city: string; state: string; postal_code: string } | null;
}): Contact {
  const [firstName = "", ...lastName] = (order.customer_name ?? "").split(" ");
  const address = order.shipping_address;
  return {
    firstName, lastName: lastName.join(" "), email: order.customer_email ?? "",
    address1: address?.line1 ?? "", address2: address?.line2 ?? "", city: address?.city ?? "",
    state: address?.state ?? "", zip: address?.postal_code ?? "",
  };
}
