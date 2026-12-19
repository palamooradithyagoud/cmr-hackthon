export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatOfferedRate(
  rate: string | null | undefined,
  unit: string
): string | null {
  const trimmed = rate?.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return `₹${trimmed}/${unit}`;
  }
  if (/^\d+(\.\d+)?\s*\//.test(trimmed)) {
    return `₹${trimmed}`;
  }
  return trimmed;
}

export function formatTimeRemaining(endsAtIso: string): string {
  const diffMs = new Date(endsAtIso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return "Ended";
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 1) return `${hours}h ${minutes}m left`;
  return `${Math.max(1, minutes)}m left`;
}
