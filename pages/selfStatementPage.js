const fs = require('fs/promises');
const path = require('path');
const { expect } = require('@playwright/test');
const { BasePage } = require('./basePage');

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function todayStamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

class SelfStatementPage extends BasePage {
  async openStatement() {
    await this.page.getByRole('link', { name: 'Self Statement' }).click();
    await expect(this.page.getByRole('heading', { name: /Transaction History/ })).toBeVisible();
    await expect(this.page.getByRole('table')).toBeVisible();
  }

  async readAllRows() {
    const fromDate = this.page.getByLabel('From Date');
    const toDate = this.page.getByLabel('To Date');
    if (await fromDate.count()) await fromDate.fill('');
    if (await toDate.count()) await toDate.fill('');

    const table = this.page.getByRole('table');
    const headers = await table.locator('thead th').allTextContents();
    const records = [];
    const nextPage = this.page.getByRole('button', { name: 'Go to next page' });

    while (true) {
      const currentRows = await table.locator('tbody tr').evaluateAll((rows) =>
        rows.map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.innerText.trim())),
      );
      records.push(...currentRows.filter((cells) => cells.length === headers.length));

      if (!(await nextPage.isEnabled())) break;
      const firstRow = await table.locator('tbody tr').first().innerText();
      await nextPage.click();
      await expect(table.locator('tbody tr').first()).not.toHaveText(firstRow);
    }

    return records.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index]])));
  }

  async saveCsv(rows) {
    if (!rows.length) throw new Error('Self Statement contains no rows; refusing to write an empty CSV.');
    const headers = Object.keys(rows[0]);
    const csv = [headers, ...rows.map((row) => headers.map((header) => row[header]))]
      .map((row) => row.map(csvEscape).join(','))
      .join('\r\n');
    const filename = `self_statement_${todayStamp()}.csv`;
    const filepath = path.resolve(__dirname, '..', filename);
    await fs.writeFile(filepath, `${csv}\r\n`, 'utf8');
    return { filename, filepath };
  }
}

module.exports = { SelfStatementPage, todayStamp };
