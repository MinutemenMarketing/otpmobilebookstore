export interface Contact {
  name: string;
  email: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
}

export type ContactErrors = Partial<Record<keyof Contact, string>>;

export const EMPTY_CONTACT: Contact = { name: "", email: "", address1: "", address2: "", city: "", state: "", zip: "" };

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
  name: { valid: (v) => v.length >= 2, message: "Enter your full name." },
  email: { valid: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), message: "Enter a valid email address." },
  address1: { valid: (v) => v.length >= 3, message: "Enter a street address." },
  address2: { valid: () => true, message: "" },
  city: { valid: (v) => v.length >= 2, message: "Enter a city." },
  state: { valid: (v) => Object.hasOwn(US_STATES, v), message: "Choose a state." },
  zip: { valid: (v) => /^\d{5}(-\d{4})?$/.test(v), message: "Enter a valid ZIP code." },
};

export const CONTACT_FIELDS = Object.keys(RULES) as Array<keyof Contact>;

export function contactError(field: keyof Contact, value: string): string | undefined {
  return RULES[field].valid(value.trim()) ? undefined : RULES[field].message;
}

export function contactErrors(contact: Contact): ContactErrors {
  return Object.fromEntries(
    CONTACT_FIELDS.flatMap((field) => {
      const message = contactError(field, contact[field]);
      return message ? [[field, message]] : [];
    }),
  );
}

/** Reads the address the browser sent. Null if anything is missing, invalid or absurdly long. */
export function parseContact(input: unknown): Contact | null {
  const raw = (input ?? {}) as Record<string, unknown>;
  const contact = { ...EMPTY_CONTACT };
  for (const field of CONTACT_FIELDS) {
    const value = raw[field] ?? "";
    if (typeof value !== "string" || value.length > 200) return null;
    contact[field] = value.trim();
  }
  return Object.keys(contactErrors(contact)).length === 0 ? contact : null;
}
