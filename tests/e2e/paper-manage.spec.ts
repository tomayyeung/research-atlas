import { createElement as h } from "react";
import { Document, Page, Text, renderToBuffer } from "@react-pdf/renderer";
import { expect as baseExpect, test, type Page as PwPage } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: ".env.local", quiet: true });

/**
 * Edit details and Delete paper, end to end, as a fresh account (deleted afterwards, with its
 * files): edit a paper's title and DOI from the entry page's "…" menu, try another paper's DOI,
 * then delete the paper with its figure (the cover), PDF, notes, highlight and tag link, and
 * check the rows and both storage folders are gone; finally delete the other paper from the
 * Library's panel.
 */
test.describe.configure({ mode: "serial", timeout: 90_000 });
// Saving, deleting and the pages they refresh go through the dev server, which can be slow to answer.
const expect = baseExpect.configure({ timeout: 20_000 });

const PASSWORD = "e2e-password-123";
const run = Date.now().toString(36);
const TITLE = "Manage end-to-end: mitophagy receptors";
const NEW_TITLE = "Manage end-to-end: mitophagy receptors, revisited";
const OTHER_TITLE = "Manage end-to-end: the other paper";
const SPARE_TITLE = "Manage end-to-end: a spare paper";
const OTHER_DOI = `10.5555/e2e.other.${run}`;
const OLD_DOI = `10.5555/e2e.manage.${run}`;
const NEW_DOI = `10.5555/e2e.edited.${run}`;
/** A group name and a lone given name, which the Family, Given text can't express. */
const AUTHORS = [{ literal: "Mitophagy Atlas Consortium" }, { family: "Lee", given: "Jae-min" }, { given: "Ngozi" }];

let admin: SupabaseClient;
let userId: string | null = null;
let paperId: string;
let otherId: string;
let tagId: string;
let page: PwPage;

const LOCAL_KEYS = (id: string) => [
  `research-atlas:notes-draft:${id}`,
  `research-atlas:pending-inserts:${id}`,
  `research-atlas:pending-figures:${id}`,
  `research-atlas:editor-cursor:${id}`,
];

async function folderFiles(bucket: string, id: string) {
  const { data, error } = await admin.storage.from(bucket).list(`${userId}/${id}`);
  if (error) throw error;
  return (data ?? []).map((f) => f.name);
}

test.beforeAll(async ({ browser }) => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-manage-${run}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;

  const papers = await admin
    .from("papers")
    .insert([
      {
        owner_id: userId,
        title: TITLE,
        authors: AUTHORS,
        journal: "Cell",
        doi: OLD_DOI,
        // As Add paper fills it in from the DOI.
        source_url: `https://doi.org/${OLD_DOI}`,
      },
      { owner_id: userId, title: OTHER_TITLE, authors: [], journal: "Nature", doi: OTHER_DOI, source_url: null },
      { owner_id: userId, title: SPARE_TITLE, authors: [], journal: null, doi: null, source_url: null },
    ])
    .select("id, title");
  if (papers.error) throw papers.error;
  paperId = papers.data.find((p) => p.title === TITLE)!.id;
  otherId = papers.data.find((p) => p.title === OTHER_TITLE)!.id;

  // A figure (made the cover) in the figures bucket, and a PDF in the pdfs bucket.
  const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: "#0b6b61" } })
    .png()
    .toBuffer();
  const imagePath = `${userId}/${paperId}/${crypto.randomUUID()}.png`;
  const image = await admin.storage.from("figures").upload(imagePath, png, { contentType: "image/png" });
  if (image.error) throw image.error;
  const figure = await admin
    .from("figures")
    .insert({ owner_id: userId, paper_id: paperId, image_path: imagePath, width: 320, height: 200, label: "Fig 1" })
    .select("id")
    .single();
  if (figure.error) throw figure.error;

  const pdf = await renderToBuffer(
    h(Document, null, h(Page, { size: "LETTER", style: { padding: 56 } }, h(Text, null, TITLE))),
  );
  const pdfPath = `${userId}/${paperId}/${crypto.randomUUID()}.pdf`;
  const upload = await admin.storage.from("pdfs").upload(pdfPath, pdf, { contentType: "application/pdf" });
  if (upload.error) throw upload.error;
  const attach = await admin
    .from("papers")
    .update({
      cover_figure_id: figure.data.id,
      pdf_path: pdfPath,
      pdf_filename: "paper.pdf",
      pdf_size_bytes: pdf.length,
      pdf_page_count: 1,
      pdf_added_at: new Date().toISOString(),
      pdf_source: "upload",
      pdf_text_status: "ready",
    })
    .eq("id", paperId);
  if (attach.error) throw attach.error;

  const children = await Promise.all([
    admin.from("notes").insert({
      owner_id: userId,
      paper_id: paperId,
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Receptors." }] }] },
      plain_text: "Receptors.",
    }),
    admin.from("highlights").insert({ owner_id: userId, paper_id: paperId, page: 1, quote: "mitophagy" }),
  ]);
  for (const child of children) if (child.error) throw child.error;

  const topic = await admin.from("tag_types").select("id").eq("owner_id", userId).eq("name", "Topic").single();
  if (topic.error) throw topic.error;
  const tag = await admin
    .from("tags")
    .insert({ owner_id: userId, type_id: topic.data.id, name: "Mitophagy" })
    .select("id")
    .single();
  if (tag.error) throw tag.error;
  tagId = tag.data.id;
  const link = await admin.from("paper_tags").insert({ owner_id: userId, paper_id: paperId, tag_id: tagId });
  if (link.error) throw link.error;

  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/library**");
});

test.afterAll(async () => {
  await page?.close();
  if (!userId) return;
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

const editDialog = () => page.getByRole("dialog", { name: "Edit details" });

/**
 * The entry page's PDF preview has loaded. Its viewer stylesheet used to make React hide the whole
 * page for a moment (moving the focus out of an open dialog); PdfCanvas now keeps that wait in its
 * own Suspense boundary. Waiting for the preview still keeps these tests independent of its timing.
 */
const pdfPreviewReady = () =>
  expect(page.getByRole("complementary", { name: "Original paper" })).toContainText("1 / 1");

async function openFromMenu(item: RegExp) {
  await page.getByRole("region", { name: "Paper details" }).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("edit details: title and DOI, prefilled, saved and shown on the page", async () => {
  await page.goto(`/papers/${paperId}`);
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await pdfPreviewReady();
  await openFromMenu(/Edit details/);

  const dialog = editDialog();
  await expect(dialog).toBeVisible();
  const title = dialog.getByLabel("Title", { exact: true });
  await expect(title).toHaveValue(TITLE);
  await expect(title).toBeFocused();
  await expect(dialog.getByLabel("Journal", { exact: true })).toHaveValue("Cell");

  // Mistakes show under their field before anything is sent.
  await dialog.getByLabel("Published", { exact: true }).fill("2023-02-30");
  await dialog.getByRole("button", { name: "Save details" }).click();
  await expect(dialog.getByText("That date doesn’t exist.")).toBeVisible();
  await expect(dialog.getByLabel("Published", { exact: true })).toBeFocused();
  await dialog.getByLabel("Published", { exact: true }).fill("2023-06");

  await title.fill(NEW_TITLE);
  await dialog.getByLabel("DOI", { exact: true }).fill(`https://doi.org/${NEW_DOI.toUpperCase()}`);
  await dialog.getByRole("button", { name: "Save details" }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText("Details saved", { exact: true })).toBeVisible();
  const header = page.getByRole("region", { name: "Paper details" });
  await expect(header.getByRole("heading", { level: 1, name: NEW_TITLE })).toBeVisible();
  await expect(header.getByRole("link", { name: NEW_DOI })).toHaveAttribute("href", `https://doi.org/${NEW_DOI}`);
  await expect(header.getByText("Jun 2023")).toBeVisible();

  const { data } = await admin
    .from("papers")
    .select("title, doi, published_on, published_precision, journal, source_url, authors")
    .eq("id", paperId)
    .single();
  expect(data).toEqual({
    title: NEW_TITLE,
    doi: NEW_DOI,
    published_on: "2023-06-01",
    published_precision: "month",
    journal: "Cell",
    // The doi.org link filled in from the old DOI follows the new one.
    source_url: `https://doi.org/${NEW_DOI}`,
    // Untouched authors are saved as they were, not re-read from their lines.
    authors: [
      { literal: "Mitophagy Atlas Consortium", given: null, family: null },
      { family: "Lee", given: "Jae-min", literal: null },
      { given: "Ngozi", family: null, literal: null },
    ],
  });
});

test("edit details: another paper's DOI is refused, naming that paper", async () => {
  await openFromMenu(/Edit details/);
  const dialog = editDialog();
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue(NEW_TITLE);
  await dialog.getByLabel("DOI", { exact: true }).fill(OTHER_DOI);
  await dialog.getByRole("button", { name: "Save details" }).click();

  await expect(dialog.getByText(`This DOI is already in your library: “${OTHER_TITLE}”.`)).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("DOI", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  const { data } = await admin.from("papers").select("doi").eq("id", paperId).single();
  expect(data?.doi).toBe(NEW_DOI);
});

test("delete paper: confirmation, then the rows, files and local drafts are gone", async () => {
  // Leftovers on this device that deleting should clear.
  await page.evaluate(
    (keys) => keys.forEach((k) => window.localStorage.setItem(k, JSON.stringify({ at: Date.now() }))),
    LOCAL_KEYS(paperId),
  );
  expect(await folderFiles("figures", paperId)).toHaveLength(1);
  expect(await folderFiles("pdfs", paperId)).toHaveLength(1);

  // Reach the entry from the Library in the app, so both are kept for Back/Forward.
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.waitForURL("**/library**");
  await page.getByRole("list", { name: "Papers" }).getByText(NEW_TITLE).click();
  await page
    .getByRole("complementary", { name: "Selected paper" })
    .getByRole("link", { name: "Open full entry" })
    .first()
    .click();
  await page.waitForURL(`**/papers/${paperId}`);
  await pdfPreviewReady();

  await openFromMenu(/Delete paper/);
  const dialog = page.getByRole("dialog", { name: "Delete this paper?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`“${NEW_TITLE}”`)).toBeVisible();
  const goes = dialog.getByRole("list", { name: "Also deleted" });
  await expect(goes.getByRole("listitem")).toHaveText([
    "Your notes and their version history",
    "1 highlight",
    "1 figure, including the cover image",
    "The attached PDF",
  ]);
  await expect(dialog.getByText("This can’t be undone.")).toBeVisible();
  // Cancel has the focus: Enter never deletes.
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();

  await dialog.getByRole("button", { name: "Delete paper" }).click();
  // The toast shows as the Library starts loading (it lasts 5 s; the dev server can be slower).
  await expect(page.getByText(`Deleted “${NEW_TITLE}”`, { exact: true })).toBeVisible();
  await page.waitForURL(/\/library(\?.*)?$/);
  const papers = page.getByRole("list", { name: "Papers" });
  await expect(papers.getByText(OTHER_TITLE)).toBeVisible();
  await expect(papers.getByText(NEW_TITLE)).toHaveCount(0);

  for (const table of ["papers", "notes", "figures", "highlights", "paper_tags"]) {
    const column = table === "papers" ? "id" : "paper_id";
    const { data, error } = await admin.from(table).select(column).eq(column, paperId);
    expect(error).toBeNull();
    expect({ table, rows: data }).toEqual({ table, rows: [] });
  }
  // The tag stays for other papers.
  expect((await admin.from("tags").select("id").eq("id", tagId)).data).toEqual([{ id: tagId }]);
  expect(await folderFiles("figures", paperId)).toEqual([]);
  expect(await folderFiles("pdfs", paperId)).toEqual([]);

  const left = await page.evaluate(
    (keys) => keys.filter((k) => window.localStorage.getItem(k) !== null),
    LOCAL_KEYS(paperId),
  );
  expect(left).toEqual([]);

  // Back/Forward don't bring the paper back from pages kept in memory.
  await page.goBack();
  await expect(page).toHaveURL(/\/library\?paper=/);
  await expect(papers.getByText(OTHER_TITLE)).toBeVisible();
  await expect(papers.getByText(NEW_TITLE)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/papers/${paperId}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Paper not found" })).toBeVisible();
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.waitForURL(/\/library(\?.*)?$/);
});

test("library panel: edit details opens prefilled, and delete removes the paper", async () => {
  const panel = page.getByRole("complementary", { name: "Selected paper" });
  await page.getByRole("list", { name: "Papers" }).getByText(OTHER_TITLE).click();
  await expect(panel.getByRole("heading", { name: OTHER_TITLE })).toBeVisible();

  await panel.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /Edit details/ }).click();
  await expect(editDialog().getByLabel("DOI", { exact: true })).toHaveValue(OTHER_DOI);
  await editDialog().getByRole("button", { name: "Cancel" }).click();
  await expect(editDialog()).toBeHidden();

  const more = panel.getByRole("button", { name: "More actions" });
  const dialog = page.getByRole("dialog", { name: "Delete this paper?" });
  // A failed delete says so and keeps the dialog open; the next opening starts without the error.
  await page.route(/\/library/, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await more.click();
  await page.getByRole("menuitem", { name: /Delete paper/ }).click();
  await dialog.getByRole("button", { name: "Delete paper" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/connection to the server was lost/);
  await page.unroute(/\/library/);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole("menuitem", { name: /Delete paper/ }).click();
  await expect(dialog.getByText("It has no notes, highlights, figures or PDF.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Delete paper" }).click();

  await expect(page.getByText(`Deleted “${OTHER_TITLE}”`, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/library/);
  expect((await admin.from("papers").select("id").eq("id", otherId)).data).toEqual([]);
  // The panel moves on to the next paper, and the focus to its "…" button.
  await expect(panel.getByRole("heading", { name: SPARE_TITLE })).toBeVisible();
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole("menuitem", { name: /Delete paper/ }).click();
  await dialog.getByRole("button", { name: "Delete paper" }).click();
  await expect(page.getByText(`Deleted “${SPARE_TITLE}”`, { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Papers" })).toHaveCount(0);
});

test("add paper still uses the same details fields and validation", async () => {
  await page.getByRole("button", { name: "Add your first paper" }).click();
  const dialog = page.getByRole("dialog", { name: "Add paper" });
  await dialog.getByLabel("Title", { exact: true }).fill(TITLE);
  await dialog.getByLabel("Published", { exact: true }).fill("2024-05");
  await dialog.getByLabel("DOI", { exact: true }).fill("not a doi");
  await dialog.getByRole("button", { name: "Add paper" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a DOI like 10.1016/j.cell.2023.04.112.");

  await dialog.getByLabel("DOI", { exact: true }).fill(`doi:10.5555/E2E.ADDED.${run}`);
  await dialog.getByRole("button", { name: "Add paper" }).click();
  await page.waitForURL("**/papers/**");
  const header = page.getByRole("region", { name: "Paper details" });
  await expect(header.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expect(header.getByText("May 2024")).toBeVisible();
  const { data } = await admin.from("papers").select("doi, source_url").eq("owner_id", userId!).single();
  expect(data).toEqual({
    doi: `10.5555/e2e.added.${run}`,
    source_url: `https://doi.org/10.5555/e2e.added.${run}`,
  });
});
