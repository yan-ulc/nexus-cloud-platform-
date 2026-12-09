# Security scope and reporting

This is a local learning environment with synthetic data. Phase 01 security verification is pending in the [gate ledger](docs/evidence/phase01.md). No zero-vulnerability or clean-history claim is made without a dated scan and scope.

Keep credentials in ignored local configuration or an approved secret store. Never commit or share `.env`, `.local/runtime.json`, signing keys, connection strings, tokens, database dumps or decrypted secrets. Exclude these from logs, screenshots and evidence. The inventory script reads public package metadata and Compose declarations, without loading runtime secrets.

The launcher generates fresh credentials and preserves existing databases; legacy volumes may retain their original credentials. These are not suitable for public deployment. Data mappings should remain loopback-only; actual API/frontend bindings need verification. Public authenticated deployment requires separately reviewed configuration and TLS.

Report suspected vulnerabilities privately to the maintainer through an established private channel. No dedicated security mailbox or response SLA is configured. Include affected revision, sanitized reproduction and impact; never disclose live credentials publicly. Coordinate suspected credential exposure, revocation/rotation and history remediation with the owner.

License metadata is an inventory aid, not a compliance verdict. Missing metadata, container licenses and dependency audit findings require review. Later-phase hardening does not replace Phase 01 authorization and secret-handling checks.
