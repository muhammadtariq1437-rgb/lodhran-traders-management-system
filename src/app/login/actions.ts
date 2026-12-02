"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { login } from "@/server/auth";

const schema = z.object({ username: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) });

export async function loginAction(_: { error?: string } | undefined, fd: FormData) {
  const parsed = schema.safeParse({ username: fd.get("username"), password: fd.get("password") });
  if (!parsed.success) return { error: "Enter your username and password." };
  const res = await login(parsed.data.username, parsed.data.password);
  if (!res.ok) return { error: res.error };
  // A temporary password goes straight to the change-password page (no bounce through the dashboard).
  redirect(res.mustChangePassword ? "/account" : "/");
}
