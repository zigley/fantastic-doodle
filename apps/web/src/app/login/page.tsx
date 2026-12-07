import { redirect } from "next/navigation";
import { isDashboardAuthDisabled } from "@/lib/auth-mode";
import { loadDashboardEnv } from "@/lib/dashboard-env";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  loadDashboardEnv();
  if (isDashboardAuthDisabled()) {
    // Login page removed in local single-user mode.
    redirect("/");
  }
  return <LoginForm />;
}
