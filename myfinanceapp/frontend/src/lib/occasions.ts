// What an expense was for, when it is not the usual spending (2.67.0). It still
// counts as spending and in its budget, and shows apart from the usual. The
// keys are stored on each line; the server's list is OCCASIONS in
// app/finance_db/sql.py: add a new one in both places.
export const OCCASIONS = [
  { value: "holiday", label: "Holiday" },
  { value: "family", label: "Friends & family" },
] as const;

export const occasionLabel = (value?: string | null) =>
  OCCASIONS.find((o) => o.value === value)?.label;
