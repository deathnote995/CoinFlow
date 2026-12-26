# CoinFlow — Milestone 9: Android mobile companion

Complete source bundle built on Milestone 8 Redesigned. The desktop/web analytics
design and statement import remain intact. No paid API, AI model, Firebase, AA
gateway or bank credentials are required.

## 1. Upgrade your existing CoinFlow repository

Use Node.js 24 on both Windows and Ubuntu. Stop the servers; commit or stash your
changes, then extract this ZIP **outside** your existing repository. In the
extracted directory run:

    node apply-mile9.mjs "/absolute/path/to/CoinFlow"

Windows Git Bash example:

    node apply-mile9.mjs "C:/Users/Rajat.chawdhary/Documents/node-react/projects/CoinFlow"

The updater verifies Milestone 8 Redesigned file hashes before changing anything.
It creates backups of replaced source files and leaves existing .env, .git,
node_modules and MongoDB records untouched. It refuses conflicting edits rather
than overwriting them. If you already applied this release it is idempotent.
The root README and prior release notes are preserved in the extracted bundle.

Run in separate terminals in the actual repo:

    cd backend
    npm ci
    npm start

    cd frontend
    npm ci
    npm run dev

If dependencies are already installed and unchanged, skip npm ci. Existing Atlas
connection, identity secret, mail and JWT configuration are required; no new
secret is required for USB pairing. Use your existing development .env; do not
commit it. New MongoDB collections: companiondevices, companionaccounts,
smsreceipts. New indexes initialized automatically on startup. No collection
drop, migration or reimport is required. Your existing Atlas cluster must support
transactions (as in Milestone 7).

## 2. Build/install the phone app

The package includes a native Java Android Studio project at android-companion/.
The Android app requires Android 8+ (API 26). Build with Android SDK 35,
Android Gradle Plugin 8.7.3, Gradle 8.9, and JDK 17 (Android Studio embedded JDK
17 or compatible JDK 21). This bundle includes the complete project source, not a
compiled APK or Gradle distribution.

1. Install Android Studio from https://developer.android.com/studio (free).
   In SDK Manager, install Android 15 / API 35, build-tools and platform-tools.
2. Open the **android-companion** directory in Android Studio. Configure the
   Gradle distribution to use Gradle 8.9 if requested. If needed, download
   Gradle 8.9 from https://gradle.org/releases/, add its bin folder to PATH, and
   generate the project's wrapper once:

       cd android-companion
       gradle wrapper --gradle-version 8.9

   Linux: `./gradlew assembleDebug`. Windows: `gradlew.bat assembleDebug`.
   Or select the app module and click Run in Android Studio.
3. Generated APK: android-companion/app/build/outputs/apk/debug/app-debug.apk.
   The first build downloads Gradle/Maven dependencies and SDK components.
4. On your Android phone, enable Developer options and USB debugging, connect
   by USB, and accept the computer authorization prompt. In the platform-tools
   terminal:

       adb devices
       adb reverse tcp:3000 tcp:3000
       adb install -r android-companion/app/build/outputs/apk/debug/app-debug.apk

   If the terminal is already inside android-companion, use
   app/build/outputs/apk/debug/app-debug.apk instead. In Windows use adb.exe
   if necessary. Android Studio Run installs the app automatically.

## 3. Try the full flow (USB first)

1. Start both existing web servers. Log in to CoinFlow in your desktop browser.
2. Click **Mobile companion** in the sidebar. Enter a device name and generate
   a short-lived one-time code (expires after five minutes).
3. Open CoinFlow Companion on your phone, select the debug URL
   http://127.0.0.1:3000/api/mobile (the default), enter the code, Pair device.
   The USB reverse command routes this connection to your workstation. If your
   backend runs on another port, adjust both adb reverse and the URL.
4. Tap **Enable SMS capture**, review the consent text and grant Receive SMS.
   Grant notification permission using the separate button if offered.
5. For a free end-to-end development smoke test, create a **separate test
   CoinFlow user**, pair its device, and use the debug-only synthetic SBI/PNB
   buttons. They exercise the real parsing, encrypted queue and sync endpoint,
   without making a real bank payment. They do not exercise the OS SMS broadcast.
   These fictitious records can appear in that test user's ledger, so never run
   them on your personal account.
6. For a real phone test, wait for a new supported bank payment SMS. You may
   close the app normally. The first matching notification appears as a
   discovered account on the web. Choose an existing statement wallet with
   matching bank/mask or create the new account. Confirm once per bank/mask/device.
7. Tap **Sync now** on the phone after confirmation. The background worker also
   retries pending confirmations automatically. Open Transactions or Wallets
   in the web app; the existing 30-second refresh/focus behavior fetches changes.
8. On first sync, PNB's bank-reported available balance appears separately
   from the ledger in Wallets. For an actual reconciled ledger balance, import
   a statement with closing balance or establish a valid opening anchor.
9. To test balance alerts, use an account with a known opening/closing balance
   from before the transaction date (for SBI date-only examples). Set your
   profile/account threshold. A downward crossing sends a device notification;
   repeated below-threshold SMS don't send new alerts until the observed balance
   recovers. Enable Android notifications first.
10. On the phone, Pause stops capture and sync (an already in-flight request may
    finish); Disconnect clears the local queue. On the web Revoke rejects
    future bearer requests immediately. A password reset invalidates old devices.

USB is suitable for the local demonstration, not continuous syncing away from
your workstation. When unplugged/offline, eligible new SMS are queued encrypted
and resume syncing on reconnect.

## 4. Optional untethered local Wi-Fi sync (development only)

The backend can start an additional **HTTPS-only native API** socket, without
exposing browser profile/login/statement routes on that port. The phone and
workstation must be on the same trusted private network, and the workstation
must remain awake. No cloud deployment is required.

Use a local development CA (e.g. mkcert from https://github.com/FiloSottile/mkcert).
Install mkcert locally, run `mkcert -install`, and determine your workstation's
LAN IPv4 from ipconfig (Windows) or ip addr (Linux). Example (replace the IP):

    mkcert -cert-file coinflow-local.pem -key-file coinflow-local-key.pem 192.168.1.25

Store these files **outside** your repository. Add the following to your backend
.env (use absolute paths, forward slashes on Windows):

    BIND_HOST=127.0.0.1
    MOBILE_HTTPS_HOST=192.168.1.25
    MOBILE_HTTPS_PORT=3443
    MOBILE_HTTPS_CERT=/absolute/path/coinflow-local.pem
    MOBILE_HTTPS_KEY=/absolute/path/coinflow-local-key.pem

The main web server remains loopback-only while the phone can reach the dedicated
LAN TLS port. Allow inbound TCP 3443 only on your private LAN in the workstation
firewall, never expose or port-forward it publicly. Restart the backend.

Run `mkcert -CAROOT` to locate rootCA.pem. Copy ONLY rootCA.pem to the phone
(rename the extension to .crt if necessary) and install it as a user CA certificate
in Android's security/certificate settings. Never copy rootCA-key.pem or the server
private key, upload them or commit them. The debug Android network configuration
trusts user-installed development CAs; release builds do not. Remove this test CA
from the device after local testing. Android work profiles or managed devices may
disallow CA installation; use USB instead.

Disconnect/revoke the USB pairing if already paired, then create a fresh code
and pair with `https://192.168.1.25:3443/api/mobile` (your actual certificate IP).
The connection must pass standard TLS validation. Do not disable certificate
validation or use HTTP over LAN. This is an optional local test configuration;
it has not been exercised against a physical Android device here.

For future public deployment use real HTTPS with a publicly trusted certificate,
configure the server/reverse proxy appropriately, and separately review Android
SMS and Google Play policies. Do not expose the debug listener publicly.

## 5. Supported SMS formats

| Bank / template | Extracted fields |
| --- | --- |
| SBI UPI debit: Dear UPI user A/C X#### debited by ... on date dMMMyy trf to ... Refno ... -SBI | Mask, exact amount, Indian calendar date, merchant, 12-digit UPI reference |
| PNB UPI credit: A/c X#### credited for INR ... on dd-MM-yy HH:mm:ss by ... thru UPI.AvlBal INR ...(UPI:...).-PNB | Mask, amount, exact IST timestamp converted to UTC, counterparty, reference, reported available balance |
| PNB debit using corresponding debited/to format | Same fields; inferred template, needs real debit sample verification |

A known alphanumeric bank SMS sender ID must match the bank body. The sender
header was not supplied in the samples. Current allowed identifiers include
SBIUPI, SBISMS, SBIPSG, SBIINB, SBIATM, SBIBNK, SBIPAY; PNBSMS, PNBUPI, PNBANK,
PNBONE, PNBMSG (including standard two-letter routing prefix and optional
one-letter suffix). If a real notification does not sync, provide the **SMS
sender header** and a redacted exact message including punctuation and line
breaks. Unsupported senders and formats are deliberately ignored. No other bank,
ATM, card, OTP, investments or SMS history is supported by this first adapter
set. Add new templates in SmsParser.java and matching validation server-side.

A date-only SBI SMS is not assigned a fake timestamp. A whole day after the
ledger anchor can be applied as an estimate; a transaction on an overlapping
anchor day goes to review. PNB AvlBal is an available balance, not necessarily
the ledger balance; it is never silently converted to the ledger anchor.
A phone with unknown ledger balance still records the transaction history.
Known merchants (e.g. Delhi Metro Rail) classify automatically; unknown person
payments may remain unclassified rather than assuming all credits are income or
all debits are expenses. No external AI service receives financial data.

## 6. Data safety and offline operation

- SMS_RECEIVED broadcast, not READ_SMS or SEND_SMS. The initial account
  statement supplies history. The app ignores unsupported and nonfinancial
  messages locally; it never sends raw SMS, OTP, passwords, full card/account
  numbers or UPI handles to the server. Sender validation is a heuristic,
  not bank-signed proof.
- Encrypted app-private queue (Android Keystore AES-GCM), dedicated revocable
  90-day device bearer token, one-time five-minute pairing code, server stores
  only token/code digests. Tokens never appear in URLs or logs.
- Device-to-wallet account mapping requires explicit one-time confirmation.
  Last four digits are ambiguous, so two accounts at the same bank with the
  very same last four on one phone cannot reliably be distinguished.
- MongoDB receipt and ledger write occur in one transaction under account/device
  locks. Replays reuse receipt. Strong matching UPI references across imported
  statements and SMS avoid a second ledger entry. Ambiguous matches go to review;
  no universal duplicate detection can be guaranteed for missing references.
- Up to 1,000 normalized queued/blocked events per phone. Queue full is shown;
  new events cannot be guaranteed to be captured at that point. Server rejects
  malformed/too-old (>366 days) events; rejected items are retained locally as
  blocked. Current MVP cannot individually retry blocked malformed events;
  disconnect clears them. No silent upload of SMS history on reinstall.
- WorkManager queues background work with connectivity constraints and retry
  backoff. Sync is near-real-time when Android permits, not a guarantee of
  instant execution. Periodic work checks pending items every ~15 minutes or
  later; manual Sync now is available. Force-stopping, Android battery policies,
  denied restricted SMS permission or OS/vendor restrictions can stop delivery.
- Alerts are sent only for new SMS balance observations, with recovery-based
  rearming; no repeated emails. Available and ledger values are separate.
  A notification is generic on the lock screen. No SMS or email alert is
  sent from the companion. An in-flight request may finish after Pause.
- Google Play restricts RECEIVE_SMS; a money-management use case may qualify for
  an exception but requires review/approval. This is a local debug/sideload MVP,
  not a guarantee of Play Store eligibility. No iOS implementation.

## 7. Verification

Backend: `cd backend && node --test test/*.test.js`
Frontend: `cd frontend && node --test test/*.test.mjs && npm run build`
Optional live development DB test:
`cd backend && node --env-file=.env test/companion.integration.js`
This test creates synthetic user data then cleans only that user's records.
Use a development replica set, not production. It verifies atomic/retry,
account linking, statement/SMS dedup, alerts and revocation.

Pure Java parser test, runnable with JDK 17 (no Android SDK needed):
```
cd android-companion
mkdir -p parser-test-out
javac -d parser-test-out app/src/main/java/com/coinflow/companion/SmsParser.java parser-tests/SmsParserTest.java
java -cp parser-test-out SmsParserTest
```
Windows PowerShell: create parser-test-out with New-Item -ItemType Directory
and use the same javac/java commands.

Verified in the build environment: 113 backend tests including statement
regressions with supplied private fixtures, 27 frontend tests, React production
build, 11 Java parser assertions. Real statement fixtures are not included in
this ZIP. No live Atlas integration, Android SDK compilation, APK signing,
physical-device receipt or notification delivery was run in this environment.
Android Studio build and your device smoke test remain required.
