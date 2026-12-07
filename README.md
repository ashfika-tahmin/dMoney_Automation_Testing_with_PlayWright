# DMoney Playwright assignment

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` (`cp .env.example .env`) and fill in the required values.
3. Configure the Gmail OAuth 2.0 client and refresh token with Gmail read-only scope, and provide either an existing Customer phone number or email address. `TEST_GMAIL_ADDRESS` is optional; when omitted, the test gets the address from `GMAIL_USER`, `AGENT_EMAIL`, or the OAuth-authenticated Gmail profile.
4. Keep credentials and OAuth tokens in `.env`; do not commit that file.

The smoke suite generates a unique Gmail `+alias` Agent address for each run. The full assignment uses `AGENT_EMAIL` when configured, or generates an alias if it is unset. Its OTP reader only accepts new messages containing `Your One-Time Password` that are less than two minutes old, and records consumed message IDs in the ignored `.otp-state.json` file.

Set `AGENT_NAME` and `AGENT_EMAIL` to use a specific Agent identity. The smoke suite uses a separate generated alias to avoid reusing that account in a combined run.

If that Agent email is already registered, setup verifies the existing Agent in the Admin list and reuses its phone number. If `CUSTOMER_EMAIL` is not present in the Admin list, setup logs a warning and selects the first existing Customer instead.

## Run

Run the full assignment:

```sh
npx playwright test tests/assignment.spec.js --headed
```

The assignment runs its 11 negative cases only after all 20 positive steps pass.

Run the password reset flow independently (this registers and activates a fresh Agent):

```sh
npx playwright test tests/password-reset.spec.js --headed
```

Run the independent, positive-only 10-case smoke suite:

```sh
npx playwright test tests/smoke.spec.js --headed
```

The Self Statement CSV is written to the project root as `self_statement_YYYY-MM-DD.csv`.
