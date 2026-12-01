// "≈ 3 h 10 of work for Fabrice": what an expense costs in working time, at
// the hourly rate of its owner's work profile (from their salary lines, or
// typed). Shows nothing when that person has no profile or no salary.
import { useQuery } from "@tanstack/react-query";
import { workProfilesAPI } from "../services/api";

/** "3 h 10", "45 min", "2 days 4 h" (8-hour days). */
export function workTimeLabel(hours: number) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 8) {
    const whole = Math.floor(hours);
    const minutes = Math.round((hours - whole) * 60);
    return minutes ? `${whole} h ${String(minutes).padStart(2, "0")}` : `${whole} h`;
  }
  const days = Math.floor(hours / 8);
  const rest = Math.round(hours - days * 8);
  return `${days} day${days !== 1 ? "s" : ""}${rest ? ` ${rest} h` : ""}`;
}

export function WorkCost({
  amount,
  currency,
  ownerId,
  className = "text-xs text-foreground-muted",
}: {
  amount: number;
  currency?: string;
  ownerId?: number | null;
  className?: string;
}) {
  const { data: profiles } = useQuery({
    queryKey: ["work-profiles"],
    queryFn: async () => (await workProfilesAPI.getAll()).data.work_profiles,
    staleTime: 30 * 60 * 1000,
  });
  const profile = profiles?.find((p: any) => p.owner_id === ownerId);
  const size = Math.abs(amount || 0);
  const { data } = useQuery({
    queryKey: ["work-cost", ownerId, size, currency],
    queryFn: async () =>
      (await workProfilesAPI.calculate(size, ownerId!, currency)).data,
    enabled: !!profile && profile.hourly_rate > 0 && size > 0,
    staleTime: 30 * 60 * 1000,
  });
  if (!data || !profile) return null;
  return (
    <span className={className} title="At the hourly rate of the Work Hours page">
      ≈ {workTimeLabel(data.work_hours)} of work for {profile.owner_name}
    </span>
  );
}
