const { test, expect } = require('@playwright/test');
const { LoginPage } = require('../pages/loginPage');
const { DepositPage } = require('../pages/depositPage');
const { AdminUsersPage } = require('../pages/adminUsersPage');
const { SelfStatementPage } = require('../pages/selfStatementPage');
const { PasswordResetPage } = require('../pages/passwordResetPage');
const {
  activateScenarioAgent,
  fundScenarioAgent,
  registerAndReviewAgent,
} = require('../support/scenario');

test.describe('DMoney positive smoke suite', () => {
  test.describe.configure({ mode: 'serial' });

  let context;
  let page;
  let state;
  let customerDeposit;
  let statementRows;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: process.env.PORTAL_URL || 'https://dmoneyportal.roadtocareer.net',
    });
    page = await context.newPage();
    state = await registerAndReviewAgent(page, { useConfiguredEmail: false });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('1. Agent registration succeeds', async () => {
    expect(state.registration.created || state.registration.alreadyRegistered).toBe(true);
  });

  test('2. New Agent starts inactive', async () => {
    expect(state.initialStatus.trim().toLowerCase()).toBe('pending');
  });

  test('3. Admin login succeeds', async () => {
    await new LoginPage(page).logout();
    await new LoginPage(page).login(state.adminEmail, state.adminPassword, { requireOtp: false });
    await new LoginPage(page).assertDashboardRole('Admin');
  });

  test('4. Agent is present in the Admin user list', async () => {
    const row = await new AdminUsersPage(page).findUserByEmail(state.registeredEmail);
    await expect(row).toContainText(state.agent.name);
  });

  test('5. Admin activates the Agent and status survives reload', async () => {
    await activateScenarioAgent(page, state);
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
  });

  test('6. System can log in and deposit 2000 Tk to the Agent', async () => {
    state.systemDeposit = await fundScenarioAgent(page, state);
    expect(state.systemDeposit.amount).toBe(2000);
  });

  test('7. Agent login shows the 2000 Tk balance and System transaction', async () => {
    await new LoginPage(page).login(state.registeredEmail, state.agent.password);
    await new LoginPage(page).assertDashboardRole('Agent');
    expect(await new DepositPage(page).readBalance()).toBe(2000);
    const statement = new SelfStatementPage(page);
    await statement.openStatement();
    statementRows = await statement.readAllRows();
    expect(statementRows).toContainEqual(expect.objectContaining({
      'Transaction ID': state.systemDeposit.transactionId,
      'Sender Account': 'SYSTEM',
      'Receiver Account': state.agent.phone,
      Type: 'Top-up from SYSTEM',
      Credit: '2000.00',
    }));
  });

  test('8. Agent can deposit 500 Tk to a Customer and balance updates', async () => {
    customerDeposit = await new DepositPage(page).deposit(state.agent.phone, state.customerPhone, 500);
    const commissionRate = Number(process.env.EXPECTED_AGENT_COMMISSION_RATE || 0.025);
    expect(await new DepositPage(page).readBalance()).toBeCloseTo(2000 - 500 + 500 * commissionRate, 2);
  });

  test('9. Agent logout and password reset succeed', async () => {
    await new SelfStatementPage(page).logout();
    await new PasswordResetPage(page).resetPassword(state.registeredEmail, state.agent.newPassword);
  });

  test('10. New password login exports expected Self Statement data to CSV', async () => {
    await new LoginPage(page).login(state.registeredEmail, state.agent.newPassword);
    const statement = new SelfStatementPage(page);
    await statement.openStatement();
    statementRows = await statement.readAllRows();
    expect(statementRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        'Transaction ID': state.systemDeposit.transactionId,
        'Sender Account': 'SYSTEM',
        'Receiver Account': state.agent.phone,
        Type: 'Top-up from SYSTEM',
        Credit: '2000.00',
      }),
      expect.objectContaining({
        'Transaction ID': customerDeposit.transactionId,
        'Sender Account': state.agent.phone,
        'Receiver Account': state.customerPhone,
        Type: 'Deposit Commission',
        Debit: '500.00',
      }),
    ]));

    const saved = await statement.saveCsv(statementRows);
    const fs = require('fs/promises');
    const csv = await fs.readFile(saved.filepath, 'utf8');
    expect(saved.filename).toMatch(/^self_statement_\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csv).toContain(state.systemDeposit.transactionId);
    expect(csv).toContain(customerDeposit.transactionId);
  });
});
