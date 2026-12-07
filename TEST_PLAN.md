# Login Fix Test Plan

## Changes Made

1. **Server Action Redirect**: Modified `apps/web/src/app/login/actions.ts` to call `redirect('/dashboard')` after `createSession()` instead of returning `{success: true}`. This ensures the Set-Cookie header is properly sent to the client.

2. **Cookie Encoding**: Added URL encoding/decoding for session cookie JSON in `apps/web/src/lib/auth.ts` to prevent parsing issues with special characters.

3. **Next.js Config**: Added `allowedOrigins` for localhost and 127.0.0.1 in `apps/web/next.config.ts` for HMR support.

4. **Environment Variables**: Created `.env` and `.env.example` files with `ADMIN_USERNAME` and `ADMIN_PASSWORD` configuration.

5. **Client Error Handling**: Updated `apps/web/src/app/login/page.tsx` to properly handle NEXT_REDIRECT errors from the Server Action.

## Test Steps

### Prerequisites
```bash
# Install dependencies
pnpm install

# Verify environment variables
cat apps/web/.env
# Should show:
# ADMIN_USERNAME=admin
# ADMIN_PASSWORD=change-me-in-local-env-only
```

### Test 1: Successful Login
1. Start the web app:
   ```bash
   pnpm dev:web
   ```

2. Navigate to `http://localhost:3000/login`

3. Enter credentials:
   - Username: `admin`
   - Password: `change-me-in-local-env-only`

4. Click "Sign In"

5. **Expected Result**: 
   - User is redirected to `/dashboard`
   - No redirect loop back to `/login`
   - Dashboard loads successfully with username displayed in header
   - Browser DevTools → Application → Cookies shows `mrd_session` cookie is set

### Test 2: Session Persistence
1. After successful login (Test 1), refresh the page

2. **Expected Result**:
   - User remains on `/dashboard`
   - No redirect to `/login`
   - Session cookie is still valid

### Test 3: Failed Login
1. Navigate to `http://localhost:3000/login`

2. Enter invalid credentials:
   - Username: `wrong`
   - Password: `wrong`

3. Click "Sign In"

4. **Expected Result**:
   - Error message "Invalid credentials" is displayed
   - User remains on `/login` page
   - No session cookie is set

### Test 4: Logout
1. After successful login, click "Logout" button in header

2. **Expected Result**:
   - User is redirected to `/login`
   - Session cookie is deleted
   - Attempting to access `/dashboard` redirects back to `/login`

### Test 5: Protected Route Access
1. Without logging in, navigate directly to `http://localhost:3000/dashboard`

2. **Expected Result**:
   - User is immediately redirected to `/login`
   - No content from `/dashboard` is visible

## Verification Commands

Check server logs for successful login:
```bash
# Should NOT see repeated GET /login? requests after login submit
# Should see successful redirect to /dashboard
```

Inspect session cookie in browser:
```bash
# In Browser DevTools → Application → Cookies
# mrd_session cookie should:
# - Be HttpOnly: ✓
# - Have SameSite: Lax
# - Have Path: /
# - Contain URL-encoded JSON with username and expiresAt
```

## Root Cause Summary

The bug was caused by the Server Action returning JSON (`{success: true}`) after setting the cookie with `cookies().set()`. In Next.js, Server Actions that set cookies must use `redirect()` to ensure the Set-Cookie header is properly sent to the client. Without the redirect, the cookie was not being set, causing the requireAuth check in the dashboard layout to fail and redirect back to login.

## Research-Only Posture

These changes are authentication-only and do not affect the research-only posture of the system. No execution or external alert capabilities have been added.
