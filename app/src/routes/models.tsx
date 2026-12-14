import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Chip, Panel } from "@/components/ui";
import { createNostrModelMagnet, type NostrModel } from "@/lib/orbstr/models";
import { useOrbstr } from "@/lib/orbstr/store";

export const Route = createFileRoute("/models")({
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === "string" ? search.q : "",
  }),
  component: Models,
});

type ModelFilter = "all" | "model" | "dataset";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Size not supplied";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function sourceLabel(model: NostrModel): string {
  switch (model.source) {
    case "openface": return "OpenFace archive";
    case "pirateface": return "PirateFace archive";
    case "mixed": return "OpenFace + PirateFace";
    default: return "Nostr publisher";
  }
}

function matchesModel(model: NostrModel, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    model.title,
    model.modelId,
    model.type,
    model.source,
    model.architecture,
    model.quantization,
    model.params,
    model.license,
    model.revision,
    model.upstream,
    ...model.formats,
    ...model.categories,
    ...model.files.map((file) => file.name),
    model.description,
  ].filter(Boolean).join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function ModelCard({ model }: { model: NostrModel }) {
  const hashedFiles = model.files.filter((file) => Boolean(file.sha256)).length;
  const magnet = createNostrModelMagnet(model);
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Chip active>{model.type}</Chip>
        <Chip>{sourceLabel(model)}</Chip>
        {model.formats.slice(0, 4).map((format) => <Chip key={format}>{format}</Chip>)}
        <span className="ml-auto text-xs text-muted">{new Date(model.createdAt * 1000).toLocaleDateString()}</span>
      </div>
      <div>
        <h2 className="break-words font-display text-2xl leading-tight">{model.title}</h2>
        <p className="mt-1 break-all font-mono text-xs text-muted">{model.modelId}</p>
      </div>
      {model.description && <p className="text-sm leading-relaxed text-muted">{model.description}</p>}
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted">Payload size</dt><dd className="mt-1">{formatBytes(model.totalSize)}</dd></div>
        <div><dt className="text-xs text-muted">Architecture</dt><dd className="mt-1">{model.architecture || "Unspecified"}</dd></div>
        <div><dt className="text-xs text-muted">Quantization</dt><dd className="mt-1">{model.quantization || "Unspecified"}</dd></div>
        <div><dt className="text-xs text-muted">Parameters</dt><dd className="mt-1">{model.params || "Unspecified"}</dd></div>
        <div><dt className="text-xs text-muted">License</dt><dd className="mt-1">{model.license || "Unspecified"}</dd></div>
        <div><dt className="text-xs text-muted">Files / SHA-256</dt><dd className="mt-1">{model.files.length} / {hashedFiles}</dd></div>
      </dl>
      <div className="rounded-xl bg-surface-2 p-3">
        {model.infoHashV1 && (
          <>
            <p className="text-xs text-muted">BitTorrent v1 infohash</p>
            <p className="mt-1 break-all font-mono text-xs">{model.infoHashV1}</p>
          </>
        )}
        {model.infoHashV2 && (
          <>
            <p className="mt-3 text-xs text-muted">BitTorrent v2 infohash</p>
            <p className="mt-1 break-all font-mono text-xs">{model.infoHashV2}</p>
          </>
        )}
      </div>
      {model.health && (
        <div className="rounded-xl border border-border bg-surface-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Latest tracker scrape</p>
            <span className="text-xs text-muted">{new Date(model.health.createdAt * 1000).toLocaleString()}</span>
          </div>
          <p className="mt-2 text-sm">
            {model.health.seeders.toLocaleString()} reported seeders
            {model.health.leechers !== undefined ? " · " + model.health.leechers.toLocaleString() + " reported leechers" : ""}
            {model.health.completed !== undefined ? " · " + model.health.completed.toLocaleString() + " completed" : ""}
          </p>
          <p className="mt-1 text-xs text-muted">
            Signed report by {model.health.pubkey.slice(0, 12)}… · Not independently trusted by Orbstr.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <a href={magnet} className="inline-flex h-10 items-center rounded-full border border-primary bg-primary px-4 text-sm font-medium text-primary-ink">
          Open magnet
        </a>
        {model.upstream && (
          <a href={model.upstream} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">
            Upstream page
          </a>
        )}
      </div>
      <div className="border-t border-border pt-3 text-xs text-muted">
        Signed Nostr event verified · Publisher: <span className="font-mono">{model.pubkey.slice(0, 12)}…</span>
        {model.files.length > 0 && (
          <span> · {hashedFiles} of {model.files.length} files include publisher-supplied SHA-256 hashes</span>
        )}
      </div>
    </article>
  );
}

function Models() {
  const { q } = Route.useSearch();
  const snap = useOrbstr();
  const [query, setQuery] = useState(q);
  const [filter, setFilter] = useState<ModelFilter>("all");
  const models = useMemo(() => {
    return snap.live.models
      .filter((model) => filter === "all" || model.type === filter)
      .filter((model) => matchesModel(model, query))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [snap.live.models, filter, query]);

  const modelCount = snap.live.models.filter((model) => model.type === "model").length;
  const datasetCount = snap.live.models.filter((model) => model.type === "dataset").length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-phosphor">NIP-35 · kind 2003</p>
          <h1 className="mt-2 font-display text-4xl">AI Models &amp; Datasets</h1>
          <p className="mt-2 max-w-2xl text-muted">
            Discover signed model and dataset announcements from NostrFace and OpenFace relays. Orbstr reads native NIP-35 kind-2003 events and signed kind-2005 tracker-scrape updates without changing SIP-01 or Orbstr capability events.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="https://nostrface.co/discover" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-full border border-border px-4 text-sm hover:border-primary">NostrFace</a>
          <a href="https://openface.co" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-full border border-border px-4 text-sm hover:border-primary">OpenFace</a>
          <a href="https://pirateface.co" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-full border border-border px-4 text-sm hover:border-primary">PirateFace</a>
        </div>
      </header>

      <Panel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted">
            <p>{snap.live.scanning ? "Scanning relays for signed kind-2003 events…" : `${snap.live.models.length} latest verified listing(s) · ${modelCount} model(s) · ${datasetCount} dataset(s)`}</p>
            <p className="mt-1 text-xs">{snap.live.scannedAt ? `Last scan completed ${new Date(snap.live.scannedAt).toLocaleTimeString()}` : "Automatic relay refresh starts when Orbstr opens"} · refreshes every 5 minutes while open</p>
          </div>
          <div className="flex gap-2">
            {(["all", "model", "dataset"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={"h-9 rounded-full border px-3 text-xs capitalize " + (filter === value ? "border-primary bg-primary text-primary-ink" : "border-border text-muted hover:border-primary")}
              >
                {value === "all" ? "All" : value === "model" ? "Models" : "Datasets"}
              </button>
            ))}
          </div>
        </div>
        <input
          aria-label="Search models and datasets"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search title, model ID, architecture, quantization, format, license…"
          className="h-12 w-full rounded-full border border-border bg-surface px-5 outline-none focus:border-primary"
        />
      </Panel>

      {models.length === 0 ? (
        <Panel>
          <h2 className="font-display text-xl">{snap.live.scanning ? "Searching Nostr relays" : "No matching model events yet"}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {snap.live.scanning
              ? "Orbstr is querying kind 2003 alongside its existing capability, handler and SIP-01 observation filters."
              : snap.live.models.length === 0
                ? "No valid NIP-35 model or dataset events were returned by the configured relays in the last scan. NostrFace can import OpenFace and PirateFace listings and publish them as kind-2003 events; once those events are available on a relay in this pool, they will appear here."
                : "Try a broader search or switch the model/dataset filter."}
          </p>
          {!snap.live.scanning && snap.live.models.length === 0 && (
            <p className="mt-3 text-sm text-muted">
              For source publishing, see the NostrFace CLI commands <code>nf import openface</code> and <code>nf import pirateface</code>.
            </p>
          )}
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {models.map((model) => <ModelCard key={model.eventId} model={model} />)}
        </div>
      )}

      <p className="text-xs leading-relaxed text-muted">
        Trust boundary: Orbstr verifies each Nostr event signature and validates the NIP-35 metadata before display. OpenFace/PirateFace source labels are publisher-supplied category tags, not independent endorsements. File contents are not downloaded or verified here; validate SHA-256 hashes after obtaining files in a trusted download workflow. Opening a magnet hands it to the torrent client you choose.
      </p>
    </div>
  );
}
