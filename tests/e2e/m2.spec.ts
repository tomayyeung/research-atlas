import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

/**
 * M2 notes editor, end to end, as a fresh account with one paper (the demo data is never
 * touched; the account is deleted afterwards). The steps build on each other, so they share
 * one page and run in order.
 */
test.describe.configure({ mode: "serial" });

const PASSWORD = "e2e-password-123";
const TITLE = "Editor end-to-end: PINK1 and Parkin in mitophagy";
const SENTENCE = "PINK1 recruits Parkin to damaged mitochondria.";

let admin: SupabaseClient;
let userId: string | null = null;
let page: Page;
let entryUrl: string;

/** The visual editor's editable root. */
const editor = () => page.locator('.ProseMirror[aria-label="Notes"]');
const toolbar = () => page.getByRole("toolbar", { name: "Formatting" });
const saveState = () => page.getByRole("status").filter({ hasText: /All changes saved|Unsaved|Saving|retry|another/ });
const outline = () => page.getByRole("navigation", { name: "On this page" });
/** The rendered notes card on the entry page. */
const entryNotes = () => page.getByRole("region", { name: "Notes", exact: true });

/** Waits until everything typed so far is saved (the status bar only shows "autosaved" after a save in this session). */
async function expectSaved() {
  await expect(saveState()).toHaveText(/All changes saved · \d{2}:\d{2}/, { timeout: 15_000 });
  await expect(page.getByRole("contentinfo")).toContainText(/autosaved \d{2}:\d{2}/);
}

/** Puts the caret on a new paragraph right after the section heading `title`. */
async function startParagraphAfter(title: string) {
  await editor().getByRole("heading", { level: 2, name: title }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
}

/** "Edit notes" on the entry page: always a new editing session, never the page Next kept from an earlier visit. */
async function openEditorFromEntry() {
  await entryNotes().getByRole("link", { name: "Edit notes" }).click();
  await page.waitForURL("**/edit");
  await expect(editor()).toBeVisible({ timeout: 20_000 });
  for (const name of ["Back to entry", "Cancel", "Done"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeEnabled();
  }
}

async function sectionOrder(scope: Locator): Promise<string[]> {
  return (await scope.getByRole("heading", { level: 2 }).allTextContents()).map((t) => t.trim());
}

test.beforeAll(async ({ browser }) => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-m2-${Date.now().toString(36)}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;

  page = await browser.newPage({ acceptDownloads: true });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/library**");

  await page.getByRole("button", { name: "Add your first paper" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await dialog.getByLabel("Title").fill(TITLE);
  await dialog.getByLabel("Authors").fill("Narendra, Derek\nYoule, Richard");
  await dialog.getByLabel("Journal").fill("Journal of Tests");
  await dialog.getByLabel("Published").fill("2024-05-02");
  await dialog.getByRole("button", { name: "Add paper" }).click();
  await page.waitForURL("**/papers/**");
  entryUrl = page.url();
});

test.afterAll(async () => {
  await page?.close();
  // Deleting the account removes its paper, notes and versions (the paper has no stored files).
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("Create notes opens the editor on the template", async () => {
  await expect(page.getByText("No notes for this paper yet")).toBeVisible();
  await page.getByRole("button", { name: /Create notes/ }).click();
  await page.getByRole("menuitem", { name: /From template/ }).click();
  await page.waitForURL("**/edit");
  await expect(editor()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(editor().getByRole("heading", { level: 2, name: "Research question" })).toBeVisible();
  await expect(outline().getByRole("button", { name: /Research question/ })).toBeVisible();
});

test("typing, bold from the selection bubble and a footnote", async () => {
  await startParagraphAfter("Research question");
  await page.keyboard.type(SENTENCE);
  await expect(editor().getByText(SENTENCE)).toBeVisible();
  await expect(saveState()).toHaveText(/Unsaved changes|Saving…/);

  // The block handle sits wholly in the gutter: the first character of a line is text, not the grip.
  const box = (await editor().locator("p", { hasText: SENTENCE }).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 6);
  await expect(page.getByRole("button", { name: "Move or select this block" })).toBeVisible();
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("p")?.textContent ?? null, {
    x: box.x + 1,
    y: box.y + 6,
  });
  expect(hit).toContain("PINK1 recruits");

  // Select "Parkin" (after "PINK1 recruits ") and bold it from the bubble.
  await page.keyboard.press("Home");
  for (let i = 0; i < "PINK1 recruits ".length; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < "Parkin".length; i++) await page.keyboard.press("Shift+ArrowRight");
  const bubble = page.getByRole("toolbar", { name: "Selected text" });
  await expect(bubble).toBeVisible();
  await bubble.getByRole("button", { name: "Bold" }).click();
  await expect(editor().locator("strong")).toHaveText("Parkin");
  await expect(bubble.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");

  // A footnote at the end of the sentence; its popover opens straight away.
  await page.keyboard.press("End");
  await toolbar().getByRole("button", { name: "Footnote" }).click();
  const popover = page.getByRole("dialog");
  await popover.getByLabel("Footnote 1").fill("Narendra et al. 2008, J Cell Biol.");
  await popover.getByRole("button", { name: "Done" }).click();
  await expect(popover).toBeHidden();
  await expect(editor().getByRole("button", { name: /Footnote 1: Narendra et al\. 2008/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Footnotes" })).toContainText("1. Narendra et al. 2008, J Cell Biol.");
});

test("the slash menu inserts a table and a finding", async () => {
  // The caret is after the footnote marker: a new paragraph, then "/table".
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  const menu = page.getByRole("listbox", { name: "Blocks" });
  await expect(menu.getByRole("option", { name: /^Table/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  const table = editor().locator("table");
  await expect(table.locator("tr")).toHaveCount(3);
  await expect(table.locator("th")).toHaveCount(3);
  await page.keyboard.type("Gene");
  await expect(table.locator("th").first()).toHaveText("Gene");

  // A finding under "Key findings": the title field takes focus, Enter moves to the summary.
  await startParagraphAfter("Key findings");
  await page.keyboard.type("/find");
  await expect(menu.getByRole("option", { name: /^Finding/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  const findingTitle = editor().getByRole("textbox", { name: "F1 title" });
  await expect(findingTitle).toBeFocused();
  await page.keyboard.type("PINK1 accumulates on depolarised mitochondria");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Seen within minutes of CCCP treatment.");
  await expect(editor().locator("[data-finding-id]")).toContainText("Seen within minutes of CCCP treatment.");
  await expect(findingTitle).toHaveValue("PINK1 accumulates on depolarised mitochondria");
});

test("autosave reaches All changes saved", async () => {
  await expectSaved();
  // Research question and Key findings, plus the two sections filled in from the entry header.
  await expect(page.getByRole("contentinfo")).toContainText(/\d+ words · 4 of 11 sections filled/);

  // Five minutes pass (simulated by ageing the versions): the next save keeps the notes as they
  // are now in History before replacing them.
  const { data: note } = await admin.from("notes").select("id").eq("owner_id", userId!).single();
  const { data: versions } = await admin.from("note_versions").select("id, created_at").eq("note_id", note!.id);
  for (const v of versions ?? []) {
    const aged = new Date(new Date(v.created_at).getTime() - 6 * 60_000).toISOString();
    await admin.from("note_versions").update({ created_at: aged }).eq("id", v.id);
  }
});

test("the Markdown view round-trips edits back into the visual editor", async () => {
  await toolbar().getByRole("button", { name: "Markdown view" }).click();
  const markdown = page.getByRole("textbox", { name: "Notes as Markdown" });
  await expect(markdown).toBeVisible();
  const source = await markdown.inputValue();
  expect(source).toContain("## Research question");
  expect(source).toContain("PINK1 recruits **Parkin** to damaged mitochondria.[^1]");
  expect(source).toContain("[^1]: Narendra et al. 2008, J Cell Biol.");
  expect(source).toMatch(/:::finding\[PINK1 accumulates on depolarised mitochondria\]\{#\S+ label=F1\}/);
  expect(source).toContain("| Gene |");

  await markdown.fill(source.replace("damaged mitochondria", "depolarised *mitochondria*"));
  await expect(saveState()).toHaveText(/Unsaved changes|Saving…/);
  await expect(page.getByText("Some of the Markdown couldn’t be used exactly as written:")).toHaveCount(0);

  await toolbar().getByRole("button", { name: "Markdown view" }).click();
  await expect(markdown).toBeHidden();
  const paragraph = editor().locator("p", { hasText: "PINK1 recruits" });
  await expect(paragraph).toContainText("PINK1 recruits Parkin to depolarised mitochondria.");
  await expect(paragraph.locator("strong")).toHaveText("Parkin");
  await expect(paragraph.locator("em")).toHaveText("mitochondria");
  // Nothing else was lost on the way: the table, the finding and the footnote are all still there.
  await expect(editor().locator("table th").first()).toHaveText("Gene");
  await expect(editor().getByRole("textbox", { name: "F1 title" })).toHaveValue(
    "PINK1 accumulates on depolarised mitochondria",
  );
  await expect(page.getByRole("region", { name: "Footnotes" })).toContainText("Narendra et al. 2008");
  await expectSaved();
});

test("Alt+↓ in the outline moves a section", async () => {
  const before = await sectionOrder(editor());
  expect(before.slice(0, 3)).toEqual(["Paper details", "Research question", "Hypothesis & objectives"]);

  await outline()
    .getByRole("button", { name: /Research question/ })
    .focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(outline().getByRole("button", { name: /Research question/ })).toBeFocused();
  await expect
    .poll(() => sectionOrder(editor()))
    .toEqual(["Paper details", "Hypothesis & objectives", "Research question", ...before.slice(3)]);
  // The section's content moved with its heading.
  const moved = editor().locator("h2:has-text('Research question') + p");
  await expect(moved).toContainText("PINK1 recruits Parkin");
  await expectSaved();
});

test("dragging an outline row moves a section", async () => {
  // Drag "Methods" above the first listed section ("Hypothesis & objectives" since the last move).
  const row = (title: string) => outline().getByRole("listitem").filter({ hasText: title });
  const from = (await row("Methods").boundingBox())!;
  const to = (await row("Hypothesis & objectives").boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y - 6, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y + 3, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await sectionOrder(editor())).slice(0, 4))
    .toEqual(["Paper details", "Methods", "Hypothesis & objectives", "Research question"]);
  await expectSaved();
});

test("Done returns to the entry page with the edits", async () => {
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.waitForURL(entryUrl);
  const notes = entryNotes();
  await expect(notes.getByText("PINK1 recruits Parkin to depolarised mitochondria.")).toBeVisible();
  await expect(notes.getByText("PINK1 accumulates on depolarised mitochondria")).toBeVisible();
  const order = await sectionOrder(notes);
  expect(order.slice(order.indexOf("Methods"), order.indexOf("Methods") + 3)).toEqual([
    "Methods",
    "Hypothesis & objectives",
    "Research question",
  ]);
});

test("History lists the Done version and restores an earlier one", async () => {
  await entryNotes().getByRole("link", { name: "History" }).click();
  await page.waitForURL("**/history**");
  const versions = page.getByRole("complementary", { name: "Versions" });
  const preview = page.getByRole("region", { name: "Version preview" });

  // Newest first: Done (the current notes), then the autosaves kept before newer edits replaced them.
  await expect(versions.getByRole("button").first()).toContainText("Done");
  await expect(preview.getByText("Same as your current notes")).toBeVisible();
  await expect(preview.getByRole("button", { name: "Restore this version" })).toBeDisabled();

  await versions
    .getByRole("button", { name: /Autosave/ })
    .first()
    .click();
  await expect(page).toHaveURL(/version=/);
  await expect(preview.getByText("PINK1 recruits Parkin to damaged mitochondria.")).toBeVisible();
  await preview.getByRole("button", { name: "Restore this version" }).click();
  await page
    .getByRole("dialog", { name: "Restore this version?" })
    .getByRole("button", { name: "Restore version" })
    .click();

  await page.waitForURL(entryUrl);
  await expect(page.getByText("Version restored", { exact: true })).toBeVisible();
  await expect(entryNotes().getByText("PINK1 recruits Parkin to damaged mitochondria.")).toBeVisible();

  await entryNotes().getByRole("link", { name: "History" }).click();
  await page.waitForURL("**/history**");
  await expect(versions.getByRole("button").nth(0)).toContainText("Restored");
  await expect(versions.getByRole("button").nth(1)).toContainText("Before restore");
  await expect(versions.getByRole("button", { name: /Done/ })).toBeVisible();
  await page.getByRole("link", { name: "Back to entry" }).click();
  await page.waitForURL(entryUrl);
});

test("Cancel discards the session's edits and keeps them in History", async () => {
  await openEditorFromEntry();
  // The restored notes, not the document the editor had when it was last open.
  await expect(editor()).toContainText("PINK1 recruits Parkin to damaged mitochondria.");
  // Markdown shortcuts: "# " starts a section.
  await startParagraphAfter("Limitations");
  await page.keyboard.type("# Caveats");
  await expect(editor().getByRole("heading", { level: 2, name: "Caveats" })).toBeVisible();
  await expect(outline().getByRole("button", { name: /Caveats/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("A sentence that will be thrown away.");
  await expectSaved();

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(confirm).toContainText("Discard the changes you made in this session?");
  await confirm.getByRole("button", { name: "Discard changes" }).click();

  await page.waitForURL(entryUrl);
  await expect(entryNotes().getByText("PINK1 recruits Parkin to damaged mitochondria.")).toBeVisible();
  await expect(entryNotes().getByText("A sentence that will be thrown away.")).toHaveCount(0);

  await entryNotes().getByRole("link", { name: "History" }).click();
  await page.waitForURL("**/history**");
  const discarded = page
    .getByRole("complementary", { name: "Versions" })
    .getByRole("button", { name: /Discarded edits/ });
  await discarded.click();
  await expect(
    page.getByRole("region", { name: "Version preview" }).getByText("A sentence that will be thrown away."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to entry" }).click();
  await page.waitForURL(entryUrl);
});

test("Export downloads Markdown with front matter and a PDF", async () => {
  await page.getByRole("button", { name: "Export" }).click();
  const [markdown] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: /Markdown \(\.md\)/ }).click(),
  ]);
  expect(markdown.suggestedFilename()).toMatch(/^narendra-2024-editor-end-to-end[a-z0-9-]*\.md$/);
  const text = await readFile(await markdown.path(), "utf8");
  expect(text.startsWith("---\n")).toBe(true);
  expect(text).toContain(`title: "${TITLE}"`);
  expect(text).toContain('journal: "Journal of Tests"');
  expect(text).toMatch(/\n---\n\n# Editor end-to-end: PINK1 and Parkin in mitophagy\n/);
  // The restored first autosave: how much of the formatting it caught depends on its timing.
  expect(text).toMatch(/\n## Research question\n\nPINK1 recruits (\*\*)?Parkin(\*\*)? to damaged mitochondria\./);

  await page.getByRole("button", { name: "Export" }).click();
  const [pdf] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    page.getByRole("menuitem", { name: /PDF/ }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = await readFile(await pdf.path());
  expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(bytes.subarray(-8).toString("latin1")).toContain("%%EOF");
});
