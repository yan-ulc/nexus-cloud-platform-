# Nexus Cloud Platform — Master PRD & Engineering Blueprint

**Document ID:** NCP-001 | **Version:** 1.0 | **Status:** Proposed, not implemented  
**Owner:** Project maintainer | **Audience:** Cloud engineer learner, reviewers, coding agents  
**Delivery:** 16-week indicative roadmap | **Budget:** IDR 0 incremental cloud spend, subject to verified quotas  
**Language:** English technical identifiers; Indonesian explanatory prose.

## 1. Executive summary

Nexus Cloud Platform adalah platform infrastruktur production-style untuk perusahaan e-commerce fiktif Nexus Commerce. Produk utama bukan toko online, melainkan sistem yang memungkinkan developer mengirim perubahan aplikasi secara aman, otomatis, terukur dan dapat dipulihkan. Workload e-commerce adalah alat pembuktian kemampuan platform. Project harus berjalan lokal terlebih dahulu, kemudian di cloud bila resource gratis tersedia. Tidak boleh mengklaim production SLA, high availability lintas node, atau hasil pengujian yang belum dibuktikan.

### 1.1 Goals and non-goals

- G1: Infrastruktur reproducible melalui Terraform dan Ansible.
- G2: Aplikasi multi-service dapat dijalankan lokal dan di Kubernetes.
- G3: Release immutable melalui CI, registry, GitOps dan approval.
- G4: Security controls, metrics, logs, traces, alerting, backup dan restore dapat diuji.
- G5: Portfolio berisi bukti teknis, keputusan arsitektur, runbook dan laporan biaya.
- Non-goals: pembayaran asli, data pelanggan nyata, marketplace lengkap, multi-region HA, managed Kubernetes berbayar, compliance certification, traffic publik skala besar.

### 1.2 Personas and user stories

| Persona | User story | Acceptance |
|---|---|---|
| Customer simulasi | Melihat produk dan membuat pesanan | Pesanan tersimpan dan status dapat dibaca |
| Admin | Mengelola katalog dan pesanan | Akses admin terpisah dari pelanggan |
| Developer | Mengirim fitur tanpa SSH | Merge menghasilkan image dan deployment dev |
| Reviewer | Menyetujui release | Digest yang diuji dipromosikan tanpa rebuild |
| Operator | Menemukan penyebab error | Dashboard, log dan trace dapat dikorelasikan |
| Cloud engineer | Memulihkan sistem | Rebuild dan restore terukur |

## 2. Agent execution contract

Dokumen ini adalah source of truth awal. Semua keputusan yang belum disetujui ditandai proposed. Agent harus membaca repository dan status aktual sebelum mengubah file; jangan menganggap milestone selesai hanya karena tertulis di sini.

1. Kerjakan satu ticket atau kelompok kecil sesuai dependency. Sebelum coding, jelaskan tujuan, file yang akan berubah, risiko, dan acceptance criteria.
2. Gunakan versi stable yang kompatibel dan pin versi/digest; catat versi aktual dalam `docs/versions.md`. Jangan mengarang versi, output command, endpoint atau kuota.
3. Jangan provisioning cloud, mengaktifkan billing, menghapus data, membuka port publik, merotasi credential, atau menjalankan destructive command tanpa persetujuan eksplisit. Tampilkan plan terlebih dahulu.
4. Jangan membaca atau menulis secret ke log, Git, prompt, screenshot atau artifact. Gunakan placeholder dan secret store. Jangan meminta user menempelkan private key.
5. Implementasi minimal yang memenuhi acceptance; jangan menambah service/framework tanpa ADR. Jangan mengubah scope diam-diam.
6. Jalankan test yang relevan; laporkan command, exit status, hasil aktual, test yang tidak dijalankan dan alasannya. Jangan menandai PASS tanpa evidence.
7. Setiap ticket selesai: update `docs/progress.md`, dokumentasi, changelog bila relevan, dan usulkan commit. Jangan push/merge tanpa otorisasi.
8. Jika ada blocker, berhenti pada boundary yang aman, jelaskan alternatif local-first. Ajarkan konsep kepada web developer sebelum command.

### 2.1 Ticket template

```markdown
ID: NCP-xxx
Status: TODO | IN_PROGRESS | BLOCKED | REVIEW | DONE
Dependencies:
Objective / problem:
Implementation steps:
Files changed:
Acceptance criteria:
Verification commands and actual output:
Evidence path:
Risks / rollback:
Learning notes:
```

## 3. Decisions, assumptions and resource constraints

| ID | Proposed default | Rationale / alternative |
|---|---|---|
| ADR-001 | React + Vite, TypeScript, Express | Familiar web stack; replace with existing app after approval |
| ADR-002 | PostgreSQL + Valkey + BullMQ-compatible worker | Persistent orders and asynchronous jobs; verify compatibility |
| ADR-003 | OCI free-eligible VM, Ubuntu LTS | Cloud networking practice; local fallback if unavailable |
| ADR-004 | Docker Compose then K3d local / K3s cloud | Learn lifecycle before orchestration |
| ADR-005 | Terraform + Ansible | Provisioning separated from configuration |
| ADR-006 | GitHub Actions + GHCR + Argo CD + Helm | Build once, promote immutable digest |
| ADR-007 | SOPS + age with explicit GitOps decryption integration | Encrypted Git secrets; alternative manual bootstrap secret for MVP |
| ADR-008 | Grafana Cloud + Alloy + OpenTelemetry | Avoid hosting full telemetry stack on small VM |
| ADR-009 | PostgreSQL logical dumps + encrypted off-host backup | Affordable recovery; not continuous PITR |
| ADR-010 | Single-node cloud, namespaces per environment | Cost constraint; not true HA or strong tenant isolation |

Hardware unknown: assess CPU, RAM, disk, OS before selecting topology. Suggested local 16 GB RAM / 4+ cores / 60 GB free disk; 8 GB can run reduced stack sequentially. Cloud sizing is conditional, not a verified entitlement. No credit card/billing activation without owner approval. If no VM available, use local K3d and mark cloud acceptance BLOCKED, not PASS.

## 4. Architecture

### 4.1 Logical topology

```mermaid
flowchart TB
  U[Customer / Admin] --> E[DNS + TLS edge]
  E --> I[Ingress controller]
  subgraph K[Single K3s cluster - lab]
    I --> F[Frontend]
    I --> A[Backend API]
    A --> P[(PostgreSQL)]
    A --> V[(Valkey queue/cache)]
    V --> W[Worker]
    W --> P
    A --> O[(Object storage)]
    G[Argo CD] --> F
    G --> A
    G --> W
    T[Alloy / OTel collector]
  end
  D[Developer] --> R[Application Git repo]
  R --> CI[GitHub Actions: test scan build]
  CI --> H[GHCR immutable images]
  CI --> PR[GitOps change PR]
  PR --> G
  H -. image pull .-> K
  T --> M[Grafana Cloud]
  P --> B[Encrypted off-host backups]
  TF[Terraform] --> C[Cloud network VM storage]
  AN[Ansible] --> C
  C --> K
```

Ingress routes `/` to frontend and `/api` to backend. Browser never connects directly to PostgreSQL, Valkey or storage administration. Worker has no public endpoint. Admin uses application authorization; cluster administration uses restricted access, not public dashboard. Telemetry arrows are logical: collector receives metrics/logs/traces from instrumented workloads.

### 4.2 Physical deployment profiles

| Profile | Topology | Purpose |
|---|---|---|
| local-compose | One workstation, Compose services | Development and dependency discovery |
| local-k8s | K3d, one server and optional agents | Kubernetes and multi-node simulation |
| cloud-min | One eligible Linux VM, K3s | Public demo and actual cloud operations |
| cloud-expanded | Optional separate data VM / additional nodes | Only after quota and cost approval |

Cloud-min shares failure domain. Dev/staging/prod namespaces use separate credentials, database names/users, queue prefixes or instances and storage paths. Never copy real data across environments. Keep dev local and activate staging on demand if RAM is insufficient. Namespace isolation alone is not a security boundary for hostile tenants.

### 4.3 Network plan

Proposed VCN `10.20.0.0/16`, public subnet `10.20.1.0/24`, reserved private subnet `10.20.2.0/24`. Verify no overlap with workstation VPN, K3s pod/service CIDRs or existing networks. Private subnet may remain unused in cloud-min. No paid NAT gateway by default. Internet gateway and routes only where required. SSH restricted to operator IP or approved private access; no public Kubernetes API, database, Redis, Grafana admin or Argo CD admin. Public HTTP/HTTPS only if using direct ingress; tunnel profile uses outbound tunnel and no public application ports. Custom domain optional and may cost money; local demo remains valid without domain. TLS required before exposing authenticated public app.

| Service | Internal port | Exposure |
|---|---:|---|
| Frontend | 3000 | Ingress only |
| API | 8080 | Ingress /api only |
| PostgreSQL | 5432 | API/worker only |
| Valkey | 6379 | API/worker only |
| Object storage S3 API | 9000 local | API/worker only |
| Kubernetes API | 6443 | Operator restricted |
| OTLP | 4317/4318 | Internal only |

## 5. Application requirements — Nexus Commerce

Use synthetic data and a minimal UI. Existing application may replace proposed stack if it satisfies contracts below. Keep business logic small so cloud work remains primary.

| ID | Requirement | Acceptance |
|---|---|---|
| APP-01 | Catalog list/detail and admin CRUD | Seed products, read and update with role checks |
| APP-02 | Customer login and admin role | Password hashes, secure session/token, unauthorized access denied |
| APP-03 | Checkout simulation | Transaction creates order and items; no payment gateway |
| APP-04 | Async order processing | Worker consumes job, retries bounded, records status |
| APP-05 | Product images | Store synthetic image in S3-compatible storage; no public admin API |
| APP-06 | Health and readiness | Liveness checks process; readiness checks essential dependencies with timeout |
| APP-07 | Observability | Structured JSON logs, request ID, metrics and trace propagation |
| APP-08 | Data migration and seed | Versioned migrations, repeatable synthetic seed, documented rollback limitations |

### 5.1 API contract (proposed)

| Method/path | Purpose | Auth |
|---|---|---|
| GET /api/products | Paginated catalog | Public |
| GET /api/products/:id | Product detail | Public |
| POST /api/auth/login | Authenticate | Public, rate limited |
| POST /api/orders | Create order | Customer |
| GET /api/orders/:id | Read own order | Owner/admin |
| POST/PATCH /api/admin/products | Create/update catalog | Admin |
| GET /health | Process liveness | Internal |
| GET /ready | Dependency readiness | Internal |
| GET /metrics | Prometheus metrics | Internal |

Use consistent JSON error shape `{code,message,requestId}`, validation, bounded pagination and timeouts. Checkout accepts idempotency key; database uniqueness prevents duplicate order creation. Use integer minor currency units, never float for price. Store UTC timestamps. Do not log credentials, tokens or personal data. API spec in `docs/api/openapi.yaml`.

### 5.2 Data model and asynchronous consistency

Tables: users(id,email,password_hash,role), products(id,sku,name,price_minor,stock,image_key), orders(id,user_id,status,total_minor,idempotency_key,created_at), order_items(order_id,product_id,quantity,unit_price_minor), outbox(id,event_type,payload,status,attempts,created_at). Foreign keys, unique SKU/email/idempotency scope, positive quantity and nonnegative price/stock. Checkout transaction writes order and outbox together; dispatcher retries queue publication; worker idempotently updates status. Queue is at-least-once, not exactly-once. Failed jobs enter bounded retry/dead-letter handling. MVP may use simpler DB polling worker if ADR documents trade-off. Test duplicate deliveries and restart.

### 5.3 Configuration contract

`APP_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `AUTH_SECRET`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `LOG_LEVEL`. `.env.example` contains placeholders only. Validate required values at startup. No secrets in frontend build variables. Use separate service credentials and environment-specific configuration.

## 6. Stack decomposition

| Layer | Stack | Implementation responsibility | Verification |
|---|---|---|---|
| Workstation | Ubuntu/WSL2, Bash, Git | CLI, permissions, processes, SSH, DNS | health-check script and troubleshooting lab |
| App | React/Vite, Express/TS, worker | Minimal workload, tests, instrumentation | API integration tests |
| Data | PostgreSQL, Valkey, S3-compatible storage | migrations, persistent volumes, queue, files | restart and duplicate job tests |
| Container | Docker, Compose | multi-stage builds, non-root, healthchecks, internal networks | clean compose startup |
| Cloud | OCI VCN, compute, storage, IAM | network, routes, NSG, keys, tagging | access matrix and billing audit |
| IaC | Terraform | modules, state, plan, drift, rebuild | fmt/validate/plan, safe rebuild |
| Configuration | Ansible | users, SSH, firewall, packages, K3s install | second run idempotent |
| Orchestration | K3d/K3s, kubectl, Helm | deployments, services, PVC, probes, quotas, HPA | rollout and pod failure tests |
| Delivery | GitHub Actions, GHCR, Argo CD | CI, digest promotion, reconciliation | commit-to-dev and rollback |
| Security | Trivy, SOPS/age, Kyverno | scan, encrypted config, admission, RBAC | negative tests |
| Telemetry | Alloy, OpenTelemetry, Grafana Cloud | metrics, logs, traces, alerts | injected fault and notification |
| Recovery | pg_dump/pg_restore, Restic or encrypted object upload | schedule, retention, restore | isolated recovery drill |
| Performance | k6 | baseline, ramp, stress, capacity | measured latency/error/throughput |
| FinOps | provider billing + resource inventory | quotas, rightsizing, cleanup | actual cost report |

## 7. Repository and engineering conventions

```text
nexus-cloud-platform/
  application/{frontend,api,worker}/
  application/compose.yaml
  application/.env.example
  infrastructure/modules/{network,compute,storage,iam}/
  infrastructure/environments/{lab,cloud}/
  configuration/{inventory,playbooks,roles}/
  platform/charts/nexus/
  platform/bootstrap/
  gitops/{dev,staging,prod}/
  .github/workflows/{ci,infra-check,security}.yaml
  observability/{dashboards,alerts,collector}/
  security/{policies,threat-model}/
  backup/{scripts,schedules}/
  tests/{integration,load,acceptance}/
  scripts/
  labs/{linux,networking}/
  docs/{architecture,adr,api,runbooks,incidents,reports,evidence}/
  docs/progress.md
  docs/versions.md
  blueprint.md
  README.md
  Makefile
  SECURITY.md
  CHANGELOG.md
  .gitignore
```

Initially monorepo; optionally split app and GitOps repos in phase 7. GitOps directory must remain independently reviewable. Branch `main` protected where plan permits; short-lived `feat/NCP-xxx-*` branches; conventional commits; PR includes test evidence and rollback. Do not commit `.env`, private keys, kubeconfig, Terraform state/plan or decrypted secrets. Pin lockfiles and Terraform provider lockfile. Suggested Make targets: `doctor`, `dev-up`, `dev-down`, `test`, `lint`, `infra-plan`, `helm-lint`, `smoke`, `backup-test`; destructive targets require explicit confirmation. No empty placeholder files represented as completed work.

## 8. Implementation roadmap and work breakdown

Each phase has a gate. Timeline is indicative for 2–3 hours/day; do not skip gates to meet schedule. The following tasks are initially TODO.

### Phase 01 — Application foundation (week 1)

**Dependency:** none. **Outcome:** reproducible local workload contract.

- [ ] NCP-101 Assess workstation, existing web stack, GitHub account and budget; record actual CPU/RAM/disk and OS.
- [ ] NCP-102 Initialize repo, README, blueprint, progress log, ADRs, ignore rules and branch convention.
- [ ] NCP-103 Select existing app or minimal Nexus Commerce; inventory runtime, ports, dependency versions and licenses.
- [ ] NCP-104 Implement catalog, auth, admin and simulated checkout; write OpenAPI contract.
- [ ] NCP-105 Implement migrations, synthetic seed and transaction/idempotency behavior.
- [ ] NCP-106 Implement queue/worker and image storage adapter; test retry and duplicate job behavior.
- [ ] NCP-107 Add health/readiness, structured logs, metrics and OTel instrumentation hooks.
- [ ] NCP-108 Add unit/integration tests, configuration validation and local run instructions.

**Gate:** clean checkout runs locally; catalog and checkout smoke tests pass; no secrets in repo. Evidence: architecture diagram, test report, dependency inventory. Rollback: revert app changes and reset only synthetic test DB.

### Phase 02 — Linux server and networking (week 2)

**Dependency:** phase 01. **Outcome:** app runs as Linux services without developer terminal.

- [ ] NCP-201 Set up Ubuntu/WSL2 or disposable VM; install Git, curl, jq, DNS and process tools.
- [ ] NCP-202 Practice filesystem, ownership, chmod, users/groups, package management and systemd.
- [ ] NCP-203 Install runtime and database; create dedicated non-root service account; keep credentials outside Git.
- [ ] NCP-204 Build production frontend/backend; create systemd units with restart policy and environment file permissions.
- [ ] NCP-205 Configure Nginx reverse proxy for frontend and API; validate configuration before reload.
- [ ] NCP-206 Learn IP/CIDR, DNS, TCP, HTTP/TLS, routes, NAT and firewall; inspect with `ip`, `ss`, `dig`, `curl`.
- [ ] NCP-207 Configure SSH keys and restricted access on disposable VM; verify second session before disabling old access.
- [ ] NCP-208 Build Bash health-check script; simulate stopped service, wrong port and unavailable database; write runbook.

**Gate:** app survives service restart; diagnose at least three faults; demonstrate only intended ports listen. Evidence: service configs, sanitized logs, network report. Rollback: restore previous Nginx/unit configs. WSL is a learning environment, not an internet-facing server.

### Phase 03 — Containerization (week 3)

**Dependency:** phase 02. **Outcome:** single-command local multi-service deployment.

- [ ] NCP-301 Install Docker Engine or approved Docker Desktop; verify licensing and WSL integration.
- [ ] NCP-302 Write multi-stage Dockerfiles for frontend/API/worker; pin base versions, non-root runtime, `.dockerignore`.
- [ ] NCP-303 Compose services, private data network, named volumes, health checks and restart policies.
- [ ] NCP-304 Implement migration job and dependency readiness; avoid relying on startup order alone.
- [ ] NCP-305 Build/publish test image to GHCR; verify target CPU architecture (amd64/arm64).
- [ ] NCP-306 Test clean startup, container recreation, persistent data, internal DNS and resource usage.

**Gate:** `docker compose up -d --build`, smoke tests and restart test succeed; DB/queue not published publicly. Evidence: image sizes, compose config with secrets redacted, test output. Rollback: previous image tag/digest; do not use `down -v` on retained data.

### Phase 04 — Cloud foundation (week 4)

**Dependency:** phase 03 plus owner approval. **Outcome:** secure cloud VM running Compose.

- [ ] NCP-401 Verify current OCI free eligibility, region capacity, payment requirements and all resource costs; choose fallback if blocked.
- [ ] NCP-402 Enable MFA, create project compartment, least-privilege operator identity and scoped API credentials.
- [ ] NCP-403 Configure budget notifications where supported; note alerts are not hard spending caps; record quota limits.
- [ ] NCP-404 Create VCN, subnet, route table, internet gateway and NSG according to network plan.
- [ ] NCP-405 Provision eligible Ubuntu VM and storage; record shape, architecture, image, disk size, tags.
- [ ] NCP-406 Configure SSH and host firewall; install runtime, deploy Compose using immutable image.
- [ ] NCP-407 Configure approved public ingress/TLS or tunnel; keep admin and data endpoints private.
- [ ] NCP-408 Test from external client, verify access matrix and actual resource charges.

**Gate:** authorized external smoke test passes over TLS if public; unauthorized ports blocked; cost audit recorded. If cloud unavailable, local VM gate may pass but cloud gate remains BLOCKED. Rollback: remove public exposure, stop/delete only approved disposable resources.

### Phase 05 — Infrastructure as Code (weeks 5–6)

**Dependency:** phase 04 design; cloud execution conditional. **Outcome:** reproducible provisioning and configuration.

- [ ] NCP-501 Define Terraform provider, versions, variables, outputs and resource naming.
- [ ] NCP-502 Create network/compute/storage/IAM modules and lab/cloud environment roots.
- [ ] NCP-503 Decide state backend with encryption, access restriction, backup and locking where supported; local encrypted state acceptable for solo MVP with documented limitation.
- [ ] NCP-504 Import existing resources or explicitly recreate disposable ones; avoid duplicates and unexpected charges.
- [ ] NCP-505 Add fmt, validate and reviewed plan checks to CI; never auto-apply from untrusted PR.
- [ ] NCP-506 Build Ansible inventory and roles for users, packages, SSH, firewall, runtime and K3s prerequisites.
- [ ] NCP-507 Test idempotency (second run), configuration drift and failure handling.
- [ ] NCP-508 Rebuild disposable infrastructure from code and verify app; protect persistent data and state.

**Gate:** reviewed plan matches expected resources, repeat plan has no unexpected drift, Ansible rerun is stable. Evidence: redacted plan, rebuild duration, ADR. Rollback: revert config and review new plan; never blindly apply old state.

### Phase 06 — Kubernetes platform (weeks 7–8)

**Dependency:** phase 05. **Outcome:** app managed by Kubernetes.

- [ ] NCP-601 Create K3d local cluster; learn node, pod, deployment, service, scheduler and events.
- [ ] NCP-602 Bootstrap pinned K3s on cloud VM through Ansible if approved; secure kubeconfig and API.
- [ ] NCP-603 Create namespaces dev/staging/prod and platform namespace; quotas, limit ranges and service accounts.
- [ ] NCP-604 Write Helm chart for frontend/API/worker, services, ConfigMaps and secret references.
- [ ] NCP-605 Deploy PostgreSQL/Valkey with persistent storage; document local-path volume node failure limitation.
- [ ] NCP-606 Add migration Job, probes, resource requests/limits, graceful termination and rolling update strategy.
- [ ] NCP-607 Configure ingress and TLS; avoid duplicate ingress controllers with K3s defaults.
- [ ] NCP-608 Implement default-deny NetworkPolicy plus required DNS/API/data/telemetry flows; verify CNI enforcement.
- [ ] NCP-609 Add environment-specific values and credentials; staging on demand if resource constrained.
- [ ] NCP-610 Test rollout, service discovery, pod deletion, PVC persistence and resource pressure.

**Gate:** `helm lint`, rendered manifest validation, rollout status and smoke tests pass; pod recovery observed. Rollback: previous Helm values/image; migrations must be backward compatible. Single-node loss remains outage.

### Phase 07 — CI/CD and GitOps (weeks 9–10)

**Dependency:** phase 06. **Outcome:** build once and promote without manual SSH.

- [ ] NCP-701 CI on PR: lint, unit/integration tests, Docker build, IaC/Helm validation; minimal token permissions.
- [ ] NCP-702 On trusted merge: build target architectures, scan, generate SBOM, publish GHCR image tagged commit SHA; capture digest.
- [ ] NCP-703 Create GitOps change PR updating dev image digest; prevent recursive workflow loops.
- [ ] NCP-704 Bootstrap Argo CD with scoped project, repository access and restricted admin interface.
- [ ] NCP-705 Configure dev auto-sync; staging/prod require reviewed promotion PR and smoke test; use manual review if plan lacks approval feature.
- [ ] NCP-706 Promote same digest, not rebuild; separate config and secrets by environment.
- [ ] NCP-707 Implement rollback via Git revert of desired state; ensure Argo reconciles and verifies previous version.
- [ ] NCP-708 Test failing CI, invalid image, drift correction, release and rollback; measure durations.

**Gate:** trusted commit deploys dev automatically; failed test blocks publication/promotion; approved digest reaches prod; rollback measured. Evidence: CI run URLs, Git commits, Argo status. Never give PR from fork privileged secrets.

### Phase 08 — Security hardening (week 11)

**Dependency:** phase 07; baseline security applies from day one. **Outcome:** enforceable security controls.

- [ ] NCP-801 Threat model assets, trust boundaries, attack paths and mitigations.
- [ ] NCP-802 Review cloud IAM, SSH, firewall, Kubernetes RBAC and service accounts; disable unnecessary token mounts.
- [ ] NCP-803 Configure SOPS/age encryption and reviewed Argo decryption mechanism; bootstrap key outside Git, restrict plugin execution. If integration not ready use manually provisioned secret references, not plaintext Git.
- [ ] NCP-804 Add secret scanning, Trivy filesystem/image/IaC scans and SBOM artifact.
- [ ] NCP-805 Enforce non-root, no privileged containers, no unnecessary capabilities, seccomp and resource limits via Kyverno; stage audit before enforce.
- [ ] NCP-806 Define vulnerability policy: block unmitigated critical findings, document time-bound exceptions with owner and rationale.
- [ ] NCP-807 Test unauthorized API access, forbidden pod, secret rotation and denied network path.
- [ ] NCP-808 Audit dependency versions and remediation; document residual risk.

**Gate:** negative tests fail safely; valid workload remains functional; no plaintext secret in history. Rollback: reviewed policy revert, never disable all security to fix one workload.

### Phase 09 — Observability (week 12)

**Dependency:** phase 06 and instrumentation. **Outcome:** detect and diagnose faults.

- [ ] NCP-901 Verify Grafana Cloud free quotas, retention and data ingestion limits; choose local fallback if needed.
- [ ] NCP-902 Deploy Alloy with scoped access and secret references; collect node/pod metrics, app metrics and structured logs.
- [ ] NCP-903 Configure OTel traces across API, DB calls and worker; propagate trace context; sample and redact.
- [ ] NCP-904 Build infrastructure dashboard (CPU/RAM/disk/pods) and application RED dashboard (rate/errors/duration).
- [ ] NCP-905 Define SLI queries, SLO and alert thresholds; route alert to approved channel.
- [ ] NCP-906 Inject controlled 5xx/latency/dependency failure in lab; correlate metric, log, trace and alert.
- [ ] NCP-907 Tune cardinality, log retention and sampling; export dashboard JSON and alert config.

**Gate:** fault produces visible telemetry and actual notification; operator can identify cause. Rollback: revert collector config or reduce ingestion; avoid sensitive logs.

### Phase 10 — Reliability and performance (week 13)

**Dependency:** phase 09. **Outcome:** measured capacity and failure behavior.

- [ ] NCP-1001 Define k6 synthetic catalog and checkout scenarios; seed data, rate limits, test duration and stop thresholds.
- [ ] NCP-1002 Baseline at 1/5/10 virtual users, then ramp gradually within resource budget; record throughput, P95, error rate and CPU/RAM.
- [ ] NCP-1003 Configure HPA with resource requests and metrics API; cap replicas to safe capacity.
- [ ] NCP-1004 Compare fixed replica and HPA results; distinguish pod scaling from node scaling.
- [ ] NCP-1005 Test pod crash, bad rollout, DB unavailable and resource pressure in isolated lab; abort before host instability.
- [ ] NCP-1006 Write incident timeline, root cause, mitigation and follow-up; report bottlenecks and capacity recommendation.

**Gate:** actual load report and failure evidence exist; target misses documented. Never load-test third-party endpoints or production without authorization.

### Phase 11 — Backup and disaster recovery (week 14)

**Dependency:** phase 05/06 and data layer. **Outcome:** recover verified data and service.

- [ ] NCP-1101 Inventory state: DB, object files, IaC state, GitOps config, encryption keys; define recovery order.
- [ ] NCP-1102 Schedule PostgreSQL logical dump hourly if quota permits; use consistent dump, checksum and encryption before off-host upload.
- [ ] NCP-1103 Backup object data and required metadata; retention proposed 24 hourly + 7 daily, adjust to measured size and quota.
- [ ] NCP-1104 Alert on failed/missing backup; store credentials and recovery keys separately; restrict deletion rights.
- [ ] NCP-1105 Restore into isolated DB/environment, verify schema, row counts, order integrity and sample files.
- [ ] NCP-1106 Simulate disposable VM/cluster loss; rebuild via IaC, bootstrap GitOps, restore data, run smoke test.
- [ ] NCP-1107 Measure RTO from incident start to verified service and RPO from latest recoverable transaction; document actuals.

**Gate:** restore proven, not merely backup file present. Same-region storage is off-host but not regional DR. Logical dump cannot promise point-in-time recovery. Rollback: keep original DB untouched during drill.

### Phase 12 — FinOps and final delivery (weeks 15–16)

**Dependency:** prior gates or explicit documented exceptions. **Outcome:** portfolio and operational handover.

- [ ] NCP-1201 Inventory all cloud resources, quota consumption, billing, idle resources and orphan volumes/IPs.
- [ ] NCP-1202 Right-size requests/limits from telemetry; estimate paid scale-up scenario separately from actual cost.
- [ ] NCP-1203 Run final acceptance matrix and security review; record failures and limitations.
- [ ] NCP-1204 Finalize architecture, network diagram, ADRs, deployment guide, runbooks, cost/performance/security reports and DR plan.
- [ ] NCP-1205 Clean-room walkthrough: another engineer or fresh local environment follows README without undocumented steps.
- [ ] NCP-1206 Record demo: commit-to-deploy, pod recovery, alert, rollback and database restore; redact secrets.
- [ ] NCP-1207 Publish portfolio README and release v1.0 only if gates satisfied; otherwise label incomplete/conditional.
- [ ] NCP-1208 Decide keep-running vs teardown; export evidence, revoke unused credentials and verify billing after cleanup.

## 9. Non-functional requirements and acceptance matrix

Targets are proposed lab objectives, not contractual SLA. Establish actual baseline before tuning. Availability measured over defined observation window; do not extrapolate a short test to annual uptime.

| ID | Requirement / test | Target | Evidence |
|---|---|---|---|
| AT-01 | Clean local startup | documented one-command startup + smoke pass | compose logs/test |
| AT-02 | Cloud network | intended ingress only; data/admin inaccessible publicly | access matrix |
| AT-03 | IaC rebuild | disposable infra recreated consistently | plan/apply evidence |
| AT-04 | Config idempotency | no unexpected changes on second run | Ansible recap |
| AT-05 | CI/CD | trusted merge deploys dev; failure blocks release | CI/Argo runs |
| AT-06 | Promotion | same digest across environments | manifests/digests |
| AT-07 | Rollback | target <=5 min for compatible app release | timestamps/smoke |
| AT-08 | Pod self-healing | desired ready replicas restored | events/timestamps |
| AT-09 | Performance | P95 <=500 ms and error <1% at agreed baseline workload | k6 report |
| AT-10 | HPA | scale up/down within configured limits | HPA events |
| AT-11 | Security | unauthorized access and forbidden pod denied | negative tests |
| AT-12 | Vulnerability | zero unmitigated critical findings | scan report |
| AT-13 | Secrets | no plaintext credentials in Git/history | scan evidence |
| AT-14 | Telemetry | injected fault visible and alert delivered | dashboard/alert |
| AT-15 | Availability | aspirational 99.9% successful valid requests over defined window | SLI query |
| AT-16 | Restore | data integrity verified in isolated environment | restore report |
| AT-17 | RTO | target <=30 min | drill timeline |
| AT-18 | RPO | target <=1 hour | recoverable transaction timestamps |
| AT-19 | Cost | actual incremental cloud spend IDR 0 | billing evidence |
| AT-20 | Handover | fresh operator follows documented steps | walkthrough |

Each result: PASS / FAIL / BLOCKED / NOT RUN, date, environment, commit SHA, observed value, evidence path and remediation. Initial status for all tests: NOT RUN.

## 10. Operational design

### 10.1 SLO and alerts

Availability SLI = successful eligible HTTP requests / total eligible requests; exclude synthetic health endpoints and define client error treatment. Latency SLI = proportion of eligible requests below 500 ms; also report P95. Use rolling 30-day SLO only if telemetry retention and observation support it. Initial alert examples: sustained 5xx > 5% for 5 min with minimum traffic; P95 > 500 ms for 10 min; disk > 80%; pod unavailable > 5 min; missing successful backup > 75 min. Tune thresholds to baseline. Alert payload includes environment, service, symptom, dashboard and runbook. Never claim 24/7 staffed on-call.

### 10.2 Runbook index

| Runbook | Diagnosis | Recovery / verification |
|---|---|---|
| RB-01 App unavailable | ingress, endpoints, pod readiness, DNS/TLS | fix route/config; smoke test |
| RB-02 CrashLoopBackOff | describe pod, previous logs, events, exit code | revert image/config; rollout status |
| RB-03 High latency | RED metrics, trace, DB pool, CPU | reduce load, optimize or scale within cap |
| RB-04 Disk pressure | df, PVC, logs, image usage | approved cleanup/resize; verify persistence |
| RB-05 Failed release | CI status, Argo diff, migration compatibility | Git revert; smoke test |
| RB-06 DB unavailable | connectivity, credentials, storage, DB logs | restore service or isolated backup recovery |
| RB-07 Backup failed | job logs, quota, credentials, checksum | retry after fix; verify restore |
| RB-08 Credential exposure | identify scope and affected systems | revoke/rotate, audit, remove exposure |
| RB-09 Cloud cost anomaly | billing, resource inventory, quota | stop approved idle resources, verify cost |
| RB-10 VM loss | cloud status, state, backup availability | rebuild, restore, validate, switch ingress |

Every runbook must include prerequisites, safe commands, expected output, escalation/stop conditions, rollback and evidence. Incident report: impact, detection, timeline UTC, root cause, contributing factors, mitigation, recovery, corrective actions and owners. Use blameless language.

## 11. Cost and resource governance

| Resource | Preferred | Fallback | Cost control |
|---|---|---|---|
| Compute | OCI eligible free VM | local VM/K3d | verify shape and region before create |
| Storage | eligible block/object quota | local disk + separate backup device | retention and size limits |
| CI/registry | GitHub free allowances | local build/registry | monitor minutes/storage/egress |
| Telemetry | Grafana Cloud free | local Prometheus/Grafana, logs | sampling, retention, cardinality |
| DNS/TLS | existing domain or approved tunnel | localhost demo | no domain purchase by default |
| AWS practice | optional eligible credits | skip | separate approval; expiry tracking |

Free-tier terms not verified for this document; check official provider pages at execution. Budget alerts do not cap charges. Avoid managed Kubernetes, paid NAT, paid load balancers, premium DB, unexpected public IP/egress charges. Electricity/internet/hardware excluded from IDR 0 cloud target. Maintain `docs/reports/cost.md` with date, resource, region, SKU, quota, actual usage, actual cost, projected cost and cleanup action.

## 12. Risk register

| Risk | Impact | Mitigation |
|---|---|---|
| Free VM unavailable/reclaimed | Cloud demo interrupted | local fallback, IaC rebuild, off-host backup |
| ARM image incompatible | Deployment fails | multi-arch build and compatibility test |
| RAM exhausted | cluster instability | staged environments, quotas, reduced stack |
| Single node failure | entire platform unavailable | document limitation, recovery drill |
| Secret committed | credential compromise | scan, revoke/rotate, audit history |
| State lost | unmanaged resources | encrypted state backup, controlled import |
| Migration breaks rollback | release outage | expand/contract migrations, backup, test |
| Backup corrupt | data loss | checksums and scheduled restore drills |
| Telemetry quota exceeded | monitoring gap/cost | ingestion limits and sampling |
| Unexpected billing | financial loss | preflight pricing, approval, audit, teardown |
| Scope creep | project unfinished | prioritize mandatory gates, defer optional features |

## 13. First sprint — exact starting sequence

Do not install Kubernetes or register paid cloud services yet. Day 1: confirm existing app/stack and hardware. On Windows PowerShell inspect `Get-CimInstance Win32_ComputerSystem`, `Get-CimInstance Win32_Processor`, `Get-PSDrive -PSProvider FileSystem`, `wsl --status`. On Linux use `uname -a`, `nproc`, `free -h`, `df -h`. If needed install WSL2 Ubuntu using official Microsoft instructions after approval. Create `~/projects/nexus-cloud-platform`, initialize Git, copy this blueprint into root, create README and progress log. Day 2: map application components, ports, runtime and dependency versions; choose app with owner. Day 3: implement or adapt catalog/auth/checkout. Day 4: migrations and synthetic data. Day 5: queue/worker and storage. Day 6: health checks, logs and tests. Day 7: clean-start test and phase review. If using existing app, shorten implementation but retain acceptance checks.

First ticket NCP-101 is the only immediate task. Agent should ask for OS, RAM, CPU, free disk, familiar frontend/backend/database and whether existing app is available; accept partial answers. Do not assume hardware or cloud account eligibility.

## 14. Definition of done and portfolio deliverables

Project complete when mandatory gates pass, cloud-specific blockers explicitly labeled, all evidence reproducible, security/cost reviewed, README explains architecture and limitations, and recovery drill verified. Final deliverables: running demo (local or approved cloud), IaC, Ansible, Helm/GitOps, CI workflows, security policies, telemetry dashboards, backup/restore scripts, acceptance report, incident postmortem, ADRs, runbooks, cost report and demo recording. No claim of enterprise production experience beyond simulated lab. Optional extensions after v1: multi-node HA, AWS port, Backstage developer portal, image signing/provenance, OpenCost, progressive delivery, regional DR; require separate scope and budget approval.

## 15. Official reference index

- Linux/WSL: https://learn.microsoft.com/en-us/windows/wsl/install
- Git: https://git-scm.com/book/en/v2
- Docker: https://docs.docker.com/
- OCI free: https://www.oracle.com/cloud/free/ ; docs: https://docs.oracle.com/en-us/iaas/Content/home.htm
- AWS free: https://aws.amazon.com/free/
- Terraform: https://developer.hashicorp.com/terraform/docs
- Ansible: https://docs.ansible.com/
- Kubernetes: https://kubernetes.io/docs/ ; K3s: https://docs.k3s.io/ ; K3d: https://k3d.io/
- Helm: https://helm.sh/docs/
- GitHub Actions: https://docs.github.com/en/actions ; Argo CD: https://argo-cd.readthedocs.io/
- Trivy: https://trivy.dev/ ; SOPS: https://getsops.io/ ; Kyverno: https://kyverno.io/docs/
- Grafana: https://grafana.com/docs/ ; OpenTelemetry: https://opentelemetry.io/docs/
- PostgreSQL backup: https://www.postgresql.org/docs/current/backup.html ; Restic: https://restic.readthedocs.io/
- k6: https://grafana.com/docs/k6/ ; SRE: https://sre.google/books/ ; FinOps: https://www.finops.org/framework/

## 16. Initial project status and change control

All tasks TODO; all acceptance tests NOT RUN. No cloud resources, application code, accounts or repository have been created by this blueprint. Stack defaults and numeric targets are proposed decisions pending owner confirmation. Record deviations in ADR and update this document version; never silently rewrite historical evidence. Next action: NCP-101 workstation and application assessment.
