# Money App for personal GitHub data

Live app — https://jerryppa.github.io/money-app-site/

This static website reads the owner's private bank CSVs directly from GitHub after authorization. The public repository contains application code only. Financial records remain in PRIVATE Jerryppa/money-app-web.

## Open your ledger

1. Open the live app.
2. Create a fine-grained personal access token using the link on the app's locked screen.
3. Select resource owner Jerryppa, **Only select repositories → money-app-web**, and **Contents → Read-only**. No write or account permissions are needed.
4. Copy the key directly into the app and select **Open my ledger**. Do not put it in chat, source files, a URL or a repository.

The GitHub link prefills the token name, owner, expiration and read-only contents permission. GitHub does not preselect a repository through this link, so select only money-app-web. Keep the key privately for reuse, or create a new one when needed. The app itself does not save it.

This is a GitHub access-key connection. It does not reuse your github.com browser login or implement OAuth sign-in. Reloading, leaving the page, or signing out clears the app session and requires entering the key again.

After verification the app reads CSVs under data/CHASE and data/BOFA from the private repository. It does not download the SQLite database. Refresh private CSVs reads the latest repository state. The website does not upload or modify anything in GitHub.

## Privacy

- GitHub authenticates every private API request. The UI also verifies the exact account ID, repository ID, owner ID and private visibility before requesting any CSV.
- Other website visitors receive the locked screen. Their own keys cannot authorize reading this private repository, and other account IDs are rejected before file requests.
- Keys are held only in memory and sent only as an Authorization header to api.github.com over HTTPS. No localStorage, sessionStorage, IndexedDB or cookie is used for the authenticated session.
- Downloaded records and any additional local files remain in memory. Sign-out aborts requests and clears records and financial text from the page.
- Only GET requests are implemented. Use a read-only fine-grained key scoped to this repository. GitHub's repository metadata can describe your account's administrative role, so the app does not treat that metadata as proof of the key's actual permission scope.
- Errors never display token values or GitHub response bodies. Redirects and alternate API hosts are rejected.
- The HTML Content Security Policy allows application connections only to api.github.com. There are no analytics, remote scripts, fonts or authentication proxies.
- Browser/OS extensions or someone with access to your unlocked browser can inspect a live session. Other code on the same website origin shares the browser's trust boundary.
- The earlier version's saved browser imports are not read or modified by this version. The old IndexedDB helpers remain only for legacy storage checks. Clear site data yourself if you want to remove old browser caches.
- No Google Cloud service or external authentication backend was created.

## CSV and spending behavior

Total, BofA and Chase share one week/month/year/five-year/all-data selector for the chart and top 10 payees. Bars use recorded gross expenses. Straight lines join available points without smoothing. Missing periods remain blank. Refunds, repayments, transfers and investments stay outside gross spending.

Column aliases, bank profiles, account filenames, source references and duplicate handling are deterministic JavaScript. Bank folders identify institutions. Familiar filenames or numeric account subfolders identify accounts. Unknown files produce reports under Extra. Conflicting IDs fail that file. Incomplete imports are flagged rather than presented as full coverage.

BofA card signs are inferred from recognized repayments, defaulting to signed amounts when no repayment marker exists. Conflicting repayment directions require an override. Posting dates substitute when transaction dates are unavailable. USD, UTF-8 CSVs and US/ISO dates from 1900 through 2100 are supported. Retain original files for recovery and review sign assumptions.

After connecting, additional local CSVs can be viewed in that session. They are not saved or uploaded. The optional synthetic demo is isolated from the private ledger and is also session-only.

## Hosting and preview

The public app-only repository is https://github.com/Jerryppa/money-app-site. The financial backup repository stays private with Pages disabled.

The workflow publishes only index.html, style.css, app.mjs, core.mjs, storage.mjs, demo.mjs, github.mjs and .nojekyll. GitHub's artifact packaging may omit the optional .nojekyll. No data files, databases, credentials or private history are deployed.

Double-click Preview.command to preview locally, or run:

```sh
python3 preview.py
```

Keep Terminal open. The preview serves only the allowlisted app assets and rejects private data and Git paths. A localhost URL works only while that local server runs. The deployed HTTPS app needs no local server.

## Tests

```sh
node --test tests/browser-core.test.mjs tests/browser-github.test.mjs
.venv/bin/python -m unittest discover -s tests -v
```

Tests use synthetic records and mocked GitHub responses. They cover wrong accounts, expired/invalid keys, repository identity/privacy checks, sanitized errors, immutable blob reads, GET-only requests, cancellation, failed imports, sign handling, sparse charts and aligned payee totals. The locked screen, synthetic authorized session and cleared sign-out state were also checked in Chrome.

Official references include [GitHub private file access](https://docs.github.com/en/rest/repos/contents#get-repository-content), [browser API requests](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests) and [fine-grained access keys](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).
