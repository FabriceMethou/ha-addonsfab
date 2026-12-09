import { Card } from "../shadcn";
import PhoneAppCard from "../PhoneAppCard";

/** Who is signed in, then the phone app. */
export default function AccountInfoCard(props: any) {
  const { user } = props;
  return (
    <>
      <Card className="p-5 rounded-xl border border-border bg-card/70">
        <h2 className="text-lg font-semibold text-foreground mb-1">Your account</h2>
        <p className="text-sm text-foreground-muted">
          Signed in as <span className="font-medium text-foreground">{user?.username}</span>
          {user?.is_admin ? ", administrator" : ""}
        </p>
      </Card>

      <PhoneAppCard />
    </>
  );
}
