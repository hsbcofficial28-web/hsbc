"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LoadingLabel } from "@/components/admin-loading";

const tabs = [
  { href: "/admin", label: "Card amounts", section: "overview" },
  { href: "/admin/transactions", label: "Transactions", section: "transactions" },
  { href: "/admin/payments", label: "Submitted payments", section: "payments" },
];

export default function AdminSections({ section, children }: { section: string; children: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <>
    <nav className="filters admin-section-nav" aria-label="Admin sections">
      {tabs.map((tab) => <Link key={tab.section} href={tab.href} aria-current={section === tab.section ? "page" : undefined} onNavigate={(event) => {
        if (section === tab.section) return;
        event.preventDefault();
        startTransition(() => router.push(tab.href));
      }}>{tab.label}</Link>)}
    </nav>
    {pending ? <div className="admin-section-loading"><LoadingLabel>Loading section...</LoadingLabel></div> : children}
  </>;
}
