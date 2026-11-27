# NCP-101 Workstation Assessment

Date: 2026-11-27
Environment: Windows PowerShell on local workstation
Status: PARTIAL — hardware and WSL checks completed; application stack and budget still require owner input.

## Observed values

| Item | Value |
|---|---|
| OS | Microsoft Windows 11 Home Single Language 10.0.26200 |
| CPU | AMD Ryzen 3 3250U with Radeon Graphics |
| CPU cores / logical processors | 2 / 4 |
| Total physical RAM | 5.88 GB |
| C: free space | 9.73 GB |
| D: free space | 180.67 GB |
| WSL default distribution | `docker-desktop` |
| WSL default version | 2 |

## Implications

The machine is below the blueprint's suggested 16 GB RAM and 60 GB free disk on C:. A reduced local stack may be possible if project data and Docker storage use D:, but running the full observability and Kubernetes stack concurrently is not expected to be practical. We should begin with the application contract and a lightweight Compose profile.

## Not yet assessed

- Existing frontend/backend/database application and familiarity
- GitHub account/repository settings beyond remote access
- Approved cloud budget and free-tier eligibility

The values above were collected read-only. No software, cloud resource, billing, or system configuration was changed.
