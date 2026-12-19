import { AuctionDetailView } from "@/components/AuctionDetailView";

export default async function AuctionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <main className="min-h-dvh w-full bg-white">
      <AuctionDetailView itemId={id} />
    </main>
  );
}
