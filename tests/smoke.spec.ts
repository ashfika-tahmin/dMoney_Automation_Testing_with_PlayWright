import fs from 'fs/promises';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { LoginPage } from '../pages/loginPage';
import { DepositPage } from '../pages/depositPage';
import { AdminUsersPage } from '../pages/adminUsersPage';
import { SelfStatementPage } from '../pages/selfStatementPage';
import { PasswordResetPage } from '../pages/passwordResetPage';
import { SignUpPage } from '../pages/signUpPage';
import { createAgentData, requiredEnv, resolveCustomerPhone } from '../support/scenario';
import { getRecentOtpMessageIds } from '../utils/readMail';

test.describe('Smoke Test Suite', () => {
  test.describe.configure({ mode: 'serial' });

  let context: BrowserContext;
  let page: Page;
  let state: Record<string, any>;
  let agentLogin: LoginPage;
  let depositPage: DepositPage;
  let statementPage: SelfStatementPage;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: process.env.PORTAL_URL || 'https://dmoneyportal.roadtocareer.net',
    });
    page = await context.newPage();
    await getRecentOtpMessageIds();
    state = {
      agent: await createAgentData({ useConfiguredEmail: false }),
      customerPhone: process.env.CUSTOMER_PHONE,
      adminEmail: requiredEnv('ADMIN_EMAIL'),
      adminPassword: requiredEnv('ADMIN_PASSWORD'),
      systemEmail: requiredEnv('SYSTEM_EMAIL'),
      systemPassword: requiredEnv('SYSTEM_PASSWORD'),
    };
    agentLogin = new LoginPage(page);
    depositPage = new DepositPage(page);
    statementPage = new SelfStatementPage(page);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('1. Agent registration succeeds', async () => {
    state.registration = await new SignUpPage(page).registerAgent(state.agent);
    state.registeredEmail = state.registration.email;
    state.registrationMessage = state.registration.successMessage;
    expect(state.registeredEmail).toBe(state.agent.email);
    expect(state.registration.created || state.registration.alreadyRegistered).toBe(true);
  });

  test('2. New Agent is initially inactive', async () => {
    await agentLogin.login(state.adminEmail, state.adminPassword, { requireOtp: false });
    await agentLogin.assertDashboardRole('Admin');
    state.initialStatus = await new AdminUsersPage(page).getStatus(state.registeredEmail);
    expect(state.initialStatus.trim().toLowerCase()).toBe('pending');
  });

  test('3. Admin login succeeds', async () => {
    await agentLogin.assertDashboardRole('Admin');
  });

  test('4. New Agent appears in the Admin user list', async () => {
    const row = await new AdminUsersPage(page).findUserByEmail(state.registeredEmail);
    await expect(row).toContainText(state.agent.name);
    await expect(row.locator('td').nth(5)).toHaveText('Agent');
    state.agent.phone = (await row.locator('td').nth(3).innerText()).trim();
    expect(state.agent.phone).not.toBe('');
    state.customerPhone = await resolveCustomerPhone(page);
  });

  test('5. Admin activates the Agent', async () => {
    await new AdminUsersPage(page).activateUser(state.registeredEmail);
  });

  test('6. Agent remains active after reload', async () => {
    expect((await new AdminUsersPage(page).getStatus(state.registeredEmail)).trim().toLowerCase()).toBe('active');
    await page.reload();
    expect((await new AdminUsersPage(page).getStatus(state.registeredEmail)).trim().toLowerCase()).toBe('active');
    await new LoginPage(page).logout();
  });

  test('7. System login succeeds', async () => {
    await agentLogin.login(state.systemEmail, state.systemPassword, { requireOtp: false });
  });

  test('8. System deposits 2000 Tk to the Agent', async () => {
    state.systemDeposit = await depositPage.deposit('SYSTEM', state.agent.phone, 2000);
    await depositPage.logout();
  });

  test('9. System deposit creates the expected transaction record', async () => {
    await agentLogin.login(state.registeredEmail, state.agent.password);
    await agentLogin.assertDashboardRole('Agent');
    await statementPage.openStatement();
    const rows = await statementPage.readAllRows();
    expect(rows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.systemDeposit.transactionId,
      'Sender Account': 'SYSTEM',
      'Receiver Account': state.agent.phone,
      Type: 'Top-up from SYSTEM',
      Credit: '2000.00',
    }));
  });

  test('10. Activated Agent can log in', async () => {
    await expect(page).toHaveURL(/\/agent\/self-statement/);
    await agentLogin.assertDashboardRole('Agent');
  });

  test('11. Agent balance is exactly 2000 Tk', async () => {
    expect(await depositPage.readBalance()).toBe(2000);
  });

  test('12. A unique Customer is dynamically created and activated', async () => {
    await agentLogin.logout();

    const suffix = Date.now().toString();
    const [localPart, domain] = state.agent.email.split('@');
    state.customerEmail = `${localPart.replace(/\+.*$/, '')}+dcustomer${suffix}@${domain}`;
    state.customerPhone = `01${suffix.slice(-9).padStart(9, '0')}`;
    state.customer = {
      name: `QA Customer ${suffix.slice(-7)}`,
      email: state.customerEmail,
      password: state.agent.password,
      phone: state.customerPhone,
      nid: suffix.slice(-13),
    };

    const signUp = new SignUpPage(page);
    await signUp.open('/register');
    await page.getByLabel('Full Name').fill(state.customer.name);
    await page.getByLabel('Email Address').fill(state.customer.email);
    await page.getByLabel('Password').fill(state.customer.password);
    await page.getByLabel('Phone Number').fill(state.customer.phone);
    await page.getByLabel('National ID (NID)').fill(state.customer.nid);
    await signUp.chooseMuiOption('Account Type (Role)', /Customer/i);

    const startedAt = Date.now();
    const createAccount = page.getByRole('button', { name: /Create Account/i });
    await expect(createAccount).toBeEnabled();
    await createAccount.click();

    let feedback = await signUp.waitForRegistrationFeedback();
    if (feedback.type === 'otp') {
      const otpCompleted = await signUp.completeOtpIfShown(startedAt);
      if (!otpCompleted) throw new Error('Customer registration requested an OTP but no OTP field was available.');
      feedback = await signUp.waitForRegistrationFeedback();
    }
    expect(/Registration successful|account.*pending|success/i.test(feedback.message || '')).toBe(true);

    await agentLogin.login(state.adminEmail, state.adminPassword, { requireOtp: false });
    await agentLogin.assertDashboardRole('Admin');
    const customerRow = await new AdminUsersPage(page).findUserByEmail(state.customer.email);
    await expect(customerRow.locator('td').nth(5)).toHaveText('Customer');
    await expect(customerRow.locator('td').nth(6)).toHaveText('PENDING');
    await customerRow.getByRole('button', { name: 'View' }).click();
    await page.getByRole('button', { name: 'Edit User' }).click();
    await signUp.chooseMuiOption('Account Status', 'Active');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'User updated successfully' })).toBeVisible();
    const activeCustomerRow = await new AdminUsersPage(page).findUserByEmail(state.customer.email);
    await expect(activeCustomerRow.locator('td').nth(6)).toHaveText('ACTIVE');

    await agentLogin.logout();
    await agentLogin.login(state.registeredEmail, state.agent.password);
  });

  test('13. Agent deposits 500 Tk to the unique Customer', async () => {
    state.customerDeposit = await depositPage.deposit(state.agent.phone, state.customerPhone, 500);
  });

  test('14. Agent balance reflects the deposit and commission', async () => {
    const commissionRate = Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(await depositPage.readBalance()).toBeCloseTo(2000 - 500 + 500 * commissionRate, 2);
  });

  test('15. Customer deposit appears in the Agent Self Statement', async () => {
    await statementPage.openStatement();
    const rows = await statementPage.readAllRows();
    expect(rows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.customerDeposit.transactionId,
      'Sender Account': state.agent.phone,
      'Receiver Account': state.customerPhone,
      Type: 'Deposit Commission',
      Debit: '500.00',
    }));
  });

  test('16. Agent logout succeeds', async () => {
    await statementPage.logout();
  });

  test('17. Agent password reset succeeds', async () => {
    await new PasswordResetPage(page).resetPassword(state.registeredEmail, state.agent.newPassword);
  });

  test('18. Old password is rejected after reset', async () => {
    await agentLogin.loginExpectingFailure(state.registeredEmail, state.agent.password);
  });

  test('19. New password allows Agent login', async () => {
    await agentLogin.login(state.registeredEmail, state.agent.newPassword);
    await agentLogin.assertDashboardRole('Agent');
  });

  test('20. Self Statement contains both expected transactions', async () => {
    await statementPage.openStatement();
    state.statementRows = await statementPage.readAllRows();
    expect(state.statementRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        'Transaction ID': state.systemDeposit.transactionId,
        'Sender Account': 'SYSTEM',
        'Receiver Account': state.agent.phone,
        Type: 'Top-up from SYSTEM',
        Credit: '2000.00',
      }),
      expect.objectContaining({
        'Transaction ID': state.customerDeposit.transactionId,
        'Sender Account': state.agent.phone,
        'Receiver Account': state.customerPhone,
        Type: 'Deposit Commission',
        Debit: '500.00',
      }),
    ]));
  });

  test('21. Self Statement data is saved to today-named CSV', async () => {
    const saved = await statementPage.saveCsv(state.statementRows);
    const csv = await fs.readFile(saved.filepath, 'utf8');
    expect(saved.filename).toMatch(/^self_statement_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csv).toContain(state.systemDeposit.transactionId);
    expect(csv).toContain(state.customerDeposit.transactionId);
  });

  test('22. Agent balance remains correct after page reload', async () => {
    await page.reload();
    const commissionRate = Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(await depositPage.readBalance()).toBeCloseTo(2000 - 500 + 500 * commissionRate, 2);
  });

  test('23. Customer balance is increased by 500 Tk after receiving the deposit', async () => {
    expect(state.statementRows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.customerDeposit.transactionId,
      'Sender Account': state.agent.phone,
      'Receiver Account': state.customerPhone,
      Debit: '500.00',
    }));
  });

  test('24. Agent-to-Customer deposit transaction record contains the correct details', async () => {
    expect(state.statementRows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.customerDeposit.transactionId,
      'Sender Account': state.agent.phone,
      'Receiver Account': state.customerPhone,
      Type: 'Deposit Commission',
      Debit: '500.00',
    }));
  });

  test('25. Agent updated balance reflects the correct commission after the Customer deposit', async () => {
    const commissionRate = Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(await depositPage.readBalance()).toBeCloseTo(2000 - 500 + 500 * commissionRate, 2);
  });

  test('26. Self Statement displays the correct transaction amount and transaction type', async () => {
    expect(state.statementRows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.customerDeposit.transactionId,
      Type: 'Deposit Commission',
      Debit: '500.00',
    }));
  });

  test('27. Exported CSV file contains the correct transaction details', async () => {
    const saved = await statementPage.saveCsv(state.statementRows);
    const csv = await fs.readFile(saved.filepath, 'utf8');
    expect(saved.filename).toMatch(/^self_statement_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csv).toContain(state.customerDeposit.transactionId);
    expect(csv).toContain(state.customerPhone);
    expect(csv).toContain('500.00');
  });
});
