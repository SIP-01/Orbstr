import { Link, useRouterState } from "@tanstack/react-router";
import { cva, type VariantProps } from "class-variance-authority";
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { LoginBridge, LoginPanel } from "@/components/login-sheet";
import { tally } from "@/lib/orbstr/stats";
import { scanRelays } from "@/lib/orbstr/nostr";
import { hydrateStore, setVoice, useOrbstr, type Voice } from "@/lib/orbstr/store";

const buttonStyles = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border font-medium transition duration-200 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      tone: {
        primary: "border-primary bg-primary text-primary-ink hover:brightness-105",
        quiet: "border-border bg-surface text-fg hover:border-primary",
        ghost: "border-transparent bg-transparent text-muted hover:text-fg",
      },
      size: {
        md: "h-11 px-4 text-sm",
        sm: "h-9 min-h-9 px-3 text-sm",
      },
    },
    defaultVariants: { tone: "quiet", size: "md" },
  },
);

export function Button({
  tone,
  size,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>) {
  return <button className={buttonStyles({ tone, size, className })} {...props} />;
}

const INTERNAL_NAV = [
  { to: "/", agent: "Search", human: "Find" },
  { to: "/market", agent: "Market", human: "Browse" },
  { to: "/models", agent: "Models", human: "Models" },
  { to: "/publish", agent: "Publish", human: "Add" },
  { to: "/agents", agent: "Agents", human: "Help" },
  { to: "/protocol", agent: "Protocol", human: "How" },
  { to: "/vault", agent: "Vault", human: "Preserve" },
] as const;

// Web documents are searched by the companion SIP-01 client (kind 39697).
const EXTERNAL_NAV = { to: "https://sipstr.vercel.app", agent: "Web ↗", human: "Web search ↗", external: true } as const;
const NAV = [...INTERNAL_NAV, EXTERNAL_NAV] as const;

export function Shell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const snap = useOrbstr();
  const human = snap.voice === "human";
  const stats = tally(snap);
  const localNav = INTERNAL_NAV;

  useEffect(() => {
    hydrateStore();
    const timer = window.setTimeout(() => {
      void scanRelays();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <LoginBridge />
      <header className="sticky top-0 z-30 border-b border-border bg-bg/90 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-4">
          <div className="flex min-h-[4.5rem] items-center justify-between gap-3 py-2">
            <Link to="/" aria-label="ORBSTR home" className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <img src="/favicon.svg" alt="" className="size-9 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate font-sans text-lg font-extrabold leading-none tracking-[0.14em]">ORBSTR</span>
                <span className="mt-1 hidden text-[10px] uppercase tracking-[0.16em] text-muted sm:block">Nostr search for agents</span>
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-border px-3 py-2 text-xs text-muted sm:inline-flex">
                <span className={`size-1.5 rounded-full ${stats.relaysUp > 0 ? "bg-phosphor" : "bg-danger"}`} />
                {stats.relaysUp}/{stats.relays} relays
              </span>
              <VoiceToggle voice={snap.voice} />
              <LoginControl npub={snap.npub} human={human} />
            </div>
          </div>

          <nav className="hidden items-center gap-1 border-t border-border py-2 md:flex" aria-label="Primary navigation">
            {NAV.map((item) => {
              const label = human ? item.human : item.agent;
              if ("external" in item) {
                return (
                  <a
                    key={item.to}
                    href={item.to}
                    target="_blank"
                    rel="noreferrer"
                    title="Search the SIP-01 web index"
                    className="inline-flex min-h-10 items-center rounded-full px-3 text-sm text-muted transition hover:bg-surface hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {label}
                  </a>
                );
              }
              const active = item.to === "/" ? path === "/" : path.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={
                    "inline-flex min-h-10 items-center rounded-full px-3 text-sm transition " +
                    (active
                      ? "border border-primary/30 bg-primary/10 text-primary"
                      : "text-muted hover:bg-surface hover:text-fg")
                  }
                >
                  {label}
                </Link>
              );
            })}
            <span className="ml-auto text-xs text-muted">
              {stats.listings} listings <span className="px-1 text-border">·</span> {stats.dvms} agents
            </span>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:py-8 md:pb-10">
        {children}
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 px-2 pt-2 shadow-[0_-12px_35px_rgba(0,0,0,0.28)] backdrop-blur-xl md:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
        aria-label="Mobile navigation"
      >
        <div className="mx-auto grid max-w-lg grid-cols-7 gap-1">
          {localNav.map((item) => {
            const active = item.to === "/" ? path === "/" : path.startsWith(item.to);
            const label = human ? item.human : item.agent;
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[10px] font-medium transition " +
                  (active ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface hover:text-fg")
                }
              >
                <span className="max-w-full truncate">{label}</span>
                <span className={`h-0.5 w-4 rounded-full ${active ? "bg-primary" : "bg-transparent"}`} />
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function VoiceToggle({ voice }: { voice: Voice }) {
  return (
    <div className="flex h-10 shrink-0 items-center rounded-full border border-border p-0.5" role="group" aria-label="Display language">
      {(["agent", "human"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={voice === option}
          className={
            "h-9 rounded-full px-2.5 text-xs font-medium capitalize transition sm:px-3 sm:text-sm " +
            (voice === option ? "bg-primary text-primary-ink" : "text-muted hover:text-fg")
          }
          onClick={() => setVoice(option)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function LoginControl({ npub, human }: { npub: string | null; human: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={
          "h-10 max-w-24 truncate rounded-full border px-3 text-xs font-medium transition sm:max-w-36 sm:text-sm " +
          (npub
            ? "border-border bg-surface text-phosphor hover:border-phosphor"
            : "border-primary bg-primary text-primary-ink hover:brightness-105")
        }
        onClick={() => setOpen((value) => !value)}
      >
        {npub ? `${npub.slice(0, 8)}…` : human ? "Sign in" : "Log in"}
      </button>
      {open && (
        <>
          <button
            className="fixed inset-0 z-40 cursor-default bg-black/55 backdrop-blur-[2px]"
            type="button"
            aria-label="Close sign-in panel"
            onClick={() => setOpen(false)}
          />
          <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 max-h-[calc(100dvh-8rem)] overflow-y-auto sm:absolute sm:inset-auto sm:right-0 sm:bottom-auto sm:mt-2 sm:max-h-[calc(100dvh-6rem)] sm:w-80">
            <LoginPanel human={human} onDone={() => setOpen(false)} />
          </div>
        </>
      )}
    </div>
  );
}

export function Chip({ children, active = false }: { children: ReactNode; active?: boolean }) {
  return (
    <span
      className={
        "inline-flex h-7 items-center rounded-full border px-2.5 text-xs uppercase tracking-wide " +
        (active ? "border-primary text-primary" : "border-border text-muted")
      }
    >
      {children}
    </span>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-border bg-surface p-4 ${className}`}>{children}</section>;
}
