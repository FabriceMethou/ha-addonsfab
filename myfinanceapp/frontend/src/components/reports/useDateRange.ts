import { useEffect, useState } from "react";
import { endOfMonth, format, startOfMonth, subMonths } from "date-fns";

/** A complete date: four-digit year, so a half-typed one never reaches a query. */
export const isCompleteDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && Number(s.slice(0, 4)) >= 1000;

/** The period Overview and Tag reports share: a preset or custom dates. */
export function useDateRange() {
  const [dateRange, setDateRange] = useState("current_month");
  const [startDate, setStartDate] = useState(
    format(startOfMonth(new Date()), "yyyy-MM-dd"),
  );
  const [endDate, setEndDate] = useState(
    format(endOfMonth(new Date()), "yyyy-MM-dd"),
  );
  // Draft values for the custom-range date inputs. A native <input type="date">
  // fires onChange for every intermediate valid date while the year is being
  // typed (0002 -> 0020 -> 0202 -> 2026), which would otherwise refetch the
  // reports with a wrong year. We keep what the user types in these drafts and
  // only commit a complete date (4-digit year) to startDate/endDate — the values
  // that drive the queries — after a short pause.
  const [startDateInput, setStartDateInput] = useState(startDate);
  const [endDateInput, setEndDateInput] = useState(endDate);

  // Sync drafts when start/end are set programmatically (range presets).
  useEffect(() => setStartDateInput(startDate), [startDate]);
  useEffect(() => setEndDateInput(endDate), [endDate]);


  // Commit a complete date to the query state after the user stops typing.
  useEffect(() => {
    if (!isCompleteDate(startDateInput)) return;
    const id = setTimeout(() => setStartDate(startDateInput), 500);
    return () => clearTimeout(id);
  }, [startDateInput]);
  useEffect(() => {
    if (!isCompleteDate(endDateInput)) return;
    const id = setTimeout(() => setEndDate(endDateInput), 500);
    return () => clearTimeout(id);
  }, [endDateInput]);

  // Handle date range selection
  const handleDateRangeChange = (range: string) => {
    setDateRange(range);
    const now = new Date();

    switch (range) {
      case "current_month":
        setStartDate(format(startOfMonth(now), "yyyy-MM-dd"));
        setEndDate(format(endOfMonth(now), "yyyy-MM-dd"));
        break;
      case "last_month": {
        // Braces scope the declaration to this case: without them the binding
        // leaks into every other branch of the switch.
        const lastMonth = subMonths(now, 1);
        setStartDate(format(startOfMonth(lastMonth), "yyyy-MM-dd"));
        setEndDate(format(endOfMonth(lastMonth), "yyyy-MM-dd"));
        break;
      }
      case "last_3_months":
        setStartDate(format(subMonths(now, 3), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
      case "last_6_months":
        setStartDate(format(subMonths(now, 6), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
      case "year_to_date":
        setStartDate(format(new Date(now.getFullYear(), 0, 1), "yyyy-MM-dd"));
        setEndDate(format(now, "yyyy-MM-dd"));
        break;
    }
  };

  return {
    dateRange,
    startDate,
    endDate,
    startDateInput,
    endDateInput,
    setStartDateInput,
    setEndDateInput,
    handleDateRangeChange,
  };
}

export type DateRangeState = ReturnType<typeof useDateRange>;
