import { Card } from "../shadcn";
import PhoneAppCard from "../PhoneAppCard";

/** Moved out of the page unchanged; every prop is the page's own. */
export default function AccountInfoCard(props: any) {
  const { user } = props;
  return (
    <>
      {/* Account Information */}
      <Card className="p-6 rounded-xl border border-border bg-card/50 backdrop-blur-sm">
        <h2 className="text-lg font-semibold text-foreground mb-4">
          Account Information
        </h2>
        <div className="border-t border-border pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-foreground-muted">Username</p>
              <p className="font-semibold text-foreground">{user?.username}</p>
            </div>
            <div>
              <p className="text-sm text-foreground-muted">Role</p>
              <p className="font-semibold text-foreground">
                {user?.is_admin ? "Administrator" : "User"}
              </p>
            </div>
          </div>
        </div>
      </Card>

      <PhoneAppCard />
    </>
  );
}
