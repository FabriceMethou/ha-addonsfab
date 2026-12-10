// Recipients: the types and small helpers the page and its windows share.
import { useQueryClient } from '@tanstack/react-query';

export interface Recipient {
  id: number;
  name: string;
  transaction_count: number;
  first_used: string | null;
  last_used: string | null;
  /** Transactions filed under this recipient with another spelling. */
  variant_count: number;
}

export interface RenamePreview {
  old_name: string;
  new_name: string;
  affected: number;
  existing_count: number;
  merges_into_existing: boolean;
}

export interface DuplicateGroup {
  id: number;
  name: string;
  keep: string;
  spellings: { name: string; transaction_count: number }[];
  affected: number;
}

export type EditMode = 'rename' | 'merge';

export const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? 's' : ''}`;

export const errorDetail = (error: any) =>
  error.response?.data?.detail || error.message || 'Unknown error';

/** A change to recipients relabels transactions and changes what the
 * recipient field of the transaction form offers: refresh all of them. */
export function useRefreshRecipients() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ['recipients-manage'] });
    queryClient.invalidateQueries({ queryKey: ['recipient-duplicates'] });
    queryClient.invalidateQueries({ queryKey: ['recipients'] });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
  };
}
