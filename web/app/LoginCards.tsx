"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui";
import { login, usePeople } from "@/lib/hooks";
import { saveSession } from "@/lib/session";

const WHAT_TO_TRY: Record<string, string> = {
  "ana.petrovic": "Search, open profiles, add a skill. Confidential projects stay hidden.",
  "marko.ilic": "Reads a confidential project, then cannot copy it into another source.",
  "lena.gruber": "Platform admin: simulates a tool rug pull, sees everyone's audit lines.",
  "jonas.keller": "External contractor: documents only, no skills directory, no write actions.",
};

export default function LoginCards() {
  const people = usePeople();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(personId: string) {
    setPending(personId);
    setError(null);
    try {
      const { access_token } = await login(personId);
      saveSession(access_token);
      router.push("/console");
    } catch {
      setError("Sign-in failed. The API may still be waking up; try again in a few seconds.");
      setPending(null);
    }
  }

  if (!people.data) {
    return (
      <p className="mt-4 text-sm text-slate-500">
        {people.isError ? "The API is not reachable yet." : "Loading demo people…"}
      </p>
    );
  }
  return (
    <>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {people.data.people.map((person) => (
          <div
            key={person.id}
            className="flex flex-col rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{person.name}</p>
                <p className="text-sm text-slate-600">
                  {person.title} · {person.office}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                {person.groups.map((group) => (
                  <Badge key={group}>{group}</Badge>
                ))}
              </div>
            </div>
            <p className="mt-3 flex-1 text-sm text-slate-600">{WHAT_TO_TRY[person.id]}</p>
            <button
              onClick={() => signIn(person.id)}
              disabled={pending !== null}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:bg-indigo-300"
            >
              {pending === person.id ? "Signing in…" : `Log in as ${person.name.split(" ")[0]}`}
            </button>
          </div>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-rose-700">{error}</p>}
    </>
  );
}
