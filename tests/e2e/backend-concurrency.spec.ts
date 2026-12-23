import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

const api = "/api/dictionaries/kogui-es";

test("parallel approvals and edits each publish one dictionary revision", async ({ playwright, baseURL, request }) => {
  if (!baseURL) throw new Error("The local QA server URL is required.");
  const actors = await Promise.all(["qa-reader", "qa-editor-a", "qa-editor-b"].map(async account => ({
    account,
    client: await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } }),
  })));
  const [reader, editorA, editorB] = actors.map(actor => actor.client);
  try {
    for (const { account, client } of actors) {
      const session = await client.post("/qa/session", { form: { account }, maxRedirects: 0 });
      expect(session.status()).toBe(303);
    }

    const metadata = await request.get(api);
    expect(metadata.ok()).toBe(true);
    const { revision: firstRevision } = await metadata.json();
    const word = `qa-concurrent-${randomUUID()}`;
    const proposal = await reader.post(`${api}/proposals`, { data: { operation: "create_entry", word } });
    expect(proposal.status()).toBe(201);
    const { id, version } = await proposal.json();
    const proposalPath = `${api}/proposals/${id}`;
    const reviews = await Promise.all([editorA, editorB].map(editor => editor.post(`${proposalPath}/review`, {
      data: { decision: "approve", version },
    })));
    expect(reviews.map(response => response.status())).toEqual([200, 200]);

    const detail = await reader.get(proposalPath);
    expect(detail.ok()).toBe(true);
    expect(await detail.json()).toMatchObject({ status: "applied", approvals: 2 });
    const published = await request.get(`${api}/changes?since=${firstRevision}`);
    expect(published.ok()).toBe(true);
    const firstPage = await published.json();
    expect(firstPage).toMatchObject({ from: firstRevision, revision: firstRevision + 1, head: firstRevision + 1 });
    expect(firstPage.changes).toHaveLength(1);
    const firstChange = firstPage.changes[0];
    expect(firstChange).toMatchObject({ revision: firstRevision + 1, entry: { word, version: 1 } });

    const edits = await Promise.all([editorA, editorB].map((editor, index) => editor.post(`${api}/edits`, {
      data: { operation: "update_word", entryId: firstChange.entry.id, baseVersion: 1, word: `${word}-${index}` },
    })));
    const winningEdit = edits.findIndex(response => response.status() === 201);
    expect(edits.map(response => response.status()).sort()).toEqual([201, 409]);
    const afterEdits = await request.get(`${api}/changes?since=${firstRevision}`);
    expect(afterEdits.ok()).toBe(true);
    expect(await afterEdits.json()).toMatchObject({
      from: firstRevision,
      revision: firstRevision + 2,
      head: firstRevision + 2,
      changes: [firstChange, {
        revision: firstRevision + 2,
        entry: { id: firstChange.entry.id, word: `${word}-${winningEdit}`, version: 2 },
      }],
    });
  } finally {
    await Promise.all(actors.map(actor => actor.client.dispose()));
  }
});
