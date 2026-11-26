# LOS admin panel vs Lender CRM

**Decision:** INTEGRATION_BRIEF §6.3a (Priyal, 26 Nov 2026): LOS has **no admin panel**. All control and all decisions live in the Lender CRM. LOS is the public apply form plus the push to the CRM.

**Status: done.** The LOS admin panel is removed, and the CRM covers every row below.

**Where the work is** (both committed locally, not pushed):

| Repo | Branch | Commit |
|---|---|---|
| CRM `crm-lender/CRM-lender` | `feat/crm-los-visibility` | `a584715` |
| LOS `correm_LOS/Loan-App-Adarsh` | `feat/los-remove-admin` | see the commit that adds this file |

**Legend:**
- ✅ the CRM does it
- ✅ (new): added in the CRM for this change
- ➖ deliberately not carried over
- 🗑️ removed from LOS with nothing to replace it

## Final status, row by row

| # | LOS admin panel (before) | Final status | Where now |
|---|---|---|---|
| 1 | Admin login (NextAuth) | ✅ (removed from LOS) | CRM login. LOS has no login at all any more: NextAuth, `NEXTAUTH_*` and `/api/auth/*` are gone. |
| 2 | Roles: admin / manager | ✅ (removed from LOS) | CRM roles (admin / sales / operations), per-permission keys and team scoping |
| 3 | Team members (add / delete) | ✅ (removed from LOS) | CRM user management. LOS has no `Admin` model and no `/api/admin/members`. |
| 4 | List all applications | ✅ (removed from LOS) | CRM lead list and unassigned queue. Every LOS application arrives as an LOS lead. In LOS, `GET /api/applications` answers 404. |
| 5 | Filters (status, dates, **eligibility score**, suggestion) | ✅ (new) | CRM lead list. Status, dates, CIBIL and amounts were already there. **New:** an "LOS eligibility" filter (likely approved / likely rejected / pending / no LOS score) and an LOS score range. |
| 6 | Stat cards, incl. approved amount | ➖ partly | CRM funnel, by-stage, time-in-stage and workload reports. No "approved amount" figure, by decision: LMS decides amounts. |
| 7 | Personal, address and loan details | ✅ | CRM lead → "LMS Application Details". Marital status now also offers **divorced and widowed** (new). |
| 8 | PAN / Aadhaar (plain text in LOS) | ✅ (better) | CRM KYC: encrypted, revealed only with `kyc:reveal`, every reveal audited |
| 9 | Employer, experience, interest rate, existing loans, collateral | ✅ (new) | CRM lead → a **read-only "Financial details" card** on the Lead Details and Operations Review tabs: employer, years of experience, monthly income, interest rate, an existing-loans table (type, outstanding, EMI, how often) and collateral. It appears only on the lead page, so the existing lead access rules decide who sees it. |
| 10 | LOS eligibility score, status, expected EMI | ✅ (new) | CRM fields `los_eligibility_score`, `los_eligibility_status`, `los_expected_emi` (lead migration 027; intake contract v3, `losEligibility*`). LOS now sends them as these fields, no longer as text in notes. They're shown in an "LOS eligibility" card on the lead, as a column in the lead list, with the filter (row 5), and with sorting by score (highest or lowest first). |
| 11 | Approve / reject | ✅ (better) | Sales review and Operations review, document checks, the lending gate, then transfer to LMS. In LOS, `PATCH /api/applications/[id]` is gone (404). |
| 12 | Admin notes (API only) | ✅ | CRM review remarks, lead notes, call logs, timeline |
| 13 | Delete an application (API only) | ➖ by decision | No hard delete in the CRM: a lead is rejected or closed instead, which keeps the audit trail. In LOS, `DELETE /api/applications/[id]` is gone (404). |
| 14 | "Business Verification" column (placeholder) | ✅ (new) | The GSTIN (`businessIdentifier`) is shown on the CRM lead screen and the Customer 360 page, **labelled "unverified"**. The real check is the CRM's GST / MCA documents. |
| 15 | CRM sync badge / retry button | ✅ (replaced) | No panel needed. All three routes below need `x-cron-secret`, and the status and single-retry responses carry no names, contacts or KYC. **CRM validation errors can no longer happen**: LOS refuses, at each form step and again in `POST /api/applications`, whatever the CRM intake would refuse (`src/lib/crmRules.ts`, checked against the CRM's own code by `crmRulesParity.test.ts`). |
| 16 | Seed scripts (hard-coded admin password) | 🗑️ | `/api/seed`, `scripts/seed-admin.ts` and the `seed` npm script are removed, and so are the hard-coded credentials. |
| 17 | Applicant status / notifications | n/a | Neither app had them; nothing changes. |

**The three ops routes from row 15:**
- `POST /api/integrations/crm/retry`: the cron retry, with backoff.
- `GET /api/integrations/crm/status`: counts by sync status, plus the failed applications by id only (attempts, whether it will be retried, the error, which fields the CRM rejected).
- `POST /api/applications/<id>/crm-sync`: push one application now.

## What LOS is now

**Kept:**
- `/` and `/emi-calculator`
- the `/apply` wizard and `/thank-you`
- `POST /api/applications`, `/api/eligibility`, `/api/otp/*`
- the CRM push (`after()`), plus the cron retry, status and single-application sync routes (`x-cron-secret`)

**Removed:**
- pages: `/admin/*`
- APIs: `GET /api/applications`, `GET`/`PATCH`/`DELETE /api/applications/[id]`, `/api/admin/members*`, `/api/seed`, `/api/auth/*`
- code: `ApplicationTable`, `ui/Modal`, the `Admin` model, NextAuth (`authOptions`, `apiAuth`, `serverAuth`, its types), `scripts/seed-admin.ts`
- packages: `next-auth`, `bcryptjs`
- the "Team Login" links in the header and footer

**One behaviour change applicants will notice:** the first name must use English letters (the CRM intake's rule; previously any script was accepted). Middle and last names still accept any script, since the CRM only checks their length. If Hindi-script first names are needed, the change belongs in the CRM's rule, and then LOS can follow.

## Submitting the same form twice

**One form gives one application.**
- **The key:** the `/apply` wizard makes a `submissionKey` (a UUID) when it starts and keeps it in sessionStorage with the draft. It's sent with the application, and `POST /api/applications` stores it under a unique index (`src/lib/submissionKey.ts`).
- **Same key sent again** (a double click, a retry after a timeout, the back button, a reload of the draft): LOS answers `200` with `alreadySubmitted: true` and the stored application's id and eligibility outcome.
  - Nothing is stored again and nothing is pushed to the CRM again.
  - Two requests with the same key at the same moment also give one application. The second one's files are removed again.
- **Same key, different phone number:** `409`, and nothing about the stored application is returned.
- **A key that isn't 16–64 letters, digits, `-` or `_`:** `400`.
- **No key:** an application is stored each time, as before.
- **The Submit button** is disabled while the request is in flight, and a second click before the page re-renders is ignored.

**A new form from the same applicant** (a new key, so a new LOS application) still reaches the CRM. If the applicant's CRM lead is still open, the CRM joins the new application to that lead instead of opening a second one (CRM `docs/EXTERNAL_INTAKE.md` section 7a), and documents sent for it go to that lead.
