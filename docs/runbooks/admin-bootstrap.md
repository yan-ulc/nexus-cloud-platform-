# Create a local administrator

Run from the repository root with DATABASE_URL set to the synthetic lab database.
Do not reuse real credentials. Registration always creates a customer; the CLI
is the explicit administrative path.

In PowerShell, read the password without displaying it:

```powershell
$env:ADMIN_EMAIL = Read-Host 'Admin email'
$adminPassword = Read-Host 'Admin password (12-72 characters)' -AsSecureString
$adminCredential = New-Object System.Net.NetworkCredential('', $adminPassword)
try {
  $env:ADMIN_PASSWORD = $adminCredential.Password
  npm --workspace application/api run admin:create
} finally {
  Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:ADMIN_EMAIL -ErrorAction SilentlyContinue
  $adminCredential = $null
  $adminPassword = $null
}
```

An existing email is refused; the command never overwrites its password or role.
Use the application login endpoint with the new account. Admin catalog endpoints:
POST /api/admin/products and PATCH /api/admin/products/:id.
Admin catalog UI and delete behavior are not implemented yet.

## Verification

With API running at localhost:8081 and DATABASE_URL configured:

```powershell
npm --workspace application/api run test:admin
```

Set TEST_API_URL for a different localhost port. This test creates unique
synthetic accounts/products and deletes only those fixtures on completion.
It exercises actual HTTP and PostgreSQL, including denied writes.
The API auth rate limit may return 429 after repeated test runs; wait for the
60-second window to expire before rerunning.
