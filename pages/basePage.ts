import { expect, type Page } from '@playwright/test';
import { readLatestOtp } from '../utils/readMail';

export class BasePage {
  constructor(protected readonly page: Page) {
    this.page = page;
  }

  async open(path = '/'): Promise<void> {
    await this.page.goto(path);
  }

  async completeOtpIfShown(
    notBefore: number,
    { required = false, otpBaseline }: { required?: boolean; otpBaseline?: Set<string> } = {},
  ): Promise<boolean> {
    const otpField = this.page.getByLabel(/Enter 4-Digit OTP|One-Time Password/i).first();
    try {
      await otpField.waitFor({ state: 'visible', timeout: required ? 10000 : 2500 });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        if (required) throw new Error('OTP verification was required, but the OTP form did not appear after login.');
        return false;
      }
      throw error;
    }
    if (!(await otpField.isVisible())) {
      if (required) throw new Error('OTP verification was required, but the OTP form is not visible.');
      return false;
    }

    const otp = await readLatestOtp({
      notBefore,
      ignoredMessageIds: otpBaseline,
      allowClockSkew: otpBaseline !== undefined,
    });
    await otpField.fill(otp);
    await this.page.getByRole('button', { name: /Verify OTP|Verify|Confirm|Continue/i }).click();
    return true;
  }

  async assertDashboardRole(role: string): Promise<void> {
    await expect(this.page.getByText(`${role} Dashboard`, { exact: true })).toBeVisible();
  }

  async logout(): Promise<void> {
    const menuTrigger = this.page.locator('header .MuiToolbar-root > div')
      .filter({ hasText: /Admin|Agent|System|Customer|Merchant/ })
      .last();
    await menuTrigger.click();
    await this.page.getByRole('menuitem', { name: /Logout/i }).click();
    await expect(this.page).toHaveURL(/\/login(?:\?|$)/);
  }

  async chooseMuiOption(label: string | RegExp, option: string | RegExp): Promise<void> {
    const labelElement = this.page.locator('label').filter({ hasText: label });
    await expect(labelElement).toHaveCount(1);

    const control = labelElement.locator('xpath=..').locator('[role="combobox"]');
    await expect(control).toBeVisible();
    await control.click();

    const optionElement = this.page.getByRole('option', { name: option });
    await expect(optionElement).toBeVisible();
    await optionElement.click();
    await expect(control).toContainText(option);
  }
}

