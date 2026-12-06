"use client";
// Renders the page only with a valid session; otherwise offers the way back to sign-in.
import Link from "next/link";
import { useIsClient, useSession } from "@/lib/session";
import Nav from "./Nav";

export default function SessionGate({ children }: { children: React.ReactNode }) {
  const isClient = useIsClient();
  const { claims } = useSession();
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-7xl px-6 py-6">
        {!isClient ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : claims ? (
          children
        ) : (
          <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
            <p className="text-sm text-slate-600">You are not signed in, or your session ended.</p>
            <Link
              href="/"
              className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
            >
              Choose a demo person
            </Link>
          </div>
        )}
      </main>
    </>
  );
}
