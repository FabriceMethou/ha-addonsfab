// Settings: helpers the page and its parts share.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { currenciesAPI, settingsAPI } from "../../services/api";
import { useToast } from "../../contexts/ToastContext";

/** A rate to EUR as the edit form shows it: six significant digits. */
export const rateText = (rate: number) => String(Number(rate.toPrecision(6)));

/** The household's preferences (display currency, switches). */
export function useSettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await settingsAPI.getAll()).data.settings || {},
  });
}

/** Saves one preference, e.g. a switch. */
export function useSaveSetting(failure = "Failed to update the setting") {
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) => settingsAPI.update(key, value),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
    onError: (error: any) => toast.error(error.response?.data?.detail || failure),
  });
}

/** Every currency, inactive ones included, for managing them. */
export function useAllCurrencies() {
  return useQuery({
    queryKey: ["currencies", { active_only: false }],
    queryFn: async () => (await currenciesAPI.getAll(false)).data.currencies || [],
    staleTime: 30 * 60 * 1000,
  });
}

/** The daily ECB rates: whether they are on, and how recent they are. */
export function useRateStatus() {
  return useQuery({
    queryKey: ["currency-rates"],
    queryFn: async () => (await currenciesAPI.getRateStatus()).data,
  });
}
