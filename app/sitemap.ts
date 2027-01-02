import type { MetadataRoute } from "next";
import { commerce } from "@/lib/commerce";
import { SITE_URL } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const books = await commerce.listBooks();

  return [
    { url: `${SITE_URL}/`, priority: 1 },
    { url: `${SITE_URL}/about`, priority: 0.6 },
    { url: `${SITE_URL}/merch`, priority: 0.8 },
    { url: `${SITE_URL}/events`, priority: 0.7 },
    ...books.map((book) => ({ url: `${SITE_URL}/product/${book.slug}`, priority: 0.7 })),
  ];
}
