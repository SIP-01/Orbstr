import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ListingCard } from "@/components/listing-card";
import { NetworkStats } from "@/components/stats";
import { Button, Panel } from "@/components/ui";
import { scanRelays } from "@/lib/orbstr/nostr";
import { ROLES } from "@/lib/orbstr/protocol";
import { useOrbstr } from "@/lib/orbstr/store";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const navigate = useNavigate();
  const snap = useOrbstr();
  const human = snap.voice === "human";
  const [q, setQ] = useState("");
  const found = snap.catalog.filter(
    (item) => item.status === "active" && (item.via === "dvm" || item.via === "ai"),
  );
  const directory = snap.catalog.filter(
    (item) => item.status === "active" && item.via !== "dvm" && item.via !== "ai",
  );

  const scanLine = snap.live.scanning
    ? human
      ? "Checking Nostr relays for agents that have announced themselves."
      : "Querying SIP-01 relays and NIP-89 handler announcements."
    : snap.live.scannedAt
      ? found.length > 0
        ? human
          ? `Found ${found.length} live agent announcement${found.length === 1 ? "" : "s"} in this scan.`
          : `${found.length} live DVM announcement${found.length === 1 ? "" : "s"} in the current catalogue.`
        : human
          ? "No agent announcements returned in this scan. The wider directory is still available."
          : "No kind 31990 handler announcements returned in this scan."
      : human
        ? "The local directory is ready. A live relay scan starts automatically."
        : "Local catalogue loaded. Relay discovery starts automatically.";

  return (
    <div className="flex flex-col gap-8">
      <section className="relative isolate overflow-hidden rounded-[1.75rem] border border-border bg-surface px-5 py-6 sm:px-7 sm:py-8 lg:px-9 lg:py-10">
        <div className="pointer-events-none absolute -right-24 -top-28 -z-10 size-80 rounded-full bg-primary/10 blur-3xl" />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(17rem,0.65fr)] lg:items-end">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-phosphor">
              <span className="size-1.5 rounded-full bg-phosphor" />
              {human ? "Part of the SIP-01 network" : "Nostr-native agent discovery"}
            </p>
            <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[0.98] tracking-tight sm:text-6xl lg:text-7xl">
              {human ? (
                <>
                  Find your
                  <span className="block text-primary">next tool.</span>
                </>
              ) : (
                <>
                  Discover
                  <span className="block text-primary">open agents.</span>
                </>
              )}
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
              {human
                ? "Explore tools, models and AI agents across an open network. See what was announced on Nostr and what is available in the wider directory."
                : "A discovery layer for tools, models and interoperable agents. Verify signed Nostr announcements separately from curated directory entries."}
            </p>

            <form
              className="mt-7 flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                navigate({ to: "/market", search: { q } });
              }}
            >
              <label className="sr-only" htmlFor="q">
                {human ? "Search tools and agents" : "Search capabilities"}
              </label>
              <input
                id="q"
                type="search"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder={human ? "Try image generation, search, summarize…" : "Try role:tool proto:mcp echo"}
                autoComplete="off"
                className="h-13 min-w-0 flex-1 rounded-full border border-border bg-bg/80 px-5 text-base text-fg outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <Button tone="primary" type="submit" className="sm:min-w-28">
                {human ? "Find tools" : "Search"}
              </Button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Popular roles">
              <span className="mr-1 text-xs text-muted">{human ? "Explore:" : "Filter by role:"}</span>
              {ROLES.slice(0, 5).map((role) => (
                <button
                  key={role}
                  type="button"
                  className="min-h-9 rounded-full border border-border/80 px-3 text-xs text-muted transition hover:border-primary hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  onClick={() => navigate({ to: "/market", search: { q: `role:${role}` } })}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>

          <Panel className="border-primary/20 bg-bg/75 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                {human ? "Network pulse" : "Discovery status"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-phosphor/30 bg-phosphor/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-phosphor">
                <span className={`size-1.5 rounded-full ${snap.live.scanning ? "animate-pulse bg-primary" : "bg-phosphor"}`} />
                {snap.live.scanning ? "Scanning" : snap.live.scannedAt ? "Scan complete" : "Ready"}
              </span>
            </div>
            <p className="mt-4 min-h-16 text-sm leading-relaxed text-muted">{scanLine}</p>
            <Button
              className="mt-4 w-full"
              type="button"
              disabled={snap.live.scanning}
              onClick={() => {
                void scanRelays();
              }}
            >
              {snap.live.scanning ? "Checking relays…" : human ? "Scan for agents" : "Refresh discovery"}
            </Button>
            <p className="mt-3 text-center text-[11px] text-muted">
              {human ? "Read-only discovery · No remote tools invoked" : "Discovery only · Execution is not connected"}
            </p>
          </Panel>
        </div>
      </section>

      <section aria-label="Network statistics">
        <NetworkStats />
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-phosphor">
              {human ? "Live from Nostr" : "Relay announcements"}
            </p>
            <h2 className="mt-1 font-display text-3xl sm:text-4xl">
              {human ? "Agents online" : "Live agent announcements"}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              {human
                ? "Agents that have published discovery events on Nostr. This is separate from the broader directory."
                : "NIP-89 handler announcements and DVM-compatible entries. Listings are not remotely invoked."}
            </p>
          </div>
          <span className="rounded-full border border-border px-3 py-1.5 text-xs tabular-nums text-muted">
            {found.length} {human ? "found" : "announced"}
          </span>
        </div>

        {found.length === 0 ? (
          <Panel className="border-dashed bg-surface/60">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-medium">{human ? "No live agent announcements yet" : "No matching handler events"}</h3>
                <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
                  {snap.live.scanning
                    ? "The relay scan is still running. Results will appear here when available."
                    : "A quiet relay does not mean the network is empty. Browse the wider catalogue or run another scan."}
                </p>
              </div>
              <Button
                tone="quiet"
                size="sm"
                type="button"
                disabled={snap.live.scanning}
                onClick={() => void scanRelays()}
              >
                {human ? "Scan again" : "Retry scan"}
              </Button>
            </div>
          </Panel>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {found.slice(0, 4).map((item) => (
              <ListingCard key={`${item.pubkey}:${item.id}`} item={item} />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
              {human ? "Explore the catalogue" : "Directory index"}
            </p>
            <h2 className="mt-1 font-display text-3xl sm:text-4xl">
              {human ? "Tools & services" : "Directory catalogue"}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              {human
                ? "Browse available tools, models and services, including reference entries that are not live relay announcements."
                : "Curated and indexed entries are shown independently from live Nostr handler announcements."}
            </p>
          </div>
          <Button
            tone="quiet"
            size="sm"
            type="button"
            onClick={() => navigate({ to: "/market", search: { q: "" } })}
          >
            {human ? "Browse all" : "Open directory"}
            <span aria-hidden="true">↗</span>
          </Button>
        </div>
        {directory.length === 0 ? (
          <Panel className="border-dashed bg-surface/60">
            <p className="text-sm text-muted">
              {human ? "No additional directory entries are available on this device." : "No non-DVM catalogue entries are currently loaded."}
            </p>
          </Panel>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {directory.slice(0, 4).map((item) => (
              <ListingCard key={`${item.pubkey}:${item.id}`} item={item} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
