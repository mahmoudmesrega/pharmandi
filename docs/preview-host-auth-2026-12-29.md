# A workers.dev host cannot carry Firebase Auth for this project

29 Dec 2026. Written so nobody spends another night chasing it.

## What was seen

On `pharmandi-preview.pharmandi9.workers.dev` (the preview build of the site):

- the Google sign-in popup opens and stays on `about:blank`;
- email sign-up and email sign-in with an existing account both end at the page's generic
  "Something went wrong" message;
- nothing is created in Auth for the email case.

The same build served from `pharmandi.com` works: an account was created through the site's own form.

## What was measured

Headless Chrome, the page's own API key, the identical call on both hosts:

| from | request | answer |
| --- | --- | --- |
| `https://pharmandi.com` | `accounts:signInWithPassword` | `400 INVALID_LOGIN_CREDENTIALS` - the API answering normally |
| `https://pharmandi-preview.pharmandi9.workers.dev` | the same call | `403 PERMISSION_DENIED`, "Permission denied on the service.", `errors[0].reason = forbidden`, ErrorInfo `ACCESS_DENIED`, `metadata.service = identitytoolkit.googleapis.com` |

The Referer on the refused request is present and correct:
`https://pharmandi-preview.pharmandi9.workers.dev/`.

Rewriting the Referer with the browser's own network layer, on the live page:

| Referer sent | answer |
| --- | --- |
| `https://pharmandi.com/` (untouched) | `400` - served |
| `https://evil.example/` | `403 ACCESS_DENIED` |
| `https://pharmandi-preview.pharmandi9.workers.dev/` | `403 ACCESS_DENIED` |

So the decision is made from the Referer against a list that does not contain the preview host, even
though the project's own Auth config does.

## Ruled out, with the check that ruled it out

- **The hostname does not match the authorised entry.** It does, character for character. The live
  list read from `identitytoolkit.googleapis.com/admin/v2/projects/pharmandi/config` was
  `localhost, pharmandi.firebaseapp.com, pharmandi.web.app, pharmandi.com,
  pharmandi-preview.pharmandi9.workers.dev`; the entry is byte-exact
  (`706861726d616e64692d707265766965772e706861726d616e6469392e776f726b6572732e646576`), no trailing dot,
  no space, no look-alike.
- **CSP.** The preview response sends none at all; production sends one that allows
  `identitytoolkit.googleapis.com`.
- **The API key.** Identical in both builds (`AIzaSyAwXgxST-...`), same `authDomain`
  (`pharmandi.firebaseapp.com`), builds 110 bytes apart.
- **A blanket referrer restriction on the key.** Firestore REST with the same key returns `200` from
  the preview origin.
- **App Check.** Neither page loads it.
- **The authDomain iframe.** `https://pharmandi.firebaseapp.com/__/auth/iframe` loads from the preview
  origin, `200`.

## What was tried

The one cheap, reversible test: the entry was removed and re-added through the Firebase console
(signed in as pharmandi9@gmail.com), which forces the console's own sync, then the same call was
repeated. **Still `403`.** The entry is in the list now; the enforcement still refuses the host.

The API route could not do this test: the deployer service account can read the Auth config but not
write it (`PATCH .../config?updateMask=authorizedDomains` -> `403 The caller does not have
permission`), and the API Keys API is disabled on the project, so the key's restrictions cannot be
read programmatically either.

## Conclusion

A `workers.dev` host cannot carry Firebase Auth for this project. This is not a defect in the claim
page and not something to fix in the page's code.

If the claim page has to be proven on a host other than `pharmandi.com`, the host must be one this
project already trusts - a path on `pharmandi.com` itself, or a subdomain of it once the hostname
exists and is authorised. Creating either is the owner's decision, not the build's.

Nothing here changes production, the preview worker, or any Auth setting beyond the remove-and-re-add
of the same entry.
