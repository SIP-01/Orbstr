import { createFileRoute } from "@tanstack/react-router";
import { BookOpenCheck, ExternalLink, Fingerprint, HardDrive, ShieldCheck } from "lucide-react";
import { Panel, Button } from "@/components/ui";

const VAULT_URL = "https://open-knowledge-vault-sip-01.vercel.app";
const VAULT_REPO = "https://github.com/SIP-01/Open-Knowledge-Vault";

export const Route = createFileRoute("/vault")({ component: Vault });

function Vault() {
  return (
    <div className="flex flex-col gap-8">
      <header className="max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-phosphor">SIP-01 ecosystem · preservation</p>
        <h1 className="mt-2 font-display text-4xl leading-tight sm:text-5xl">Open Knowledge Vault</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">
          The preservation workspace beside Orbstr's capability discovery layer. Curate bibliographic records,
          verify authorized files, replicate them to independent storage, and publish signed Nsite snapshots.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button tone="primary" onClick={() => window.open(VAULT_URL, "_blank", "noopener,noreferrer")}>
            Open Knowledge Vault <ExternalLink size={15} />
          </Button>
          <a href={VAULT_REPO} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm text-muted transition hover:border-primary hover:text-fg">
            Source code <ExternalLink size={14} />
          </a>
        </div>
      </header>
      <section className="grid gap-3 sm:grid-cols-2" aria-label="Vault capabilities">
        <Panel className="p-5">
          <BookOpenCheck className="mb-3 text-primary" size={22} />
          <h2 className="font-display text-xl">Catalogue & discovery</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">Browser-local catalogue with metadata discovery from public bibliographic sources. Imported records remain metadata-only until rights are reviewed.</p>
        </Panel>
        <Panel className="p-5">
          <ShieldCheck className="mb-3 text-phosphor" size={22} />
          <h2 className="font-display text-xl">Rights-aware preservation</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">Binary attachments and replication require a rights basis and an explicit attestation for the exact file. Unknown or unclear rights stay metadata-only.</p>
        </Panel>
        <Panel className="p-5">
          <HardDrive className="mb-3 text-primary" size={22} />
          <h2 className="font-display text-xl">Verified replicas</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">Blossom stores content-addressed objects. The Vault reads uploaded objects back and checks SHA-256 before counting a replica as verified.</p>
        </Panel>
        <Panel className="p-5">
          <Fingerprint className="mb-3 text-phosphor" size={22} />
          <h2 className="font-display text-xl">Owner-approved publication</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">NIP-07 or NIP-55 signers approve named-site manifests and immutable snapshots. Private keys remain inside the signer; Orbstr never needs an nsec.</p>
        </Panel>
      </section>
      <Panel className="border-primary/20 p-5 sm:p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-phosphor">Protocol boundaries</p>
        <h2 className="mt-2 font-display text-2xl">Connected, not conflated</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Orbstr discovers agents and capabilities using its separate application profile (kind 39698) and NIP-89 handler events.
          SIP-01 kind 39697 remains the web-observation index. The Vault publishes NIP-5A named-site events (kind 35128 and snapshot kind 5128)
          and stores authorized binary objects on Blossom. These event families retain their own schemas, provenance and permissions.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">A published event or signed listing proves authorship, not copyright, safety, availability or durable retention. Check rights, provider behavior and replica health independently.</p>
      </Panel>
    </div>
  );
}
