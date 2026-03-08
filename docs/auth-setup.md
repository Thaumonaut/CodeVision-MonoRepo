# Auth Setup Guide

This document covers manual Supabase Dashboard configuration steps that cannot be performed via migrations.

---

## 1. Google OAuth

1. Go to **Authentication → Providers → Google** in the Supabase Dashboard and toggle it **Enabled**
2. Enter `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the [Google Cloud Console](https://console.cloud.google.com/) (OAuth 2.0 credentials under APIs & Services)
3. In Google Cloud Console, add the following as **Authorized redirect URIs**:
   - `<SUPABASE_URL>/auth/v1/callback` (e.g. `https://abcdefgh.supabase.co/auth/v1/callback`)
4. In Supabase Dashboard under **Authentication → URL Configuration → Redirect URLs**, add:
   - `http://localhost:3000/auth/callback` (development)
   - `https://<your-production-domain>/auth/callback` (production)

---

## 2. Email / Password

Email/password sign-in is enabled by default. To verify:

1. Go to **Authentication → Providers → Email**
2. Confirm **Enable Email Provider** is toggled on
3. Optionally enable **Confirm email** (recommended for production) and configure the confirmation email template

---

## 3. Invitation Email Template

Supabase sends invitation emails using the **Invite User** template.

1. Go to **Authentication → Email Templates → Invite User**
2. The template should include the confirmation link. Use the following variable pattern:

```
{{ .ConfirmationURL }}
```

The `ConfirmationURL` should resolve to:

```
<APP_URL>/invite?token={{ .Token }}&type=invite
```

Set `<APP_URL>` to your PM Web App's production URL (e.g. `https://app.codevision.io`). For local development, set it to `http://localhost:3000`.

---

## 4. JWT Expiry and Refresh Token Rotation

1. Go to **Authentication → Configuration → JWT Settings**
2. Set **JWT expiry** to `3600` seconds (1 hour)
3. Go to **Authentication → Configuration → Sessions**
4. Enable **Refresh token rotation**
5. Optionally set **Refresh token reuse interval** to `10` seconds to prevent race conditions

---

## 5. Site URL

1. Go to **Authentication → URL Configuration**
2. Set **Site URL** to your production PM Web App URL (e.g. `https://app.codevision.io`)
3. Under **Redirect URLs**, ensure both development and production callback URLs are listed (see section 1 above)

---

## 6. Environment Variables

### PM Web App (`.env.local`)

Create `packages/pm-webapp/.env.local` (gitignored — never commit this file):

```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-anon-key>
SUPABASE_SECRET_KEY=<your-service-role-key>
```

> **Security note:** `SUPABASE_SECRET_KEY` must **never** have the `NEXT_PUBLIC_` prefix. It is used server-side only (Route Handlers, Server Actions) for privileged operations like sending invitations.
>
> **Backward compatibility:** The app also accepts the legacy names `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` as fallbacks. Prefer the new names for all new deployments.

### VS Code Extension

The extension reads Supabase URL and anon key from VS Code workspace settings (`codevision.supabaseUrl` and `codevision.supabaseAnonKey`). The auth token is stored in VS Code SecretStorage (encrypted, not in settings).

---

## 7. PM Web App Session Revocation Hook

The `useSessionRevocation` hook in `packages/pm-webapp/src/lib/auth/useSessionRevocation.ts` must be wired into the root layout's client wrapper. Once the authenticated user's ID is known, call:

```tsx
useSessionRevocation(user.id);
```

This subscribes to Realtime `session_revocations` INSERT events for the current user and automatically signs them out and redirects to `/login?revoked=true` if their session is administratively revoked.
