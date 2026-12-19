import { AuctionCreateView } from "@/components/AuctionCreateView";

export default function SalePage() {
  return (
    <main className="min-h-dvh w-full bg-white">
      <AuctionCreateView mode="direct_sale" />
    </main>
  );
}
