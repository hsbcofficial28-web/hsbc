"use client";

import { LoadingLabel } from "@/components/admin-loading";
import { useFormStatus } from "react-dom";

export default function AdminLoginButton({ signOut = false }: { signOut?: boolean }) {
  const { pending } = useFormStatus();
  return <button className={signOut ? undefined : "primary"} type="submit" disabled={pending}>{pending ? <LoadingLabel>{signOut ? "Signing out..." : "Signing in..."}</LoadingLabel> : signOut ? "Editor sign out" : "Sign in"}</button>;
}
