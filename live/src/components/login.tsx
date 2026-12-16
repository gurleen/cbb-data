import { Button } from "@cbb/shared/ui/button";
import { type FormEvent, useState } from "react";

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) return onSuccess();
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? `Sign-in failed (${res.status})`);
    } catch {
      setError("Can't reach the server");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-xs space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Live game view</h1>
          <p className="mt-1 text-muted-foreground">
            Broadcast crew only. Enter the shared password.
          </p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm text-muted-foreground">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            // biome-ignore lint/a11y/noAutofocus: the only field on the page
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 w-full rounded-md border bg-surface px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="h-10 w-full" disabled={busy || !password}>
          {busy ? "Checking…" : "Open"}
        </Button>
      </form>
    </main>
  );
}
