/** Browser side of Clover's hosted card fields: https://docs.clover.com/dev/docs/using-the-clover-hosted-iframe */

export interface CloverSettings {
  sdkUrl: string;
  /** Meant for the browser: it can only turn a card into a single-use token. */
  publicToken: string;
  merchantId: string;
}

export const CARD_FIELDS = [
  { type: "CARD_NUMBER", id: "card-number", label: "Card number" },
  { type: "CARD_DATE", id: "card-date", label: "Expiration date" },
  { type: "CARD_CVV", id: "card-cvv", label: "Security code" },
  { type: "CARD_POSTAL_CODE", id: "card-postal-code", label: "Billing ZIP code" },
] as const;

export type CardField = (typeof CARD_FIELDS)[number]["type"];
export type CardErrors = Partial<Record<CardField, string>>;

type FieldEvent = Partial<Record<CardField, { error?: string; touched?: boolean }>>;
export type TokenResult = { token?: string; errors?: CardErrors } | null | undefined;

interface CloverElement {
  mount(selector: string): void;
  addEventListener(event: "change" | "blur" | "focus", listener: (state: FieldEvent) => void): void;
}

interface CloverInstance {
  elements(): { create(type: CardField, styles: object): CloverElement };
  createToken(): Promise<TokenResult> | undefined;
}

declare global {
  interface Window {
    Clover?: new (publicToken: string, options: { merchantId: string }) => CloverInstance;
  }
}

// These styles apply inside Clover's own pages, which can't see our design tokens or web fonts.
const FIELD_STYLES = {
  body: { margin: "0", fontFamily: "system-ui, sans-serif" },
  input: {
    boxSizing: "border-box", width: "100%", height: "46px", margin: "0", padding: "0", border: "0", outline: "none",
    background: "transparent", color: "#17130F", fontSize: "16px", fontFamily: "system-ui, sans-serif",
  },
  ".brand": { top: "8px" }, // the card logo, centered in our 48px field
};

export interface CardForm {
  /** `onFocus` is how the page learns which field is active: browsers don't report it across frames. */
  mount(onState: (state: FieldEvent) => void, onFocus: (field: CardField | null) => void): void;
  createToken(): Promise<TokenResult>;
  /** Clover's required privacy notice. Its script drops this at the end of the page; we place it. */
  notice: Element | null;
}

let cardForm: Promise<CardForm> | null = null;

async function start({ sdkUrl, publicToken, merchantId }: CloverSettings): Promise<CardForm> {
  if (!window.Clover) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = sdkUrl;
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error("Clover's card form was blocked or is unreachable"));
      };
      document.head.append(script);
    });
  }
  if (!window.Clover) throw new Error("Clover's script loaded without its card form");

  const clover = new window.Clover(publicToken, { merchantId });
  const elements = clover.elements();
  let latest: FieldEvent = {};
  let mounted = false;
  return {
    notice: document.querySelector(".clover-footer"),
    mount(onState, onFocus) {
      if (mounted) {
        // Clover's script can't fill a second set of fields, so coming back to checkout needs a fresh page.
        window.location.reload();
        return;
      }
      mounted = true;
      for (const { type, id } of CARD_FIELDS) {
        const field = elements.create(type, FIELD_STYLES);
        const report = (state: FieldEvent) => {
          latest = state;
          onState(state);
        };
        field.mount(`#${id}`);
        field.addEventListener("change", report);
        field.addEventListener("focus", () => onFocus(type));
        field.addEventListener("blur", (state) => {
          onFocus(null);
          report(state);
        });
      }
    },
    async createToken() {
      // Clover's script never answers if a field was skipped, so check before asking it.
      const errors: CardErrors = {};
      for (const { type, label } of CARD_FIELDS) {
        const { touched, error } = latest[type] ?? {};
        if (!touched) errors[type] = `Enter your ${label.toLowerCase().replace("zip", "ZIP")}.`;
        else if (error) errors[type] = error;
      }
      return Object.keys(errors).length > 0 ? { errors } : clover.createToken();
    },
  };
}

/** One form per page load: Clover's script keeps global state and can't be started twice. */
export function loadCardForm(settings: CloverSettings): Promise<CardForm> {
  cardForm ??= start(settings).catch((err) => {
    cardForm = null; // let a later visit try again
    throw err;
  });
  return cardForm;
}
