import { cookies } from "next/headers";
import Link from "next/link";
import { editor, database } from "@/lib/server";
import { redirect, notFound } from "next/navigation";
import Editor from "@/components/editor";
import AdminLoginButton from "@/components/admin-login-button";
import AdminSections from "@/components/admin-sections";
import AdminPayments from "@/components/admin-payments";
export default async function Admin({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  async function logout() {
    "use server";
    const db = await database();
    await db?.auth.signOut();
    redirect("/admin/login");
  }
  const path = (await params).section ?? [];
  const section = path[0] ?? "overview";
  const tabs = ["overview", "transactions", "payments"];
  if (path.length > 1 || !tabs.includes(section)) notFound();
  const db = await editor();
  if (!db) redirect("/admin/login?error=login");
  const { data, error } = await db
    .from("scenarios")
    .select(
      "*,scenario_versions!scenarios_published_version_id_fkey(version_number)",
    )
    .order("created_at");
  if (error) throw Error("Could not load scenarios");
  const current = (await cookies()).get("aster-scenario")?.value;
  const ordered = [...(data ?? [])].sort(
    (a, b) => Number(b.id === current) - Number(a.id === current),
  );
  return (
    <main className="admin admin-workspace">
      <small>BANKING ADMINISTRATION</small>
      <div className="row">
        <h1>Dashboard &amp; transactions</h1>
        <form action={logout}>
          <AdminLoginButton signOut />
        </form>
      </div>
      <AdminSections section={section}>
        {section === "payments" ? <AdminPayments /> : <Editor section={section} scenarios={ordered} />}
      </AdminSections>
      <Link href="/dashboard">Published preview →</Link>
    </main>
  );
}
