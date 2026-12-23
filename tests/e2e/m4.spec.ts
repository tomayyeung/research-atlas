import { createElement as h } from "react";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { expect, test, type Page as PwPage } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import sharp from "sharp";

config({ path: ".env.local", quiet: true });

/**
 * M4 Figures, end to end, as a fresh account (deleted afterwards, with its files): upload a figure
 * from the Figures page, edit its interpretation, make it the cover, link it to a finding (which
 * rewrites the notes), capture a region of the PDF as a new figure, and insert that figure into
 * the notes from the Figures page.
 */
test.describe.configure({ mode: "serial", timeout: 60_000 });

const PASSWORD = "e2e-password-123";
const TITLE = "Figures end-to-end: mitochondrial import";
const FINDING_NODE = "fnd_e2e_m4";

let admin: SupabaseClient;
let userId: string | null = null;
let paperId: string;
let findingId: string;
let uploadedId: string;
let capturedId: string;
let page: PwPage;

/** A one-page PDF with a heading and a coloured box standing in for a figure. */
async function makePdf(): Promise<Buffer> {
  return renderToBuffer(
    h(
      Document,
      null,
      h(
        Page,
        { size: "LETTER", style: { padding: 56 } },
        h(Text, { style: { fontSize: 20, marginBottom: 16 } }, TITLE),
        h(Text, { style: { fontSize: 11 } }, "Figure 1. Import of the reporter into mitochondria."),
        h(View, { style: { marginTop: 24, width: 360, height: 220, backgroundColor: "#0b6b61" } }),
      ),
    ),
  );
}

const panel = () => page.getByRole("complementary", { name: "Selected figure" });
const tile = (label: string) =>
  page.getByRole("list", { name: /Figures/ }).getByRole("button", { name: new RegExp(label) });

test.beforeAll(async ({ browser }) => {
  admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const email = `e2e-m4-${Date.now().toString(36)}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;

  const paper = await admin
    .from("papers")
    .insert({ owner_id: userId, title: TITLE, journal: "Cell" })
    .select("id")
    .single();
  if (paper.error) throw paper.error;
  paperId = paper.data.id;

  // The PDF goes straight into storage; capture only needs the file, not its extracted text.
  const pdf = await makePdf();
  const pdfPath = `${userId}/${paperId}/paper.pdf`;
  const upload = await admin.storage.from("pdfs").upload(pdfPath, pdf, { contentType: "application/pdf" });
  if (upload.error) throw upload.error;
  const attach = await admin
    .from("papers")
    .update({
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

  // Notes with one Key findings entry (the findings row mirrors it, as save_note would).
  const notes = await admin.from("notes").insert({
    owner_id: userId,
    paper_id: paperId,
    doc: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { id: "sec_e2e_findings", level: 2, auto: null },
          content: [{ type: "text", text: "Key findings" }],
        },
        {
          type: "finding",
          attrs: { id: FINDING_NODE, label: "F1", title: "Import needs the membrane potential", figureIds: [] },
          content: [{ type: "text", text: "CCCP blocks import." }],
        },
        {
          type: "heading",
          attrs: { id: "sec_e2e_figures", level: 2, auto: null },
          content: [{ type: "text", text: "Figures & images" }],
        },
        { type: "paragraph" },
      ],
    },
    plain_text: "Key findings CCCP blocks import.",
  });
  if (notes.error) throw notes.error;
  const finding = await admin
    .from("findings")
    .insert({
      owner_id: userId,
      paper_id: paperId,
      label: "F1",
      title: "Import needs the membrane potential",
      summary: "CCCP blocks import.",
      position: 0,
      node_id: FINDING_NODE,
    })
    .select("id")
    .single();
  if (finding.error) throw finding.error;
  findingId = finding.data.id;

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

test("upload a figure from the Figures page", async () => {
  await page.goto("/figures");
  await expect(page.getByText("No figures yet").first()).toBeVisible();
  await page.getByRole("button", { name: "Upload figure" }).first().click();

  const dialog = page.getByRole("dialog", { name: "Upload figure" });
  await dialog.getByRole("button", { name: /^Paper:/ }).click();
  await page.getByRole("button", { name: new RegExp(TITLE) }).click();
  const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: "#3a424b" } })
    .png()
    .toBuffer();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "fig.png", mimeType: "image/png", buffer: png });
  await dialog.getByLabel("Label").fill("Fig 7Q");
  await dialog.getByLabel("Title").fill("Reporter import time course");
  await dialog.getByRole("button", { name: /Figure type/ }).click();
  await page.getByRole("menuitemradio", { name: "Gel" }).click();
  await dialog.getByRole("button", { name: "Upload figure" }).click();

  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(tile("Fig 7Q")).toBeVisible();
  await expect(panel().getByText("Fig 7Q — Reporter import time course")).toBeVisible();

  const row = await admin
    .from("figures")
    .select("id, title, source, figure_types ( name )")
    .eq("paper_id", paperId)
    .eq("label", "Fig 7Q")
    .single();
  expect(row.data).toMatchObject({
    title: "Reporter import time course",
    source: "main",
    figure_types: { name: "Gel" },
  });
  uploadedId = row.data!.id;
});

test("detail panel: interpretation, cover and the linked finding (written into the notes)", async () => {
  await panel()
    .getByRole("button", { name: "Add what this figure means to you" })
    .or(panel().getByRole("button", { name: "Add", exact: true }))
    .first()
    .click();
  await panel().getByRole("textbox", { name: "My interpretation" }).fill("Import stalls without potential.");
  await panel().getByRole("button", { name: "Save" }).click();
  await expect(panel().getByText("Import stalls without potential.")).toBeVisible();

  const cover = panel().getByRole("button", { name: /Cover image for this paper/ });
  await cover.click();
  await expect(cover).toHaveAttribute("aria-pressed", "true");
  await expect(tile("Fig 7Q").getByText("Cover", { exact: true })).toBeVisible();

  await panel()
    .getByRole("button", { name: /Linked finding: None/ })
    .click();
  await page.getByRole("menuitemradio", { name: /F1/ }).click();
  await expect(panel().getByRole("link", { name: "Key findings · F1" })).toBeVisible({ timeout: 15_000 });
  await expect(panel().getByRole("link", { name: "Open in notes" })).toHaveAttribute(
    "href",
    `/papers/${paperId}/edit?block=${FINDING_NODE}`,
  );

  const figure = await admin.from("figures").select("interpretation, finding_id").eq("id", uploadedId).single();
  expect(figure.data).toEqual({ interpretation: "Import stalls without potential.", finding_id: findingId });
  const paper = await admin.from("papers").select("cover_figure_id").eq("id", paperId).single();
  expect(paper.data?.cover_figure_id).toBe(uploadedId);
  const note = await admin.from("notes").select("doc").eq("paper_id", paperId).single();
  const findingNode = (
    note.data!.doc as { content: { type: string; attrs?: { figureIds?: string[] } }[] }
  ).content.find((n) => n.type === "finding");
  expect(findingNode?.attrs?.figureIds).toEqual([uploadedId]);
});

test("capture a figure from the PDF", async () => {
  await page.getByRole("button", { name: "Capture from PDF" }).click();
  await page
    .getByRole("dialog", { name: "Capture from PDF" })
    .getByRole("button", { name: new RegExp(TITLE) })
    .click();
  await page.waitForURL(`**/papers/${paperId}/pdf?**tool=capture**`);

  const pdfPage = page.locator('.page[data-page-number="1"]');
  await expect(pdfPage.locator("canvas").first()).toBeVisible({ timeout: 20_000 });
  const box = (await pdfPage.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, { steps: 4 });
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.45, { steps: 4 });
  await page.mouse.up();

  const form = page.getByRole("dialog", { name: "Capture figure" });
  await expect(form).toBeVisible();
  await form.getByLabel("Label").fill("Fig 8C");
  await form.getByRole("button", { name: "Save figure" }).click();
  await expect(page.getByText("Fig 8C saved to Figures").first()).toBeVisible({ timeout: 20_000 });

  const row = await admin
    .from("figures")
    .select("id, source_page, capture_rect, width")
    .eq("paper_id", paperId)
    .eq("label", "Fig 8C")
    .single();
  expect(row.data?.source_page).toBe(1);
  const rect = row.data?.capture_rect as { x: number; y: number; width: number; height: number };
  expect(rect.x).toBeCloseTo(0.1, 1);
  expect(rect.width).toBeCloseTo(0.6, 1);
  expect(row.data?.width).toBeGreaterThanOrEqual(1000);
  capturedId = row.data!.id;

  await page.getByRole("button", { name: "Back to Figures" }).click();
  await page.waitForURL("**/figures**");
  await expect(tile("Fig 8C")).toBeVisible();
});

test("Insert into notes from the Figures page adds the figure to the notes", async () => {
  await tile("Fig 8C").click();
  await expect(panel().getByText("Not used in the notes yet")).toBeVisible();
  await panel().getByRole("button", { name: "Insert into notes" }).click();
  await page.waitForURL(`**/papers/${paperId}/edit`);
  await expect(page.locator(`.ProseMirror [data-figure-id="${capturedId}"]`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Inserted Fig 8C").first()).toBeVisible();
  // Done saves the notes; the figure block is in the stored doc.
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForURL(`**/papers/${paperId}`);
  const note = await admin.from("notes").select("doc").eq("paper_id", paperId).single();
  expect(JSON.stringify(note.data?.doc)).toContain(capturedId);
});
