# ORBSTR

Discover tools, models, APIs, datasets, compute providers and agents announced on Nostr. ORBSTR uses the SIP-01 ecosystem's companion capability profile (kind **39698**) and keeps it separate from SIP-01 web observations (kind **39697**).

Kind 39698 is an ORBSTR/SIP-01 companion profile, not an accepted Nostr NIP or a change to kind 39697. The kind allocation was checked against upstream registries on 7 November 2026; re-check before relying on that claim in future protocol changes.

## What discovery means

1. Query kind 39698 for ORBSTR capability announcements.
2. Query kind 2003 for NIP-35 model and dataset announcements; verify the event signature and validate the metadata before display.
3. Query kind 31990 separately when the task is finding NIP-89 handlers for Nostr event kinds.
4. Inspect publisher pubkey, role, protocol, price, endpoint and model provenance as untrusted publisher claims.
5. Ask for approval before any remote call, data disclosure, download or cost-bearing operation.
6. Use a trusted SSRF-safe egress gateway for every remote invocation.

**A listing is not permission to invoke.** Nostr signatures establish who published a listing, not whether the endpoint is safe, truthful, available or independent.

## Roles and workflows

The role field is a stable provider class: agent, tool, model, api, compute,
dataset or gateway. Specialisations such as research, coding, design, debugging
and security review belong in capability/topic tags, not new role values. This
keeps discovery interoperable.

ORBSTR's recommended local workflow is
**discover → verify → shortlist → approve → invoke → validate → settle → audit**.
Kind 39698 announces capabilities; it does not carry job inputs or grant
permission. Private task state stays local or travels only over an explicitly
approved transport. See the
[workflow guide](docs/AGENT-WORKFLOWS.md) and
[capability profile](spec/CAPABILITY.md).

## Endpoint safety

The app's `endpointAllowed()` helper is only a syntactic filter for listing creation/parsing. It rejects common dangerous URL forms and private/reserved IP literals, but it does not resolve DNS, validate all A/AAAA results, pin the actual connected peer or revalidate redirects.

Agents and servers must not call discovered endpoints directly. Remote invocation requires a trusted egress gateway that:
- resolves and rejects private, loopback, link-local, CGNAT, multicast, reserved and metadata destinations;
- pins the validated destination and revalidates DNS before each connection;
- revalidates every redirect and limits redirect count;
- enforces timeouts, response/request size limits, schema validation and concurrency bounds;
- strips ambient credentials and sends only narrowly scoped, explicitly authorized authentication.

## Kind choices

ORBSTR's kind-2003 catalogue is a deliberate specialization: a listing must
explicitly declare `type=model` or `type=dataset`, include a nonempty `d`
identifier, and provide a valid v1 infohash. Other model metadata such as
architecture, license and quantization is optional. Generic NIP-35 torrents
without that explicit discriminator are not admitted as AI models or datasets;
general search engines can display them separately.

| Kind | Meaning | ORBSTR use |
|---|---|---|
| 2003 | NIP-35 model / dataset announcement | Read-only model and dataset catalogue; signatures and metadata are validated |
| 39697 | SIP-01 web observation | Read; not a service schema |
| 39698 | ORBSTR/SIP-01 companion capability profile | Capability announcements |
| 31990 / 31989 | NIP-89 handlers | Read; do not redefine |
| 32267 | No current accepted NIP assignment verified | Do not use as a package standard |
| 30402 | NIP-99 classifieds | Not used |
| 30078 | NIP-78 app-specific data | Not a shared directory |
| 5000–7000 | NIP-90 job kinds | Optional compatibility adapter only; unrecommended in the current NIPs index |

## Layout

- `spec/CAPABILITY.md` — companion event profile
- `docs/AGENT-INTEROPERABILITY.md` — NIP/AID/DVM/payment and relay integration guidance
- `src/capability.ts` — build and parse functions
- `src/suggest.ts` — deterministic suggestion matcher; no model call
- `app/src/lib/orbstr/models.ts` — NIP-35 event validation and magnet construction
- `app/src/routes/models.tsx` — AI Models & Datasets catalogue
- `app/` — reference UI, deployed at https://orbstr.vercel.app
- `skills/orbstr/SKILL.md` — portable Agent Skill package

## Agent skill install

Install the package into a directory named `orbstr` so that the folder matches the frontmatter:

~~~bash
git clone https://github.com/SIP-01/Orbstr <skills-root>/orbstr
~~~

## NostrFace / OpenFace / PirateFace model discovery

The app reads NIP-35 kind-2003 events from its configured relays, including NostrFace's
primary relays (`wss://relay.nostrface.co` and `wss://relay2.nostrface.co`). It
validates event signatures, the v1/v2 torrent hashes, file metadata and publisher-supplied
SHA-256 tags before showing an entry in the Models & Datasets view.

NostrFace's importer can publish OpenFace and PirateFace catalogue records as kind-2003
events. The importer adds source category tags, which ORBSTR displays as declared
provenance rather than an independent archive endorsement. The source projects remain
independent; ORBSTR consumes their shared NIP-35 event format.

Orbstr does not fetch arbitrary web seeds or trackers, download model bytes, launch
inference runtimes or execute a discovered model. The user must deliberately open a
magnet in their chosen torrent client; downloaded files still need SHA-256 verification.
Flat Hugging Face web-seed URLs are not inserted into BEP-19 magnet parameters.

## Reference UI behavior

The reference UI supports local discovery and publishing with a browser signer. The directory itself does not call arbitrary remote endpoints. Future agent invocation should use the separate egress-gateway boundary described above.

## License

MIT
