export interface SalesTaxRule {
  /** Two-letter code of the state the order ships to. */
  state: string;
  /** 0.05 means 5%. */
  rate: number;
  /** Whether that state taxes the shipping charge too. */
  taxesShipping: boolean;
}

/**
 * Clover charges the tax we send and doesn't work out rates by address. Orders to a state that isn't
 * listed are charged no tax.
 * TODO(client): get the states and rates from the store's accountant. `null` means nobody has decided
 * yet and keeps live checkout closed; an empty list would mean "approved: collect no tax".
 */
export const SALES_TAX: SalesTaxRule[] | null = null;

/** Lets sandbox purchases show a tax line. A made-up rate, never used for live payments. */
export const TEST_SALES_TAX: SalesTaxRule[] = [{ state: "NY", rate: 0.1, taxesShipping: true }];
