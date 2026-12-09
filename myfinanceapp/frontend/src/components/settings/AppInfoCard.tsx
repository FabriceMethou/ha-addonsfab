import { Card } from "../shadcn";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function AppInfoCard() {
  return (
    <>
      {/* Application Information */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <h2 className="text-lg font-semibold text-foreground mb-4">
          Application Information
        </h2>
        <div className="border-t border-border pt-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-foreground-muted">Version</p>
              <p className="font-semibold text-foreground">
                2.0.0 (React + FastAPI)
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted">Database</p>
              <p className="font-semibold text-foreground">SQLite</p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted">Frontend</p>
              <p className="font-semibold text-foreground">
                React 18 + Shadcn + TypeScript
              </p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted">Backend</p>
              <p className="font-semibold text-foreground">FastAPI + Python</p>
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
