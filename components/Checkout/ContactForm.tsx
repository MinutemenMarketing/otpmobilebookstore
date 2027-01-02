import { contactFields, US_STATES, type Contact, type ContactErrors } from "@/lib/checkout/contact";

const FIELDS: Array<{ name: keyof Contact; label: string; autoComplete: string; wide?: boolean; optional?: boolean }> = [
  { name: "firstName", label: "First name", autoComplete: "given-name" },
  { name: "lastName", label: "Last name", autoComplete: "family-name" },
  { name: "email", label: "Email", autoComplete: "email", wide: true },
  { name: "address1", label: "Street address", autoComplete: "shipping address-line1", wide: true },
  { name: "address2", label: "Apt / suite (optional)", autoComplete: "shipping address-line2", wide: true, optional: true },
  { name: "city", label: "City", autoComplete: "shipping address-level2", wide: true },
  { name: "state", label: "State", autoComplete: "shipping address-level1" },
  { name: "zip", label: "ZIP code", autoComplete: "shipping postal-code" },
];

export function ContactForm({
  contact,
  withAddress,
  errors,
  onChange,
  onBlur,
}: {
  contact: Contact;
  withAddress: boolean;
  errors: ContactErrors;
  onChange: (field: keyof Contact, value: string) => void;
  onBlur: (field: keyof Contact) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-4">
      {FIELDS.filter(({ name }) => contactFields(withAddress).includes(name)).map(({ name, label, autoComplete, wide, optional }) => {
        const error = errors[name];
        const field = {
          id: name,
          name,
          autoComplete,
          value: contact[name],
          required: !optional,
          "aria-invalid": Boolean(error),
          "aria-describedby": error ? `${name}-error` : undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange(name, e.target.value),
          onBlur: () => onBlur(name),
          // 16px text stops iPhones zooming in when a field is tapped.
          className: `h-12 w-full border bg-cream px-3 font-body text-base text-ink focus:border-teal ${error ? "border-tomato-red" : "border-line"}`,
        };
        return (
          <div key={name} className={`flex flex-col gap-1.5 ${wide ? "col-span-2" : ""}`}>
            <label htmlFor={name} className="font-body text-xs font-semibold uppercase tracking-wide text-ink-soft">
              {label}
            </label>
            {name === "state" ? (
              <select {...field}>
                <option value="">Choose</option>
                {Object.entries(US_STATES).map(([code, stateName]) => (
                  <option key={code} value={code}>
                    {stateName}
                  </option>
                ))}
              </select>
            ) : (
              <input {...field} type={name === "email" ? "email" : "text"} inputMode={name === "zip" ? "numeric" : undefined} />
            )}
            {error && (
              <p id={`${name}-error`} className="font-body text-xs font-semibold text-tomato-red">
                {error}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
