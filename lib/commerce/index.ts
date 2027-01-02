import { catalogProvider } from "./catalog-provider";
import type { CommerceProvider } from "./types";

/** Server-only: importing this from a client component would ship the whole catalog to the browser. */
export const commerce: CommerceProvider = catalogProvider;

export type { CommerceProvider } from "./types";
