import { dispatchToExpress } from "@/server/nextjsBridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return dispatchToExpress(request);
}

export async function POST(request: Request) {
  return dispatchToExpress(request);
}

export async function PATCH(request: Request) {
  return dispatchToExpress(request);
}

export async function PUT(request: Request) {
  return dispatchToExpress(request);
}

export async function DELETE(request: Request) {
  return dispatchToExpress(request);
}
