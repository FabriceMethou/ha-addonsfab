import { useQuery } from "@tanstack/react-query";
import { accountsAPI, currenciesAPI } from "../services/api";

// The lists many pages share. One reader per cache key, so every page holds
// the same shape under it (two shapes under one key once crashed a page).
const LISTS_STALE = 30 * 60 * 1000;

export function useAccounts(enabled = true) {
  return useQuery({
    queryKey: ["accounts"],
    queryFn: async (): Promise<any[]> => (await accountsAPI.getAll()).data.accounts ?? [],
    staleTime: LISTS_STALE,
    enabled,
  });
}

export function useOwners(enabled = true) {
  return useQuery({
    queryKey: ["owners"],
    queryFn: async (): Promise<any[]> => (await accountsAPI.getOwners()).data.owners ?? [],
    staleTime: LISTS_STALE,
    enabled,
  });
}

/** The active currencies. */
export function useCurrencies() {
  return useQuery({
    queryKey: ["currencies"],
    queryFn: async (): Promise<any[]> => (await currenciesAPI.getAll()).data.currencies ?? [],
    staleTime: LISTS_STALE,
  });
}

export function useBanks() {
  return useQuery({
    queryKey: ["banks"],
    queryFn: async (): Promise<any[]> => (await accountsAPI.getBanks()).data.banks ?? [],
    staleTime: LISTS_STALE,
  });
}
