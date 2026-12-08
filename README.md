# DMoney Playwright Automation Assignment

## 1. Project Overview

This project provides Playwright automation for the DMoney web application. It validates the complete money-transfer workflow for Agent, Admin, System, and Customer roles, including registration, account activation, login, OTP verification, deposits, account balances, password reset, transaction history, CSV export, and negative scenarios.

The automation is written in TypeScript and uses Playwright Test. Credentials and sensitive values are loaded from a local `.env` file. The Gmail API is used to retrieve login OTPs and password-reset emails.

## 2. Test Suites

### Smoke Suite

The Smoke Suite contains **27 positive test cases** and is implemented in `tests/smoke.spec.ts`.

It covers:

1. Agent registration.
2. Verification of the Agent's initial inactive/pending status.
3. Admin login.
4. Verification of the Agent in the Admin user list.
5. Activation of the Agent.
6. Agent status after page reload.
7. System login.
8. System deposit of 2000 Tk.
9. Verification of the System top-up transaction.
10. Agent login after activation.
11. Verification of the 2000 Tk Agent balance.
12. Dynamic creation and activation of a unique Customer.
13. 500 Tk deposit to the unique Customer.
14. Agent balance and commission verification.
15. Customer deposit in the Agent Self Statement.
16. Agent logout.
17. Agent password reset.
18. Old-password rejection after reset.
19. New-password login.
20. Verification of both expected transaction records.
21. CSV export of the Self Statement.
22. Agent balance verification after page reload.
23. Customer balance increase verification.
24. Verification of the Agent-to-Customer transaction record.
25. Verification of commission in the updated Agent balance.
26. Verification of transaction amount and type.
27. Verification of transaction details in the exported CSV.

The Smoke Suite uses serial execution so shared setup and state are preserved across its test cases.

### Regression Suite

The Regression Suite contains **38 test cases** and is implemented in `tests/assignment.spec.ts`.

It contains:

- **31 existing positive and negative test cases**
- **1 dynamic Customer creation and activation test**
- **6 additional positive test cases**

The suite verifies the complete end-to-end workflow and negative behavior. Test cases 1–20 cover registration, activation, funding, deposit, reset, and statement export. Test cases 21–31 cover duplicate registration, pending-account restrictions, incorrect password, missing users and accounts, negative deposits, insufficient balance, unauthorized URL access, failed transaction statements, and mismatched password confirmation.

The additional positive test cases verify:

21. Agent balance remains correct after page reload.
22. Customer balance increases by 500 Tk.
23. Agent-to-Customer transaction details are correct.
24. The Agent balance reflects the expected commission.
25. The Self Statement displays the correct amount and transaction type.
26. The exported CSV contains the correct transaction details.

The dynamic Customer test creates a unique email address and phone number, registers the Customer, activates it from the Admin panel, and makes the generated Customer available for the subsequent 500 Tk deposit test.

### Separate Password Reset Suite

`tests/password-reset.spec.ts` contains an independent password-reset flow. It registers and activates a fresh Agent, requests a reset link, reads the reset email, resets the password, and verifies login behavior.

### Repository Layout

```text
tests/
  smoke.spec.ts
  assignment.spec.ts
  password-reset.spec.ts
pages/
  basePage.ts
  loginPage.ts
  signUpPage.ts
  adminUsersPage.ts
  depositPage.ts
  selfStatementPage.ts
  passwordResetPage.ts
support/
  scenario.ts
utils/
  readMail.ts
playwright.config.ts
.env.example
```

## 3. Complete Positive and Negative Test Coverage

### Positive Test Cases

1. Agent registration succeeds.
2. A new Agent starts with pending/inactive status.
3. Admin login succeeds.
4. The Agent appears in the Admin user list.
5. Admin activates the Agent.
6. The Agent remains active after reload.
7. System login succeeds.
8. System deposits 2000 Tk to the Agent.
9. The System deposit creates the correct transaction record.
10. The activated Agent can log in.
11. The Agent balance is exactly 2000 Tk.
12. A unique Customer is dynamically created and activated.
13. The Agent deposits 500 Tk to the unique Customer.
14. The Agent balance and commission are updated correctly.
15. The Customer deposit appears in the Agent Self Statement.
16. Agent logout succeeds.
17. Password reset succeeds.
18. The old password is rejected after reset.
19. The new password is accepted.
20. The Self Statement contains both expected transactions.
21. The Agent balance remains correct after reload.
22. The Customer balance increases by 500 Tk.
23. The Agent-to-Customer transaction record contains the correct details.
24. The updated Agent balance reflects the correct commission.
25. The Self Statement displays the correct amount and transaction type.
26. The exported CSV contains the correct transaction details.
27. The system/exported file uses the required date-based filename.

### Regression Negative Test Cases

1. Duplicate Agent registration is rejected.
2. A pending Agent cannot transact before activation.
3. Login with an incorrect password is rejected.
4. Admin search returns no result for a nonexistent user.
5. System deposit rejects a negative amount.
6. System deposit to a nonexistent account is rejected.
7. Agent cannot deposit more than the available balance.
8. Agent cannot deposit to a nonexistent Customer.
9. An unauthenticated user cannot open the Agent Self Statement directly.
10. Failed transactions do not appear in the Self Statement.
11. Password reset rejects mismatched password confirmation.

## 4. How the Automation Works

1. Playwright loads project settings and environment variables from `.env`.
2. A browser and Chromium page are created.
3. A unique Agent identity or configured identity is generated.
4. OTP and password-reset emails are retrieved through the Gmail API.
5. The Agent registers and remains pending for Admin approval.
6. The Admin logs in and verifies or activates the Agent.
7. The System account logs in and deposits 2000 Tk.
8. The Agent logs in, checks its balance, and deposits 500 Tk.
9. A unique Customer is generated and activated when required.
10. The Agent Self Statement is read and validated.
11. Password reset and old/new password login checks are executed.
12. Transaction data is exported to a date-named CSV file.
13. Negative scenarios verify validation and authorization boundaries.

Serial execution is used for suites that share Agent, Customer, balance, transaction, and password-reset state.

## 5. Tools and Technologies

- Node.js
- TypeScript
- Playwright Test
- Chromium
- Gmail API
- dotenv
- npm
- Playwright HTML Reporter
- CSV file export

## 6. Prerequisites

Install:

- Node.js
- npm
- Chromium
- Access to the DMoney portal
- Gmail API access token with permission to read mail

The Gmail token must be a raw access token without the `Bearer ` prefix.

## 7. Setup

Install project dependencies:

```sh
npm install
```

Install the Playwright browser if needed:

```sh
npx playwright install chromium
```

Create the environment file:

```sh
cp .env.example .env
```

Configure these values in `.env`:

```env
PORTAL_URL=https://dmoneyportal.roadtocareer.net
ADMIN_EMAIL=
ADMIN_PASSWORD=
SYSTEM_EMAIL=
SYSTEM_PASSWORD=
AGENT_PASSWORD=
AGENT_NEW_PASSWORD=
CUSTOMER_PHONE=
GMAIL_API_TOKEN=
```

Use a Gmail API access token that can read messages containing login OTPs and password-reset links. Keep `.env` private and do not commit credentials or tokens.

## 8. Running the Tests

Run all Playwright tests:

```sh
npx playwright test
```

Run the Smoke Suite:

```sh
npx playwright test tests/smoke.spec.ts --headed
```

Or use the npm script:

```sh
npm run test:smoke
```

Run the Regression Suite:

```sh
npx playwright test tests/assignment.spec.ts --headed
```

Run the independent password-reset suite:

```sh
npx playwright test tests/password-reset.spec.ts --headed
```

Run in a single worker:

```sh
npx playwright test --workers=1
```

List discovered tests without executing them:

```sh
npx playwright test --list
```

## 9. OTP and Email Handling

The Gmail integration:

- Uses `GMAIL_API_TOKEN` for authorization.
- Reads recent messages sent to the generated or configured Gmail account.
- Finds messages containing `Your One-Time Password`.
- Requires a recent, valid four-digit OTP.
- Tracks consumed Gmail message IDs to prevent reusing an OTP.
- Reads password-reset emails for reset URL extraction.

OTP and email retrieval failures are reported clearly if the token is missing, expired, unauthorized, or unable to reach the Gmail API.

## 10. Reports and Artifacts

Playwright is configured with the HTML reporter.

Open the report:

```sh
npx playwright show-report
```

The report is generated in:

```text
playwright-report/
```

Other generated artifacts include:

- `test-results/` for failed test details and error context.
- `self_statement_YYYY-MM-DD.csv` for exported transaction data.
- `.otp-state.json` for tracking consumed OTP messages.

Screenshots and traces may be generated by Playwright based on failures or retry configuration.

## 11. CSV Export

The Self Statement CSV uses the format:

```text
self_statement_YYYY-MM-DD.csv
```

The CSV export includes transaction ID, sender account, receiver account, transaction type, debit/credit amount, and other available statement columns.

## 12. Best Practices

- Keep `.env` private and never commit Gmail or portal credentials.
- Refresh the Gmail access token before it expires.
- Run suites one worker at a time to preserve shared application state.
- Use the latest available Customer account with deposit capacity.
- Check Playwright HTML reports and `test-results/` after failures.
- Do not rerun OTP-heavy scenarios without confirming the Gmail token and inbox access.

## 13. Troubleshooting

### Gmail API token is expired or invalid

Create or refresh a valid Gmail access token and update `GMAIL_API_TOKEN` in `.env`. Do not include the `Bearer ` prefix.

### OTP email is not received

Check Gmail read permission, inbox delivery, clock synchronization, and that the portal sends `Your One-Time Password`.

### Customer deposit limit is exceeded

The dynamic Customer test creates and activates a unique Customer, avoiding reliance on a previously used Customer account.

### HTML report will not open

Start the report server again:

```sh
npx playwright show-report
```
