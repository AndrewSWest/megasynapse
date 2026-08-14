import { useQuery, useQueryClient } from "@tanstack/react-query";

interface UsageData {
  usedCents: number;
  limitCents: number;
  baseLimitCents: number;
  rolloverCents: number;
  remainingCents: number;
  percentUsed: number;
  periodEnd: string;
  promptTokensUsed: number;
  completionTokensUsed: number;
  cachedTokensUsed: number;
}

export function useUsageLimit() {
  const queryClient = useQueryClient();

  const { data: usageData, isLoading } = useQuery<UsageData>({
    queryKey: ["/api/subscription/usage"],
    refetchInterval: 60000,
  });

  const percentUsed = usageData?.percentUsed ?? 0;
  const isLimitReached = percentUsed >= 100;
  const isLimitWarning = percentUsed >= 80 && percentUsed < 100;
  const remainingCents = usageData?.remainingCents ?? 0;

  const invalidateUsage = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/subscription/usage"] });
  };

  return {
    usageData,
    isLoading,
    isLimitReached,
    isLimitWarning,
    remainingCents,
    invalidateUsage,
  };
}
