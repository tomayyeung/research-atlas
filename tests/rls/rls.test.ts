/**
 * Row Level Security and ownership tests (brief §8, §10). Run against the local Supabase stack:
 *
 *   supabase start && pnpm test:rls
 *
 * Creates two throwaway users (A and B) plus an anonymous client, and checks that B and anon
 * can't read or change anything of A's, including Storage objects and search results.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/db/database.types";
import { doc, finding, h2, p } from "@/lib/notes/builders";
import { deriveNotes } from "@/lib/notes/derive";
import type { NotesDoc } from "@/lib/notes/schema";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const secret = process.env.SUPABASE_SECRET_KEY!;

type Client = SupabaseClient<Database>;
const options = { auth: { persistSession: false, autoRefreshToken: false } };

const admin: Client = createClient<Database>(url, secret, options);
const anon: Client = createClient<Database>(url, publishable, options);

const run = Date.now().toString(36);
const password = "rls-test-password-123";
const users: { id: string; client: Client }[] = [];

type User = { id: string; client: Client; topicId: string };

async function makeUser(label: string): Promise<User> {
  const email = `rls-${label}-${run}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("no user");
  const client = createClient<Database>(url, publishable, options);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  // The sign-up trigger gives every account a "Topic" tag type.
  const topic = await client.from("tag_types").select("id").eq("name", "Topic").single();
  if (topic.error) throw topic.error;
  const user = { id: data.user.id, client, topicId: topic.data.id };
  users.push(user);
  return user;
}

let A: User;
let B: User;
let paperId: string;
let tagId: string;
let noteId: string;
let shareToken: string;
const objectPath = () => `${A.id}/${paperId}/secret.png`;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

beforeAll(async () => {
  A = await makeUser("a");
  B = await makeUser("b");

  const paper = await A.client
    .from("papers")
    .insert({ title: "A's private paper about xyzzymitophagy", doi: `10.9999/rls.${run}` })
    .select("id")
    .single();
  if (paper.error) throw paper.error;
  paperId = paper.data.id;

  const tag = await A.client.from("tags").insert({ name: "Secret tag", type_id: A.topicId }).select("id").single();
  if (tag.error) throw tag.error;
  tagId = tag.data.id;
  await A.client.from("paper_tags").insert({ paper_id: paperId, tag_id: tagId });

  const note = await A.client
    .from("notes")
    .insert({ paper_id: paperId, doc: { type: "doc", content: [] }, plain_text: "confidential xyzzymitophagy notes" })
    .select("id")
    .single();
  if (note.error) throw note.error;
  noteId = note.data.id;

  await A.client.from("highlights").insert({ paper_id: paperId, page: 1, quote: "secret quote" });
  await A.client.from("comments").insert({ paper_id: paperId, anchor_node_id: "c1", body: "private comment" });
  const share = await A.client.from("share_links").insert({ paper_id: paperId }).select("token").single();
  if (share.error) throw share.error;
  shareToken = share.data.token;

  const upload = await A.client.storage.from("figures").upload(objectPath(), PNG, { contentType: "image/png" });
  if (upload.error) throw upload.error;
});

afterAll(async () => {
  for (const user of [...users]) {
    const files = await admin.storage.from("figures").list(`${user.id}/${paperId}`);
    const paths = (files.data ?? []).map((f) => `${user.id}/${paperId}/${f.name}`);
    if (paths.length) await admin.storage.from("figures").remove(paths);
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`Couldn't delete test user ${user.id}: ${error.message}`);
  }
});

describe("ownership: owner can use their own data", () => {
  it("A reads their paper, note, tags and profile", async () => {
    expect((await A.client.from("papers").select("id").eq("id", paperId)).data).toHaveLength(1);
    expect((await A.client.from("notes").select("id").eq("id", noteId)).data).toHaveLength(1);
    expect((await A.client.from("paper_tags").select("tag_id").eq("paper_id", paperId)).data).toHaveLength(1);
    expect((await A.client.from("profiles").select("id").eq("id", A.id)).data).toHaveLength(1);
  });

  it("A can download their own file", async () => {
    const { data, error } = await A.client.storage.from("figures").download(objectPath());
    expect(error).toBeNull();
    expect(data).not.toBeNull();
  });
});

describe("another user (B) cannot read A's data", () => {
  const tables = [
    "papers",
    "notes",
    "highlights",
    "comments",
    "share_links",
    "tags",
    "paper_tags",
    "findings",
    "figures",
    "note_versions",
  ] as const;

  it.each(tables)("B sees no rows in %s", async (table) => {
    const { data, error } = await B.client.from(table).select("*");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("B sees only their own tag types", async () => {
    const { data, error } = await B.client.from("tag_types").select("id, owner_id");
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((t) => t.owner_id === B.id)).toBe(true);
  });

  it("B cannot read A's profile", async () => {
    expect((await B.client.from("profiles").select("*").eq("id", A.id)).data).toEqual([]);
  });

  it("B's search does not return A's papers", async () => {
    const { data, error } = await B.client.rpc("search_papers", { q: "xyzzymitophagy" });
    expect(error).toBeNull();
    expect(data).toEqual([]);
    // Sanity check: the same search finds it for A (via title and notes).
    expect((await A.client.rpc("search_papers", { q: "xyzzymitophagy" })).data?.map((r) => r.paper_id)).toEqual([
      paperId,
    ]);
  });

  it("B cannot download A's file or list A's folder", async () => {
    const { data, error } = await B.client.storage.from("figures").download(objectPath());
    expect(data).toBeNull();
    expect(error).not.toBeNull();
    const list = await B.client.storage.from("figures").list(`${A.id}/${paperId}`);
    expect(list.data ?? []).toEqual([]);
  });

  it("B cannot create a signed URL for A's file", async () => {
    const { data } = await B.client.storage.from("figures").createSignedUrl(objectPath(), 60);
    expect(data?.signedUrl ?? null).toBeNull();
  });
});

describe("another user (B) cannot change A's data", () => {
  it("updates and deletes affect nothing", async () => {
    const update = await B.client
      .from("papers")
      .update({ title: "hijacked", status: "complete" }, { count: "exact" })
      .eq("id", paperId);
    expect(update.count).toBe(0);
    const del = await B.client.from("papers").delete({ count: "exact" }).eq("id", paperId);
    expect(del.count).toBe(0);
    const { data } = await A.client.from("papers").select("title, status").eq("id", paperId).single();
    expect(data).toEqual({ title: "A's private paper about xyzzymitophagy", status: "draft" });
  });

  it("B cannot insert rows owned by A", async () => {
    const { error } = await B.client.from("papers").insert({ title: "spoofed", owner_id: A.id });
    expect(error).not.toBeNull();
  });

  it("B cannot attach notes, highlights or share links to A's paper", async () => {
    const note = await B.client.from("notes").insert({ paper_id: paperId, doc: { type: "doc", content: [] } });
    expect(note.error).not.toBeNull();
    const highlight = await B.client.from("highlights").insert({ paper_id: paperId, page: 1, quote: "x" });
    expect(highlight.error).not.toBeNull();
    const share = await B.client.from("share_links").insert({ paper_id: paperId });
    expect(share.error).not.toBeNull();
  });

  it("B cannot link A's tag to B's paper, or B's tag to A's paper", async () => {
    const own = await B.client.from("papers").insert({ title: "B's paper" }).select("id").single();
    const ownTag = await B.client.from("tags").insert({ name: "B tag", type_id: B.topicId }).select("id").single();
    expect(own.error).toBeNull();
    expect(ownTag.error).toBeNull();

    const foreignTag = await B.client.from("paper_tags").insert({ paper_id: own.data!.id, tag_id: tagId });
    expect(foreignTag.error).not.toBeNull();
    const foreignPaper = await B.client.from("paper_tags").insert({ paper_id: paperId, tag_id: ownTag.data!.id });
    expect(foreignPaper.error).not.toBeNull();
  });

  it("B cannot point their paper's cover at A's figure", async () => {
    const figure = await A.client
      .from("figures")
      .insert({ paper_id: paperId, image_path: objectPath() })
      .select("id")
      .single();
    expect(figure.error).toBeNull();
    const own = await B.client.from("papers").insert({ title: "B's cover test" }).select("id").single();
    const { error } = await B.client.from("papers").update({ cover_figure_id: figure.data!.id }).eq("id", own.data!.id);
    expect(error).not.toBeNull();
  });

  it("B cannot upload into or delete from A's storage folder", async () => {
    const up = await B.client.storage
      .from("figures")
      .upload(`${A.id}/${paperId}/evil.png`, PNG, { contentType: "image/png" });
    expect(up.error).not.toBeNull();
    await B.client.storage.from("figures").remove([objectPath()]);
    const still = await A.client.storage.from("figures").download(objectPath());
    expect(still.error).toBeNull();
  });
});

describe("anonymous visitors", () => {
  const tables = [
    "papers",
    "notes",
    "highlights",
    "comments",
    "share_links",
    "tags",
    "tag_types",
    "profiles",
    "figures",
  ] as const;

  it.each(tables)("anon cannot read %s", async (table) => {
    const { data } = await anon.from(table).select("*");
    expect(data ?? []).toEqual([]);
  });

  it("anon cannot look up a share token directly", async () => {
    const { data } = await anon.from("share_links").select("paper_id").eq("token", shareToken);
    expect(data ?? []).toEqual([]);
  });

  it("anon cannot run search", async () => {
    const { data, error } = await anon.rpc("search_papers", { q: "xyzzymitophagy" });
    expect(error).not.toBeNull();
    expect(data ?? []).toEqual([]);
  });

  it("anon cannot download files", async () => {
    const { data, error } = await anon.storage.from("figures").download(objectPath());
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it("anon cannot write", async () => {
    const { error } = await anon.from("papers").insert({ title: "anon" });
    expect(error).not.toBeNull();
  });
});

describe("database rules", () => {
  it("share tokens are long random strings", () => {
    expect(shareToken).toMatch(/^[0-9a-f]{48}$/);
  });

  it("status is manual: adding notes or tags never changes it", async () => {
    const { data } = await A.client.from("papers").select("status").eq("id", paperId).single();
    expect(data?.status).toBe("draft");
  });

  it("flag toggles don't bump modified_at, but status changes do", async () => {
    const before = (await A.client.from("papers").select("modified_at").eq("id", paperId).single()).data!.modified_at;
    await new Promise((r) => setTimeout(r, 20));
    await A.client.from("papers").update({ starred: true }).eq("id", paperId);
    const afterFlag = (await A.client.from("papers").select("modified_at").eq("id", paperId).single()).data!
      .modified_at;
    expect(afterFlag).toBe(before);

    await A.client.from("papers").update({ status: "in_progress" }).eq("id", paperId);
    const afterStatus = (await A.client.from("papers").select("modified_at").eq("id", paperId).single()).data!
      .modified_at;
    expect(new Date(afterStatus).getTime()).toBeGreaterThan(new Date(before).getTime());
  });

  it("duplicate DOIs are rejected per user, case-insensitively", async () => {
    const { error } = await A.client.from("papers").insert({ title: "dup", doi: `10.9999/RLS.${run}`.toUpperCase() });
    expect(error?.code).toBe("23505");
    // …but another user may have the same paper.
    const other = await B.client
      .from("papers")
      .insert({ title: "same paper, other library", doi: `10.9999/rls.${run}` });
    expect(other.error).toBeNull();
  });

  it("deleting an account removes all of its data", async () => {
    const C = await makeUser("c");
    const paper = await C.client.from("papers").insert({ title: "C's paper" }).select("id").single();
    const id = paper.data!.id;
    const fig = await C.client
      .from("figures")
      .insert({ paper_id: id, image_path: `${C.id}/${id}/x.png` })
      .select("id")
      .single();
    await C.client.from("papers").update({ cover_figure_id: fig.data!.id }).eq("id", id);
    await C.client.from("notes").insert({ paper_id: id, doc: { type: "doc", content: [] } });
    await C.client.from("highlights").insert({ paper_id: id, page: 1, quote: "q" });
    const tag = await C.client.from("tags").insert({ name: "t", type_id: C.topicId }).select("id").single();
    await C.client.from("paper_tags").insert({ paper_id: id, tag_id: tag.data!.id });

    const { error } = await admin.auth.admin.deleteUser(C.id);
    expect(error).toBeNull();
    users.splice(users.indexOf(C), 1);
    expect((await admin.from("papers").select("id").eq("owner_id", C.id)).data).toEqual([]);
    expect((await admin.from("notes").select("id").eq("owner_id", C.id)).data).toEqual([]);
    expect((await admin.from("tag_types").select("id").eq("owner_id", C.id)).data).toEqual([]);
  });

  it("deleting a paper cascades to its notes, tags and highlights", async () => {
    const tmp = await A.client.from("papers").insert({ title: "to delete" }).select("id").single();
    const id = tmp.data!.id;
    await A.client.from("notes").insert({ paper_id: id, doc: { type: "doc", content: [] } });
    await A.client.from("highlights").insert({ paper_id: id, page: 2, quote: "q" });
    await A.client.from("paper_tags").insert({ paper_id: id, tag_id: tagId });

    const del = await A.client.from("papers").delete({ count: "exact" }).eq("id", id);
    expect(del.error).toBeNull();
    expect(del.count).toBe(1);
    expect((await A.client.from("notes").select("id").eq("paper_id", id)).data).toEqual([]);
    expect((await A.client.from("highlights").select("id").eq("paper_id", id)).data).toEqual([]);
  });

  it("deleting a paper (as deletePaper does) removes every child row, cover included, but keeps tags", async () => {
    const tmp = await A.client.from("papers").insert({ title: "to delete: everything" }).select("id").single();
    const id = tmp.data!.id;
    const note = await A.client.from("notes").insert({ paper_id: id }).select("id").single();
    const noteRowId = note.data!.id;
    // Versions are written by save_note; insert one directly.
    expect((await admin.from("note_versions").insert({ owner_id: A.id, note_id: noteRowId, doc: doc() })).error).toBe(
      null,
    );
    const found = await A.client
      .from("findings")
      .insert({ paper_id: id, label: "F1", node_id: "fnd_delete_all" })
      .select("id")
      .single();
    const fig = await A.client
      .from("figures")
      .insert({ paper_id: id, image_path: `${A.id}/${id}/cover.png`, finding_id: found.data!.id })
      .select("id")
      .single();
    expect((await A.client.from("papers").update({ cover_figure_id: fig.data!.id }).eq("id", id)).error).toBeNull();
    const children = await Promise.all([
      A.client.from("highlights").insert({ paper_id: id, page: 1, quote: "q" }),
      A.client.from("paper_pages").insert({ paper_id: id, page: 1, text: "page text" }),
      A.client.from("paper_tags").insert({ paper_id: id, tag_id: tagId }),
      A.client.from("comments").insert({ paper_id: id, anchor_node_id: "c1", body: "to self" }),
      A.client.from("share_links").insert({ paper_id: id }),
    ]);
    expect(children.map((r) => r.error)).toEqual([null, null, null, null, null]);

    const del = await A.client.from("papers").delete({ count: "exact" }).eq("id", id);
    expect(del.error).toBeNull();
    expect(del.count).toBe(1);

    const byPaper = [
      "notes",
      "findings",
      "figures",
      "highlights",
      "paper_pages",
      "paper_tags",
      "comments",
      "share_links",
    ] as const;
    for (const table of byPaper) {
      const { data, error } = await admin.from(table).select("paper_id").eq("paper_id", id);
      expect(error).toBeNull();
      expect({ table, rows: data }).toEqual({ table, rows: [] });
    }
    expect((await admin.from("note_versions").select("id").eq("note_id", noteRowId)).data).toEqual([]);
    // The tag itself stays for the user's other papers.
    expect((await admin.from("tags").select("id").eq("id", tagId)).data).toEqual([{ id: tagId }]);
  });

  it("B can't change A's bibliographic details or delete A's paper and its children", async () => {
    const before = await admin.from("papers").select("*").eq("id", paperId).single();
    const update = await B.client
      .from("papers")
      .update(
        {
          title: "hijacked",
          authors: [{ family: "Mallory" }],
          journal: "Evil Journal",
          volume: "1",
          issue: "2",
          pages: "3-4",
          published_on: "2001-01-01",
          published_precision: "year",
          doi: "10.6666/hijacked",
          pmid: "666",
          arxiv_id: "2401.66666",
          source_url: "https://evil.example/",
        },
        { count: "exact" },
      )
      .eq("id", paperId);
    expect(update.count).toBe(0);
    const del = await B.client.from("papers").delete({ count: "exact" }).eq("id", paperId);
    expect(del.count).toBe(0);

    const after = await admin.from("papers").select("*").eq("id", paperId).single();
    expect(after.data).toEqual(before.data);
    expect((await admin.from("notes").select("id").eq("paper_id", paperId)).data).toHaveLength(1);
    expect((await admin.from("highlights").select("id").eq("paper_id", paperId)).data!.length).toBeGreaterThan(0);

    // Nor can B empty A's PDF folder (deletePaper removes files with the caller's session).
    const pdfPath = `${A.id}/${paperId}/${crypto.randomUUID()}.pdf`;
    const up = await A.client.storage
      .from("pdfs")
      .upload(pdfPath, Buffer.from("%PDF-1.4\n"), { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    expect((await B.client.storage.from("pdfs").list(`${A.id}/${paperId}`)).data ?? []).toEqual([]);
    await B.client.storage.from("pdfs").remove([pdfPath]);
    expect((await A.client.storage.from("pdfs").download(pdfPath)).error).toBeNull();
    await A.client.storage.from("pdfs").remove([pdfPath]);
  });
});

describe("tag types", () => {
  const typeNames = async (user: User) =>
    ((await user.client.from("tag_types").select("name").order("position")).data ?? []).map((t) => t.name);

  async function makeType(user: User, name: string) {
    const { data, error } = await user.client
      .from("tag_types")
      .insert({ name, color: "blue", position: 9 })
      .select("id")
      .single();
    if (error) throw error;
    return data.id;
  }

  async function makeTag(user: User, typeId: string, name: string, paperIds: string[] = []) {
    const { data, error } = await user.client.from("tags").insert({ name, type_id: typeId }).select("id").single();
    if (error) throw error;
    for (const paper_id of paperIds) {
      const link = await user.client.from("paper_tags").insert({ paper_id, tag_id: data.id });
      if (link.error) throw link.error;
    }
    return data.id;
  }

  it("a new account starts with just Topic", async () => {
    const D = await makeUser("d");
    const { data } = await D.client.from("tag_types").select("name, color, position");
    expect(data).toEqual([{ name: "Topic", color: "gray", position: 0 }]);
  });

  it("names are unique per user, ignoring case, but other users may reuse them", async () => {
    const dup = await A.client.from("tag_types").insert({ name: "topic" });
    expect(dup.error?.code).toBe("23505");
    // A and B both have "Topic" already.
    expect(await typeNames(B)).toContain("Topic");
  });

  it("names are trimmed and limited to 40 characters", async () => {
    expect((await A.client.from("tag_types").insert({ name: " Padded " })).error).not.toBeNull();
    expect((await A.client.from("tag_types").insert({ name: "x".repeat(41) })).error).not.toBeNull();
    expect((await A.client.from("tag_types").insert({ name: "" })).error).not.toBeNull();
  });

  it("B cannot rename, recolor or delete A's tag types", async () => {
    const update = await B.client
      .from("tag_types")
      .update({ name: "hijacked", color: "teal" }, { count: "exact" })
      .eq("id", A.topicId);
    expect(update.count).toBe(0);
    const del = await B.client.from("tag_types").delete({ count: "exact" }).eq("id", A.topicId);
    expect(del.count).toBe(0);
    const rpc = await B.client.rpc("delete_tag_type", { tag_type_id: A.topicId });
    expect(rpc.error?.code).toBe("P0002");
    const { data } = await A.client.from("tag_types").select("name, color").eq("id", A.topicId).single();
    expect(data).toEqual({ name: "Topic", color: "gray" });
  });

  it("B cannot create tags in A's tag type or spoof A as owner", async () => {
    const inA = await B.client.from("tags").insert({ name: "sneaky", type_id: A.topicId });
    expect(inA.error).not.toBeNull();
    const spoof = await B.client.from("tag_types").insert({ name: "Spoof", owner_id: A.id });
    expect(spoof.error).not.toBeNull();
  });

  it("B cannot move their tags into A's type, or A's tags into theirs", async () => {
    const bType = await makeType(B, `B type ${run}`);
    await makeTag(B, bType, "B's tag");
    const intoA = await B.client.rpc("delete_tag_type", { tag_type_id: bType, move_to: A.topicId });
    expect(intoA.error?.code).toBe("22023");
    expect(await typeNames(B)).toContain(`B type ${run}`);
    const fromA = await B.client.rpc("delete_tag_type", { tag_type_id: A.topicId, move_to: bType });
    expect(fromA.error?.code).toBe("P0002");
    expect((await A.client.from("tags").select("id").eq("id", tagId)).data).toHaveLength(1);
  });

  it("deleting a type can move its tags, merging same-named ones", async () => {
    const from = await makeType(A, "Move from");
    const to = await makeType(A, "Move to");
    const p1 = (await A.client.from("papers").insert({ title: "merge 1" }).select("id").single()).data!.id;
    const p2 = (await A.client.from("papers").insert({ title: "merge 2" }).select("id").single()).data!.id;
    await makeTag(A, from, "Dup", [p1, p2]);
    const only = await makeTag(A, from, "Only", [p1]);
    const target = await makeTag(A, to, "DUP", [p2]);

    const { error } = await A.client.rpc("delete_tag_type", { tag_type_id: from, move_to: to });
    expect(error).toBeNull();

    expect(await typeNames(A)).not.toContain("Move from");
    const moved = (await A.client.from("tags").select("id, name").eq("type_id", to).order("name")).data;
    expect(moved).toEqual([
      { id: target, name: "DUP" },
      { id: only, name: "Only" },
    ]);
    const tagsOf = async (paper: string) =>
      ((await A.client.from("paper_tags").select("tag_id").eq("paper_id", paper)).data ?? [])
        .map((r) => r.tag_id)
        .sort();
    expect(await tagsOf(p1)).toEqual([target, only].sort());
    expect(await tagsOf(p2)).toEqual([target]);
  });

  it("deleting a type without moving deletes its tags from every paper", async () => {
    const type = await makeType(A, "Doomed");
    const paper = (await A.client.from("papers").insert({ title: "doomed tags" }).select("id").single()).data!.id;
    const tag = await makeTag(A, type, "Gone", [paper]);

    const { error } = await A.client.rpc("delete_tag_type", { tag_type_id: type });
    expect(error).toBeNull();
    expect((await A.client.from("tags").select("id").eq("id", tag)).data).toEqual([]);
    expect((await A.client.from("paper_tags").select("tag_id").eq("paper_id", paper)).data).toEqual([]);
  });

  it("a type can't absorb itself, and the last type can't be deleted", async () => {
    const type = await makeType(A, "Self");
    const self = await A.client.rpc("delete_tag_type", { tag_type_id: type, move_to: type });
    expect(self.error?.code).toBe("22023");

    const E = await makeUser("e");
    const last = await E.client.rpc("delete_tag_type", { tag_type_id: E.topicId });
    expect(last.error?.code).toBe("P0001");
    expect(await typeNames(E)).toEqual(["Topic"]);
  });

  it("concurrent deletes can't remove the last type", async () => {
    const F = await makeUser("f");
    const other = await makeType(F, "Second");
    const results = await Promise.all([
      F.client.rpc("delete_tag_type", { tag_type_id: F.topicId }),
      F.client.rpc("delete_tag_type", { tag_type_id: other }),
    ]);
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    expect(results.find((r) => r.error)?.error?.code).toBe("P0001");
    expect(await typeNames(F)).toHaveLength(1);
  });

  it("ensure_tag finds a tag ignoring case, and treats wildcards literally", async () => {
    const type = await makeType(A, "Alleles");
    const existing = await makeTag(A, type, "CYP2D6*41");
    const same = await A.client.rpc("ensure_tag", { tag_type_id: type, tag_name: "cyp2d6*41" });
    expect(same.data).toBe(existing);

    for (const name of ["CYP2D6*1", "CYP2D6%1", "CYP2D6_41"]) {
      const created = await A.client.rpc("ensure_tag", { tag_type_id: type, tag_name: name });
      expect(created.error).toBeNull();
      expect(created.data).not.toBe(existing);
    }
    const names = ((await A.client.from("tags").select("name").eq("type_id", type)).data ?? []).map((t) => t.name);
    expect(names.sort()).toEqual(["CYP2D6%1", "CYP2D6*1", "CYP2D6*41", "CYP2D6_41"].sort());
  });

  it("ensure_tag can't create tags in another user's type", async () => {
    const { data, error } = await B.client.rpc("ensure_tag", { tag_type_id: A.topicId, tag_name: "sneaky" });
    expect(data).toBeNull();
    expect(error?.code).toBe("23503");
    const anonCall = await anon.rpc("ensure_tag", { tag_type_id: A.topicId, tag_name: "anon" });
    expect(anonCall.error).not.toBeNull();
  });

  it("anon cannot delete tag types", async () => {
    const { error } = await anon.rpc("delete_tag_type", { tag_type_id: A.topicId });
    expect(error).not.toBeNull();
    expect((await A.client.from("tag_types").select("id").eq("id", A.topicId)).data).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Notes editor (M2): save_note
// ---------------------------------------------------------------------------

type Snapshot = "auto" | "done" | "leave" | "restore";
type SnapshotPrevious = "before_restore" | "discard" | "overwritten";

/** save_note arguments for a doc, derived the same way as src/app/actions/notes.ts. */
function saveArgs(
  paper: string,
  notes: NotesDoc,
  expectedRevision: number,
  snapshot?: Snapshot,
  snapshotPrevious?: SnapshotPrevious,
) {
  const derived = deriveNotes(notes);
  return {
    p_paper_id: paper,
    p_doc: notes,
    p_expected_revision: expectedRevision,
    p_plain_text: derived.plainText,
    p_word_count: derived.wordCount,
    p_sections_filled: derived.sections,
    p_findings: derived.findings.map((f) => ({
      node_id: f.nodeId,
      label: f.label,
      title: f.title,
      summary: f.summary,
      position: f.position,
      figure_ids: f.figureIds,
    })),
    p_snapshot: snapshot,
    p_snapshot_previous: snapshotPrevious,
  };
}

async function save(
  user: User,
  paper: string,
  notes: NotesDoc,
  expectedRevision: number,
  snapshot?: Snapshot,
  snapshotPrevious?: SnapshotPrevious,
) {
  const { data, error } = await user.client.rpc(
    "save_note",
    saveArgs(paper, notes, expectedRevision, snapshot, snapshotPrevious),
  );
  return { row: data?.[0] ?? null, error };
}

async function newPaper(user: User, title: string) {
  const { data, error } = await user.client.from("papers").insert({ title }).select("id").single();
  if (error) throw error;
  return data.id;
}

async function noteOf(paper: string) {
  const { data, error } = await admin
    .from("notes")
    .select("id, doc, revision, word_count, plain_text, sections_filled")
    .eq("paper_id", paper)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function versionsOf(noteId: string) {
  const { data, error } = await admin
    .from("note_versions")
    .select("id, reason, doc, word_count, created_at")
    .eq("note_id", noteId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return data;
}

/** Pretend every version of a note was taken `minutes` earlier than it was. */
async function ageVersions(noteId: string, minutes: number) {
  const versions = await versionsOf(noteId);
  for (const v of versions) {
    const shifted = new Date(new Date(v.created_at).getTime() - minutes * 60_000).toISOString();
    const { error } = await admin.from("note_versions").update({ created_at: shifted }).eq("id", v.id);
    if (error) throw error;
  }
}

describe("notes editor: saving", () => {
  it("the first save creates the notes at revision 1 with derived fields; the next one keeps it as a version", async () => {
    const paper = await newPaper(A, "editor: first save");
    const notes = doc(h2("Methods"), p("Two words"));
    const { row, error } = await save(A, paper, notes, 0, "auto");
    expect(error).toBeNull();
    // The live notes row is the only copy for now: an autosave keeps the doc it replaces.
    expect(row).toMatchObject({ new_revision: 1, snapshot_taken: false });
    expect(new Date(row!.saved_at).getTime()).toBeGreaterThan(Date.now() - 60_000);

    const note = await noteOf(paper);
    expect(note).toMatchObject({ doc: notes, revision: 1, word_count: 3, plain_text: "Methods\nTwo words" });
    expect(note!.sections_filled).toEqual(deriveNotes(notes).sections);
    expect(await versionsOf(note!.id)).toEqual([]);

    const next = await save(A, paper, doc(h2("Methods"), p("Two words more")), 1, "auto");
    expect(next.row?.snapshot_taken).toBe(true);
    expect(await versionsOf(note!.id)).toMatchObject([{ reason: "auto", doc: notes, word_count: 3 }]);
  });

  it("notes created from the Create notes menu start at revision 0", async () => {
    const paper = await newPaper(A, "editor: created notes");
    const created = await A.client.from("notes").insert({ paper_id: paper }).select("revision").single();
    expect(created.data?.revision).toBe(0);
    const { row, error } = await save(A, paper, doc(p("edited")), 0, "auto");
    expect(error).toBeNull();
    expect(row?.new_revision).toBe(1);
  });

  it("a stale revision is a conflict that reports the current revision", async () => {
    const paper = await newPaper(A, "editor: conflict");
    await save(A, paper, doc(p("tab one")), 0, "auto");
    await save(A, paper, doc(p("tab one again")), 1, "auto");

    const stale = await save(A, paper, doc(p("tab two")), 1, "auto");
    expect(stale.error?.code).toBe("RA409");
    expect(stale.error?.details).toBe("2");
    expect((await noteOf(paper))?.doc).toEqual(doc(p("tab one again")));

    // No notes row yet, but the editor thinks there is one.
    const missing = await save(A, await newPaper(A, "editor: no notes"), doc(p("x")), 3, "auto");
    expect(missing.error?.code).toBe("RA409");
    expect(missing.error?.details).toBe("0");
  });

  it("concurrent saves with the same revision: exactly one wins", async () => {
    const paper = await newPaper(A, "editor: race");
    const results = await Promise.all([
      save(A, paper, doc(p("left")), 0, "auto"),
      save(A, paper, doc(p("right")), 0, "auto"),
    ]);
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    expect(results.find((r) => r.error)?.error?.code).toBe("RA409");
    expect((await noteOf(paper))?.revision).toBe(1);
  });

  it("saving touches the paper's last-modified time", async () => {
    const paper = await newPaper(A, "editor: modified");
    const before = (await A.client.from("papers").select("modified_at").eq("id", paper).single()).data!.modified_at;
    await new Promise((r) => setTimeout(r, 20));
    await save(A, paper, doc(p("x")), 0, "auto");
    const after = (await A.client.from("papers").select("modified_at").eq("id", paper).single()).data!.modified_at;
    expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
  });

  it("rejects unknown snapshot reasons and non-documents", async () => {
    const paper = await newPaper(A, "editor: bad args");
    const bad = await A.client.rpc("save_note", { ...saveArgs(paper, doc(), 0), p_snapshot: "hourly" });
    expect(bad.error?.code).toBe("22023");
    // A doc to keep instead of the stored one is only for discarding.
    const kept = await A.client.rpc("save_note", { ...saveArgs(paper, doc(), 0, "auto"), p_previous_doc: doc(p("x")) });
    expect(kept.error?.code).toBe("22023");
    const notDoc = await A.client.rpc("save_note", { ...saveArgs(paper, doc(), 0), p_doc: { type: "paragraph" } });
    expect(notDoc.error?.code).toBe("22023");
    expect(await noteOf(paper)).toBeNull();
  });
});

describe("notes editor: version snapshots", () => {
  it("autosaves keep the doc they replace, at most every 5 minutes, unless History has it", async () => {
    const paper = await newPaper(A, "editor: auto snapshots");
    await save(A, paper, doc(p("v1")), 0, "auto");
    const noteId = (await noteOf(paper))!.id;

    // No version yet: the stored doc is kept before it's replaced.
    const first = await save(A, paper, doc(p("v2")), 1, "auto");
    expect(first.row?.snapshot_taken).toBe(true);
    expect((await versionsOf(noteId)).map((v) => [v.reason, v.doc])).toEqual([["auto", doc(p("v1"))]]);

    // Less than 5 minutes since the newest version: nothing kept.
    const soon = await save(A, paper, doc(p("v3")), 2, "auto");
    expect(soon.row?.snapshot_taken).toBe(false);
    expect(await versionsOf(noteId)).toHaveLength(1);

    // An unchanged save keeps nothing, however long ago the last version was.
    await ageVersions(noteId, 6);
    const unchanged = await save(A, paper, doc(p("v3")), 3, "auto");
    expect(unchanged.row?.snapshot_taken).toBe(false);

    const later = await save(A, paper, doc(p("v4")), 4, "auto");
    expect(later.row?.snapshot_taken).toBe(true);
    expect((await versionsOf(noteId)).map((v) => v.doc)).toEqual([doc(p("v3")), doc(p("v1"))]);

    // The stored doc is already the newest version: not kept twice.
    await save(A, paper, doc(p("v5")), 5, "done");
    await ageVersions(noteId, 6);
    const afterDone = await save(A, paper, doc(p("v6")), 6, "auto");
    expect(afterDone.row?.snapshot_taken).toBe(false);
    expect((await versionsOf(noteId)).map((v) => v.reason)).toEqual(["done", "auto", "auto"]);
  });

  it("Done always snapshots, and resets the 5-minute clock", async () => {
    const paper = await newPaper(A, "editor: done");
    await save(A, paper, doc(p("v1")), 0, "auto");
    const noteId = (await noteOf(paper))!.id;

    const done = await save(A, paper, doc(p("v1")), 1, "done");
    expect(done.row?.snapshot_taken).toBe(true);
    await ageVersions(noteId, 4);
    const auto = await save(A, paper, doc(p("v2")), 2, "auto");
    expect(auto.row?.snapshot_taken).toBe(false);
    expect((await versionsOf(noteId)).map((v) => v.reason)).toEqual(["done"]);
  });

  it("a session's last edits survive the next session's first save (EH-1 / P3b)", async () => {
    const paper = await newPaper(A, "editor: session tails");
    const BASE = p("BASE");
    await save(A, paper, doc(BASE), 0, "done"); // day 1
    const noteId = (await noteOf(paper))!.id;
    await ageVersions(noteId, 60 * 24 * 2);

    // Day 2: two autosaves, then the tab is closed (no Done, no Back).
    await save(A, paper, doc(BASE, p("X")), 1, "auto");
    await save(A, paper, doc(BASE, p("X"), p("Y")), 2, "auto");
    await ageVersions(noteId, 60 * 24);

    // Day 3: the first edit deletes everything.
    await save(A, paper, doc(p("Z")), 3, "auto");
    const docs = (await versionsOf(noteId)).map((v) => v.doc);
    expect(docs).toContainEqual(doc(BASE, p("X"), p("Y")));
    expect(docs).toContainEqual(doc(BASE));
  });

  it("Back to entry ('leave') keeps the session's end unless History already has it", async () => {
    const paper = await newPaper(A, "editor: leave");
    await save(A, paper, doc(p("start")), 0, "done");
    const noteId = (await noteOf(paper))!.id;
    await save(A, paper, doc(p("edited")), 1, "auto");

    const left = await save(A, paper, doc(p("edited more")), 2, "leave");
    expect(left.row?.snapshot_taken).toBe(true);
    const again = await save(A, paper, doc(p("edited more")), 3, "leave");
    expect(again.row?.snapshot_taken).toBe(false);
    expect((await versionsOf(noteId)).map((v) => [v.reason, v.doc])).toEqual([
      ["leave", doc(p("edited more"))],
      ["done", doc(p("start"))],
    ]);
  });

  it("Keep mine ('overwritten') keeps the other session's doc before replacing it (P3a / SAVE-4)", async () => {
    const paper = await newPaper(A, "editor: keep mine");
    await save(A, paper, doc(p("v0")), 0, "done");
    await save(A, paper, doc(p("v0"), p("DESKTOP-PARAGRAPH")), 1, "auto"); // the other device
    const noteId = (await noteOf(paper))!.id;

    const stale = await save(A, paper, doc(p("laptop")), 1, "auto");
    expect(stale.error?.code).toBe("RA409");
    const { row, error } = await save(A, paper, doc(p("laptop")), 2, "auto", "overwritten");
    expect(error).toBeNull();
    expect(row).toMatchObject({ new_revision: 3, snapshot_taken: true });
    expect((await noteOf(paper))?.doc).toEqual(doc(p("laptop")));
    expect((await versionsOf(noteId)).map((v) => [v.reason, v.doc])).toEqual([
      ["overwritten", doc(p("v0"), p("DESKTOP-PARAGRAPH"))],
      ["done", doc(p("v0"))],
    ]);
  });

  it("versions without a reason are 'legacy' (seed script, pre-editor rows)", async () => {
    const paper = await newPaper(A, "editor: legacy");
    await save(A, paper, doc(p("v1")), 0, "auto");
    const noteId = (await noteOf(paper))!.id;
    const inserted = await A.client
      .from("note_versions")
      .insert({ note_id: noteId, doc: doc(p("old")) })
      .select("reason")
      .single();
    expect(inserted.data?.reason).toBe("legacy");
  });

  it("restore keeps the replaced doc as before_restore, then snapshots the restored doc", async () => {
    const paper = await newPaper(A, "editor: restore");
    await save(A, paper, doc(p("old")), 0, "done");
    await save(A, paper, doc(p("current")), 1, "auto");
    const noteId = (await noteOf(paper))!.id;

    const { row, error } = await save(A, paper, doc(p("old")), 2, "restore", "before_restore");
    expect(error).toBeNull();
    expect(row).toMatchObject({ new_revision: 3, snapshot_taken: true });
    expect((await noteOf(paper))?.doc).toEqual(doc(p("old")));
    const versions = await versionsOf(noteId);
    expect(versions.map((v) => [v.reason, v.doc])).toEqual([
      ["restore", doc(p("old"))],
      ["before_restore", doc(p("current"))],
      ["done", doc(p("old"))],
    ]);
  });

  it("discard keeps the session's doc as a version and puts back the opening doc", async () => {
    const paper = await newPaper(A, "editor: discard");
    await save(A, paper, doc(p("opening")), 0, "done");
    await save(A, paper, doc(p("session edits")), 1, "auto");
    const noteId = (await noteOf(paper))!.id;

    const { row, error } = await save(A, paper, doc(p("opening")), 2, undefined, "discard");
    expect(error).toBeNull();
    expect(row).toMatchObject({ new_revision: 3, snapshot_taken: true });
    expect((await noteOf(paper))?.doc).toEqual(doc(p("opening")));
    expect((await versionsOf(noteId)).map((v) => [v.reason, v.doc])).toEqual([
      ["discard", doc(p("session edits"))],
      ["done", doc(p("opening"))],
    ]);
  });

  it("discard can keep the editor's current doc (with unsaved edits) instead of the stored one", async () => {
    const paper = await newPaper(A, "editor: discard current");
    await save(A, paper, doc(p("opening")), 0, "done");
    await save(A, paper, doc(p("autosaved")), 1, "auto");
    const noteId = (await noteOf(paper))!.id;
    const current = doc(p("autosaved"), p("and an unsaved tail"));

    const { error } = await A.client.rpc("save_note", {
      ...saveArgs(paper, doc(p("opening")), 2, undefined, "discard"),
      p_previous_doc: current,
      p_previous_word_count: 5,
    });
    expect(error).toBeNull();
    expect((await versionsOf(noteId)).map((v) => [v.reason, v.doc, v.word_count])).toEqual([
      ["discard", current, 5],
      ["done", doc(p("opening")), 1],
    ]);
  });

  it("discarding a session that never saved writes nothing", async () => {
    const paper = await newPaper(A, "editor: discard unsaved");
    const { row, error } = await save(A, paper, doc(h2("Methods")), 0, undefined, "discard");
    expect(error).toBeNull();
    expect(row?.new_revision).toBe(0);
    expect(await noteOf(paper)).toBeNull();
  });

  it("keeps at most 100 auto snapshots per note, and every other kind", async () => {
    const paper = await newPaper(A, "editor: retention");
    await save(A, paper, doc(p("start")), 0, "done");
    const noteId = (await noteOf(paper))!.id;
    const base = Date.now() - 24 * 60 * 60_000;
    const autos = Array.from({ length: 100 }, (_, n) => ({
      owner_id: A.id,
      note_id: noteId,
      doc: doc(p(`auto ${n}`)),
      reason: "auto",
      created_at: new Date(base + n * 60_000).toISOString(),
    }));
    expect((await admin.from("note_versions").insert(autos)).error).toBeNull();
    await ageVersions(noteId, 60 * 24 * 2);

    // "start" is the newest version already; "middle" isn't, so replacing it keeps it.
    await save(A, paper, doc(p("middle")), 1, "auto");
    const { row, error } = await save(A, paper, doc(p("newest")), 2, "auto");
    expect(error).toBeNull();
    expect(row?.snapshot_taken).toBe(true);
    const versions = await versionsOf(noteId);
    const kept = versions.filter((v) => v.reason === "auto");
    expect(kept).toHaveLength(100);
    // The oldest auto version made room for it.
    expect(kept[0]!.doc).toEqual(doc(p("middle")));
    expect(kept.map((v) => v.doc)).not.toContainEqual(doc(p("auto 0")));
    expect(kept.map((v) => v.doc)).toContainEqual(doc(p("auto 1")));
    expect(versions.filter((v) => v.reason === "done")).toHaveLength(1);
  });
});

describe("notes editor: discarding new notes", () => {
  it("Cancel on a paper that had no notes deletes the notes the session created, with versions and findings", async () => {
    const paper = await newPaper(A, "editor: discard new");
    await save(A, paper, doc(h2("Key findings"), finding("F1", "Typed", ["s"])), 0, "auto");
    await save(A, paper, doc(h2("Key findings"), finding("F1", "Typed more", ["s"])), 1, "auto");
    const noteId = (await noteOf(paper))!.id;
    expect(await versionsOf(noteId)).toHaveLength(1);

    const stale = await A.client.rpc("discard_new_note", { p_paper_id: paper, p_expected_revision: 1 });
    expect(stale.error?.code).toBe("RA409");
    expect(stale.error?.details).toBe("2");

    const { error } = await A.client.rpc("discard_new_note", { p_paper_id: paper, p_expected_revision: 2 });
    expect(error).toBeNull();
    expect(await noteOf(paper)).toBeNull();
    expect(await versionsOf(noteId)).toEqual([]);
    expect((await admin.from("findings").select("id").eq("paper_id", paper)).data).toEqual([]);

    // Nothing to discard: no error, nothing happens.
    expect((await A.client.rpc("discard_new_note", { p_paper_id: paper, p_expected_revision: 0 })).error).toBeNull();
  });

  it("B can't discard A's notes, and anon can't call it", async () => {
    const paper = await newPaper(A, "editor: discard new, other users");
    await save(A, paper, doc(p("A's")), 0, "auto");
    const asB = await B.client.rpc("discard_new_note", { p_paper_id: paper, p_expected_revision: 1 });
    expect(asB.error?.code).toBe("P0002");
    const asAnon = await anon.rpc("discard_new_note", { p_paper_id: paper, p_expected_revision: 1 });
    expect(asAnon.error).not.toBeNull();
    expect((await noteOf(paper))?.revision).toBe(1);
  });
});

describe("notes editor: findings sync", () => {
  it("syncs findings nested in quotes and lists, in document order (P2)", async () => {
    const paper = await newPaper(A, "editor: nested findings");
    const nested = doc(
      finding("F1", "Top", ["a"]),
      { type: "blockquote", content: [finding("F2", "Quoted", ["b"])] },
      { type: "bulletList", content: [{ type: "listItem", content: [p("x"), finding("F3", "Listed", ["c"])] }] },
    );
    const { error } = await save(A, paper, nested, 0, "auto");
    expect(error).toBeNull();
    const rows = (
      await A.client.from("findings").select("label, title, position").eq("paper_id", paper).order("position")
    ).data;
    expect(rows).toEqual([
      { label: "F1", title: "Top", position: 0 },
      { label: "F2", title: "Quoted", position: 1 },
      { label: "F3", title: "Listed", position: 2 },
    ]);
  });

  it("upserts findings by node id, deletes removed ones and links figures", async () => {
    const paper = await newPaper(A, "editor: findings");
    const figA = await A.client
      .from("figures")
      .insert({ paper_id: paper, image_path: `${A.id}/${paper}/a.png`, label: "Fig 1" })
      .select("id")
      .single();
    const figB = await A.client
      .from("figures")
      .insert({ paper_id: paper, image_path: `${A.id}/${paper}/b.png`, label: "Fig 2" })
      .select("id")
      .single();
    const f1 = finding("F1", "First", ["Summary one"], [figA.data!.id]);
    const f2 = finding("F2", "Second", ["Summary two"], [figB.data!.id, figA.data!.id]);

    await save(A, paper, doc(h2("Key findings"), f1, f2), 0, "auto");
    const rows = async () =>
      (
        await A.client
          .from("findings")
          .select("id, node_id, label, title, summary, position")
          .eq("paper_id", paper)
          .order("position")
      ).data!;
    const links = async () =>
      Object.fromEntries(
        ((await A.client.from("figures").select("label, finding_id").eq("paper_id", paper)).data ?? []).map((f) => [
          f.label,
          f.finding_id,
        ]),
      );

    const first = await rows();
    expect(
      first.map(({ node_id, label, title, summary, position }) => ({ node_id, label, title, summary, position })),
    ).toEqual([
      { node_id: f1.attrs.id, label: "F1", title: "First", summary: "Summary one", position: 0 },
      { node_id: f2.attrs.id, label: "F2", title: "Second", summary: "Summary two", position: 1 },
    ]);
    // A figure listed by two findings belongs to the first one in document order.
    expect(await links()).toEqual({ "Fig 1": first[0]!.id, "Fig 2": first[1]!.id });

    // F1 removed; F2 renumbered and unlinked from its figures. The row keeps its id.
    const renumbered = { ...f2, attrs: { ...f2.attrs, label: "F1", figureIds: [] } };
    await save(A, paper, doc(h2("Key findings"), renumbered), 1, "auto");
    const second = await rows();
    expect(second).toEqual([{ ...first[1]!, label: "F1", position: 0 }]);
    expect(await links()).toEqual({ "Fig 1": null, "Fig 2": null });
  });

  it("duplicate finding ids in a doc don't break the save", async () => {
    const paper = await newPaper(A, "editor: duplicate findings");
    const f = finding("F1", "Once", ["a"]);
    const { error } = await save(A, paper, doc(f, { ...f, attrs: { ...f.attrs, label: "F2" } }), 0, "auto");
    expect(error).toBeNull();
    const { data } = await A.client.from("findings").select("label").eq("paper_id", paper);
    expect(data).toEqual([{ label: "F1" }]);
  });
});

describe("notes editor: other users and anonymous visitors", () => {
  let paper: string;
  let noteId: string;
  let versionId: string;
  const secret = doc(h2("Secret"), p("A's private notes"), finding("F1", "Secret finding", ["x"]));

  beforeAll(async () => {
    paper = await newPaper(A, "editor: A's paper");
    await save(A, paper, secret, 0, "done");
    noteId = (await noteOf(paper))!.id;
    versionId = (await versionsOf(noteId))[0]!.id;
  });

  it("B cannot save over A's notes, even with the right revision", async () => {
    for (const [snapshot, previous] of [
      ["auto", undefined],
      ["done", undefined],
      ["leave", undefined],
      ["restore", "before_restore"],
      ["auto", "overwritten"],
      [undefined, "discard"],
    ] as const) {
      const { row, error } = await save(B, paper, doc(p("hijacked")), 1, snapshot, previous);
      expect(row).toBeNull();
      expect(error?.code).toBe("P0002");
    }
    const note = await noteOf(paper);
    expect(note).toMatchObject({ doc: secret, revision: 1 });
    expect(await versionsOf(noteId)).toHaveLength(1);
    expect((await admin.from("findings").select("title").eq("paper_id", paper)).data).toEqual([
      { title: "Secret finding" },
    ]);
  });

  it("B cannot read A's notes or versions (what History and restore query)", async () => {
    expect((await B.client.from("notes").select("doc, revision").eq("paper_id", paper)).data).toEqual([]);
    expect((await B.client.from("note_versions").select("id, doc").eq("note_id", noteId)).data).toEqual([]);
    const byId = await B.client.from("note_versions").select("doc, notes!inner ( paper_id )").eq("id", versionId);
    expect(byId.data).toEqual([]);
    const byPaper = await B.client
      .from("note_versions")
      .select("id, notes!inner ( paper_id )")
      .eq("notes.paper_id", paper);
    expect(byPaper.data).toEqual([]);

    // Sanity check: the same queries work for A.
    const own = await A.client.from("note_versions").select("id, notes!inner ( paper_id )").eq("notes.paper_id", paper);
    expect(own.data).toEqual([{ id: versionId, notes: { paper_id: paper } }]);
  });

  it("B cannot add versions to A's note or change A's versions", async () => {
    const insert = await B.client
      .from("note_versions")
      .insert({ note_id: noteId, doc: doc(p("fake")), reason: "auto" });
    expect(insert.error).not.toBeNull();
    const update = await B.client
      .from("note_versions")
      .update({ doc: doc(p("tampered")) }, { count: "exact" })
      .eq("id", versionId);
    expect(update.count).toBe(0);
    const del = await B.client.from("note_versions").delete({ count: "exact" }).eq("id", versionId);
    expect(del.count).toBe(0);
    expect((await versionsOf(noteId)).map((v) => v.doc)).toEqual([secret]);
  });

  it("B's own saves never touch A's findings or figures", async () => {
    const own = await newPaper(B, "editor: B's paper");
    const aFigure = await A.client
      .from("figures")
      .insert({ paper_id: paper, image_path: `${A.id}/${paper}/fig.png` })
      .select("id")
      .single();
    const { error } = await save(B, own, doc(finding("F1", "B's", ["y"], [aFigure.data!.id])), 0, "auto");
    expect(error).toBeNull();
    expect((await admin.from("figures").select("finding_id").eq("id", aFigure.data!.id).single()).data).toEqual({
      finding_id: null,
    });
    expect((await admin.from("findings").select("title").eq("paper_id", paper)).data).toEqual([
      { title: "Secret finding" },
    ]);
  });

  it("anon cannot run save_note", async () => {
    const { data, error } = await anon.rpc("save_note", saveArgs(paper, doc(p("anon")), 1, "auto"));
    expect(data).toBeNull();
    expect(error).not.toBeNull();
    expect((await noteOf(paper))?.doc).toEqual(secret);
  });

  it("anon cannot read versions", async () => {
    const { data } = await anon.from("note_versions").select("*");
    expect(data ?? []).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// M3: PDFs (page text, attach/detach, text search, highlight anchoring)
// ---------------------------------------------------------------------------

describe("PDFs", () => {
  let pdfPaper: string;
  const pages = [
    {
      page: 1,
      text: "Introduction PINK1 accumulates on damaged mitochondria.",
      headings: [{ label: "Introduction", x: 0.1, y: 0.1 }],
    },
    { page: 2, text: "Results Loss of the top hits stabilizes PINK1.", headings: [] },
  ];
  const attachArgs = (paper: string, owner: string, extra: Partial<Record<string, unknown>> = {}) => ({
    p_paper_id: paper,
    p_path: `${owner}/${paper}/${crypto.randomUUID()}.pdf`,
    p_filename: "paper.pdf",
    p_size_bytes: 1234,
    p_page_count: 2,
    p_source: "upload",
    p_text_status: "ready",
    p_pages: pages,
    ...extra,
  });

  beforeAll(async () => {
    pdfPaper = await newPaper(A, "pdf: A's paper");
    const { error } = await A.client.rpc("attach_pdf", attachArgs(pdfPaper, A.id));
    if (error) throw error;
  });

  it("attach_pdf stores the file info and page text, replacing earlier pages", async () => {
    const paper = await A.client
      .from("papers")
      .select("pdf_page_count, pdf_text_status, pdf_path")
      .eq("id", pdfPaper)
      .single();
    expect(paper.data).toMatchObject({ pdf_page_count: 2, pdf_text_status: "ready" });
    const { data: old } = await A.client.rpc(
      "attach_pdf",
      attachArgs(pdfPaper, A.id, { p_pages: [pages[0]], p_page_count: 1 }),
    );
    expect(old).toBe(paper.data!.pdf_path);
    expect((await A.client.from("paper_pages").select("page").eq("paper_id", pdfPaper)).data).toEqual([{ page: 1 }]);
    await A.client.rpc("attach_pdf", attachArgs(pdfPaper, A.id));
  });

  it("attach_pdf rejects paths outside the owner's paper folder", async () => {
    const other = await A.client.rpc("attach_pdf", attachArgs(pdfPaper, A.id, { p_path: `${B.id}/${pdfPaper}/x.pdf` }));
    expect(other.error).not.toBeNull();
    const wrongPaper = await A.client.rpc(
      "attach_pdf",
      attachArgs(pdfPaper, A.id, { p_path: `${A.id}/${crypto.randomUUID()}/x.pdf` }),
    );
    expect(wrongPaper.error).not.toBeNull();
  });

  it("B can't read A's page text, search it, attach to or detach A's PDF", async () => {
    expect((await B.client.from("paper_pages").select("*").eq("paper_id", pdfPaper)).data).toEqual([]);
    expect((await B.client.rpc("search_paper_text", { p_paper_id: pdfPaper, p_query: "PINK1" })).data ?? []).toEqual(
      [],
    );
    const attach = await B.client.rpc("attach_pdf", attachArgs(pdfPaper, B.id));
    expect(attach.error).not.toBeNull();
    const detach = await B.client.rpc("detach_pdf", { p_paper_id: pdfPaper });
    expect(detach.error).not.toBeNull();
    const insert = await B.client.from("paper_pages").insert({ paper_id: pdfPaper, page: 9, text: "spoof" });
    expect(insert.error).not.toBeNull();
    expect((await admin.from("papers").select("pdf_page_count").eq("id", pdfPaper).single()).data).toEqual({
      pdf_page_count: 2,
    });
  });

  it("anon can't read page text or run the PDF functions", async () => {
    expect((await anon.from("paper_pages").select("*")).data ?? []).toEqual([]);
    expect((await anon.rpc("search_paper_text", { p_paper_id: pdfPaper, p_query: "PINK1" })).error).not.toBeNull();
    expect((await anon.rpc("detach_pdf", { p_paper_id: pdfPaper })).error).not.toBeNull();
  });

  it("search_paper_text matches literally and case-insensitively, ignoring wildcards", async () => {
    const hits = await A.client.rpc("search_paper_text", { p_paper_id: pdfPaper, p_query: "pink1" });
    expect(hits.data?.map((h) => h.page)).toEqual([1, 2]);
    const wildcard = await A.client.rpc("search_paper_text", { p_paper_id: pdfPaper, p_query: "PIN%" });
    expect(wildcard.data).toEqual([]);
    const tooShort = await A.client.rpc("search_paper_text", { p_paper_id: pdfPaper, p_query: "P" });
    expect(tooShort.data).toEqual([]);
  });

  it("anchoring a highlight's rects doesn't bump last modified; editing its note does", async () => {
    const h = await A.client
      .from("highlights")
      .insert({ paper_id: pdfPaper, page: 1, quote: "PINK1 accumulates", rects: [] })
      .select("id")
      .single();
    const before = (await A.client.from("papers").select("modified_at").eq("id", pdfPaper).single()).data!.modified_at;
    await new Promise((r) => setTimeout(r, 20));
    await A.client
      .from("highlights")
      .update({ rects: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.02 }] })
      .eq("id", h.data!.id);
    expect((await A.client.from("papers").select("modified_at").eq("id", pdfPaper).single()).data!.modified_at).toBe(
      before,
    );
    await A.client.from("highlights").update({ note: "why it matters" }).eq("id", h.data!.id);
    expect(
      (await A.client.from("papers").select("modified_at").eq("id", pdfPaper).single()).data!.modified_at,
    ).not.toBe(before);
  });

  it("replacing the PDF clears highlight rects, so the viewer finds them again by quote text", async () => {
    const h = await A.client
      .from("highlights")
      .insert({
        paper_id: pdfPaper,
        page: 2,
        quote: "Loss of the top hits",
        rects: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.02 }],
      })
      .select("id")
      .single();
    const before = (await A.client.from("papers").select("modified_at").eq("id", pdfPaper).single()).data!.modified_at;
    const { error } = await A.client.rpc("attach_pdf", attachArgs(pdfPaper, A.id));
    expect(error).toBeNull();
    expect((await A.client.from("highlights").select("rects").eq("id", h.data!.id).single()).data).toEqual({
      rects: [],
    });
    // Attaching a new file is itself a change to the paper.
    expect(
      (await A.client.from("papers").select("modified_at").eq("id", pdfPaper).single()).data!.modified_at,
    ).not.toBe(before);
    await A.client.from("highlights").delete().eq("id", h.data!.id);
  });

  it("detach_pdf clears the file info and page text but keeps highlights", async () => {
    const { data: old, error } = await A.client.rpc("detach_pdf", { p_paper_id: pdfPaper });
    expect(error).toBeNull();
    expect(old).toMatch(new RegExp(`^${A.id}/${pdfPaper}/`));
    expect((await A.client.from("papers").select("pdf_path, pdf_page_count").eq("id", pdfPaper).single()).data).toEqual(
      {
        pdf_path: null,
        pdf_page_count: null,
      },
    );
    expect((await A.client.from("paper_pages").select("page").eq("paper_id", pdfPaper)).data).toEqual([]);
    expect((await A.client.from("highlights").select("id").eq("paper_id", pdfPaper)).data).toHaveLength(1);
  });

  it("B can't download or upload PDFs in A's folder", async () => {
    const path = `${A.id}/${pdfPaper}/${crypto.randomUUID()}.pdf`;
    const up = await A.client.storage
      .from("pdfs")
      .upload(path, Buffer.from("%PDF-1.4\n"), { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    expect((await B.client.storage.from("pdfs").download(path)).data).toBeNull();
    expect((await B.client.storage.from("pdfs").createSignedUrl(path, 60)).data).toBeNull();
    const intrude = await B.client.storage
      .from("pdfs")
      .upload(`${A.id}/${pdfPaper}/intruder.pdf`, Buffer.from("%PDF-1.4\n"), { contentType: "application/pdf" });
    expect(intrude.error).not.toBeNull();
    const signedUpload = await B.client.storage.from("pdfs").createSignedUploadUrl(`${A.id}/${pdfPaper}/via-sign.pdf`);
    expect(signedUpload.data).toBeNull();
    await A.client.storage.from("pdfs").remove([path]);
  });
});

describe("figures (M4)", () => {
  let figPaper: string;
  let otherPaper: string;
  const figure = async (paper: string, fields: Partial<Database["public"]["Tables"]["figures"]["Insert"]> = {}) => {
    const { data, error } = await A.client
      .from("figures")
      .insert({ paper_id: paper, image_path: `${A.id}/${paper}/${crypto.randomUUID()}.png`, ...fields })
      .select("id")
      .single();
    if (error) throw error;
    return data.id;
  };

  beforeAll(async () => {
    const one = await A.client.from("papers").insert({ title: "Figures paper" }).select("id").single();
    const two = await A.client.from("papers").insert({ title: "Other figures paper" }).select("id").single();
    if (one.error || two.error) throw one.error ?? two.error;
    figPaper = one.data.id;
    otherPaper = two.data.id;
  });

  it("new accounts start with the seven starter figure types, in order", async () => {
    const { data } = await A.client.from("figure_types").select("name, position").order("position");
    expect(data?.map((t) => t.name)).toEqual([
      "Confocal",
      "Western blot",
      "Gel",
      "Schematic",
      "Bar chart",
      "scRNA-seq",
      "Spatial",
    ]);
  });

  it("type names are unique per account, ignoring case", async () => {
    const dup = await A.client.from("figure_types").insert({ name: "confocal" });
    expect(dup.error?.code).toBe("23505");
    // B has their own "Confocal" (the starter list) without clashing with A's.
    expect((await B.client.from("figure_types").select("id").eq("name", "Confocal")).data).toHaveLength(1);
  });

  it("B and anon can't read, rename or delete A's types", async () => {
    const { data: aTypes } = await A.client.from("figure_types").select("id");
    const ids = (aTypes ?? []).map((t) => t.id);
    expect((await B.client.from("figure_types").select("id").in("id", ids)).data).toEqual([]);
    expect((await anon.from("figure_types").select("id")).data ?? []).toEqual([]);
    await B.client.from("figure_types").update({ name: "Hacked" }).in("id", ids);
    await B.client.from("figure_types").delete().in("id", ids);
    const after = await A.client.from("figure_types").select("name").in("id", ids);
    expect(after.data).toHaveLength(ids.length);
    expect(after.data?.some((t) => t.name === "Hacked")).toBe(false);
  });

  it("a figure can't use another user's type", async () => {
    const bPaper = await B.client.from("papers").insert({ title: "B's paper" }).select("id").single();
    const aType = await A.client.from("figure_types").select("id").eq("name", "Gel").single();
    const insert = await B.client
      .from("figures")
      .insert({ paper_id: bPaper.data!.id, image_path: `${B.id}/x.png`, figure_type_id: aType.data!.id });
    expect(insert.error?.code).toBe("23503");
  });

  it("deleting a type leaves its figures without a type", async () => {
    const type = await A.client
      .from("figure_types")
      .insert({ name: `Temp ${run}`, position: 99 })
      .select("id")
      .single();
    const id = await figure(figPaper, { figure_type_id: type.data!.id, label: "Fig T" });
    expect((await A.client.from("figure_types").delete().eq("id", type.data!.id)).error).toBeNull();
    expect((await A.client.from("figures").select("figure_type_id, label").eq("id", id).single()).data).toEqual({
      figure_type_id: null,
      label: "Fig T",
    });
  });

  it("the cover must be one of the paper's own figures; deleting it clears the cover", async () => {
    const own = await figure(figPaper);
    const foreign = await figure(otherPaper);
    const bad = await A.client.from("papers").update({ cover_figure_id: foreign }).eq("id", figPaper);
    expect(bad.error?.code).toBe("23503");
    expect((await A.client.from("papers").update({ cover_figure_id: own }).eq("id", figPaper)).error).toBeNull();
    await A.client.from("figures").delete().eq("id", own);
    expect((await A.client.from("papers").select("cover_figure_id").eq("id", figPaper).single()).data).toEqual({
      cover_figure_id: null,
    });
  });

  it("search covers figure titles", async () => {
    await figure(figPaper, { title: `Quuxospheres ${run}` });
    const { data } = await A.client.rpc("search_papers", { q: "quuxospheres" });
    expect(data?.map((r) => r.paper_id)).toContain(figPaper);
    expect((await B.client.rpc("search_papers", { q: "quuxospheres" })).data).toEqual([]);
  });

  it("rejects oversized captions and malformed capture rects", async () => {
    const long = await A.client
      .from("figures")
      .insert({ paper_id: figPaper, image_path: `${A.id}/${figPaper}/long.png`, caption: "x".repeat(4001) });
    expect(long.error?.code).toBe("23514");
    const rect = await A.client
      .from("figures")
      .insert({ paper_id: figPaper, image_path: `${A.id}/${figPaper}/rect.png`, capture_rect: [0, 0, 1, 1] });
    expect(rect.error?.code).toBe("23514");
  });
});

describe("figure types: reorder", () => {
  it("reorder_figure_types sets positions in one go and ignores other users' ids", async () => {
    const { data: mine } = await A.client.from("figure_types").select("id, name").order("position");
    const ids = (mine ?? []).map((t) => t.id).reverse();
    const { data: theirs } = await B.client.from("figure_types").select("id, position").order("position").limit(1);
    const { error } = await A.client.rpc("reorder_figure_types", { p_ids: [theirs![0]!.id, ...ids] });
    expect(error).toBeNull();
    const { data: after } = await A.client.from("figure_types").select("id").order("position");
    expect(after?.map((t) => t.id)).toEqual(ids);
    const { data: bAfter } = await B.client.from("figure_types").select("position").eq("id", theirs![0]!.id).single();
    expect(bAfter?.position).toBe(theirs![0]!.position);
    expect((await anon.rpc("reorder_figure_types", { p_ids: ids })).error).not.toBeNull();
  });
});
