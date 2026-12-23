import { createElement as h } from "react";
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import { expect, test, type Page as PwPage } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

/**
 * M3 PDF, end to end, as a fresh account (deleted afterwards, with its files): upload a PDF from
 * the entry page, highlight in the viewer (with a note, delete + undo), Find, insert a highlight
 * into the notes, search the PDF text from the editor, and follow page chips back into the viewer.
 */
test.describe.configure({ mode: "serial", timeout: 60_000 });

const PASSWORD = "e2e-password-123";
const TITLE = "PDF end-to-end: PINK1 stabilization";
const QUOTE_1 = "PINK1 accumulation is the first committed step of mitophagy.";
const QUOTE_2 = "Loss of the top four hits was sufficient to stabilize PINK1.";
const SEARCH_WORD = "xylophone";

let admin: SupabaseClient;
let userId: string | null = null;
let paperId: string;
let page: PwPage;

/** A two-page PDF with known text: "Introduction" on page 1, "Results" on page 2. */
async function makePdf(): Promise<Buffer> {
  const body = { fontSize: 11, lineHeight: 1.5 };
  const heading = { fontSize: 14, marginTop: 12, marginBottom: 6 };
  return renderToBuffer(
    h(
      Document,
      null,
      h(
        Page,
        { size: "LETTER", style: { padding: 56 } },
        h(Text, { style: { fontSize: 20, marginBottom: 16 } }, TITLE),
        h(Text, { style: heading }, "Introduction"),
        h(Text, { style: body }, QUOTE_1),
        h(
          Text,
          { style: body },
          `This sentence mentions a ${SEARCH_WORD} so the text search has something unusual to find.`,
        ),
      ),
      h(
        Page,
        { size: "LETTER", style: { padding: 56 } },
        h(Text, { style: heading }, "Results"),
        h(Text, { style: body }, QUOTE_2),
        h(Text, { style: body }, "Rescue with the wild-type protein restored the phenotype."),
      ),
    ),
  );
}

const viewer = () => page.locator(".ra-pdf-container");
const panel = () => page.getByRole("complementary", { name: "Highlights" });
const editor = () => page.locator('.ProseMirror[aria-label="Notes"]');

/**
 * Select the whole text of the text-layer line containing `text` on `pageNumber` and release the
 * mouse over it, as the end of a drag would (a real mousedown would collapse the selection).
 */
async function selectLine(pageNumber: number, text: string) {
  const span = page.locator(`.page[data-page-number="${pageNumber}"] .textLayer span`, { hasText: text }).first();
  await expect(span).toBeVisible({ timeout: 20_000 });
  await span.scrollIntoViewIfNeeded();
  await span.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const box = el.getBoundingClientRect();
    el.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        button: 0,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      }),
    );
  });
}

test.beforeAll(async ({ browser }) => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-m3-${Date.now().toString(36)}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;

  const paper = await admin.from("papers").insert({ owner_id: userId, title: TITLE }).select("id").single();
  if (paper.error) throw paper.error;
  paperId = paper.data.id;

  page = await browser.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/library**");
});

test.afterAll(async () => {
  await page?.close();
  if (!userId) return;
  // Storage files aren't removed by deleting the account; clear this user's folders first.
  for (const bucket of ["pdfs", "figures"]) {
    const { data: folders } = await admin.storage.from(bucket).list(userId);
    for (const folder of folders ?? []) {
      const { data: files } = await admin.storage.from(bucket).list(`${userId}/${folder.name}`);
      const paths = (files ?? []).map((f) => `${userId}/${folder.name}/${f.name}`);
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    }
  }
  await admin.auth.admin.deleteUser(userId);
});

test("upload a PDF from the entry page", async () => {
  const pdf = await makePdf();
  await page.goto(`/papers/${paperId}`);
  const paperPanel = page.getByRole("complementary", { name: "Original paper" });
  await paperPanel.getByRole("tab", { name: "PDF" }).click();
  await paperPanel
    .locator('input[type="file"]')
    .setInputFiles({ name: "pink1.pdf", mimeType: "application/pdf", buffer: pdf });
  // The preview appears once the upload is stored and its text extracted.
  await expect(paperPanel.locator(".ra-pdf-container .page").first()).toBeVisible({ timeout: 30_000 });
  const row = await admin.from("papers").select("pdf_page_count, pdf_text_status").eq("id", paperId).single();
  expect(row.data).toEqual({ pdf_page_count: 2, pdf_text_status: "ready" });
});

test("Open to highlight opens the viewer; selecting text saves a highlight with its section", async () => {
  await page
    .getByRole("complementary", { name: "Original paper" })
    .getByRole("link", { name: "Open to highlight" })
    .click();
  await page.waitForURL(`**/papers/${paperId}/pdf**`);
  await expect(page.getByRole("button", { name: "Back to paper" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Highlight", exact: true })).toHaveAttribute("aria-pressed", "true");

  await selectLine(2, "Loss of the top four hits");
  await expect(panel().getByText(`“${QUOTE_2}”`)).toBeVisible({ timeout: 15_000 });
  await expect(panel().getByText("New")).toBeVisible();
  await expect(page.locator('.page[data-page-number="2"] .ra-hl-rect').first()).toBeVisible();
  await expect(page.getByRole("button", { name: "2, has highlights", exact: false })).toBeVisible();

  // Saved with page, rects and the section from the PDF's headings.
  const saved = await admin.from("highlights").select("page, quote, section_label, rects").eq("paper_id", paperId);
  expect(saved.data).toHaveLength(1);
  expect(saved.data![0]).toMatchObject({ page: 2, quote: QUOTE_2, section_label: "Results" });
  expect((saved.data![0].rects as unknown[]).length).toBeGreaterThan(0);

  // Still there after a reload, drawn on the page.
  await page.reload();
  await expect(panel().getByText(`“${QUOTE_2}”`)).toBeVisible({ timeout: 15_000 });
  await expect(panel().getByText("Results")).toBeVisible();
});

test("Select text shows the popup; Highlight + note saves a note; Delete can be undone", async () => {
  await page.getByRole("button", { name: "Select text" }).click();
  await selectLine(1, "PINK1 accumulation is the first");
  const popup = page.getByRole("toolbar", { name: "Selected text" });
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("button", { name: "Copy quote · p. 1" })).toBeVisible();
  await popup.getByRole("button", { name: "Highlight + note" }).click();

  const note = panel().getByRole("textbox", { name: "Note on this highlight" });
  await expect(note).toBeFocused({ timeout: 15_000 });
  await note.fill("The committed step.");
  await panel().getByRole("button", { name: "Save note" }).click();
  // The form closes once the note is saved (the textarea itself contains the text while typing).
  await expect(note).toBeHidden({ timeout: 10_000 });
  await expect(panel().getByRole("button", { name: "The committed step." })).toBeVisible();
  const withNote = await admin.from("highlights").select("note, section_label").eq("quote", QUOTE_1).single();
  expect(withNote.data).toEqual({ note: "The committed step.", section_label: "Introduction" });

  const card = panel().locator("li", { hasText: QUOTE_1 });
  await card.getByRole("button", { name: "Delete" }).click();
  await expect(card).toBeHidden();
  await panel().getByRole("button", { name: "Undo" }).click();
  await expect(panel().locator("li", { hasText: QUOTE_1 })).toBeVisible();
  await expect(panel().getByText("The committed step.")).toBeVisible();
  expect((await admin.from("highlights").select("id").eq("paper_id", paperId)).data).toHaveLength(2);
});

test("Find in PDF counts matches", async () => {
  await page.getByRole("button", { name: "Find in PDF" }).click();
  await page.getByRole("searchbox", { name: "Find in PDF" }).fill("PINK1");
  await expect(page.getByText(/^\d+ of \d+$/)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("searchbox", { name: "Find in PDF" })).toBeHidden();
});

test("Insert into notes opens the editor with the quote", async () => {
  await panel().locator("li", { hasText: QUOTE_2 }).getByRole("button", { name: "Insert into notes" }).click();
  await page.waitForURL(`**/papers/${paperId}/edit`);
  await expect(editor()).toBeVisible({ timeout: 20_000 });
  const quote = editor().locator("blockquote.paper-quote", { hasText: QUOTE_2 });
  await expect(quote).toBeVisible({ timeout: 15_000 });
  // Radix also mirrors the toast into a live region for screen readers, hence first().
  await expect(page.getByText(/Inserted 1 quote from the PDF/).first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /All changes saved/ })).toBeVisible({ timeout: 15_000 });
});

test("the editor searches the PDF text and opens the viewer from a page chip", async () => {
  const fromPaper = page.getByRole("complementary", { name: "From the paper" });
  await fromPaper.getByRole("tab", { name: "Search text" }).click();
  await fromPaper.getByRole("searchbox", { name: "Search the PDF text" }).fill(SEARCH_WORD);
  await expect(fromPaper.getByText(SEARCH_WORD, { exact: false }).last()).toBeVisible({ timeout: 10_000 });
  await expect(fromPaper.getByRole("button", { name: "Cite page" }).first()).toBeVisible();

  // One search field serves both tabs; clear it so the Highlights tab lists every highlight again.
  await fromPaper.getByRole("searchbox", { name: "Search the PDF text" }).fill("");
  await fromPaper.getByRole("tab", { name: /Highlights/ }).click();
  await fromPaper
    .getByRole("button", { name: /Open page 2 in the PDF, at this highlight/ })
    .first()
    .click();
  await page.waitForURL(/\/pdf\?page=2&highlight=.+&from=editor/);
  await expect(page.getByRole("button", { name: "Back to notes editor" })).toBeVisible();
  await expect(panel().locator('li[aria-current="true"]', { hasText: QUOTE_2 })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForURL(`**/papers/${paperId}/edit`);
  await expect(editor()).toBeVisible({ timeout: 20_000 });
});

test("the entry page lists the highlights and its page chips link into the viewer", async () => {
  await page.goto(`/papers/${paperId}`);
  const notes = page.getByRole("region", { name: "Notes", exact: true });
  await expect(notes.getByText(QUOTE_2)).toBeVisible();
  await notes.getByRole("link", { name: /p\. 2/ }).first().click();
  await page.waitForURL(`**/papers/${paperId}/pdf?page=2**`);
  await expect(viewer()).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to paper" })).toBeVisible();
});
