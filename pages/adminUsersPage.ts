import { expect, type Locator } from '@playwright/test';
import { BasePage } from './basePage';

export class AdminUsersPage extends BasePage {
  async searchUserByEmail(email: string): Promise<Locator | null> {
    await this.open('/admin/users');
    await this.chooseMuiOption('Search Type', 'Search by Email');
    await this.page.getByLabel('Enter Email').fill(email);
    await this.page.getByRole('button', { name: 'Search', exact: true }).click();
    const emailCell = this.page.getByRole('cell', { name: email, exact: true });
    const row = this.page.locator('tbody tr').filter({ has: emailCell });
    const noUsers = this.page.getByText('No users found', { exact: true });
    await expect(row.or(noUsers)).toBeVisible();
    if (await noUsers.isVisible()) return null;
    return row;
  }

  async findUserByEmail(email: string): Promise<Locator> {
    const row = await this.searchUserByEmail(email);
    if (!row) throw new Error(`No user with email ${email} was found in the Admin User List.`);
    await expect(row).toHaveCount(1);
    return row;
  }

  async getStatus(email: string): Promise<string> {
    const row = await this.findUserByEmail(email);
    return row.locator('td').nth(6).innerText();
  }

  async getCustomerPhone(email: string): Promise<string> {
    const row = await this.searchUserByEmail(email);
    if (row) {
      await expect(row.locator('td').nth(5)).toHaveText('Customer');
      const phone = (await row.locator('td').nth(3).innerText()).trim();
      if (!phone) throw new Error(`Customer ${email} has no phone number in the Admin user list.`);
      return phone;
    }

    console.warn(`Customer ${email} was not found; selecting an existing Customer from the Admin list.`);
    await this.open('/admin/users');
    await this.chooseMuiOption('Search Type', 'Search by Role');
    await this.chooseMuiOption('Select Role', 'Customer');
    await this.page.getByRole('button', { name: 'Search', exact: true }).click();
    const customer = this.page.locator('tbody tr').first();
    await expect(customer).toBeVisible();
    if ((await customer.innerText()).includes('No users found')) {
      throw new Error('No existing Customer account is available for the Agent deposit test.');
    }
    await expect(customer.locator('td').nth(5)).toHaveText('Customer');
    const phone = (await customer.locator('td').nth(3).innerText()).trim();
    if (!phone) throw new Error('The existing Customer account has no phone number in the Admin user list.');
    return phone;
  }

  async activateUser(email: string): Promise<void> {
    const row = await this.findUserByEmail(email);
    const statusCell = row.locator('td').nth(6);
    await expect(row.locator('td').nth(5)).toHaveText('Agent');
    await expect(statusCell).toHaveText('PENDING');
    await row.getByRole('button', { name: 'View' }).click();
    await this.page.getByRole('button', { name: 'Edit User' }).click();
    await this.chooseMuiOption('Account Status', 'Active');
    await this.page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(this.page.getByRole('alert').filter({ hasText: 'User updated successfully' })).toBeVisible();
    const updatedRow = await this.findUserByEmail(email);
    await expect(updatedRow.locator('td').nth(6)).toHaveText('ACTIVE');
    await this.page.reload();
    const reloadedRow = await this.findUserByEmail(email);
    await expect(reloadedRow.locator('td').nth(6)).toHaveText('ACTIVE');
  }
}

