// Confirm deleting a security, holding or trade.
import ConfirmDialog from "../ConfirmDialog";
import type { InvestmentsState } from "./useInvestments";

export default function DeleteConfirmDialog({ inv }: { inv: InvestmentsState }) {
  const {
    deleteConfirm,
    setDeleteConfirm,
    deleteSecurityMutation,
    deleteHoldingMutation,
    deleteTransactionMutation,
  } = inv;
  // Items with a security_id are holdings (it's a foreign key); without, securities.
  const kind = deleteConfirm?.isTransaction ? "trade" : deleteConfirm?.security_id ? "holding" : "security";
  const mutation = { trade: deleteTransactionMutation, holding: deleteHoldingMutation, security: deleteSecurityMutation }[kind];
  const description = {
    trade: `This ${deleteConfirm?.transaction_type} of "${deleteConfirm?.symbol}" is deleted.`,
    holding: `"${deleteConfirm?.symbol}" is deleted, with every trade made in it.`,
    security: `"${deleteConfirm?.symbol}" is deleted, and can no longer be chosen for a new holding.`,
  }[kind];

  return (
    <ConfirmDialog
      open={!!deleteConfirm}
      onClose={() => setDeleteConfirm(null)}
      title={`Delete this ${kind}?`}
      description={description}
      onConfirm={() => mutation.mutate(deleteConfirm.id)}
      pending={mutation.isPending}
      size="sm"
    />
  );
}
