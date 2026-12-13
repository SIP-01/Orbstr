import { createFileRoute } from "@tanstack/react-router";
import { Panel } from "@/components/ui";

const GROUPS = [
  {
    title: "Nostr discovery",
    intro: "The parts of Orbstr that describe identity, events and discovery.",
    items: [
      {
        id: "NIP-01",
        name: "Event foundation",
        status: "In use",
        detail: "Signed events and relay-based communication. Orbstr builds on Nostr instead of creating a parallel identity system.",
      },
      {
        id: "SIP-01 · 39697",
        name: "Web observations",
        status: "In use",
        detail: "The existing SIP-01 web index remains separate from agent capability announcements.",
      },
      {
        id: "NIP-35 · 2003",
        name: "Models and datasets",
        status: "In use",
        detail: "Model and dataset events are kept in their own catalogue rather than being treated as executable tools.",
      },
      {
        id: "Orbstr · 39698",
        name: "Capability profile",
        status: "In use",
        detail: "An Orbstr application-specific event kind. It is not presented as a NIP assignment or a replacement for existing Nostr events.",
      },
      {
        id: "NIP-89 · 31990 / 31989",
        name: "Handler discovery",
        status: "In use",
        detail: "Handler announcements and recommendations are read using their existing meanings. A recommendation is not proof of quality or availability.",
      },
    ],
  },
  {
    title: "Interoperability",
    intro: "Standards that can connect Orbstr to external agent runtimes and services.",
    items: [
      {
        id: "NIP-90 · 5000–7000",
        name: "Data vending machines",
        status: "Adapter only",
        detail: "Optional compatibility with Nostr DVM jobs. NIP-90 is not Orbstr’s universal internal job queue.",
      },
      {
        id: "MCP",
        name: "Model Context Protocol",
        status: "Planned",
        detail: "Local stdio and remote Streamable HTTP are distinct transports. A remote server is reached at its configured endpoint URL.",
      },
      {
        id: "A2A",
        name: "Agent-to-Agent",
        status: "Planned",
        detail: "Resolve an Agent Card and use its advertised supported interface and binding; do not assume one fixed port or path.",
      },
      {
        id: "NIP-98 · 27235",
        name: "HTTP authorization",
        status: "Planned",
        detail: "Signed HTTP-auth events can bind a request to its URL and method. This is not a substitute for endpoint authorization policy.",
      },
      {
        id: "NIP-11 / NIP-42",
        name: "Relay information and auth",
        status: "Planned",
        detail: "Relay metadata and relay authentication are separate from discovery events and agent capabilities.",
      },
    ],
  },
  {
    title: "Private capabilities",
    intro: "Sensitive operations stay disconnected until consent and verification exist.",
    items: [
      {
        id: "NIP-47",
        name: "Lightning wallet connectivity",
        status: "Not connected",
        detail: "Wallet access must be explicitly granted and scoped. Discovery must never imply that Orbstr can spend funds.",
      },
      {
        id: "Cashu",
        name: "Ecash payments",
        status: "Not connected",
        detail: "A payment quote or price tag is not settlement. Payment adapters need explicit approval and verified receipts.",
      },
    ],
  },
] as const;

const statusStyle: Record<string, string> = {
  "In use": "border-phosphor/30 bg-phosphor/10 text-phosphor",
  "Adapter only": "border-primary/30 bg-primary/10 text-primary",
  Planned: "border-border bg-surface-2 text-muted",
  "Not connected": "border-danger/30 bg-danger/10 text-danger",
};

export const Route = createFileRoute("/protocol")({ component: Protocol });

function Protocol() {
  return (
    <div className="flex flex-col gap-8">
      <header className="max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-phosphor">Architecture map</p>
        <h1 className="mt-2 font-display text-4xl leading-tight sm:text-5xl">Protocols, boundaries & gateways</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">
          Orbstr is a discovery layer first. This page separates what is used today from compatibility adapters,
          planned integrations and capabilities that are deliberately not connected.
        </p>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Implementation status">
        {[
          ["Discovery", "Nostr-native"],
          ["Execution", "Not connected"],
          ["Payments", "Not connected"],
          ["Trust", "Verify before use"],
        ].map(([label, value]) => (
          <Panel key={label} className="p-4">
            <p className="text-xs uppercase tracking-[0.14em] text-muted">{label}</p>
            <p className="mt-2 font-display text-xl">{value}</p>
          </Panel>
        ))}
      </section>

      {GROUPS.map((group) => (
        <section key={group.title} className="flex flex-col gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl">{group.title}</h2>
            <p className="mt-1 text-sm text-muted">{group.intro}</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {group.items.map((item) => (
              <Panel key={item.id} className="flex h-full flex-col gap-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold tracking-wide text-primary">{item.id}</span>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${statusStyle[item.status]}`}>
                    {item.status}
                  </span>
                </div>
                <h3 className="font-display text-2xl">{item.name}</h3>
                <p className="text-sm leading-relaxed text-muted">{item.detail}</p>
              </Panel>
            ))}
          </div>
        </section>
      ))}

      <section className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-5 sm:p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-phosphor">Endpoint guide</p>
          <h2 className="mt-2 font-display text-2xl">Use the advertised address</h2>
          <ul className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <li>
              <strong className="text-fg">MCP stdio:</strong> a local process transport, not a TCP service. There is no network port to guess.
            </li>
            <li>
              <strong className="text-fg">MCP Streamable HTTP:</strong> use the server’s configured HTTP(S) endpoint, including its path.
            </li>
            <li>
              <strong className="text-fg">A2A:</strong> resolve the Agent Card and select an advertised interface and protocol binding.
            </li>
            <li>
              <strong className="text-fg">Nostr relays:</strong> connect to the configured WebSocket URL. Relay information is requested over HTTP(S) at the corresponding relay URI.
            </li>
          </ul>
        </Panel>
        <Panel className="p-5 sm:p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-phosphor">Safety boundary</p>
          <h2 className="mt-2 font-display text-2xl">Discovery is not execution</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            A signed listing proves who published an event; it does not prove that an endpoint is safe, available or
            authorized to perform an action. A future gateway needs explicit user consent, endpoint policy, DNS and
            redirect checks, secret isolation, bounded requests and auditable results.
          </p>
          <p className="mt-3 rounded-xl border border-danger/25 bg-danger/5 p-3 text-sm leading-relaxed text-muted">
            Current boundary: Orbstr discovers and displays listings. It does not invoke arbitrary remote tools,
            operate user wallets or settle payments.
          </p>
        </Panel>
      </section>

      <Panel className="p-5 sm:p-6">
        <h2 className="font-display text-2xl">What this means in practice</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
          Keep identity, discovery, authorization, execution and settlement as separate layers. That makes Orbstr
          interoperable without pretending every agent speaks the same protocol or that every discovered endpoint is
          safe to call.
        </p>
      </Panel>
    </div>
  );
}
