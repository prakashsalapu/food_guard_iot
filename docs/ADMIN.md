# Administrator workspace

The administrator sign-in route is `/admin/login`; successful administrator login opens `/admin/dashboard`. It uses the existing `/api/v1/auth/login`, refresh-cookie rotation, CSRF protection, and server-side role checks. Public registration still accepts only donor, orphanage, and volunteer roles.

The workspace reuses the authenticated forest/cream dashboard shell. Overview reads `/api/v1/admin/overview`, which computes platform totals with database aggregates and returns six UTC calendar months of donation creation and completed delivery counts. It also returns recent records and current open-alert/enabled-device counts. User management uses the existing `/admin/users` endpoint with optional `search`, `role`, and `approval` filters, cursor paging, a new detail read, and the existing audited suspension/reactivation command. The command rejects self-suspension and suspension of the last verified active administrator. Verified public participants require no manual approval.

`GET /api/v1/admin/donations`, `/requests`, and `/deliveries` accept `page` (1–100000), `limit` (1–100), optional `search` (up to 160 characters), and a status filter from the resource's existing enum. Responses are `{data,total,page,pages}`. Donation and delivery detail routes return related records and bounded audit history. Food images use the existing protected `/photos/:id` route, which now permits an operational administrator to read only a photo linked to a donation. Device registry and its existing commands remain in place. Notifications show only the signed-in administrator's inbox. Sensor telemetry and connectivity are unavailable pending the IoT milestone.

The Monitoring and Alerts navigation opens an explicit unavailable state until the IoT milestone supplies live telemetry. It contains no simulated or inferred sensor values.

## Provisioning

`npm run admin:provision` requires an exact configured database host and name, a new administrator email, a 8–72 byte password, and profile/contact/service-point inputs. The command hashes the password, creates an APPROVED verified ADMIN account and audit record in one transaction, and rejects an email belonging to any other role or an inactive account. Repeating it for the same active administrator succeeds without changing the stored password. It does not reset the database or promote existing participants.

If sign-in reports that the administrator password must be reset, run the same command against the confirmed database with the existing administrator email, `ADMIN_CURRENT_PASSWORD` set to the current password, and `ADMIN_PASSWORD` set to a new password. The new password must contain an uppercase letter, lowercase letter, number and special character, be 8–72 UTF-8 bytes, and pass the compromised-password check. The profile and target variables below are still required. The command verifies the current password before changing it and revokes existing sessions. The public forgot-password flow does not reset administrator passwords.

In PowerShell, from the project root, after checking that `backend/.env` points to the confirmed development database:

```powershell
cd backend
$env:PROVISION_DATABASE_HOST = Read-Host 'Confirmed development database host from DATABASE_URL'
$env:PROVISION_DATABASE_NAME = 'postgres'
$env:ADMIN_EMAIL = Read-Host 'New administrator email'
$secret = Read-Host 'New administrator password' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
# For an existing administrator password reset only:
# $current = Read-Host 'Current administrator password' -AsSecureString
# $env:ADMIN_CURRENT_PASSWORD = [System.Net.NetworkCredential]::new('', $current).Password
$env:ADMIN_DISPLAY_NAME = Read-Host 'Administrator display name'
$env:ADMIN_ADULT_CONTACT = Read-Host 'Administrator adult contact'
$env:ADMIN_LAT = Read-Host 'Administrator service point latitude'
$env:ADMIN_LNG = Read-Host 'Administrator service point longitude'
npm run admin:provision
Remove-Item Env:ADMIN_PASSWORD,Env:ADMIN_CURRENT_PASSWORD,Env:ADMIN_EMAIL,Env:ADMIN_DISPLAY_NAME,Env:ADMIN_ADULT_CONTACT,Env:ADMIN_LAT,Env:ADMIN_LNG,Env:PROVISION_DATABASE_HOST,Env:PROVISION_DATABASE_NAME -ErrorAction SilentlyContinue
cd ../frontend
npm run dev
```

From the project root, start the API and frontend together with `npm --prefix backend run dev:local` and keep that terminal open. Open `http://localhost:5173/admin/login`. Do not paste passwords into chat or a tracked file. Provisioning and live login should only be marked verified after the command and browser flow actually succeed.
