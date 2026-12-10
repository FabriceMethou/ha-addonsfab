/** What each kind of backup is called on screen. */
const LABELS: Record<string, string> = {
  auto: "Automatic",
  manual: "By hand",
  imported: "Uploaded",
  pre_restore: "Before a restore",
  pre_repair: "Before a repair",
};

export const backupTypeLabel = (type: string) => LABELS[type] ?? type;
