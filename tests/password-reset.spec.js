const { test } = require('@playwright/test');
const { AdminUsersPage } = require('../pages/adminUsersPage');
const { LoginPage } = require('../pages/loginPage');
const { PasswordResetPage } = require('../pages/passwordResetPage');
const { SignUpPage } = require('../pages/signUpPage');
const { createAgentData, requiredEnv } = require('../support/scenario');

test('a newly registered Agent can reset their password independently', async ({ page }) => {
  const agent = await createAgentData({ useConfiguredEmail: false });
  const adminEmail = requiredEnv('ADMIN_EMAIL');
  const adminPassword = requiredEnv('ADMIN_PASSWORD');

  await new SignUpPage(page).registerAgent(agent);
  const loginPage = new LoginPage(page);
  await loginPage.login(adminEmail, adminPassword, { requireOtp: false });
  const adminUsers = new AdminUsersPage(page);
  const status = (await adminUsers.getStatus(agent.email)).trim().toLowerCase();
  if (status === 'pending') await adminUsers.activateUser(agent.email);
  await loginPage.logout();

  await new PasswordResetPage(page).resetPassword(agent.email, agent.newPassword);
  await loginPage.login(agent.email, agent.newPassword);
  await loginPage.assertDashboardRole('Agent');
});
