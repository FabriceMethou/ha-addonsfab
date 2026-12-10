// The lines on screen as a CSV file, downloaded.
import { format } from "date-fns";

const HEADERS = ["ID", "Date", "Account", "Amount", "Currency", "Category", "Subcategory", "Description", "Recipient", "Tags"];

/** A field quoted when it holds a comma, a quote or a line break. */
const csvField = (value: unknown) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function exportTransactionsCsv(transactions: any[]) {
  const rows = transactions.map((t) => [
    t.id,
    t.date || "",
    t.account_name || "",
    t.amount,
    t.account_currency || "EUR",
    t.type_name || "",
    t.subtype_name || "",
    t.description || "",
    t.destinataire || "",
    t.tags || "",
  ]);
  const csv = [HEADERS, ...rows].map((row) => row.map(csvField).join(",")).join("\n");

  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `transactions_${format(new Date(), "yyyy-MM-dd_HHmmss")}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
