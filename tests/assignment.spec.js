const { test, expect } = require('@playwright/test');
const { LoginPage } = require('../pages/loginPage');
const { DepositPage } = require('../pages/depositPage');
const { AdminUsersPage } = require('../pages/adminUsersPage');
const { SelfStatementPage } = require('../pages/selfStatementPage');
const { PasswordResetPage } = require('../pages/passwordResetPage');
const { SignUpPage } = require('../pages/signUpPage');
const { createAgentData, requiredEnv, resolveCustomerPhone } = require('../support/scenario');
const { getRecentOtpMessageIds } = require('../utils/readMail');

test('complete Agent registration, funding, transfer, reset, and statement workflow', async ({ page }) => {
  await getRecentOtpMessageIds();
  const state = {
    agent: await createAgentData({ useConfiguredEmail: false }),
    customerPhone: process.env.CUSTOMER_PHONE,
    adminEmail: requiredEnv('ADMIN_EMAIL'),
    adminPassword: requiredEnv('ADMIN_PASSWORD'),
    systemEmail: requiredEnv('SYSTEM_EMAIL'),
    systemPassword: requiredEnv('SYSTEM_PASSWORD'),
  };
  const agentLogin = new LoginPage(page);
  const depositPage = new DepositPage(page);
  const statementPage = new SelfStatementPage(page);

  await test.step('1. Agent registration succeeds', async () => {
    state.registration = await new SignUpPage(page).registerAgent(state.agent);
    state.registeredEmail = state.registration.email;
    state.registrationMessage = state.registration.successMessage;
    expect(state.registeredEmail).toBe(state.agent.email);
    expect(state.registration.created || state.registration.alreadyRegistered).toBe(true);
  });

  await test.step('2. New Agent is initially inactive', async () => {
    await agentLogin.login(state.adminEmail, state.adminPassword, { requireOtp: false });
    await agentLogin.assertDashboardRole('Admin');
    state.initialStatus = await new AdminUsersPage(page).getStatus(state.registeredEmail);
    expect(state.initialStatus.trim().toLowerCase()).toBe('pending');
  });

  await test.step('3. Admin login succeeds', async () => {
    await agentLogin.assertDashboardRole('Admin');
  });

  await test.step('4. New Agent appears in the Admin user list', async () => {
    const row = await new AdminUsersPage(page).findUserByEmail(state.registeredEmail);
    await expect(row).toContainText(state.agent.name);
    await expect(row.locator('td').nth(5)).toHaveText('Agent');
    state.agent.phone = (await row.locator('td').nth(3).innerText()).trim();
    expect(state.agent.phone).not.toBe('');
    state.customerPhone = await resolveCustomerPhone(page);
  });

  await test.step('5. Admin activates the Agent', async () => {
    await new AdminUsersPage(page).activateUser(state.registeredEmail);
  });

  await test.step('6. Agent remains active after reload', async () => {
    expect((await new AdminUsersPage(page).getStatus(state.registeredEmail)).trim().toLowerCase()).toBe('active');
    await page.reload();
    expect((await new AdminUsersPage(page).getStatus(state.registeredEmail)).trim().toLowerCase()).toBe('active');
    await new LoginPage(page).logout();
  });

  await test.step('7. System login succeeds', async () => {
    await agentLogin.login(state.systemEmail, state.systemPassword, { requireOtp: false });
  });

  await test.step('8. System deposits 2000 Tk to the Agent', async () => {
    state.systemDeposit = await depositPage.deposit('SYSTEM', state.agent.phone, 2000);
    await depositPage.logout();
  });

  await test.step('9. System deposit creates the expected transaction record', async () => {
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

  await test.step('10. Activated Agent can log in', async () => {
    await expect(page).toHaveURL(/\/agent\/self-statement/);
    await agentLogin.assertDashboardRole('Agent');
  });

  await test.step('11. Agent balance is exactly 2000 Tk', async () => {
    expect(await depositPage.readBalance()).toBe(2000);
  });

  await test.step('12. Agent deposits 500 Tk to an existing Customer', async () => {
    state.customerDeposit = await depositPage.deposit(state.agent.phone, state.customerPhone, 500);
  });

  await test.step('13. Agent balance reflects the deposit and commission', async () => {
    const commissionRate = Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(await depositPage.readBalance()).toBeCloseTo(2000 - 500 + 500 * commissionRate, 2);
  });

  await test.step('14. Customer deposit appears in the Agent Self Statement', async () => {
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

  await test.step('15. Agent logout succeeds', async () => {
    await statementPage.logout();
  });

  await test.step('16. Agent password reset succeeds', async () => {
    await new PasswordResetPage(page).resetPassword(state.registeredEmail, state.agent.newPassword);
  });

  await test.step('17. Old password is rejected after reset', async () => {
    await agentLogin.loginExpectingFailure(state.registeredEmail, state.agent.password);
  });

  await test.step('18. New password allows Agent login', async () => {
    await agentLogin.login(state.registeredEmail, state.agent.newPassword);
    await agentLogin.assertDashboardRole('Agent');
  });

  await test.step('19. Self Statement contains both expected transactions', async () => {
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

  await test.step('20. Self Statement data is saved to today-named CSV', async () => {
    const saved = await statementPage.saveCsv(state.statementRows);
    const fs = require('fs/promises');
    const csv = await fs.readFile(saved.filepath, 'utf8');
    expect(saved.filename).toMatch(/^self_statement_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csv).toContain(state.systemDeposit.transactionId);
    expect(csv).toContain(state.customerDeposit.transactionId);
  });

  await test.step('21. Sign up with an already registered email is rejected', async () => {
    await agentLogin.logout();
    const duplicate = await new SignUpPage(page).registerAgent({
      ...state.agent,
      email: state.registeredEmail,
    });
    expect(duplicate.alreadyRegistered).toBe(true);
    expect(duplicate.created).toBe(false);
  });

  await test.step('22. Pending Agent cannot transact before activation', async () => {
    state.agent2 = await createAgentData({ useConfiguredEmail: false });
    const registration = await new SignUpPage(page).registerAgent(state.agent2);
    expect(registration.created).toBe(true);

    await agentLogin.login(state.adminEmail, state.adminPassword, { requireOtp: false });
    const agent2Status = await new AdminUsersPage(page).getStatus(state.agent2.email);
    expect(agent2Status.trim().toLowerCase()).toBe('pending');
    await agentLogin.logout();

    await page.goto('/login');
    await page.getByLabel('Email or Phone Number').fill(state.agent2.email);
    await page.getByLabel('Password').fill(state.agent2.password);
    const otpBaseline = await getRecentOtpMessageIds();
    const loginStartedAt = Date.now();
    await page.getByRole('button', { name: /Login/i }).click();
    await agentLogin.completeOtpIfShown(loginStartedAt, {
      required: true,
      otpBaseline,
    });
    await agentLogin.assertDashboardRole('Agent');
    await expect(page.getByRole('alert')
      .filter({ hasText: /pending admin approval.*cannot perform transactions/i })).toBeVisible();

    const balanceBeforeAttempt = await depositPage.readBalance();
    expect(balanceBeforeAttempt).toBe(0);
    await depositPage.depositExpectingFailure(state.customerPhone, 1);
    expect(await depositPage.readBalance()).toBe(balanceBeforeAttempt);
    await agentLogin.logout();
  });

  await test.step('23. Login with a wrong password is rejected', async () => {
    await agentLogin.loginExpectingFailure(state.registeredEmail, state.agent.password);
  });

  await test.step('24. Admin search for a non-existent user returns no result', async () => {
    await agentLogin.login(state.adminEmail, state.adminPassword, { requireOtp: false });
    const missingEmail = `missing-${Date.now()}@example.invalid`;
    expect(await new AdminUsersPage(page).searchUserByEmail(missingEmail)).toBeNull();
    await agentLogin.logout();
  });

  await test.step('25. System deposit with a negative amount is rejected', async () => {
    await agentLogin.login(state.systemEmail, state.systemPassword, { requireOtp: false });
    await depositPage.depositExpectingFailure(state.agent.phone, -100);
  });

  await test.step('26. System deposit to a non-existent account is rejected', async () => {
    state.missingAccountPhone = `01${String(Date.now() + 500000000).slice(-9)}`;
    await depositPage.depositExpectingFailure(state.missingAccountPhone, 1);
    await agentLogin.logout();
  });

  await test.step('27. Agent cannot deposit more than the available balance', async () => {
    await agentLogin.login(state.registeredEmail, state.agent.newPassword);
    state.balanceBeforeNegativeDeposits = await depositPage.readBalance();
    const expectedBalance = 2000 - 500 + 500 * Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(state.balanceBeforeNegativeDeposits).toBeCloseTo(expectedBalance, 2);

    await depositPage.depositExpectingFailure(
      state.customerPhone,
      Math.ceil(state.balanceBeforeNegativeDeposits + 10000),
    );
    expect(await depositPage.readBalance()).toBe(state.balanceBeforeNegativeDeposits);
  });

  await test.step('28. Agent deposit to a non-existent Customer is rejected', async () => {
    state.missingCustomerPhone = `01${String(Date.now() + 750000000).slice(-9)}`;
    await depositPage.depositExpectingFailure(state.missingCustomerPhone, 1);
    expect(await depositPage.readBalance()).toBe(state.balanceBeforeNegativeDeposits);
  });

  await test.step('29. Unauthenticated user cannot open Self Statement by URL', async () => {
    await agentLogin.logout();
    await page.goto('/agent/self-statement');
    await expect(page).not.toHaveURL(/\/agent\/self-statement/);
    await expect(page.getByRole('heading', { name: /Transaction History/ })).not.toBeVisible();
  });

  await test.step('30. Failed transactions are absent from Self Statement', async () => {
    await agentLogin.login(state.registeredEmail, state.agent.newPassword);
    await statementPage.openStatement();
    const rows = await statementPage.readAllRows();
    const previousTransactionIds = new Set(state.statementRows.map((row) => row['Transaction ID']));
    const newRows = rows.filter((row) => !previousTransactionIds.has(row['Transaction ID']));
    expect(newRows).toEqual([]);
  });

  await test.step('31. Password reset rejects mismatched confirmation', async () => {
    await agentLogin.logout();
    const mismatchedPassword = state.agent.newPassword.endsWith('x')
      ? `${state.agent.newPassword.slice(0, -1)}y`
      : `${state.agent.newPassword.slice(0, -1)}x`;
    await new PasswordResetPage(page).rejectMismatchedPasswords(
      state.registeredEmail,
      state.agent.newPassword,
      mismatchedPassword,
    );
    await agentLogin.login(state.registeredEmail, state.agent.newPassword);
    await agentLogin.assertDashboardRole('Agent');
  });
});
