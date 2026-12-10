# Off-site copy of the backups: options

Written 10 December 2026. Nothing here has been signed up for, purchased, or deployed.

## The gap this closes

Every backup the project has lives inside one Cloudflare account
(`ec1d77ef72a9c13f0574ad6ffafaaaea`): the Firestore dumps in the `pharmandi-backups` R2 bucket
(10 objects, 16.8 KiB in total), the daily CV snapshots in the same bucket, and the uploaded CV and
photo files in `pharmandi-uploads` (about 0.8 MB in all). Losing that account, by deletion, lockout
or a billing failure, loses every copy at once. That is the failure a backup exists to survive, so
the current state has no off-account copy at all.

Volume today: dumps 16.8 KiB, CV files 232 KiB, photos 570 KiB. Dumps grow about 5 KB a day, so
under 10 MB in five years. Every option below is therefore priced at essentially zero, and the
deciding factor is not money but what the copy needs to set up.

## Option A, recommended: a second Cloudflare account with R2

A separate Cloudflare account with its own login, its own API token and its own billing, holding one
R2 bucket that receives a copy of each night's dump and of the CV snapshot.

Steps, in order:

1. Create a second Cloudflare account with an email address that is not the one on the current
   account. The free plan is enough.
2. Enable R2 on that account (Dashboard, R2 Object Storage, purchase the R2 plan). This is the step
   that may ask for a payment method; see the caveat below.
3. Create one bucket, `pharmandi-offsite`, in a region near the current one.
4. Create an R2 API token on the second account limited to Object Read and Write on that one bucket.
   Nothing broader.
5. Store the token as a repository secret, next to the existing backup secrets.
6. Add one step to `firestore-backup.yml`, after the dump is written and verified: copy the dump
   object to the second account with an S3-compatible PUT against
   `https://<second-account-id>.r2.cloudflarestorage.com`, and copy the day's CV snapshot with it.
   The photos stay in place unless the owner wants them copied too.
7. Add the same copy step to the restore drill's expectations, so a restore drill also proves the
   off-site copy is current.

Cost at his volume: $0.00 per month. R2 includes 10 GB-month of storage every month, 1 million
Class A operations and 10 million Class B operations, and egress is free. Beyond 10 GB the rate is
$0.0185 per GB-month from 1 January 2027 ($0.015 today), which at 10 MB is fractions of a cent.
Source: developers.cloudflare.com/r2/pricing/, read 10 December 2026.

What it needs from him: a second email address, and a payment method on the new account if
Cloudflare asks for one at step 2. Third-party write-ups say R2 requires a card or PayPal on file
before it turns on, even inside the free tier. Cloudflare's own pages I could read do not state it
either way, and I did not create an account to find out. On the current account the R2 subscription
already exists and bills 0, so the step has been taken once already, but whether a card was demanded
then is not recorded here.

If it does ask for a card, this option is parked until he has one. There is no card-free variant of
it, and the alternatives that need no card are worse for this data (Options C and D).

Weaknesses, stated plainly:

- two accounts to keep, two logins to protect, one more token to rotate;
- the copy runs in the same workflow that produces the dump, so a night where the workflow never
  produces a dump also produces no copy. The missing-dump alert covers that, and the copy step is
  the wrong place to fix it;
- a copy is only useful if someone notices when it stops, so this option depends on the alert
  transport being set (one Telegram bot, still the open value).

## Option B, only if Option A is parked: Backblaze B2

The first 10 GB of storage is free permanently, then $6 per TB-month, which is $0.006 per GB-month.
At his volume the bill is $0.00. Egress is free up to three times the stored amount. Source:
backblaze.com/cloud-storage/pricing, read 10 December 2026.

It needs a credit card at signup, so it does not solve the card problem either; it is the better
home once a card exists, because it is a different provider entirely rather than a second account at
the same one. The copy step is the same shape as Option A with different keys and endpoint.

## Option C, rejected: a copy inside a private GitHub repository

Free, needs no card, and automated from the workflow that already runs there. Rejected because the
dump carries candidate records, and a git repository keeps every version forever, so a candidate
asking to be deleted becomes a history rewrite across every clone. The live page was corrected today
to stop promising deletions the system cannot perform; storing the same data in a place designed to
resist deletion would recreate that problem in the backups.

## Option D, rejected: Wasabi

$7.99 per TB-month with a minimum monthly charge tied to 1 TB of active storage, so $7.99 a month
minimum for 10 MB of data. Source: wasabi.com/pricing, read 10 December 2026.

## What is true today

- Off-account copy: not started, nothing created, nothing spent.
- The dumps, the CV snapshots and the uploads are all in one Cloudflare account.
- The cheapest correct fix is Option A at $0.00 a month, gated on one unknown: whether enabling R2 on
  a fresh account demands a payment method.
