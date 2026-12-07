import { requireAuth } from "@/lib/auth";
import { isDashboardAuthDisabled } from "@/lib/auth-mode";
import { logout } from "../login/actions";
import { DashboardNav } from "./DashboardNav";
import ResearchOnlyChip from "./ResearchOnlyChip";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAuth();
  const authDisabled = isDashboardAuthDisabled();

  return (
    <>
      <header className="header">
        <div className="container" style={{ paddingTop: 0, paddingBottom: 0 }}>
          <div className="header-bar">
            <div>
              <h1>Market Research Desk</h1>
              <DashboardNav />
            </div>
            <div className="header-actions">
              {authDisabled ? (
                <span style={{ color: "var(--text-dim)", fontSize: 12 }}>
                  Local mode
                </span>
              ) : (
                <>
                  <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                    {session.username}
                  </span>
                  <form action={logout}>
                    <button
                      type="submit"
                      className="button button-secondary"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                    >
                      Logout
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <ResearchOnlyChip />

      <div className="container">{children}</div>
    </>
  );
}

