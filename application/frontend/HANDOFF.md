# Phase 01 frontend handoff

Scope: only application/frontend. No dependency or package manifest changes; no commits.

Implemented registration (then login), bearer-token login, in-memory logout, catalog/detail, multi-product cart with quantities and stock bounds, checkout with numeric product IDs, immutable retry payload/key, order lookup/detail/polling, and role-gated admin create/update/soft-delete/raw PNG upload UI. API requests have a 15-second timeout and caught errors. Polling is cancelled on unmount/logout and stops at terminal states; polling failures expose manual refresh.

Default requests use same-origin /api. Vite proxies /api to http://localhost:8081. Parent startup can set VITE_API_TARGET for the proxy or VITE_API_URL for an explicit browser API origin. Restart Vite after changing environment.

Image contract: POST /api/admin/products/:id/image (raw image/png), GET /api/products/:id/image. Catalog renders the image when image_key or image_url is present. Upload follows product save, allowing image upload to be retried without creating another product. Order items support both response.items and response.data.items.

Checkout retains its key and exact items after failure and locks cart editing. Successful checkout clears the attempt and cart. Explicit 'Start a new checkout' warns that the previous order may exist. State is in memory; reload/logout clears attempts. Do not treat reload as a safe retry of an unresolved checkout.

## Verification

- Initial `npx tsc -p application/frontend/tsconfig.json --noEmit`: exit 0.
- First `npm --workspace application/frontend test`: exit 1 before test collection; missing Vitest console chunk / tinypool worker in shared node_modules.
- First `npm --workspace application/frontend run build`: exit 1; vite executable unavailable in shared node_modules.
- Focused tests: multi-item cart merging, stock caps, numeric ID conversion, quantities, retry payload/key stability, unique new keys, terminal statuses, API errors, empty delete response, bearer header, timeout.
- Browser acceptance is delegated to the parent's Playwright headless run; not claimed passed here.

## Browser acceptance checklist

1. Register a synthetic customer, log in, verify admin controls absent, log out and log in again.
2. Add two distinct products; increase one quantity; remove/re-add another; verify total and checkout items.
3. Simulate a lost checkout response, retry, and verify the same Idempotency-Key and payload, with one resulting order.
4. Verify order line quantities/prices and pending-to-completed polling; verify invalid order ID errors and manual refresh recovery.
5. Log in as seeded admin; create product; edit price/stock; upload a real PNG; verify catalog image; delete product and verify it disappears.
6. Verify request failures show messages and controls become usable again.

Use accessible labels Email, Password, SKU, Name, Description, Price (minor units), Stock, PNG image, Quantity, Order ID. Product cards are article elements; admin rows are .admin-list li.

## Final verification rerun

After the shared dependency install settled:
- `node ../../node_modules/vitest/vitest.mjs run --maxWorkers=1` from application/frontend: exit 0; 2 files, 22 tests passed (Vitest 4.1.12 supplied by shared installation).
- `node ../../node_modules/vite/bin/vite.js build` from application/frontend: exit 0; 30 modules transformed (Vite 6.4.6 supplied by shared installation).
- Second `npx tsc -p application/frontend/tsconfig.json --noEmit`: exit 0.
- `git diff --check -- application/frontend`: no whitespace errors (only Git line-ending notices).

No dependencies were added, removed, or modified by this frontend task. Shared root manifests and node_modules were changed concurrently by other work.
