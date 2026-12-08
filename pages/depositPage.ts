import { expect } from '@playwright/test';
import { BasePage } from './basePage';

export class DepositPage extends BasePage {
  async deposit(
    fromPhone: string,
    toPhone: string,
    amount: number,
    route = process.env.SYSTEM_DEPOSIT_PATH || '/agent/cash-in',
  ): Promise<{ transactionId: string; fromPhone: string; toPhone: string; amount: number }> {
    await this.open(route);
    const recipient = this.page.getByLabel(
      /Agent Phone Number|Customer Phone Number|Receiver Phone Number|To Account|Account Phone Number|Phone Number/i,
    ).first();
    await recipient.fill(toPhone);
    await this.page.getByLabel(/Amount/i).first().fill(String(amount));

    const startedAt = Date.now();
    await this.page.getByRole('button', { name: /Cash In|Deposit|Submit/i }).last().click();
    await this.completeOtpIfShown(startedAt);
    await expect(this.page.getByText(/successful/i).last()).toBeVisible();

    const transactionId = await this.page.getByText(/^TXN[A-Z0-9]{10}$/).last().innerText();
    return { transactionId, fromPhone, toPhone, amount: Number(amount) };
  }

  async depositExpectingFailure(
    toPhone: string,
    amount: number,
    route = process.env.SYSTEM_DEPOSIT_PATH || '/agent/cash-in',
  ): Promise<string> {
    await this.open(route);
    const recipient = this.page.getByLabel(
      /Agent Phone Number|Customer Phone Number|Receiver Phone Number|To Account|Account Phone Number|Phone Number/i,
    ).first();
    const amountInput = this.page.getByLabel(/Amount/i).first();
    await recipient.fill(toPhone);
    await amountInput.fill(String(amount));

    const nativeValidationMessage = await amountInput.evaluate((input) =>
      (input as HTMLInputElement).checkValidity() ? '' : (input as HTMLInputElement).validationMessage,
    );
    const startedAt = Date.now();
    await this.page.getByRole('button', { name: /Cash In|Deposit|Submit/i }).last().click();
    await this.completeOtpIfShown(startedAt);

    if (nativeValidationMessage) {
      expect(await amountInput.evaluate((input) => (input as HTMLInputElement).checkValidity())).toBe(false);
      return nativeValidationMessage;
    }

    const alert = this.page.getByRole('alert').filter({ hasText: /\S/ }).last();
    await expect(alert).toBeVisible();
    const message = (await alert.innerText()).trim();
    expect(message).toMatch(
      /invalid|negative|positive|amount|insufficient|balance|not found|not exist|account|failed|error|must be|greater|agent|customer|recipient|phone|registered/i,
    );
    expect(message).not.toMatch(/success/i);
    return message;
  }

  async readBalance(): Promise<number> {
    const balanceButton = this.page.getByRole('button', { name: /^Balance(?:\s|$)/ });
    if (await balanceButton.count()) await balanceButton.click();
    const balanceText = await this.page.getByRole('button', { name: /৳\s*[\d,.]+/ }).innerText();
    const value = Number(balanceText.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(value)) throw new Error(`Could not parse account balance from "${balanceText}"`);
    return value;
  }
}

