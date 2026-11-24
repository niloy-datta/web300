import assert from "node:assert/strict";


// through the real path: browser cookie -> Next.js BFF -> Spring session filter -> database

export async function verifyDocumentVault({ api, cookie })
{
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Title (Vault smoke) >>\nendobj\ntrailer\n<<>>\n%%EOF", "ascii");
  const doc = (path, options = {}) => api("/api/enterprise/documents" + path, { cookie, ...options });

  const listed = await doc("");
  assert.equal(listed.status, 200, "Vault listing must be authorized from database permissions");

  const upload = await doc("/upload", { method: "POST", json: {
    fileName: "vault-smoke.pdf", contentType: "application/pdf", contentBase64: pdf.toString("base64"),
    department: "GLOBAL", entityType: "GENERAL", classification: "INTERNAL",
  } });
  assert.equal(upload.status, 201, "Upload must persist to the container storage volume");
  const { id } = await upload.json();

  const issued = await doc(`/${id}/token`, { method: "POST", json: { expiryMinutes: 5, singleUse: true } });
  assert.equal(issued.status, 200);
  const { token } = await issued.json();
  assert.match(token, /^[0-9a-f]{64}$/);

  // Bearer download needs no session; the single-use token cannot be replayed.
  const download = await api(`/api/enterprise/documents/download/${token}`);
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf, "Downloaded bytes must match the upload");
  assert.equal((await api(`/api/enterprise/documents/download/${token}`)).status, 410, "Token replay must be rejected");


  assert.equal((await doc(`/${id}/permanent`, { method: "DELETE" })).status, 409, "Purge must require trash first");
  assert.equal((await doc(`/${id}`, { method: "DELETE" })).status, 204);
  assert.equal((await doc(`/${id}/permanent`, { method: "DELETE" })).status, 204);
  assert.equal((await doc(`/${id}`)).status, 404);


  const retained = await doc("/upload", { method: "POST", json: {
    fileName: "restore-drill-fixture.pdf", contentType: "application/pdf", contentBase64: pdf.toString("base64"),
    department: "GLOBAL", entityType: "GENERAL", classification: "INTERNAL",
  } });
  assert.equal(retained.status, 201);
  const fixtureId = (await retained.json()).id;
  const v2 = Buffer.from(["%PDF-1.7", "1 0 obj", "<< /Title (Vault smoke v2) >>", "endobj", "trailer", "<<>>", "%%EOF"].join(String.fromCharCode(10)), "ascii");
  const versioned = await doc(`/${fixtureId}/versions`, { method: "POST", json: {
    fileName: "restore-drill-fixture.pdf", contentType: "application/pdf", contentBase64: v2.toString("base64"), comment: "drill",
  } });
  assert.equal(versioned.status, 201, "New version through the BFF");
}
