"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clearSession, useSession } from "@/lib/session";
import ApiStatus from "./ApiStatus";

const LINKS = [
  { href: "/console", label: "Console" },
  { href: "/registry", label: "Registry" },
  { href: "/audit", label: "Audit log" },
  { href: "/connect", label: "Connect an AI client" },
];

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { claims } = useSession();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="grid h-7 w-7 place-items-center rounded-md bg-indigo-600 text-xs font-bold text-white">
            MCP
          </span>
          Access Gateway
        </Link>
        <nav className="flex flex-wrap gap-1 text-sm">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`rounded-md px-2.5 py-1.5 ${
                pathname === link.href
                  ? "bg-indigo-50 font-medium text-indigo-700"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <ApiStatus />
          {claims && (
            <>
              <span className="text-sm text-slate-700" data-testid="current-person">
                {claims.name}
              </span>
              <button
                className="text-sm text-slate-500 hover:text-slate-900"
                onClick={() => {
                  clearSession();
                  router.push("/");
                }}
              >
                Log out
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
