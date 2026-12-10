// Security: the lists the page and its tabs share.
import { useQuery } from "@tanstack/react-query";
import { authAPI } from "../../services/api";
import { useAuth } from "../../contexts/AuthContext";

/** Every user, for an administrator (empty for anyone else). */
export function useUsers() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["users"],
    queryFn: async () => (await authAPI.listUsers()).data.users || [],
    enabled: !!user?.is_admin,
  });
}

/** The sign-ins this person may see. */
export function useLoginHistory() {
  return useQuery({
    queryKey: ["login-history"],
    queryFn: async () => (await authAPI.getLoginHistory()).data.history || [],
    initialData: [],
  });
}

export const errorText = (error: any) =>
  error.response?.data?.detail || error.message || "Unknown error";
