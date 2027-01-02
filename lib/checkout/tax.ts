export interface SalesTaxRule {
  /** Two-letter code of the state the order goes to, or is picked up in. */
  state: string;
  /** 5 means 5%. Must equal the rate stored in Clover. */
  percent: number;
  /** Whether that state taxes the shipping or delivery charge too. */
  taxesShipping: boolean;
  /** The matching tax rate in the store's Clover account. Clover refuses tax without them. */
  cloverName: string;
  cloverId: string;
}

/**
 * Clover's Hosted Checkout ignores the store's default tax settings and charges only the tax we send.
 * It doesn't work out rates by address either, so orders to a state that isn't listed pay no tax.
 * https://docs.clover.com/dev/docs/creating-a-hosted-checkout-session#add-taxes-to-transactions
 *
 * TODO(client): get the states and rates from the store's accountant. `null` means nobody has decided
 * yet and keeps live checkout closed; an empty list would mean "approved: collect no tax".
 */
export const SALES_TAX: SalesTaxRule[] | null = null;

/** A made-up rate for the sandbox, where it needs a 10% tax rate in the test merchant. Never live. */
export function testSalesTax(): SalesTaxRule[] {
  const cloverId = process.env.CLOVER_TEST_TAX_RATE_ID;
  return cloverId ? [{ state: "NY", percent: 10, taxesShipping: true, cloverName: "Test tax", cloverId }] : [];
}

/** Clover writes rates as whole numbers: 10% is 1000000. */
export const cloverRate = (percent: number) => Math.round(percent * 100_000);
