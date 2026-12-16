import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GameScreen } from "./components/game-screen";
import { Login } from "./components/login";
import { DemoScreen } from "./demo/demo-screen";

async function getSession(): Promise<boolean> {
  const res = await fetch("/api/session");
  if (!res.ok) throw new Error(`Session check failed (${res.status})`);
  return ((await res.json()) as { authenticated: boolean }).authenticated;
}

/** `/demo` replays a finished game without signing in; nothing links to it. */
const isDemo = () => location.pathname.replace(/\/+$/, "") === "/demo";

export function App() {
  return isDemo() ? <DemoScreen /> : <Authed />;
}

function Authed() {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: ["session"], queryFn: getSession, staleTime: Infinity });
  const recheck = () => qc.invalidateQueries({ queryKey: ["session"] });

  if (session.isLoading) return null;
  if (session.isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-muted-foreground">
        Can't reach the live server. Retrying when you reload.
      </div>
    );
  }
  if (!session.data) return <Login onSuccess={recheck} />;
  return <GameScreen onSignedOut={recheck} />;
}
