import Link from "next/link";
import { database } from "@/lib/server";
import { redirect } from "next/navigation";
import AdminLoginButton from "@/components/admin-login-button";
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  async function login(form: FormData) {
    "use server";
    const db = await database();
    if (!db) redirect("/admin/login?error=setup");
    const { error } = await db.auth.signInWithPassword({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    redirect(error ? "/admin/login?error=login" : "/admin");
  }
  const error = (await searchParams).error;
  return (
    <main className="admin-login-page"><div className="admin-login-shell">
      <div className="admin-login-intro"><span className="admin-login-mark" aria-hidden="true">A</span><span className="admin-login-eyebrow">ASTER / ADMINISTRATION</span><h1>Your workspace,<br />under control.</h1><p>Manage your dashboard, transactions and submitted payments in one place.</p><div className="admin-login-intro-footer">A secure space for your administration team</div></div>
      <div className="admin-login-card"><span className="admin-login-eyebrow">WELCOME BACK</span><h2>Editor sign in</h2><p>Enter your credentials to access the admin workspace.</p>
      {error && <p className="admin-login-error" role="alert">{error === "setup" ? "Configure Supabase to enable editor access." : "Editor access denied. Check your credentials and try again."}</p>}
      <form action={login}><label>Editor email<input type="email" required name="email" autoComplete="username" placeholder="you@example.com" /></label><label>Password<input type="password" required name="password" autoComplete="current-password" placeholder="Enter your password" /></label><AdminLoginButton /></form><Link className="admin-login-back" href="/">? Return to workspace</Link></div>
    </div></main>
  );
}
