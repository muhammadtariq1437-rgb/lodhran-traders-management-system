import Link from "next/link";
import { ShieldX } from "lucide-react";
import { PERMISSIONS, type Permission } from "@/lib/permissions";

export default async function Forbidden({ searchParams }: { searchParams: Promise<{ need?: string }> }) {
  const { need } = await searchParams;
  const label = need && need in PERMISSIONS ? PERMISSIONS[need as Permission] : null;
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="card max-w-md p-8 text-center">
        <ShieldX className="mx-auto mb-3 size-10 text-danger" />
        <h1 className="text-lg font-bold">Access restricted</h1>
        <p className="mt-2 text-sm text-muted">Your role does not include {label ? <strong>“{label}”</strong> : "this permission"}. Ask the owner if you need access.</p>
        <Link href="/" className="link mt-4 inline-block text-sm">Back to dashboard</Link>
      </div>
    </div>
  );
}
