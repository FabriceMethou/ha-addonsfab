import { expect, type Locator, type Page } from "@playwright/test";

export async function signIn(page: Page, path: string) {
  const response = await page.request.post("/api/auth/token", {
    form: { username: "admin", password: "E2e-Passw0rd!" },
  });
  expect(response.ok()).toBeTruthy();
  const session = await response.json();
  await page.addInitScript((data) => {
    localStorage.setItem("access_token", data.access_token);
    if (data.refresh_token) localStorage.setItem("refresh_token", data.refresh_token);
    localStorage.setItem("user", JSON.stringify(data.user));
  }, session);
  await page.goto(path);
  return { Authorization: `Bearer ${session.access_token}` };
}

/** The Select of a form field, found by its label. */
export function selectOf(dialog: Locator, label: string) {
  return dialog
    .locator("div")
    .filter({ has: dialog.page().locator("> label", { hasText: label }) })
    .getByRole("combobox");
}

/** Pick an option in the Select of a labelled form field. */
export async function pick(dialog: Locator, label: string, option: string) {
  await selectOf(dialog, label).click();
  await dialog.page().getByRole("option", { name: option }).first().click();
}

export async function openAddWindow(page: Page) {
  // The header's button (on every page); the Transactions page has its own
  // "Add Transaction" too, which a loose match also finds.
  await page.getByRole("button", { name: "Add transaction", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

export function amountField(dialog: Locator) {
  return dialog.locator('input[type="number"]').first();
}

/** A one-file PDF whose pages hold the given [x, y, text] pieces (y from the
 * bottom), in Helvetica with the Windows Latin alphabet (é, É, €). */
export function makePdf(pages: [number, number, string][][]): Buffer {
  const latin = (text: string) =>
    Buffer.from(
      Array.from(text).map((ch) => (ch === "€" ? 0x80 : ch.charCodeAt(0) & 0xff)),
    );
  const escape = (raw: Buffer) =>
    Buffer.from(raw.toString("latin1").replace(/([\\()])/g, "\\$1"), "latin1");
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.alloc(0),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
  ];
  const kids: number[] = [];
  for (const words of pages) {
    const stream = Buffer.concat(
      words.map(([x, y, t]) =>
        Buffer.concat([
          Buffer.from(`BT /F1 8 Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (`),
          escape(latin(t)),
          Buffer.from(") Tj ET\n"),
        ]),
      ),
    );
    objects.push(
      Buffer.concat([
        Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),
        stream,
        Buffer.from("\nendstream"),
      ]),
    );
    const content = objects.length;
    objects.push(
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.88] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
    kids.push(objects.length);
  }
  objects[1] = Buffer.from(
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] >>`,
  );
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  let length = parts[0].length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(length);
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
    parts.push(part);
    length += part.length;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
  ].join("");
  return Buffer.concat([...parts, Buffer.from(xref)]);
}
