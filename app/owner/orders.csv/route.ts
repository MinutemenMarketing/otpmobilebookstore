import { NextResponse, type NextRequest } from "next/server";
import { paymentMode } from "@/lib/checkout/config";
import { isOwner, ownerCode } from "@/lib/owner/access";
import { listOwnerOrders, pirateShipCsv } from "@/lib/owner/orders";

/** Orders to ship, ready to drop into Pirate Ship. One service and one package type per file. */
export async function GET(request: NextRequest) {
  const mode = paymentMode();
  if (!ownerCode() || !mode) return new NextResponse("Not found", { status: 404 });
  if (!(await isOwner())) return NextResponse.redirect(new URL("/owner", request.url), 303);
  const service = request.nextUrl.searchParams.get("service") ?? "";
  const kind = request.nextUrl.searchParams.get("package") ?? "";
  if (!/^(media-mail|ground-advantage)$/.test(service) || !/^(box|mailer)$/.test(kind)) return new NextResponse("Not found", { status: 404 });
  const orders = (await listOwnerOrders(mode)).filter((o) => o.shipping_service === service && o.parcel?.packageKind === kind);
  return new NextResponse(pirateShipCsv(orders), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pirate-ship-${service}-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
